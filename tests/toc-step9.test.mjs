// Step 9 model: titletoc \titlecontents/\dottedcontents, tocloft \cft...
// parameters and tocdata supplementary metadata. Signatures follow the CTAN
// sources in titlesec/titletoc.sty, tocloft/tocloft.sty and tocdata/tocdata.sty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveListStyle, buildTocModel, buildLofModel, buildLotModel } from '../apps/web/latex/toc-model.mjs';

function fakeDoc(preamble, nodes) {
  return {
    attrs: { layoutPreamble: preamble },
    descendants(callback) {
      nodes.forEach((node, index) => callback({
        type: { name: node.type },
        attrs: node.attrs || {},
        textContent: node.text || '',
        nodeSize: 1,
      }, index + 1, null));
    },
  };
}
const heading = (command, text) => ({
  type: 'heading',
  attrs: { command, level: { chapter: 1, section: 1, subsection: 2, subsubsection: 3 }[command] },
  text,
});
const raw = source => ({ type: 'raw', attrs: { source } });
const figure = (attrs = {}) => ({
  type: 'documentImage',
  attrs: { caption: 'Long figure caption', captionShort: 'Short figure', captionEnabled: true, captionNumbered: true, label: 'fig:a', ...attrs },
});

test('titletoc titlecontents records per-level left, label width, above/below and leader', () => {
  const preamble = String.raw`\documentclass{article}
\usepackage{titletoc}
\contentsmargin{2.8em}
\titlecontents{section}[0pt]{\addvspace{3pt}\bfseries}{\contentslabel{0pt}}{}{\titlerule*[1pc]{.}\contentspage}[\addvspace{2pt}]
\titlecontents{subsection}[1.6em]{\addvspace{1pt}}{\contentslabel{2.4em}}{\hspace*{-2.4em}}{\hfill\contentspage}`;
  const style = resolveListStyle(preamble, 'toc', { chapters: false });
  assert.equal(style.packages.titletoc, true);
  assert.equal(style.pageWidthCss, '2.8em');
  const section = style.levels.section;
  assert.equal(section.left, '0pt');
  assert.equal(section.labelWidth, '0pt');
  assert.equal(section.aboveCss, '3pt');
  assert.equal(section.belowCss, '2pt');
  assert.equal(section.pageNumbers, true);
  assert.deepEqual(section.leader, { type: 'dots', dot: '.', advanceEm: 1.2, sepEm: null, measureDot: false });
  const subsection = style.levels.subsection;
  assert.equal(subsection.left, '1.6em');
  assert.equal(subsection.labelWidth, '2.4em');
  assert.equal(subsection.pageNumbers, true);
  assert.equal(subsection.leader.type, 'none', '\\hfill without dots is not a leader');
});

test('titletoc starred titlecontents records inline separator/begin/end', () => {
  const preamble = String.raw`\documentclass{article}
\usepackage{titletoc}
\titlecontents*{paragraph}[0pt]{\small}{}{}{}[, ][.]
\titlecontents*{subparagraph}[0pt]{\small}{}{}{}[ (][; ][)]`;
  const style = resolveListStyle(preamble, 'toc', { chapters: false });
  assert.equal(style.levels.paragraph.inline, true);
  assert.equal(style.levels.paragraph.separator, ', ');
  assert.equal(style.levels.paragraph.end, '.');
  assert.equal(style.levels.subparagraph.inline, true);
  assert.equal(style.levels.subparagraph.begin, ' (');
  assert.equal(style.levels.subparagraph.separator, '; ');
  assert.equal(style.levels.subparagraph.end, ')');
});

test('titletoc dottedcontents expands to label width and dotted leader', () => {
  const preamble = String.raw`\documentclass{book}
\usepackage{titletoc}
\dottedcontents{section}[3.8em]{}{2.3em}{1pc}`;
  const style = resolveListStyle(preamble, 'toc', { chapters: true });
  const section = style.levels.section;
  assert.equal(section.left, '3.8em');
  assert.equal(section.labelWidth, '2.3em');
  assert.equal(section.pageNumbers, true);
  assert.equal(section.leader.type, 'dots');
  assert.equal(section.leader.advanceEm, 1.2);
  assert.equal(section.filler, String.raw`\titlerule*[1pc]{.}\contentspage`);
});

