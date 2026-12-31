import {createCropLayer,cropDrag} from '../editor/image-crop.mjs';
import {texDimension} from '../typesetting/paragraph-parameters.mjs';
import {t} from './i18n.mjs';

// Keep transient crop state outside the manuscript and the parked editor.
// Insets in graphicx refer to the intrinsic image, not its viewport zoom.
export function cropFolioImage(folio){
  const target=folio.state.graphic;
  if(!target?.canCrop)return;
  const image=folio.command('graphic',{target,readBitmap:true});
  if(!image?.naturalWidth||!image.naturalHeight)return;
  const commit=folio.capture();
  const dialog=document.createElement('dialog');
  dialog.className='folio-crop';
  dialog.setAttribute('aria-label',t('裁剪图片','Crop image'));
  const preview=document.createElement('canvas');
  const scale=Math.min(innerWidth*.72/image.naturalWidth,innerHeight*.68/image.naturalHeight);
  const width=preview.width=Math.round(image.naturalWidth*scale);
  const height=preview.height=Math.round(image.naturalHeight*scale);
  if(width<16||height<16)return;
  preview.getContext('2d').drawImage(image,0,0,width,height);
  preview.style.display='block';
  const frame=document.createElement('div');
  frame.style.position='relative';
  const {cropLayer,cropMasks,cropBox,cropApply,cropCancel}=createCropLayer(begin,t);
  cropLayer.hidden=false;
  cropBox.style.pointerEvents='auto';
  cropBox.style.cursor='move';
  cropBox.style.touchAction='none';
  cropBox.addEventListener('pointerdown',e=>begin('move',e));
  frame.append(preview,cropLayer);
  dialog.append(frame);
  const keys=['left','bottom','right','top'];
  const px=(v,i)=>v*(i%2?height/image.naturalHeight:width/image.naturalWidth);
  let insets=Object.fromEntries(keys.map((k,i)=>[k,px(texDimension(target.trim?.[i])??0,i)]));
  if(insets.left+insets.right>=width||insets.top+insets.bottom>=height)return;
  let changed=false;
  function draw(){
    const {left,top,right,bottom}=insets;
    const w=width-left-right,h=height-top-bottom;
    const rect=(el,x,y,w,h)=>Object.assign(el.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'});
    rect(cropBox,left,top,w,h);
    rect(cropMasks.top,0,0,width,top);
    rect(cropMasks.bottom,0,height-bottom,width,bottom);
    rect(cropMasks.left,0,top,left,h);
    rect(cropMasks.right,width-right,top,right,h);
  }
  function begin(dir,event){
    if(event.button!==0)return;
    event.preventDefault();event.stopPropagation();
    const el=event.currentTarget,id=event.pointerId;
    const start={...insets,width,height};
    el.setPointerCapture(id);
    el.onpointermove=e=>{
      if(e.pointerId!==id)return;
      let dx=e.clientX-event.clientX,dy=e.clientY-event.clientY;
      if(dir==='move'){
        dx=Math.max(-start.left,Math.min(start.right,dx));
        dy=Math.max(-start.top,Math.min(start.bottom,dy));
        insets={left:start.left+dx,right:start.right-dx,top:start.top+dy,bottom:start.bottom-dy};
      }else insets=cropDrag(start,dir,dx,dy);
      changed=true;draw();
    };
    el.onlostpointercapture=()=>{el.onpointermove=null;};
  }
  function apply(){
    dialog.close();
    if(!changed)return;
    const trim=keys.map((k,i)=>(insets[k]/px(1,i)*72/96).toFixed(3)+'bp');
    commit('graphic',{target,patch:{trim}});
  }
  cropApply.onclick=apply;
  cropCancel.onclick=()=>dialog.close();
  dialog.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&e.target!==cropCancel){e.preventDefault();apply();}
    if(e.key==='Escape'){e.preventDefault();dialog.close();}
    e.stopPropagation();
  });
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  document.body.append(dialog);
  draw();dialog.showModal();cropApply.focus();
}
