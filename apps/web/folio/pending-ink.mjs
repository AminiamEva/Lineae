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

// Caret feedback may use a measured strip even when it is not interactive.
export function previewStop(layout,pos,affinity=1){
  if(!layout?.preview||layout.preview.revision!==layout.revision||
      layout.lockedFrom&&!layout.liveLines&&!layout.typing)return;
  const stop=locate(layout.preview,pos,affinity);
  if(stop?.pos===pos)return stop;
}

// Continue at one verified caret while a later native strip is in flight.
// Nothing here authorizes a click, a structural edit or a different field.
function continuesText(previous,model,part,prior){
  const {change,selection,doc}=model;
  if(!change?.paperText||change.before!==previous.source||change.edits.length!==1||
      selection.anchor!==selection.head||part?.type!=='paragraph'||
      previous.doc.blocks.length!==doc.blocks.length)return false;
  const {from,to,insert}=change.edits[0],last=prior?.line??previous.typing;
  if(!last||last.part.from!==part.from||from<last.part.bodyFrom||to>last.part.bodyTo||
     selection.head<part.bodyFrom||selection.head>part.bodyTo||/[\r\n]/.test(insert))return false;
  if(last.part.runs.some(r=>r.type!=='text'&&r.from<to&&r.to>from))return false;
  if(previous.liveLines)return previous.liveLines.some(l=>l.from<=from&&to<=l.to);
  const point=previous.typing?.stops[0]?.pos;
  return point!=null&&from<=point&&point<=to;
}

// A verified insertion point can survive a missed shipout even when
// there is no safe rectangle to redraw (math, multiple sheets, floats).
// Keep only nearby parsed text. Never expose raw commands as draft ink.
function typingContext(base,model,anchor,part,continuation,previous){
  const {change,selection}=model;
  if(!change?.paperText||change.edits.length!==1||!anchor||
     selection.anchor!==selection.head||part?.type!=='paragraph')return;
  const {from,to,insert}=change.edits[0],head=selection.head;
  if(/[\r\n]/.test(insert))return;
  if(!continuation){
    const old=anchor.line.block;
    if(change.before!==base.source||old?.type!=='paragraph'||old.from!==part.from||
       anchor.pos!==from||base.doc.blocks.length!==model.doc.blocks.length||
       !anchor.line.cells.some(c=>!c.atom&&c.from<=from&&from<=c.to)||
       !old.runs.some(r=>r.type==='text'&&!r.atomic&&r.from<=from&&to<=r.to))return;
    const next=base.doc.blocks[base.doc.blocks.indexOf(old)+1];
    const complex=next?.type==='image'||next?.type==='table'||old.runs.some(r=>r.type!=='text'||r.atomic||r.marks?.length)||
      base.lines.some(l=>l.block===old&&l.page!==anchor.line.page);
    if(!complex)return;
  }else if(!previous.context&&!previous.liveLines)return;
  const run=part.runs.find(r=>r.type==='text'&&!r.atomic&&r.from<=head&&head<=r.to);
  if(!run)return;
  const at=run.offsets?run.offsets.indexOf(head):head-run.from;
  if(at<0||at>run.text.length)return;
  const index=part.runs.indexOf(run);
  let left=run.text.slice(Math.max(0,at-48),at),right=run.text.slice(at,at+20);
  for(let i=index-1;i>=0&&left.length<44;i--){
    const r=part.runs[i];
    if(r.type!=='text')break;
    left=r.text.slice(-48)+left;
  }
  for(let i=index+1;i<part.runs.length&&right.length<18;i++){
    const r=part.runs[i];
    if(r.type!=='text')break;
    right+=r.text.slice(0,20);
  }
  const before=Array.from(left).slice(-22).join('');
  const after=Array.from(right).slice(0,9).join('');
  if(before||after)return {before,after};
}

