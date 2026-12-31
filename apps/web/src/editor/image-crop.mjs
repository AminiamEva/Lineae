// Both paper editors share the same crop controls and edge constraints.
export function createCropLayer(startCropDrag,t){
  const cropLayer=document.createElement('div');
  cropLayer.className='image-crop-layer';
  cropLayer.hidden=true;
  const cropMasks={};
  for(const side of ['top','right','bottom','left']){
    const mask=document.createElement('div');
    mask.className='image-crop-mask';
    mask.dataset.cropMask=side;
    cropLayer.append(mask);
    cropMasks[side]=mask;
  }
  const cropBox=document.createElement('div');
  cropBox.className='image-crop-box';
  cropLayer.append(cropBox);
  for(const dir of ['nw','n','ne','e','se','s','sw','w']){
    const handle=document.createElement('span');
    handle.className='image-crop-handle';
    handle.dataset.cropDir=dir;
    handle.addEventListener('pointerdown',event=>startCropDrag(dir,event));
    cropBox.append(handle);
  }
  const cropActions=document.createElement('div');
  cropActions.className='image-crop-actions';
  const cropCancel=document.createElement('button');
  cropCancel.type='button';cropCancel.className='image-crop-cancel';cropCancel.textContent='✕';
  cropCancel.setAttribute('aria-label',t('取消','Cancel'));cropCancel.title=t('取消','Cancel');
  const cropApply=document.createElement('button');
  cropApply.type='button';cropApply.className='image-crop-apply';cropApply.textContent='✓';
  cropApply.setAttribute('aria-label',t('应用','Apply'));cropApply.title=t('应用','Apply');
  cropActions.append(cropCancel,cropApply);
  cropLayer.append(cropActions);
  return {cropLayer,cropMasks,cropBox,cropApply,cropCancel};
}

export function cropDrag(start,direction,dx,dy){
  const {width,height}=start;
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const min=16,next={left:start.left,top:start.top,right:start.right,bottom:start.bottom};
  if(direction.includes('w'))next.left=clamp(start.left+dx,0,width-start.right-min);
  if(direction.includes('e'))next.right=clamp(start.right-dx,0,width-start.left-min);
  if(direction.includes('n'))next.top=clamp(start.top+dy,0,height-start.bottom-min);
  if(direction.includes('s'))next.bottom=clamp(start.bottom-dy,0,height-start.top-min);
  return next;
}
