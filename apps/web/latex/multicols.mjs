// multicols/multicols* output model.
//
// The multicol package is an output routine: it collects a single vertical
// galley, splits it into the current column/page height with \vsplit, and at
// the end balances the last page.  The functions here keep that model rather
// than approximating the environment with CSS columns:
//
//   parseMulticolumn            read {count}[preface][premulticols]
//   readMulticolumnConfiguration read the package's length/counter knobs
//   planMulticolumn             split line boxes into pages and columns
//
// The browser lays the body out in one narrow measure so line breaking matches
// a TeX column.  planMulticolumn then assigns every line its page, column and
// offset; the editor publishes those offsets as per-line shifts and rules.

import {environmentEnd, group, trivia} from './tblr.mjs';
import {eolAt} from './eol.mjs';
import {staticCommands,documentOpening} from './source-structure.mjs';
import {geometryColumnGap,xeLengthSp} from './geometry.mjs';

const CSS_PX_PER_PT = 96 / 72.27;
const EPSILON = 1e-4;

const DEFAULTS = {
  columnsep: '10pt',
  columnseprule: '0pt',
  columnseprulecolor: null,
  premulticols: '50pt',
  postmulticols: '20pt',
  multicolsep: '12pt plus 4pt minus 3pt',
  multicolbaselineskip: '0pt',
  columnbadness: 10000,
  finalcolumnbadness: 9999,
  multicoltolerance: 9999,
  multicolpretolerance: -1,
};

const CSS_COLORS = new Set([
  'black','white','red','green','blue','cyan','magenta','yellow',
  'gray','grey','darkgray','darkgrey','lightgray','lightgrey','brown',
  'lime','olive','orange','pink','purple','teal','violet',
]);

// Accept the literal dimension forms the package knobs use in practice.  A
// macro-dependent length cannot be evaluated here; callers keep the source and
// fall back to the package default for layout.
export function multicolumnLengthPx(value, {emPx = 10 * CSS_PX_PER_PT, exPx = emPx / 2} = {}) {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const em = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:true\s*)?em$/.exec(text);
  if (em) return Number(em[1]) * emPx;
  const ex = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:true\s*)?ex$/.exec(text);
  if (ex) return Number(ex[1]) * exPx;
  const sp = xeLengthSp(text);
  return sp == null ? null : (sp / 65536) * CSS_PX_PER_PT;
}

function lastMatch(source, pattern, active) {
  let match = null;
  for (const candidate of String(source ?? '').matchAll(pattern)) if(active.has(candidate.index))match = candidate;
  return match;
}

function lengthSetting(source, name, active) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const setlength = new RegExp(
    '\\\\setlength\\s*\\{\\s*\\\\' + escaped + '\\s*\\}\\s*\\{([^{}]+)\\}', 'g');
  const assign = new RegExp('\\\\' + escaped + '(?![a-zA-Z@])\\s*=?\\s*([^%;,\\r\\n\\\\]+)', 'g');
  const a = lastMatch(source, setlength, active);
  const b = lastMatch(source, assign, active);
  if (!a && !b) return null;
  if (!a) return b[1].trim();
  if (!b) return a[1].trim();
  return a.index > b.index ? a[1].trim() : b[1].trim();
}

// The global class, local multicols blocks and Layout panel all read the
// same register. Keep literal values in the author's units until addition.
export function columnGap(source,emPx=10*CSS_PX_PER_PT){
  if(!source.includes('columnsep'))return null;
  const geometry=geometryColumnGap(source);
  let value=geometry?.value??null;
  for(const token of staticCommands(source)){
    if(token.value==='\\endinput')break;
    if(token.index<=geometry?.from)continue;
    if(token.value==='\\columnsep'){
      const match=/^\s*=?\s*([+-]?[\d.]+\s*(?:true\s*)?[a-z]+)\b/.exec(source.slice(token.end));
      if(match)value=match[1];
    }else if(token.value==='\\setlength'||token.value==='\\addtolength'){
      const match=/^\s*(?:\{\s*\\columnsep\s*\}|\\columnsep)\s*\{([^{}]+)\}/.exec(source.slice(token.end));
      if(!match)continue;
      if(token.value==='\\setlength')value=match[1].trim();
      else{
        const base=multicolumnLengthPx(value??DEFAULTS.columnsep,{emPx});
        const add=multicolumnLengthPx(match[1],{emPx});
        if(base!==null&&add!==null)value=Number(((base+add)/CSS_PX_PER_PT).toFixed(6))+'pt';
      }
    }
  }
  return value;
}

