import {readOptionList} from './packages.mjs';
import {sourceStructure} from './source-structure.mjs';
import {groupEnd} from './source-structure.mjs';
import {environmentEnd} from './tblr.mjs';
import {xeLengthSp} from './geometry.mjs';

const ALLOWED = new Set([
  'raster columns', 'raster rows', 'raster column skip', 'raster row skip',
  'raster left skip', 'raster right skip', 'raster before skip', 'raster after skip',
  'raster equal skip', 'raster width',
]);

function optionPairs(raw) {
  const pairs = [];
  for (const option of readOptionList(String(raw ?? ''))) {
    const key = String(option.key ?? '').trim().toLowerCase();
    if (key) pairs.push([key, option.value == null ? null : String(option.value).trim()]);
  }
  return pairs;
}
const length = value => {
  const text = String(value ?? '').trim();
  return text && xeLengthSp(text) !== null ? xeLengthSp(text) : null;
};

// Only the simple tcbraster form is represented: top-level \begin{tcolorbox}
// children that are already verified core boxes, with fixed columns/rows and
// literal gaps. Itemize, boxed wrappers, multirow/multicolumn, equal-height
// tuning and TikZ clipping are not approximated.
export function importTcolorboxRaster(block, importChildren, options = {}) {
  const text = String(block ?? '');
  const open = /^\\begin\{tcbraster\}/.exec(text);
  if (!open) return null;
  let cursor = open[0].length;
  let optionsRaw = null;
  if (text[cursor] === '[') {
    const end = groupEnd(text, cursor);
    if (end < 0) return null;
    optionsRaw = text.slice(cursor + 1, end - 1);
    cursor = end;
  }
  const close = environmentEnd(text, 0, 'tcbraster');
  if (!close || text.slice(close.end).trim()) return null;
  const pairs = optionPairs(optionsRaw);
  const settings = {
    columns: '2', rows: '2', columnSkip: '2mm', rowSkip: '2mm',
    leftSkip: '0pt', rightSkip: '0pt', beforeSkip: '2mm', afterSkip: '2mm',
    width: '\\linewidth',
  };
  for (const [key, value] of pairs) {
    if (!ALLOWED.has(key)) return null;
    if (key === 'raster columns') settings.columns = value ?? '';
    else if (key === 'raster rows') settings.rows = value ?? '';
    else if (key === 'raster column skip') settings.columnSkip = value ?? '';
    else if (key === 'raster row skip') settings.rowSkip = value ?? '';
    else if (key === 'raster left skip') settings.leftSkip = value ?? '';
    else if (key === 'raster right skip') settings.rightSkip = value ?? '';
    else if (key === 'raster before skip') settings.beforeSkip = value ?? '';
    else if (key === 'raster after skip') settings.afterSkip = value ?? '';
    else if (key === 'raster width') settings.width = value ?? '';
    else if (key === 'raster equal skip') {
      settings.columnSkip = settings.rowSkip = settings.beforeSkip = settings.afterSkip =
        value ?? '';
    }
  }
  if (settings.width !== '\\linewidth') return null;
  const columnsText = settings.columns, rowsText = settings.rows;
  if (!/^\d+$/.test(columnsText) || !/^\d+$/.test(rowsText)) return null;
  const columns = Number(columnsText), rows = Number(rowsText);
  if (columns < 1 || columns > 12 || rows < 1 || rows > 12) return null;
  const columnSkip = length(settings.columnSkip);
  const rowSkip = length(settings.rowSkip);
  const leftSkip = length(settings.leftSkip);
  const rightSkip = length(settings.rightSkip);
  const beforeSkip = length(settings.beforeSkip);
  const afterSkip = length(settings.afterSkip);
  if ([columnSkip, rowSkip, leftSkip, rightSkip, beforeSkip, afterSkip]
    .some(value => value === null)) return null;
  const body = text.slice(cursor, close.start);
  const content = [], parts = [];
  let at = 0;
  for (const token of sourceStructure(body)) {
    if (!token.topLevel || token.kind !== 'begin') continue;
    if (token.index < at) continue;
    const before = body.slice(at, token.index);
    if (before.replace(/%[^\r\n]*/g, '').trim()) return null;
    const name = /^\\begin\{([^{}]+)\}/.exec(token.value)?.[1];
    if (name !== 'tcolorbox') return null;
    const childEnd = environmentEnd(body, token.index, name);
    if (!childEnd) return null;
    const childSource = body.slice(token.index, childEnd.end);
    const nodes = importChildren(childSource, null, options.colors);
    if (!Array.isArray(nodes) || nodes.length !== 1) return null;
    const child = nodes[0];
    if (child?.type !== 'blockquote' || child.attrs?.boxContainer !== true ||
        child.attrs?.boxKind !== 'tcolorbox') return null;
    const original = {type: 'raw', attrs: {source: child.attrs.environmentSource.source}};
    parts.push({from: cursor + token.index, to: cursor + childEnd.end,
      index: content.length, count: 1, nodes: [original], protected: false});
    content.push(child);
    at = childEnd.end;
  }
  if (!content.length) return null;
  if (body.slice(at).replace(/%[^\r\n]*/g, '').trim()) return null;
  const geometry = {
    verified: true,
    kind: 'raster',
    provider: 'tcolorbox',
    environment: 'tcbraster',
    splittable: false,
    atomic: true,
    columns, rows,
    columnSkipSp: columnSkip, rowSkipSp: rowSkip,
    leftSkipSp: leftSkip, rightSkipSp: rightSkip,
    beforeSkipSp: beforeSkip, afterSkipSp: afterSkip,
    widthMode: 'linewidth',
  };
  return {
    type: 'blockquote',
    attrs: {
      latexEnvironment: 'tcbraster',
      boxContainer: true,
      boxKind: 'raster',
      boxProvider: 'tcolorbox',
      boxGeometry: geometry,
      environmentParameters: [optionsRaw ?? ''],
      environmentSource: {source: text, name: 'tcbraster', parts, count: content.length},
    },
    content,
  };
}

export const RASTER_ENVIRONMENTS = new Set(['tcbraster']);
export const RASTER_CLIPPING_ENVIRONMENTS = new Set([
  'tcbclipinterior', 'tcbclipframe', 'tcbinvclipframe', 'tcbcliptitle',
]);
