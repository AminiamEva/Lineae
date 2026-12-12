import {group, trivia} from './tblr.mjs';
import {packageConfiguration, readOptionList} from './packages.mjs';
import {emptyFont} from './caption-model.mjs';
import {sourceStructure} from './source-structure.mjs';

// floatrow is not a caption package: it composes float objects, beside captions,
// row separators, foot material and list/placement flags into one layout. These
// values stay in their authored TeX spelling. In particular `footskip` is never
// collapsed to a fixed pixel length; `.5\skip\footins` and `.65\skip\footins`
// remain expressions and are evaluated only when a pixel is requested.
const FONT_SIZES = new Set(['scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large']);
const FONT_KEYS = new Set(['up', 'it', 'sl', 'sc', 'md', 'bf', 'rm', 'sf', 'tt']);
const STYLES = new Set(['plain', 'plaintop', 'Plaintop', 'boxed', 'Boxed', 'BOXED', 'ruled', 'Ruled', 'default']);
const FOOT_RULES = new Set(['normal', 'limited', 'fullsize', 'none']);
const MARGINS = new Set(['centering', 'raggedright', 'raggedleft', 'hangleft', 'hangright',
  'hanginside', 'hangoutside']);
const OBJECT_SETS = new Set(['justified', 'centering', 'raggedright', 'RaggedRight', 'raggedleft']);
const H_POSITIONS = new Set(['left', 'right', 'inside', 'outside']);
const V_POSITIONS = new Set(['top', 'bottom', 'center']);

function unwrap(value) {
  const text = String(value ?? '').trim();
  if (text.startsWith('{')) {
    const inner = group(text, 0);
    if (inner && trivia(text, inner.end) === text.length) return inner.value.trim();
  }
  return text;
}

function bool(value, fallback = true) {
  if (value === null || value === undefined || value === '') return fallback;
  return !/^(?:false|no|off|0)$/i.test(String(value).trim());
}

function applyFont(target, value, diagnostics) {
  for (const entry of readOptionList(unwrap(value))) {
    const key = String(entry.key ?? '').trim();
    if (!key) continue;
    const lower = key.toLowerCase();
    target.raw.push(entry.semantic);
    if (FONT_SIZES.has(key)) target.size = key;
    else if (key === 'normalsize') target.size = 'normalsize';
    else if (key === 'normal') {
      target.size = 'normal'; target.weight = 'normal'; target.style = 'normal';
      target.family = 'normal';
    } else if (key === 'up') target.style = 'normal';
    else if (key === 'it') target.style = 'italic';
    else if (key === 'sl') target.style = 'oblique';
    else if (key === 'sc') target.style = 'small-caps';
    else if (key === 'md') target.weight = 'normal';
    else if (key === 'bf') target.weight = 'bold';
    else if (key === 'rm') target.family = 'roman';
    else if (key === 'sf') target.family = 'sans';
    else if (key === 'tt') target.family = 'mono';
    else if (FONT_KEYS.has(lower)) {
      // TeX control words are case sensitive; unknown case variants stay opaque.
      diagnostics.push('unknown-floatrow-font-option:' + key);
    } else diagnostics.push('unknown-floatrow-font-option:' + key);
  }
}

const DEFAULTS = Object.freeze({
  style: 'plain', capposition: 'below', captionskip: '10pt',
  footskip: '\\skip\\footins', footnoterule: 'normal', frulemax: '1in',
  floatrowsep: 'columnsep', capbesidesep: 'columnsep',
  capbesidePosition: 'left', capbesideVertical: 'bottom',
  facing: false, floatHaslist: false, doublefloataswide: false,
  margins: 'centering', objectset: 'centering', capbesideframe: false,
});

