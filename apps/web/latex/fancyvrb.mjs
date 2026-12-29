import {groupEnd, sourceStructure, BLOCK_3E_ENVIRONMENT_INFO} from './source-structure.mjs';
import {parseInline} from './inline.mjs';
import {supportedMathBody} from './math-environments.mjs';
import {parseListingOptionFields} from './listings.mjs';
import {colorContext, colorHex, texColor} from './colors.mjs';

export const FANCYVRB_ENVIRONMENTS = new Set([
  'Verbatim', 'Verbatim*', 'BVerbatim', 'LVerbatim',
]);
export const FANCYVRB_SUPPORTED_BASES = new Set(['Verbatim', 'BVerbatim', 'LVerbatim']);
export const FANCYVRB_RAW_BASES = new Set(['VerbatimOut', 'SaveVerbatim']);
export const FANCYVRB_FRAMES = new Set(['none', 'leftline', 'topline', 'bottomline', 'lines', 'single']);

const TEX_LENGTH_UNITS = {
  pt: 1, bp: 72.27 / 72, in: 72.27, cm: 72.27 / 2.54, mm: 72.27 / 25.4,
  em: 1, ex: 0.431, pc: 12, dd: 1238 / 1157, cc: 12 * 1238 / 1157, sp: 1 / 65536,
};
const CLASS_SIZES = {
  10: {tiny: [5, 6], scriptsize: [7, 8], footnotesize: [8, 9.5], small: [9, 11],
    normalsize: [10, 12], large: [12, 14], Large: [14.4, 18], LARGE: [17.28, 22],
    huge: [20.74, 25], Huge: [24.88, 30]},
  11: {tiny: [6, 7], scriptsize: [8, 9.5], footnotesize: [9, 11], small: [10, 12],
    normalsize: [10.95, 13.6], large: [12, 14], Large: [14.4, 18], LARGE: [17.28, 22],
    huge: [20.74, 25], Huge: [24.88, 30]},
  12: {tiny: [6, 7], scriptsize: [8, 9.5], footnotesize: [10, 12], small: [10.95, 13.6],
    normalsize: [12, 14.5], large: [14.4, 18], Large: [17.28, 22], LARGE: [20.74, 25],
    huge: [24.88, 30], Huge: [24.88, 30]},
};
const SIZE_NAMES = new Set(['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize',
  'large', 'Large', 'LARGE', 'huge', 'Huge']);
