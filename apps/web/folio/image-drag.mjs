// A drag owns a snapshot of one object, never another manuscript.
export function resizePlan(obj,available,dx,dy=0,direction='se',anchor=.5){
  const initial=/^\s*(\d*\.?\d+)?\\textwidth\s*$/.exec(obj.atom.width??'');
  const factor=initial?Number(initial[1]||1):0;
  const span=factor>0?obj.width/factor:available;
  const horizontal=direction.includes('e')?dx:direction.includes('w')?-dx:0;
  const vertical=direction.includes('s')?dy:direction.includes('n')?-dy:0;
  const target=obj.width+(horizontal||vertical*obj.width/obj.height);
  const ratio=Math.min(1,Math.max(.03,24/span,target/span));
  const width=span*ratio,height=obj.height*width/obj.width;
  return {ratio,x:obj.x+(obj.width-width)*anchor,y:obj.y,width,height};
}

// Capture loss, document changes and Escape must not commit a preview.
export function dragPreview(event,preview,valid,commit,restore){
  const el=event.currentTarget,id=event.pointerId;
  const controller=new AbortController(),options={signal:controller.signal};
  let last;
  function end(accept){
    if(options.signal.aborted)return;
    controller.abort();
    if(el.hasPointerCapture(id))el.releasePointerCapture(id);
    preview.close();
    if(accept&&last&&valid())commit(last);
    else restore();
  }
  const cancel=()=>end(false);
  el.addEventListener('pointermove',e=>{
    if(e.pointerId!==id)return;
    if(!valid())return cancel();
    last=preview.move(e);
  },options);
  el.addEventListener('pointerup',e=>{
    if(e.pointerId===id)end(true);
  },options);
  for(const type of ['lostpointercapture','pointercancel'])
    el.addEventListener(type,e=>{if(e.pointerId===id)cancel();},options);
  window.addEventListener('blur',cancel,options);
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();cancel();}
  },{...options,capture:true});
  el.setPointerCapture(id);
  return cancel;
}
