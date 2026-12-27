const TEX_POINT_SCALE = 72 / 72.27;
import { resolveChineseProfile } from './chinese-profile.mjs';
import { classDeclaration, isChapteredClass, komaTextProfile, texDeclarations } from './counter-profile.mjs';
import { fontspecDeclarations } from '../src/typesetting/font-measurement.mjs';
import { staticCommands } from './source-structure.mjs';
import { standardClassPaper, xeGeometryRegisters, classPageMetrics } from './geometry.mjs';
import { classPageRegisters } from './typearea.mjs';
import { xeHeadingStyles } from './headings.mjs';
import { isUnicodeLatex, packageConfiguration, paragraphPackageConfiguration } from './packages.mjs';
import { listMarkerCSS } from './list-numbering.mjs';
import { specializedClassProfile } from './specialized-classes.mjs';

const STOCK_FOOTNOTE_SKIP = {10:9,11:10,12:10.8};

export function cssPoints(texPoints) {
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
    // A caller can supply the resolved font names.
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
    // Use the last active literal declaration for each font role.
    // the scanner already dropped inactive engine branches and local groups.
    const records = fontspecDeclarations(preamble, engine);
    const role = (...commands) => {
      const record = records.findLast(entry => commands.includes(entry.command));
      if (!record) return null;
      const declared = parseFontOptions(record.options);
      return {command: record.command, family: fontFamily(record.name), ...shapeFamilies(declared), scale: numericScale(declared.Scale), options: declared};
    };
    const main = role('setmainfont'), sansRole = role('setsansfont'), monoRole = role('setmonofont');
    const cjkMain = engine === 'lualatex' ? role('setCJKmainfont', 'setmainjfont') : role('setCJKmainfont');
    const cjkSansRole = role('setCJKsansfont'), cjkMonoRole = role('setCJKmonofont');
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
    source.cjk = cjkMain?.command ?? (fontset ? 'fontset' : cjkFallback ? 'ctex-default' : null);
    latinFeatures = isUnicodeLatex(engine) ? latinFeaturesFor(records) : null;
    // pdfLaTeX uses \usepackage{fontpackage} instead of fontspec. XeLaTeX
    // keeps every such package as a parameter: its faces are Type1 or
    // commercial and cannot repaint the browser stack.
    if (engine === 'pdflatex' && !serif && !mono && !cjk) {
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

// setspace's point-size-specific factors (setspace.sty v6.7b). Sizes outside
// 10/11/12pt use the 10pt defaults, exactly as the package documents.
const SETSPACE_FACTORS = {
  onehalf: {10: 1.25, 11: 1.213, 12: 1.241},
  double: {10: 1.667, 11: 1.618, 12: 1.655},
};
function setspaceFactor(kind, classSize) {
  if (kind === 'single') return 1;
  return SETSPACE_FACTORS[kind]?.[classSize] ?? SETSPACE_FACTORS[kind]?.[10] ?? 1;
}

// Split a \usepackage optional argument without expanding macros. Values such
// as `skip=3pt plus 1pt minus 1pt` stay in one slot.
function packageLoadOptions(argument) {
  const match = /^\s*(?:\[([^\]]*)\]\s*)?\{([^{}]*)\}/.exec(argument);
  if (!match) return null;
  const text = match[1] ?? '';
  const options = [];
  let depth = 0, start = 0;
  const append = end => {
    const raw = text.slice(start, end).trim();
    if (!raw) return;
    const equal = raw.indexOf('=');
    options.push(equal < 0
      ? {key: raw.trim(), value: null}
      : {key: raw.slice(0, equal).trim(), value: raw.slice(equal + 1).trim()});
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === '{') depth++;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) { append(index); start = index + 1; }
  }
  append(text.length);
  return {names: match[2].split(',').map(name => name.trim()).filter(Boolean), options};
}

