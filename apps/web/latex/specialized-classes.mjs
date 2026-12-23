// Document-class profiles measured on XeLaTeX (TeX Live 2026) for the block 3B
// classes: each entry records the size metrics and the class page registers
// that the class sets itself. Options outside an allow-list keep the display
// fallback so an unverified class option never poses as a class layout.
import { EXAM_CLASS, examClassProfile, examOptionSupported } from './exam-class.mjs';

const IN = 72.27;
const CM = IN / 2.54;
const round5 = value => Math.round(value * 1e5) / 1e5;
const PAPERS = {
  letter: { width: 8.5 * IN, height: 11 * IN },
  legal: { width: 8.5 * IN, height: 14 * IN },
  a4: { width: 210 * IN / 25.4, height: 297 * IN / 25.4 },
  a5: { width: 148 * IN / 25.4, height: 210 * IN / 25.4 },
};
const paperLabel = (options, fallback = 'letter') => {
  const option = options.findLast(value => /^(?:a4|a5|letter|legal)paper$/.test(value));
  return option ? option.replace('paper', '') : fallback;
};
const paperDimensions = (paper, orientation) => {
  const papers = PAPERS[paper];
  if (!papers) return null;
  return orientation === 'landscape'
    ? { paperWidth: papers.height, paperHeight: papers.width }
    : { paperWidth: papers.width, paperHeight: papers.height };
};
const sizeFrom = (options, allowed, fallback) => {
  const values = options
    .map(option => /^(\d+)pt$/i.exec(option))
    .filter(Boolean)
    .map(match => Number(match[1]));
  if (values.some(value => !allowed.includes(value))) return null;
  return values.length ? values.at(-1) : fallback;
};
const metricsOf = (normal, baseline, indent) => ({ normal, baseline, indent });
const layoutOf = ({ paper, orientation, paperWidth, paperHeight, textWidth, textHeight,
  columnWidth, columnSep = 10, leftMargin, rightMargin, topMargin, footSkip,
  twocolumn = false, twoside = false }) => ({
  paper, orientation: orientation ?? (paperWidth > paperHeight ? 'landscape' : 'portrait'),
  twocolumn, twoside, authoritative: true,
  paperWidth: round5(paperWidth), paperHeight: round5(paperHeight),
  textWidth: round5(textWidth), textHeight: round5(textHeight),
  columnWidth: round5(columnWidth ?? (twocolumn ? (textWidth - columnSep) / 2 : textWidth)),
  columnSep: round5(columnSep),
  leftMargin: round5(leftMargin), rightMargin: round5(rightMargin),
  topMargin: round5(topMargin), footSkip: round5(footSkip),
});
const entry = (size, metrics, pageLayout, geometry) => ({ size, metrics, pageLayout, geometry });

// article-like \@settopoint formula shared by classes that keep the standard
// text-block construction (elsarticle preprint/review, moderncv).
function standardPage({ paper, orientation = 'portrait', cap, topSkip, baseline,
  headHeight = 12, headSep = 25, footSkip = 30, twocolumn = false, twoside = false }) {
  const { paperWidth, paperHeight } = paperDimensions(paper, orientation);
  const textWidth = Math.trunc(Math.min(paperWidth - 2 * IN, cap * (twocolumn ? 2 : 1)) + 1e-9);
  const lines = Math.floor((paperHeight - 3.5 * IN) / baseline + 1e-9);
  const textHeight = lines * baseline + topSkip;
  const columnSep = 10;
  const columnWidth = twocolumn ? (textWidth - columnSep) / 2 : textWidth;
  const oddsidemargin = Math.trunc((paperWidth - textWidth) * (twoside ? .4 : .5) - IN);
  const evensidemargin = Math.trunc(paperWidth - 2 * IN - textWidth - oddsidemargin);
  const topmargin = Math.trunc((paperHeight - 2 * IN - headHeight - headSep - textHeight - footSkip) / 2);
  return {
    layout: layoutOf({ paper, orientation, paperWidth, paperHeight, textWidth, textHeight,
      columnWidth, columnSep, leftMargin: IN + oddsidemargin, rightMargin: IN + evensidemargin,
      topMargin: IN + topmargin + headHeight + headSep, footSkip, twocolumn, twoside }),
    geometry: { headHeight, headSep, footSkip, topSkip, columnSep },
  };
}

