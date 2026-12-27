import {columnSpecs,firstRowFormats,placeRow,serializeSpanningRow} from './table-spans.mjs';
import {clean,delimiters,group,trivia} from './tblr.mjs';
import {xeLengthSp} from './geometry.mjs';

export function ruleLength(text) {
  const value=clean(text),absolute=xeLengthSp(value);
  if(absolute!==null&&absolute>=0)return absolute*96/(65536*72.27);
  return /^(?:\d+(?:\.\d*)?|\.\d+)(?:em|ex)$/.test(value)?value:null;
}

// Styled floats use ordinary editable rows. The optional booktabs width
// belongs to the boundary, including any intervening comment or newline.
export function horizontalRule(rules){
  for(const rule of rules??[]){
    const head=/^\\?(toprule|midrule|bottomrule|hline)(?![A-Za-z@])/.exec(rule);
    if(!head)continue;
    if(head[0].length===rule.length)return {name:head[1]};
    const arg=group(rule,trivia(rule,head[0].length),'[',']');
    if(!arg||arg.end!==rule.length||head[1]==='hline')continue;
    const width=ruleLength(arg.value);
    return {name:head[1],width:typeof width==='number'?width+'px':width};
  }
  return null;
}

function parseColumns(spec) {
  const columns = [];
  let index = 0;
  while (index < spec.length) {
    const char = spec[index];
    if (char === 'l' || char === 'c' || char === 'r') {
      columns.push({ align: char === 'l' ? 'left' : char === 'c' ? 'center' : 'right', width: null });
      index++;
    } else if (char === 'p' || char === 'm' || char === 'b') {
      const match = spec.slice(index).match(/^[pmb]\{([^{}]*)\}/);
      if (!match) return null;
      columns.push({ align: 'left', width: match[1] });
      index += match[0].length;
    } else if (char === '@') {
      const match = spec.slice(index).match(/^@\{[^{}]*\}/);
      if (!match) return null;
      index += match[0].length;
    } else if (char === '|' || char === ' ') {
      index++;
    } else return null;
  }
  return columns.length ? columns : null;
}

export function splitCells(line) {
  const cells = [],separators=delimiters(line,['&']);
  if(!separators)return [line];
  let start=0;
  for(const token of separators){cells.push(line.slice(start,token.index));start=token.end;}
  cells.push(line.slice(start));
  return cells;
}

export function parseColumnLayout(columns, specs) {
  const boundaries = Array.from({length:specs.length + 1}, () => ({tabcolsep:true, rules:0, at:false, bang:false}));
  let column = 0;
  let pending = {rules:0, at:false, bang:false};
  const commit = () => {
    const boundary = boundaries[column];
    if (!boundary) return;
    boundary.rules += pending.rules;
    boundary.at = boundary.at || pending.at;
    boundary.tabcolsep = boundary.tabcolsep && !pending.at;
    boundary.bang = boundary.bang || pending.bang;
    pending = {rules:0, at:false, bang:false};
  };
  for (let index = 0; index < columns.length;) {
    const char = columns[index];
    if (char === ' ' || char === '\t') { index++; continue; }
    if (char === '|') { pending.rules++; index++; continue; }
    if (char === '@' || char === '!') {
      const match = columns.slice(index).match(/^[@!]\{[^{}]*\}/);
      if (!match) return null;
      if (char === '@') pending.at = true;
      else pending.bang = true;
      index += match[0].length;
      continue;
    }
    if (char === '>' || char === '<') {
      const match = columns.slice(index).match(/^[<>]\{[^{}]*\}/);
      if (!match) return null;
      index += match[0].length;
      continue;
    }
    if (char === 'l' || char === 'c' || char === 'r') {
      commit(); column++; index++; continue;
    }
    const width = columns.slice(index).match(/^[pmb]\{[^{}]*\}/);
    if (width) { commit(); column++; index += width[0].length; continue; }
    if (char === '*') {
      const count = columns.slice(index).match(/^\*\{(\d+)\}\{([^{}]*)\}/);
      if (!count) return null;
      const repeated = columnSpecs(count[2]);
      index += count[0].length;
      column += Number(count[1]) * (repeated?.length ?? 1);
      continue;
    }
    if (char === ' ' || char === '\t') { index++; continue; }
    return null;
  }
  commit();
  return {boundaries};
}