// Read the line-spacing and paragraph-spacing declarations in source order.
// This replaces the old single \linespread regex: setspace's package options,
// \setstretch/\onehalfspacing/\doublespacing and leading's \leading{length}
// all change \baselinestretch at a specific point, and parskip reads the
// baselineskip that is in force when its package is loaded.
function lineSpacingDeclarations(preamble, {
  classSize = 10, baseBaselinePx = 12 * TEX_PX, baseSpread = 1, emPx = 10 * TEX_PX,
} = {}) {
  const source = texDeclarations(preamble);
  let spread = null, currentSpread = baseSpread;
  let designBaselinePx = baseBaselinePx;
  let currentBaselinePx = designBaselinePx * currentSpread;
  let pendingFont = null;
  let parskip = null, parfillskip = null, parindent = null;
  let indentfirst = false, setspaceLoaded = false, nodisplayskipstretch = false;
  const registers = () => ({
    baselineskip: currentBaselinePx,
    parindent: Number.isFinite(parindent) ? parindent : emPx * 1.5,
    parskip: parskip?.width ?? 0,
  });
  const unwrap = value => {
    let text = String(value ?? '').trim();
    while (text.startsWith('{') && text.endsWith('}')) text = text.slice(1, -1).trim();
    return text;
  };
  const lengthPx = value => definitionLengthPx(unwrap(value),
    {registers: registers(), emPx, exPx: emPx * 0.430556});
  const gluePx = value => {
    const text = unwrap(value);
    const match = /^([\s\S]+?)(?:\s+plus\s+([\s\S]+?))?(?:\s+minus\s+([\s\S]+))?$/.exec(text);
    if (!match) return null;
    const width = lengthPx(match[1]);
    const stretch = match[2] === undefined ? 0 : lengthPx(match[2]);
    const shrink = match[3] === undefined ? 0 : lengthPx(match[3]);
    if (!Number.isFinite(width)) return null;
    return {width, stretch: Number.isFinite(stretch) ? stretch : 0,
      shrink: Number.isFinite(shrink) ? shrink : 0};
  };
  const applySpread = factor => {
    if (!Number.isFinite(factor) || factor <= 0) return;
    spread = factor;
    currentSpread = factor;
    currentBaselinePx = designBaselinePx * factor;
  };
  const applyParindent = value => {
    const px = lengthPx(value);
    if (Number.isFinite(px)) parindent = px;
  };
  const applyParfillskip = value => {
    const glue = gluePx(value);
    if (glue) parfillskip = glue;
  };
  const applyParskip = value => {
    const glue = gluePx(value);
    if (!glue) return;
    parskip = {...glue, list: parskip?.list ?? glue.width > 0,
      toc: parskip?.toc ?? glue.width};
  };
  for (const {value, end} of staticCommands(source)) {
    const argument = source.slice(end);
    if (value === '\\linespread') {
      const match = /^\s*\{(\d*\.?\d+)\}/.exec(argument);
      if (match) {
        spread = Number(match[1]);
        currentSpread = spread;
      }
    } else if (value === '\\setstretch') {
      const match = /^\s*\{(\d*\.?\d+)\}/.exec(argument);
      if (match) applySpread(Number(match[1]));
    } else if (value === '\\renewcommand') {
      const match = /^\*?\s*(?:\{\s*\\baselinestretch\s*\}|\\baselinestretch)\s*\{(\d*\.?\d+)\}/.exec(argument);
      if (match) {
        spread = Number(match[1]);
        currentSpread = spread;
      }
    } else if (value === '\\onehalfspacing' || value === '\\doublespacing' || value === '\\singlespacing') {
      setspaceLoaded = true;
      applySpread(setspaceFactor(value === '\\onehalfspacing' ? 'onehalf'
        : value === '\\doublespacing' ? 'double' : 'single', classSize));
    } else if (value === '\\leading') {
      const match = /^\s*\{([^{}]*)\}/.exec(argument);
      const px = match ? lengthPx(match[1]) : null;
      if (Number.isFinite(px) && px > 0 && designBaselinePx > 0)
        applySpread(px / designBaselinePx);
    } else if (value === '\\fontsize') {
      const match = /^\s*\{(\d*\.?\d+)\s*(?:pt)?\}\s*\{(\d*\.?\d+)\s*(?:pt)?\}/.exec(argument);
      if (match) pendingFont = {size: Number(match[1]), baseline: Number(match[2])};
    } else if (value === '\\selectfont') {
      if (pendingFont) designBaselinePx = pendingFont.baseline * TEX_PX;
      currentBaselinePx = designBaselinePx * currentSpread;
    } else if (value === '\\usepackage' || value === '\\RequirePackage') {
      const load = packageLoadOptions(argument);
      if (!load) continue;
      if (load.names.includes('indentfirst')) indentfirst = true;
      if (load.names.includes('setspace')) {
        setspaceLoaded = true;
        let spacing = null;
        for (const option of load.options) {
          if (option.key === 'nodisplayskipstretch') nodisplayskipstretch = true;
          else if (['singlespacing', 'onehalfspacing', 'doublespacing'].includes(option.key))
            spacing = option.key;
        }
        if (spacing) applySpread(setspaceFactor(spacing.replace('spacing', ''), classSize));
      }
      if (load.names.includes('parskip') && !parskip) {
        let indentState = {present: false, value: null};
        let parfillState = {present: false, value: null};
        let skipState = {present: false, value: null};
        let tocskipState = {present: false, value: null};
        for (const option of load.options) {
          if (option.key === 'indent') indentState = {present: true, value: option.value};
          else if (option.key === 'parfill') parfillState = {present: true, value: option.value};
          else if (option.key === 'skip') skipState = {present: true, value: option.value};
          else if (option.key === 'tocskip') tocskipState = {present: true, value: option.value};
        }
        if (!indentState.present) parindent = 0;
        else if (indentState.value != null) applyParindent(indentState.value);
        else parindent = 'keep';
        let width, stretch = 2 * TEX_PX, shrink = 0;
        const skipGlue = skipState.present && skipState.value != null
          ? gluePx(skipState.value) : null;
        if (skipGlue) ({width, stretch, shrink} = skipGlue);
        else width = currentBaselinePx * 0.5;
        const parfill = parfillState.present
          ? (parfillState.value == null ? 30 * TEX_PX : lengthPx(parfillState.value))
          : 0;
        const tocskip = tocskipState.present
          ? (tocskipState.value == null ? width : lengthPx(tocskipState.value))
          : 0;
        parskip = {width, stretch, shrink, list: width > 0,
          toc: Number.isFinite(tocskip) ? tocskip : 0};
        parfillskip = {width: Number.isFinite(parfill) ? parfill : 0, stretch: 0, shrink: 0};
      }
    } else if (value === '\\setlength') {
      const match = /^\s*\{\s*\\(parindent|parskip|parfillskip|baselineskip)\s*\}\s*\{([^{}]*)\}/.exec(argument);
      if (!match) continue;
      if (match[1] === 'parindent') applyParindent(match[2]);
      else if (match[1] === 'parskip') applyParskip(match[2]);
      else if (match[1] === 'parfillskip') applyParfillskip(match[2]);
      else {
        const px = lengthPx(match[2]);
        if (Number.isFinite(px)) currentBaselinePx = px;
      }
    } else if (['\\parindent', '\\parskip', '\\parfillskip', '\\baselineskip'].includes(value)) {
      const match = /^\s*=?\s*([^{}\r\n]*)/.exec(argument);
      const valueText = match?.[1]?.trim();
      if (!valueText) continue;
      if (value === '\\parindent') applyParindent(valueText);
      else if (value === '\\parskip') applyParskip(valueText);
      else if (value === '\\parfillskip') applyParfillskip(valueText);
      else {
        const px = lengthPx(valueText);
        if (Number.isFinite(px)) currentBaselinePx = px;
      }
    }
  }
  const displayStretch = setspaceLoaded && !nodisplayskipstretch ? (spread ?? 1) : 1;
  return {spread, parskip, parfillskip, parindent, indentfirst,
    designBaselinePx, setspaceLoaded, nodisplayskipstretch, displayStretch};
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
  14: { normal: 14.4, baseline: 17, indent: 21.6, large: 17.28, largeBaseline: 22, Large: 20.74, LargeBaseline: 25, LARGE: 24.88, LARGEBaseline: 30, huge: 29.86, hugeBaseline: 35, Huge: 35.83, HugeBaseline: 40 },
  17: { normal: 17.28, baseline: 22, indent: 25.92, large: 20.74, largeBaseline: 25, Large: 24.88, LargeBaseline: 30, LARGE: 29.86, LARGEBaseline: 35, huge: 35.83, hugeBaseline: 41, Huge: 42.99, HugeBaseline: 52 },
  20: { normal: 20.74, baseline: 25, indent: 31.11, large: 24.88, largeBaseline: 30, Large: 29.86, LargeBaseline: 35, LARGE: 35.83, LARGEBaseline: 41, huge: 42.99, hugeBaseline: 52, Huge: 51.59, HugeBaseline: 63 },
};
const CLASS_SIZES = { standard: [10, 11, 12], ext: [8, 9, 10, 11, 12, 14, 17, 20], minimal: [], koma: [9, 10, 11, 12], memoir: [9, 10, 11, 12], letter: [10, 11, 12], ntg: [10, 11, 12], mw: [10, 11, 12], tufte: [], ams: [8, 9, 10, 11, 12] };
const CLASS_GROUPS = { article: 'standard', report: 'standard', book: 'standard', extarticle: 'ext', extbook: 'ext', minimal: 'minimal', scrartcl: 'koma', scrreprt: 'koma', scrbook: 'koma', scrguide: 'koma', memoir: 'memoir', scrlttr2: 'letter', artikel3: 'ntg', mwrep: 'mw', 'tufte-book': 'tufte', 'tufte-handout': 'tufte', amsart: 'ams', amsbook: 'ams', amsproc: 'ams' };
// amsclass \@typesizes, measured from XeLaTeX 2026. The steps differ from the
// standard classes; amsbook/amsproc use an 18pt \parindent at every size.
const AMS_TEXT_SIZES = {
  8: { normal: 8, baseline: 10, large: 9, largeBaseline: 11, Large: 10, LargeBaseline: 12, huge: 12, hugeBaseline: 14, Huge: 14.4, HugeBaseline: 17, smallSize: 7, smallBaseline: 8 },
  9: { normal: 9, baseline: 11, large: 10, largeBaseline: 12, Large: 10.95, LargeBaseline: 13, huge: 14.4, hugeBaseline: 17, Huge: 17.28, HugeBaseline: 20, smallSize: 8, smallBaseline: 10 },
  10: { normal: 10, baseline: 12, large: 10.95, largeBaseline: 13, Large: 12, LargeBaseline: 14, huge: 17.28, hugeBaseline: 20, Huge: 20.74, HugeBaseline: 24, smallSize: 8, smallBaseline: 10 },
  11: { normal: 10.95, baseline: 13, large: 12, largeBaseline: 14, Large: 14.4, LargeBaseline: 17, huge: 20.74, hugeBaseline: 24, Huge: 24.88, HugeBaseline: 30, smallSize: 9, smallBaseline: 11 },
  12: { normal: 12, baseline: 14, large: 14.4, largeBaseline: 17, Large: 17.28, LargeBaseline: 20, huge: 24.88, hugeBaseline: 30, Huge: 24.88, HugeBaseline: 30, smallSize: 10, smallBaseline: 12 },
};
const AMS_INDENT = { amsart: 12, amsbook: 18, amsproc: 18 };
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
  if (CLASS_GROUPS[baseClassName] === 'ams') {
    // amsclass \calclayout: a fixed 30pc text block centred on the paper, with
    // \headheight+\headsep removed from \textheight; a4paper raises the height
    // to 54.5pc. The wider of a4paper/letterpaper wins in class order.
    const paper = options.includes('letterpaper') || !options.includes('a4paper') ? 'letter' : 'a4';
    const orientation = options.includes('landscape') ? 'landscape' : 'portrait';
    const papers = PAPER_POINTS[paper];
    const paperWidth = orientation === 'landscape' ? papers.height : papers.width;
    const paperHeight = orientation === 'landscape' ? papers.width : papers.height;
    const headHeight = 8, headSep = 14;
    const textWidth = 30 * 12;
    const textHeight = (options.includes('a4paper') ? 54.5 : 50.5) * 12 - headHeight - headSep;
    const twoside = options.includes('twoside') || !options.includes('oneside');
    const side = Math.max(0.5 * IN, (paperWidth - textWidth) / 2);
    const top = Math.max(0.5 * IN, (paperHeight - textHeight - headHeight - headSep) / 2) + headHeight + headSep;
    return {
      paper, orientation, twocolumn, twoside, authoritative,
      paperWidth: round5(paperWidth), paperHeight: round5(paperHeight),
      textWidth: round5(textWidth), textHeight: round5(textHeight),
      columnWidth: round5(twocolumn ? (textWidth - 10) / 2 : textWidth), columnSep: 10,
      leftMargin: round5(side), rightMargin: round5(side), topMargin: round5(top),
    };
  }
  const geometry = classPageMetrics(baseClassName, size) ?? classPageMetrics('article',10);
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
      section: { ...style(koma.section, '3.5ex', '2.3ex'), labelSep: '.5em' },
      subsection: { ...style(koma.subsection, '3.25ex', '1.5ex'), labelSep: '.5em' },
      subsubsection: { ...style(koma.subsubsection, '3.25ex', '1.5ex'), labelSep: '.5em' },
    };
  }
  return {
    part: chaptered ? style('Huge', null, null) : style('huge', '4ex', '3ex'),
    // \@makechapterhead prints "Chapter N" at \huge, then the title at \Huge.
    ...(chaptered ? { chapter: { ...style('Huge', '50pt', '40pt'), labelSize: metrics.huge, labelBaseline: metrics.hugeBaseline } } : {}),
    section: baseClassName==='amsart'
      ? {...style('normal',round5(.7*metrics.baseline)+'pt',round5(.5*metrics.baseline)+'pt'),
        series:'normal',variant:'small-caps',align:'center',label:'\\thesection.',labelSep:'.5em',afterIndent:true}
      : style('Large', '3.5ex', '2.3ex'),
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
  // amsclass \Small list: 3pc both margins, \normalparindent, and a run-in
  // \scshape "Abstract." label before the first paragraph.
  if (baseClassName === 'amsart' || baseClassName === 'amsbook' || baseClassName === 'amsproc') {
    if (metrics.smallSize == null) return null;
    return {
      kind: 'ams',
      size: metrics.smallSize,
      baseline: metrics.smallBaseline * linespread,
      parindent: indent,
      margin: 3 * 12,
      titleSize: metrics.smallSize,
      titleBaseline: metrics.smallBaseline * linespread,
      titleAlign: 'left',
      before: 20,
      titleGap: 0,
      after: 0,
    };
  }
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
  9: {topsep:6, partopsep:2, itemsep:4, parsep:4},
  10: {topsep:8, partopsep:2, itemsep:4, parsep:4},
  11: {topsep:9, partopsep:3, itemsep:4.5, parsep:4.5},
  12: {topsep:10, partopsep:3, itemsep:5, parsep:5},
  14: {topsep:12, partopsep:4, itemsep:6, parsep:6},
  17: {topsep:14, partopsep:5, itemsep:7, parsep:7},
  20: {topsep:16, partopsep:6, itemsep:8, parsep:8},
};

// \@listii / \@listiii override the level-one glue. \@listiv..\@listvi only
// change \leftmargin and \labelwidth, so deeper lists keep the enclosing
// level's topsep/parsep/itemsep/partopsep.
function listDepthGlue(classSize, glue, depth) {
  if (depth === 0) return glue;
  if (depth === 1) {
    if (classSize === 10) return {topsep:4, partopsep:glue.partopsep, itemsep:2, parsep:2};
    if (classSize === 11) return {topsep:4.5, partopsep:glue.partopsep, itemsep:2, parsep:2};
    if (classSize === 12) return {topsep:5, partopsep:glue.partopsep, itemsep:2.5, parsep:2.5};
    return {topsep:glue.topsep/2, partopsep:glue.partopsep, itemsep:glue.parsep/2, parsep:glue.parsep/2};
  }
  if (classSize === 10) return {topsep:2, partopsep:1, itemsep:2, parsep:0};
  if (classSize === 11) return {topsep:2, partopsep:1, itemsep:2, parsep:0};
  if (classSize === 12) return {topsep:2.5, partopsep:1, itemsep:2.5, parsep:0};
  return {topsep:Math.max(1.5, glue.topsep/4), partopsep:Math.max(1, glue.partopsep/2),
    itemsep:Math.max(1.5, glue.topsep/4), parsep:0};
}

const TEX_PX = 96 / 72.27;
function texPx(points) { return points * TEX_PX; }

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
  const labelsep = em * 0.5;
  const depths = factors.map((factor, depth) => {
    const level = listDepthGlue(classSize, glue, depth);
    const leftmargin = em * factor;
    return {
      leftmargin: texPx(leftmargin),
      labelwidth: texPx(leftmargin - labelsep),
      labelsep: texPx(labelsep),
      itemindent: 0,
      rightmargin: 0,
      listparindent: 0,
      topsep: texPx(level.topsep),
      partopsep: texPx(level.partopsep),
      itemsep: texPx(level.itemsep),
      parsep: texPx(level.parsep),
    };
  });
  // article.cls description: \labelwidth 0 and \itemindent-\leftmargin with
  // \descriptionlabel inserting \hspace\labelsep before the term.
  const description = {
    ...depths[0],
    labelwidth: 0,
    itemindent: texPx(labelsep) - depths[0].leftmargin,
  };
  return {
    leftmargins: factors.map(factor => cssPoints(em * factor)),
    labelsep: cssPoints(labelsep),
    topsep: cssPoints(glue.topsep),
    partopsep: cssPoints(glue.partopsep),
    itemsep: cssPoints(glue.itemsep),
    parsep: cssPoints(glue.parsep),
    depths,
    description,
    // article.cls sets all three to -\@lowpenalty (= -51).
    penalties: listPenalties(''),
  };
}

