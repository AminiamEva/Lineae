import {H,PITCH,paragraphMetrics} from './layout.mjs';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';

// Paper coordinates always refer to full sheets. Compact mode is a view
// transform, shared by the canvas, controls, scroll anchors and hit tests.
export function sheetSpace(layout,compact){
  if(!compact)return {top:0,pitch:PITCH};
  let top=layout.top,bottom=layout.bottom;
  if(layout.views){
    const view=layout.views[0];
    const p=layout.doc&&paragraphMetrics(layout.source,layout.doc).page;
    if(!p?.authoritative||!view||layout.views.some(v=>v.height!==view.height||v.scale!==view.scale))
      return {top:0,pitch:H};
    const k=view.scale*65536*CSS_PER_SP;
    top=p.topMargin*k;
    bottom=(p.topMargin+p.textHeight)*k;
    if(top<0||bottom>view.height||!(top<bottom))return {top:0,pitch:H};
  }
  if(!(top>=0&&bottom>top))return {top:0,pitch:H};
  // Tall first rows and floating objects can legitimately protrude into a
  // margin. Never crop foreground content or a protected source target.
  function include(row){
    const y=row.y-(row.page?row.page-1:Math.floor(row.y/PITCH))*PITCH;
    top=Math.min(top,y);
    bottom=Math.max(bottom,y+row.height);
  }
  for(const line of layout.lines)include(line);
  for(const target of layout.targets??[])include(target);
  for(const cell of layout.objects)include(cell);
  top=Math.max(0,top);
  return {top,pitch:Math.min(H,bottom)-top};
}

export function projectY(space,y){
  return y-space.top-Math.floor(y/PITCH)*(PITCH-space.pitch);
}
export function sourceY(space,y){
  return y+space.top+Math.floor(y/space.pitch)*(PITCH-space.pitch);
}
