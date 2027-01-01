import {nativeEventOrder,nativeLayoutDelivery} from '../src/typesetting/rtex/frame-stream.mjs';
import {completePageDeltas} from '../src/typesetting/rtex/page-deltas.mjs';
import {projectPath} from '../src/project/paths.mjs';
import {cjkFallback} from './cjk-fallback.mjs';

const problem=(code,message)=>Object.assign(new Error(message),{code});
const integer=n=>Number.isSafeInteger(n)&&n>=0;
const stale=()=>problem('revision_mismatch','The current document has no matching converged layout.');
const encoder=new TextEncoder();

// An explicitly supplied, already trusted local rtex harness uses the same
// event and revision checks as desktop. It owns one fixed project snapshot.
export function nativeHostInvoke(host,push){
  const id='local';
  let events=[],main,live=false,closed=false;
  const enqueue=event=>{
    if(closed)return;
    if(live)push({sessionId:id,event});
    else events.push(event);
  };
  async function invoke(cmd,args){
    switch(cmd){
      case 'native_tex_open':
      case 'native_tex_update':{
        if(cmd==='native_tex_open')main=args.mainFile;
        else if(args.files||args.mainFile)throw problem('project_main','Reopen the local host for changed dependencies.');
        // Open can stream too. A document with a TeX error must still have
        // a live revision and spans so a corrective edit can be sent.
        let early=[];
        const onEvent=event=>early?early.push(event):enqueue(event);
        const stream=cmd==='native_tex_open'?host.open:host.edit;
        const result=stream?await stream.call(host,args.source,{onEvent,spanPaths:args.spanPaths}):await host.update(args.source);
        if(result.source!==args.source||result.mainFile&&result.mainFile!==main)throw stale();
        for(const event of [...result.events,...early])enqueue(event);
        early=null;
        return {sessionId:id,sourceRevision:result.revision,sourceSpans:result.sourceSpans??{[main]:result.spans},
          routed:result.edit?.routed};
      }
      case 'native_tex_poll':
        live=Boolean(push&&args.liveEvents);
        return events.splice(0);
      case 'native_tex_font':return host.getFont(args.key);
      case 'native_tex_type_one_font':return host.getTypeOneFont(args.key);
      case 'native_tex_pdf':throw problem('pdf_unavailable','Local exports have no registered layout.');
      case 'native_tex_render_pdf':return host.exportPdf(args.sourceRevision);
      case 'native_tex_close':
        if(!closed){closed=true;events=[];return host.close();}
        return;
      default:throw problem('protocol','Unsupported rtex host command: '+cmd);
    }
  }
  if(!push)invoke.listen=async(name,receive)=>{
    push=payload=>receive({payload});
    return ()=>{live=false;push=null;};
  };
  return invoke;
}

// Blob/File objects are immutable. Byte buffers supplied by an adapter
// belong to its caller and may be reused while an earlier edit is pending.
export function snapshotAssets(assets,files,previous){
  const result=new Map();
  for(const [path,file] of assets??files?.map(f=>[f.path,f.bytes])??[]){
    if(result.has(path))throw problem('project_path','Duplicate TeX dependency.');
    let bytes=file;
    if(ArrayBuffer.isView(file))bytes=new Uint8Array(file.buffer,file.byteOffset,file.byteLength);
    else if(file instanceof ArrayBuffer)bytes=new Uint8Array(file);
    if(Array.isArray(bytes)||bytes instanceof Uint8Array){
      const old=previous?.get(path);
      bytes=old?.length===bytes.length&&bytes.every((b,i)=>b===old[i])?old:bytes.slice();
    }
    result.set(path,bytes);
  }
  return result;
}

const samePaths=(a,b)=>a.length===b.length&&a.every((path,i)=>path===b[i]);

export function sameAssets(a,b){
  return a.size===b.size&&[...a].every(([path,file])=>b.get(path)===file);
}

function displayPages(deltas,event){
  const {versions,pages_total:total}=event,changed=event.pages_changed??[];
  if(!integer(total)||!Array.isArray(changed)||changed.some(p=>!integer(p?.page)||p.page<1||p.page>total)||
      new Set(changed.map(p=>p.page)).size!==changed.length)
    throw problem('protocol','Invalid native page delta.');
  if(changed.every(p=>Array.isArray(p.dl?.lines))){
    try{return deltas.apply(event,-1);}
    catch(reason){if(reason.message!=='Native layout is missing page geometry')throw reason;}
  }
  // The PDF can still cover this revision. Drop the entire geometry chain
  // but retain its stamp so neither stale nor partial pages can seed edits.
  return deltas.apply({versions,pages_total:0,pages_changed:[]},-1);
}

