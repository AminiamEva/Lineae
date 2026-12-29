import {group,trivia,clean} from './tblr.mjs';
import {staticCommands} from './source-structure.mjs';

export {group as readGroup};

// Expand each repetition once, keeping separators in their original positions.
// Both the cell model and the border renderer consume the same preamble.
function columnTokens(text,depth){
  if(depth>32)return null;
  const tokens=[];
  for(let at=trivia(text);at<text.length;at=trivia(text,at)){
    const type=text[at++];
    if('lcr|'.includes(type))tokens.push({type});
    else{
      if(!'pmb@!<>*'.includes(type))return null;
      const arg=group(text,trivia(text,at));
      if(!arg)return null;
      at=arg.end;
      if(type==='*'){
        const count=clean(arg.value);
        const body=group(text,trivia(text,at));
        if(!body||!/^\d+$/.test(count))return null;
        const repeated=columnTokens(body.value,depth+1);
        if(!repeated?.length||repeated.length*Number(count)+tokens.length>16384)return null;
        for(let i=0;i<Number(count);i++)tokens.push(...repeated);
        at=body.end;
      }else tokens.push({type,value:arg.value});
    }
    if(tokens.length>16384)return null;
  }
  return tokens;
}

export function columnModel(text,depth=0){
  const tokens=columnTokens(text,depth);
  if(!tokens)return null;
  const edge=()=>({tabcolsep:true,rules:0,at:false,bang:false});
  const specs=[],boundaries=[edge()],formats=[];
  let prefix='',align=null,simple=true;
  for(const {type,value} of tokens){
    const boundary=boundaries.at(-1);
    if(type==='|')boundary.rules++;
    else if(type==='@'){boundary.at=true;boundary.tabcolsep=false;simple=false;}
    else if(type==='!'){boundary.bang=true;simple=false;}
    else if(type==='<'){
      if(!specs.length||prefix)return null;
      formats[formats.length-1]+='<{'+value+'}';
    }else if(type==='>'){
      prefix+='>{'+value+'}';
      for(const token of staticCommands(value)){
        if(token.value==='\\centering')align='center';
        if(token.value==='\\raggedleft')align='right';
        if(token.value==='\\raggedright')align='left';
      }
    }else{
      if(specs.length>=4096 || value!=null&&!clean(value))return null;
      specs.push({align:align??(type==='c'?'center':type==='r'?'right':'left'),width:value??null});
      formats.push(prefix+type+(value==null?'':'{'+value+'}'));
      boundaries.push(edge());
      prefix='';align=null;
    }
  }
  if(prefix||!specs.length)return null;
  return {specs,boundaries,formats:simple?formats:null};
}
export function columnSpecs(text,depth=0){
  return columnModel(text,depth)?.specs??null;
}
export function spanningCell(raw){
  let text=raw.trim(),colspan=1,rowspan=1,align=null,offset=raw.length-raw.trimStart().length;
  const seen=new Set();
  let columnCount=null,verticalRules=null;
  for(;;){
    const command=/^\\(multicolumn|multirow)(?![A-Za-z])/.exec(text);
    if(!command)break;
    if(seen.has(command[1]))return null;
    seen.add(command[1]);
    const count=group(text,trivia(text,command[0].length));
    const format=count&&group(text,trivia(text,count.end));
    const body=format&&group(text,trivia(text,format.end));
    const number=count&&clean(count.value);
    if(!body||body.end!==text.length||!/^\d+$/.test(number)||!Number.isSafeInteger(+number)||+number<1)return null;
    if(command[1]==='multicolumn'){
      const start=offset+count.end-1-count.value.length+trivia(count.value);
      if(raw.startsWith(number,start))columnCount={from:start,to:start+number.length};
    }
    offset+=body.end-1-body.value.trimStart().length;
    if(command[1]==='multirow')rowspan=Number(number);
    else {
      const model=columnModel(format.value);
      if(model?.specs.length!==1)return null;
      colspan=Number(number);align=model.specs[0].align;
      verticalRules=(model.boundaries[0].rules?'l':'')+(model.boundaries[1].rules?'r':'');
    }
    text=body.value.trim();
  }
  const leading=raw.length-raw.trimStart().length;
  if(columnCount){columnCount.from-=leading;columnCount.to-=leading;}
  const template=seen.size?{...(verticalRules!==null&&{verticalRules}),prefix:raw.slice(leading,offset),columnCount,
    suffix:raw.slice(offset+text.length).trimEnd(),colspan,rowspan,align}:null;
  return {text,colspan,rowspan,align,offset,template};
}
export function placeRow(rawCells,occupied){
  const parsed=rawCells.map(spanningCell);
  if(parsed.some(cell=>!cell))return null;
  const cells=[],next=occupied.slice();let cursor=0;
  for(let column=0;column<occupied.length;){
    if(occupied[column]){
      const skipped=parsed[cursor];
      if(skipped){
        if(skipped.text!==''||skipped.colspan!==1||skipped.rowspan!==1)return null;
        cursor++;
      }
      next[column++]--;continue;
    }
    const cell=parsed[cursor++];
    if(!cell||column+cell.colspan>occupied.length)return null;
    for(let delta=0;delta<cell.colspan;delta++)if(occupied[column+delta])return null;
    cells.push({...cell,column,sourceIndex:cursor-1});
    for(let delta=0;delta<cell.colspan;delta++)next[column+delta]=cell.rowspan-1;
    column+=cell.colspan;
  }
  if(cursor!==parsed.length)return null;
  for(let i=0;i<next.length;i++)occupied[i]=next[i];
  return cells;
}
export function wrapCell(value,colspan=1,rowspan=1,align,template){
  // The source format may also carry rules, paragraph widths and one-cell
  // overrides. Like splitTableSourceCell, retain the one-column wrapper
  // after a split and change just its count on a later merge.
  if(template&&template.rowspan===rowspan&&(template.align===null||template.align===align)){
    const {prefix,suffix,columnCount}=template;
    if(template.colspan===colspan)return prefix+value+suffix;
    if(columnCount)return prefix.slice(0,columnCount.from)+colspan+prefix.slice(columnCount.to)+value+suffix;
  }
  if(rowspan>1)value='\\multirow{'+rowspan+'}{*}{'+value+'}';
  if(colspan>1)value='\\multicolumn{'+colspan+'}{'+({center:'c',right:'r'}[align]??'l')+'}{'+value+'}';
  return value;
}
export function serializeSpanningRow(row,specs){
  const values=[];let column=0;
  row.cells.forEach((text,index)=>{
    const target=row.columnIndexes?.[index]??column;
    while(column<target){values.push('');column++;}
    const colspan=row.spans?.[index]??1;
    values.push(wrapCell(text.trim(),colspan,row.rowspans?.[index]??1,row.aligns?.[index]??specs?.[target]?.align,row.templates?.[index]));
    column+=colspan;
  });
  while(column<(specs?.length??0)){values.push('');column++;}
  return values;
}
// A one-column override suppresses vertical rules without changing the
// alignment or paragraph width of editor-generated columns.
export function firstRowFormats(columns){
  return columnModel(columns)?.formats??null;
}
export function richTableRow(row,occupied,serialize,formats){
  const values=[];let column=0;
  for(const cell of row.content??[]){
    while(column<occupied.length&&occupied[column]){values.push('');occupied[column++]--;}
    const span=cell.attrs?.colspan??1,rows=cell.attrs?.rowspan??1;
    const value=serialize(cell);
    values.push(span===1&&formats?.[column]?'\\multicolumn{1}{'+formats[column]+'}{'+value+'}':value);
    for(let delta=0;delta<span;delta++)occupied[column+delta]=rows-1;
    column+=span;
  }
  while(column<occupied.length){if(occupied[column])occupied[column]--;values.push('');column++;}
  return values.join(' & ')+' \\\\\n';
}
export function importedCellAttributes(row,index,specs){
  return {...(row.templates?.[index]&&{spanTemplate:row.templates[index]}),
    colspan:row.spans?.[index]??1,rowspan:row.rowspans?.[index]??1,align:row.aligns?.[index]??specs[row.columnIndexes?.[index]??index]?.align??null};
}
