import { packageConfiguration } from './packages.mjs';

const TEX_PX = 96 / 72.27;
const LINE_NUMBER_COMMANDS = /^\\(linenumbers|nolinenumbers|runninglinenumbers|pagewiselinenumbers|leftlinenumbers|rightlinenumbers|switchlinenumbers|runningpagewiselinenumbers|realpagewiselinenumbers|linenumberdisplaymath|nolinenumberdisplaymath|resetlinenumber|modulolinenumbers|firstlinenumber)(?![A-Za-z])\s*(\*)?\s*(?:\[([^\]]*)\]|\{([^{}]*)\})?\s*$/;
const MARGIN_COMMANDS = /^\\(reversemarginpar|normalmarginpar|marginnotevadjust)(?![A-Za-z])\s*(?:\{([^{}]*)\})?\s*$/;

const defaultLineState = () => ({
  enabled: false,
  mode: 'running',
  side: 'left',
  modulo: 1,
  moduloStar: false,
  first: 0,
  numberDisplayMath: false,
});

export function stripComments(source) {
  return String(source ?? '').split(/\r\n|\r|\n/).map(line => {
    let output = '';
    for (let index = 0; index < line.length; index++) {
      if (line[index] === '%' && line[index - 1] !== '\\') break;
      output += line[index];
    }
    return output;
  }).join('\n');
}

export function readTexLength(source, fallback = 0, emPt = 10) {
  if (typeof source === 'number' && Number.isFinite(source)) return source;
  const match = /([-+]?\s*\d*\.?\d+)\s*(pt|bp|in|cm|mm|em|ex|pc|dd|cc|sp)/i.exec(String(source ?? ''));
  if (!match) return fallback;
  const value = Number(match[1].replace(/\s+/g, ''));
  if (!Number.isFinite(value)) return fallback;
  const unit = match[2].toLowerCase();
  if (unit === 'pt') return value;
  if (unit === 'bp') return value * 72.27 / 72;
  if (unit === 'in') return value * 72.27;
  if (unit === 'cm') return value * 72.27 / 2.54;
  if (unit === 'mm') return value * 72.27 / 25.4;
  if (unit === 'pc') return value * 12;
  if (unit === 'dd') return value * 1238 / 1157;
  if (unit === 'cc') return value * 12 * 1238 / 1157;
  if (unit === 'sp') return value / 65536;
  if (unit === 'em') return value * emPt;
  if (unit === 'ex') return value * emPt * 0.431;
  return fallback;
}

function optionKey(option) {
  return String(option?.key ?? option?.semantic ?? option ?? '').trim().toLowerCase();
}

function optionValue(option) {
  if (option && typeof option === 'object') return option.value;
  return null;
}

function firstLoad(configuration, name) {
  return configuration.packages.find(pkg => pkg.name === name)?.loads?.[0] ?? null;
}

export function lineNumberPackageConfiguration(preamble = '', { emPt = 10 } = {}) {
  const configuration = packageConfiguration(preamble, { engine: 'xelatex' });
  const entry = configuration.packages.find(pkg => pkg.name === 'lineno') ?? null;
  const state = defaultLineState();
  state.loaded = Boolean(entry);
  state.numbersep = 10;
  state.numberwidth = 10;
  state.emPt = emPt;
  if (!entry) return state;
  const options = firstLoad(configuration, 'lineno')?.options ?? [];
  for (const option of options) {
    const key = optionKey(option);
    if (key === 'pagewise') state.mode = 'pagewise';
    else if (key === 'running') state.mode = 'running';
    else if (key === 'left') state.side = 'left';
    else if (key === 'right') state.side = 'right';
    else if (key === 'switch') state.side = 'switch';
    else if (key === 'switch*') state.side = 'switch*';
    else if (key === 'modulo') { state.modulo = 5; state.moduloStar = false; }
    else if (key === 'modulo*') { state.modulo = 5; state.moduloStar = true; }
    else if (key === 'mathlines') state.numberDisplayMath = true;
    else if (key === 'sep') state.numbersep = readTexLength(optionValue(option), 10, emPt);
    else if (key === 'width') state.numberwidth = readTexLength(optionValue(option), 10, emPt);
  }
  const clean = stripComments(preamble);
  for (const match of clean.matchAll(/\\linenumbersep\s*=\s*([^\\\r\n;]+)|\\setlength\s*\{\s*\\linenumbersep\s*\}\s*\{([^{}]*)\}/g))
    state.numbersep = readTexLength(match[1] ?? match[2], state.numbersep, emPt);
  for (const match of clean.matchAll(/\\linenumberwidth\s*=\s*([^\\\r\n;]+)|\\setlength\s*\{\s*\\linenumberwidth\s*\}\s*\{([^{}]*)\}/g))
    state.numberwidth = readTexLength(match[1] ?? match[2], state.numberwidth, emPt);
  for (const line of clean.split(/\r\n|\r|\n/)) {
    const command = line.trim();
    const event = lineNumberCommandAt(command);
    if (event) applyLineNumberEvent(state, event);
  }
  return state;
}

