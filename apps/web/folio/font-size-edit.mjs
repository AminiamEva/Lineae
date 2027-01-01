import {bounds,inside,slices} from './model.mjs';
import {fontSizes,blockSizeName} from './font-sizes.mjs';
import {clearStyle,markOpen,scopesAt} from './prose.mjs';
import {format} from './operations.mjs';
import {runStyles} from './package-text.mjs';

const sizeMark=mark=>mark.startsWith('size:');
function sizeOf(marks,base){
  const mark=marks?.findLast(sizeMark);
  return mark?mark.slice(5)+'pt':base;
}

function defaultSize(m,block,part,runs){
  if(part?.argument&&slices(block).some(p=>p.runs?.some(r=>
      r.arguments?.includes(part)&&m.source.startsWith('\\footnote',r.from))))return 'footnotesize';
  const script=marks=>marks?.some(k=>k==='superscript'||k==='subscript');
  if(runs?.length?runs.every(r=>script(r.marks)):
    script(scopesAt(part,m.selection.head)?.map(s=>s.mark)))return 'scriptsize';
  return blockSizeName(block);
}

// A paper selection starts at the first visible letter, not the prefix of
// its style command. Enclose only complete endpoint groups. Record retained
// delimiters so both selection ends land back on the original words.
function rangeForSize(m,part){
  const [a,b]=bounds(m.selection);
  let from=a,to=b,start=0,end=0;
  for(const scope of (scopesAt(part,a)??[]).toReversed()){
    if(scope.bodyFrom!==from||scope.to>b||scope.link||scope.internalLink)break;
    if(!sizeMark(scope.mark))start+=scope.bodyFrom-scope.from;
    from=scope.from;
  }
  for(const scope of (scopesAt(part,b)??[]).toReversed()){
    if(scope.bodyTo!==to||scope.from<a||scope.link||scope.internalLink)break;
    if(!sizeMark(scope.mark))end+=scope.to-scope.bodyTo;
    to=scope.to;
  }
  if(!start&&!end)return;
  for(const scope of (scopesAt(part,a)??[]).toReversed()){
    if(sizeMark(scope.mark)&&scope.bodyFrom===from&&scope.bodyTo===to){
      from=scope.from;
      to=scope.to;
    }
  }
  const reverse=m.selection.anchor>m.selection.head;
  const selection=reverse?{anchor:to,head:from}:{anchor:from,head:to};
  return {selection,start,end,reverse};
}

export function fontSizeState(m,pending,block,part,runs){
  const [a,b]=bounds(m.selection);
  const defaultFontSize=m.doc.sizes[defaultSize(m,block,part,runs)]+'pt';
  const off={fontSize:'',defaultFontSize,canSetFontSize:false};
  if(!part?.runs||a<part.bodyFrom||b>part.bodyTo)return off;
  const range=a!==b&&rangeForSize(m,part);
  const [from,to]=range?bounds(range.selection):[a,b];
  const left=scopesAt(part,from);
  if(!left)return off;
  if(a===b){
    const fontSize=sizeOf(pending,sizeOf(runStyles(left),defaultFontSize));
    return {fontSize,defaultFontSize,canSetFontSize:true};
  }
  const right=scopesAt(part,to);
  if(!right||!runs?.length)return off;
  const current=sizeOf(runs[0].marks,defaultFontSize);
  const fontSize=runs.every(r=>sizeOf(r.marks,defaultFontSize)===current)?current:'';
  // A range may cross size groups only if clearing them leaves balanced
  // surrounding markup. A shared font declaration also owns other styles.
  const outer=left.filter(scope=>!sizeMark(scope.mark));
  const end=right.filter(scope=>!sizeMark(scope.mark));
  const nested=outer.at(-1);
  const protectedSize=scope=>scope.mark==='font'&&scope.styles?.some(sizeMark)||
    sizeMark(scope.mark)&&(scope.from<nested?.from||m.source.slice(scope.from,scope.bodyFrom).includes('%'));
  const canSetFontSize=outer.length===end.length&&outer.every((scope,i)=>scope===end[i])&&
    runs.every(r=>r.type==='text'&&!r.scopes?.some(protectedSize));
  return {fontSize,defaultFontSize,canSetFontSize};
}

export function fontSizeEdit(m,value,pending=[]){
  const [a,b]=bounds(m.selection),{block,part}=inside(m.doc,a);
  const runs=a===b?null:part?.runs?.filter(r=>r.to>a&&r.from<b);
  const {fontSize,defaultFontSize,canSetFontSize}=fontSizeState(m,[],block,part,runs);
  if(!canSetFontSize||value!==defaultFontSize&&!fontSizes.some(n=>value===n+'pt'))return;
  const mark='size:'+value.slice(0,-2);
  if(a===b){
    const next=pending.filter(key=>!sizeMark(key));
    if(value!==fontSize)next.push(mark);
    return {pending:next};
  }
  if(value===fontSize)return {next:m.selection};
  const range=rangeForSize(m,part);
  if(range){
    const {selection,start,end,reverse}=range;
    const op=fontSizeEdit({...m,selection},value);
    if(!op?.edits?.length)return;
    const [from,to]=bounds(op.next);
    op.next=reverse?{anchor:to-end,head:from+start}:{anchor:from+start,head:to-end};
    return op;
  }
  if(!runs.some(r=>r.marks?.some(sizeMark)))return format(m,mark);
  const op=clearStyle(m,'size');
  if(!op?.edits.length||value===defaultFontSize)return op;
  // Attach the new delimiters to the same splices that remove/split the
  // old ones. No intermediate parse, transaction or source replacement.
  const open=markOpen(mark),first=op.edits[0],last=op.edits.at(-1);
  if(first.from<=a)first.insert+=open;
  else op.edits.unshift({from:a,to:a,insert:open});
  if(last.to>=b)last.insert='}'+last.insert;
  else op.edits.push({from:b,to:b,insert:'}'});
  return {edits:op.edits,next:{anchor:op.next.anchor+open.length,head:op.next.head+open.length}};
}