export function pdfBytes(data){
  const pdf=new Uint8Array(data);
  if(String.fromCharCode(...pdf.subarray(0,5))!=='%PDF-')throw problem('pdf','Invalid native PDF response.');
  return pdf;
}

// The host takes byte arrays and project-relative paths only. Snapshot the
// map at edit time, but do not read/copy image bytes on source-only edits.
const sourceLimit=2*1024*1024;
function sourceBytes(source){
  if(source.length>sourceLimit)throw problem('invalid_source','TeX source exceeds 2 MiB.');
  const bytes=encoder.encode(source);
  if(bytes.length>sourceLimit)throw problem('invalid_source','TeX source exceeds 2 MiB.');
  return bytes;
}

// A chapter update needs a complete snapshot on the desktop wire. Reuse
// the immutable dependency bytes and replace only the active TeX buffer.
export async function projectFiles(job,previous,attachedSnapshot){
  const {source,mainFile,assets,path=mainFile}=job;
  if(!source.isWellFormed()||!job.entrySource.isWellFormed())
    throw problem('invalid_source','Incomplete Unicode in TeX source.');
  if(!/\.tex$/i.test(mainFile)||projectPath(mainFile)!==mainFile)throw problem('project_main','Invalid main TeX path.');
  if(attachedSnapshot){
    const snapshot=await attachedSnapshot(source,assets);
    if(snapshot.mainFile!==mainFile)throw problem('project_main','Invalid main TeX path.');
    // The standalone host can stage its built-in blank sheet. Keep source,
    // revision and editor bindings keyed to the unmodified manuscript.
    job.entrySource=snapshot.source??source;
    if(!job.entrySource.isWellFormed())throw problem('invalid_source','Incomplete Unicode in staged TeX.');
    job.dependencySignature=snapshot.dependencySignature;
    if(job.dependencySignature!=null&&previous?.dependencySignature===job.dependencySignature)return;
    return snapshot.files;
  }
  const chapter=path!==mainFile;
  if(previous&&mainFile===previous.mainFile&&sameAssets(assets,previous.assets)){
    if(!chapter){
      // At most three UTF-8 bytes per UTF-16 unit. Small source-only
      // updates can skip allocating a byte array just to check its size.
      if(source.length*3>sourceLimit)sourceBytes(source);
      return;
    }
    job.dependencies=previous.dependencies;
    if(source===previous.source)return;
    const bytes=sourceBytes(source);
    if(job.dependencies.size+bytes.length>64*1024*1024)
      throw problem('project_limit','Native TeX project exceeds the file or size limit.');
    return [...job.dependencies.files,{path,bytes:Array.from(bytes)}];
  }
  const bytes=sourceBytes(source);
  const paths=new Set([mainFile.toLowerCase()]);
  let total=bytes.length;
  if(chapter){
    if(!/\.tex$/i.test(path)||projectPath(path)!==path||paths.has(path.toLowerCase()))
      throw problem('project_path','Invalid chapter TeX path.');
    paths.add(path.toLowerCase());
    total+=sourceBytes(job.entrySource).length;
  }
  for(const [path,file] of assets){
    if(path===mainFile)continue;
    if(projectPath(path)!==path||paths.has(path.toLowerCase()))throw problem('project_path','Invalid or duplicate asset path.');
    paths.add(path.toLowerCase());
    const size=file.size??file.length;
    total+=size;
    if(!integer(size)||size>16*1024*1024||total>64*1024*1024||paths.size>512)
      throw problem('project_limit','Native TeX project exceeds the file or size limit.');
  }
  const files=[];
  for(const [path,file] of assets){
    if(path===mainFile)continue;
    const data=file.arrayBuffer?new Uint8Array(await file.arrayBuffer()):file;
    files.push({path,bytes:Array.from(data)});
  }
  if(chapter){
    job.dependencies={files,size:total-bytes.length};
    return [...files,{path,bytes:Array.from(bytes)}];
  }
  // Rust requires the new entry in a snapshot when the main path changes.
  if(previous&&mainFile!==previous.mainFile)files.push({path:mainFile,bytes:Array.from(bytes)});
  return files;
}