// Classes and packages may change the three paragraph-list penalties. Keep
// the literal values so the pagination plan can honour \nobreak-like settings
// instead of hard-coding the article defaults.
function listPenalties(preamble) {
  const value = (name, fallback) => {
    const matches = [...String(preamble ?? '').matchAll(new RegExp('\\\\@' + name + '\\s*=?\\s*(-?\\d+)', 'g'))];
    return matches.length ? Number(matches.at(-1)[1]) : fallback;
  };
  return {begin: value('beginparpenalty', -51), end: value('endparpenalty', -51),
    item: value('itempenalty', -51)};
}

function naturalGlueText(text) {
  let depth = 0;
  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '{' || character === '(') depth++;
    else if (character === '}' || character === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && /\s/.test(character)) {
      const rest = text.slice(index).trimStart();
      if (/^(?:plus|minus)(?![A-Za-z@])/.test(rest)) return text.slice(0, index).trim();
    }
  }
  return text.trim();
}

function evaluateLengthPx(text, context, defaultUnitPt = false) {
  if (!text) return null;
  if (defaultUnitPt && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return Number(text) * TEX_PX;
  const registers = context?.registers ?? {};
  const baseline = context?.baselineskipPx ?? registers.baselineskip ?? 0;
  const emPx = context?.emPx ?? texPx(10);
  const exPx = context?.exPx ?? emPx * 0.430556;
  const value = text
    .replace(/\\onelineskip(?![A-Za-z@])|\\baselineskip(?![A-Za-z@])/g, `(${baseline})`)
    .replace(/\\z@(?![A-Za-z@])/g, '0')
    .replace(/\\p@(?![A-Za-z@])/g, `(${TEX_PX})`)
    .replace(/\\([A-Za-z@]+)/g, (match, name) =>
      Object.hasOwn(registers, name) ? `(${registers[name]})` : match)
    .replace(/(-?(?:\d+(?:\.\d*)?|\.\d+))\s*(pt|bp|mm|cm|in|pc|em|ex|px|sp)(?![A-Za-z@])/g,
      (match, number, unit) => {
        const points = {pt: 1, bp: 72.27 / 72, mm: 72.27 / 25.4, cm: 72.27 / 2.54,
          in: 72.27, pc: 12}[unit];
        if (unit === 'em') return `(${Number(number) * emPx})`;
        if (unit === 'ex') return `(${Number(number) * exPx})`;
        if (unit === 'px') return `(${Number(number)})`;
        if (unit === 'sp') return `(${Number(number) * TEX_PX / 65536})`;
        return `(${Number(number) * points * TEX_PX})`;
      })
    .replace(/(\d)\s*\(/g, '$1*(')
    .replace(/\)\s*\(/g, ')*(');
  if (!/^[\d\s.+\-*/()]+$/.test(value)) return null;
  const result = evaluateLengthExpression(value);
  return Number.isFinite(result) ? result : null;
}

function texLengthPx(raw, context) {
  let text = String(raw ?? '').trim();
  while (text.startsWith('{') && text.endsWith('}')) {
    let depth = 0, complete = true;
    for (let index = 0; index < text.length; index++) {
      if (text[index] === '{') depth++;
      else if (text[index] === '}' && --depth === 0 && index !== text.length - 1) { complete = false; break; }
    }
    if (!complete) break;
    text = text.slice(1, -1).trim();
  }
  if (text === '*' || text.startsWith('!')) return {auto: true, primary: text.startsWith('!')};
  if (text === '\\z@') return {auto: false, value: 0};
  if (text === '\\p@') return {auto: false, value: TEX_PX};
  const value = evaluateLengthPx(naturalGlueText(text), context, true);
  return value == null ? null : {auto: false, value};
}

function listOptionPx(model, key, context) {
  const length = model?.lengths?.[key];
  if (!length) return null;
  return texLengthPx(length.value, context);
}

function listOption(model, key) {
  const length = model?.lengths?.[key];
  if (!length) return null;
  return {auto: length.auto, primary: length.primary, value: length.value};
}

// Definition-driven list lengths come from a real \list{}{} block. The raw
// value keeps \z@, \parindent, \onelineskip and simple sums; evaluate it with
// the enclosing list registers already resolved.
function definitionLengthPx(raw, context) {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  return evaluateLengthPx(naturalGlueText(text), context);
}

// A tiny arithmetic parser for resolved length expressions. It avoids eval so
// the same module works under the editor's content security policy.
function evaluateLengthExpression(text) {
  let index = 0;
  const space = () => { while (index < text.length && /\s/.test(text[index])) index++; };
  function expression() {
    let value = term();
    if (value === null) return null;
    for (;;) {
      space();
      const operator = text[index];
      if (operator !== '+' && operator !== '-') return value;
      index++;
      const right = term();
      if (right === null) return null;
      value = operator === '+' ? value + right : value - right;
    }
  }
  function term() {
    let value = factor();
    if (value === null) return null;
    for (;;) {
      space();
      const operator = text[index];
      if (operator !== '*' && operator !== '/') return value;
      index++;
      const right = factor();
      if (right === null) return null;
      value = operator === '*' ? value * right : value / right;
    }
  }
  function factor() {
    space();
    if (text[index] === '+' || text[index] === '-') {
      const sign = text[index++] === '-' ? -1 : 1;
      const value = factor();
      return value === null ? null : sign * value;
    }
    if (text[index] === '(') {
      index++;
      const value = expression();
      space();
      if (value === null || text[index] !== ')') return null;
      index++;
      return value;
    }
    const match = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(text.slice(index));
    if (!match) return null;
    index += match[0].length;
    return Number(match[0]);
  }
  const value = expression();
  space();
  return index === text.length ? value : null;
}

// Resolve the enumitem horizontal/vertical lengths into browser pixels. The
// caller supplies the widest measured label for labelwidth=* / ! so the same
// numbers drive the CSS box, the line breaker and the pagination plan.
// `verticalMode` is TeX's \ifvmode at the \begin: only then is \partopsep
// added to the list entry and exit glue.
export function resolveListLayout(base, {
  environment = 'enumerate', depth = 1, model = null,
  emPx = texPx(10), widestPx = null, labelPx = null, verticalMode = true,
  variant = null,
} = {}) {
  if (!base) return null;
  const levels = base.depths ?? [];
  const index = Math.max(0, Math.min(depth - 1, levels.length - 1));
  const fallback = environment === 'description' ? { ...base.description } : { ...levels[index] };
  if (!fallback || !Number.isFinite(fallback.leftmargin)) return null;
  const context = {
    emPx, exPx: emPx * 0.430556,
    registers: {
      leftmargin: fallback.leftmargin, labelwidth: fallback.labelwidth,
      labelsep: fallback.labelsep, labelindent: 0,
      itemindent: fallback.itemindent, rightmargin: fallback.rightmargin,
      listparindent: fallback.listparindent, parindent: base.paragraphIndentPx ?? 0,
      parskip: 0, baselineskip: base.baselinePx ?? 0,
      topsep: fallback.topsep, partopsep: fallback.partopsep,
      itemsep: fallback.itemsep, parsep: fallback.parsep,
    },
  };
  const widest = widestPx ?? labelPx ?? fallback.labelwidth;
  let leftmargin, labelwidth, labelsep, itemindent;
  const steps = Array.isArray(model?.lengthSteps) ? model.lengthSteps : null;
  if (steps) {
    // Replay enumitem's horizontal key assignments against the live registers,
    // then solve the single pending \enit@calcleft.
    let L = fallback.leftmargin, W = fallback.labelwidth, S = fallback.labelsep, I = 0;
    let T = environment === 'description' ? 0 : fallback.itemindent;
    let calc = environment === 'description' ? 4 : 0;
    let calcwidest = false, lblfrommargin = false, sepfrommargin = false;
    const registers = {...context.registers};
    const live = {...context, registers};
    const sync = () => {
      registers.leftmargin = L; registers.labelwidth = W; registers.labelsep = S;
      registers.labelindent = I; registers.itemindent = T;
    };
    const lengthPx = text => {
      const parsed = texLengthPx(text, live);
      return parsed && !parsed.auto && Number.isFinite(parsed.value) ? parsed.value : null;
    };
    const calcset = (index, text) => {
      if (text === '*') { calcwidest = true; calc = index; return null; }
      if (text.startsWith('!')) { calcwidest = false; calc = index; return null; }
      if (calc === index) { calcwidest = false; calc = 0; }
      return lengthPx(text);
    };
    sync();
    for (const step of steps) {
      const text = String(step.value ?? '').trim();
      if (step.operation === 'add') {
        const value = lengthPx(text);
        if (value != null) {
          if (step.key === 'leftmargin') { L += value; if (lblfrommargin) I += value; }
          else if (step.key === 'labelwidth') W += value;
          else if (step.key === 'labelsep') S += value;
          else if (step.key === 'itemindent') { T += value; if (sepfrommargin) S += value; }
          else if (step.key === 'labelindent' || step.key === 'labelindent*') I += value;
        }
        sync();
        continue;
      }
      if (step.key === 'labelindent*') {
        lblfrommargin = true;
        if (calc === 0) calcwidest = false;
        const value = lengthPx(text);
        if (value != null) I = value + L;
      } else if (step.key === 'labelindent') {
        lblfrommargin = false;
        const value = calcset(0, text);
        if (value != null) I = value;
      } else if (step.key === 'labelwidth') {
        const value = calcset(1, text);
        if (value != null) W = value;
      } else if (step.key === 'leftmargin') {
        const previous = L;
        const value = calcset(3, text);
        if (value != null) L = value;
        if (lblfrommargin) I += L - previous;
      } else if (step.key === 'itemindent') {
        const previous = T;
        const value = calcset(4, text);
        if (value != null) T = value;
        if (sepfrommargin) S += T - previous;
      } else if (step.key === 'labelsep*') {
        sepfrommargin = true;
        if (calc === 2) { calcwidest = false; calc = 0; }
        const value = lengthPx(text);
        if (value != null) S = value + T;
      } else if (step.key === 'labelsep') {
        sepfrommargin = false;
        const value = calcset(2, text);
        if (value != null) S = value;
      } else if (step.key === 'style') {
        if (['standard','normal','unboxed'].includes(text)) calcset(4, '!');
        else if (['sameline','multiline','nextline'].includes(text)) calcset(1, '!');
      }
      sync();
    }
    let dimen = L + T - S - I;
    if (calc === 1) {
      W = dimen;
    } else {
      if (calcwidest) W = widest;
      dimen -= W;
      if (calc === 0) I += dimen;
      else if (calc === 2) S += dimen;
      else if (calc === 3) L -= dimen;
      else if (calc === 4) T -= dimen;
    }
    leftmargin = L; labelwidth = W; labelsep = S; itemindent = T;
  } else {
    const numeric = (key, defaultValue) => {
      const raw = listOptionPx(model, key, context);
      return {present: Boolean(raw), auto: Boolean(raw?.auto), primary: Boolean(raw?.primary),
        value: raw && Number.isFinite(raw.value) ? raw.value : defaultValue};
    };
    const labelsepOption = numeric('labelsep', fallback.labelsep);
    labelsep = labelsepOption.auto ? fallback.labelsep : labelsepOption.value;
    // labelindent* is relative to the final \leftmargin; the plain key is absolute.
    const labelindentStar = listOption(model, 'labelindent*');
    const labelindentOption = numeric('labelindent', 0);
    const labelwidthOption = numeric('labelwidth', fallback.labelwidth);
    const leftmarginOption = numeric('leftmargin', fallback.leftmargin);
    const itemindentOption = numeric('itemindent',
      environment === 'description' ? labelsep - fallback.leftmargin : fallback.itemindent);
    const leftmarginExplicit = leftmarginOption.present && !leftmarginOption.auto;
    const itemindentExplicit = itemindentOption.present && !itemindentOption.auto;
    // A computed label width is the widest label. A bare list without a
    // computed key keeps the class value (article's 2em at depth one).
    const computedWidth = labelwidthOption.present && (labelwidthOption.auto || labelwidthOption.primary);
    labelwidth = computedWidth ? widest : labelwidthOption.value;
    let labelindent = labelindentOption.auto
      ? leftmarginOption.value + itemindentOption.value - labelsep - labelwidth
      : labelindentOption.value;
    itemindent = itemindentExplicit ? itemindentOption.value
      : environment === 'description' ? labelsep - leftmarginOption.value
        : itemindentOption.value;
    if (leftmarginExplicit) {
      leftmargin = leftmarginOption.value;
    } else {
      // \leftmargin=* solves the label-box identity with the widest label.
      if (leftmarginOption.auto) labelwidth = widest;
      leftmargin = labelwidth + labelsep + labelindent - itemindent;
    }
    if (itemindentOption.auto) itemindent = labelwidth + labelsep + labelindent - leftmargin;
    if (labelindentStar) {
      const star = texLengthPx(labelindentStar.value, context);
      if (star && !star.auto) labelindent = star.value + leftmargin;
    }
  }
  const length = key => {
    if (key === 'leftmargin') return leftmargin;
    if (key === 'labelwidth') return labelwidth;
    if (key === 'labelsep') return labelsep;
    if (key === 'itemindent') return itemindent;
    const option = listOptionPx(model, key, context);
    return option && !option.auto ? option.value : fallback[key];
  };
  const partopsep = length('partopsep');
  const topsep = length('topsep');
  const resolved = {
    environment, depth,
    leftmargin, labelwidth, labelsep, itemindent,
    rightmargin: length('rightmargin'), listparindent: length('listparindent'),
    topsep, partopsep, verticalMode: Boolean(verticalMode),
    entryTop: topsep + (verticalMode ? partopsep : 0),
    itemsep: length('itemsep'), parsep: length('parsep'),
    parskip: listOptionPx(model, 'parskip', context)?.value ?? null,
    align: model?.align || (environment === 'description' ? 'left' : 'right'),
    penalties: base.penalties,
  };
  // paralist/mdwlist are list environments, not enumitem key bags. Apply their
  // real \leftmargin/\labelwidth, \pl... glue and adjustment rules here.
  if (variant && (variant.kind === 'paralist' || variant.kind === 'mdwlist')) {
    const plLength = (name, fallback) => {
      const raw = variant.lengths?.[name];
      const parsed = raw == null ? null : texLengthPx(raw, context);
      return parsed && !parsed.auto && Number.isFinite(parsed.value) ? parsed.value : fallback;
    };
    if (variant.kind === 'paralist' && variant.compact) {
      resolved.parsep = plLength('plparsep', 0);
      resolved.itemsep = plLength('plitemsep', 0);
      resolved.topsep = plLength('pltopsep', 0);
      resolved.partopsep = plLength('plpartopsep', 0);
    } else if (variant.kind === 'mdwlist') {
      // \makecompactlist sets \itemsep and \parskip to zero; topsep and
      // partopsep remain the class values.
      resolved.itemsep = 0;
      resolved.parsep = 0;
    } else if (variant.aspara) {
      // asparaenum/asparaitem/asparadesc: no left margin, a zero label box,
      // itemindent=\parindent+\labelsep and no item/entry glue beyond parskip.
      resolved.leftmargin = 0;
      resolved.labelwidth = 0;
      resolved.labelsep = emPx * 0.5;
      resolved.itemindent = (base.paragraphIndentPx ?? 0) + resolved.labelsep;
      resolved.parsep = 0;
      resolved.itemsep = 0;
      resolved.topsep = 0;
      resolved.partopsep = 0;
    } else if (variant.inpara) {
      resolved.leftmargin = 0;
      resolved.labelwidth = 0;
      resolved.labelsep = emPx * 0.5;
      resolved.itemindent = 0;
      resolved.itemsep = 0;
      resolved.parsep = 0;
    }
    const leftMargin = variant.leftMargins?.[Math.max(0, depth - 1)];
    if (leftMargin) {
      const parsed = texLengthPx(leftMargin, context);
      if (parsed && !parsed.auto && Number.isFinite(parsed.value)) {
        resolved.leftmargin = parsed.value;
        resolved.labelwidth = Math.max(0, parsed.value - resolved.labelsep);
      }
    }
    if (variant.alwaysadjust) {
      const widest = widestPx ?? labelPx;
      if (Number.isFinite(widest)) {
        resolved.labelwidth = widest;
        resolved.leftmargin = widest + resolved.labelsep;
      }
    }
    if (variant.align === 'left' || variant.align === 'right' || variant.align === 'center') {
      resolved.align = variant.align;
    }
    resolved.entryTop = resolved.topsep + (verticalMode ? resolved.partopsep : 0);
  }
  // Definition-driven lists carry the lengths read from their real \list
  // settings. Registers are resolved in the order TeX applies them; a computed
  // \labelwidth=\leftmargin-\labelsep is kept symbolic via its flag.
  if (variant && ['definition', 'autoitem', 'lineitems', 'textenum', 'pseudofootnotes']
    .includes(variant.kind)) {
    const registers = {...context.registers,
      leftmargin: resolved.leftmargin, labelwidth: resolved.labelwidth,
      labelsep: resolved.labelsep, itemindent: resolved.itemindent,
      rightmargin: resolved.rightmargin, listparindent: resolved.listparindent,
      parindent: base.paragraphIndentPx ?? 0, parskip: resolved.parskip ?? 0,
      baselineskip: base.baselinePx ?? 0, topsep: resolved.topsep,
      partopsep: resolved.partopsep, itemsep: resolved.itemsep, parsep: resolved.parsep};
    const lengthContext = {...context, registers};
    const apply = key => {
      const raw = variant.lengths?.[key];
      if (raw == null) return;
      const value = definitionLengthPx(raw, lengthContext);
      if (value == null) return;
      resolved[key] = value;
      registers[key] = value;
    };
    for (const key of ['leftmargin', 'labelsep', 'itemindent', 'rightmargin',
      'listparindent', 'topsep', 'partopsep', 'itemsep', 'parsep']) apply(key);
    apply('labelwidth');
    if (variant.labelwidthFromLeftmargin) {
      resolved.labelwidth = Math.max(0, resolved.leftmargin - resolved.labelsep);
    }
    if (variant.autoItem || variant.kind === 'autoitem') {
      resolved.labelwidth = 0;
      resolved.labelsep = 0;
      resolved.itemindent = 0;
    }
    if (variant.kind === 'textenum' || variant.kind === 'lineitems') {
      resolved.labelsep = 0;
      resolved.leftmargin = 0;
      resolved.itemindent = 0;
    }
    resolved.entryTop = resolved.topsep + (verticalMode ? resolved.partopsep : 0);
  }
  // Kernel assignments after \begin run after \list has already read topsep,
  // partopsep, margins and parsep. Only registers consulted per \item or per
  // paragraph (itemsep, itemindent, labelsep, labelwidth, parskip) change the
  // current list; \parsep feeds \parskip, so a later \parskip assignment
  // replaces that effective paragraph glue.
  const declarations = model?.kernelLengths ?? [];
  if (declarations.length) {
    const registers = {...context.registers,
      leftmargin: resolved.leftmargin, labelwidth: resolved.labelwidth,
      labelsep: resolved.labelsep, itemindent: resolved.itemindent,
      rightmargin: resolved.rightmargin, listparindent: resolved.listparindent,
      topsep: resolved.topsep, partopsep: resolved.partopsep,
      itemsep: resolved.itemsep, parsep: resolved.parsep, parskip: resolved.parsep};
    const live = {...context, registers};
    for (const step of declarations) {
      if (!['itemsep','itemindent','labelsep','labelwidth','parskip'].includes(step.key)) continue;
      const parsed = texLengthPx(step.value, live);
      if (!parsed || parsed.auto || !Number.isFinite(parsed.value)) continue;
      const target = step.key === 'parskip' ? 'parsep' : step.key;
      resolved[target] = step.operation === 'add' ? resolved[target] + parsed.value : parsed.value;
      registers[target] = resolved[target];
      if (step.key === 'parskip') {
        resolved.parskip = resolved.parsep;
        registers.parskip = resolved.parskip;
      }
    }
  }
  return resolved;
}

// TeX's label box: right-aligned by default. A label wider than \labelwidth
// uses its natural width; with left alignment that pushes the first body line
// right by (actual - labelwidth), otherwise the label overhangs to the left.
export function listItemLabelBox(layout, actualWidth) {
  const overflow = Math.max(0, actualWidth - layout.labelwidth);
  const shift = layout.align === 'left' ? -Math.max(0, layout.labelwidth - actualWidth)
    : layout.align === 'center' ? -(layout.labelwidth - actualWidth) / 2 : 0;
  return {width: Math.max(actualWidth, layout.labelwidth), shift, overflows: overflow > 0, overflow};
}

// The first line of an item is shifted by \itemindent. Description's
// \descriptionlabel adds \labelsep before the term, so its body follows the
// actual label width rather than a fixed indent. A left-aligned over-wide
// label pushes the following body by the amount it exceeds \labelwidth.
export function listItemFirstIndent(layout, actualWidth) {
  const overflow = Math.max(0, actualWidth - layout.labelwidth);
  if (layout.align === 'left') return layout.itemindent + overflow;
  if (layout.environment === 'description') return layout.itemindent + actualWidth;
  return layout.itemindent;
}

const LIST_ALPHA = 'abcdefghijklmnopqrstuvwxyz';
function formatListCounter(name, value) {
  const number = Math.max(0, Math.trunc(Number(value) || 0));
  if (name === 'decimal') return String(number);
  if (name === 'lower-alpha' || name === 'upper-alpha') {
    let n = Math.max(1, number), text = '';
    while (n > 0) { const digit = (n - 1) % 26; text = LIST_ALPHA[digit] + text; n = Math.floor((n - 1) / 26); }
    return name === 'upper-alpha' ? text.toUpperCase() : text;
  }
  if (name === 'lower-roman' || name === 'upper-roman') {
    let n = Math.max(0, number), text = '';
    for (const [amount, symbol] of [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],
      [90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']]) {
      while (n >= amount) { text += symbol; n -= amount; }
    }
    return name === 'upper-roman' ? text.toUpperCase() : text;
  }
  if (name === 'cjk-heavenly-stem') return '甲乙丙丁戊己庚辛壬癸'[(Math.max(1, number) - 1) % 10];
  if (name === 'cjk-ideographic') {
    if (number <= 10) return number === 10 ? '十' : '一二三四五六七八九'[number - 1] ?? '';
    return String(number);
  }
  if (name === 'circled-decimal') return String.fromCodePoint(0x2460 + Math.max(0, number - 1));
  return String(number);
}

// Formatting commands in a label template affect the glyph shape, not the
// text used to measure the label box in the browser.
function labelTemplateText(template) {
  return String(template ?? '')
    .replace(/\\[A-Za-z@]+\*?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\\/g, '');
}

export function listLabelText({style, template, ordinal}) {
  if (template) {
    const token = /\\(arabic|alph|Alph|roman|Roman|chinese)\s*\*/.exec(template);
    if (!token) return labelTemplateText(template) || null;
    const names = {arabic:'decimal', alph:'lower-alpha', Alph:'upper-alpha', roman:'lower-roman',
      Roman:'upper-roman', chinese:'cjk-heavenly-stem'};
    return labelTemplateText(template.slice(0, token.index)) +
      formatListCounter(names[token[1]], ordinal) +
      labelTemplateText(template.slice(token.index + token[0].length));
  }
  const css = listMarkerCSS(style);
  if (!css) return null;
  const name = /--list-counter:([^;]+)/.exec(css)?.[1];
  if (!name) return null;
  const prefix = /--list-prefix:(.+?);--list-suffix:/.exec(css)?.[1];
  const suffix = /--list-suffix:(.+)$/.exec(css)?.[1];
  const decode = text => {
    try { return JSON.parse(text ?? '""'); } catch { return ''; }
  };
  return decode(prefix) + formatListCounter(name, ordinal) + decode(suffix);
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
const FRAME_CLASSES = new Set(['article', 'report', 'book', 'ctexart', 'ctexrep', 'ctexbook', 'minimal', 'extarticle', 'extbook',
  'scrartcl', 'scrreprt', 'scrbook', 'scrguide', 'memoir', 'scrlttr2',
  'artikel3', 'mwrep', 'tufte-book', 'tufte-handout', 'amsart', 'amsbook', 'amsproc',
  'beamer', 'ieeetran', 'elsarticle', 'europasscv', 'moderncv', 'revtex4-1', 'letter',
  'llncs', 'aastex701', 'apa6e', 'powerdot', 'protocol', 'seminar', 'exam']);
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

// amsclass \@typesizes named sizes, measured from XeLaTeX 2026: the steps are
// compressed, and 8pt/9pt are class options rather than extsizes values.
const SIZE_NAMES = ['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge'];
const AMS_SIZE_TABLES = {
  8: [5, 5, 6, 7, 8, 9, 10, 10.95, 12, 14.4],
  9: [5, 6, 7, 8, 9, 10, 10.95, 12, 14.4, 17.28],
  10: [6, 7, 8, 9, 10, 10.95, 12, 14.4, 17.28, 20.74],
  11: [7, 8, 9, 10, 10.95, 12, 14.4, 17.28, 20.74, 24.88],
  12: [8, 9, 10, 10.95, 12, 14.4, 17.28, 20.74, 24.88, 24.88],
};
const AMS_BASELINE_TABLES = {
  8: [6, 6, 7, 8, 10, 11, 12, 13, 14, 17],
  9: [6, 7, 8, 10, 11, 12, 13, 14, 17, 20],
  10: [7, 8, 10, 11, 12, 13, 14, 17, 20, 24],
  11: [8, 10, 11, 12, 13, 14, 17, 20, 24, 30],
  12: [10, 11, 12, 13, 14, 17, 20, 24, 30, 30],
};

// extsizes has separate small-size steps. The remaining steps already
// live in the class metrics used for headings and paragraph layout.
const EXT_SMALL_STEPS={
  8:[[5,6],[5,6],[6,7],[7,8]],
  9:[[5,6],[6,7],[7,8],[8,9]],
  14:[[6,7],[8,9.5],[10,12],[12,14]],
  17:[[8,9],[10,11],[12,14],[14.4,17]],
  20:[[10,11],[12,14],[14.4,17],[17.28,22]],
};
function extendedSizes(size,column){
  const metrics=TEXT_SIZES[size];
  return Object.fromEntries(SIZE_NAMES.map((name,index)=>{
    const step=index<4?EXT_SMALL_STEPS[size][index]:name==='normalsize'
      ?[metrics.normal,metrics.baseline]:[metrics[name],metrics[name+'Baseline']];
    return [name,step[column]];
  }));
}

export function namedFontSizes(preamble = '') {
  const options = (/\\documentclass(?:\[([^\]]*)\])?/.exec(preamble)?.[1] ?? '')
    .split(',').map(option => option.trim());
  const rawClass = (/\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/.exec(preamble)?.[1] ?? '').trim().toLowerCase();
  const ams = CLASS_GROUPS[rawClass] === 'ams';
  const koma = CLASS_GROUPS[rawClass] === 'koma';
  const komaSize = options.map(option => {
    const match = /^(?:fontsize\s*=\s*)?(\d+(?:\.\d+)?)\s*pt$/i.exec(option);
    return match ? Number.parseFloat(match[1]) : null;
  }).filter(size => size !== null && CLASS_SIZE_TABLES[size] != null).at(-1) ?? null;
  const explicitSize = ams
    ? [10, 11, 12, 8, 9].filter(size => options.includes(size + 'pt')).at(-1) ?? null
    : CLASS_GROUPS[rawClass]==='ext'?CLASS_SIZES.ext.findLast(n=>options.includes(n+'pt'))
    : koma ? komaSize
      : options.includes('12pt') ? 12 : options.includes('11pt') ? 11 : options.includes('10pt') ? 10 : null;
  const defaultSize = koma ? 11 : 10;
  const chinese = resolveChineseProfile({ preamble });
  const zihao = chinese.scheme === 'chinese' ? String(chinese.zihao) : null;
  const ctexTable = zihao && (chinese.zihaoExplicit ? CTEX_SIZE_TABLES[zihao]
    : explicitSize === null ? CTEX_SIZE_TABLES['5'] : null);
  const extended=CLASS_GROUPS[rawClass]==='ext'&&EXT_SMALL_STEPS[explicitSize];
  const base = extended?extendedSizes(explicitSize,0):ams
    ? Object.fromEntries(SIZE_NAMES.map((name, index) => [name, AMS_SIZE_TABLES[explicitSize ?? 10][index]]))
    : CLASS_SIZE_TABLES[explicitSize ?? defaultSize];
  const baselineTable = extended?extendedSizes(explicitSize,1):ams
    ? Object.fromEntries(SIZE_NAMES.map((name, index) => [name, AMS_BASELINE_TABLES[explicitSize ?? 10][index]]))
    : CLASS_BASELINE_TABLES[explicitSize ?? defaultSize];
  // ctex sets \linespread{1.3} in the chinese scheme; an explicit preamble
  // \linespread replaces it. \selectfont applies it to every named size.
  // setspace's \onehalfspacing/\doublespacing and leading's \leading{length}
  // are baselinestretch declarations too.
  const namedBaseline = ctexTable ? ZIHAO_TEX[ctexTable.normalsize] * 1.2
    : baselineTable.normalsize;
  const spacing = lineSpacingDeclarations(preamble, {
    classSize: explicitSize ?? defaultSize,
    baseBaselinePx: namedBaseline * TEX_PX,
    baseSpread: chinese.scheme === 'chinese' ? 1.3 : 1,
    emPx: base.normalsize * TEX_PX,
  });
  const linespread = spacing.spread ?? (chinese.scheme === 'chinese' ? 1.3 : 1);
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
  const sizes = namedFontSizes(preamble);
  if (!baselines) {
    if(!EXT_SMALL_STEPS[classSize]||!/^ext(article|book)$/.test(classDeclaration(preamble).rawClassName))return {};
    return Object.fromEntries(['small','footnotesize','scriptsize'].map(name=>[name,{
      size:cssPoints(sizes[name]),lineHeight:cssPoints(sizes.baselines[name]),opticalSize:Math.max(7,Math.min(10,Math.round(sizes[name]))),
    }]));
  }
  const chinese = resolveChineseProfile({preamble}).scheme === 'chinese';
  const spacing = lineSpacingDeclarations(preamble, {
    classSize,
    baseBaselinePx: (CLASS_BASELINE_TABLES[classSize].normalsize) * TEX_PX,
    baseSpread: chinese ? 1.3 : 1,
    emPx: (CLASS_SIZE_TABLES[classSize].normalsize) * TEX_PX,
  });
  const spread = spacing.spread ?? (chinese ? 1.3 : 1);
  return Object.fromEntries(Object.entries(baselines).map(([name, baseline]) => {
    const size = sizes[name];
    const line = size === CLASS_SIZE_TABLES[classSize][name] ? baseline : size * 1.2;
    return [name, { size: cssPoints(size), lineHeight: cssPoints(line * spread), opticalSize: size <= 9 ? Math.max(7, Math.round(size)) : 10 }];
  }));
}

function literalProfile(preamble, engine) {
  if (!isUnicodeLatex(engine) && engine !== 'pdflatex') return null;
  const configuration = packageConfiguration(preamble, {engine});
  const packages = configuration.packages;
  const upquote = packages.some(entry => entry.name === 'upquote' &&
    !entry.opaque && !entry.loads?.some(load => load.opaque));
  const fontenc = packages.filter(entry => entry.name === 'fontenc').at(-1);
  const encodings = fontenc?.loads?.[0]?.semanticOptions ?? [];
  const fontEncoding = String(encodings.at(-1) ?? (isUnicodeLatex(engine) ? 'TU' : 'OT1')).trim().toUpperCase();
  const legacy = fontEncoding === 'T1' || fontEncoding === 'OT1';
  const quoteGlyphs = legacy && !upquote
    ? { "'": '\u2019', '`': '\u2018' }
    : { "'": "'", '`': '`' };
  const xeCJK = packages.some(entry => entry.name === 'xeCJK' || entry.name === 'ctex');
  return {
    upquote,
    fontEncoding,
    quoteGlyphs,
    visibleSpace: '\u2423',
    visibleTab: !xeCJK,
  };
}

export function typesetProfile(preamble = '', activeFonts, engineOverride) {
  const declaration = classDeclaration(preamble);
  const options = declaration.options;
  const rawClassName = declaration.present ? declaration.rawClassName.toLowerCase() : 'article';
  const className = rawClassName;
  const engine = engineOverride || 'xelatex';
  const classLayout = isUnicodeLatex(engine);
  const chinese = resolveChineseProfile({ preamble });
  // standalone.cls loads article unless a different base is explicitly requested.
  const standalone = classLayout && rawClassName==='standalone' &&
    !options.some(option=>/^class\s*=/.test(option));
  const baseClassName = standalone ? 'article' : chinese.enabled ? chinese.baseClassName : rawClassName;
  const fonts = readFonts(preamble, options, activeFonts, engine);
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
  const stockOptions = classLayout && Boolean(CLASS_GROUPS[rawClassName]);
  const specialized = declaration.present && classLayout && !classGroup && !chinese.enabled
    ? specializedClassProfile(rawClassName, options) : null;
  const classSize = specialized ? specialized.size : (koma || letter ? options.map(sizeOption).findLast(size=>sizes.includes(size))
    : stockOptions ? sizes.findLast(size=>options.includes(size+'pt'))
    : options.map(sizeOption).findLast(size=>sizes.includes(size))) ?? null;
  const effectiveClassSize = specialized ? specialized.size : classSize ?? (koma ? 11 : letter ? 12 : 10);
  // An unknown class or a size-like option the class does not implement leaves
  // the 10pt display fallback, which must not pose as a legal class size.
  let classSizeAuthoritative = Boolean(specialized) || (declaration.present && classGroup !== null &&
    !(classSize === null && options.some(option => sizeOption(option) !== null)));
  const metrics = specialized ? specialized.metrics : classGroup === 'minimal' ? MINIMAL_METRICS
    : classGroup === 'tufte' ? TUFTE_METRICS
    : classGroup === 'memoir' && effectiveClassSize === 9 ? { ...TEXT_SIZES[9], baseline: 10, indent: 12 }
    : classGroup === 'ams' ? { ...AMS_TEXT_SIZES[effectiveClassSize], indent: AMS_INDENT[baseClassName] ?? 12 }
    : classGroup ? TEXT_SIZES[effectiveClassSize] : TEXT_SIZES[10];
  const standardBaseline = metrics.baseline;
  const standardIndent = metrics.indent;
  const zihao = chinese.zihao == null ? null : String(chinese.zihao).trim();
  const zihaoFalse = zihao !== null && /^(?:false|none)$/i.test(zihao);
  const zihaoSize = zihao && !zihaoFalse && chinese.zihaoExplicit ? ZIHAO_TEX[zihao] ?? null : null;
  const staticFonts = classLayout ? staticFontDeclarations(preamble) : null;
  const chineseScheme = chinese.scheme === 'chinese';
  const spacingDesignBaseline = staticFonts?.font?.baseline ??
    (zihaoSize !== null ? zihaoSize * 1.2 : standardBaseline);
  const lineSpacing = lineSpacingDeclarations(preamble, {
    classSize: effectiveClassSize,
    baseBaselinePx: spacingDesignBaseline * TEX_PX,
    baseSpread: chineseScheme ? 1.3 : 1,
    emPx: metrics.normal * TEX_PX,
  });
  const explicitSpread = lineSpacing.spread ??
    (staticFonts ? staticFonts.spread : readLinespread(preamble));
  const linespread = explicitSpread ?? (chineseScheme ? 1.3 : 1);
  const explicit = staticFonts ? staticFonts.font : readFontsize(preamble);
  const baselineskip = staticFonts ? staticFonts.baseline : readBaselineskip(preamble);
  // Standard title dates use \large; amsclass \@settitle keeps \normalsize.
  let titleDateSize = classGroup === 'ams' ? metrics.normal : metrics.large ?? metrics.normal;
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
  const twocolumn = specialized ? specialized.pageLayout.twocolumn
    : stockOptions ? options.includes('twocolumn')
    : options.findLast(option=>/^(?:onecolumn|twocolumn)$/.test(option))==='twocolumn';
  if (twocolumn && !chinese.enabled && classGroup && classGroup !== 'minimal' && !specialized) indent = metrics.normal;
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
  // parskip owns \parindent after its load: plain parskip removes it, a bare
  // `indent` option keeps the class value, and `indent=<length>` sets it.
  if (lineSpacing.parindent !== 'keep' && Number.isFinite(lineSpacing.parindent))
    indent = lineSpacing.parindent * 72.27 / 96;

  const pageStyleCommand = [...preamble.matchAll(/\\pagestyle\s*\{([^}]*)\}/g)].at(-1);
  const headings = classGroup && classGroup !== 'minimal' && !letter
    ? headingParameters(baseClassName, metrics, komaText) : null;
  const titleStyles=classLayout&&headings?xeHeadingStyles(preamble,headings,metrics):null;
  // ctex's small-four setting loads the 12pt base class before redefining
  // the named fonts. The paper is calculated with those class registers.
  const stockSize=/^ctex(?:art|rep|book)$/.test(rawClassName)&&zihaoSize===ZIHAO_TEX['-4']?12:effectiveClassSize;
  const pageLayout = specialized ? { ...specialized.pageLayout, authoritative: classSizeAuthoritative }
    : classPageLayout(baseClassName, stockSize, stockSize===effectiveClassSize?metrics:TEXT_SIZES[stockSize], options, classSizeAuthoritative, stockOptions,twocolumn);
  const geometryClass=specialized ? null : classGroup==='ams'
    ? {headHeight:8,headSep:14,footSkip:baseClassName==='amsbook'?18:12,topSkip:effectiveClassSize}
    : classPageMetrics(baseClassName,stockSize);
  // KOMA, letter, memoir, NTG, mw and tufte classes own their page furniture;
  // geometry.sty inherits it instead of the standard-class stock registers.
  const ownsPage = ['koma','letter','memoir','ntg','mw','tufte'].includes(classGroup);
  const classRegisters = classLayout&&classSizeAuthoritative&&ownsPage
    ? classPageRegisters(preamble) : null;
  const ownedRegisters = classRegisters&&!classRegisters.diagnostics.length ? classRegisters : null;
  const pt=value=>value/65536;
  const layoutFromRegisters = registers => ({
    paper:registers.paper,orientation:registers.orientation,twoside:registers.twoside,
    paperWidth:pt(registers.paperWidth),paperHeight:pt(registers.paperHeight),
    textWidth:pt(registers.textWidth),textHeight:pt(registers.textHeight),
    leftMargin:pt(registers.left),rightMargin:pt(registers.right),topMargin:pt(registers.top),
    columnSep:pt(registers.columnSep),
    columnWidth:pt(registers.twocolumn?(registers.textWidth-registers.columnSep)/2:registers.textWidth),
    footSkip:pt(registers.footSkip),
  });
  if(ownedRegisters)Object.assign(pageLayout,layoutFromRegisters(ownedRegisters));
  let classFurniture=null;
  if(geometryClass&&FRAME_CLASSES.has(rawClassName)&&[10,11,12].includes(effectiveClassSize)&&pageLayout.paper){
    const book=isChapteredClass(baseClassName)&&baseClassName!=='report';
    const marginparSep=pageLayout.twocolumn?10:book?7:effectiveClassSize===10?11:10;
    const outside=(pageLayout.paperWidth-pageLayout.textWidth)*(pageLayout.twoside?.6:.5);
    const marginparWidth=Math.trunc(Math.min(2*IN,outside-marginparSep-(pageLayout.twoside?.4:.8)*IN));
    classFurniture={marginparSep,marginparWidth,footnoteSep:STOCK_FOOTNOTE_SKIP[effectiveClassSize]};
    // sidecap's margincaption and wide options allocate into this register.
    Object.defineProperty(pageLayout,'marginparWidth',{value:marginparWidth,enumerable:false,configurable:true,writable:true});
    Object.defineProperty(pageLayout,'marginparSep',{value:marginparSep,enumerable:false,configurable:true,writable:true});
  }
  const geometry=classLayout&&classSizeAuthoritative&&(geometryClass||ownedRegisters||specialized)&&
    xeGeometryRegisters(preamble,{
      ...pageLayout,
      ...(ownedRegisters
        ? {headHeight:pt(ownedRegisters.headHeight),headSep:pt(ownedRegisters.headSep),
          footSkip:pt(ownedRegisters.footSkip),topSkip:effectiveClassSize,
          marginparWidth:pt(ownedRegisters.marginparwidth),marginparSep:pt(ownedRegisters.marginparsep)}
        : specialized ? specialized.geometry : geometryClass),
      ...classFurniture,baseline,classSize:effectiveClassSize,
      em:size,ex:fonts.source.serif?undefined:size*.431});
  if(geometry&&!geometry.diagnostics.length){
    Object.assign(pageLayout,{
      paper:geometry.paper,orientation:geometry.orientation,twoside:geometry.twoside,
      twocolumn:geometry.twocolumn??pageLayout.twocolumn,
      paperWidth:pt(geometry.paperWidth),paperHeight:pt(geometry.paperHeight),
      textWidth:pt(geometry.textWidth),textHeight:pt(geometry.textHeight),
      leftMargin:pt(geometry.left),rightMargin:pt(geometry.right),topMargin:pt(geometry.top),
      columnSep:pt(geometry.columnSep),
      columnWidth:pt((geometry.twocolumn??pageLayout.twocolumn)?(geometry.textWidth-geometry.columnSep)/2:geometry.textWidth),
      footSkip:pt(geometry.footSkip),
      ...(Number.isFinite(geometry.marginparWidth)&&{marginparWidth:pt(geometry.marginparWidth)}),
      ...(Number.isFinite(geometry.marginparSep)&&{marginparSep:pt(geometry.marginparSep)}),
    });
  }
  // KOMA-Script typearea, memoir, artikel3, mwrep and tufte-latex own the page
  // when no geometry provider does; their derived registers replace the
  // display page layout. A model that cannot certify the class layout keeps
  // the display fallback.
  if(classLayout&&classSizeAuthoritative&&!geometry&&!specialized){
    if(ownedRegisters){}
    else{
      const registers = classRegisters ?? classPageRegisters(preamble);
      if(registers&&!registers.diagnostics.length)Object.assign(pageLayout,layoutFromRegisters(registers));
      else if(registers||classGroup==='koma'||classGroup==='memoir'||
        classGroup==='ntg'||classGroup==='mw'||classGroup==='tufte') classSizeAuthoritative=false;
    }
  }
  if(classLayout&&classSizeAuthoritative&&pageLayout.footSkip===undefined&&classGroup!=='minimal'){
    const footSkip=ownedRegisters?pt(ownedRegisters.footSkip):
      geometry?.footSkip!==undefined?pt(geometry.footSkip):geometryClass?.footSkip;
    if(Number.isFinite(footSkip))pageLayout.footSkip=footSkip;
  }
  const twoside = pageLayout.twoside;
  const abstract = classSizeAuthoritative
    ? abstractLayout(baseClassName, effectiveClassSize, metrics, size, options, pageLayout.twocolumn, linespread, indent, headings, stockOptions)
    : null;
  // amsclass executes \ExecuteOptions{leqno,...}; reqno is the only switch off.
  const mathOptions = classGroup === 'ams' && !options.includes('leqno') && !options.includes('reqno')
    ? [...options, 'leqno'] : options;
  const displayMath = classSizeAuthoritative && classGroup !== 'minimal'
    ? displayMathLayout(classGroup, effectiveClassSize, metrics, mathOptions, pageLayout.twocolumn) : null;

  // book.cls starts in headings, and ctex's heading machinery selects headings
  // for article-like classes; report (ctexrep included) keeps plain. KOMA
  // classes install scrlayer-scrpage's scrheadings when that package loads;
  // otherwise only scrbook starts in headings (scrartcl/scrreprt end in plain,
  // measured on the installed 3.49.2 sources). amsclass \ps@headings is the
  // class default.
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
    : baseClassName === 'book' || classGroup === 'ams' || (baseClassName === 'article' && chinese.heading) ? 'headings' : 'plain';
  const profile = {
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
      ? (scrextendTitlepage(preamble) ?? (komaText ? komaText.titlepage : resolvedTitlepageOption(baseClassName, options, stockOptions))) : false,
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
    // indentfirst changes only the first paragraph after a heading; ctex's
    // autoindent is the same switch for its Chinese scheme.
    indentFirst: lineSpacing.indentfirst || (chineseScheme && chinese.autoindent),
    fonts,
    // Only an explicit Kerning/Ligatures declaration changes the DOM feature
    // settings; an absent declaration keeps the browser defaults untouched.
    ...(engine === 'xelatex' && fonts.latinFeatures ? {latinFeatures: fonts.latinFeatures} : {}),
    classPresent: declaration.present,
    classOptionsRaw: declaration.classOptionsRaw,
    unsupportedClassOptions: declaration.unsupportedClassOptions,
  };
  // Paragraph-spacing fields stay non-enumerable so existing profile snapshots
  // keep their exact shape, as the named-size maps already do.
  const headMetrics = ownedRegisters
    ? {headHeight: pt(ownedRegisters.headHeight), headSep: pt(ownedRegisters.headSep)}
    : (rawClassName === 'exam' && specialized?.geometry) ||
      (geometryClass ?? (CLASS_GROUPS[baseClassName] === 'ams' ? {headHeight: 8, headSep: 14} : null));
  if (headMetrics) Object.defineProperties(pageLayout, {
    headHeight: {value: headMetrics.headHeight},
    headSep: {value: headMetrics.headSep},
  });
  const parskipWidth = lineSpacing.parskip?.width ?? 0;
  Object.defineProperties(profile, {
    parskip: {value: parskipWidth > 0 ? `${parskipWidth.toFixed(4)}px` : '0pt'},
    parskipPx: {value: parskipWidth},
    parskipList: {value: Boolean(lineSpacing.parskip?.list)},
    parskipTocPx: {value: lineSpacing.parskip?.toc ?? 0},
    parfillskip: {value: lineSpacing.parfillskip ?? {width: 0, stretch: 0, shrink: 0}},
    displayStretch: {value: lineSpacing.displayStretch},
    designBaselinePx: {value: lineSpacing.designBaselinePx},
    setspace: {value: {loaded: lineSpacing.setspaceLoaded,
      factor: lineSpacing.spread ?? 1,
      nodisplayskipstretch: lineSpacing.nodisplayskipstretch}},
    literal: {value: literalProfile(preamble, engine)},
  });
  return profile;
}

// Kernel list geometry for the current class size. This stays outside the
// profile object so existing profile snapshots keep their exact shape.
export function setspaceBaseline(preamble,profile,factor) {
  const spacing = lineSpacingDeclarations(preamble, {
    classSize: profile.classSize,
    baseBaselinePx: profile.designBaselinePx ?? 12 * TEX_PX,
    baseSpread: resolveChineseProfile({preamble}).scheme === 'chinese' ? 1.3 : 1,
  });
  const current = spacing.spread ??
    (resolveChineseProfile({preamble}).scheme === 'chinese' ? 1.3 : 1);
  const baseline = Number.parseFloat(profile.lineHeight) / current;
  return Number.isFinite(factor) && factor > 0 && factor <= 20 ? baseline * factor : null;
}

export function listGeometryFor(preamble = '', engineOverride) {
  const profile = typesetProfile(preamble, undefined, engineOverride);
  if (!profile.classSizeAuthoritative) return null;
  const classGroup = CLASS_GROUPS[profile.baseClassName] ?? null;
  const metrics = classGroup === 'minimal' ? MINIMAL_METRICS
    : classGroup ? TEXT_SIZES[profile.classSize] : TEXT_SIZES[10];
  const geometry = listGeometry(classGroup, profile.classSize, metrics, profile.pageLayout.twocolumn);
  if (!geometry) return null;
  // parskip's nonzero \parskip replaces \@listI..\@listiii: no topsep, itemsep
  // or partopsep, and \parsep follows the current \parskip. Deeper levels keep
  // their class glue, exactly as the package leaves \@listiv onward alone.
  if (profile.parskipList) {
    // \partopsep is set to zero once, so every depth sees it.
    for (const depth of geometry.depths) depth.partopsep = 0;
    for (const depth of geometry.depths.slice(0, 3)) {
      depth.topsep = 0;
      depth.itemsep = 0;
      depth.parsep = profile.parskipPx;
    }
    for (const key of ['topsep', 'partopsep', 'itemsep']) geometry[key] = '0pt';
    geometry.parsep = `${profile.parskipPx.toFixed(4)}px`;
    for (const key of ['topsep', 'partopsep', 'itemsep']) geometry.description[key] = 0;
    geometry.description.parsep = profile.parskipPx;
  }
  geometry.penalties = listPenalties(preamble);
  geometry.paragraphIndentPx = Number.parseFloat(profile.paragraphIndent) * 96 / 72;
  geometry.baselinePx = Number.parseFloat(profile.lineHeight) * 96 / 72;
  return geometry;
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
  let deferred=[],pageIndex=0,nonConvergent=false,flushed=false,suppressTop=options.suppressTopOnFirstPage===true;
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
        if(index)y+=item.flowGap??0;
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
      total+=next.height+(next.flowGap??0);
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
    // TeX discards inter-block glue if this item starts a new column.
    const gap=()=>page.body.length?(item.flowGap??0):0;
    while(page.flowHeight+gap()+needed>body-page.topUsed-page.bottomUsed+3){
      const before=pageIndex;
      advancePage('break');
      if(!page.top.length&&!page.body.length&&!page.bottom.length)break;
      if(pageIndex===before&&++guard>items.length+2){nonConvergent=true;break;}
    }
    page.flowHeight+=gap()+item.height;
    page.body.push(item);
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
    hFloatHeight:0,topCount:0,bottomCount:0,totalCount:0,typePlace:new Map(),hasFootnotes:false});
  const footnoteCost=(col,height)=>height>0?height+(col.hasFootnotes?0:params.footnoteSep??0):0;
  const headingSpace=(col,item)=>item.before===undefined?0:
    col.body.length?item.before:(item.startInset??0);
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
        y+=position===0?(item.startInset??0):(item.before??0);
        place(item,y,index);y+=item.height;
      }
    }
    const bottomBase=pageTop+body-page.wideBottomUsed;
    y=bottomBase-col.bottomUsed+(col.bottom.length?params.textfloatsep:0);
    for(const item of col.bottom){place(item,y,index);y+=item.height+params.floatsep;}
    page.shipped[index]={top:col.top.map(item=>item.index),body:col.body.map(item=>item.index),
      text:col.body.filter(item=>!item.float).map(item=>item.index),
      bottom:col.bottom.map(item=>item.index),all:[...col.top,...col.body,...col.bottom],
      ...(col.hasFootnotes&&{footnoteBottom:bottomBase-col.bottomUsed})};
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
      columns:columns.map((entry,index)=>({index,top:entry.top,body:entry.body,text:entry.text,bottom:entry.bottom,
        ...(entry.footnoteBottom!==undefined&&{footnoteBottom:entry.footnoteBottom})})),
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

  const nextFlow=from=>{
    let height=0,footnotes=0;
    for(let index=from+1;index<items.length;index++){
      const next=items[index];
      if(next.forceBreak)break;
      if(next.kind&&next.placement!=='H')continue;
      height+=next.height+(next.before??0);
      footnotes+=next.footnoteHeight??0;
      if(!next.keepWithNext)break;
    }
    return {height,footnotes};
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
    const pair=item.keepWithNext?nextFlow(itemIndex):null;
    const needed=Math.max(item.height+(pair?.height??0),item.minimumRemaining??0);
    const noteHeight=item.footnoteHeight??0;
    let col=page.cols[column];
    let guard=0;
    while(col.flowHeight+headingSpace(col,item)+needed+footnoteCost(col,noteHeight+(pair?.footnotes??0))>
      body-page.wideHeight-col.topUsed-col.bottomUsed+3){
      const before=pageIndex;
      if(!breakColumn())break;
      col=page.cols[column];
      if(pageIndex===before&&++guard>items.length+2){nonConvergent=true;break;}
    }
    col.flowHeight+=item.height+headingSpace(col,item)+footnoteCost(col,noteHeight);
    col.body.push(item);
    if(noteHeight>0)col.hasFootnotes=true;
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
  result.footnoteSep=(STOCK_FOOTNOTE_SKIP[classSize]??STOCK_FOOTNOTE_SKIP[10])*pt;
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
  const elastic=blocks.some(block=>block.shrinkBefore>0);
  // Float fitting may use display glue on the same sheet. A later float
  // must not repaginate an earlier sheet of ordinary text and equations.
  const floatFitting=elastic&&blocks.some(block=>block.fixedFloat);
  let lastFloat=-1;
  const allocation=elastic?[]:null;
  let pageStartIndex=0,shrink=0;
  // Footnote insertions consume page height at the bottom of the page where
  // their reference line lands. A note taller than one page carries the
  // remaining height to following pages through footnoteSplit.
  const footnoteHeights = new Map();
  const footnoteHeightAt = page => footnoteHeights.get(page) ?? 0;
  const ownFootnoteHeight = block => Array.isArray(block.footnoteSplit)
    ? (block.footnoteSplit[0] ?? 0) : (block.footnoteHeight ?? 0);
  const addFootnotes = (block, page) => {
    const chunks = Array.isArray(block.footnoteSplit) ? block.footnoteSplit
      : block.footnoteHeight ? [block.footnoteHeight] : [];
    for (const [offset, height] of chunks.entries()) {
      if (!(height > 0)) continue;
      const target = page + offset;
      footnoteHeights.set(target, footnoteHeightAt(target) + height);
    }
  };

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
    const ownFootnote = ownFootnoteHeight(block);
    const pageFootnote = footnoteHeightAt(pageIndex);

    // The native target is one-based. A preceding unverified block can
    // already have filled that sheet. Never introduce a second page break.
    if (block.forceBreak || block.nativePageStart===pageIndex+2) {
      let nextPage = pageIndex + 1;
      if(block.forceBreak==='odd'&&nextPage%2!==0)nextPage++;
      // Explicit breaks are partition boundaries. Match replanSegment's
      // startSpace, which accounts for the jump to the page before the inset.
      const nextTop = nextPage * pitch + marginTop;
      if (block.forceBreak && top < nextTop - tolerance) {
        const space = nextTop - top;
        translation += space;
        top += space;
        bottom += space;
        groupBottom += space;
      }
      pageIndex = nextPage;
      bodyTop = pageIndex * pitch + pageStart;
      bodyBottom = pageIndex * pitch + pageHeight - marginBottom;
      const space = bodyTop - top;
      translation += space;
      top += space;
      bottom += space;
      groupBottom += space;
      breaks.push({ index, space, page: pageIndex + 1 });
      pageStartIndex=index;
      shrink=0;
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
    const overflow=groupBottom+pageFootnote+ownFootnote-bodyBottom-tolerance-(block.hang??0);
    const available=shrink+(index>pageStartIndex?(block.shrinkBefore??0):0);
    if(block.fixedFloat)lastFloat=index;
    const reduction=elastic&&(!floatFitting||lastFloat>=pageStartIndex)&&overflow>0&&overflow<=available?overflow:0;
    const wrapBreak=Number.isFinite(block.wrapBreak?.at)&&top+block.wrapBreak.at+pageFootnote>bodyBottom;
    let wrapOffset=block.forceBreak?(block.wrapBreak?.offset??0):0;
    if ((canMove || block.atomicTable) && top > bodyTop + tolerance && (wrapBreak||overflow>0&&!reduction)) {
      // A wrap box at the top of its new page omits the leading intextsep.
      if(wrapBreak)wrapOffset=block.wrapBreak.offset;
      // Move a keep-with-previous chain as a unit when it fits on the next
      // page. This covers display formulas and the first two lines of a
      // paragraph without changing the editable document.
      let breakIndex = index;
      let anchorTop = top;
      if (index > 0 && (block.keepWithPrevious || blocks[index-1].keepWithNext)) {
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
      const wrapStartAdjustment = wrapBreak && breakIndex===index ? block.wrapBreak.pageStartAdjustment : undefined;
      bodyTop = pageIndex * pitch + (wrapStartAdjustment??blocks[breakIndex].pageStartAdjustment??0) + marginTop;
      bodyBottom = pageIndex * pitch + pageHeight - marginBottom;
      const space = bodyTop - anchorTop;
      translation += space;
      for (let moved = breakIndex; moved < index; moved++) translations[moved] += space;
      top += space;
      bottom += space;
      breaks.push({ index: breakIndex, space, page: pageIndex + 1 });
      pageStartIndex=breakIndex;
      shrink=0;
      if(elastic)for(let moved=breakIndex;moved<index;moved++){
        if(moved>breakIndex)shrink+=blocks[moved].shrinkBefore??0;
        allocation[moved]={page:pageIndex,shrink,reduction:0};
      }
    }

    if(block.minimumRemaining)fragmentStart=pageIndex;
    translations[index] = translation + wrapOffset;
    if(elastic){
      if(index>pageStartIndex)shrink+=block.shrinkBefore??0;
      allocation[index]={page:pageIndex,shrink,reduction};
    }
    addFootnotes(block, pageIndex);

    // A single table, image, or paragraph can be taller than the body. Do not
    // split its editable DOM; account for every sheet it visually reaches.
    if (block.atomicTable && block.height > bodyHeight + tolerance && next) {
      // An overfull tabular occupies one sheet. Its overflow stays editable in
      // the table viewport; the following block starts on the following sheet.
      pageIndex++;
      pageStartIndex=index+1;
      shrink=0;
      translation=pageIndex*pitch+marginTop-next.top;
      continue;
    }
    if (block.atomicTable) continue;
    while (bottom-reduction > pageIndex * pitch + pageHeight - marginBottom + tolerance +
        (elastic?(block.hang??0):0)){
      pageIndex++;
      pageStartIndex=index+1;
      shrink=0;
    }
  }

  // Share the required shrink across the glues that remain on each page.
  // A keep chain moved to the following page uses that page's own budget.
  if(elastic){
    for(let start=0;start<allocation.length;){
      let end=start+1,reduction=allocation[start].reduction;
      while(end<allocation.length&&allocation[end].page===allocation[start].page){
        reduction=Math.max(reduction,allocation[end].reduction);
        end++;
      }
      const available=allocation[end-1].shrink;
      if(available&&reduction)for(let index=start;index<end;index++)
        translations[index]-=Math.min(1,reduction/available)*allocation[index].shrink;
      start=end;
    }
  }

  let lastFootnotePage = pageIndex;
  for (const page of footnoteHeights.keys()) lastFootnotePage = Math.max(lastFootnotePage, page);
  return { breaks, translations, pageCount: Math.max(1, lastFootnotePage + 1) };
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
  separateLastFooter = false,
  xtab = null,
}) {
  if (!rows.length) return { breaks:[], extra:0, pageCount:1 };
  if(xtab)return planXtabularRows(rows,{top,pageHeight,pageGap,marginTop,marginBottom,sections,xtab});
  const pitch = pageHeight + pageGap;
  const bodyHeight = pageHeight - marginTop - marginBottom;
  const tolerance = .5;
  const breaks = [];
  let extra = 0;
  let pageIndex = Math.max(0, Math.floor(top / pitch));
  let bodyBottom = pageIndex * pitch + pageHeight - marginBottom;

  const copies=[],ruleCopies=[];
  const firstHead=sections?.firsthead ?? sections?.head;
  const regularFoot=sections?.foot,finalFoot=sections?.lastfoot ?? regularFoot;
  let endReserve,lastFootOnNewPage=false,lastFootDrawing;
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
    const foot=!separateLastFooter&&index===rows.length-1?finalFoot:regularFoot;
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
      const bodyEnd=rowBottom+lastRowDepth;
      let footTop=bodyEnd;
      // LT@output can ship the continuation footer and open a final page
      // containing only the repeated head and the larger last footer.
      const finalHeight=(finalFoot.endsWithRule?bodyEnd:rowBottom)+finalFoot.height;
      if(separateLastFooter&&finalFoot.height>(regularFoot?.height??0)&&finalHeight>bodyBottom+tolerance&&
         rowBottom+(regularFoot?.height??0)<=bodyBottom+tolerance){
        copy(regularFoot,bodyEnd);
        pageIndex++;
        const headTop=pageIndex*pitch+marginTop+pageInset;
        copy(sections?.head,headTop);
        footTop=headTop+(sections?.head?.height??0);
        lastFootOnNewPage=true;
      }
      copy(finalFoot,footTop);
      endReserve=footTop-bodyEnd+finalFoot.height;
      if(lastFootOnNewPage&&finalFoot.dashBox){
        // On a head/foot-only page arydshln's initial \vsplit consumes both
        // boxes. The drawing then starts at zero, so each vertical-rule
        // alignment row has depth through its last rule endpoint.
        const head=sections?.head?.dashBox,foot=finalFoot.dashBox;
        const depth={};
        for(const side of ['left','right']){
          depth[side]=foot.depth[side]?(head?.height??0)+foot.depth[side]:head?.depth[side]??0;
        }
        lastFootDrawing={top:footTop+finalFoot.height,depth,rows:[...(head?.rows??[]),...(foot.rows??[])]};
        endReserve+=depth.left+depth.right;
      }
      extra+=endReserve;
    }
    // TeX ships a single overfull longtable row with its page. The next row
    // considers that page full even when the row reaches into the margin.
    if(!allowOversizePage)while (rowBottom > pageIndex * pitch + pageHeight - marginBottom + tolerance) pageIndex++;
  }
  return { breaks, extra, ...(sections?{copies}:{}), ...(ruleCopies.length?{ruleCopies}:{}),
    ...(endReserve!==undefined?{endReserve}:{}),
    ...(lastFootOnNewPage&&{lastFootOnNewPage}),...(lastFootDrawing&&{lastFootDrawing}),
    pageCount: Math.max(1, pageIndex + 1) };
}

