import test from 'node:test';
import assert from 'node:assert/strict';

import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {
  sidecapCaptionJustification, sidecapCaptionSide, sidecapConfiguration, sidecapLayout,
} from '../apps/web/latex/sidecap.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLofModel, buildLotModel} from '../apps/web/latex/toc-model.mjs';

const article = '\\documentclass{article}\n';
const definitions = preamble => parseEnvironmentDefinitions(preamble);
const importNode = (source, preamble) => {
  const nodes = importBlocks(source, {
    engine: 'xelatex', environmentDefinitions: definitions(preamble),
  });
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};
const layout = (preamble, parameters = {}) => sidecapLayout(
  sidecapConfiguration(preamble),
  {twoside: true, oddPage: true, starred: false, twocolumn: false,
    textWidth: 390, columnWidth: 390, marginparWidth: 144, marginparSep: 11,
    objectWidth: 200, relWidth: 1, ...parameters});

function modelNode(value) {
  const content = (value.content ?? []).map(modelNode);
  const nodeSize = 2 + content.reduce((total, child) => total + child.nodeSize, 0);
  return {
    type: {name: value.type}, attrs: value.attrs ?? {}, content, nodeSize,
    forEach(callback) {
      let offset = 0;
      for (const child of content) { callback(child, offset); offset += child.nodeSize; }
    },
  };
}
function documentModel(preamble, nodes) {
  const content = nodes.map(modelNode);
  return {
    attrs: {layoutPreamble: preamble}, content,
    descendants(callback) {
      const walk = (entries, start, parent) => {
        let position = start;
        for (const child of entries) {
          callback(child, position, parent);
          walk(child.content, position + 1, child);
          position += child.nodeSize;
        }
      };
      walk(content, 0, null);
    },
  };
}

test('P252 defaults and P1002 innercaption,ragged follow the twoside page parity', () => {
  const plain = sidecapConfiguration(`${article}\\usepackage{sidecap}\n`);
  assert.equal(plain.loaded, true);
  assert.equal(plain.captionPlacement, 'outer');
  assert.equal(plain.margin, false);
  assert.equal(plain.wide, false);
  assert.equal(sidecapCaptionSide(plain, {twoside: true, oddPage: true}), 'right');
  assert.equal(sidecapCaptionSide(plain, {twoside: true, oddPage: false}), 'left');
  // \isSC@ODD takes the odd branch in oneside mode regardless of the page.
  assert.equal(sidecapCaptionSide(plain, {twoside: false, oddPage: false}), 'right');
  assert.equal(sidecapCaptionJustification(plain, 'right'), null);

  const inner = sidecapConfiguration(
    `${article}\\usepackage[innercaption,ragged]{sidecap}\n`);
  assert.equal(inner.captionPlacement, 'inner');
  assert.equal(inner.captionJustify, 'side');
  assert.equal(sidecapCaptionSide(inner, {twoside: true, oddPage: true}), 'left');
  assert.equal(sidecapCaptionSide(inner, {twoside: true, oddPage: false}), 'right');
  assert.equal(sidecapCaptionJustification(inner, 'left'), 'raggedleft');
  assert.equal(sidecapCaptionJustification(inner, 'right'), 'raggedright');

  const odd = layout(`${article}\\usepackage[innercaption,ragged]{sidecap}\n`,
    {oddPage: true, relWidth: 1});
  assert.equal(odd.captionSide, 'left');
  assert.equal(odd.outerAlign, 'center');
  assert.equal(odd.bodyWidth, 200);
  assert.equal(odd.captionWidth, 179);
  const even = layout(`${article}\\usepackage[innercaption,ragged]{sidecap}\n`,
    {oddPage: false, relWidth: 1});
  assert.equal(even.captionSide, 'right');
  assert.equal(even.captionJustification, 'raggedright');
});

