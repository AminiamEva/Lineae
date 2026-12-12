import test from 'node:test';
import assert from 'node:assert/strict';

import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {
  landscapePageProperties, rotationBoxGeometry, rotationConfiguration, sidewaysFloatDirection,
} from '../apps/web/latex/rotation.mjs';
import {imageBoxGeometry} from '../apps/web/latex/images.mjs';
import {planPageProperties, planPagination} from '../apps/web/latex/typeset-layout.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLofModel, buildLotModel} from '../apps/web/latex/toc-model.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';

const article = '\\documentclass{article}\n';
const rotating = `${article}\\usepackage{rotating}\n`;
const definitions = preamble => parseEnvironmentDefinitions(preamble);
const importNode = (source, preamble = rotating) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions(preamble)});
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};
const pxPerPt = 96 / 72.27;
const close = (actual, expected, label, tolerance = 0.03) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `${label}: expected ${expected}, got ${actual}`);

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

test('P106/P182/P566 rotating options stay declarations and select the sideways rule', () => {
  const plain = rotationConfiguration(rotating);
  assert.equal(plain.rotating, true);
  assert.equal(plain.figuresRight, false);
  assert.equal(plain.figuresLeft, false);
  assert.equal(plain.chatter, false);
  assert.equal(plain.diagnostic, null);
  assert.equal(plain.twoside, false);

  const right = rotationConfiguration(
    '\\documentclass[twoside]{article}\n\\usepackage[figuresright,chatter]{rotating}\n');
  assert.equal(right.twoside, true);
  assert.equal(right.figuresRight, true);
  assert.equal(right.chatter, true);
  assert.equal(right.diagnostic, 'warning');
  assert.deepEqual(sidewaysFloatDirection({twoside: true, oddPage: false, figuresRight: true}),
    {angle: 90, origin: null, direction: 'right'});
  assert.deepEqual(sidewaysFloatDirection({twoside: true, oddPage: false}),
    {angle: -90, origin: null, direction: 'left'});
  assert.deepEqual(sidewaysFloatDirection({twoside: true, oddPage: true}),
    {angle: 90, origin: null, direction: 'right'});
  assert.deepEqual(sidewaysFloatDirection({twoside: false, oddPage: false}),
    {angle: 90, origin: null, direction: 'right'});

  const left = rotationConfiguration(`${article}\\usepackage[figuresleft]{rotating}\n`);
  assert.equal(left.figuresLeft, true);
  assert.deepEqual(sidewaysFloatDirection({twoside: true, oddPage: true, figuresLeft: true}),
    {angle: -90, origin: null, direction: 'left'});

  // diagnostics-only chatter must not alter the preamble or layout.
  const start = `${article}\\usepackage[chatter]{rotating}\n\\begin{document}\n`;
  assert.equal(exportDocument({start, end: '\\end{document}\n', eol: '\n'}, 'Text.\n', {}),
    start + 'Text.\n\\end{document}\n');
});

test('E254/E288/E334 rotate the content box without a float, counter or paper change', () => {
  const sideways = importNode('\\begin{sideways}Text\\end{sideways}');
  assert.equal(sideways.type, 'blockquote');
  assert.equal(sideways.attrs.boxRotation, true);
  assert.equal(sideways.attrs.rotationEnvironment, 'sideways');
  assert.equal(sideways.attrs.rotationAngle, 90);
  assert.equal(sideways.attrs.rotationOrigin, null);
  assert.equal(sideways.attrs.rotationNoSpace, false);
  assert.equal(sideways.attrs.figure, undefined);
  assert.equal(serialize(sideways), '\\begin{sideways}Text\\end{sideways}');

  const turn = importNode('\\begin{turn}{30}Text\\end{turn}');
  assert.equal(turn.type, 'blockquote');
  assert.equal(turn.attrs.rotationAngle, 30);
  assert.equal(turn.attrs.rotationNoSpace, false);
  assert.equal(serialize(turn), '\\begin{turn}{30}Text\\end{turn}');

  const rotate = importNode('\\begin{rotate}{-15}Text\\end{rotate}');
  assert.equal(rotate.attrs.rotationAngle, -15);
  assert.equal(rotate.attrs.rotationNoSpace, true);

  const raw = importBlocks('\\begin{turn}{\\angle}Text\\end{turn}', {
    engine: 'xelatex', environmentDefinitions: definitions(rotating),
  })[0];
  assert.equal(raw.type, 'raw');
  assert.equal(serialize(raw), '\\begin{turn}{\\angle}Text\\end{turn}');

  const unavailable = importBlocks('\\begin{sideways}Text\\end{sideways}', {
    engine: 'xelatex', environmentDefinitions: definitions(article),
  })[0];
  assert.equal(unavailable.type, 'raw');

  // A document-local redefinition owns the name even when rotating is loaded.
  const local = importBlocks('\\begin{sideways}Text\\end{sideways}', {
    engine: 'xelatex',
    environmentDefinitions: definitions(`${rotating}\\newenvironment{sideways}{}{}\n`),
  })[0];
  assert.equal(local.type, 'raw');
});

