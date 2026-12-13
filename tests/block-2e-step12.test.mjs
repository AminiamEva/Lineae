import test from 'node:test';
import assert from 'node:assert/strict';

import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {
  floatrowAlignment, floatrowCapbesideSide, floatrowColumns, floatrowConfiguration,
  floatrowFootnoterule, floatrowFootskip, floatrowFrameExtent, floatrowSeparator,
  floatrowSidecapLayout,
} from '../apps/web/latex/floatrow.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLofModel, buildLotModel} from '../apps/web/latex/toc-model.mjs';

const article = '\\documentclass{article}\n';
const floatrow = options => `${article}\\usepackage{graphicx}\n\\usepackage${options}{floatrow}\n`;
const definitions = preamble => parseEnvironmentDefinitions(preamble);
const importNode = (source, preamble) => {
  const nodes = importBlocks(source, {
    engine: 'xelatex', environmentDefinitions: definitions(preamble),
  });
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};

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

test('P160 floatrow defaults keep the package defaults and TeX expressions', () => {
  const config = floatrowConfiguration(floatrow(''));
  assert.equal(config.loaded, true);
  assert.deepEqual([
    config.style, config.capposition, config.captionskip, config.footskip,
    config.footnoterule, config.floatrowsep, config.capbesidesep,
    config.capbesideposition.horizontal, config.capbesideposition.vertical,
    config.facing, config.floatHaslist, config.doublefloataswide,
    config.margins, config.objectset, config.capbesideframe,
  ], ['plain', 'below', '10pt', '\\skip\\footins', 'normal', 'columnsep', 'columnsep',
    'left', 'bottom', false, false, false, 'centering', 'centering', false]);
  assert.equal(floatrowFootskip(config.footskip, {footins: 12}).factor, 1);
  assert.equal(floatrowSeparator(config.floatrowsep, {em: 10, columnsep: 30}).px, 30);
});

test('P416 keeps every authored value and facing parity without fixed footskip pixels', () => {
  const config = floatrowConfiguration(floatrow(
    '[font=small,captionskip=5pt,footskip=.5\\skip\\footins,footnoterule=fullsize,' +
    'floatrowsep=qquad,capbesidesep=quad,capbesideposition=inside,facing=yes,' +
    'floatHaslist=yes,doublefloataswide=yes]'));
  assert.equal(config.font.size, 'small');
  assert.equal(config.captionskip, '5pt');
  assert.equal(config.footskip, '.5\\skip\\footins');
  assert.equal(floatrowFootskip(config.footskip, {footins: 12}).factor, 0.5);
  assert.equal(floatrowFootskip(config.footskip, {footins: 12}).px, 6);
  assert.equal(config.footnoterule, 'fullsize');
  assert.equal(config.floatrowsep, 'qquad');
  assert.equal(config.capbesidesep, 'quad');
  assert.deepEqual(config.capbesideposition, {horizontal: 'inside', vertical: 'bottom'});
  assert.equal(config.facing, true);
  assert.equal(config.floatHaslist, true);
  assert.equal(config.doublefloataswide, true);
  assert.equal(floatrowCapbesideSide(config, {twoside: true, oddPage: true}), 'left');
  assert.equal(floatrowCapbesideSide(config, {twoside: true, oddPage: false}), 'right');
  // facing only applies to twoside; inside then behaves like left.
  assert.equal(floatrowCapbesideSide(config, {twoside: false, oddPage: false}), 'left');
  assert.equal(floatrowSeparator(config.floatrowsep, {em: 10}).px, 20);
  assert.equal(floatrowSeparator(config.capbesidesep, {em: 10}).px, 10);
  assert.equal(floatrowFootnoterule(config, {columnWidth: 390, textWidth: 500}).width, 500);
  assert.equal(floatrowColumns(config, {columns: 4, textWidth: 420, em: 10}).columnWidth, 90);
});

