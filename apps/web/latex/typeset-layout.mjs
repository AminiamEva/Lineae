const TEX_POINT_SCALE = 72 / 72.27;
import { resolveChineseProfile } from './chinese-profile.mjs';
import { classDeclaration, isChapteredClass, komaTextProfile, texDeclarations } from './counter-profile.mjs';
import { fontspecDeclarations } from '../src/typesetting/font-measurement.mjs';
import { staticCommands } from './source-structure.mjs';
import { standardClassPaper, xeGeometryRegisters } from './geometry.mjs';
import { classPageRegisters } from './typearea.mjs';
import { xeHeadingStyles } from './headings.mjs';

function cssPoints(texPoints) {
  return `${(texPoints * TEX_POINT_SCALE).toFixed(4)}pt`;
}

function points(value) {
  return `${Number.parseFloat(value.toFixed(4))}pt`;
}

const ctexFontsets = {
  fandol: 'FandolSong',
  windows: 'SimSun',
  mac: 'Songti SC',
  ubuntu: 'Noto Serif CJK SC',
  adobe: 'Source Han Serif SC',
};
// The fontset's hei/sans family: what the default/auto (Windows) and platform
// fontsets map CJK \bfseries to, and what an explicit \heiti heading uses.
const ctexHeiFontsets = {
  fandol: 'FandolHei',
  windows: 'SimHei',
  mac: 'Heiti SC',
  ubuntu: 'Noto Sans CJK SC',
  adobe: 'Source Han Sans SC',
};

// fontspec accepts either a family name or a font file name. Map the Latin
// Modern files that ship with TeX distributions back to their family name so
// the editor uses the installed system font instead of a file path. The
// optical instances keep their design size: XeLaTeX picks lmroman12 at 12pt,
// and pages.css serves each size as its own @font-face family.
const LATIN_MODERN_OPTICAL = new Set(['5', '6', '7', '8', '9', '12', '17']);
function fontFamily(raw) {
  if (!raw) return null;
  let name = raw.trim().replace(/^["']+|["']+$/g, '').replace(/^\{|\}$/g, '').trim();
  name = name.replace(/^.*[\\/]/, '');
  const base = name.replace(/\.(?:otf|ttf|ttc|woff2?)$/i, '');
  if (/^lmroman/i.test(base)) {
    const size = /^lmroman(\d+)/i.exec(base)?.[1];
    return size && LATIN_MODERN_OPTICAL.has(size) ? `Latin Modern Roman ${size}` : 'Latin Modern Roman';
  }
  if (/^lmmono/i.test(base)) return 'Latin Modern Mono';
  if (/^lmsans/i.test(base)) return 'Latin Modern Sans';
  return base.replace(/-(?:regular|bold|italic|bolditalic|medium|light|book)$/i, '')
    .replace(/[_-]+/g, ' ').trim() || null;
}

function ctexFontsetOption(preamble, options) {
  const fromClass = options.find(option => option.startsWith('fontset='))?.slice('fontset='.length);
  const fromPackage = /\\usepackage\s*\[([^\]]*)\]\s*\{ctex\}/.exec(preamble)?.[1]
    ?.split(',').map(option => option.trim()).find(option => option.startsWith('fontset='))
    ?.slice('fontset='.length);
  return (fromClass ?? fromPackage ?? '').trim().toLowerCase() || null;
}

function splitFontOptions(text) {
  const parts = [];
  let depth = 0, start = 0;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) { parts.push(text.slice(start, index)); start = index + 1; }
  }
  parts.push(text.slice(start));
  return parts.map(part => part.trim()).filter(Boolean);
}

function stripOptionBraces(value) {
  const text = String(value ?? '').trim();
  return text.startsWith('{') && text.endsWith('}') ? text.slice(1, -1).trim() : text;
}

function parseFontOptions(text) {
  const options = {};
  for (const part of splitFontOptions(text ?? '')) {
    const equal = part.indexOf('=');
    if (equal < 0) options[part.trim()] = true;
    else options[part.slice(0, equal).trim()] = stripOptionBraces(part.slice(equal + 1));
  }
  return options;
}

function fontOptions(source, command) {
  const match = new RegExp('\\\\' + command + '\\s*\\[([^\\]]*)\\]\\s*\\{').exec(source);
  return match ? parseFontOptions(match[1]) : {};
}

// fontspec's Ligatures=Common/NoCommon and Kerning=On/Off have CSS
// equivalents. \defaultfontfeatures updates the defaults; each \setmainfont
// resets to them. Return null unless a declaration states one explicitly, so
// documents that never mention the features keep the editor's own defaults.
function latinFeaturesFor(records) {
  const defaults = {kerning: 'normal', ligatures: 'normal'};
  let features = {...defaults}, explicit = false;
  const apply = (target, text) => {
    for (const part of splitFontOptions(text ?? '')) {
      const equal = part.indexOf('=');
      if (equal < 0) continue;
      const key = part.slice(0, equal).trim(), value = stripOptionBraces(part.slice(equal + 1));
      if (key === 'Kerning' && /^(?:On|Off)$/i.test(value)) target.kerning = value.toLowerCase() === 'off' ? 'none' : 'normal';
      else if (key === 'Ligatures' && /^(?:Common|NoCommon)$/i.test(value)) target.ligatures = value.toLowerCase() === 'nocommon' ? 'no-common-ligatures' : 'normal';
      else continue;
      explicit = true;
    }
  };
  for (const record of records) {
    if (record.command === 'defaultfontfeatures' && !record.options) apply(defaults, record.name);
    if (record.command === 'setmainfont') {features = {...defaults}; apply(features, record.options);}
  }
  return explicit ? features : null;
}

function numericScale(value) {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function shapeFamilies(options) {
  return {
    bold: fontFamily(options.BoldFont),
    italic: fontFamily(options.ItalicFont),
    boldItalic: fontFamily(options.BoldItalicFont),
  };
}

// pdfLaTeX font packages and their corresponding CSS font families.
// These are detected when fontspec commands (\setmainfont etc.) are absent.
const PDFTEX_FONT_PACKAGES = {
  lmodern: { serif: 'Latin Modern Roman', mono: 'Latin Modern Mono' },
  mathpazo: { serif: 'Palatino' },
  mathptmx: { serif: 'Times New Roman' },
  newtxtext: { serif: 'Times New Roman' },
  newtxmath: { serif: 'Times New Roman' },
  libertine: { serif: 'Linux Libertine' },
  libertinus: { serif: 'Libertinus Serif' },
  tgpagella: { serif: 'TeX Gyre Pagella' },
  tgtermes: { serif: 'TeX Gyre Termes' },
  tgbonum: { serif: 'TeX Gyre Bonum' },
  tgscho: { serif: 'TeX Gyre Schola' },
  helvet: { sans: 'Helvetica' },
  courier: { mono: 'Courier' },
};

// XeLaTeX loads these packages as Type1 or commercial faces, never as the
// registered webfonts, so none of them maps a CSS family there: lmodern is
// already the default optical-size stack, and the rest keep their literal
// options in the source instead of painting a platform font.

function readFonts(preamble, options, activeFonts, engine) {
  const fontsetValue = ctexFontsetOption(preamble, options);
  const fontset = fontsetValue ? ctexFontsets[fontsetValue] ?? null : null;
  const hasCtex = /\\documentclass(?:\[[^\]]*\])?\{ctex|\\usepackage(?:\[[^\]]*\])?\{[^}]*ctex/.test(preamble);
  // fontset=none must not be overridden by the ctex Fandol default.
  const cjkFallback = fontsetValue === 'none' ? null : hasCtex ? 'FandolSong' : null;
  const heiFallback = fontsetValue === 'none' ? null : ctexHeiFontsets[fontsetValue] ?? (hasCtex ? 'FandolHei' : null);
  const emptyShapes = () => ({bold: null, italic: null, boldItalic: null});
  const shapes = {serif: emptyShapes(), sans: emptyShapes(), mono: emptyShapes(), cjk: emptyShapes()};
  const scale = {serif: null, sans: null, mono: null, cjk: null};
  // Which input filled each role: a fontspec declaration, the ctex fontset,
  // ctex's own Fandol default, or a pdfLaTeX font package.
  const source = {serif: null, sans: null, mono: null, cjk: null};
  let serif = null, sans = null, mono = null, cjk = null, cjkSans = null, cjkMono = null;
  let cjkFeatures = {}, latinFeatures = null;
  if (activeFonts) {
    // LuaLaTeX: luaDocumentStyle supplies the active engine branch.
    const family = command => fontFamily(activeFonts[command]);
    cjkFeatures = fontOptions(preamble, 'setCJKmainfont');
    Object.assign(shapes.cjk, shapeFamilies(cjkFeatures));
    serif = family('setmainfont');
    sans = family('setsansfont');
    mono = family('setmonofont');
    cjk = family('setCJKmainfont');
    cjkSans = family('setCJKsansfont');
    cjkMono = family('setCJKmonofont');
    source.serif = serif ? 'setmainfont' : null;
    source.sans = sans ? 'setsansfont' : null;
    source.mono = mono ? 'setmonofont' : null;
    source.cjk = cjk ? 'setCJKmainfont' : fontset ? 'fontset' : cjkFallback ? 'ctex-default' : null;
  } else {
    // XeLaTeX keeps the last literal declaration per role in source order;
    // the scanner already dropped inactive engine branches and local groups.
    const records = fontspecDeclarations(preamble, engine === 'pdflatex' ? 'pdflatex' : 'xelatex');
    const role = command => {
      const record = records.filter(entry => entry.command === command).at(-1);
      if (!record) return null;
      const declared = parseFontOptions(record.options);
      return {family: fontFamily(record.name), ...shapeFamilies(declared), scale: numericScale(declared.Scale), options: declared};
    };
    const main = role('setmainfont'), sansRole = role('setsansfont'), monoRole = role('setmonofont');
    const cjkMain = role('setCJKmainfont'), cjkSansRole = role('setCJKsansfont'), cjkMonoRole = role('setCJKmonofont');
    serif = main?.family ?? null;
    sans = sansRole?.family ?? null;
    mono = monoRole?.family ?? null;
    cjk = cjkMain?.family ?? null;
    cjkSans = cjkSansRole?.family ?? null;
    cjkMono = cjkMonoRole?.family ?? null;
    if (main) Object.assign(shapes.serif, {bold: main.bold, italic: main.italic, boldItalic: main.boldItalic});
    if (sansRole) Object.assign(shapes.sans, {bold: sansRole.bold, italic: sansRole.italic, boldItalic: sansRole.boldItalic});
    if (monoRole) Object.assign(shapes.mono, {bold: monoRole.bold, italic: monoRole.italic, boldItalic: monoRole.boldItalic});
    if (cjkMain) Object.assign(shapes.cjk, {bold: cjkMain.bold, italic: cjkMain.italic, boldItalic: cjkMain.boldItalic});
    cjkFeatures = cjkMain?.options ?? {};
    scale.serif = main?.scale ?? null;
    scale.sans = sansRole?.scale ?? null;
    scale.mono = monoRole?.scale ?? null;
    scale.cjk = cjkMain?.scale ?? null;
    source.serif = main ? 'setmainfont' : null;
    source.sans = sansRole ? 'setsansfont' : null;
    source.mono = monoRole ? 'setmonofont' : null;
    source.cjk = cjkMain ? 'setCJKmainfont' : fontset ? 'fontset' : cjkFallback ? 'ctex-default' : null;
    latinFeatures = engine === 'xelatex' ? latinFeaturesFor(records) : null;
    // pdfLaTeX uses \usepackage{fontpackage} instead of fontspec. XeLaTeX
    // keeps every such package as a parameter: its faces are Type1 or
    // commercial and cannot repaint the browser stack.
    if (engine !== 'xelatex' && !serif && !mono && !cjk) {
      // Detect packages and map them to CSS font families.
      // Strip comments and %-escaped percent signs before matching.
      const clean = preamble.replace(/(?<!\\)%.*/g, '').replace(/\\%/g, '%');
      const used = [...Object.entries(PDFTEX_FONT_PACKAGES)]
        .filter(([name]) => new RegExp('\\\\usepackage(?:\\[[^\\]]*\\])?\\{(?:[^{},]*,\\s*)*' + name + '(?:\\s*,[^{}]*)*\\}').test(clean));
      const packages = Object.assign({}, ...used.map(([, value]) => value));
      serif = packages.serif ?? null;
      mono = packages.mono ?? null;
      const packageSans = packages.sans ?? null;
      if (!sans && packageSans) { sans = packageSans; source.sans = 'package'; }
      if (serif) source.serif = 'package';
      if (mono) source.mono = 'package';
    }
  }
  return {
    serif,
    sans,
    mono,
    cjk: cjk ?? fontset ?? cjkFallback,
    shapes,
    cjkBold: shapes.cjk.bold,
    cjkItalic: shapes.cjk.italic,
    cjkBoldItalic: shapes.cjk.boldItalic,
    cjkSans,
    cjkMono,
    cjkFeatures,
    // Heading CJK face: explicit sans family, then the main font's BoldFont
    // (ctex's bold face), then the fontset's hei family.
    cjkHei: cjkSans ?? shapes.cjk.bold ?? heiFallback,
    fontset: fontsetValue,
    scale,
    source,
    latinFeatures,
  };
}

