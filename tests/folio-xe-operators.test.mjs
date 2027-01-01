import test from 'node:test';
import assert from 'node:assert/strict';
import {xePage,bindXePage} from '../apps/web/folio/xe-geometry.mjs';

// Synthetic PDF.js operator lists isolate transformations from font loading.
// Use axis-aligned transforms only, corresponding to the supported page profile.
const OPS=new Proxy({},{get:(_,key)=>key});
const Util={
  transform:([a,, ,d,x,y],[w,,,h,l,t])=>[a*w,0,0,d*h,x+a*l,y+d*t],
  applyTransform:([x,y],[a,,,d,l,t])=>[a*x+l,d*y+t],
  getAxialAlignedBoundingBox:([x,y,l,t])=>[x,100-t,l,100-y],
};
const show=['showText',[{width:500,unicode:'X'}]];
const rect=['constructPath',['rectangle'],[],[10,20,30,40]];
const line=['constructPath',['moveTo','lineTo'],[],[10,20,30,20]];
const image=['transform',10,0,0,20,5,50];
const fonts={body:{name:'body',ascent:.8,descent:-.2},other:{name:'other',ascent:1,descent:-.3}};
const read=(...ops)=>xePage({OPS,Util},{
  getViewport:()=>({width:100,height:100,transform:[1,0,0,-1,0,100]}),
  commonObjs:{get:id=>fonts[id]},
  getOperatorList:()=>({fnArray:ops.map(o=>o[0]),argsArray:ops.map(o=>o.slice(1))})
});
const text=(...ops)=>read(['setFont','body',10],...ops);

test('Invisible and clipping-only PDF text cannot own a source hit',async()=>{
  const {ink}=await text(['setTextRenderingMode',3],show,['setTextRenderingMode',7],show,['setTextRenderingMode',4],show);
  assert.deepEqual(ink.map(g=>g.invalid),[true,true,false]);
  assert.equal(ink[2].x,10);
});
test('Zero alpha applies to the selected text paint channels and respects restore',async()=>{
  const {ink}=await text(['save'],['setGState',[['ca',0]]],show,['setTextRenderingMode',2],show,
    ['setGState',[['CA',0]]],show,['restore'],show);
  assert.deepEqual(ink.map(g=>g.invalid),[true,false,true,false]);
});
test('An ExtGState font change updates the printed font, size and advance',async()=>{
  const {ink}=await text(['setGState',[['Font',['other',18]]]],show);
  assert.deepEqual([ink[0].font,ink[0].em,ink[0].width],['other',18,9]);
});
test('Type 3 CharProcs have no reliable text box from the nominal font ascent',async()=>{
  fonts.symbol={...fonts.body,isType3Font:true};
  const {ink}=await read(['setFont','symbol',10],show,['setFont','body',10],show);
  assert.deepEqual(ink.map(g=>g.invalid),[true,false]);
});
test('An outlined rectangle includes the outer half stroke on all sides',async()=>{
  const {rules}=await read(['setLineWidth',4],rect,['stroke']);
  assert.deepEqual(rules,[{x:8,y:82,width:24,up:24,down:0}]);
});
test('A combined fill and stroke consumes its path exactly once',async()=>{
  const {rules}=await read(['setLineWidth',2],rect,['eoFillStroke'],['setLineWidth',8],['stroke']);
  assert.deepEqual(rules,[{x:9,y:81,width:22,up:22,down:0}]);
});
test('Projecting line caps extend the ends of a stroked rule',async()=>{
  const {rules}=await read(['setLineCap',2],['setLineWidth',4],line,['stroke']);
  assert.deepEqual(rules,[{x:8,y:82,width:24,up:4,down:0}]);
});
test('The graphics-state pen width controls a fraction bar',async()=>{
  const {rules}=await read(['setGState',[['LW',4]]],line,['stroke']);
  assert.deepEqual(rules,[{x:10,y:82,width:20,up:4,down:0}]);
});
test('A diagonal stroke does not count as a filled rectangular rule',async()=>{
  const {rules}=await read(['constructPath',['moveTo','lineTo'],[],[10,20,30,40]],['stroke']);
  assert.deepEqual(rules,[]);
});
test('A one-bit image mask is a native image, not an empty source object',async()=>{
  const {ink}=await read(image,['paintImageMaskXObject',{}]);
  assert.deepEqual(ink,[{image:true,x:5,y:50,width:10,up:20,down:0,invalid:false}]);
});
test('Repeated PDF image operators retain each individual placement and following text',async()=>{
  const page=await text(['paintImageXObjectRepeat','a',10,20,[5,50,35,50]],show);
  assert.deepEqual(page?.ink.map(g=>[g.x,g.y]),[[5,50],[35,50],[0,100]]);
});
test('Atlas images use their own transforms and not the whole atlas bounds',async()=>{
  const {ink}=await read(['paintInlineImageXObjectGroup',{},[{transform:image.slice(1)}]]);
  assert.deepEqual(ink.map(g=>[g.x,g.y,g.width,g.up]),[[5,50,10,20]]);
});
test('PDF and probe must agree on glyph extents even when advances happen to match',async()=>{
  const clean=await text(show),probe=await text(show);
  probe.ink[0].up+=3;
  assert.equal(bindXePage(clean,probe),false);
});


test('Missing Type 3 metrics protect that glyph without disabling adjacent body text',async()=>{
  fonts.missing={name:'symbols',isType3Font:true};
  const page=await text(['setFont','missing',10],show,['setFont','body',10],show);
  assert.equal(bindXePage(page,structuredClone(page)),true);
  assert.deepEqual(page.ink.map(g=>g.invalid),[true,false]);
});
