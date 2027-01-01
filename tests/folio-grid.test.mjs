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

test('adding a row or removing a rule cannot reinterpret the next bracket as a height',()=>{
  for(const gap of ['','  ',' % preserved\r\n ']){
    const source='\\begin{tabular}{lr}[tag]&B\\\\\\hline'+gap+'[note]&D\\\\\\end{tabular}';
    const row=edit(source,'rowAbove',0,0).result;
    assert.ok(row.includes('\\lbrack{}tag]&B'));
    assert.equal(edit(source,'hline',0,0).result,source.replace('\\hline'+gap+'[',gap+'\\lbrack{}'));
    assert.equal(new Manuscript(row).doc.blocks[0].rows[1][0].runs.map(r=>r.text).join(''),'[tag]');
  }
});
test('removing the first row leaves a writable empty cell immediately after a rule',()=>{
  const m=new Manuscript('\\begin{tabular}{lr}\\hline&A\\\\&B\\\\\\end{tabular}',{xe:true});
  const op=tableAction(m,'removeRow');
  m.apply(op.edits,op.next);
  assert.equal(m.selection.head,m.doc.blocks[0].rows[0][0].bodyFrom);
  const type=textChange(m,null,'X');
  m.apply(type.edits,type.next);
  assert.ok(m.source.includes('\\hline X&B'));
});
