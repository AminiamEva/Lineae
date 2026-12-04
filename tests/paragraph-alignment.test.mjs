import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const environments = ['center', 'centering', 'flushleft', 'flushright', 'raggedleft',
  'raggedright', 'sloppypar', 'samepage'];

test('each kernel alignment/paragraph environment is a source-backed container', () => {
  for (const name of environments) {
    const source = '\\begin{' + name + '}English 中文 \\(x\\).\\par Second.\\end{' + name + '}';
    const [node] = importBlocks(source);
    assert.equal(node.type, 'blockquote', name);
    assert.equal(node.attrs.latexEnvironment, name, name);
    assert.equal(serialize(node), source, name);
    assert.equal(serialize(JSON.parse(JSON.stringify(node))), source, name);
  }
});

test('declaration groups keep their commands inside the editable source', () => {
  const source = '\\begin{centering}First.\\par\\textbf{Bold} 中文.\\end{centering}';
  const [node] = importBlocks(source);
  assert.equal(node.content.length, 2);
  assert.equal(serialize(node), source);
});

test('editing an aligned paragraph replaces only its own bytes', () => {
  const source = '\\begin{document}\r\nBefore.\n\n\\begin{flushright}\r\nFirst.\r\n\\end{flushright}\r\n\r\nAfter.\n\\end{document}\r\n';
  const parsed = parseDocument(source);
  const document = {type: 'doc', content: parsed.blocks.flatMap(block => importBlocks(block))};
  const projection = sourceProjection(source, document);
  document.content[1].content[0].content[0].text = 'Changed';
  const edits = richSourceChanges(projection, document);
  assert.ok(edits);
  const applied = edits.toReversed().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  assert.equal(applied, source.replace('First.', 'Changed'));
});
