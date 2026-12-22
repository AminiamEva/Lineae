import {readOptionList} from './packages.mjs';
import {sourceStructure} from './source-structure.mjs';
import {xeLengthSp} from './geometry.mjs';
import {listGeometryFor,typesetProfile} from './typeset-layout.mjs';
import {texColor,colorHex} from './colors.mjs';

const SP = 65536;
const LENGTH_KEYS = new Set([
  'boxrule', 'boxsep', 'left', 'right', 'top', 'bottom', 'middle', 'arc',
  'toptitle', 'bottomtitle', 'titlerule', 'before skip', 'after skip',
  'leftrule', 'rightrule', 'toprule', 'bottomrule',
]);
const COLOR_KEYS = new Set(['colback', 'colframe', 'colupper', 'collower',
  'coltext', 'coltitle', 'colbacktitle']);
const STYLE_KEYS = new Set(['size', 'sharp corners', 'rounded corners',
  'arc is curved', 'arc is angular']);
const UNSUPPORTED = new Set([
  'title', 'fonttitle', 'fontupper', 'fontlower', 'halign', 'halign lower',
  'halign title', 'valign', 'valign lower', 'height', 'height plus',
  'natural height', 'equal height group', 'breakable', 'enhanced', 'skin',
  'empty', 'blank', 'blankest', 'beamer', 'beamer skin', 'listing', 'listings',
  'minted', 'fit', 'fitbox', 'overlay', 'underlay', 'watermark', 'borderline',
  'shadow', 'drop shadow', 'drop fuzzy shadow', 'gradient', 'textmarker',
  'label', 'phantomlabel', 'nameref', 'auto counter', 'use counter',
  'use counter from', 'counter within', 'number format', 'number freestyle',
  'crefname', 'Crefname', 'list inside', 'list entry', 'label type',
  'before', 'after', 'before upper', 'after upper', 'before lower',
  'after lower', 'before title', 'after title', 'code', 'savelowerto',
  'tempfile', 'hbox', 'nobeforeafter', 'sidebyside', 'raster', 'hybrid',
  'enlarge top by', 'enlarge bottom by', 'enlarge left by', 'enlarge right by',
  'grow to left by', 'grow to right by', 'left skip', 'right skip',
]);
const SIZES = new Map([
  ['normal', {boxrule: '0.5mm', boxsep: '1mm', left: '4mm', right: '4mm',
    top: '2mm', bottom: '2mm', middle: '2mm', arc: '1mm'}],
  ['title', {boxrule: '0.4mm', boxsep: '1mm', left: '2mm', right: '2mm',
    top: '0.25mm', bottom: '0.25mm', middle: '0.75mm', arc: '0.75mm'}],
  ['small', {boxrule: '0.3mm', boxsep: '1mm', left: '1mm', right: '1mm',
    top: '0pt', bottom: '0pt', middle: '0.5mm', arc: '0.5mm'}],
  ['fbox', {boxrule: '0.4pt', boxsep: '3pt', left: '0pt', right: '0pt',
    top: '0pt', bottom: '0pt', middle: '1pt', arc: '1pt'}],
  ['tight', {boxrule: '0.4pt', boxsep: '0pt', left: '0pt', right: '0pt',
    top: '0pt', bottom: '0pt', middle: '0.2pt', arc: '0pt'}],
  ['minimal', {boxrule: '0pt', boxsep: '0pt', left: '0pt', right: '0pt',
    top: '0pt', bottom: '0pt', middle: '0pt', arc: '0pt'}],
]);

