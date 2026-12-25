import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTableFloat} from '../apps/web/latex/table-floats.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

// Source order deliberately anti-canonical (label before caption, placement
// before both) so any wrapper regeneration would be visible as byte churn.
const FLOAT = '\\begin{table}[h]\n\\label{tab:x}\n\\caption{Old caption}\n\\centering\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n';
const docOf = source => ({content: parseDocument(source).blocks.flatMap(importBlocks)});
const setup = source => {
  const doc = docOf('\\begin{document}\n' + source + '\\end{document}\n');
  const text = '\\begin{document}\n' + source + '\\end{document}\n';
  return {doc, text, projection: sourceProjection(text, doc)};
};
const apply = (text, edits) =>
  edits.toReversed().reduce((s, e) => s.slice(0, e.from) + e.insert + s.slice(e.to), text);
const edit = (ctx, mutator) => {
  const next = structuredClone(ctx.doc);
  mutator(next.content[0].attrs);
  return richSourceChanges(ctx.projection, next);
};

test('caption edit patches only the caption span, preserving wrapper order', () => {
  const ctx = setup(FLOAT);
  const edits = edit(ctx, a => { a.caption = 'New caption'; });
  assert.deepEqual(edits, [{from: 17 + 31, to: 17 + 53, insert: '\\caption{New caption}\n'}]);
  assert.equal(apply(ctx.text, edits),
    '\\begin{document}\n\\begin{table}[h]\n\\label{tab:x}\n\\caption{New caption}\n\\centering\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n\\end{document}\n');
});

test('caption delete removes only the caption line', () => {
  const ctx = setup(FLOAT);
  const edits = edit(ctx, a => { a.caption = null; });
  assert.deepEqual(edits, [{from: 17 + 31, to: 17 + 53, insert: ''}]);
  assert.equal(apply(ctx.text, edits),
    '\\begin{document}\n\\begin{table}[h]\n\\label{tab:x}\n\\centering\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n\\end{document}\n');
});

test('short caption and starred toggle rewrite the caption command only', () => {
  const ctx = setup(FLOAT);
  for (const [mutator, expected] of [
    [a => { a.shortCaption = 'Short'; }, '\\caption[Short]{Old caption}\n'],
    [a => { a.captionStarred = true; }, '\\caption*{Old caption}\n'],
    [a => { a.caption = null; a.shortCaption = 'Short'; a.captionStarred = true; }, '\\caption*[Short]{}\n'],
  ]) {
    const edits = edit(ctx, mutator);
    assert.equal(edits.length, 1);
    assert.equal(edits[0].insert, expected);
    assert.equal(edits[0].from, 17 + 31);
    assert.equal(edits[0].to, 17 + 53);
  }
});

test('caption added to a captionless float lands before the tabular', () => {
  const source = '\\begin{table}[h]\n\\centering\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n';
  const ctx = setup(source);
  const edits = edit(ctx, a => { a.caption = 'Added'; });
  assert.deepEqual(edits, [{from: ctx.text.indexOf('\\begin{tabular}'), to: ctx.text.indexOf('\\begin{tabular}'), insert: '\\caption{Added}\n'}]);
});

test('label change and removal patch the label span only', () => {
  const ctx = setup(FLOAT);
  const changed = edit(ctx, a => { a.label = 'tab:z'; });
  assert.deepEqual(changed, [{from: 17 + 16 + 1, to: 17 + 16 + 15, insert: '\\label{tab:z}\n'}]);
  const removed = edit(ctx, a => { a.label = null; });
  assert.deepEqual(removed, [{from: 17 + 16 + 1, to: 17 + 16 + 15, insert: ''}]);
});

test('placement change, removal and addition stay inside the opening line', () => {
  const ctx = setup(FLOAT);
  assert.deepEqual(edit(ctx, a => { a.placement = 'H'; }), [{from: 17 + 13, to: 17 + 16, insert: '[H]'}]);
  assert.deepEqual(edit(ctx, a => { a.placement = null; }), [{from: 17 + 13, to: 17 + 16, insert: ''}]);
  const bare = setup('\\begin{table}\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n');
  assert.deepEqual(edit(bare, a => { a.placement = 'htbp'; }), [{from: 17 + 13, to: 17 + 13, insert: '[htbp]'}]);
});

