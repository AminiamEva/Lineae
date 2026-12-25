// KOMA-Script typearea and memoir page layout, transcribed from the 2026
// sources: typearea.sty (\ta@divfor, \ta@typearea) and memoir.cls:954-1018.
// Every formula keeps TeX integer semantics: \divide truncates, a length
// times a real is trunc(length*round(real*65536)/65536), and \@settopoint
// truncates to whole points. Registers are scaled points; consumers convert.
import { classDeclaration } from './counter-profile.mjs';
import { packageDeclarations, readOptionList } from './packages.mjs';

const SP = 65536;
const IN = 4736286;                    // 72.27pt, TeX's 1in
const MM = 186468;                     // typearea's integer mm multiplier
const COLUMNSEP = 655360;              // 10pt
const decMul = (value, factor) => Math.trunc(value * Math.round(factor * SP) / SP);
const settopoint = value => Math.trunc(value / SP) * SP;
const modiv = (a, b) => Math.max(4, Math.trunc(a / b));

// typearea 2026: \baselineskip and the goodwidth probe of the default Latin
// Modern face at the four font sizes the model covers.
const KOMA_FONTS = {
  9: { bs: 717619, gw: 20933944 },
  10: { bs: 786432, gw: 22638959 },
  11: { bs: 891290, gw: 24789652 },
  12: { bs: 950272, gw: 26589810 },
};
// memoir mem9-mem12.clo: baselineskip, topskip, headheight, headsep, footskip
// and the 1.14*lxvchars probe length.
const MEMOIR_FONTS = {
  9: { bs: 655360, ts: 589824, hh: 720896, hs: 1065693, fs: 1562983, lxv: 18087936 },
  10: { bs: 786432, ts: 655360, hh: 786432, hs: 1184071, fs: 1657729, lxv: 19660800 },
  11: { bs: 891290, ts: 720896, hh: 891290, hs: 1302449, fs: 1799812, lxv: 21233664 },
  12: { bs: 950272, ts: 786432, hh: 950272, hs: 1302449, fs: 1966080, lxv: 22020096 },
};
const MEMOIR_MPS = 458752;             // 7pt memoir \marginparsep default

const UNITS = { pt: [1, 1], mm: [7227, 2540], cm: [7227, 254], in: [7227, 100],
  bp: [7227, 7200], pc: [12, 1], dd: [1238, 1157], cc: [14856, 1157], sp: [1, SP] };
const DIMENSION = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(pt|mm|cm|in|bp|pc|dd|cc|sp)$/;
// Exact TeX dimension scan: trunc(round(|value|*65536)*num/den), sign kept.
function spScan(text) {
  const match = DIMENSION.exec(String(text ?? '').trim());
  if (!match) return null;
  const [num, den] = UNITS[match[2]];
  const sp = Math.trunc(Math.round(Math.abs(Number(match[1])) * SP) * num / den);
  return /^-/.test(match[1]) ? -sp : sp;
}

const ISO_BASE = { a: [841, 1189], b: [1000, 1414], c: [917, 1297], d: [771, 1090] };
// ISO level n: n floor-halves of [height, width] on the mm base, then the
// integer 186468 sp/mm multiplier; portrait normalized.
function isoPaper(name) {
  const [base, digits] = [ISO_BASE[name[0].toLowerCase()], name.slice(1)];
  if (!base || !/^\d{1,2}$/.test(digits)) return null;
  let [width, height] = base;
  for (let index = Number(digits); index > 0; index--) [width, height] = [Math.trunc(height / 2), width];
  return [width * MM, height * MM];
}
const NAMED_PAPERS = {
  letter: () => [spScan('8.5in'), spScan('11in')],
  legal: () => [spScan('8.5in'), spScan('14in')],
  executive: () => [spScan('7.25in'), spScan('10.5in')],
};
// typearea paper= value to portrait-normalized [width, height], or null.
function komaPaperSize(value) {
  const token = value.toLowerCase();
  if (NAMED_PAPERS[token]) return NAMED_PAPERS[token]();
  if (ISO_BASE[token[0]] && /^[a-d]\d{1,2}$/.test(token)) return isoPaper(token);
  const pair = /^([\d.]+(?:mm|cm|in|pt|pc|bp|dd|cc|sp)):([\d.]+(?:mm|cm|in|pt|pc|bp|dd|cc|sp))$/.exec(token);
  if (!pair) return null;
  const width = spScan(pair[1]), height = spScan(pair[2]);
  if (!(width > 0) || !(height > 0)) return null;
  return width <= height ? [width, height] : [height, width];
}