function emptyConfig() {
  return {
    loaded: false, options: [], loads: [], rawDeclarations: [],
    style: DEFAULTS.style, capposition: DEFAULTS.capposition,
    captionskip: DEFAULTS.captionskip,
    footskip: DEFAULTS.footskip, footnoterule: DEFAULTS.footnoterule,
    frulemax: DEFAULTS.frulemax,
    floatrowsep: DEFAULTS.floatrowsep, capbesidesep: DEFAULTS.capbesidesep,
    capbesideposition: {horizontal: DEFAULTS.capbesidePosition, vertical: DEFAULTS.capbesideVertical},
    facing: DEFAULTS.facing, floatHaslist: DEFAULTS.floatHaslist,
    doublefloataswide: DEFAULTS.doublefloataswide,
    margins: DEFAULTS.margins, objectset: DEFAULTS.objectset,
    capbesideframe: DEFAULTS.capbesideframe,
    font: emptyFont(), opaqueOptions: [], diagnostics: [], opaque: false,
  };
}

function applyCapbesidePosition(config, value) {
  const parts = readOptionList(unwrap(value)).map(entry => String(entry.key ?? '').trim());
  let changed = false;
  for (const part of parts) {
    const lower = part.toLowerCase();
    if (H_POSITIONS.has(lower)) { config.capbesideposition.horizontal = lower; changed = true; }
    else if (V_POSITIONS.has(lower)) { config.capbesideposition.vertical = lower; changed = true; }
    else if (part) config.diagnostics.push('unknown-floatrow-capbesideposition:' + part);
  }
  if (!changed && !parts.length)
    config.diagnostics.push('empty-floatrow-capbesideposition');
}

function applyOption(config, option) {
  const key = String(option.key ?? '').trim();
  const lower = key.toLowerCase();
  const value = option.value === null ? null : unwrap(option.value);
  if (!key) return;
  config.options.push(option.semantic);
  if (lower === 'font') applyFont(config.font, option.value, config.diagnostics);
  else if (lower === 'captionskip') config.captionskip = value ?? DEFAULTS.captionskip;
  else if (lower === 'footskip') config.footskip = value ?? DEFAULTS.footskip;
  else if (lower === 'footnoterule') {
    if (FOOT_RULES.has(value)) config.footnoterule = value;
    else config.diagnostics.push('unknown-floatrow-footnoterule:' + (value ?? ''));
  } else if (lower === 'floatrowsep') config.floatrowsep = value ?? DEFAULTS.floatrowsep;
  else if (lower === 'capbesidesep') config.capbesidesep = value ?? DEFAULTS.capbesidesep;
  else if (lower === 'capbesideposition') applyCapbesidePosition(config, option.value ?? '');
  else if (lower === 'facing') config.facing = bool(option.value);
  else if (lower === 'floathaslist') config.floatHaslist = bool(option.value);
  else if (lower === 'doublefloataswide') config.doublefloataswide = bool(option.value);
  else if (lower === 'margins') {
    if (MARGINS.has(value)) config.margins = value;
    else config.diagnostics.push('unknown-floatrow-margins:' + (value ?? ''));
  } else if (lower === 'objectset' || lower === 'justification') {
    if (OBJECT_SETS.has(value)) config.objectset = value;
    else config.diagnostics.push('unknown-floatrow-objectset:' + (value ?? ''));
  } else if (lower === 'capbesideframe') config.capbesideframe = bool(option.value);
  else if (lower === 'style') {
    if (STYLES.has(value)) {
      config.style = value;
      if (/^plaintop$/i.test(value)) config.capposition = 'above';
      else if (/^plain$/i.test(value)) config.capposition = 'below';
    } else config.diagnostics.push('unknown-floatrow-style:' + (value ?? ''));
  } else if (lower === 'capposition' || lower === 'position') {
    if (/^(?:top|above)$/i.test(value ?? '')) config.capposition = 'above';
    else if (/^(?:bottom|below)$/i.test(value ?? '')) config.capposition = 'below';
    else if (/^beside$/i.test(value ?? '')) config.capposition = 'beside';
    else config.diagnostics.push('unknown-floatrow-capposition:' + (value ?? ''));
  } else if (lower === 'frulemax') config.frulemax = value ?? DEFAULTS.frulemax;
  else {
    config.opaqueOptions.push(option.semantic || option.raw || key);
    config.diagnostics.push('unknown-floatrow-option:' + key);
  }
}

const UNSUPPORTED_SETUP_KEYS = new Set(['framestyle', 'frameset', 'framefit', 'framearound',
  'precode', 'rowprecode', 'midcode', 'postcode', 'rowpostcode', 'colorframeset',
  'floatwidth', 'capbesidewidth', 'heightadjust', 'valign', 'rowfill', 'footposition',
  'footfont', 'precode*', 'colorframeset*']);
