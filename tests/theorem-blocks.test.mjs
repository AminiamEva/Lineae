// 2A-5: theoremBlock, codec and nesting follow declared environments.
import test from 'node:test';
import assert from 'node:assert/strict';

import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {setTheoremSource, theoremParts} from '../apps/web/latex/theorem.mjs';

test('without a preamble context the seven base names still import', () => {
  const [node] = importBlocks('\\begin{theorem}[Main]\nBody.\n\\end{theorem}');
  assert.equal(node.type, 'theoremBlock');
  assert.equal(node.attrs.kind, 'theorem');
  assert.equal(node.attrs.title, 'Main');
  assert.equal(serialize(node).trimEnd(), '\\begin{theorem}[Main]\nBody.\n\\end{theorem}');
});

test('declared custom environments import with exact names and round-trip', () => {
  setTheoremSource([
    '\\documentclass{article}',
    '\\newtheorem{claim}{Claim}',
    '\\newtheorem{satz*}{Satz}',
    '\\newtheorem{thm-main}{Main Theorem}',
  ].join('\n'));
  for (const kind of ['claim', 'satz*', 'thm-main']) {
    const source = '\\begin{'+kind+'}\nBody.\n\\end{'+kind+'}';
    const [node] = importBlocks(source);
    assert.equal(node.type, 'theoremBlock', kind);
    assert.equal(node.attrs.kind, kind);
    assert.equal(node.attrs.begin, '\\begin{'+kind+'}');
    assert.equal(node.attrs.end, '\\end{'+kind+'}');
    assert.equal(serialize(node).trimEnd(), source);
  }
});

test('complex notes stay byte-for-byte and are not exposed as a title', () => {
  setTheoremSource('\\newtheorem{claim}{Claim}');
  const source = '\\begin{claim}[{\\cite[p.~37]{x}}]\nBody.\n\\end{claim}';
  const [node] = importBlocks(source);
  assert.equal(node.attrs.title, null);
  assert.equal(node.attrs.begin, '\\begin{claim}[{\\cite[p.~37]{x}}]');
  assert.equal(serialize(node).trimEnd(), source);
  const simple = theoremParts('\\begin{claim}[Main]\nBody.\n\\end{claim}');
  assert.equal(simple.title, 'Main');
  assert.equal(theoremParts('\\begin{claim}[$x$]\nBody.\n\\end{claim}').title, null);
});

test('nested paragraphs, lists and labels stay editable inside a theorem', () => {
  setTheoremSource('\\newtheorem{claim}{Claim}');
  const source = [
    '\\begin{claim}',
    'Text with \\label{thm:a}.',
    '\\begin{itemize}',
    '\\item One',
    '\\end{itemize}',
    '\\end{claim}',
  ].join('\n');
  const [node] = importBlocks(source);
  assert.deepEqual(node.content.map(child => child.type), ['paragraph', 'bulletList']);
  const edited = structuredClone(node);
  edited.content[0].content[0].text = 'Edited with ';
  const output = serialize(edited);
  assert.ok(output.startsWith('\\begin{claim}\nEdited with'));
  assert.ok(output.includes('\\begin{itemize}'));
  assert.ok(output.endsWith('\\end{claim}\n\n'));
});

test('undeclared environments stay Raw once the preamble is known', () => {
  setTheoremSource('\\newtheorem{claim}{Claim}');
  const [raw] = importBlocks('\\begin{lemma}\nBody.\n\\end{lemma}');
  assert.equal(raw.type, 'raw');
  const [proof] = importBlocks('\\begin{proof}\nStep.\n\\end{proof}');
  assert.equal(proof.type, 'theoremBlock');
  assert.equal(proof.attrs.kind, 'proof');
});

test('a preamble without declarations keeps the editor palette importable', () => {
  setTheoremSource('\\documentclass{article}');
  const [node] = importBlocks('\\begin{lemma}\nBody.\n\\end{lemma}');
  assert.equal(node.type, 'theoremBlock');
  assert.equal(node.attrs.kind, 'lemma');
});
