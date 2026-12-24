import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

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

const resized = (image, patch) => serialize({
  ...image, attrs: {...image.attrs, ...patch},
});

test('wrapfigure width sync rewrites the environment and graphic widths only', () => {
  const source = String.raw`\documentclass{article}
\usepackage{graphicx}
\usepackage{wrapfig}
\begin{document}
  \begin{wrapfigure}{r}{0.420\textwidth}
    \centering
    \includegraphics[width=0.420\textwidth]{plot.png}
    \caption{good}
  \end{wrapfigure}
Body text.
\end{document}
`;
  const image = firstImage(source);
  const out = resized(image, {width: '0.543\\textwidth', wrapWidth: '0.543\\textwidth', height: null});
  const expected = source.slice(source.indexOf('  \\begin{wrapfigure}'), source.indexOf('Body text.'))
    .replaceAll('0.420\\textwidth', '0.543\\textwidth');
  assert.equal(out, expected);
  assert.match(out, /^\s*\\begin\{wrapfigure\}\{r\}\{0\.543\\textwidth\}/);
  assert.match(out, /\\includegraphics\[width=0\.543\\textwidth\]\{plot\.png\}/);
  assert.match(out, /^\s*\\caption\{good\}/m);
  assert.equal((out.match(/0\.543\\textwidth/g) ?? []).length, 2);
  const again = firstImage(`\\documentclass{article}\n\\begin{document}\n${out}\n\\end{document}\n`);
  assert.equal(again.attrs.wrapWidth, '0.543\\textwidth');
  assert.equal(again.attrs.width, '0.543\\textwidth');
});

test('wrapfigure width edits preserve CRLF, indentation, comments and options', () => {
  const lf = String.raw`\begin{wrapfigure}[8]{l}[10pt]{0.4\linewidth}
    % keep this comment
    \raggedleft
    \includegraphics[width=0.4\linewidth]{plot.png}
    \caption[short]{long caption}
    \label{fig:wrap}
\end{wrapfigure}
`;
  const source = lf.replace(/\n/g, '\r\n');
  const image = firstImage(`\\documentclass{article}\n\\begin{document}\n${source}\\end{document}\n`);
  const out = resized(image, {width: '0.6\\linewidth', wrapWidth: '0.6\\linewidth', height: null});
  assert.equal(out, source.replaceAll('0.4\\linewidth', '0.6\\linewidth'));
  assert.ok(out.includes('\r\n    % keep this comment\r\n'));
});

test('wrapfigure option and metadata edits keep the remaining source', () => {
  const source = String.raw`\begin{wrapfigure}[8]{l}[10pt]{0.42\textwidth}
\centering
\includegraphics[width=0.42\textwidth]{img.png}
\caption[short]{good}
\label{fig:wrap}
\end{wrapfigure}`;
  const image = firstImage(`\\documentclass{article}\n\\begin{document}\n${source}\n\\end{document}\n`);
  let out = resized(image, {wrapLines: '5', wrapOverhang: null});
  assert.match(out, /\\begin\{wrapfigure\}\[5\]\{l\}\{0\.42\\textwidth\}/);
  assert.match(out, /\\caption\[short\]\{good\}/);
  out = resized(image, {wrapLines: null, wrapOverhang: null, wrapSide: 'r'});
  assert.match(out, /\\begin\{wrapfigure\}\{r\}\{0\.42\\textwidth\}/);
  out = resized(image, {captionShort: 'new short', caption: 'new caption', label: 'fig:new'});
  assert.match(out, /\\caption\[new short\]\{new caption\}/);
  assert.match(out, /\\label\{fig:new\}/);
  assert.match(out, /\\centering/);
  const parsed = firstImage(`\\documentclass{article}\n\\begin{document}\n${out}\n\\end{document}\n`);
  assert.equal(parsed.attrs.wrapSide, 'l');
  assert.equal(parsed.attrs.wrapLines, '8');
  assert.equal(parsed.attrs.wrapOverhang, '10pt');
  assert.equal(parsed.attrs.wrapWidth, '0.42\\textwidth');
  assert.equal(parsed.attrs.captionShort, 'new short');
  assert.equal(parsed.attrs.caption, 'new caption');
  assert.equal(parsed.attrs.label, 'fig:new');
});

test('wrapfloat and floatingfigure resize their declared and graphic widths', () => {
  for (const [source, expected] of [
    [String.raw`\begin{wrapfloat}{figure}[6]{o}{0.4\textwidth}
\includegraphics[width=0.4\textwidth]{img.png}
\end{wrapfloat}`, /\\begin\{wrapfloat\}\{figure\}\[6\]\{o\}\{0\.543\\textwidth\}/],
    [String.raw`\begin{floatingfigure}[r]{0.4\textwidth}
\includegraphics[width=0.4\textwidth]{img.png}
\end{floatingfigure}`, /\\begin\{floatingfigure\}\[r\]\{0\.543\\textwidth\}/],
  ]) {
    const image = firstImage(`\\documentclass{article}\n\\begin{document}\n${source}\n\\end{document}\n`);
    const out = resized(image, {width: '0.543\\textwidth', wrapWidth: '0.543\\textwidth', height: null});
    assert.match(out, expected);
    assert.match(out, /\\includegraphics\[width=0\.543\\textwidth\]\{img\.png\}/);
  }
});

test('source projection writes wrapfigure width sync back into the source', () => {
  const text = String.raw`\documentclass{article}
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
  const {blocks} = importSource(text);
  const doc = {type: 'doc', content: blocks};
  const projection = sourceProjection(text, doc);
  assert.ok(projection, 'document projects');
  const next = structuredClone(doc);
  const wrap = next.content.find(node => node.type === 'documentImage');
  wrap.attrs.width = '0.543\\textwidth';
  wrap.attrs.wrapWidth = '0.543\\textwidth';
  wrap.attrs.height = null;
  const edits = richSourceChanges(projection, next);
  assert.ok(edits?.length, 'wrapfigure width is written back without falling back');
  const applied = edits.toReversed().reduce((value, edit) =>
    value.slice(0, edit.from) + edit.insert + value.slice(edit.to), text);
  assert.equal(applied, text.replaceAll('0.42\\textwidth', '0.543\\textwidth'));
});
