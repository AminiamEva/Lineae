import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,caret} from '../apps/web/folio/model.mjs';
import {tableAction} from '../apps/web/folio/operations.mjs';

const grid=String.raw`\begin{tabular}{|l|c|r|}\toprule A&B&E\\\midrule C&D&F\\\bottomrule\end{tabular}`;
function edit(source,action,i,j){
  const m=new Manuscript(source),table=m.doc.blocks[0];
  m.selection=caret(table.rows[i][j].bodyFrom);
  const change=tableAction(m,action);
  assert.ok(change,action);
  m.apply(change.edits,change.next);
  const result=m.source,{block,part}=inside(m.doc,m.selection.head);
  assert.equal(block.type,'table');
  assert.ok(part);
  const column=block.rows.flat().indexOf(part)%block.rows[0].length;
  m.history();
  assert.equal(m.source,source);
  m.history(true);
  assert.equal(m.source,result);
  return {result,column};
}
test('compact booktabs control words stay terminated and column rules keep their counts',()=>{
  const {result}=edit(grid,'removeColumn',0,0);
  assert.match(result,/\\toprule B&E/);
  assert.match(result,/\\midrule D&F/);
  assert.ok(result.includes('{|c|r|}'));
  assert.ok(edit(grid,'removeColumn',1,1).result.includes('{|l|r|}'));
  assert.ok(edit(grid,'removeColumn',1,2).result.includes('{|l|c|}'));
});
test('deleting an edge row keeps the exterior rule and discards the obsolete divider',()=>{
  for(const i of [0,1]){
    const {result}=edit(grid,'removeRow',i,1);
    assert.match(result,/\\toprule\s+\w/);
    assert.doesNotMatch(result,/midrule/);
    assert.match(result,/\\bottomrule/);
  }
});
test('insertions target the new column with intervening hard line breaks and padding intact',()=>{
  const s=grid.replace(' A','\r\n A').replace(' C','\r\n C');
  for(const i of [0,1])for(const j of [0,1,2]){
    assert.equal(edit(s,'column',i,j).column,j+1);
    assert.equal(edit(s,'columnLeft',i,j).column,j);
  }
});