const CJK_CHARACTER = /[\u2e80-\u9fff\uf900-\ufaff\uac00-\ud7af]/u;
const MONO_CHAR_EM = 0.525;
const SAFE_TAGS = new Set(['strong', 'em', 'u', 'strike', 'code', 'sup', 'sub',
  'textsc', 'fbox', 'circled']);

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
      if (i + 1 < text.length) { out += char + text[i + 1]; i++; }
      else out += char;
    } else if (char === '%') {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
      if (text[i] === '\r' && text[i + 1] === '\n') i++;
    } else out += char;
  }
  return out;
}
function groupAt(source, index, open = '{', close = '}') {
  if (source[index] !== open) return null;
  const end = groupEnd(source, index);
  return end < 0 ? null : {from: index, end, value: source.slice(index + 1, end - 1)};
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
function fieldText(field) {
  return braceUnwrap(field.valueRaw ?? '');
}
function fieldBoolean(field) {
  if (!field.hasValue) return true;
  return /^[tT]/.test(fieldText(field));
}
function fieldInteger(field) {
  const value = fieldText(field);
  return /^[+-]?\d+$/.test(value) ? Number.parseInt(value, 10) : null;
}
function texLength(raw, emPt = 10, {allowZero = true} = {}) {
  const text = braceUnwrap(raw ?? '').trim();
  if (!text) return null;
  if (/^[+-]?0+(?:\.0+)?$/.test(text)) return allowZero ? 0 : null;
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(pt|bp|in|cm|mm|em|ex|pc|dd|cc|sp)$/i.exec(text);
  if (!match) return null;
  const unit = match[2].toLowerCase();
  const factor = TEX_LENGTH_UNITS[unit];
  if (factor == null) return null;
  const value = Number.parseFloat(match[1]) * factor * (unit === 'em' ? emPt : unit === 'ex' ? emPt * 0.431 : 1);
  if (!Number.isFinite(value)) return null;
  if (!allowZero && value <= 0) return null;
  return Number(value.toFixed(4));
}
function parseCharTokens(raw, expected) {
  let value = stripComments(String(raw ?? '')).trim();
  if (value.startsWith('{')) {
    const group = groupAt(value, 0);
    if (group && group.end === value.length) value = group.value.trim();
  }
  let i = 0;
  const chars = [];
  const readOne = () => {
    if (i >= value.length) return null;
    if (value[i] === '{') {
      const group = groupAt(value, i);
      if (!group) return null;
      i = group.end;
      return braceUnwrap(group.value);
    }
    if (value[i] === '\\') {
      const match = /^\\(?:([A-Za-z]+)|([\s\S]))/.exec(value.slice(i));
      if (!match) return null;
      i += match[0].length;
      return match[1] ? null : match[2];
    }
    const char = Array.from(value.slice(i))[0];
    i += char.length;
    return char;
  };
  while (i < value.length && chars.length < expected) {
    if (/\s/.test(value[i])) { i++; continue; }
    const char = readOne();
    if (char == null) return null;
    chars.push(char);
  }
  if (chars.length !== expected || value.slice(i).trim()) return null;
  return chars;
}
function parseCommandChars(raw) {
  const value = stripComments(String(raw ?? '')).trim();
  if (!value || value === 'none' || braceUnwrap(value) === 'none') return {ok: true, value: null};
  const chars = parseCharTokens(value, 3);
  if (!chars) return {ok: false};
  return {ok: true, value: {start: chars[0], groupBegin: chars[1], groupEnd: chars[2]}};
}
function parseCommentChar(raw) {
  const value = stripComments(String(raw ?? '')).trim();
  if (!value || value === 'none' || braceUnwrap(value) === 'none') return {ok: true, value: null};
  const chars = parseCharTokens(value, 1);
  return chars ? {ok: true, value: {char: chars[0]}} : {ok: false};
}
function parseCodes(raw) {
  const value = stripComments(String(raw ?? '')).trim();
  const catcodes = new Map();
  if (!value) return {ok: true, catcodes, math: false, superscript: false, subscript: false};
  let i = 0;
  while (i < value.length) {
    i = skipTrivia(value, i);
    if (i >= value.length) break;
    if (value[i] !== '\\') return {ok: false, reason: 'unsupported codes command'};
    const command = /^\\([A-Za-z]+)/.exec(value.slice(i));
    if (!command || command[1] !== 'catcode') return {ok: false, reason: 'unsupported codes command'};
    i += command[0].length;
    i = skipTrivia(value, i);
    if (value[i] === '`') i++;
    if (i >= value.length) return {ok: false, reason: 'invalid catcode target'};
    let target;
    if (value[i] === '\\') {
      const symbol = /^\\([\s\S])/.exec(value.slice(i));
      if (!symbol) return {ok: false, reason: 'invalid catcode target'};
      target = symbol[1];
      i += symbol[0].length;
    } else {
      const char = Array.from(value.slice(i))[0];
      target = char;
      i += char.length;
    }
    i = skipTrivia(value, i);
    if (value[i] !== '=') return {ok: false, reason: 'invalid catcode assignment'};
    i++;
    i = skipTrivia(value, i);
    const number = /^\d+/.exec(value.slice(i));
    if (!number) return {ok: false, reason: 'invalid catcode number'};
    const code = Number.parseInt(number[0], 10);
    i += number[0].length;
    if (!['$', '^', '_'].includes(target)) return {ok: false, reason: `unsupported catcode target ${target}`};
    const allowed = target === '$' ? [3, 12] : target === '^' ? [7, 12] : [8, 12];
    if (!allowed.includes(code)) return {ok: false, reason: `unsupported catcode value ${code}`};
    catcodes.set(target, code);
  }
  return {
    ok: true, catcodes,
    math: catcodes.get('$') === 3,
    superscript: catcodes.get('^') === 7,
    subscript: catcodes.get('_') === 8,
  };
}
function safeFancyvrbInline(nodes) {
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
    if (node.textCommand || node.dateCommand) return true;
    if (['ref', 'cite', 'label', 'index', 'footnote', 'marginNote', 'acronym',
      'glossary', 'lipsum', 'hardBreak', 'breakableWord'].some(key => Object.hasOwn(node, key))) return false;
    if (node.latexStyle || node.attribute || node.points) return safeFancyvrbInline(node.children);
    if (node.tag) return SAFE_TAGS.has(node.tag) && safeFancyvrbInline(node.children);
    return false;
  });
}
function parseSafeInline(raw, context) {
  const value = String(raw ?? '');
  if (!value) return {ok: true, value: []};
  const nodes = parseInline(value, 0, {groups: true, colors: context.colors});
  if (!nodes || !safeFancyvrbInline(nodes)) return {ok: false};
  if (!nodes.length && value.trim()) return {ok: false};
  return {ok: true, value: nodes};
}
function inlineNodesText(nodes) {
  if (!Array.isArray(nodes)) return '';
  return nodes.map(node => {
    if (typeof node === 'string') return node;
    if (node?.math !== undefined) return node.math;
    if (node?.textCommand) return {space: ' ', LaTeX: 'LaTeX', TeX: 'TeX', copyright: '漏'}[node.textCommand] ?? '';
    if (node?.dateCommand) return node.dateCommand.text;
    if (node?.latexStyle || node?.attribute || node?.points) return inlineNodesText(node.children);
    if (node?.tag) return inlineNodesText(node.children);
    return '';
  }).join('');
}
function parseFormatcom(raw, context) {
  const value = stripComments(String(raw ?? '')).trim();
  if (!value) return {ok: true, value: {}};
  const result = {};
  let i = 0;
  const readGroup = () => {
    i = skipTrivia(value, i);
    const group = groupAt(value, i);
    if (!group) return null;
    i = group.end;
    return group.value;
  };
  while (i < value.length) {
    i = skipTrivia(value, i);
    if (i >= value.length) break;
    const char = value[i];
    if (char === '{' || char === '}') { i++; continue; }
    if (char !== '\\') return {ok: false, reason: 'unsupported formatcom text'};
    const match = /^\\([A-Za-z]+)/.exec(value.slice(i));
    if (!match) return {ok: false, reason: 'unsupported formatcom command'};
    const name = match[1];
    i += match[0].length;
    if (name === 'ttfamily' || name === 'tt') result.family = 'mono';
    else if (name === 'rmfamily' || name === 'rm') result.family = 'roman';
    else if (name === 'sffamily' || name === 'sf') result.family = 'sans';
    else if (name === 'bfseries' || name === 'bf') result.weight = 'bold';
    else if (name === 'mdseries' || name === 'md') result.weight = 'normal';
    else if (name === 'itshape' || name === 'it' || name === 'slshape' || name === 'sl') result.shape = 'italic';
    else if (name === 'upshape' || name === 'up') result.shape = 'normal';
    else if (name === 'scshape' || name === 'sc') result.variant = 'smallcaps';
    else if (name === 'normalfont') {
      result.family = 'mono'; result.weight = 'normal'; result.shape = 'normal'; result.variant = 'normal';
    } else if (SIZE_NAMES.has(name)) result.size = name;
    else if (name === 'color') {
      i = skipTrivia(value, i);
      let model = null;
      if (value[i] === '[') {
        const optional = groupAt(value, i, '[', ']');
        if (!optional) return {ok: false, reason: 'invalid color model'};
        model = optional.value.trim();
        i = optional.end;
      }
      const colorName = readGroup();
      if (colorName == null) return {ok: false, reason: 'invalid color argument'};
      const color = texColor(colorName.trim(), context.colors, model);
      const hex = colorHex(color);
      if (!hex) return {ok: false, reason: 'unknown formatcom color'};
      result.color = hex;
    } else if (name === 'linespread') {
      const arg = readGroup();
      const spread = arg == null ? NaN : Number.parseFloat(arg.trim());
      if (!Number.isFinite(spread) || spread <= 0) return {ok: false, reason: 'invalid linespread'};
      result.linespread = spread;
    } else return {ok: false, reason: `unsupported formatcom command ${name}`};
  }
  return {ok: true, value: result};
}
function classSizeFor(preamble) {
  const options = (/\\documentclass(?:\[([^\]]*)\])?/.exec(preamble ?? '')?.[1] ?? '')
    .split(',').map(option => option.trim());
  if (options.includes('12pt')) return 12;
  if (options.includes('11pt')) return 11;
  return 10;
}
function initialLayout() {
  return {
    showspaces: false, showtabs: false, obeytabs: false, tabsize: 8, gobble: 0,
    numbers: 'none', numbersep: 12, firstnumber: 'auto', stepnumber: 1, numberblanklines: true,
    frame: 'none', framerule: 0.4, framesep: 3, xleftmargin: 0, xrightmargin: 0,
    boxwidth: null, baseline: 'b', baselinestretch: null, samepage: false,
    commandchars: null, commentchar: null, codesRaw: '', formatcomRaw: '',
    fontfamily: 'mono', fontseries: null, fontshape: null, fontsize: null,
  };
}
function initialFancyvrbState() {
  return {layout: initialLayout(), fields: [], unsupported: new Map()};
}
function cloneFancyvrbState(state) {
  return {
    layout: {...state.layout, commandchars: state.layout.commandchars ? {...state.layout.commandchars} : null},
    fields: [...state.fields],
    unsupported: new Map(state.unsupported),
  };
}
function markFancyvrbUnsupported(state, key, field, reason) {
  state.unsupported.set(key, {key, value: field?.valueRaw ?? null, raw: field?.raw ?? null,
    from: field?.from ?? null, to: field?.to ?? null, reason});
}
function clearFancyvrbUnsupported(state, key) {
  state.unsupported.delete(key);
}
function applyFancyvrbField(state, field, context, origin) {
  const key = field.key;
  if (!key) return;
  state.fields.push({...field, origin});
  const fail = (reason, failureKey = key) => markFancyvrbUnsupported(state, failureKey, field, reason);
  const layout = state.layout;
  if (key === 'showspaces') { layout.showspaces = fieldBoolean(field); clearFancyvrbUnsupported(state, key); return; }
  if (key === 'showtabs') { layout.showtabs = fieldBoolean(field); clearFancyvrbUnsupported(state, key); return; }
  if (key === 'obeytabs') { layout.obeytabs = fieldBoolean(field); clearFancyvrbUnsupported(state, key); return; }
  if (key === 'numberblanklines') { layout.numberblanklines = fieldBoolean(field); clearFancyvrbUnsupported(state, key); return; }
  if (key === 'samepage') { layout.samepage = fieldBoolean(field); clearFancyvrbUnsupported(state, key); return; }
  if (key === 'tabsize') {
    const value = fieldInteger(field);
    if (value == null || value < 1 || value > 100) return fail('tabsize must be an integer from 1 to 100');
    layout.tabsize = value; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'gobble') {
    const value = fieldInteger(field);
    if (value == null || value > 9) return fail('gobble must be an integer up to 9');
    layout.gobble = Math.max(0, value); clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'numbers') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!['none', 'left', 'right'].includes(value)) return fail('numbers must be none, left or right');
    layout.numbers = value; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'frame') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!FANCYVRB_FRAMES.has(value)) return fail('unsupported frame style');
    layout.frame = value; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'baseline') {
    const value = braceUnwrap(field.valueRaw ?? '').trim().toLowerCase();
    if (value.startsWith('t')) layout.baseline = 't';
    else if (value.startsWith('c')) layout.baseline = 'c';
    else if (value.startsWith('b')) layout.baseline = 'b';
    else return fail('baseline must be b, c or t');
    clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'firstnumber') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (value === 'auto') { layout.firstnumber = 'auto'; clearFancyvrbUnsupported(state, key); return; }
    if (/^[+-]?\d+$/.test(value)) { layout.firstnumber = Number.parseInt(value, 10); clearFancyvrbUnsupported(state, key); return; }
    return fail('firstnumber must be auto or an integer');
  }
  if (key === 'stepnumber') {
    const value = fieldInteger(field);
    if (value == null || value === 0) return fail('stepnumber must be a non-zero integer');
    layout.stepnumber = value; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'baselinestretch') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!value || value === 'auto') { layout.baselinestretch = null; clearFancyvrbUnsupported(state, key); return; }
    const factor = Number.parseFloat(value);
    if (!/^\d+(?:\.\d+)?$/.test(value) || !Number.isFinite(factor) || factor <= 0) return fail('baselinestretch must be auto or a positive number');
    layout.baselinestretch = factor; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'boxwidth') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!value || value === 'auto') { layout.boxwidth = null; clearFancyvrbUnsupported(state, key); return; }
    const dimension = texLength(value, context.emPt, {allowZero: false});
    if (dimension == null) return fail('boxwidth must be auto or a positive dimension');
    layout.boxwidth = dimension; clearFancyvrbUnsupported(state, key); return;
  }
  if (['framerule', 'framesep', 'numbersep', 'xleftmargin', 'xrightmargin'].includes(key)) {
    const raw = field.valueRaw ?? '';
    const trimmed = braceUnwrap(raw).trim();
    if (!trimmed && (key === 'framerule' || key === 'framesep')) {
      layout[key] = key === 'framerule' ? 0.4 : 3;
      clearFancyvrbUnsupported(state, key); return;
    }
    const dimension = texLength(raw, context.emPt, {allowZero: true});
    if (dimension == null) return fail(`${key} must be a dimension`);
    if ((key === 'framerule' || key === 'framesep' || key === 'numbersep') && dimension < 0)
      return fail(`${key} must not be negative`);
    layout[key] = dimension; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'commandchars') {
    const parsed = parseCommandChars(field.valueRaw ?? '');
    if (!parsed.ok) return fail('commandchars must be three characters or none');
    layout.commandchars = parsed.value; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'commentchar') {
    const parsed = parseCommentChar(field.valueRaw ?? '');
    if (!parsed.ok || parsed.value) return fail('commentchar semantics are not modelled');
    layout.commentchar = null; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'codes' || key === 'codes*') {
    const value = braceUnwrap(field.valueRaw ?? '');
    layout.codesRaw = key === 'codes' ? value : [layout.codesRaw, value].filter(Boolean).join(' ');
    clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'formatcom' || key === 'formatcom*') {
    const value = braceUnwrap(field.valueRaw ?? '');
    layout.formatcomRaw = key === 'formatcom' ? value : [layout.formatcomRaw, value].filter(Boolean).join(' ');
    clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'fontfamily') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    const family = {tt: 'mono', cmtt: 'mono', courier: 'mono', helvetica: 'sans'}[value];
    if (!family) return fail('unsupported fontfamily');
    layout.fontfamily = family; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'fontseries') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!value || value === 'auto') { layout.fontseries = null; clearFancyvrbUnsupported(state, key); return; }
    if (value === 'm' || value === 'md') layout.fontseries = 'normal';
    else if (value === 'b' || value === 'bx') layout.fontseries = 'bold';
    else return fail('unsupported fontseries');
    clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'fontshape') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!value || value === 'auto') { layout.fontshape = null; clearFancyvrbUnsupported(state, key); return; }
    if (['n', 'up'].includes(value)) layout.fontshape = 'normal';
    else if (['it', 'sl'].includes(value)) layout.fontshape = 'italic';
    else if (value === 'sc') layout.fontshape = 'smallcaps';
    else return fail('unsupported fontshape');
    clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'fontsize') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!value || value === 'auto') { layout.fontsize = null; clearFancyvrbUnsupported(state, key); return; }
    const match = /^\\([A-Za-z]+)$/.exec(value);
    if (!match || !SIZE_NAMES.has(match[1])) return fail('unsupported fontsize');
    layout.fontsize = match[1]; clearFancyvrbUnsupported(state, key); return;
  }
  if (key === 'label' || key === 'labelposition' || key === 'rulecolor' || key === 'fillcolor') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!value || value === 'none' || value === 'topline') { clearFancyvrbUnsupported(state, key); return; }
  }
  if (key === 'defineactive' || key === 'defineactive*') {
    const value = braceUnwrap(field.valueRaw ?? '').trim();
    if (!value) { clearFancyvrbUnsupported(state, key); return; }
  }
  if (key === 'resetmargins') {
    if (!fieldBoolean(field)) { clearFancyvrbUnsupported(state, key); return; }
  }
  if (key === 'hfuzz') {
    if (texLength(field.valueRaw ?? '', context.emPt, {allowZero: true}) != null) {
      clearFancyvrbUnsupported(state, key); return;
    }
  }
  return fail(`fancyvrb option ${key} is not modelled`);
}