function readLinespread(preamble) {
  const spread = /\\linespread\s*\{([\d.]+)\}/.exec(preamble)?.[1]
    ?? /\\renewcommand\s*\{?\s*\\baselinestretch\s*\}?\s*\{([\d.]+)\}/.exec(preamble)?.[1];
  if (spread === undefined) return null;
  const value = Number.parseFloat(spread);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function readBaselineskip(preamble) {
  const match = /\\baselineskip\s*=\s*([\d.]+)(?:pt)?/.exec(preamble)
    ?? /\\setlength\s*\{\s*\\baselineskip\s*\}\s*\{([\d.]+)(?:pt)?\}/.exec(preamble);
  const value = Number.parseFloat(match?.[1] ?? '');
  return Number.isFinite(value) ? value : null;
}

function readFontsize(preamble) {
  const match = /\\fontsize\s*\{([\d.]+)(?:pt)?\}\s*\{([\d.]+)(?:pt)?\}/.exec(preamble);
  if (!match) return null;
  const size = Number.parseFloat(match[1]);
  const baseline = Number.parseFloat(match[2]);
  return Number.isFinite(size) && Number.isFinite(baseline) ? { size, baseline } : null;
}

function staticFontDeclarations(preamble) {
  const source = texDeclarations(preamble);
  let spread = null, font = null, baseline = null, indent = null, pendingFont = null;
  for (const {value, end} of staticCommands(source)) {
    const argument = source.slice(end);
    if (value === '\\linespread' || value === '\\renewcommand') {
      const match = value === '\\linespread' ? /^\s*\{(\d*\.?\d+)\}/.exec(argument)
        : /^\*?\s*(?:\{\s*\\baselinestretch\s*\}|\\baselinestretch)\s*\{(\d*\.?\d+)\}/.exec(argument);
      const factor = Number(match?.[1]);
      if (factor > 0) spread = factor;
    } else if (value === '\\fontsize') {
      const match = /^\s*\{(\d*\.?\d+)\s*(?:pt)?\}\s*\{(\d*\.?\d+)\s*(?:pt)?\}/.exec(argument);
      pendingFont = match && {size:Number(match[1]),baseline:Number(match[2])};
    } else if (value === '\\selectfont') {
      if (pendingFont) font = pendingFont;
      baseline = null;
    } else if (/^\\(?:baselineskip|parindent|setlength)$/.test(value)) {
      const match = value === '\\setlength'
        ? /^\s*\{\s*\\(baselineskip|parindent)\s*\}\s*\{\s*([+-]?\d*\.?\d+)\s*pt\s*\}/.exec(argument)
        : [null,value.slice(1),/^\s*=?\s*([+-]?\d*\.?\d+)\s*pt(?![a-z+*/-]|\s*(?:[+*/-]|plus\b|minus\b))/.exec(argument)?.[1]];
      if (match?.[2] === undefined) continue;
      if (match[1] === 'parindent') indent = Number(match[2]);
      else baseline = Number(match[2]);
    }
  }
  // The kernel selects \normalsize at \begin{document}.
  const documentStart = /\\begin\{document\}\s*$/.test(source);
  return {spread, indent, font:documentStart ? null : font, baseline:documentStart ? null : baseline};
}

// ctex zihao sizes are declared in big points; convert to TeX points so the
// existing cssPoints mapping produces the matching CSS size.
const BP_TO_TEX = 72.27 / 72;
const ZIHAO_TEX = {
  8: 5 * BP_TO_TEX, 7: 5.5 * BP_TO_TEX, '-6': 6.5 * BP_TO_TEX, 6: 7.5 * BP_TO_TEX,
  '-5': 9 * BP_TO_TEX, 5: 10.5 * BP_TO_TEX, '-4': 12 * BP_TO_TEX, 4: 14 * BP_TO_TEX,
  '-3': 15 * BP_TO_TEX, 3: 16 * BP_TO_TEX, '-2': 18 * BP_TO_TEX, 2: 22 * BP_TO_TEX,
  '-1': 24 * BP_TO_TEX, 1: 26 * BP_TO_TEX, '-0': 36 * BP_TO_TEX, 0: 42 * BP_TO_TEX,
};
// Normalsize/baselineskip/parindent and \large..\Huge sizes in TeX points,
// from the current TeX Live class files. article/report/book use size1x.clo
// (book's bk1x.clo has the same font sizes); extsizes reuse the standard
// 10/11/12 tables and add 8/9/14/17/20; minimal.cls sets only \normalsize and
// leaves \parindent at the kernel's 20pt.
const TEXT_SIZES = {
  8: { normal: 8, baseline: 9.5, indent: 12, large: 10, largeBaseline: 10.95, Large: 10.95, LargeBaseline: 12, LARGE: 12, LARGEBaseline: 14, huge: 14.4, hugeBaseline: 18, Huge: 17.28, HugeBaseline: 22 },
  9: { normal: 9, baseline: 10.95, indent: 14, large: 10, largeBaseline: 12, Large: 10.95, LargeBaseline: 13, LARGE: 12, LARGEBaseline: 14, huge: 14.4, hugeBaseline: 18, Huge: 17.28, HugeBaseline: 22 },
  10: { normal: 10, baseline: 12, indent: 15, large: 12, largeBaseline: 14, Large: 14.4, LargeBaseline: 18, LARGE: 17.28, LARGEBaseline: 22, huge: 20.74, hugeBaseline: 25, Huge: 24.88, HugeBaseline: 30 },
  11: { normal: 10.95, baseline: 13.6, indent: 17, large: 12, largeBaseline: 14, Large: 14.4, LargeBaseline: 18, LARGE: 17.28, LARGEBaseline: 22, huge: 20.74, hugeBaseline: 25, Huge: 24.88, HugeBaseline: 30 },
  12: { normal: 12, baseline: 14.5, indent: 18, large: 14.4, largeBaseline: 18, Large: 17.28, LargeBaseline: 22, LARGE: 20.74, LARGEBaseline: 25, huge: 24.88, hugeBaseline: 30, Huge: 24.88, HugeBaseline: 30 },
  14: { normal: 14.4, baseline: 17, indent: 21.6, large: 17.28, largeBaseline: 22, Large: 20.74, LargeBaseline: 25, LARGE: 25, LARGEBaseline: 30, huge: 29.86, hugeBaseline: 35, Huge: 35.83, HugeBaseline: 40 },
  17: { normal: 17.28, baseline: 22, indent: 25.92, large: 20.74, largeBaseline: 25, Large: 24.88, LargeBaseline: 30, LARGE: 29.86, LARGEBaseline: 35, huge: 35.83, hugeBaseline: 41, Huge: 42.99, HugeBaseline: 52 },
  20: { normal: 20.74, baseline: 25, indent: 31.11, large: 24.88, largeBaseline: 30, Large: 29.86, LargeBaseline: 35, LARGE: 35.83, LARGEBaseline: 41, huge: 42.99, hugeBaseline: 52, Huge: 51.59, HugeBaseline: 63 },
};
const CLASS_SIZES = { standard: [10, 11, 12], ext: [8, 9, 10, 11, 12, 14, 17, 20], minimal: [], koma: [9, 10, 11, 12], memoir: [9, 10, 11, 12], letter: [10, 11, 12], ntg: [10, 11, 12], mw: [10, 11, 12], tufte: [] };
const CLASS_GROUPS = { article: 'standard', report: 'standard', book: 'standard', extarticle: 'ext', extbook: 'ext', minimal: 'minimal', scrartcl: 'koma', scrreprt: 'koma', scrbook: 'koma', scrguide: 'koma', memoir: 'memoir', scrlttr2: 'letter', artikel3: 'ntg', mwrep: 'mw', 'tufte-book': 'tufte', 'tufte-handout': 'tufte' };
const MINIMAL_METRICS = { normal: 10, baseline: 12, indent: 20 };
// tufte-latex fixes its size block at 10pt regardless of class options
// (tufte-common.def:369-405); \parindent and the list margins are 1pc.
const TUFTE_METRICS = { normal: 10, baseline: 14, indent: 12, small: 9, smallBaseline: 12,
  footnotesize: 8, footnotesizeBaseline: 10, scriptsize: 7, scriptsizeBaseline: 8, tiny: 5, tinyBaseline: 6,
  large: 10.95, largeBaseline: 15, Large: 12, LargeBaseline: 16, LARGE: 14.4, LARGEBaseline: 18,
  huge: 20.74, hugeBaseline: 30, Huge: 24, HugeBaseline: 36 };

// Class page geometry from size1x.clo/bk1x.clo and extsizes size*.clo, in TeX
// points: the onecolumn \textwidth cap, \topskip, \headheight, \headsep and
// \footskip. \textheight is the largest whole number of baselineskip lines
// that fits above the 2in+1.5in margins, plus \topskip; \@settopoint truncates
// the computed margins to whole points (see the page-layout fixture).
const IN = 72.27;
const PAPER_POINTS = {
  letter: { width: 8.5 * IN, height: 11 * IN },
  legal: { width: 8.5 * IN, height: 14 * IN },
  a4: { width: 210 * IN / 25.4, height: 297 * IN / 25.4 },
  a5: { width: 148 * IN / 25.4, height: 210 * IN / 25.4 },
};
const STANDARD_PAGE_METRICS = {
  10: { cap: 345, topSkip: 10, headHeight: 12, headSep: 25, footSkip: 30 },
  11: { cap: 360, topSkip: 11, headHeight: 12, headSep: 25, footSkip: 30 },
  12: { cap: 390, topSkip: 12, headHeight: 12, headSep: 25, footSkip: 30 },
};
const BOOK_PAGE_METRICS = {
  10: { cap: 345, topSkip: 10, headHeight: 12, headSep: .25 * IN, footSkip: .35 * IN },
  11: { cap: 360, topSkip: 11, headHeight: 12, headSep: .275 * IN, footSkip: .38 * IN },
  12: { cap: 390, topSkip: 12, headHeight: 12, headSep: .275 * IN, footSkip: 30 },
};
const EXT_PAGE_METRICS = {
  8: { cap: 330, topSkip: 9, headHeight: 12, headSep: 25, footSkip: 30 },
  9: { cap: 330, topSkip: 9, headHeight: 12, headSep: 25, footSkip: 30 },
  10: STANDARD_PAGE_METRICS[10],
  11: STANDARD_PAGE_METRICS[11],
  12: STANDARD_PAGE_METRICS[12],
  14: { cap: 430, topSkip: 14, headHeight: 14, headSep: 25, footSkip: 30 },
  17: { cap: 480, topSkip: 17, headHeight: 17, headSep: 30, footSkip: 35 },
  20: { cap: 480, topSkip: 20, headHeight: 20, headSep: 30, footSkip: 35 },
};

// extbook loads book's bk1x.clo for 10/11/12pt and extsizes size*.clo for the
// other sizes.
function classPageMetrics(baseClassName, size) {
  if (baseClassName === 'book') return BOOK_PAGE_METRICS[size] ?? null;
  if (baseClassName === 'extbook') return (BOOK_PAGE_METRICS[size] ?? EXT_PAGE_METRICS[size]) ?? null;
  if (baseClassName === 'extarticle') return EXT_PAGE_METRICS[size] ?? null;
  return STANDARD_PAGE_METRICS[size] ?? null;
}

function round5(value) {
  return Math.round(value * 1e5) / 1e5;
}

function classPageLayout(baseClassName, size, metrics, options, authoritative, stockXe, twocolumn) {
  if (baseClassName === 'minimal') {
    // minimal.cls sets no paper and no page margins; the kernel keeps 1in as
    // the text origin, 6.5in/8in as the text block and 20pt parindent.
    const textWidth = 6.5 * IN;
    return {
      paper: null, orientation: null, twocolumn: false, twoside: false, authoritative,
      paperWidth: 0, paperHeight: 0,
      textWidth: round5(textWidth), textHeight: round5(8 * IN),
      columnWidth: round5(textWidth), columnSep: 0,
      leftMargin: round5(IN), rightMargin: round5(IN), topMargin: round5(IN),
    };
  }
  const geometry = classPageMetrics(baseClassName, size) ?? STANDARD_PAGE_METRICS[10];
  const paperOption = stockXe ? standardClassPaper(options) : options.findLast(option => /^(?:a4|a5|letter)paper$/.test(option));
  const paper = paperOption ? paperOption.replace('paper', '') : 'letter';
  const orientation = (stockXe ? options.includes('landscape') : options.findLast(option => /^(?:landscape|portrait)$/.test(option)) === 'landscape')
    ? 'landscape' : 'portrait';
  const sideOption = stockXe&&options.includes('twoside') ? 'twoside' : options.findLast(option=>/^(?:oneside|twoside)$/.test(option));
  const twoside = sideOption ? sideOption === 'twoside' : baseClassName === 'book' || baseClassName === 'extbook';
  const papers = PAPER_POINTS[paper];
  const paperWidth = orientation === 'landscape' ? papers.height : papers.width;
  const paperHeight = orientation === 'landscape' ? papers.width : papers.height;
  const textWidth = Math.trunc(Math.min(paperWidth - 2 * IN, geometry.cap * (twocolumn ? 2 : 1)) + 1e-9);
  const lines = Math.floor((paperHeight - 3.5 * IN) / metrics.baseline + 1e-9);
  const textHeight = lines * metrics.baseline + geometry.topSkip;
  const columnSep = 10;
  const columnWidth = twocolumn ? (textWidth - columnSep) / 2 : textWidth;
  const oddsidemargin = Math.trunc((paperWidth - textWidth) * (twoside ? .4 : .5) - IN);
  const evensidemargin = Math.trunc(paperWidth - 2 * IN - textWidth - oddsidemargin);
  const topmargin = Math.trunc((paperHeight - 2 * IN - geometry.headHeight - geometry.headSep - textHeight - geometry.footSkip) / 2);
  return {
    paper, orientation, twocolumn, twoside, authoritative,
    paperWidth: round5(paperWidth), paperHeight: round5(paperHeight),
    textWidth: round5(textWidth), textHeight: round5(textHeight),
    columnWidth: round5(columnWidth), columnSep,
    // Odd pages place the text block at leftMargin; twoside documents swap the
    // two side margins on even pages. topMargin is the body top below the head.
    leftMargin: round5(IN + oddsidemargin),
    rightMargin: round5(IN + evensidemargin),
    topMargin: round5(IN + topmargin + geometry.headHeight + geometry.headSep),
  };
}

// Class heading styles: \part is \huge in article-like classes and \Huge in
// chaptered ones; chapter titles are \Huge with 50pt/40pt skips. A negative
// \@startsection before skip only marks a display heading, so the local skip
// is its magnitude.
// KOMA-Script heading modes measured on scrbook/scrartcl 3.49.2: each mode
// re-fonts the heading commands and rescales the chapter skips (big 3.3/1.725
// baselines, normal 3/1.5, small 2.8/1.35); headings=standardclasses keeps the
// standard table, and every KOMA prefix line is set at the chapter size.
const KOMA_HEADING_SIZES = {
  chaptered: {
    big: { part: 'Huge', chapter: 'huge', section: 'Large', subsection: 'large', subsubsection: 'normal', before: 3.3, after: 1.725 },
    normal: { part: 'huge', chapter: 'LARGE', section: 'Large', subsection: 'large', subsubsection: 'normal', before: 3, after: 1.5 },
    small: { part: 'LARGE', chapter: 'Large', section: 'large', subsection: 'normal', subsubsection: 'normal', before: 2.8, after: 1.35 },
  },
  article: {
    big: { part: 'Huge', section: 'Large', subsection: 'large', subsubsection: 'normal' },
    normal: { part: 'huge', section: 'large', subsection: 'normal', subsubsection: 'normal' },
    small: { part: 'LARGE', section: 'normal', subsection: 'normal', subsubsection: 'normal' },
  },
};

function headingParameters(baseClassName, metrics, komaText) {
  if (!metrics) return null;
  const chaptered = isChapteredClass(baseClassName);
  const style = (size, before, after) => ({
    size: metrics[size],
    baseline: size === 'normal' ? metrics.baseline : metrics[size + 'Baseline'],
    series: 'bold', before, after,
  });
  // artikel3.cls: part at \Large/\PartFont; section at \large with 2/1
  // \baselineskip display skips, and every after skip is .01\baselineskip.
  if (baseClassName === 'artikel3') {
    const thin = round5(.01 * metrics.baseline) + 'pt';
    return {
      part: style('Large', '4ex', '3ex'),
      section: style('large', round5(2 * metrics.baseline) + 'pt', thin),
      subsection: style('normal', round5(metrics.baseline) + 'pt', thin),
      subsubsection: { ...style('normal', round5(metrics.baseline) + 'pt', thin), series: 'normal', family: 'rmfamily' },
    };
  }
  // mwrep.cls SetSectionFormatting: chapter \LARGE 56pt/24pt, section \large
  // 24pt/10pt, then \normalsize; \@seccntformat adds the period and \enspace.
  if (baseClassName === 'mwrep') {
    return {
      part: { ...style('LARGE', null, null), align: 'center' },
      chapter: style('LARGE', '56pt', '24pt'),
      section: { ...style('large', '24pt', '10pt'), labelSep: '.5em' },
      subsection: { ...style('normal', '16pt', '6pt'), labelSep: '.5em' },
      subsubsection: { ...style('normal', '10pt', '4pt'), labelSep: '.5em' },
    };
  }
  // tufte-common.def:1611-1647: italic titlesec headings, chapter in the
  // display shape with the bare number 0pt above a \huge title.
  if (baseClassName === 'tufte-book' || baseClassName === 'tufte-handout') {
    const italic = { series: 'normal', shapeFont: 'italic', family: 'rmfamily' };
    const book = baseClassName === 'tufte-book';
    return {
      part: book ? style('Huge', null, null) : style('huge', '4ex', '3ex'),
      ...(book ? { chapter: { ...style('huge', '50pt', '40pt'), ...italic, shape: 'display',
        labelSize: metrics.huge, labelBaseline: metrics.hugeBaseline, labelGap: 0 } } : {}),
      section: { ...style('Large', '3.5ex', '2.3ex'), ...italic },
      subsection: { ...style('large', '3.25ex', '1.5ex'), ...italic },
    };
  }
  const komaMode = komaText?.headings.size;
  const koma = komaMode && komaMode !== 'standardclasses'
    ? KOMA_HEADING_SIZES[chaptered ? 'chaptered' : 'article'][komaMode] : null;
  if (koma) {
    // \chapterheadstartvskip turns -factor\baselineskip-\parskip into that
    // magnitude above the head; the prefix line adds .5\baselineskip.
    const parskip = komaText.parskip === 'half' ? .5 : komaText.parskip === 'full' ? 1 : 0;
    const baselineSkip = factor => round5(factor * metrics.baseline) + 'pt';
    return {
      part: chaptered ? style(koma.part, null, null) : style(koma.part, '4ex', '3ex'),
      ...(chaptered ? { chapter: {
        ...style(koma.chapter, baselineSkip(koma.before + parskip), baselineSkip(koma.after)),
        labelSize: metrics[koma.chapter],
        labelBaseline: metrics[koma.chapter + 'Baseline'],
        labelGap: round5(.5 * metrics.baseline),
      } } : {}),
      section: style(koma.section, '3.5ex', '2.3ex'),
      subsection: style(koma.subsection, '3.25ex', '1.5ex'),
      subsubsection: style(koma.subsubsection, '3.25ex', '1.5ex'),
    };
  }
  return {
    part: chaptered ? style('Huge', null, null) : style('huge', '4ex', '3ex'),
    // \@makechapterhead prints "Chapter N" at \huge, then the title at \Huge.
    ...(chaptered ? { chapter: { ...style('Huge', '50pt', '40pt'), labelSize: metrics.huge, labelBaseline: metrics.hugeBaseline } } : {}),
    section: style('Large', '3.5ex', '2.3ex'),
    subsection: style('large', '3.25ex', '1.5ex'),
    subsubsection: style('normal', '3.25ex', '1.5ex'),
  };
}

// Class-source sizes for the abstract, in TeX points: \small font size and
// baselineskip, \topsep / \partopsep of the normalsize list and \topsep at
// \small (size8/9/10/11/12.clo and extsizes size*.clo).
const ABSTRACT_SIZES = {
  8: { small: 7, smallBaseline: 8, topsep: 6, partopsep: 2, topsepSmall: 3 },
  9: { small: 8, smallBaseline: 9, topsep: 6, partopsep: 2, topsepSmall: 3 },
  10: { small: 9, smallBaseline: 11, topsep: 8, partopsep: 2, topsepSmall: 4 },
  11: { small: 10, smallBaseline: 12, topsep: 9, partopsep: 3, topsepSmall: 6 },
  12: { small: 11, smallBaseline: 13.6, topsep: 10, partopsep: 3, topsepSmall: 9 },
  14: { small: 12, smallBaseline: 14, topsep: 12, partopsep: 4, topsepSmall: 9 },
  17: { small: 14, smallBaseline: 17, topsep: 14, partopsep: 5, topsepSmall: 10 },
  20: { small: 17, smallBaseline: 22, topsep: 16, partopsep: 6, topsepSmall: 12 },
};

// article.cls/report.cls/extarticle.cls abstract: the titlepage option branch
// puts an own-page, full-width abstract on the normal body grid; onecolumn
// wraps it in \small quotation; twocolumn uses \section*. book/extbook/
// minimal define no abstract, so their layout is null (the block stays Raw).
// `normal` is the resolved \normalsize (ctex's 10.5bp differs from 10pt).
function resolvedTitlepageOption(baseClassName, options, stockXe) {
  const option = (stockXe&&options.includes('notitlepage') ? 'notitlepage'
    : options.findLast(value=>/^(?:titlepage|notitlepage)$/.test(value))) ?? null;
  if (option === 'titlepage') return true;
  if (option === 'notitlepage') return false;
  // mwrep starts \@titlepagetrue (mwrep.cls:31-32); tufte-book selects the
  // titlepage default and tufte-handout the notitlepage one
  // (tufte-common.def:235-238).
  return ['report', 'book', 'extbook', 'mwrep', 'tufte-book'].includes(baseClassName);
}

// scrextend's extendedfeature=title activates KOMA's title machinery on any
// host class; its titlepage key then overrides the class default. Without the
// feature the package changes no title behaviour (P996), so the key is not read.
function scrextendTitlepage(preamble) {
  const load = [...preamble.matchAll(/\\usepackage\s*(?:\[([^\]]*)\])?\s*\{[^}]*\bscrextend\b[^}]*\}/g)].at(-1);
  const options = String(load?.[1] ?? '').split(',').map(value => value.trim()).filter(Boolean);
  if (!options.includes('extendedfeature=title')) return null;
  const key = options.findLast(value => /^(?:titlepage|notitlepage|firstiscover)(?:=(?:true|false))?$/.test(value));
  if (!key) return null;
  return !/^(?:notitlepage|titlepage=false)$/.test(key);
}

