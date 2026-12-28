import test from 'node:test';
import assert from 'node:assert/strict';
import {renderingDeadline,verifiedPrefix,previewStop} from '../apps/web/folio/pending-ink.mjs';

test('only the pending revision can lock, even after a queued timeout',()=>{
  const jobs=[],expired=[];
  const deadline=renderingDeadline(l=>expired.push(l.revision),{
    setTimeout(fn,delay){assert.equal(delay,700);jobs.push(fn);return jobs.length;},
    clearTimeout(){}
  });
  const initial={revision:1,held:{}};
  deadline.watch(initial);
  deadline.watch({...initial});
  assert.equal(jobs.length,1);
  deadline.watch({...initial,revision:2});
  jobs[0]();
  jobs[1]();
  deadline.watch({...initial,revision:3});
  deadline.watch({revision:3,phase:'paragraph'});
  jobs[2]();
  assert.deepEqual(expired,[2]);
});

test('only whole unchanged prose on earlier pages stays addressable',()=>{
  const source='abcdefghi';
  const blocks=[0,2,4,6,8].map(from=>({type:'paragraph',from,to:from+1}));
  const row=(index,page,cells=[])=>({block:blocks[index],page,cells});
  const lines=[row(0,1),row(1,1),row(1,2),row(2,1,[{atom:{}}]),row(3,2),row(4,1)];
  const doc={blocks:blocks.map(b=>({...b}))};
  const pending={held:{source,lines},doc,source:'abcdefXhi',firstPending:2};
  const kept=verifiedPrefix(pending);
  assert.equal(kept.length,1);
  assert.equal(kept[0].part,doc.blocks[0]);
  assert.deepEqual(verifiedPrefix({...pending,firstPending:1}),[]);
});

test('a preview caret follows a wrapped line without publishing a hit target',()=>{
  const first={from:5,to:8,stops:[{pos:8,x:200}]};
  const second={from:8,to:9,stops:[{pos:8,x:20},{pos:9,x:27}]};
  const preview={revision:5,lines:[first,second]};
  const layout={revision:5,preview,lines:[]};
  assert.equal(previewStop(layout,8,1).x,20);
  assert.equal(previewStop(layout,8,-1).x,200);
  assert.equal(previewStop(layout,9).line,second);
  assert.equal(previewStop(layout,10),undefined);
  assert.equal(previewStop({...layout,lockedFrom:1},8),undefined);
  assert.equal(previewStop({...layout,revision:6},8),undefined);
  assert.deepEqual(layout.lines,[]);
});
