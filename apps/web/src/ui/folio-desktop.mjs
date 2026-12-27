import {textPatch} from '../editor/source-boundaries.mjs';

// The foreground editor owns input and undo. Mirror committed edits to the
// existing source session, so locks, close prompts and disk saves all see the
// same bytes. Returning to rich editing commits that session once.
export function installDesktopFolio({preview,source,setSourceMode,getDocument,changed,save,replace,asset,report,t}){
  const toggle=document.querySelector('#native-tex-toggle');
  if(!toggle)return;
  const button=document.createElement('button');
  button.type='button';button.id='folio-toggle';button.textContent='Folio';
  button.setAttribute('aria-pressed','false');
  toggle.after(button);
  let session;
  const finish=()=>!session||Boolean(session.client?.finish());
  async function leave(engine){
    const current=session;
    if(!current||current.closing)return false;
    if(current.client&&!current.client.finish())return false;
    current.closing=true;
    current.frame.inert=true;
    try{await current.client?.close();}catch(error){report(error);}
    current.frame.dispatchEvent(new Event('folio-close'));
    current.frame.remove();
    document.body.classList.remove('folio-desktop');
    button.setAttribute('aria-pressed','false');
    session=null;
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
      own=session={frame,wasPaper,split};
      const data=await getDocument();
      if(session!==own||own.closing)return;
      if(!data.current()||source.hidden||source.value!==data.source)throw Error(t('文档已变更。','The document changed.'));
      let previous=data.source;
      const host={
        data,
        runtime:{invoke:window.__TAURI__.core.invoke,listen:window.__TAURI__.event?.listen,
          windowOwner:window.__LINEAE_TEX_WINDOW__},
        ready(client){if(session===own)own.client=client;},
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
          if(session!==own||!finish())return;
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
          if(!await leave())return;
          await replace(action);
          if(!session)await enter();
        },
        asset,leave,
        download:async(blob,name)=>host.runtime.invoke('save_bytes',{suggestedName:name,
          bytes:Array.from(new Uint8Array(await blob.arrayBuffer()))})
      };
      frame.folioHost=host;
      frame.title='Folio';frame.id='folio-workspace';
      frame.src=new URL('folio/index.html',document.baseURI).href;
      frame.onload=()=>{
        if(session===own&&!frame.contentWindow.folioLoaded){
          report(Error(t('无法打开 Folio。','Could not load Folio.')));
          void leave();
        }
      };
      const title=document.querySelector('header .desktop-titlebar');
      const place=()=>{
        frame.style.top=Math.max(0,title?.getBoundingClientRect().bottom??0)+'px';
        frame.style.setProperty('--folio-caption',frame.style.top);
      };
      place();
      if(title){
        const observer=new ResizeObserver(place);
        observer.observe(title);
        frame.addEventListener('folio-close',()=>observer.disconnect(),{once:true});
      }
      button.setAttribute('aria-pressed','true');
      document.body.classList.add('folio-desktop');
      document.body.append(frame);
    }catch(error){
      if(own&&session!==own)return;
      if(session)await leave();
      else {if(wasPaper)setSourceMode(false);preview.resumeFromFolio();}
      report(error);
    }finally{if(!own||session===own)button.disabled=!!session;}
  }
  button.onclick=enter;
  return {finish,leave,get active(){return !!session;},command:name=>session?.client?.command(name)};
}