test('rotating box geometry shares the graphics box math and zeroes \\rotate space', () => {
  const width = 59.64 * pxPerPt, height = 10.34 * pxPerPt, depth = 5.45998 * pxPerPt;
  const sideways = rotationBoxGeometry(width, height, depth, 90, null);
  close(sideways.width / pxPerPt, 15.79997, 'sideways width');
  close(sideways.height / pxPerPt, 59.64, 'sideways height');
  close(sideways.depth / pxPerPt, 0, 'sideways depth');

  const turn = rotationBoxGeometry(width, height, depth, 30, null);
  close(turn.width / pxPerPt, 59.54872, 'turn width');
  close(turn.height / pxPerPt, 38.77364, 'turn height');
  close(turn.depth / pxPerPt, 4.7284, 'turn depth');

  const rotate = rotationBoxGeometry(width, height, depth, 45, null, {noSpace: true});
  assert.equal(rotate.width, 0);
  assert.equal(rotate.height, 0);
  assert.equal(rotate.depth, 0);
  assert.ok(rotate.rotatedBounds.width > 0);

  const flat = rotationBoxGeometry(width, height, 0, 30, null);
  const natural = imageBoxGeometry({angle: '30'}, {width, height}, {ex: 4.30554 * pxPerPt});
  close(natural.width, flat.width, 'shared graphics width');
  close(natural.height, flat.height, 'shared graphics height');
});

test('E304/E409 sideways floats keep figure/table counters and LOF/LOT entries', () => {
  const figure = importNode(String.raw`\begin{sidewaysfigure}[tp]
\includegraphics{a.png}
\caption{Rotated figure}\label{fig:rotated}
\end{sidewaysfigure}`);
  assert.equal(figure.type, 'documentImage');
  assert.equal(figure.attrs.figure, true);
  assert.equal(figure.attrs.sideways, true);
  assert.equal(figure.attrs.floatEnvironment, 'sidewaysfigure');
  assert.equal(figure.attrs.floatStarred, false);
  assert.equal(serialize(figure), String.raw`\begin{sidewaysfigure}[tp]
\includegraphics{a.png}
\caption{Rotated figure}\label{fig:rotated}
\end{sidewaysfigure}`);

  const table = importNode(String.raw`\begin{sidewaystable}[tbp]
\centering
\begin{tabular}{ll}a&b\\\end{tabular}
\caption{Rotated table}\label{tab:rotated}
\end{sidewaystable}`);
  assert.equal(table.type, 'table');
  assert.equal(table.attrs.sideways, true);
  assert.equal(table.attrs.floatEnvironment, 'sidewaystable');
  assert.equal(table.attrs.floatSource.open, '\\begin{sidewaystable}[tbp]');

  const doc = documentModel(rotating, [figure, table]);
  const numbers = documentNumbers(doc);
  assert.deepEqual(numbers.labels.map(label => [label.key, label.number]),
    [['fig:rotated', '1'], ['tab:rotated', '1']]);
  assert.deepEqual(buildLofModel(doc).entries.map(entry => [entry.kind, entry.number, entry.text]),
    [['figure', '1', 'Rotated figure']]);
  assert.deepEqual(buildLotModel(doc).entries.map(entry => [entry.kind, entry.number, entry.text]),
    [['table', '1', 'Rotated table']]);

  const notLoaded = importBlocks(String.raw`\begin{sidewaysfigure}[tp]\includegraphics{a.png}\caption{X}\end{sidewaysfigure}`,
    {engine: 'xelatex', environmentDefinitions: definitions(article)})[0];
  assert.equal(notLoaded.type, 'raw');
});