const KOMA_CLASSES = new Set(['scrartcl', 'scrreprt', 'scrbook', 'scrguide', 'scrlttr2']);
// scrlttr2 defaults to 12pt (scrkernel-fonts: \@ptsize{12}); the sectioned
// KOMA classes default to 11pt.
const KOMA_DEFAULT_SIZE = { scrlttr2: 12 };
const KOMA_TWOSIDE = { scrartcl: false, scrreprt: false, scrbook: true, scrguide: true, scrlttr2: false };
// Non-KOMA classes need an explicit literal \usepackage{typearea} record.
const STOCK_CLASSES = { article: false, report: false, book: true, extarticle: false, extbook: true };

function literalTokens(preamble, name) {
  const records = packageDeclarations(preamble).filter(record => record.name === name);
  if (records.some(record => record.opaque)) return null;
  return records.flatMap(record => record.optionsRaw === null ? []
    : readOptionList(record.optionsRaw, record.optionsFrom).map(option => option.semantic));
}

// \ta@divfor: only (almost) A4 keeps the fixed DIV list; every other paper,
// mpinclude and the 9pt font size calculate the type area.
function divfor(state) {
  const within = (value, low, high) => value >= spScan(low) && value <= spScan(high);
  const almostA4 = within(state.paperWidth, '207mm', '213mm') && within(state.paperHeight, '294mm', '300mm');
  if (!almostA4 || state.mpinclude) return 2;
  return { '-1': 1, 0: 8, 1: 10, 2: 12 }[state.fontSize - 10] ?? 1;
}

// \@typearea: the type block, margins and line count for one DIV.
function typeareaLayout(state, div) {
  const { paperWidth, paperHeight, bcor, twoside, semi, mpinclude, hincl, fincl } = state;
  const { headHeight, headSep, footSkip, bs } = state;
  const hblk = Math.trunc((paperWidth - bcor) / div);
  let mpw = mpinclude ? hblk - 841489
    : twoside ? (semi ? hblk : decMul(hblk, 1.5)) : hblk;
  let oddsidemargin, evensidemargin;
  if (twoside && semi) {
    oddsidemargin = -IN + decMul(hblk, 1.5) + bcor;
    evensidemargin = -IN + decMul(hblk, 1.5);
  } else if (twoside) {
    oddsidemargin = -IN + hblk + bcor;
    evensidemargin = -IN + 2 * hblk + (mpinclude ? mpw + 841489 : 0);
  } else {
    oddsidemargin = -IN + decMul(hblk, 1.5) + bcor;
    evensidemargin = oddsidemargin;
  }
  let textWidth = paperWidth - bcor - 3 * hblk;
  if (mpinclude) {
    textWidth -= mpw + 841489;
    if (textWidth < mpw) [textWidth, mpw] = [mpw, textWidth];
  }
  const vblk = Math.trunc(paperHeight / div);
  const topmargin = -IN + vblk - (hincl ? 0 : headHeight + headSep);
  const temp = paperHeight - 3 * vblk - (hincl ? headHeight + headSep : 0) - (fincl ? footSkip : 0);
  let textHeight = state.topSkip;
  while (textHeight < temp) textHeight += bs;
  return { mpw, oddsidemargin, evensidemargin, topmargin, textWidth, textHeight };
}

function ignoresDeprecatedKomaOptions(version) {
  const match = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(String(version ?? ''));
  if (!match) return false;
  const major = Number(match[1]), minor = Number(match[2]), patch = Number(match[3] ?? 0);
  return major > 3 || (major === 3 && minor > 49) || (major === 3 && minor === 49 && patch >= 3);
}