const BEAMER_SIZES = [8, 9, 10, 11, 12, 14, 17, 20];
const BEAMER_METRICS = {
  8: [8, 9.5], 9: [9, 10.95], 10: [10, 12], 11: [10.95, 13.6],
  12: [12, 14.5], 14: [14.4, 17], 17: [17.28, 22], 20: [20.74, 25],
};
const BEAMER_DIMENSIONS = {
  2013: [14, 9.1], 1610: [16, 10], 169: [16, 9], 149: [14, 9],
  54: [12.5, 10], 43: [12.8, 9.6], 32: [13.5, 9], 141: [14.85, 10.5],
};
const BEAMER_BARE = new Set([
  '8pt', '9pt', '10pt', '11pt', '12pt', '14pt', '17pt', '20pt',
  'CJK', 'bars', 'blackandwhite', 'blue', 'brown', 'cjk', 'cmyk', 'cmy', 'color',
  'compressnotes', 'compress', 'c', 'dark', 'demo', 'draft', 'dvipsone', 'dvips', 'dviwindo',
  'envcountsect', 'fleqn', 'footheight', 'footline', 'framefootnotes', 'gray', 'handout',
  'headheight', 'height', 'hideallsubsections', 'hideothersubsections', 'hooks', 'hsb',
  'hyperref', 'ignorenonframetext', 'inrow', 'left', 'leqno', 'mathsans', 'mathserif',
  'named', 'nativepdf', 'noamssymb', 'noamsthm', 'notesonly', 'notes', 'notheorems',
  'onlylarge', 'onlymath', 'onlysmall', 'onlytextwidth', 'pdfmark', 'pdftex', 'pgf',
  'professionalfont', 'ps2pdf', 'red', 'rgb', 'right', 'sans', 'secheader', 'serif',
  'shadow', 'slidescentered', 'slidestop', 'stillsansseriflarge', 'stillsansserifmath',
  'stillsansserifsmall', 'stillsansseriftext', 'subsection', 'tab', 'trans', 't', 'ucs',
  'usepdftitle', 'utf8x', 'utf8', 'vtex', 'width', 'xcolor',
]);
const BEAMER_ASPECT = /^aspectratio\s*=\s*(.+)$/i;
function beamerProfile(options) {
  const size = sizeFrom(options, BEAMER_SIZES, 11);
  if (size === null) return null;
  let centimeters = BEAMER_DIMENSIONS[43];
  const aspect = options.findLast(option => BEAMER_ASPECT.test(option));
  if (aspect) {
    const value = BEAMER_ASPECT.exec(aspect)[1].trim();
    if (BEAMER_DIMENSIONS[value]) centimeters = BEAMER_DIMENSIONS[value];
    else if (/^\d{3,4}$/.test(value)) {
      const number = Number(value);
      const numerator = Math.floor(number / (number < 1000 ? 10 : 100));
      const denominator = number % (number < 1000 ? 10 : 100);
      if (!numerator || !denominator) return null;
      centimeters = [9.6 * numerator / denominator, 9.6];
    } else return null;
  }
  const [normal, baseline] = BEAMER_METRICS[size];
  const paperWidth = centimeters[0] * CM;
  const paperHeight = centimeters[1] * CM;
  const textWidth = paperWidth - 2 * CM;
  const textHeight = paperHeight - CM;
  const layout = layoutOf({
    paper: 'letter', paperWidth, paperHeight, textWidth, textHeight,
    columnWidth: textWidth, leftMargin: CM, rightMargin: CM,
    topMargin: CM / 2, footSkip: CM / 2,
  });
  return entry(size, metricsOf(normal, baseline, 0), layout,
    { headHeight: CM / 2, headSep: 0, footSkip: CM / 2, topSkip: size, columnSep: 10 });
}

