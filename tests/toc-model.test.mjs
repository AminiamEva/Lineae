import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTocModel, buildLofModel, buildLotModel, pageIndexAtSourcePosition } from '../apps/web/latex/toc-model.mjs';
import { counterProfile } from '../apps/web/latex/counter-profile.mjs';
import { importBlocks } from '../apps/web/latex/blocks.mjs';
import { serialize } from '../apps/web/src/editor/latex-codec.js';

function fakeDoc(preamble, nodes) {
  return {
    attrs: { layoutPreamble: preamble },
    descendants(callback) {
      nodes.forEach((node, index) => callback({
        type: { name: node.type },
        attrs: node.attrs || {},
        textContent: node.text || '',
        nodeSize: 1,
      }, index + 1));
    },
  };
}
const heading = (command, text, attrs = {}) => ({
  type: 'heading',
  attrs: { command, level: { part: 1, chapter: 1, section: 1, subsection: 2, subsubsection: 3 }[command], ...attrs },
  text,
});
const raw = source => ({ type: 'raw', attrs: { source } });
const ARTICLE = '\\documentclass{article}';

test('TOC model filters automatic entries by tocdepth and keeps source order', () => {
  const doc = fakeDoc(`${ARTICLE}\\setcounter{tocdepth}{1}`, [
    heading('section', '第一节'),
    heading('subsection', '隐藏小节'),
    heading('section', '星号节', { numbered: false }),
    raw('\\addcontentsline{toc}{section}{显式目录项}'),
  ]);
  const { entries, diagnostics } = buildTocModel(doc);
  assert.deepEqual(entries.map(entry => entry.tocText), ['第一节', '显式目录项']);
  assert.deepEqual(entries.map(entry => entry.explicit), [false, true]);
  assert.deepEqual(diagnostics, []);
});

test('short titles and numberline entries are preserved; addtocontents stays source-only', () => {
  const doc = fakeDoc(ARTICLE, [
    heading('section', '正文长标题', { shortTitle: '短标题' }),
    raw('\\addcontentsline{toc}{section}{\\numberline{9}编号项}'),
    raw('\\addtocontents{toc}{\\protect\\contentsline{section}{注入}}'),
  ]);
  const { entries, contents, diagnostics } = buildTocModel(doc);
  assert.equal(entries[0].tocText, '短标题');
  assert.equal(entries[1].number, '9');
  assert.equal(entries[1].tocText, '编号项');
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(contents.map(item => [item.file, item.body]), [['toc', '\\protect\\contentsline{section}{注入}']]);
});

const figure = (attrs = {}) => ({
  type: 'documentImage',
  attrs: { caption: 'Long figure caption', captionShort: 'Short figure', captionEnabled: true, captionNumbered: true, label: 'fig:a', ...attrs },
});
const table = (attrs = {}) => ({
  type: 'table',
  attrs: { caption: 'Long table caption', shortCaption: 'Short table', captionEnabled: true, captionNumbered: true, label: 'tab:a', ...attrs },
});

test('LOF/LOT model uses captions, short captions, 1E numbers and anchors', () => {
  const doc = fakeDoc('\\documentclass{article}', [
    figure(),
    table(),
    figure({ caption: 'Second figure', captionShort: null }),
    table({ caption: 'Second table', shortCaption: null }),
  ]);
  const lof = buildLofModel(doc);
  assert.deepEqual(lof.entries.map(entry => entry.tocText), ['Short figure', 'Second figure']);
  assert.deepEqual(lof.entries.map(entry => entry.number), ['1', '2']);
  assert.deepEqual(lof.entries.map(entry => entry.anchor), ['figure.1', 'figure.2']);
  assert.deepEqual(lof.entries.map(entry => entry.label), ['fig:a', 'fig:a']);
  assert.ok(lof.entries.every(entry => entry.kind === 'figure' && entry.source === 'caption'));
  const lot = buildLotModel(doc);
  assert.deepEqual(lot.entries.map(entry => entry.tocText), ['Short table', 'Second table']);
  assert.deepEqual(lot.entries.map(entry => entry.anchor), ['table.1', 'table.2']);
});

test('LOF/LOT explicit entries, manual contents and appendix are tracked', () => {
  const doc = fakeDoc('\\documentclass{book}', [
    figure(),
    table(),
    raw('\\addcontentsline{lof}{figure}{\\numberline{7}手工插图}'),
    raw('\\addcontentsline{lot}{table}{手工表格}'),
    raw('\\addtocontents{lof}{\\protect\\contentsline{figure}{注入}}'),
    { type: 'appendixStart' },
    figure({ caption: '附录图', captionShort: null }),
  ]);
  const lof = buildLofModel(doc);
  assert.deepEqual(lof.entries.map(entry => entry.tocText), ['Short figure', '手工插图', '附录图']);
  assert.equal(lof.entries[1].number, '7');
  assert.equal(lof.entries[1].explicit, true);
  assert.deepEqual(lof.entries.map(entry => entry.appendix), [false, false, true]);
  assert.deepEqual(lof.diagnostics, []);
  assert.deepEqual(lof.contents.map(item => [item.file, item.body]), [['lof', '\\protect\\contentsline{figure}{注入}']]);
  const lot = buildLotModel(doc);
  assert.deepEqual(lot.entries.map(entry => entry.tocText), ['Short table', '手工表格']);
  assert.deepEqual(lot.entries.map(entry => entry.appendix), [false, false]);
});