export function typeareaRegisters(preamble = '', options = {}) {
  const declaration = classDeclaration(preamble);
  if (!declaration.present) return null;
  const raw = declaration.rawClassName.toLowerCase();
  const koma = KOMA_CLASSES.has(raw);
  const stock = Object.hasOwn(STOCK_CLASSES, raw) ? raw : null;
  if (!koma && stock === null) return null;
  const packageTokens = literalTokens(preamble, 'typearea');
  // A stock class needs an explicit literal \usepackage{typearea} record; the
  // KOMA classes load typearea themselves.
  if (packageTokens === null) return null;
  if (!koma && !packageDeclarations(preamble).some(record => record.name === 'typearea')) return null;
  const ignoreDeprecated = ignoresDeprecatedKomaOptions(options.komaVersion);
  const style = {
    // The 3.22+ orientation keys re-normalize on every paper key, so only the
    // final flag and the portrait base size matter.
    setPaper(value) {
      const size = komaPaperSize(value);
      if (!size) return this.diagnostics.push(`Unverified typearea paper ${value}`);
      [this.paperWidth, this.paperHeight] = size;
      this.paper = /^[a-d]\d{1,2}$/.test(value.toLowerCase()) ? value.toLowerCase()
        : NAMED_PAPERS[value.toLowerCase()] ? value.toLowerCase() : null;
    },
    setFurniture(slot, kind, value) {
      this[slot] = { kind, value };
    },
    setDiv(value) {
      const lower = value.toLowerCase();
      if (['calc', 'classic', 'default'].includes(lower)) return void (this.div = { default: 0, calc: 2, classic: 3 }[lower]);
      const number = Number(lower);
      if (!Number.isInteger(number) || number < 0) return this.diagnostics.push(`Unverified typearea DIV ${value}`);
      // Numeric 1/2 select the calculated type area, 3 the classic one, 0 the
      // DIV list; 4 and up are literal divisions.
      this.div = number < 4 ? { 0: 0, 1: 2, 2: 2, 3: 3 }[number] : number;
    },
    key(token) {
      const lower = token.toLowerCase();
      let match;
      if ((match = /^(9|10|11|12)pt$/.exec(token))) {
        // 10/11/12pt stay standard options. 9pt is deprecated and ignored
        // unless version=first; komaVersion >= 3.49.3 uses that last level.
        if (!(ignoreDeprecated && match[1] === '9')) this.fontSize = Number(match[1]);
      }
      else if ((match = /^fontsize\s*=\s*(\d+(?:\.\d+)?)\s*pt$/.exec(lower))) {
        if (/^(?:9|10|11|12)$/.test(match[1])) this.fontSize = Number(match[1]);
        else this.diagnostics.push(`Unverified typearea font size ${token}`);
      }
      // A user paper key or legacy paper token also outdates a previous label.
      else if ((match = /^paper\s*=\s*(.+)$/.exec(lower))) {
        if (/^(?:landscape|seascape|portrait)$/.test(match[1])) this.orientation = match[1] === 'portrait' ? 'portrait' : 'landscape';
        else this.setPaper(match[1]);
      }
      else if (/^(?:a4|a5|b5|letter|legal|executive)paper$/.test(lower)) this.setPaper(lower.slice(0, -5));
      else if (/^(?:landscape|seascape|portrait)$/.test(lower)) this.orientation = lower === 'portrait' ? 'portrait' : 'landscape';
      else if (/^oneside$/.test(lower)) this.twoside = false;
      else if (/^twoside$/.test(lower)) this.twoside = true;
      else if (/^twoside\s*=\s*semi$/.test(lower)) Object.assign(this, { twoside: true, semi: true });
      else if (/^onecolumn$/.test(lower)) this.twocolumn = false;
      else if (/^twocolumn$/.test(lower)) this.twocolumn = true;
      else if ((match = /^div\s*=\s*(.+)$/.exec(lower))) this.setDiv(match[1]);
      else if ((match = /^div(calc|classic|\d+)$/.exec(lower))) {
        // KOMA-Script 3.49.3 warns and ignores DIV15/DIVcalc instead of
        // translating them to the key-value form.
        if (!ignoreDeprecated) this.setDiv(match[1]);
      }
      else if ((match = /^bcor\s*=\s*(.+)$/.exec(lower))) {
        const sp = spScan(match[1]);
        if (sp === null) this.diagnostics.push(`Unverified typearea BCOR ${token}`);
        else this.bcor = sp;
      }
      else if ((match = /^bcor(.+)$/.exec(lower)) && spScan(match[1]) !== null) {
        if (!ignoreDeprecated) this.bcor = spScan(match[1]);
      }
      else if ((match = /^headlines\s*=\s*([\d.]+)$/.exec(lower))) this.setFurniture('hh', 'lines', Number(match[1]));
      else if ((match = /^footlines\s*=\s*([\d.]+)$/.exec(lower))) this.setFurniture('fh', 'lines', Number(match[1]));
      else if ((match = /^headheight\s*=\s*(.+)$/.exec(lower))) {
        const sp = spScan(match[1]);
        if (sp === null) this.diagnostics.push(`Unverified typearea headheight ${token}`);
        else this.setFurniture('hh', 'dimen', sp);
      }
      else if ((match = /^footheight\s*=\s*(.+)$/.exec(lower))) {
        const sp = spScan(match[1]);
        if (sp === null) this.diagnostics.push(`Unverified typearea footheight ${token}`);
        else this.setFurniture('fh', 'dimen', sp);
      }
      else if ((match = /^(headinclude|footinclude|mpinclude|areasetadvanced)(?:\s*=\s*(true|false))?$/.exec(lower))) {
        const on = match[2] !== 'false';
        if (match[1] === 'headinclude') this.hincl = on;
        else if (match[1] === 'footinclude') this.fincl = on;
        else if (match[1] === 'mpinclude') this.mpinclude = on;
      }
      // Unknown keys (parskip, headings, pagesize, titlepage, ...) stay outside
      // this local page model and keep their Source spelling.
    },
  };
  Object.assign(style, {
    fontSize: KOMA_DEFAULT_SIZE[raw] ?? (koma ? 11 : 10),
    twoside: koma ? KOMA_TWOSIDE[raw] : STOCK_CLASSES[stock],
    twocolumn: false, semi: false, bcor: 0, div: 0, orientation: 'portrait',
    mpinclude: false, hincl: false, fincl: false,
    hh: null, fh: null,
    paperWidth: 210 * MM, paperHeight: 297 * MM, paper: 'a4',
    diagnostics: [],
  });
  // typearea's own default is paper=A4 regardless of the class paper option,
  // so for the stock classes only the size, side and column options count.
  for (const token of declaration.options) {
    if (koma) style.key(token);
    else if (/^(?:[89]|1[0-2]|14|17|20)pt$/.test(token) || /^(?:one|two)(?:side|column)$/.test(token)) style.key(token);
  }
  for (const token of packageTokens ?? []) style.key(token);
  if (style.diagnostics.length) return { diagnostics: style.diagnostics };

  const font = KOMA_FONTS[style.fontSize];
  style.bs = font.bs;
  style.topSkip = style.fontSize * SP;   // \@ptsize+10pt equals the font size
  const furniture = slot => slot === null ? null : slot.kind === 'lines' ? decMul(style.bs, slot.value) : slot.value;
  style.headHeight = furniture(style.hh) ?? decMul(style.bs, 1.25);
  style.headSep = decMul(style.bs, 1.5);
  style.footSkip = (furniture(style.fh) ?? decMul(style.bs, 1.25)) + decMul(style.bs, 2.25);

  const [baseWidth, baseHeight] = [style.paperWidth, style.paperHeight];
  const landscape = style.orientation === 'landscape';
  style.paperWidth = landscape ? baseHeight : baseWidth;
  style.paperHeight = landscape ? baseWidth : baseHeight;

  // The classic branch runs before the calculated one; a resolved DIV of 1
  // (no classic area on this paper) falls through to the calculated block.
  let div = style.div === 0 ? divfor(style) : style.div;
  if (div === 3) {
    const classicTemp = style.paperWidth - style.bcor
      + (style.hincl ? 0 : style.headHeight + style.headSep) + (style.fincl ? 0 : style.footSkip);
    if (classicTemp > style.paperHeight) div = 1;
    else {
      const divisor = Math.trunc((style.paperHeight - style.paperWidth + style.bcor) / 3);
      div = divisor > 0 ? modiv(style.paperHeight, divisor) : 1;
    }
  }
  let layout;
  if (div < 4) {
    const goodWidth = KOMA_FONTS[style.fontSize].gw * (style.twocolumn ? 2 : 1) + (style.twocolumn ? COLUMNSEP : 0);
    let hblk = Math.trunc((style.paperWidth - goodWidth) / 3);
    if (hblk < 0) hblk = spScan('5mm');
    div = modiv(style.paperWidth, style.mpinclude ? decMul(hblk, .75) : hblk);
    layout = typeareaLayout(style, div);
    if (layout.topmargin < -IN + spScan('5mm')) {
      const retry = Math.trunc((spScan('15mm') + (style.hincl ? 0 : style.headHeight + style.headSep)
        + (style.fincl ? 0 : style.footSkip)) / 3);
      div = modiv(style.paperHeight, retry);
    }
  }
  layout = typeareaLayout(style, div);

  const { paperWidth, paperHeight, textWidth, textHeight } = { ...style, ...layout };
  const left = IN + layout.oddsidemargin;
  return {
    paper: style.paper, orientation: style.orientation, twoside: style.twoside,
    twocolumn: style.twocolumn, div, bcor: style.bcor,
    paperWidth, paperHeight, textWidth, textHeight,
    left, right: paperWidth - left - textWidth,
    top: IN + layout.topmargin + style.headHeight + style.headSep,
    bottom: paperHeight - (IN + layout.topmargin + style.headHeight + style.headSep) - textHeight,
    oddsidemargin: layout.oddsidemargin, evensidemargin: layout.evensidemargin,
    topmargin: layout.topmargin,
    headHeight: style.headHeight, headSep: style.headSep, footSkip: style.footSkip,
    marginparwidth: layout.mpw, marginparsep: 841489, columnSep: COLUMNSEP,
    fontSize: style.fontSize,
    diagnostics: [],
  };
}

