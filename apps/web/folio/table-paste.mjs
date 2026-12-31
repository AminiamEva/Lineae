import {bounds,caret,escapeText,inside,guardInitial,coversRuns} from './model.mjs';
import {scopesAt} from './prose.mjs';
import {encodeSpaces} from './spaces.mjs';

// Spreadsheet clipboard text uses tabs between columns. A quoted field may
// contain an embedded line break or a doubled quote. Never truncate a ragged
// rectangle, or guess where a malformed quoted field ends.
function rectangle(text){
  const rows=[];
  const field=/(?:"((?:[^"]|"")*)"|([^"\t\r\n][^\t\r\n]*)?)(\t|\r\n?|\n|$)/y;
  let row=[],width;
  for(;;){
    const match=field.exec(text);
    if(!match)return;
    const value=match[1]?.replaceAll('""','"')??match[2]??'';
    if(value.includes('\t'))return;
    row.push(value);
    if(row.length>10000)return;
    if(match[3]==='\t')continue;
    width??=row.length;
    if(row.length!==width||width*(rows.length+1)>10000)return;
    rows.push(row);
    if(field.lastIndex===text.length)return rows;
    row=[];
  }
}

function cellText(value){
  const lines=value.split(/\r\n?|\n/).map(line=>encodeSpaces(escapeText(line)));
  if(lines.length>1)return '\\shortstack{\\strut{}'+lines.join('\\\\\\strut{}')+'}';
  return lines[0];
}

// Only explicit cell gestures can span a subrectangle. A linear
// selection spanning rows must include all columns, never unselected cells.
function mappedCells(layout,table){
  if(!layout?.lines)return;
  const mapped=new Map();
  for(const line of layout.lines){
    if(line.block&&line.block!==table)continue;
    const {part,cells}=line;
    if(!mapped.has(part))mapped.set(part,cells?[]:null);
    const target=mapped.get(part);
    if(target&&cells)for(const c of cells)target.push(c);
  }
  for(const [part,cells] of mapped){
    if(cells&&part?.runs&&!coversRuns(part,cells,part.bodyFrom,part.bodyTo))mapped.delete(part);
  }
  return mapped;
}
function rectangleOf(m,mapped,table,first,last){
  const [a,b]=bounds(m.selection);
  if(!mapped||table.fixedGrid||!first||!last||first===last||a!==first.bodyFrom||b!==last.bodyTo)return;
  const i=table.rows.findIndex(row=>row.includes(first)),end=table.rows.findIndex(row=>row.includes(last));
  if(i<0||end<i)return;
  const left=table.rows[i].indexOf(first),right=table.rows[end].indexOf(last);
  const direct=m.xe&&m.selection.cellRange;
  if(right<left||!direct&&i!==end&&(left!==0||right!==table.rows[0].length-1))return;
  const rows=table.rows.slice(i,end+1).map(row=>row.slice(left,right+1));
  if(rows.every(row=>row.every(c=>mapped.has(c)&&writable(m.source,c,true))))return rows;
}

function writable(s,cell,selected){
  // Xe omits labels from the visible runs. A bulk overwrite must not
  // silently remove an anchor, comment or opaque command in a cell.
  return cell.runs.every(r=>r.type==='text'||selected&&r.type==='math'&&!r.display)&&
    !/(?:^|[^\\])(?:\\\\)*(?:%|\\label(?![A-Za-z@]))/.test(s.slice(cell.from,cell.to));
}

function staleRange(m,layout){
  return m.selection.cellRange&&(!m.xe||!layout?.xe||layout.inputOnly||layout.doc!==m.doc||layout.revision!==m.revision);
}

