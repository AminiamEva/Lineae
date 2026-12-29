import {bounds,inside} from './model.mjs';
import {fontSizes,blockSizeName} from './font-sizes.mjs';
import {clearStyle,markOpen,scopesAt} from './prose.mjs';
import {format} from './operations.mjs';
import {runStyles} from './package-text.mjs';

const sizeMark=mark=>mark.startsWith('size:');
function sizeOf(marks,base){
  const mark=marks?.findLast(sizeMark);
  return mark?mark.slice(5)+'pt':base;
}

export function fontSizeState(m,pending,block,part,runs){
  const [a,b]=bounds(m.selection);
  const defaultFontSize=m.doc.sizes[blockSizeName(block)]+'pt';
  const off={fontSize:'',defaultFontSize,canSetFontSize:false};
  if(!part?.runs||a<part.bodyFrom||b>part.bodyTo)return off;
  const left=scopesAt(part,a);
  if(!left)return off;
  if(a===b){
    const fontSize=sizeOf(pending,sizeOf(runStyles(left),defaultFontSize));
    return {fontSize,defaultFontSize,canSetFontSize:true};
  }
  const right=scopesAt(part,b);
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
