import assert from 'node:assert/strict';
import test from 'node:test';
import {rasterPage,prepareViewport} from '../apps/web/folio/native-pdf.mjs';

function fixture(){
  const jobs=[],buffers=[];
  const page={
    render(){
      const task={cancel(){task.cancelled=true;}};
      task.promise=new Promise((resolve,reject)=>Object.assign(task,{resolve,reject}));
      jobs.push(task);
      return task;
    },
    cleanup(){}
  };
  const box={width:120,height:160};
  const view=rasterPage(page,box,box,2,(width,height)=>{
    const tile={width,height,getContext(){return {};}};
    buffers.push(tile);
    return tile;
  });
  return {jobs,buffers,view};
}

test('PDF bitmaps are lazy, deduplicated, and released outside the viewport',async()=>{
  const {jobs,buffers,view}=fixture();
  assert.equal(view.ready,false);
  assert.equal(jobs.length,0);
  const a=view.load();
  assert.equal(view.load(),a);
  await Promise.resolve();
  assert.equal(jobs.length,1);
  jobs[0].resolve();await a;
  let drawn;
  view.draw({drawImage(...args){drawn=args;}},1.5);
  assert.deepEqual(drawn,[buffers[0],0,0,180,240]);
  view.release();
  assert.equal(view.ready,false);
  assert.equal(buffers[0].width,0);
});

test('rapid scroll cannot publish an obsolete page over a fresh raster',async()=>{
  const {jobs,buffers,view}=fixture();
  const first=view.load();await Promise.resolve();
  view.release();
  assert.ok(jobs[0].cancelled);
  const second=view.load();await Promise.resolve();
  jobs[1].resolve();await second;
  jobs[0].resolve();await first;
  view.draw({drawImage(tile){assert.equal(tile,buffers[1]);}},1);
});

test('a failed raster can be retried after leaving and reentering the viewport',async()=>{
  const {jobs,view}=fixture();
  const first=view.load();await Promise.resolve();
  jobs[0].reject(Error('broken'));
  await assert.rejects(first,/broken/);
  assert.equal(view.error.message,'broken');
  view.release();
  const retry=view.load();await Promise.resolve();
  jobs[1].resolve();await retry;
  assert.ok(view.ready);
  assert.equal(view.error,null);
});

test('first paint counts only visible pages and ignores obsolete completions',async()=>{
  const events=[],loaded=[];
  let current=true;
  const views=Array.from({length:12},(_,i)=>({
    ready:i===3,
    async load(){loaded.push(i);this.ready=true;}
  }));
  const prepare=()=>prepareViewport(views,()=>({first:3,last:5}),()=>current,
    (...args)=>events.push(args));
  assert.equal(await prepare(),true);
  assert.deepEqual(loaded,[4,5]);
  assert.deepEqual(events,[[1,3,true],[2,3,true],[3,3,true]]);
  views[4].ready=false;
  const pending=prepare();
  current=false;
  assert.equal(await pending,false);
  assert.deepEqual(events.at(-1),[2,3,true]);
});
