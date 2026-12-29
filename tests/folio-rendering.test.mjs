import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingInk,renderingDeadline,verifiedPrefix,previewStop,withPreview,withPrefix,textRows} from '../apps/web/folio/pending-ink.mjs';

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

test('a wrap invalidates the first sheet of the edited paragraph',()=>{
  const block={type:'paragraph',from:0,bodyFrom:0,to:6,bodyTo:6,runs:[]};
  const row=(from,page)=>({block,part:block,page,from,to:from+3,stops:[{pos:from+1,x:0}]});
  const base={source:'abcdef',lines:[row(0,2),row(3,3)],objects:[]};
  const model={source:'abcdZef',doc:{blocks:[{...block,to:7,bodyTo:7}]},
    change:{edits:[{from:4,insert:'Z'}],before:base.source},revision:2,selection:{head:5,anchor:5}};
  const pending=pendingInk(base,model);
  assert.equal(pending.anchor.line.page,3);
  assert.equal(pending.firstPending,2);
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

test('a verified local paragraph reopens only its current text rows during pagination',()=>{
  const layout={held:{source:'',lines:[]},source:'x',doc:{blocks:[]},revision:3,firstPending:2,lockedFrom:2};
  const line={page:2,cells:[{text:'x'}]},math={page:2,cells:[{atom:{type:'math'}}]};
  const box={revision:3,editable:true,page:2,lines:[math,line]};
  const open=withPreview(layout,box);
  assert.deepEqual(open.lines,[line]);
  for(const change of [{editable:false},{revision:2},{page:3},{lines:[math]}]){
    const locked=withPreview(open,{...box,...change});
    assert.equal(locked.liveLines,null);
    assert.deepEqual(locked.lines,[]);
  }
});

test('a PDF-only hole retains its sheet without blocking a later exact page',()=>{
  const views=Array.from({length:6},(_,i)=>({id:i+1,cache:{}}));
  const held={views,lines:[],source:''};
  const layout={held,pages:6,firstPending:1,views,revision:3};
  const first=withPrefix(layout,{views:[{id:10},null],lines:[{page:1}]});
  assert.equal(first.views[0].cache,views[0].cache);
  assert.equal(first.views[1],views[1]);
  assert.deepEqual([...first.waiting],[2]);
  const next=withPrefix(first,{views:[{id:10},null,{id:30},{id:40}],lines:[{page:1},{page:4}]});
  assert.equal(next.lockedFrom,5);
  assert.equal(next.views[3].id,40);
  assert.equal(next.views[4],views[4]);
  assert.deepEqual(next.lines.map(l=>l.page),[1,4]);
  assert.equal(withPrefix(next,first.prefix),next);
});

test('inline objects isolate adjacent text without bridging the protected source',()=>{
  const cells=[
    {from:0,to:1,x:0,width:6,text:'a'},
    {from:1,to:6,x:6,width:18,atom:{type:'math'}},
    {from:6,to:7,x:24,width:5,text:'b'}
  ];
  const stops=[0,1,6,7].map((pos,i)=>({pos,x:[0,6,24,29][i]}));
  const result=textRows([{page:1,from:0,to:7,cells,stops}]);
  assert.deepEqual(result.map(l=>[l.from,l.to,l.x,l.width]),[[0,1,0,6],[6,7,24,5]]);
  assert.deepEqual(result.map(l=>l.stops.map(s=>s.pos)),[[0,1],[6,7]]);
  assert.deepEqual(textRows([{cells:[cells[1]],stops}]),[]);
});
