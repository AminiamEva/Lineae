import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {Compositor,hit,nativeHit,locate,PITCH} from '../apps/web/folio/layout.mjs';

const metrics={
  glyph:(text,size)=>({text,size,width:8,ascent:15,height:20}),pair:()=>0,
  math:()=>({width:18,height:19,ascent:14}),raw:()=>60,
};
const fixture=(header='Name & Count',spec='|l|r|')=>new Manuscript([
  '\\documentclass{article}','\\begin{document}','\\begin{tabular}{'+spec+'}',
  '\\hline '+header+' \\\\ \\hline',
  ...Array.from({length:96},(_,i)=>'Row '+i+' & '+i+' \\\\'),
  '\\hline','\\end{tabular}','\\end{document}'
].join('\r\n'));

test('draft table headings reuse the first row as ink only across every continuation',()=>{
  const m=fixture(),engine=new Compositor(metrics),source=m.source;
  const plain=engine.layout(source,m.doc,undefined,false);
  const view=engine.layout(source,m.doc);
  assert.ok(view.pages>=3);
  assert.equal(view.tableHeads?.size,view.pages-1);
  assert.equal(plain.tableHeads?.size??0,0);
  assert.equal(view.areas.length,plain.areas.length);
  assert.equal(view.lines.length,plain.lines.length);
  assert.deepEqual(view.lines.map(l=>[l.from,l.to]),plain.lines.map(l=>[l.from,l.to]));
  assert.equal(view.objects.length,plain.objects.length);
  for(const [page,head] of view.tableHeads){
    assert.equal(head.top,page*PITCH+view.top);
    assert.equal(head.lines.length,2);
    assert.equal(head.lines[0],view.lines[0]);
    assert.equal(head.lines[1],view.lines[1]);
    const x=view.lines[0].x+2;
    assert.equal(hit(view,x,head.top+5),null);
    assert.equal(nativeHit(view,x,head.top+5),null);
    const row=view.areas.find(a=>Math.floor(a.y/PITCH)===page);
    assert.ok(Math.abs(row.y-head.top-head.height)<.001);
    assert.equal(hit(view,x,row.y+1).line.part,row.part);
  }
  assert.equal(locate(view,view.lines[0].from).line,view.lines[0]);
  const off=engine.layout(source,m.doc,undefined,false);
  assert.deepEqual(off.areas.map(a=>a.y),plain.areas.map(a=>a.y));
  assert.equal(m.source,source);
  assert.equal(m.undo.length,0);
});

test('native measurement, ambiguous spans and separate formula overlays do not synthesize headings',()=>{
  for(const header of ['\\multicolumn{2}{c}{Heading}','$X$ & Count']){
    const m=fixture(header);
    assert.equal(m.doc.blocks[0].type,'table');
    const view=new Compositor(metrics).layout(m.source,m.doc);
    assert.ok(view.pages>1);
    assert.equal(view.tableHeads?.size??0,0);
  }
  const m=fixture();
  const view=new Compositor(metrics).layout(m.source,m.doc,{x:80,width:620,scale:1});
  assert.ok(view.pages>1);
  assert.equal(view.tableHeads?.size??0,0);
});

test('a heading too tall to share a sheet with a body row keeps the original draft pagination',()=>{
  const m=fixture('Word '.repeat(65)+'& Count','p{42pt}r');
  const tall=new Compositor(metrics);
  const view=tall.layout(m.source,m.doc),off=tall.layout(m.source,m.doc,undefined,false);
  assert.ok(view.areas[0].height>900);
  assert.equal(view.tableHeads?.size??0,0);
  assert.deepEqual(view.areas.map(a=>a.y),off.areas.map(a=>a.y));
});
