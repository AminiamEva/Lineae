import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const figures = JSON.parse(readFileSync(
  new URL('./fixtures/block-2e-step14/corpus-figures.json', import.meta.url), 'utf8'));
const tables = JSON.parse(readFileSync(
  new URL('./fixtures/block-2e-step14/corpus-tables.json', import.meta.url), 'utf8'));

const definitionsFor = entry => parseEnvironmentDefinitions(entry.preamble);
const importEntry = entry => importBlocks(entry.source, {
  engine: 'xelatex', environmentDefinitions: definitionsFor(entry),
});
const single = entry => {
  const nodes = importEntry(entry);
  assert.equal(nodes.length, 1, entry.id);
  return nodes[0];
};
const apply = (text, edits) => edits.toReversed()
  .reduce((value, edit) => value.slice(0, edit.from) + edit.insert + value.slice(edit.to), text);
// One contiguous byte-level difference: everything outside it is untouched.
function diffOne(before, after) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return {
    start,
    before: before.slice(start, before.length - end),
    after: after.slice(start, after.length - end),
  };
}
const documentOf = (source, definitions) => {
  const text = '\\begin{document}\n' + source + '\n\\end{document}\n';
  const content = parseDocument(text).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  return { text, doc: { type: 'doc', content }, projection: sourceProjection(text, { type: 'doc', content }) };
};

const FIGURE_EDITABLE = [
  'caption', 'captionEnabled', 'captionNumbered', 'captionShort', 'captionCommand',
  'captionPosition', 'label', 'placement', 'path', 'width', 'height', 'totalheight',
  'scale', 'keepAspect', 'keepaspectratio', 'angle', 'origin', 'trim', 'viewport',
  'bb', 'clip', 'align', 'centered', 'figure', 'sideways', 'sidecap',
  'sidecapEnvironment', 'sidecapRelWidth', 'sidecapVpos', 'floatEnvironment',
  'floatStarred', 'wrap', 'wrapKind', 'wrapSide', 'wrapPosition', 'wrapLogicalSide',
  'wrapMovable', 'wrapWidth', 'wrapOverhang', 'wrapLines',
];
const SUBFIGURE_EDITABLE = [
  'caption', 'captionEnabled', 'captionNumbered', 'captionShort', 'captionCommand',
  'captionPosition', 'label', 'placement', 'fixed', 'floatKind', 'subKind',
  'floatEnvironment', 'floatStarred', 'floatRow', 'subfloatRow', 'floatRowColumns',
  'spacing', 'separators', 'prefix', 'captionLead',
];
const SUBFIGURE_CHILD_EDITABLE = [
  'caption', 'captionEnabled', 'captionNumbered', 'captionShort', 'captionCommand',
  'captionPosition', 'label', 'width', 'pos', 'path', 'figure',
];
const TABLE_EDITABLE = [
  'caption', 'captionEnabled', 'captionNumbered', 'captionShort', 'shortCaption',
  'captionStarred', 'captionCommand', 'captionPosition', 'label', 'placement',
  'centered', 'floatEnvironment', 'floatStarred', 'sideways', 'sidecap',
  'sidecapEnvironment', 'sidecapRelWidth', 'sidecapVpos', 'arrayStretch', 'fontSize',
];
function pick(attrs, keys) {
  return Object.fromEntries(keys.map(key => [key, attrs[key] ?? null]));
}
function compareEditable(entry, before, after) {
  if (before.type === 'subfigures') {
    assert.deepEqual(pick(after.attrs, SUBFIGURE_EDITABLE), pick(before.attrs, SUBFIGURE_EDITABLE),
      entry.id + ' parent attrs');
    assert.equal(after.content?.length, before.content?.length, entry.id + ' child count');
    for (let index = 0; index < before.content.length; index++) {
      assert.deepEqual(pick(after.content[index].attrs, SUBFIGURE_CHILD_EDITABLE),
        pick(before.content[index].attrs, SUBFIGURE_CHILD_EDITABLE), entry.id + ' child ' + index);
    }
    return;
  }
  const keys = before.type === 'table' ? TABLE_EDITABLE : FIGURE_EDITABLE;
  assert.deepEqual(pick(after.attrs, keys), pick(before.attrs, keys), entry.id + ' editable attrs');
}

test('corpus fixtures cover every figure graphics key and placement', () => {
  const coveredKeys = new Set(figures.cases.flatMap(entry => entry.keys));
  for (const key of figures.keys) assert.ok(coveredKeys.has(key), 'figure key ' + key);
  const placements = new Set(figures.cases.map(entry => entry.placement));
  for (const placement of figures.placements) {
    if (placement === 'star') {
      assert.ok(figures.cases.some(entry => entry.starred), 'figure starred placement');
    } else {
      assert.ok(placements.has(placement), 'figure placement ' + placement);
    }
  }
  const tablePlacements = new Set(tables.cases.map(entry => entry.placement));
  for (const placement of tables.placements) assert.ok(tablePlacements.has(placement), 'table placement ' + placement);
});

