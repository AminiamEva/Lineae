// Regression specifications for S1.4: serialize() must reproduce
// source-backed blocks byte-exactly — source spans, float wrappers, and the
// trailing block separator — so a touched-document save never normalizes
// unedited content.
import test from 'node:test';
import assert from 'node:assert/strict';

import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';

function documentWith(bodyBlock) {
  const source = '\\documentclass{article}\n\\begin{document}\n' + bodyBlock + '\n\n\\end{document}\n';
  const parsed = parseDocument(source);
  const doc = {type:'doc',content:parsed.blocks.flatMap(importBlocks)};
  return {source, parsed, doc,
    body: source.slice(parsed.start.length, source.length - parsed.end.length)};
}

const blocks = [
  ['ordered list', '\\begin{enumerate}\n\\item One.\n\\item Two.\n\\end{enumerate}'],
  ['unordered list', '\\begin{itemize}\n\\item One.\n\\item Two.\n\\end{itemize}'],
  ['description list', '\\begin{description}\n\\item[One] Text.\n\\item[Two] More.\n\\end{description}'],
  ['plain tabular', '\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}'],
  ['tblr', '\\begin{tblr}{ll}\nA & B \\\\\n\\end{tblr}'],
  ['longtable', '\\begin{longtable}{ll}\nA & B \\\\\n\\end{longtable}'],
  ['tabularx', '\\begin{tabularx}{\\textwidth}{XX}\nA & B \\\\\n\\end{tabularx}'],
  // Anti-canonical wrapper order (label, caption, centering) must survive.
  ['annotated float', '\\begin{table}[h]\n\\label{tab:x}\n\\caption{Old caption}\n\\centering\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}'],
  ['bare float', '\\begin{table}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}'],
  ['float with group arraystretch', '\\begin{table}\n{\\renewcommand{\\arraystretch}{1.2}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n}\n\\end{table}'],
  ['float with label after tabular', '\\begin{table}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\label{tab:x}\n\\end{table}'],
  ['figure', '\\begin{figure}[h]\n\\centering\n\\includegraphics[width=0.5\\linewidth]{x.png}\n\\caption{Fig}\n\\end{figure}'],
  ['blockquote', '\\begin{quote}\nQuoted.\n\n\\end{quote}'],
];

for (const [name, block] of blocks) {
  test(`${name} round-trips as the last body block`, () => {
    const {doc, body} = documentWith(block);
    assert.equal(serialize(doc), body);
  });
  test(`${name} round-trips mid-document`, () => {
    const {source, parsed, doc} = documentWith(block);
    const mid = '\\documentclass{article}\n\\begin{document}\n' + block + '\n\nAfter.\n\n\\end{document}\n';
    const parsedMid = parseDocument(mid);
    const docMid = {type:'doc',content:parsedMid.blocks.flatMap(importBlocks)};
    assert.equal(serialize(docMid), mid.slice(parsedMid.start.length, mid.length - parsedMid.end.length));
    // The original document (no trailing paragraph) is unaffected.
    assert.equal(serialize(doc), body(source, parsed));
  });
}

function body(source, parsed) {
  return source.slice(parsed.start.length, source.length - parsed.end.length);
}

const FLOAT = '\\begin{table}[h]\n\\label{tab:x}\n\\caption{Old caption}\n\\centering\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}';

test('float caption edit patches only the caption span through serialize', () => {
  const {source, parsed, doc} = documentWith(FLOAT);
  const edited = structuredClone(doc);
  edited.content[0].attrs.caption = 'New caption';
  assert.equal(serialize(edited), body(source, parsed).replace('\\caption{Old caption}', '\\caption{New caption}'));
});

test('float caption, label and placement edits each stay local', () => {
  const {source, parsed, doc} = documentWith(FLOAT);
  const original = body(source, parsed);
  const edited = structuredClone(doc);
  edited.content[0].attrs.caption = 'New caption';
  edited.content[0].attrs.label = 'tab:y';
  edited.content[0].attrs.placement = 'h!';
  assert.equal(serialize(edited),
    original.replace('\\caption{Old caption}', '\\caption{New caption}')
      .replace('\\label{tab:x}', '\\label{tab:y}')
      .replace('[h]', '[h!]'));
});