function counterSetting(source, name, active) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const setcounter = new RegExp(
    '\\\\setcounter\\s*\\{\\s*' + escaped + '\\s*\\}\\s*\\{\\s*(-?\\d+)\\s*\\}', 'g');
  const assign = new RegExp('\\\\' + escaped + '\\s*=\\s*(-?\\d+)', 'g');
  const a = lastMatch(source, setcounter, active);
  const b = lastMatch(source, assign, active);
  if (!a && !b) return null;
  if (!a) return Number(b[1]);
  if (!b) return Number(a[1]);
  return a.index > b.index ? Number(a[1]) : Number(b[1]);
}

function ruleColorSetting(source,active) {
  const def = /(?:\\renewcommand|\\newcommand|\\providecommand|\\def)\s*(?:\{\s*\\columnseprulecolor\s*\}|\\columnseprulecolor\b)\s*(?:\[[^\]]*\]\s*)?\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g;
  const assign = /\\columnseprulecolor\s*=\s*([^;\n]+)/g;
  const a = lastMatch(source, def, active);
  const b = lastMatch(source, assign, active);
  const value = (a && b ? (a.index > b.index ? a[1] : b[1]) : a?.[1] ?? b?.[1] ?? '').trim();
  if (!value) return null;
  const color = /\\color\s*\{([^{}]+)\}/.exec(value)?.[1]?.trim() ??
    /\\textcolor\s*\{([^{}]+)\}/.exec(value)?.[1]?.trim() ?? value;
  const name = color.replace(/^color\s*\{|\}$/g, '').trim();
  if (/^#[0-9a-f]{3,8}$/i.test(name)) return name;
  if (/^[A-Za-z]+!?(?:\d+(?:\.\d+)?)?$/.test(name)) {
    const base = name.split('!')[0];
    if (CSS_COLORS.has(base.toLowerCase())) return name;
  }
  return null;
}

export function readMulticolumnConfiguration(preamble = '', {emPx} = {}) {
  const em = Number.isFinite(emPx) && emPx > 0 ? emPx : 10 * CSS_PX_PER_PT;
  const exPx = em / 2;
  const active=new Set();
  for(const token of staticCommands(preamble,{definitions:true})){
    if(token.value==='\\endinput')break;
    active.add(token.index);
  }
  const raw = {columnsep:columnGap(preamble,em)??DEFAULTS.columnsep};
  for (const key of ['columnseprule', 'premulticols', 'postmulticols',
    'multicolsep', 'multicolbaselineskip']) {
    raw[key] = lengthSetting(preamble, key, active) ?? DEFAULTS[key];
  }
  raw.columnseprulecolor = ruleColorSetting(preamble,active);
  const px = {};
  for (const key of ['columnsep', 'columnseprule', 'premulticols', 'postmulticols',
    'multicolsep', 'multicolbaselineskip']) {
    // A glue value such as "12pt plus 4pt minus 3pt" uses its natural length.
    const natural = String(raw[key]).trim().split(/\s+plus\s+|\s+minus\s+/i)[0];
    px[key] = multicolumnLengthPx(natural, {emPx: em, exPx}) ??
      multicolumnLengthPx(DEFAULTS[key], {emPx: em, exPx}) ?? 0;
  }
  const numbers = {};
  for (const key of ['columnbadness', 'finalcolumnbadness', 'multicoltolerance',
    'multicolpretolerance']) {
    numbers[key] = counterSetting(preamble, key, active) ?? DEFAULTS[key];
  }
  return {...raw, ...numbers, px, emPx: em, exPx};
}

