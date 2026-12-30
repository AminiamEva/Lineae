import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {ink} from './type.mjs';
import {bounds} from './model.mjs';
import {PITCH} from './layout.mjs';

// Source mappings intentionally omit opaque environments. Use physical
// display rows for dimming only, never as evidence of editable positions.
// A single fill keeps overlapping boxes at the same opacity.
export function shadeStale(ctx,draft,view,page,live){
  const {first,mask}=draft,boxes=mask.get(page)??[];
  const k=view.scale*CSS_PER_SP,occluded=[];
  ctx.beginPath();
  for(const b of boxes)if(!b.erase)ctx.rect(b.x-2,b.y-2,b.width+4,b.height+4);
  if(page>=first.page){
    // Standalone rules and images need not belong to a text row.
    for(const op of view.dl?.other??[]){
      const i=op[0]==='i'?2:op[0]==='r'?1:0;
      if(!i)continue;
      const y=view.top+op[i+1]*k;
      if(page===first.page&&y<first.y)continue;
      ctx.rect(view.left+op[i]*k,y,op[i+2]*k,op[i+3]*k);
    }
    for(const line of view.dl?.lines??[]){
      const baseline=view.top+line.y*k;
      if(page===first.page&&baseline<first.base-.1)continue;
      // List labels often hang outside the declared hbox.
      let left=line.x,right=line.x+line.w;
      for(const item of line.items??[])if(item[0]==='g'){
        left=Math.min(left,item[4]);
        right=Math.max(right,item[4]+(item[6]??0));
      }
      // A theorem's generated run-in title precedes the first editable
      // glyph. Keep it on the clean canvas during the entire draft.
      if(page===first.page&&(first.keepLabel||first.block.generatedLabel)&&Math.abs(baseline-first.base)<.1)
        left=Math.max(left,(first.x-view.left)/k);
      const x=view.left+left*k,y=baseline-line.h*k,w=(right-left)*k,h=(line.h+line.d)*k;
      ctx.rect(x-3,y-3,w+6,h+6);
      // A growing draft may bisect an old baseline. Hide that old line
      // as a whole instead of leaving fragments between the new rows.
      if(live.some(r=>h<=2*r.height&&r.y<y+h&&r.y+r.height>y&&r.x<x+w&&r.x+r.width>x))
        occluded.push([x-2,y-2,w+4,h+4]);
    }
  }
  ctx.fillStyle='rgba(255,255,255,.58)';
  ctx.fill();
  ctx.fillStyle='#fff';
  for(const rect of occluded)ctx.fillRect(...rect);
  for(const b of boxes)if(b.erase)ctx.fillRect(b.x-1,b.y-1,b.width+2,b.height+2);
}