test('P792-P798 read the literal floatrow option sets exactly', () => {
  const p792 = floatrowConfiguration(floatrow(
    '[font={small,sf},footskip=.5\\skip\\footins,footnoterule=limited,captionskip=5pt,' +
    'margins=raggedright,objectset=raggedright,capbesidesep=qquad,floatrowsep=quad,' +
    'capbesideposition=inside,facing=yes]'));
  assert.deepEqual([p792.font.size, p792.font.family], ['small', 'sans']);
  assert.deepEqual([p792.footnoterule, p792.captionskip, p792.margins, p792.objectset],
    ['limited', '5pt', 'raggedright', 'raggedright']);
  assert.deepEqual([p792.capbesidesep, p792.floatrowsep, p792.facing],
    ['qquad', 'quad', true]);
  assert.equal(floatrowAlignment(p792, 'object'), 'left');

  const p793 = floatrowConfiguration(floatrow('[font=small,captionskip=5pt,capbesideframe=yes]'));
  assert.deepEqual([p793.font.size, p793.captionskip, p793.capbesideframe], ['small', '5pt', true]);
  assert.ok(floatrowFrameExtent().horizontal > 0);

  const p794 = floatrowConfiguration(floatrow(
    '[font=small,footskip=.5\\skip\\footins,capbesidesep=quad,floatrowsep=quad]'));
  assert.deepEqual([p794.font.size, p794.footskip, p794.capbesidesep, p794.floatrowsep],
    ['small', '.5\\skip\\footins', 'quad', 'quad']);

  const p795 = floatrowConfiguration(floatrow(
    '[font=small,footskip=.65\\skip\\footins,capbesideposition=inside,footnoterule=limited,' +
    'margins=centering,captionskip=5pt,facing=yes,capbesidesep=quad,floatrowsep=quad]'));
  assert.equal(p795.footskip, '.65\\skip\\footins');
  assert.equal(floatrowFootskip(p795.footskip, {footins: 20}).factor, 0.65);
  assert.equal(floatrowFootskip(p795.footskip, {footins: 20}).px, 13);
  assert.deepEqual([p795.footnoterule, p795.margins, p795.captionskip, p795.facing,
    p795.capbesidesep, p795.floatrowsep],
  ['limited', 'centering', '5pt', true, 'quad', 'quad']);

  const p796 = floatrowConfiguration(floatrow('[font=small,style=plaintop,captionskip=5pt]'));
  assert.deepEqual([p796.style, p796.capposition, p796.captionskip], ['plaintop', 'above', '5pt']);

  const p797 = floatrowConfiguration(floatrow('[footskip=4pt,objectset=centering]'));
  assert.equal(p797.footskip, '4pt');
  assert.equal(floatrowFootskip(p797.footskip).kind, 'length');
  assert.equal(p797.objectset, 'centering');

  const p798 = floatrowConfiguration(floatrow('[footskip=4pt,objectset=centering,capbesidesep=quad]'));
  assert.deepEqual([p798.footskip, p798.objectset, p798.capbesidesep], ['4pt', 'centering', 'quad']);
});

