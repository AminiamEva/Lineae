import { packageConfiguration } from './packages.mjs';

import {staticCommands,skipTrivia,groupEnd} from './source-structure.mjs';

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
  return String(source ?? '').replace(/\\[\s\S]|%[^\r\n]*/g, token => token.startsWith('%')?'':token)
    .replace(/\r\n?/g,'\n');
}

const dimension=/^([-+]?\s*(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*(pt|bp|in|cm|mm|em|ex|pc|dd|cc|sp)\b/i;
export function readTexLength(source, fallback = 0, emPt = 10) {
  if (typeof source === 'number' && Number.isFinite(source)) return source;
  const text=String(source??'').trim();
  const match=dimension.exec(text);
  if(match&&match[0].length!==text.length)return fallback;
  if (!match) return fallback;
  const value = Number(match[1].replace(/\s+/g, '').replace(',','.'));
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

// Interpret only active declarations, in source order. A physical line
// can contain several settings or only part of a command.
function readSettings(source, state, registers, eventAt, apply) {
  for(const token of staticCommands(source)){
    if(token.value==='\\endinput')break;
    const name=token.value.slice(1);
    let register,value;
    const start=skipTrivia(source,token.end);
    const tail=source.slice(start);
    if(name==='setlength'){
      const match=/^\{\s*\\([A-Za-z]+)\s*\}/.exec(tail);
      if(!match||!Object.hasOwn(registers,match[1]))continue;
      register=match[1];
      const from=skipTrivia(source,start+match[0].length);
      const end=source[from]==='{'?groupEnd(source,from):-1;
      if(end>from)value=stripComments(source.slice(from+1,end-1));
    }else if(name==='renewcommand'&&registers.marginnotevadjust){
      const match=/^\\renewcommand\*?\s*\{\\marginnotevadjust\}\s*\{([^{}]*)\}/.exec(stripComments(source.slice(token.index,token.end)));
      if(match){register='marginnotevadjust';value=match[1];}
    }else if(Object.hasOwn(registers,name)){
      register=name;
      value=dimension.exec(tail.startsWith('=')?source.slice(skipTrivia(source,start+1)):tail)?.[0];
    }
    if(value!=null&&Object.hasOwn(registers,register)){
      const key=registers[register];
      state[key]=readTexLength(value,state[key],state.emPt);
      continue;
    }
    if(!/^(?:[a-z]*linenumber[a-z]*|reversemarginpar|normalmarginpar|marginnotevadjust)$/.test(name))continue;
    const arg=source[start]==='*'?skipTrivia(source,start+1):start;
    const end=source[arg]==='['||source[arg]==='{'?groupEnd(source,arg):arg;
    if(end<0)continue;
    const event=eventAt(token.value+stripComments(source.slice(start,end)),state.emPt);
    if(event)apply(state,event);
  }
  return state;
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
  return readSettings(preamble,state,{linenumbersep:'numbersep',linenumberwidth:'numberwidth'},
    lineNumberCommandAt,applyLineNumberEvent);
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
  if(value!=null&&(!['linenumbers','resetlinenumber','modulolinenumbers','firstlinenumber'].includes(name)||
      !/^[+-]?\d+$/.test(value.trim())||!Number.isSafeInteger(Number(value))))return null;
  if(name==='firstlinenumber'&&braced==null)return null;
  if(starred&&!['linenumbers','modulolinenumbers','switchlinenumbers','leftlinenumbers','rightlinenumbers'].includes(name))return null;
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
  return readSettings(preamble,state,{marginnotevadjust:'vadjust',marginparpush:'marginparpush'},
    marginNoteCommandAt,applyMarginNoteEvent);
}

export function marginNoteCommandAt(command, emPt = 10) {
  const text = String(command ?? '').trim();
  const match = MARGIN_COMMANDS.exec(text);
  if (!match) return null;
  if(match[2]!=null&&match[1]!=='marginnotevadjust')return null;
  if (match[1] === 'reversemarginpar') return {kind: 'reverse', reverse: true};
  if (match[1] === 'normalmarginpar') return {kind: 'reverse', reverse: false};
  if (match[1] === 'marginnotevadjust') {
    const value=readTexLength(match[2],null,emPt);
    return value==null?null:{kind:'vadjust',value};
  }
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
