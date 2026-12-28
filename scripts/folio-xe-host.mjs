// Isolated CLI harness for trusted, fixed Xe Precision fixtures only. No
// listener or path-based document API. The product uses Tauri's Xe host.
import {spawn,spawnSync} from 'node:child_process';
import {statSync} from 'node:fs';
import {lstat,mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import {delimiter,dirname,isAbsolute,join,parse} from 'node:path';
import {tmpdir} from 'node:os';
import {projectPath} from '../apps/web/src/project/paths.mjs';

const mb=1024*1024,win=process.platform==='win32';
const error=(code,text)=>Object.assign(Error(text),{code});
const stale=()=>error('revision_mismatch','XeLaTeX snapshot changed.');

function checkedPath(name){
  try{
    if(projectPath(name)===name&&Buffer.byteLength(name)<=1024&&name.split('/').length<=32&&
        !/^(?:lineae-|export\.pdf(?:\/|$))/i.test(name)&&
        !name.split('/').some(p=>p.startsWith('.')||/^(clock\$|conin\$|conout\$|com0|lpt0) *(?:\.|$)/i.test(p)))return name;
  }catch{}
  throw error('project_path','Invalid project file path.');
}

function snapshot({source,mainFile='main.tex',files=[]}){
  if(!/\.tex$/i.test(checkedPath(mainFile)))throw error('project_main','Expected a .tex main file.');
  if(typeof source!=='string'||!source.isWellFormed()||source.includes('\0')||Buffer.byteLength(source)>2*mb)
    throw error('invalid_source','Expected UTF-8 TeX up to 2 MiB.');
  if(!Array.isArray(files)||files.length>512)throw error('project_limit','Too many files.');
  const names=new Set(),assets=[];
  let total=Buffer.byteLength(source);
  for(const {path,bytes} of files){
    const key=checkedPath(path).toLowerCase();
    if(names.has(key)||key===mainFile.toLowerCase()&&path!==mainFile)
      throw error('project_path','Duplicate project file.');
    names.add(key);
    if(path===mainFile)continue;
    if(!(bytes instanceof Uint8Array||Array.isArray(bytes))||bytes.length>16*mb||(total+=bytes.length)>64*mb)
      throw error('project_limit','Invalid project bytes.');
    assets.push({path,bytes:Buffer.from(bytes)});
  }
  names.add(mainFile.toLowerCase());
  if(names.size>512)throw error('project_limit','Too many files.');
  for(const path of names)for(const match of path.matchAll(/\//g))
    if(names.has(path.slice(0,match.index)))throw error('project_path','File and directory collision.');
  return {source,mainFile,files:assets};
}

function runtime(){
  const dirs=(process.env.PATH??'').split(delimiter).filter(p=>isAbsolute(p));
  const bin=dirs.find(p=>statSync(join(p,win?'xelatex.exe':'xelatex'),{throwIfNoEntry:false})?.isFile());
  if(!bin)throw error('tool_missing','Install XeLaTeX to run Xe Precision fixtures.');
  const tool=name=>join(bin,name+(win?'.exe':''));
  const version=spawnSync(tool('xelatex'),['--version'],{windowsHide:true,timeout:10000,encoding:'utf8'});
  if(version.status!==0)throw error('tool_missing','Cannot run XeLaTeX.');
  const flags=['-interaction=batchmode','-halt-on-error','-no-shell-escape','-no-parse-first-line','-output-directory=lineae-build'];
  if(version.stdout.includes('MiKTeX'))flags.push('-disable-installer');
  const env={...process.env,PATH:[bin,...dirs].join(delimiter),shell_escape:'f',openout_any:'p',openin_any:'r'};
  return {tool,flags,env};
}

async function file(path,max){
  const info=await lstat(path);
  if(!info.isFile()||info.size>max)throw error('xe_output','Invalid XeLaTeX output.');
  const bytes=await readFile(path);
  if(bytes.length>max)throw error('xe_output','Excessive XeLaTeX output.');
  return bytes;
}

async function compile(job,{tool,flags,env},signal){
  const {mainFile,source,files}=job;
  const root=await mkdtemp(join(tmpdir(),'lineae-xe-')),out=join(root,'lineae-build');
  const name=parse(mainFile).name;
  async function stage(path,bytes){
    const dest=join(root,path);
    await mkdir(dirname(dest),{recursive:true});
    await writeFile(dest,bytes,{flag:'wx'});
  }
  function run(exe,args,extra){
    signal.throwIfAborted();
    return new Promise((resolve,reject)=>{
      const child=spawn(tool(exe),args,{cwd:root,env:{...env,...extra},windowsHide:true,stdio:'ignore'});
      const stop=()=>{if(child.exitCode===null)child.kill();};
      signal.addEventListener('abort',stop,{once:true});
      child.once('error',reject);
      child.once('close',status=>{
        signal.removeEventListener('abort',stop);
        if(signal.aborted)reject(signal.reason);
        else if(status===0)resolve();
        else reject(error('xe_compile','XeLaTeX or BibTeX could not compile this snapshot.'));
      });
    });
  }
  try{
    await mkdir(out);
    await stage(mainFile,source);
    for(const {path,bytes} of files)await stage(path,bytes);
    // Match the desktop host's convergence rule. Neither auxiliary files
    // nor format dumps are safe to carry over from a different revision.
    let previous;
    for(let pass=1;pass<=5;pass++){
      await run('xelatex',[...flags,'./'+mainFile]);
      const aux=new Map();
      let remaining=16*mb;
      for(const path of await readdir(out)){
        if(!/\.(aux|out|toc|lof|lot|nav|snm)$/.test(path))continue;
        if(aux.size>=512)throw error('xe_aux','Too many auxiliary files.');
        const bytes=await file(join(out,path),remaining);
        remaining-=bytes.length;aux.set(path,bytes);
      }
      if(pass===1&&!files.some(f=>f.path===name+'.bbl')&&/^\\bibdata\{/m.test(aux.get(name+'.aux')?.toString())){
        const search='lineae-build'+delimiter;
        await run('bibtex',['lineae-build/'+name+'.aux'],{BIBINPUTS:search,BSTINPUTS:search});
      }
      if(pass>=3&&aux.size===previous.size&&[...aux].every(([p,b])=>previous.get(p)?.equals(b))){
        const bytes=await file(join(out,name+'.pdf'),64*mb);
        if(bytes.toString('ascii',0,5)!=='%PDF-')throw error('pdf_format','Invalid XeLaTeX PDF.');
        return new Uint8Array(bytes);
      }
      previous=aux;
    }
    throw error('xe_unstable','XeLaTeX cross-references did not converge.');
  }finally{
    await rm(root,{recursive:true,force:true,maxRetries:6,retryDelay:120});
  }
}

export function createXeHost({trust=()=>false}={}){
  let session,generation=0,tools;
  async function close(){
    generation++;
    const old=session;
    session=null;
    old?.pending?.cancel.abort(stale());
    await old?.pending?.done.catch(()=>{});
  }
  async function invoke(cmd,args={}){
    if(cmd==='native_tex_open'){
      if(args.xeLayout!==true)throw error('engine_mismatch','Expected the native XeLaTeX profile.');
      const job=snapshot(args);
      const task=close(),id=generation;
      await task;
      if(!await trust(job))return null;
      if(id!==generation)throw stale();
      const sessionId='xe-'+id;
      session={job,sessionId,revision:1};
      return {sessionId,sourceRevision:1,sourceSpans:{}};
    }
    const own=session;
    if(!own||args.sessionId!==own.sessionId)throw error('stale_session','Unknown XeLaTeX session.');
    if(cmd==='native_tex_close')return close();
    if(cmd==='native_tex_update'){
      const mainFile=args.mainFile??own.job.mainFile;
      if(!Array.isArray(args.files)||mainFile!==own.job.mainFile&&!args.files.some(f=>f.path===mainFile))
        throw error('project_main','XeLaTeX requires a complete snapshot.');
      own.job=snapshot({...args,mainFile});
      own.pending?.cancel.abort(stale());
      const sourceRevision=++own.revision;
      return {sourceRevision,editId:sourceRevision,routed:'snapshot',sourceSpans:{}};
    }
    if(cmd!=='native_tex_render_pdf')throw error('protocol','Unsupported XeLaTeX command.');
    if(args.sourceRevision!==own.revision)throw stale();
    if(!own.pending||own.pending.revision!==own.revision){
      const cancel=new AbortController(),job=own.job,previous=own.pending;
      const done=(async()=>{
        await previous?.done.catch(()=>{});
        cancel.signal.throwIfAborted();
        tools??=runtime();
        return compile(job,tools,AbortSignal.any([cancel.signal,AbortSignal.timeout(90000)]));
      })();
      own.pending={cancel,done,revision:own.revision};
    }
    const pending=own.pending;
    try{
      const bytes=await pending.done;
      if(session!==own||args.sourceRevision!==own.revision)throw stale();
      return bytes.slice();
    }catch(reason){
      if(own.pending===pending)own.pending=null;
      throw reason;
    }
  }
  return {invoke,close};
}