test('float caption removal and centering toggle delete only those lines', () => {
  const {source, parsed, doc} = documentWith(FLOAT);
  const original = body(source, parsed);
  const edited = structuredClone(doc);
  edited.content[0].attrs.caption = null;
  edited.content[0].attrs.centered = false;
  assert.equal(serialize(edited),
    original.replace('\\caption{Old caption}\n', '').replace('\\centering\n', ''));
});

test('caption and label added to a captionless float land before the tabular', () => {
  const block = '\\begin{table}[h]\n\\centering\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n\\end{table}';
  const {source, parsed, doc} = documentWith(block);
  const edited = structuredClone(doc);
  edited.content[0].attrs.caption = 'Added';
  edited.content[0].attrs.label = 'tab:a';
  assert.equal(serialize(edited), body(source, parsed)
    .replace('\\begin{tabular}', '\\caption{Added}\n\\label{tab:a}\n\\begin{tabular}'));
});

test('float arraystretch edit patches the group command in place', () => {
  const block = '\\begin{table}\n{\\renewcommand{\\arraystretch}{1.2}\n\\begin{tabular}{ll}\nA & B \\\\\n\\end{tabular}\n}\n\\end{table}';
  const {source, parsed, doc} = documentWith(block);
  const edited = structuredClone(doc);
  edited.content[0].attrs.arrayStretch = 1.5;
  assert.equal(serialize(edited), body(source, parsed)
    .replace('\\renewcommand{\\arraystretch}{1.2}', '\\renewcommand{\\arraystretch}{1.5}'));
});

test('figure caption edit patches only the caption span through serialize', () => {
  const block = '\\begin{figure}[h]\n\\centering\n\\includegraphics[width=0.5\\linewidth]{x.png}\n\\caption{Fig}\n\\end{figure}';
  const {source, parsed, doc} = documentWith(block);
  const edited = structuredClone(doc);
  edited.content[0].attrs.caption = 'New fig';
  assert.equal(serialize(edited), body(source, parsed).replace('\\caption{Fig}', '\\caption{New fig}'));
});

test('blockquote text edit patches only the edited span through serialize', () => {
  const block = '\\begin{quote}\nQuoted.\n\n\\end{quote}';
  const {source, parsed, doc} = documentWith(block);
  const edited = structuredClone(doc);
  const paragraph = edited.content[0].content[0];
  paragraph.content.at(-1).text += 'X';
  assert.equal(serialize(edited), body(source, parsed).replace('Quoted.', 'Quoted.X'));
});

test('step 13 document-custom reference environments round-trip whole Raw bytes mid-document', () => {
  const preamble = String.raw`\documentclass{article}
\usepackage{jurabib}
\newenvironment{bibexample}{A}{B}
\newenvironment{bibsample}[1]{A}{B}
\newenvironment{citations}{A}{B}
\newenvironment{bibitemlist}[1]{A}{B}
\begin{document}
`;
  for (const block of [
    String.raw`\begin{bibexample}
\item Brinkmann, 2000.
\end{bibexample}`,
    String.raw`\begin{bibsample}
\item Doe 2000
\item Doe 2017
\end{bibsample}`,
    String.raw`\begin{citations}
\item[\LaTeX: A Document Preparation System]
\end{citations}`,
    String.raw`\begin{bibitemlist}
\item[Knuth] The TeXbook.
\end{bibitemlist}`,
  ]) {
    const source = preamble + 'Before prose 中文.\n\n' + block + '\n\nAfter prose.\n\n' + String.raw`\end{document}` + '\n';
    const parsed = parseDocument(source);
    const definitions = loadEnvironmentDefinitions(parsed.start);
    const doc = {type: 'doc', content: parsed.blocks.flatMap(raw =>
      importBlocks(raw, {engine: 'xelatex', environmentDefinitions: definitions}))};
    assert.deepEqual(doc.content.map(node => node.type), ['paragraph', 'raw', 'paragraph'], block);
    assert.equal(doc.content[1].attrs.source, block, block);
    const body = source.slice(parsed.start.length, source.length - parsed.end.length);
    assert.equal(serialize(doc), body, block);
    const canonical = parsed.start + serialize(doc) + parsed.end;
    const again = parseDocument(canonical);
    const next = {type: 'doc', content: again.blocks.flatMap(raw =>
      importBlocks(raw, {engine: 'xelatex', environmentDefinitions: definitions}))};
    assert.deepEqual(next, doc, block + ' re-imports identically');
  }
});
