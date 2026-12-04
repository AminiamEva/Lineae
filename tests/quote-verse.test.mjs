import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {importTextEnvironment} from '../apps/web/latex/text-environments.mjs';

test('quote, quotation and verse keep their source through the shared container', () => {
  const children = source => importBlocks(source);
  for (const name of ['quote', 'quotation', 'verse', 'altverse', 'patverse']) {
    const source = '\\begin{' + name + '}First line.\\\\\nSecond line.\\par Third.\n\\end{' + name + '}';
    const node = importTextEnvironment(source, children, {includeQuote: true, documentClass: 'article'});
    assert.ok(node, name);
    assert.equal(node.attrs.latexEnvironment, name);
    assert.equal(serialize(node), source, name);
    assert.equal(serialize(JSON.parse(JSON.stringify(node))), source, name);
  }
});

test('quote and quotation differ only in the paragraph indent declaration', () => {
  const quote = importTextEnvironment('\\begin{quote}First.\\par Second.\\end{quote}', importBlocks,
    {includeQuote: true, documentClass: 'article'});
  const quotation = importTextEnvironment('\\begin{quotation}First.\\par Second.\\end{quotation}', importBlocks,
    {includeQuote: true, documentClass: 'article'});
  assert.equal(quote.attrs.latexEnvironment, 'quote');
  assert.equal(quotation.attrs.latexEnvironment, 'quotation');
  assert.equal(quote.content.length, 2);
  assert.equal(quotation.content.length, 2);
});
