import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
test('ST05-BUG-109 ordinary parentheses do not close backslash-delimited math',()=>{
 for(const value of ['f(x)','f(g(x))',String.raw`\left(x\right)`]) {
  const [node]=importBlocks('Inline \\('+value+'\\) end.');
  assert.equal(node.type,'paragraph');
  assert.equal(node.content.find(n=>n.type==='math').attrs.latex,value);
 }
 const [node]=importBlocks(String.raw`Inline \(f(x)\) and \(g(y)\).`);
 assert.equal(node.content.filter(n=>n.type==='math').length,2);
});