const IEEE_OPTIONS = new Set([
  '9pt', '10pt', '11pt', '12pt', 'letterpaper', 'a4paper', 'technote',
  'leqno', 'fleqn', 'draft', 'final', 'captionsoff', 'compsoc', 'comsoc',
  'conference', 'journal', 'peerreview', 'peerreviewca', 'romanappendices',
  'draftcls', 'draftclsnofoot', 'nofonttune',
]);
const IEEE_METRICS = {
  9: { baseline: 11.0476, headSep: 21.67958, topmargin: -52.90381 },
  10: { baseline: 12, headSep: 21.404, topmargin: -52.90399 },
  11: { baseline: 13.3846, headSep: 20.36963, topmargin: -52.56575 },
  12: { baseline: 13.92, headSep: 20.51202, topmargin: -52.56596 },
};
const IEEE_FOOTSKIP = {
  technote: { 9: 50.5764, 10: 50.81691 },
  normal: { 10: 25.77849, 11: 26.46002, 12: 26.49103 },
};
function ieeeTranProfile(options) {
  const size = sizeFrom(options, [9, 10, 11, 12], 10);
  if (size === null) return null;
  const technote = options.includes('technote');
  if (size === 9 && !technote) return null;
  if (technote && size !== 9 && size !== 10) return null;
  const paper = paperLabel(options);
  const { paperWidth, paperHeight } = paperDimensions(paper, 'portrait');
  const values = IEEE_METRICS[size];
  const footSkip = (technote ? IEEE_FOOTSKIP.technote : IEEE_FOOTSKIP.normal)[size];
  const oddsidemargin = (paperWidth - 516) / 2 - IN;
  const layout = layoutOf({
    paper, paperWidth, paperHeight, textWidth: 516, textHeight: 696,
    columnWidth: 252, columnSep: 12,
    leftMargin: IN + oddsidemargin, rightMargin: IN + oddsidemargin,
    topMargin: IN + values.topmargin + 12 + values.headSep,
    footSkip, twocolumn: true,
  });
  return entry(size, metricsOf(size, values.baseline, size), layout,
    { headHeight: 12, headSep: values.headSep, footSkip, topSkip: values.baseline, columnSep: 12 });
}

const ELS_OPTIONS = new Set([
  '10pt', '11pt', '12pt', 'letterpaper', 'a4paper', '1p', '3p', '5p',
  'preprint', 'authoryear', 'numbers', 'number', 'affiliation', 'centertitle',
  'doubleblind', 'endfloat', 'endfloats', 'final', 'lefttitle', 'longtitle',
  'nonatbib', 'nopreprintline', 'numafflabel', 'reversenotenum', 'review',
  'times', 'draft', 'fleqn', 'leqno', 'openbib',
]);
const ELS_CAP = { 10: 345, 11: 360, 12: 390 };
const ELS_METRICS = {
  10: { normal: 10, baseline: 12, indent: 15 },
  11: { normal: 10.95, baseline: 13.6, indent: 17 },
  12: { normal: 12, baseline: 14.5, indent: 17.62474 },
};
const ELS_PAGE = {
  '1p': { textWidth: 384, textHeight: 562, columnSep: 10, footSkip: 12 },
  '3p': { textWidth: 468, textHeight: 622, columnSep: 24, footSkip: 18 },
  '5p': { textWidth: 522, textHeight: 682, columnSep: 18, footSkip: 18 },
};
function elsarticleProfile(options) {
  const size = sizeFrom(options, [10, 11, 12], 10);
  if (size === null) return null;
  const jtype = options.findLast(option => ['1p', '3p', '5p'].includes(option)) ?? null;
  if (jtype) {
    if (size !== 10 || options.includes('letterpaper') || options.includes('review')) return null;
    const paper = options.includes('a4paper') ? 'a4' : 'letter';
    const { paperWidth, paperHeight } = paperDimensions('a4', 'portrait');
    const page = ELS_PAGE[jtype];
    const twocolumn = jtype === '5p';
    const layout = layoutOf({
      paper, paperWidth, paperHeight, textWidth: page.textWidth, textHeight: page.textHeight,
      columnWidth: twocolumn ? (page.textWidth - page.columnSep) / 2 : page.textWidth,
      columnSep: page.columnSep,
      leftMargin: (paperWidth - page.textWidth) / 2,
      rightMargin: (paperWidth - page.textWidth) / 2,
      topMargin: (paperHeight - page.textHeight) / 2,
      footSkip: page.footSkip, twocolumn,
    });
    return entry(size, metricsOf(size, 12, 15), layout,
      { headHeight: 50, headSep: 12, footSkip: page.footSkip, topSkip: 10, columnSep: page.columnSep });
  }
  const review = options.includes('review');
  if (review && size !== 10) return null;
  const metrics = ELS_METRICS[size];
  const baseline = review ? 18 : metrics.baseline;
  const paper = paperLabel(options);
  const { layout, geometry } = standardPage({
    paper, cap: ELS_CAP[size], topSkip: size, baseline, footSkip: 30,
  });
  return entry(size, metricsOf(metrics.normal, baseline, metrics.indent), layout, geometry);
}

