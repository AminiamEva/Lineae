import {nativeEventOrder,nativeLayoutDelivery} from '../src/typesetting/rtex/frame-stream.mjs';
import {completePageDeltas} from '../src/typesetting/rtex/page-deltas.mjs';
import {projectPath} from '../src/project/paths.mjs';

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
    if(event.event==='LayoutUpdate'&&event.pdf_fallback){
      const {pdf_fallback,...data}=event;
      event=host.layoutPdf?{...data,pdf_fallback_registered:true}:{...data,pdf_fallback:true};
    }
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
        const result=stream?await stream.call(host,args.source,{onEvent}):await host.update(args.source);
        if(result.source!==args.source||result.mainFile&&result.mainFile!==main)throw stale();
        for(const event of [...result.events,...early])enqueue(event);
        early=null;
        return {sessionId:id,sourceRevision:result.revision,sourceSpans:{[main]:result.spans},
          routed:result.edit?.routed};
      }
      case 'native_tex_poll':
        live=Boolean(push&&args.liveEvents);
        return events.splice(0);
      case 'native_tex_font':return host.getFont(args.key);
      case 'native_tex_type_one_font':return host.getTypeOneFont(args.key);
      case 'native_tex_pdf':
        if(!host.layoutPdf)throw problem('pdf_unavailable','No registered layout.');
        return host.layoutPdf(args.sourceRevision,args.layoutVersion);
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