// memoir.cls: ExecuteOptions{final,letterpaper,10pt,onecolumn,openright,
// twoside,portrait}, \ProcessOptions* in call order, then the stock swap for
// landscape and \settrimmedsize{\stockheight}{\stockwidth}{*}.
const MEMOIR_PAPERS = {
  a3paper: ['297mm', '420mm'], a4paper: ['210mm', '297mm'], a5paper: ['148mm', '210mm'],
  a6paper: ['105mm', '148mm'], b5paper: ['176mm', '250mm'], letterpaper: ['8.5in', '11in'],
  legalpaper: ['8.5in', '14in'], executivepaper: ['7.25in', '10.5in'],
};
export function memoirRegisters(preamble = '') {
  const declaration = classDeclaration(preamble);
  if (!declaration.present || declaration.rawClassName.toLowerCase() !== 'memoir') return null;
  const state = { fontSize: 10, twoside: true, twocolumn: false, landscape: false, fullpt: false,
    paper: 'letter', paperWidth: spScan('8.5in'), paperHeight: spScan('11in'), diagnostics: [] };
  for (const token of declaration.options) {
    const lower = token.toLowerCase();
    if (/^(?:9|10|11|12)pt$/.test(lower)) state.fontSize = Number(lower.slice(0, -2));
    else if (Object.hasOwn(MEMOIR_PAPERS, lower)) {
      const [width, height] = MEMOIR_PAPERS[lower].map(spScan);
      Object.assign(state, { paper: lower.slice(0, -5), paperWidth: width, paperHeight: height });
    }
    else if (lower === 'landscape') state.landscape = true;
    else if (lower === 'portrait') state.landscape = false;
    else if (lower === 'twoside') state.twoside = true;
    else if (lower === 'oneside') state.twoside = false;
    else if (lower === 'twocolumn') state.twocolumn = true;
    else if (lower === 'onecolumn') state.twocolumn = false;
    else if (lower === 'fullptlayout') state.fullpt = true;
    // A size or paper token outside the modeled set must demote to the display
    // frame instead of keeping a wrong letter/10pt layout.
    else if (/^\d+(?:\.\d+)?pt$/.test(lower)) state.diagnostics.push(`Unverified memoir font size ${token}`);
    else if (/paper$/.test(lower)) state.diagnostics.push(`Unverified memoir paper ${token}`);
    // Other memoir options (article, openright, draft, ...) stay with ctx.
  }
  if (state.diagnostics.length) return { diagnostics: state.diagnostics };
  if (state.landscape) [state.paperWidth, state.paperHeight] = [state.paperHeight, state.paperWidth];

  const font = MEMOIR_FONTS[state.fontSize];
  const trim = state.fullpt ? value => value : settopoint;
  const { paperWidth, paperHeight, twoside, twocolumn } = state;
  // page layout (memoir.cls:957-1018)
  let textWidth = trim(Math.min(paperWidth - 2 * IN, twocolumn ? 2 * decMul(font.lxv, 1.14) : decMul(font.lxv, 1.14)));
  const lines = Math.trunc((paperHeight - 3.5 * IN) / font.bs);
  const textHeight = lines * font.bs + font.ts;
  const oddsidemargin = trim(decMul(paperWidth - textWidth, twoside ? .4 : .5) - IN);
  let marginparwidth = trim(Math.min(2 * IN, decMul(paperWidth - textWidth, twoside ? .6 : .5)
    - MEMOIR_MPS - spScan(twoside ? '0.4in' : '0.8in')));
  if (marginparwidth < 65536) marginparwidth = 65536;
  const evensidemargin = trim(paperWidth - 2 * IN - textWidth - oddsidemargin);
  const upper = paperHeight - 2 * IN - font.hh - font.hs - textHeight - font.fs;
  const topmargin = trim(upper - Math.trunc(upper / 2));
  const left = IN + oddsidemargin;
  const top = IN + topmargin + font.hh + font.hs;
  return {
    paper: state.paper, orientation: state.landscape ? 'landscape' : 'portrait',
    twoside, twocolumn, div: null, bcor: 0,
    paperWidth, paperHeight, textWidth, textHeight,
    left, right: paperWidth - left - textWidth, top, bottom: paperHeight - top - textHeight,
    oddsidemargin, evensidemargin, topmargin,
    headHeight: font.hh, headSep: font.hs, footSkip: font.fs,
    marginparwidth, marginparsep: MEMOIR_MPS, columnSep: COLUMNSEP,
    diagnostics: [],
  };
}