const EUROPASS_LANGUAGES = new Set([
  'english', 'bulgarian', 'catalan', 'czech', 'danish', 'dutch', 'estonian',
  'finnish', 'french', 'galician', 'german', 'greek', 'hungarian', 'icelandic',
  'italian', 'latvian', 'lithuanian', 'maltese', 'norsk', 'polish', 'portuges',
  'portuguese', 'romanian', 'serbian', 'slovak', 'slovenian', 'spanish',
  'swedish', 'turkish',
]);
const EUROPASS_OPTIONS = new Set([
  ...EUROPASS_LANGUAGES, 'black', 'debug', 'nodocument', 'nologo', 'notitle',
  'nototpages', 'a4paper', 'letterpaper', '10pt', '11pt', '12pt',
]);
function europassProfile(options) {
  const size = sizeFrom(options, [10, 11, 12], 10);
  if (size === null) return null;
  const paper = paperLabel(options);
  if (paper !== 'a4' && paper !== 'letter') return null;
  const { paperWidth, paperHeight } = paperDimensions(paper, 'portrait');
  const nodocument = options.includes('nodocument');
  if (nodocument) {
    if (!options.includes('a4paper') || !options.includes('12pt')) return null;
    const textWidth = 418.25368, textHeight = 591.5302;
    const layout = layoutOf({
      paper, paperWidth, paperHeight, textWidth, textHeight,
      leftMargin: (paperWidth - textWidth) / 2,
      rightMargin: (paperWidth - textWidth) / 2,
      topMargin: (paperHeight - textHeight) * 0.4,
      footSkip: 30,
    });
    return entry(12, metricsOf(12, 14.5, 18), layout,
      { headHeight: 12, headSep: 25, footSkip: 30, topSkip: 12, columnSep: 10 });
  }
  if (size !== 10) return null;
  const textWidth = 526.37598, textHeight = 682.86613;
  const layout = layoutOf({
    paper, paperWidth, paperHeight, textWidth, textHeight,
    leftMargin: (paperWidth - textWidth) / 2,
    rightMargin: (paperWidth - textWidth) / 2,
    topMargin: (paperHeight - textHeight) * 4 / 7 + 1.5,
    footSkip: 30,
  });
  return entry(10, metricsOf(10, 12, 15), layout,
    { headHeight: 13.5, headSep: 25, footSkip: 30, topSkip: 10, columnSep: 10 });
}

const MODERNCV_OPTIONS = new Set([
  '10pt', '11pt', '12pt', 'a4paper', 'a5paper', 'letterpaper', 'legalpaper',
  'landscape', 'roman', 'sans', 'draft', 'final',
]);
const MODERNCV_METRICS = {
  10: { normal: 10, baseline: 12 },
  11: { normal: 10.95, baseline: 13.6 },
  12: { normal: 12, baseline: 14.5 },
};
function moderncvProfile(options) {
  const size = sizeFrom(options, [10, 11, 12], 10);
  if (size === null) return null;
  const paper = paperLabel(options);
  const { layout, geometry } = standardPage({
    paper, orientation: options.includes('landscape') ? 'landscape' : 'portrait',
    cap: ELS_CAP[size], topSkip: size, baseline: MODERNCV_METRICS[size].baseline,
  });
  return entry(size, metricsOf(MODERNCV_METRICS[size].normal, MODERNCV_METRICS[size].baseline, 0),
    layout, geometry);
}