function abstractLayout(baseClassName, classSize, metrics, normal, options, twocolumn, linespread, indent, headings, stockXe) {
  if (!['article', 'report', 'extarticle'].includes(baseClassName)) return null;
  const data = ABSTRACT_SIZES[classSize];
  if (!data) return null;
  const titlepage = resolvedTitlepageOption(baseClassName, options, stockXe);
  const kind = titlepage ? 'titlepage' : twocolumn ? 'section' : 'quotation';
  if (kind === 'section') {
    return {
      kind,
      size: metrics.normal,
      baseline: metrics.baseline * linespread,
      parindent: indent,
      margin: 0,
      titleSize: headings?.section.size ?? metrics.Large,
      titleBaseline: (headings?.section.baseline ?? metrics.LargeBaseline) * linespread,
      titleAlign: 'left',
      before: 3.5 * 0.431 * normal,
      titleGap: 2.3 * 0.431 * normal,
      after: 0,
    };
  }
  if (kind === 'titlepage') {
    return {
      kind,
      size: metrics.normal,
      baseline: metrics.baseline * linespread,
      parindent: indent,
      margin: 0,
      titleSize: metrics.normal,
      titleBaseline: metrics.baseline * linespread,
      titleAlign: 'center',
      before: data.topsep + data.partopsep,
      titleGap: data.topsep + data.partopsep,
      after: 0,
    };
  }
  // \small quotation: \leftmargini of the normalsize list (2.5em onecolumn,
  // 2em twocolumn), \listparindent 1.5em of \small, and the -.5em title gap.
  return {
    kind: 'quotation',
    size: data.small,
    baseline: data.smallBaseline * linespread,
    parindent: 1.5 * data.small,
    margin: normal * (twocolumn ? 2 : 2.5),
    titleSize: data.small,
    titleBaseline: data.smallBaseline * linespread,
    titleAlign: 'center',
    before: data.topsep + data.partopsep,
    titleGap: normal - 0.5 * data.small,
    after: data.topsepSmall + data.partopsep,
  };
}

