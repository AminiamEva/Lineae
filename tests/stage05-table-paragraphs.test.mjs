import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
test('ST05-BUG-110 physical paragraph newlines are not table row boundaries',()=>{
 for(const merged of [false,true]) {
  const cell=merged?'\\multirow{2}{*}{alpha\n\ngamma}':'alpha\n\ngamma';
  const [table]=importBlocks('\\begin{tabular}{ll}\n'+cell+' & beta \\\\\n & delta \\\\\n\\end{tabular}');
  assert.equal(table.type,'table');
  assert.equal(table.content.length,2);
  assert.equal(table.content[0].content[0].content.length,2);
  assert.equal(table.content[0].content[0].content[1].content[0].text,'gamma');
 }
});

