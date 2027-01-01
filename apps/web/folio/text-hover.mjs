// Use the same source ranges and advances as the selection painted on paper.
// Cache just the selected rows. Moving across glyphs must not repaint the page
// or publish a desktop state on each pointer event.
export function textBands(layout,selection){
  const a=Math.min(selection.anchor,selection.head),b=Math.max(selection.anchor,selection.head);
  if(a===b||layout.inputOnly)return [];
  const rows=[];
  for(const line of layout.lines){
    if(line.to<=a||line.from>=b)continue;
    let row;
    for(const c of line.cells){
      if(c.to<=a||c.from>=b)continue;
      if(c.atom||!line.part?.runs)return [];
      if(!row){
        row={left:c.x,right:c.x,top:c.y,bottom:c.y};
        rows.push(row);
      }
      row.left=Math.min(row.left,c.x);
      row.right=Math.max(row.right,c.x+Math.max(1,c.width));
      row.top=Math.min(row.top,c.y);
      row.bottom=Math.max(row.bottom,c.y+c.height);
    }
  }
  return rows;
}

export function installTextHover({stack,pages,input,read}){
  let pointer,rows,layout,selection,current,shown=false;
  const notify=detail=>window.frameElement.dispatchEvent(new CustomEvent('folio-text-hover',{bubbles:true,detail}));
  function leave(){
    if(current)notify(null);
    current=null;
  }
  function dismiss(){
    pointer=null;
    current=null;
    if(shown)notify(false);
    shown=false;
  }
  function update(){
    if(!pointer)return;
    const state=read();
    if(!state||state.selection.anchor===state.selection.head||document.activeElement!==input)return dismiss();
    if(state.layout!==layout||state.selection!==selection){
      ({layout,selection}=state);
      rows=textBands(layout,selection);
    }
    if(!rows.length)return dismiss();
    const {x,y}=pages.point(pointer);
    const row=rows.find(r=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom);
    if(!row)return leave();
    if(row===current)return;
    current=row;
    shown=true;
    const scale=pages.scale;
    notify({left:pointer.clientX+(row.left-x)*scale,
      top:pointer.clientY+(row.top-y)*scale,bottom:pointer.clientY+(row.bottom-y)*scale});
  }
  function track(e){
    if(e.buttons||e.pointerType==='touch'||!stack.contains(e.target))return;
    pointer={clientX:e.clientX,clientY:e.clientY};
    update();
  }
  stack.addEventListener('pointermove',track);
  stack.addEventListener('pointerup',track);
  stack.addEventListener('pointerleave',()=>{pointer=null;leave();});
  document.addEventListener('pointerdown',dismiss,true);
  document.addEventListener('pointercancel',dismiss,true);
  document.addEventListener('compositionstart',dismiss,true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape')dismiss();},true);
  window.addEventListener('scroll',dismiss,true);
  return update;
}
