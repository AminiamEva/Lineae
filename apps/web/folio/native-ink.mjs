import {ink} from './type.mjs';
import {bounds} from './model.mjs';
import {PITCH} from './layout.mjs';

// Rasterize only a visible page, once per native drawing or zoom. A
// selection, caret or draft must never contaminate this backing image.
export function nativeInk(canvas,sheet,ratio,state,first,last,refresh,sx=ratio,sy=ratio){
  const {layout,selection,active}=state;
  const view=layout.views[sheet],offset=sheet*PITCH;
  const [a,b]=bounds(selection);
  let back=canvas.native;
  if(back?.view!==view||back.ratio!==ratio){
    back?.paint?.cancel();
    const bitmap=document.createElement('canvas');
    bitmap.width=canvas.width;bitmap.height=canvas.height;
    const ctx=bitmap.getContext('2d');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,bitmap.width,bitmap.height);
    view.draw(ctx,ratio);
    canvas.native=back={view,bitmap,ratio};
  }
  if(layout.refine&&layout.refine!==back.refine){
    back.paint?.cancel();
    back.refine=layout.refine;
    const paint=back.paint=layout.refine(sheet,canvas.width,canvas.height);
    if(paint)paint.promise.then(()=>{
      if(canvas.native!==back||back.paint!==paint)return;
      back.bitmap=paint.bitmap;back.paint=null;
      refresh();
    },()=>{if(back.paint===paint)back.paint=null;});
  }
  const ctx=canvas.getContext('2d');
  ctx.resetTransform();
  const width=back.bitmap.width;
  ctx.drawImage(back.bitmap,0,first,width,last-first,0,first,width,last-first);
  ctx.setTransform(sx,0,0,sy,-sx*view.left,-sy*offset);
  const band=layout.band;
  if(band?.page===sheet+1){
    const {top,bottom,shift}=band;
    const y=Math.ceil((bottom-offset)*ratio);
    const dy=Math.round(shift*ratio);
    const start=top===bottom?y:Math.floor((top-offset)*ratio);
    ctx.save();ctx.resetTransform();
    ctx.fillStyle='white';ctx.fillRect(0,start,width,last-start);
    const height=Math.min(back.bitmap.height,last-dy)-y;
    if(height>0)ctx.drawImage(back.bitmap,0,y,width,height,0,y+dy,width,height);
    band.draw?.(ctx,ratio);
    ctx.restore();
  }
  const e=layout.echo;
  if(e&&e.row.page===sheet+1){
    const {row,left,right,insert,shift}=e;
    const w=Math.max(0,row.x+row.width-right);
    ctx.fillStyle='#fff';
    ctx.fillRect(left,row.y,w+right-left+Math.max(0,shift),row.height);
    if(w)ctx.drawImage(back.bitmap,(right-view.left)*sx,(row.y-offset)*sy,w*sx,row.height*sy,
      right+shift,row.y,w,row.height);
    for(const c of insert){
      if(c.atom)continue;
      ctx.fillStyle=c.color??'#202222';
      ink(ctx,c,c.x,row.base+(c.shift||0));
      if(state.preedit)ctx.fillRect(c.x,row.base+2,c.width,1);
    }
  }
  const field=layout.field;
  if(field?.row.page===sheet+1){
    const {row,left,right,shift}=field;
    const w=Math.max(0,row.x+row.width-right);
    if(w)ctx.drawImage(canvas,(right-view.left)*sx,(row.y-offset)*sy,w*sx,row.height*sy,
      right+shift,row.y,w,row.height);
    ctx.fillStyle='white';ctx.fillRect(left,row.y,right-left+shift,row.height);
  }
  if(a!==b||active){
    // Blend the union once. Separate translucent fills leave seams at
    // fractional advances and darken overlapping glyph boxes.
    ctx.beginPath();
    for(const line of layout.lines){
      if(line.page!==sheet+1||line.local)continue;
      if(!active&&(line.to<=a||line.from>=b))continue;
      for(const [i,c] of line.cells.entries()){
        if(state.math&&active&&c.atom===active&&active.type==='math'){
          ctx.fillStyle='white';ctx.fillRect(c.x,c.y,c.width,c.height);
        }else if(a!==b&&c.to>a&&c.from<b){
          const next=line.cells[i+1];
          // Formatting braces can separate adjacent painted cells in source.
          const advance=next&&next.to>a&&next.from<b?next.x-c.x:c.width;
          ctx.rect(c.x,c.y,Math.max(c.width,advance,1),c.height);
        }
      }
    }
    if(a!==b){ctx.fillStyle='rgba(98,150,78,.25)';ctx.fill();}
  }
  ctx.resetTransform();
}
