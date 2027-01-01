import {resizeImage} from './operations.mjs';

// Keep the original lower-right handle for Xe. The remaining handles share
// its event entry, and always refer to the same current paper object.
export function imageHandles(handle,box){
  const controls=[handle];
  handle.dataset.imageResize='se';
  return (cell,xe)=>{
    if(cell&&!xe&&controls.length===1){
      for(const side of ['s','sw','w','nw','n','ne','e']){
        const copy=handle.cloneNode();
        copy.removeAttribute('id');
        copy.tabIndex=-1;
        copy.dataset.imageResize=side;
        copy.style.cursor=side+'-resize';
        copy.onpointerdown=e=>handle.onpointerdown(e);
        handle.after(copy);
        controls.push(copy);
      }
    }
    for(const el of controls){
      if(!cell||xe&&el!==handle||cell.atom.wrapSide&&!cell.measure){el.style.display='none';continue;}
      const side=el.dataset.imageResize;
      const x=cell.x+cell.width*(side.includes('w')?0:side.includes('e')?1:.5);
      const y=cell.y+cell.height*(side.includes('n')?0:side.includes('s')?1:.5);
      const size=xe?13:Math.min(13,Math.max(5,Math.min(cell.width,cell.height)*.4));
      box(el,x-size/2,y-size/2,size,size);
      el.style.display='block';
    }
  };
}

// Snapshot only the selected rectangle, after all native transforms and
// clipping. Keep the manuscript, source editor and page positions untouched
// during a drag, including any caption and neighbouring body lines.
export function dragPicture(e,cell,layout,m,pages,attrs,current,transact){
  if(e.button!==0||!(cell.width>0&&cell.height>0))return;
  const node=cell.atom,{selection,revision}=m;
  const {currentTarget:handle,pointerId}=e,dir=handle.dataset.imageResize;
  const scale=pages.scale,stack=handle.parentElement,origin=stack.getBoundingClientRect();
  const x=origin.x+cell.x*scale,y=origin.y+pages.displayY(cell.y)*scale;
  const sheet=[...stack.querySelectorAll('#sheets canvas')].find(c=>{
    const b=c.getBoundingClientRect();
    return x>=b.left-1&&y>=b.top-1&&x+cell.width*scale<=b.right+1&&y+cell.height*scale<=b.bottom+1;
  });
  if(!sheet||!sheet.width)return;
  const b=sheet.getBoundingClientRect(),sx=sheet.width/b.width,sy=sheet.height/b.height;
  const mask=document.createElement('div'),view=document.createElement('canvas');
  mask.style.cssText='position:absolute;pointer-events:none;background:var(--paper);z-index:4';
  Object.assign(mask.style,{left:cell.x+'px',top:pages.displayY(cell.y)+'px',width:cell.width+'px',height:cell.height+'px'});
  view.width=Math.ceil(cell.width*scale*sx);view.height=Math.ceil(cell.height*scale*sy);
  view.style.cssText='display:block;width:100%;height:100%;outline:1px solid var(--focus);background:var(--paper)';
  const side=node.wrapSide==='r'?'right':node.wrapSide==='l'?'left':
    !layout.views?'center':attrs?.align??(attrs?.centered?'center':'left');
  view.style.transformOrigin=side+' top';
  view.getContext('2d').drawImage(sheet,(x-b.left)*sx,(y-b.top)*sy,cell.width*scale*sx,cell.height*scale*sy,
    0,0,view.width,view.height);
  mask.append(view);
  const measure=cell.measure>0?cell.measure:layout.width;
  const controller=new AbortController(),{signal}=controller;
  const report=(width,wrapWidth)=>{
    if(attrs)window.parent.dispatchEvent(new CustomEvent('lineae-image-resize',{detail:{width,wrapWidth}}));
  };
  const valid=()=>current()&&m.selection===selection&&m.revision===revision&&pages.scale===scale;
  const moved=ev=>{
    const dx=(ev.clientX-e.clientX)*(dir.includes('e')?1:dir.includes('w')?-1:0);
    const dy=(ev.clientY-e.clientY)*(dir.includes('s')?1:dir.includes('n')?-1:0);
    const delta=(dx*(side==='center'?2:1)||dy*cell.width/cell.height)/scale;
    if(Math.abs(delta)<.01)return;
    return Math.max(.03,Math.min(1,Math.max(24,cell.width+delta)/measure));
  };
  function finish(ev){
    if(ev.pointerId!=null&&ev.pointerId!==pointerId)return;
    controller.abort();
    if(handle.hasPointerCapture(pointerId))handle.releasePointerCapture(pointerId);
    mask.remove();
    if(!valid())return;
    report(attrs?.width,attrs?.wrapWidth);
    const ratio=ev.type==='pointerup'&&moved(ev);
    if(!ratio)return;
    const op=resizeImage(m,node,ratio);
    if(!op)return;
    const [edit]=op.edits;
    const end=node.to+edit.insert.length-(edit.to-edit.from);
    op.next=selection.anchor>selection.head?{anchor:end,head:node.from}:{anchor:node.from,head:end};
    transact(op);
  }
  handle.setPointerCapture(pointerId);
  handle.addEventListener('pointermove',ev=>{
    if(ev.pointerId!==pointerId)return;
    if(!valid())return finish(ev);
    const ratio=moved(ev);
    if(!ratio){mask.remove();report(attrs?.width,attrs?.wrapWidth);return;}
    if(!mask.isConnected)stack.append(mask);
    view.style.transform='scale('+(ratio*measure/cell.width)+')';
    const value=ratio.toFixed(3)+(node.wrapSide?'\\textwidth':'\\linewidth');
    report(value,node.wrapSide?value:undefined);
  },{signal});
  for(const name of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(name,finish,{signal});
  window.addEventListener('blur',finish,{signal});
  document.addEventListener('keydown',key=>{
    if(key.key==='Escape'){key.preventDefault();key.stopPropagation();finish(key);}
  },{capture:true,signal});
}
