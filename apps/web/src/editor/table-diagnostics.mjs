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
    const token = spec[offset++];
    if (/[\s|]/.test(token)) continue;
    if ('lcrXSCLRY'.includes(token)) {
      count++;
      continue;
    }
    if (token === '{') {
      offset--;
      const group = readGroup(spec, offset);
      if (!group) return null;
      offset = group.to;
      continue;
    }
    const group = readGroup(spec, offset);
    if (!group) return null;
    offset = group.to;
    if ('pmb'.includes(token)) { count++; continue; }
    if ('@!><'.includes(token)) continue;
    if (token !== '*' || !/^\d+$/.test(group.value)) return null;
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

function findEnvironmentEnd(text, name, from) {
  const open = '\\begin{' + name + '}';
  const close = '\\end{' + name + '}';
  let depth = 1;
  for (let index = from; index < text.length;) {
    if (text[index] === '%') {
      while (index < text.length && text[index] !== '\n' && text[index] !== '\r') index++;
      continue;
    }
    if (text.startsWith(open, index)) { depth++; index += open.length; continue; }
    if (text.startsWith(close, index)) {
      depth--;
      if (!depth) return index;
      index += close.length;
      continue;
    }
    if (text[index] === '\\') index += 2;
    else index++;
  }
  return -1;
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
      if (body[index + 1] === '\\' && depth === 0 && env === 0) {
        rows.push({from: start, to: index, text: body.slice(start, index)});
        index += 2;
        if (body[index] === '*') index++;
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
  const text = row.replace(/\\(?:hline|cline\{[^{}]*\}|toprule|midrule|bottomrule|addlinespace)(?:\[[^\]]*\])?/g, '');
  if (!text.trim()) return 0;
  while (index < text.length) {
    const char = text[index];
    if (char === '%') {
      while (index < text.length && text[index] !== '\n' && text[index] !== '\r') index++;
      continue;
    }
    if (char === '\\') {
      const multi = /^\\multicolumn\s*\{(\d+)\}/.exec(text.slice(index));
      if (multi && depth === 0 && env === 0) {
        count += Number(multi[1]) - 1;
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

export function tableDiagnostics(source) {
  if (/\\newcolumntype\b/.test(source)) return [];
  const diagnostics = [];
  const pattern = /\\begin\{([^{}\r\n]+)\}/g;
  let match;
  while ((match = pattern.exec(source))) {
    const name = match[1];
    const bodyStart = pattern.lastIndex;
    if (declaredEnvironments.has(name)) {
      const spec = columnSpecFor(source, name, bodyStart);
      const columns = spec && declaredColumnCount(spec.value);
      const end = findEnvironmentEnd(source, name, spec?.to ?? bodyStart);
      if (!spec || columns == null || end < 0) continue;
      const body = source.slice(spec.to, end);
      for (const row of splitRows(body)) {
        const cells = cellCount(row.text);
        if (cells > columns) {
          const from = spec.to + row.from;
          diagnostics.push(diagnostic(
            from, spec.to + row.to, 'error', 'extra-alignment-tab',
            'Extra alignment tab', '多余的对齐符',
            'This row has ' + cells + ' cells, but the column specification declares ' + columns + '.',
            '这一行有 ' + cells + ' 个单元格，但列格式只声明了 ' + columns + ' 列。',
          ));
        }
      }
      pattern.lastIndex = end;
      continue;
    }
    if (!matrixEnvironments.has(name)) continue;
    const end = findEnvironmentEnd(source, name, bodyStart);
    if (end < 0) continue;
    const rows = splitRows(source.slice(bodyStart, end)).map(row => ({...row, cells: cellCount(row.text)})).filter(row => row.cells);
    const expected = rows[0]?.cells;
    for (const row of rows.slice(1)) {
      if (row.cells === expected) continue;
      diagnostics.push(diagnostic(
        bodyStart + row.from, bodyStart + row.to, 'warning', 'matrix-column-mismatch',
        'Matrix row has a different column count', '矩阵行的列数不一致',
        'This row has ' + row.cells + ' cells, but the first row has ' + expected + '.',
        '这一行有 ' + row.cells + ' 个单元格，但第一行有 ' + expected + ' 个。',
      ));
    }
    pattern.lastIndex = end;
  }
  return diagnostics;
}