const LITERAL_SETUP_STYLES = new Set(['plain', 'plaintop', 'default']);

// A literal \floatsetup declaration is preserved as configuration. Dynamic
// values, frame/rules and new macros cannot be reduced to the shared AST, so
// they make the row opaque instead of being half-applied.
function scanFloatsetups(config, source) {
  const text = String(source ?? '');
  for (const token of sourceStructure(text)) {
    if (token.kind !== 'command' || token.value !== '\\floatsetup') continue;
    let cursor = trivia(text, token.end);
    if (text[cursor] === '[') {
      const scope = group(text, cursor, '[', ']');
      if (!scope) { config.opaque = true; continue; }
      cursor = trivia(text, scope.end);
    }
    if (text[cursor] !== '{') { config.opaque = true; continue; }
    const body = group(text, cursor);
    if (!body) { config.opaque = true; continue; }
    for (const option of readOptionList(body.value)) {
      if (!option.semantic) continue;
      if (/[\\#]/.test(option.semantic)) { config.opaque = true; continue; }
      const key = String(option.key ?? '').trim().toLowerCase();
      const value = option.value === null ? null : unwrap(option.value);
      if (UNSUPPORTED_SETUP_KEYS.has(key)) { config.opaque = true; continue; }
      if (key === 'style' && !LITERAL_SETUP_STYLES.has(value ?? '')) {
        config.opaque = true;
        continue;
      }
      if (key === 'style') {
        config.style = value;
        config.capposition = value === 'plaintop' ? 'above' : 'below';
      } else if (key === 'capposition' || key === 'position') {
        if (/^(?:top|above)$/i.test(value ?? '')) config.capposition = 'above';
        else if (/^(?:bottom|below)$/i.test(value ?? '')) config.capposition = 'below';
      }
    }
  }
}

function packageOptionSources(packages) {
  if (!Array.isArray(packages)) return null;
  return packages
    .filter(entry => entry?.name === 'floatrow')
    .flatMap(entry => Array.isArray(entry.options) ? entry.options : []);
}

export function floatrowConfiguration(preamble = '', {engine = 'xelatex', packages = null, source = null} = {}) {
  const config = emptyConfig();
  let optionSources = null;
  let loads = [];
  if (Array.isArray(packages)) {
    const floatrowPackages = packages.filter(entry => entry?.name === 'floatrow');
    config.loaded = floatrowPackages.length > 0;
    optionSources = packageOptionSources(floatrowPackages);
    loads = floatrowPackages.map(entry => ({
      name: 'floatrow', optionsRaw: (entry.options ?? []).join(','),
      options: (entry.options ?? []).map(String),
    }));
  } else {
    const configuration = packageConfiguration(preamble, {engine});
    const floatrowPackages = configuration.packages.filter(entry => entry.name === 'floatrow');
    config.loaded = floatrowPackages.length > 0;
    loads = floatrowPackages.flatMap(entry => entry.loads.map(load => ({
      name: 'floatrow', optionsRaw: load.optionsRaw,
      options: load.options.map(option => option.semantic),
    })));
    optionSources = loads.map(load => load.optionsRaw);
  }
  config.loads = loads;
  config.rawDeclarations = loads.map(load => '\\usepackage' +
    (load.optionsRaw ? '[' + load.optionsRaw + ']' : '') + '{floatrow}');
  for (const source of optionSources ?? []) {
    for (const option of readOptionList(String(source ?? ''))) {
      if (!option.semantic) continue;
      applyOption(config, option);
    }
  }
  const setupSource = source ?? (Array.isArray(packages) ? '' : preamble);
  if (setupSource) scanFloatsetups(config, setupSource);
  config.opaque = config.opaque || config.opaqueOptions.length > 0 ||
    (config.loaded && config.diagnostics.some(message =>
      /^unknown-floatrow-(?:style|footnoterule|margins|objectset|capposition)/.test(message)));
  return config;
}

// At most one `\usepackage` load of floatrow takes effect; a second option list
// is an option clash reported by packageConfiguration, not a merge. The model
// above therefore reads all recorded load lists in declaration order, which is
// what the user's source actually asks for.

export function floatrowLoaded(preamble = '', options = {}) {
  return floatrowConfiguration(preamble, options).loaded;
}

// floatrow's default `facing=no` makes inside/outside equivalent to left/right.
// `facing=yes` only changes the result when the document is twoside. The page
// parity is the final physical page, never a document-flow guess.
export function floatrowCapbesideSide(config, {twoside = false, oddPage = true} = {}) {
  const position = config?.capbesideposition?.horizontal ?? 'left';
  if (position === 'left' || position === 'right') return position;
  const facing = Boolean(config?.facing) && twoside;
  const odd = Boolean(oddPage);
  if (!facing) return position === 'outside' ? 'right' : 'left';
  if (position === 'inside') return odd ? 'left' : 'right';
  return odd ? 'right' : 'left';
}

export function floatrowCapbesideVertical(config) {
  const vertical = config?.capbesideposition?.vertical ?? 'bottom';
  return V_POSITIONS.has(vertical) ? vertical : 'bottom';
}

// Separator values keep their TeX names. `px` is only a derived presentation
// hint for the browser; the raw spelling remains authoritative.
export function floatrowSeparator(name, {em = 16, columnsep = null} = {}) {
  const raw = String(name ?? '').trim() || 'columnsep';
  if (raw === 'none') return {raw, px: 0, flexible: false, em: 0};
  if (raw === 'quad') return {raw, px: em, flexible: false, em: 1};
  if (raw === 'qquad') return {raw, px: 2 * em, flexible: false, em: 2};
  if (raw === 'columnsep') return {raw, px: Number.isFinite(columnsep) ? columnsep : null,
    flexible: false, em: Number.isFinite(columnsep) && em > 0 ? columnsep / em : null};
  if (raw === 'hfil' || raw === 'hfill' || raw === 'fill' || raw === 'fil')
    return {raw, px: null, flexible: true, em: null};
  return {raw, px: null, flexible: null, em: null};
}

// Evaluate only the registered footskip expressions. A literal length is
// returned in its authored unit; a factor of \skip\footins (or \footins) is
// applied to the supplied register value without changing the source spelling.
export function floatrowFootskip(value, {footins = null} = {}) {
  const raw = String(value ?? '').trim();
  const expression = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))?\s*\\skip\s*\\(?:footins|@mpfootins)$/.exec(raw) ??
    /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))?\s*\\(?:footins|@mpfootins)$/.exec(raw);
  if (expression) {
    const factor = expression[1] === undefined ? 1 : Number(expression[1]);
    return {raw, kind: 'footins-factor', factor,
      px: Number.isFinite(footins) ? factor * footins : null};
  }
  const literal = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(pt|bp|pc|in|cm|mm)$/.exec(raw);
  if (literal) {
    const unit = literal[2];
    const pt = Number(literal[1]) * ({pt: 1, bp: 72.27 / 72, pc: 12,
      in: 72.27, cm: 72.27 / 2.54, mm: 72.27 / 25.4})[unit];
    return {raw, kind: 'length', pt, css: Number(literal[1]) + unit};
  }
  return {raw, kind: 'expression', factor: null, px: null};
}

