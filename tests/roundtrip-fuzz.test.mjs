import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

// Seeded property test: random documents made of the syntactic ingredients
// that historically broke the tokenizer must still (a) tile byte-exactly,
// (b) import without throwing, (c) stay canonical fixpoints, and (d) accept a
// paragraph edit as a minimal patch that actually contains the typed word.

function rng(seed) {
  let state = seed >>> 0;
  return () => ((state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

const PIECES = [
  'plain words here', '中文与 English', 'a{b}c', 'stray } brace', '50\\% off', 'cost \\$5',
  '\\emph{emphasis}', '\\textbf{bold {nested}}', '$x^2+1$', '\\(a+b\\)', '\\cite{ref1}', '\\ref{sec:a}',
  '\\verb|a$b%c|', '\\verb**x*', '\\footnote{note {inner}}', 'under_score', 'tilde~word', 'caret^x',
  '% a trailing comment', 'text % mid-line comment', '{\\\\', '\\unknowncmd{arg}', '\\section{H \\& T}',
];
const BLANK = ['\n\n', '\r\n\r\n', '\n\n\n'];
const EOLS = ['\n', '\r\n'];

test('seeded fuzz: arbitrary documents tile, import, and edit losslessly', () => {
  for (let seed = 1; seed <= 120; seed++) {
    const random = rng(seed);
    const pick = list => list[Math.floor(random() * list.length)];
    const eol = pick(EOLS);
    const count = 1 + Math.floor(random() * 6);
    const parts = [];
    for (let index = 0; index < count; index++) parts.push(pick(PIECES));
    const body = parts.join(eol + eol) + eol;
    const source = '\\documentclass{article}' + eol + '\\begin{document}' + eol + body + '\\end{document}' + eol;
    const label = 'seed ' + seed;

    const parsed = parseDocument(source);
    assert.ok(parsed, label + ': parses');
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source, label + ': tiles exactly');

    const nodes = parsed.blocks.flatMap(raw => importBlocks(raw));
    assert.ok(nodes.length > 0, label + ': has nodes');
    const document = {type: 'doc', content: nodes};

    const canonical = exportDocument(parsed, serialize(document));
    const reparsed = parseDocument(canonical);
    assert.ok(reparsed, label + ': canonical parses');
    const recanonical = exportDocument(reparsed, serialize({type: 'doc', content: reparsed.blocks.flatMap(raw => importBlocks(raw))}));
    assert.equal(recanonical, canonical, label + ': canonical export is a byte fixpoint');

    const projection = sourceProjection(source, document);
    assert.ok(projection, label + ': projection accepts the untouched document');
    for (const block of projection.blocks) {
      assert.equal(source.slice(block.from, block.to), block.raw, label + ': block slice matches');
    }

    // Edit: append a word to the first paragraph block's text.
    const paragraphIndex = nodes.findIndex(node => node.type === 'paragraph');
    if (paragraphIndex < 0) continue;
    const before = nodes[paragraphIndex];
    const firstText = before.content?.find(part => part.type === 'text');
    if (!firstText) continue;
    const edited = JSON.parse(JSON.stringify(document));
    const target = edited.content[paragraphIndex].content.find(part => part.type === 'text');
    target.text = target.text + 'Zq';
    const changes = richSourceChanges(projection, edited, {editProse: true});
    if (!changes) continue; // refusal is allowed; corruption is not
    const draft = changes.toSorted((a, b) => b.from - a.from)
      .reduce((text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to), source);
    assert.ok(draft.includes('Zq'), label + ': the typed word is present in the draft');
    const reparse = parseDocument(draft);
    assert.ok(reparse, label + ': edited draft still parses');
    assert.equal(reparse.start + repate(reparse), draft, label + ': edited draft tiles');
  }
  function repate(parsed) { return parsed.blocks.join('') + parsed.end; }
});
