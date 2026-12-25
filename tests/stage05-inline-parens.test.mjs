import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {inlineSourceRange} from '../apps/web/src/editor/source-sync.js';

test('math in prose keeps its original command, wrappers and literal boundaries',()=>{
 const source=String.raw`A \ensuremath {x^{2}+\frac{1}{n}} and $z$, \alpha+\beta, E=mc^2, x_{i}, \sqrt[3]{a}, \sum_{i=0}^{n} end.`;
 const [paragraph]=importBlocks(source);
 assert.equal(paragraph.type,'paragraph');
 assert.deepEqual(paragraph.content.filter(n=>n.type==='math').map(n=>n.attrs.delimiter),['\\ensuremath {','$']);
 assert.deepEqual(paragraph.content.filter(n=>n.type==='rawInline').map(n=>n.attrs.mathPreview),
   ['\\alpha+\\beta','E=mc^2','x_{i}','\\sqrt[3]{a}','\\sum_{i=0}^{n}']);
 assert.equal(serialize(paragraph).trim(),source);
 for(const [i,node] of paragraph.content.entries()){
   if(node.type!=='rawInline')continue;
   const {from,to}=inlineSourceRange(source,paragraph,i);
   assert.equal(source.slice(from,to),node.attrs.source);
 }
 for(const input of ['\\verb|\\alpha|','file_name','\\frac{1}','\\unknown{x}','a\\_b','\\ensuremath{x']){
   const [block]=importBlocks('Before '+input+' after');
   assert.ok(!block.content?.some(n=>n.attrs?.mathPreview||n.type==='math'),input);
 }
});
test('ST05-BUG-109 ordinary parentheses do not close backslash-delimited math',()=>{
 for(const value of ['f(x)','f(g(x))',String.raw`\left(x\right)`]) {
  const [node]=importBlocks('Inline \\('+value+'\\) end.');
  assert.equal(node.type,'paragraph');
  assert.equal(node.content.find(n=>n.type==='math').attrs.latex,value);
 }
 const [node]=importBlocks(String.raw`Inline \(f(x)\) and \(g(y)\).`);
 assert.equal(node.content.filter(n=>n.type==='math').length,2);
});
