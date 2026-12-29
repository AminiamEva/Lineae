// Local, opt-in rtex laboratory. Chromium talks to the Node process through
// Playwright's pipe. No HTTP service, user browser profile or network port.
import {createRequire} from 'node:module';
import {constants,statSync,readFileSync} from 'node:fs';
import {copyFile,mkdir} from 'node:fs/promises';
import {homedir} from 'node:os';
import {isAbsolute,join,extname} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {rtexRuntime,startRtex} from './folio-rtex-host.mjs';
import {nativeHostInvoke} from '../apps/web/folio/native-session.mjs';

// The portable launcher may live outside the project with node_modules.
// Resolve an existing installation explicitly. Never install on startup.
export function checkFolioRuntime({headless=false}={}){
  if(!String.prototype.isWellFormed)throw Error('Folio requires Node.js 20 or newer.');
  const entry=new URL('../apps/web/folio/index.html',import.meta.url);
  function check(path){
    const stat=statSync(path,{throwIfNoEntry:false});
    if(!stat?.isFile()||!stat.size)throw Error('Missing Folio file: '+path);
  }
  check(fileURLToPath(entry));
  for(const [,path] of readFileSync(entry,'utf8').matchAll(/\b(?:src|href)="(\.[^"]+)"/g))
    check(fileURLToPath(new URL(path,entry)));
  const root=process.env.LINEAE_PLAYWRIGHT_ROOT;
  if(root&&!isAbsolute(root))throw Error('LINEAE_PLAYWRIGHT_ROOT must be an absolute project folder.');
  const require=createRequire(root?join(root,'package.json'):import.meta.url);
  let chromium;
  try{({chromium}=require('playwright'));}
  catch(error){
    throw Error('Set LINEAE_PLAYWRIGHT_ROOT to the project containing node_modules/playwright.',{cause:error});
  }
  if(!headless)check(chromium.executablePath());
  return {entry,chromium,...rtexRuntime()};
}

async function confirmDocument(page,{mainFile,language}){
  return page.evaluate(({mainFile,zh})=>new Promise(resolve=>{
    const dialog=document.createElement('dialog'),form=document.createElement('form');
    const title=document.createElement('strong'),warning=document.createElement('p');
    const actions=document.createElement('div');
    title.textContent=mainFile;
    warning.textContent=zh?'LuaLaTeX 会在本机执行文档和项目中的代码。仅编译你信任的文件。':
      'LuaLaTeX runs document and project code on this computer. Only compile files you trust.';
    dialog.style.width='min(430px,90vw)';
    title.style.overflowWrap='anywhere';
    const finish=accepted=>{dialog.close();dialog.remove();resolve(accepted);};
    for(const [text,accepted] of [[zh?'取消':'Cancel',false],[zh?'信任并编译':'Trust and compile',true]]){
      const button=document.createElement('button');
      button.type='button';button.textContent=text;
      button.onclick=e=>{if(e.isTrusted)finish(accepted);};
      actions.append(button);
    }
    dialog.oncancel=e=>{e.preventDefault();finish(false);};
    form.append(title,warning,actions);dialog.append(form);document.body.append(dialog);
    dialog.showModal();
  }),{mainFile,zh:language?.startsWith('zh')});
}

// Playwright deletes its download directory with the browser context. Keep
// Folio's own document exports and never overwrite an existing user file.
async function retainDownload(download,folder){
  const name=download.suggestedFilename(),ext=extname(name);
  if(!/^blob:/.test(download.url())||!/^\.(?:tex|zip|pdf)$/i.test(ext))
    throw Error('Unexpected export type.');
  const file=await download.path();
  let stem=name.slice(0,-ext.length).replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').replace(/[. ]+$/,'')||'main';
  if(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem))stem='_'+stem;
  await mkdir(folder,{recursive:true});
  for(let i=0;i<10000;i++){
    const path=join(folder,stem+(i?' ('+i+')':'')+ext);
    try{
      await copyFile(file,path,constants.COPYFILE_EXCL);
      return path;
    }catch(error){if(error.code!=='EEXIST')throw error;}
  }
  throw Error('Too many exports with this filename.');
}

