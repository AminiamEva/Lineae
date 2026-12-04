import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {savedBoxCommand,savedBoxRegisters} from '../apps/web/latex/text-environments.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {richSourceChanges,sourceProjection} from '../apps/web/src/editor/source-sync.js';

const first = source => importBlocks(source)[0];

test('minipage keeps [outer][height][inner]{width} outside the editable body', () => {
  const source = String.raw`\begin{minipage}[t][2cm][c]{3cm}Body 中文.\par Second.\end{minipage}`;
  const box = first(source);
  assert.equal(box.type, 'blockquote');
  assert.equal(box.attrs.latexEnvironment, 'minipage');
  assert.equal(box.attrs.atomicBox, true);
  assert.equal(serialize(box), source);
  box.content[0].content[0].text = 'Changed';
  const output = serialize(box);
  assert.ok(output.startsWith('\\begin{minipage}[t][2cm][c]{3cm}'));
  assert.ok(output.includes('Changed'));
  assert.equal(output.includes('Body'), false);
});

test('varwidth shares the argument order and marks the box atomic', () => {
  const source = String.raw`\begin{varwidth}{6cm}Small.\end{varwidth}`;
  const box = first(source);
  assert.equal(box.attrs.latexEnvironment, 'varwidth');
  assert.equal(box.attrs.atomicBox, true);
  assert.equal(serialize(box), source);
});

test('lists inside a minipage keep their own nodes', () => {
  const source = String.raw`\begin{minipage}{5cm}\begin{itemize}\item A\item B\end{itemize}\end{minipage}`;
  const box = first(source);
  assert.equal(box.content[0].type, 'bulletList');
  assert.equal(box.content[0].content.length, 2);
  assert.equal(serialize(box), source);
});

test('minipage preserves mixed newlines, nested boxes and protected source during a neighboring edit', () => {
  const box='\\begin{minipage}{.5\\textwidth}\r\n% \\end{minipage}\r\n\\begin{other}\n\\end{other}\r\n\n\\begin{minipage}{2cm}X\\end{minipage}\n\\end{minipage}';
  const source='\\documentclass{article}\r\n\\begin{document}\nBefore.\r\n\n'+box+'\r\n\nAfter.\n\\end{document}';
  const doc={type:'doc',content:parseDocument(source).blocks.flatMap(importBlocks)};
  assert.equal(doc.content[1].attrs.latexEnvironment,'minipage');
  assert.match(doc.content[1].content.find(node=>node.type==='raw').attrs.source,/\\begin\{other\}/);
  assert.equal(serialize(doc.content[1]).trimEnd(),box);
  const projection=sourceProjection(source,doc);
  assert.deepEqual(richSourceChanges(projection,doc),[]);
  doc.content[0].content[0].text='Edited.';
  const [{from,to,insert}]=richSourceChanges(projection,doc);
  assert.equal(source.slice(0,from)+insert+source.slice(to),source.replace('Before.','Edited.'));
  doc.content.splice(1,1);
  assert.equal(richSourceChanges(projection,doc),null);
});

test('minipage* is unresolved and lrbox preserves its declaration while resolving usebox', () => {
  const star = String.raw`\begin{minipage*}{2cm}x\end{minipage*}`;
  assert.deepEqual(importBlocks(star), [{type: 'raw', attrs: {source: star}}]);
  const lrbox = String.raw`\begin{lrbox}{\mybox}Hidden.\end{lrbox}`;
  assert.deepEqual(importBlocks(lrbox), [{type: 'raw', attrs: {source: lrbox}}]);
  assert.deepEqual([...savedBoxRegisters('% \\newsavebox{\\comment}\n\\newsavebox{\\mybox}')],['\\mybox']);
  assert.deepEqual(savedBoxCommand(String.raw`\begin{lrbox}{\mybox}Mixed 中文 $a+b$\end{lrbox}`),
    {name:'\\mybox',parts:[{text:'Mixed 中文 '},{math:'a+b'}]});
  assert.deepEqual(savedBoxCommand(String.raw`\usebox{\mybox}`),{name:'\\mybox'});
  assert.deepEqual(savedBoxCommand(String.raw`\begin{lrbox}{\mybox}\unknown{a}\end{lrbox}`),
    {name:'\\mybox',unsupported:true});
});