test('E147 floatrow rows keep independent counters and LOF entries', () => {
  const preamble = floatrow('');
  const source = String.raw`\begin{figure}[htbp]
\centering
\begin{floatrow}[2]
\ffigbox[0.45\textwidth]{\caption{Left 中文 English}\label{fig:left}}{\includegraphics[width=3cm]{a.png}}
\ffigbox[0.45\textwidth]{\caption{Right English}\label{fig:right}}{\includegraphics[width=3cm]{b.png}}
\end{floatrow}
\end{figure}`;
  const node = importNode(source, preamble);
  assert.equal(node.type, 'subfigures');
  assert.equal(node.attrs.floatRow, true);
  assert.equal(node.attrs.subfloatRow, false);
  assert.equal(node.attrs.floatRowIndependent, true);
  assert.equal(node.attrs.floatRowColumns, 2);
  assert.equal(node.content.length, 2);
  assert.deepEqual(node.content.map(child => child.attrs.caption), ['Left 中文 English', 'Right English']);
  assert.deepEqual(node.content.map(child => child.attrs.label), ['fig:left', 'fig:right']);
  assert.equal(serialize(node), source);

  const doc = documentModel(preamble, [node]);
  const numbers = documentNumbers(doc);
  assert.deepEqual(numbers.labels.map(label => [label.key, label.number]),
    [['fig:left', '1'], ['fig:right', '2']]);
  assert.deepEqual(buildLofModel(doc).entries.map(entry => [entry.number, entry.text]),
    [['1', 'Left 中文 English'], ['2', 'Right English']]);

  const extraSource = String.raw`\begin{figure}[h]
\begin{floatrow}[1]
\ffigbox[0.4\textwidth][3cm][t]{\caption{Tall}\label{fig:tall}}{\includegraphics[width=3cm]{a.png}}
\end{floatrow}
\end{figure}`;
  const extra = importNode(extraSource, preamble);
  assert.deepEqual(extra.content[0].attrs.floatRowOptions, ['3cm', 't']);
  extra.content[0].attrs.caption = 'Edited tall';
  assert.match(serialize(extra),
    /\\ffigbox\[0\.4\\textwidth\]\[3cm\]\[t\]\{\\caption\{Edited tall\}/);
});

test('E149 subfloatrow children use the existing subfigure counters and refs', () => {
  const preamble = `${floatrow('')}\\usepackage{subfig}\n`;
  const source = String.raw`\begin{figure}[h]
\begin{subfloatrow}[2]
\subfloat[One]{\includegraphics[width=2cm]{a.png}\label{fig:a}}
\subfloat[Two]{\includegraphics[width=2cm]{b.png}\label{fig:b}}
\end{subfloatrow}
\caption{Group 中文}\label{fig:group}
\end{figure}`;
  const node = importNode(source, preamble);
  assert.equal(node.attrs.floatRow, true);
  assert.equal(node.attrs.subfloatRow, true);
  assert.equal(node.attrs.floatRowIndependent, false);
  assert.equal(node.content.length, 2);
  assert.equal(serialize(node), source);

  const doc = documentModel(preamble, [node]);
  const numbers = documentNumbers(doc);
  assert.deepEqual(numbers.labels.map(label => [label.key, label.number]),
    [['fig:group', '1'], ['fig:a', '1a'], ['fig:b', '1b']]);
});

test('E128/E538 beside captions become floatrow side boxes and stay byte-identical', () => {
  for (const [name, source] of [
    ['captionbeside', String.raw`\begin{figure}[h]
\begin{captionbeside}[Short]{Side 中文 English\label{fig:side}}[l]
\centering
\includegraphics[width=3cm]{a.png}
\end{captionbeside}
\end{figure}`],
    ['sidecaption', String.raw`\begin{figure}[h]
\begin{sidecaption}{Side 中文 English}[fig:side]
\centering
\includegraphics[width=3cm]{a.png}
\end{sidecaption}
\end{figure}`],
  ]) {
    const node = importNode(source, floatrow(''));
    assert.equal(node.type, 'documentImage', name);
    assert.equal(node.attrs.sidecap, true, name);
    assert.equal(node.attrs.sidecapProvider, 'floatrow', name);
    assert.equal(node.attrs.sidecapEnvironment, name, name);
    assert.equal(node.attrs.caption, 'Side 中文 English', name);
    assert.equal(node.attrs.label, 'fig:side', name);
    assert.equal(serialize(node), source, name);
  }
  const config = floatrowConfiguration(floatrow('[capbesideposition=inside,facing=yes,capbesidesep=quad]'));
  const odd = floatrowSidecapLayout(config, {twoside: true, oddPage: true, textWidth: 390,
    columnWidth: 390, objectWidth: 200, relWidth: 1, em: 10});
  const even = floatrowSidecapLayout(config, {twoside: true, oddPage: false, textWidth: 390,
    columnWidth: 390, objectWidth: 200, relWidth: 1, em: 10});
  assert.equal(odd.captionSide, 'left');
  assert.equal(even.captionSide, 'right');
  assert.equal(odd.separation, 10);
});

test('unsupported floatfoot, dynamic setup and undeclared floatrow stay Raw', () => {
  const preamble = floatrow('');
  const floatfoot = String.raw`\begin{figure}[h]
\begin{floatrow}[1]
\ffigbox{\caption{With foot}\floatfoot{explication}}{\includegraphics{a.png}}
\end{floatrow}
\end{figure}`;
  const raw = importNode(floatfoot, preamble);
  assert.equal(raw.type, 'raw');
  assert.equal(serialize(raw), floatfoot);

  const dynamic = floatrowConfiguration(floatrow('[style=\\mystyle]'));
  assert.equal(dynamic.opaque, true);
  const unknown = floatrowConfiguration(floatrow('[notAKey=1]'));
  assert.equal(unknown.opaque, true);
  const setup = floatrowConfiguration(`${floatrow('')}\\floatsetup[figure]{style=Boxed}\\n`);
  assert.equal(setup.opaque, true);
  const dynamicSetup = floatrowConfiguration(`${floatrow('')}\\floatsetup{font=\\foo}\\n`);
  assert.equal(dynamicSetup.opaque, true);

  const notLoaded = importBlocks(floatfoot, {
    engine: 'xelatex', environmentDefinitions: definitions(article),
  })[0];
  assert.equal(notLoaded.type, 'raw');

  const local = importBlocks(floatfoot, {
    engine: 'xelatex',
    environmentDefinitions: definitions(`${preamble}\\newenvironment{floatrow}{}{}\n`),
  })[0];
  assert.equal(local.type, 'raw');
});

test('floatrow configuration leaves table rows Raw instead of flattening them', () => {
  const source = String.raw`\begin{table}[h]
\begin{floatrow}[2]
\ttabbox{\begin{tabular}{l}A\\\end{tabular}}{\caption{One}}
\ttabbox{\begin{tabular}{l}B\\\end{tabular}}{\caption{Two}}
\end{floatrow}
\end{table}`;
  const node = importNode(source, floatrow(''));
  assert.equal(node.type, 'raw');
  assert.equal(serialize(node), source);
  assert.deepEqual(buildLotModel(documentModel(floatrow(''), [])).entries, []);
});