const dimension = value => {
  const text = String(value ?? '').trim();
  if (!text || /[\\{}#]/.test(text)) return null;
  return xeLengthSp(text);
};
const colorValue = (value, colors) => {
  if (value == null) return null;
  const color = colors ? texColor(value, colors) : null;
  return color ? colorHex(color) : null;
};
const baselineSp = preamble => {
  const geometry = listGeometryFor(preamble, 'xelatex');
  const px = geometry?.baselinePx ?? Number.parseFloat(typesetProfile(preamble).lineHeight) * 96 / 72;
  return Math.round(px * 72.27 / 96 * SP);
};

function optionPairs(optionsRaw) {
  const pairs = [];
  if (optionsRaw == null) return pairs;
  for (const option of readOptionList(String(optionsRaw))) {
    const key = String(option.key ?? '').trim().toLowerCase();
    if (key) pairs.push([key, option.value == null ? null : String(option.value).trim()]);
  }
  return pairs;
}

function declaredArity(definition) {
  const first = definition?.arity?.[0];
  if (first === undefined || first === null) return 0;
  const value = String(first).trim();
  if (!/^\d+$/.test(value)) return null;
  return Math.max(0, Number(value) - (definition.arity.length > 1 ? 1 : 0));
}

// The ordinary core subset: no title, no skin, no hooks, no numbering/labels.
// A declared box is reused only when its declaration has zero arguments and no
// initialization keys such as auto counter.
export function tcolorboxCoreConfiguration(preamble, {
  name = 'tcolorbox', optionsRaw = null, colors = null, definitions = null,
} = {}) {
  let declaration = null;
  let declarationOptions = null;
  if (name !== 'tcolorbox') {
    declaration = definitions?.definitions?.get(name);
    if (!declaration || declaration.kind !== 'tcolorbox') return null;
    if (declaration.init != null && declaration.init.trim()) {
      return {supported: false, reason: 'declaration initialization options'};
    }
    if (declaredArity(declaration) !== 0) {
      return {supported: false, reason: 'declaration takes arguments'};
    }
    if (optionsRaw != null && String(optionsRaw).trim()) {
      return {supported: false, reason: 'instance arguments are not supported'};
    }
    declarationOptions = declaration.begin ?? '';
  }
  // A global \tcbset changes every box and is not interpreted here.
  if (/\\(?:tcbset|tcbset@late@options)\b/.test(String(preamble ?? ''))) {
    return {supported: false, reason: 'global tcbset'};
  }
  const pairs = [...optionPairs(declarationOptions), ...optionPairs(optionsRaw)];
  // Apply keys in declaration order, as pgfkeys does.
  const style = {boxrule: '0.5mm', boxsep: '1mm', left: '4mm', right: '4mm',
    top: '2mm', bottom: '2mm', middle: '2mm', arc: '1mm'};
  const colorsMap = {
    colback: 'black!5!white', colframe: 'black!75!white',
    colupper: 'black', collower: 'black', coltext: 'black',
    coltitle: 'white', colbacktitle: 'black!50!white',
  };
  let widthMode = 'linewidth';
  let widthSp = null;
  let beforeSkip = null, afterSkip = null;
  for (const [key, value] of pairs) {
    if (UNSUPPORTED.has(key)) return {supported: false, reason: `unsupported key ${key}`};
    if (key === 'width') {
      const text = String(value ?? '').trim();
      if (text === '\\linewidth' || text === '\\textwidth') {
        widthMode = text.slice(1);
        widthSp = null;
      } else {
        const length = dimension(text);
        if (length === null) return {supported: false, reason: 'non-literal width'};
        widthMode = 'literal';
        widthSp = length;
      }
      continue;
    }
    if (key === 'size') {
      const size = SIZES.get(String(value ?? '').trim().toLowerCase());
      if (!size) return {supported: false, reason: 'unknown size'};
      Object.assign(style, size);
      continue;
    }
    if (key === 'sharp corners') { style.arc = '0pt'; continue; }
    if (key === 'rounded corners') { style.arc = '1mm'; continue; }
    if (key === 'arc is curved' || key === 'arc is angular') continue;
    if (key === 'before skip' || key === 'after skip') {
      const length = dimension(value);
      if (length === null) return {supported: false, reason: `non-literal ${key}`};
      if (key === 'before skip') beforeSkip = length; else afterSkip = length;
      continue;
    }
    if (LENGTH_KEYS.has(key)) {
      if (key === 'toptitle' || key === 'bottomtitle' || key === 'titlerule') {
        // No title is admitted, so these cannot affect the visible subset.
        const length = dimension(value);
        if (length === null) return {supported: false, reason: `non-literal ${key}`};
        continue;
      }
      const length = dimension(value);
      if (length === null) return {supported: false, reason: `non-literal ${key}`};
      style[key === 'leftrule' ? 'leftrule' : key] = length;
      continue;
    }
    if (COLOR_KEYS.has(key)) {
      const color = colorValue(value, colors);
      if (!color) return {supported: false, reason: `unresolved ${key}`};
      colorsMap[key] = color;
      continue;
    }
    if (STYLE_KEYS.has(key)) continue;
    return {supported: false, reason: `unsupported key ${key}`};
  }
  const sp = key => typeof style[key] === 'number' ? style[key] : dimension(style[key]);
  const base = baselineSp(preamble);
  const rules = {
    top: style.toprule != null ? sp('toprule') : sp('boxrule'),
    right: style.rightrule != null ? sp('rightrule') : sp('boxrule'),
    bottom: style.bottomrule != null ? sp('bottomrule') : sp('boxrule'),
    left: style.leftrule != null ? sp('leftrule') : sp('boxrule'),
  };
  if (Object.values(rules).some(value => value === null)) {
    return {supported: false, reason: 'non-literal rule'};
  }
  const resolvedColors = {};
  for (const [key, value] of Object.entries(colorsMap)) {
    const resolved = /^#[\da-f]{6}$/i.test(String(value)) ? value : colorValue(value, colors);
    if (!resolved) return {supported: false, reason: `unresolved ${key}`};
    resolvedColors[key] = resolved;
  }
  const geometry = {
    verified: true,
    kind: 'tcolorbox',
    provider: 'tcolorbox',
    environment: name,
    declared: name !== 'tcolorbox',
    splittable: false,
    atomic: true,
    title: false,
    widthMode,
    widthSp,
    boxRuleSp: sp('boxrule'),
    boxSepSp: sp('boxsep'),
    leftSp: sp('left'), rightSp: sp('right'),
    topSp: sp('top'), bottomSp: sp('bottom'),
    middleSp: sp('middle'), arcSp: sp('arc'),
    rules,
    colBack: resolvedColors.colback, colFrame: resolvedColors.colframe,
    colUpper: resolvedColors.colupper ?? resolvedColors.coltext,
    colLower: resolvedColors.collower ?? resolvedColors.coltext,
    beforeSkipSp: beforeSkip ?? Math.round(0.5 * base),
    afterSkipSp: afterSkip ?? Math.round(0.5 * base),
  };
  return {supported: true, kind: 'tcolorbox', provider: 'tcolorbox', environment: name,
    declared: name !== 'tcolorbox', geometry,
    declaration: declaration ? {name, init: declaration.init ?? null, source: declaration.source} : null};
}

// Splits the body at the single top-level \tcblower. The separator bytes stay
// in the authoritative source and are never part of an editable part.
export function tcolorboxBodySplit(source, from, to) {
  const separators = [];
  for (const token of sourceStructure(String(source ?? '').slice(from, to))) {
    if (!token.topLevel) continue;
    if (token.kind === 'command' && token.value === '\\tcblower') {
      separators.push({from: from + token.index, to: from + token.end});
    }
  }
  if (separators.length > 1) return null;
  const separator = separators[0] ?? null;
  return {
    separator,
    upper: {from, to: separator ? separator.from : to},
    lower: separator ? {from: separator.to, to} : null,
  };
}

const HAZARD = /\\begin\{(?:figure|figure\*|table|table\*|wrapfigure|wraptable)\}|\\footnote\b|\\footnotemark\b|\\footnotetext\b|\\marginpar\b|\\marginnote\b|\\begin\{multicols\}|\\columnbreak\b|\\tcbline\b|\\tcbset\b/;
export function tcolorboxBodySupported(source, from, to) {
  return !HAZARD.test(String(source ?? '').slice(from, to));
}