// Kernel list glue from size8/9/10/11/12.clo (extsizes for 8/9pt) and the
// leftmargini..vi em factors from article.cls. Nested levels reuse the
// normalsize em, so depth is not tied to the browser's font-size inheritance.
const LIST_GLUE = {
  8: {topsep:6, partopsep:2, itemsep:3, parsep:3},
  9: {topsep:6, partopsep:2, itemsep:3.5, parsep:3.5},
  10: {topsep:8, partopsep:2, itemsep:4, parsep:4},
  11: {topsep:9, partopsep:3, itemsep:4.5, parsep:4.5},
  12: {topsep:10, partopsep:3, itemsep:5, parsep:5},
  14: {topsep:12, partopsep:4, itemsep:6, parsep:6},
  17: {topsep:14, partopsep:5, itemsep:7, parsep:7},
  20: {topsep:16, partopsep:6, itemsep:8, parsep:8},
};

function listGeometry(classGroup, classSize, metrics, twocolumn) {
  if (!classGroup || classGroup === 'minimal') return null;
  const glue = LIST_GLUE[classSize];
  if (!glue) return null;
  const em = metrics.normal;
  // artikel3.cls: \leftmargini is the measured \unitindent (normalsize
  // "2.2.2" plus .5em), levels ii-v the (m) \othermargin, vi 1em; \topsep is
  // -.5\parskip because parskip is .5\baselineskip.
  if (classGroup === 'ntg') {
    const units = { 10: [1675100, 1449005], 11: [1834234, 1586659], 12: [1977090, 1712854] }[classSize];
    if (!units) return null;
    const pt = sp => cssPoints(sp / 65536);
    return {
      leftmargins: [pt(units[0]), pt(units[1]), pt(units[1]), pt(units[1]), pt(units[1]), cssPoints(em)],
      labelsep: cssPoints(em * 0.5),
      topsep: cssPoints(-0.25 * metrics.baseline),
      partopsep: '0pt', itemsep: '0pt', parsep: '0pt',
    };
  }
  // mwrep.cls: every level but v/vi is \parindent wide (1.5em, 1em in
  // twocolumn); \@listi has .5\baselineskip topsep and zero nested glue.
  if (classGroup === 'mw') {
    const pi = em * (twocolumn ? 1 : 1.5);
    return {
      leftmargins: [pi, pi, pi, pi, twocolumn ? em * .5 : em, twocolumn ? em * .5 : em].map(cssPoints),
      labelsep: cssPoints(em * 0.5),
      topsep: cssPoints(.5 * metrics.baseline),
      partopsep: '0pt', itemsep: '0pt', parsep: '0pt',
    };
  }
  // tufte-common.def:407-413: 1pc margins and .5pc labelsep, kernel 10pt glue.
  if (classGroup === 'tufte') {
    return {
      leftmargins: Array(6).fill(cssPoints(12)),
      labelsep: cssPoints(6),
      topsep: cssPoints(glue.topsep),
      partopsep: cssPoints(glue.partopsep),
      itemsep: cssPoints(glue.itemsep),
      parsep: cssPoints(glue.parsep),
    };
  }
  const factors = twocolumn ? [2, 2.2, 1.87, 1.7, 1, 1] : [2.5, 2.2, 1.87, 1.7, 1, 1];
  return {
    leftmargins: factors.map(factor => cssPoints(em * factor)),
    labelsep: cssPoints(em * 0.5),
    topsep: cssPoints(glue.topsep),
    partopsep: cssPoints(glue.partopsep),
    itemsep: cssPoints(glue.itemsep),
    parsep: cssPoints(glue.parsep),
  };
}

