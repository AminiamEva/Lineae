const TEX_POINT_SCALE = 72 / 72.27;
import { resolveChineseProfile } from './chinese-profile.mjs';
import { classDeclaration, isChapteredClass, texDeclarations } from './counter-profile.mjs';
import { fontspecDeclarations } from '../src/typesetting/font-measurement.mjs';
import { staticCommands } from './source-structure.mjs';
import { standardClassPaper, xeGeometryRegisters } from './geometry.mjs';
import { xeHeadingStyles } from './headings.mjs';
import { packageConfiguration } from './packages.mjs';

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
const CLASS_SIZES = { standard: [10, 11, 12], ext: [8, 9, 10, 11, 12, 14, 17, 20], minimal: [] };
const CLASS_GROUPS = { article: 'standard', report: 'standard', book: 'standard', extarticle: 'ext', extbook: 'ext', minimal: 'minimal' };
const MINIMAL_METRICS = { normal: 10, baseline: 12, indent: 20 };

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
function headingParameters(baseClassName, metrics) {
  if (!metrics) return null;
  const chaptered = isChapteredClass(baseClassName);
  const style = (size, before, after) => ({
    size: metrics[size],
    baseline: size === 'normal' ? metrics.baseline : metrics[size + 'Baseline'],
    series: 'bold', before, after,
  });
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
  return ['report', 'book', 'extbook'].includes(baseClassName);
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

// fleqn.clo sets \mathindent to \leftmargini (2.5em of the class normalsize,
// 2em in twocolumn) and starts every display at it; leqno.clo moves the
// equation number to the left margin. These are the only local display
// parameters the existing layout consumes: counters, \eqref and the global
// math state stay with XeLaTeX.
function displayMathLayout(metrics, options, twocolumn) {
  return {
    numberSide: options.includes('leqno') ? 'left' : 'right',
    align: options.includes('fleqn') ? 'left' : 'center',
    indent: metrics.normal * (twocolumn ? 2 : 2.5),
  };
}

// Local line-box context for the current paragraph. Only a class declaration
// the browser can trust may drive the page frame and the breaker: an unknown
// class/size keeps the display fallback, and geometry.sty (or a runtime
// \geometry) owns the text block. Everything else (macro preamble, packages,
// language options) is opaque to this context and stays in Source.
const FRAME_CLASSES = new Set(['article', 'report', 'book', 'minimal', 'extarticle', 'extbook']);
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
  const sizeOption = option => /^\d+(?:\.\d+)?pt$/.test(option) ? Number.parseFloat(option) : null;
  const sizes = CLASS_SIZES[classGroup] ?? [];
  // The stock classes use unstarred \ProcessOptions, which runs declarations in class order.
  const stockXe = (!engineOverride || engineOverride==='xelatex') && Boolean(CLASS_GROUPS[rawClassName]);
  const classSize = (stockXe ? sizes.findLast(size=>options.includes(size+'pt'))
    : options.map(sizeOption).findLast(size=>sizes.includes(size))) ?? null;
  const effectiveClassSize = classSize ?? 10;
  // An unknown class or a size-like option the class does not implement leaves
  // the 10pt display fallback, which must not pose as a legal class size.
  const classSizeAuthoritative = declaration.present && classGroup !== null &&
    !(classSize === null && options.some(option => sizeOption(option) !== null));
  const metrics = classGroup === 'minimal' ? MINIMAL_METRICS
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
  if (staticFonts?.indent != null && !chinese.enabled) indent = staticFonts.indent;

  const pageStyleCommand = [...preamble.matchAll(/\\pagestyle\s*\{([^}]*)\}/g)].at(-1);
  const headings = classGroup && classGroup !== 'minimal'
    ? headingParameters(baseClassName, metrics) : null;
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
    // sidecap's margincaption and wide options allocate into this register.
    Object.defineProperty(pageLayout,'marginparWidth',{value:marginparWidth,enumerable:false,configurable:true,writable:true});
    Object.defineProperty(pageLayout,'marginparSep',{value:marginparSep,enumerable:false,configurable:true,writable:true});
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
      ...(Number.isFinite(geometry.marginparWidth)&&{marginparWidth:pt(geometry.marginparWidth)}),
      ...(Number.isFinite(geometry.marginparSep)&&{marginparSep:pt(geometry.marginparSep)}),
    });
  }
  const twoside = pageLayout.twoside;
  const abstract = classSizeAuthoritative
    ? abstractLayout(baseClassName, effectiveClassSize, metrics, size, options, pageLayout.twocolumn, linespread, indent, headings, stockXe)
    : null;
  const displayMath = classSizeAuthoritative && classGroup !== 'minimal'
    ? displayMathLayout(metrics, options, pageLayout.twocolumn) : null;

  // book.cls starts in headings, and ctex's heading machinery selects headings
  // for article-like classes; report (ctexrep included) keeps plain.
  const defaultStyle = baseClassName === 'book' || (baseClassName === 'article' && chinese.heading) ? 'headings' : 'plain';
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
    titlepageEnabled: classSizeAuthoritative
      ? resolvedTitlepageOption(baseClassName, options, stockXe) : false,
    displayMath,
    pageStyle: geometry?.style&&(!pageStyleCommand||geometry.styleFrom>pageStyleCommand.index)
      ? geometry.style : pageStyleCommand?.[1]?.trim() || defaultStyle,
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
function planFloatColumnLegacy(items,geometry,{topnumber=2,bottomnumber=1,totalnumber=3,topfraction=.7,bottomfraction=.3,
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

const FLOAT_DEFAULTS={topnumber:2,bottomnumber:1,totalnumber:3,topfraction:.7,bottomfraction:.3,
  textfraction:.2,floatpagefraction:.5,floatsep:12*96/72.27,textfloatsep:20*96/72.27,
  intextsep:12*96/72.27,floatPageSep:8*96/72.27};

// The kernel's \@dbflt defaults starred floats to [tp]; stfloats and
// dblfloatfix extend that to [tbp] so a spanning float may reach the bottom.
function floatPlacement(item,spanBottom=false){
  const fallback=item.span?(spanBottom?'tbp':'tp'):'tbp';
  const raw=String(item.placement??fallback).replace(/\s+/g,'');
  const force=raw.includes('!');
  let bits=raw.replace('!','')||fallback;
  if(!/^[htbp]+$/.test(bits))return null;
  if(bits==='h')bits='ht';
  return {force,bits:new Set(bits.split('')),text:bits};
}

// fewerfloatpages only unravels a prospective float page when the floats are
// few enough, do not require a float page, and leave more free space than
// \floatpagekeepfraction. A float whose size makes t/b impossible behaves as
// p-only (the package's default checktb strategy) so it is never unravelled.
function floatIsPageOnly(item,capacity,spanBottom,params,topFraction,bottomFraction){
  const spec=floatPlacement(item,spanBottom);
  if(!spec)return false;
  if(!spec.bits.has('p'))return false;
  if(spec.force)return !spec.bits.has('t')&&!spec.bits.has('b');
  const canTop=spec.bits.has('t')&&item.height<=topFraction*capacity;
  const canBottom=spec.bits.has('b')&&item.height<=bottomFraction*capacity;
  return !canTop&&!canBottom;
}

function fewerKeepFloatPage(selected,height,body,deferredCount,params,trace,capacity,topFraction,bottomFraction,spanBottom){
  if(!params.fewerfloatpages||params.floatPageDeferLimit===0)return true;
  if(deferredCount>params.floatPageDeferLimit){return true;}
  if(selected.length>=params.floatPageKeepLimit)return true;
  if(selected.some(item=>floatIsPageOnly(item,capacity,spanBottom,params,topFraction,bottomFraction)))return true;
  const free=body-height;
  const keep=fp=>free<=fp*body;
  if(!keep(params.floatPageKeepFraction)){
    if(params.floatPageTrace)trace?.push('fewerfloatpages: ----- current float page unraveled (free space '+
      free.toFixed(5)+' > '+(params.floatPageKeepFraction*body).toFixed(5)+')');
    return false;
  }
  if(params.floatPageTrace)trace?.push('fewerfloatpages: ----- current float page kept, full enough (free space '+
    free.toFixed(5)+' < '+(params.floatPageKeepFraction*body).toFixed(5)+')');
  return true;
}

function floatBreakMode(value){
  if(value==='clear')return 'clear';
  if(value==='odd'||value==='clearodd')return 'clearodd';
  return 'break';
}

function floatLimit(value,force){
  return force&&value===0?1:value;
}

// Single-column LaTeX output routine: each page collects top floats, body
// text, bottom floats and separate float pages. Deferred floats keep their
// per-type source order and are retried at the start of every following page.
export function planFloatColumn(items,geometry,options={}){
  const columns=geometry?.columns??1;
  if(columns===2)return planDoubleColumnFloats(items,geometry,options);
  if(columns!==1)return planFloatColumnLegacy(items,geometry,options);
  return planSingleColumnFloats(items,geometry,options);
}

function planSingleColumnFloats(items,geometry,options={}){
  const {pageHeight,pageGap,marginTop,marginBottom}=geometry;
  const body=pageHeight-marginTop-marginBottom;
  if(!(body>0)||!items.every(item=>Number.isFinite(item.height)&&item.height>=0))return null;
  const params={...FLOAT_DEFAULTS,...options};
  if(params.fewerfloatpages){
    params.floatPageDeferLimit??=3;
    params.floatPageKeepLimit??=3;
    params.floatPageKeepFraction??=params.textfraction??.2;
  }
  const pitch=pageHeight+pageGap;
  const positions=[],columnAt=[],pages=[],floatPages=new Set(),pageStyles={};
  const typePlace=new Map(),trace=[];
  let deferred=[],pageIndex=0,nonConvergent=false,flushed=false,suppressTop=false;
  const itemTotal=items.reduce((sum,item)=>sum+item.height,0);
  const pageLimit=Math.max(4,items.length+2+Math.ceil(itemTotal/body)*2);
  const makePage=()=>({index:pageIndex,top:[],body:[],bottom:[],topUsed:0,bottomUsed:0,
    flowHeight:0,hFloatHeight:0,topCount:0,bottomCount:0,totalCount:0,
    topRoom:params.topfraction*body,bottomRoom:params.bottomfraction*body});
  let page=makePage();
  const place=(item,y)=>{positions[item.index]=y;columnAt[item.index]=0;};
  const newPage=()=>{pageIndex++;page=makePage();typePlace.clear();suppressTop=false;};
  const defer=item=>{typePlace.set(item.kind,'deferred');deferred.push(item);};
  const styleOf=entries=>{
    let style=null;
    for(const item of entries)if(item.floatPageStyle)style=item.floatPageStyle;
    return style;
  };

  function tryPlaceOnPage(item,allowHere){
    const spec=floatPlacement(item);
    if(!spec)return false;
    if(params.dpfloat&&(item.fullPage||item.leftFullPage))return false;
    const kind=item.kind,prior=typePlace.get(kind);
    if(prior==='deferred')return false;
    const textMin=spec.force?0:params.textfraction*body;
    const reserve=Math.max(page.flowHeight,textMin+page.hFloatHeight);
    const colRoom=body-page.topUsed-page.bottomUsed;
    const totalAllows=spec.force||page.totalCount<params.totalnumber;
    if(allowHere&&prior!=='bottom'&&spec.bits.has('h')){
      const sep=params.intextsep;
      if(totalAllows&&colRoom>reserve+item.height+sep){
        page.body.push({...item,float:true,before:sep,after:sep});
        page.flowHeight+=item.height+2*sep;page.hFloatHeight+=item.height+2*sep;
        page.totalCount++;typePlace.set(kind,'here');
        return 'here';
      }
    }
    if(spec.bits.has('t')&&prior!=='here'&&prior!=='bottom'&&!suppressTop){
      const sep=page.top.length?params.floatsep:params.textfloatsep;
      const fraction=spec.force||page.topRoom-page.topUsed>item.height;
      const count=spec.force||page.topCount<floatLimit(params.topnumber,false);
      if(count&&totalAllows&&colRoom>reserve+item.height+sep&&fraction){
        page.top.push(item);page.topUsed+=item.height+sep;
        page.topCount++;page.totalCount++;typePlace.set(kind,'top');
        return 'top';
      }
    }
    if(spec.bits.has('b')){
      const sep=page.bottom.length?params.floatsep:params.textfloatsep;
      const fraction=spec.force||page.bottomRoom-page.bottomUsed>item.height;
      const count=spec.force||page.bottomCount<floatLimit(params.bottomnumber,false);
      if(count&&totalAllows&&colRoom>reserve+item.height+sep&&fraction){
        page.bottom.push(item);page.bottomUsed+=item.height+sep;
        page.bottomCount++;page.totalCount++;typePlace.set(kind,'bottom');
        return 'bottom';
      }
    }
    return false;
  }

  function shipPage(){
    if(!page.top.length&&!page.body.length&&!page.bottom.length)return false;
    const pageTop=page.index*pitch+marginTop;
    let y=pageTop;
    for(const [index,item] of page.top.entries()){
      place(item,y);y+=item.height+(index===page.top.length-1?params.textfloatsep:params.floatsep);
    }
    y=pageTop+page.topUsed;
    for(const [index,item] of page.body.entries()){
      if(item.float){
        y+=item.before??params.intextsep;
        place(item,y);y+=item.height+(item.after??params.intextsep);
      }else{
        if(index===0&&!page.top.length)y+=item.startInset??0;
        place(item,y);y+=item.height;
      }
    }
    const bottomBottom=pageTop+body;
    y=bottomBottom-page.bottomUsed+(page.bottom.length?params.textfloatsep:0);
    for(const item of page.bottom){place(item,y);y+=item.height+params.floatsep;}
    const hasText=page.body.some(item=>!item.float&&item.height>0);
    const floatPage=!hasText&&(page.top.length>0||page.bottom.length>0||page.body.length>0);
    pages.push({index:page.index,top:page.top.map(item=>item.index),body:page.body.map(item=>item.index),
      text:page.body.filter(item=>!item.float).map(item=>item.index),
      bottom:page.bottom.map(item=>item.index),floatPage,
      textHeight:page.flowHeight,topHeight:page.topUsed,bottomHeight:page.bottomUsed});
    if(floatPage){
      floatPages.add(page.index);
      const style=styleOf([...page.top,...page.bottom,...page.body]);
      if(style)pageStyles[page.index]=style;
    }
    newPage();
    return true;
  }

  function tryFloatPage(clear){
    if(page.top.length||page.body.length||page.bottom.length)return false;
    const blocked=new Set(),selected=[];
    let height=0;
    for(const item of deferred){
      if(blocked.has(item.kind))continue;
      const spec=floatPlacement(item);
      const sep=selected.length?params.floatPageSep:0;
      const full=Boolean(params.dpfloat&&(item.fullPage||item.leftFullPage));
      if(!clear&&!spec?.bits.has('p')){blocked.add(item.kind);continue;}
      if(full&&selected.length){blocked.add(item.kind);continue;}
      if(!full&&height+sep+item.height>body){blocked.add(item.kind);continue;}
      if(full&&item.height>body){blocked.add(item.kind);continue;}
      selected.push(item);height+=sep+item.height;
      if(full)break;
    }
    if(!selected.length)return false;
    const full=selected.some(item=>params.dpfloat&&(item.fullPage||item.leftFullPage));
    if(!clear&&!full&&height<=params.floatpagefraction*body)return false;
    if(!clear&&!full&&!fewerKeepFloatPage(selected,height,body,deferred.length,params,trace,
      body,params.topfraction,params.bottomfraction,false))return false;
    // dpfloat's leftfullpage must land on an even-numbered (left) page. The
    // output routine rejects it on an odd page, so insert the facing blank.
    if(full&&selected.some(item=>item.leftFullPage)&&pageIndex%2===0){
      pages.push({index:pageIndex,top:[],body:[],text:[],bottom:[],floatPage:false,blank:true,
        textHeight:0,topHeight:0,bottomHeight:0});
      newPage();
    }
    const pageTop=pageIndex*pitch+marginTop;
    const fil=(body-height)/(2*selected.length);
    let y=pageTop+fil;
    for(const item of selected){
      place(item,y);y+=item.height+params.floatPageSep+2*fil;
    }
    const chosen=new Set(selected);
    deferred=deferred.filter(item=>!chosen.has(item));
    pages.push({index:pageIndex,top:[],body:[],text:[],bottom:selected.map(item=>item.index),
      floatPage:true,textHeight:0,topHeight:0,bottomHeight:height});
    floatPages.add(pageIndex);
    const style=styleOf(selected);
    if(style)pageStyles[pageIndex]=style;
    newPage();
    return true;
  }

  function flushDeferred(){
    let guard=0;
    while(deferred.length){
      if(!tryFloatPage(true)||++guard>pageLimit){nonConvergent=true;break;}
    }
    if(deferred.length){
      const pageTop=pageIndex*pitch+marginTop;
      let y=pageTop;
      const remaining=deferred;deferred=[];
      for(const item of remaining){place(item,y);y+=item.height+params.floatPageSep;}
      pages.push({index:pageIndex,top:[],body:[],text:[],bottom:remaining.map(item=>item.index),
        floatPage:true,textHeight:0,topHeight:0,bottomHeight:y-pageTop});
      floatPages.add(pageIndex);
      const style=styleOf(remaining);
      if(style)pageStyles[pageIndex]=style;
      newPage();
    }
    flushed=true;
  }

  function retryDeferred(){
    const pending=deferred;deferred=[];
    for(const item of pending){
      if(typePlace.get(item.kind)==='deferred'){deferred.push(item);continue;}
      if(!tryPlaceOnPage(item,false)){typePlace.set(item.kind,'deferred');deferred.push(item);}
    }
  }

  function advancePage(mode){
    shipPage();
    if(mode==='clear'||mode==='clearodd')flushDeferred();
    while(tryFloatPage(false)){}
    if((mode==='clearodd')&&pageIndex%2!==0){
      pages.push({index:pageIndex,top:[],body:[],text:[],bottom:[],floatPage:false,blank:true,
        textHeight:0,topHeight:0,bottomHeight:0});
      newPage();
    }
    page=makePage();typePlace.clear();
    retryDeferred();
  }

  const nextFlowHeight=from=>{
    let total=0;
    for(let index=from+1;index<items.length;index++){
      const next=items[index];
      if(next.forceBreak)break;
      if(next.kind&&next.placement!=='H')continue;
      total+=next.height;
      if(!next.keepWithNext)break;
    }
    return total;
  };
  // \FloatBarrier ships the floats that would otherwise cross it. It only
  // ejects a page when something is actually held; the default strict rules
  // also pull the current bottom list back into the deferred queue.
  function handleBarrier(){
    if(!params.placeinsBelow&&page.bottom.length){
      for(const item of page.bottom){typePlace.delete(item.kind);deferred.push(item);}
      page.totalCount-=page.bottom.length;
      page.bottom=[];page.bottomUsed=0;page.bottomCount=0;
    }
    if(deferred.length){
      shipPage();
      flushDeferred();
    }
    suppressTop=!params.placeinsAbove;
  }
  for(let itemIndex=0;itemIndex<items.length;itemIndex++){
    const item=items[itemIndex];
    const dpFull=Boolean(params.dpfloat&&(item.fullPage||item.leftFullPage));
    if(item.height>body&&!dpFull)return null;
    if(item.forceBreak){
      if(item.forceBreak==='barrier')handleBarrier();
      else advancePage(floatBreakMode(item.forceBreak));
      if(!item.kind&&!item.text&&item.height===0)continue;
    }
    if(item.kind&&item.placement!=='H'){
      const spec=floatPlacement(item);
      if(!spec||(!dpFull&&item.height>=body))return null;
      if(typePlace.get(item.kind)==='deferred'){defer(item);continue;}
      if(!tryPlaceOnPage(item,true))defer(item);
      continue;
    }
    const pair=item.keepWithNext?nextFlowHeight(itemIndex):0;
    const needed=Math.max(item.height+pair,item.minimumRemaining??0);
    let guard=0;
    while(page.flowHeight+needed>body-page.topUsed-page.bottomUsed+3){
      const before=pageIndex;
      advancePage('break');
      if(!page.top.length&&!page.body.length&&!page.bottom.length)break;
      if(pageIndex===before&&++guard>items.length+2){nonConvergent=true;break;}
    }
    page.body.push(item);page.flowHeight+=item.height;
  }
  if(page.top.length||page.body.length||page.bottom.length)shipPage();
  flushDeferred();
  const pageCount=Math.max(1,pageIndex);
  return {positions,columnAt,pageCount,pages,floatPages:[...floatPages],pageStyles,
    converged:!nonConvergent,nonConvergent,flushed,trace};
}

// Two-column output routine. Body text fills the left column, then the right;
// each column owns its top/bottom float lists while starred floats live in a
// separate page-wide list and are only considered where both columns share an
// edge (the start of a page). A starred float therefore never shrinks into a
// column, and \clearpage/barriers flush both lists.
function planDoubleColumnFloats(items,geometry,options={}){
  const {pageHeight,pageGap,marginTop,marginBottom}=geometry;
  const body=pageHeight-marginTop-marginBottom;
  if(!(body>0)||!items.every(item=>Number.isFinite(item.height)&&item.height>=0))return null;
  const params={...FLOAT_DEFAULTS,...options};
  if(params.fewerfloatpages){
    params.floatPageDeferLimit??=3;
    params.floatPageKeepLimit??=3;
    params.floatPageKeepFraction??=params.textfraction??.2;
  }
  const spanBottom=Boolean(params.spanBottom??(params.stfloats||params.dblfloatfix));
  const dblTopNumber=params.dbltopnumber??2;
  const dblBottomNumber=spanBottom?(params.dblbotnumber??2):0;
  const dblTopFraction=params.dbltopfraction??params.topfraction;
  const dblBottomFraction=params.dblbottomfraction??dblTopFraction;
  const dblFloatPageFraction=params.dblfloatpagefraction??params.floatpagefraction;
  const dblFloatSep=params.dblfloatsep??params.floatsep;
  const dblTextFloatSep=params.dbltextfloatsep??params.textfloatsep;
  const dblFloatPageSep=params.dblFloatPageSep??params.floatPageSep;
  const pitch=pageHeight+pageGap;
  const positions=[],columnAt=[],pages=[],floatPages=new Set(),pageStyles={},trace=[];
  let deferred=[],pageIndex=0,column=0,nonConvergent=false,flushed=false;
  const itemTotal=items.reduce((sum,item)=>sum+item.height,0);
  const pageLimit=Math.max(4,items.length+2+Math.ceil(itemTotal/body)*2);
  const spanKey=item=>item.span?item.kind+'*':item.kind;
  const styleOf=list=>{let style=null;for(const item of list)if(item.floatPageStyle)style=item.floatPageStyle;return style;};
  const makeColumn=()=>({top:[],body:[],bottom:[],topUsed:0,bottomUsed:0,flowHeight:0,
    hFloatHeight:0,topCount:0,bottomCount:0,totalCount:0,typePlace:new Map()});
  const makePage=()=>({index:pageIndex,wideTop:[],wideBottom:[],wideTopUsed:0,wideBottomUsed:0,
    wideHeight:0,wideTopCount:0,wideBottomCount:0,wideAssigned:false,suppressTop:false,
    cols:[makeColumn(),makeColumn()],shipped:[null,null]});
  let page=makePage();
  const place=(item,y,at=column)=>{positions[item.index]=y;columnAt[item.index]=at;};
  const isColumnEmpty=index=>{
    const col=page.cols[index];
    return !col.top.length&&!col.body.length&&!col.bottom.length;
  };
  const pageHasContent=()=>Boolean(page.wideTop.length||page.wideBottom.length||
    page.shipped.some(Boolean)||!isColumnEmpty(0)||!isColumnEmpty(1));
  const nextPage=()=>{pageIndex++;page=makePage();column=0;};
  const defer=item=>{deferred.push(item);};

  function assignWide(){
    if(page.wideAssigned)return;
    const pageTop=pageIndex*pitch+marginTop;
    let y=pageTop;
    for(const [index,item] of page.wideTop.entries()){
      place(item,y,0);
      y+=item.height+(index===page.wideTop.length-1?dblTextFloatSep:dblFloatSep);
    }
    let bottom=pageTop+body-page.wideBottomUsed+(page.wideBottom.length?dblTextFloatSep:0);
    for(const item of page.wideBottom){place(item,bottom,0);bottom+=item.height+dblFloatSep;}
    page.wideAssigned=true;
  }

  function shipColumn(index){
    if(page.shipped[index])return;
    const col=page.cols[index];
    if(!col.top.length&&!col.body.length&&!col.bottom.length)return;
    const pageTop=pageIndex*pitch+marginTop;
    let y=pageTop+page.wideTopUsed;
    for(const [position,item] of col.top.entries()){
      place(item,y,index);
      y+=item.height+(position===col.top.length-1?params.textfloatsep:params.floatsep);
    }
    y=pageTop+page.wideTopUsed+col.topUsed;
    for(const [position,item] of col.body.entries()){
      if(item.float){
        y+=item.before??params.intextsep;
        place(item,y,index);y+=item.height+(item.after??params.intextsep);
      }else{
        if(position===0)y+=item.startInset??0;
        place(item,y,index);y+=item.height;
      }
    }
    const bottomBase=pageTop+body-page.wideBottomUsed;
    y=bottomBase-col.bottomUsed+(col.bottom.length?params.textfloatsep:0);
    for(const item of col.bottom){place(item,y,index);y+=item.height+params.floatsep;}
    page.shipped[index]={top:col.top.map(item=>item.index),body:col.body.map(item=>item.index),
      text:col.body.filter(item=>!item.float).map(item=>item.index),
      bottom:col.bottom.map(item=>item.index),all:[...col.top,...col.body,...col.bottom]};
  }

  function publishPage(){
    assignWide();
    shipColumn(0);shipColumn(1);
    const columns=page.shipped.map(entry=>entry??{top:[],body:[],text:[],bottom:[],all:[]});
    const text=columns.flatMap(entry=>entry.text);
    const top=[...page.wideTop.map(item=>item.index),...columns.flatMap(entry=>entry.top)];
    const bottom=[...page.wideBottom.map(item=>item.index),...columns.flatMap(entry=>entry.bottom)];
    const allFloats=[...page.wideTop,...page.wideBottom,...columns.flatMap(entry=>entry.all)];
    const hasBodyText=text.length>0;
    const floatPage=!hasBodyText&&allFloats.length>0;
    if(!pageHasContent())return false;
    pages.push({index:pageIndex,top,body:columns.flatMap(entry=>entry.body),text,bottom,
      wideTop:page.wideTop.map(item=>item.index),wideBottom:page.wideBottom.map(item=>item.index),
      columns:columns.map((entry,index)=>({index,top:entry.top,body:entry.body,text:entry.text,bottom:entry.bottom})),
      floatPage,textHeight:columns.reduce((sum,entry)=>sum+entry.body.length,0),
      topHeight:page.wideTopUsed,wideHeight:page.wideHeight,bottomHeight:page.wideBottomUsed});
    if(floatPage){
      floatPages.add(pageIndex);
      const style=styleOf(allFloats);
      if(style)pageStyles[pageIndex]=style;
    }
    nextPage();
    return true;
  }

  function tryPlaceColumnFloat(item,allowHere=true){
    if(item.span)return false;
    if(params.dpfloat&&(item.fullPage||item.leftFullPage))return false;
    const spec=floatPlacement(item);
    if(!spec)return false;
    const col=page.cols[column],prior=col.typePlace.get(item.kind);
    if(prior==='deferred')return false;
    const capacity=body-page.wideHeight;
    const room=capacity-col.topUsed-col.bottomUsed;
    const textMin=spec.force?0:params.textfraction*capacity;
    const reserve=Math.max(col.flowHeight,textMin+col.hFloatHeight);
    const totalAllows=spec.force||col.totalCount<params.totalnumber;
    if(allowHere&&prior!=='bottom'&&spec.bits.has('h')){
      const sep=params.intextsep;
      if(totalAllows&&room>reserve+item.height+sep){
        col.body.push({...item,float:true,before:sep,after:sep});
        col.flowHeight+=item.height+2*sep;col.hFloatHeight+=item.height+2*sep;
        col.totalCount++;col.typePlace.set(item.kind,'here');
        return 'here';
      }
    }
    if(spec.bits.has('t')&&prior!=='here'&&prior!=='bottom'&&!page.suppressTop){
      const sep=col.top.length?params.floatsep:params.textfloatsep;
      const fraction=spec.force||params.topfraction*capacity-col.topUsed>item.height;
      const count=spec.force||col.topCount<params.topnumber;
      if(count&&totalAllows&&room>reserve+item.height+sep&&fraction){
        col.top.push(item);col.topUsed+=item.height+sep;col.topCount++;col.totalCount++;
        col.typePlace.set(item.kind,'top');
        return 'top';
      }
    }
    if(spec.bits.has('b')){
      const sep=col.bottom.length?params.floatsep:params.textfloatsep;
      const fraction=spec.force||params.bottomfraction*capacity-col.bottomUsed>item.height;
      const count=spec.force||col.bottomCount<params.bottomnumber;
      if(count&&totalAllows&&room>reserve+item.height+sep&&fraction){
        col.bottom.push(item);col.bottomUsed+=item.height+sep;col.bottomCount++;col.totalCount++;
        col.typePlace.set(item.kind,'bottom');
        return 'bottom';
      }
    }
    return false;
  }

  function tryPlaceSpanning(item,allowBottom=true){
    if(!item.span)return false;
    const spec=floatPlacement(item,spanBottom);
    if(!spec)return false;
    if(params.dpfloat&&(item.fullPage||item.leftFullPage))return false;
    const prior=page.cols[0].typePlace.get(item.kind+'*')??page.cols[1].typePlace.get(item.kind+'*');
    if(prior==='deferred')return false;
    if(spec.bits.has('t')&&!page.suppressTop){
      const sep=page.wideTop.length?dblFloatSep:dblTextFloatSep;
      const fraction=spec.force||dblTopFraction*body-page.wideTopUsed>item.height;
      const count=spec.force||page.wideTopCount<dblTopNumber;
      if(count&&fraction&&item.height+sep<=body-page.wideHeight){
        page.wideTop.push(item);page.wideTopUsed+=item.height+sep;page.wideHeight+=item.height+sep;
        page.wideTopCount++;page.cols[0].typePlace.set(item.kind+'*','top');
        return 'top';
      }
    }
    if(spanBottom&&allowBottom&&spec.bits.has('b')){
      const sep=page.wideBottom.length?dblFloatSep:dblTextFloatSep;
      const fraction=spec.force||dblBottomFraction*body-page.wideBottomUsed>item.height;
      const count=spec.force||page.wideBottomCount<dblBottomNumber;
      if(count&&fraction&&item.height+sep<=body-page.wideHeight){
        page.wideBottom.push(item);page.wideBottomUsed+=item.height+sep;page.wideHeight+=item.height+sep;
        page.wideBottomCount++;page.cols[0].typePlace.set(item.kind+'*','bottom');
        return 'bottom';
      }
    }
    return false;
  }

  function spanningSlot(){
    return column===0&&isColumnEmpty(0)&&!page.shipped[0];
  }

  function placeSpanningFromDeferred(){
    const blocked=new Set();
    const pending=deferred;deferred=[];
    let placed=false;
    for(const item of pending){
      if(!item.span){deferred.push(item);continue;}
      const key=spanKey(item);
      if(blocked.has(key)||!tryPlaceSpanning(item,true)){
        blocked.add(key);
        page.cols[0].typePlace.set(key,'deferred');
        deferred.push(item);
      }else placed=true;
    }
    return placed;
  }

  function retryDeferred(allowSpanning=false){
    const blocked=new Set(),pending=deferred;deferred=[];
    for(const item of pending){
      const key=spanKey(item);
      if(blocked.has(key)){deferred.push(item);continue;}
      if(item.span){
        if(!allowSpanning||!tryPlaceSpanning(item,true)){blocked.add(key);deferred.push(item);}
      }else if(!tryPlaceColumnFloat(item,false)){blocked.add(key);deferred.push(item);}
    }
  }

  function tryFloatPage(clear){
    if(pageHasContent())return false;
    if(!deferred.length)return false;
    const wide=Boolean(deferred[0].span);
    const blocked=new Set(),selected=[];
    let height=0;
    for(const item of deferred){
      if(Boolean(item.span)!==wide)continue;
      const key=spanKey(item);
      if(blocked.has(key))continue;
      const spec=floatPlacement(item,spanBottom);
      const sep=selected.length?(wide?dblFloatPageSep:params.floatPageSep):0;
      const full=Boolean(params.dpfloat&&(item.fullPage||item.leftFullPage));
      if(!clear&&!spec?.bits.has('p')){blocked.add(key);continue;}
      if(full&&selected.length){blocked.add(key);continue;}
      if(item.height+(full?0:sep)>body){blocked.add(key);continue;}
      selected.push(item);height+=sep+item.height;
      if(full)break;
    }
    if(!selected.length)return false;
    const full=selected.some(item=>params.dpfloat&&(item.fullPage||item.leftFullPage));
    const fraction=wide?dblFloatPageFraction:params.floatpagefraction;
    if(!clear&&!full&&height<=fraction*body)return false;
    if(!clear&&!full&&!fewerKeepFloatPage(selected,height,body,deferred.length,params,trace,
      body,wide?dblTopFraction:params.topfraction,wide?dblBottomFraction:params.bottomfraction,spanBottom))return false;
    if(full&&selected.some(item=>item.leftFullPage)&&pageIndex%2===0){
      pages.push({index:pageIndex,top:[],body:[],text:[],bottom:[],floatPage:false,blank:true,
        textHeight:0,topHeight:0,bottomHeight:0});
      nextPage();
    }
    const pageTop=pageIndex*pitch+marginTop;
    const sep=wide?dblFloatPageSep:params.floatPageSep;
    const fil=(body-height)/(2*selected.length);
    let y=pageTop+fil;
    for(const item of selected){place(item,y,0);y+=item.height+sep+2*fil;}
    const chosen=new Set(selected);
    deferred=deferred.filter(item=>!chosen.has(item));
    pages.push({index:pageIndex,top:[],body:[],text:[],bottom:selected.map(item=>item.index),
      wideTop:wide?selected.map(item=>item.index):[],wideBottom:wide?[]:[],
      columns:[],floatPage:true,textHeight:0,topHeight:0,bottomHeight:height});
    floatPages.add(pageIndex);
    const style=styleOf(selected);
    if(style)pageStyles[pageIndex]=style;
    nextPage();
    return true;
  }

  function flushDeferred(){
    let guard=0;
    while(deferred.length){
      if(!tryFloatPage(true)||++guard>pageLimit){nonConvergent=true;break;}
    }
    if(deferred.length){
      const remaining=deferred;deferred=[];
      const pageTop=pageIndex*pitch+marginTop;
      let y=pageTop;
      for(const item of remaining){place(item,y,0);y+=item.height+(item.span?dblFloatPageSep:params.floatPageSep);}
      pages.push({index:pageIndex,top:[],body:[],text:[],bottom:remaining.map(item=>item.index),
        wideTop:remaining.filter(item=>item.span).map(item=>item.index),wideBottom:[],
        columns:[],floatPage:true,textHeight:0,topHeight:0,bottomHeight:y-pageTop});
      floatPages.add(pageIndex);
      const style=styleOf(remaining);
      if(style)pageStyles[pageIndex]=style;
      nextPage();
    }
    flushed=true;
  }

  function startPage(){
    // Float pages are generated before the next text page is opened.
    let guard=0;
    while(tryFloatPage(false)){if(++guard>pageLimit){nonConvergent=true;break;}}
    placeSpanningFromDeferred();
    retryDeferred(false);
  }

  function finishPage(){
    publishPage();
    startPage();
  }

  function breakColumn(){
    if(column===0){
      if(isColumnEmpty(0)&&!page.wideTop.length&&!page.wideBottom.length)return false;
      shipColumn(0);column=1;retryDeferred(false);return true;
    }
    if(isColumnEmpty(1))return false;
    shipColumn(1);finishPage();return true;
  }

  function releaseBottomForBarrier(){
    if(params.placeinsBelow)return;
    for(const index of [0,1]){
      const col=page.cols[index];
      if(!col.bottom.length)continue;
      for(const item of col.bottom){col.typePlace.delete(item.kind);deferred.push(item);}
      col.totalCount-=col.bottom.length;col.bottom=[];col.bottomUsed=0;col.bottomCount=0;
    }
  }

  function handleBarrier(){
    releaseBottomForBarrier();
    if(deferred.length){publishPage();flushDeferred();}
    page.suppressTop=!params.placeinsAbove;
  }

  function handleBreak(mode){
    if(mode==='barrier'){handleBarrier();return;}
    if(mode==='clear'||mode==='clearodd'){
      publishPage();
      flushDeferred();
      if(mode==='clearodd'&&pageIndex%2!==0){
        pages.push({index:pageIndex,top:[],body:[],text:[],bottom:[],floatPage:false,blank:true,
          textHeight:0,topHeight:0,bottomHeight:0});
        nextPage();
      }
      return;
    }
    breakColumn();
  }

  const nextFlowHeight=from=>{
    let total=0;
    for(let index=from+1;index<items.length;index++){
      const next=items[index];
      if(next.forceBreak)break;
      if(next.kind&&next.placement!=='H')continue;
      total+=next.height;
      if(!next.keepWithNext)break;
    }
    return total;
  };
  for(let itemIndex=0;itemIndex<items.length;itemIndex++){
    const item=items[itemIndex];
    const dpFull=Boolean(params.dpfloat&&(item.fullPage||item.leftFullPage));
    if(item.height>body&&!dpFull)return null;
    if(item.forceBreak){
      handleBreak(item.forceBreak);
      if(!item.kind&&!item.text&&item.height===0)continue;
    }
    if(item.kind&&item.placement!=='H'){
      const spec=floatPlacement(item,spanBottom);
      if(!spec||(!dpFull&&item.height>=body))return null;
      if(item.span){
        if(spanningSlot()&&tryPlaceSpanning(item,true))continue;
        page.cols[0].typePlace.set(item.kind+'*','deferred');
        defer(item);continue;
      }
      if(!tryPlaceColumnFloat(item,true)){
        page.cols[column].typePlace.set(item.kind,'deferred');
        defer(item);
      }
      continue;
    }
    const pair=item.keepWithNext?nextFlowHeight(itemIndex):0;
    const needed=Math.max(item.height+pair,item.minimumRemaining??0);
    let guard=0;
    while(page.cols[column].flowHeight+needed>
      body-page.wideHeight-page.cols[column].topUsed-page.cols[column].bottomUsed+3){
      const before=pageIndex;
      if(!breakColumn())break;
      if(pageIndex===before&&++guard>items.length+2){nonConvergent=true;break;}
    }
    page.cols[column].body.push(item);page.cols[column].flowHeight+=item.height;
  }
  if(pageHasContent())publishPage();
  flushDeferred();
  const pageCount=Math.max(1,pageIndex);
  return {positions,columnAt,pageCount,pages,floatPages:[...floatPages],pageStyles,
    converged:!nonConvergent,nonConvergent,flushed,trace,
    packages:{stfloats:Boolean(params.stfloats),dblfloatfix:Boolean(params.dblfloatfix),
      fewerfloatpages:Boolean(params.fewerfloatpages),placeins:Boolean(params.placeins),
      dpfloat:Boolean(params.dpfloat),conflict:params.floatPackageConflict??null}};
}

export function kernelFloatParameters(preamble,classSize=10){
  const pt=96/72.27;
  const result=classSize===12?{floatsep:14*pt,intextsep:14*pt,dblfloatsep:14*pt,floatPageSep:10*pt}:{};
  for(const token of staticCommands(preamble)){
    const argumentsAt=token.index+token.value.length;
    if(token.value==='\\setcounter'){
      const match=/^\s*\{(topnumber|bottomnumber|totalnumber|dbltopnumber|dblbotnumber|floatpagedeferlimit|floatpagekeeplimit)\}\s*\{\s*(\d+)\s*\}/.exec(preamble.slice(argumentsAt));
      if(match)result[match[1]]=Number(match[2]);
    }else if(token.value==='\\renewcommand'){
      const match=/^\s*\{?\s*\\((?:dbl)?topfraction|bottomfraction|textfraction|(?:dbl)?floatpagefraction|floatpagekeepfraction)\s*\}?\s*\{\s*((?:0?(?:\.\d+)|[01]))\s*\}/.exec(preamble.slice(argumentsAt));
      if(match)result[match[1]]=Number(match[2]);
    }else if(token.value==='\\setlength'){
      const match=/^\s*\{\s*\\((?:dbl)?(?:text)?floatsep|intextsep)\s*\}\s*\{\s*(\d*\.?\d+)\s*(pt|bp|cm|mm|in)(?=\s|\})/.exec(preamble.slice(argumentsAt));
      if(match)result[match[1]]=Number(match[2])*{pt,bp:96/72,cm:96/2.54,mm:96/25.4,in:96}[match[3]];
    }
  }
  // Placement-fix packages are behavioural, not additive: dblfloatfix already
  // merges stfloats' bottom-spanning facilities, and loading both is an error
  // in real XeLaTeX. Record the conflict but apply the fixes once.
  const configuration=packageConfiguration(preamble,{engine:'xelatex'});
  const loaded=new Set(configuration.packages.map(entry=>entry.name));
  const optionsOf=name=>new Set(configuration.packages.find(entry=>entry.name===name)
    ?.loads[0]?.semanticOptions??[]);
  const stfloats=loaded.has('stfloats'),dblfloatfix=loaded.has('dblfloatfix');
  result.stfloats=stfloats;
  result.dblfloatfix=dblfloatfix;
  result.spanBottom=stfloats||dblfloatfix;
  result.dbltopnumber??=2;
  result.dblbotnumber??=(result.spanBottom?2:0);
  if(stfloats&&dblfloatfix)result.floatPackageConflict='stfloats+dblfloatfix';
  result.fewerfloatpages=loaded.has('fewerfloatpages');
  result.floatPageTrace=false;
  if(result.fewerfloatpages){
    const options=optionsOf('fewerfloatpages');
    result.floatPageTrace=options.has('trace');
    result.floatPageDeferLimit??=3;
    result.floatPageKeepLimit??=3;
    result.floatPageKeepFraction??=result.floatpagekeepfraction??result.textfraction??.2;
  }
  result.placeins=loaded.has('placeins');
  result.placeinsSection=false;
  result.placeinsAbove=false;
  result.placeinsBelow=false;
  if(result.placeins){
    const options=optionsOf('placeins');
    result.placeinsSection=options.has('section');
    result.placeinsAbove=options.has('above');
    result.placeinsBelow=options.has('below');
  }
  result.dpfloat=loaded.has('dpfloat');
  return result;
}

// floatpagestyle applies to the page of the floating environment that carries
// the command; the last command in that float wins.
export function floatPageStyleFromSource(source){
  let style=null;
  for(const match of String(source??'').matchAll(/\\(emptyfloatpage|thisfloatpagestyle|floatpagestyle)\b\s*(?:\{([^{}]*)\})?/g)){
    style=(match[1]==='emptyfloatpage'?'empty':match[2]?.trim())||null;
  }
  return style;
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

// Page properties are a separate projection of the pagination plan: lscape
// switches the page range to the swapped text dimensions while the physical
// page stays unchanged. `translations` is indexed like `blocks`.
export function planPageProperties(blocks, translations, {pageHeight, pageGap, marginTop, marginBottom}) {
  const pitch = pageHeight + pageGap;
  const properties = new Map();
  for (let index = 0; index < blocks.length; index++) {
    const block = blocks[index];
    if (!block?.landscape) continue;
    const top = block.top + (translations?.[index] ?? 0);
    const bottom = top + block.height;
    const startPage = Math.max(0, Math.floor((top - marginTop) / pitch + 1e-6));
    const endPage = Math.max(startPage, Math.floor((bottom - marginBottom) / pitch + 1e-6));
    const page = {...block.landscape, orientation: 'landscape',
      pageRotate: block.landscape.pageRotate ?? null};
    for (let current = startPage; current <= endPage; current++) properties.set(current, {...page});
  }
  return properties;
}

export function planTableRows(rows, {
  top, pageHeight, pageGap, marginTop, marginBottom,
  headerHeight = 0, repeatHeader = true, lastRowDepth = 0, pageInset = 0, sections = null,
  allowOversizePage = false,
}) {
  if (!rows.length) return { breaks:[], extra:0, pageCount:1 };
  const pitch = pageHeight + pageGap;
  const bodyHeight = pageHeight - marginTop - marginBottom;
  const tolerance = .5;
  const breaks = [];
  let extra = 0;
  let pageIndex = Math.max(0, Math.floor(top / pitch));
  let bodyBottom = pageIndex * pitch + pageHeight - marginBottom;

  const copies=[],ruleCopies=[];
  const firstHead=sections?.firsthead ?? sections?.head;
  const finalFoot=sections?.lastfoot ?? sections?.foot;
  const copy=(section,y)=>{if(section?.height)copies.push({section:section.kind,top:y});};
  const atTop=Math.abs(top-(pageIndex*pitch+marginTop))<tolerance;
  let firstPadding=(atTop?pageInset:0)+(firstHead?.height??0);
  const source=[];
  if(rows.some(row=>row.noBreak)){
    const groups=[];
    for(let index=0;index<rows.length;){
      const start=index,top=rows[index].top;
      while(index+1<rows.length&&rows[index].noBreak)index++;
      source.push(start);
      groups.push({top,height:rows[index].top+rows[index].height-top,breakRule:rows[start].breakRule});
      index++;
    }
    rows=groups;
  }
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    let rowTop = top + row.top + extra;
    let rowBottom = rowTop + row.height - lastRowDepth;
    const foot=index===rows.length-1?finalFoot:sections?.foot;
    const reserve=(foot?.height??0)+(index===0?firstPadding:0);
    const fits=row.height<=bodyHeight+tolerance;
    const belowTop=rowTop>pageIndex*pitch+marginTop+tolerance;
    if (rowBottom + reserve > bodyBottom + tolerance && (fits||allowOversizePage&&belowTop)) {
      if(index){
        if(row.breakRule)ruleCopies.push({...row.breakRule,top:rowTop});
        copy(sections?.foot,rowTop+(row.breakRule?.thickness??0));
      }
      const nextPage = pageIndex + 1;
      const bodyTop = nextPage * pitch + marginTop;
      const section=index===0?firstHead:sections?.head;
      const header = pageInset+(section?.height ?? (repeatHeader && index>0?headerHeight:0));
      copy(section,bodyTop+pageInset);
      firstPadding=0;
      const padding = Math.max(0, bodyTop + header - rowTop);
      if (padding > .01) {
        breaks.push({ row:source[index]??index, padding, headerTop:bodyTop });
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
    // TeX ships a single overfull longtable row with its page. The next row
    // considers that page full even when the row reaches into the margin.
    if(!allowOversizePage)while (rowBottom > pageIndex * pitch + pageHeight - marginBottom + tolerance) pageIndex++;
  }
  return { breaks, extra, ...(sections?{copies}:{}), ...(ruleCopies.length?{ruleCopies}:{}),
    pageCount: Math.max(1, pageIndex + 1) };
}
