import {test} from 'node:test';
import assert from 'node:assert/strict';
import {textBands} from '../apps/web/folio/text-hover.mjs';

const part={runs:[]};
const row=(from,y)=>({from,to:from+5,part,cells:[
  {from,to:from+1,x:1,width:4,y,height:8},
  {from:from+3,to:from+4,x:7,width:3,y:y-1,height:8},
  {from:from+4,to:from+5,x:10,width:2,y,height:7},
]});
test('hover bands use painted letters across invisible braces and reversed selections',()=>{
  const layout={lines:[row(4,15),row(9,30)]};
  assert.deepEqual(textBands(layout,{anchor:10,head:4}),[
    {left:1,right:12,top:14,bottom:23},{left:1,right:5,top:30,bottom:38},
  ]);
  assert.deepEqual(textBands(layout,{anchor:7,head:8}),[{left:7,right:10,top:14,bottom:22}]);
});
test('empty, unmapped, atom and input-only selections have no text toolbar',()=>{
  const line=row(4,15),layout={lines:[line]},sel={anchor:4,head:9};
  assert.deepEqual(textBands(layout,{anchor:4,head:4}),[]);
  assert.deepEqual(textBands(layout,{anchor:5,head:7}),[]);
  assert.deepEqual(textBands({...layout,inputOnly:true},sel),[]);
  line.cells[1].atom={type:'math'};
  assert.deepEqual(textBands(layout,sel),[]);
  assert.equal(textBands(layout,{anchor:4,head:5}).length,1);
  line.part={};
  assert.deepEqual(textBands(layout,{anchor:4,head:5}),[]);
});
