import {scanLatex} from './latex-assist.js';
import {groupEnd, skipTrivia} from '../../latex/source-structure.mjs';

const declaredEnvironments = new Set(['tabular', 'tabular*', 'tabularx', 'longtable', 'array']);
const matrixEnvironments = new Set(['matrix', 'pmatrix', 'bmatrix', 'Bmatrix', 'vmatrix', 'Vmatrix', 'smallmatrix']);

function diagnostic(from, to, severity, code, message, messageZh, detail, detailZh) {
  return {from, to, severity, code, source: 'latex', message, messageZh, detail, detailZh};
}

function readGroup(text, start) {
  const from = skipTrivia(text, start);
  if (text[from] !== '{') return null;
  const end = groupEnd(text, from);
  if (end < 0) return null;
  return {from, to: end, value: text.slice(from + 1, end - 1)};
}

function skipOptional(text, start) {
  let cursor = skipTrivia(text, start);
  if (text[cursor] !== '[') return cursor;
  const end = groupEnd(text, cursor);
  return end < 0 ? cursor : end;
}

export function declaredColumnCount(spec, depth = 0) {
  if (depth > 32) return null;
  let count = 0;
  for (let offset = 0; offset < spec.length;) {
    offset = skipTrivia(spec,offset);
    if (offset === spec.length) break;
    const token = spec[offset++];
    if (/[\s|]/.test(token)) continue;
    if ('lcrXSCLRY'.includes(token)) {
      if (token === 'S') offset = skipOptional(spec,offset);
      count++;
      continue;
    }
    const group = readGroup(spec, offset);
    if (!group) return null;
    offset = group.to;
    if ('wW'.includes(token)) {
      const width = readGroup(spec,offset);
      if (!width || !width.value.trim()) return null;
      offset=width.to;
      count++;
      continue;
    }
    if ('pmb'.includes(token)) {
      if(!group.value.trim())return null;
      count++; continue;
    }
    if ('@!><'.includes(token)) continue;
    if (token !== '*' || !/^\d+$/.test(group.value.trim())) return null;
    const repeated = readGroup(spec, offset);
    const inner = repeated && declaredColumnCount(repeated.value, depth + 1);
    const times = Number(group.value);
    if (inner == null || times * inner + count > 4096) return null;
    count += times * inner;
    offset = repeated.to;
  }
  return count || null;
}

function columnSpecFor(text, name, afterBegin) {
  let cursor = afterBegin;
  if (name === 'tabular*' || name === 'tabularx') {
    const width = readGroup(text, cursor);
    if (!width) return null;
    cursor = skipOptional(text, width.to);
    return readGroup(text, cursor);
  }
  if (name === 'longtable') {
    cursor = skipOptional(text, cursor);
    return readGroup(text, cursor);
  }
  if (name === 'array' || name === 'tabular') {
    cursor = skipOptional(text, cursor);
    return readGroup(text, cursor);
  }
  return null;
}

function splitRows(body) {
  const rows = [];
  let start = 0, depth = 0, env = 0;
  for (let index = 0; index < body.length;) {
    const char = body[index];
    if (char === '%') {
      while (index < body.length && body[index] !== '\n' && body[index] !== '\r') index++;
      continue;
    }
    if (char === '\\') {
      const separator = depth === 0 && env === 0 && /^\\(?:\\|(?:cr|tabularnewline)(?![A-Za-z@]))/.exec(body.slice(index));
      if (separator) {
        rows.push({from: start, to: index, text: body.slice(start, index)});
        index = skipTrivia(body,index+separator[0].length);
        if (body[index] === '*') index=skipTrivia(body,index+1);
        if (body[index] === '[') {
          const end = groupEnd(body, index);
          if (end > 0) index = end;
        }
        start = index;
        continue;
      }
      if (body.startsWith('\\begin{', index)) env++;
      if (body.startsWith('\\end{', index) && env) env--;
      index += 2;
      continue;
    }
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    index++;
  }
  if (body.slice(start).trim()) rows.push({from: start, to: body.length, text: body.slice(start)});
  return rows;
}