// fleqn.clo sets \mathindent to \leftmargini at end of class (2.5em of the
// class normalsize, 2em in twocolumn); leqno.clo moves the equation number to
// the left margin. These are the only local display parameters the existing
// layout consumes: counters, \eqref and the global math state stay with
// XeLaTeX. artikel3's \leftmargini is \unitindent (mwrep's is \parindent).
function displayMathLayout(classGroup, classSize, metrics, options, twocolumn) {
  return {
    numberSide: options.includes('leqno') ? 'left' : 'right',
    align: options.includes('fleqn') ? 'left' : 'center',
    indent: classGroup === 'ntg' ? ({ 10: 25.56, 11: 27.98819, 12: 30.168 }[classSize] ?? metrics.normal * 2.5)
      : classGroup === 'mw' ? metrics.normal * (twocolumn ? 1 : 1.5)
      : metrics.normal * (twocolumn ? 2 : 2.5),
  };
}

// Local line-box context for the current paragraph. Only a class declaration
// the browser can trust may drive the page frame and the breaker: an unknown
// class/size keeps the display fallback, and geometry.sty (or a runtime
// \geometry) owns the text block. Everything else (macro preamble, packages,
// language options) is opaque to this context and stays in Source.
const FRAME_CLASSES = new Set(['article', 'report', 'book', 'minimal', 'extarticle', 'extbook',
  'scrartcl', 'scrreprt', 'scrbook', 'scrguide', 'memoir', 'scrlttr2',
  'artikel3', 'mwrep', 'tufte-book', 'tufte-handout']);
function paragraphContext(preamble, declaration, rawClassName, classSizeAuthoritative, pageLayout, indent, baseline) {
  const source = texDeclarations(preamble);
  const geometry = /\\usepackage(?:\[[^\]]*\])?\{[^}]*\bgeometry\b[^}]*\}/.test(source) || /\\geometry\s*\{/.test(source);
  const frame = declaration.present && classSizeAuthoritative && !geometry &&
    FRAME_CLASSES.has(rawClassName) ? 'class' : 'display';
  return {
    frame,
    lineWidth: cssPoints(pageLayout.columnWidth),
    columnSep: cssPoints(pageLayout.columnSep),
    parIndent: cssPoints(indent),
    baselineSkip: cssPoints(baseline),
    // Class defaults for the remaining local paragraph skips; left/right
    // indent and family/series/shape stay with the editable DOM and marks.
    leftIndent: '0pt',
    rightIndent: '0pt',
    beforeSkip: '0pt',
    afterSkip: '0pt',
  };
}

// size10/11/12.clo: the named size commands by class option, in TeX points.
// \@ixpt..\@xxvpt are the decimal constants of latex.ltx (small in size12.clo
// is \@xipt = 10.95, not 11; verified against a real 12pt \typeout).
const CLASS_SIZE_TABLES = {
  10: { tiny: 5, scriptsize: 7, footnotesize: 8, small: 9, normalsize: 10, large: 12, Large: 14.4, LARGE: 17.28, huge: 20.74, Huge: 24.88 },
  11: { tiny: 6, scriptsize: 8, footnotesize: 9, small: 10, normalsize: 10.95, large: 12, Large: 14.4, LARGE: 17.28, huge: 20.74, Huge: 24.88 },
  12: { tiny: 6, scriptsize: 8, footnotesize: 10, small: 10.95, normalsize: 12, large: 14.4, Large: 17.28, LARGE: 20.74, huge: 24.88, Huge: 24.88 },
};
// The baselineskip half of the same \fontsize pairs. \selectfont multiplies
// this by the current \baselinestretch, which a preamble \linespread sets
// (verified: \linespread{2} turns 14.5 into 29.0 and 13.6 into 27.2).
const CLASS_BASELINE_TABLES = {
  10: { tiny: 6, scriptsize: 8, footnotesize: 9.5, small: 11, normalsize: 12, large: 14, Large: 18, LARGE: 22, huge: 25, Huge: 30 },
  11: { tiny: 7, scriptsize: 9.5, footnotesize: 11, small: 12, normalsize: 13.6, large: 14, Large: 18, LARGE: 22, huge: 25, Huge: 30 },
  12: { tiny: 7, scriptsize: 9.5, footnotesize: 12, small: 13.6, normalsize: 14.5, large: 18, Large: 22, LARGE: 25, huge: 30, Huge: 30 },
};
// ctex-c5size.clo / ctex-cs4size.clo redefine the named sizes from zihao values.
// ctex only ships these two tables; scheme=chinese picks zihao 5 unless a class
// size option (which selects the standard tables) or zihao option overrides it.
const CTEX_SIZE_TABLES = {
  5: { tiny: '7', scriptsize: '-6', footnotesize: '6', small: '-5', normalsize: '5', large: '-4', Large: '-3', LARGE: '-2', huge: '2', Huge: '1' },
  '-4': { tiny: '-6', scriptsize: '6', footnotesize: '-5', small: '5', normalsize: '-4', large: '-3', Large: '-2', LARGE: '2', huge: '-1', Huge: '1' },
};

export function namedFontSizes(preamble = '') {
  const options = (/\\documentclass(?:\[([^\]]*)\])?/.exec(preamble)?.[1] ?? '')
    .split(',').map(option => option.trim());
  const explicitSize = options.includes('12pt') ? 12 : options.includes('11pt') ? 11 : options.includes('10pt') ? 10 : null;
  const chinese = resolveChineseProfile({ preamble });
  const zihao = chinese.scheme === 'chinese' ? String(chinese.zihao) : null;
  const ctexTable = zihao && (chinese.zihaoExplicit ? CTEX_SIZE_TABLES[zihao]
    : explicitSize === null ? CTEX_SIZE_TABLES['5'] : null);
  const base = CLASS_SIZE_TABLES[explicitSize ?? 10];
  const baselineTable = CLASS_BASELINE_TABLES[explicitSize ?? 10];
  // ctex sets \linespread{1.3} in the chinese scheme; an explicit preamble
  // \linespread replaces it. \selectfont applies it to every named size.
  const linespread = readLinespread(preamble) ?? (chinese.scheme === 'chinese' ? 1.3 : 1);
  const sizes = Object.fromEntries(Object.keys(base).map(name => [
    name,
    Number((ctexTable ? ZIHAO_TEX[ctexTable[name]] : base[name]).toFixed(4)),
  ]));
  // \ctex_set_font_size:Nnn declares the baseline as size*6/5.
  const baselines = Object.fromEntries(Object.keys(base).map(name => {
    const baseline = ctexTable ? ZIHAO_TEX[ctexTable[name]] * 1.2 : baselineTable[name];
    return [name, Number((baseline * linespread).toFixed(4))];
  }));
  // Non-enumerable: existing callers deep-compare or JSON-serialize the size
  // map, while the paragraph declaration snapshot reads these two.
  Object.defineProperties(sizes, {
    baselines: {value: baselines},
    linespread: {value: linespread},
  });
  return sizes;
}

export function namedTableFontMetrics(preamble, classSize) {
  const baselines = {
    10: { small: 11, footnotesize: 9.5, scriptsize: 8 },
    11: { small: 12, footnotesize: 11, scriptsize: 9.5 },
    12: { small: 13.6, footnotesize: 12, scriptsize: 9.5 },
  }[classSize];
  if (!baselines) return {};
  const sizes = namedFontSizes(preamble);
  const spread = readLinespread(preamble) ?? (resolveChineseProfile({preamble}).scheme === 'chinese' ? 1.3 : 1);
  return Object.fromEntries(Object.entries(baselines).map(([name, baseline]) => {
    const size = sizes[name];
    const line = size === CLASS_SIZE_TABLES[classSize][name] ? baseline : size * 1.2;
    return [name, { size: cssPoints(size), lineHeight: cssPoints(line * spread), opticalSize: size <= 9 ? Math.max(7, Math.round(size)) : 10 }];
  }));
}