// ntgclass artikel3.cls: \ProcessOptions is unstarred, so the six paper keys,
// landscape and the size/side/column toggles apply in declaration order and
// the last declared present wins (twoside beats oneside, twocolumn beats
// onecolumn). ntg1x.clo derives the block: textwidth min(\paperwidth-2in,
// 361/376/412pt), textheight floor((\paperheight-3.5in)/\baselineskip)*
// \baselineskip+\topskip, and \@settopoint truncates every computed margin.
// headheight/headsep/footskip stay 12/25/30pt at all sizes.
const NTG_PAPERS = [
  ['a4paper', '210mm', '297mm'], ['a5paper', '148mm', '210mm'], ['b5paper', '176mm', '250mm'],
  ['letterpaper', '8.5in', '11in'], ['legalpaper', '8.5in', '14in'], ['executivepaper', '7.25in', '10.5in'],
];
// cap is the onecolumn \textwidth cap of ntg1x.clo; mps is \marginparsep
// (11pt onecolumn, 10pt twocolumn).
const NTG_FONTS = {
  10: { bs: 786432, ts: 655360, cap: 361, mps: 720896 },
  11: { bs: 891290, ts: 720896, cap: 376, mps: 655360 },
  12: { bs: 950272, ts: 786432, cap: 412, mps: 655360 },
};
const NTG_HH = 786432, NTG_HS = 1638400, NTG_FS = 1966080;

