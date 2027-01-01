import {sourceView} from './source.mjs';

// A second view onto a verified source range. Edits and undo stay in Manuscript.
let dismiss;
export function closeSourceFragment(){dismiss?.();}
export function editSourceFragment({m,current,from,to:until,top,transact,history,leave}){
  closeSourceFragment();
  const tail=m.source.length-until;
  const to=()=>m.source.length-tail;
  const read=()=>({source:m.source.slice(from,to()),eol:m.eol});
  const owns=()=>current()===m&&0<=from&&from<=to()&&tail>=0;
  if(!owns())return;
  const box=document.createElement('div');
  box.className='tex-code source-fragment';
  Object.assign(box.style,{position:'absolute',top:top+'px',left:'8%',width:'84%',height:'106px',
    background:'var(--lineae-raised,white)',border:'1px solid var(--border)',borderRadius:'6px',
    zIndex:6,userSelect:'text'});
  document.getElementById('stack').append(box);
  let revision=m.revision;
  const editor=sourceView(box,read,(edits,{anchor,head},group)=>{
    if(!box.isConnected||revision!==m.revision||!owns())return queueMicrotask(close);
    const next={anchor:from+anchor,head:from+head};
    if(edits.length){
      transact({edits:edits.map(e=>({...e,from:e.from+from,to:e.to+from})),next,preserveSourcePosition:true},group&&'fragment',false);
      revision=m.revision;
    }else m.selection=next;
  });
  function close(restore){
    if(!box.isConnected)return;
    dismiss=undefined;
    box.remove();
    editor.view.destroy();
    if(restore&&current()===m&&m.revision===revision)leave(to());
  }
  dismiss=close;
  box.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229||editor.composing)return;
    const key=event.key.toLowerCase(),mod=event.ctrlKey||event.metaKey;
    if(key==='escape'||mod&&(key==='enter'||key==='j'&&event.shiftKey)){
      event.preventDefault();event.stopPropagation();close(true);
    }else if(mod&&(key==='z'||key==='y')){
      event.preventDefault();event.stopPropagation();
      if(revision!==m.revision||!owns())return close(false);
      const right=to();
      history(event.shiftKey||key==='y');
      // The previous operation can be the insertion of this whole object.
      if(m.revision!==revision&&m.change.edits.some(e=>e.from<from||e.to>right))return close(false);
      const {anchor,head}=m.selection;
      if(!owns()||Math.min(anchor,head)<from||Math.max(anchor,head)>to())return close(false);
      revision=m.revision;
      editor.sync(read().source,{anchor:anchor-from,head:head-from});
    }
  },true);
  box.onpointerdown=box.onclick=box.oncontextmenu=event=>event.stopPropagation();
  box.onfocusout=()=>queueMicrotask(()=>{if(!box.contains(document.activeElement))close(false);});
  m.selection={anchor:from,head:from};
  editor.view.focus();
  box.scrollIntoView({block:'nearest'});
}
