import {textPatch} from '../editor/source-boundaries.mjs';

// The foreground editor owns input and undo. Mirror committed edits to the
// existing source session, so locks, close prompts and disk saves all see the
// same bytes. Returning to rich editing commits that session once.
export function installDesktopFolio({preview,source,setSourceMode,getDocument,changed,save,replace,asset,report,t,onState}){
  const toggle=document.querySelector('#native-tex-toggle');
  if(!toggle)return;
  const button=document.createElement('button');
  button.type='button';button.id='folio-toggle';
  let session;
  const relocalize=()=>{
    button.textContent=t('精确编辑','Precision');
    if(session){
      session.frame.title=button.textContent;
      if(session.layout&&!session.state.loading)showLayoutState(session);
    }
  };
  relocalize();
  button.setAttribute('aria-pressed','false');
  toggle.after(button);
  const finish=()=>!session||Boolean(session.client?.finish());
  function showLayoutState({engine,layout,state}){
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
    layout.textContent=state.status;
    layout.hidden=!state.status;
    layout.setAttribute('aria-pressed',String(state.native));
    layout.title=state.native?t('切换到草稿排版','Switch to draft layout'):t('使用 LuaLaTeX 排版','Typeset with LuaLaTeX');
  }
  async function leave(engine){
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
    button.setAttribute('aria-pressed','false');
    session=null;
    onState?.(null,current.state);
    if(current.wasPaper||engine)setSourceMode(false);
    else source.setSplit(current.split);
    preview.resumeFromFolio(engine);
    button.disabled=false;
    return true;
  }
  async function enter(){
    if(button.disabled||session||toggle.disabled||source.composing)return;
    button.disabled=true;
    const wasPaper=source.hidden,split=source.split;
    let own;
    try{
      if(!await preview.suspendForFolio())return;
      if(wasPaper)setSourceMode(true);
      if(source.hidden){preview.resumeFromFolio();return;}
      if(source.split)source.setSplit(false);
      const frame=document.createElement('iframe');
      const engine=toggle.dataset?.engine==='lua'?'lua':'xe';
      own=session={frame,wasPaper,split,engine,state:{view:wasPaper?'paper':split?'split':'source',loading:true}};
      const data=await getDocument(engine);
      if(session!==own||own.closing)return;
      if(!data.current()||source.hidden||source.value!==data.source)throw Error(t('文档已变更。','The document changed.'));
      let previous=data.source;
      const host={
        data:{...data,embedded:true,engine,view:own.state.view},
        runtime:{invoke:window.__TAURI__.core.invoke,listen:window.__TAURI__.event?.listen,xeLive:engine==='xe',
          windowOwner:window.__LINEAE_TEX_WINDOW__},
        ready(client){
          if(session!==own||own.closing)return;
          own.client=client;
          button.disabled=false;
        },
        state(next){
          if(session!==own||own.closing||!own.client)return;
          const previousState=own.state;
          own.state=next;
          if(previousState.status!==next.status||previousState.native!==next.native||previousState.phase!==next.phase)
            showLayoutState(own);
          onState?.(next,previousState);
        },
        sync(text){
          if(session!==own||own.closing||!data.current()||source.hidden||source.value!==previous)return false;
          if(text!==previous){
            // CodeMirror counts a CRLF pair as one position. Diff its
            // logical text, then restore the manuscript's exact endings.
            const logical=value=>value.replace(/\r\n?/g,'\n');
            const changes=textPatch(logical(previous),logical(text));
            source.applyChanges(changes,{authoredSource:text});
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
      frame.title=button.textContent;frame.id='folio-workspace';
      frame.src=new URL('folio/index.html',document.baseURI).href;
      frame.onload=()=>{
        if(session===own&&!frame.contentWindow.folioLoaded){
          report(Error(t('无法打开精确编辑。','Could not open precision editing.')));
          void leave();
        }
      };
      button.setAttribute('aria-pressed','true');
      const layout=own.layout=document.createElement('button');
      layout.type='button';
      layout.id='folio-typeset';
      layout.onmousedown=event=>event.preventDefault();
      layout.onclick=()=>command('typesetter');
      layout.hidden=true;
      toggle.before(layout);
      document.body.classList.add('folio-desktop');
      document.body.append(frame);
      onState?.(own.state,null);
    }catch(error){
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
    void leave(toggle.dataset.engine==='lua'?'xe':'lua');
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
