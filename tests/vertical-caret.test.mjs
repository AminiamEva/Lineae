import test from 'node:test';
import assert from 'node:assert/strict';
import {verticalCaretTarget} from '../apps/web/src/typesetting/vertical-caret.mjs';

test('arrows traverse the adjacent row in a long paragraph without visiting distant characters',()=>{
  const block={from:0,to:199999,top:0,bottom:40000,monotone:true};
  let reads=0;
  const rect=i=>{reads++;return {left:i%100,top:Math.floor(i/100)*20};};
  const origin={top:20000,bottom:20015};
  for(const dir of [-1,1]){
    reads=0;
    assert.equal(verticalCaretTarget([block],rect,origin,dir,57),100057+dir*100);
    assert.ok(reads<125,'measured '+reads+' character positions');
  }
});

test('mixed baselines and reversed visual runs preserve the nearest horizontal selection',()=>{
  const points=[{top:40,left:90},{top:55,left:110},{top:41,left:60},{top:40,left:30}];
  const blocks=[{from:0,to:3,top:30,bottom:75,monotone:false}];
  assert.equal(verticalCaretTarget(blocks,i=>points[i],{top:20,bottom:38},1,66),2);
  assert.equal(verticalCaretTarget(blocks,i=>points[i],{top:75,bottom:90},-1,30),1);
  assert.equal(verticalCaretTarget(blocks,i=>points[i],{top:20,bottom:38},-1,30),undefined);
});
