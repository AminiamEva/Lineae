import test from 'node:test';
import assert from 'node:assert/strict';
import {Compositor} from '../apps/web/folio/layout.mjs';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {tableCommand} from '../apps/web/folio/table-tools.mjs';

const metrics={glyph:(text,size)=>({text,size,width:9,ascent:15,height:20}),pair:()=>0,raw:()=>60};
const layout=m=>new Compositor(metrics).layout(m.source,m.doc);
const fixture=(spec,body='AB & CD & Q \\\\ X & Y & Z')=>new Manuscript([
  '\\documentclass{article}','\\begin{document}','\\begin{tabular}{'+spec+'}',body,
  '\\end{tabular}','\\end{document}',
].join('\r\n'));

test('Resize adjusts the selected pair without rewriting the third measure',()=>{
  const m=fixture('|p{66pt}|p{53pt}|p{58.20pt}|'),old=m.source;
  const table=m.doc.blocks[0],scene=layout(m);
  const op=tableCommand(m,{field:'resize',value:{table,column:0,dx:16,dy:0}},scene);
  assert.ok(op);
  assert.equal(op.edits.length,2);
  m.apply(op.edits,op.next);
  assert.match(m.source,/\|p\{78.05pt\}\|p\{40.95pt\}\|p\{58.20pt\}\|/);
  assert.equal(tableCommand(m,{field:'resize',value:{table,column:0,dx:8,dy:0}},scene),undefined);
  m.history();assert.equal(m.source,old);
});

test('A draft corner drag adds the alignment package and stretch in one undo',()=>{
  const m=fixture('|l|c|r|'),old=m.source;
  const op=tableCommand(m,{field:'resize',value:{table:m.doc.blocks[0],column:null,dx:30,dy:8}},layout(m));
  assert.ok(op);
  m.apply(op.edits,op.next);
  assert.match(m.source,/\\usepackage\{array\}\r\n/);
  assert.match(m.source,/\\arraystretch/);
  assert.match(m.source,/\|>\{\\centering\\arraybackslash\}p\{/);
  assert.match(m.source,/\|>\{\\raggedleft\\arraybackslash\}p\{/);
  m.history();assert.equal(m.source,old);
});
test('Resize refuses decorated specs, invalid coordinates and unmeasured cells',()=>{
  for(const [spec,dx] of [['@{}lcr',10],['>{\\bfseries}lcr',10],['lcr',Infinity],['lcr',0]]){
    const m=fixture(spec);
    assert.equal(tableCommand(m,{field:'resize',value:{table:m.doc.blocks[0],column:0,dx,dy:0}},layout(m)),undefined);
  }
  const m=fixture('lcr'),scene=layout(m);
  scene.areas.pop();
  assert.equal(tableCommand(m,{field:'resize',value:{table:m.doc.blocks[0],column:0,dx:18,dy:0}},scene),undefined);
});
