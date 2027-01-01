import {objectEdit} from './object-tools.mjs';
import {resizeImage} from './operations.mjs';
import {parseImageBlock} from '../latex/images.mjs';

const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const factors={pt:1,bp:72.27/72,mm:72.27/25.4,cm:72.27/2.54,in:72.27};

// A drag is relative to the visible viewport. An existing TeX trim is an
// absolute inset from the original image, in left/bottom/right/top order.
export function cropInsets(source,obj){
  if(!obj?.viewport||obj.axes||obj.atom.decorated)return;
  const attrs=parseImageBlock(source.slice(obj.from,obj.to))?.attrs;
  if(!attrs||attrs.path!==obj.atom.path||attrs.angle||attrs.flipH||attrs.flipV)return;
  if(!attrs.trim)return [0,0,0,0];
  if(!attrs.clip||attrs.trim.length!==4)return;
  const prior=attrs.trim.map(v=>{
    const m=/^(\d+(?:\.\d+)?|\.\d+)(pt|bp|mm|cm|in)$/.exec(v);
    return m?Number(m[1])*factors[m[2]]:NaN;
  });
  if(prior.every(Number.isFinite))return prior;
}

export function cropPicture(m,layout,obj,box){
  const prior=cropInsets(m.source,obj);
  if(!prior||!box||box.width<=0||box.height<=0)return;
  const x=box.x-obj.x,y=box.y-obj.y;
  const offset=[x,obj.height-y-box.height,obj.width-x-box.width,y];
  if(offset.some(v=>!Number.isFinite(v)||v<-.0001)||offset.every(v=>v<.001))return;
  const trim=offset.map((v,i)=>{
    const axis=i%2?'height':'width';
    return +(prior[i]+Math.max(0,v)*obj.viewport[axis]/obj[axis]).toFixed(4)+'pt';
  });
  return objectEdit(m,layout,obj.atom,'imageSettings',{trim});
}

export function pictureDrag(obj,dir,dx,dy){
  const {x,y,width,height,measure}=obj;
  if(!(measure>0&&width>0&&height>0))return;
  const delta=dir.includes('e')?dx:dir.includes('w')?-dx:(dir==='s'?dy:-dy)*width/height;
  if(!Number.isFinite(delta+measure)||!delta)return;
  const next=clamp(width+delta,Math.min(width,24),measure);
  const h=height*next/width;
  const ratio=Math.round(1000*next/measure)/1000;
  if(!ratio||Math.abs(width-next)<.5||ratio===Math.round(1000*width/measure)/1000)return;
  return {ratio,x:x+(width-next)*(dir.includes('w')?1:dir.includes('e')?0:.5),
    y:y+(height-h)*(dir.includes('n')?1:dir.includes('s')?0:.5),width:next,height:h};
}

function cropDrag(obj,box,dir,dx,dy){
  const w=Math.min(12,obj.width),h=Math.min(12,obj.height);
  const right=box.x+box.width,bottom=box.y+box.height;
  if(dir==='move')return {...box,x:clamp(box.x+dx,obj.x,obj.x+obj.width-box.width),
    y:clamp(box.y+dy,obj.y,obj.y+obj.height-box.height)};
  const x=dir.includes('w')?clamp(box.x+dx,obj.x,right-w):box.x;
  const y=dir.includes('n')?clamp(box.y+dy,obj.y,bottom-h):box.y;
  return {x,y,width:(dir.includes('e')?clamp(right+dx,x+w,obj.x+obj.width):right)-x,
    height:(dir.includes('s')?clamp(bottom+dy,y+h,obj.y+obj.height):bottom)-y};
}

export function resizePicture(m,layout,obj,ratio){
  if(layout.inputOnly||layout.revision!==m.revision||!layout.objects.includes(obj)||
     !Number.isFinite(ratio)||ratio<=0||ratio>1)return;
  const node=obj.atom;
  const attrs=parseImageBlock(m.source.slice(obj.from,obj.to))?.attrs;
  if(attrs?.height&&!attrs.angle&&!node.wrap){
    return objectEdit(m,layout,node,'imageSettings',{width:ratio.toFixed(3)+'\\linewidth',height:null});
  }
  const change=resizeImage(m,node,ratio);
  if(!change)return;
  const edit=change.edits[0];
  change.next={anchor:node.from,head:node.to+edit.insert.length-(edit.to-edit.from)};
  return change;
}