test('titletoc filler without contentspage turns the page number off', () => {
  const preamble = String.raw`\documentclass{article}
\usepackage{titletoc}
\titlecontents{section}[0pt]{}{\contentslabel{1.5em}}{\hspace*{-1.5em}}{\titlerule*[1pc]{.}}`;
  const style = resolveListStyle(preamble, 'toc', { chapters: false });
  assert.equal(style.levels.section.pageNumbers, false);
  assert.equal(style.levels.section.leader.type, 'dots');
});

test('tocloft reads indents, page-number width, right margin, dot and dotsep', () => {
  const preamble = String.raw`\documentclass{article}
\usepackage{tocloft}
\renewcommand{\cftdot}{*}
\cftdotsep{6}
\cftsetpnumwidth{2.9em}
\cftsetrmarg{3.6em}
\cftsetindents{section}{1em}{2em}
\renewcommand{\cftsecleader}{\cftdotfill{\cftsecdotsep}}
\renewcommand{\cftsecdotsep}{5}`;
  const style = resolveListStyle(preamble, 'toc', { chapters: false });
  assert.equal(style.packages.tocloft, true);
  assert.equal(style.dot, '*');
  assert.equal(style.dotsep, 6);
  assert.equal(style.pageWidthCss, '2.9em');
  assert.equal(style.rightMarginCss, '3.6em');
  const section = style.levels.section;
  assert.equal(section.indentCss, '1em');
  assert.equal(section.numwidthCss, '2em');
  assert.equal(section.labelWidth, '2em');
  assert.equal(section.leader.type, 'dots');
  assert.equal(section.leader.dot, '*');
  assert.ok(Math.abs(section.leader.sepEm - 5 / 9) < 1e-9);
});

test('tocloft class defaults: article section has no dots, book chapter has no dots', () => {
  const article = resolveListStyle(String.raw`\documentclass{article}\usepackage{tocloft}`, 'toc', { chapters: false });
  assert.equal(article.levels.section.indentCss, '0em');
  assert.equal(article.levels.section.numwidthCss, '1.5em');
  assert.equal(article.levels.section.leader.type, 'none');
  assert.equal(article.levels.subsection.leader.type, 'dots');
  const book = resolveListStyle(String.raw`\documentclass{book}\usepackage{tocloft}`, 'toc', { chapters: true });
  assert.equal(book.levels.chapter.leader.type, 'none');
  assert.equal(book.levels.section.leader.type, 'dots');
  assert.equal(book.levels.section.indentCss, '1.5em');
});

test('tocloft per-list leaders/dotsep and page-number suppression', () => {
  const preamble = String.raw`\documentclass{book}
\usepackage{tocloft}
\renewcommand{\cftchapdotsep}{2}
\renewcommand{\cftsecdotsep}{7}
\renewcommand{\cftfigleader}{\cftdotfill{\cftfigdotsep}}
\renewcommand{\cftfigdotsep}{3}
\renewcommand{\cfttableader}{\hfill}
\cftpagenumbersoff{subsection}`;
  const toc = resolveListStyle(preamble, 'toc', { chapters: true });
  assert.ok(Math.abs(toc.levels.chapter.leader.sepEm - 2 / 9) < 1e-9);
  assert.ok(Math.abs(toc.levels.section.leader.sepEm - 7 / 9) < 1e-9);
  assert.equal(toc.levels.subsection.pageNumbers, false);
  assert.equal(toc.levels.subsection.leader.type, 'none', '\\cftpagenumbersoff removes the leader too');
  const lof = resolveListStyle(preamble, 'lof', { chapters: true });
  assert.equal(lof.levels.figure.leader.type, 'dots');
  assert.ok(Math.abs(lof.levels.figure.leader.sepEm - 3 / 9) < 1e-9);
  const lot = resolveListStyle(preamble, 'lot', { chapters: true });
  assert.equal(lot.levels.table.leader.type, 'none');
});

