import test from 'node:test';
import assert from 'node:assert/strict';

import { floatPageStyleFromSource, kernelFloatParameters, planFloatColumn } from '../apps/web/latex/typeset-layout.mjs';
import { importBlocks, serialize } from '../apps/web/src/editor/latex-codec.js';

const geometry = { pageHeight:360, pageGap:20, marginTop:30, marginBottom:30 };
const pitch = geometry.pageHeight + geometry.pageGap;
const pageOf = (plan, index) => Math.floor((plan.positions[index] + .01) / pitch);
const region = (plan, index) => plan.pages.find(page => page.index === index);
const text = (index, height = 10, extra = {}) => ({ index, height, text:true, ...extra });
const float = (index, height, placement, kind = 'figure', extra = {}) =>
  ({ index, height, kind, placement, ...extra });
const forced = (value, height = 0) => ({ index:-1, height, forceBreak:value });

test('consecutive large floats fill separate float pages without reordering', () => {
  const plan = planFloatColumn([
    text(0, 15), float(1, 200, 'tbp'), float(2, 200, 'tbp'), text(3, 15),
  ], { pageHeight:300, pageGap:20, marginTop:30, marginBottom:30 });
  assert.equal(plan.pageCount, 3);
  assert.deepEqual(plan.floatPages, [1, 2]);
  assert.equal(Math.floor((plan.positions[1] + .01) / 320), 1);
  assert.equal(Math.floor((plan.positions[2] + .01) / 320), 2);
  assert.equal(region(plan, 0).floatPage, false);
  assert.deepEqual(region(plan, 0).text, [0, 3]);
  assert.deepEqual(region(plan, 1).text, []);
  assert.equal(region(plan, 1).floatPage, true);
  assert.equal(region(plan, 2).floatPage, true);
  assert.deepEqual(region(plan, 1).bottom, [1]);
  assert.deepEqual(region(plan, 2).bottom, [2]);
});

test('\\topnumber and \\bottomnumber exhaustion defers the excess float', () => {
  const plan = planFloatColumn([
    text(0, 50), float(1, 100, 't'), float(2, 100, 't', 'table'), text(3, 50),
  ], geometry, { topnumber:1, bottomnumber:1, totalnumber:3, topfraction:1, bottomfraction:1, textfraction:0 });
  assert.deepEqual(region(plan, 0).top, [1]);
  assert.equal(region(plan, 0).bottom.length, 0);
  assert.equal(region(plan, 1).floatPage, true);
  assert.deepEqual(region(plan, 1).bottom, [2]);
  assert.equal(pageOf(plan, 2), 1);

  const bottom = planFloatColumn([
    text(0, 50), float(1, 100, 'b'), float(2, 100, 'b', 'table'), text(3, 50),
  ], geometry, { topnumber:1, bottomnumber:1, totalnumber:3, topfraction:1, bottomfraction:1, textfraction:0 });
  assert.deepEqual(region(bottom, 0).bottom, [1]);
  assert.deepEqual(region(bottom, 1).bottom, [2]);
});

test('fraction limits reject floats until they reach a float page', () => {
  const top = planFloatColumn([
    text(0), float(1, 100, 't'), text(2),
  ], geometry, { topfraction:.2, textfraction:0, topnumber:5 });
  assert.deepEqual(region(top, 0).top, []);
  assert.equal(region(top, 1).floatPage, true);

  const textFraction = planFloatColumn([
    float(0, 140, 't'), text(1),
  ], geometry, { topfraction:1, textfraction:.5, topnumber:5 });
  assert.deepEqual(region(textFraction, 0).top, []);
  assert.equal(region(textFraction, 1).floatPage, true);

  const floatPage = planFloatColumn([
    text(0, 50), float(1, 100, 'p'), text(2, 260),
  ], geometry, { floatpagefraction:.8, textfraction:0 });
  assert.deepEqual(floatPage.floatPages, [2]);
  assert.equal(region(floatPage, 2).floatPage, true);
});

test('! ignores the documented float parameters but not the page height', () => {
  const relaxed = planFloatColumn([
    text(0), float(1, 100, '!t'), text(2),
  ], geometry, { topfraction:.1, textfraction:.5, topnumber:2 });
  assert.deepEqual(region(relaxed, 0).top, [1]);

  const noRoom = planFloatColumn([
    float(0, 290, '!t'), text(1),
  ], geometry, { topfraction:.1, textfraction:.5, topnumber:2 });
  assert.deepEqual(region(noRoom, 0).top, []);
  assert.equal(region(noRoom, 1).floatPage, true);

  const counted = planFloatColumn([
    text(0), float(1, 100, '!t'), float(2, 100, '!t', 'table'), text(3),
  ], geometry, { topnumber:1, topfraction:.1, textfraction:0 });
  assert.deepEqual(region(counted, 0).top, [1, 2]);
  assert.equal(counted.pageCount, 1);
});

