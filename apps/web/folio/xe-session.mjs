import {projectFiles,sameAssets,pdfBytes} from './native-session.mjs';

const failure=(code,message)=>Object.assign(new Error(message),{code});
const stale=()=>failure('revision_mismatch','No current XeLaTeX layout for this revision.');
const valid=n=>Number.isSafeInteger(n)&&n>=0;

// Xe sessions consume full, revision-frozen project snapshots. Unlike the
// Lua stream, no event poll or background LayoutUpdate follows an ACK.
export function createXeSession(options={}){
  const {language='en',attachedSnapshot,blankSource,projectSource,
    onStatus=()=>{},onFrame=()=>{},onError=()=>{}}=options;
  const invoke=options.invoke??globalThis.window?.__TAURI__?.core?.invoke;
  const windowOwner=options.windowOwner??globalThis.window?.__LINEAE_TEX_WINDOW__;
  const available=typeof invoke==='function'&&!!(options.invoke||windowOwner);
  let id,stamp,entry,dependencies,current,output,wanted,sent,working,closing,stopped=false;
  const cache=new Map();
  const live=job=>!stopped&&job===wanted;

  async function release(sessionId){
    try{await invoke('native_tex_close',{sessionId});}
    catch(reason){if(reason?.code!=='stale_session')onError(reason,wanted?.revision);}
  }

  async function stage(source,mainFile,files){
    const opening=!id;
    // Rust requires a matching main-file entry only when switching roots.
    if(!opening&&entry!==mainFile)
      files=[...files,{path:mainFile,bytes:Array.from(new TextEncoder().encode(source))}];
    const args={source,mainFile,files};
    const reply=opening
      ?await invoke('native_tex_open',{...args,windowOwner,language,xeLayout:true})
      :await invoke('native_tex_update',{...args,sessionId:id});
    if(stopped){
      if(opening&&reply?.sessionId)await release(reply.sessionId);
      return;
    }
    if(opening&&!reply){
      stopped=true;wanted.finish(null);onStatus('declined',wanted.revision);
      return;
    }
    if(opening)id=reply.sessionId;
    if(!id||reply?.sessionId&&reply.sessionId!==id||!valid(reply?.sourceRevision)||reply.sourceRevision<=stamp)
      throw failure('protocol','Unexpected XeLaTeX snapshot acknowledgement.');
    stamp=reply.sourceRevision;
    entry=mainFile;
  }

  async function render(){
    const bytes=await invoke('native_tex_render_pdf',{sessionId:id,sourceRevision:stamp});
    return pdfBytes(bytes);
  }

  // Cache only complete pairs from this exact dependency set. Two states
  // allow undo and redo without retaining the history of a large project.
  function remember(source,pair){
    const size=record=>record.bytes.byteLength+(record.observed?.byteLength??0);
    cache.delete(source);
    cache.set(source,pair);
    let remaining=[...cache.values()].reduce((n,record)=>n+size(record),0);
    while(cache.size>2||remaining>32*1024*1024){
      const oldest=cache.keys().next().value;
      remaining-=size(cache.get(oldest));
      cache.delete(oldest);
    }
  }

  async function run(job){
    const {source,revision,mainFile,assets}=job;
    const previous=dependencies?.mainFile===mainFile&&
      (!attachedSnapshot||dependencies.dependencySignature!=null)?dependencies:null;
    const staged=await projectFiles(job,previous,attachedSnapshot);
    if(!live(job))return;
    if(staged)cache.clear();
    const files=staged??previous.files;
    dependencies={mainFile,assets,files,dependencySignature:job.dependencySignature};

    // A genuinely empty document can have no shipout. Its temporary blank
    // sheet must never become the authored source or feed dependency lookup.
    const clean=blankSource?.(source)??source;
    let pair=cache.get(source);
    await stage(clean,mainFile,files);
    if(!live(job))return;
    if(!pair){
      const bytes=await render();
      if(!live(job))return;
      let observed=null;
      // Use the already trusted dependency set, including for the observation
      // pass. Its annotations never enter the document or the export bytes.
      const projected=projectSource?.(source);
      if(projected&&projected!==clean){
        const before=stamp;
        try{
          await stage(projected,mainFile,files);
          if(!live(job))return;
          observed=await render();
        }catch(reason){
          // A projection may not compile even if the real document does.
          // Do not turn a trust, session or protocol error into success.
          if(!['xe_compile','xe_unstable','invalid_source','project_limit','pdf','pdf_format','pdf_limit']
              .includes(reason?.code))throw reason;
        }finally{
          if(!stopped&&stamp!==before)await stage(clean,mainFile,files);
        }
        if(!live(job))return;
      }
      pair={bytes,observed};
    }
    remember(source,pair);
    // PDF.js transfers its input buffers. Keep the original clean output
    // private so even the active viewer cannot detach an export or undo.
    output=pair.bytes;
    const frame={source,revision,mainFile,sessionId:id,sourceRevision:stamp,
      bytes:pair.bytes.slice(),observed:pair.observed?.slice()??null,
      isCurrent:()=>live(job)&&frame===current};
    current=frame;
    job.finish(frame);
    onStatus('ready',revision);
    if(frame.isCurrent())onFrame(frame);
  }

  function update({source,revision,mainFile='main.tex',assets,files}){
    if(!available){onStatus('unavailable',revision);return Promise.resolve(null);}
    if(stopped||revision<wanted?.revision)return Promise.resolve(null);
    if(!valid(revision)||typeof source!=='string')throw TypeError('Expected document source and revision.');
    const snapshot=new Map(assets??files?.map(f=>[f.path,f.bytes]));
    // Blobs are immutable. Snapshot mutable caller buffers before yielding.
    for(const [path,file] of snapshot){
      if(!ArrayBuffer.isView(file)&&!Array.isArray(file))continue;
      const bytes=Array.isArray(file)?file:new Uint8Array(file.buffer,file.byteOffset,file.byteLength);
      const old=wanted?.assets.get(path);
      const unchanged=old?.length===bytes.length&&bytes.every((b,i)=>b===old[i]);
      snapshot.set(path,unchanged?old:bytes.slice());
    }
    if(wanted&&revision===wanted.revision&&source===wanted.source&&mainFile===wanted.mainFile&&
       sameAssets(snapshot,wanted.assets))return wanted.promise;
    wanted?.finish(null);
    current=null;output=null;
    const job={source,revision,mainFile,assets:snapshot};
    job.promise=new Promise(resolve=>{job.finish=resolve;});
    wanted=job;
    onStatus(id?'updating':'opening',revision);
    if(!working)working=Promise.resolve().then(async()=>{
      try{
        while(!stopped&&sent!==wanted){
          sent=wanted;
          try{await run(sent);}
          catch(reason){
            if(!live(sent))continue;
            sent.finish(null);
            onStatus('error',sent.revision);
            onError(reason,sent.revision);
          }
        }
      }finally{working=null;}
    });
    return job.promise;
  }
  async function exportPdf(revision){
    if(!current?.isCurrent()||current.revision!==revision)throw stale();
    return output.slice();
  }
  function close(){
    if(!closing){
      stopped=true;current=null;output=null;dependencies=null;cache.clear();
      wanted?.finish(null);
      closing=Promise.all([working,id&&release(id)]).then(()=>onStatus('closed',wanted?.revision));
    }
    return closing;
  }
  return {available,update,exportPdf,close,get current(){return current;}};
}