export function typesetProfile(preamble = '', activeFonts, engineOverride) {
  const declaration = classDeclaration(preamble);
  const options = declaration.options;
  const rawClassName = declaration.present ? declaration.rawClassName.toLowerCase() : 'article';
  const className = rawClassName;
  const engine = engineOverride || 'xelatex';
  const chinese = resolveChineseProfile({ preamble });
  // standalone.cls loads article unless a different base is explicitly requested.
  const standalone = (!engineOverride || engineOverride==='xelatex') && rawClassName==='standalone' &&
    !options.some(option=>/^class\s*=/.test(option));
  const baseClassName = standalone ? 'article' : chinese.enabled ? chinese.baseClassName : rawClassName;
  const fonts = readFonts(preamble, options, activeFonts, engine);
  const staticFonts = !engineOverride || engineOverride === 'xelatex' ? staticFontDeclarations(preamble) : null;
  const explicitSpread = staticFonts ? staticFonts.spread : readLinespread(preamble);
  const chineseScheme = chinese.scheme === 'chinese';
  const linespread = explicitSpread ?? (chineseScheme ? 1.3 : 1);
  const explicit = staticFonts ? staticFonts.font : readFontsize(preamble);
  const baselineskip = staticFonts ? staticFonts.baseline : readBaselineskip(preamble);
  const classGroup = CLASS_GROUPS[baseClassName] ?? null;
  const koma = classGroup === 'koma';
  // A letter class owns typearea's page but no sectioning and no title page.
  const letter = classGroup === 'letter';
  // Class options that steer KOMA text layout (headings, parskip, titlepage,
  // numbers, captions); null for every other class family.
  const komaText = komaTextProfile(options, rawClassName);
  // KOMA-Script also accepts fontsize=<n>pt; the stock classes keep the exact
  // <n>pt token.
  const sizeOption = option => {
    const match = /^(?:fontsize\s*=\s*)?(\d+(?:\.\d+)?)\s*pt$/i.exec(option);
    return match ? Number.parseFloat(match[1]) : null;
  };
  const sizes = CLASS_SIZES[classGroup] ?? [];
  // The stock classes use unstarred \ProcessOptions, which runs declarations in class order.
  const stockXe = (!engineOverride || engineOverride==='xelatex') && Boolean(CLASS_GROUPS[rawClassName]);
  const classSize = (koma || letter ? options.map(sizeOption).findLast(size=>sizes.includes(size))
    : stockXe ? sizes.findLast(size=>options.includes(size+'pt'))
    : options.map(sizeOption).findLast(size=>sizes.includes(size))) ?? null;
  const effectiveClassSize = classSize ?? (koma ? 11 : letter ? 12 : 10);
  // An unknown class or a size-like option the class does not implement leaves
  // the 10pt display fallback, which must not pose as a legal class size.
  let classSizeAuthoritative = declaration.present && classGroup !== null &&
    !(classSize === null && options.some(option => sizeOption(option) !== null));
  const metrics = classGroup === 'minimal' ? MINIMAL_METRICS
    : classGroup === 'tufte' ? TUFTE_METRICS
    : classGroup === 'memoir' && effectiveClassSize === 9 ? { ...TEXT_SIZES[9], baseline: 10, indent: 12 }
    : classGroup ? TEXT_SIZES[effectiveClassSize] : TEXT_SIZES[10];
  const standardBaseline = metrics.baseline;
  const standardIndent = metrics.indent;
  const zihao = chinese.zihao == null ? null : String(chinese.zihao).trim();
  const zihaoFalse = zihao !== null && /^(?:false|none)$/i.test(zihao);
  const zihaoSize = zihao && !zihaoFalse && chinese.zihaoExplicit ? ZIHAO_TEX[zihao] ?? null : null;
  // Standard title dates use \large. CTeX's two Chinese size tables redefine it.
  let titleDateSize = metrics.large ?? metrics.normal;
  if (zihaoSize === ZIHAO_TEX['-4']) titleDateSize = ZIHAO_TEX['-3'];
  else if (zihaoSize === ZIHAO_TEX[5] || (chineseScheme && classSize === null && !zihaoFalse)) titleDateSize = ZIHAO_TEX['-4'];

  let size, baseline, indent;
  if (explicit) {
    size = explicit.size;
    baseline = explicit.baseline * linespread;
    indent = chineseScheme ? (chinese.autoindent ? size * 2 : standardIndent) : standardIndent;
  } else if (chineseScheme) {
    if (zihaoSize !== null) {
      size = zihaoSize;
      baseline = size * 1.2 * linespread;
    } else if (zihaoFalse || classSize !== null) {
      size = effectiveClassSize;
      baseline = standardBaseline * linespread;
    } else {
      size = ZIHAO_TEX[5];
      baseline = size * 1.2 * linespread;
    }
    indent = chinese.autoindent ? size * 2 : standardIndent;
  } else if (zihaoSize !== null) {
    size = zihaoSize;
    baseline = size * 1.2 * linespread;
    indent = standardIndent;
  } else {
    size = metrics.normal;
    baseline = standardBaseline * linespread;
    indent = standardIndent;
  }
  if (baselineskip) baseline = baselineskip;
  // The class files set \parindent to 1em of the class normalsize when
  // twocolumn is active; the ctex scheme computes its own indent later.
  const twocolumn = stockXe ? options.includes('twocolumn')
    : options.findLast(option=>/^(?:onecolumn|twocolumn)$/.test(option))==='twocolumn';
  if (twocolumn && !chinese.enabled && classGroup && classGroup !== 'minimal') indent = metrics.normal;
  // KOMA-Script sets \parindent to 1em of \normalsize for every class size,
  // and the parskip modes cancel the first-line indent instead. scrlttr2 keeps
  // the same 1em indent with parskip off and defines no parskip class keys.
  if (koma && !chinese.enabled) indent = komaText.parskip !== 'off' ? 0 : metrics.normal;
  if (letter && !chinese.enabled) indent = metrics.normal;
  // artikel3 sets \parindent 0 and replaces it with .5\baselineskip parskip;
  // mwrep sets 1.5em (1em in twocolumn).
  if (classGroup === 'ntg' && !chinese.enabled) indent = 0;
  if (classGroup === 'mw' && !chinese.enabled) indent = metrics.normal * (twocolumn ? 1 : 1.5);
  if (staticFonts?.indent != null && !chinese.enabled) indent = staticFonts.indent;

  const pageStyleCommand = [...preamble.matchAll(/\\pagestyle\s*\{([^}]*)\}/g)].at(-1);
  const headings = classGroup && classGroup !== 'minimal' && !letter
    ? headingParameters(baseClassName, metrics, komaText) : null;
  const titleStyles=engine==='xelatex'&&headings?xeHeadingStyles(preamble,headings,metrics):null;
  const pageLayout = classPageLayout(baseClassName, effectiveClassSize, metrics, options, classSizeAuthoritative, stockXe,twocolumn);
  const geometryClass=classPageMetrics(baseClassName,effectiveClassSize);
  let classFurniture=null;
  if(geometryClass&&FRAME_CLASSES.has(rawClassName)&&[10,11,12].includes(effectiveClassSize)&&pageLayout.paper){
    const book=isChapteredClass(baseClassName)&&baseClassName!=='report';
    const marginparSep=pageLayout.twocolumn?10:book?7:effectiveClassSize===10?11:10;
    const outside=(pageLayout.paperWidth-pageLayout.textWidth)*(pageLayout.twoside?.6:.5);
    const marginparWidth=Math.trunc(Math.min(2*IN,outside-marginparSep-(pageLayout.twoside?.4:.8)*IN));
    classFurniture={marginparSep,marginparWidth,footnoteSep:({10:9,11:10,12:10.8})[effectiveClassSize]};
  }
  const geometry=engine==='xelatex'&&classSizeAuthoritative&&geometryClass&&
    xeGeometryRegisters(preamble,{...pageLayout,...geometryClass,...classFurniture,baseline,classSize:effectiveClassSize});
  if(geometry&&!geometry.diagnostics.length){
    const pt=value=>value/65536;
    Object.assign(pageLayout,{
      paper:geometry.paper,orientation:geometry.orientation,twoside:geometry.twoside,
      paperWidth:pt(geometry.paperWidth),paperHeight:pt(geometry.paperHeight),
      textWidth:pt(geometry.textWidth),textHeight:pt(geometry.textHeight),
      leftMargin:pt(geometry.left),rightMargin:pt(geometry.right),topMargin:pt(geometry.top),
      columnSep:pt(geometry.columnSep),
      columnWidth:pt(pageLayout.twocolumn?(geometry.textWidth-geometry.columnSep)/2:geometry.textWidth),
    });
  }
  // KOMA-Script typearea, memoir, artikel3, mwrep and tufte-latex own the page
  // when no geometry provider does; their derived registers replace the
  // display page layout. A model that cannot certify the class layout keeps
  // the display fallback.
  if(engine==='xelatex'&&classSizeAuthoritative&&!geometry){
    const registers = classPageRegisters(preamble);
    if(registers&&!registers.diagnostics.length){
      const pt=value=>value/65536;
      Object.assign(pageLayout,{
        paper:registers.paper,orientation:registers.orientation,twoside:registers.twoside,
        paperWidth:pt(registers.paperWidth),paperHeight:pt(registers.paperHeight),
        textWidth:pt(registers.textWidth),textHeight:pt(registers.textHeight),
        leftMargin:pt(registers.left),rightMargin:pt(registers.right),topMargin:pt(registers.top),
        columnSep:pt(registers.columnSep),
        columnWidth:pt(registers.twocolumn?(registers.textWidth-registers.columnSep)/2:registers.textWidth),
      });
    } else if(registers||classGroup==='koma'||classGroup==='memoir'||
      classGroup==='ntg'||classGroup==='mw'||classGroup==='tufte') classSizeAuthoritative=false;
  }
  const twoside = pageLayout.twoside;
  const abstract = classSizeAuthoritative
    ? abstractLayout(baseClassName, effectiveClassSize, metrics, size, options, pageLayout.twocolumn, linespread, indent, headings, stockXe)
    : null;
  const displayMath = classSizeAuthoritative && classGroup !== 'minimal'
    ? displayMathLayout(classGroup, effectiveClassSize, metrics, options, pageLayout.twocolumn) : null;

  // book.cls starts in headings, and ctex's heading machinery selects headings
  // for article-like classes; report (ctexrep included) keeps plain. KOMA
  // classes install scrlayer-scrpage's scrheadings when that package loads;
  // otherwise only scrbook starts in headings (scrartcl/scrreprt end in plain,
  // measured on the installed 3.49.2 sources).
  const scrlayerLoad = [...preamble.matchAll(/\\usepackage\s*(?:\[([^\]]*)\])?\s*\{[^}]*\bscrlayer-scrpage\b[^}]*\}/g)].at(-1);
  const scrlayerOptions = String(scrlayerLoad?.[1] ?? '').split(',').map(option => option.trim()).filter(Boolean);
  const scrlayerSet = scrlayerOptions.find(option => /^pagestyleset\s*=/.test(option))?.split('=')[1]?.trim();
  const scrlayer = scrlayerLoad ? {
    loaded: true,
    automark: scrlayerOptions.includes('automark'),
    // scrlayer's default is autooneside=true; only an explicit false turns the
    // one-sided special case off.
    autooneside: !scrlayerOptions.some(option => /^autooneside\s*=\s*false$/i.test(option)),
    pagestyleset: scrlayerSet ?? (koma ? 'KOMA-Script' : 'standard'),
  } : null;
  const defaultStyle = scrlayer ? 'scrheadings'
    : koma ? (baseClassName === 'scrbook' ? 'headings' : 'plain')
    // memoir ends in headings, or plain under the article option (memoir.cls:12303-12308).
    : baseClassName === 'memoir' ? (options.includes('article') ? 'plain' : 'headings')
    : baseClassName === 'book' || (baseClassName === 'article' && chinese.heading) ? 'headings' : 'plain';
  return {
    className: baseClassName,
    rawClassName,
    baseClassName,
    engine,
    fontSize: cssPoints(size),
    titleDateFontSize: cssPoints(titleDateSize),
    lineHeight: cssPoints(baseline),
    paragraphIndent: cssPoints(indent),
    classSize: effectiveClassSize,
    classSizeAuthoritative,
    headingParameters: titleStyles?.styles??headings,
    ...(titleStyles&&{titleStyles}),
    abstractLayout: abstract,
    // The stock classes split \maketitle onto its own page only in the
    // \if@titlepage branch. article/extarticle default to the same-page
    // title block; report/book/extbook and an explicit titlepage option do not.
    // KOMA classes resolve their own default (scrartcl false, others true).
    titlepageEnabled: classSizeAuthoritative
      ? (scrextendTitlepage(preamble) ?? (komaText ? komaText.titlepage : resolvedTitlepageOption(baseClassName, options, stockXe))) : false,
    // KOMA parskip modes replace the first-line indent with inter-paragraph
    // glue: half = .5\baselineskip, full = \baselineskip of the class size.
    ...(komaText && komaText.parskip !== 'off'
      ? { paragraphSpacing: cssPoints((komaText.parskip === 'half' ? .5 : 1) * standardBaseline) } : {}),
    // artikel3 replaces the zero indent with .5\baselineskip paragraph glue
    // (artikel3.cls:131-133).
    ...(classGroup === 'ntg' ? { paragraphSpacing: cssPoints(.5 * standardBaseline) } : {}),
    displayMath,
    pageStyle: geometry?.style&&(!pageStyleCommand||geometry.styleFrom>pageStyleCommand.index)
      ? geometry.style : pageStyleCommand?.[1]?.trim() || defaultStyle,
    ...(scrlayer && {scrlayer}),
    twoside,
    pageLayout,
    ...(geometry&&{geometry}),
    paragraphContext: paragraphContext(preamble, declaration, rawClassName, classSizeAuthoritative, pageLayout, indent, baseline),
    indentFirst: chineseScheme ? chinese.autoindent : /\\usepackage(?:\[[^\]]*\])?\{[^}]*indentfirst\b/.test(preamble),
    fonts,
    // Only an explicit Kerning/Ligatures declaration changes the DOM feature
    // settings; an absent declaration keeps the browser defaults untouched.
    ...(engine === 'xelatex' && fonts.latinFeatures ? {latinFeatures: fonts.latinFeatures} : {}),
    classPresent: declaration.present,
    classOptionsRaw: declaration.classOptionsRaw,
    unsupportedClassOptions: declaration.unsupportedClassOptions,
  };
}

