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
  const continuing=previous?.held===base;
  const at=change?.edits[0]?.from??selection.head;
  const anchor=continuing&&at>=previous.anchor?.line.from?previous.anchor:locate(base,at);
  // Pagination can propagate to the end, including pages not yet visible.
  // An edit without a trustworthy source placement invalidates every page.
  const first=anchor&&at>=anchor.line.from&&
    (continuing||change?.before===base.source&&at<=anchor.line.to)?anchor.line.page:1;
  const firstPending=Math.min(first,continuing?previous.firstPending:first);
  const lines=[];
  if(anchor&&part?.runs){
    const {x,line}=anchor;
    let units;
    const current={...line,block,part,from:part.bodyFrom,to:part.bodyTo,
      get cells(){return units??=addresses(part,x);},
      stops:[{pos:selection.head,x}]};
    lines.push(current);
  }
  // Keep the last native preview visible between keystrokes, without
  // reusing any paragraph addresses from that revision.
  const preview=continuing&&anchor===previous.anchor?previous.preview:null;
  return {source,doc,revision,phase:'pending',held:base,anchor,firstPending,preview,patch:base.patch,
    views:base.views,band:base.band,pages:base.pages,width:base.width,fontSize:base.fontSize,
    left:base.left,top:base.top,lines,frames:[],areas:[],rules:[],
    // Only retained for observing which images are on the frozen page.
    objects:base.objects.filter(c=>c.atom.type==='image')};
}

// A previous page may contain a float authored AFTER the edit. Revalidate
// each source range instead of assuming page order implies source order.
// Only offer whole, unchanged prose blocks while rtex is behind.
export function verifiedPrefix(layout){
  const {held,firstPending,source,doc}=layout;
  let prefix=0;
  while(prefix<source.length&&source[prefix]===held.source[prefix])prefix++;
  const valid=new Map();
  const blocks=new Map(doc.blocks.map(b=>[b.from,b]));
  for(const line of held.lines){
    const {block}=line;
    if(valid.has(block))continue;
    const next=blocks.get(block.from);
    valid.set(block,block.type==='paragraph'&&next?.type==='paragraph'&&
      next.to===block.to&&block.to<=prefix?next:null);
  }
  for(const line of held.lines){
    if(line.page>=firstPending||line.cells.some(c=>c.atom))valid.set(line.block,null);
  }
  return held.lines.flatMap(line=>{
    const block=valid.get(line.block);
    return block?[{...line,part:block,block}]:[];
  });
}

export function renderingDeadline(onExpire,clock=globalThis){
  let timer,tracked;
  function clear(){
    clock.clearTimeout(timer);
    tracked=null;
  }
  function watch(layout){
    if(!layout?.held){clear();return;}
    if(tracked?.held===layout.held&&tracked.revision===layout.revision)return;
    clear();
    tracked=layout;
    timer=clock.setTimeout(()=>{
      if(tracked===layout)onExpire(layout);
    },700);
  }
  return {watch,clear};
}
