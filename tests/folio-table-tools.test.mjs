import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript,inside,caret,fields} from '../apps/web/folio/model.mjs';
import {tableCommand,tableTools} from '../apps/web/folio/table-tools.mjs';
import {cellMove,tableAction,textChange} from '../apps/web/folio/operations.mjs';
import {pasteCells} from '../apps/web/folio/table-paste.mjs';

const grid='\\begin{tabular}{|l|r|}\r\nAlpha & Beta \\\\\r\nOne & Two \\\\\r\n\\end{tabular}';
const documentFor=body=>'\\documentclass{article}\r\n\\begin{document}\r\n'+body+'\r\n\\end{document}';
const table=m=>m.doc.blocks.find(b=>b.type==='table');
function select(m,i,j,u=i,v=j){
  const r=table(m).rows;
  m.selection={head:r[i][j].bodyFrom,anchor:r[u][v].bodyTo};
}
const mapped=m=>({lines:table(m).rows.flat().map(part=>({part}))});
function apply(m,field,value){
  const original=m.source,selection=m.selection;
  const op=tableCommand(m,{field,value},mapped(m));
  assert.ok(op,field);
  assert.ok(m.apply(op.edits,op.next));
  const edited=m.source;
  const reopened=new Manuscript(edited,{xe:m.xe});
  assert.equal(table(reopened).columns,table(m).columns);
  m.history();
  assert.equal(m.source,original);
  assert.deepEqual(m.selection,selection);
  m.history(true);
  assert.equal(m.source,edited);
  assert.deepEqual(m.selection,op.next);
  const {block,part}=inside(m.doc,m.selection.head);
  assert.equal(block,table(m));
  assert.ok(part&&m.selection.head>=part.bodyFrom&&m.selection.head<=part.bodyTo);
  return part;
}