function cellCount(row) {
  let count = 1, depth = 0, env = 0, index = 0;
  const text = row.replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,
    token=>token.startsWith('%')?'':token).replace(/\\(?:hline|cline\{[^{}]*\}|toprule|midrule|bottomrule|addlinespace)(?:\[[^\]]*\])?/g, '');
  if (!text.trim()) return 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '%') {
      while (index < text.length && text[index] !== '\n' && text[index] !== '\r') index++;
      continue;
    }
    if (char === '\\') {
      const multi = /^\\multicolumn\s*\{\s*(\d+)\s*\}/.exec(text.slice(index));
      if (multi && depth === 0 && env === 0) {
        count += Math.max(1,Number(multi[1])) - 1;
        index += multi[0].length;
        continue;
      }
      if (text.startsWith('\\begin{', index)) env++;
      if (text.startsWith('\\end{', index) && env) env--;
      index += 2;
      continue;
    }
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === '&' && depth === 0 && env === 0) count++;
    index++;
  }
  return count;
}

// The editor scanner already pairs nested environments and protects literals.
// Keep every original offset when masking inline examples for row splitting.
export function tableDiagnostics(source, scan = scanLatex(source)) {
  const diagnostics = [];
  if (!scan.folds.length) return diagnostics;
  const chunks=[];
  let start=0;
  for(const {from,to} of scan.literals){
    if(from<start)continue;
    chunks.push(source.slice(start,from),source.slice(from,to).replace(/[^\r\n]/g,'x'));
    start=to;
  }
  source=chunks.join('')+source.slice(start);
  const custom = new Set();
  for(const match of source.matchAll(/%[^\r\n]*|\\newcolumntype\s*\{([^{}]+)\}|\\[\s\S]/g)){
    if(match[1])custom.add(match[1].trim());
  }
  const nameOf = ({from}) => source.slice(source.lastIndexOf('{',from-1)+1,from-1);
  const endDocument = scan.folds.find(fold=>nameOf(fold)==='document')?.to ?? source.length;
  for (const fold of scan.folds) {
    const name = nameOf(fold);
    const {from:bodyStart,to:end} = fold;
    if(bodyStart>=endDocument)continue;
    if (declaredEnvironments.has(name)) {
      const spec = columnSpecFor(source, name, bodyStart);
      const columns = spec && declaredColumnCount(spec.value);
      if (!spec || columns == null || spec.to>end || [...custom].some(token=>spec.value.includes(token))) continue;
      const body = source.slice(spec.to, end);
      for (const row of splitRows(body)) {
        const cells = cellCount(row.text);
        if (cells > columns) {
          const from = skipTrivia(source,spec.to+row.from);
          diagnostics.push(diagnostic(
            from, spec.to + row.to, 'error', 'extra-alignment-tab',
            'Extra alignment tab', '多余的对齐符',
            'This row has ' + cells + ' cells, but the column specification declares ' + columns + '.',
            '这一行有 ' + cells + ' 个单元格，但列格式只声明了 ' + columns + ' 列。',
          ));
        }
      }
      continue;
    }
    if (!matrixEnvironments.has(name)) continue;
    const rows = splitRows(source.slice(bodyStart, end)).map(row => ({...row, cells: cellCount(row.text)})).filter(row => row.cells);
    const expected = rows[0]?.cells;
    for (const row of rows.slice(1)) {
      if (row.cells === expected) continue;
      diagnostics.push(diagnostic(
        skipTrivia(source,bodyStart+row.from), bodyStart + row.to, 'warning', 'matrix-column-mismatch',
        'Matrix row has a different column count', '矩阵行的列数不一致',
        'This row has ' + row.cells + ' cells, but the first row has ' + expected + '.',
        '这一行有 ' + row.cells + ' 个单元格，但第一行有 ' + expected + ' 个。',
      ));
    }
  }
  return diagnostics;
}