/**
 * One instance per trusted project. Native sourceRevision is local to a
 * session and may restart at 1. revision belongs to Folio's manuscript.
 * update resolves to the converged frame or null when superseded/unavailable.
 */
export function createNativeSession(options={}){
  const {host,language='en',onFrame=()=>{},onWarm=()=>{},onStatus=()=>{},onError=()=>{}}=options;
  const entry=options.entry&&{...options.entry};
  if(entry&&(typeof entry.source!=='string'||typeof entry.mainFile!=='string'||entry.mainFile===entry.path||options.attachedSnapshot))
    throw problem('project_main','Invalid chapter compilation entry.');
  const desktop=globalThis.window;
  const invoke=options.invoke??(host?nativeHostInvoke(host):desktop?.__TAURI__?.core?.invoke);
  const listen=options.listen??invoke?.listen??(options.invoke||host?null:desktop?.__TAURI__?.event?.listen);
  const windowOwner=options.windowOwner??desktop?.__LINEAE_TEX_WINDOW__;
  const available=typeof invoke==='function'&&!!(options.invoke||host||windowOwner);
  let session=null,wanted=null,sent=null,current=null,working=null,unlisten=null;
  let stopped=false,closing=null;

  function fail(reason,job=wanted){
    if(closing||job!==wanted)return;
    current=null;
    job?.finish(null);
    onStatus('error',job?.revision);
    onError(typeof reason==='string'?problem('native_tex',reason):reason,job?.revision);
  }
  function terminal(reason){
    stopped=true;
    fail(reason);
  }
  function release(id){
    return invoke('native_tex_close',{sessionId:id}).catch(error=>{
      if(error?.code!=='stale_session')onError(error,wanted?.revision);
    });
  }

  function frame(ctx,event,base){
    const {job,sourceRevision,spansByPath}=ctx.binding;
    const {source,revision,mainFile,path}=job;
    const {layout,pages}=base;
    const result={
      source,revision,mainFile,path,sessionId:ctx.id,sourceRevision,spansByPath,sourceSpans:spansByPath[path]??[],
      layoutVersion:layout.versions.layout_version,event,layout,pages,
      isCurrent:()=>!stopped&&ctx===session&&job===wanted&&
        (event===layout?current===result:!job.done&&ctx.base===base),
      getPdf:()=>readPdf(result,true),
      getFont:key=>invoke('native_tex_font',{sessionId:ctx.id,key}),
      getTypeOneFont:key=>invoke('native_tex_type_one_font',{sessionId:ctx.id,key})
    };
    return result;
  }
  function publish(ctx){
    const {job,sourceRevision}=ctx.binding;
    if(job!==wanted||ctx.base?.layout.versions.source_revision!==sourceRevision)return;
    const next=frame(ctx,ctx.base.layout,ctx.base);
    current=next;
    job.finish(next);
    onStatus('ready',job.revision);
    if(next.isCurrent())onFrame(next);
  }
  function receive(ctx,event){
    if(ctx!==session||stopped)return;
    if(event.event==='SessionFailure')return terminal(event.failure);
    if(ctx.hold){
      if(ctx.hold.length>=256)return terminal(problem('event_overflow','Too many pending TeX events.'));
      ctx.hold.push(event);
      return;
    }
    if(event.event==='Diagnostics'){ctx.diagnostics=event.items??[];return;}
    const full=event.event==='LayoutUpdate';
    if(!full&&event.event!=='ParagraphUpdate')return;
    const {job,sourceRevision}=ctx.binding,stamp=event.versions;
    if(!integer(stamp?.source_revision)||!integer(stamp.layout_version))
      return terminal(problem('protocol','Missing native layout stamp.'));
    const latest=job===wanted&&stamp.source_revision===sourceRevision;
    const notes=full?ctx.diagnostics.splice(0).concat(event.diagnostics??[]):event.diagnostics??[];
    const error=notes.find(item=>item.severity==='error');
    if(!full){
      if(!latest||job.done||!ctx.base?.pages.size||event.status!=='ok'||error||
        sourceRevision<=ctx.base.layout.versions.source_revision)return;
      onWarm(frame(ctx,event,ctx.base));
      return;
    }
    if(!ctx.deltas.accepts(stamp))return;
    // rtex can omit unchanged pages after CompiledWithErrors, including
    // on the first edit. Keep the delta chain private even for that pass.
    // Failed has no layout and must not clear a previous delta base.
    const state=event.compile?.state;
    let pages;
    if(state==='Ok'||state==='CompiledWithErrors'){
      try{pages=displayPages(ctx.deltas,event);}
      catch(reason){terminal(reason);return;}
    }
    if(state!=='Ok'||error||event.status==='error'){
      if(latest)fail(problem('compile',error?.message??event.compile?.message??'LuaLaTeX compilation failed.'),job);
      return;
    }
    if(!pages)return;
    if(event.convergence?.state!=='Converged'){
      if(latest&&event.convergence?.state==='PassLimitReached')
        fail(problem('convergence','LuaLaTeX did not converge.'),job);
      return;
    }
    ctx.base={layout:event,pages};
    if(latest)publish(ctx);
  }
  function drainHeld(ctx){
    const held=ctx.hold??[];
    ctx.hold=null;
    for(const event of held)receive(ctx,event);
  }

  function connect(id){
    const ctx={id,deltas:completePageDeltas(),diagnostics:[],live:false};
    ctx.delivery=nativeLayoutDelivery({session:()=>id,invoke,deliver:event=>receive(ctx,event),
      fail:reason=>{if(session===ctx)terminal(reason);}});
    ctx.order=nativeEventOrder(ctx.delivery.accept,()=>terminal(problem('event_overflow','Missing native TeX events.')));
    return ctx;
  }
  function disconnect(){
    if(!session)return;
    clearTimeout(session.timer);
    session.order.reset();session.delivery.reset();
    session=null;
  }
  async function poll(ctx){
    if(stopped||session!==ctx||ctx.polling||ctx.live)return;
    clearTimeout(ctx.timer);
    ctx.polling=true;
    try{
      const events=await invoke('native_tex_poll',{sessionId:ctx.id,liveEvents:!!unlisten});
      if(stopped||session!==ctx)return;
      for(const event of events)ctx.order.accept(event);
      ctx.live=!!unlisten;
    }catch(reason){
      if(session===ctx&&!ctx.hold)terminal(reason);
    }finally{
      ctx.polling=false;
      // Real Tauri switches to pushed lineae-native-tex events in one poll.
      // Only non-push hosts need another read while a layout is outstanding.
      if(session===ctx&&!ctx.live&&!stopped&&!wanted.done)
        ctx.timer=setTimeout(()=>poll(ctx),80);
    }
  }

  async function send(job){
    const previous=session?.binding.job;
    const files=await projectFiles(job,previous,options.attachedSnapshot);
    if(stopped||wanted!==job)return;
    if(previous&&!files&&previous.source===job.source&&previous.entrySource===job.entrySource&&
       samePaths(previous.spanPaths,job.spanPaths)&&session.base?.layout.versions.source_revision===session.binding.sourceRevision){
      session.binding.job=job;
      publish(session);
      return;
    }
    const old=session;
    if(!old&&listen&&!unlisten){
      try{
        unlisten=await listen('lineae-native-tex',({payload})=>{
          if(!stopped&&session&&payload?.sessionId===session.id)session.order.accept(payload.event);
        });
      }catch{/* Older WebViews lack the event bridge. */}
      if(stopped||wanted!==job)return;
    }
    if(old)old.hold=[];
    const {entrySource,mainFile,spanPaths}=job;
    const fallback=job.path===mainFile&&entrySource===job.source&&cjkFallback(entrySource,false);
    const args={source:fallback?fallback.stage(entrySource):entrySource,files,spanPaths};
    let reply;
    try{
      reply=old?await invoke('native_tex_update',{...args,sessionId:old.id,language,
        mainFile:previous.mainFile===mainFile?undefined:mainFile}):
        await invoke('native_tex_open',{...args,mainFile,windowOwner,language,xeLayout:false});
    }catch(reason){
      if(!old||['session_closed','stale_session','protocol','engine_io','engine_exit','timeout'].includes(reason?.code)){
        if(old)old.hold=null;
        return terminal(reason);
      }
      // A rejected edit leaves the old binding active. Its final deltas
      // still seed the next accepted edit, even though it cannot publish.
      drainHeld(old);
      if(stopped)return;
      throw reason;
    }
    if(stopped){
      if(reply?.sessionId&&reply.sessionId!==old?.id)await release(reply.sessionId);
      return;
    }
    if(!old&&!reply){
      stopped=true;wanted.finish(null);onStatus('declined',wanted.revision);
      return;
    }
    const id=reply?.sessionId??old?.id;
    if(!id||!integer(reply?.sourceRevision))return terminal(problem('protocol','Invalid native TeX response.'));
    if(old?.id!==id){disconnect();session=connect(id);}
    const ctx=session;
    const spans=reply.sourceSpans??{};
    const spansByPath=fallback&&spans[mainFile]?{...spans,[mainFile]:fallback.restore(spans[mainFile])}:spans;
    ctx.binding={job,sourceRevision:reply.sourceRevision,spansByPath};
    drainHeld(ctx);
    void poll(ctx);
  }

  function update({source,revision,mainFile:path='main.tex',assets,files,spanPaths=[path]}){
    if(!available){onStatus('unavailable',revision);return Promise.resolve(null);}
    if(stopped||revision<wanted?.revision)return Promise.resolve(null);
    if(!integer(revision)||typeof source!=='string')throw TypeError('Expected document source and revision.');
    if(entry&&entry.path!==path)
      throw problem('project_path','The active chapter does not match the project snapshot.');
    const mainFile=entry?.mainFile??path,entrySource=entry?.source??source;
    const snapshot=snapshotAssets(assets,files,wanted?.assets);
    if(wanted&&revision===wanted.revision&&wanted.source===source&&wanted.mainFile===mainFile&&
       samePaths(wanted.spanPaths,spanPaths)&&sameAssets(wanted.assets,snapshot))
      return wanted.promise;
    current=null;
    wanted?.finish(null);
    const job={source,revision,mainFile,entrySource,path,assets:snapshot,spanPaths:[...spanPaths]};
    job.promise=new Promise(resolve=>{job.finish=value=>{job.done=true;resolve(value);};});
    wanted=job;
    onStatus(session?'updating':'opening',revision);
    if(!working)working=Promise.resolve().then(async()=>{
      try{
        while(!stopped&&sent!==wanted){
          sent=wanted;
          try{await send(sent);}catch(reason){fail(reason,sent);}
        }
      }finally{working=null;}
    });
    return job.promise;
  }

  async function readPdf(saved,preferRegistered){
    if(saved!==current||!saved.isCurrent())throw stale();
    const args={sessionId:saved.sessionId,sourceRevision:saved.sourceRevision};
    if(preferRegistered&&saved.layout.pdf_fallback_registered){
      // The standalone Node bridge also imports this module, but ships only
      // the transport. Keep the source parser on the bundled browser path.
      const {cropsOutputPage}=await import('../src/typesetting/rtex/project-snapshot.mjs');
      if(!saved.isCurrent())throw stale();
      if(cropsOutputPage(entry?.source??saved.source))return readPdf(saved,false);
      try{
        const data=await invoke('native_tex_pdf',{...args,layoutVersion:saved.layoutVersion});
        if(!saved.isCurrent())throw stale();
        return {bytes:pdfBytes(data),registered:true};
      }catch(reason){
        // Expired captures can be replaced by a clean read-only PDF. Never
        // retry a stale session, denied access or a rejected resource path.
        if(!saved.isCurrent())throw stale();
        if(reason?.code&&!['pdf','pdf_unavailable','pdf_missing','pdf_io','pdf_format'].includes(reason.code))throw reason;
      }
    }
    const data=await invoke('native_tex_render_pdf',args);
    if(!saved.isCurrent())throw stale();
    return {bytes:pdfBytes(data),registered:false};
  }
  async function exportPdf(revision){
    const saved=current;
    if(!saved||saved.revision!==revision)throw stale();
    return (await readPdf(saved,false)).bytes;
  }
  function close(){
    if(!closing){
      stopped=true;current=null;
      wanted?.finish(null);
      const id=session?.id;
      disconnect();
      closing=Promise.all([working,id||host?release(id??'local'):null]).then(async()=>{
        await unlisten?.();
        onStatus('closed',wanted?.revision);
      });
    }
    return closing;
  }
  return {available,update,exportPdf,close,get current(){return current;}};
}
