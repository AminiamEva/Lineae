import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript} from '../apps/web/folio/model.mjs';

test('manual breaks keep their exact occurrence across source edits and grouped history',()=>{
  const rows='\\begin{gathered}x\\\\y\\end{gathered}';
  const m=new Manuscript('\\[xy\\]\n\n\\[xy\\]\n\nTail');
  for(const from of [8,0]){
    m.apply([{from:from+2,to:from+4,insert:rows}],null,'',null,{from,to:from+rows.length+4});
  }
  const both=m.splitDisplays;
  assert.deepEqual(both.map(r=>m.source.slice(r.from,r.to)),['\\['+rows+'\\]','\\['+rows+'\\]']);
  assert.ok(both[0].to<both[1].from);
  for(const insert of ['a','b'])m.apply([{from:m.source.length,insert}],null,'typing');
  assert.equal(m.splitDisplays,both);
  const from=m.source.indexOf('x');
  m.apply([{from,to:from+1,insert:'z'}]);
  assert.deepEqual(m.splitDisplays,[both[1]]);
  m.history();m.history();
  assert.equal(m.splitDisplays,both);
  assert.ok(m.source.endsWith('Tail'));
  m.history(true);m.history(true);
  assert.deepEqual(m.splitDisplays,[both[1]]);
  assert.equal(new Manuscript(m.source).splitDisplays,undefined);
});