export function installPictureTools({stack,pages,t,transact,editTarget,focusPaper,protectedText}){
  const panel=document.createElement('div'),buttons=document.createElement('div');
  panel.className='xe-picture';panel.hidden=true;
  buttons.className='xe-crop-buttons';buttons.hidden=true;
  stack.append(panel,buttons);
  let current,drag,crop;
  const position=box=>{
    Object.assign(panel.style,{left:box.x+'px',top:box.y+'px',width:box.width+'px',height:box.height+'px'});
  };
  function finish(accept){
    if(!current)return;
    const {obj,m,layout,target}=current;
    const box=crop;
    crop=null;drag=null;
    panel.classList.remove('cropping');
    buttons.hidden=true;
    position(obj);
    if(!target.current())return;
    if(accept&&box!==obj){
      const change=cropPicture(m,layout,obj,box);
      if(change)return transact(change);
      if(box.x!==obj.x||box.y!==obj.y||box.width!==obj.width||box.height!==obj.height)protectedText();
    }
    focusPaper();
  }
  for(const apply of [true,false]){
    const b=document.createElement('button');
    b.textContent=apply?t('Apply','应用'):t('Cancel','取消');
    b.onmousedown=e=>e.preventDefault();
    b.onclick=()=>finish(apply);
    buttons.append(b);
  }
  for(const dir of ['nw','n','ne','e','se','s','sw','w']){
    const b=dir==='se'?document.getElementById('handle'):document.createElement('button');
    b.dataset.resize=dir;
    b.setAttribute('aria-label',t('Resize image','调整图片大小')+' '+dir.toUpperCase());
    b.style.left=(dir.includes('w')?0:dir.includes('e')?100:50)+'%';
    b.style.top=(dir.includes('n')?0:dir.includes('s')?100:50)+'%';
    b.style.cursor=dir+'-resize';
    panel.append(b);
  }
  panel.onpointerdown=e=>{
    if(!current?.target.current()||e.button!==0||drag)return;
    e.preventDefault();e.stopPropagation();
    const dir=e.target.dataset.resize??'move';
    const start=pages.point(e),box=crop;
    const {obj,m,layout,target}=current;
    const id=e.pointerId;
    drag={id};
    panel.setPointerCapture(id);
    const move=event=>{
      if(drag?.id!==event.pointerId)return;
      const p=pages.point(event),dx=p.x-start.x,dy=p.y-start.y;
      if(box)position(crop=cropDrag(obj,box,dir,dx,dy));
      else position(pictureDrag(obj,dir,dx,dy)??obj);
    };
    panel.onpointermove=move;
    panel.onpointerup=event=>{
      if(drag?.id!==event.pointerId)return;
      move(event);drag=null;
      if(box)return;
      position(obj);
      const p=pages.point(event);
      const next=pictureDrag(obj,dir,p.x-start.x,p.y-start.y);
      if(!next||!target.current())return;
      transact(resizePicture(m,layout,obj,next.ratio));
    };
    panel.onlostpointercapture=panel.onpointercancel=event=>{
      if(drag?.id!==event.pointerId)return;
      drag=null;crop=box;position(box??obj);
    };
  };
  document.addEventListener('keydown',e=>{
    if(!crop&&!drag)return;
    if(e.key==='Escape'||crop&&e.key==='Enter'){
      e.preventDefault();e.stopPropagation();
      finish(e.key==='Enter');
    }
  },true);
  return {
    start(){
      if(!current?.target.current()||!cropInsets(current.m.source,current.obj))return protectedText();
      crop=current.obj;
      panel.classList.add('cropping');
      buttons.hidden=false;
      buttons.style.left=crop.x+'px';buttons.style.top=(crop.y+crop.height+9)+'px';
      focusPaper();
    },
    update(m,layout,active){
      const obj=active?.type==='image'&&!layout.inputOnly&&layout.revision===m.revision&&
        layout.objects.find(c=>c.atom===active&&c.measure>0);
      if(current?.obj===obj&&current?.target.current())return;
      if(!obj&&!current)return;
      crop=null;drag=null;buttons.hidden=true;panel.hidden=!obj;
      panel.classList.remove('cropping');
      current=obj?{obj,m,layout,target:editTarget()}:null;
      if(obj)position(obj);
    },
  };
}
