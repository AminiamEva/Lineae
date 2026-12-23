// Step 8 list model: \tableofcontents, \listoffigures and \listoftables share
// one entry model. Automatic headings keep their toc-depth filter, automatic
// figure/table entries reuse the 1E numbering/anchors from documentNumbers, and
// explicit \addcontentsline entries stay explicit source records. Rendering and
// CSS are intentionally untouched.
import { headingOutline } from './heading-numbering.mjs';
import { counterProfile, classDeclaration } from './counter-profile.mjs';
import { documentNumbers } from './document-numbering.mjs';
import { subfigureConfiguration } from './subfigure-model.mjs';
import { floatTypeConfiguration } from './table-floats.mjs';
import { declaredPackages, packageDeclarations, readOptionList } from './packages.mjs';
import { resolveChineseProfile } from './chinese-profile.mjs';
import {
  appendixConfiguration, endnotesConfiguration, isAppendixEnvironmentNode,
  appendixEnvironmentsInSource, expandDocumentNames, createEndnoteState, scanEndnotes,
} from './appendix-package.mjs';

const DEPTH = { book: -2, part: -1, chapter: 0, section: 1, subsection: 2, subsubsection: 3, paragraph: 4, subparagraph: 5 };
// Figure/table list levels follow the standard \l@figure / \l@table dotted
// depth. Sub-levels are only meaningful when a package (tocloft/subfig) defines
// them, but keeping the names lets \addcontentsline{lof}{subfigure} be modelled.
const FLOAT_DEPTH = { figure: 1, table: 1, algorithm: 1, subfigure: 2, subtable: 2 };
const LIST_FILES = new Set(['toc', 'lof', 'lot', 'loa']);

function readGroup(text, start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}' && --depth === 0) return { value: text.slice(start + 1, index), end: index + 1 };
  }
  return null;
}

