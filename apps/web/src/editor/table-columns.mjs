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

export function paragraphColumnWidths(columns){
  const specs=(columns??'').replaceAll('|','');
  if(!/^(?:p\{\d+(?:\.\d+)?pt\})+$/.test(specs))return null;
  return columnSpecs(specs).map(spec=>parseFloat(spec.width));
}

// TipTap colwidth values are HTML-only. Reconstruct each physical column from
// the TeX source, accounting for both tabcolsep lengths and a grid rule.
export function syncTableColumnWidths(table,columns){
  const widths=paragraphColumnWidths(columns);
  if(!widths&&!table.hasAttribute('data-fixed-paragraphs'))return;
  const cols=table.querySelectorAll(':scope > colgroup > col');
  const fixed=widths&&widths.length===cols.length;
  table.toggleAttribute('data-fixed-paragraphs',Boolean(fixed));
  let total=0;
  cols.forEach((col,index)=>{
    if(!fixed)return col.style.removeProperty('--paragraph-column');
    const width=(widths[index]+12+.4)*96/72.27;
    col.style.setProperty('--paragraph-column',width+'px');
    total+=width;
  });
  if(fixed)table.style.setProperty('--paragraph-table',total+'px');
  else table.style.removeProperty('--paragraph-table');
}