// Hold the last accepted page while retaining a live source selection.
// The pending revision must never qualify as a published TeX revision.
export function pendingInk(base,model,previous){
  const {source,doc,selection,revision,change}=model;
  const {block,part}=inside(doc,selection.head);
  // A second edit must start on the sheet the user just saw. Keep a
  // flattened snapshot, never a chain of older pending layouts.
  if(previous?.prefix&&(previous.held===base||previous.held?.origin===base)){
    base={...base,doc:previous.doc,source:previous.source,views:previous.views,
      lines:previous.lines,objects:[],patch:null,origin:base};
  }else if(previous?.held?.origin===base)base=previous.held;
  const continuing=previous?.held===base;
  const at=change?.edits[0]?.from??selection.head;
  const prior=continuing&&change?.before===previous.source&&previewStop(previous,at);
  const extending=continuing&&continuesText(previous,model,part,prior);
  const keep=extending||continuing&&at>=previous.anchor?.line.from&&at<=previous.anchor?.line.part?.bodyTo;
  const anchor=prior||(keep?previous.anchor:locate(base,at));
  // Pagination can propagate to the end, including pages not yet visible.
  // An edit without a trustworthy source placement invalidates every page.
  const first=anchor&&at>=anchor.line.from&&
    (continuing||change?.before===base.source&&at<=anchor.line.to)?anchor.line.page:1;
  let firstPending=Math.min(first,continuing?previous.firstPending:first);
  // LuaTeX breaks the paragraph as a whole. Its opening rows can change
  // on an earlier sheet even when the caret is on the last one.
  if(firstPending>1&&!keep&&anchor?.line.block?.type==='paragraph'){
    for(const row of base.lines)if(row.block===anchor.line.block&&row.page<firstPending)
      firstPending=row.page;
  }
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
  const preview=prior||keep?previous.preview:null;
  const context=typingContext(base,model,anchor,part,extending,previous);
  const typing=extending||context?lines[0]:null;
  return {source,doc,revision,phase:'pending',typing,context,showContext:!!context&&extending&&previous.showContext,held:base,anchor,firstPending,preview,patch:base.patch,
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

// Keep verified stops on both sides of inline objects. Do not expose
// the object's source or bridge the gap with a text selection.
export function textRows(lines){
  const result=[];
  for(const line of lines){
    if(!line.cells.some(c=>c.atom)){result.push(line);continue;}
    let start=0;
    for(let i=0;i<=line.cells.length;i++){
      if(i<line.cells.length&&!line.cells[i].atom)continue;
      if(start<i){
        const cells=line.cells.slice(start,i),first=cells[0],last=cells.at(-1);
        const from=first.from,to=last.to;
        const stops=line.stops.filter(s=>s.pos>=from&&s.pos<=to);
        if(stops[0]?.pos===from&&stops.at(-1)?.pos===to)
          result.push({...line,cells,stops,from,to,x:first.x,width:last.x+last.width-first.x,
            fragment:true,hasObject:false});
      }
      start=i+1;
    }
  }
  return result;
}

// Only the current revision's measured text can reopen during pagination.
// Preserve the prefix, but never add the synthetic pending caret row.
export function withPreview(layout,preview){
  const liveLines=preview?.editable&&preview.revision===layout.revision&&
    preview.page>=layout.firstPending&&preview.lines.every(l=>l.page===preview.page)
    ?textRows(preview.lines):null;
  const next={...layout,preview,showContext:layout.showContext&&preview?.revision!==layout.revision,liveLines:liveLines?.length?liveLines:null};
  if(preview?.keyboardOnly&&preview.revision===layout.revision)
    next.typing=layout.lines.find(line=>line.part===preview.lines[0].part);
  if(layout.lockedFrom){
    const keyboard=!next.liveLines&&!layout.prefix&&next.typing?[next.typing]:[];
    next.lines=(layout.prefix?.lines??verifiedPrefix(layout)).concat(next.liveLines??keyboard);
  }
  else if(next.liveLines)next.lines=liveLines;
  return next;
}

// Retain the old sheet count and the mounted PDF cache until the final
// layout arrives. Old downstream ink never supplies addresses.
export function withPrefix(layout,prefix){
  const count=prefix.views.length;
  if(!layout.held||count<layout.firstPending||count>layout.pages)return layout;
  const waiting=new Set();
  const views=prefix.views.map((view,i)=>{
    if(view)return {...view,cache:layout.views[0].cache};
    waiting.add(i+1);
    return layout.views[i];
  });
  const next={...layout,prefix,typing:null,waiting,views:views.concat(layout.views.slice(count)),
    lockedFrom:count+1,firstPending:count+1,patch:null,objects:[],phase:'prefix'};
  return withPreview(next,null);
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