export function ntgRegisters(preamble = '') {
  const declaration = classDeclaration(preamble);
  if (!declaration.present || declaration.rawClassName.toLowerCase() !== 'artikel3') return null;
  const has = token => declaration.options.some(option => option.toLowerCase() === token);
  const paper = NTG_PAPERS.filter(([key]) => has(key)).at(-1) ?? NTG_PAPERS[0];
  const landscape = has('landscape');
  const fontSize = [10, 11, 12].filter(value => has(value + 'pt')).at(-1) ?? 10;
  const twoside = has('twoside');
  const twocolumn = has('twocolumn');
  const font = NTG_FONTS[fontSize];
  const [, widthText, heightText] = paper;
  let paperWidth = spScan(widthText), paperHeight = spScan(heightText);
  if (landscape) [paperWidth, paperHeight] = [paperHeight, paperWidth];
  const textWidth = settopoint(Math.min(paperWidth - spScan('2in'), font.cap * SP * (twocolumn ? 2 : 1)));
  const textHeight = Math.trunc((paperHeight - spScan('2in') - spScan('1.5in')) / font.bs) * font.bs + font.ts;
  // \marginparsep is 11pt only at 10pt onecolumn; twocolumn and the larger
  // sizes use 10pt (ntg10.clo:126-130, ntg11.clo/ntg12.clo).
  const marginparsep = twocolumn ? 655360 : font.mps;
  const temp = paperWidth - textWidth;
  const oddsidemargin = settopoint(decMul(temp, twoside ? .4 : .5) - IN);
  const marginparwidth = settopoint(Math.min(spScan('2in'),
    decMul(temp, twoside ? .6 : .5) - marginparsep - spScan('0.4in')));
  const evensidemargin = settopoint(paperWidth - spScan('2in') - textWidth - oddsidemargin);
  const upper = paperHeight - spScan('2in') - NTG_HH - NTG_HS - textHeight - NTG_FS;
  const topmargin = settopoint(upper - Math.trunc(upper / 2));
  const left = IN + oddsidemargin;
  const top = IN + topmargin + NTG_HH + NTG_HS;
  const name = paper[0].slice(0, -5);
  const standard = ['a4', 'a5', 'letter', 'legal'].includes(name);
  return {
    paper: standard ? name : 'custom',
    ...(standard ? {} : { customSize: { width: widthText, height: heightText } }),
    orientation: landscape ? 'landscape' : 'portrait',
    twoside, twocolumn,
    paperWidth, paperHeight, textWidth, textHeight,
    left, right: paperWidth - left - textWidth, top, bottom: paperHeight - top - textHeight,
    oddsidemargin, evensidemargin, topmargin,
    headHeight: NTG_HH, headSep: NTG_HS, footSkip: NTG_FS,
    marginparwidth, marginparsep, columnSep: COLUMNSEP,
    diagnostics: [],
  };
}

