import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const hasPackage = (preamble, name) => new RegExp(
  '\\\\usepackage(?:\\[[^\\]]*\\])?\\{[^}]*\\b' + name + '\\b[^}]*\\}').test(preamble);
const preambleOf = source => source.slice(0, source.indexOf('\\begin{document}'));
const importSource = source => {
  const parsed = parseDocument(source);
  const blocks = parsed.blocks.flatMap(block => importBlocks(block, {engine: 'xelatex'}));
  return {parsed, blocks};
};
const firstImage = source => importSource(source).blocks.find(block => block.type === 'documentImage');

// The two documents that exposed the inconsistency: report.tex declared a
// wrapped figure without loading wrapfig and pointed at a stale image name;
// lineae.tex was the working reference. Both must import to the same
// wrapfigure shape and export a compilable preamble.
const report = String.raw`\documentclass[12pt]{report}
\usepackage{graphicx}
\begin{document}
\begin{wrapfigure}{r}{0.4\textwidth}
\centering
\includegraphics[width=0.25\textwidth,height=0.333\textwidth]{img.png}
\caption{koishi}
\end{wrapfigure}
Body text.
\end{document}
`;
const article = String.raw`\documentclass[a4paper]{article}
\usepackage{graphicx}
\usepackage{wrapfig}
\begin{document}
\begin{wrapfigure}{r}{0.42\textwidth}
\centering
\includegraphics[width=0.42\textwidth]{img.png}
\caption{good}
\end{wrapfigure}
Body text.
\end{document}
`;

test('explicit width+height is preserved in a wrapped figure', () => {
  const image = firstImage(report);
  assert.equal(image.attrs.wrap, true);
  assert.equal(image.attrs.wrapKind, 'wrapfigure');
  assert.equal(image.attrs.wrapSide, 'r');
  assert.equal(image.attrs.wrapWidth, '0.4\\textwidth');
  assert.equal(image.attrs.width, '0.25\\textwidth');
  assert.equal(image.attrs.height, '0.333\\textwidth');
  assert.equal(image.attrs.centered, true);
  assert.equal(image.attrs.caption, 'koishi');
});

test('export adds wrapfig when a wrapped figure is authored without the package', () => {
  assert.equal(hasPackage(preambleOf(report), 'wrapfig'), false,
    'the reproducing document does not load wrapfig');
  const {parsed, blocks} = importSource(report);
  const out = exportDocument(parsed, blocks.map(serialize).join(''));
  const preamble = preambleOf(out);
  assert.equal(hasPackage(preamble, 'wrapfig'), true, 'wrapfig is added');
  assert.equal(hasPackage(preamble, 'graphicx'), true, 'graphicx is added');
  assert.match(out, /\\begin\{wrapfigure\}\{r\}\{0\.4\\textwidth\}/);
  assert.match(out, /\\includegraphics\[width=0\.25\\textwidth,height=0\.333\\textwidth\]\{img\.png\}/);
  assert.match(out, /\\caption\{koishi\}/);
});

test('width-only wrapfigure keeps the article-style shape through the round trip', () => {
  const image = firstImage(article);
  assert.equal(image.attrs.wrap, true);
  assert.equal(image.attrs.wrapWidth, '0.42\\textwidth');
  assert.equal(image.attrs.width, '0.42\\textwidth');
  assert.ok(image.attrs.height == null, 'no explicit height is invented');
  const {parsed, blocks} = importSource(article);
  const out = exportDocument(parsed, blocks.map(serialize).join(''));
  assert.match(out, /\\begin\{wrapfigure\}\{r\}\{0\.42\\textwidth\}/);
  assert.doesNotMatch(out, /\\includegraphics\[[^\]]*height=/);
  assert.equal(hasPackage(preambleOf(out), 'wrapfig'), true);
});
