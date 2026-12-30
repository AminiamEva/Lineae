import assert from 'node:assert/strict';
import test from 'node:test';
import {veilCorrection} from '../apps/web/folio/veil-correction.mjs';

function scenario(){
  const s={time:0,timers:new Map(),blocked:false,valid:true,mapped:true,seen:[],errors:[]};
  let id=0;
  s.gate=veilCorrection({
    blocked:()=>s.blocked,fail:e=>s.errors.push(e.message),now:()=>s.time,
    schedule:(f,delay)=>{s.timers.set(++id,{f,at:s.time+delay});return id;},
    clear:key=>s.timers.delete(key)
  });
  s.advance=async delta=>{
    s.time+=delta;
    for(const [key,{at,f}] of s.timers)if(at<=s.time){s.timers.delete(key);f();}
    await Promise.resolve();
  };
  s.offer=(name,prepare)=>s.gate.offer({current:()=>s.valid,canSwap:()=>s.mapped,prepare,swap:()=>s.seen.push(name)});
  s.gate.reset(true);
  return s;
}

test('only a current, prepared frame after the quiet deadline can replace live ink',async()=>{
  const s=scenario();
  await s.offer('first');
  await s.advance(2999);
  assert.deepEqual(s.seen,[]);
  s.gate.reset(true);
  await s.advance(3100);
  assert.deepEqual(s.seen,[]);
  await s.offer('late');
  await s.gate.resume();
  assert.deepEqual(s.seen,['late']);
});

test('IME cancellation restarts quiet time even during asynchronous PDF preparation',async()=>{
  const s=scenario();
  await s.advance(3000);
  let end,count=0;
  const first=s.offer('prepared',valid=>{
    if(++count===1)return new Promise(resolve=>{end=()=>resolve(valid());});
    return true;
  });
  s.blocked=true;s.gate.pause();end();await first;
  await s.advance(3300);
  assert.deepEqual(s.seen,[]);
  s.blocked=false;s.gate.activity();await s.gate.resume();
  await s.advance(2999);
  assert.deepEqual(s.seen,[]);
  await s.advance(1);
  assert.deepEqual(s.seen,['prepared']);
});

test('hold while dragging or unmapped and publish once on verified selection',async()=>{
  const s=scenario();
  s.blocked=true;
  await s.offer('held');
  await s.advance(4000);
  s.blocked=false;s.mapped=false;
  await s.gate.resume();
  assert.deepEqual(s.seen,[]);
  s.mapped=true;
  await Promise.all([s.gate.resume(),s.gate.resume()]);
  assert.deepEqual(s.seen,['held']);
});

test('new session and replacement frames discard obsolete viewport work and failures',async()=>{
  const s=scenario();
  await s.advance(3100);
  let reject;
  const first=s.offer('old',()=>new Promise((_,r)=>{reject=r;}));
  await s.offer('new');
  reject(Error('stale'));await first;
  assert.deepEqual(s.errors,[]);
  assert.deepEqual(s.seen,['new']);
  s.gate.reset(true);
  await s.offer('closed');
  s.gate.reset();
  await s.advance(3100);
  assert.deepEqual(s.seen,['new']);
});