test('centering removal deletes the line; addition inserts in canonical position', () => {
  const ctx = setup(FLOAT);
  const removed = edit(ctx, a => { a.centered = false; });
  assert.deepEqual(removed, [{from: 17 + 53, to: 17 + 64, insert: ''}]);
  const uncentered = setup('\\begin{table}[h]\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n');
  const added = edit(uncentered, a => { a.centered = true; });
  assert.deepEqual(added, [{from: uncentered.text.indexOf('\\caption'), to: uncentered.text.indexOf('\\caption'), insert: '\\centering\n'}]);
});

test('arrayStretch add, change and remove patch only the renewcommand span', () => {
  const withStretch = '\\begin{table}\n\\centering\n\\renewcommand{\\arraystretch}{1.5}\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n';
  const ctx = setup(withStretch);
  assert.equal(ctx.doc.content[0].attrs.arrayStretch, 1.5);
  const span = {from: ctx.text.indexOf('\\renewcommand'), to: ctx.text.indexOf('\\renewcommand') + '\\renewcommand{\\arraystretch}{1.5}\n'.length};
  assert.deepEqual(edit(ctx, a => { a.arrayStretch = 1.8; }), [{...span, insert: '\\renewcommand{\\arraystretch}{1.8}\n'}]);
  assert.deepEqual(edit(ctx, a => { a.arrayStretch = 1; }), [{...span, insert: ''}]);
  assert.deepEqual(edit(ctx, a => { a.arrayStretch = null; }), [{...span, insert: ''}]);
  const plain = setup(FLOAT);
  assert.deepEqual(edit(plain, a => { a.arrayStretch = 2; }),
    [{from: 17 + 64, to: 17 + 64, insert: '\\renewcommand{\\arraystretch}{2}\n'}]);
});

test('setlength spelling of arraystretch is recognized and patched', () => {
  const source = '\\begin{table}\n\\centering\n\\setlength{\\arraystretch}{1.5}\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n';
  const ctx = setup(source);
  assert.equal(ctx.doc.content[0].attrs.arrayStretch, 1.5);
  const edits = edit(ctx, a => { a.arrayStretch = 2; });
  assert.deepEqual(edits, [{from: ctx.text.indexOf('\\setlength'), to: ctx.text.indexOf('\\setlength') + '\\setlength{\\arraystretch}{1.5}\n'.length, insert: '\\renewcommand{\\arraystretch}{2}\n'}]);
});

test('size declaration before the tabular imports as fontSize and patches in place', () => {
  const sized = '\\begin{table}[h]\n\\centering\n\\small\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n';
  const ctx = setup(sized);
  assert.equal(ctx.doc.content[0].attrs.fontSize, 'small');
  const span = {from: ctx.text.indexOf('\\small'), to: ctx.text.indexOf('\\small') + '\\small\n'.length};
  assert.deepEqual(edit(ctx, a => { a.fontSize = 'scriptsize'; }), [{...span, insert: '\\scriptsize\n'}]);
  assert.deepEqual(edit(ctx, a => { a.fontSize = '10pt'; }),
    [{...span, insert: '\\fontsize{10pt}{12.0pt}\\selectfont\n'}]);
  assert.deepEqual(edit(ctx, a => { a.fontSize = null; }), [{...span, insert: ''}]);
  assert.deepEqual(edit(ctx, a => { a.fontSize = 'small'; }), []);
});

test('size added to a bare float lands before the tabular', () => {
  const bare = setup('\\begin{table}\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n');
  assert.deepEqual(edit(bare, a => { a.fontSize = 'footnotesize'; }),
    [{from: bare.text.indexOf('\\begin{tabular}'), to: bare.text.indexOf('\\begin{tabular}'), insert: '\\footnotesize\n'}]);
});

test('a duplicate size declaration keeps the float opaque', () => {
  assert.equal(parseTableFloat('\\begin{table}\n\\small\n\\footnotesize\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n'), null);
});

