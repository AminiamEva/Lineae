import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,caret} from '../apps/web/folio/model.mjs';
import {tableAction} from '../apps/web/folio/operations.mjs';
import {xePage} from '../apps/web/folio/xe-geometry.mjs';
import {xeXdv} from '../apps/web/folio/xe-xdv.mjs';
import {xeRows} from '../apps/web/folio/xe-rows.mjs';
import {xeGrids,resizeTarget,resizeEdit} from '../apps/web/folio/xe-table-resize.mjs';

test('Both types of Xe reader accept existing markers and the optional table dimensions',async()=>{
  const old='Lnx0AH750000D320000F690708W30953698',next=old+'C30953698P393216R26214U850000V420000';
  const size={width:612,height:792};
  for(const name of [old,next]){
    const data=Buffer.from('pdf:content /'+name+' BMC EMC');
    const xdv=xeXdv(Buffer.concat([Buffer.of(139),Buffer.alloc(44),Buffer.of(239,data.length),data,Buffer.of(140)]),size);
    const pdf=await xePage({OPS:{beginMarkedContent:1},Util:{}},{
      getViewport:()=>({...size,transform:[1,0,0,-1,0,size.height]}),
      getOperatorList:()=>({fnArray:[1],argsArray:[[{name}]]})
    });
    const a=pdf.marks[0],b=xdv.marks[0];
    assert.equal(a.key,'0A');
    assert.equal(b.key,a.key);
    assert.equal(b.width,a.width);
    assert.deepEqual(b.grid,a.grid);
    assert.equal(!!a.grid,name===next);
  }
});

function model(cols='lr'){
  return new Manuscript(['\\documentclass{article}','\\begin{document}',
    '\\begin{tabular}{'+cols+'} A & B \\\\ C & D \\end{tabular}','\\end{document}'].join('\r\n'),{xe:true});
}
function native(m){
  const marks=[],ink=[],views=[{left:15,top:12,scale:.75}];
  for(const [i,[text,x,y,w]] of [['A',10,40,40],['B',85,40,20],['C',10,54,20],['D',65,54,40]].entries()){
    const p={y,up:8,down:4,em:10,width:180,rule:0};
    marks.push({...p,x,key:i+'A',at:i,grid:{padding:7.5,rule:.4,up:10,down:4,column:180}});
    marks.push({...p,x:x+w,key:i+'B',at:i+1});
    ink.push({text,x,y,width:w,up:8,down:4,em:10,font:'Test'});
  }
  const clean={width:612,height:792,ink,marks:[]};
  const {lines}=xeRows(m.source,m.doc,views,[clean],[{...clean,marks}]);
  return {xe:true,source:m.source,views,lines,revision:m.revision,doc:m.doc};
}

test('Verified anchors measure natural l/r columns across different widest rows. Partial and stale grids have no grips',()=>{
  const m=model(),layout=native(m);
  const [grid]=xeGrids(m,layout);
  assert.deepEqual(grid.widths,[40,40]);
  assert.deepEqual(grid.edges,[17.5,72.5,127.5]);
  assert.deepEqual([grid.top,grid.bottom],[42,70]);
  assert.deepEqual(xeGrids(m,{...layout,lines:layout.lines.slice(1)}),[]);
  assert.deepEqual(xeGrids(m,{...layout,inputOnly:true}),[]);
  assert.deepEqual(xeGrids(m,{...layout,revision:2}),[]);
  const other=native(m);
  other.lines.at(-1).grid.to+=1;
  assert.deepEqual(xeGrids(m,other),[]);
});

test('Drag is one undo step including dependency, preserves the cell selection and rejects stale results',()=>{
  const m=model(),layout=native(m),[grid]=xeGrids(m,layout);
  const source=m.source,at=source.indexOf(' C ')+1;
  m.selection={anchor:at+1,head:at};
  assert.equal(resizeEdit(m,layout,grid,0,.5,0),undefined);
  assert.equal(resizeEdit(m,layout,grid,1,20,0),undefined);
  assert.equal(resizeEdit(m,layout,grid,0,NaN,0),undefined);
  const change=resizeEdit(m,layout,grid,0,15,0);
  m.apply(change.edits,change.next);
  assert.match(m.source,/\\usepackage\{array\}\r\n/);
  assert.match(m.source,/raggedleft/);
  assert.equal(m.source.slice(m.selection.head,m.selection.anchor),'C');
  assert.equal(resizeEdit(m,layout,grid,0,10,0),undefined);
  const resized=m.source;
  m.history();
  assert.equal(m.source,source);
  m.history(true);
  assert.equal(m.source,resized);
});

test('Column insertion and removal after a drag budget the observed padding and preserve the table width',()=>{
  const m=model(),layout=native(m),[grid]=xeGrids(m,layout);
  const change=resizeEdit(m,layout,grid,0,15,0);
  m.apply(change.edits,change.next);
  const width=()=>Array.from(m.doc.blocks[0].columns.matchAll(/p\{([\d.]+)pt\}/g),x=>Number(x[1])).reduce((a,b)=>a+b);
  const initial=width();
  for(const command of ['column','removeColumn']){
    const cell=m.doc.blocks[0].rows[0][0];
    m.selection=caret(cell.bodyFrom);
    const measured={...layout,revision:m.revision,doc:m.doc,lines:[{part:cell,grid:layout.lines[0].grid}]};
    const op=tableAction(m,command,measured);
    m.apply(op.edits,op.next);
    const budget=command==='column'?initial-15/grid.factor:initial;
    assert.ok(Math.abs(width()-budget)<.003);
  }
});

test('The corner uses both dimensions, and divider motion clamps to the measured column',()=>{
  const m=model(),layout=native(m),[grid]=xeGrids(m,layout);
  assert.equal(resizeTarget(grid,0,1e4,0).dx,70);
  const change=resizeEdit(m,layout,grid,null,45,14);
  m.apply(change.edits,change.next);
  assert.ok(m.source.includes('\\renewcommand{\\arraystretch}{1.5}'));
  assert.equal(m.doc.blocks[0].tableAttrs.arrayStretch,1.5);
  assert.equal(m.undo.length,1);
});

test('Core and array vertical rules have distinct verified advances',()=>{
  const m=model('|l|r|'),layout=native(m);
  const [standard]=xeGrids(m,layout);
  assert.deepEqual(standard.edges,[17.5,72.5,127.5]);
  const changed=native(m);
  for(const line of [changed.lines[1],changed.lines[3]]){
    line.grid.from+=.4;line.grid.to+=.4;
  }
  const [array]=xeGrids(m,changed);
  assert.equal(array.edges[0],17.1);
  assert.ok(Math.abs(array.edges[1]-72.7)<.001);
  assert.ok(Math.abs(array.edges[2]-128.3)<.001);
  assert.ok(Math.abs(standard.room-array.room)<.001);
});

test('Narrow rows use the observed array strut rather than the ordinary text strut',()=>{
  const m=model(),layout=native(m);
  for(const line of layout.lines){
    line.grid.up=5;
    line.grid.down=2;
    if(line===layout.lines[2]||line===layout.lines[3])line.base-=7;
  }
  const [grid]=xeGrids(m,layout);
  assert.equal(grid.bottom-grid.top,14);
});
