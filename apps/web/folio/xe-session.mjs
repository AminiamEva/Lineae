import {xeEntryProbe} from './xe-source.mjs';
import {cjkFallback} from './cjk-fallback.mjs';
import {projectFiles,sameAssets,snapshotAssets,pdfBytes} from './native-session.mjs';

const failure=(code,message)=>Object.assign(new Error(message),{code});
const stale=()=>failure('revision_mismatch','No current XeLaTeX layout for this revision.');
const valid=n=>Number.isSafeInteger(n)&&n>=0;

// Legacy one-sheet packets begin with the clean page length. A zero tag
// introduces a counted sequence of clean/observed pairs. Never publish a
// prefix of a truncated revision or an unpaired page.
export function xePacket(bytes){
  if(bytes.length<4)return;
  const header=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
  const first=header.getUint32(0,true);
  if(first){
    if(first+4>=bytes.length)return;
    return [{clean:bytes.subarray(4,4+first),probe:bytes.subarray(4+first)}];
  }
  if(bytes.length<8)return;
  const count=header.getUint32(4,true);
  if(count<2||count>32)return;
  const pages=[];
  let pos=8;
  for(let i=0;i<count;i++){
    if(pos+8>bytes.length)return;
    const a=header.getUint32(pos,true),b=header.getUint32(pos+4,true);
    pos+=8;
    if(!a||!b||pos+a+b>bytes.length)return;
    pages.push({clean:bytes.subarray(pos,pos+a),probe:bytes.subarray(pos+a,pos+a+b)});
    pos+=a+b;
  }
  if(pos===bytes.length)return pages;
}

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
  const chapter=options.entry&&{...options.entry};
  if(chapter&&(typeof chapter.source!=='string'||typeof chapter.mainFile!=='string'||
     chapter.mainFile===chapter.path||attachedSnapshot))
    throw failure('project_main','Invalid chapter compilation entry.');
  const entryProbe=chapter&&xeEntryProbe(chapter.source);
  const live=job=>!stopped&&job===wanted;

  // One resident request plus the newest queued edit. Never queue input
  // behind a full PDF job, and never let XDV become the export snapshot.
  let resident,queued,overLimit=false;
  function requestPage(job){
    if(chapter||job.fallback||!options.xeLive||overLimit||!id||job.mainFile!==entry||job.assets.size||job.requested||
       job.source.length>96*1024||!job.source.isWellFormed()||cache.has(job.source))return;
    job.requested=true;
    queued=job;
    if(resident)return;
    resident=Promise.resolve().then(async()=>{
      while(queued&&!stopped){
        const request=queued;
        queued=null;
        if(!live(request))continue;
        const {source,mainFile,revision}=request;
        const sessionId=id;
        request.page=Promise.resolve().then(async()=>{
          const data=await invoke('native_tex_xe_page',{sessionId,mainFile,source});
          const pages=xePacket(new Uint8Array(data));
          if(pages)return {pages,font:key=>invoke('native_tex_font',{sessionId,key})};
        }).catch(()=>null); // Unsupported input always has the full route.
        const page=await request.page;
        const isCurrent=()=>live(request)&&!current&&!request.failed;
        if(page&&isCurrent())options.onWarm?.({source,mainFile,revision,sessionId,page,isCurrent});
      }
    }).finally(()=>{resident=null;});
  }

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

  // A superseded full pass owns two private process trees. A cancellation
  // targets the acknowledged revision, never the resident writing context.
  let rendering;
  async function supersede(){
    if(rendering==null)return;
    const sourceRevision=rendering;
    rendering=null;
    try{await invoke('native_tex_xe_cancel',{sessionId:id,sourceRevision});}
    catch{} // Older hosts still reject stale results at publication.
  }

  async function render(xeProbe){
    const args={sessionId:id,sourceRevision:stamp,xeEditing:true};
    if(xeProbe)args.xeProbe=chapter?{entrySource:entryProbe,path:chapter.path,source:xeProbe}:xeProbe;
    let data;
    if(options.xeLive)rendering=stamp;
    try{data=await invoke('native_tex_render_pdf',args);}
    catch(e){
      // A projection can exceed a source or project limit independently.
      if(!live(sent)||!xeProbe||!['invalid_source','project_limit'].includes(e?.code))throw e;
      return {...await render(),observed:null};
    }finally{rendering=null;}
    const raw=new Uint8Array(data);
    // A single PDF identifies an older transport. It has no pair header.
    if(!xeProbe||raw[0]===37&&raw[1]===80&&raw[2]===68&&raw[3]===70)
      return {bytes:pdfBytes(raw)};
    if(raw.length<4)throw failure('pdf','Truncated XeLaTeX PDF response.');
    const end=4+new DataView(raw.buffer).getUint32(0,true);
    if(end>raw.length)throw failure('protocol','Invalid XeLaTeX PDF length.');
    const bytes=pdfBytes(raw.subarray(4,end));
    let observed=null;
    // A corrupt observation has no authority over the verified clean PDF.
    // Keep read-only paper, as for an observation that did not compile.
    if(end<raw.length){
      try{observed=pdfBytes(raw.subarray(end));}
      catch(error){if(error.code!=='pdf')throw error;}
    }
    return {bytes,observed};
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
    if(!previous||!sameAssets(assets,previous.assets)||staged&&!chapter)cache.clear();
    const files=staged??previous.files;
    dependencies={mainFile,source,assets,files,dependencies:job.dependencies,dependencySignature:job.dependencySignature};

    // A genuinely empty document can have no shipout. Its temporary blank
    // sheet must never become the authored source or feed dependency lookup.
    const {fallback}=job;
    const stageFonts=text=>text&&fallback?fallback.stage(text):text;
    const clean=chapter?.source??stageFonts(blankSource?.(source,job.doc)??source);
    let pair=cache.get(source);
    await stage(clean,mainFile,files);
    if(!live(job))return;
    requestPage(job);
    if(!pair){
      const projected=chapter&&!entryProbe?null:stageFonts(projectSource?.(source,job.doc,!!chapter));
      const probe=projected!==(chapter?source:clean)?projected:null;
      const result=await render(probe);
      if(!live(job))return;
      let observed=result.observed??null;
      // Compatibility with a single-PDF host. A framed empty observation
      // is a deliberate read-only result and must never trigger a retry.
      if(probe&&result.observed===undefined){
        const before=stamp;
        try{
          const observedFiles=chapter?files.map(f=>f.path===chapter.path?
            {path:f.path,bytes:Array.from(new TextEncoder().encode(projected))}:f):files;
          await stage(chapter?entryProbe:projected,mainFile,observedFiles);
          if(!live(job))return;
          observed=(await render()).bytes;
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
      pair={bytes:result.bytes,observed};
    }
    remember(source,pair);
    // PDF.js transfers its input buffers. Keep the original clean output
    // private so even the active viewer cannot detach an export or undo.
    output=pair.bytes;
    const frame={source,revision,mainFile,sessionId:id,sourceRevision:stamp,proof:job.page,
      pageCount:count=>{if(frame.isCurrent())overLimit=count>32;},
      bytes:pair.bytes.slice(),observed:pair.observed?.slice()??null,
      isCurrent:()=>live(job)&&frame===current};
    current=frame;
    job.finish(frame);
    onStatus('ready',revision);
    if(frame.isCurrent())onFrame(frame);
  }

  let timer;
  function update({source,doc,revision,mainFile:path='main.tex',assets,files}){
    if(!available){onStatus('unavailable',revision);return Promise.resolve(null);}
    if(stopped||revision<wanted?.revision)return Promise.resolve(null);
    if(!valid(revision)||typeof source!=='string')throw TypeError('Expected document source and revision.');
    if(chapter&&chapter.path!==path)throw failure('project_main','Active chapter changed.');
    const mainFile=chapter?.mainFile??path;
    const snapshot=snapshotAssets(assets,files,wanted?.assets);
    if(wanted&&revision===wanted.revision&&source===wanted.source&&mainFile===wanted.mainFile&&
       sameAssets(snapshot,wanted.assets))return wanted.promise;
    wanted?.finish(null);
    current=null;output=null;
    const job={source,doc,revision,mainFile,path,entrySource:chapter?.source??source,assets:snapshot,
      fallback:!chapter&&cjkFallback(source,true)};
    job.promise=new Promise(resolve=>{job.finish=resolve;});
    wanted=job;
    requestPage(job);
    onStatus(id?'updating':'opening',revision);
    clearTimeout(timer);
    timer=null;
    // Keep coalescing keystrokes while the previous process exits. An
    // old drain finishing early must not bypass the existing typing delay.
    if(id&&!cache.has(source)&&(!working||options.xeLive))timer=setTimeout(drain,120);
    else if(!working)drain();
    void supersede();
    return job.promise;
  }
  function drain(){
    timer=null;
    if(working)return;
    working=Promise.resolve().then(async()=>{
      try{
        while(!stopped&&!timer&&sent!==wanted){
          sent=wanted;
          try{await run(sent);}
          catch(reason){
            if(!live(sent))continue;
            sent.failed=true;
            sent.finish(null);
            onStatus('error',sent.revision);
            onError(reason,sent.revision);
          }
        }
      }finally{working=null;}
    });
  }
  async function exportPdf(revision){
    if(!current?.isCurrent()||current.revision!==revision)throw stale();
    return output.slice();
  }
  function close(){
    if(!closing){
      clearTimeout(timer);
      stopped=true;current=null;output=null;dependencies=null;cache.clear();
      wanted?.finish(null);
      queued=null;
      closing=Promise.all([working,resident,id&&release(id)]).then(()=>onStatus('closed',wanted?.revision));
    }
    return closing;
  }
  return {available,update,exportPdf,close,get current(){return current;}};
}