test('cell edits inside floats with bare arraystretch stay single-span', () => {
  const withStretch = '\\begin{table}\n\\centering\n\\renewcommand{\\arraystretch}{1.5}\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n';
  const ctx = setup(withStretch);
  const next = structuredClone(ctx.doc);
  next.content[0].content[0].content[0].content[0].content[0].text = 'Z';
  const edits = richSourceChanges(ctx.projection, next);
  assert.deepEqual(edits, [{from: ctx.text.indexOf('A & B'), to: ctx.text.indexOf('A & B') + 1, insert: 'Z'}]);
});

test('unchanged floats produce no edits even when source is not canonical', () => {
  for (const source of [FLOAT, '\\begin{table}\n\\centering\n\\renewcommand{\\arraystretch}{1.5}\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n',
    '\\begin{table}[h]\n\\centering\n\\small\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n']) {
    const ctx = setup(source);
    assert.deepEqual(richSourceChanges(ctx.projection, structuredClone(ctx.doc)), []);
  }
});

test('floats with unknown wrapper commands stay opaque and are never rewritten', () => {
  const source = '\\begin{table}[h]\n\\caption{T}\n\\resizebox{\\linewidth}{!}{\\begin{tabular}{ll}A & B \\\\\\\\ \\end{tabular}}\n\\end{table}\n';
  const float = parseTableFloat(source);
  assert.ok(float);
  assert.ok(float.other > 0);
  const ctx = setup('Before.\n' + source);
  assert.equal(ctx.doc.content[1].type, 'raw');
  const next = structuredClone(ctx.doc);
  next.content[0].content[0].text = 'Edited.';
  const edits = richSourceChanges(ctx.projection, next);
  assert.deepEqual(edits, [{from: 17, to: 23, insert: 'Edited'}]);
});

test('foreign renewcommand in float body keeps the float opaque', () => {
  const source = '\\begin{table}\n\\renewcommand{\\parskip}{1em}\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n';
  const float = parseTableFloat(source);
  assert.ok(float.other > 0);
  assert.deepEqual(float.commands.map(c => c.command), ['caption']);
});

test('simultaneous caption and centering additions merge in canonical order', () => {
  const bare = setup('\\begin{table}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n');
  const edits = edit(bare, a => { a.caption = 'T'; a.centered = true; });
  assert.equal(edits.length, 1);
  assert.equal(edits[0].insert, '\\centering\n\\caption{T}\n');
  assert.equal(apply(bare.text, edits),
    '\\begin{document}\n\\begin{table}\n\\centering\n\\caption{T}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n\\end{document}\n');
});

test('attribute-only no-op edits produce no changes', () => {
  const ctx = setup(FLOAT);
  assert.deepEqual(edit(ctx, a => { a.caption = 'Old caption'; }), []);
});

test('canonical group-wrapped arraystretch form patches in place', () => {
  const source = '\\begin{table}[H]\n\\centering\n\\caption{T}\n{\\renewcommand{\\arraystretch}{0.7}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n}\n\\end{table}\n';
  const ctx = setup(source);
  assert.equal(ctx.doc.content[0].type, 'table');
  assert.equal(ctx.doc.content[0].attrs.arrayStretch, 0.7);
  const spanStart = ctx.text.indexOf('\\renewcommand');
  const spanEnd = spanStart + '\\renewcommand{\\arraystretch}{0.7}\n'.length;
  assert.deepEqual(edit(ctx, a => { a.arrayStretch = 1.2; }),
    [{from: spanStart, to: spanEnd, insert: '\\renewcommand{\\arraystretch}{1.2}\n'}]);
  assert.deepEqual(edit(ctx, a => { a.arrayStretch = 1; }), [{from: spanStart, to: spanEnd, insert: ''}]);
  assert.deepEqual(edit(ctx, a => { a.arrayStretch = null; }), [{from: spanStart, to: spanEnd, insert: ''}]);
  assert.deepEqual(edit(ctx, a => { a.caption = 'T2'; }),
    [{from: ctx.text.indexOf('\\caption'), to: ctx.text.indexOf('\\caption') + '\\caption{T}\n'.length, insert: '\\caption{T2}\n'}]);
  const both = edit(ctx, a => { a.arrayStretch = 2; a.centered = false; });
  assert.deepEqual(both, [
    {from: ctx.text.indexOf('\\centering'), to: ctx.text.indexOf('\\centering') + '\\centering\n'.length, insert: ''},
    {from: spanStart, to: spanEnd, insert: '\\renewcommand{\\arraystretch}{2}\n'},
  ]);
});