export function parseTable(source) {
  const begin = '\\begin{tabular}{';
  if (!source.startsWith(begin)) return null;
  let depth = 1;
  let index = begin.length;
  for (; index < source.length && depth; index++) {
    if (source[index] === '{') depth++;
    else if (source[index] === '}') depth--;
  }
  if (depth) return null;
  const columns = source.slice(begin.length, index - 1);
  const specs = parseColumns(columns) ?? columnSpecs(columns);
  if (!specs) return null;
  const columnLayout = parseColumnLayout(columns, specs);
  if (!columnLayout) return null;
  const match = source.slice(index).match(/^[ \t]*(?:\r\n|\r|\n)?([\s\S]*?)\s*\\end\{tabular\}$/);
  if (!match) return null;
  const rows = [],occupied=Array(specs.length).fill(0);
  const trailing = [];
  const body = match[1];
  const bodyFrom = index + match[0].indexOf(body);
  let partialRules = false;
  const endings=delimiters(match[1],['\\\\']);
  if(!endings)return null;
  let cursor=0;
  for(const end of [...endings,{index:match[1].length,end:match[1].length}]) {
    const authored = body.slice(cursor,end.index);
    let from = bodyFrom + cursor + authored.length - authored.trimStart().length;
    let text=authored.trim();cursor=end.end;
    let rule;
    while((rule=/^\\(?:toprule|midrule|bottomrule|hline|cmidrule(?:\([^)]*\))?\{[^}]*\}|cline[ \t]*\{\d+[ \t]*-[ \t]*\d+\})(?![A-Za-z])\s*/.exec(text))) {
      let next=rule[0].length;
      if(/^\\(?:toprule|midrule|bottomrule)/.test(rule[0])){
        const option=trivia(text,next);
        if(text[option]==='['){
          const width=group(text,option,'[',']');
          if(!width)return null;
          next=width.end;
        }
      }
      trailing.push(text.slice(0,next).trim());
      const rest=text.slice(next).trimStart();
      from+=text.length-rest.length;
      text=rest;
    }
    if(!text && end.index===end.end)continue;
    const ranges = trailing.filter(rule => rule.startsWith('\\cline')).map(rule => {
      const [first,last] = rule.match(/\d+/g).map(Number);
      return {from:first-1,to:last};
    });
    if (ranges.some(range=>range.from<0 || range.to<=range.from || range.to>specs.length)) return null;
    const parts=splitCells(text),offsets=parts.map(part=>{
      const offset=from;from+=part.length+1;return offset;
    });
    const cells=placeRow(parts,occupied);
    if(!cells)return null;
    if (ranges.length && ranges.some(range=>!cells.some(cell=>cell.column===range.from) ||
        !cells.some(cell=>cell.column+cell.colspan===range.to))) return null;
    partialRules ||= ranges.length>0;
    const formats=!rows.length&&text.startsWith('\\multicolumn{1}')&&firstRowFormats(columns);
    const omitVertical=!!formats&&parts.length===formats.length&&parts.every((part,i)=>
      part.trimStart().startsWith('\\multicolumn{1}{'+formats[i]+'}{'));
    rows.push({
      ...(omitVertical&&{omitVertical:true}),
      cells: cells.map(cell => cell.text),
      offsets: cells.map(cell => {
        const offset=offsets[cell.sourceIndex]+cell.offset;
        // An empty last cell can own horizontal trivia trimmed from the row.
        // Insert after that separator without crossing the physical newline.
        return cell.text?offset:offset+/^[ \t]*/.exec(source.slice(offset))[0].length;
      }),
      ruleTop: cells.map(cell=>ranges.some(range=>range.from<=cell.column && range.to>=cell.column+cell.colspan)),
      spans: cells.map(cell => cell.colspan),
      rowspans: cells.map(cell => cell.rowspan),
      columnIndexes: cells.map(cell => cell.column),
      aligns: cells.map(cell => omitVertical?specs[cell.column].align:cell.align),
      rules: trailing.splice(0),
    });
  }
  return rows.length && !trailing.some(rule=>rule.startsWith('\\cline'))
    ? { columns, specs, columnLayout, rows, trailing, partialRules } : null;
}

export function serializeTable({ columns, specs, rows, trailing }, eol) {
  const lines = ['\\begin{tabular}{' + columns + '}'];
  for (const row of rows) {
    lines.push(...row.rules);
    const cells=serializeSpanningRow(row,specs);
    if(row.omitVertical){
      const formats=firstRowFormats(columns);
      if(formats)cells.forEach((cell,i)=>cells[i]='\\multicolumn{1}{'+formats[i]+'}{'+cell+'}');
    }
    lines.push(cells.join(' & ') + ' \\\\');
  }
  lines.push(...trailing, '\\end{tabular}');
  return lines.join(eol);
}
