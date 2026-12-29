import {xeLengthSp} from '../../latex/geometry.mjs';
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
      tokens.push({type:'repeat',from:start,to:body.end,text:source.slice(start,body.end),count:Number(count.value),body:body.value});
      i=body.end;continue;
    }
    return null;
  }
  return tokens;
}

// Offsets used for a column operation must refer to the same expanded
// preamble as the physical cells. Validate the model's expansion limits first.
function physicalColumns(source){
  if(!source?.includes('*'))return source??'';
  if(!columnSpecs(source))return null;
  function expand(text){
    const tokens=tableColumnTokens(text);
    if(!tokens)return null;
    let result='',cursor=0;
    for(const token of tokens){
      if(token.type!=='repeat')continue;
      const body=expand(token.body);
      if(body===null||body.length*token.count+result.length>1048576)return null;
      result+=text.slice(cursor,token.from)+body.repeat(token.count);
      cursor=token.to;
    }
    return result+text.slice(cursor);
  }
  return expand(source);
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
    if(token.type==='<'&&columns.length)columns.at(-1).suffixTo=token.to;
    if(token.type!=='column'){prefixFrom=null;align=null;continue;}
    columns.push({...token,suffixTo:token.to,prefixFrom:prefixFrom??token.from,align:align??token.align});
    prefixFrom=null;align=null;
  }
  return columns;
}

// Edit only column tokens; retain the author's rules, declarations and spacing.
export function changeTableColumns(source,from,to,insert='') {
  source=physicalColumns(source);
  const spans=columnEntries(source);
  if(!spans?.length||!columnSpecs(source)||from<0||to<from||to>spans.length)return null;
  if(from===to) {
    const at=from===0?spans[0].prefixFrom:spans[from-1].suffixTo;
    return source.slice(0,at)+insert+source.slice(at);
  }
  let result=source;
  for(let i=to-1;i>=from;i--)result=result.slice(0,spans[i].prefixFrom)+result.slice(spans[i].suffixTo);
  return result;
}

export function insertedColumnToken(columns,index){
  const entries=columnEntries(physicalColumns(columns));
  if(!entries?.length)return 'l';
  const neighbor=entries[Math.max(0,Math.min(index,entries.length)-1)]??entries[0];
  return /^[lcr]$/.test(neighbor.text)?neighbor.text:'l';
}

export function alignTableColumn(columns,index,align){
  const letter={left:'l',center:'c',right:'r'}[align];
  columns=physicalColumns(columns);
  const entries=columnEntries(columns);
  const column=entries?.[index];
  if(!letter||!column)return null;
  const simple=/^[lcr]$/.test(column.text);
  let prefix=columns.slice(column.prefixFrom,column.from);
  for(const declaration of Object.values(alignPrefix))prefix=prefix.replaceAll(declaration,'');
  if(!simple&&align!=='left')prefix+=alignPrefix[align];
  return columns.slice(0,column.prefixFrom)+prefix+(simple?letter:column.text)+columns.slice(column.to);
}

export function serializedColumnSpec(columns,{border=null,leftRule=false,rightRule=false,middleVerticalRule=false}={}){
  const tokens=tableColumnTokens(physicalColumns(columns));
  if(!tokens)return columns;
  const parts=[];
  let pending=[];
  const flushColumn=text=>{
    parts.push(pending.join('')+text);
    pending=[];
  };
  for(const token of tokens){
    if(token.type==='rule')continue;
    if(token.type==='column')flushColumn(token.text);
    else if(token.type==='<'&&parts.length)parts[parts.length-1]+=token.text;
    else pending.push(token.text);
  }
  if(pending.length&&parts.length)parts[parts.length-1]+=pending.join('');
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
  const entries=columnEntries(physicalColumns(columns));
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

// An auto-layout table may contain fixed paragraph columns. Its <col>
// widths are only hints, so constrain the paragraph, not the other cells.
export function mixedParagraphRules(table,selector){
  const widths=JSON.parse(table.dataset.mixedParagraphs);
  const rules=[],occupied=[];
  for(const row of table.rows){
    let column=0;
    for(const cell of row.cells){
      while(occupied[column]>row.rowIndex)column++;
      const width=widths[column];
      if(Number.isFinite(width)&&cell.colSpan===1&&!cell.hasAttribute('data-span-rules'))
        rules.push(selector+' > table > tbody > tr:nth-child('+(row.rowIndex+1)+') > :nth-child('+
          (cell.cellIndex+1)+') > p{width:'+width*96/72.27+'px;overflow-wrap:anywhere}');
      for(let i=0;i<cell.colSpan;i++)occupied[column++]=row.rowIndex+cell.rowSpan;
    }
  }
  return rules;
}

// TipTap colwidth values are HTML-only. Reconstruct each physical column from
// the TeX source, accounting for both tabcolsep lengths and a grid rule.
export function syncTableColumnWidths(table,columns){
  // Rendering accepts any absolute TeX dimension. Keep the stricter pt
  // check for the resize commands, which write their result back in pt.
  const specs=columnSpecs(columns??'');
  const widths=specs?.map(spec=>{
    const length=spec.width&&xeLengthSp(spec.width);
    return length>0?length/65536:null;
  })??[];
  const hasWidths=widths.some(Boolean);
  if(!hasWidths&&!table.matches('[data-fixed-paragraphs],[data-mixed-paragraphs]'))return;
  const cols=table.querySelectorAll(':scope > colgroup > col');
  const fixed=hasWidths&&widths.length===cols.length&&widths.every(Boolean);
  const mixed=hasWidths&&!fixed&&!table.matches('[data-standard-tabular],[data-longtable],[data-tblr],[data-tabularx]');
  if(mixed)table.dataset.mixedParagraphs=JSON.stringify(widths);
  else delete table.dataset.mixedParagraphs;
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