// mwcls mwrep.cls: the papers, landscape, wide/withmarginpar/size/side/
// column options are declared in that order and \ProcessOptions is unstarred,
// so a later declaration wins a conflict: twoside beats oneside and
// withoutmarginpar always beats withmarginpar. mw1x.clo builds the block from
// textwidth min(\paperwidth-4cm-\marginpar... , 345/360/390pt [+own second
// column]), \wide taking the residual; textheight floor((\paperheight-4cm-
// \headheight-\headsep-.5\baselineskip)/\baselineskip)*\baselineskip+
// \topskip; headheight=\baselineskip, headsep=\baselineskip+2pt,
// footskip=2\baselineskip, \columnsep=2cc; \topmargin has no settopoint.
const MW_PAPERS = [
  ['a4paper', '210mm', '297mm'], ['a5paper', '148mm', '210mm'], ['a6paper', '105mm', '148mm'],
  ['b4paper', '250mm', '353mm'], ['b5paper', '176mm', '250mm'], ['b6paper', '125mm', '176mm'],
  ['letterpaper', '8.5in', '11in'], ['legalpaper', '8.5in', '14in'], ['executivepaper', '7.25in', '10.5in'],
];
const MW_FONTS = {
  10: { bs: 786432, ts: 655360, cap: 345 },
  11: { bs: 891290, ts: 720896, cap: 360 },
  12: { bs: 950272, ts: 786432, cap: 390 },
};
const MW_LEFT = 7458719;    // 4cm
const MW_MPS = 841489;      // 1cc
const MW_MPW = 3365956;     // 4cc
const MW_CS = 1682978;      // 2cc

export function mwRegisters(preamble = '') {
  const declaration = classDeclaration(preamble);
  if (!declaration.present || declaration.rawClassName.toLowerCase() !== 'mwrep') return null;
  const has = token => declaration.options.some(option => option.toLowerCase() === token);
  const paper = MW_PAPERS.filter(([key]) => has(key)).at(-1) ?? MW_PAPERS[0];
  const landscape = has('landscape');
  const fontSize = [10, 11, 12].filter(value => has(value + 'pt')).at(-1) ?? 10;
  const wide = has('wide');
  const marginpars = has('withmarginpar') && !has('withoutmarginpar');
  const twoside = has('twoside');
  const twocolumn = has('twocolumn');
  const font = MW_FONTS[fontSize];
  const [, widthText, heightText] = paper;
  let paperWidth = spScan(widthText), paperHeight = spScan(heightText);
  if (landscape) [paperWidth, paperHeight] = [paperHeight, paperWidth];
  const marginparsep = marginpars ? MW_MPS : 0;
  const marginparwidth = marginpars ? MW_MPW : 0;
  const temp = paperWidth - MW_LEFT - marginparsep - marginparwidth;
  // twocolumn doubles the cap before adding \columnsep (mw10.clo:86-95).
  const textWidth = settopoint(wide ? temp
    : Math.min(temp, twocolumn ? 2 * font.cap * SP + MW_CS : font.cap * SP));
  const headHeight = font.bs, headSep = font.bs + 2 * SP, footSkip = 2 * font.bs;
  const textHeight = Math.trunc((paperHeight - MW_LEFT - headHeight - headSep - decMul(font.bs, .5))
    / font.bs) * font.bs + font.ts;
  const half = Math.trunc((paperWidth - textWidth - marginparwidth - marginparsep) / 2);
  const oddsidemargin = (twoside ? half - decMul(half, .1) : half) - IN;
  const evensidemargin = (twoside ? half + decMul(half, .1) : half) - IN;
  const topmargin = Math.trunc((paperHeight - headHeight - headSep - textHeight - footSkip) / 2) - IN;
  const left = IN + oddsidemargin;
  const top = IN + topmargin + headHeight + headSep;
  const name = paper[0].slice(0, -5);
  const standard = ['a4', 'a5', 'letter', 'legal'].includes(name);
  return {
    paper: standard ? name : 'custom',
    ...(standard ? {} : { customSize: { width: widthText, height: heightText } }),
    orientation: landscape ? 'landscape' : 'portrait',
    twoside, twocolumn,
    paperWidth, paperHeight, textWidth, textHeight,
    left, right: paperWidth - left - textWidth, top, bottom: paperHeight - top - textHeight,
    oddsidemargin, evensidemargin, topmargin,
    headHeight, headSep, footSkip,
    marginparwidth, marginparsep, columnSep: MW_CS,
    diagnostics: [],
  };
}