function planXtabularRows(rows,{top,pageHeight,pageGap,marginTop,marginBottom,sections,xtab}){
  const pitch=pageHeight+pageGap,initial=Math.max(0,Math.floor(top/pitch));
  const bodyHeight=pageHeight-marginTop-marginBottom;
  const head=sections?.head,foot=sections?.foot,final=sections?.lastfoot;
  const first=sections?.firsthead??(xtab.hasFirstHead?null:head);
  const last=xtab.hasLastHead?sections?.lasthead:head;
  const height=section=>section?.height??0;
  const estimatedLine=(xtab.baseline+96/72.27)*1.1;
  const estimate=row=>Math.max(estimatedLine,1.1*row.height+96/72.27);
  const estimates=rows.map(estimate);
  let initialBudget=initial*pitch+pageHeight-marginBottom-top;
  const firstFoot=height(foot)+estimatedLine;
  const firstHead=first?.rowHeights?.reduce((sum,height)=>sum+height,0)??0;
  const captionReserve=first?.captionReserve??0;
  const minimum=firstHead+firstFoot+estimatedLine+(captionReserve||(xtab.caption==='bottom'?10:20)*96/72.27);
  const noteLine=xtab.noteBaseline||9.5*96/72.27;
  const noteDepth=.3*noteLine,noteFirst=6.65*96/72.27;
  const noteHeight=count=>count?noteFirst+noteDepth+(count-1)*noteLine:0;
  const move=initialBudget<minimum&&initialBudget<bodyHeight-.1;
  const start=move?initial+1:initial;
  if(move)initialBudget=bodyHeight;
  const measure=expected=>{
    const pages=[];
    const firstHeadEstimates=xtab.hasFirstHead?sections.firsthead?.rowHeights?.reduce((sum,rowHeight)=>
      sum+estimate({height:rowHeight}),0)??0:0;
    let firstRow=0,n=0,notes=0,left=initialBudget-firstHead-firstFoot-firstHeadEstimates-captionReserve;
    for(const [index,estimate] of estimates.entries()){
      left-=estimate;
      notes+=rows[index].notes?.length??0;
      const onLast=n===expected;
      const footReserve=notes?noteHeight(notes)-noteDepth+3*96/72.27:0;
      if(index===rows.length-1||!onLast&&left<firstFoot+estimate+footReserve){
        pages.push([firstRow,index+1]);
        firstRow=index+1;
        n++;
        notes=0;
        const finalPage=n===expected;
        left=bodyHeight-height(finalPage?last:head)-height(finalPage?final:foot);
      }
    }
    return pages;
  };
  let expected=Infinity,positions=measure(expected);
  for(let attempt=0;attempt<rows.length&&positions.length-1!==expected;attempt++){
    const target=positions.length-1;
    const measured=measure(target);
    const [startOfLast]=measured.at(-1);
    const tail=estimates.slice(startOfLast).reduce((sum,estimate)=>sum+estimate,0);
    const available=target===0?initialBudget-height(first)-height(final):bodyHeight-height(last)-height(final);
    positions=tail<=available||measured.length>positions.length?measured:measure(target+1);
    expected=target;
  }
  const breaks=[],copies=[],footnotes=[];
  let extra=0,endReserve=0;
  const copy=(section,at)=>{if(section?.height)copies.push({section:section.kind,top:at});};
  for(const [index,[firstRow,end]] of positions.entries()){
    const page=start+index,finish=index===positions.length-1;
    const preceding=index===0?first:finish?last:head;
    const following=finish?final:foot;
    const row=rows[firstRow],lastRow=rows[end-1];
    const origin=index===0&&!move?top:page*pitch+marginTop;
    copy(preceding,origin);
    const padding=Math.max(0,origin+height(preceding)-(top+row.top+extra));
    if(padding>.01){
      breaks.push({row:firstRow,padding,...((index||move)&&{headerTop:origin})});
      extra+=padding;
    }
    const bottom=top+lastRow.top+lastRow.height+extra;
    copy(following,bottom);
    const notes=rows.slice(firstRow,end).flatMap(row=>row.notes??[]);
    if(notes.length)footnotes.push({top:bottom+height(following),notes});
    if(finish){
      endReserve=height(following)+(notes.length?9*96/72.27+noteHeight(notes.length):0);
      extra+=endReserve;
    }
  }
  return {breaks,copies,footnotes,extra,endReserve,pageCount:start+positions.length};
}
