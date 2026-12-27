import test from 'node:test';
import assert from 'node:assert/strict';
import {Manuscript} from '../apps/web/folio/model.mjs';
import {retainFields} from '../apps/web/folio/rebase.mjs';

function sample(source){
  const manuscript=new Manuscript(source);
  const removed=[];
  const entries=new Map([...source.matchAll(/\$x\$/g)].map(({index:from},id)=>
    [from,{id,node:{from,to:from+3},field:{dataset:{from}},placed:true}]));
  const begin=retainFields(entries,entry=>removed.push(entry.id));
  function paint(){
    begin(manuscript.source,manuscript.change);
    for(const [from,entry] of entries){
      assert.equal(entry.field.dataset.from,from);
      assert.equal(manuscript.source.slice(from,from+3),'$x$');
      assert.equal(entry.placed,false);
      entry.node={from,to:from+3};
      entry.placed=true;
    }
    return [...entries].map(([from,{id}])=>[from,id]);
  }
  paint();
  return {manuscript,removed,paint};
}

test('moving identical fields by exactly one occurrence preserves their owners through undo',()=>{
  const {manuscript:m,paint,removed}=sample('$x$ $x$ $x$');
  m.apply([{from:0,insert:'new '}]);
  assert.deepEqual(paint(),[[4,0],[8,1],[12,2]]);
  m.history();
  assert.deepEqual(paint(),[[0,0],[4,1],[8,2]]);
  assert.deepEqual(removed,[]);
});

test('independent source edits retain fields between changes and invalidate the edited occurrence only',()=>{
  const {manuscript:m,paint,removed}=sample('a$x$ $x$ $x$');
  m.apply([{from:0,to:1,insert:'前文。'},{from:6,to:7,insert:'yy'},{from:9,insert:' '}]);
  assert.deepEqual(paint(),[[3,0],[13,2]]);
  assert.deepEqual(removed,[1]);
});

test('grouped typing and undo rebase across revisions without a shared last splice',()=>{
  const {manuscript:m,paint,removed}=sample('a$x$');
  m.apply([{from:1,insert:'b'}],undefined,'typing');
  m.apply([{from:2,insert:'c'}],undefined,'typing');
  assert.deepEqual(paint(),[[3,0]]);
  m.history();
  assert.deepEqual(paint(),[[1,0]]);
  assert.deepEqual(removed,[]);
});
