import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {importTextEnvironment, serializeTextEnvironment, textEnvironmentNames} from '../apps/web/latex/text-environments.mjs';

const importChildren = source => importBlocks(source);
const container = (source, name, options = {}) => {
  const node = importTextEnvironment(source, importChildren, {includeQuote: true, documentClass: 'article', ...options});
  assert.ok(node, name);
  assert.equal(node.type, 'blockquote');
  assert.equal(node.attrs.latexEnvironment, name);
  return node;
};

test('the shared registry names the class environments this block edits', () => {
  for (const name of ['abstract', 'center', 'quote', 'titlepage']) {
    assert.ok(textEnvironmentNames().includes(name), name);
  }
});

test('center keeps CRLF, comments, nested environments and mixed prose/math byte for byte', () => {
  const source = ' \r\n' + String.raw`\begin{center}` + '\r\n' +
    String.raw`% fake \end{center}` + '\n' +
    String.raw`First $x$ and \(y\).` + '\r\n' +
    String.raw`\textbf{粗体} 中文 English.` + '\r\n\n' +
    String.raw`Second.` + '\r\n' +
    String.raw`\begin{center}Inner\end{center}` + '\r\n' +
    String.raw`\end{center}` + ' \r\n';
  const node = container(source, 'center');
  assert.equal(serialize(node), source);
  assert.equal(serializeTextEnvironment(node, serialize), source);
});

test('quote, abstract and titlepage use the same container without a second patch format', () => {
  const samples = [
    ['quote', '\\begin{quote}\r\nEnglish $x$.\r\n\n中文段落。\r\n\\end{quote}'],
    ['abstract', '\\begin{abstract}\r\n摘要 mixed English.\r\n\n$$\r\nx+y\r\n$$\r\n\\end{abstract}'],
    ['titlepage', '\\begin{titlepage}\n中文 title English.\n\nSecond.\n\\end{titlepage}'],
  ];
  for (const [name, source] of samples) {
    const node = container(source, name);
    assert.equal(serialize(node), source, name);
    assert.equal(serialize(JSON.parse(JSON.stringify(node))), source, name);
  }
});

test('an edited paragraph replaces only its own range and restoring undoes the patch', () => {
  const source = String.raw`\begin{center}First \textbf{bold}.\par Second.\end{center}`;
  const node = container(source, 'center');
  const before = structuredClone(node);
  node.content[0].content[0].text = 'Changed ';
  const edited = serializeTextEnvironment(node, serialize);
  assert.equal(edited, source.replace('First ', 'Changed '));
  assert.equal(serialize(node), edited);
  node.content = before.content;
  assert.equal(serialize(node), source);
});

test('structural changes, protected Raw children and noncanonical source fall back to Source', () => {
  const source = String.raw`\begin{center}First.\par Second.\unknown{keep}\end{center}`;
  const node = container(source, 'center');
  const raw = node.content.find(child => child.type === 'raw');
  assert.ok(raw);
  raw.attrs.source = String.raw`\unknown{changed}`;
  assert.equal(serializeTextEnvironment(node, serialize), null);

  const plain = container(String.raw`\begin{center}First.\end{center}`, 'center');
  plain.content.push({type: 'paragraph', content: [{type: 'text', text: 'Extra'}]});
  assert.equal(serializeTextEnvironment(plain, serialize), null);

  const noncanonical = container('\\begin{center}First.% keep\n\\end{center}', 'center');
  noncanonical.content[0].content[0].text = 'Changed';
  assert.equal(serializeTextEnvironment(noncanonical, serialize), null);
});

test('class restrictions still gate abstract and titlepage', () => {
  assert.equal(importTextEnvironment('\\begin{titlepage}x\\end{titlepage}', importChildren, {documentClass: 'memoir'}), null);
  assert.equal(importTextEnvironment('\\begin{titlepage}x\\end{titlepage}', importChildren, {documentClass: 'article'})?.attrs.latexEnvironment, 'titlepage');
  assert.equal(importTextEnvironment('\\begin{abstract}x\\end{abstract}', importChildren, {documentClass: 'memoir'}), null);
  assert.equal(importTextEnvironment('\\begin{abstract}x\\end{abstract}', importChildren)?.attrs.latexEnvironment, 'abstract');
});