function sameAssets(a,b){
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

function pdfBytes(data){
  const pdf=new Uint8Array(data);
  if(String.fromCharCode(...pdf.subarray(0,5))!=='%PDF-')throw problem('pdf','Invalid native PDF response.');
  return pdf;
}

// The host takes byte arrays and project-relative paths only. Snapshot the
// map at edit time, but do not read/copy image bytes on source-only edits.
async function projectFiles(job,previous,attachedSnapshot){
  const {source,mainFile,assets}=job;
  if(!/\.tex$/i.test(mainFile)||projectPath(mainFile)!==mainFile)throw problem('project_main','Invalid main TeX path.');
  if(attachedSnapshot){
    const snapshot=await attachedSnapshot(source,assets);
    if(snapshot.mainFile!==mainFile)throw problem('project_main','Invalid main TeX path.');
    job.dependencySignature=snapshot.dependencySignature;
    if(previous&&previous.dependencySignature===job.dependencySignature)return;
    return snapshot.files;
  }
  if(source.length>2*1024*1024)throw problem('invalid_source','TeX source exceeds 2 MiB.');
  const bytes=encoder.encode(source);
  if(bytes.length>2*1024*1024)throw problem('invalid_source','TeX source exceeds 2 MiB.');
  if(previous&&mainFile===previous.mainFile&&sameAssets(assets,previous.assets))return;
  const paths=new Set([mainFile.toLowerCase()]);
  let total=bytes.length;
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
  const desktop=globalThis.window;
  const invoke=options.invoke??(host?nativeHostInvoke(host):desktop?.__TAURI__?.core?.invoke);
  const listen=options.listen??invoke?.listen??(options.invoke||host?null:desktop?.__TAURI__?.event?.listen);
  const windowOwner=options.windowOwner??desktop?.__LINEAE_TEX_WINDOW__;
  const available=typeof invoke==='function'&&!!(options.invoke||host||windowOwner);
  let session=null,wanted=null,sent=null,current=null,working=null,unlisten=null;
  let stopped=false,closing=null;
  // Throttle only verified local continuations. A pending job already
  // invalidates all earlier frames, including registered PDF exports.
  let dispatchTimer=null,lastDispatch=-Infinity;
  function cancelDispatch(){
    if(dispatchTimer!==null)clearTimeout(dispatchTimer);
    dispatchTimer=null;
  }

  function fail(reason,job=wanted){
    if(closing||job!==wanted)return;
    current=null;
    job?.finish(null);
    onStatus('error',job?.revision);
    onError(typeof reason==='string'?problem('native_tex',reason):reason,job?.revision);
  }
  function terminal(reason){
    cancelDispatch();
    stopped=true;
    fail(reason);
  }
  function release(id){
    return invoke('native_tex_close',{sessionId:id}).catch(error=>{
      if(error?.code!=='stale_session')onError(error,wanted?.revision);
    });
  }

  function frame(ctx,event,base,intermediate=false){
    const {job,sourceRevision,spansByPath}=ctx.binding;
    const {source,revision,mainFile}=job;
    const {layout,pages}=base;
    const previewBase=ctx.previewBase;
    function isCurrent(){
      if(stopped||ctx!==session||job!==wanted)return false;
      if(intermediate)return !job.done&&ctx.intermediate===base;
      if(event===layout)return current===result;
      return !job.done&&(ctx.displayed??ctx.base)===base&&ctx.previewBase===previewBase;
    }
    const result={
      source,revision,mainFile,sessionId:ctx.id,sourceRevision,spansByPath,sourceSpans:spansByPath[mainFile]??[],
      layoutVersion:layout.versions.layout_version,event,layout,pages,previewBase,intermediate,
      isCurrent,
      // The next edit may use the displayed pass for paragraph geometry.
      // It must never be returned by export or the same-source fast path.
      displayed(){if(intermediate&&isCurrent())ctx.displayed=base;},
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
    if(event.event==='TypesetProgress'){
      const {job,sourceRevision}=ctx.binding;
      if(job===wanted&&!job.done&&event.source_revision===sourceRevision)
        options.onProgress?.(event.page,event.line);
      return;
    }
    if(event.event==='PagePreview'){
      const {job,sourceRevision}=ctx.binding;
      if(job===wanted&&!job.done&&event.source_revision===sourceRevision)
        options.onProgress?.(event.pages_changed?.at(-1)?.page);
      const base=ctx.displayed??ctx.base;
      if(!options.onPrefix||job!==wanted||job.done||!base||event.source_revision!==sourceRevision||
         ctx.intermediate||ctx.diagnostics.some(d=>d.severity==='error'))return;
      const pages=new Map(job.prefix);
      if(!event.pages_changed?.length)return;
      for(const page of event.pages_changed){
        if(page.page!==pages.size+1||!Array.isArray(page.dl?.lines))return;
        pages.set(page.page,page);
      }
      if(pages.size>base.pages.size)return;
      job.prefix=pages;
      // A prefix has no layout version and cannot seed page deltas or PDF reads.
      const {source,revision,mainFile}=job;
      options.onPrefix({source,revision,mainFile,sourceRevision,pages,layout:event,
        sourceSpans:ctx.binding.spansByPath[mainFile]??[],sessionId:ctx.id,
        isCurrent:()=>!stopped&&ctx===session&&job===wanted&&!job.done&&
          (ctx.displayed??ctx.base)===base&&!ctx.intermediate&&job.prefix!=null});
      return;
    }
    const full=event.event==='LayoutUpdate';
    if(!full&&event.event!=='ParagraphUpdate')return;
    const {job,sourceRevision}=ctx.binding,stamp=event.versions;
    if(!integer(stamp?.source_revision)||!integer(stamp.layout_version))
      return terminal(problem('protocol','Missing native layout stamp.'));
    const latest=job===wanted&&stamp.source_revision===sourceRevision;
    const notes=full?ctx.diagnostics.splice(0).concat(event.diagnostics??[]):event.diagnostics??[];
    const error=notes.find(item=>item.severity==='error');
    if(!full){
      const base=ctx.displayed??ctx.base;
      if(!latest||job.done||!base?.pages.size||event.status!=='ok'||error||
        sourceRevision<=base.layout.versions.source_revision)return;
      onWarm(frame(ctx,event,base));
      return;
    }
    if(!ctx.deltas.accepts(stamp))return;
    if(latest)job.prefix=null;
    ctx.intermediate=null;
    ctx.previewBase=null;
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
    // An interrupted successful pass can become the engine's new context
    // for subsequent live paragraphs. Never publish this pass as a frame.
    if(event.convergence?.state==='Stale'&&ctx.base&&pages.size&&
        stamp.layout_version>ctx.base.layout.versions.layout_version)
      ctx.previewBase={layout:event,pages};
    // During a cold open the engine may need several passes. Font
    // resources are session-scoped, so they can be primed before the
    // first publishable PDF, independently of page and cursor geometry.
    if(latest&&!ctx.base&&event.convergence?.state==='Converging'&&
       event.pdf_fallback_registered&&pages.size&&options.onPrepare){
      const {sessionId,getFont,getTypeOneFont}=frame(ctx,event,{layout:event,pages});
      options.onPrepare({sessionId,pages,getFont,getTypeOneFont});
    }
    // A successful pass already owns this revision's glyph coordinates.
    // Keep it out of export and the converged paragraph patch base.
    if(latest&&!job.done&&event.convergence?.state==='Converging'&&pages.size&&options.onIntermediate){
      ctx.intermediate={layout:event,pages};
      options.onIntermediate(frame(ctx,event,ctx.intermediate,true));
    }
    if(event.convergence?.state!=='Converged'){
      if(latest&&event.convergence?.state==='PassLimitReached')
        fail(problem('convergence','LuaLaTeX did not converge.'),job);
      return;
    }
    ctx.displayed=null;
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
    if(previous&&!files&&previous.source===job.source&&session.base?.layout.versions.source_revision===session.binding.sourceRevision){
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
    const {source,mainFile,spanPaths}=job;
    const args={source,files,spanPaths};
    let reply;
    try{
      reply=old?await invoke('native_tex_update',{...args,sessionId:old.id,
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
    if(!old&&job===wanted)options.onProgress?.(0);
    ctx.intermediate=null;
    ctx.binding={job,sourceRevision:reply.sourceRevision,spansByPath:reply.sourceSpans??{}};
    drainHeld(ctx);
    void poll(ctx);
  }

  function update({source,revision,mainFile='main.tex',assets,files,spanPaths=[mainFile],continuation=false}){
    if(!available){onStatus('unavailable',revision);return Promise.resolve(null);}
    if(stopped||revision<wanted?.revision)return Promise.resolve(null);
    if(!integer(revision)||typeof source!=='string')throw TypeError('Expected document source and revision.');
    const snapshot=new Map(assets??files?.map(f=>[f.path,f.bytes]));
    if(wanted&&revision===wanted.revision&&wanted.source===source&&wanted.mainFile===mainFile&&sameAssets(wanted.assets,snapshot))
      return wanted.promise;
    current=null;
    wanted?.finish(null);
    const job={source,revision,mainFile,assets:snapshot,spanPaths:[...spanPaths]};
    job.promise=new Promise(resolve=>{job.finish=value=>{job.done=true;resolve(value);};});
    wanted=job;
    onStatus(session?'updating':'opening',revision);
    cancelDispatch();
    const now=performance.now();
    const delay=continuation&&session?Math.min(180,lastDispatch+800-now):0;
    if(delay>0){
      dispatchTimer=setTimeout(()=>{
        if(stopped||job!==wanted)return;
        dispatchTimer=null;
        dispatch();
      },delay);
    }else dispatch();
    return job.promise;
  }

  function dispatch(){
    if(!working)working=Promise.resolve().then(async()=>{
      try{
        while(!stopped&&sent!==wanted&&dispatchTimer===null){
          sent=wanted;
          lastDispatch=performance.now();
          try{await send(sent);}catch(reason){fail(reason,sent);}
        }
      }finally{working=null;}
    });
  }

  async function readPdf(saved,preferRegistered){
    if(!saved.isCurrent()||(!saved.intermediate&&saved!==current))throw stale();
    const args={sessionId:saved.sessionId,sourceRevision:saved.sourceRevision};
    if(preferRegistered&&saved.layout.pdf_fallback_registered){
      // The standalone Node bridge also imports this module, but ships only
      // the transport. Keep the source parser on the bundled browser path.
      const {cropsOutputPage}=await import('../src/typesetting/rtex/project-snapshot.mjs');
      if(!saved.isCurrent())throw stale();
      if(cropsOutputPage(saved.source))return readPdf(saved,false);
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
    if(saved.intermediate)throw stale();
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
      cancelDispatch();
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
