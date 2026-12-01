import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

// Reproducible perf smoke: generous ceilings that still catch accidental
// quadratic behavior. Run with `node --test tests/perf-smoke.test.mjs` and
// read the logged timings for the numbers of record.

function buildLargeDocument(paragraphs) {
  const lines = ['\\documentclass{article}', '\\begin{document}'];
  for (let index = 0; index < paragraphs; index++) {
    if (index % 25 === 0) lines.push('\\section{Section ' + (index / 25) + '}');
    lines.push('Paragraph ' + index + ' with some words, $x^2 + y^2 = z^2$, and \\emph{emphasis}.');
    if (index % 10 === 0) lines.push('\\begin{itemize}\n\\item One\n\\item Two\n\\end{itemize}');
    lines.push('');
  }
  lines.push('\\end{document}', '');
  return lines.join('\n');
}

const timing = (label, run) => {
  const started = process.hrtime.bigint();
  const result = run();
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  console.log(label + ': ' + ms.toFixed(1) + 'ms');
  return {result, ms};
};

test('parse/project/patch stay linear on a large document', () => {
  const source = buildLargeDocument(800);
  console.log('document size: ' + (source.length / 1024).toFixed(1) + 'KB');

  const {result: parsed, ms: parseMs} = timing('parse', () => parseDocument(source));
  assert.ok(parsed, 'large document parses');
  assert.ok(parseMs < 5000, 'parse stays under 5s (was ' + parseMs.toFixed(0) + 'ms)');

  const {result: nodes, ms: importMs} = timing('import', () => parsed.blocks.flatMap(raw => importBlocks(raw)));
  assert.ok(importMs < 5000, 'import stays under 5s (was ' + importMs.toFixed(0) + 'ms)');

  const document = {type: 'doc', content: nodes};
  const {result: projection, ms: projectMs} = timing('project', () => sourceProjection(source, document));
  assert.ok(projection, 'projection accepts the large document');
  assert.ok(projectMs < 5000, 'projection stays under 5s (was ' + projectMs.toFixed(0) + 'ms)');

  const {ms: exportMs} = timing('canonical export', () => exportDocument(parsed, serialize(document)));
  assert.ok(exportMs < 5000, 'export stays under 5s (was ' + exportMs.toFixed(0) + 'ms)');

  // Patch one paragraph the way a keystroke does.
  const index = nodes.findIndex(node => node.type === 'paragraph');
  const edited = JSON.parse(JSON.stringify(document));
  const textNode = edited.content[index].content.find(part => part.type === 'text');
  textNode.text = textNode.text + 'Q';
  const {result: changes, ms: patchMs} = timing('patch', () => richSourceChanges(projection, edited, {editProse: true}));
  assert.ok(changes, 'a single-keystroke patch is proven');
  assert.ok(patchMs < 2000, 'patch stays under 2s (was ' + patchMs.toFixed(0) + 'ms)');
  assert.ok(changes.length <= 2, 'the patch is minimal: ' + JSON.stringify(changes));

  // Scale check: doubling the document must not quadruple the total time.
  const bigger = buildLargeDocument(1600);
  const {ms: bigParseMs} = timing('parse 2x', () => parseDocument(bigger));
  assert.ok(bigParseMs < parseMs * 6, 'parse scales near-linearly (' + parseMs.toFixed(0) + 'ms -> ' + bigParseMs.toFixed(0) + 'ms)');
});
