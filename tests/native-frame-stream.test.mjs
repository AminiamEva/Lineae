import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeFrameStream,nativeEventOrder} from '../apps/web/src/typesetting/rtex/frame-stream.mjs';

const layout=(revision,total,changed)=>({event:'LayoutUpdate',
  versions:{source_revision:revision,layout_version:revision},pages_total:total,
  pages_changed:changed.map(page=>({page,ink:revision}))});
const turn=()=>new Promise(resolve=>setImmediate(resolve));

test('a newer editing transaction withholds obsolete ink without losing the deltas',async()=>{
  let wanted=1,release;
  const pending=new Promise(done=>{release=done;});
  const painted=[];
  const stream=nativeFrameStream({onError:assert.fail,canPresent:n=>n===wanted,
    async layout(frame,pages,current){
      if(frame.versions.source_revision===1)await pending;
      if(current())painted.push([...pages.values()].map(p=>p.ink));
    }});
  stream.accept(layout(1,2,[1,2]));await turn();
  wanted=3;release();await turn();assert.deepEqual(painted,[]);
  stream.accept(layout(2,2,[1]));await turn();assert.deepEqual(painted,[]);
  stream.accept(layout(3,2,[2]));await turn();assert.deepEqual(painted,[[2,3]]);
  stream.accept(layout(4,2,[1]));await turn();assert.equal(painted.length,1);
  wanted=4;stream.resume();await turn();assert.deepEqual(painted,[[2,3],[4,3]]);
});

test('a stale pass tagged with the current source revision feeds the delta base without repainting',async()=>{
  const painted=[];
  const stream=nativeFrameStream({onError:assert.fail,
    layout(_frame,pages){painted.push([...pages.values()].map(p=>p.ink));}});
  stream.accept(layout(1,2,[1,2]));await turn();
  const stale={...layout(2,2,[1]),convergence:{state:'Stale',pending_since:2}};
  stream.accept(stale);await turn();
  assert.deepEqual(painted,[[1,1]]);

  const ready={...layout(2,2,[2]),convergence:{state:'Converged'}};
  ready.versions.layout_version=3;
  stream.accept(ready);await turn();
  assert.deepEqual(painted,[[1,1],[2,2]]);
});

test('a withheld font cannot replay intermediate sheets or discard an earlier delta',async()=>{
  let release;
  const blocked=new Promise(resolve=>{release=resolve;});
  const started=[],published=[],errors=[];
  const stream=nativeFrameStream({onError:error=>errors.push(error),
    async layout(frame,pages,current){
      started.push(frame.versions.source_revision);
      await blocked;
      if(current())published.push([...pages.values()].map(p=>p.ink));
    }});
  stream.accept(layout(1,3,[1,2,3]));
  await turn();
  for(let n=2;n<=90;n++)stream.accept(layout(n,3,[n%2+1]));
  release();await turn();
  assert.deepEqual(started,[1,90]);
  assert.deepEqual(published,[[90,89,1]]);
  assert.deepEqual(errors,[]);
});

test('late warm completion, errors and resource resolution cannot publish into another document',async()=>{
  let release;
  const blocked=new Promise(resolve=>{release=resolve;});
  const commits=[],errors=[];
  const stream=nativeFrameStream({onError:(_,revision)=>errors.push(revision),
    async layout(frame,pages,current){
      if(frame.versions.source_revision===7){await blocked;throw Error('previous document font');}
      if(current())commits.push(pages.get(1).ink);
    },
    async paragraph(frame,current){await blocked;if(current())commits.push('warm');}});
  stream.accept(layout(1,1,[1]));await turn();
  stream.accept({event:'ParagraphUpdate',versions:{source_revision:4}});await turn();
  stream.accept(layout(7,1,[1]));
  stream.reset();stream.accept(layout(7,1,[1]));await turn();
  stream.reset();stream.accept(layout(1,1,[1]));await turn();
  release();await turn();
  assert.deepEqual(commits,[1,1]);assert.deepEqual(errors,[]);
});

test('a replacement which no longer uses an outstanding font paints before that obsolete font resolves',async()=>{
  let release;
  const withheld=new Promise(resolve=>{release=resolve;});
  const ink=[];
  const stream=nativeFrameStream({onError:assert.fail,async layout(frame,_pages,current){
    const revision=frame.versions.source_revision;
    if(revision===1)await withheld;
    if(current())ink.push(revision);
  }});
  stream.accept(layout(1,1,[1]));await turn();
  try{
    stream.accept(layout(2,1,[1]));await turn();
    assert.deepEqual(ink,[2]);
  }finally{release();await turn();}
  assert.deepEqual(ink,[2]);
});

test('a pending warm row is rechecked against its arriving base without replaying stale ink',async()=>{
  let release,calls=0;
  const first=new Promise(resolve=>{release=resolve;});
  const committed=[];
  const stream=nativeFrameStream({onError:assert.fail,
    async layout(message,_pages,current){if(current())committed.push(message.versions.source_revision);},
    async paragraph(message,current){
      if(++calls===1)await first;
      if(current())committed.push(message.versions.source_revision);
    }});
  stream.accept({event:'ParagraphUpdate',versions:{source_revision:4}});await turn();
  try{
    stream.accept(layout(3,1,[1]));await turn();
    assert.deepEqual(committed,[3,4]);
  }finally{release();await turn();}
  assert.deepEqual(committed,[3,4]);
});

test('shuffled and duplicated poll/live handoffs preserve causal order for every seed',()=>{
  for(let seed=1;seed<=64;seed++){
    let state=seed;
    const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/2**32;};
    const delivered=[],expected=Array.from({length:100},(_,n)=>n+1);
    const stream=nativeEventOrder(event=>delivered.push(event.lineaeSequence),assert.fail);
    const arrivals=expected.flatMap(n=>random()<.5?[n,n]:[n]);
    for(let i=arrivals.length-1;i>0;i--){
      const j=Math.floor(random()*(i+1));
      [arrivals[i],arrivals[j]]=[arrivals[j],arrivals[i]];
    }
    for(const n of arrivals)stream.accept({lineaeSequence:n});
    assert.deepEqual(delivered,expected,'seed '+seed);
    stream.reset();stream.accept({lineaeSequence:1});
    assert.equal(delivered.length,101);
  }
});
