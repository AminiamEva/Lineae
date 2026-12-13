import {parseTable,splitCells} from '../../../latex/tables.mjs';
import {placeRow,readGroup} from '../../../latex/table-spans.mjs';
import {parseTblr,environmentEnd} from '../../../latex/tblr.mjs';
import {parseTabularx,parseColumnTable} from '../../../latex/tabularx.mjs';
import {parseTableFloat} from '../../../latex/table-floats.mjs';
import {sourceStructure} from '../../../latex/source-structure.mjs';
import {tableStyleParts} from '../../../latex/table-styles.mjs';

export function verticalTableSelection(source){
  return /\\begin\{tabularx?\}/.test(source)&&!/\\(?:multicolumn|multirow)(?![a-zA-Z])/.test(source)||
    source.includes('\\begin{tblr}')&&!/\\SetCell(?![a-zA-Z])/.test(source);
}

// Reuse the importer's span placement so skipped multirow placeholders do
// not shift ProseMirror cell indexes. Only edit text inside known wrappers.
export function tableCellRanges(block,{compact=false}={}) {
  const styled=tableStyleParts(block);
  if(styled&&Object.keys(styled.attrs).length){
    const cells=tableCellRanges(styled.body,{compact});
    return cells?.map(cell=>({...cell,offset:cell.offset+styled.from}))??null;
  }
  const structured=parseTblr(block)??parseTabularx(block);
  if(structured){
    const cells=structured.rows.flatMap((row,rowIndex)=>row.map((cell,column)=>
      ({row:rowIndex,column,text:cell.text,offset:cell.from})));
    return cells.every(cell=>Number.isInteger(cell.offset)&&cell.offset>=0&&
      block.slice(cell.offset,cell.offset+cell.text.length)===cell.text)?cells:null;
  }
  const floating=parseTableFloat(block);
  if(floating){
    const starts=[...sourceStructure(floating.body)].filter(token=>token.topLevel&&token.kind==='begin');
    const start=starts[0];
    const name=starts.length===1&&/^\\begin\{(tabular|tabularx|tblr)\}$/.exec(start.value)?.[1];
    const end=name&&environmentEnd(floating.body,start.index,name);
    if(!end)return null;
    const cells=tableCellRanges(floating.body.slice(start.index,end.end),{compact});
    return cells?.map(cell=>({...cell,offset:cell.offset+floating.open.length+start.index}))??null;
  }
  const leading=block.length-block.trimStart().length;
  const raw=block.trim(),begin='\\begin{tabular}';
  if(!raw.startsWith(begin))return null;
  const spec=readGroup(raw,begin.length);
  const newline=spec&&/^[ \t]*\r?\n/.exec(raw.slice(spec.end));
  const closing=/\r?\n[ \t]*\\end\{tabular\}$/.exec(raw);
  if(!newline||!closing||/\\\\[^\r\n]*&/.test(raw)||(compact&&raw.includes('%'))){
    if(!compact)return null;
    // Physical lines need not be rows. Use the table parser's delimiter
    // ranges for compact tables, preserving nested groups and escaped &.
    const table=parseColumnTable(block,'tabular',{allowMultirow:true,trackRowSpans:true});
    if(!table)return null;
    const cells=table.rows.flatMap((row,index)=>row.map((cell,column)=>
      ({row:index,column,text:cell.text,offset:cell.from})));
    return cells.every(cell=>block.slice(cell.offset,cell.offset+cell.text.length)===cell.text)?cells:null;
  }
  const table=parseTable(raw);
  if(!table)return null;
  const start=spec.end+newline[0].length;
  const body=raw.slice(start,closing.index);
  const occupied=Array(table.specs.length).fill(0),cells=[];
  let row=0;
  for(const line of body.matchAll(/[^\r\n]+/g)){
    if(/^\s*\\(?:hline|toprule|midrule|bottomrule|cmidrule(?:\([^)]*\))?\{[^}]*\})\s*$/.test(line[0]))continue;
    const parts=splitCells(line[0].replace(/[ \t]*\\\\[ \t]*$/,''));
    const placed=placeRow(parts,occupied);
    if(!placed||!table.rows[row]||placed.length!==table.rows[row].cells.length)return null;
    let offset=leading+start+line.index;
    const offsets=parts.map(part=>{const result=offset;offset+=part.length+1;return result;});
    for(const [column,cell] of placed.entries()){
      const offset=offsets[cell.sourceIndex]+cell.offset;
      if(cell.text!==table.rows[row].cells[column]||block.slice(offset,offset+cell.text.length)!==cell.text)return null;
      cells.push({row,column,offset,text:cell.text});
    }
    row++;
  }
  return row===table.rows.length?cells:null;
}

export function plainTableCells(block,{partial=false}={}) {
  const cells=tableCellRanges(block);
  if(!cells)return null;
  const plain=cells.filter(cell=>!/[\\{}$%#_^~]/.test(cell.text));
  return partial||plain.length===cells.length?plain:null;
}