const REVTEX_OPTIONS = new Set([
  '10pt', 'letterpaper', 'aps', 'prb', 'reprint', 'preprint', 'eqsecnum',
  'amsfonts', 'noamsfonts', 'amsmath', 'noamsmath', 'amssymb', 'noamssymb',
  'author-year', 'numerical', 'fleqn', 'leqno', 'draft', 'final', 'galley',
  'manuscript', 'preprintnumbers', 'nopreprintnumbers', 'showkeys', 'noshowkeys',
  'showpacs', 'noshowpacs', 'eprint', 'noeprint', 'footinbib', 'nofootinbib',
  'bibnotes', 'nobibnotes', 'longbibliography', 'nolongbibliography',
  'superscriptaddress', 'groupedaddress', 'unsortedaddress', 'runinaddress',
  'altaffilletter', 'altaffilsymbol', 'tightenlines', 'linenumbers', 'checkin',
  'citeautoscript', 'floatfix', 'nofloatfix', 'floats', 'flushbottom',
  'raggedbottom', 'nobalancelastpage', 'balancelastpage', 'nomerge', 'hyperref',
  'hypertext', 'osa', 'opex', 'osameet', 'josa', 'ltxgridinfo', 'outputdebug',
  'lengthcheck',
]);
function revtexProfile(options) {
  const size = sizeFrom(options, [10], 10);
  if (size === null) return null;
  const paper = paperLabel(options);
  if (paper !== 'letter') return null;
  const { paperWidth, paperHeight } = paperDimensions(paper, 'portrait');
  const layout = layoutOf({
    paper, paperWidth, paperHeight, textWidth: 510, textHeight: 672,
    columnWidth: 510, columnSep: 18,
    leftMargin: IN - 18.06749, rightMargin: IN - 18.06749,
    topMargin: IN - 61 + 25 + 16, footSkip: 30,
  });
  return entry(10, metricsOf(10, 11.5, 10), layout,
    { headHeight: 25, headSep: 16, footSkip: 30, topSkip: 10, columnSep: 18 });
}

const LETTER_OPTIONS = new Set([
  '10pt', '11pt', '12pt', 'a4paper', 'a5paper', 'letterpaper', 'legalpaper',
  'landscape', 'draft', 'final', 'leqno', 'fleqn', 'oneside',
]);
const LETTER_METRICS = {
  10: { normal: 10, baseline: 12 },
  11: { normal: 10.95, baseline: 13.6 },
  12: { normal: 12, baseline: 14.5 },
};
function letterClassProfile(options) {
  const size = sizeFrom(options, [10, 11, 12], 10);
  if (size === null) return null;
  const paper = paperLabel(options);
  const orientation = options.includes('landscape') ? 'landscape' : 'portrait';
  const dims = paperDimensions(paper, orientation);
  if (!dims) return null;
  const { paperWidth, paperHeight } = dims;
  const { normal, baseline } = LETTER_METRICS[size];
  const cap = ELS_CAP[size];
  const textWidth = Math.trunc(Math.min(paperWidth - 2 * IN, cap) + 1e-9);
  const lines = Math.floor((paperHeight - 3.5 * IN) / baseline + 1e-9);
  const textHeight = lines * baseline + size;
  const oddsidemargin = (paperWidth - 2 * IN - textWidth) * .5;
  const layout = layoutOf({
    paper, orientation, paperWidth, paperHeight, textWidth, textHeight,
    columnWidth: textWidth, leftMargin: IN + oddsidemargin, rightMargin: IN + oddsidemargin,
    topMargin: IN + 27 + 12 + 45, footSkip: 25,
  });
  return entry(size, metricsOf(normal, baseline, 0), layout,
    { headHeight: 12, headSep: 45, footSkip: 25, topSkip: size, columnSep: 10 });
}

const LLNCS_OPTIONS = new Set([
  'citeauthoryear', 'envcountreset', 'envcountsame', 'envcountsect',
  'openbib', 'oribibl', 'orivec', 'runningheads',
]);
function llncsProfile(options) {
  const size = sizeFrom(options, [10], 10);
  if (size === null) return null;
  const { paperWidth, paperHeight } = paperDimensions('letter', 'portrait');
  const layout = layoutOf({
    paper: 'letter', paperWidth, paperHeight, textWidth: 347.12354, textHeight: 549.13828,
    leftMargin: IN + 63, rightMargin: IN + 63, topMargin: IN + 16 + 12 + 16,
    footSkip: 30, twoside: true,
  });
  return entry(10, metricsOf(10, 12, 15), layout,
    { headHeight: 12, headSep: 16, footSkip: 30, topSkip: 10, columnSep: 10 });
}