export function fancyvrbConfiguration(preamble = '', options = {}) {
  const source = String(preamble ?? '');
  const packages = [];
  for (const match of source.matchAll(/\\usepackage\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/g)) {
    const opts = (match[1] ?? '').split(',').map(value => value.trim()).filter(Boolean);
    for (const name of match[2].split(',').map(value => value.trim()).filter(Boolean))
      packages.push({name, options: opts});
  }
  const colors = options.colors ?? colorContext(source, packages);
  const context = {
    colors,
    emPt: CLASS_SIZES[classSizeFor(source)].normalsize[0],
    preamble: source,
  };
  const root = initialFancyvrbState();
  const stack = [];
  let state = root;
  let skipUntil = -1;
  const literalEnvironments = options.literalEnvironments ?? new Map(BLOCK_3E_ENVIRONMENT_INFO);
  const declarations = [];
  for (const token of sourceStructure(source, {literalEnvironments})) {
    if (token.index < skipUntil) continue;
    if (token.kind === 'invalid') break;
    if (token.kind === 'begin' && token.value === '\\begin{document}') break;
    if (token.kind === 'group') {
      if (token.value === '{') { stack.push(state); state = cloneFancyvrbState(state); }
      else if (token.value === '}' && stack.length) state = stack.pop();
      continue;
    }
    if (token.kind === 'definition') { skipUntil = token.end; continue; }
    if (token.kind !== 'command') continue;
    if (token.value === '\\begingroup' || token.value === '\\bgroup') {
      stack.push(state); state = cloneFancyvrbState(state); continue;
    }
    if (token.value === '\\endgroup' || token.value === '\\egroup') {
      if (stack.length) state = stack.pop();
      continue;
    }
    if (/^\\(?:def|gdef|edef|xdef|let|newif)$/.test(token.value)) {
      let cursor = skipTrivia(source, token.end);
      const target = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(source.slice(cursor));
      if (target) {
        cursor = skipTrivia(source, cursor + target[0].length);
        if (token.value === '\\let') {
          if (source[cursor] === '=') cursor = skipTrivia(source, cursor + 1);
          const replacement = /^\\(?:[A-Za-z@]+|[\s\S])/.exec(source.slice(cursor));
          if (replacement) cursor += replacement[0].length;
        } else if (token.value !== '\\newif') {
          const body = groupAt(source, cursor);
          if (body) cursor = body.end;
        }
      }
      skipUntil = cursor;
      continue;
    }
    if (token.value !== '\\fvset') continue;
    const cursor = skipTrivia(source, token.end);
    const argument = groupAt(source, cursor);
    if (!argument) {
      declarations.push({kind: 'fvset', from: token.index, to: token.end, fields: []});
      continue;
    }
    const fields = parseListingOptionFields(source, argument.from + 1, argument.end - 1) ?? [];
    declarations.push({kind: 'fvset', from: token.index, to: argument.end, fields,
      raw: source.slice(token.index, argument.end), scopeDepth: stack.length});
    for (const field of fields) if (field.key) applyFancyvrbField(state, field, context, 'global');
    skipUntil = argument.end;
  }
  return {source, state: root, declarations, context,
    unsupported: [...root.unsupported.values()]};
}

