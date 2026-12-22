// exam.cls (v2.704) profile measured on XeLaTeX (TeX Live 2026). exam loads
// article and then overrides the page registers (\textwidth=\paperwidth-2in,
// \textheight=\paperheight-2.2in, headheight/headsep 15pt, \footskip 29pt,
// zero side margins and \topmargin=-30pt). Options outside the allow-list keep
// the display fallback so an unverified class option never poses as a layout.
const IN = 72.27;
const round5 = value => Math.round(value * 1e5) / 1e5;
const PAPERS = {
  letter: { width: 8.5 * IN, height: 11 * IN },
  a4: { width: 210 * IN / 25.4, height: 297 * IN / 25.4 },
};
const METRICS = {
  10: { normal: 10, baseline: 12, indent: 15 },
  11: { normal: 10.95, baseline: 13.6, indent: 17 },
  12: { normal: 12, baseline: 14.5, indent: 18 },
};
// exam-only switches that do not touch the page registers, plus the article
// options measured on the real class (p00-p17).
const EXAM_OPTIONS = new Set([
  '10pt', '11pt', '12pt',
  'answers', 'noanswers', 'cancelspace', 'nocancelspace',
  'solutionsreseteqcounter', 'nosolutionsreseteqcounter', 'addpoints',
  'a4paper', 'letterpaper', 'oneside', 'twoside', 'onecolumn', 'twocolumn',
]);

export const EXAM_CLASS = 'exam';

export function isExamClass(className) {
  return String(className ?? '').trim().toLowerCase() === EXAM_CLASS;
}

export function examOptionSupported(option) {
  return EXAM_OPTIONS.has(String(option ?? '').trim().toLowerCase());
}

function examProfile(options) {
  const size = options.map(option => /^(\d+)pt$/i.exec(option))
    .filter(Boolean).map(match => Number(match[1])).at(-1) ?? 10;
  const paper = options.includes('letterpaper') || !options.includes('a4paper') ? 'letter' : 'a4';
  const twocolumn = options.findLast(option => /^(?:onecolumn|twocolumn)$/i.test(option))?.toLowerCase() === 'twocolumn';
  const twoside = options.findLast(option => /^(?:oneside|twoside)$/i.test(option))?.toLowerCase() === 'twoside';
  // article's size*.clo sets \parindent to 1em of \normalsize in twocolumn.
  const metrics = {...METRICS[size], ...(twocolumn ? {indent: METRICS[size].normal} : {})};
  const papers = PAPERS[paper];
  const textWidth = papers.width - 2 * IN;
  const textHeight = papers.height - 2.2 * IN;
  const columnSep = 10;
  const headHeight = 15, headSep = 15, footSkip = 29;
  return {
    size,
    metrics,
    pageLayout: {
      paper, orientation: 'portrait', twocolumn, twoside, authoritative: true,
      paperWidth: round5(papers.width), paperHeight: round5(papers.height),
      textWidth: round5(textWidth), textHeight: round5(textHeight),
      columnWidth: round5(twocolumn ? (textWidth - columnSep) / 2 : textWidth),
      columnSep,
      leftMargin: round5(IN), rightMargin: round5(IN),
      topMargin: round5(IN),
      footSkip,
    },
    geometry: { headHeight, headSep, footSkip, topSkip: size, columnSep },
  };
}

export function examClassProfile(className, options = []) {
  if (!isExamClass(className)) return null;
  const list = options.map(option => String(option).trim().toLowerCase()).filter(Boolean);
  if (!list.every(option => EXAM_OPTIONS.has(option))) return null;
  return examProfile(list);
}
