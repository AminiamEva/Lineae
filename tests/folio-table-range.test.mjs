import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,caret} from '../apps/web/folio/model.mjs';
import * as grid from '../apps/web/folio/table-paste.mjs';
import {tableBorders,captionField} from '../apps/web/folio/ribbon-edits.mjs';
import * as tools from '../apps/web/folio/table-tools.mjs';
import {remove,textChange,tableAction,cellMove,split} from '../apps/web/folio/operations.mjs';

const fixture=(middle='bb',xe=false)=>new Manuscript([
  '\\documentclass{article}','\\begin{document}','\\begin{tabular}{|l|l|l|l|}',
  'aa&ab&ac&ad \\\\ % first','ba&'+middle+'&bc&bd \\\\','ca&cb&cc&cd \\\\',
  '\\end{tabular}','\\end{document}',
].join('\r\n'),{xe});
const rows=m=>m.doc.blocks[0].rows;
const view=m=>({lines:rows(m).flat().map(part=>({part}))});
const values=m=>rows(m).map(row=>row.map(c=>m.source.slice(c.bodyFrom,c.bodyTo)));
function range(m,i,j,k,l){
  const r=rows(m);
  return grid.cellSelection(m,view(m),r[i][j].bodyFrom+1,r[k][l].bodyTo);
}
function apply(m,op){
  const before=m.source,selected=m.selection;
  assert.ok(op);
  m.apply(op.edits,op.next);
  const after=m.source;
  assert.deepEqual(values(new Manuscript(after,{xe:m.xe})),values(m));
  m.history();
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,selected);
  m.history(true);
  assert.equal(m.source,after);
  assert.deepEqual(m.selection,op.next);
}
test('four drag directions select only the mapped rectangle, unlike linear source selections',()=>{
  for(const xe of [false,true]){
    const m=fixture('bb',xe);
    for(const [a,b] of [[0,1],[1,0]]){
      for(const [c,d] of [[1,2],[2,1]]){
        m.selection=range(m,a,c,b,d);
        assert.ok(m.selection.grid);
        assert.equal(grid.copyCells(m,view(m)).text,'ab\tac\nbb\tbc');
        assert.deepEqual([...m.selection.grid.starts],rows(m).slice(0,2).flatMap(row=>row.slice(1,3).map(c=>c.bodyFrom)));
        const {anchor,head}=m.selection;
        m.selection={anchor,head};
        assert.equal(grid.copyCells(m,view(m)),undefined);
        assert.equal(remove(m,view(m),true),undefined);
      }
    }
  }
});
test('cut, immediate paste, ordinary typing and uneven TSV preserve outside bytes and selection history',()=>{
  const m=fixture(),source=m.source;
  m.selection=range(m,1,1,0,2);
  const copy=grid.copyCells(m,view(m));
  assert.equal(textChange(m,view(m),'x\ty\nz'),undefined);
  apply(m,remove(m,view(m),false));
  assert.equal(m.source,source.replace('ab&ac','&').replace('bb&bc','&'));
  assert.equal(m.selection.head,rows(m)[0][1].bodyFrom);
  apply(m,grid.pasteCells(m,view(m),copy.text,copy.cells));
  assert.equal(m.source,source);
  m.selection=range(m,1,1,0,2);
  apply(m,textChange(m,view(m),'礼&'));
  assert.equal(m.source,source.replace('ab&ac','礼\\&&').replace('bb&bc','&'));
  assert.equal(m.selection.head,rows(m)[0][1].bodyTo);
});
test('selecting a column supports replacing, merging and splitting without touching its neighbours',()=>{
  const m=fixture();
  m.selection=grid.columnSelection(m,view(m),rows(m)[1][1]);
  assert.equal(grid.copyCells(m,view(m)).text,'ab\nbb\ncb');
  apply(m,textChange(m,view(m),'A\nB\nC'));
  assert.deepEqual(values(m).map(r=>r[1]),['A','B','C']);
  m.selection=grid.columnSelection(m,view(m),rows(m)[1][1]);
  apply(m,tools.tableCommand(m,{field:'merge'},view(m)));
  assert.equal(rows(m)[0][1].rowspan,3);
  apply(m,textChange(m,view(m),'!'));
  assert.equal(values(m)[0][1],'A B C!');
  apply(m,tools.tableCommand(m,{field:'split'},view(m)));
  assert.deepEqual(values(m).map(r=>r[1]),['A B C!','','']);
});
test('the split wrapper still allows editing and pasting the restored grid without rewriting its format',()=>{
  const m=fixture();
  m.selection=range(m,0,1,0,2);
  apply(m,tools.tableCommand(m,{field:'merge'},view(m)));
  apply(m,textChange(m,view(m),'!'));
  apply(m,tools.tableCommand(m,{field:'split'},view(m)));
  assert.equal(values(m)[0][1],'ab ac!');
  m.selection=caret(rows(m)[0][1].bodyFrom);
  apply(m,textChange(m,view(m),'alpha\tbeta\none\ttwo'));
  assert.match(m.source,/\\multicolumn\{1\}\{l\|\}\{alpha\}/);
  assert.equal(inside(m.doc,m.selection.head).part,rows(m)[1][2]);
  assert.equal(values(m)[1][2],'two');
  const restored=m.source;
  m.selection=caret(rows(m).at(-1).at(-1).bodyTo);
  apply(m,cellMove(m,1));
  assert.equal(inside(m.doc,m.selection.head).part,rows(m)[3][0]);
  apply(m,tableAction(m,'removeRow'));
  assert.equal(m.source,restored);
  assert.equal(tableAction(m,'column'),undefined);
});
test('one-column templates do not unlock nonrectangular or opaque grids',()=>{
  for(const [spec,xe] of [
    ['\\multicolumn{2}{l}{A}&B \\\\ C&D&E',false],
    ['\\multicolumn{1}{l}{A}&B&C \\\\ \\noalign{\\vskip1pt} D&E&F',false],
    ['\\multicolumn{1}{l}{A}&B&C \\\\ D&E',true],
    ['\\multirow{2}{*}{A}&B&C \\\\ &E&F',false],
  ]){
    const m=new Manuscript('\\begin{tabular}{lll}'+spec+'\\end{tabular}',{xe});
    assert.ok(m.doc.blocks[0].fixedGrid);
    m.selection=caret(rows(m).at(-1).at(-1).bodyTo);
    assert.equal(tableAction(m,'row'),undefined);
    assert.equal(grid.columnSelection(m,view(m),rows(m)[0][0]),undefined);
    assert.equal(grid.pasteCells(m,view(m),'A\tB'),undefined);
  }
});
test('Enter uses the actual column after a span and respects a private multicolumn template',()=>{
  for(const xe of [false,true])for(const [columns,alignment,canSplit] of [
    ['lp{3cm}l','c',[true,true]],
    ['llp{3cm}','c',[true,false]],
    ['p{3cm}rl','|c|',[true,true]],
    ['lll','p{3cm}',[false,true]],
    ['lll','>{\\bfseries}l',[false,true]],
  ]){
    const source='\\begin{tabular}{'+columns+'}\\multicolumn{2}{'+alignment+'}{Span}&Third\\\\A&B&C\\\\\\end{tabular}';
    for(const [i,word] of ['Span','Third'].entries()){
      const m=new Manuscript(source,{xe});
      m.selection=caret(rows(m)[0][i].bodyFrom+1);
      if(!canSplit[i]){
        assert.equal(split(m),undefined);
        assert.equal(m.source,source);
        continue;
      }
      apply(m,split(m));
      assert.equal(m.source,source.replace(word,'\\shortstack{\\strut{}'+word[0]+'\\\\\\strut{}'+word.slice(1)+'}'));
      assert.equal(inside(m.doc,m.selection.head).part,rows(m)[0][i]);
    }
  }
});
test('unmapped ink, hidden anchors and changed coordinates cannot be overwritten',()=>{
  const m=fixture(),layout=view(m);
  m.selection=range(m,0,1,2,2);
  layout.lines.splice(5,1);
  assert.equal(grid.copyCells(m,layout),undefined);
  assert.equal(remove(m,layout,true),undefined);
  m.selection.grid.starts.delete(rows(m)[1][1].bodyFrom);
  assert.equal(remove(m,view(m),true),undefined);
  const hidden=fixture('bb\\label{here}',true);
  assert.equal(range(hidden,0,1,2,2),undefined);
});
test('native Tab skips unverified cells in both directions and never treats an unplaced tail as the grid end',()=>{
  const m=fixture(),layout={...view(m),views:[{}]},cells=rows(m).flat();
  layout.lines.splice(4,4);
  m.selection=caret(cells[3].bodyTo);
  const tab=dir=>cellMove(m,dir,layout);
  m.selection=tab(1).next;
  assert.equal(m.selection.head,cells[8].bodyTo);
  m.selection=tab(-1).next;
  assert.equal(m.selection.anchor,cells[3].bodyFrom);
  layout.lines.splice(4);
  assert.equal(tab(1),undefined);
  m.selection=caret(cells.at(-1).bodyTo);
  assert.equal(tab(1),undefined);
  // The same source in Draft keeps its provisional blank grid.
  assert.ok(cellMove(m,1,{lines:[]}).edits);
});
test('bold on a reversed rectangle is one atomic edit and reversible without affecting surrounding cells',()=>{
  const m=fixture(),before=m.source;
  m.selection=range(m,2,1,1,2);
  apply(m,tools.formatCells(m,view(m),'bold'));
  assert.equal(m.source,before.replace(/\b[bc][bc]\b/g,'\\textbf{$&}'));
  assert.equal(grid.copyCells(m,view(m)).text,'bb\tbc\ncb\tcc');
  apply(m,tools.formatCells(m,view(m),'bold'));
  assert.equal(m.source,before);
});
test('alignment edits only the rectangle’s columns and preserves paragraph widths, row content and selection',()=>{
  for(const fit of [false,true]){
    const m=fixture();
    if(fit)apply(m,tools.tableCommand(m,{field:'fitPage',value:true},view(m)));
    m.selection=range(m,2,1,1,2);
    const before=m.source;
    apply(m,tools.tableCommand(m,{field:'align',value:'center'},view(m)));
    assert.deepEqual(m.doc.blocks[0].align,['l','c','c','l']);
    assert.deepEqual(m.source.match(/p\{[\d.]+pt\}/g),before.match(/p\{[\d.]+pt\}/g));
    assert.equal(grid.copyCells(m,view(m)).text,'bb\tbc\ncb\tcc');
    if(fit)assert.equal(m.source.match(/\\usepackage\{array\}/g).length,1);
    apply(m,tools.tableCommand(m,{field:'align',value:'flushleft'},view(m)));
    assert.equal(m.source.replace('\\usepackage{array}\r\n',''),before);
  }
});

test('caption and rule changes preserve every rectangular source address',()=>{
  const m=fixture();
  m.selection=range(m,2,1,1,2);
  for(const edit of [()=>tableBorders(m,'horizontal'),()=>captionField(m,m.doc.blocks[0],'tableCaption').apply('Note')]){
    apply(m,edit());
    assert.equal(grid.copyCells(m,view(m)).text,'bb\tbc\ncb\tcc');
    assert.ok(m.selection.anchor>m.selection.head);
    assert.equal(inside(m.doc,m.selection.grid.anchor).part,rows(m)[2][1]);
  }
});
