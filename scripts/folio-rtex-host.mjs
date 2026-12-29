// Local trusted documents only. LuaLaTeX executes document code and is not
// a sandbox. Do not connect this module to a network server or untrusted
// uploads. The project directory is disposable, not a security boundary.
import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import {existsSync,statSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,realpath,stat,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,resolve,join,isAbsolute,basename,delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';

const run=promisify(execFile);
const home=fileURLToPath(new URL('../',import.meta.url));
const win=process.platform==='win32';
const tool=name=>name+(win?'.exe':'');
const bundled=join(home,'apps/desktop/src-tauri/resources/rtex/bin',tool('rtex'));
const texName=/^[A-Za-z0-9][A-Za-z0-9_.+-]{0,254}$/;
const mib=1024*1024;
const isFile=path=>!!path&&statSync(path,{throwIfNoEntry:false})?.isFile();
function locate(name){
  return (process.env.PATH??'').split(delimiter).filter(p=>isAbsolute(p))
    .map(p=>resolve(p,tool(name))).find(isFile);
}
// Use this same resolution for the launcher's preflight and the actual host.
// Never search a document folder for executables.
export function rtexRuntime(){
  const exe=process.env.LINEAE_RTEX_PATH?resolve(process.env.LINEAE_RTEX_PATH):isFile(bundled)?bundled:locate('rtex');
  if(!isFile(exe))throw Error('Install rtex 0.0.9 or set LINEAE_RTEX_PATH to the rtex executable.');
  const engine=process.env.RTEX_TEXLIVE_BIN?resolve(process.env.RTEX_TEXLIVE_BIN,tool('lualatex')):locate('lualatex');
  if(!isFile(engine))throw Error('Install LuaLaTeX or set RTEX_TEXLIVE_BIN to your MiKTeX/TeX Live binary folder.');
  const bin=dirname(engine);
  if(!isFile(join(bin,tool('kpsewhich'))))throw Error('Missing kpsewhich alongside '+engine);
  const texdir=process.env.RTEX_TEXDIR?resolve(process.env.RTEX_TEXDIR):resolve(dirname(exe),'../share/rtex/tex');
  if(!isFile(join(texdir,'rtex-serve.lua')))throw Error('Set RTEX_TEXDIR to the support folder containing rtex-serve.lua.');
  return {exe,bin,texdir};
}
function relative(name){
  if(typeof name!=='string'||name.length>512||/[\\:\0]/.test(name)||
    name.split('/').some(s=>!s||/^\.+$|[ .]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s)))
    throw Error('Expected a relative project path');
  return name;
}
function checkSource(text){
  if(typeof text!=='string'||text.includes('\0')||!text.isWellFormed()||Buffer.byteLength(text)>2*mib)
    throw Error('Expected valid UTF-8 TeX up to 2 MiB');
}
// rtex uses half-open byte addresses, never JS code units. Move a partial
// match back to a scalar boundary at either edge (including astral Han).
function splice(before,after){
  const a=Buffer.from(before),b=Buffer.from(after);
  let start=0,len=0;
  const continuation=byte=>(byte&192)===128;
  while(start<a.length&&start<b.length&&a[start]===b[start])start++;
  while(start&&(continuation(a[start])||continuation(b[start])))start--;
  while(a.length-len>start&&b.length-len>start&&a[a.length-1-len]===b[b.length-1-len])len++;
  while(len&&(continuation(a[a.length-len])||continuation(b[b.length-len])))len--;
  return {start,end:a.length-len,text:b.toString('utf8',start,b.length-len)};
}
async function bytes(path,limit){
  const info=await stat(path);
  if(!info.isFile()||info.size>limit)throw Error('Invalid native resource size');
  const data=await readFile(path);
  if(data.length>limit)throw Error('Native resource exceeded limit');
  return data;
}

