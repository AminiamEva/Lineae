import test from 'node:test';
import assert from 'node:assert/strict';
import {readingPageNumber,visiblePageWindow} from '../apps/web/src/typesetting/rtex/page-window.mjs';
import {placedRow,placedRowIndex} from '../apps/web/src/typesetting/rtex/placed-rows.mjs';
import {editingCluster} from '../apps/web/src/ui/native-edit-metrics.mjs';

test('both ends of an editing or draft measurement use the complete shaping cluster',()=>{
  for(const text of ['e\u0301','👩‍🔬','🇨🇳','葛\u{E0100}']){
    for(let offset=0;offset<text.length;offset++){
      const cluster=editingCluster('a'+text+'z',1+offset);
      assert.equal(cluster.segment,text);
      assert.equal(cluster.index,1);
    }
  }
});

test('scroll across 300 sheets measures only the search path and visible sheets, including a folded jump',()=>{
  const window=visiblePageWindow();
  let reads=0;
  const sheets=Array.from({length:300},(_,n)=>({n,dom:{hidden:false,getBoundingClientRect(){
    reads++;return {top:n*100,bottom:n*100+90};
  }}}));
  assert.deepEqual(window(sheets,'',23988,24295).map(v=>v.entry.n),[239,240,241,242]);
  assert.ok(reads<17);
  sheets[240].dom.hidden=true;
  assert.deepEqual(window(sheets,'241',23988,24295).map(v=>v.entry.n),[239,241,242]);
  assert.deepEqual(window(sheets,'241',40000,40200),[]);
});

test('warm row lookup and semantic hit mapping share rounding and reject ambiguous placement',()=>{
  const dl={lines:[{x:10,y:170},{x:10,y:750},{x:10,y:200}]};
  const rows=placedRowIndex(dl);
  assert.equal(placedRow(rows,10,191),null);
  assert.equal(placedRow(rows,74,814).index,1);
  assert.equal(placedRow(rows,75,814),null);
  assert.equal(placedRowIndex(dl),rows);
  const replaced=new Map([[2,{line:{x:0,y:300},dx:10,dy:100}]]);
  assert.equal(placedRow(placedRowIndex(dl,replaced),10,400).index,2);
  assert.equal(placedRow(rows,10,400),null);
});

test('status follows the trimmed bottoms and physical page numbers without measuring every page',()=>{
  let reads=0;
  const sheets=Array.from({length:300},(_,n)=>({hidden:false,style:{},getBoundingClientRect(){
    reads++;return {bottom:n*100+90};
  }}));
  assert.equal(readingPageNumber(sheets,23980,10,false),241);
  assert.ok(reads<=9);
  sheets[240].hidden=true;
  sheets[241].style.display='none';
  assert.equal(readingPageNumber(sheets,23980,10,true),243);
  sheets[299].hidden=true;
  assert.equal(readingPageNumber(sheets,40000,10,true),299);
  assert.equal(readingPageNumber([],0,0,false),null);
});
