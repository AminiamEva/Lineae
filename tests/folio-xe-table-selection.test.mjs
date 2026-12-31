import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';
import {copyCells,pasteCells} from '../apps/web/folio/table-paste.mjs';
import {selectGrid,moveGrid,pickGrid,selectionBox,extendGrid} from '../apps/web/folio/xe-table-selection.mjs';

function model(mid='E'){
  const body='\\begin{tabular}{p{50pt}p{50pt}p{50pt}} A & B & C \\\\ D & '+mid+' & F \\\\ G & H & I \\end{tabular}';
  return new Manuscript(['\\documentclass{article}','\\begin{document}',body,'\\end{document}'].join('\r\n'),{xe:true});
}
function published(m){
  const block=m.doc.blocks[0];
  const lines=block.rows.flatMap((row,i)=>row.map((part,j)=>{
    const x=10+j*62,y=20+i*12;
    const cells=part.runs.map((r,index)=>({...r,x:x+index*5,width:5,...(r.type==='math'?{atom:r}:{})}));
    const stops=[{x,pos:part.bodyFrom},...cells.map(c=>({x:c.x+c.width,pos:c.to}))];
    return {page:1,y,base:y+9,x,height:12,width:cells.length*5,cells,stops,block,part,
      grid:{factor:1,from:x,to:x+cells.length*5,measure:50,em:10,column:320,padding:6,rule:.4,up:9,down:3}};
  }));
  return {xe:true,source:m.source,doc:m.doc,revision:m.revision,lines,views:[{scale:1}]};
}
test('Reverse rectangular drag copies TSV and clears only the chosen cells. Undo restores the rectangle',()=>{
  const m=model('$x$'),layout=published(m),before=m.source;
  const r=m.doc.blocks[0].rows;
  const sel=selectGrid(m,layout,r[2][1].bodyFrom,r[0][2].bodyFrom);
  assert.ok(sel.cellRange);
  m.selection=sel;
  assert.deepEqual(selectionBox(layout,sel),{x:66,y:20,width:124,height:36,page:1});
  const data=copyCells(m,layout);
  assert.equal(data.text,'B\tC\n$x$\tF\nH\tI');
  const op=textChange(m,layout,'');
  m.apply(op.edits,op.next);
  assert.ok(!m.source.includes('$x$'));
  for(const letter of ['A','D','G'])assert.ok(m.source.includes(' '+letter+' &'));
  m.history();
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,sel);
  assert.deepEqual(copyCells(m,published(m)),data);
  assert.equal(copyCells(m,layout),undefined);
  m.history(true);
  const paste=pasteCells(m,published(m),data.text,data.cells);
  m.apply(paste.edits,paste.next);
  assert.equal(m.source,before);
});
test('A linear text range is never promoted implicitly. Shape mismatches, partial maps and hidden labels fail atomically',()=>{
  for(const mid of ['E','E\\label{keep}']){
    const m=model(mid),layout=published(m),r=m.doc.blocks[0].rows;
    const anchor=r[0][1].bodyFrom,head=r[2][1].bodyTo;
    m.selection={anchor,head};
    assert.equal(copyCells(m,layout),undefined);
    assert.equal(textChange(m,layout,''),undefined);
    assert.equal(selectGrid(m,{...layout,lines:layout.lines.filter((_,i)=>i!==4)},anchor,head),undefined);
    const range=selectGrid(m,layout,anchor,head);
    if(mid!=='E'){assert.equal(range,undefined);continue;}
    m.selection=range;
    assert.equal(pasteCells(m,layout,'a\tb\tc'),undefined);
    assert.equal(pasteCells(m,{...layout,revision:9},''),undefined);
    const change=pasteCells(m,layout,'a&b\n$x$\nc');
    m.apply(change.edits,change.next);
    assert.ok(m.source.includes('A & a\\&b & C'));
    assert.ok(m.source.includes('D & \\$x\\$ & F'));
    assert.ok(m.source.includes('G & c & I'));
  }
});
test('Cell padding, Shift+arrow and Tab require the current page and complete targets',()=>{
  const m=model(),layout=published(m),r=m.doc.blocks[0].rows;
  assert.equal(pickGrid(m,layout,49,27).pos,r[0][0].bodyTo);
  assert.equal(pickGrid(m,layout,11,27),undefined);
  assert.equal(pickGrid(m,{...layout,targets:[{x:48,y:24,width:10,height:12}]},49,27),undefined);
  m.selection=caret(r[0][0].bodyFrom);
  assert.equal(extendGrid(m,layout,'ArrowRight'),undefined);
  m.selection=extendGrid(m,layout,'ArrowDown');
  assert.equal(copyCells(m,layout).text,'A\nD');
  m.selection=extendGrid(m,layout,'ArrowRight');
  assert.equal(copyCells(m,layout).text,'A\tB\nD\tE');
  assert.equal(moveGrid(m,layout,1).next.anchor,r[1][2].bodyFrom);
  assert.equal(moveGrid(m,{...layout,lines:layout.lines.filter((_,i)=>i!==5)},1),undefined);
  m.selection=caret(r[2][2].bodyTo);
  assert.equal(moveGrid(m,{...layout,inputOnly:true},1),undefined);
  assert.equal(moveGrid(m,{...layout,lines:layout.lines.slice(0,-1)},1),undefined);
  const op=moveGrid(m,layout,1);
  m.apply(op.edits,op.next);
  assert.equal(m.doc.blocks[0].rows.length,4);
});
