// Regression specifications for M9: math edits inside source-backed table
// cells must produce exact minimal source patches, and cells whose math
// cannot be edited losslessly must degrade to Raw preserving the bytes.
// The document-level assertions also lock in S1.4: serialize() reproduces
// source-backed blocks byte-exactly, including their trailing separator.
import test from 'node:test';
import assert from 'node:assert/strict';

import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {fitCellTikz} from '../apps/web/latex/images.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';

function fullDocument(table) {
  const source = '\\documentclass{article}\n\\begin{document}\n' + table + '\n\n\\end{document}\n';
  const parsed = parseDocument(source);
  const doc = {type:'doc',content:parsed.blocks.flatMap(importBlocks)};
  const body = source.slice(parsed.start.length, source.length - parsed.end.length);
  return {source, parsed, doc, body};
}

function firstMath(node) {
  if (node.type === 'math') return node;
  for (const child of node.content ?? []) {
    const found = firstMath(child);
    if (found) return found;
  }
  return null;
}

function apply(source, changes) {
  return changes.toReversed().reduce((text, change) =>
    text.slice(0,change.from) + change.insert + text.slice(change.to), source);
}

const editVariants = [
  ['tabular', '\\begin{tabular}{ll}\n$\\frac12$ & b \\\\\n\\end{tabular}'],
  ['tblr', '\\begin{tblr}{ll}\n$\\frac12$ & b \\\\\n\\end{tblr}'],
  ['longtable', '\\begin{longtable}{ll}\n$\\frac12$ & b \\\\\n\\end{longtable}'],
  ['float-wrapped tabular', '\\begin{table}\n\\begin{tabular}{ll}\n$\\frac12$ & b \\\\\n\\end{tabular}\n\\end{table}'],
  ['paren-delimited cell', '\\begin{tabular}{ll}\n\\(x+y\\) & b \\\\\n\\end{tabular}'],
  ['spaced dollar cell', '\\begin{tabular}{ll}\n$ \\frac{1}{2} $ & b \\\\\n\\end{tabular}'],
];