function bodyLines(body) {
  const lines = [];
  let line = 1, start = 0;
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\r' || body[i] === '\n') {
      lines.push({line, from: start, to: i, text: body.slice(start, i)});
      if (body[i] === '\r' && body[i + 1] === '\n') i++;
      start = i + 1;
      line++;
    }
  }
  lines.push({line, from: start, to: body.length, text: body.slice(start)});
  return lines;
}
function charWidthEm(char) {
  return CJK_CHARACTER.test(char) ? 1 : MONO_CHAR_EM;
}
function frameParts(frame) {
  switch (frame) {
    case 'leftline': return {top: false, bottom: false, left: true, right: false, shadow: false};
    case 'topline': return {top: true, bottom: false, left: false, right: false, shadow: false};
    case 'bottomline': return {top: false, bottom: true, left: false, right: false, shadow: false};
    case 'lines': return {top: true, bottom: true, left: false, right: false, shadow: false};
    case 'single': return {top: true, bottom: true, left: true, right: true, shadow: false};
    default: return {top: false, bottom: false, left: false, right: false, shadow: false};
  }
}
function readGroupChars(body, start, end, chars) {
  let depth = 0, i = start + 1;
  while (i < end) {
    const char = body[i];
    if (char === chars.start) {
      const escaped = readCommandCharsEscape(body, i, end, chars);
      if (!escaped.ok) return escaped;
      i = escaped.end;
      continue;
    }
    if (char === chars.groupBegin) { depth++; i++; continue; }
    if (char === chars.groupEnd) {
      if (depth === 0) return {ok: true, innerFrom: start + 1, innerTo: i, end: i + 1};
      depth--; i++; continue;
    }
    i++;
  }
  return {ok: false, reason: 'unclosed commandchars group'};
}
function translateCommandCharsRegion(body, start, end, chars) {
  let latex = '', i = start;
  while (i < end) {
    const char = body[i];
    if (char === chars.start) {
      const escaped = readCommandCharsEscape(body, i, end, chars);
      if (!escaped.ok) return escaped;
      latex += escaped.latex;
      i = escaped.end;
      continue;
    }
    if (char === chars.groupBegin) { latex += '{'; i++; continue; }
    if (char === chars.groupEnd) { latex += '}'; i++; continue; }
    if (char === '\\' && chars.start !== '\\') return {ok: false, reason: 'literal backslash in commandchars text'};
    if (char === '%' || char === '#' || char === '~') return {ok: false, reason: 'unsupported special character in commandchars text'};
    if (char === '\t') return {ok: false, reason: 'tab inside commandchars escape'};
    const cp = body.codePointAt(i);
    const unit = String.fromCodePoint(cp);
    latex += unit;
    i += unit.length;
  }
  return {ok: true, latex};
}
function readCommandCharsEscape(body, start, end, chars) {
  let i = start + 1;
  if (i >= end) return {ok: false, reason: 'incomplete commandchars escape'};
  let name = '';
  if (/[A-Za-z]/.test(body[i])) {
    const first = i;
    while (i < end && /[A-Za-z]/.test(body[i])) i++;
    name = body.slice(first, i);
  } else {
    const unit = String.fromCodePoint(body.codePointAt(i));
    name = unit;
    i += unit.length;
  }
  let latex = '\\' + name;
  while (i < end && body[i] === chars.groupBegin) {
    const group = readGroupChars(body, i, end, chars);
    if (!group.ok) return group;
    const inner = translateCommandCharsRegion(body, group.innerFrom, group.innerTo, chars);
    if (!inner.ok) return inner;
    latex += '{' + inner.latex + '}';
    i = group.end;
  }
  return {ok: true, latex, end: i};
}
function buildEscapes(body, lines, layout, codes, context) {
  const escapes = [];
  const fail = reason => ({ok: false, reason, escapes});
  const chars = layout.commandchars;
  if (!chars && !codes.math) return {ok: true, escapes};
  for (const line of lines) {
    let i = line.from;
    while (i < line.to) {
      const char = body[i];
      let escape = null;
      if (chars && char === chars.start) {
        const parsed = readCommandCharsEscape(body, i, line.to, chars);
        if (!parsed.ok) return fail(parsed.reason);
        const inline = parseSafeInline(parsed.latex, context);
        if (!inline.ok) return fail('unsupported commandchars escape content');
        escape = {kind: 'commandchars', from: i, to: parsed.end, innerFrom: i, innerTo: parsed.end,
          raw: body.slice(i, parsed.end), latex: parsed.latex, delimiters: [chars.start, ''],
          nodes: inline.value, lineOnly: true};
      } else if (chars && (char === chars.groupBegin || char === chars.groupEnd)) {
        return fail('stray commandchars group character');
      } else if (codes.math && char === '$') {
        const close = body.indexOf('$', i + 1);
        if (close < 0 || close >= line.to) return fail('unclosed math shift');
        const inner = body.slice(i + 1, close);
        if (inner.includes('\n') || inner.includes('\r')) return fail('multiline math escape');
        if (/\\/.test(inner) && !(chars && chars.start === '\\')) return fail('math macro without backslash command character');
        if (/\^/.test(inner) && !codes.superscript) return fail('math superscript catcode not enabled');
        if (/_/.test(inner) && !codes.subscript) return fail('math subscript catcode not enabled');
        if (!supportedMathBody(inner)) return fail('unsupported math escape content');
        const inline = parseSafeInline('$' + inner + '$', context);
        if (!inline.ok) return fail('unsupported math escape content');
        escape = {kind: 'math', from: i, to: close + 1, innerFrom: i + 1, innerTo: close,
          raw: inner, latex: inner, delimiters: ['$', '$'], nodes: inline.value, lineOnly: true};
      }
      if (!escape) { i += String.fromCodePoint(body.codePointAt(i)).length; continue; }
      escapes.push(escape);
      i = escape.to;
    }
  }
  return {ok: true, escapes};
}
function baseStyleFor(layout, classSize, formatStyle) {
  const table = CLASS_SIZES[classSize] ?? CLASS_SIZES[10];
  const sizeName = layout.fontsize ?? formatStyle.size ?? 'normalsize';
  const [sizePt, baselinePt] = table[sizeName] ?? table.normalsize;
  const factor = layout.baselinestretch ?? formatStyle.linespread ?? 1;
  return {
    family: formatStyle.family ?? layout.fontfamily ?? 'mono',
    weight: formatStyle.weight ?? layout.fontseries ?? 'normal',
    shape: formatStyle.shape ?? layout.fontshape ?? 'normal',
    variant: formatStyle.variant ?? 'normal',
    sizePt: Number(sizePt.toFixed(4)),
    baselinePt: Number((baselinePt * factor).toFixed(4)),
    color: formatStyle.color ?? null,
  };
}
function buildDisplay(body, lines, layout, escapeResult) {
  const escapes = escapeResult?.ok ? escapeResult.escapes : [];
  const hidden = [];
  const displayLines = [];
  const escapeAt = offset => escapes.find(item => item.from <= offset && offset < item.to) ?? null;
  let lineNumber = layout.firstnumber === 'auto' ? 1 : layout.firstnumber;
  const step = layout.stepnumber;
  for (const sourceLine of lines) {
    const rawLine = sourceLine.text;
    let cursor = sourceLine.from;
    let gobble = layout.gobble;
    let widthEm = 0;
    const segments = [];
    const lineHidden = [];
    const addHidden = (from, to, extra = {}) => {
      if (to > from) { lineHidden.push({from, to, ...extra}); hidden.push({from, to, ...extra}); }
    };
    if (gobble > 0) {
      while (cursor < sourceLine.to && gobble > 0) {
        const unit = String.fromCodePoint(body.codePointAt(cursor));
        cursor += unit.length;
        gobble--;
      }
      addHidden(sourceLine.from, cursor, {gobble: true});
    }
    const pushSegment = (kind, from, to, text, extra = {}) => {
      const cells = extra.cells == null ? 0 : Number(Number(extra.cells).toFixed(6));
      segments.push({kind, from, to, text, widthEm, ...extra, cells});
    };
    while (cursor < sourceLine.to) {
      const escape = escapeAt(cursor);
      if (escape) {
        const displayText = inlineNodesText(escape.nodes);
        const cells = Array.from(displayText).reduce((sum, char) => sum + charWidthEm(char) / MONO_CHAR_EM, 0);
        pushSegment('escape', escape.from, escape.to, displayText, {
          cells, natural: true, escape, sourceHidden: true,
        });
        addHidden(escape.from, escape.to, {escape: true});
        widthEm += Array.from(displayText).reduce((sum, char) => sum + charWidthEm(char), 0);
        cursor = escape.to;
        continue;
      }
      const cp = body.codePointAt(cursor);
      const unit = String.fromCodePoint(cp);
      const end = cursor + unit.length;
      if (unit === '\t') {
        const tabEm = layout.tabsize * MONO_CHAR_EM;
        let advanceEm;
        if (layout.obeytabs) {
          const next = (Math.floor(widthEm / tabEm + 1e-9) + 1) * tabEm;
          advanceEm = Math.max(0, next - widthEm);
        } else {
          advanceEm = tabEm;
        }
        const cells = advanceEm / MONO_CHAR_EM;
        const kind = layout.showtabs ? 'tab-visible' : 'tab';
        pushSegment(kind, cursor, end, kind === 'tab-visible' ? '\u21e5' : ' ', {cells, sourceHidden: true});
        widthEm += advanceEm;
        cursor = end;
        continue;
      }
      if (unit === ' ') {
        const visible = layout.showspaces;
        pushSegment(visible ? 'visible-space' : 'space', cursor, end, visible ? '\u2423' : ' ', {
          cells: 1, glyph: visible ? '\u2423' : null,
        });
        widthEm += MONO_CHAR_EM;
        cursor = end;
        continue;
      }
      const charEm = charWidthEm(unit);
      pushSegment('text', cursor, end, unit, {cells: charEm / MONO_CHAR_EM});
      widthEm += charEm;
      cursor = end;
    }
    const text = segments.map(segment => segment.text).join('');
    // fancyvrb steps the counter before gobbling, then tests the printed
    // line for emptiness. Step selection always uses the physical line.
    const counted=layout.numberblanklines||rawLine.trim()!=='';
    const visibleNumber=layout.numbers!=='none'&&step!==0&&sourceLine.line%Math.abs(step)===0&&
      (layout.numberblanklines||rawLine.slice(layout.gobble).trim()!=='')?lineNumber:null;
    displayLines.push({
      line: sourceLine.line, from: sourceLine.from, to: sourceLine.to,
      segments, text, cells: Number((widthEm / MONO_CHAR_EM).toFixed(6)), hidden: lineHidden,
      empty: rawLine.trim() === '', lineNumber, visibleNumber,
    });
    if(counted)lineNumber += 1;
  }
  return {lines: displayLines, hidden, escapes};
}
export function resolveFancyvrbProfile(listing, options = {}) {
  const source = listing.source ?? '';
  const preamble = options.preamble ?? options.environmentDefinitions?.preamble ?? '';
  const descriptor = options.descriptor ?? null;
  const configuration = options.configuration ?? fancyvrbConfiguration(preamble, {
    colors: options.colors ?? null,
    literalEnvironments: options.environmentDefinitions?.literalEnvironments,
  });
  const context = {...configuration.context, colors: options.colors ?? configuration.context.colors};
  const state = cloneFancyvrbState(configuration.state);
  const unsupported = [...configuration.unsupported];
  if (!descriptor) {
    unsupported.push({key: 'provider', reason: 'fancyvrb provider is not proven by the loaded preamble'});
  } else if (descriptor.kind !== 'fancyvrb') {
    unsupported.push({key: 'provider', reason: descriptor.reason ?? 'unsupported fancyvrb definition'});
  }
  if (descriptor?.defaultsRaw) {
    const defaultFields = parseListingOptionFields(descriptor.defaultsRaw, 0, descriptor.defaultsRaw.length) ?? [];
    for (const field of defaultFields) if (field.key) applyFancyvrbField(state, field, context, 'definition');
  }
  if (descriptor?.star) {
    applyFancyvrbField(state, {key: 'showspaces', hasValue: true, valueRaw: 'true', raw: 'showspaces=true'},
      context, 'definition');
  }
  for (const field of listing.optionFields ?? []) {
    if (field.key) applyFancyvrbField(state, field, context, 'instance');
  }
  const layoutState = state.layout;
  unsupported.push(...state.unsupported.values());
  const codes = parseCodes(layoutState.codesRaw);
  if (!codes.ok) unsupported.push({key: 'codes', reason: codes.reason});
  const formatcom = parseFormatcom(layoutState.formatcomRaw, context);
  if (!formatcom.ok) unsupported.push({key: 'formatcom', reason: formatcom.reason});
  const classSize = classSizeFor(preamble);
  const style = baseStyleFor(layoutState, classSize, formatcom.ok ? formatcom.value : {});
  const numberTable = CLASS_SIZES[classSize] ?? CLASS_SIZES[10];
  const [numberSizePt, numberBaselinePt] = numberTable.tiny;
  const numberStyle = {
    family: 'roman', weight: 'normal', shape: 'normal', variant: 'normal',
    sizePt: numberSizePt, baselinePt: numberBaselinePt, color: style.color,
  };
  const effectiveBase = descriptor?.baseType ?? null;
  if (effectiveBase && !FANCYVRB_SUPPORTED_BASES.has(effectiveBase)) {
    unsupported.push({key: 'environment', reason: `fancyvrb base ${effectiveBase} is not modelled`});
  }
  const body = source.slice(listing.from, listing.to);
  const lines = body ? bodyLines(body) : [];
  const escapeResult = buildEscapes(body, lines, layoutState, codes, context);
  if (!escapeResult.ok) unsupported.push({key: 'escapes', reason: escapeResult.reason});
  const display = buildDisplay(body, lines, layoutState, escapeResult);
  const literalType = effectiveBase ?? 'Verbatim';
  const frame = literalType === 'BVerbatim' ? 'none' : layoutState.frame;
  const numbers = literalType === 'BVerbatim' ? 'none' : layoutState.numbers;
  const breakable = literalType !== 'BVerbatim' && !layoutState.samepage;
  const layout = {
    literalType,
    environment: listing.environment,
    star: Boolean(descriptor?.star),
    showspaces: layoutState.showspaces,
    showtabs: layoutState.showtabs,
    obeytabs: layoutState.obeytabs,
    tabsize: layoutState.tabsize,
    gobble: layoutState.gobble,
    numbers,
    requestedNumbers: layoutState.numbers,
    numbersep: layoutState.numbersep,
    firstnumber: layoutState.firstnumber === 'auto' ? 1 : layoutState.firstnumber,
    stepnumber: layoutState.stepnumber,
    numberblanklines: layoutState.numberblanklines,
    frame,
    requestedFrame: layoutState.frame,
    frameParts: frameParts(frame),
    framerule: layoutState.framerule,
    framesep: layoutState.framesep,
    xleftmargin: layoutState.xleftmargin,
    xrightmargin: layoutState.xrightmargin,
    boxwidth: layoutState.boxwidth,
    baseline: layoutState.baseline,
    baselinestretch: layoutState.baselinestretch,
    fontSizePt: style.sizePt,
    baselinePt: style.baselinePt,
    numberStyle,
    commandchars: layoutState.commandchars ? {...layoutState.commandchars} : null,
    commentchar: layoutState.commentchar ? {...layoutState.commentchar} : null,
    codes: codes.ok ? {math: codes.math, superscript: codes.superscript, subscript: codes.subscript,
      catcodes: Object.fromEntries(codes.catcodes)} : null,
    formatcom: layoutState.formatcomRaw,
    formatStyle: formatcom.ok ? formatcom.value : {},
    breakable,
    atomic: !breakable,
    literalMode: literalType === 'BVerbatim' ? 'box' : literalType === 'LVerbatim' ? 'list' : 'flow',
    listLeftMarginEm: literalType === 'LVerbatim' ? 2.5 : 0,
    lineCount: lines.length,
    displayLines: display.lines,
    ignoredOptions: literalType === 'BVerbatim' ? {
      frame: layoutState.frame !== 'none',
      numbers: layoutState.numbers !== 'none',
    } : {frame: false, numbers: false},
  };
  return {
    kind: 'fancyvrb',
    structured: unsupported.length === 0 && Boolean(descriptor) && descriptor.kind === 'fancyvrb',
    unsupported,
    diagnostics: [],
    environment: listing.environment,
    literalType,
    star: Boolean(descriptor?.star),
    visibleSpaces: layoutState.showspaces,
    fields: listing.optionFields ?? [],
    definition: descriptor ? {
      kind: descriptor.kind, baseType: descriptor.baseType ?? null,
      star: Boolean(descriptor.star), defaultsRaw: descriptor.defaultsRaw ?? '',
      provider: descriptor.provider ?? null,
    } : null,
    lines,
    displayLines: display.lines,
    escapes: display.escapes,
    hiddenRanges: display.hidden,
    styles: {basic: style, number: numberStyle},
    basicStyle: style,
    numberStyle,
    sourceMap: {
      bodyFrom: listing.from, bodyTo: listing.to, eol: listing.eol,
      compact: listing.compact, optionsAt: listing.optionsAt, optionsEnd: listing.end,
    },
    layout,
  };
}
export function fancyvrbListing(source, environment) {
  const open = new RegExp('^\\s*\\\\begin\\{' + environment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\}[ \\t]*').exec(source);
  if (!open) return null;
  const optionsAt = open[0].length;
  let end = optionsAt, optionFields = [];
  if (source[end] === '[') {
    end = groupEnd(source, end);
    if (end < 0) return null;
    optionFields = parseListingOptionFields(source, optionsAt + 1, end - 1);
    if (!optionFields) return null;
  }
  const lineEnd = /^[ \t]*(\r?\n)/.exec(source.slice(end));
  if (!lineEnd) return null;
  const from = end + lineEnd[0].length;
  const escaped = environment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const close = new RegExp('^[ \\t]*\\\\end\\{' + escaped + '\\}[ \\t]*(?=\\r|\\n|$)', 'gm');
  close.lastIndex = from;
  const match = close.exec(source);
  if (!match || source.slice(close.lastIndex).trim()) return null;
  const compact = match.index === from;
  const to = compact ? from : match.index - (source[match.index - 2] === '\r' ? 2 : 1);
  return {
    environment, language: null, dialect: null, languageIndex: -1,
    fields: optionFields.map(field => field.raw), optionFields,
    optionsAt, end, from, to, compact, eol: lineEnd[1],
    legacyLanguage: null, legacyValid: false, profile: null,
  };
}
export function layoutFancyvrbLineBoxes(profile, {lineWidthPx = 0, measure = null} = {}) {
  if (!profile?.displayLines || !profile?.layout) return null;
  const layout = profile.layout;
  const pxPerPt = 96 / 72.27;
  const fontSizePx = (layout.fontSizePt ?? 10) * pxPerPt;
  const lineHeightPx = (layout.baselinePt ?? (layout.fontSizePt ?? 10) * 1.2) * pxPerPt;
  const baseWidthPx = MONO_CHAR_EM * fontSizePx;
  const style = profile.styles?.basic ?? profile.basicStyle ?? {
    family: 'mono', weight: 'normal', shape: 'normal', sizePt: layout.fontSizePt ?? 10,
  };
  const measureStyle = {
    fontStyle: style.shape === 'italic' || style.shape === 'slanted' ? 'italic' : 'normal',
    fontWeight: style.weight === 'bold' ? '700' : '400',
    fontSize: ((style.sizePt ?? layout.fontSizePt ?? 10) * pxPerPt) + 'px',
    fontFamily: style.family === 'mono' ? 'Latin Modern Mono'
      : style.family === 'sans' ? 'Latin Modern Sans' : 'Latin Modern Roman',
  };
  const fallbackWidth = text => Array.from(String(text)).reduce((sum, char) =>
    sum + (CJK_CHARACTER.test(char) ? fontSizePx : baseWidthPx), 0);
  const widthOf = text => {
    if (measure) {
      try { return Math.max(0, Number(measure(text, measureStyle)) || 0); } catch {}
    }
    return fallbackWidth(text);
  };
  const xleftmarginPx = (Number(layout.xleftmargin) || 0) * pxPerPt;
  const xrightmarginPx = (Number(layout.xrightmargin) || 0) * pxPerPt;
  const framesepPx = (Number(layout.framesep) || 0) * pxPerPt;
  const framerulePx = (Number(layout.framerule) || 0) * pxPerPt;
  const numbersepPx = (Number(layout.numbersep) || 0) * pxPerPt;
  const frameParts = layout.frameParts ?? framePartsFor(layout.frame);
  const literalType = layout.literalType ?? profile.literalType ?? 'Verbatim';
  const listMarginPx = literalType === 'LVerbatim'
    ? (layout.listLeftMarginEm ?? 2.5) * fontSizePx : 0;
  const outerLineWidth = lineWidthPx > 0 ? lineWidthPx : 0;
  const flowOuterWidth = Math.max(0, outerLineWidth - xleftmarginPx - xrightmarginPx);
  const isBox = literalType === 'BVerbatim';
  const leftInset = !isBox && frameParts.left ? framerulePx + framesepPx : 0;
  const rightInset = !isBox && frameParts.right ? framerulePx + framesepPx : 0;
  const contentLeftPx = isBox ? 0 : xleftmarginPx + listMarginPx + leftInset;
  const contentWidthPx = isBox ? 0 : Math.max(1, flowOuterWidth - leftInset - rightInset);
  const numberStyle = profile.numberStyle ?? profile.styles?.number ?? {
    family: 'roman', weight: 'normal', shape: 'normal', sizePt: 5,
  };
  const numberMeasureStyle = {
    fontStyle: 'normal', fontWeight: '400',
    fontSize: (numberStyle.sizePt ?? 5) * pxPerPt + 'px', fontFamily: '"Latin Modern Roman",serif',
  };
  const numberWidth = value => {
    const text = String(value ?? '');
    if (measure) {
      try { return Math.max(0, Number(measure(text, numberMeasureStyle)) || 0); } catch {}
    }
    return Array.from(text).length * (numberStyle.sizePt ?? 5) * pxPerPt * 0.68;
  };
  const lines = [];
  let maxLineWidthPx = 0;
  for (const sourceLine of layout.displayLines ?? profile.displayLines) {
    let widthPx = 0;
    const segments = [];
    for (const segment of sourceLine.segments ?? []) {
      let segmentWidth = 0;
      if (segment.kind === 'tab' || segment.kind === 'tab-visible') {
        if (layout.obeytabs) {
          const tabEm = (layout.tabsize ?? 8) * MONO_CHAR_EM;
          const em = layout.fontSizePt ?? 10;
          const currentEm = widthPx / (em * pxPerPt);
          const next = (Math.floor(currentEm / tabEm + 1e-9) + 1) * tabEm;
          segmentWidth = Math.max(0, next * em * pxPerPt - widthPx);
        } else {
          segmentWidth = (layout.tabsize ?? 8) * MONO_CHAR_EM * (layout.fontSizePt ?? 10) * pxPerPt;
        }
      } else {
        segmentWidth = widthOf(segment.text ?? '');
      }
      segments.push({...segment, widthPx: segmentWidth, xPx: widthPx});
      widthPx += segmentWidth;
    }
    lines.push({
      lineIndex: lines.length,
      sourceLine: sourceLine.line,
      from: sourceLine.from,
      to: sourceLine.to,
      text: sourceLine.text ?? segments.map(segment => segment.text ?? '').join(''),
      segments,
      widthPx,
      heightPx: lineHeightPx,
      ascentPx: lineHeightPx * 0.75,
      topPx: 0,
      indentPx: 0,
      continuation: false,
      breakBefore: false,
      lineNumber: sourceLine.lineNumber,
      visibleNumber: sourceLine.visibleNumber,
      overfull: false,
      trimmed: [],
      prebreakNodes: [],
      postbreakNodes: [],
      prebreakWidthPx: 0,
      postbreakWidthPx: 0,
      numberWidthPx: 0,
      numberX: null,
      numberSide: layout.numbers,
    });
    maxLineWidthPx = Math.max(maxLineWidthPx, widthPx);
  }
  if (isBox) {
    const boxWidthMode = layout.boxwidth == null ? 'auto' : 'fixed';
    const boxWidthPx = layout.boxwidth == null ? maxLineWidthPx : layout.boxwidth * pxPerPt;
    const boxHeightPx = lines.length * lineHeightPx;
    const ascent = lineHeightPx * 0.75;
    let boxBaselinePx;
    if ((layout.baseline ?? 'b') === 't') boxBaselinePx = lines.length ? ascent : 0;
    else if ((layout.baseline ?? 'b') === 'c') {
      const axisHeight = 0.25 * (layout.fontSizePt ?? 10) * pxPerPt;
      boxBaselinePx = boxHeightPx / 2 + axisHeight;
    } else boxBaselinePx = lines.length ? (lines.length - 1) * lineHeightPx + ascent : 0;
    for (const [index, line] of lines.entries()) {
      line.topPx = index * lineHeightPx;
      line.leftPx = 0;
      line.overfull = boxWidthMode === 'fixed' && line.widthPx > boxWidthPx + 0.01;
    }
    return {
      kind: 'fancyvrb',
      literalType,
      lineWidthPx: boxWidthPx,
      outerWidthPx: outerLineWidth,
      contentLeftPx: 0,
      contentWidthPx: boxWidthPx,
      lineHeightPx,
      fontSizePx,
      baseWidthPx,
      xleftmarginPx: 0,
      xrightmarginPx: 0,
      framesepPx,
      framerulePx,
      numbersepPx,
      frame: 'none',
      frameParts: framePartsFor('none'),
      numbers: 'none',
      numberStyle,
      showspaces: layout.showspaces,
      showtabs: layout.showtabs,
      obeytabs: layout.obeytabs,
      tabsize: layout.tabsize,
      gobble: layout.gobble,
      breakable: false,
      atomic: true,
      boxWidthPx,
      boxHeightPx,
      boxBaselinePx,
      boxWidthMode,
      boxBaseline: layout.baseline ?? 'b',
      frameGeometry: null,
      marginTopPx: layout.marginTopPx ?? 0,
      marginBottomPx: layout.marginBottomPx ?? 0,
      lines,
      heightPx: Math.max(1, boxHeightPx),
    };
  }
  const topPad = frameParts.top ? framesepPx + framerulePx : 0;
  const bottomPad = frameParts.bottom ? framesepPx + framerulePx : 0;
  const boxHeightPx = lines.length * lineHeightPx;
  const frameLeftPx = xleftmarginPx + listMarginPx;
  const frameRightPx = Math.max(frameLeftPx, outerLineWidth - xrightmarginPx);
  const frameGeometry = {
    outerWidthPx: outerLineWidth,
    leftPx: frameLeftPx,
    rightPx: frameRightPx,
    topPx: 0,
    bottomPx: topPad + boxHeightPx + bottomPad,
    contentLeftPx,
    contentWidthPx,
    topRulePx: frameParts.top ? framerulePx : 0,
    bottomRulePx: frameParts.bottom ? framerulePx : 0,
    leftRulePx: frameParts.left ? framerulePx : 0,
    rightRulePx: frameParts.right ? framerulePx : 0,
    framesepPx,
  };
  for (const [index, line] of lines.entries()) {
    line.topPx = topPad + index * lineHeightPx;
    line.leftPx = contentLeftPx;
    line.overfull = line.widthPx > contentWidthPx + 0.01;
    if (line.visibleNumber == null) continue;
    const width = numberWidth(line.visibleNumber);
    line.numberWidthPx = width;
    if (layout.numbers === 'left') line.numberX = frameLeftPx - numbersepPx - width;
    else if (layout.numbers === 'right') line.numberX = frameRightPx + numbersepPx;
  }
  return {
    kind: 'fancyvrb',
    literalType,
    lineWidthPx: contentWidthPx,
    outerWidthPx: outerLineWidth,
    contentLeftPx,
    contentWidthPx,
    lineHeightPx,
    fontSizePx,
    baseWidthPx,
    xleftmarginPx: xleftmarginPx + listMarginPx,
    xrightmarginPx,
    framesepPx,
    framerulePx,
    numbersepPx,
    frame: layout.frame,
    frameParts,
    numbers: layout.numbers,
    numberStyle,
    showspaces: layout.showspaces,
    showtabs: layout.showtabs,
    obeytabs: layout.obeytabs,
    tabsize: layout.tabsize,
    gobble: layout.gobble,
    breakable: layout.breakable !== false,
    atomic: layout.atomic === true,
    boxWidthPx: contentWidthPx,
    boxHeightPx,
    boxBaselinePx: 0,
    boxWidthMode: 'flow',
    boxBaseline: layout.baseline ?? 'b',
    frameGeometry,
    marginTopPx: layout.marginTopPx ?? 0,
    marginBottomPx: layout.marginBottomPx ?? 0,
    lines,
    heightPx: Math.max(1, lines.length ? topPad + boxHeightPx + bottomPad : topPad + bottomPad),
  };
}
function framePartsFor(frame) {
  switch (frame) {
    case 'leftline': return {top: false, bottom: false, left: true, right: false, shadow: false};
    case 'topline': return {top: true, bottom: false, left: false, right: false, shadow: false};
    case 'bottomline': return {top: false, bottom: true, left: false, right: false, shadow: false};
    case 'lines': return {top: true, bottom: true, left: false, right: false, shadow: false};
    case 'single': return {top: true, bottom: true, left: true, right: true, shadow: false};
    default: return {top: false, bottom: false, left: false, right: false, shadow: false};
  }
}