// Override computed lengths after package setup, without modifying lengths
// inside custom commands, environments or commented-out declarations.
export function writeColumnLength(preamble, name, pt) {
  if (!['columnsep','columnseprule'].includes(name) || !Number.isFinite(pt) || pt<0) return preamble;
  const at=documentOpening(preamble);
  if(at<0)return preamble;
  const eol=eolAt(preamble,at);
  const command='\\setlength{\\'+name+'}{'+pt+'pt}';
  const before=preamble.slice(0,at);
  const suffix=before.match(/(?:^|[\r\n])((?:\\setlength\{\\columnsep(?:rule)?\}\{[\d.]+pt\}(?:\r\n?|\n))+)$/)?.[1]??'';
  const last=Array.from(suffix.matchAll(/\\setlength\{\\(columnsep(?:rule)?)\}\{[\d.]+pt\}/g)).findLast(m=>m[1]===name);
  if(last){
    const start=before.length-suffix.length+last.index;
    return before.slice(0,start)+command+preamble.slice(start+last[0].length);
  }
  return before+(before&&!/[\r\n]$/.test(before)?eol:'')+command+eol+preamble.slice(at);
}

// The environment text is the source of record.  Keep the original offsets so
// serialization can splice only an edited body block.
export function parseMulticolumn(source) {
  const raw = String(source ?? '');
  if (!raw.trim()) return null;
  const leading = raw.length - raw.trimStart().length;
  const text = raw.slice(leading);
  const open = /^\\begin\{(multicols\*?)\}/.exec(text);
  if (!open) return null;
  const name = open[1];
  let cursor = open[0].length;
  const countStart = trivia(text, cursor);
  const countGroup = group(text, countStart);
  if (!countGroup || !/^\s*\d+\s*$/.test(countGroup.value)) return null;
  const count = Number(countGroup.value.trim());
  if (!Number.isSafeInteger(count) || count < 1) return null;
  cursor = countGroup.end;
  let preface = null;
  let premulticolsOverride = null;
  let prefaceFrom = null, prefaceTo = null;
  let at = trivia(text, cursor);
  if (text[at] === '[') {
    const optional = group(text, at, '[', ']');
    if (!optional) return null;
    preface = optional.value;
    prefaceFrom = leading + at;
    prefaceTo = leading + optional.end;
    cursor = optional.end;
    at = trivia(text, cursor);
    if (text[at] === '[') {
      const third = group(text, at, '[', ']');
      if (!third) return null;
      premulticolsOverride = third.value;
      cursor = third.end;
    }
  }
  const close = environmentEnd(text, 0, name);
  if (!close || text.slice(close.end).trim()) return null;
  const body = text.slice(cursor, close.start);
  return {
    name, count, starred: name.endsWith('*'), preface, premulticolsOverride,
    countFrom: leading + countStart + 1, countTo: leading + countGroup.end - 1,
    prefaceFrom, prefaceTo,
    body, bodyFrom: leading + cursor,
    openFrom: leading, openTo: leading + cursor,
    closeFrom: leading + close.start, closeTo: leading + close.end,
    source: raw,
  };
}

export function columnHeaderEdits(parsed, {count, starred}) {
  const edits = [];
  if (count !== parsed.count) {
    const {countFrom:from, countTo:to} = parsed;
    edits.push({from,to,value:parsed.source.slice(from,to).replace(/\d+/, String(count))});
  }
  if (Boolean(starred) !== parsed.starred) {
    const name = starred ? 'multicols*' : 'multicols';
    edits.push({from:parsed.openFrom, to:parsed.openFrom+parsed.name.length+8, value:'\\begin{'+name+'}'},
      {from:parsed.closeFrom, to:parsed.closeTo, value:'\\end{'+name+'}'});
  }
  return edits;
}

export function columnBreakAt(source) {
  const match=/^\\(?:columnbreak|colbreak)(?![A-Za-z@])/.exec(source);
  if(!match)return null;
  const at=trivia(source,match[0].length);
  if(source[at]!=='[')return {end:at,priority:4};
  const option=group(source,at,'[',']');
  return option&&/^\s*[0-4]\s*$/.test(option.value)
    ? {end:option.end,priority:Number(option.value.trim())} : null;
}

