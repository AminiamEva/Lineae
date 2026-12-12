import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {exportDocument} from '../apps/web/latex/packages.mjs';

const comment = '% I am honestly starting to worry if this works';

for (const eol of ['\n', '\r\n']) {
  const eolName = eol === '\n' ? 'LF' : 'CRLF';
  for (const space of ['', '    ']) {
    test('a comment on the \\begin{document} line stays opening trivia (' + eolName + ', ' + (space ? 'spaced' : 'adjacent') + ')', () => {
      const source = '\\begin{document}' + space + comment + eol + 'Body.' + eol + '\\end{document}' + eol;
      const parsed = parseDocument(source);
      assert.ok(parsed);
      assert.equal(parsed.start, '\\begin{document}' + space + comment + eol);
      assert.deepEqual(parsed.blocks, ['Body.' + eol]);
      assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source, 'the split tiles the source');

      const doc = {type: 'doc', content: parsed.blocks.flatMap(importBlocks)};
      assert.deepEqual(doc.content.map(node => node.type), ['paragraph']);
      assert.equal(doc.content[0].content[0].text, 'Body.');

      const projection = sourceProjection(source, doc);
      assert.ok(projection);
      assert.equal(projection.blocks[0].editable, true, 'the first paragraph stays editable prose');

      const exported = exportDocument(parsed, serialize(doc));
      assert.ok(exported.includes(comment + eol), 'the comment bytes survive export');
      assert.ok(exported.includes('Body.'), 'the following paragraph survives export');
    });
  }

  test('a blank line after the opening comment does not create a Raw block (' + eolName + ')', () => {
    const source = '\\begin{document}' + comment + eol + eol + 'Body.' + eol + '\\end{document}' + eol;
    const parsed = parseDocument(source);
    assert.ok(parsed);
    assert.equal(parsed.start, '\\begin{document}' + comment + eol);
    assert.deepEqual(parsed.blocks, [eol + 'Body.' + eol]);
    const nodes = parsed.blocks.flatMap(importBlocks);
    assert.equal(nodes.some(node => node.type === 'raw'), false, 'the following prose is not Raw');
    assert.deepEqual(nodes.map(node => node.type), ['paragraph']);
    assert.equal(nodes[0].content[0].text, 'Body.');
  });

  test('a comment-only body block keeps its bytes as Raw (' + eolName + ')', () => {
    const source = '\\begin{document}' + eol + eol + comment + eol + eol + 'Body.' + eol + eol + '\\end{document}' + eol;
    const parsed = parseDocument(source);
    assert.ok(parsed);
    const nodes = parsed.blocks.flatMap(importBlocks);
    const raw = nodes.filter(node => node.type === 'raw');
    assert.equal(raw.length, 1);
    assert.equal(raw[0].attrs.source.trim(), comment);
    assert.equal(nodes.filter(node => node.type === 'paragraph').length, 1);
    assert.equal(nodes.find(node => node.type === 'paragraph').content[0].text, 'Body.');
    assert.equal(serialize(raw[0]).trim(), comment, 'Raw comments keep their bytes');
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source);
  });
}

test('an already-canonical commented document is an import-export byte fixpoint (LF)', () => {
  const source = '\\begin{document}    ' + comment + '\nBody.\n\n\\end{document}\n';
  const parsed = parseDocument(source);
  const doc = {type: 'doc', content: parsed.blocks.flatMap(importBlocks)};
  assert.equal(exportDocument(parsed, serialize(doc)), source);
});

test('CRLF comment bytes survive import and re-export', () => {
  const source = '\\begin{document}    ' + comment + '\r\nBody.\r\n\r\n\\end{document}\r\n';
  const parsed = parseDocument(source);
  const doc = {type: 'doc', content: parsed.blocks.flatMap(importBlocks)};
  const exported = exportDocument(parsed, serialize(doc));
  assert.equal(parsed.start, '\\begin{document}    ' + comment + '\r\n');
  assert.ok(exported.startsWith('\\begin{document}    ' + comment + '\r\n'));
  const reparsed = parseDocument(exported);
  assert.ok(reparsed);
  assert.equal(reparsed.start, parsed.start);
  assert.equal(exportDocument(reparsed, serialize({type: 'doc', content: reparsed.blocks.flatMap(importBlocks)})), exported);
});

test('preamble and post-section comments still keep their source bytes', () => {
  for (const eol of ['\n', '\r\n']) {
    const preamble = '% preamble note' + eol + '\\documentclass{article}' + eol;
    const source = preamble + '\\begin{document}' + eol + '\\section{Title}' + eol + '% after section' + eol + 'Body.' + eol + '\\end{document}' + eol;
    const parsed = parseDocument(source);
    assert.equal(parsed.start, preamble + '\\begin{document}' + eol);
    assert.ok(parsed.blocks.join('').includes('% after section' + eol));
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source);
    const nodes = parsed.blocks.flatMap(importBlocks);
    assert.deepEqual(nodes.map(node => node.type), ['heading', 'paragraph']);
  }
});