// Footnote rule widths from floatrow's own definitions. `normal` and `limited`
// use 0.4\columnwidth; `limited` caps that at \frulemax (1in by default) and
// `fullsize` uses the full current text width.
export function floatrowFootnoterule(config, {columnWidth = 0, textWidth = 0, frulemax = 96} = {}) {
  const rule = config?.footnoterule ?? 'normal';
  if (rule === 'none') return {rule, width: 0, raw: 'none'};
  if (rule === 'fullsize') return {rule, width: Number(textWidth) || 0, raw: 'fullsize'};
  const base = 0.4 * (Number(columnWidth) || 0);
  if (rule === 'limited') return {rule, width: Math.min(base, Number(frulemax) || 0), raw: 'limited'};
  return {rule, width: base, raw: 'normal'};
}

// capbesideframe aligns the caption with the outside of the frame. The frame
// therefore contributes its rule and separation to the aligned box extent.
export function floatrowFrameExtent({fboxrule = 0.4 * 96 / 72.27, fboxsep = 3 * 96 / 72.27} = {}) {
  const rule = Number(fboxrule) || 0;
  const sep = Number(fboxsep) || 0;
  return {rule, sep, horizontal: 2 * (rule + sep), vertical: 2 * (rule + sep)};
}

export function floatrowFontScale(config) {
  const size = config?.font?.size;
  return ({scriptsize: 0.7, footnotesize: 0.8, small: 0.9, normalsize: 1,
    large: 1.2, Large: 1.44, normal: 1})[size] ?? null;
}