export async function launchFolio({headless=false,inspect=false,trust,
  downloadsDirectory=headless?null:join(homedir(),'Downloads','Lineae')}={}){
  if(trust!=null&&typeof trust!=='function')throw TypeError('Expected a document trust callback.');
  const {chromium}=checkFolioRuntime({headless});
  const entry=new URL('https://folio.invalid/folio/index.html');
  if(inspect)entry.search='?inspect';
  const browser=await chromium.launch({headless});
  let page,active,generation=0,closing;
  const hosts=new Set(),starting=new Set(),saving=new Set();
  function release(session){
    if(session===active)active=null;
    // pagehide and the browser close event can race. Retain the same
    // cleanup promise until the child process and scratch directory are gone.
    return session.closing??=session.invoke('native_tex_close',{sessionId:'local'})
      .finally(()=>hosts.delete(session));
  }
  function close(){
    if(!closing){
      generation++;
      closing=(async()=>{
        const released=await Promise.allSettled([...hosts].map(release));
        await Promise.allSettled([...saving]);
        try{await browser.close();}finally{await Promise.allSettled([...starting]);}
        const problem=released.find(r=>r.status==='rejected');
        if(problem)throw problem.reason;
      })();
    }
    return closing;
  }

  // Each new entry has its own approval and session identity. A changed
  // project resource restages the already approved document atomically.
  async function start(args,previous){
    const sequence=++generation;
    const mainFile=args.mainFile??previous?.mainFile??'main.tex';
    const files=(args.files??[]).filter(f=>f.path!==mainFile);
    const snapshot={...args,mainFile,files};
    if(!previous||previous.mainFile!==mainFile){
      const ok=trust?await trust(snapshot):await confirmDocument(page,snapshot);
      if(ok!==true){
        if(previous)throw Error('Compilation was not approved.');
        return null;
      }
    }
    const valid=()=>!closing&&sequence===generation&&(!previous||previous===active);
    if(!valid())throw Error('Document changed during approval.');
    const host=await startRtex({source:args.source,mainFile,files});
    const next={id:'folio-'+sequence,mainFile,packet:0,tail:Promise.resolve()};
    next.stamp=event=>({...event,lineaeSequence:++next.packet});
    next.invoke=nativeHostInvoke(host,({event})=>{
      if(active!==next||closing)return;
      const payload={sessionId:next.id,event:next.stamp(event)};
      next.tail=next.tail.then(()=>{
        if(active!==next||closing)return;
        // The event is JSON from rtex. Avoid wrapping every glyph, coordinate
        // and array in an individual Playwright protocol descriptor.
        return page.evaluate(json=>window.dispatchEvent(new CustomEvent('lineae-native-tex',
          {detail:JSON.parse(json)})),JSON.stringify(payload));
      }).catch(error=>{
        if(!closing&&active===next)console.error(error);
      });
    });
    hosts.add(next);
    try{
      if(!valid())throw Error('Document changed during startup.');
      const result=await next.invoke('native_tex_open',snapshot);
      if(!valid())throw Error('Document changed during compilation.');
      const old=active;
      active=next;
      // The new session is already live. An old process can take seconds
      // to exit mid-pass. Its cleanup must never invalidate this opening.
      // close() still joins unfinished releases through hosts.
      if(old)void release(old).catch(error=>console.warn('Previous Folio session cleanup failed',error));
      return {...result,sessionId:next.id};
    }catch(error){
      await release(next);
      throw error;
    }
  }
  async function invoke({frame},cmd,args){
    if(closing||frame!==page.mainFrame()||frame.url()!==entry.href)throw Error('Not the active Folio page.');
    const session=active;
    const opening=cmd==='native_tex_open';
    if(!opening&&(!session||args.sessionId!==session.id))throw Error('Stale native session.');
    if(opening||cmd==='native_tex_update'&&(args.files||args.mainFile)){
      const task=start(args,opening?null:session);
      starting.add(task);
      try{return JSON.stringify(await task);}finally{starting.delete(task);}
    }
    if(cmd==='native_tex_close')return release(session);
    const value=await session.invoke(cmd,{...args,sessionId:'local'});
    if(session!==active||closing)throw Error('Stale native session.');
    if(cmd==='native_tex_poll')return JSON.stringify(value.map(session.stamp));
    if(cmd==='native_tex_update')return JSON.stringify({...value,sessionId:session.id});
    // Use native Buffer and TypedArray codecs even for multi-MB CJK faces.
    if(Buffer.isBuffer(value))return value.toString('base64');
    if(Buffer.isBuffer(value?.bytes))return {...value,bytes:value.bytes.toString('base64')};
    return value;
  }

  try{
    page=await browser.newPage({offline:true,serviceWorkers:'block',viewport:headless?{width:1440,height:960}:null});
    if(downloadsDirectory)page.on('download',download=>{
      const save=retainDownload(download,downloadsDirectory).then(path=>({path}),reason=>{
        console.error('Could not save export',reason);
        return {error:reason.message};
      }).then(detail=>{
        if(!page.isClosed()&&page.url()===entry.href)
          return page.evaluate(data=>dispatchEvent(new CustomEvent('folio-download',{detail:data})),detail).catch(()=>{});
      }).finally(()=>saving.delete(save));
      saving.add(save);
    });
    await page.exposeBinding('__folioInvoke',invoke);
    await page.addInitScript(url=>{
      if(location.href!==url||top!==window)return;
      const decode=text=>{
        if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text);
        const binary=atob(text),bytes=new Uint8Array(binary.length);
        for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
        return bytes;
      };
      window.folioNative={
        windowOwner:'local',
        invoke(cmd,args){
          if(args.files)args={...args,files:args.files.map(f=>({path:f.path,bytes:Uint8Array.from(f.bytes)}))};
          return window.__folioInvoke(cmd,args).then(value=>{
            if(cmd==='native_tex_poll'||cmd==='native_tex_open'||cmd==='native_tex_update')
              return JSON.parse(value);
            if(cmd==='native_tex_type_one_font')return {...value,bytes:decode(value.bytes)};
            if(cmd==='native_tex_font'||cmd==='native_tex_pdf'||cmd==='native_tex_render_pdf')
              return decode(value);
            return value;
          });
        },
        async listen(name,callback){
          const receive=event=>callback({payload:event.detail});
          window.addEventListener(name,receive);
          return ()=>window.removeEventListener(name,receive);
        }
      };
    },entry.href);
    page.once('close',close);
    browser.once('disconnected',close);
    // Module workers cannot import the PDF renderer from file URLs.
    // Keep Chromium offline. Only serve packaged assets through the pipe.
    await page.context().route('**/*',route=>{
      const url=new URL(route.request().url());
      const app=/^\/folio\/(?:index\.html|folio\.js|(?:folio|formula|fonts|focus|find)\.css)$/;
      const brand=/^\/assets\/brand\/(?:lineae-icon\.svg|theme\.css)$/;
      const pdf=/^\/vendor\/pdfjs\/(?:legacy\/build|cmaps|standard_fonts)\/[a-zA-Z0-9_.-]+$/;
      if(url.origin!==entry.origin||!(
        app.test(url.pathname)||brand.test(url.pathname)||pdf.test(url.pathname)||
        url.pathname==='/vendor/mathlive/mathlive.min.js'))return route.abort();
      const path=fileURLToPath(new URL('../apps/web'+url.pathname,import.meta.url));
      if(!statSync(path,{throwIfNoEntry:false})?.isFile())return route.abort();
      const mime=path.endsWith('.mjs')?{contentType:'text/javascript'}:{};
      return route.fulfill({path,...mime});
    });
    await page.goto(entry.href);
    return {page,browser,close};
  }catch(error){
    await close();
    throw error;
  }
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    if(process.argv.includes('--check')){
      const {chromium,exe,bin,texdir}=checkFolioRuntime();
      console.log('Folio ready',chromium.executablePath(),exe,bin,texdir);
    }else{
      const {close}=await launchFolio();
      process.once('SIGINT',close);
      process.once('SIGTERM',close);
    }
  }catch(error){
    console.error(error.message);
    process.exitCode=1;
  }
}
