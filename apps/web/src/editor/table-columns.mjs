import {readGroup,columnSpecs} from '../../latex/table-spans.mjs';

// Edit only column tokens; retain the author's rules, declarations and spacing.
export function changeTableColumns(source,from,to,insert='') {
  const spans=[];
  for(let i=0;i<source.length;) {
    const start=i,token=source[i++];
    if(/[\s|]/.test(token))continue;
    if('lcr'.includes(token)){spans.push({from:start,to:i});continue;}
    const group=readGroup(source,i);
    if(!group)return null;
    i=group.end;
    if('pmb'.includes(token)){spans.push({from:start,to:i});continue;}
    if('@!><'.includes(token))continue;
    // Repetition cannot be cut without first mapping its logical columns.
    // Preserve the rest of the declaration while expanding only that group.
    if(token==='*' && /^\d+$/.test(group.value)) {
      const repeated=readGroup(source,i);
      if(!repeated || Number(group.value)>4096)return null;
      return changeTableColumns(source.slice(0,start)+repeated.value.repeat(Number(group.value))+source.slice(repeated.end),from,to,insert);
    }
    return null;
  }
  if(!columnSpecs(source)||from<0||to<from||to>spans.length)return null;
  if(from===to) {
    const at=from===0?spans[0].from:spans[from-1].to;
    return source.slice(0,at)+insert+source.slice(at);
  }
  let result=source;
  for(let i=to-1;i>=from;i--)result=result.slice(0,spans[i].from)+result.slice(spans[i].to);
  return result;
}