test('E439/E625 starred sideways floats enter the spanning queue and keep their environment', () => {
  const figure = importNode(String.raw`\begin{sidewaysfigure*}[t]
\includegraphics{a.png}
\caption{Wide rotated}\label{fig:wide}
\end{sidewaysfigure*}`);
  assert.equal(figure.attrs.floatStarred, true);
  assert.equal(figure.attrs.floatEnvironment, 'sidewaysfigure*');
  assert.match(serialize(figure), /\\begin\{sidewaysfigure\*\}\[t\]/);

  const table = importNode(String.raw`\begin{sidewaystable*}[b]
\centering
\begin{tabular}{ll}a&b\\\end{tabular}
\caption{Wide rotated table}\label{tab:wide}
\end{sidewaystable*}`);
  assert.equal(table.attrs.floatStarred, true);
  assert.equal(table.attrs.floatEnvironment, 'sidewaystable*');
  assert.match(serialize(table), /\\begin\{sidewaystable\*\}\[b\]/);
});

test('P199/E471/P323 landscape provider, swapped text dimensions and PDF rotation stay distinct', () => {
  const body = '\\begin{landscape}\nLandscape text.\n\\end{landscape}';
  const lscape = importNode(body, `${article}\\usepackage{lscape}\n`);
  assert.equal(lscape.type, 'blockquote');
  assert.equal(lscape.attrs.landscape, true);
  assert.equal(lscape.attrs.landscapeProvider, 'lscape');
  assert.equal(lscape.attrs.landscapePageRotate, null);
  assert.equal(lscape.attrs.landscapeAngle, 90);
  assert.equal(serialize(lscape), body);

  const pdf = importNode(body, `${article}\\usepackage{pdflscape}\n`);
  assert.equal(pdf.attrs.landscapeProvider, 'pdflscape');
  assert.equal(pdf.attrs.landscapePageRotate, 90);

  const none = importBlocks(body, {
    engine: 'xelatex', environmentDefinitions: definitions(article),
  })[0];
  assert.equal(none.type, 'raw');
  assert.equal(serialize(none), body);

  const local = importBlocks(body, {
    engine: 'xelatex',
    environmentDefinitions: definitions(`${article}\\usepackage{lscape}\n\\newenvironment{landscape}{}{}\n`),
  })[0];
  assert.equal(local.type, 'raw');

  const layout = {paperWidth: 612, paperHeight: 792, textWidth: 390, textHeight: 650};
  assert.deepEqual(landscapePageProperties(layout, 'lscape'), {
    orientation: 'landscape', provider: 'lscape', contentAngle: 90, origin: null,
    pageRotate: null, paperWidth: 612, paperHeight: 792, textWidth: 650, textHeight: 390,
  });
  assert.equal(landscapePageProperties(layout, 'pdflscape').pageRotate, 90);
  assert.equal(landscapePageProperties(layout, null), null);

  // The page property enters pagination: landscape has its own page range and
  // the following portrait flow resumes after it.
  const geometry = {pageHeight: 800, pageGap: 20, marginTop: 50, marginBottom: 50};
  const items = [
    {top: 0, height: 100},
    {top: 100, height: 300, forceBreak: 'clear',
      landscape: {provider: 'pdflscape', pageRotate: 90, angle: 90}},
    {top: 400, height: 100, forceBreak: 'clear'},
  ];
  const plan = planPagination(items, geometry);
  assert.equal(plan.pageCount, 3);
  const properties = planPageProperties(items, plan.translations, geometry);
  assert.deepEqual([...properties.entries()].map(([page, entry]) =>
    [page, entry.orientation, entry.pageRotate]), [[1, 'landscape', 90]]);
});