test('tocdata metadata attaches only to the next entry in the same list', () => {
  const doc = fakeDoc(String.raw`\documentclass{article}\usepackage{tocdata}`, [
    heading('section', 'First'),
    raw('\\tocdata{toc}{Alice}'),
    heading('section', 'Second'),
    heading('section', 'Third'),
  ]);
  const { entries } = buildTocModel(doc);
  assert.deepEqual(entries.map(entry => entry.tocDataText), [null, 'Alice', null]);
  assert.ok(entries[1].tocText === 'Second', 'metadata never replaces the title');
});

test('tocdata metadata reaches the next LOF entry only', () => {
  const doc = fakeDoc(String.raw`\documentclass{article}\usepackage{tocdata}`, [
    figure({ caption: 'First', captionShort: null }),
    raw('\\tocdata{lof}{Artist}'),
    figure({ caption: 'Second', captionShort: null }),
    figure({ caption: 'Third', captionShort: null }),
  ]);
  const lof = buildLofModel(doc);
  assert.deepEqual(lof.entries.map(entry => entry.tocDataText), [null, 'Artist', null]);
  assert.deepEqual(lof.entries.map(entry => entry.tocText), ['First', 'Second', 'Third']);
});

test('titletoc entry page penalties follow level transitions', () => {
  const doc = fakeDoc(String.raw`\documentclass{article}\usepackage{titletoc}`, [
    heading('section', 'One'),
    heading('subsection', 'One.A'),
    heading('section', 'Two'),
    heading('subsection', 'Two.A'),
  ]);
  const { entries } = buildTocModel(doc);
  assert.deepEqual(entries.map(entry => entry.penalty), [0, 10000, -300, 10000]);
});

test('tocloft entry page penalties follow the class and level', () => {
  const article = buildTocModel(fakeDoc(String.raw`\documentclass{article}\usepackage{tocloft}`, [
    heading('section', 'One'),
    heading('section', 'Two'),
  ])).entries;
  assert.deepEqual(article.map(entry => entry.penalty), [-300, -300]);
  const book = buildTocModel(fakeDoc(String.raw`\documentclass{book}\usepackage{tocloft}`, [
    heading('chapter', 'One'),
    heading('section', 'One.A'),
  ])).entries;
  assert.deepEqual(book.map(entry => entry.penalty), [-301, 0]);
});

test('build models expose the resolved kind-specific style on entries', () => {
  const doc = fakeDoc(String.raw`\documentclass{book}
\usepackage{titletoc}
\dottedcontents{chapter}[0pt]{}{1.5em}{0.5pc}
\dottedcontents{section}[3em]{}{2.3em}{1pc}`, [heading('chapter', 'One'), heading('section', 'One.A')]);
  const model = buildTocModel(doc);
  assert.equal(model.style.kind, 'toc');
  assert.equal(model.entries[0].style, model.style.levels.chapter);
  assert.equal(model.entries[1].style, model.style.levels.section);
  assert.equal(model.entries[1].style.leader.advanceEm, 1.2);
  const lof = buildLotModel(fakeDoc(String.raw`\documentclass{article}\usepackage{tocloft}`, []));
  assert.equal(lof.style.kind, 'lot');
  assert.equal(lof.style.levels.table.indentCss, '1.5em');
});

test('tocloft resolves known dot glyph macros instead of falling back to a period',()=>{
  const preamble=String.raw`\documentclass{article}
\usepackage{tocloft}
\renewcommand{\cftdot}{\textperiodcentered}`;
  const style=resolveListStyle(preamble,'toc',{chapters:false});
  assert.equal(style.dot,'·');
});
