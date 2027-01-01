import {mergeRanges} from '../src/editor/selection-ranges.mjs';
import {bounds} from './model.mjs';
import {textChange} from './operations.mjs';

export function addRange(previous,anchor,head){
  if(head===anchor)return previous;
  const [from,to]=bounds(previous),range={from:Math.min(anchor,head),to:Math.max(anchor,head)};
  const ranges=mergeRanges([...(previous.ranges??[{from,to}]),range]);
  const current=ranges.find(r=>r.from<=range.from&&range.to<=r.to);
  return {anchor:head>anchor?current.from:current.to,head:head>anchor?current.to:current.from,
    ...(ranges.length>1&&{ranges})};
}

// The regular editor replaces all spans with one insertion at the first.
// Work against one revision. Guard edits to braces and delimiters can
// extend beyond the visible selection, so reject overlapping patches.
export function replaceRanges(m,layout,text){
  const edits=[];
  let first,limit=-1;
  const {ranges}=m.selection;
  for(const [i,{from,to}] of ranges.entries()){
    const selection={anchor:from,head:to,previousRange:ranges[i-1],nextRange:ranges[i+1]};
    const change=textChange({...m,selection},layout,i?'':text);
    if(!change?.edits?.length)return;
    first??=change;
    const previousEnd=limit;
    for(const e of change.edits){
      if(e.from<previousEnd)return;
      edits.push(e);
      limit=Math.max(limit,e.to??e.from);
    }
  }
  return {...first,edits};
}