export function selectedCells(m,layout){
  if(staleRange(m,layout))return;
  const [a,b]=bounds(m.selection);
  if(a===b)return;
  const {block,part}=inside(m.doc,a);
  if(block?.type!=='table')return;
  return rectangleOf(m,mappedCells(layout,block),block,part,inside(m.doc,b).part);
}
export function copyCells(m,layout){
  const rows=selectedCells(m,layout);
  if(!rows)return;
  const s=m.source;
  const field=c=>{
    const text=c.runs.map(r=>r.type==='math'?s.slice(r.from,r.to):r.text).join('');
    return /["\r\n\t]/.test(text)?'"'+text.replaceAll('"','""')+'"':text;
  };
  const text=rows.map(row=>row.map(field).join('\t')).join('\n');
  const cells=rows.map(row=>row.map(c=>s.slice(c.stackFrom??c.bodyFrom,c.stackTo??c.bodyTo)));
  return {text,cells};
}

export function pasteCells(m,layout,text,original){
  if(staleRange(m,layout))return;
  const [a,b]=bounds(m.selection);
  const {block:table,part:cell}=inside(m.doc,a);
  if(table?.type!=='table'||table.fixedGrid||!cell)return;
  const rows=table.rows,i=rows.findIndex(row=>row.includes(cell));
  if(i<0)return;
  const last=inside(m.doc,b).part;
  if(a===b&&!scopesAt(cell,a)&&cell.runs.length)return;
  const mapped=mappedCells(layout,table);
  const selected=rectangleOf(m,mapped,table,cell,last);
  if(!selected&&(last!==cell||a!==b&&(a!==cell.bodyFrom||b!==cell.bodyTo)))return;
  const matrix=original??(selected&&!text?selected.map(row=>row.map(()=>'')):rectangle(text));
  if(!matrix)return;
  const j=rows[i].indexOf(cell),width=matrix[0].length,n=rows[0].length;
  if(a!==b&&(matrix.length!==(selected?.length??1)||width!==(selected?.[0].length??1)))return;
  const height=Math.max(rows.length,i+matrix.length),columns=Math.max(n,j+width);
  if(height*columns>10000||columns>n&&table.hasCline)return;
  const edits=[];
  let shift=0;
  // Emit source-ordered splices so the final caret accounts for changes in
  // the column specification, earlier rows and the last field itself.
  function write(from,to,insert){
    edits.push({from,to,insert});
    const at=from+shift+insert.length;
    shift+=insert.length-(to-from);
    return at;
  }
  // Empty cells start immediately after &, before the separating space.
  // A shortstack's final brace is also outside the editable range.
  const endOffset=value=>!value||value.startsWith('\\shortstack{')?1:0;
  const s=m.source;
  if(columns>n){
    const end=table.columnRanges.at(-1).to;
    const bars=table.gridBars;
    write(end,end,(bars?'|c':'c').repeat(columns-n));
  }
  let target;
  for(let r=0;r<height;r++){
    const values=matrix[r-i]?.map((value,k)=>{
      const raw=original?value:cellText(value);
      return j+k===0?guardInitial(raw,r>0):raw;
    });
    const row=rows[r];
    if(!row){
      const last=table.rowRanges.at(-1);
      const close=r===rows.length&&last.to===last.bodyTo?' \\\\':'';
      const prefix=close+m.eol+' & '.repeat(j)+values.join(' & ');
      const suffix=' & '.repeat(columns-j-width)+' \\\\';
      // The first field has no separator padding before it.
      const offset=j+width===1&&!values[0]?0:endOffset(values.at(-1));
      target=write(last.commentTo,last.commentTo,prefix+suffix)-suffix.length-offset;
      continue;
    }
    if(values){
      for(let k=j;k<Math.min(n,j+width);k++){
        const part=row[k];
        let from=part.stackFrom??part.bodyFrom,to=part.stackTo??part.emptyTo??part.bodyTo;
        // When an empty cell has padding on both sides, leave one blank
        // before the inserted content as well as the trailing blank.
        if(from===to&&from===part.from&&/^[ \t]{2}/.test(s.slice(from,part.to)))from=to=from+1;
        if(mapped&&!mapped.has(part)||!writable(s,part,selected))return;
        const value=values[k-j];
        const guard=part.afterControl&&part.from===from&&/^[\p{L}@]/u.test(value)?' ':'';
        // A final row without a terminator needs content if there is no &.
        const last=table.rowRanges[r];
        const empty=!value&&columns===1&&last.to===last.bodyTo?'\\strut{}':'';
        const at=write(from,to,guard+value+empty)-empty.length;
        target=value?at-endOffset(value):at-(from-part.from);
      }
    }
    if(columns>n){
      const end=row.at(-1).to;
      const extra=values?values.slice(n-j):Array(columns-n).fill('');
      const at=write(end,end,' & '+extra.join(' & '));
      if(values)target=at-endOffset(extra.at(-1));
    }
  }
  // Cut leaves the insertion point in the first cleared cell, so an
  // immediate paste does not grow the grid to the right.
  return {edits,next:caret(selected&&!text?cell.from:target)};
}