test('LOF/LOT depth filters suppress automatic and explicit entries', () => {
  const doc = fakeDoc('\\documentclass{article}\\setcounter{lofdepth}{0}\\setcounter{lotdepth}{0}', [
    figure(),
    table(),
    raw('\\addcontentsline{lof}{figure}{\\numberline{7}手工插图}'),
    raw('\\addcontentsline{lot}{table}{手工表格}'),
  ]);
  assert.deepEqual(buildLofModel(doc).entries, []);
  assert.deepEqual(buildLotModel(doc).entries, []);
});

test('body lofdepth/lotdepth directives filter later automatic entries', () => {
  const doc = fakeDoc('\\documentclass{article}', [
    figure(),
    { type: 'counterDirective', attrs: { latex: '\\setcounter{lofdepth}{0}' } },
    figure({ caption: 'Hidden figure' }),
  ]);
  assert.deepEqual(buildLofModel(doc).entries.map(entry => entry.tocText), ['Short figure']);
});

test('starred captions stay out of LOF/LOT while manual entries remain', () => {
  const doc = fakeDoc('\\documentclass{article}', [
    figure({ captionNumbered: false }),
    table({ captionStarred: true }),
    raw('\\addcontentsline{lof}{figure}{\\numberline{1}Manual figure}'),
  ]);
  assert.deepEqual(buildLofModel(doc).entries.map(entry => entry.tocText), ['Manual figure']);
  assert.deepEqual(buildLotModel(doc).entries, []);
});

test('counter profile reads lofdepth/lotdepth with standard defaults', () => {
  assert.equal(counterProfile('\\documentclass{article}').lofdepth, 1);
  assert.equal(counterProfile('\\documentclass{article}').lotdepth, 1);
  const profile = counterProfile('\\documentclass{article}\n\\setcounter{lofdepth}{2}\n\\setcounter{lotdepth}{0}');
  assert.equal(profile.lofdepth, 2);
  assert.equal(profile.lotdepth, 0);
});

test('list commands round-trip and manual list entries stay Raw', () => {
  for (const [command, type] of [['\\tableofcontents', 'tableOfContents'], ['\\listoffigures', 'listOfFigures'], ['\\listoftables', 'listOfTables']]) {
    const [node] = importBlocks(command);
    assert.equal(node.type, type);
    assert.equal(serialize(node).trim(), command);
  }
  const manual = '\\addcontentsline{lof}{figure}{\\numberline{3}Manual}';
  const [rawNode] = importBlocks(manual);
  assert.equal(rawNode.type, 'raw');
  assert.equal(serialize(rawNode), manual);
});

test('appendix and matter are tracked for automatic and explicit entries', () => {
  const doc = fakeDoc('\\documentclass{book}', [
    { type: 'matterStart', attrs: { matter: 'front' } },
    heading('chapter', '前言'),
    { type: 'matterStart', attrs: { matter: 'main' } },
    heading('chapter', '正文'),
    { type: 'appendixStart' },
    heading('chapter', '附录'),
    raw('\\addcontentsline{toc}{section}{附录显式}'),
  ]);
  const { entries } = buildTocModel(doc);
  // Unstarred front-matter chapters still write a TOC line without a number
  // (book.cls \@chapter, memoir.cls:3033-3037).
  assert.deepEqual(entries.map(entry => entry.tocText), ['前言', '正文', '附录', '附录显式']);
  assert.equal(entries[0].matter, 'front');
  assert.equal(entries[0].number, '');
  assert.equal(entries[1].matter, 'main');
  assert.equal(entries[2].appendix, true);
  assert.equal(entries[3].appendix, true);
});

test('a tocdepth directive inside the body filters later automatic entries', () => {
  const doc = fakeDoc('\\documentclass{book}', [
    heading('chapter', '章'),
    { type: 'counterDirective', attrs: { latex: '\\setcounter{tocdepth}{1}' } },
    heading('section', '节'),
    heading('subsection', '小节'),
  ]);
  const { entries } = buildTocModel(doc);
  assert.deepEqual(entries.map(entry => entry.tocText), ['章', '节']);
});

test('pageIndexAtSourcePosition never falls back to a row index', () => {
  const page = { getAttribute: name => name === 'data-page-index' ? '2' : null };
  const view = {
    nodeDOM: () => ({ closest: selector => selector === '[data-page-index]' ? page : null }),
    dom: {},
  };
  assert.equal(pageIndexAtSourcePosition(view, 10), 2);
  assert.equal(pageIndexAtSourcePosition({ nodeDOM: () => null, dom: { querySelector: () => null } }, 10), null);
});
