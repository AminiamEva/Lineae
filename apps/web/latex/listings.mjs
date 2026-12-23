import {groupEnd, sourceStructure} from './source-structure.mjs';
import {BUILTIN_LISTING_DEFINITIONS, BUILTIN_LISTING_DEFAULTS} from './listings-builtins.mjs';
import {texColor, colorHex, colorContext} from './colors.mjs';
import {parseInline} from './inline.mjs';
import {supportedMathBody} from './math-environments.mjs';

const DEFAULT_FONT_SIZES = {
  tiny: 5, scriptsize: 7, footnotesize: 8, small: 9, normalsize: 10,
  large: 12, Large: 14.4, LARGE: 17.28, huge: 20.74, Huge: 24.88,
};
const DEFAULT_BASELINES = {
  tiny: 6, scriptsize: 8, footnotesize: 9.5, small: 11, normalsize: 12,
  large: 14.4, Large: 18, LARGE: 22, huge: 25, Huge: 30,
};
const SIZE_COMMANDS = new Set(['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize',
  'large', 'Large', 'LARGE', 'huge', 'Huge']);
const BUILTIN_LANGUAGES = new Map(Object.entries(BUILTIN_LISTING_DEFINITIONS)
  .map(([key, value]) => [key.toLowerCase(), value]));
const BUILTIN_DEFAULT_DIALECTS = new Map(Object.entries(BUILTIN_LISTING_DEFAULTS)
  .map(([key, value]) => [normalizeName(key), String(value)]));
const STEP4_KEYS = new Set([
  'tabsize', 'showspaces', 'showtabs', 'keepspaces', 'columns', 'gobble',
  'breaklines', 'breakatwhitespace', 'prebreak', 'postbreak',
  'numbers', 'stepnumber', 'firstnumber', 'numberstyle', 'numbersep',
  'xleftmargin', 'xrightmargin', 'linewidth', 'frame', 'framerule', 'backgroundcolor',
  'captionpos', 'escapechar', 'escapeinside', 'mathescape', 'texcl', 'literate',
]);
const STEP4_DEFAULTS = new Map([
  ['framesep', ['3pt']],
  ['rulesep', ['2pt']],
  ['showlines', ['false', 'f']],
  ['emptylines', ['maxdimen']],
  ['firstline', ['1']],
  ['lastline', ['9999999']],
  ['nolol', ['false', 'f']],
  ['numberfirstline', ['false', 'f']],
  ['numberblanklines', ['true', 't']],
  ['consecutivenumbers', ['true', 't']],
  ['numberbychapter', ['true', 't']],
  ['name', ['']],
  ['title', ['']],
  ['abovecaptionskip', ['smallskipamount']],
  ['belowcaptionskip', ['smallskipamount']],
]);
const DEFAULT_LISTING_LAYOUT = Object.freeze({
  tabsize: 8,
  showspaces: false,
  showtabs: false,
  keepspaces: false,
  columns: 'fixed',
  columnPosition: 'c',
  gobble: 0,
  breaklines: false,
  breakatwhitespace: false,
  prebreak: '',
  postbreak: '',
  prebreakNodes: null,
  postbreakNodes: null,
  numbers: 'none',
  stepnumber: 1,
  firstnumber: 'auto',
  numberstyle: '',
  numbersep: 10,
  xleftmargin: 0,
  xrightmargin: 0,
  linewidth: null,
  frame: 'none',
  framerule: 0.4,
  framesep: 3,
  rulesep: 2,
  backgroundcolor: null,
  captionpos: 't',
  escapechar: null,
  escapeinside: null,
  escape: null,
  mathescape: false,
  texcl: false,
  literate: null,
});
const COLUMN_MODES = new Set(['fixed', 'flexible', 'spaceflexible', 'fullflexible']);
const FRAME_NAMES = new Set(['none', 'leftline', 'topline', 'bottomline', 'lines', 'single', 'shadowbox']);
const TEX_LENGTH_UNITS = {pt: 1, bp: 72.27 / 72, in: 72.27, cm: 72.27 / 2.54,
  mm: 72.27 / 25.4, em: 1, ex: 0.431, pc: 12, dd: 1238 / 1157,
  cc: 12 * 1238 / 1157, sp: 1 / 65536};
const CJK_CHARACTER = /[\u2e80-\u9fff\uf900-\ufaff\uac00-\ud7af]/u;
const SUPPORTED_KEYS = new Set([
  'language', 'style', 'basicstyle', 'identifierstyle', 'keywordstyle', 'ndkeywordstyle',
  'commentstyle', 'stringstyle', 'texcsstyle', 'directivestyle', 'caption', 'label',
  'keywords', 'morekeywords', 'deletekeywords', 'ndkeywords', 'morendkeywords',
  'deletendkeywords', 'comment', 'morecomment', 'deletecomment', 'string', 'morestring',
  'deletestring', 'moretexcs', 'deletetexcs', 'texcs', 'moretexcs', 'moredirectives',
  'directives', 'deletedirectives', 'sensitive', 'alsoletter', 'alsodigit', 'alsoother',
  'defaultdialect', 'morestring', 'moredelim', 'showstringspaces', 'upquote',
]);
const STYLE_KEYS = new Set(['basicstyle', 'identifierstyle', 'keywordstyle', 'ndkeywordstyle',
  'commentstyle', 'stringstyle', 'texcsstyle', 'directivestyle']);

function preamblePackages(source) {
  const packages = [];
  const pattern = /\\usepackage\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/g;
  for (const match of source.matchAll(pattern)) {
    const options = (match[1] ?? '').split(',').map(value => value.trim()).filter(Boolean);
    for (const name of match[2].split(',').map(value => value.trim()).filter(Boolean))
      packages.push({name, options});
  }
  return packages;
}

export function parseLanguageText(text) {
  const split = splitOptional(text);
  if (!split || (!split.head && !split.rest)) return null;
  const name = braceUnwrap(split.rest);
  if (!name) return null;
  return {name, dialect: split.head == null || split.head === '' ? null : braceUnwrap(split.head)};
}

