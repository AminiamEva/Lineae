import {readGroup,columnSpecs} from '../../latex/table-spans.mjs';

const alignPrefix={
  left:'>{\\raggedright\\arraybackslash}',
  center:'>{\\centering\\arraybackslash}',
  right:'>{\\raggedleft\\arraybackslash}',
};
const prefixAlign=[
  [/\\centering\b/,'center'],
  [/\\raggedleft\b/,'right'],
  [/\\raggedright\b/,'left'],
];

function skipColumnGroup(source,index){
  const group=readGroup(source,index);
  return group?group.end:null;
}

// Walk a tabular preamble into column tokens, keeping prefixes and rules.
export function tableColumnTokens(source){
  if(typeof source!=='string')return null;
  const tokens=[];
  for(let i=0;i<source.length;){
    const start=i,token=source[i++];
    if(/\s/.test(token))continue;
    if(token==='|'){tokens.push({type:'rule',from:start,to:i,text:'|'});continue;}
    if('lcr'.includes(token)){tokens.push({type:'column',from:start,to:i,text:token,align:{l:'left',c:'center',r:'right'}[token],width:null});continue;}
    if('@!><'.includes(token)){
      const end=skipColumnGroup(source,i);
      if(end==null)return null;
      tokens.push({type:token,from:start,to:end,text:source.slice(start,end)});
      i=end;continue;
    }
    if('pmb'.includes(token)){
      const end=skipColumnGroup(source,i);
      if(end==null)return null;
      tokens.push({type:'column',from:start,to:end,text:source.slice(start,end),align:'left',width:source.slice(i+1,end-1)});
      i=end;continue;
    }
    if(token==='*'){
      const count=readGroup(source,i),body=count&&readGroup(source,count.end);
      if(!count||!body||!/^\d+$/.test(count.value)||Number(count.value)>4096)return null;
      tokens.push({type:'repeat',from:start,to:body.end,text:source.slice(start,body.end)});
      i=body.end;continue;
    }
    return null;
  }
  return tokens;
}

function columnEntries(source){
  const tokens=tableColumnTokens(source);
  if(!tokens)return null;
  const columns=[];
  let prefixFrom=null,align=null;
  for(const token of tokens){
    if(token.type==='>'){
      if(prefixFrom==null)prefixFrom=token.from;
      const found=prefixAlign.find(([pattern])=>pattern.test(token.text));
      if(found)align=found[1];
      continue;
    }
    if(token.type!=='column'){prefixFrom=null;align=null;continue;}
    columns.push({...token,prefixFrom:prefixFrom??token.from,align:align??token.align});
    prefixFrom=null;align=null;
  }
  return columns;
}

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

export function insertedColumnToken(columns,index){
  const entries=columnEntries(columns??'');
  if(!entries?.length)return 'l';
  const neighbor=entries[Math.max(0,Math.min(index,entries.length)-1)]??entries[0];
  return /^[lcr]$/.test(neighbor.text)?neighbor.text:'l';
}

export function alignTableColumn(columns,index,align){
  const letter={left:'l',center:'c',right:'r'}[align];
  const entries=columnEntries(columns??'');
  const column=entries?.[index];
  if(!letter||!column)return null;
  if(/^[lcr]$/.test(column.text))
    return columns.slice(0,column.from)+letter+columns.slice(column.to);
  if(!/^[pmb]\{/.test(column.text))return null;
  const prefix=align==='left'?'':alignPrefix[align];
  return columns.slice(0,column.prefixFrom)+prefix+column.text+columns.slice(column.to);
}

export function serializedColumnSpec(columns,{border=null,leftRule=false,rightRule=false,middleVerticalRule=false}={}){
  const tokens=tableColumnTokens(columns??'');
  if(!tokens)return columns;
  const parts=[];
  let pending=[];
  const flushColumn=text=>{
    parts.push(pending.join('')+text);
    pending=[];
  };
  for(const token of tokens){
    if(token.type==='rule')continue;
    if(token.type==='column'||token.type==='repeat')flushColumn(token.text);
    else pending.push(token.text);
  }
  if(pending.length)parts.push(pending.join(''));
  if(!parts.length)return columns;
  const grid=border==='grid';
  const outer=border==='outer'||grid;
  const middle=grid||middleVerticalRule;
  if(!grid&&!outer&&!leftRule&&!rightRule&&!middleVerticalRule)return columns;
  let result=parts.join(middle?'|':'');
  if(outer||leftRule)result='|'+result;
  if(outer||rightRule)result=result+'|';
  return result;
}

export function paragraphColumnWidths(columns){
  const entries=columnEntries(columns??'');
  if(!entries?.length||entries.some(entry=>!/^p\{\d+(?:\.\d+)?pt\}$/.test(entry.text)))return null;
  return entries.map(entry=>parseFloat(entry.width));
}

export function paragraphColumns(widths,{rules=false}={}){
  const body=widths.map(width=>'p{'+Number(width).toFixed(2)+'pt}').join(rules?'|':'');
  return rules?'|'+body+'|':body;
}

export function fitPageTableColumns(widthPx,cols,minimum=12){
  const text=(widthPx*72.27/96-.4)/cols-12.4;
  return paragraphColumns(Array(cols).fill(Math.max(minimum,text)));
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