export function lineNumberCommandAt(command) {
  const text = String(command ?? '').trim();
  const match = LINE_NUMBER_COMMANDS.exec(text);
  if (!match) return null;
  const name = match[1];
  const starred = match[2] === '*';
  const bracket = match[3];
  const braced = match[4];
  const value = bracket ?? braced;
  if (name === 'linenumbers') return {kind: 'enable', reset: starred || value != null ? (value == null ? 1 : Number(value)) : null};
  if (name === 'nolinenumbers') return {kind: 'disable'};
  if (name === 'runninglinenumbers') return {kind: 'mode', mode: 'running', enabled: true};
  if (name === 'pagewiselinenumbers') return {kind: 'mode', mode: 'pagewise', enabled: true};
  if (name === 'runningpagewiselinenumbers' || name === 'realpagewiselinenumbers')
    return {kind: 'mode', mode: name === 'realpagewiselinenumbers' ? 'pagewise' : 'running'};
  if (name === 'leftlinenumbers') return {kind: 'side', side: 'left'};
  if (name === 'rightlinenumbers') return {kind: 'side', side: 'right'};
  if (name === 'switchlinenumbers') return {kind: 'side', side: starred ? 'switch*' : 'switch'};
  if (name === 'linenumberdisplaymath') return {kind: 'displayMath', numberDisplayMath: true};
  if (name === 'nolinenumberdisplaymath') return {kind: 'displayMath', numberDisplayMath: false};
  if (name === 'resetlinenumber') return {kind: 'reset', value: value == null ? 1 : Number(value)};
  if (name === 'modulolinenumbers')
    return {kind: 'modulo', modulo: value == null ? 5 : Math.max(1, Number(value) || 1), moduloStar: starred};
  if (name === 'firstlinenumber') return {kind: 'first', first: Math.max(0, Number(value) || 0)};
  return null;
}

export function applyLineNumberEvent(state, event) {
  if (!event) return state;
  if (event.kind === 'enable') {
    state.enabled = true;
    if (event.reset != null) state.pendingReset = event.reset;
  } else if (event.kind === 'disable') {
    state.enabled = false;
  } else if (event.kind === 'mode') {
    state.mode = event.mode;
    if (event.enabled) state.enabled = true;
  } else if (event.kind === 'side') {
    state.side = event.side;
  } else if (event.kind === 'displayMath') {
    state.numberDisplayMath = event.numberDisplayMath;
  } else if (event.kind === 'reset') {
    state.pendingReset = event.value;
  } else if (event.kind === 'modulo') {
    state.modulo = event.modulo;
    state.moduloStar = event.moduloStar;
  } else if (event.kind === 'first') {
    state.first = event.first;
  }
  return state;
}

export function cloneLineState(state) {
  return {...state};
}

export function lineNumberSide(state, pageIndex) {
  if (state.side === 'right') return 'right';
  if (state.side === 'switch') return pageIndex % 2 === 0 ? 'right' : 'left';
  if (state.side === 'switch*') return pageIndex % 2 === 0 ? 'left' : 'right';
  return 'left';
}

export function lineNumberVisible(state, number) {
  if (!(Number(number) >= state.first)) return false;
  if (state.modulo <= 1) return true;
  return (Number(number) - state.first) % state.modulo === 0;
}

export function assignLineNumbers(records, {stateFor = () => null} = {}) {
  let running = 1;
  let currentPage = null;
  let resetPending = null;
  let lastState = null;
  for (const record of records) {
    const state = stateFor(record) ?? lastState ?? defaultLineState();
    lastState = state;
    if (record.reset != null) resetPending = record.reset;
    if (!record.numberable) {
      record.number = null;
      record.visible = false;
      record.side = lineNumberSide(state, record.page ?? 0);
      continue;
    }
    if (state.mode === 'pagewise') {
      if (record.page !== currentPage) {
        currentPage = record.page;
        running = 1;
      }
      resetPending = null;
    } else {
      currentPage = record.page;
      if (resetPending != null) {
        running = resetPending;
        resetPending = null;
      }
    }
    record.number = running;
    record.side = lineNumberSide(state, record.page ?? 0);
    record.visible = lineNumberVisible(state, running);
    running += 1;
  }
  return records;
}