export function normalizeName(value) {
  return String(value ?? '').replace(/\s+/g, '').toLowerCase();
}
function normalizeKey(value) {
  return String(value ?? '').trim();
}
function skipTrivia(source, index) {
  const pattern = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  pattern.lastIndex = index;
  pattern.exec(source);
  return pattern.lastIndex;
}
function stripComments(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '\\') {
      if (i + 1 < text.length) {
        out += char + text[i + 1];
        i++;
      } else out += char;
      continue;
    }
    if (char === '%') {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
      if (text[i] === '\r' && text[i + 1] === '\n') i++;
      continue;
    }
    out += char;
  }
  return out;
}
function groupAt(source, index, open = '{', close = '}') {
  if (source[index] !== open) return null;
  const end = groupEnd(source, index);
  if (end < 0) return null;
  return {from: index, end, value: source.slice(index + 1, end - 1)};
}
function triviaGroup(source, index, open = '{', close = '}') {
  return groupAt(source, skipTrivia(source, index), open, close);
}
function braceUnwrap(text) {
  let value = stripComments(String(text ?? '')).trim();
  for (let guard = 0; guard < 8; guard++) {
    if (!value.startsWith('{')) break;
    const end = groupEnd(value, 0);
    if (end !== value.length) break;
    value = value.slice(1, -1).trim();
  }
  return value;
}
function splitOptional(text) {
  let value = stripComments(String(text ?? '')).trim();
  for (let guard = 0; guard < 8; guard++) {
    if (!value.startsWith('{')) break;
    const end = groupEnd(value, 0);
    if (end !== value.length) break;
    value = value.slice(1, -1).trim();
  }
  if (!value.startsWith('[')) return {head: null, rest: value};
  const end = groupEnd(value, 0);
  if (end < 0) return null;
  return {head: value.slice(1, end - 1).trim(), rest: value.slice(end).trim()};
}
function splitList(text) {
  const value = braceUnwrap(text);
  const parts = [];
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char === '\\') { i++; continue; }
    if (char === '%') { while (i < value.length && value[i] !== '\n' && value[i] !== '\r') i++; continue; }
    if (char === '{' || char === '[') {
      const end = groupEnd(value, i);
      if (end < 0) return null;
      i = end - 1;
      continue;
    }
    if (char === ',') {
      parts.push(value.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(value.slice(start));
  return parts.map(part => braceUnwrap(part).trim()).filter(Boolean);
}
function lowerWord(state) {
  return state.tokens.sensitive ? value => value : value => value.toUpperCase();
}
function booleanValue(text) {
  if (text == null) return true;
  const value = braceUnwrap(text).trim().toLowerCase();
  return !['false', 'f', '0', 'no', 'off'].includes(value);
}
function countValue(text) {
  const value = braceUnwrap(text).trim();
  return /^[+-]?\d+$/.test(value) ? Number.parseInt(value, 10) : null;
}
function listingBoolean(field) {
  if (field.valueRaw == null || !String(field.valueRaw).trim()) return true;
  const value = braceUnwrap(field.valueRaw).trim().toLowerCase();
  if (['true', 't'].includes(value)) return true;
  if (['false', 'f'].includes(value)) return false;
  return null;
}
function listingInteger(field) {
  if (field.valueRaw == null) return null;
  const value = braceUnwrap(field.valueRaw).trim();
  return /^[+-]?\d+$/.test(value) ? Number.parseInt(value, 10) : null;
}
function texLengthValue(raw, emPt = 10) {
  if (raw == null) return null;
  const text = braceUnwrap(raw).trim();
  if (!text) return null;
  if (/^[+-]?0+(?:\.0+)?$/.test(text)) return 0;
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(pt|bp|in|cm|mm|em|ex|pc|dd|cc|sp)$/i.exec(text);
  if (!match) return null;
  const factor = TEX_LENGTH_UNITS[match[2].toLowerCase()];
  if (factor == null) return null;
  const value = Number.parseFloat(match[1]) * factor;
  if (!Number.isFinite(value)) return null;
  const unit = match[2].toLowerCase();
  if (unit === 'em') return value * emPt;
  if (unit === 'ex') return value * emPt * 0.431;
  return value;
}
function unescapeListingDelimiter(raw) {
  let text = String(raw ?? '');
  if (text.startsWith('\\')) {
    const match = /^\\(?:([A-Za-z]+)|([\s\S]))$/.exec(text);
    if (!match || match[1]) return null;
    return match[2];
  }
  text = text.replace(/\\([#%{}$&_\\ ])/g, '$1');
  if (/\\[A-Za-z]/.test(text)) return null;
  return text;
}
function listingDelimiterArgument(raw) {
  const value = String(raw ?? '');
  if (value === '') return {ok: true, value: ''};
  if (value.startsWith('{')) {
    const group = groupAt(value, 0);
    if (!group || value.slice(group.end).trim()) return {ok: false};
    const unescaped = unescapeListingDelimiter(group.value);
    return unescaped == null ? {ok: false} : {ok: true, value: unescaped};
  }
  const unescaped = unescapeListingDelimiter(value.trim());
  return unescaped == null ? {ok: false} : {ok: true, value: unescaped};
}
function parseEscapeInside(text) {
  let value = stripComments(String(text ?? '')).trim();
  if (!value) return {ok: true, value: null};
  const read = () => {
    value = value.replace(/^\s+/, '');
    if (!value) return null;
    if (value[0] === '{') {
      const group = groupAt(value, 0);
      if (!group) return null;
      value = value.slice(group.end);
      return {raw: group.value};
    }
    const match = /^\\(?:[A-Za-z]+|[\s\S])/.exec(value) ?? /^[\s\S]/u.exec(value);
    if (!match) return null;
    value = value.slice(match[0].length);
    return {raw: match[0]};
  };
  const first = read();
  const second = read();
  if (!first || !second || value.trim()) return {ok: false};
  const open = unescapeListingDelimiter(first.raw);
  const close = unescapeListingDelimiter(second.raw);
  if (open == null || close == null) return {ok: false};
  if (!open || !close) return {ok: true, value: null};
  return {ok: true, value: {open, close}};
}
function parseListingColor(text, context) {
  const value = stripComments(String(text ?? '')).trim();
  if (!value) return {ok: true, value: null};
  const match = /^\\color\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}\s*$/.exec(value);
  if (!match || !context.colors) return {ok: false};
  const model = match[1] ?? null;
  const color = texColor(match[2].trim(), context.colors, model);
  const hex = colorHex(color);
  return hex ? {ok: true, value: hex} : {ok: false};
}
function safeListingInline(nodes) {
  if (!Array.isArray(nodes)) return false;
  return nodes.every(node => {
    if (typeof node === 'string') return true;
    if (!node || typeof node !== 'object') return false;
    if (node.math !== undefined) {
      if (!supportedMathBody(node.math)) return false;
      if (/\\(?:input|include|write|read|openin|openout|immediate|def|gdef|edef|xdef|let|catcode|csname|endcsname|newcommand|renewcommand|providecommand|newenvironment|renewenvironment|makeatletter|makeatother|special|directlua|shellescape|jobname)(?![A-Za-z])/.test(node.math))
        return false;
      return true;
    }
    if (node.textCommand) return true;
    if (node.dateCommand) return true;
    if (['ref', 'cite', 'label', 'index', 'footnote', 'marginNote', 'acronym',
      'glossary', 'lipsum', 'hardBreak', 'breakableWord'].some(key => Object.hasOwn(node, key))) return false;
    if (node.latexStyle || node.attribute || node.points) return safeListingInline(node.children);
    if (node.tag) {
      if (!['strong', 'em', 'u', 'strike', 'code', 'sup', 'sub', 'textsc', 'fbox', 'circled'].includes(node.tag))
        return false;
      return safeListingInline(node.children);
    }
    return false;
  });
}
function parseListingInline(raw, context, groups = true) {
  const value = String(raw ?? '');
  if (!value) return {ok: true, value: []};
  const nodes = parseInline(value, 0, {groups, colors: context.colors});
  if (!nodes || !safeListingInline(nodes)) return {ok: false};
  if (!nodes.length && value.trim()) return {ok: false};
  return {ok: true, value: nodes};
}
function parseLiterate(text, context) {
  let value = stripComments(String(text ?? '')).trim();
  if (!value) return {ok: true, value: null};
  let literalOnly = false;
  if (value.startsWith('*')) {literalOnly = true; value = value.slice(1).trim();}
  const items = [];
  let cursor = 0;
  const skip = () => { while (cursor < value.length && /\s/.test(value[cursor])) cursor++; };
  const readArgument = requireGroup => {
    skip();
    if (cursor >= value.length) return null;
    if (value[cursor] === '{') {
      const group = groupAt(value, cursor);
      if (!group) return null;
      cursor = group.end;
      return group.value;
    }
    if (requireGroup) return null;
    if (value[cursor] === '\\') {
      const match = /^\\(?:[A-Za-z]+|[\s\S])/.exec(value.slice(cursor));
      if (!match) return null;
      cursor += match[0].length;
      return match[0];
    }
    const char = Array.from(value.slice(cursor))[0];
    cursor += char.length;
    return char;
  };
  while (cursor < value.length) {
    skip();
    if (cursor >= value.length) break;
    const replace = readArgument(false);
    if (replace == null || !replace) return {ok: false};
    const replacement = readArgument(true);
    if (replacement == null) return {ok: false};
    const lengthRaw = readArgument(false);
    if (lengthRaw == null) return {ok: false};
    const lengthValue = braceUnwrap(lengthRaw).trim();
    if (!/^\d+$/.test(lengthValue)) return {ok: false};
    const length = Number.parseInt(lengthValue, 10);
    const parsed = parseListingInline(replacement, context, true);
    if (!parsed.ok) return {ok: false};
    if (replace.includes('\n') || replace.includes('\r') ||
        replacement.includes('\n') || replacement.includes('\r')) return {ok: false};
    items.push({replace, replacement, length, literalOnly,
      nodes: parsed.value, parsed: true});
    skip();
  }
  return items.length ? {ok: true, value: {literalOnly, items}} : {ok: true, value: null};
}
function parseListingColumns(text) {
  const trimmed = braceUnwrap(text).trim();
  const match = /^(?:\[([clr])\])?([A-Za-z]+)$/.exec(trimmed);
  if (!match) return null;
  const mode = match[2].toLowerCase();
  if (!COLUMN_MODES.has(mode)) return null;
  return {mode, position: (match[1] ?? 'c').toLowerCase()};
}
function parseCaptionPos(text) {
  const value = braceUnwrap(text).trim().toLowerCase();
  if (value === '') return {top: false, bottom: false};
  if (!/^[tb]+$/.test(value) || value.length > 2 || (value.length === 2 && value[0] === value[1]))
    return null;
  return {top: value.includes('t'), bottom: value.includes('b')};
}
function inlineNodesText(nodes, fallback = '') {
  if (!Array.isArray(nodes)) return fallback;
  return nodes.map(node => {
    if (typeof node === 'string') return node;
    if (node.math !== undefined) return node.math;
    if (node.textCommand) return ' ';
    if (node.dateCommand) return node.dateCommand.text;
    if (node.latexStyle || node.attribute || node.points) return inlineNodesText(node.children, fallback);
    if (node.tag) return inlineNodesText(node.children, fallback);
    return '';
  }).join('');
}
function frameParts(frame) {
  switch (frame) {
    case 'leftline': return {top: false, bottom: false, left: true, right: false, shadow: false};
    case 'topline': return {top: true, bottom: false, left: false, right: false, shadow: false};
    case 'bottomline': return {top: false, bottom: true, left: false, right: false, shadow: false};
    case 'lines': return {top: true, bottom: true, left: false, right: false, shadow: false};
    case 'single': return {top: true, bottom: true, left: true, right: true, shadow: false};
    case 'shadowbox': return {top: true, bottom: true, left: true, right: true, shadow: true};
    default: return {top: false, bottom: false, left: false, right: false, shadow: false};
  }
}

function findTopLevelEquals(raw) {
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (char === '\\') { i++; continue; }
    if (char === '%') { while (i < raw.length && raw[i] !== '\n' && raw[i] !== '\r') i++; continue; }
    if (char === '{' || char === '[') {
      const end = groupEnd(raw, i);
      if (end < 0) return -1;
      i = end - 1;
      continue;
    }
    if (char === '=') return i;
  }
  return -1;
}
export function parseListingField(raw, from = 0) {
  const leading = /^(?:[ \t\r\n]|%[^\r\n]*(?:\r\n|\r|\n|$))*/.exec(raw)?.[0].length ?? 0;
  const content = raw.slice(leading);
  if (!content || /^%.*$/s.test(content)) {
    return {raw, from, to: from + raw.length, key: '', keyRaw: raw, keyFrom: from, keyTo: from,
      hasValue: false, valueRaw: null, valueFrom: from + raw.length, valueTo: from + raw.length};
  }
  const eq = findTopLevelEquals(content);
  if (eq < 0) {
    const keyRaw = content;
    const trimmed = stripComments(keyRaw).trim();
    return {raw, from, to: from + raw.length, key: normalizeKey(trimmed), keyRaw,
      keyFrom: from + leading, keyTo: from + raw.length, hasValue: false,
      valueRaw: null, valueFrom: from + raw.length, valueTo: from + raw.length};
  }
  const keyRaw = content.slice(0, eq);
  const valueRaw = content.slice(eq + 1);
  const key = normalizeKey(stripComments(keyRaw));
  return {raw, from, to: from + raw.length, key, keyRaw, keyFrom: from + leading,
    keyTo: from + leading + eq, hasValue: true, valueRaw,
    valueFrom: from + leading + eq + 1, valueTo: from + raw.length};
}
export function parseListingOptionFields(source, from = 0, to = source.length) {
  const raw = source.slice(from, to);
  const fields = [];
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (char === '\\') { i++; continue; }
    if (char === '%') { while (i < raw.length && raw[i] !== '\n' && raw[i] !== '\r') i++; continue; }
    if (char === '{' || char === '[') {
      const end = groupEnd(raw, i);
      if (end < 0) return null;
      i = end - 1;
      continue;
    }
    if (char === '}' || char === ']') return null;
    if (char === ',') {
      fields.push(parseListingField(raw.slice(start, i), from + start));
      start = i + 1;
    }
  }
  fields.push(parseListingField(raw.slice(start), from + start));
  return fields;
}
function parseDelimiter(text, forbidden = null) {
  let value = String(text ?? '').trim();
  if (!value) return null;
  if (value.startsWith('{')) {
    const group = groupAt(value, 0);
    if (!group) return null;
    value = group.value;
  } else if (value.startsWith('\\')) {
    const match = /^\\(?:[A-Za-z]+|[\s\S])/.exec(value);
    if (!match) return null;
    const command = match[0];
    value = command.length === 2 ? command[1] : command;
  }
  value = value.replace(/\\([#%{}$&_])/g, '$1').replace(/\\ /g, ' ');
  if (!value || value === forbidden) return null;
  return value;
}
function parseDelimiterSpec(text, stringMode = false) {
  const split = splitOptional(text);
  if (!split) return null;
  const head = split.head ?? '';
  const typeMatch = /^([a-zA-Z]+)(?:\[([^\]]*)\])?$/.exec(head);
  if (!typeMatch) return null;
  const type = typeMatch[1];
  const option = typeMatch[2] ?? null;
  const rest = split.rest;
  const allowed = stringMode ? new Set(['d', 'b', 's', 'm', 'l']) : new Set(['l', 's', 'n', 'f']);
  if (!allowed.has(type)) return {type, unsupported: true};
  if (type === 'f') return {type, start: null, end: null, option, unsupported: true};
  if (type === 'l' && stringMode) {
    const start = parseDelimiter(rest);
    return start ? {type, start, end: null, option} : null;
  }
  if (type === 's' || type === 'n') {
    let first, second;
    if (rest.startsWith('{')) {
      const one = groupAt(rest, 0);
      if (!one) return null;
      first = parseDelimiter(one.value);
      const next = rest.slice(one.end).trim();
      const two = next.startsWith('{') ? groupAt(next, 0) : null;
      second = two ? parseDelimiter(two.value) : parseDelimiter(next);
    } else {
      const parts = rest.trim().split(/\s+/);
      first = parseDelimiter(parts[0]);
      second = parseDelimiter(parts[1] ?? parts[0]);
    }
    if (!first || !second) return null;
    return {type, start: first, end: second, option};
  }
  if (type === 'm') {
    const delim = parseDelimiter(rest);
    return delim ? {type, start: delim, end: delim, option, unsupported: true} : null;
  }
  const start = parseDelimiter(rest);
  if (!start) return null;
  return {type, start, end: type === 'd' || type === 'b' ? start : null, option};
}

function emptyTokens() {
  return {
    keywordClasses: new Map([[1, new Set()]]),
    comments: [],
    strings: [],
    texcsClasses: new Map([[1, new Set()]]),
    directiveClasses: new Map([[1, new Set()]]),
    directivePrefixes: [],
    sensitive: true,
    alsoletter: new Set(),
    alsodigit: new Set(),
    alsoother: new Set(),
  };
}
function initialListingState(context) {
  return {
    languageName: null,
    dialect: null,
    languageKey: null,
    style: {
      basicstyle: '',
      identifierstyle: '',
      keywordstyles: new Map([[1, '\\bfseries']]),
      keywordUppercase: new Set(),
      commentstyle: '\\itshape',
      stringstyle: '',
      texcsstyles: new Map(),
      texcsIncludeBackslash: new Set(),
      directivestyles: new Map(),
    },
    tokens: emptyTokens(),
    caption: null,
    shortCaption: null,
    label: null,
    showStringSpaces: true,
    upquote: Boolean(context.upquote),
    unsupported: new Map(),
    defaultDialects: context.defaultDialects,
    layout: {...DEFAULT_LISTING_LAYOUT},
  };
}
function cloneMapOfSets(map) {
  return new Map([...map].map(([key, set]) => [key, new Set(set)]));
}
function cloneState(state) {
  return {
    ...state,
    style: {
      ...state.style,
      keywordstyles: new Map(state.style.keywordstyles),
      keywordUppercase: new Set(state.style.keywordUppercase),
      texcsstyles: new Map(state.style.texcsstyles),
      texcsIncludeBackslash: new Set(state.style.texcsIncludeBackslash),
      directivestyles: new Map(state.style.directivestyles),
    },
    tokens: {
      keywordClasses: cloneMapOfSets(state.tokens.keywordClasses),
      comments: state.tokens.comments.map(item => ({...item})),
      strings: state.tokens.strings.map(item => ({...item})),
      texcsClasses: cloneMapOfSets(state.tokens.texcsClasses),
      directiveClasses: cloneMapOfSets(state.tokens.directiveClasses),
      directivePrefixes: [...state.tokens.directivePrefixes],
      sensitive: state.tokens.sensitive,
      alsoletter: new Set(state.tokens.alsoletter),
      alsodigit: new Set(state.tokens.alsodigit),
      alsoother: new Set(state.tokens.alsoother),
    },
    layout: {
      ...state.layout,
      escape: state.layout.escape ? {...state.layout.escape} : null,
      escapeinside: state.layout.escapeinside ? {...state.layout.escapeinside} : null,
      literate: state.layout.literate ? {
        ...state.layout.literate,
        items: state.layout.literate.items.map(item => ({...item, nodes: structuredClone(item.nodes)})),
      } : null,
    },
    unsupported: new Map(state.unsupported),
  };
}
function markUnsupported(state, key, field, reason = 'unsupported listing option') {
  state.unsupported.set(key, {key, value: field?.valueRaw ?? null, raw: field?.raw ?? null,
    from: field?.from ?? null, to: field?.to ?? null, reason});
}
function clearUnsupported(state, ...keys) {
  for (const key of keys) state.unsupported.delete(key);
}

function parseStyleCommands(raw, context) {
  const text = stripComments(String(raw ?? '')).trim();
  const commands = [];
  let i = 0;
  const stack = [];
  const unsupported = command => ({ok: false, commands: null, unsupported: command, raw});
  const readArgument = () => {
    const at = skipTrivia(text, i);
    const group = groupAt(text, at);
    if (!group) return null;
    i = group.end;
    return group.value;
  };
  const readOptional = () => {
    const at = skipTrivia(text, i);
    if (text[at] !== '[') return null;
    const group = groupAt(text, at, '[', ']');
    if (!group) return null;
    i = group.end;
    return group.value;
  };
  while (i < text.length) {
    const char = text[i];
    if (/\s/.test(char)) { i++; continue; }
    if (char === '{') { stack.push(commands.length); commands.push({kind: 'group'}); i++; continue; }
    if (char === '}') {
      if (!stack.length) return unsupported(char);
      const start = stack.pop();
      commands.push({kind: 'endgroup'});
      i++;
      continue;
    }
    if (char !== '\\') return unsupported(char);
    const match = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(text.slice(i));
    if (!match) return unsupported(char);
    i += match[0].length;
    const name = match[0].slice(1);
    if (name === 'ttfamily' || name === 'tt') commands.push({kind: 'family', value: 'mono'});
    else if (name === 'rmfamily' || name === 'rm') commands.push({kind: 'family', value: 'roman'});
    else if (name === 'sffamily' || name === 'sf') commands.push({kind: 'family', value: 'sans'});
    else if (name === 'bfseries' || name === 'bf') commands.push({kind: 'weight', value: 'bold'});
    else if (name === 'mdseries' || name === 'md') commands.push({kind: 'weight', value: 'normal'});
    else if (name === 'itshape' || name === 'it' || name === 'slshape' || name === 'sl') commands.push({kind: 'shape', value: 'italic'});
    else if (name === 'upshape' || name === 'up') commands.push({kind: 'shape', value: 'normal'});
    else if (name === 'scshape' || name === 'sc') commands.push({kind: 'variant', value: 'smallcaps'});
    else if (name === 'normalshape') commands.push({kind: 'shape', value: 'normal'}, {kind: 'variant', value: 'normal'});
    else if (name === 'normalfont') commands.push({kind: 'normalfont'});
    else if (SIZE_COMMANDS.has(name)) commands.push({kind: 'size', value: name});
    else if (name === 'linespread') {
      const arg = readArgument();
      const value = arg == null ? NaN : Number.parseFloat(arg.trim());
      if (!Number.isFinite(value) || value <= 0) return unsupported('linespread');
      commands.push({kind: 'linespread', value});
    } else if (name === 'fontsize') {
      const sizeArg = readArgument();
      const baselineArg = readArgument();
      const size = sizeArg == null ? NaN : Number.parseFloat(sizeArg.trim());
      const baseline = baselineArg == null ? NaN : Number.parseFloat(baselineArg.trim());
      if (!Number.isFinite(size) || !Number.isFinite(baseline) || size <= 0 || baseline <= 0)
        return unsupported('fontsize');
      commands.push({kind: 'fontsize', size, baseline});
    } else if (name === 'selectfont' || name === 'relax') commands.push({kind: 'selectfont'});
    else if (name === 'color' || name === 'textcolor') {
      const model = readOptional();
      const spec = readArgument();
      if (spec == null) return unsupported(name);
      const color = context.colors ? texColor(spec, context.colors, model) : null;
      const hex = colorHex(color);
      if (!hex) return unsupported(name);
      if (name === 'textcolor') {
        const body = readArgument();
        if (body == null) return unsupported(name);
        commands.push({kind: 'color', value: hex});
      } else commands.push({kind: 'color', value: hex});
    } else if (name === 'nobreakspace' || name === '-' || name === ',') {
      commands.push({kind: 'noop'});
    } else return unsupported(name);
  }
  if (stack.length) return unsupported('{');
  return {ok: true, commands, raw};
}
function defaultStyleState(context) {
  const sizes = context.fontSizes ?? DEFAULT_FONT_SIZES;
  const baselines = sizes.baselines ?? DEFAULT_BASELINES;
  const size = Number(sizes.normalsize ?? DEFAULT_FONT_SIZES.normalsize);
  return {
    family: 'roman',
    weight: 'normal',
    shape: 'normal',
    variant: 'normal',
    sizeName: 'normalsize',
    sizePt: size,
    baselinePt: Number(baselines.normalsize ?? DEFAULT_BASELINES.normalsize),
    spread: 1,
    color: '#000000',
    uppercase: false,
  };
}
function applyStyleCommands(base, commands, context) {
  const style = {...base};
  let pendingFont = null;
  let pendingSpread = null;
  const stack = [];
  const sizes = context.fontSizes ?? DEFAULT_FONT_SIZES;
  const baselines = sizes.baselines ?? DEFAULT_BASELINES;
  const applyPending = () => {
    if (pendingFont) {
      style.sizePt = pendingFont.size;
      style.baselinePt = pendingFont.baseline;
      style.sizeName = null;
      pendingFont = null;
    }
    if (pendingSpread != null) {
      style.spread = pendingSpread;
      pendingSpread = null;
    }
    if (style.sizePt != null) {
      const baseBaseline = style.sizeName && baselines[style.sizeName] != null
        ? Number(baselines[style.sizeName]) : style.sizePt * 1.2;
      style.baselinePt = baseBaseline * style.spread;
    }
  };
  for (const command of commands) {
    if (command.kind === 'group') {
      stack.push({style: {...style}, pendingFont: pendingFont ? {...pendingFont} : null, pendingSpread});
      continue;
    }
    if (command.kind === 'endgroup') {
      const saved = stack.pop();
      if (saved) {
        Object.assign(style, saved.style);
        pendingFont = saved.pendingFont;
        pendingSpread = saved.pendingSpread;
      }
      continue;
    }
    if (command.kind === 'family') style.family = command.value;
    else if (command.kind === 'weight') style.weight = command.value;
    else if (command.kind === 'shape') style.shape = command.value;
    else if (command.kind === 'variant') style.variant = command.value;
    else if (command.kind === 'normalfont') {
      style.family = 'roman';
      style.weight = 'normal';
      style.shape = 'normal';
      style.variant = 'normal';
    } else if (command.kind === 'size') {
      style.sizeName = command.value;
      style.sizePt = Number(sizes[command.value] ?? DEFAULT_FONT_SIZES[command.value] ?? style.sizePt);
      style.baselinePt = Number(baselines[command.value] ?? DEFAULT_BASELINES[command.value] ?? style.baselinePt);
    } else if (command.kind === 'fontsize') {
      pendingFont = {size: command.size, baseline: command.baseline};
    } else if (command.kind === 'linespread') {
      pendingSpread = command.value;
    } else if (command.kind === 'selectfont') {
      applyPending();
    } else if (command.kind === 'color') {
      style.color = command.value;
    }
  }
  applyPending();
  if (style.sizeName && baselines[style.sizeName] != null)
    style.baselinePt = Number(baselines[style.sizeName]) * style.spread;
  return style;
}
function styleCss(style) {
  const scale = 72 / 72.27;
  const family = style.family === 'mono'
    ? 'var(--tex-mono-font-family,"Latin Modern Mono",monospace)'
    : style.family === 'sans'
      ? 'var(--tex-sans-font-family,"Latin Modern Sans",sans-serif)'
      : 'var(--tex-font-family,"Latin Modern Roman",serif)';
  return {
    fontFamily: style.family,
    fontWeight: style.weight === 'bold' ? '700' : '400',
    fontStyle: style.shape === 'italic' || style.shape === 'slanted' ? 'italic' : 'normal',
    fontVariant: style.variant === 'smallcaps' ? 'small-caps' : 'normal',
    fontSize: `${(style.sizePt * scale).toFixed(4)}pt`,
    lineHeight: `${(style.baselinePt * scale).toFixed(4)}pt`,
    color: style.color,
    textTransform: style.uppercase ? 'uppercase' : 'none',
    cssFontFamily: family,
  };
}
function decoratedStyle(style) {
  return {
    family: style.family,
    weight: style.weight,
    shape: style.shape,
    variant: style.variant,
    sizeName: style.sizeName,
    sizePt: Number(style.sizePt.toFixed(4)),
    baselinePt: Number(style.baselinePt.toFixed(4)),
    lineSpread: style.spread,
    color: style.color,
    uppercase: style.uppercase,
    css: styleCss(style),
  };
}

function resolveStyleRaw(raw, base, context) {
  if (!raw || !raw.trim()) return {ok: true, style: {...base}};
  const parsed = parseStyleCommands(raw, context);
  if (!parsed.ok) return parsed;
  return {ok: true, style: applyStyleCommands(base, parsed.commands, context)};
}

function languageBuiltinDefinition(name, dialect) {
  const key = `${normalizeName(name)}$${normalizeName(dialect)}`;
  const found = BUILTIN_LANGUAGES.get(key);
  if (!found) return null;
  return {name: found.name, dialect: found.dialect, base: found.base,
    fields: found.fields.map(field => parseListingField(field, 0)), builtin: true};
}
function resolveLanguageDefinition(state, name, dialect, context) {
  const normalizedName = normalizeName(name);
  const requestedDialect = dialect == null ? null : String(dialect).trim();
  let resolvedDialect = requestedDialect;
  if (resolvedDialect == null || resolvedDialect === '') {
    const defaultDialect = state.defaultDialects.get(normalizedName);
    if (requestedDialect == null) resolvedDialect = defaultDialect ?? '';
  }
  const exactKey = `${normalizedName}$${normalizeName(resolvedDialect)}`;
  let definition = context.languages.get(exactKey);
  if (!definition && requestedDialect == null) {
    const fallback = context.languages.get(`${normalizedName}$`);
    if (fallback) definition = fallback;
  }
  if (!definition) definition = languageBuiltinDefinition(name, resolvedDialect);
  if (!definition && requestedDialect == null) {
    for (const [key, value] of context.languages) {
      if (key.startsWith(normalizedName + '$')) { definition = value; resolvedDialect = value.dialect; break; }
    }
  }
  if (!definition) return null;
  return {definition, dialect: definition.dialect ?? resolvedDialect, name: definition.name ?? name};
}
function languageChain(state, resolved, context, guard = new Set()) {
  const definition = resolved.definition;
  const key = `${normalizeName(definition.name)}$${normalizeName(resolved.dialect)}`;
  if (guard.has(key)) return null;
  guard.add(key);
  const chain = [];
  if (definition.base) {
    const baseName = definition.base.name ?? definition.base;
    const baseDialect = definition.base.dialect ?? '';
    const baseResolved = resolveLanguageDefinition(state, baseName, baseDialect, context);
    if (!baseResolved) return null;
    const baseChain = languageChain(state, baseResolved, context, guard);
    if (!baseChain) return null;
    chain.push(...baseChain);
  }
  chain.push(definition);
  return chain;
}
function resetTokensForLanguage(state) {
  state.tokens = emptyTokens();
}
function applyLanguage(state, name, dialect, context) {
  const resolved = resolveLanguageDefinition(state, name, dialect, context);
  if (!resolved) return false;
  const chain = languageChain(state, resolved, context);
  if (!chain) return false;
  resetTokensForLanguage(state);
  state.languageName = resolved.name;
  state.dialect = resolved.dialect;
  state.languageKey = `${normalizeName(resolved.name)}$${normalizeName(resolved.dialect)}`;
  for (const definition of chain) {
    for (const field of definition.fields ?? []) {
      if (!field || !field.key) continue;
      applyField(state, field, context, {fromLanguage: true, depth: 0});
    }
  }
  return true;
}
function keywordClassList(state, text, defaultClass = 1) {
  const split = splitOptional(text);
  if (!split) return null;
  const classNumber = split.head == null || split.head === '' ? defaultClass : countValue(split.head);
  if (classNumber == null || classNumber < 1) return null;
  const list = splitList(split.rest);
  if (!list) return null;
  return {classNumber, list};
}
function applyField(state, field, context, options = {}) {
  const key = field.key;
  if (!key) return;
  const depth = options.depth ?? 0;
  if (depth > 32) {
    markUnsupported(state, 'style', field, 'recursive listing style');
    return;
  }
  if (SUPPORTED_KEYS.has(key)) {
    if (key === 'language') {
      const split = splitOptional(field.valueRaw);
      if (!split || (!split.head && !split.rest)) {
        markUnsupported(state, 'language', field, 'invalid language');
        return;
      }
      let dialect = split.head == null || split.head === '' ? null : braceUnwrap(split.head);
      const name = braceUnwrap(split.rest);
      if (!name) {markUnsupported(state, 'language', field, 'invalid language'); return;}
      if (!applyLanguage(state, name, dialect, context)) {
        markUnsupported(state, 'language', field, 'unknown listing language');
        return;
      }
      clearUnsupported(state, 'language');
      return;
    }
    if (key === 'style') {
      const name = braceUnwrap(field.valueRaw);
      const style = context.styles.get(normalizeName(name));
      if (!style) {
        markUnsupported(state, 'style', field, 'undefined listing style');
        return;
      }
      for (const nested of style.fields ?? []) {
        if (!nested || !nested.key) continue;
        applyField(state, nested, context, {depth: depth + 1, fromLanguage: options.fromLanguage});
      }
      clearUnsupported(state, 'style');
      return;
    }
    if (STYLE_KEYS.has(key)) {
      applyStyleField(state, field, context);
      return;
    }
    if (key === 'caption') {
      const split = splitOptional(field.valueRaw);
      if (!split) {markUnsupported(state, 'caption', field, 'invalid caption'); return;}
      let shortCaption = null;
      if (split.head != null) shortCaption = braceUnwrap(split.head);
      let longText = split.rest;
      if (longText === '' && split.head != null) {
        const nested = splitOptional(split.rest);
        longText = nested ? nested.rest : '';
      }
      const caption = split.head != null && split.rest === ''
        ? (braceUnwrap(split.head) === '' ? '' : braceUnwrap(split.head))
        : braceUnwrap(longText);
      if (split.head != null && split.rest.startsWith('{')) {
        state.shortCaption = shortCaption;
        state.caption = braceUnwrap(split.rest);
      } else if (split.head != null && split.rest !== '') {
        state.shortCaption = shortCaption;
        state.caption = braceUnwrap(split.rest);
      } else if (split.head != null) {
        state.shortCaption = null;
        state.caption = caption;
      } else {
        state.shortCaption = null;
        state.caption = braceUnwrap(split.rest);
      }
      clearUnsupported(state, 'caption');
      return;
    }
    if (key === 'label') {
      state.label = braceUnwrap(field.valueRaw);
      clearUnsupported(state, 'label');
      return;
    }
    if (['keywords', 'morekeywords', 'deletekeywords', 'ndkeywords', 'morendkeywords', 'deletendkeywords'].includes(key)) {
      const defaultClass = key.startsWith('nd') || key.startsWith('morend') || key.startsWith('deletend') ? 2 : 1;
      const parsed = keywordClassList(state, field.valueRaw, defaultClass);
      if (!parsed) {markUnsupported(state, key, field, 'invalid keyword list'); return;}
      const {classNumber, list} = parsed;
      if (key === 'keywords' || key === 'ndkeywords') {
        state.tokens.keywordClasses.set(classNumber, new Set(list));
      } else if (key === 'morekeywords' || key === 'morendkeywords') {
        const set = state.tokens.keywordClasses.get(classNumber) ?? new Set();
        for (const word of list) set.add(word);
        state.tokens.keywordClasses.set(classNumber, set);
      } else {
        const set = state.tokens.keywordClasses.get(classNumber);
        if (set) {
          const wanted = new Set(list.map(lowerWord(state)));
          for (const word of [...set]) if (wanted.has(lowerWord(state)(word))) set.delete(word);
        }
      }
      return;
    }
    if (key === 'sensitive') {
      state.tokens.sensitive = booleanValue(field.valueRaw);
      return;
    }
    if (['comment', 'morecomment', 'deletecomment', 'string', 'morestring', 'deletestring'].includes(key)) {
      const stringMode = key.includes('string');
      const parsed = parseDelimiterSpec(field.valueRaw, stringMode);
      if (!parsed || parsed.unsupported) {
        markUnsupported(state, key, field, 'unsupported delimiter');
        return;
      }
      const target = stringMode ? state.tokens.strings : state.tokens.comments;
      const remove = key.startsWith('delete');
      const replace = key === 'comment' || key === 'string';
      const matches = entry => entry.type === parsed.type && entry.start === parsed.start &&
        (parsed.type === 's' || parsed.type === 'n' ? entry.end === parsed.end : true);
      const entry = {type: parsed.type, start: parsed.start, end: parsed.end, option: parsed.option ?? null};
      if (replace) target.length = 0;
      if (remove) {
        for (let index = target.length - 1; index >= 0; index--) if (matches(target[index])) target.splice(index, 1);
      } else {
        const existing = target.findIndex(matches);
        if (existing >= 0) target[existing] = entry;
        else target.push(entry);
      }
      return;
    }
    if (['texcs', 'moretexcs', 'deletetexcs', 'moretexcs'].includes(key)) {
      const parsed = keywordClassList(state, field.valueRaw, 1);
      if (!parsed) {markUnsupported(state, 'moretexcs', field, 'invalid texcs list'); return;}
      if (key === 'texcs') state.tokens.texcsClasses.set(parsed.classNumber, new Set(parsed.list));
      else if (key === 'moretexcs') {
        const set = state.tokens.texcsClasses.get(parsed.classNumber) ?? new Set();
        for (const word of parsed.list) set.add(word);
        state.tokens.texcsClasses.set(parsed.classNumber, set);
      } else {
        const set = state.tokens.texcsClasses.get(parsed.classNumber);
        if (set) {
          const wanted = new Set(parsed.list.map(lowerWord(state)));
          for (const word of [...set]) if (wanted.has(lowerWord(state)(word))) set.delete(word);
        }
      }
      return;
    }
    if (['directives', 'moredirectives', 'deletedirectives'].includes(key)) {
      const parsed = keywordClassList(state, field.valueRaw, 1);
      if (!parsed) {markUnsupported(state, 'moredirectives', field, 'invalid directive list'); return;}
      if (key === 'directives') state.tokens.directiveClasses.set(parsed.classNumber, new Set(parsed.list));
      else if (key === 'moredirectives') {
        const set = state.tokens.directiveClasses.get(parsed.classNumber) ?? new Set();
        for (const word of parsed.list) set.add(word);
        state.tokens.directiveClasses.set(parsed.classNumber, set);
      } else {
        const set = state.tokens.directiveClasses.get(parsed.classNumber);
        if (set) for (const word of parsed.list) set.delete(word);
      }
      return;
    }
    if (key === 'moredelim') {
      let value = stripComments(field.valueRaw).trim();
      if (value.startsWith('*')) value = value.slice(1).trim();
      const split = splitOptional(value);
      if (!split || normalizeName(split.head) !== 'directive') {
        markUnsupported(state, 'moredelim', field, 'unsupported delimiter mode');
        return;
      }
      const delimiter = parseDelimiter(split.rest);
      if (!delimiter) {markUnsupported(state, 'moredelim', field, 'invalid directive delimiter'); return;}
      if (!state.tokens.directivePrefixes.includes(delimiter)) state.tokens.directivePrefixes.push(delimiter);
      clearUnsupported(state, 'moredelim');
      return;
    }
    if (['alsoletter', 'alsodigit', 'alsoother'].includes(key)) {
      const text = braceUnwrap(field.valueRaw).replace(/\\([#%{}$&_])/g, '$1');
      const set = state.tokens[key];
      for (const char of text) if (!/\s/.test(char)) set.add(char);
      return;
    }
    if (key === 'defaultdialect') {
      const split = splitOptional(field.valueRaw);
      if (!split || !split.rest) {markUnsupported(state, 'defaultdialect', field, 'invalid default dialect'); return;}
      state.defaultDialects.set(normalizeName(braceUnwrap(split.rest)), braceUnwrap(split.head ?? ''));
      clearUnsupported(state, 'defaultdialect');
      return;
    }
    if (key === 'showstringspaces') {
      state.showStringSpaces = booleanValue(field.valueRaw);
      clearUnsupported(state, 'showstringspaces');
      return;
    }
    if (key === 'upquote') {
      state.upquote = booleanValue(field.valueRaw);
      clearUnsupported(state, 'upquote');
      return;
    }
  }
  if (STEP4_KEYS.has(key)) {
    applyStep4Field(state, field, context);
    return;
  }
  if (STEP4_DEFAULTS.has(key)) {
    const value = field.valueRaw == null ? '' : braceUnwrap(field.valueRaw).trim();
    const defaults = STEP4_DEFAULTS.get(key);
    const normalized = value.toLowerCase();
    if (defaults.some(item => item.toLowerCase() === normalized)) {
      clearUnsupported(state, key);
    } else {
      markUnsupported(state, key, field, 'listing option is not modelled in this step');
    }
    return;
  }
  markUnsupported(state, key, field, 'unknown listing option');
}
function applyStep4Field(state, field, context) {
  const key = field.key;
  const layout = state.layout;
  const fail = (reason = 'invalid listing option value') => markUnsupported(state, key, field, reason);
  if (key === 'tabsize') {
    const value = listingInteger(field);
    if (value == null || value <= 0) return fail('tabsize must be a positive integer');
    layout.tabsize = value; clearUnsupported(state, key); return;
  }
  if (['showspaces', 'showtabs', 'keepspaces', 'breaklines', 'breakatwhitespace',
    'mathescape', 'texcl'].includes(key)) {
    const value = listingBoolean(field);
    if (value == null) return fail(`${key} must be true or false`);
    layout[key] = value;
    clearUnsupported(state, key); return;
  }
  if (key === 'columns') {
    const parsed = parseListingColumns(field.valueRaw ?? '');
    if (!parsed) return fail('unknown listing column mode');
    layout.columns = parsed.mode;
    layout.columnPosition = parsed.position;
    clearUnsupported(state, key); return;
  }
  if (key === 'gobble') {
    const value = listingInteger(field);
    if (value == null || value < 0) return fail('gobble must be a non-negative integer');
    layout.gobble = value; clearUnsupported(state, key); return;
  }
  if (key === 'prebreak' || key === 'postbreak') {
    const raw = braceUnwrap(field.valueRaw ?? '');
    const parsed = parseListingInline(raw, context, true);
    if (!parsed.ok) return fail(`unsupported ${key} tokens`);
    layout[key] = raw;
    layout[key + 'Nodes'] = parsed.value;
    clearUnsupported(state, key); return;
  }
  if (key === 'numbers') {
    const value = braceUnwrap(field.valueRaw ?? '').trim().toLowerCase();
    if (!['none', 'left', 'right'].includes(value)) return fail('numbers must be none, left or right');
    layout.numbers = value; clearUnsupported(state, key); return;
  }
  if (key === 'stepnumber') {
    const value = listingInteger(field);
    if (value == null) return fail('stepnumber must be an integer');
    layout.stepnumber = value; clearUnsupported(state, key); return;
  }
  if (key === 'firstnumber') {
    const raw = braceUnwrap(field.valueRaw ?? '').trim();
    const lower = raw.toLowerCase();
    if (lower === 'auto') {layout.firstnumber = 'auto'; clearUnsupported(state, key); return;}
    if (lower === 'last') return fail('firstnumber=last needs cross-listing state');
    if (!/^[+-]?\d+$/.test(raw)) return fail('firstnumber must be auto, last or an integer');
    layout.firstnumber = Number.parseInt(raw, 10); clearUnsupported(state, key); return;
  }
  if (key === 'numberstyle') {
    const raw = braceUnwrap(field.valueRaw ?? '').trim();
    if (raw) {
      const parsed = parseStyleCommands(raw, context);
      if (!parsed.ok) return fail(`unsupported style command ${parsed.unsupported}`);
    }
    layout.numberstyle = raw; clearUnsupported(state, key); return;
  }
  if (['numbersep', 'xleftmargin', 'xrightmargin', 'linewidth', 'framerule'].includes(key)) {
    const value = texLengthValue(field.valueRaw, 10);
    if (value == null) return fail(`${key} must be a TeX dimension`);
    if ((key === 'framerule' || key === 'linewidth') && value < 0)
      return fail(`${key} must not be negative`);
    if (key === 'linewidth' && value <= 0) return fail('linewidth must be positive');
    layout[key] = value; clearUnsupported(state, key); return;
  }
  if (key === 'frame') {
    const value = braceUnwrap(field.valueRaw ?? '').trim().toLowerCase() || 'none';
    if (!FRAME_NAMES.has(value)) return fail('unsupported frame shape');
    layout.frame = value; clearUnsupported(state, key); return;
  }
  if (key === 'backgroundcolor') {
    const parsed = parseListingColor(field.valueRaw ?? '', context);
    if (!parsed.ok) return fail('backgroundcolor must be a resolvable \\color command');
    layout.backgroundcolor = parsed.value; clearUnsupported(state, key); return;
  }
  if (key === 'captionpos') {
    const parsed = parseCaptionPos(field.valueRaw ?? '');
    if (!parsed) return fail('captionpos must be a subset of tb');
    layout.captionpos = braceUnwrap(field.valueRaw ?? '').trim().toLowerCase();
    clearUnsupported(state, key); return;
  }
  if (key === 'escapechar') {
    const parsed = listingDelimiterArgument(stripComments(field.valueRaw ?? '').trim());
    if (!parsed.ok) return fail('escapechar must be a single character');
    if (!parsed.value) {
      layout.escapechar = null;
      layout.escape = null;
      clearUnsupported(state, key); return;
    }
    if (Array.from(parsed.value).length !== 1) return fail('escapechar must be a single character');
    layout.escapechar = parsed.value;
    layout.escape = {kind: 'escapechar', open: parsed.value, close: parsed.value};
    clearUnsupported(state, key); return;
  }
  if (key === 'escapeinside') {
    const parsed = parseEscapeInside(field.valueRaw ?? '');
    if (!parsed.ok) return fail('escapeinside must be two delimiters');
    layout.escapeinside = parsed.value;
    layout.escape = parsed.value
      ? {kind: 'escapeinside', open: parsed.value.open, close: parsed.value.close}
      : null;
    if (!parsed.value) layout.escapechar = null;
    clearUnsupported(state, key); return;
  }
  if (key === 'literate') {
    const parsed = parseLiterate(field.valueRaw ?? '', context);
    if (!parsed.ok) return fail('unsupported literate replacement');
    layout.literate = parsed.value;
    clearUnsupported(state, key); return;
  }
  markUnsupported(state, key, field, 'unknown listing option');
}
function applyStyleField(state, field, context) {
  const key = field.key;
  const rawValue = field.valueRaw ?? '';
  let value = braceUnwrap(rawValue);
  let classNumber = 1;
  let uppercase = false;
  let includeBackslash = false;
  if (key === 'texcsstyle' || key === 'directivestyle') {
    let text = stripComments(value).trim();
    if (text.startsWith('*')) {includeBackslash = true; text = text.slice(1).trim();}
    const split = splitOptional(text);
    if (!split) {markUnsupported(state, 'texcsstyle', field, 'invalid style'); return;}
    if (split.head != null) classNumber = countValue(split.head) ?? 1;
    value = braceUnwrap(split.rest);
  } else if (key === 'keywordstyle' || key === 'ndkeywordstyle') {
    if (key === 'ndkeywordstyle') {
      classNumber = 2;
      value = braceUnwrap(rawValue);
    } else {
      const split = splitOptional(rawValue);
      if (!split) {markUnsupported(state, 'keywordstyle', field, 'invalid style'); return;}
      if (split.head != null && split.head !== '') {
        const parsedClass = countValue(split.head);
        if (parsedClass == null || parsedClass < 1) {
          markUnsupported(state, 'keywordstyle', field, 'invalid keyword class');
          return;
        }
        classNumber = parsedClass;
      }
      value = braceUnwrap(split.rest);
    }
    const text = stripComments(value);
    if (text.trim().startsWith('*')) {
      uppercase = true;
      value = braceUnwrap(text.trim().slice(1));
    }
  }
  const parsed = parseStyleCommands(value, context);
  const canonical = key === 'ndkeywordstyle' || (key === 'keywordstyle' && classNumber !== 1)
    ? `keywordstyle[${classNumber}]` : key;
  if (!parsed.ok) {
    markUnsupported(state, canonical, field,
      `unsupported style command ${parsed.unsupported}`);
    return;
  }
  if (key === 'basicstyle') {state.style.basicstyle = value; clearUnsupported(state, key);}
  else if (key === 'identifierstyle') {state.style.identifierstyle = value; clearUnsupported(state, key);}
  else if (key === 'commentstyle') {state.style.commentstyle = value; clearUnsupported(state, key);}
  else if (key === 'stringstyle') {state.style.stringstyle = value; clearUnsupported(state, key);}
  else if (key === 'keywordstyle' || key === 'ndkeywordstyle') {
    state.style.keywordstyles.set(classNumber, value);
    if (uppercase) state.style.keywordUppercase.add(classNumber);
    else state.style.keywordUppercase.delete(classNumber);
    clearUnsupported(state, 'keywordstyle', `keywordstyle[${classNumber}]`,
      key === 'ndkeywordstyle' ? 'ndkeywordstyle' : 'keywordstyle');
  } else if (key === 'texcsstyle') {
    state.style.texcsstyles.set(classNumber, value);
    if (includeBackslash) state.style.texcsIncludeBackslash.add(classNumber);
    else state.style.texcsIncludeBackslash.delete(classNumber);
    clearUnsupported(state, 'texcsstyle', `texcsstyle[${classNumber}]`);
  } else if (key === 'directivestyle') {
    state.style.directivestyles.set(classNumber, value);
    clearUnsupported(state, 'directivestyle', `directivestyle[${classNumber}]`);
  }
}
function storeStyleDeclaration(context, name, fields, raw, from, to) {
  const style = {name, normalizedName: normalizeName(name), fields, raw, from, to};
  context.styles.set(style.normalizedName, style);
  return style;
}
function storeLanguageDeclaration(context, definition) {
  const key = `${normalizeName(definition.name)}$${normalizeName(definition.dialect)}`;
  context.languages.set(key, definition);
  return definition;
}
function skipDefinition(source, index, name) {
  let cursor = skipTrivia(source, index);
  if (name === '\\let' || name === '\\newif') {
    const target = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(source.slice(cursor));
    if (!target) return cursor;
    cursor = skipTrivia(source, cursor + target[0].length);
    if (name === '\\let') {
      if (source[cursor] === '=') cursor = skipTrivia(source, cursor + 1);
      const replacement = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(source.slice(cursor));
      if (replacement) cursor += replacement[0].length;
    }
    return cursor;
  }
  const target = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(source.slice(cursor));
  if (!target) return cursor;
  cursor = skipTrivia(source, cursor + target[0].length);
  const body = groupAt(source, cursor);
  return body ? body.end : cursor;
}

export function listingsConfiguration(preamble = '', options = {}) {
  const originalSource = String(preamble ?? '');
  const listingPreamble = String(options.listingPreamble ?? '');
  const source = listingPreamble ? listingPreamble + '\n' + originalSource : originalSource;
  const packages = preamblePackages(originalSource);
  const context = {
    styles: new Map(),
    languages: new Map(),
    defaultDialects: new Map(BUILTIN_DEFAULT_DIALECTS),
    colors: options.colors ?? colorContext(originalSource, packages),
    fontSizes: options.fontSizes ?? DEFAULT_FONT_SIZES,
    upquote: options.upquote != null ? Boolean(options.upquote) :
      Boolean(packages.some(entry => entry.name === 'upquote')),
    packages,
    cjkSupport: packages.some(entry => ['ctex', 'xeCJK', 'CJKutf8', 'luatexja'].includes(entry.name)) ||
      /\\documentclass(?:\[[^\]]*\])?\{ctex[a-z]*\}/i.test(originalSource),
    preamble: originalSource,
  };
  const root = initialListingState(context);
  const stack = [];
  let state = root;
  let conditionalDepth = 0;
  let conditionalConfig = false;
  let skipUntil = -1;
  const declarations = [];
  const conditionalNames = new Set(['\\ifthenelse', '\\ifboolexpr', '\\ifdef', '\\ifcsdef',
    '\\ifundef', '\\ifcsundef', '\\ifcsdefempty', '\\ifstrequal', '\\ifblank', '\\ifstrempty',
    '\\ifbool', '\\iftoggle', '\\ifnumcomp', '\\ifdimcomp']);
  const configNames = new Set(['\\lstset', '\\lstdefinestyle', '\\lst@definestyle',
    '\\lstdefinelanguage', '\\lst@definelanguage']);
  for (const token of sourceStructure(source)) {
    if (token.index < skipUntil) continue;
    if (token.kind === 'invalid') break;
    if (token.kind === 'begin' && token.value === '\\begin{document}' && conditionalDepth === 0) break;
    if (token.kind === 'group') {
      if (token.value === '{') {
        stack.push(state);
        state = cloneState(state);
      } else if (token.value === '}') {
        if (stack.length) state = stack.pop();
      }
      continue;
    }
    if (token.kind === 'definition') {
      skipUntil = token.end;
      continue;
    }
    if (token.kind !== 'command') continue;
    const name = token.value;
    if (name === '\\begingroup' || name === '\\bgroup') {
      stack.push(state);
      state = cloneState(state);
      continue;
    }
    if (name === '\\endgroup' || name === '\\egroup') {
      if (stack.length) state = stack.pop();
      continue;
    }
    if (/^\\if/.test(name) && !conditionalNames.has(name)) {
      conditionalDepth++;
      continue;
    }
    if (name === '\\else') continue;
    if (name === '\\fi') {conditionalDepth = Math.max(0, conditionalDepth - 1); continue;}
    if (/^\\(?:def|gdef|edef|xdef|let|newif)$/.test(name)) {
      skipUntil = skipDefinition(source, token.end, name);
      continue;
    }
    if (!configNames.has(name)) continue;
    if (conditionalDepth > 0) conditionalConfig = true;
    if (name === '\\lstset' || name === '\\lst@lstset') {
      const argument = triviaGroup(source, token.end);
      if (!argument) {declarations.push({kind: 'lstset', command: name, from: token.index, to: token.end, fields: []}); continue;}
      const fields = parseListingOptionFields(source, argument.from + 1, argument.end - 1) ?? [];
      declarations.push({kind: 'lstset', command: name, from: token.index, to: argument.end,
        fields, raw: source.slice(token.index, argument.end), scopeDepth: stack.length,
        conditional: conditionalDepth > 0});
      for (const field of fields) if (field.key) applyField(state, field, context, {depth: 0});
      skipUntil = argument.end;
      continue;
    }
    if (name === '\\lstdefinestyle' || name === '\\lst@definestyle') {
      let cursor = skipTrivia(source, token.end);
      let dialect = null;
      if (source[cursor] === '[') {
        const optional = groupAt(source, cursor, '[', ']');
        if (optional) {dialect = optional.value.trim(); cursor = skipTrivia(source, optional.end);}
      }
      const styleName = groupAt(source, cursor);
      if (!styleName) {declarations.push({kind: 'lstdefinestyle', command: name, from: token.index, to: cursor, fields: []}); continue;}
      const keys = triviaGroup(source, styleName.end);
      if (!keys) {declarations.push({kind: 'lstdefinestyle', command: name, from: token.index, to: styleName.end, fields: []}); continue;}
      const fields = parseListingOptionFields(source, keys.from + 1, keys.end - 1) ?? [];
      const styleNameText = braceUnwrap(styleName.value);
      if (dialect) context.defaultDialects.set(normalizeName(styleNameText) + '#dialect', dialect);
      const stored = storeStyleDeclaration(context, styleNameText, fields,
        source.slice(token.index, keys.end), token.index, keys.end);
      declarations.push({kind: 'lstdefinestyle', command: name, from: token.index, to: keys.end,
        name: stored.name, fields, raw: stored.raw, scopeDepth: stack.length,
        conditional: conditionalDepth > 0});
      skipUntil = keys.end;
      continue;
    }
    if (name === '\\lstdefinelanguage' || name === '\\lst@definelanguage') {
      let cursor = skipTrivia(source, token.end);
      let dialect = '';
      if (source[cursor] === '[') {
        const optional = groupAt(source, cursor, '[', ']');
        if (!optional) continue;
        dialect = optional.value.trim();
        cursor = skipTrivia(source, optional.end);
      }
      const nameGroup = groupAt(source, cursor);
      if (!nameGroup) continue;
      cursor = skipTrivia(source, nameGroup.end);
      let base = null;
      if (source[cursor] === '[') {
        const baseDialect = groupAt(source, cursor, '[', ']');
        if (!baseDialect) continue;
        cursor = skipTrivia(source, baseDialect.end);
        const baseName = groupAt(source, cursor);
        if (!baseName) continue;
        base = {name: braceUnwrap(baseName.value), dialect: baseDialect.value.trim()};
        cursor = skipTrivia(source, baseName.end);
      }
      const fieldsGroup = groupAt(source, cursor);
      if (!fieldsGroup) continue;
      const fields = parseListingOptionFields(source, fieldsGroup.from + 1, fieldsGroup.end - 1) ?? [];
      const languageName = braceUnwrap(nameGroup.value);
      const definition = {
        name: languageName, dialect, base, fields,
        raw: source.slice(token.index, fieldsGroup.end), from: token.index, to: fieldsGroup.end,
      };
      storeLanguageDeclaration(context, definition);
      declarations.push({kind: 'lstdefinelanguage', command: name, from: token.index,
        to: fieldsGroup.end, name: languageName, dialect, base, fields, raw: definition.raw,
        scopeDepth: stack.length, conditional: conditionalDepth > 0});
      skipUntil = fieldsGroup.end;
      continue;
    }
  }
  if (conditionalConfig) {
    root.unsupported.set('__conditional__', {key: '__conditional__', value: null, raw: null,
      reason: 'listing configuration appears inside a conditional'});
  }
  return {
    source: originalSource,
    state: root,
    styles: context.styles,
    languages: context.languages,
    defaultDialects: context.defaultDialects,
    declarations,
    unsupported: [...root.unsupported.values()],
    context,
  };
}

function buildListingEscapes(body, layout, tokens, context) {
  const escapes = [];
  const fail = reason => ({ok: false, reason, escapes});
  if (layout.literate && (layout.escape || layout.mathescape || layout.texcl))
    return fail('literate combined with TeX escapes is not modelled');
  const protectedRanges = [];
  if (layout.escape) {
    const {open, close, kind} = layout.escape;
    let cursor = 0;
    while (cursor < body.length) {
      const start = body.indexOf(open, cursor);
      if (start < 0) break;
      const innerStart = start + open.length;
      const end = body.indexOf(close, innerStart);
      if (end < 0) return fail('unclosed TeX escape');
      const inner = body.slice(innerStart, end);
      if (inner.includes('\n') || inner.includes('\r')) return fail('multiline TeX escape');
      const parsed = parseListingInline(inner, context, true);
      if (!parsed.ok) return fail('unsupported TeX escape content');
      const escape = {
        kind, from: start, to: end + close.length, innerFrom: innerStart, innerTo: end,
        raw: inner, latex: inner, delimiters: [open, close], nodes: parsed.value,
        lineOnly: false,
      };
      escapes.push(escape);
      protectedRanges.push({from: start, to: escape.to, escape});
      cursor = escape.to;
    }
  }
  if (layout.texcl) {
    for (const token of tokens) {
      if (token.type !== 'comment' || token.commentType !== 'l') continue;
      const delimiter = token.delimiter ?? '';
      const innerFrom = token.from + delimiter.length;
      if (innerFrom >= token.to) continue;
      if (protectedRanges.some(range => range.from < token.to && range.to > innerFrom))
        return fail('overlapping comment and escape ranges');
      const inner = body.slice(innerFrom, token.to);
      const parsed = parseListingInline(inner, context, true);
      if (!parsed.ok) return fail('unsupported TeX comment escape');
      const escape = {
        kind: 'texcl', from: innerFrom, to: token.to, innerFrom, innerTo: token.to,
        raw: inner, latex: inner, delimiters: [delimiter, ''], nodes: parsed.value,
        styleSlot: 'comment', lineOnly: true,
      };
      escapes.push(escape);
      protectedRanges.push({from: innerFrom, to: token.to, escape});
    }
  }
  protectedRanges.sort((left, right) => left.from - right.from);
  if (layout.mathescape) {
    const existingProtected = protectedRanges.slice();
    let cursor = 0;
    for (const range of existingProtected) {
      const gapEnd = range.from;
      if (!scanMathEscape(cursor, gapEnd)) return fail('unsupported mathescape');
      cursor = range.to;
    }
    if (!scanMathEscape(cursor, body.length)) return fail('unsupported mathescape');
  }
  function scanMathEscape(from, to) {
    let cursor = from;
    while (cursor < to) {
      const start = body.indexOf('$', cursor);
      if (start < 0 || start >= to) return true;
      const end = body.indexOf('$', start + 1);
      if (end < 0 || end >= to) return false;
      const inner = body.slice(start + 1, end);
      if (inner.includes('\n') || inner.includes('\r')) return false;
      if (!supportedMathBody(inner)) return false;
      const parsed = parseInline('$' + inner + '$', 0, {groups: true, colors: context.colors});
      if (!parsed || !safeListingInline(parsed)) return false;
      escapes.push({
        kind: 'mathescape', from: start, to: end + 1, innerFrom: start + 1, innerTo: end,
        raw: inner, latex: inner, delimiters: ['$', '$'], nodes: parsed, lineOnly: false,
      });
      protectedRanges.push({from: start, to: end + 1});
      cursor = end + 1;
    }
    return true;
  }
  escapes.sort((left, right) => left.from - right.from);
  protectedRanges.sort((left, right) => left.from - right.from);
  return {ok: true, escapes, protectedRanges};
}

function buildListingDisplay(body, lines, tokens, state, escapeResult, context) {
  const layout = state.layout;
  const escapes = escapeResult?.ok ? escapeResult.escapes : [];
  const escapeRanges = escapes.map(escape => ({from: escape.from, to: escape.to, escape}));
  const literateItems = layout.literate?.items ?? [];
  const keepSpaces = layout.keepspaces || layout.showspaces;
  let tokenCursor = 0;
  const tokenAt = offset => {
    while (tokenCursor < tokens.length && tokens[tokenCursor].to <= offset) tokenCursor++;
    let index = tokenCursor;
    while (index < tokens.length && tokens[index].from <= offset) {
      if (tokens[index].from <= offset && offset < tokens[index].to) return tokens[index];
      index++;
    }
    return null;
  };
  const tokenAtSlow = offset => tokens.find(token => token.from <= offset && offset < token.to) ?? null;
  const displayLines = [];
  const allHidden = [];
  let lineNumber = layout.firstnumber === 'auto' ? 1 : layout.firstnumber;
  const step = layout.stepnumber;
  for (const sourceLine of lines) {
    tokenCursor = 0;
    const segments = [];
    const hidden = [];
    let cursor = sourceLine.from;
    let column = 0;
    let gobble = layout.gobble;
    let previousCollapsibleSpace = false;
    const addHidden = (from, to) => {
      if (to > from) {
        hidden.push({from, to});
        allHidden.push({from, to});
      }
    };
    const escapeAt = offset => escapeRanges.find(range => range.from <= offset && offset < range.to) ?? null;
    const pushSegment = (kind, from, to, text, extra = {}) => {
      if (to < from) return;
      segments.push({kind, from, to, text, column, ...extra});
    };
    while (cursor < sourceLine.to) {
      const code = body.codePointAt(cursor);
      const unit = String.fromCodePoint(code);
      const length = unit.length;
      const absoluteEnd = cursor + length;
      if (gobble > 0) {
        if (unit === '\t') {
          if (gobble >= layout.tabsize) {
            gobble -= layout.tabsize;
            addHidden(cursor, absoluteEnd);
          } else {
            const leftover = layout.tabsize - gobble;
            gobble = 0;
            const kind = layout.showtabs ? 'tab-visible' : layout.showspaces ? 'tab-visible-spaces'
              : keepSpaces ? 'tab-spaces' : 'tab';
            pushSegment(kind, cursor, absoluteEnd,
              kind === 'tab-visible-spaces' ? '\u2423'.repeat(leftover)
                : kind === 'tab-spaces' ? ' '.repeat(leftover) : ' ',
              {cells: leftover, sourceHidden: true, synthetic: true});
            column += leftover;
          }
        } else {
          gobble--;
          addHidden(cursor, absoluteEnd);
        }
        cursor = absoluteEnd;
        continue;
      }
      const escapeRange = escapeAt(cursor);
      if (escapeRange) {
        const escape = escapeRange.escape;
        const displayText = escape.kind === 'mathescape'
          ? ` ${inlineNodesText(escape.nodes)} ` : inlineNodesText(escape.nodes);
        pushSegment('escape', escape.from, escape.to, displayText, {
          cells: Math.max(1, Array.from(displayText).length),
          natural: true, escape, sourceHidden: true, styleSlot: escape.styleSlot ?? null,
        });
        if (escape.kind !== 'texcl') {
          // Escape delimiters are consumed by listings; hide them in the source.
          addHidden(escape.from, escape.innerFrom);
          if (escape.to > escape.innerTo) addHidden(escape.innerTo, escape.to);
        }
        cursor = escape.to;
        continue;
      }
      let literateMatch = null;
      if (literateItems.length) {
        const coveringToken = tokenAtSlow(cursor);
        for (const item of literateItems) {
          if (!body.startsWith(item.replace, cursor)) continue;
          if (cursor + item.replace.length > sourceLine.to) continue;
          const end = cursor + item.replace.length;
          if (escapeRanges.some(range => range.from < end && range.to > cursor)) continue;
          if (item.literalOnly && coveringToken &&
              ['string', 'comment'].includes(coveringToken.type)) continue;
          literateMatch = item;
          break;
        }
      }
      if (literateMatch) {
        const end = cursor + literateMatch.replace.length;
        const displayText = inlineNodesText(literateMatch.nodes);
        pushSegment('literate', cursor, end, displayText, {
          cells: literateMatch.length, natural: false, literate: literateMatch,
          sourceHidden: true,
        });
        addHidden(cursor, end);
        column += literateMatch.length;
        previousCollapsibleSpace = false;
        cursor = end;
        continue;
      }
      const token = tokenAt(cursor);
      const tokenStyle = token?.styleSlot ?? null;
      const tokenType = token?.type ?? null;
      if (unit === '\t') {
        const cells = layout.tabsize - (column % layout.tabsize);
        const kind = layout.showtabs ? 'tab-visible' : layout.showspaces ? 'tab-visible-spaces'
          : keepSpaces ? 'tab-spaces' : 'tab';
        const text = kind === 'tab-visible-spaces' ? '\u2423'.repeat(cells)
          : kind === 'tab-spaces' ? ' '.repeat(cells) : ' ';
        pushSegment(kind, cursor, absoluteEnd, text, {
          cells, sourceHidden: true, styleSlot: tokenStyle,
          breakAfter: layout.breaklines && (!layout.breakatwhitespace || true),
        });
        column += cells;
        previousCollapsibleSpace = !keepSpaces && layout.columns !== 'fixed';
        cursor = absoluteEnd;
        continue;
      }
      if (unit === ' ') {
        const collapse = !keepSpaces && layout.columns !== 'fixed' &&
          (previousCollapsibleSpace || column === 0);
        if (collapse) {
          addHidden(cursor, absoluteEnd);
          cursor = absoluteEnd;
          continue;
        }
        const visible = layout.showspaces;
        pushSegment(visible ? 'visible-space' : 'space', cursor, absoluteEnd,
          visible ? '\u2423' : ' ', {
            cells: 1, sourceHidden: visible, styleSlot: tokenStyle,
            glyph: visible ? '\u2423' : null,
            breakAfter: layout.breaklines && (!layout.breakatwhitespace || true),
          });
        column += 1;
        previousCollapsibleSpace = !keepSpaces && layout.columns !== 'fixed';
        cursor = absoluteEnd;
        continue;
      }
      const isTokenEnd = token ? absoluteEnd >= token.to : true;
      const breakAfter = layout.breaklines && isTokenEnd &&
        (!layout.breakatwhitespace || tokenType === 'whitespace' || unit === ' ' || unit === '\t');
      pushSegment('text', cursor, absoluteEnd, unit, {
        cells: 1, styleSlot: tokenStyle, tokenType,
        breakAfter: layout.breaklines && isTokenEnd && !layout.breakatwhitespace,
        whitespaceBreakAfter: layout.breaklines && layout.breakatwhitespace &&
          (tokenType === 'whitespace' || unit === ' ' || unit === '\t'),
      });
      column += 1;
      previousCollapsibleSpace = false;
      cursor = absoluteEnd;
    }
    const text = segments.map(segment => segment.text).join('');
    let visibleNumber = null;
    if (layout.numbers !== 'none' && step !== 0) {
      const divisor = Math.abs(step);
      if (lineNumber % divisor === 0) visibleNumber = lineNumber;
    }
    const display = {
      line: sourceLine.line, from: sourceLine.from, to: sourceLine.to,
      segments, text, cells: column, hidden,
      empty: text.trim() === '',
      lineNumber, visibleNumber,
    };
    displayLines.push(display);
    lineNumber += step < 0 ? -1 : 1;
  }
  while (displayLines.length > 1 && displayLines.at(-1).empty) {
    const removed = displayLines.pop();
    allHidden.push(...removed.hidden);
  }
  return {lines: displayLines, hidden: allHidden, escapes};
}

export function resolveListingProfile(listing, options = {}) {
  const source = listing.source ?? '';
  const preamble = options.preamble ?? options.environmentDefinitions?.preamble ?? '';
  const listingPreamble = options.listingPreamble ??
    options.environmentDefinitions?.listingPreamble ?? '';
  const config = options.configuration ?? listingsConfiguration(preamble, {
    colors: options.colors ?? null,
    fontSizes: options.fontSizes,
    upquote: options.upquote,
    listingPreamble,
  });
  const context = {
    ...config.context,
    colors: options.colors ?? config.context.colors ?? null,
    fontSizes: options.fontSizes ?? config.context.fontSizes,
    upquote: options.upquote ?? config.context.upquote,
  };
  config.context = context;
  const state = cloneState(config.state);
  const wrapperFields = listing.wrapperFields ?? [];
  for (const raw of wrapperFields) {
    const field = typeof raw === 'string' ? parseListingField(raw, 0) : raw;
    if (!field?.key) continue;
    applyField(state, field, context, {depth: 0});
  }
  const envFields = listing.fields ? (listing.optionFields ?? []) : [];
  for (const field of envFields) {
    if (!field.key) continue;
    applyField(state, field, context, {depth: 0});
  }
  const unsupported = [...state.unsupported.values()];
  const listingPackage = options.environmentDefinitions?.packageConfiguration?.packages
    ?.find(entry => entry.name === 'listings');
  for (const option of listingPackage?.loads?.[0]?.options ?? []) {
    const key = String(option.key ?? option.semantic ?? option.raw ?? '').toLowerCase();
    if (key === 'savemem') continue;
    unsupported.push({key: 'package-option', value: option.raw ?? option.semantic ?? null,
      reason: 'listings package option is not modelled in this step'});
  }
  const baseStyle = defaultStyleState(context);
  const basicResolved = resolveStyleRaw(state.style.basicstyle, baseStyle, context);
  if (!basicResolved.ok) unsupported.push({key: 'basicstyle', value: state.style.basicstyle,
    reason: `unsupported style command ${basicResolved.unsupported}`});
  const basic = basicResolved.ok ? basicResolved.style : baseStyle;
  const tokenStyles = new Map();
  const styleFor = (key, raw, optionsForStyle = {}) => {
    const resolved = resolveStyleRaw(raw, basic, context);
    if (!resolved.ok) {
      unsupported.push({key, value: raw, reason: `unsupported style command ${resolved.unsupported}`});
      const fallback = {...basic};
      tokenStyles.set(key, decoratedStyle(fallback));
      return fallback;
    }
    const style = optionsForStyle.uppercase ? {...resolved.style, uppercase: true} : resolved.style;
    tokenStyles.set(key, decoratedStyle(style));
    return style;
  };
  const identifierStyle = styleFor('identifier', state.style.identifierstyle);
  const commentStyle = styleFor('comment', state.style.commentstyle);
  const stringStyle = styleFor('string', state.style.stringstyle);
  const keywordClasses = new Set([...state.tokens.keywordClasses.keys(), ...state.style.keywordstyles.keys()]);
  const keywordStyles = new Map();
  for (const cls of keywordClasses) {
    const raw = state.style.keywordstyles.get(cls) ?? state.style.keywordstyles.get(1) ?? '\\bfseries';
    const uppercase = state.style.keywordUppercase.has(cls) ||
      (cls !== 1 && state.style.keywordUppercase.has(1) && !state.style.keywordstyles.has(cls));
    const style = styleFor(cls === 1 ? 'keyword' : `keyword${cls}`, raw, {uppercase});
    keywordStyles.set(cls, style);
  }
  const texcsClasses = new Set([...state.tokens.texcsClasses.keys(), ...state.style.texcsstyles.keys()]);
  for (const cls of texcsClasses) {
    const raw = state.style.texcsstyles.get(cls) ??
      state.style.keywordstyles.get(1) ?? '\\bfseries';
    const includeBackslash = state.style.texcsIncludeBackslash.has(cls);
    const style = styleFor(cls === 1 ? 'texcs' : `texcs${cls}`, raw);
    tokenStyles.get(cls === 1 ? 'texcs' : `texcs${cls}`).includeBackslash = includeBackslash;
  }
  const directiveClasses = new Set([...state.tokens.directiveClasses.keys(), ...state.style.directivestyles.keys()]);
  for (const cls of directiveClasses) {
    const raw = state.style.directivestyles.get(cls) ?? state.style.keywordstyles.get(1) ?? '\\bfseries';
    styleFor(cls === 1 ? 'directive' : `directive${cls}`, raw);
  }
  const body = source.slice(listing.from, listing.to);
  const tokens = [];
  const baseLineInfo = positionBefore(source, listing.from);
  let bodyLine = 1, bodyColumn = 1;
  let sourceLine = baseLineInfo.line, sourceColumn = baseLineInfo.column;
  const advance = (line, column, text) => {
    let nextLine = line, nextColumn = column;
    for (let index = 0; index < text.length; index++) {
      const char = text[index];
      if (char === '\r') {
        if (text[index + 1] === '\n') index++;
        nextLine++;
        nextColumn = 1;
      } else if (char === '\n') {
        nextLine++;
        nextColumn = 1;
      } else {
        const code = text.codePointAt(index);
        if (code > 0xffff) index++;
        nextColumn++;
      }
    }
    return {line: nextLine, column: nextColumn};
  };
  const letterCharacters = state.tokens.alsoletter;
  const digitCharacters = state.tokens.alsodigit;
  const otherCharacters = state.tokens.alsoother;
  const isLetter = char => {
    if (!char) return false;
    if (otherCharacters.has(char)) return false;
    return /[A-Za-z@_$]/.test(char) || letterCharacters.has(char) ||
      (char.codePointAt(0) > 127 && /[\p{L}]/u.test(char));
  };
  const isDigit = char => {
    if (!char) return false;
    if (otherCharacters.has(char)) return false;
    return /[0-9]/.test(char) || digitCharacters.has(char);
  };
  const isOther = char => otherCharacters.has(char);
  const lower = value => state.tokens.sensitive ? value : value.toUpperCase();
  const keywordLookup = () => {
    for (const [cls, set] of state.tokens.keywordClasses) {
      if (!set.size) continue;
      const map = new Map();
      for (const word of set) map.set(lower(word), cls);
      if (map.size) return {cls, map};
    }
    return null;
  };
  const keywordMaps = new Map();
  for (const [cls, set] of state.tokens.keywordClasses) {
    const map = new Map();
    for (const word of set) map.set(lower(word), cls);
    keywordMaps.set(cls, map);
  }
  const texcsMaps = new Map();
  for (const [cls, set] of state.tokens.texcsClasses) {
    const map = new Map();
    for (const word of set) map.set(lower(word), cls);
    texcsMaps.set(cls, map);
  }
  const directiveMaps = new Map();
  for (const [cls, set] of state.tokens.directiveClasses) {
    const map = new Map();
    for (const word of set) map.set(lower(word), cls);
    directiveMaps.set(cls, map);
  }
  const comments = state.tokens.comments.slice();
  const strings = state.tokens.strings.slice();
  const directivePrefixes = state.tokens.directivePrefixes.slice();
  const emit = (type, from, to, extra = {}) => {
    const text = body.slice(from, to);
    const end = advance(bodyLine, bodyColumn, text);
    const sourceEnd = advance(sourceLine, sourceColumn, text);
    const token = {
      type, from, to, text, line: bodyLine, column: bodyColumn,
      endLine: end.line, endColumn: end.column,
      sourceFrom: listing.from + from, sourceTo: listing.from + to,
      sourceLine, sourceColumn, sourceEndLine: sourceEnd.line, sourceEndColumn: sourceEnd.column,
      ...extra,
    };
    tokens.push(token);
    bodyLine = end.line; bodyColumn = end.column;
    sourceLine = sourceEnd.line; sourceColumn = sourceEnd.column;
  };
  let offset = 0;
  const delimiterCandidates = () => {
    const list = [];
    for (const comment of comments) {
      if (!comment.start) continue;
      list.push({kind: 'comment', ...comment});
    }
    for (const string of strings) {
      if (!string.start) continue;
      list.push({kind: 'string', ...string});
    }
    return list.sort((left, right) => right.start.length - left.start.length);
  };
  while (offset < body.length) {
    const char = body[offset];
    if (char === '\r' || char === '\n') {
      const length = char === '\r' && body[offset + 1] === '\n' ? 2 : 1;
      emit('newline', offset, offset + length);
      offset += length;
      continue;
    }
    if (char === ' ' || char === '\t' || char === '\f') {
      let end = offset + 1;
      while (end < body.length && /[ \t\f]/.test(body[end])) end++;
      emit('whitespace', offset, end);
      offset = end;
      continue;
    }
    if (bodyLine && bodyColumn === 1 && directivePrefixes.length) {
      let matched = null;
      for (const prefix of directivePrefixes) {
        if (!body.startsWith(prefix, offset)) continue;
        const wordMatch = /^[A-Za-z_@][A-Za-z0-9_@]*/.exec(body.slice(offset + prefix.length));
        if (!wordMatch) continue;
        const word = wordMatch[0];
        let foundClass = null;
        for (const [cls, map] of directiveMaps) {
          if (map.has(lower(word))) {foundClass = cls; break;}
        }
        if (foundClass != null) {matched = {prefix, word, cls: foundClass}; break;}
      }
      if (matched) {
        const length = matched.prefix.length + matched.word.length;
        emit('directive', offset, offset + length, {
          keywordClass: matched.cls,
          styleSlot: matched.cls === 1 ? 'directive' : `directive${matched.cls}`,
        });
        offset += length;
        continue;
      }
    }
    const delimiters = delimiterCandidates();
    let matchedDelimiter = null;
    for (const delimiter of delimiters) {
      if (!body.startsWith(delimiter.start, offset)) continue;
      if (delimiter.kind === 'comment' && delimiter.type === 'f') continue;
      matchedDelimiter = delimiter;
      break;
    }
    if (matchedDelimiter) {
      const delimiter = matchedDelimiter;
      if (delimiter.kind === 'comment') {
        if (delimiter.type === 'l') {
          let end = offset + delimiter.start.length;
          while (end < body.length && body[end] !== '\n' && body[end] !== '\r') end++;
          emit('comment', offset, end, {commentType: 'l', delimiter: delimiter.start, styleSlot: 'comment'});
          offset = end;
          continue;
        }
        if (delimiter.type === 's') {
          let end = offset + delimiter.start.length;
          const close = body.indexOf(delimiter.end, end);
          end = close < 0 ? body.length : close + delimiter.end.length;
          emit('comment', offset, end, {commentType: 's', delimiter: delimiter.start,
            closingDelimiter: delimiter.end, styleSlot: 'comment'});
          offset = end;
          continue;
        }
        if (delimiter.type === 'n') {
          let end = offset + delimiter.start.length;
          let depth = 1;
          while (end < body.length && depth > 0) {
            const nextOpen = body.indexOf(delimiter.start, end);
            const nextClose = body.indexOf(delimiter.end, end);
            if (nextClose < 0) {end = body.length; depth = 0; break;}
            if (nextOpen >= 0 && nextOpen < nextClose) {depth++; end = nextOpen + delimiter.start.length;}
            else {depth--; end = nextClose + delimiter.end.length;}
          }
          emit('comment', offset, end, {commentType: 'n', delimiter: delimiter.start,
            closingDelimiter: delimiter.end, styleSlot: 'comment'});
          offset = end;
          continue;
        }
      } else {
        if (delimiter.type === 's') {
          let end = offset + delimiter.start.length;
          const close = body.indexOf(delimiter.end, end);
          end = close < 0 ? body.length : close + delimiter.end.length;
          emit('string', offset, end, {stringType: 's', delimiter: delimiter.start,
            closingDelimiter: delimiter.end, styleSlot: 'string',
            visibleSpaces: state.showStringSpaces});
          offset = end;
          continue;
        }
        if (delimiter.type === 'd') {
          let end = offset + delimiter.start.length;
          const close = body.indexOf(delimiter.end, end);
          const newline = body.slice(end).search(/[\r\n]/);
          if (close < 0 || (newline >= 0 && close > end + newline)) end = newline < 0 ? body.length : end + newline;
          else end = close + delimiter.end.length;
          emit('string', offset, end, {stringType: 'd', delimiter: delimiter.start,
            closingDelimiter: delimiter.end, styleSlot: 'string',
            visibleSpaces: state.showStringSpaces, closed: close >= 0 && end === close + delimiter.end.length});
          offset = end;
          continue;
        }
        if (delimiter.type === 'b' || delimiter.type === 'm') {
          let end = offset + delimiter.start.length;
          let closed = false;
          while (end < body.length) {
            const current = body[end];
            if (current === '\\' && delimiter.type === 'b') {end += Math.min(2, body.length - end); continue;}
            if (body.startsWith(delimiter.end, end)) {end += delimiter.end.length; closed = true; break;}
            if (current === '\n' || current === '\r') break;
            end++;
          }
          emit('string', offset, end, {stringType: delimiter.type, delimiter: delimiter.start,
            closingDelimiter: delimiter.end, styleSlot: 'string',
            visibleSpaces: state.showStringSpaces, closed});
          offset = end;
          continue;
        }
        if (delimiter.type === 'l') {
          let end = offset + delimiter.start.length;
          while (end < body.length && body[end] !== '\n' && body[end] !== '\r') end++;
          emit('string', offset, end, {stringType: 'l', delimiter: delimiter.start,
            styleSlot: 'string', visibleSpaces: state.showStringSpaces});
          offset = end;
          continue;
        }
      }
    }
    if (/[\p{L}]/u.test(char) && isLetter(char) || isLetter(char)) {
      let end = offset + 1;
      while (end < body.length) {
        const next = body[end];
        if (isLetter(next)) {end++; continue;}
        if (isDigit(next)) {end++; continue;}
        break;
      }
      const word = body.slice(offset, end);
      let keywordClass = null;
      for (const [cls, map] of keywordMaps) {
        if (map.has(lower(word))) {keywordClass = cls; break;}
      }
      if (keywordClass != null) {
        const slot = keywordClass === 1 ? 'keyword' : `keyword${keywordClass}`;
        emit('keyword', offset, end, {keywordClass, styleSlot: slot});
        offset = end;
        continue;
      }
      const previousIsBackslash = offset > 0 && body[offset - 1] === '\\';
      if (previousIsBackslash && texcsMaps.size) {
        let texcsClass = null;
        for (const [cls, map] of texcsMaps) {
          if (map.has(lower(word))) {texcsClass = cls; break;}
        }
        if (texcsClass != null) {
          const slot = texcsClass === 1 ? 'texcs' : `texcs${texcsClass}`;
          const includeBackslash = tokenStyles.get(slot)?.includeBackslash;
          if (includeBackslash && tokens.length) {
            const previous = tokens.at(-1);
            if (previous.type === 'other' && previous.to === offset && previous.text.endsWith('\\')) {
              tokens.pop();
              bodyLine = previous.line;
              bodyColumn = previous.column;
              sourceLine = previous.sourceLine;
              sourceColumn = previous.sourceColumn;
              offset = previous.from;
            }
          }
          emit('texcs', offset, end, {keywordClass: texcsClass, styleSlot: slot});
          offset = end;
          continue;
        }
      }
      emit('identifier', offset, end, {styleSlot: 'identifier'});
      offset = end;
      continue;
    }
    if (isDigit(char)) {
      let end = offset + 1;
      while (end < body.length && isDigit(body[end])) end++;
      emit('other', offset, end, {category: 'number'});
      offset = end;
      continue;
    }
    if (char === '\\') {
      emit('other', offset, offset + 1, {category: 'punctuation'});
      offset++;
      continue;
    }
    let end = offset + 1;
    while (end < body.length) {
      const next = body[end];
      if (/\s/.test(next) || isLetter(next) || isDigit(next) || next === '\\') break;
      if (delimiterCandidates().some(delimiter => body.startsWith(delimiter.start, end))) break;
      end++;
    }
    emit('other', offset, end, {category: 'punctuation'});
    offset = end;
  }
  const lines = [];
  for (let lineIndex = 0, lineNumber = 1, lineStart = 0; lineIndex <= body.length; lineIndex++) {
    if (lineIndex === body.length || body[lineIndex] === '\r' || body[lineIndex] === '\n') {
      lines.push({line: lineNumber, from: lineStart, to: lineIndex, text: body.slice(lineStart, lineIndex)});
      lineNumber++;
      if (lineIndex < body.length && body[lineIndex] === '\r' && body[lineIndex + 1] === '\n') lineIndex++;
      lineStart = lineIndex + 1;
    }
  }
  const caption = state.caption ?? null;
  const label = state.label ?? null;
  const shortCaption = state.shortCaption ?? null;
  const styles = {
    basic: decoratedStyle(basic),
    identifier: tokenStyles.get('identifier'),
    comment: tokenStyles.get('comment'),
    string: tokenStyles.get('string'),
    keyword: tokenStyles.get('keyword') ?? tokenStyles.get('keyword1'),
    texcs: tokenStyles.get('texcs'),
    directive: tokenStyles.get('directive'),
  };
  for (let cls = 2; cls <= Math.max(1, ...keywordClasses); cls++) {
    const slot = `keyword${cls}`;
    if (tokenStyles.has(slot)) styles[slot] = tokenStyles.get(slot);
  }
  for (let cls = 2; cls <= Math.max(1, ...texcsClasses); cls++) {
    const slot = `texcs${cls}`;
    if (tokenStyles.has(slot)) styles[slot] = tokenStyles.get(slot);
  }
  for (let cls = 2; cls <= Math.max(1, ...directiveClasses); cls++) {
    const slot = `directive${cls}`;
    if (tokenStyles.has(slot)) styles[slot] = tokenStyles.get(slot);
  }
  if (!styles.keyword) styles.keyword = decoratedStyle(applyStyleCommands(basic, [], context));
  if (!styles.texcs) styles.texcs = styles.keyword;
  if (!styles.directive) styles.directive = styles.keyword;
  const layoutOptions = state.layout;
  const effectiveKeepSpaces = layoutOptions.keepspaces || layoutOptions.showspaces;
  const numberBase = {...basic, family: 'roman', weight: 'normal', shape: 'normal', variant: 'normal'};
  const numberResolved = resolveStyleRaw(layoutOptions.numberstyle, numberBase, context);
  if (!numberResolved.ok) {
    unsupported.push({key: 'numberstyle', value: layoutOptions.numberstyle,
      reason: `unsupported style command ${numberResolved.unsupported}`});
  }
  const numberStyle = numberResolved.ok ? numberResolved.style : numberBase;
  const escapeResult = buildListingEscapes(body, layoutOptions, tokens, context);
  if (!escapeResult.ok) {
    unsupported.push({key: 'escape', value: layoutOptions.escape?.kind ?? null,
      reason: escapeResult.reason});
  }
  const display = escapeResult.ok
    ? buildListingDisplay(body, lines, tokens, {...state, layout: {...layoutOptions, keepspaces: effectiveKeepSpaces}},
      escapeResult, context)
    : {lines: [], hidden: [], escapes: []};
  const captionPositions = parseCaptionPos(layoutOptions.captionpos) ??
    {top: true, bottom: false};
  const captionPosition = captionPositions.top && captionPositions.bottom ? 'both'
    : captionPositions.top ? 'top' : captionPositions.bottom ? 'bottom' : 'none';
  const basewidthEm = layoutOptions.columns === 'fixed' ? 0.6 : 0.45;
  const columnAdvance = basewidthEm * basic.sizePt;
  const diagnostics = [];
  if (!context.cjkSupport) {
    const escapeRanges = display.escapes.map(escape => ({from: escape.from, to: escape.to}));
    let reported = 0;
    for (let index = 0; index < body.length && reported < 3;) {
      const code = body.codePointAt(index);
      const char = String.fromCodePoint(code);
      const length = char.length;
      if (CJK_CHARACTER.test(char) && !escapeRanges.some(range => range.from <= index && index < range.to)) {
        diagnostics.push({
          code: 'listings-cjk-direct', severity: 'warning',
          from: listing.from + index, to: listing.from + index + length,
          message: 'Direct CJK in lstlisting is not covered by listings extended characters; XeLaTeX reports Missing character unless a CJK package or a TeX escape is used.',
          messageZh: 'listings 不处理多字节 CJK；在 XeLaTeX 中直接书写中文会产生 Missing character，需加载 CJK 宏包或在 TeX 转义中排版。',
          char, line: lines.find(line => line.from <= index && index <= line.to)?.line ?? 1,
        });
        reported++;
      }
      index += length;
    }
  }
  const configuredEscape = layoutOptions.escape;
  const escapechar = configuredEscape?.kind === 'escapechar' ? configuredEscape.open : null;
  const escapeinside = configuredEscape?.kind === 'escapeinside'
    ? {open: configuredEscape.open, close: configuredEscape.close} : null;
  const fixedAdvance = columnAdvance;
  const useEditorHighlighting = !listing.wrapper && config.declarations.length === 0 &&
    envFields.every(field => !field.key || (field.key === 'language' && !parseLanguageText(field.valueRaw)?.dialect));
  const profile = {
    kind: 'lstlisting',
    useEditorHighlighting,
    star: false,
    visibleSpaces: layoutOptions.showspaces,
    structured: unsupported.length === 0 && escapeResult.ok &&
      !config.unsupported.some(item => item.key === '__conditional__'),
    unsupported,
    diagnostics,
    language: state.languageName,
    dialect: state.dialect,
    languageKey: state.languageKey,
    fields: listing.optionFields ?? [],
    tokens,
    lines,
    displayLines: display.lines,
    escapes: display.escapes,
    hiddenRanges: display.hidden,
    literates: layoutOptions.literate?.items ?? [],
    styles,
    basicStyle: decoratedStyle(basic),
    captionStyle: decoratedStyle(applyStyleCommands(defaultStyleState(context), [], context)),
    numberStyle: decoratedStyle(numberStyle),
    showStringSpaces: state.showStringSpaces,
    upquote: state.upquote,
    caption,
    shortCaption,
    label,
    sourceMap: {
      bodyFrom: listing.from,
      bodyTo: listing.to,
      lineOffset: baseLineInfo.line - 1,
      columnOffset: baseLineInfo.column - 1,
    },
    layout: {
      columns: layoutOptions.columns,
      columnPosition: layoutOptions.columnPosition,
      basewidthEm,
      columnAdvancePt: Number(fixedAdvance.toFixed(4)),
      fontSizePt: Number(basic.sizePt.toFixed(4)),
      baselinePt: Number(basic.baselinePt.toFixed(4)),
      lineCount: body.length ? (display.lines.length || 1) : 0,
      captionPosition,
      captionPositions,
      tabsize: layoutOptions.tabsize,
      showspaces: layoutOptions.showspaces,
      showtabs: layoutOptions.showtabs,
      keepspaces: effectiveKeepSpaces,
      gobble: layoutOptions.gobble,
      breaklines: layoutOptions.breaklines,
      breakatwhitespace: layoutOptions.breakatwhitespace,
      prebreak: layoutOptions.prebreak,
      postbreak: layoutOptions.postbreak,
      prebreakNodes: layoutOptions.prebreakNodes ?? [],
      postbreakNodes: layoutOptions.postbreakNodes ?? [],
      numbers: layoutOptions.numbers,
      stepnumber: layoutOptions.stepnumber,
      firstnumber: layoutOptions.firstnumber === 'auto' ? 1 : layoutOptions.firstnumber,
      numbersep: layoutOptions.numbersep,
      numberStyle: decoratedStyle(numberStyle),
      xleftmargin: layoutOptions.xleftmargin,
      xrightmargin: layoutOptions.xrightmargin,
      linewidth: layoutOptions.linewidth,
      frame: layoutOptions.frame,
      frameParts: frameParts(layoutOptions.frame),
      framerule: layoutOptions.framerule,
      framesep: layoutOptions.framesep,
      rulesep: layoutOptions.rulesep,
      backgroundColor: layoutOptions.backgroundcolor,
      backgroundcolor: layoutOptions.backgroundcolor,
      captionpos: layoutOptions.captionpos,
      escapechar,
      escapeinside,
      mathescape: layoutOptions.mathescape,
      texcl: layoutOptions.texcl,
      literate: layoutOptions.literate?.items?.map(item => ({
        replace: item.replace, replacement: item.replacement, length: item.length,
        literalOnly: item.literalOnly, nodes: item.nodes,
      })) ?? [],
      displayLines: display.lines,
    },
  };
  if (listing.wrapper) {
    profile.wrapper = listing.wrapper;
    profile.wrapperDefaults = [...wrapperFields];
  }
  return profile;
}
function positionBefore(source, index) {
  let line = 1, column = 1;
  for (let i = 0; i < index; i++) {
    const char = source[i];
    if (char === '\r') {
      if (source[i + 1] === '\n') i++;
      line++;
      column = 1;
    } else if (char === '\n') {
      line++;
      column = 1;
    } else {
      const code = source.codePointAt(i);
      if (code > 0xffff) i++;
      column++;
    }
  }
  return {line, column};
}