test('cell edits preserve @-specs, padding and rules byte-for-byte', () => {
  const source = '\\begin{table}[h]\n\\centering\n\\caption{T}\n\\begin{tabular}{@{} l c r @{}}\n\\toprule\n  Alpha   &  Beta  &  Gamma   \\\\\n\\bottomrule\n\\end{tabular}\n\\end{table}\n';
  const ctx = setup(source);
  assert.equal(ctx.doc.content[0].type, 'table');
  const next = structuredClone(ctx.doc);
  next.content[0].content[0].content[0].content[0].content[0].text = 'Ω';
  const edits = richSourceChanges(ctx.projection, next);
  const cell = ctx.text.indexOf('Alpha');
  assert.deepEqual(edits, [{from: cell, to: cell + 5, insert: 'Ω'}]);
  assert.equal(apply(ctx.text, edits), ctx.text.replace('Alpha', 'Ω'));
});

// Step 14: a caption and label sharing one authored line must keep that line
// when an unrelated wrapper attribute changes. The canonical serializer would
// otherwise insert a newline between them.
const INLINE = '\\begin{table}[h]\n\\centering\n\\caption{Inline caption}\\label{tab:inline}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}\n';
test('inline caption and label keep their authored line on placement edits', () => {
  const ctx = setup(INLINE);
  const moved = edit(ctx, a => { a.placement = 'H'; });
  assert.equal(apply(ctx.text, moved),
    '\\begin{document}\n' + INLINE.replace('[h]', '[H]') + '\\end{document}\n');
  const relabeled = edit(ctx, a => { a.caption = 'Changed caption'; });
  assert.equal(apply(ctx.text, relabeled),
    '\\begin{document}\n' + INLINE.replace('Inline caption', 'Changed caption') + '\\end{document}\n');
});

test('attribute edits remain a fixed point on the reimported float', () => {
  const ctx = setup(FLOAT);
  const first = edit(ctx, a => { a.caption = 'Cycle one'; a.placement = 'H'; });
  const firstText = apply(ctx.text, first);
  const reimported = {content: parseDocument(firstText).blocks.flatMap(importBlocks)};
  assert.equal(reimported.content[0].attrs.caption, 'Cycle one');
  assert.equal(reimported.content[0].attrs.placement, 'H');
  const firstExport = serialize(reimported.content[0]);
  const projection = sourceProjection(firstText, reimported);
  const second = richSourceChanges(projection, {
    ...reimported,
    content: reimported.content.map(node => node.type === 'table'
      ? { ...node, attrs: { ...node.attrs, caption: 'Cycle two', placement: 't' } } : node),
  });
  assert.ok(second && second.length >= 1);
  const secondText = apply(firstText, second);
  const again = {content: parseDocument(secondText).blocks.flatMap(importBlocks)};
  assert.equal(again.content[0].attrs.caption, 'Cycle two');
  assert.equal(again.content[0].attrs.placement, 't');
  const secondExport = serialize(again.content[0]);
  assert.notEqual(secondExport, firstExport);
  const third = {content: parseDocument(secondText).blocks.flatMap(importBlocks)};
  assert.equal(serialize(third.content[0]), secondExport, 'second cycle export is stable');
});

test('an unprovable table wrapper stays Raw and is never rewritten', () => {
  const source = '\\begin{table}[h]\n\\caption{T}\n\\resizebox{\\linewidth}{!}{\\begin{tabular}{ll}A & B \\\\\\\\ \\end{tabular}}\n\\end{table}\n';
  const nodes = importBlocks(source);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].type, 'raw');
  assert.equal(serialize(nodes[0]), source);
  assert.equal(serialize(JSON.parse(JSON.stringify(nodes[0]))), source);
});
