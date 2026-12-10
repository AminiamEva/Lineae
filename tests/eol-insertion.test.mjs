import {test} from 'node:test';
import assert from 'node:assert/strict';
import {eolAt, eolOf} from '../apps/web/latex/eol.mjs';
import {writeDocumentMetadata} from '../apps/web/latex/document-metadata.mjs';
import {composeProject} from '../apps/web/src/project/include-document.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

test('eolAt resolves the line containing the index, never splitting CRLF pairs', () => {
  assert.equal(eolAt('a\nb\nc', 0), '\n');
  assert.equal(eolAt('a\nb\nc', 2), '\n');
  assert.equal(eolAt('a\nb\nc', 5), '\n');
  assert.equal(eolAt('a\r\nb\r\nc', 0), '\r\n');
  assert.equal(eolAt('a\r\nb\r\nc', 3), '\r\n');
  assert.equal(eolAt('a\r\nb\r\nc', 2), '\r\n'); // inside the \r\n pair
  assert.equal(eolAt('a\r\nb\r\nc', 6), '\r\n');
  assert.equal(eolAt('a\nb\r\nc\rd', 0), '\n');
  assert.equal(eolAt('a\nb\r\nc\rd', 3), '\r\n');
  assert.equal(eolAt('a\nb\r\nc\rd', 6), '\r');
  assert.equal(eolAt('a\rb', 0), '\r');
  assert.equal(eolAt('a\rb', 2), '\r');
  assert.equal(eolAt('no breaks'), '\n');
  assert.equal(eolAt(''), '\n');
  assert.equal(eolOf('a\r\nb'), '\r\n');
  assert.equal(eolOf('plain'), '\n');
});

test('metadata insertion keeps preamble LF and body CRLF at the junction', () => {
  const source = '\\documentclass{article}\n\\begin{document}\nFirst.\r\n\r\nSecond.\r\n\\end{document}\n';
  const result = writeDocumentMetadata(source, 'title', 'My Title');
  assert.ok(result);
  assert.equal(result.draft,
    '\\documentclass{article}\n\\title{My Title}\n\\date{}\n\\begin{document}\n\\maketitle\r\n\r\nFirst.\r\n\r\nSecond.\r\n\\end{document}\n');
  assert.equal(result.change.insert, '\\title{My Title}\n\\date{}\n\\begin{document}\n\\maketitle\r\n\r\n');
  assert.equal(result.addMaketitle, true);
});

test('regions of CRLF files carry their file EOL even when the slice has no breaks', () => {
  const files = new Map([
    ['main.tex', {id: '0', path: 'main.tex', draft: '\\input{a}\r\n', kind: 'tex'}],
    ['a.tex', {id: '1', path: 'a.tex', draft: '\\section{One}\r\nFirst.\r\n\\input{b}\r\nTail', kind: 'tex'}],
    ['b.tex', {id: '2', path: 'b.tex', draft: 'Included.\r\n', kind: 'tex'}],
  ]);
  const composed = composeProject({files, file: id => [...files.values()].find(f => f.id === id)}, '0');
  assert.deepEqual(composed.issues, []);
  const tail = composed.regions.find(r => r.path === 'a.tex' && r.doc.content[0]?.type === 'paragraph');
  assert.ok(tail, 'tail region after the include edge exists');
  assert.equal(tail.eol, '\r\n');
});

test('appending a typing paragraph after a mixed-EOL body uses the local EOL', () => {
  const text = '\\documentclass{article}\r\n\\begin{document}\r\nFirst.\n\\end{document}\r\n';
  const initial = {content: parseDocument(text).blocks.flatMap(importBlocks)};
  const doc = structuredClone(initial);
  doc.content.push({type: 'paragraph'});
  const projection = sourceProjection(text, initial);
  assert.ok(projection);
  const changes = richSourceChanges(projection, doc);
  assert.ok(changes);
  assert.equal(changes.length, 1);
  assert.ok(changes[0].insert.startsWith('\n'), `insertion used local LF: ${JSON.stringify(changes[0].insert)}`);
  assert.ok(!changes[0].insert.includes('\r\n'));
});

test('typing-gap spacing between CRLF blocks stays CRLF', () => {
  const text = 'First.\r\n\r\nSecond.\r\n';
  const initial = {content: parseDocument(text, {fragment: true}).blocks.flatMap(importBlocks)};
  assert.equal(initial.content.length, 2);
  const doc = structuredClone(initial);
  doc.content.splice(1, 0, {type: 'paragraph'});
  const projection = sourceProjection(text, initial, {fragment: true});
  assert.ok(projection);
  const changes = richSourceChanges(projection, doc);
  assert.ok(changes);
  for (const change of changes) assert.ok(!change.insert.includes('\n') || change.insert.includes('\r\n'), JSON.stringify(changes));
});