// tufte-latex tufte-common.def: geometry starts on the letter layout and the
// a4paper/b5paper calls override every key, so the paper priority is
// b5 > a4 > letter; the b5 call sets includehead, which moves \topmargin up by
// headheight+headsep. Without 'symmetric' the '\geometry{asymmetric}' call
// forces \@twosidetrue and equal margins; with 'symmetric' the twoside
// option is passed to the base class and geometry keeps mirrored margins.
// Both classes share the metrics; only \footskip differs (book 25.3pt,
// handout 30pt). The wide margin area is not typearea's BCOR.
const TUFTE_PAPERS = {
  letter: { width: '8.5in', height: '11in', left: '1in', top: '1in', textwidth: '26pc',
    lines: 44, mps: '2pc', mpw: '12pc', includeHead: false },
  a4: { width: '210mm', height: '297mm', left: '24.8mm', top: '27.4mm', textwidth: '107mm',
    lines: 49, mps: '8.2mm', mpw: '49.4mm', includeHead: false },
  b5: { width: '176mm', height: '250mm', left: '14.66mm', top: '13.88mm', textwidth: '102.66mm',
    lines: 38, mps: '7.33mm', mpw: '36.66mm', includeHead: true },
};
const TUFTE_BASELINE = 917504;   // tufte's fixed 14pt \baselineskip
const TUFTE_HH = 917504;
const TUFTE_HS = 1835008;        // \headsep=2\baselineskip

export function tufteRegisters(preamble = '') {
  const declaration = classDeclaration(preamble);
  if (!declaration.present) return null;
  const raw = declaration.rawClassName.toLowerCase();
  if (raw !== 'tufte-book' && raw !== 'tufte-handout') return null;
  const has = token => declaration.options.some(option => option.toLowerCase() === token);
  const symmetric = has('symmetric');
  const name = has('b5paper') ? 'b5' : has('a4paper') ? 'a4' : 'letter';
  const paper = TUFTE_PAPERS[name];
  const paperWidth = spScan(paper.width), paperHeight = spScan(paper.height);
  const textWidth = spScan(paper.textwidth);
  const oddsidemargin = spScan(paper.left) - IN;
  const evensidemargin = symmetric ? paperWidth - 2 * IN - textWidth - oddsidemargin : oddsidemargin;
  const headHeight = TUFTE_HH, headSep = TUFTE_HS;
  const footSkip = raw === 'tufte-book' ? 1657729 : 1966080;
  const textHeight = paper.lines * TUFTE_BASELINE;
  const topmargin = spScan(paper.top) - IN - (paper.includeHead ? 0 : headHeight + headSep);
  const left = IN + oddsidemargin;
  const top = IN + topmargin + headHeight + headSep;
  return {
    paper: name === 'b5' ? 'custom' : name,
    ...(name === 'b5' ? { customSize: { width: paper.width, height: paper.height } } : {}),
    orientation: 'portrait',
    twoside: true, twocolumn: false,
    paperWidth, paperHeight, textWidth, textHeight,
    left, right: paperWidth - left - textWidth, top, bottom: paperHeight - top - textHeight,
    oddsidemargin, evensidemargin, topmargin,
    headHeight, headSep, footSkip,
    marginparwidth: spScan(paper.mpw), marginparsep: spScan(paper.mps),
    columnSep: COLUMNSEP,
    diagnostics: [],
  };
}

// scrguide.cls is KOMA-Script's manual class, not a general one: the free
// version sets 180x210mm stock, 11pt and oneside/openany with its own page
// furniture. Only the measured default is certified; any other font size
// demotes to the display frame. shortcut: the non-free scrnonfree layout is
// not modeled.
export function scrguideRegisters(preamble = '') {
  const declaration = classDeclaration(preamble);
  if (!declaration.present || declaration.rawClassName.toLowerCase() !== 'scrguide') return null;
  const sizes = declaration.options
    .map(option => /^(?:fontsize\s*=\s*)?(\d+(?:\.\d+)?)\s*pt$/i.exec(option)).filter(Boolean);
  if (sizes.some(match => Number(match[1]) !== 11)) {
    return { diagnostics: [`Unverified scrguide font size ${sizes.map(match => match[1]).join(',')}pt`] };
  }
  // Registers measured on the installed 2026 free scrguide with a XeLaTeX
  // probe (\paperwidth through \columnsep).
  return {
    paper: 'custom', customSize: { width: '180mm', height: '210mm' }, orientation: 'portrait',
    twoside: false, twocolumn: false,
    paperWidth: 33564236, paperHeight: 39158276, textWidth: 29199635, textHeight: 35868125,
    left: 4038283, right: 326318, top: 2730748, bottom: 559403,
    oddsidemargin: -698003, evensidemargin: -698003, topmargin: -4456585,
    headHeight: 1114112, headSep: 1336935, footSkip: 3119514,
    marginparwidth: 2870476, marginparsep: 841489, columnSep: COLUMNSEP,
    diagnostics: [],
  };
}

export function classPageRegisters(preamble = '', options = {}) {
  return ntgRegisters(preamble) ?? mwRegisters(preamble) ?? tufteRegisters(preamble) ??
    scrguideRegisters(preamble) ?? memoirRegisters(preamble) ?? typeareaRegisters(preamble, options);
}
