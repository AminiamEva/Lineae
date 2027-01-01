import test from 'node:test';
import assert from 'node:assert/strict';
import {xePage,bindXePage} from '../apps/web/folio/xe-geometry.mjs';
import {OPS,Util} from '../apps/web/vendor/pdfjs/legacy/build/pdf.mjs';

const face={name:'body',ascent:.8,descent:-.2};
const show=['showText',[{width:500,unicode:'X'}]];
const tm=(x=5,y=50)=>['setTextMatrix',1,0,0,1,x,y];
const body=['setFont','body',10];
const img=['paintImageXObject','pic'];
const rect=(x,y,w,h)=>['constructPath',[OPS.rectangle],[x,y,w,h],[x,y,x+w,y+h]];
const read=(...ops)=>xePage({OPS,Util},{
  getViewport:()=>({width:100,height:100,transform:[1,0,0,-1,0,100]}),
  commonObjs:{get:id=>({...face,vertical:id==='vertical'})},
  getOperatorList:()=>({fnArray:ops.map(o=>OPS[o[0]]),argsArray:ops.map(o=>o.slice(1))}),
});
test('A Form bbox clips after its local translation and restore releases it',async()=>{
  const {ink}=await read(body,['paintFormXObjectBegin',[1,0,0,1,20,10],[0,0,20,20]],tm(),show,
    tm(5,10),show,['paintFormXObjectEnd'],tm(),show);
  assert.deepEqual(ink.map(g=>[g.x,g.invalid]),[[25,true],[25,false],[5,false]]);
});

test('A deferred PDF clip trims a rule before the rule contributes to a formula',async()=>{
  const {rules}=await read(rect(10,40,20,20),['clip'],['endPath'],rect(0,50,45,1),['fill']);
  assert.deepEqual(rules,[{x:10,y:50,width:20,up:1,down:0}]);
});

test('An even-odd hole does not leave a selectable image',async()=>{
  const {ink}=await read(['constructPath',[OPS.rectangle,OPS.rectangle],[0,0,80,80,10,10,30,30],[0,0,80,80]],
    ['eoClip'],['endPath'],['transform',10,0,0,10,20,20],img);
  assert.ok(ink[0].invalid);
});

test('Text clipping takes effect at endText and ends with the graphics scope',async()=>{
  const {ink}=await read(body,['save'],['beginText'],tm(),['setTextRenderingMode',7],show,['endText'],
    ['beginText'],tm(80),['setTextRenderingMode',0],show,['endText'],['restore'],tm(80),show);
  assert.deepEqual(ink.map(g=>g.invalid),[true,true,false]);
});

test('Soft-mask drawing instructions cannot consume a manuscript glyph index',async()=>{
  const group={smask:{subtype:'Alpha'}};
  const {ink}=await read(body,['beginGroup',group],tm(80),show,['endGroup',group],tm(),show);
  assert.deepEqual(ink.map(g=>g.x),[5]);
});

test('A soft mask protects content until the mask is explicitly cleared',async()=>{
  const {ink}=await read(body,tm(),['setGState',[['SMask',true]]],show,['setGState',[['SMask',false]]],show);
  assert.deepEqual(ink.map(g=>g.invalid),[true,false]);
});

test('Zero-size showText paints and advances nothing but keeps the page',async()=>{
  const p=await read(tm(),['setFont','body',0],show,body,show);
  assert.deepEqual(p?.ink.map(g=>[g.x,g.invalid]),[[5,false]]);
});

test('Unknown vertical advances stop at a known horizontal text matrix',async()=>{
  const p=await read(tm(),['setFont','vertical',10],show,body,show,tm(25),show);
  assert.equal(p?.ink.at(-1).x,25);
  assert.deepEqual(p.ink.map(g=>g.invalid),[true,true,false]);
});

test('Several disjoint rectangles in one fill keep their individual extents',async()=>{
  const {rules}=await read(['constructPath',[OPS.rectangle,OPS.rectangle],[10,70,30,1,40,20,-30,2],[10,20,40,71]],['fill']);
  assert.deepEqual(rules.map(r=>[r.x,r.y,r.width,r.up]),[[10,30,30,1],[10,80,30,2]]);
});

test('A right angle exchanges pen axes for vertical rules',async()=>{
  const {rules}=await read(['transform',0,2,-3,0,50,0],['setLineWidth',2],
    ['constructPath',[OPS.moveTo,OPS.lineTo],[10,5,25,5],[10,5,25,5]],['stroke']);
  assert.deepEqual(rules,[{x:32,y:80,width:6,up:30,down:0}]);
});

test('Reflections and quarter turns keep the true image box without accepting skew',async()=>{
  for(const matrix of [[-20,0,0,10,30,20],[0,10,-20,0,30,20]]){
    const {ink:[g]}=await read(['transform',...matrix],img);
    assert.deepEqual([g.x,g.y,g.width,g.up,g.invalid],[10,80,20,10,false]);
  }
  assert.ok((await read(['transform',10,1,0,10,5,5],img)).ink[0].invalid);
});

test('Page binding distinguishes different image orientation inside a shared box',async()=>{
  const a=await read(['transform',0,10,-10,0,30,20],img);
  const b=await read(['transform',0,-10,10,0,20,30],img);
  assert.equal(bindXePage(a,b),false);
});
