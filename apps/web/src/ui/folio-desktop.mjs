import {textPatch} from '../editor/source-boundaries.mjs';

// The foreground editor owns input and undo. Mirror committed edits to the
// existing source session, so locks, close prompts and disk saves all see the
// same bytes. Returning to rich editing commits that session once.
export function installDesktopFolio({preview,source,setSourceMode,getDocument,changed,save,replace,asset,editDrawing,report,t,onState}){
  const toggle=document.querySelector('#native-tex-toggle');
  if(!toggle)return;
  const button=document.createElement('button');
  button.type='button';button.id='folio-toggle';
  button.setAttribute('role','switch');
  button.setAttribute('aria-checked','false');
  let session,staging;
  function retire(old){
    old.closing=true;
    Promise.resolve(old.client?.close()).catch(report);
    old.frame.dispatchEvent(new Event('folio-close'));
    old.frame.remove();
    old.layout?.remove();
  }
  function cancelSwitch(){
    if(!staging)return;
    const old=staging;
    staging=null;
    retire(old);
  }
  function layoutStatus({engine,layout,state}){
    if(!layout||state.loading)return;
    if(engine==='xe'){
      // The adjacent engine selector already identifies a settled XeLaTeX
      // page. This control can retry a native session, never enter Draft.
      const retry=!state.native||state.phase==='error';
      layout.hidden=!retry&&(!state.status||state.status==='XeLaTeX');
      layout.disabled=!retry;
      layout.textContent=retry?t('重试 XeLaTeX','Retry XeLaTeX'):state.status;
      layout.title=retry?state.status??'':state.phase==='paragraph'?
        t('XeTeX 已排版，PDF 正在更新','Live XeTeX layout. Updating PDF…'):'';
      return;
    }
  }
  const relocalize=()=>{
    button.textContent=t('启用 Beta','Enable Beta');
    if(session){
      session.frame.title=t('Beta 编辑器','Beta editor');
      layoutStatus(session);
    }
  };
  relocalize();
  toggle.before(button);
  const finish=()=>!session||Boolean(session.client?.finish());
  async function leave(engine){
    cancelSwitch();
    const current=session;
    if(!current||current.closing)return false;
    if(current.client&&!current.client.finish())return false;
    current.closing=true;
    button.disabled=true;
    current.frame.inert=true;
    try{await current.client?.close();}catch(error){report(error);}
    current.frame.dispatchEvent(new Event('folio-close'));
    current.frame.remove();
    current.layout?.remove();
    document.body.classList.remove('folio-desktop');
    button.setAttribute('aria-checked','false');
    session=null;
    onState?.(null,current.state);
    if(current.wasPaper||engine)setSourceMode(false);
    else source.setSplit(current.split);
    preview.resumeFromFolio(engine);
    button.disabled=false;
    return true;
  }
  async function enter(switchTo){
    const prior=switchTo&&session;
    if(button.disabled||!!session!==!!prior||toggle.disabled||source.composing||staging)return;
    if(prior&&!finish())return;
    let snapshot=prior?.client.snapshot();
    if(!prior)button.disabled=true;
    const wasPaper=prior?.wasPaper??source.hidden,split=prior?.split??source.split;
    let own;
    try{
      if(!prior&&!await preview.suspendForFolio())return;
      if(!prior&&wasPaper)setSourceMode(true);
      if(source.hidden){preview.resumeFromFolio();return;}
      if(source.split)source.setSplit(false);
      const frame=document.createElement('iframe');
      const engine=switchTo||(toggle.dataset?.engine==='lua'?'lua':'xe');
      own={frame,wasPaper,split,engine,state:{view:prior?.state.view??(wasPaper?'paper':split?'split':'source'),loading:true}};
      if(prior)staging=own;else session=own;
      const data=await getDocument(engine);
      if((session!==own&&staging!==own)||own.closing)return;
      if(!data.current()||source.hidden||source.value!==data.source)throw Error(t('文档已变更。','The document changed.'));
      let previous=data.source;
      const host={
        data:{...data,embedded:true,engine,view:own.state.view,snapshot},
        editDrawing:editDrawing&&(target=>{
          const current=()=>session===own&&!own.closing&&data.current()&&!source.hidden&&source.value===previous;
          return current()&&editDrawing({...target,replace:(...args)=>{
            if(!current()||!target.replace(...args))return false;
            frame.contentWindow.focus();
            return true;
          }});
        }),
        runtime:{invoke:window.__TAURI__.core.invoke,listen:window.__TAURI__.event?.listen,xeLive:engine==='xe',
          windowOwner:window.__LINEAE_TEX_WINDOW__},
        ready(client){
          if((session!==own&&staging!==own)||own.closing)return;
          own.client=client;
          button.disabled=false;
        },
        state(next){
          if(staging===own){
            if(next.phase==='error'||!next.native&&engine==='xe'){
              cancelSwitch();
              return;
            }
            if(next.view!=='source'&&next.native&&!next.presented)return;
            // Keep the original editor live until an actual page is ready.
            // A gesture or source edit while waiting wins over this switch.
            if(!data.current()||source.value!==previous||!session.client.unchanged(snapshot)){
              cancelSwitch();return;
            }
            const old=session;
            staging=null;session=own;
            retire(old);
            frame.id='folio-workspace';frame.style.visibility='';
            own.client.restore(snapshot);
            snapshot=null;
            preview.setFolioEngine(engine);
          }
          if(session!==own||own.closing||!own.client)return;
          const previousState=own.state;
          own.state=next;
          if(previousState.status!==next.status||previousState.native!==next.native||previousState.phase!==next.phase)
            layoutStatus(own);
          onState?.(next,previousState);
        },
        sync(text,change){
          if(session!==own||own.closing||!data.current()||source.hidden||source.value!==previous)return false;
          if(text!==previous){
            cancelSwitch();
            // Use the exact authored offsets, including CRLF. Repeated text
            // makes reconstructing the edited occurrence from a diff unsafe.
            const edits=change?.before===previous?change.edits:textPatch(previous,text);
            source.applyChanges(edits,{authoredSource:text});
            previous=source.value;
            changed();
          }
          return text===previous;
        },
        async save(as){
          if(session!==own||own.closing||!finish())return;
          const ok=await save(as);
          if(session!==own)return;
          if(!ok){
            const status=document.getElementById('status');
            if(status.querySelector('.file-conflict-actions'))await leave();
            else if(!status.hidden)throw Error(status.textContent);
            return;
          }
          if(previous!==source.value){
            previous=source.value;
            own.client.saved(previous);
          }
          return {name:data.filename()};
        },
        async replace(action){
          if(session!==own||!await leave())return;
          await replace(action);
          if(!session)await enter();
        },
        asset,leave:engine=>session===own&&leave(engine),
        download:async(blob,name)=>host.runtime.invoke('save_bytes',{suggestedName:name,
          bytes:Array.from(new Uint8Array(await blob.arrayBuffer()))})
      };
      frame.folioHost=host;
      frame.title=t('Beta 编辑器','Beta editor');
      frame.id=prior?'folio-staging':'folio-workspace';
      if(prior)frame.style.visibility='hidden';
      frame.src=new URL('folio/index.html',document.baseURI).href;
      frame.onload=()=>{
        if((session===own||staging===own)&&!frame.contentWindow.folioLoaded){
          report(Error(t('无法打开 Beta 编辑器。','Could not open the beta editor.')));
          if(staging===own)cancelSwitch();else void leave();
        }
      };
      button.setAttribute('aria-checked','true');
      if(engine==='xe'){
        const layout=own.layout=document.createElement('button');
        layout.type='button';layout.id='folio-typeset';layout.hidden=true;
        layout.onmousedown=event=>event.preventDefault();
        layout.onclick=()=>command('typesetter');
        button.before(layout);
      }
      document.body.classList.add('folio-desktop');
      document.body.append(frame);
      if(!prior)onState?.(own.state,null);
    }catch(error){
      if(prior){if(staging===own)cancelSwitch();report(error);return;}
      if(own&&session!==own)return;
      if(session)await leave();
      else {if(wasPaper)setSourceMode(false);preview.resumeFromFolio();}
      report(error);
    }finally{if(!session)button.disabled=false;}
  }
  button.onmousedown=event=>event.preventDefault();
  button.onclick=()=>session?leave():enter();
  toggle.addEventListener?.('click',event=>{
    if(!session)return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if(staging)cancelSwitch();
    else void enter(toggle.dataset.engine==='lua'?'xe':'lua');
  },true);
  function command(name,value){
    if(!session?.client||session.closing)return false;
    try{
      const result=session.client.command(name,value);
      result?.catch?.(report);
      return result;
    }catch(error){report(error);return false;}
  }
  return {finish,leave,command,relocalize,get active(){return !!session;},get state(){return session?.state;}};
}