test('a cell with Chinese prose and a standalone TikZ drawing stays editable on reopen',()=>{
  const drawing=String.raw`\begin{tikzpicture}[scale=1]
  \node[align=center] {First\\
Second};
  \draw[->, thick] (0,0) -- (2,1) node[right] {$x^2$};
\end{tikzpicture}`;
  const fitted=fitCellTikz(drawing);
  assert.match(fitted,/^\\resizebox\{[^{}]*\\linewidth/);
  assert.equal(fitCellTikz(fitted),fitted);
  assert.equal(fitCellTikz(drawing+'\n'+drawing),drawing+'\n'+drawing);
  for(const picture of [drawing,fitted]){
    const grid='{\\centering\n{\\renewcommand{\\arraystretch}{1.5}\n'+
      '\\begin{tabular}{|p{120pt}|p{120pt}|}\n\\hline\n试一下这个表格扩展\n\n'+picture+' & B \\\\\n\\hline\n\\end{tabular}\n}\\par}';
    const {source,doc,body}=fullDocument(grid);
    const [table]=doc.content;
    assert.equal(table.type,'table');
    const [text,image]=table.content[0].content[0].content;
    assert.equal(text.content[0].text,'试一下这个表格扩展');
    assert.equal(image.type,'documentImage');
    assert.equal(image.attrs.tikzSource,picture);
    assert.equal(serialize(doc),body);
    const projection=sourceProjection(source,doc);
    image.attrs.tikzSource=picture.replace('First','Updated');
    const saved=apply(source,richSourceChanges(projection,doc));
    assert.equal(saved,source.replace('First','Updated'));
    assert.deepEqual(parseDocument(saved).blocks.flatMap(importBlocks),doc.content);
  }
});

for (const [name, table] of editVariants) {
  test(`math edit in ${name} cell patches the source byte-exactly`, () => {
    const {source, parsed, doc, body} = fullDocument(table);
    assert.equal(serialize(doc), body, 'unedited document must serialize to its body bytes');
    const math = firstMath(doc);
    assert.ok(math, 'expected an editable inline math node in the cell');
    const original = math.attrs.latex;
    const edited = structuredClone(doc);
    const projection = sourceProjection(source, doc);
    assert.deepEqual(richSourceChanges(projection, doc), [],
      'unmodified doc must not report changes');

    firstMath(edited).attrs = {...firstMath(edited).attrs, latex: original + '+x'};
    const changes = richSourceChanges(projection, edited);
    assert.ok(changes?.length, 'math edit must produce a source patch');
    const applied = apply(source, changes);
    const appliedBody = applied.slice(parsed.start.length, applied.length - parsed.end.length);
    assert.equal(serialize(edited), appliedBody,
      'serializing the edited doc must reproduce the patched source');
    const reimported = {type:'doc',content:parseDocument(applied).blocks.flatMap(importBlocks)};
    assert.equal(firstMath(reimported).attrs.latex, original + '+x',
      're-importing the patched source must preserve the edit');

    // The app pairs a projection with the same doc it was built from; both
    // pairings must be stable (no phantom no-op changes) after the edit.
    assert.deepEqual(richSourceChanges(sourceProjection(applied, edited), edited), []);
    assert.deepEqual(richSourceChanges(sourceProjection(applied, reimported), reimported), []);
  });
}

const rawVariants = [
  ['floating TikZ', '\\begin{tabular}{p{120pt}}\n\\begin{figure}\\begin{tikzpicture}\\draw (0,0)--(1,0);\\end{tikzpicture}\\caption{Plot}\\end{figure} \\\\\n\\end{tabular}'],
  ['unverified graphic', '\\begin{tabular}{p{120pt}}\n\\includegraphics{plot.png} \\\\\n\\end{tabular}'],
  ['substack', '\\begin{tabular}{l}\n$\\substack{a\\\\b}$ & x \\\\\n\\end{tabular}'],
  ['cases', '\\begin{tabular}{l}\n$\\begin{cases}a&b\\\\c&d\\end{cases}$ & x \\\\\n\\end{tabular}'],
  ['aligned with &', '\\begin{tabular}{l}\n$\\begin{aligned}a&=b\\end{aligned}$ & x \\\\\n\\end{tabular}'],
  ['display math', '\\begin{tabular}{ll}\n\\[a=b\\] & x \\\\\n\\end{tabular}'],
];

for (const [name, source] of rawVariants) {
  test(`${name} cell degrades to Raw preserving the source bytes`, () => {
    const nodes = importBlocks(source);
    assert.deepEqual(nodes, [{type:'raw',attrs:{source}}]);
    assert.equal(serialize(nodes[0]), source);
  });
}

test('math edit in one cell leaves sibling cells byte-identical', () => {
  const table = '\\begin{tabular}{lll}\n$\\frac12$ & keep & $y_i$ \\\\\n\\end{tabular}';
  const {source, parsed, doc, body} = fullDocument(table);
  const edited = structuredClone(doc);
  const target = edited.content[0].content[0].content[0].content[0].content[0];
  assert.equal(target.type, 'math');
  target.attrs = {...target.attrs, latex: target.attrs.latex + '+x'};
  const changes = richSourceChanges(sourceProjection(source, doc), edited);
  assert.ok(changes?.length);
  assert.equal(changes.length, 1, 'only the edited cell may change');
  const applied = apply(source, changes);
  assert.equal(serialize(edited), applied.slice(parsed.start.length, applied.length - parsed.end.length));
  assert.ok(applied.includes('keep'));
  assert.ok(applied.includes('$y_i$'));
});

test('nested root indices in a table cell protect inner closing brackets in TeX', () => {
  const table = String.raw`\begin{tabular}{ll}
$x$ & $\sqrt[{\sqrt[3]{a}}]{b}$ \\
\end{tabular}`;
  const {source, doc} = fullDocument(table);
  const edited = structuredClone(doc);
  const slot = '\\placeholder{}';
  firstMath(edited).attrs.latex = `\\sqrt[\\sqrt[\\sqrt[${slot}]{${slot}}]{${slot}}]{${slot}}`;
  const written = apply(source,richSourceChanges(sourceProjection(source,doc),edited));
  const expected = String.raw`\sqrt[{\sqrt[{\sqrt[]{}}]{}}]{}`;
  assert.equal(written,source.replace('$x$', '$'+expected+'$'));
  const reopened = {type:'doc',content:parseDocument(written).blocks.flatMap(importBlocks)};
  assert.equal(firstMath(reopened).attrs.latex,expected);
  assert.equal(serialize(reopened),serialize(edited));
});