// Rasterize only a visible page, once per native drawing or zoom. A
// selection, caret or draft must never contaminate this backing image.
export function nativeInk(canvas,overlay,sheet,ratio,state,prior){
  const {layout,selection,active,marks}=state;
  const view=layout.views[sheet],offset=sheet*PITCH;
  const [a,b]=bounds(selection);
  const back=canvas.native;
  // Neighbouring overlays carry identical stale masks for the entire
  // burst. Redraw them only when the live paragraph enters or leaves.
  const previous=prior?.layout.veil,draft=layout.veil;
  const sameMask=draft&&previous?.base===draft.base&&previous.from===draft.from&&
    !previous.dirtyPages.has(sheet+1)&&!draft.dirtyPages.has(sheet+1);
  const strip=layout.preview??layout.patch;
  const preview=strip?.page===sheet+1?strip:null;
  if(back?.view!==view||back.ratio!==ratio||back.preview!==preview){
    // The visible page is itself the clean raster. Never write UI ink here.
    const base=canvas.getContext('2d');
    base.save();
    try{
      base.resetTransform();
      // A growing opaque paragraph strip replaces all its previous ink.
      // Shrinking or moving the strip must first restore the original page.
      const old=back?.preview?.bounds,next=preview?.bounds;
      const covered=next&&(!back?.preview||old&&next.start<=old.start&&next.finish>=old.finish&&
        next.left<=old.left&&next.left+next.width>=old.left+old.width);
      if(back?.view!==view||back.ratio!==ratio||!covered){
        base.fillStyle='#fff';base.fillRect(0,0,canvas.width,canvas.height);
        view.draw(base,ratio);
      }
      preview?.draw(base,ratio);
    }finally{base.restore();}
    canvas.native={view,bitmap:canvas,ratio,preview};
    view.prefetch?.();
  }else if(prior&&a===b&&prior.selection.anchor===prior.selection.head&&
    !active&&!prior.active&&prior.marks===marks&&prior.layout.field===layout.field&&
    (sameMask||previous===draft)&&prior.layout.echo===layout.echo&&prior.layout.band===layout.band&&
    (!marks||prior.layout===layout))return false;
  const ctx=overlay.getContext('2d');
  ctx.resetTransform();
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.setTransform(ratio,0,0,ratio,-ratio*view.left,-ratio*offset);
  if(layout.veil){
    const live=layout.lines.filter(row=>row.local&&row.page===sheet+1);
    shadeStale(ctx,draft,view,sheet+1,live);
    if(draft.cover&&draft.first.page===sheet+1){
      const {x,y,width,height}=draft.cover;
      ctx.fillStyle='#fff';
      ctx.fillRect(x-1,y-1,width+2,height+2);
    }
    for(const row of live){
      ctx.fillStyle='#fff';
      ctx.fillRect(row.x-1,row.y,row.width+2,row.height);
    }
  }
  const band=layout.band;
  if(band?.page===sheet+1){
    const {top,bottom,shift}=band;
    const y=Math.ceil((bottom-offset)*ratio);
    const dy=Math.round(shift*ratio);
    const start=top===bottom?y:Math.floor((top-offset)*ratio);
    ctx.save();ctx.resetTransform();
    ctx.fillStyle='white';ctx.fillRect(0,start,canvas.width,canvas.height-start);
    if(y<canvas.height)ctx.drawImage(canvas,0,y,canvas.width,canvas.height-y,
      0,y+dy,canvas.width,canvas.height-y);
    band.draw?.(ctx,ratio);
    ctx.restore();
  }
  const e=layout.echo;
  if(e&&e.row.page===sheet+1){
    const {row,left,right,insert,shift}=e;
    const w=Math.max(0,row.x+row.width-right);
    ctx.fillStyle='#fff';
    ctx.fillRect(left,row.y,w+right-left+Math.max(0,shift),row.height);
    if(w)ctx.drawImage(canvas,(right-view.left)*ratio,(row.y-offset)*ratio,w*ratio,row.height*ratio,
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
    const sx=(right-view.left)*ratio,sy=(row.y-offset)*ratio;
    // A preceding math commit may have shifted the sibling's text. Take
    // just this strip from the composite before clearing it, never a page.
    let strip;
    if(w&&e?.row.page===sheet+1){
      strip=document.createElement('canvas');
      strip.width=Math.ceil(w*ratio);strip.height=Math.ceil(row.height*ratio);
      const copy=strip.getContext('2d');
      copy.drawImage(canvas,-sx,-sy);copy.drawImage(overlay,-sx,-sy);
    }
    ctx.fillStyle='white';ctx.fillRect(left,row.y,right-left+w+shift,row.height);
    if(w)ctx.drawImage(strip??canvas,strip?0:sx,strip?0:sy,w*ratio,row.height*ratio,
      right+shift,row.y,w,row.height);
  }
  if((!layout.held||layout.lockedFrom)&&(marks||a!==b||active)){
    for(const line of layout.lines){
      if(line.page!==sheet+1||line.local)continue;
      for(const c of line.cells){
        if(state.math&&active&&c.atom===active&&active.type==='math'){
          ctx.fillStyle='white';ctx.fillRect(c.x,c.y,c.width,c.height);
        }else if(a!==b&&c.to>a&&c.from<b){
          ctx.fillStyle='rgba(98,150,78,.25)';
          ctx.fillRect(c.x,c.y,Math.max(c.width,1),c.height);
        }
      }
    }
  }
  ctx.resetTransform();
}
