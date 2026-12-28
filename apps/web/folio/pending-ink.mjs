import {inside} from './model.mjs';
import {locate} from './layout.mjs';

const clusters=new Intl.Segmenter(undefined,{granularity:'grapheme'});

// Keyboard operations can outpace a warm frame. These addresses describe
// source units only. They must never be painted as glyphs or hit by a mouse.
function addresses(part,x){
  const cells=[];
  for(const r of part?.runs??[]){
    if(r.type!=='text'||r.atomic){
      cells.push({from:r.from,to:r.to,text:r.text??'',x,width:0,atom:r.type==='text'?undefined:r});
      continue;
    }
    const at=i=>r.offsets?.[i]??r.from+i;
    for(const {index,segment} of clusters.segment(r.text)){
      cells.push({from:at(index),to:at(index+segment.length),text:segment,x,width:0});
    }
  }
  return cells;
}

// Hold the last accepted page while retaining a live source selection.
// The pending revision must never qualify as a published TeX revision.
export function pendingInk(base,model,previous){
  const {source,doc,selection,revision,change}=model;
  const {block,part}=inside(doc,selection.head);
  const anchor=previous?.held===base?previous.anchor:
    locate(base,change?.before===base.source?change.edits[0].from:selection.head);
  const lines=[];
  if(anchor&&part?.runs){
    const {x,line}=anchor;
    let units;
    const current={...line,block,part,from:part.bodyFrom,to:part.bodyTo,
      get cells(){return units??=addresses(part,x);},
      stops:[{pos:selection.head,x}]};
    lines.push(current);
  }
  return {source,doc,revision,phase:'pending',held:base,anchor,
    views:base.views,band:base.band,pages:base.pages,width:base.width,fontSize:base.fontSize,
    left:base.left,top:base.top,lines,frames:[],areas:[],rules:[],
    // Only retained for observing which images are on the frozen page.
    objects:base.objects.filter(c=>c.atom.type==='image')};
}
