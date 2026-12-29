import {bounds,caret,escapeText,inside,literalBracket} from './model.mjs';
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

function cellText(value,first){
  const lines=value.split(/\r\n?|\n/).map(line=>encodeSpaces(escapeText(line)));
  if(lines.length>1)return '\\shortstack{\\strut{}'+lines.join('\\\\\\strut{}')+'}';
  // A leading bracket after a row break would be parsed as a row height.
  return first&&lines[0].startsWith('[')?literalBracket+lines[0].slice(1):lines[0];
}

export function pasteCells(m,table,cell,text){
  if(table.fixedGrid)return;
  const rows=table.rows,i=rows.findIndex(row=>row.includes(cell));
  if(i<0)return;
  const [a,b]=bounds(m.selection);
  if(inside(m.doc,b).part!==cell||a!==b&&(a!==cell.bodyFrom||b!==cell.bodyTo))return;
  const matrix=rectangle(text);
  if(!matrix)return;
  const j=rows[i].indexOf(cell),width=matrix[0].length,n=rows[0].length;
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
    const bars=table.columnRanges.every(c=>s[c.from-1]==='|'&&s[c.to]==='|');
    write(end,end,(bars?'|c':'c').repeat(columns-n));
  }
  let target;
  for(let r=0;r<height;r++){
    const values=matrix[r-i]?.map((value,k)=>cellText(value,j+k===0));
    const row=rows[r];
    if(!row){
      const last=table.rowRanges.at(-1);
      const close=r===rows.length&&last.to===last.bodyTo?' \\\\':'';
      const prefix=close+m.eol+' & '.repeat(j)+values.join(' & ');
      const suffix=' & '.repeat(columns-j-width)+' \\\\';
      target=write(last.to,last.to,prefix+suffix)-suffix.length-endOffset(values.at(-1));
      continue;
    }
    if(values){
      for(let k=j;k<Math.min(n,j+width);k++){
        const part=row[k];
        const from=part.stackFrom??part.bodyFrom,to=part.stackTo??part.emptyTo??part.bodyTo;
        if(part.runs.some(run=>run.type!=='text')||/(?:^|[^\\])(?:\\\\)*%/.test(s.slice(from,to)))return;
        const value=values[k-j];
        const guard=part.afterControl&&part.from===from&&/^[\p{L}@]/u.test(value)?' ':'';
        const at=write(from,to,guard+value);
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
  return {edits,next:caret(target)};
}