export function isColumnBreakSource(source) {
  const value=String(source??'').trim();
  return columnBreakAt(value)?.end===value.length;
}

function serializeMulticolumnBody(node, serialized) {
  const content = node.content ?? [];
  const preface = content[0]?.type === 'blockquote' &&
    content[0]?.attrs?.latexEnvironment === 'multicol-preface';
  const body = preface ? content.slice(1) : content;
  const prefaceText = preface ? (content[0].content ?? []).map(serialized).join('').trim() : null;
  return {preface, prefaceText, body};
}

export function serializeMulticolumn(node, serialized) {
  const saved = node.attrs?.multicolumnSource;
  const environment = node.attrs?.starred ? 'multicols*' : 'multicols';
  const count = node.attrs?.count ?? saved?.count ?? 2;
  if (saved?.source && Number.isInteger(node.content?.length) &&
      node.content.length === saved.nodeCount) {
    const parsed = parseMulticolumn(saved.source);
    if (!parsed) return null;
    const edits = columnHeaderEdits(parsed,{count,starred:node.attrs.starred});
    const body = serializeMulticolumnBody(node, serialized);
    if (saved.prefaceFrom != null && saved.prefaceTo != null && body.preface) {
      const current = (node.content[0]?.content ?? []).map(serialized).join('').trim();
      const original = String(saved.preface ?? '').trim();
      if (current.replace(/\s+/g, ' ') !== original.replace(/\s+/g, ' ')) {
        if ((node.content[0]?.content ?? []).some(child => child.type === 'raw')) return null;
        edits.push({from: saved.prefaceFrom + 1, to: saved.prefaceTo - 1, value: current});
      }
    }
    for (const part of saved.parts ?? []) {
      const current = (node.content ?? []).slice(part.index, part.index + part.count);
      const before = (part.nodes ?? []).map(serialized).join('').trim();
      const after = current.map(serialized).join('').trim();
      if (before === after) continue;
      if (current.some(child => child.type === 'raw')) return null;
      const raw = saved.source.slice(part.from, part.to);
      if (raw.trim() !== before) {
        // A physical source block may contain a heading followed immediately
        // by prose. Only replace uniquely identified children, in source order.
        let cursor=0;
        for(const [index,original] of part.nodes.entries()){
          const oldText=serialized(original).trim(),newText=serialized(current[index]).trim();
          const at=oldText?raw.indexOf(oldText,cursor):-1;
          if(at<0||raw.lastIndexOf(oldText)!==at)return null;
          cursor=at+oldText.length;
          if(oldText!==newText)edits.push({from:part.from+at,to:part.from+cursor,value:newText});
        }
        continue;
      }
      const leading = raw.match(/^\s*/)[0];
      const trailing = raw.slice(leading.length).match(/\s*$/)[0];
      edits.push({from: part.from, to: part.to, value: leading + after + trailing});
    }
    if (edits.length) {
      return edits.sort((a,b)=>b.from-a.from).reduce((source, edit) =>
        source.slice(0, edit.from) + edit.value + source.slice(edit.to), saved.source);
    }
    return saved.source;
  }
  const body = serializeMulticolumnBody(node, serialized);
  const preface = body.prefaceText != null && body.prefaceText !== ''
    ? '[' + body.prefaceText + ']' : '';
  const third = saved?.premulticolsOverride != null && saved.premulticolsOverride !== ''
    ? '[' + saved.premulticolsOverride + ']' : '';
  return '\\begin{' + environment + '}{' + count + '}' + preface + third + '\n' +
    body.body.map(child=>child.type==='raw' && isColumnBreakSource(child.attrs.source)
      ? child.attrs.source.trim()+'\n\n' : serialized(child)).join('').trimEnd() + '\n\\end{' + environment + '}\n\n';
}