test('P1003 margincaption reserves the margin and never covers the body', () => {
  const preamble = `${article}\\usepackage[margincaption,ragged,centerbody]{sidecap}\n`;
  const config = sidecapConfiguration(preamble);
  assert.equal(config.margin, true);
  assert.equal(config.wide, true);
  assert.equal(config.bodyJustify, 'center');
  for (const oddPage of [true, false]) {
    const result = layout(preamble, {oddPage, relWidth: 3});
    assert.equal(result.margin, true);
    assert.equal(result.captionWidth, 144, 'caption exactly fills \\marginparwidth');
    assert.ok(result.captionWidth <= 144);
    assert.equal(result.bodyWidth, 390, 'body keeps the text block width');
    assert.equal(result.totalWidth, 545, 'wide total includes margin+separation');
    assert.equal(result.bodyJustification, 'centering');
    assert.equal(result.captionJustification, oddPage ? 'raggedright' : 'raggedleft');
    assert.equal(result.marginAvailable, 0);
  }
  // A narrower margin register reduces the caption instead of entering text.
  const narrow = layout(preamble, {marginparWidth: 80, relWidth: 3});
  assert.equal(narrow.captionWidth, 80);
  assert.equal(narrow.bodyWidth, 390, 'the text block is never covered by the caption');
});

test('P1004/P1005 wide caption keeps raggedright and allocates into the margin', () => {
  const fixed = sidecapConfiguration(
    `${article}\\usepackage[outercaption,raggedright]{sidecap}\n`);
  assert.equal(fixed.captionJustify, 'raggedright');
  assert.equal(fixed.wide, false);
  for (const oddPage of [true, false]) {
    const result = layout(`${article}\\usepackage[outercaption,raggedright]{sidecap}\n`,
      {oddPage});
    assert.equal(result.captionJustification, 'raggedright');
    assert.equal(result.captionSide, oddPage ? 'right' : 'left');
    assert.equal(result.usesMargin, false);
  }

  const wide = sidecapConfiguration(
    `${article}\\usepackage[outercaption,wide,raggedright]{sidecap}\n`);
  assert.equal(wide.wide, true);
  const odd = layout(`${article}\\usepackage[outercaption,wide,raggedright]{sidecap}\n`,
    {oddPage: true, relWidth: 1.2});
  assert.equal(odd.usesMargin, true);
  assert.equal(odd.totalWidth, 545);
  assert.equal(odd.bodyWidth, 200);
  assert.equal(odd.captionWidth, 240);
  assert.equal(odd.outerAlign, 'left');
  assert.equal(odd.captionJustification, 'raggedright');
  const even = layout(`${article}\\usepackage[outercaption,wide,raggedright]{sidecap}\n`,
    {oddPage: false, relWidth: 1.2});
  assert.equal(even.outerAlign, 'right');
  // The caption width is clamped by the remaining wide allocation.
  const clamped = layout(`${article}\\usepackage[outercaption,wide,raggedright]{sidecap}\n`,
    {relWidth: 50});
  assert.equal(clamped.captionWidth, 545 - 200 - 11);
});

