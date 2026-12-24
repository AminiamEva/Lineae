// Positions belong to one revision and one editor coordinate system.
// Never translate a CM offset into an approximate ProseMirror position.
export function sharedCursors(editor,sourceView,session){
  let peers=[],frame;
  const events=new AbortController();
  const {signal}=events;
  const overlay=document.createElement('div');
  overlay.setAttribute('aria-hidden','true');
  document.body.append(overlay);
  function cursor(){
    const cm=sourceView.editorView;
    if(!sourceView.hidden && cm?.hasFocus){
      const {anchor,head}=cm.state.selection.main;
      return {mode:'source',anchor,head};
    }
    if(editor.view.hasFocus()){
      const {anchor,head}=editor.state.selection;
      return {mode:'document',anchor,head};
    }
    return {mode:'hidden',anchor:0,head:0};
  }
  function paint(){
    frame=null;
    overlay.replaceChildren();
    if(!session.synced)return;
    for(const peer of peers){
      if(peer.version!==session.version||peer.mode==='hidden')continue;
      const source=peer.mode==='source';
      if(source?sourceView.hidden:(!sourceView.hidden&&!sourceView.split))continue;
      const view=source?sourceView.editorView:editor.view;
      if(!view||peer.head>(source?view.state.doc.length:view.state.doc.content.size))continue;
      const rect=view.coordsAtPos(peer.head);
      if(!rect)continue;
      const hit=document.elementFromPoint(rect.left,(rect.top+rect.bottom)/2);
      if(!hit||!view.dom.contains(hit))continue;
      const caret=document.createElement('div');
      caret.className='shared-caret';
      caret.style.setProperty('--peer-color','hsl('+parseInt(peer.client.slice(0,4),16)%360+' 55% 37%)');
      caret.style.left=rect.left+'px';
      caret.style.top=rect.top+'px';
      caret.style.height=(rect.bottom-rect.top)+'px';
      const label=document.createElement('span');
      label.textContent=peer.username;
      caret.append(label);
      overlay.append(caret);
    }
  }
  function schedule(){frame??=requestAnimationFrame(paint);}
  function changed(){session.moved();schedule();}
  for(const type of ['selectionchange','focusin','focusout'])
    document.addEventListener(type,changed,{signal,capture:true});
  for(const type of ['scroll','resize'])window.addEventListener(type,schedule,{signal,capture:true});
  editor.on('selectionUpdate',changed);
  return {cursor,receive(value){peers=value;schedule();},close(){
    editor.off('selectionUpdate',changed);
    events.abort();
    cancelAnimationFrame(frame);
    overlay.remove();
  }};
}