// Kernel list geometry for the current class size. This stays outside the
// profile object so existing profile snapshots keep their exact shape.
export function setspaceBaseline(preamble,profile,factor) {
  const current=staticFontDeclarations(preamble).spread ??
    (resolveChineseProfile({preamble}).scheme==='chinese'?1.3:1);
  const baseline=Number.parseFloat(profile.lineHeight)/current;
  return Number.isFinite(factor)&&factor>0&&factor<=20 ? baseline*factor : null;
}

export function listGeometryFor(preamble = '', engineOverride) {
  const profile = typesetProfile(preamble, undefined, engineOverride);
  if (!profile.classSizeAuthoritative) return null;
  const classGroup = CLASS_GROUPS[profile.baseClassName] ?? null;
  const metrics = classGroup === 'minimal' ? MINIMAL_METRICS
    : classGroup ? TEXT_SIZES[profile.classSize] : TEXT_SIZES[10];
  return listGeometry(classGroup, profile.classSize, metrics, profile.pageLayout.twocolumn);
}

// LaTeX's single-column queues, after paragraph and caption boxes have been measured.
export function planFloatColumn(items,geometry,{topnumber=2,bottomnumber=1,totalnumber=3,topfraction=.7,bottomfraction=.3,
  textfraction=.2,floatpagefraction=.5,floatsep=12*96/72.27,textfloatsep=20*96/72.27,intextsep=12*96/72.27,
  dbltopnumber=2,dbltopfraction=.7,dblfloatpagefraction=.5,dblfloatsep=floatsep,dbltextfloatsep=textfloatsep,
  floatPageSep=8*96/72.27,dblFloatPageSep=floatPageSep}={}){
  const {pageHeight,pageGap,marginTop,marginBottom,columns=1}=geometry,body=pageHeight-marginTop-marginBottom;
  if(!(body>0)||items.some(item=>!Number.isFinite(item.height)||item.height<0))return null;
  if(columns===1&&!items.some(item=>item.kind&&item.placement!=='H'))return null;
  const top=[],bottom=[],inline=[],positions=[],columnAt=[],used={top:0,bottom:0};
  const lastPlace=new Map();
  const pitch=pageHeight+pageGap;
  let space=body,total=totalnumber,text=0,pages=0,column=0,wideHeight=0,deferred=[];
  const place=(item,y,at=column)=>{positions[item.index]=y;columnAt[item.index]=at;};
  const nextColumn=()=>{
    if(++column===columns){column=0;pages++;wideHeight=0;}
    space=body-wideHeight;
  };
  const insert=(item,where,limit,ratio,force)=>{
    const queue=where==='top'?top:bottom,sep=queue.length?floatsep:textfloatsep;
    if((!force&&limit<=queue.length)||
        (!force&&item.height>=body*ratio-used[where])||
        item.height+sep+Math.max(text,force?0:textfraction*body)>=space)return false;
    queue.push(item);
    used[where]+=item.height+sep;space-=item.height+sep;total--;
    lastPlace.set(item.kind,where);
    return true;
  };
  const spans=item=>columns===2&&item.span;
  const places=item=>(item.placement||(spans(item)?'tp':'tbp')).replace(/\s+/g,'').replace(/^(!?)h$/,'$1ht');
  const queue=(item,here=true)=>{
    const placement=places(item);
    const force=placement.includes('!'),prior=lastPlace.get(item.kind);
    if(!spans(item)&&prior!=='deferred'&&(force||total>0)){
      if(here&&prior!=='bottom'&&placement.includes('h')&&item.height+intextsep+Math.max(text,force?0:textfraction*body)<space&&
          item.height+text+2*intextsep<=space){
        inline.push({...item,before:intextsep,after:intextsep});
        text+=item.height+2*intextsep;total--;lastPlace.set(item.kind,'here');
        return;
      }
      if(prior!=='bottom'&&prior!=='here'&&placement.includes('t')&&insert(item,'top',topnumber,topfraction,force))return;
      if(placement.includes('b')&&insert(item,'bottom',bottomnumber,bottomfraction,force))return;
    }
    lastPlace.set(item.kind,'deferred');
    deferred.push(item);
  };
  const ship=()=>{
    let y=pages*pitch+marginTop+wideHeight;
    for(const [index,item] of top.entries()){
      place(item,y);y+=item.height+(index===top.length-1?textfloatsep:floatsep);
    }
    for(const [index,item] of inline.entries()){
      if(index===0)y+=item.startInset??0;
      y+=item.before??0;
      place(item,y);y+=item.height+(item.after??0);
    }
    y=pages*pitch+pageHeight-marginBottom-used.bottom+(bottom.length?textfloatsep:0);
    for(const item of bottom){place(item,y);y+=item.height+floatsep;}
    nextColumn();
    top.length=bottom.length=inline.length=text=0;
    total=totalnumber;used.top=used.bottom=0;lastPlace.clear();
  };
  const floatPage=(clear,wide=false)=>{
    const hold=new Set(),batch=[];
    let height=0;
    const room=body-(wide?0:wideHeight),naturalSep=wide?dblFloatPageSep:floatPageSep;
    for(const item of deferred){
      const size=item.height+(batch.length?naturalSep:0);
      if(hold.has(item.kind)||Boolean(spans(item))!==wide||(!clear&&!places(item).includes('p'))||height+size>room){
        hold.add(item.kind);continue;
      }
      batch.push(item);height+=size;
    }
    if(!batch.length||!clear&&height<=room*(wide?dblfloatpagefraction:floatpagefraction))return false;
    const fil=(room-height)/(2*batch.length);
    let y=pages*pitch+marginTop+(wide?0:wideHeight)+fil;
    for(const item of batch){place(item,y,wide?0:column);y+=item.height+naturalSep+2*fil;}
    if(wide)pages++;else nextColumn();
    const placed=new Set(batch);
    deferred=deferred.filter(item=>!placed.has(item));
    return true;
  };
  const startWide=()=>{
    if(columns===1||column!==0)return;
    while(floatPage(false,true)){}
    const hold=new Set(),pending=[];
    let count=0,y=pages*pitch+marginTop;
    for(const item of deferred){
      const placement=places(item),force=placement.includes('!');
      const sep=count?dblfloatsep:dbltextfloatsep;
      if(!spans(item)||hold.has(item.kind)||!placement.includes('t')||
          !force&&count>=dbltopnumber||
          item.height>=body*(force?1:dbltopfraction)-wideHeight||item.height+sep>=space){
        hold.add(item.kind);pending.push(item);continue;
      }
      place(item,y,0);y+=item.height+dblfloatsep;
      wideHeight+=item.height+sep;space-=item.height+sep;count++;
    }
    deferred=pending;
  };
  const clearFloats=()=>{
    if(column!==0)nextColumn();
    while(deferred.length){
      if(spans(deferred[0])){if(column!==0)nextColumn();floatPage(true,true);}
      else floatPage(true);
    }
  };
  for(const item of items){
    if(item.height>body)return null;
    if(item.kind&&item.placement!=='H'){
      if(!/^!?[htbp]+$/.test(places(item))||item.height>=body)return null;
      queue(item);continue;
    }
    // A column ends at the last baseline plus the TeX glyph depth. CSS
    // includes the unused part of the line box past that depth.
    const trailingLeading=item.text?3:0;
    while(item.height+text>space+trailingLeading||item.forceBreak&&(inline.length||item.forceBreak==='clear'&&column!==0)){
      ship();
      if(item.forceBreak==='clear')clearFloats();
      else {
        startWide();
        while(floatPage(false)){if(column===0)startWide();}
      }
      const remaining=deferred;deferred=[];
      for(const pending of remaining)queue(pending,false);
    }
    inline.push(item);text+=item.height;
  }
  if(inline.length||top.length||bottom.length)ship();
  if(column!==0)nextColumn();
  clearFloats();
  return {positions,columnAt,pageCount:Math.max(1,pages)};
}