test('E264/E351/E785 parse SCfigure, SCtable and SCfigure* with their counters and lists', () => {
  const preamble = `${article}\\usepackage{graphicx}\\usepackage{sidecap}\n`;
  const figureSource = String.raw`\begin{SCfigure}[1.2][bhp]
\includegraphics[width=3cm]{a.png}
\caption{侧标题 Fig caption 中文 mixed.}\label{fig:sc}
\end{SCfigure}`;
  const figure = importNode(figureSource, preamble);
  assert.equal(figure.type, 'documentImage');
  assert.equal(figure.attrs.figure, true);
  assert.equal(figure.attrs.sidecap, true);
  assert.equal(figure.attrs.sidecapEnvironment, 'SCfigure');
  assert.equal(figure.attrs.sidecapRelWidth, '1.2');
  assert.equal(figure.attrs.sidecapVpos, 'b');
  assert.equal(figure.attrs.placement, 'bhp');
  assert.equal(figure.attrs.floatEnvironment, 'SCfigure');
  assert.equal(figure.attrs.floatStarred, false);
  assert.equal(serialize(figure), figureSource);

  const tableSource = String.raw`\begin{SCtable}[50][tbp]
\centering
\begin{tabular}{ll}一&二\\三&四\\\end{tabular}
\caption{侧标题 Tab caption 中文 mixed.}\label{tab:sc}
\end{SCtable}`;
  const table = importNode(tableSource, preamble);
  assert.equal(table.type, 'table');
  assert.equal(table.attrs.sidecap, true);
  assert.equal(table.attrs.sidecapEnvironment, 'SCtable');
  assert.equal(table.attrs.sidecapRelWidth, '50');
  assert.equal(table.attrs.sidecapVpos, 't');
  assert.equal(table.attrs.floatEnvironment, 'SCtable');
  assert.match(serialize(table), /^\\begin\{SCtable\}\[50\]\[tbp\]/);

  const starSource = String.raw`\begin{SCfigure*}[0.8]
\includegraphics[width=5cm]{b.png}
\caption{跨栏 SCfigure* 中文 English.}\label{fig:star}
\end{SCfigure*}`;
  const star = importNode(starSource, preamble);
  assert.equal(star.attrs.sidecap, true);
  assert.equal(star.attrs.sidecapEnvironment, 'SCfigure*');
  assert.equal(star.attrs.floatStarred, true);
  assert.equal(serialize(star), starSource);

  const doc = documentModel(preamble, [figure, table, star]);
  const numbers = documentNumbers(doc);
  assert.deepEqual(numbers.labels.map(label => [label.key, label.number]),
    [['fig:sc', '1'], ['tab:sc', '1'], ['fig:star', '2']]);
  assert.deepEqual(buildLofModel(doc).entries.map(entry => [entry.kind, entry.number, entry.text]),
    [['figure', '1', '侧标题 Fig caption 中文 mixed.'],
      ['figure', '2', '跨栏 SCfigure* 中文 English.']]);
  assert.deepEqual(buildLotModel(doc).entries.map(entry => [entry.kind, entry.number, entry.text]),
    [['table', '1', '侧标题 Tab caption 中文 mixed.']]);
});

test('SCfigure/SCtable require sidecap and stay Raw otherwise', () => {
  const figure = String.raw`\begin{SCfigure}\includegraphics{a.png}\caption{X}\end{SCfigure}`;
  const table = String.raw`\begin{SCtable}\begin{tabular}{l}A\\\end{tabular}\caption{X}\end{SCtable}`;
  for (const source of [figure, table]) {
    const node = importBlocks(source, {
      engine: 'xelatex', environmentDefinitions: definitions(article),
    })[0];
    assert.equal(node.type, 'raw', source);
    assert.equal(serialize(node), source);
  }
  // A document-local definition owns the name and also stays Raw.
  const local = importBlocks(figure, {
    engine: 'xelatex',
    environmentDefinitions: definitions(`${article}\\usepackage{sidecap}\n\\newenvironment{SCfigure}{}{}\n`),
  })[0];
  assert.equal(local.type, 'raw');
});

test('sidecap caption, short title and label edits patch only their source ranges', () => {
  const preamble = `${article}\\usepackage{graphicx}\\usepackage{sidecap}\n`;
  const source = String.raw`\begin{SCfigure}[0.9][t]
  % keep this comment
  \includegraphics{a.png}
  \caption[Short 中文]{Long English mixed 中文}\label{fig:keep}
\end{SCfigure}`;
  const node = importNode(source, preamble);
  node.attrs.caption = 'Edited 中文';
  assert.match(serialize(node), /\\caption\[Short 中文\]\{Edited 中文\}/);
  node.attrs.captionShort = 'New short';
  assert.match(serialize(node), /\\caption\[New short\]\{Edited 中文\}/);
  node.attrs.label = 'fig:new';
  const result = serialize(node);
  assert.match(result, /% keep this comment/);
  assert.match(result, /\\label\{fig:new\}/);
  assert.equal(result.match(/\\begin\{SCfigure\}\[0\.9\]\[t\]/)?.[0], '\\begin{SCfigure}[0.9][t]');
});
