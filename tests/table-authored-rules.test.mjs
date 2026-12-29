import test from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks,serialize} from '../apps/web/src/editor/latex-codec.js';
const table=(cols,body,float)=>[...(float?['\\begin{table}']:[]),'\\begin{tabular}{'+cols+'}',...body,'\\end{tabular}',...(float?['\\end{table}']:[])].join('\n');
const h='\\hline',a='A & B \\\\',b='C & D \\\\';
for(const float of [true,false]){
  test('T02 change column alignment without changing the vertical rules, float='+float,()=>{
    for(const cols of ['|ll|','|l|l|','||l|l||','l|l'])for(const rows of [[h,a,b,h],[h,a,h,b,h]]){
      const [node]=importBlocks(table(cols,rows,float));
      node.attrs.columns=cols.replace('l','c');
      const source=serialize(node);
      assert.ok(source.includes('{'+node.attrs.columns+'}'),source);
      assert.equal(importBlocks(source)[0].attrs.columns,node.attrs.columns);
    }
  });
  test('T03 preserve trailing hline, float='+float,()=>{
    for(const rows of [[a,b,h],[a,'\\cline{1-1}',b,h],[h,a,b,h],[h,a,h,b,h]]){
      const [node]=importBlocks(table('ll',rows,float));
      node.attrs.columns='cl';
      const source=serialize(node);
      assert.equal(source.match(/\\hline/g)?.length,rows.filter(r=>r===h).length,source);
      assert.deepEqual(importBlocks(source)[0].attrs.trailingRules,[h]);
    }
  });
}

test('T04 double lines survive a column change, including the trailing pair',()=>{
  const [node]=importBlocks(table('ll',[h,h,a,h,h,b,h,h]));
  node.attrs.columns='cl';
  const source=serialize(node);
  assert.equal(source.match(/\\hline/g)?.length,6);
  const [after]=importBlocks(source);
  assert.deepEqual(after.attrs.trailingRules,[h,h]);
  for(const row of after.content)assert.deepEqual(row.attrs.rules,[h,h]);
});