export function kernelFloatParameters(preamble,classSize=10){
  const pt=96/72.27;
  const result=classSize===12?{floatsep:14*pt,intextsep:14*pt,dblfloatsep:14*pt,floatPageSep:10*pt}:{};
  for(const token of staticCommands(preamble)){
    const argumentsAt=token.index+token.value.length;
    if(token.value==='\\setcounter'){
      const match=/^\s*\{(topnumber|bottomnumber|totalnumber|dbltopnumber)\}\s*\{\s*(\d+)\s*\}/.exec(preamble.slice(argumentsAt));
      if(match)result[match[1]]=Number(match[2]);
    }else if(token.value==='\\renewcommand'){
      const match=/^\s*\{?\s*\\((?:dbl)?topfraction|bottomfraction|textfraction|(?:dbl)?floatpagefraction)\s*\}?\s*\{\s*((?:0?(?:\.\d+)|[01]))\s*\}/.exec(preamble.slice(argumentsAt));
      if(match)result[match[1]]=Number(match[2]);
    }else if(token.value==='\\setlength'){
      const match=/^\s*\{\s*\\((?:dbl)?(?:text)?floatsep|intextsep)\s*\}\s*\{\s*(\d*\.?\d+)\s*(pt|bp|cm|mm|in)(?=\s|\})/.exec(preamble.slice(argumentsAt));
      if(match)result[match[1]]=Number(match[2])*{pt,bp:96/72,cm:96/2.54,mm:96/25.4,in:96}[match[3]];
    }
  }
  return result;
}

export function planPagination(blocks, { pageHeight, pageGap, marginTop, marginBottom }) {
  if (![pageHeight, pageGap, marginTop, marginBottom].every(Number.isFinite) || pageHeight <= marginTop + marginBottom) {
    throw new TypeError('Invalid page geometry');
  }

  const translations = Array(blocks.length).fill(0);
  const breaks = [];
  const pitch = pageHeight + pageGap;
  const bodyHeight = pageHeight - marginTop - marginBottom;
  // CSS line boxes include half-leading below the glyphs. TeX's page builder
  // admits the final baseline according to the glyph depth instead, which is
  // about 2.7 CSS px for the 10/12 pt article profile.
  const tolerance = 3;
  let translation = 0;
  let pageIndex = 0;
  let fragmentStart = 0;

  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    let top = block.top + translation;
    let bottom = top + block.height;
    const pageStart=marginTop+(block.pageStartAdjustment??0);
    let bodyTop = pageIndex * pitch + pageStart;
    let bodyBottom = pageIndex * pitch + pageHeight - marginBottom;
    if(pageIndex>fragmentStart)bodyBottom-=block.reserveBottom??0;
    const next = blocks[index + 1];
    let groupBottom = block.keepWithNext && next ? next.top + next.height + translation : bottom;
    groupBottom=Math.max(groupBottom,top+(block.minimumRemaining??0));
    const groupHeight = groupBottom - top;
    const canMove = block.canMove !== false && block.height <= bodyHeight + tolerance && groupHeight <= bodyHeight + tolerance;

    if (block.forceBreak) {
      let nextPage = pageIndex + 1;
      if(block.forceBreak==='odd'&&nextPage%2!==0)nextPage++;
      const nextTop = nextPage * pitch + marginTop;
      if (top < nextTop - tolerance) {
        const space = nextTop - top;
        translation += space;
        top += space;
        bottom += space;
        groupBottom += space;
      }
      pageIndex = Math.max(pageIndex, nextPage);
      bodyTop = pageIndex * pitch + pageStart;
      bodyBottom = pageIndex * pitch + pageHeight - marginBottom;
      const space = bodyTop - top;
      translation += space;
      top += space;
      bottom += space;
      groupBottom += space;
      breaks.push({ index, space, page: pageIndex + 1 });
    }

    // After an oversized block, resume at the next body rather than placing
    // the following block in the page gap.
    if (top < bodyTop - tolerance) {
      const space = bodyTop - top;
      translation += space;
      top += space;
      bottom += space;
      groupBottom += space;
    }

    // A display's trailing depth hangs into the margin (TeX breaks at
    // \postdisplaypenalty, before \belowdisplayskip), so admit `hang` more
    // than an ordinary line.
    if ((canMove || block.atomicTable) && top > bodyTop + tolerance && groupBottom > bodyBottom + tolerance + (block.hang ?? 0)) {
      // Move a keep-with-previous chain as a unit when it fits on the next
      // page. This covers display formulas and the first two lines of a
      // paragraph without changing the editable document.
      let breakIndex = index;
      let anchorTop = top;
      if (block.keepWithPrevious && index > 0) {
        let candidate = index - 1;
        while (candidate > 0 && blocks[candidate - 1].keepWithNext) candidate--;
        const candidateTop = blocks[candidate].top + translations[candidate];
        if (candidateTop > bodyTop + tolerance &&
            groupBottom - candidateTop <= bodyHeight + tolerance) {
          breakIndex = candidate;
          anchorTop = candidateTop;
        }
      }
      pageIndex++;
      bodyTop = pageIndex * pitch + (blocks[breakIndex].pageStartAdjustment??0) + marginTop;
      bodyBottom = pageIndex * pitch + pageHeight - marginBottom;
      const space = bodyTop - anchorTop;
      translation += space;
      for (let moved = breakIndex; moved < index; moved++) translations[moved] += space;
      top += space;
      bottom += space;
      breaks.push({ index: breakIndex, space, page: pageIndex + 1 });
    }

    if(block.minimumRemaining)fragmentStart=pageIndex;
    translations[index] = translation;

    // A single table, image, or paragraph can be taller than the body. Do not
    // split its editable DOM; account for every sheet it visually reaches.
    if (block.atomicTable && block.height > bodyHeight + tolerance && next) {
      // An overfull tabular occupies one sheet. Its overflow stays editable in
      // the table viewport; the following block starts on the following sheet.
      pageIndex++;
      translation=pageIndex*pitch+marginTop-next.top;
      continue;
    }
    if (block.atomicTable) continue;
    while (bottom > pageIndex * pitch + pageHeight - marginBottom + tolerance) pageIndex++;
  }

  return { breaks, translations, pageCount: Math.max(1, pageIndex + 1) };
}

export function planTableRows(rows, {
  top, pageHeight, pageGap, marginTop, marginBottom,
  headerHeight = 0, repeatHeader = true, lastRowDepth = 0, pageInset = 0, sections = null,
}) {
  if (!rows.length) return { breaks:[], extra:0, pageCount:1 };
  const pitch = pageHeight + pageGap;
  const bodyHeight = pageHeight - marginTop - marginBottom;
  const tolerance = .5;
  const breaks = [];
  let extra = 0;
  let pageIndex = Math.max(0, Math.floor(top / pitch));
  let bodyBottom = pageIndex * pitch + pageHeight - marginBottom;

  const copies=[];
  const firstHead=sections?.firsthead ?? sections?.head;
  const finalFoot=sections?.lastfoot ?? sections?.foot;
  const copy=(section,y)=>{if(section?.height)copies.push({section:section.kind,top:y});};
  const atTop=Math.abs(top-(pageIndex*pitch+marginTop))<tolerance;
  let firstPadding=(atTop?pageInset:0)+(firstHead?.height??0);
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    let rowTop = top + row.top + extra;
    let rowBottom = rowTop + row.height - lastRowDepth;
    const foot=index===rows.length-1?finalFoot:sections?.foot;
    const reserve=(foot?.height??0)+(index===0?firstPadding:0);
    if (rowBottom + reserve > bodyBottom + tolerance && row.height <= bodyHeight + tolerance) {
      if(index)copy(sections?.foot,rowTop);
      const nextPage = pageIndex + 1;
      const bodyTop = nextPage * pitch + marginTop;
      const section=index===0?firstHead:sections?.head;
      const header = pageInset+(section?.height ?? (repeatHeader && index>0?headerHeight:0));
      copy(section,bodyTop+pageInset);
      firstPadding=0;
      const padding = Math.max(0, bodyTop + header - rowTop);
      if (padding > .01) {
        breaks.push({ row:index, padding, headerTop:bodyTop });
        extra += padding;
        pageIndex = nextPage;
        bodyBottom = pageIndex * pitch + pageHeight - marginBottom;
        rowTop += padding;
        rowBottom += padding;
      }
    }
    if(index===0 && firstPadding){
      copy(firstHead,top+(atTop?pageInset:0));
      breaks.push({row:0,padding:firstPadding});
      extra+=firstPadding;
      rowBottom+=firstPadding;
    }
    if(index===rows.length-1 && finalFoot?.height){
      copy(finalFoot,rowBottom+lastRowDepth);
      extra+=finalFoot.height;
    }
    while (rowBottom > pageIndex * pitch + pageHeight - marginBottom + tolerance) pageIndex++;
  }
  return { breaks, extra, ...(sections?{copies}:{}), pageCount: Math.max(1, pageIndex + 1) };
}