test('floatpagefraction controls when \\newpage emits a float page', () => {
  const made = planFloatColumn([
    text(0, 50), float(1, 80, 'p'), float(2, 80, 'p', 'table'), forced(true), text(3),
  ], geometry, { floatpagefraction:.5, textfraction:0 });
  assert.equal(region(made, 1).floatPage, true);
  assert.deepEqual(region(made, 1).bottom, [1, 2]);
  assert.equal(pageOf(made, 3), 2);

  const below = planFloatColumn([
    text(0, 50), float(1, 60, 'p'), float(2, 60, 'p', 'table'), forced(true), text(3),
  ], geometry, { floatpagefraction:.5, textfraction:0 });
  assert.deepEqual(below.floatPages, [2]);
  assert.equal(pageOf(below, 3), 1);
});

test('\\clearpage flushes deferred floats before the next text page', () => {
  const cleared = planFloatColumn([
    text(0), float(1, 100, 'p'), forced('clear'), text(2),
  ], geometry, { floatpagefraction:.5, textfraction:0 });
  assert.deepEqual(cleared.floatPages, [1]);
  assert.equal(pageOf(cleared, 1), 1);
  assert.equal(pageOf(cleared, 2), 2);

  const plain = planFloatColumn([
    text(0), float(1, 100, 'p'), forced(true), text(2),
  ], geometry, { floatpagefraction:.5, textfraction:0 });
  assert.deepEqual(plain.floatPages, [2]);
  assert.equal(pageOf(plain, 2), 1);
});

test('per-type deferred queues keep source order across top, bottom and float pages', () => {
  const plan = planFloatColumn([
    text(0), float(1, 100, 'b', 'table'), float(2, 100, 't', 'table'),
    float(3, 100, 't', 'table'), text(4),
  ], geometry, { topnumber:2, bottomnumber:1, totalnumber:3, topfraction:1, bottomfraction:1, textfraction:0 });
  assert.deepEqual(region(plan, 0).bottom, [1]);
  const floatPage = region(plan, 1);
  assert.equal(floatPage.floatPage, true);
  assert.deepEqual(floatPage.bottom, [2, 3]);
  assert.ok(plan.positions[3] > plan.positions[2]);
});

test('an odd-page break inserts the blank page and H stays inline', () => {
  const odd = planFloatColumn([
    text(0), forced('odd'), text(1),
  ], geometry);
  assert.equal(odd.pageCount, 3);
  assert.equal(region(odd, 1).blank, true);
  assert.equal(pageOf(odd, 1), 2);

  const fixed = planFloatColumn([
    text(0), { ...float(1, 50, 'H'), text:false }, text(2),
  ], geometry);
  assert.deepEqual(region(fixed, 0).body, [0, 1, 2]);
  assert.equal(region(fixed, 0).top.length, 0);
  assert.equal(fixed.floatPages.length, 0);
  assert.ok(planOrdered(fixed.positions, [0, 1, 2]));
});

function planOrdered(positions, indices) {
  return indices.every((index, position) => position === 0 || positions[index] >= positions[indices[position - 1]]);
}

test('the route never emits unbounded pages and reports stability', () => {
  const items = Array.from({ length:50 }, (_, index) => float(index, 230, 'p'));
  const plan = planFloatColumn(items, geometry, { floatpagefraction:.5, textfraction:0 });
  assert.equal(plan.nonConvergent, false);
  assert.equal(plan.converged, true);
  assert.equal(plan.pageCount, 50);
  assert.equal(plan.floatPages.length, 50);
  assert.ok(items.every(item => Number.isFinite(plan.positions[item.index])));
});

test('P148 floatpagestyle binds the named style to the float page of its float', () => {
  assert.equal(floatPageStyleFromSource('\\begin{figure}\\emptyfloatpage\\includegraphics{a}\\end{figure}'), 'empty');
  assert.equal(floatPageStyleFromSource(
    '\\begin{figure}\\floatpagestyle{plain}\\floatpagestyle{myfloat}\\end{figure}'), 'myfloat');
  assert.equal(floatPageStyleFromSource('\\begin{figure}[t]\\end{figure}'), null);

  const plan = planFloatColumn([
    { index:0, height:100, kind:'figure', placement:'p', floatPageStyle:'empty' },
    text(1, 20),
  ], geometry, { floatpagefraction:.5, textfraction:0 });
  assert.equal(region(plan, 1).floatPage, true);
  assert.deepEqual(plan.pageStyles, { 1:'empty' });
});

test('floatpagestyle source stays structured and byte exact', () => {
  const figure = String.raw`\begin{figure}[p]
\centering
\emptyfloatpage
\includegraphics[width=3cm]{a.png}
\caption{BIGONE}\label{fig:big1}
\end{figure}`;
  const [figureNode] = importBlocks(figure, { engine:'xelatex' });
  assert.equal(figureNode.type, 'documentImage');
  assert.equal(serialize(figureNode), figure);
  assert.equal(floatPageStyleFromSource(figureNode.attrs.figureSource), 'empty');

  const table = String.raw`\begin{table}[p]
\centering
\floatpagestyle{empty}
\caption{BIGTAB}\label{tab:big}
\begin{tabular}{cc}
a & b \\
\end{tabular}
\end{table}`;
  const [tableNode] = importBlocks(table, { engine:'xelatex' });
  assert.equal(tableNode.type, 'table');
  assert.equal(serialize(tableNode), table);
  assert.match(tableNode.attrs.floatSource.body, /floatpagestyle\{empty\}/);
});