function stripTex(value) {
  return String(value ?? '')
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function leaderGlyph(value) {
  const text = String(value ?? '').trim();
  const glyphs = {
    textperiodcentered: '·', cdot: '·', bullet: '•', textbullet: '•',
    ast: '*', textasteriskcentered: '*', star: '⋆',
  };
  const macro = /^\\([a-zA-Z@]+)\s*$/.exec(text)?.[1];
  return macro && glyphs[macro] ? glyphs[macro] : stripTex(text) || '.';
}

function splitNumberLine(value) {
  const source = String(value ?? '');
  const match = /\\numberline\b/.exec(source);
  if (!match) return { number: '', text: source, prefix: '', numbered: false };
  let cursor = match.index + match[0].length;
  while (/\s/.test(source[cursor] ?? '')) cursor++;
  const group = readGroup(source, cursor);
  if (!group) return { number: '', text: source, prefix: '', numbered: false };
  return {
    number: group.value.trim(),
    text: source.slice(group.end),
    prefix: source.slice(0, match.index),
    numbered: true,
  };
}

function readCommandGroups(source, command) {
  const groups = [];
  let index = source.indexOf(command);
  while (index >= 0) {
    let cursor = index + command.length;
    if (source[cursor] === '*') cursor++;
    const skip = () => { while (/\s/.test(source[cursor] ?? '')) cursor++; };
    const next = () => { skip(); const group = readGroup(source, cursor); if (!group) return null; cursor = group.end; return group.value; };
    const file = next();
    const level = next();
    const text = next();
    if (file !== null && level !== null && text !== null) groups.push({ file: file.trim(), level: level.trim(), text });
    index = source.indexOf(command, index + command.length);
  }
  return groups;
}

function readAddToContents(source) {
  const items = [];
  const pattern = /\\addtocontents\b/g;
  let match;
  while ((match = pattern.exec(source))) {
    let cursor = match.index + match[0].length;
    const skip = () => { while (/\s/.test(source[cursor] ?? '')) cursor++; };
    skip();
    const file = readGroup(source, cursor);
    if (!file) continue;
    cursor = file.end;
    skip();
    const body = readGroup(source, cursor);
    if (!body) continue;
    items.push({ file: file.value.trim(), body: body.value });
  }
  return items;
}

function defaultDepth(profile, kind) {
  if (kind === 'toc') return profile.tocdepth;
  if (kind === 'lof') return profile.lofdepth ?? 1;
  if (kind === 'lot') return profile.lotdepth ?? 1;
  return profile.loadepth ?? 1;
}

function readDepthDirective(latex) {
  const limits = {};
  const match = /\\setcounter\s*\{(tocdepth|lofdepth|lotdepth|loadepth)\}\s*\{(-?\d+)\}/.exec(String(latex ?? ''));
  if (match) limits[{ tocdepth: 'toc', lofdepth: 'lof', lotdepth: 'lot', loadepth: 'loa' }[match[1]]] = Number(match[2]);
  return limits;
}

function automaticHeadingEntries(outline, tocDepth, { ctexClass = false } = {}) {
  return outline.filter(item => item.toc && item.depth <= tocDepth).map(item => ({
    ...item,
    explicit: false,
    kind: 'heading',
    // The TOC writes \numberline, not the body label ("Chapter 1"). ctex puts
    // its own chapter string (\CTEXthechapter, e.g. 第一章) into that slot.
    // Sections follow the same slot, so numbers=endperiod's dot reaches them.
    displayLabel: item.command === 'part' || (item.command === 'chapter' && ctexClass)
      ? item.displayLabel : (item.displayNumber ?? item.number),
    tocText: item.tocText ?? item.shortTitle ?? item.text,
    anchor: item.number ? `${item.appendix && item.command === 'chapter' ? 'appendix' : item.command}.${item.number}` : null,
  }));
}

function readOptionalGroup(text, start) {
  if (text[start] !== '[') return null;
  let depth = 0, braces = 0;
  for (let index = start + 1; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') { braces++; continue; }
    if (text[index] === '}') { braces = Math.max(0, braces - 1); continue; }
    if (braces) continue;
    if (text[index] === '[') depth++;
    else if (text[index] === ']' && depth-- === 0) return { value: text.slice(start + 1, index), end: index + 1 };
  }
  return null;
}

// Step 9: titletoc / tocloft / tocdata entry semantics. The CTAN sources
// (titlesec/titletoc.sty, tocloft.sty, tocdata.sty) define the signatures
// parsed below; nothing here guesses an argument order.
function stripTocComments(source) {
  return String(source ?? '').replace(/\\[\\%]|%[^\r\n]*/g, match => match.startsWith('%') ? '' : match);
}
function skipTexSpace(text, index) {
  while (index < text.length && /\s/.test(text[index])) index++;
  return index;
}
const TEX_LENGTH = /^(-?(?:\d+(?:\.\d*)?|\.\d+))\s*([A-Za-z]+)$/;
const TEX_PT_PER_UNIT = { pt: 1, pc: 12, 'in': 72.27, cm: 72.27 / 2.54, mm: 72.27 / 25.4, bp: 72.27 / 72, dd: 1238 / 1157, cc: 12 * 1238 / 1157, ex: 4.3, em: 10 };
function texLength(value) {
  if (value == null) return null;
  let text = String(value).trim().replace(/^\{([\s\S]*)\}$/, '$1').trim();
  if (!text) return null;
  if (text === '\\z@') text = '0pt';
  if (text === '\\z@skip') text = '0pt';
  const match = TEX_LENGTH.exec(text);
  if (!match) return null;
  const unit = match[2].toLowerCase();
  if (!(unit in TEX_PT_PER_UNIT) && unit !== 'sp') return null;
  let number = Number(match[1]);
  if (!Number.isFinite(number)) return null;
  let cssUnit = unit;
  if (unit === 'sp') { number /= 65536; cssUnit = 'pt'; }
  if (!(cssUnit in { pt: 1, pc: 1, 'in': 1, cm: 1, mm: 1, bp: 1, dd: 1, cc: 1, ex: 1, em: 1 })) return null;
  return { raw: text, unit: cssUnit, number, css: `${number}${cssUnit}` };
}
function lengthEm(value) {
  const length = texLength(value);
  if (!length) return null;
  if (length.unit === 'em') return length.number;
  if (length.unit === 'ex') return length.number * 0.43;
  const pt = length.number * TEX_PT_PER_UNIT[length.unit];
  return pt / 10;
}
function numberValue(value) {
  const text = String(value ?? '').trim().replace(/^\{|\}$/g, '');
  const number = Number.parseFloat(text);
  return Number.isFinite(number) ? number : null;
}
const CFT_KEY_LEVEL = {
  part: 'part', chap: 'chapter', sec: 'section', subsec: 'subsection',
  subsubsec: 'subsubsection', para: 'paragraph', subpara: 'subparagraph',
  fig: 'figure', subfig: 'subfigure', tab: 'table', subtab: 'subtable',
};
const CFT_NAME_KEY = {
  'chapter': 'chap', 'section': 'sec', 'subsection': 'subsec', 'subsubsection': 'subsubsec',
  'paragraph': 'para', 'subparagraph': 'subpara', 'figure': 'fig', 'subfigure': 'subfig',
  'table': 'tab', 'subtable': 'subtab', 'part': 'part',
};
function cftKey(value) {
  const text = String(value ?? '').trim().replace(/^\{|\}$/g, '');
  const named = /^\\(cft[a-z]+name)$/.exec(text);
  if (named) return cftKey(named[1].replace(/^cft/, '').replace(/name$/, ''));
  if (text.startsWith('\\cft') && text.endsWith('name')) {
    return CFT_NAME_KEY[text.slice(4, -4)] ?? text.slice(4, -4);
  }
  const plain = text.replace(/^\\/, '');
  return CFT_NAME_KEY[plain] ?? (plain in CFT_KEY_LEVEL ? plain : null);
}
function cftLevel(key) {
  return CFT_KEY_LEVEL[key] ?? null;
}
function makeLevelStyle(name) {
  return {
    name, left: null, indent: null, labelWidth: null, numwidth: null,
    above: null, below: null, numbered: null, numberless: null, filler: null,
    pageFormat: null, pageNumbers: true, leader: { type: 'dots', dot: '.', advanceEm: null, sepEm: null, measureDot: true },
    dotsep: null, beforeSkip: null, penalty: null, inline: false, separator: null, begin: null, end: null,
  };
}
function ensureLevel(style, name) {
  if (!name) return null;
  style.levels[name] ??= makeLevelStyle(name);
  return style.levels[name];
}
function readLeader(filler, fallbackDot) {
  const text = String(filler ?? '');
  const dot = fallbackDot || '.';
  if (/\\(?:cft)?dotfill\b/.test(text) && /\\cftnodots\b/.test(text)) {
    return { type: 'none', dot, advanceEm: null, sepEm: null, measureDot: false };
  }
  const tile = /\\titlerule\s*\*\s*(?:\[([^\]]*)\])?\s*\{([\s\S]*?)\}/.exec(text);
  if (tile) {
    const advance = tile[1] == null ? null : lengthEm(tile[1]);
    return { type: 'dots', dot: stripTex(tile[2]) || dot, advanceEm: advance, sepEm: null, measureDot: advance == null };
  }
  if (/\\titlerule\b/.test(text)) return { type: 'rule', dot: null, advanceEm: null, sepEm: null, measureDot: false };
  const dotfill = /\\dotfill\b/.test(text);
  if (dotfill) return { type: 'dots', dot, advanceEm: null, sepEm: null, measureDot: true };
  if (/\\cftdotfill\b/.test(text)) return { type: 'dots', dot, advanceEm: null, sepEm: null, measureDot: true };
  if (/\\hfill\b/.test(text) && !/\\hbox|\\makebox|\./.test(text)) {
    return { type: 'none', dot: null, advanceEm: null, sepEm: null, measureDot: false };
  }
  return { type: 'none', dot: null, advanceEm: null, sepEm: null, measureDot: false };
}
function readContentsLabel(code) {
  const match = /\\contentslabel\s*(?:\[([^\]]*)\])?\s*\{([\s\S]*?)\}/.exec(String(code ?? ''));
  if (!match) return { width: null, format: null };
  return { width: texLength(match[2]), format: match[1] ?? null };
}
function readContentsPage(code) {
  const match = /\\contentspage\b\s*(?:\[([^\]]*)\])?/.exec(String(code ?? ''));
  if (!match) return { present: false, format: null };
  return { present: true, format: match[1] ?? null };
}
function readContentsMargin(code) {
  const match = /\\contentsmargin\b\s*(?:\[([^\]]*)\])?\s*\{([\s\S]*?)\}/.exec(String(code ?? ''));
  if (!match) return null;
  return { correction: texLength(match[1]), right: texLength(match[2]) };
}
function applyContentsMargin(level, code) {
  const margin = readContentsMargin(code);
  if (!margin) return;
  if (margin.right) {
    level.pageWidth = margin.right.css;
    level.pageWidthEm = lengthEm(margin.right.raw);
    // \ttl@margin sets both \@pnumwidth and \rightskip to the same value.
    level.rightMargin = margin.right.css;
  }
  if (margin.correction) level.pageCorrection = margin.correction.css;
}
function verticalSpace(code) {
  const match = /\\vspace\*?\s*(?:\[[^\]]*\])?\s*\{([\s\S]*?)\}|\\addvspace\s*\{([\s\S]*?)\}/.exec(String(code ?? ''));
  if (!match) return null;
  return texLength(match[1] ?? match[2])?.css ?? null;
}
function applyTitletocLevel(level, config) {
  if (config.left) level.left = config.left.css;
  if (config.above != null) { level.above = config.above; level.aboveCss = verticalSpace(config.above); }
  if (config.below != null) { level.below = config.below; level.belowCss = verticalSpace(config.below); }
  if (config.inline) {
    level.inline = true;
    level.separator = config.separator ?? '';
    level.begin = config.begin ?? '';
    level.end = config.end ?? '';
  }
  if (config.numbered != null) {
    level.numbered = config.numbered;
    const label = readContentsLabel(config.numbered);
    if (label.width) { level.labelWidth = label.width.css; level.labelWidthEm = lengthEm(label.width.raw); }
    if (label.format != null) level.labelFormat = label.format;
    applyContentsMargin(level, config.numbered);
  }
  if (config.numberless != null) {
    level.numberless = config.numberless;
    applyContentsMargin(level, config.numberless);
  }
  if (config.below) applyContentsMargin(level, config.below);
  if (config.filler != null) {
    level.filler = config.filler;
    const page = readContentsPage(config.filler);
    level.pageNumbers = page.present;
    if (page.format != null) level.pageFormat = page.format;
    level.leader = readLeader(config.filler, style_dot_placeholder);
    if (config.filler.includes('\\contentsmargin')) applyContentsMargin(level, config.filler);
  }
}
// `readLeader` needs the configured \cftdot; the placeholder is replaced after
// the tocloft/cftdot scan (see applyDotChar below).
let style_dot_placeholder = '.';
function parseTitletoc(source, style) {
  const text = stripTocComments(source);
  const title = /\\titlecontents(?![A-Za-z@])/g;
  let match;
  while ((match = title.exec(text))) {
    let cursor = match.index + match[0].length;
    let star = false;
    if (text[cursor] === '*') { star = true; cursor++; }
    cursor = skipTexSpace(text, cursor);
    const levelGroup = readGroup(text, cursor);
    if (!levelGroup) continue;
    cursor = levelGroup.end;
    cursor = skipTexSpace(text, cursor);
    const leftGroup = readOptionalGroup(text, cursor);
    if (leftGroup) cursor = leftGroup.end;
    cursor = skipTexSpace(text, cursor);
    const above = readGroup(text, cursor); if (!above) continue; cursor = above.end;
    const numbered = readGroup(text, skipTexSpace(text, cursor)); if (!numbered) continue; cursor = numbered.end;
    const numberless = readGroup(text, skipTexSpace(text, cursor)); if (!numberless) continue; cursor = numberless.end;
    const filler = readGroup(text, skipTexSpace(text, cursor)); if (!filler) continue; cursor = filler.end;
    let below = null, separator = null, begin = null, end = null;
    if (!star) {
      const belowGroup = readOptionalGroup(text, skipTexSpace(text, cursor));
      if (belowGroup) { below = belowGroup.value; cursor = belowGroup.end; }
    } else {
      const options = [];
      let next = readOptionalGroup(text, skipTexSpace(text, cursor));
      while (next && options.length < 3) { options.push(next.value); cursor = next.end; next = readOptionalGroup(text, skipTexSpace(text, cursor)); }
      if (options.length === 1) separator = options[0];
      else if (options.length === 2) { separator = options[0]; end = options[1]; }
      else if (options.length === 3) { begin = options[0]; separator = options[1]; end = options[2]; }
    }
    const level = ensureLevel(style, levelGroup.value.trim());
    if (!level) continue;
    applyTitletocLevel(level, {
      left: leftGroup ? texLength(leftGroup.value) : null,
      above: above.value, below, numbered: numbered.value, numberless: numberless.value,
      filler: filler.value, inline: star, separator, begin, end,
    });
    title.lastIndex = cursor;
  }
  const dotted = /\\dottedcontents(?![A-Za-z@])/g;
  while ((match = dotted.exec(text))) {
    let cursor = match.index + match[0].length;
    if (text[cursor] === '*') cursor++;
    cursor = skipTexSpace(text, cursor);
    const levelGroup = readGroup(text, cursor); if (!levelGroup) continue; cursor = levelGroup.end;
    cursor = skipTexSpace(text, cursor);
    const leftGroup = readOptionalGroup(text, cursor); if (leftGroup) cursor = leftGroup.end;
    cursor = skipTexSpace(text, cursor);
    const above = readGroup(text, cursor); if (!above) continue; cursor = above.end;
    const labelWidth = readGroup(text, skipTexSpace(text, cursor)); if (!labelWidth) continue; cursor = labelWidth.end;
    const leaderWidth = readGroup(text, skipTexSpace(text, cursor)); if (!leaderWidth) continue;
    const level = ensureLevel(style, levelGroup.value.trim());
    if (!level) continue;
    const width = lengthEm(labelWidth.value);
    const leader = lengthEm(leaderWidth.value);
    applyTitletocLevel(level, {
      left: leftGroup ? texLength(leftGroup.value) : null,
      above: above.value, below: null,
      numbered: `\\contentslabel{${labelWidth.value}}`,
      numberless: `\\hspace*{-${labelWidth.value}}`,
      filler: `\\titlerule*[${leaderWidth.value}]{.}\\contentspage`,
      inline: false, separator: null, begin: null, end: null,
    });
    level.labelWidth = labelWidth.value.trim();
    level.labelWidthEm = width;
    level.leader = { type: 'dots', dot: style.dot, advanceEm: leader, sepEm: null, measureDot: leader == null };
    dotted.lastIndex = cursor;
  }
  const margin = /\\contentsmargin(?![A-Za-z@])/g;
  while ((match = margin.exec(text))) {
    let cursor = skipTexSpace(text, match.index + match[0].length);
    const correction = readOptionalGroup(text, cursor);
    if (correction) cursor = correction.end;
    const right = readGroup(text, skipTexSpace(text, cursor));
    if (!right) continue;
    style.pageWidth = right.value.trim();
    style.pageWidthEm = lengthEm(right.value);
    style.pageWidthCss = texLength(right.value)?.css ?? style.pageWidth;
    if (correction) style.pageCorrection = correction.value.trim();
    margin.lastIndex = right.end;
  }
}
function tocloftLeader(level, style) {
  const sep = (level.dotsep ?? style.dotsep ?? 4.5) / 9;
  const none = { type: 'none', dot: null, advanceEm: null, sepEm: null, measureDot: false };
  if (level.pageNumberOff) return none;
  const code = level.leaderCode;
  if (code != null) {
    if (/\\cftnodots\b/.test(code)) return none;
    if (/\\titlerule\b/.test(code)) return { type: 'rule', dot: null, advanceEm: null, sepEm: null, measureDot: false };
    if (/\\cftdotfill\b/.test(code) || /\\dotfill\b/.test(code)) {
      return { type: 'dots', dot: style.dot, advanceEm: null, sepEm: sep, measureDot: true };
    }
    if (/\\hfill\b/.test(code) && !/\\hbox|\\makebox/.test(code)) return none;
    return readLeader(code, style.dot);
  }
  if (level.dotsep === Infinity) return none;
  if (level.dotsep != null) return { type: 'dots', dot: style.dot, advanceEm: null, sepEm: sep, measureDot: true };
  return level.defaultLeader ?? null;
}
function parseTocloft(source, style, { chapters }) {
  const text = stripTocComments(source);
  const dotMatch = /\\cftdot(?![A-Za-z@])\s*\{([\s\S]*?)\}/.exec(text);
  if (dotMatch) {
    style.dot = leaderGlyph(dotMatch[1]);
    style_dot_placeholder = style.dot;
  }
  for (const match of text.matchAll(/\\(?:re)?newcommand\*?\s*\{\s*\\cftdot\s*\}/g)) {
    const body = readGroup(text, skipTexSpace(text, match.index + match[0].length));
    if (body) { style.dot = leaderGlyph(body.value); style_dot_placeholder = style.dot; }
  }
  for (const match of text.matchAll(/\\cftdotsep(?![A-Za-z@])\s*\{([\s\S]*?)\}/g)) {
    const value = numberValue(match[1]);
    if (value != null) style.dotsep = value;
  }
  for (const match of text.matchAll(/\\(?:re)?newcommand\*?\s*\{\s*\\cftdotsep\s*\}/g)) {
    const body = readGroup(text, skipTexSpace(text, match.index + match[0].length));
    const value = body ? numberValue(body.value) : null;
    if (value != null) style.dotsep = value;
  }
  for (const match of text.matchAll(/\\cftsetpnumwidth\s*\{([\s\S]*?)\}/g)) {
    style.pageWidth = match[1].trim();
    style.pageWidthCss = texLength(match[1])?.css ?? match[1].trim();
    style.pageWidthEm = lengthEm(match[1]);
  }
  for (const match of text.matchAll(/\\cftsetrmarg\s*\{([\s\S]*?)\}/g)) {
    style.rightMargin = match[1].trim();
    style.rightMarginCss = texLength(match[1])?.css ?? match[1].trim();
    style.rightMarginEm = lengthEm(match[1]);
  }
  for (const match of text.matchAll(/\\cftsetindents\s*\{([\s\S]*?)\}\s*\{([\s\S]*?)\}\s*\{([\s\S]*?)\}/g)) {
    const key = cftKey(match[1]);
    const level = key ? ensureLevel(style, cftLevel(key)) : null;
    if (!level) continue;
    level.indent = match[2].trim();
    level.indentCss = texLength(match[2])?.css ?? match[2].trim();
    level.indentEm = lengthEm(match[2]);
    level.numwidth = match[3].trim();
    level.numwidthCss = texLength(match[3])?.css ?? match[3].trim();
    level.numwidthEm = lengthEm(match[3]);
    level.labelWidth = level.numwidth;
    level.labelWidthEm = level.numwidthEm;
  }
  const leader = /\\(?:re)?newcommand\*?\s*\{\s*\\cft([a-z]+)(leader|dotsep)\s*\}/g;
  for (const match of text.matchAll(leader)) {
    const key = match[1];
    const level = cftLevel(key) ? ensureLevel(style, cftLevel(key)) : null;
    if (!level) continue;
    let cursor = skipTexSpace(text, match.index + match[0].length);
    while (text[cursor] === '[') {
      const optional = readOptionalGroup(text, cursor);
      if (!optional) break;
      cursor = skipTexSpace(text, optional.end);
    }
    const body = readGroup(text, cursor);
    if (!body) continue;
    if (match[2] === 'dotsep') {
      const value = numberValue(body.value);
      if (value != null) level.dotsep = value;
      else if (/\\cftnodots\b/.test(body.value)) level.dotsep = Infinity;
      else level.dotsep = body.value.trim();
    } else {
      level.leaderCode = body.value;
    }
  }
  for (const match of text.matchAll(/\\setlength\s*\{\s*\\cftbefore([a-z]+)skip\s*\}\s*\{([\s\S]*?)\}/g)) {
    const level = cftLevel(match[1]) ? ensureLevel(style, cftLevel(match[1])) : null;
    if (!level) continue;
    level.beforeSkip = match[2].trim();
    level.beforeSkipCss = texLength(match[2])?.css ?? match[2].trim();
  }
  for (const match of text.matchAll(/\\cftpagenumbers(off|on)\s*\{([^}]*)\}/g)) {
    const key = cftKey(match[2]);
    const level = key ? ensureLevel(style, cftLevel(key)) : null;
    if (!level) continue;
    level.pageNumbers = match[1] === 'on';
    // \@cftpnumoff replaces the whole fillnum, so the leader disappears too.
    level.pageNumberOff = match[1] === 'off';
  }
  // tocloft replaces the class \l@ macros with its own defaults when loaded.
  if (style.packages.tocloft) {
    applyTocloftDefaults(style, chapters);
    for (const level of Object.values(style.levels)) level.leader = tocloftLeader(level, style);
  }
}
function applyTocloftDefaults(style, chapters) {
  const dot = style.dotsep ?? 4.5;
  const nodots = { type: 'none', dot: null, advanceEm: null, sepEm: null, measureDot: false };
  const dots = { type: 'dots', dot: style.dot, advanceEm: null, sepEm: dot / 9, measureDot: true };
  const set = (name, indent, numwidth, leader) => {
    const level = ensureLevel(style, name);
    if (level.indent == null) { level.indent = indent; level.indentCss = texLength(indent)?.css ?? indent; level.indentEm = lengthEm(indent); }
    if (level.numwidth == null) { level.numwidth = numwidth; level.numwidthCss = texLength(numwidth)?.css ?? numwidth; level.numwidthEm = lengthEm(numwidth); }
    if (level.labelWidth == null) { level.labelWidth = level.numwidth; level.labelWidthEm = level.numwidthEm; }
    level.defaultLeader ??= leader;
    level.defaultDotsep ??= leader.type === 'none' ? Infinity : dot;
  };
  if (style.kind === 'toc') {
    if (chapters) {
      set('part', '0em', '0em', nodots);
      set('chapter', '0em', '1.5em', nodots);
      set('section', '1.5em', '2.3em', dots);
      set('subsection', '3.8em', '3.2em', dots);
      set('subsubsection', '7em', '4.1em', dots);
      set('paragraph', '10em', '5em', dots);
      set('subparagraph', '12em', '6em', dots);
    } else {
      set('part', '0em', '0em', nodots);
      set('section', '0em', '1.5em', nodots);
      set('subsection', '1.5em', '2.3em', dots);
      set('subsubsection', '3.8em', '3.2em', dots);
      set('paragraph', '7em', '4.1em', dots);
      set('subparagraph', '10em', '5em', dots);
    }
  } else if (style.kind === 'lof') {
    set('figure', '1.5em', '2.3em', dots);
    set('subfigure', '3.8em', '2.5em', dots);
  } else {
    set('table', '1.5em', '2.3em', dots);
    set('subtable', '3.8em', '2.5em', dots);
  }
}
// tocbasic keys: every patch name the package knows (other spellings are
// ignored with a warning, e.g. the manual's singular listofigure), the
// accumulated enablepatch flags, and the caption keys added in 3.46. A bare
// tablecaptionabove means true. The chapter patch is only installed outside
// KOMA classes; current tocbasic aborts on it inside them instead of warning.
const TOCBASIC_PATCHES = ['all', 'starttoc', 'chapter', 'chapter*', 'listoffigures', 'listoftables', 'caption'];
const KOMA_CLASSES = /^scr(?:artcl|book|reprt|guide|lttr2)$/i;
export function tocbasicProfile(preamble = '') {
  const records = packageDeclarations(preamble).filter(record => record.name === 'tocbasic');
  const profile = {
    present: records.length > 0,
    patches: Object.fromEntries(TOCBASIC_PATCHES.map(name => [name, false])),
    unknown: [],
    tableCaptionAbove: null,
    komaClass: KOMA_CLASSES.test(classDeclaration(preamble).rawClassName),
    diagnostics: [],
  };
  for (const record of records) {
    if (record.opaque || !record.optionsRaw) continue;
    for (const option of readOptionList(record.optionsRaw)) {
      if (option.key === 'enablepatch' || option.key === 'disablepatch') {
        const enable = option.key === 'enablepatch';
        for (const name of String(option.value ?? '').replace(/[{}]/g, '').split(',')) {
          const patch = name.trim();
          if (!patch) continue;
          if (Object.hasOwn(profile.patches, patch)) profile.patches[patch] = enable;
          else profile.unknown.push({ name: patch, enable });
        }
      } else if (option.key === 'tablecaptionabove') {
        profile.tableCaptionAbove = option.value !== 'false';
      }
    }
  }
  if (profile.patches.chapter && profile.komaClass)
    profile.diagnostics.push({ reason: 'KOMA classes do not take the chapter patch; tocbasic aborts on it' });
  return profile;
}
export function resolveListStyle(preamble, kind = 'toc', { chapters = false } = {}) {
  const packages = declaredPackages(preamble);
  const style = {
    kind,
    packages: { titletoc: packages.has('titletoc'), tocloft: packages.has('tocloft'), tocdata: packages.has('tocdata') },
    tocbasic: tocbasicProfile(preamble),
    dot: '.',
    dotsep: 4.5,
    pageWidth: null,
    pageWidthCss: null,
    pageWidthEm: null,
    rightMargin: null,
    rightMarginCss: null,
    rightMarginEm: null,
    levels: {},
    diagnostics: [],
  };
  const source = stripTocComments(preamble);
  if (style.packages.tocloft) parseTocloft(source, style, { chapters });
  if (style.packages.titletoc) parseTitletoc(source, style, { chapters });
  // titletoc has precedence when both are loaded (tocdata refuses that pair);
  // \titlecontents calls always win over any earlier tocloft default.
  if (style.packages.tocloft && style.packages.titletoc) {
    style.diagnostics.push({ reason: 'titletoc and tocloft both loaded; titletoc TOC entries take precedence' });
  }
  return style;
}