// Side-caption geometry uses the same two-minipage model as sidecap, but the
// separation comes from capbesidesep and a frame may consume part of the box.
// `objectWidth` is the natural object width in CSS pixels.
export function floatrowSidecapLayout(config, {
  twoside = false, oddPage = true, textWidth = 0, columnWidth = 0,
  marginparWidth = 0, marginparSep = 0, objectWidth = 0, relWidth = 1,
  em = 16, columnsep = null,
} = {}) {
  const totalText = Number(textWidth) || 0;
  const column = Number(columnWidth) || totalText;
  const object = Number(objectWidth) > 0 ? Number(objectWidth) : column;
  const separator = floatrowSeparator(config?.capbesidesep, {em, columnsep});
  const sep = separator.px ?? 0;
  const rawFraction = relWidth === null || relWidth === undefined || String(relWidth).trim() === ''
    ? 1 : Number(relWidth);
  const fraction = Number.isFinite(rawFraction) && rawFraction >= 0 ? rawFraction : 1;
  let bodyWidth = object;
  let captionWidth = fraction * bodyWidth;
  let frame = 0;
  if (config?.capbesideframe) {
    const extent = floatrowFrameExtent({fboxrule: em * 0.025, fboxsep: em * 0.19});
    frame = extent.horizontal;
    bodyWidth += frame;
  }
  if (bodyWidth + captionWidth + sep > totalText && totalText > 0)
    captionWidth = Math.max(0, totalText - bodyWidth - sep);
  const side = floatrowCapbesideSide(config, {twoside, oddPage});
  const vertical = floatrowCapbesideVertical(config);
  return {
    side,
    vertical,
    captionSide: side,
    captionOrder: side === 'left' ? 0 : 1,
    bodyWidth,
    captionWidth,
    totalWidth: bodyWidth + captionWidth + sep,
    separation: sep,
    separator: separator.raw,
    frame,
    capbesideframe: Boolean(config?.capbesideframe),
    fontScale: floatrowFontScale(config),
    objectset: config?.objectset ?? 'centering',
    margins: config?.margins ?? 'centering',
    label: null,
  };
}

// Horizontal/vertical alignment names from floatrow's objectset/margins.
export function floatrowAlignment(config, target = 'object', {side = 'right'} = {}) {
  const value = target === 'margins' ? config?.margins : config?.objectset;
  if (value === 'centering') return 'center';
  if (value === 'raggedright' || value === 'RaggedRight') return 'left';
  if (value === 'raggedleft') return 'right';
  if (value === 'justified') return 'justify';
  if (value === 'hangleft' || value === 'hanginside') return 'left';
  if (value === 'hangright' || value === 'hangoutside') return 'right';
  return target === 'margins' ? 'center' : null;
}

// Row geometry: available width is divided into the declared number of columns
// after subtracting the separators. This mirrors \Xhsize/\FBwd without turning
// the authored row/column option into a fixed CSS width.
export function floatrowColumns(config, {
  columns = 2, textWidth = 0, em = 16, columnsep = null,
} = {}) {
  const count = Math.max(1, Number.parseInt(String(columns), 10) || 2);
  const separator = floatrowSeparator(config?.floatrowsep, {em, columnsep});
  const sep = separator.px ?? 0;
  const width = Math.max(0, (Number(textWidth) || 0) - sep * (count - 1));
  return {
    columns: count,
    separator: separator.raw,
    separation: sep,
    columnWidth: count > 0 ? width / count : width,
    totalWidth: Number(textWidth) || 0,
  };
}

export const floatrowDefaults = DEFAULTS;