function fonts(root,env){
  const registered=new Map();
  let map;
  async function kpse(name,limit){
    if(!texName.test(name))throw Error('Invalid TeX font name');
    const bin=env.RTEX_TEXLIVE_BIN?join(env.RTEX_TEXLIVE_BIN,tool('kpsewhich')):tool('kpsewhich');
    const {stdout}=await run(bin,['--',name],{env,cwd:root,windowsHide:true,timeout:15000});
    const path=stdout.trim();
    if(!isAbsolute(path)||/[\r\n]/.test(path))throw Error('Cannot resolve captured font');
    return bytes(path,limit);
  }
  function register(dl){
    for(const {filename,subfont,name} of Object.values(dl?.fonts??{})){
      if(registered.size>2048)throw Error('Too many native fonts');
      if(filename&&/\.(otf|ttf|ttc|otc)$/i.test(filename)&&filename.length<=4096)
        registered.set('file:'+filename+'#'+(subfont??0),filename);
      else if(!filename&&typeof name==='string'&&texName.test(name))registered.set('tfm:'+name,name);
    }
  }
  async function getFont(key){
    const name=registered.get(key);
    if(!name||!key.startsWith('file:'))throw Error('Unknown captured OpenType key');
    // The filename comes only from the observed display list, never the caller.
    const file=isAbsolute(name)?name:resolve(root,relative(name));
    const data=existsSync(file)?await bytes(file,32*mib):await kpse(basename(name),32*mib);
    if(!['OTTO','ttcf','true','\0\x01\0\0'].includes(data.toString('latin1',0,4)))
      throw Error('Not a captured OpenType file');
    return data;
  }
  function typeOneEntry(mapEntry){
    if(!mapEntry)return;
    const files=mapEntry.replace(/"[^"]*"/g,' ').split(/\s+/).filter(f=>f.startsWith('<'))
      .map(f=>f.replace(/^[<[]+/,'')).filter(f=>texName.test(f));
    const file=files.find(f=>/\.pf[ab]$/.test(f)),enc=files.find(f=>f.endsWith('.enc'));
    if(file)return {mapEntry,file,enc};
  }
  // kpsewhich startup can be much slower than reading a font. Resolve
  // captured Type 1 names in bounded batches, retaining paths only inside
  // this session. Font data still loads on demand with its original limits.
  const paths=new Map();
  async function resolveFaces(entries,names){
    const bin=join(env.RTEX_TEXLIVE_BIN,tool('kpsewhich'));
    const {stdout}=await run(bin,['--',...names],{env,cwd:root,windowsHide:true,timeout:15000});
    const files=stdout.trim().split(/\r?\n/);
    // A missing name can shift every following result. Never guess.
    if(files.length!==names.length||files.some((path,i)=>!isAbsolute(path)||basename(path)!==names[i]))
      return;
    for(let i=0;i<files.length;i++)entries.set(names[i],files[i]);
  }
  async function readMap(){
    const records=new Map();
    for(const line of (await kpse('pdftex.map',8*mib)).toString().split(/\r?\n/)){
      if(!line||line.length>4096)continue;
      const name=line.trimStart().split(/\s/,1)[0];
      if(!records.has(name))records.set(name,line);
    }
    const names=new Set();
    for(const [key,name] of registered){
      if(!key.startsWith('tfm:'))continue;
      const face=typeOneEntry(records.get(name));
      if(!face)continue;
      names.add(face.file);
      if(face.enc)names.add(face.enc);
      if(names.size>=48)break;
    }
    // Older distributions may only support one argument. Fall back to
    // individual resolution if the batch is unsupported or incomplete.
    if(names.size>1)await resolveFaces(paths,[...names]).catch(()=>{});
    return records;
  }
  async function getTypeOneFont(key){
    const name=registered.get(key);
    if(!name||!key.startsWith('tfm:'))throw Error('Unknown captured Type 1 key');
    map??=readMap();
    const face=typeOneEntry((await map).get(name));
    if(!face)throw Error('No Type 1 map entry for '+name);
    const read=(file,limit)=>paths.has(file)?bytes(paths.get(file),limit):kpse(file,limit);
    const {file,enc,mapEntry}=face;
    const data=await read(file,2*mib);
    if(!(data[0]===128&&data[1]===1)&&data.toString('ascii',0,2)!=='%!')throw Error('Invalid Type 1 file');
    return {bytes:data,mapEntry,encoding:enc?(await read(enc,256*1024)).toString():null};
  }
  return {register,getFont,getTypeOneFont};
}

async function within(promise,ms,operation){
  let timer;
  const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('rtex timeout: '+operation)),ms);});
  try{return await Promise.race([promise,deadline]);}finally{clearTimeout(timer);}
}