// tocdata: \tocdata{file}{value} writes \settocdata{value} at the current
// position; the next \contentsline in that file consumes it. \settocdata may
// also appear directly inside \addtocontents{file}{...}.
export function readTocData(source) {
  const records = [];
  const text = String(source ?? '');
  for (const match of text.matchAll(/\\tocdata\s*\{([^{}]*)\}\s*\{/g)) {
    const file = match[1].trim();
    const group = readGroup(text, match.index + match[0].length - 1);
    if (!group) continue;
    if (file === 'toc' || file === 'lof' || file === 'lot' || file === 'loa') records.push({ file, value: group.value });
  }
  const add = /\\addtocontents\s*\{([^{}]*)\}\s*\{/g;
  for (const match of text.matchAll(add)) {
    const file = match[1].trim();
    const group = readGroup(text, match.index + match[0].length - 1);
    if (!group) continue;
    const set = /\\settocdata\s*\{([\s\S]*?)\}/.exec(group.value);
    if (set && (file === 'toc' || file === 'lof' || file === 'lot' || file === 'loa')) records.push({ file, value: set[1] });
  }
  return records;
}

function captionShortFromSource(source) {
  if (typeof source !== 'string') return null;
  const match = /\\caption\b\s*\*?\s*/g;
  let found;
  while ((found = match.exec(source))) {
    let cursor = found.index + found[0].length;
    while (/\s/.test(source[cursor] ?? '')) cursor++;
    const short = readOptionalGroup(source, cursor);
    if (short) return short.value;
    return null;
  }
  return null;
}

function algorithmCaptionText(node) {
  const attrs = node.attrs ?? {};
  if (!/^algorithm\*?$/.test(String(attrs.latexEnvironment ?? ''))) return null;
  const children = [];
  if (typeof node.forEach === 'function') node.forEach(child => children.push(child));
  else if (Array.isArray(node.content)) children.push(...node.content);
  for (const child of children) {
    if ((child.type?.name ?? child.type) !== 'paragraph' || !child.attrs?.algorithmCaption) continue;
    const parts = [];
    const walk = current => {
      const name = current.type?.name ?? current.type;
      if (name === 'text' || current.isText) { parts.push(current.text ?? ''); return; }
      if (name === 'math' && current.attrs?.latex != null) { parts.push('$' + current.attrs.latex + '$'); return; }
      if (name === 'hardBreak') { parts.push('\\\\'); return; }
      const nested = [];
      if (typeof current.forEach === 'function') current.forEach(item => nested.push(item));
      else if (Array.isArray(current.content)) nested.push(...current.content);
      for (const item of nested) walk(item);
    };
    walk(child);
    return parts.join('');
  }
  return attrs.caption ?? null;
}

function captionForNode(node) {
  const attrs = node.attrs ?? {};
  const algorithm = algorithmCaptionText(node);
  const long = algorithm !== null ? algorithm : (attrs.caption ?? '');
  const short = attrs.captionShort ?? attrs.shortCaption ?? captionShortFromSource(attrs.figureSource) ?? null;
  return { long, short };
}

function automaticSubfloatEntry(node, object, kind, position, matter, appendix) {
  const { long, short } = captionForNode(node);
  const text = stripTex(short ?? long);
  const subKind = object.kind || (kind === 'table' ? 'subtable' : 'subfigure');
  const display = object.subLabel ?? object.subDisplay ?? object.subNumber ?? '';
  return {
    explicit: false,
    kind: subKind,
    command: subKind,
    depth: 2,
    level: 2,
    number: display,
    displayLabel: display,
    tocText: text,
    text,
    captionText: stripTex(long),
    position,
    matter,
    appendix,
    numbered: Boolean(object.subNumber),
    numberParts: {},
    shortTitle: short,
    label: node.attrs?.label ?? null,
    anchor: object.anchor ?? null,
    parentNumber: object.parentNumber ?? null,
    source: 'caption',
  };
}

function automaticFloatEntry(node, object, kind, position, matter, appendix) {
  const { long, short } = captionForNode(node);
  const text = stripTex(short ?? long);
  return {
    explicit: false,
    kind,
    command: kind,
    depth: 1,
    level: 1,
    number: object.number,
    displayLabel: object.number ?? '',
    tocText: text,
    text,
    captionText: stripTex(long),
    position,
    matter,
    appendix,
    numbered: Boolean(object.number),
    numberParts: {},
    shortTitle: short,
    label: node.attrs?.label ?? null,
    anchor: object.anchor ?? null,
    source: 'caption',
  };
}

export function buildListModel(doc, { kind = 'toc', outline } = {}) {
  const preamble = doc.attrs?.layoutPreamble ?? '';
  const profile = counterProfile(preamble);
  const chapters = profile.chapters;
  const hierarchy = chapters
    ? [...(profile.memoir ? ['book'] : []), 'part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph']
    : ['part', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph'];
  const subfigures = subfigureConfiguration(preamble);
  const limits = {
    toc: profile.tocdepth ?? defaultDepth(profile, 'toc'),
    lof: profile.lofdepthExplicit ? profile.lofdepth : (subfigures.lofdepth ?? profile.lofdepth ?? 1),
    lot: profile.lotdepthExplicit ? profile.lotdepth : (subfigures.lotdepth ?? profile.lotdepth ?? 1),
    loa: 1,
  };
  const numbers = kind === 'toc' ? null : documentNumbers(doc);
  const floatKind = kind === 'lof' ? 'figure' : kind === 'lot' ? 'table' : kind === 'loa' ? 'algorithm' : null;
  // A declared type owns its counter but may share figure/table's list file;
  // the list is selected by extension, never by the environment name alone.
  const floatTypes = kind === 'toc' ? null
    : floatTypeConfiguration(preamble, {chapters}).types;
  const inFloatList = object => object.kind === floatKind ||
    Boolean(floatTypes?.get(object.kind)?.extension === kind &&
      !floatTypes.get(object.kind)?.opaque);
  const style = resolveListStyle(preamble, kind, { chapters });
  const chinese = resolveChineseProfile({ preamble });
  const ctexClass = /^ctex(?:art|rep|book|beamer)$/i.test(String(chinese.rawClassName || ''));
  const appendix = appendixConfiguration(preamble,
    { ctexAppendixName: ctexClass ? chinese.names.appendixname : null });
  const endnotes = endnotesConfiguration(preamble);
  const primary = chapters ? 'chapter' : 'section';
  const automatic = [];
  const explicit = [];
  const contents = [];
  const diagnostics = [];
  const pendingData = [];
  const appendixStarts = [];
  const appendixScopes = [];
  let matter = 'main', appendixState = false;

  const inside = (parent, target) => {
    for (let node = parent; node; node = node.parent) if (node === target) return true;
    return false;
  };
  const restoreAppendixScopes = parent => {
    while (appendixScopes.length && !inside(parent, appendixScopes[appendixScopes.length - 1].node)) {
      appendixState = appendixScopes.pop().saved;
    }
  };
  const appendicesTocEntry = (position, environment) => ({
    explicit: false,
    kind: 'appendix',
    command: primary,
    depth: DEPTH[primary],
    level: hierarchy.indexOf(primary) + 1,
    number: '',
    displayLabel: '',
    tocText: appendix.appendixtocname,
    text: appendix.appendixtocname,
    position,
    matter,
    appendix: true,
    appendixEnvironment: true,
    appendicesStart: true,
    numbered: false,
    numberParts: {},
    shortTitle: null,
    label: null,
    anchor: null,
    source: 'appendix',
    sortOrder: -1,
    environment,
  });

  if (kind === 'toc') {
    const items = outline ?? headingOutline(doc);
    automatic.push(...automaticHeadingEntries(items, limits.toc, { ctexClass }));
  }

  doc.descendants((node, position, parent) => {
    restoreAppendixScopes(parent);
    if (node.type.name === 'matterStart') { matter = node.attrs.matter || 'main'; return false; }
    if (node.type.name === 'appendixStart') { appendixState = true; return false; }
    if (node.type.name === 'counterDirective') {
      Object.assign(limits, readDepthDirective(node.attrs.expanded ?? node.attrs.latex));
      return false;
    }
    if (isAppendixEnvironmentNode(node)) {
      appendixScopes.push({ node, saved: appendixState });
      appendixState = true;
      appendixStarts.push({
        position, environment: node.attrs.latexEnvironment, raw: false,
        page: appendix.supported && appendix.options.page ? appendix.appendixpagename : null,
        toc: appendix.supported && appendix.options.toc ? appendix.appendixtocname : null,
        inlinePage: !chapters,
      });
      if (kind === 'toc' && appendix.supported && appendix.options.toc) {
        // Chapter \addappheadtotoc runs after \clear@ppage, so its page is the
        // first appendix page. The wrapper itself may start on the preceding
        // sheet when the option does not request a start page.
        const tocPosition = chapters && !appendix.options.page ? position + 1 : position;
        automatic.push(appendicesTocEntry(tocPosition, node.attrs.latexEnvironment));
      }
      return;
    }
    if (kind === 'toc' && /^memoir$/i.test(String(chinese.rawClassName ?? '')) &&
        (node.type.name === 'tableOfContents' || node.type.name === 'listOfFigures' ||
         node.type.name === 'listOfTables' || node.type.name === 'listOfAlgorithms')) {
      // memoir's unstarred \tableofcontents/\listof... write their own titles
      // into the main TOC; \begin{KeepFromToc} suppresses that local side
      // effect only (memoir.cls:7071-7135).
      let suppressed = false;
      for (let ancestor = parent; ancestor; ancestor = ancestor.parent) {
        if (ancestor.attrs?.listTocSuppressor) { suppressed = true; break; }
      }
      if (!suppressed) {
        const title = node.type.name === 'tableOfContents'
          ? chinese.names.contentsname
          : node.type.name === 'listOfFigures'
            ? chinese.names.listfigurename
            : node.type.name === 'listOfAlgorithms'
              ? (chinese.names.listalgorithmname ?? 'List of Algorithms')
              : chinese.names.listtablename;
        automatic.push({
          explicit:false, kind:'list', command:primary, depth:DEPTH[primary],
          level:hierarchy.indexOf(primary)+1, number:'', displayLabel:'',
          tocText:title, text:title, position, matter, appendix:appendixState,
          appendixEnvironment:false, numbered:false, numberParts:{}, shortTitle:null,
          label:null, anchor:null, source:'listof', toc:true, afterIndent:null,
          afterName:null, chapterLabel:null, counters:{},
        });
      }
      return false;
    }
    if (kind !== 'toc') {
      const object = numbers.objects.get(position);
      if (object && parent?.type.name === 'subfigures' &&
          (object.kind === 'subfigure' || object.kind === 'subtable')) {
        const subKind = object.kind === 'subtable' ? 'lot' : 'lof';
        if (subKind === kind && 2 <= limits[kind])
          automatic.push(automaticSubfloatEntry(node, object, object.kind, position, matter, appendixState));
        return false;
      }
      const independentRow = parent?.type.name === 'subfigures' && parent.attrs?.floatRowIndependent;
      if (object && inFloatList(object) && (parent?.type.name !== 'subfigures' || independentRow)) {
        if (1 <= limits[kind]) automatic.push(automaticFloatEntry(node, object, object.kind, position, matter, appendixState));
        if (node.type.name !== 'subfigures' && !independentRow) return false;
      }
    }
    if (node.type.name !== 'raw') return;
    const source = String(node.attrs?.source ?? '');
    const environments = appendix.present && source.includes('\\begin{appendices}')
      ? appendixEnvironmentsInSource(source) : [];
    const savedAppendix = appendixState;
    if (environments.length) {
      appendixState = true;
      for (const environment of environments) {
        appendixStarts.push({
          position, environment: environment.name, raw: true,
          page: appendix.supported && appendix.options.page ? appendix.appendixpagename : null,
          toc: appendix.supported && appendix.options.toc ? appendix.appendixtocname : null,
          inlinePage: !chapters,
        });
        if (kind === 'toc' && appendix.supported && appendix.options.toc) {
          automatic.push(appendicesTocEntry(position, environment.name));
        }
      }
    }
    for (const record of readTocData(source)) {
      if (record.file === kind) pendingData.push({ position, value: record.value });
    }
    if (/\\addcontentsline|\\addtocontents/.test(source)) {
      const fromEndnotes = /\\addtoendnotes\b/.test(source);
      for (const entry of readCommandGroups(source, '\\addcontentsline')) {
        if (!LIST_FILES.has(entry.file) || entry.file !== kind) continue;
        const depth = kind === 'toc' ? DEPTH[entry.level] : FLOAT_DEPTH[entry.level];
        if (depth === undefined) { diagnostics.push({ position, source: entry, reason: `unknown ${kind} level` }); continue; }
        let level;
        if (kind === 'toc') {
          level = hierarchy.indexOf(entry.level) + 1;
          if (level <= 0) { diagnostics.push({ position, source: entry, reason: 'level not in document hierarchy' }); continue; }
        } else {
          level = depth;
        }
        if (depth > limits[kind]) continue;
        const resolved = expandDocumentNames(entry.text.trim(), { appendix, endnotes });
        const numberline = splitNumberLine(resolved);
        explicit.push({
          explicit: true,
          kind: null,
          command: entry.level,
          depth,
          level,
          number: numberline.number,
          displayLabel: numberline.number,
          tocText: stripTex(numberline.text),
          text: stripTex(numberline.text),
          explicitPrefix: stripTex(numberline.prefix) || null,
          position,
          matter,
          appendix: appendixState,
          appendixEnvironment: appendixState && (appendixScopes.length > 0 || environments.length > 0),
          numbered: numberline.numbered,
          numberParts: {},
          shortTitle: null,
          label: null,
          anchor: null,
          source: fromEndnotes ? 'endnotes' : 'addcontentsline',
          endnotesEntry: fromEndnotes,
        });
      }
      for (const item of readAddToContents(source)) {
        if (!LIST_FILES.has(item.file)) {
          diagnostics.push({ position, source: item, reason: 'unknown list file' });
          continue;
        }
        contents.push({ file: item.file, body: item.body, position, matter, appendix: appendixState });
      }
    }
    if (environments.length) appendixState = savedAppendix;
  });

  automatic.sort((a, b) => a.position - b.position || (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const entries = [...automatic, ...explicit].sort((a, b) =>
    a.position - b.position || (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  // tocdata metadata belongs to the next entry in the same list file, never to
  // the title or page number. Apply it in document order.
  pendingData.sort((a, b) => a.position - b.position);
  let pendingIndex = 0, pendingValue = null;
  for (const entry of entries) {
    while (pendingIndex < pendingData.length && pendingData[pendingIndex].position < entry.position) {
      pendingValue = pendingData[pendingIndex].value;
      pendingIndex++;
    }
    entry.tocData = pendingValue;
    entry.tocDataText = pendingValue == null ? null : stripTex(pendingValue);
    // \TD@usetocdata clears the value after printing it in one entry.
    if (pendingValue != null) pendingValue = null;
  }
  // Entry page penalties: titletoc suppresses a break when descending and adds
  // \@secpenalty when ascending; tocloft uses its per-level penalty. The value
  // is exposed as a TeX penalty integer (10000 = \nobreak, -300 = \@secpenalty,
  // -301 = -\@highpenalty) so pagination can use it without re-parsing TeX.
  const titletocMode = style.packages.titletoc;
  const tocloftMode = style.packages.tocloft && !titletocMode;
  let previousDepth = null;
  for (const entry of entries) {
    const levelName = entry.command ?? entry.kind;
    const levelStyle = style.levels[levelName] ?? null;
    entry.style = levelStyle;
    entry.penalty = 0;
    if (titletocMode && previousDepth != null) {
      if (entry.depth > previousDepth) entry.penalty = 10000;
      else if (entry.depth < previousDepth) entry.penalty = -300;
    } else if (tocloftMode) {
      entry.penalty = levelName === 'chapter' || levelName === 'part' ? (chapters ? -301 : -300)
        : levelName === 'section' && !chapters ? -300 : 0;
    }
    // titletoc prefixes \appendixname before every appendix entry at the
    // environment's own level; body headings are a separate surface (title).
    let tocPrefix = entry.explicitPrefix ?? null;
    if (appendix.present && appendix.options.titletoc && entry.appendixEnvironment &&
        entry.command === primary && !entry.appendicesStart) {
      tocPrefix = appendix.appendixname;
    }
    entry.tocPrefix = tocPrefix || null;
    previousDepth = entry.depth;
  }
  return {
    kind,
    entries,
    contents,
    diagnostics,
    style,
    chapters,
    appendix,
    endnotes,
    appendixStarts,
    tocdepth: limits.toc,
    lofdepth: limits.lof,
    lotdepth: limits.lot,
    loadepth: limits.loa,
  };
}

// P194: note references stay source-driven while the deferred note content and
// the notes section title are modelled for the outline/TOC/page surfaces.
export function buildEndnotesModel(doc) {
  const preamble = doc.attrs?.layoutPreamble ?? '';
  const config = endnotesConfiguration(preamble);
  const state = createEndnoteState();
  const sections = [];
  doc.descendants((node, position) => {
    if (node.type.name !== 'raw') return;
    const source = String(node.attrs?.source ?? '');
    if (!/\\endnote|\\theendnotes|\\addtoendnotes/.test(source)) return false;
    const before = state.sections.length;
    scanEndnotes(source, state);
    for (const section of state.sections.slice(before)) {
      sections.push({ ...section, position, title: config.notesname });
    }
    return false;
  });
  const section = sections[0] ?? null;
  return {
    present: config.present,
    supported: config.supported,
    notesname: config.notesname,
    section,
    sections,
    notes: state.notes,
    markers: state.markers,
    added: state.added,
    diagnostics: config.diagnostics,
  };
}

export function buildTocModel(doc, options = {}) {
  return buildListModel(doc, { ...options, kind: 'toc' });
}

export function buildLofModel(doc, options = {}) {
  return buildListModel(doc, { ...options, kind: 'lof' });
}

export function buildLotModel(doc, options = {}) {
  return buildListModel(doc, { ...options, kind: 'lot' });
}

export function buildLoaModel(doc, options = {}) {
  return buildListModel(doc, { ...options, kind: 'loa' });
}

export function pageIndexAtSourcePosition(view, position) {
  if (!Number.isInteger(position)) return null;
  const dom = view?.nodeDOM?.(position) ?? view?.dom?.querySelector?.(`[data-heading-position="${position}"]`);
  const page = dom?.closest?.('[data-page-index]');
  if (page?.getAttribute?.('data-page-index') != null) return Number(page.getAttribute('data-page-index'));
  if (dom?.getAttribute?.('data-page-index') != null) return Number(dom.getAttribute('data-page-index'));
  return null;
}
