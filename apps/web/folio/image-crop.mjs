import {editPicture} from './image-edit.mjs';

// Source margins are in the graphic's natural coordinates (not view pixels).
// A crop overlay has no history of its own: only Apply changes the manuscript.
export function cropPicture({m,node,layout,t,transact,focusPaper,protectedText,current}){
  const cell=layout.objects.find(c=>c.atom===node);
  if(!cell?.imageTrim)return protectedText();
  const {revision,selection}=m;
  const {w,h,margins}=cell.imageTrim;
  const stack=document.getElementById('stack');
  const layer=document.createElement('div');
  layer.className='image-crop-layer';
  layer.tabIndex=-1;
  layer.style.cssText='position:absolute;z-index:10;outline:none;touch-action:none;cursor:default';
  Object.assign(layer.style,{left:cell.x+'px',top:cell.y+'px',width:cell.width+'px',height:cell.height+'px'});
  const bounds=document.createElement('div'),box=document.createElement('div');
  bounds.style.cssText='position:absolute;inset:0;overflow:hidden;pointer-events:none';
  box.style.cssText='position:absolute;outline:1px dashed white;box-shadow:0 0 0 100vw #1116';
  bounds.append(box);layer.append(bounds);
  const rect=document.createElement('div');
  rect.className='image-crop-box';
  rect.style.cssText='position:absolute;border:1px dashed var(--focus);cursor:move';
  layer.append(rect);
  let left=0,top=0,right=1,bottom=1;
  const position=()=>{
    for(const el of [box,rect])Object.assign(el.style,{left:left*100+'%',top:top*100+'%',
      width:(right-left)*100+'%',height:(bottom-top)*100+'%'});
  };
  position();
  for(const side of ['nw','n','ne','e','se','s','sw','w']){
    const handle=document.createElement('div');
    handle.dataset.cropDir=side;
    handle.style.cssText='position:absolute;width:11px;height:11px;background:white;border:1px solid var(--focus);border-radius:2px;transform:translate(-50%,-50%)';
    Object.assign(handle.style,{left:side.includes('w')?'0':side.includes('e')?'100%':'50%',
      top:side.includes('n')?'0':side.includes('s')?'100%':'50%',cursor:side+'-resize'});
    rect.append(handle);
  }
  const controller=new AbortController(),signal=controller.signal;
  function close(refocus=false){
    controller.abort();layer.remove();
    if(refocus)focusPaper();
  }
  const apply=reset=>{
    const live=current();
    if(live.m!==m||m.revision!==revision||m.selection!==selection||live.node!==node){
      close();return;
    }
    const trim=[left*w,(1-bottom)*h,(1-right)*w,top*h].map((n,i)=>Math.round(n+margins[i])+'sp');
    close();
    if(!reset&&!left&&!top&&bottom===1&&right===1)return focusPaper();
    const action=editPicture(m,node,'imageEdit',{trim:reset?null:trim,clip:!reset});
    if(!action)return protectedText();
    transact(action);
  };
  const buttons=document.createElement('div');
  buttons.style.cssText='display:flex;gap:4px;position:absolute;top:calc(100% + 9px);right:0;padding:3px;border-radius:6px;background:var(--paper);box-shadow:0 1px 6px #0003';
  function button(name,title,fn){
    const el=document.createElement('button');
    el.className='image-crop-'+name;
    el.textContent=title;el.onclick=fn;
    buttons.append(el);
  }
  if(margins.some(Boolean))button('reset',t('Reset','重置'),()=>apply(true));
  button('cancel',t('Cancel','取消'),()=>close(true));
  button('apply',t('Apply','应用'),()=>apply(false));
  layer.append(buttons);
  stack.append(layer);layer.focus({preventScroll:true});
  layer.onpointerdown=e=>{
    e.stopPropagation();
    if(e.button!==0||!rect.contains(e.target))return;
    e.preventDefault();
    const side=e.target.dataset.cropDir,begin={left,right,top,bottom},frame=layer.getBoundingClientRect();
    const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
    const dxMin=Math.min(.5,12/frame.width),dyMin=Math.min(.5,12/frame.height);
    rect.setPointerCapture(e.pointerId);
    rect.onpointermove=p=>{
      if(p.pointerId!==e.pointerId||!rect.hasPointerCapture(p.pointerId))return;
      const dx=(p.clientX-e.clientX)/frame.width,dy=(p.clientY-e.clientY)/frame.height;
      if(!side){
        const x=clamp(dx,-begin.left,1-begin.right),y=clamp(dy,-begin.top,1-begin.bottom);
        left=begin.left+x;right=begin.right+x;top=begin.top+y;bottom=begin.bottom+y;
      }else{
        if(side.includes('w'))left=clamp(begin.left+dx,0,right-dxMin);
        if(side.includes('e'))right=clamp(begin.right+dx,left+dxMin,1);
        if(side.includes('n'))top=clamp(begin.top+dy,0,bottom-dyMin);
        if(side.includes('s'))bottom=clamp(begin.bottom+dy,top+dyMin,1);
      }
      position();
    };
    rect.onpointercancel=()=>close(true);
  };
  layer.onclick=e=>e.stopPropagation();
  document.addEventListener('pointerdown',e=>{if(!layer.contains(e.target))close();},{capture:true,signal});
  window.addEventListener('blur',()=>close(),{signal});
  window.addEventListener('keydown',e=>{
    if(e.key==='Escape'||e.key==='Enter'&&e.target===layer){
      e.preventDefault();e.stopPropagation();
      if(e.key==='Escape')close(true);else apply(false);
    }else if(e.ctrlKey||e.metaKey)close();
  },{capture:true,signal});
}