for(const xe of [false,true]){
  test('merge reversed cells and split without losing the original column template, xe='+xe,()=>{
    const m=new Manuscript(documentFor(grid),{xe});
    select(m,0,0,0,1);
    assert.equal(tableTools(m).merge,true);
    assert.equal(tableCommand(m,{field:'merge'},{lines:[]}),undefined);
    const merged=apply(m,'merge');
    assert.equal(merged.columns,2);
    assert.equal(m.source.slice(merged.bodyFrom,merged.bodyTo),'Alpha Beta');
    assert.equal(tableTools(m).split,true);
    const op=textChange(m,{},'!');
    m.apply(op.edits,op.next);
    assert.match(m.source,/\\multicolumn\{2\}\{\|l\|\}\{Alpha Beta!\}/);
    apply(m,'split');
    assert.equal(table(m).rows[0].length,2);
    assert.match(m.source,/\\multicolumn\{1\}\{\|l\|\}\{Alpha Beta!\}/);
    assert.ok(m.source.endsWith(documentFor(grid).slice(-47)));
  });
  test('vertical merge only writes the selected column and adds multirow to the preamble, xe='+xe,()=>{
    const m=new Manuscript(documentFor(grid),{xe});
    select(m,0,0,1,0);
    assert.equal(tableTools(m).merge,true);
    const merged=apply(m,'merge');
    assert.equal(merged.rowspan,2);
    assert.ok(m.source.includes('\\usepackage{multirow}\r\n\\begin{document}'));
    assert.ok(m.source.includes('\\multirow{2}{*}{Alpha One}'));
    assert.ok(m.source.includes('& Beta')&&m.source.includes('& Two'));
    apply(m,'split');
    assert.ok(!m.source.includes('\\multirow{'));
  });
}
test('partial ranges, non-grid spans and unavailable chapter packages cannot merge',()=>{
  const m=new Manuscript(grid);
  select(m,0,0,1,0);
  assert.equal(tableCommand(m,{field:'merge'},mapped(m)),undefined);
  select(m,0,0,0,1);
  m.selection.anchor--;
  assert.equal(tableCommand(m,{field:'merge'},mapped(m)),undefined);
  select(m,0,0,1,1);
  assert.equal(tableCommand(m,{field:'merge'},mapped(m)),undefined);
});
test('scalar style layers, rules and float controls preserve grid content, selection and history',()=>{
  const m=new Manuscript(documentFor(grid));
  select(m,0,0);
  for(const [field,value] of Object.entries({ruleWidth:'0.8pt',arrayStretch:'1.3',scale:'0.9',fontSize:'small',
    captionEnabled:true,captionInput:'Census #1',topRule:true,bottomRule:true,midRule:'first',
    leftRule:false,middleVerticalRule:false,rightRule:false,fitPage:true})){
    const current=apply(m,field,value);
    assert.equal(tableTools(m)[field],value,field);
    assert.equal(m.source.slice(current.bodyFrom,current.bodyTo),'Alpha');
    assert.equal(m.selection.head,current.bodyFrom);
    assert.equal(m.selection.anchor,current.bodyTo);
  }
  assert.equal(m.source.match(/\\usepackage\{graphicx\}/g).length,1);
  assert.match(m.source,/\\caption\{Census \\#1\}/);
  assert.match(m.source,/\\usepackage\{array\}/);
  assert.match(m.source,/p\{\d+\.\d+pt\}>\{\\raggedleft\\arraybackslash\}p\{\d+\.\d+pt\}/);
  assert.doesNotMatch(m.source,/(?<!\r)\n/);
  apply(m,'fitPage',false);
  assert.equal(table(m).columns,'lr');
  apply(m,'captionEnabled',false);
  assert.doesNotMatch(m.source,/\\caption\{/);
});
test('only first row rules are suppressed, preserving later rows and edited content',()=>{
  const m=new Manuscript(documentFor(grid));
  select(m,0,1);
  apply(m,'verticalFirstRow',false);
  assert.equal(tableTools(m).verticalFirstRow,false);
  assert.match(m.source,/\\multicolumn\{1\}\{r\}\{Beta\}/);
  assert.match(m.source,/One & Two/);
  apply(m,'verticalFirstRow',true);
  assert.equal(m.source,documentFor(grid));
});
test('restoring first-row rules never extends a control word or consumes an optional argument',()=>{
  for(const body of ['Alpha','[first]']){
    const m=new Manuscript(documentFor(grid.replace('\r\nAlpha & Beta',
      '\\toprule\\multicolumn{1}{l}{'+body+'} & \\multicolumn{1}{r}{Beta}')));
    select(m,0,0);
    const restored=apply(m,'verticalFirstRow',true);
    assert.equal(restored.runs.map(r=>r.text).join(''),body);
    assert.equal(table(m).rules[0],'toprule');
  }
});
test('invalid values and missing chapter dependencies do not change the table',()=>{
  const m=new Manuscript(grid);
  select(m,0,1);
  for(const [field,value] of Object.entries({ruleWidth:'1pt}\\write18{unsafe}',arrayStretch:'NaN',
    scale:'0.9',midRule:'sometimes',fontSize:'normal',leftRule:'no'})){
    assert.equal(tableCommand(m,{field,value},mapped(m)),undefined,field);
  }
  assert.equal(m.source,grid);
});
test('Tab skips the covered slot of a vertical span and typing cannot overwrite the wrapper',()=>{
  const m=new Manuscript(documentFor(grid));
  select(m,0,0,1,0);
  const cell=apply(m,'merge');
  assert.equal(fields(m.doc).length,3);
  assert.equal(inside(m.doc,table(m).rows[1][0].bodyFrom).part,undefined);
  m.selection=caret(cell.bodyTo);
  const op=textChange(m,{},'!');
  m.apply(op.edits,op.next);
  assert.match(m.source,/\\multirow\{2\}\{\*\}\{Alpha One!\}/);
  select(m,0,1);
  assert.equal(cellMove(m,1).next.anchor,table(m).rows[1][1].bodyFrom);
  assert.equal(tableAction(m,'column'),undefined);
});
test('a partial native range or invisible label is never consumed by a merge',()=>{
  for(const suffix of ['','\\label{cell}']){
    const m=new Manuscript(documentFor(grid.replace('Alpha','Alpha'+suffix)));
    select(m,0,0,0,1);
    const layout=mapped(m);
    if(!suffix)layout.lines[0].cells=[];
    assert.equal(tableCommand(m,{field:'merge'},layout),undefined);
  }
});
test('a fitted grid keeps widths, alignment, source and caret while columns are edited',()=>{
  for(const [action,n,col] of [['column',3,1],['columnLeft',3,0],['removeColumn',1,0],['centerCell',2,0]]){
    const m=new Manuscript(documentFor(grid.replace('|l|r|','|l|l|')));
    select(m,0,0);
    apply(m,'fitPage',true);
    const source=m.source;
    const widths=()=>[...table(m).columns.matchAll(/p\{(\d+\.\d+)pt\}/g)].map(v=>Number(v[1]));
    const total=()=>widths().reduce((sum,w)=>sum+w+12.4,.4);
    const before=total();
    const op=tableAction(m,action);
    assert.ok(op,action);
    m.apply(op.edits,op.next);
    assert.equal(widths().length,n,action);
    assert.ok(Math.abs(total()-before)<=.03);
    assert.equal(inside(m.doc,m.selection.head).part,table(m).rows[0][col]);
    if(action==='centerCell'){
      assert.equal(table(m).align[0],'c');
      assert.match(m.source,/\\usepackage\{array\}/);
    }
    const after=m.source;
    m.history();assert.equal(m.source,source);
    m.history(true);assert.equal(m.source,after);
  }
});
test('distributing unequal widths and pasting into a fitted grid keeps the physical column budget',()=>{
  const m=new Manuscript(documentFor(grid.replace('|l|r|','p{30pt}>{\\raggedleft\\arraybackslash}p{70pt}')));
  select(m,0,0);
  apply(m,'distribute');
  assert.equal(table(m).columns,'p{50.00pt}>{\\raggedleft\\arraybackslash}p{50.00pt}');
  m.selection=caret(table(m).rows[0][1].bodyFrom);
  const previous=m.source;
  const op=pasteCells(m,mapped(m),'E\tF');
  assert.ok(op);
  m.apply(op.edits,op.next);
  assert.equal(table(m).columns,'p{29.33pt}>{\\raggedleft\\arraybackslash}p{29.33pt}p{29.33pt}');
  const last=table(m).rows[0][2];
  assert.equal(m.selection.head,last.bodyTo);
  assert.equal(m.source.slice(last.bodyFrom,last.bodyTo),'F');
  m.history();
  assert.equal(m.source,previous);
});
test('Home alignment edits the active column, or the whole table when selected as a unit',()=>{
  const m=new Manuscript(documentFor(grid));
  select(m,0,0);
  apply(m,'align','center');
  assert.equal(table(m).columns,'|c|r|');
  const before=m.source;
  m.selection={anchor:table(m).to,head:table(m).from};
  const selected=m.selection;
  const op=tableCommand(m,{field:'align',value:'flushright'});
  assert.ok(m.apply(op.edits,op.next));
  assert.deepEqual(m.selection,{anchor:table(m).to,head:table(m).from});
  assert.equal(table(m).tableStyle.align,'right');
  assert.equal(table(m).columns,'|c|r|');
  m.history();
  assert.equal(m.source,before);assert.deepEqual(m.selection,selected);
});