export function marginNotePackageConfiguration(preamble = '', { emPt = 10 } = {}) {
  const configuration = packageConfiguration(preamble, { engine: 'xelatex' });
  const has = name => configuration.packages.some(pkg => pkg.name === name);
  const state = {
    marginnote: has('marginnote'),
    mparhack: has('mparhack'),
    reverse: false,
    vadjust: 0,
    marginparpush: 7,
    emPt,
  };
  const clean = stripComments(preamble);
  for (const match of clean.matchAll(/\\marginnotevadjust\s*=\s*([^\\\r\n;]+)|\\setlength\s*\{\s*\\marginnotevadjust\s*\}\s*\{([^{}]*)\}/g))
    state.vadjust = readTexLength(match[1] ?? match[2], state.vadjust, emPt);
  for (const match of clean.matchAll(/\\marginparpush\s*=\s*([^\\\r\n;]+)|\\setlength\s*\{\s*\\marginparpush\s*\}\s*\{([^{}]*)\}/g))
    state.marginparpush = readTexLength(match[1] ?? match[2], state.marginparpush, emPt);
  for (const line of clean.split(/\r\n|\r|\n/)) {
    const event = marginNoteCommandAt(line.trim(), emPt);
    if (event) applyMarginNoteEvent(state, event);
  }
  return state;
}

export function marginNoteCommandAt(command, emPt = 10) {
  const text = String(command ?? '').trim();
  const match = MARGIN_COMMANDS.exec(text);
  if (!match) return null;
  if (match[1] === 'reversemarginpar') return {kind: 'reverse', reverse: true};
  if (match[1] === 'normalmarginpar') return {kind: 'reverse', reverse: false};
  if (match[1] === 'marginnotevadjust') return {kind: 'vadjust', value: readTexLength(match[2], 0, emPt)};
  return null;
}

export function applyMarginNoteEvent(state, event) {
  if (!event) return state;
  if (event.kind === 'reverse') state.reverse = event.reverse;
  else if (event.kind === 'vadjust') state.vadjust = event.value;
  return state;
}

export function marginNoteSide(state, pageIndex, { twoside = false } = {}) {
  let right = !twoside || pageIndex % 2 === 0;
  if (state.reverse) right = !right;
  return right ? 'right' : 'left';
}

export function planMarginNotes(notes, {
  marginparWidth = 0,
  marginparSep = 0,
  marginparpush = 7,
  vadjust = 0,
  reverse = false,
  twoside = false,
} = {}) {
  const ordered = notes.map(note => {
    const side = note.side ?? marginNoteSide({reverse}, note.page ?? 0, {twoside});
    return {...note, side,
      statedTop: Number(note.top ?? 0) + Number(note.offset ?? 0) + vadjust,
      planTop: Number(note.top ?? 0) + Number(note.offset ?? 0) + vadjust,
      x: side === 'right' ? note.textRight + marginparSep : note.textLeft - marginparSep - marginparWidth,
      width: marginparWidth};
  });
  const cursors = new Map();
  for (const note of ordered) {
    if (note.command !== 'marginpar') continue;
    const key = note.page + ':' + note.side;
    const cursor = cursors.get(key) ?? -Infinity;
    note.planTop = Math.max(note.planTop, cursor);
    cursors.set(key, note.planTop + Math.max(0, note.height ?? 0) + Math.max(0, marginparpush));
  }
  return ordered;
}

export function marginNoteText(attrs, side) {
  if (side === 'left' && attrs?.left != null) return attrs.left;
  return attrs?.text ?? '';
}

let lineLabelNumbers = new Map();

export function publishLineLabels(entries) {
  lineLabelNumbers = new Map(entries instanceof Map ? entries : Object.entries(entries ?? {}));
}

export function lineLabelTarget(key) {
  return lineLabelNumbers.get(key) ?? null;
}

export function lineNumberFontPx(tinyPt, scale = TEX_PX) {
  return (Number(tinyPt) || 6) * scale;
}
