import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,caret} from '../apps/web/folio/model.mjs';
import {tableAction,textChange} from '../apps/web/folio/operations.mjs';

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

test('typing right after a grid edit targets the cell, never the preceding TeX rule',()=>{
  const padded=String.raw`\begin{tabular}{|l|r|}\hline A & B \\\hline C & D \\\hline\end{tabular}`;
  const compact=String.raw`\begin{tabular}{lr}\hline$x$&B\\\hline$y$&D\\\hline\end{tabular}`;
  for(const [source,action,expected] of [
    [grid,'rowAbove',/\\midrule X +&/],
    [grid,'columnLeft',/\\midrule X +& +C/],
    [padded,'removeColumn',/\\hline +XD /],
    [compact,'removeColumn',/\\hline B\\\\\\hline XD/],
    [compact,'removeRow',/\\hline X\$x\$/],
  ]){
    const m=new Manuscript(source);
    m.selection=caret(m.doc.blocks[0].rows[1][0].bodyFrom);
    const edit=tableAction(m,action);
    m.apply(edit.edits,edit.next);
    const type=textChange(m,null,'X');
    assert.ok(type,action);
    m.apply(type.edits,type.next);
    assert.match(m.source,expected);
    assert.equal(m.source[m.selection.head-1],'X');
    const result=m.source;
    m.history();m.history();
    assert.equal(m.source,source);
    m.history(true);m.history(true);
    assert.equal(m.source,result);
  }
});

test('fixed grids redistribute available width on insertion, deletion and equalization',()=>{
  const source=grid.replace('|l|c|r|','|p{70.00pt}|p{90.00pt}|p{80.00pt}|');
  for(const i of [0,1])for(const j of [0,1,2]){
    for(const action of ['column','columnLeft','removeColumn','distributeColumns']){
      const {result,column}=edit(source,action,i,j);
      const widths=[...result.matchAll(/p\{([\d.]+)pt\}/g)].map(m=>Number(m[1]));
      assert.equal(column,action==='column'?j+1:action==='removeColumn'?Math.max(0,j-1):j);
      assert.equal(widths.length,action==='removeColumn'?2:action==='distributeColumns'?3:4);
      assert.ok(Math.abs(widths.reduce((a,w)=>a+w+12.4,0)-277.2)<0.03);
      if(action==='distributeColumns')assert.deepEqual(widths,[80,80,80]);
    }
  }
});

test('horizontal spans keep rules and inline content, split keeps text in first cell',()=>{
  const {result}=edit(grid,'mergeRight',1,1);
  assert.equal(result,grid.replace('D&F','\\multicolumn{2}{|c|}{D F}'));
  assert.equal(edit(result,'splitCell',1,1).result,grid.replace('D&F','D F & '));
  for(const source of [grid.replace('D&F','D% note\n&F'),grid.replace('D&F','D&\\opaque{F}')]){
    const m=new Manuscript(source);
    m.selection=caret(source.indexOf('D'));
    assert.equal(tableAction(m,'mergeRight'),undefined);
  }
});