export async function startRtex({source,files=[],mainFile='main.tex',cwd=tmpdir()}){
  checkSource(source);
  relative(mainFile);
  const {exe,bin,texdir}=rtexRuntime();
  const env={...process.env,LINEAE_PAGE_PREVIEW:"1",RTEX_TEXLIVE_BIN:bin,RTEX_TEXDIR:texdir};
  const root=await mkdtemp(join(resolve(cwd),'folio-rtex-')),build=join(root,'build');
  let proc,exited,closing,stopped=false;
  function close(){return closing??=shutdown();}
  async function removeScratch(){
    if(dirname(root)===resolve(cwd)&&basename(root).startsWith('folio-rtex-'))
      await rm(root,{recursive:true,force:true,maxRetries:4});
  }
  async function shutdown(){
    stopped=true;
    if(proc){
      proc.stdin.end();
      try{await within(exited,4000,'shutdown');}catch{
        if(proc.pid&&proc.exitCode==null){
          if(win)await run('taskkill.exe',['/pid',String(proc.pid),'/T','/F'],{windowsHide:true}).catch(()=>{});
          else proc.kill('SIGKILL');
        }
        try{await within(exited,4000,'process exit');}catch(error){
          // A child may still hold the pipes. Only remove files after close.
          void exited.then(removeScratch).catch(err=>console.warn('Delayed rtex cleanup failed',err));
          throw error;
        }
      }
    }
    await removeScratch();
  }
  try{
    const staged=new Set();
    let total=0;
    async function stage(path,data){
      const name=relative(path).toLowerCase();
      if(staged.has(name)||name==='build'||name.startsWith('build/'))throw Error('Duplicate or reserved project path');
      if(data instanceof Blob)data=new Uint8Array(await data.arrayBuffer());
      const bytes=Buffer.from(data);
      total+=bytes.length;
      if(bytes.length>16*mib||total>64*mib||staged.size>=512)throw Error('Project exceeds rtex limits');
      staged.add(name);
      const out=join(root,path);
      await mkdir(dirname(out),{recursive:true});
      await writeFile(out,bytes,{flag:'wx'});
    }
    await stage(mainFile,source);
    for(const entry of files instanceof Map||Array.isArray(files)?files:Object.entries(files))
      await stage(...(Array.isArray(entry)?entry:[entry.path,entry.bytes]));
    const resources=fonts(root,env);
    proc=spawn(exe,['serve','--no-picture-cache','--project',root,'--main='+mainFile,'--build',build,
      '--eligibility','allowlist','--compile-timeout-ms','30000','--pass-timeout-ms','60000'],
      {env,cwd:root,windowsHide:true,stdio:['pipe','pipe','pipe']});
    let tail='',fault,pending,waiting,notify,revision,last,serial=Promise.resolve();
    let layout,diagnostics,exported,capture;
    const events=[];
    exited=new Promise(resolve=>proc.once('close',resolve));
    function fail(err){
      fault??=err;
      pending?.reject(fault);
      waiting?.reject(fault);
      pending=waiting=null;
    }
    proc.on('error',fail);
    proc.once('close',()=>fail(Error('rtex closed: '+tail)));
    proc.stdin.on('error',fail);
    proc.stderr.on('data',data=>tail=(tail+data).slice(-4096));
    // Events and command replies share stdout. Keep draining while the client
    // is idle, even between edits. Older page deltas are part of the next
    // complete layout and must reach the client in their original order.
    const lines=createInterface({input:proc.stdout,crlfDelay:Infinity});
    lines.on('error',fail);
    lines.on('line',line=>{
      if(fault)return;
      try{
        if(line.length>16*mib)throw Error('Excessive rtex packet');
        const msg=JSON.parse(line);
        if(!msg.event){
          if(!pending||!msg.reply)throw Error('Unexpected rtex reply');
          if(msg.reply===pending.cmd)pending.resolve(msg);
          else pending.reject(Error(pending.cmd+': '+line.slice(0,800)));
          pending=null;
          return;
        }
        if(msg.event==='LayoutUpdate'){
          const v=msg.versions;
          capture=null;
          if(msg.compile?.state==='Ok'&&Number.isSafeInteger(v?.layout_version)&&
             v.layout_version>=0&&typeof msg.pdf_fallback==='string'){
            const path=join(build,'bg','layout-'+v.layout_version+'.pdf');
            if(resolve(msg.pdf_fallback)===path)capture={...v,path};
          }
        }
        resources.register(msg.dl);
        for(const page of msg.pages_changed??[])resources.register(page.dl);
        // CompiledWithErrors can carry Converging without any further
        // passes. Batch consumers must fail now and allow the next edit.
        if(msg.event==='LayoutUpdate'&&(msg.compile?.state!=='Ok'||msg.convergence?.state!=='Converging')&&
          msg.versions.source_revision>=(layout?.versions.source_revision??0))layout=msg;
        if(msg.event==='Diagnostics')diagnostics=msg;
        if(msg.event==='PdfExported')exported=msg;
        if(notify)notify(msg);
        else{
          if(events.length>=256)throw Error('Too many unconsumed rtex events');
          events.push(msg);
        }
        const done=waiting?.check();
        if(done){waiting.resolve(done);waiting=null;}
      }catch(err){fail(err);}
    });
    function request(cmd,params={}){
      return new Promise((resolve,reject)=>{
        if(stopped||fault)throw fault??Error('rtex closed');
        if(pending)throw Error('Overlapping rtex commands');
        pending={cmd,resolve,reject};
        proc.stdin.write(JSON.stringify({cmd,...params})+'\n');
      });
    }
    async function until(check){
      if(stopped||fault)throw fault??Error('rtex closed');
      return check()||new Promise((resolve,reject)=>{waiting={check,resolve,reject};});
    }
    // Only serialize the command/ACK exchange for streaming edits. A clean
    // PDF export, in contrast, pins the source until the file is ready.
    function enqueue(operation,fn){
      const result=serial.then(async()=>{
        if(stopped||fault)throw fault??Error('rtex closed');
        return within(fn(),240000,operation).catch(async err=>{
          if(fault||err.message.startsWith('rtex timeout: '))await close();
          throw err;
        });
      });
      serial=result.catch(()=>{});
      return result;
    }
    revision=(await within(request('status'),45000,'status')).versions.source_revision;
    async function apply(next,stream,onEvent){
      checkSource(next);
      return enqueue(stream?'edit':'layout',async()=>{
        if(!stream&&next===source&&last)return last;
        notify=null;
        let edit;
        if(next!==source){
          const reply=await request('edit',{path:mainFile,...splice(source,next)});
          edit=reply.result;
          if(!Number.isSafeInteger(edit.source_revision)||edit.source_revision<=revision)
            throw Error('Invalid rtex edit revision');
          source=next;revision=edit.source_revision;
          last=null;
          await request('request_layout');
        }
        if(!stream){
          const frame=await until(()=>layout?.versions.source_revision===revision&&layout);
          if(frame.compile?.state!=='Ok'||frame.convergence?.state!=='Converged')
            throw Error('rtex layout failed: '+JSON.stringify(diagnostics??frame.convergence).slice(-1600));
          if(!events.includes(frame))events.push(frame);
        }
        const {spans}=await request('spans',{path:mainFile});
        if(!Array.isArray(spans))throw Error('Invalid rtex span reply');
        const result={events:events.splice(0),spans,revision,source,mainFile,edit};
        if(stream)notify=onEvent;
        else last=result;
        return result;
      });
    }
    function update(next){return apply(next,false);}
    // Events accumulated through ACK appear in result.events exactly once.
    // Later packets go directly to onEvent, until the next edit takes over.
    function edit(next,{onEvent}={}){return apply(next,true,onEvent);}
    async function layoutPdf(expected,version){
      const saved=capture;
      const valid=()=>!stopped&&saved&&saved===capture&&revision===expected&&
        saved.source_revision===expected&&saved.layout_version===version;
      if(!valid())throw Object.assign(Error('Expired layout PDF'),{code:'pdf_missing'});
      const canonical=await realpath(saved.path);
      if(canonical!==join(await realpath(root),'build','bg','layout-'+version+'.pdf'))
        throw Object.assign(Error('Invalid layout PDF path'),{code:'permission_denied'});
      const pdf=await bytes(canonical,64*mib);
      if(!valid())throw Object.assign(Error('Layout changed'),{code:'revision_mismatch'});
      if(pdf.toString('ascii',0,5)!=='%PDF-')throw Error('Invalid layout PDF');
      return pdf;
    }
    function exportPdf(expected){
      return enqueue('export_pdf',async()=>{
        if(expected!=null&&expected!==revision)
          throw Object.assign(Error('Source revision mismatch'),{code:'revision_mismatch'});
        const out=join(build,'folio-'+revision+'.pdf');
        await rm(out,{force:true});
        exported=null;
        const {job_id}=await request('export_pdf',{out});
        const done=await until(()=>exported?.job_id===job_id&&exported);
        const status=await request('status');
        if(status.versions.source_revision!==revision||done.status?.state!=='Ok'||done.converged!==true)
          throw Error('No converged PDF for current source revision');
        const pdf=await bytes(out,64*mib);
        if(pdf.toString('ascii',0,5)!=='%PDF-')throw Error('Invalid rtex PDF');
        return pdf;
      });
    }
    return {update,open:edit,edit,exportPdf,layoutPdf,close,getFont:resources.getFont,getTypeOneFont:resources.getTypeOneFont};
  }catch(err){await close();throw err;}
}