const AASTEX_OPTIONS = new Set([
  'linenumbers', 'trackchanges', 'final', 'draft', 'amsmath', 'amssymb',
  'amsfonts', 'hyperref', 'hypertext', 'author-year', 'numerical', 'bibnotes',
  'nobibnotes', 'eprint', 'noeprint', 'footinbib', 'nofootinbib', 'longbib',
  'showkeys', 'noshowkeys', 'showpacs', 'noshowpacs', 'superscriptaddress',
  'groupedaddress', 'unsortedaddress', 'runinaddress', 'altaffilletter',
  'altaffilsymbol', 'floatfix', 'nofloatfix', 'floats', 'endfloats',
  'endfloats*', 'raggedbottom', 'flushbottom', 'eqsecnum', 'citeautoscript',
  'ltxgridinfo', 'outputdebug', 'lengthcheck', 'nopreprintnumbers',
  'preprintnumbers', 'anonymous',
]);
function aastexProfile(options) {
  const size = sizeFrom(options, [10], 10);
  if (size === null) return null;
  if (options.includes('11pt') || options.includes('12pt')) return null;
  const { paperWidth, paperHeight } = paperDimensions('letter', 'portrait');
  const layout = layoutOf({
    paper: 'letter', paperWidth, paperHeight, textWidth: 513.11743, textHeight: 657.3189,
    columnSep: 28.58437, leftMargin: IN, rightMargin: IN,
    topMargin: IN + 10.84006 + 36.135, footSkip: 30, twoside: true,
  });
  return entry(10, metricsOf(10, 12.5, 9.03374), layout,
    { headHeight: 10.84006, headSep: 36.135, footSkip: 30, topSkip: 12.5, columnSep: 28.58437 });
}

const APE_OPTIONS = new Set(['endnotes', 'floatmarkers', 'leavefloats']);
function apa6eProfile(options) {
  const size = sizeFrom(options, [12], 12);
  if (size === null) return null;
  const { paperWidth, paperHeight } = paperDimensions('letter', 'portrait');
  const layout = layoutOf({
    paper: 'letter', paperWidth, paperHeight, textWidth: 469.75502, textHeight: 650.43001,
    leftMargin: IN, rightMargin: IN, topMargin: IN - 40 + 15.2 + 25, footSkip: 30,
  });
  return entry(12, metricsOf(12, 23.99748, 36.135), layout,
    { headHeight: 15.2, headSep: 25, footSkip: 30, topSkip: 12, columnSep: 10 });
}

const POWERDOT_OPTIONS = new Set([
  'size=10pt', 'style=fyma', 'display=slidesnotes', 'letterpaper', 'landscape',
  'english', 'nopsheader', 'mode=present', 'clock', 'hlsections', 'hlentries',
  'fleqn', 'leqno',
]);
function powerdotProfile(options) {
  const tokens = options.map(option => option.trim().toLowerCase());
  const required = ['size=10pt', 'letterpaper', 'landscape', 'display=slidesnotes'];
  if (!required.every(token => tokens.includes(token))) return null;
  const paperWidth = 1589.9353, paperHeight = 1192.44385;
  const textWidth = 794.96999, textHeight = 298.11375;
  const layout = layoutOf({
    paper: 'letter', orientation: 'landscape', paperWidth, paperHeight,
    textWidth, textHeight, leftMargin: IN - 72.26999, rightMargin: IN - 72.26999,
    topMargin: IN + 188.84375 + 12 + 25, footSkip: 30,
  });
  return entry(10, metricsOf(10, 12, 0), layout,
    { headHeight: 12, headSep: 25, footSkip: 30, topSkip: 10, columnSep: 10 });
}

const PROTOCOL_OPTIONS = new Set(['a4paper', 'twoside']);
function protocolProfile(options) {
  if (!options.includes('a4paper') || !options.includes('twoside')) return null;
  const { paperWidth, paperHeight } = paperDimensions('a4', 'portrait');
  const layout = layoutOf({
    paper: 'a4', paperWidth, paperHeight, textWidth: 418.25555, textHeight: 595.80026,
    leftMargin: IN - 12.5192, rightMargin: IN + 47.2316,
    topMargin: IN - 25.16531 + 17 + 20.40001, footSkip: 47.6, twoside: true,
  });
  return entry(10.95, metricsOf(10.95, 13.6, 0), layout,
    { headHeight: 17, headSep: 20.40001, footSkip: 47.6, topSkip: 11, columnSep: 10 });
}