// Split a page's line boxes into columns.  A forced break always starts a new
// column; keep-with-next pairs stay together.  Lines are indexes into `lines`.
export function fillMulticolumnColumns(lines, start, count, capacity) {
  const columns = [];
  let index = start;
  for (let column = 0; column < count && index < lines.length; column++) {
    const entries = [];
    let height = 0;
    while (index < lines.length) {
      const line = lines[index];
      if (line.breakBefore && entries.length) break;
      const gap=entries.length ? line.gap || 0 : 0;
      let groupHeight = line.height + gap;
      if (line.keepWithNext) {
        for (let next = index + 1; next < lines.length; next++) {
          groupHeight += lines[next].height + (lines[next].gap || 0);
          if (!lines[next].keepWithNext) break;
        }
      }
      const wouldOverflow = entries.length > 0 && height + groupHeight > capacity + EPSILON;
      const groupWillNotFit = entries.length > 0 && groupHeight > capacity + EPSILON;
      if (wouldOverflow || groupWillNotFit) break;
      entries.push(index);
      height += line.height + gap;
      index++;
    }
    if (!entries.length && index < lines.length) {
      // A single over-tall group cannot be split.  Place it in its own column
      // and report overflow through the height; the caller may fall back.
      const line = lines[index];
      entries.push(index);
      height += line.height;
      index++;
    }
    columns.push({start: entries[0] ?? index, lines: entries, height});
    if (index >= lines.length) break;
  }
  // TeX ships all \col@number column boxes on the page, including empty ones;
  // their separators still span the page's column height.
  while (columns.length < count) columns.push({start: index, lines: [], height: 0});
  return {columns, end: index, complete: index >= lines.length};
}

function columnsFit(lines, count, capacity) {
  const result = fillMulticolumnColumns(lines, 0, count, capacity);
  return result.complete && result.columns.every(column => column.height <= capacity + EPSILON);
}

function smallestBalancedCapacity(lines, count, maximum) {
  if (!lines.length) return 0;
  let low = 0;
  let high = Math.max(0, maximum);
  // A line taller than the body cannot be balanced safely; keep the full
  // height solution in that case.
  const tallest = Math.max(...lines.map(line => line.height));
  if (tallest > high + EPSILON) return high;
  low = Math.min(tallest, high);
  if (columnsFit(lines, count, low)) return low;
  for (let iteration = 0; iteration < 40; iteration++) {
    const middle = (low + high) / 2;
    if (columnsFit(lines, count, middle)) high = middle;
    else low = middle;
  }
  return high;
}