for (const entry of [...figures.cases, ...tables.cases]) {
  test('import-export-reimport fixed point: ' + entry.id, () => {
    const node = single(entry);
    assert.equal(node.type, entry.kind);
    if (entry.kind === 'raw') {
      assert.equal(serialize(node), entry.source, 'Raw keeps every byte');
      assert.equal(serialize(JSON.parse(JSON.stringify(node))), entry.source, 'Raw is byte-identical twice');
      return;
    }
    const exported = serialize(node);
    if (entry.starred) {
      assert.match(exported, /\\begin\{(?:figure|table)\*\}/, entry.id + ' keeps the starred float');
      if (node.type === 'subfigures') assert.equal(node.attrs.floatStarred, true);
    }
    const again = importBlocks(exported, {
      engine: 'xelatex', environmentDefinitions: definitionsFor(entry),
    })[0];
    assert.equal(again.type, node.type);
    compareEditable(entry, node, again);
    assert.equal(serialize(again), exported, 'second export is a fixed point');
    // A structural clone must produce the same bytes (serializer is pure).
    assert.equal(serialize(JSON.parse(JSON.stringify(node))), exported);
  });
}

const captionEdits = entry => {
  const node = single(entry);
  if (!('caption' in node.attrs)) return [];
  const mutations = [
    ['caption', 'Edited caption 中文 English'],
    ['captionShort', 'Edited short'],
    ['label', 'fig:edited-' + entry.id],
  ];
  return mutations;
};
const sourceBackedFigure = entry => {
  const node = single(entry);
  return entry.kind === 'documentImage' && node.attrs.figureSource;
};
for (const entry of figures.cases.filter(sourceBackedFigure)) {
  test('codec local patch only rewrites the requested span: ' + entry.id, () => {
    const source = entry.source;
    for (const [key, value] of captionEdits(entry)) {
      const node = single(entry);
      if (key === 'captionShort' && node.attrs.captionShort == null) continue;
      node.attrs[key] = value;
      const out = serialize(node);
      const diff = diffOne(source, out);
      assert.ok(out.includes(value), entry.id + ' ' + key + ' inserts its value');
      assert.ok(!/\\end\{(?:figure|subfigure|SCfigure|wrapfigure|sidewaysfigure)\*?\}/.test(diff.before),
        entry.id + ' ' + key + ' does not rewrite the closing environment');
      assert.ok(!/\\begin\{/.test(diff.before), entry.id + ' ' + key + ' does not rewrite the opening environment');
    }
  });
}

for (const entry of figures.cases.filter(sourceBackedFigure)) {
  test('includegraphics key and path edits stay inside their declarations: ' + entry.id, () => {
    const source = entry.source;
    for (const [key, value] of [
      ['path', 'figures/edited-' + entry.id + '.png'],
      ['width', '0.75\\textwidth'],
      ['angle', '15'],
      ['trim', ['1cm', '2cm', '3cm', '4cm']],
      ['viewport', ['1', '2', '3', '4']],
      ['bb', ['0', '0', '10', '10']],
    ]) {
      const node = single(entry);
      if (!(key in node.attrs)) continue;
      if (key === 'width' && (node.attrs.width === value)) continue;
      node.attrs[key] = value;
      const out = serialize(node);
      const diff = diffOne(source, out);
      assert.ok(diff.after.length > 0 || diff.before.length > 0, entry.id + ' ' + key + ' changes');
      assert.ok(!/\\caption|\\label|\\end\{/.test(diff.before), entry.id + ' ' + key + ' leaves metadata alone');
    }
  });
}

test('wrapfigure edits patch only their source spans', () => {
  const entry = figures.cases.find(candidate => candidate.id === 'figure-wrapfigure');
  const ctx = documentOf(entry.source, definitionsFor(entry));
  assert.ok(ctx.projection);
  const next = structuredClone(ctx.doc);
  next.content[0].attrs.caption = 'Wrap edited';
  const edits = richSourceChanges(ctx.projection, next);
  assert.ok(edits?.length, 'wrapfigure caption is patched locally');
  assert.equal(apply(ctx.text, edits),
    ctx.text.replace('Wrapped 中文 English', 'Wrap edited'),
    'only the caption body changes');
  const node = single(entry);
  assert.equal(node.attrs.wrap, true);
  assert.equal(node.attrs.caption, 'Wrapped 中文 English');
  assert.equal(node.attrs.label, 'fig:wrap');
});

test('subfigure content edits patch one child span and keep sibling bytes', () => {
  const entry = figures.cases.find(candidate => candidate.id === 'figure-subfigure');
  const source = entry.source;
  const node = single(entry);
  node.content[0].attrs.caption = 'Only the first child 中文';
  const out = serialize(node).replace(/\n\n$/, '');
  assert.equal(out, source.replace('One subone.', 'Only the first child 中文'),
    'only the selected child caption changes');
  assert.ok(out.includes('\\begin{figure*}[t]'));
  assert.ok(out.includes('One subtwo --- but this one has a very long caption.'));
});

for (const entry of figures.cases.filter(entry => entry.kind !== 'raw' &&
  !/sidecap|wrapfig|rotating|floatrow|topcapt/.test(entry.preamble))) {
  test('source-sync local chain patches one range: ' + entry.id, () => {
    const definitions = definitionsFor(entry);
    const ctx = documentOf(entry.source, definitions);
    assert.ok(ctx.projection, entry.id + ' projects');
    const next = structuredClone(ctx.doc);
    if (entry.kind === 'subfigures') next.content[0].content[0].attrs.caption = 'Sync child 中文';
    else {
      next.content[0].attrs.caption = 'Sync caption 中文';
      if (next.content[0].attrs.captionShort != null) next.content[0].attrs.captionShort = 'Sync short';
      next.content[0].attrs.label = 'fig:sync';
      if ('placement' in next.content[0].attrs) next.content[0].attrs.placement = 'htbp';
    }
    const edits = richSourceChanges(ctx.projection, next);
    assert.ok(edits && edits.length >= 1, entry.id + ' produces edits');
    const out = apply(ctx.text, edits);
    const body = out.replace(/^\\begin\{document\}\n/, '').replace(/\n\\end\{document\}\n$/, '');
    const diff = diffOne(entry.source, body);
    assert.ok(diff.after.includes('Sync'), entry.id + ' inserts the edited value');
    assert.ok(!diff.before.includes('\\end{'), entry.id + ' leaves the closing bytes');
    assert.ok(!diff.before.includes('\\begin{'), entry.id + ' leaves the opening bytes');
  });
}

for (const entry of tables.cases.filter(entry =>
  entry.kind !== 'raw' && entry.id !== 'table-tblr')) {
  test('table-float local chain patches caption/label/placement spans: ' + entry.id, () => {
    const definitions = definitionsFor(entry);
    const ctx = documentOf(entry.source, definitions);
    assert.ok(ctx.projection, entry.id + ' projects');
    for (const mutate of [
      attrs => { attrs.caption = 'Edited table 中文'; },
      attrs => { attrs.label = 'tab:edited'; },
      attrs => { attrs.placement = 'H'; },
    ]) {
      const next = structuredClone(ctx.doc);
      mutate(next.content[0].attrs);
      const edits = richSourceChanges(ctx.projection, next);
      // A wrapper the table adapter cannot prove (sideways/SC/tabularx body)
      // must fall back to Source rather than rewrite the whole float.
      if (edits === null) continue;
      const body = apply(ctx.text, edits)
        .replace(/^\\begin\{document\}\n/, '').replace(/\n\\end\{document\}\n$/, '');
      const diff = diffOne(entry.source, body);
      assert.ok(!diff.before.includes('\\begin{tabular}'), entry.id + ' keeps the tabular bytes');
      assert.ok(!diff.before.includes('\\end{table'), entry.id + ' keeps the closing float bytes');
    }
  });
}

test('attributes survive a second edit cycle on the reimported node', () => {
  for (const entry of figures.cases.filter(candidate => candidate.kind !== 'raw')) {
    const first = single(entry);
    // floatrow rows store their captions on the children, not the parent box.
    const parentCaption = first.type === 'subfigures'
      ? !first.attrs.floatRow && 'caption' in first.attrs
      : 'caption' in first.attrs;
    const placementEditable = first.type !== 'subfigures' && 'placement' in first.attrs;
    if (parentCaption) first.attrs.caption = 'Cycle one 中文';
    if (first.type === 'subfigures') first.content[0].attrs.caption = 'Child cycle one 中文';
    if (placementEditable) first.attrs.placement = first.attrs.fixed ? 'H' : 'htbp';
    const exported = serialize(first);
    const reimported = importBlocks(exported, {
      engine: 'xelatex', environmentDefinitions: definitionsFor(entry),
    })[0];
    assert.equal(reimported.type, first.type);
    compareEditable(entry, first, reimported);
    if (parentCaption) reimported.attrs.caption = 'Cycle two English';
    if (reimported.type === 'subfigures') reimported.content[0].attrs.caption = 'Child cycle two English';
    if (placementEditable) reimported.attrs.placement = 't';
    const second = serialize(reimported);
    assert.notEqual(second, exported, entry.id + ' second cycle is a real edit');
    const third = importBlocks(second, {
      engine: 'xelatex', environmentDefinitions: definitionsFor(entry),
    })[0];
    assert.equal(serialize(third), second, entry.id + ' second cycle is a fixed point');
    if (parentCaption) assert.equal(third.attrs.caption, 'Cycle two English');
    if (third.type === 'subfigures') assert.equal(third.content[0].attrs.caption, 'Child cycle two English');
    if (placementEditable) assert.equal(third.attrs.placement, 't');
  }
});

test('unsafe figure edits fall back to the authored source instead of a rewrite', () => {
  const entry = figures.cases.find(candidate => candidate.id === 'figure-long-multiline');
  const definitions = definitionsFor(entry);
  const ctx = documentOf(entry.source, definitions);
  const next = structuredClone(ctx.doc);
  next.content[0].attrs.caption = 'broken {';
  assert.equal(richSourceChanges(ctx.projection, next), null);
  assert.equal(serialize(JSON.parse(JSON.stringify(single(entry)))),
    entry.source, 'the original source is still available unchanged');
});
