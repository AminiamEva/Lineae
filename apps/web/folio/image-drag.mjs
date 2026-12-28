// A drag owns a snapshot of one object, never another manuscript.
export function resizePlan(obj,available,delta){
  const relative=/^\s*(\d*\.?\d+)?\\(line|column|text)width\s*$/.exec(obj.atom.width??'');
  const initial=relative?Number(relative[1]||1):0;
  const span=initial>0?obj.width/initial:available;
  const ratio=Math.min(1,Math.max(.03,24/span,(obj.width+2*delta)/span));
  const width=span*ratio,height=obj.height*width/obj.width;
  return {ratio,x:obj.x+(obj.width-width)/2,y:obj.y,width,height};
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