const SEMINAR_OPTIONS = new Set([
  'article', 'fancybox', 'landscape', 'rules', 'slidesonly', 'semcolor',
  'semrot', 'semlayer', 'noxcomment', 'semhelv', 'semlcmss',
]);
const SEMINAR_ARTICLE = new Set(['article', 'fancybox', 'noxcomment', 'semhelv', 'semlcmss']);
function seminarProfile(options) {
  const { paperWidth, paperHeight } = paperDimensions('letter', 'portrait');
  if (options.includes('article')) {
    if (!options.every(option => SEMINAR_ARTICLE.has(option))) return null;
    const layout = layoutOf({
      paper: 'letter', paperWidth, paperHeight, textWidth: 397.48499, textHeight: 633.565,
      leftMargin: IN + 36.13501, rightMargin: IN + 36.13501,
      topMargin: IN - 20 + 15 + 25, footSkip: 33,
    });
    return entry(10, metricsOf(10, 12, 15), layout,
      { headHeight: 15, headSep: 25, footSkip: 33, topSkip: 10, columnSep: 10 });
  }
  if (!options.includes('landscape') && !options.includes('slidesonly')) return null;
  const layout = layoutOf({
    paper: 'letter', paperWidth, paperHeight, textWidth: 313.603, textHeight: 226.49106,
    leftMargin: IN, rightMargin: IN,
    topMargin: IN - 34.84477 + 17.42238 + 17.42238, footSkip: 26.13358,
  });
  return entry(10, metricsOf(10, 12, 15), layout,
    { headHeight: 17.42238, headSep: 17.42238, footSkip: 26.13358, topSkip: 4.82147, columnSep: 10 });
}

const SPECIALIZED = {
  [EXAM_CLASS]: { allowed: examOptionSupported, profile: options => examClassProfile(EXAM_CLASS, options) },
  beamer: { allowed: option => BEAMER_BARE.has(option) || /^(?:aspectratio|hyperref|xcolor|usepdftitle)\s*=/i.test(option), profile: beamerProfile },
  ieeetran: { allowed: option => IEEE_OPTIONS.has(option), profile: ieeeTranProfile },
  elsarticle: { allowed: option => ELS_OPTIONS.has(option), profile: elsarticleProfile },
  europasscv: { allowed: option => EUROPASS_OPTIONS.has(option), profile: europassProfile },
  moderncv: { allowed: option => MODERNCV_OPTIONS.has(option), profile: moderncvProfile },
  'revtex4-1': { allowed: option => REVTEX_OPTIONS.has(option), profile: revtexProfile },
  letter: { allowed: option => LETTER_OPTIONS.has(option), profile: letterClassProfile },
  llncs: { allowed: option => LLNCS_OPTIONS.has(option), profile: llncsProfile },
  aastex701: { allowed: option => AASTEX_OPTIONS.has(option), profile: aastexProfile },
  apa6e: { allowed: option => APE_OPTIONS.has(option), profile: apa6eProfile },
  powerdot: { allowed: option => POWERDOT_OPTIONS.has(option), profile: powerdotProfile },
  protocol: { allowed: option => PROTOCOL_OPTIONS.has(option), profile: protocolProfile },
  seminar: { allowed: option => SEMINAR_OPTIONS.has(option), profile: seminarProfile },
};
export const SPECIALIZED_CLASSES = new Set(Object.keys(SPECIALIZED));

export function isSpecializedClass(className) {
  return SPECIALIZED_CLASSES.has(String(className ?? '').trim().toLowerCase());
}

export function specializedOptionSupported(className, option) {
  const definition = SPECIALIZED[String(className ?? '').trim().toLowerCase()];
  return Boolean(definition && definition.allowed(String(option ?? '').trim()));
}

export function specializedClassProfile(className, options = []) {
  const name = String(className ?? '').trim().toLowerCase();
  const definition = SPECIALIZED[name];
  if (!definition) return null;
  const list = options.map(option => String(option).trim()).filter(Boolean);
  if (!list.every(option => definition.allowed(option))) return null;
  return definition.profile(list);
}