// Plan the environment's column/page output.
//
//   lines              ordered line boxes ({height, breakBefore, keepWithNext})
//   columns            column count
//   blockTop           top of the environment in page coordinates
//   firstColumnTop     top of the first page's column area (after preface)
//   firstPageCapacity  column height available on the first page
//   pageCapacity       column height from the second page onwards
//   pageStride         distance from one page's column top to the next
//   columnWidth        width of one column
//   columnSep          gap between columns
//   balance            false for multicols*, true for multicols
export function planMulticolumn({
  lines = [], columns = 2, blockTop = 0, firstColumnTop = 0,
  firstPageCapacity = 0, pageCapacity = 0, pageStride = 0, firstPageStride = pageStride,
  columnWidth = 0, columnSep = 0, balance = true,
} = {}) {
  const count = Math.max(1, Math.floor(Number(columns) || 1));
  const list = [], wide = [];
  lines.forEach((line,index)=>{
    if(line.fullWidth){wide.push({index,anchor:list.length,line});return;}
    list.push({
    gap: Math.max(0,Number(line.gap)||0),
    index, height: Math.max(0, Number(line.height) || 0),
    breakBefore: Boolean(line.breakBefore), keepWithNext: Boolean(line.keepWithNext),
    childIndex: line.childIndex ?? null, blockLevel: Boolean(line.blockLevel),
    position: line.position ?? null, source: line,
    });
  });
  if (!list.length&&!wide.length) {
    return {pages: [], placements: [], rules: [], height: Math.max(0, firstColumnTop - blockTop),
      columnHeights: [], balanced: balance, columnWidth, columnSep, columns: count};
  }
  const pages = [];
  let cursor = 0;
  let pageIndex = 0;
  let capacity = Math.max(0, firstPageCapacity);
  // Starred floats are deferred to a page top after their source anchor.
  // Reserve their measured height before balancing the remaining columns.
  let pending=0;
  while (cursor < list.length || pending<wide.length) {
    const floats=[];
    let reserved=0;
    while(pending<wide.length&&wide[pending].anchor<=cursor&&
          (pageIndex>0||!list.length)){
      const item=wide[pending],height=item.line.height+(item.line.gap||0);
      if(floats.length&&reserved+height>capacity)break;
      floats.push({...item,offset:reserved});
      reserved+=height;
      pending++;
    }
    capacity=Math.max(0,capacity-reserved);
    const filled = reserved&&capacity<(list[cursor]?.height??0)
      ? {columns:[{lines:[],height:0}],end:cursor,complete:false}
      : fillMulticolumnColumns(list, cursor, count, capacity);
    pages.push({index: pageIndex, columns: filled.columns, capacity, complete: filled.complete,floats,reserved});
    cursor = filled.end;
    if (!filled.columns.length) break;
    pageIndex++;
    capacity = Math.max(0, pageCapacity);
  }
  // The last page is balanced by multicols; multicols* keeps the natural
  // column fill so only the last column can run short.
  if (balance && pages.length) {
    const last = pages.at(-1);
    const firstLine = last.columns[0]?.lines[0] ?? cursor;
    const tail = list.slice(firstLine);
    const maximum = last.reserved?last.capacity:Math.max(capacity, last.capacity);
    if (tail.length) {
      const balanced = Math.max(
        smallestBalancedCapacity(tail, count, maximum),
        Math.max(...tail.map(line => line.height)));
      const fitted = fillMulticolumnColumns(tail, 0, count, balanced);
      if (fitted.complete) {
        last.columns = fitted.columns.map(column => ({...column,
          lines: column.lines.map(local => firstLine + local),
          start: column.start + firstLine}));
        last.capacity = balanced;
        last.balanced = true;
      }
    }
  }
  const placements = [];
  const rules = [];
  let maximumBottom = firstColumnTop - blockTop;
  for (const page of pages) {
    const pageTop=firstColumnTop+(page.index?firstPageStride+(page.index-1)*pageStride:0);
    for(const {index,line,offset} of page.floats)
      placements.push({index,page:page.index,column:0,x:0,y:pageTop+offset-blockTop,
        height:line.height,childIndex:line.childIndex,blockLevel:true,position:line.position,fullWidth:true});
    const columnTop=pageTop+page.reserved;
    const heights = [];
    for (const [columnIndex, column] of page.columns.entries()) {
      const inkOffset = Number(list[column.lines[0]]?.inkOffset) || 0;
      let top = columnTop + inkOffset;
      for (const lineIndex of column.lines) {
        const line = list[lineIndex];
        if(lineIndex!==column.lines[0])top+=line.gap;
        placements.push({
          index: line.index, page: page.index, column: columnIndex,
          x: columnIndex * (columnWidth + columnSep),
          y: top - blockTop,
          height: line.height,
          childIndex: line.childIndex, blockLevel: line.blockLevel,
          position: line.position,
        });
        top += line.height;
      }
      heights.push(Math.max(0, top - columnTop));
    }
    page.heights = heights;
    page.height = Math.max(0, ...heights);
    // multicols* leaves \vfil in the shipped column boxes, so the separator
    // reaches the bottom of the available area even when the last column is
    // short.  A balanced multicols box ends at the balanced text height.
    page.shippedHeight = balance ? page.height : Math.max(page.height, page.capacity);
    maximumBottom = Math.max(maximumBottom, columnTop - blockTop + page.shippedHeight);
    if (page.columns.length > 1) {
      for (let gap = 1; gap < page.columns.length; gap++) {
        rules.push({
          page: page.index,
          x: gap * columnWidth + (gap - 1) * columnSep,
          top: columnTop - blockTop,
          height: page.shippedHeight,
        });
      }
    }
  }
  return {
    pages, placements:wide.length?placements.sort((a,b)=>a.index-b.index):placements, rules,
    height: Math.max(0, maximumBottom),
    columnHeights: pages.map(page => page.height),
    balanced: pages.some(page => page.balanced),
    columnWidth, columnSep, columns: count,
  };
}
