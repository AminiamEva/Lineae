import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';

// Real-world compatibility matrix: every committed fixture has an asserted
// handling tier. A regression that turns structured support into Raw (or the
// reverse) must update this table deliberately.
//
//   fully structured  — no Raw nodes anywhere in the import
//   mixed             — some blocks import structurally, others degrade to Raw
//   raw preserved     — every block degrades to Raw (bytes still preserved)
const EXPECTED_MIXED = new Set([
  'source-fidelity/adjacent-minipage.tex', // opaque minipage beside editable prose
  'unknown-env/original-opaque.tex',      // unknown environment stays Raw
  'project-acceptance/main.tex',          // \input/\bibliography machine directives stay Raw
  'tex-compat/macros/macros-renewcommand.tex',     // \renewcommand at body level
  'robustness/verbatim-block.tex',        // literal environments stay Raw between structured prose
  'chinese/caption-abstract-proof.tex',   // \rule figures and one-line \hline tabulars stay Raw
  'chinese/toc-default-article.tex',      // \typeout machine directives stay Raw
  'chinese/toc-default-book.tex',         // \typeout machine directives stay Raw
  'chinese/toc-default-report.tex',       // \typeout machine directives stay Raw
  'chinese/toc-structure.tex',            // \typeout machine directives stay Raw
]);
const EXPECTED_RAW = new Set([
  'tex-compat/macros/macros-local-scope.tex',      // group-scoped \renewcommand semantics
  'tex-compat/macros/macros-preservation.tex',     // user macro invocations outside the model
]);

const fixtures = resolve('tests/fixtures');
function walk(dir) {
  const found = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (name.endsWith('.tex')) found.push(full);
  }
  return found.sort();
}

test('every corpus fixture keeps its documented handling tier', () => {
  const tiers = {structured: 0, mixed: 0, raw: 0};
  for (const file of walk(fixtures)) {
    const label = relative(fixtures, file).replace(/\\/g, '/');
    const source = readFileSync(file, 'utf8');
    const parsed = parseDocument(source) ?? parseDocument(source, {fragment: true});
    assert.ok(parsed, label + ': parses');
    const nodes = parsed.blocks.flatMap(raw => importBlocks(raw));
    const raw = nodes.filter(node => node.type === 'raw').length;
    const tier = raw === 0 ? 'structured' : raw === nodes.length ? 'raw' : 'mixed';
    tiers[tier]++;
    if (EXPECTED_MIXED.has(label)) {
      assert.equal(tier, 'mixed', label + ': expected mixed import, got ' + tier);
    } else if (EXPECTED_RAW.has(label)) {
      assert.equal(tier, 'raw', label + ': expected fully Raw import, got ' + tier);
    } else {
      assert.notEqual(tier, 'raw', label + ': must not degrade to fully Raw');
      assert.equal(tier, 'structured', label + ': expected fully structured import, got ' + tier);
    }
  }
  assert.equal(tiers.raw, EXPECTED_RAW.size, 'the fully-Raw set is exactly the documented one');
  assert.equal(tiers.mixed, EXPECTED_MIXED.size, 'the mixed set is exactly the documented one');
  console.log('corpus tiers: ' + JSON.stringify(tiers));
});

test('structured fixtures expose the node kinds the matrix promises', () => {
  const kinds = new Set();
  for (const file of walk(fixtures)) {
    const source = readFileSync(file, 'utf8');
    const parsed = parseDocument(source) ?? parseDocument(source, {fragment: true});
    for (const node of parsed.blocks.flatMap(raw => importBlocks(raw))) collect(node);
    function collect(node) {
      kinds.add(node.type);
      for (const child of node.content ?? []) collect(child);
    }
  }
  for (const required of ['paragraph', 'heading', 'table', 'documentImage', 'mathBlock', 'raw']) {
    assert.ok(kinds.has(required), 'corpus exercises ' + required);
  }
  console.log('node kinds seen across the corpus: ' + [...kinds].sort().join(', '));
});
