import {bounds,caret,escapeText,inside,guardInitial,coversRuns} from './model.mjs';
import {scopesAt} from './prose.mjs';
import {encodeSpaces} from './spaces.mjs';
import {editFittedColumns} from './table-columns.mjs';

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

// An external table identifies a rectangle even when the clipboard's
// plain text has no tabs (one column) or is absent. Never attach the
// inert template to the page, import its styles or trust its text as TeX.
// Consume malformed grids too: falling through to plain paste could
// overwrite unrelated cells when the sender flattened a merged row.
export function pasteExternalTable(m,layout,html){
  if(!html||!/<table(?:\s|>)/i.test(html))return;
  const {block,part}=inside(m.doc,bounds(m.selection)[0]);
  if(block?.type!=='table'||!part||part===block.caption)return;
  const template=document.createElement('template');
  template.innerHTML=html;
  const root=template.content,tables=root.querySelectorAll('table');
  if(tables.length!==1||root.querySelector('img,iframe,script,object,embed,svg,math,form,input,textarea,select,video,audio,canvas,template'))return {};
  for(const tag of root.querySelectorAll('style,title'))tag.remove();
  const [table]=tables;
  table.remove();
  if(root.textContent.trim()||table.caption?.textContent.trim())return {};
  const width=table.rows[0]?.cells.length;
  if(!width||width*table.rows.length>10000)return {};
  const nodes=document.createTreeWalker(table,NodeFilter.SHOW_TEXT);
  while(nodes.nextNode())nodes.currentNode.data=nodes.currentNode.data.replace(/[\t\r\n\f ]+/g,' ');
  for(const br of table.querySelectorAll('br'))br.replaceWith('\n');
  for(const block of table.querySelectorAll('p+p,div+div'))block.before('\n');
  const cells=[];
  for(const row of table.rows){
    if(row.cells.length!==width)return {};
    const fields=[];
    for(const cell of row.cells){
      if(cell.colSpan!==1||cell.rowSpan!==1)return {};
      const text=cell.textContent.replace(/^ +| +$/gm,'').replaceAll('\u00a0',' ');
      fields.push(cellText(text));
    }
    cells.push(fields);
  }
  return {op:pasteCells(m,layout,'',cells)};
}

// A native line with two correct endpoints can still omit ink between
// them. Only allow a whole-cell gesture when all of its runs are mapped.
export function mappedCells(layout,table){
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
// A split cell keeps its original one-column template. Its payload remains
// a single safe target even though the template prevents structural edits.
function regular(table){
  return !table.fixedGrid||table.regularSpans;
}

// Source selections stay linear. A pointer drag between distinct cells
// records the additional source starts needed to identify the rectangle.
// No parser objects are retained in the selection or its undo entry.
export function cellSelection(m,layout,anchor,head){
  if(anchor===head)return;
  const {block,part:first}=inside(m.doc,anchor);
  if(block?.type!=='table'||head<block.from||head>block.to||!first)return;
  const last=inside(m.doc,head).part;
  if(!last||last===first||!regular(block))return;
  const a=block.rows.findIndex(row=>row.includes(first)),b=block.rows.findIndex(row=>row.includes(last));
  if(a<0||b<0)return;
  const x=block.rows[a].indexOf(first),y=block.rows[b].indexOf(last);
  const cells=block.rows.slice(Math.min(a,b),Math.max(a,b)+1)
    .flatMap(row=>row.slice(Math.min(x,y),Math.max(x,y)+1));
  const mapped=mappedCells(layout,block);
  if(!cells.every(c=>mapped?.has(c)&&writable(m.source,c,true)))return;
  const from=cells[0].bodyFrom,to=cells.at(-1).bodyTo;
  const grid={anchor,starts:new Set(cells.map(c=>c.bodyFrom))};
  return anchor<head?{anchor:from,head:to,grid}:{anchor:to,head:from,grid};
}

export function columnSelection(m,layout,cell){
  const {block}=inside(m.doc,cell.bodyFrom);
  const column=block?.rows?.find(row=>row.includes(cell))?.indexOf(cell);
  if(column==null||!regular(block))return;
  const anchor=block.rows[0][column].bodyFrom,head=block.rows.at(-1)[column].bodyTo;
  if(block.rows.length===1)return {anchor,head};
  return cellSelection(m,layout,anchor,head);
}

function rectangleOf(m,mapped,table,first,last){
  const [a,b]=bounds(m.selection);
  if(!mapped||!regular(table)||!first||!last||first===last||a!==first.bodyFrom||b!==last.bodyTo)return;
  const i=table.rows.findIndex(row=>row.includes(first)),end=table.rows.findIndex(row=>row.includes(last));
  if(i<0||end<i)return;
  const left=table.rows[i].indexOf(first),right=table.rows[end].indexOf(last);
  const starts=m.selection.grid?.starts;
  if(right<left||!starts&&!(m.xe&&m.selection.cellRange)&&i!==end&&(left!==0||right!==table.rows[0].length-1))return;
  if(starts&&starts.size!==(end-i+1)*(right-left+1))return;
  const rows=table.rows.slice(i,end+1).map(row=>row.slice(left,right+1));
  if(rows.every(row=>row.every(c=>(!starts||starts.has(c.bodyFrom))&&mapped.has(c)&&writable(m.source,c,true))))return rows;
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
  if(table?.type!=='table'||!regular(table)||!cell)return;
  const rows=table.rows,i=rows.findIndex(row=>row.includes(cell));
  if(i<0)return;
  const last=inside(m.doc,b).part;
  if(a===b&&!scopesAt(cell,a)&&cell.runs.length)return;
  const mapped=mappedCells(layout,table);
  const selected=rectangleOf(m,mapped,table,cell,last);
  if(!selected&&(m.selection.grid||last!==cell||a!==b&&(a!==cell.bodyFrom||b!==cell.bodyTo)))return;
  // Typing into a cell selection clears just those cells. Keep the caret
  // after the inserted text, not in the last cell emptied by the operation.
  const typing=selected&&m.selection.grid&&!original&&!/[\t\r\n]/.test(text);
  const matrix=original??(selected&&(!text||typing)?selected.map((row,r)=>row.map((_,k)=>!r&&!k?text:'')):rectangle(text));
  if(!matrix)return;
  const j=rows[i].indexOf(cell),width=matrix[0].length,n=rows[0].length;
  if(a!==b&&(matrix.length!==(selected?.length??1)||width!==(selected?.[0].length??1)))return;
  const height=Math.max(rows.length,i+matrix.length),columns=Math.max(n,j+width);
  if(table.fixedGrid&&columns>n)return;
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
    const edit=editFittedColumns(table,{from:end,to:end,insert:(bars?'|c':'c').repeat(columns-n)});
    if(!edit)return;
    write(edit.from,edit.to,edit.insert);
  }
  let target,firstTarget;
  for(let r=0;r<height;r++){
    const values=matrix[r-i]?.map((value,k)=>{
      const raw=original?value:cellText(value);
      return j+k===0&&!rows[r]?.[0].columns?guardInitial(raw,r>0):raw;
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
        target=value?at-endOffset(value):part.columns?at:at-(from-part.from);
        firstTarget??=target;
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
  return {edits,next:caret(typing||selected&&!text&&!original?firstTarget:target)};
}
