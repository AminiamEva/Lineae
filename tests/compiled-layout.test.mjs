import assert from 'node:assert/strict';
import test from 'node:test';
import {compiledRuns} from '../apps/web/src/typesetting/rtex/compiled-runs.mjs';

const font={kern:new Map()};
function place(source,lines){
  const doc={descendants:visit=>visit({isText:true,text:source},1,{})};
  const glyphs=lines.flatMap((line,i)=>Array.from(line,(unicode,j)=>({
    unicode,font,page:i+1,x:j*50,y:40,a:1,b:0,c:0,d:1,code:unicode,advance:50,
  })));
  return compiledRuns(doc,glyphs);
}

test('the same editable range follows real column and sheet starts, retaining authored glue',()=>{
  const {editable,gaps}=place('A complete paragraph  continues here',['Acompleteparagraph','continueshere']);
  assert.deepEqual(gaps,[]);
  assert.deepEqual(editable.map(r=>[r.first.page,r.from,r.to]),[
    [1,1,3],[1,3,12],[1,12,23],[2,23,33],[2,33,37],
  ]);
});

test('discretionary marks are generated, source hyphens and ligatures retain their positions',()=>{
  const {runs,editable}=place('A difficult proof-reading exercise',['Adifﬁcultproof-','readingexer-','cise']);
  assert.deepEqual(runs.filter(r=>!r.record).map(r=>r.label),['-']);
  assert.deepEqual(editable.map(r=>r.label),['A','difﬁcult','proof-','reading','exer','cise']);
  assert.equal(editable[1].to-editable[1].from,10);
});

test('duplicate or unrelated content cannot be bound to a guessed position',()=>{
  const repeat='Repeated paragraph';
  const ambiguous=place(repeat,[repeat,repeat]);
  assert.equal(ambiguous.editable.length,0);
  assert.deepEqual(ambiguous.gaps,[{from:1,to:repeat.length+1}]);
  const unrelated=place('current buffer',['other document']);
  assert.equal(unrelated.editable.length,0);
  assert.equal(place('a',['past']).editable.length,0);
  assert.equal(place('a',['a']).editable.length,1);
});
test('a ligature spanning two PM nodes stays local and uneditable',()=>{
  const doc={descendants:visit=>{
    visit({isText:true,text:'A proof of f'},1,{});
    visit({isText:true,text:'inal placement'},13,{});
  }};
  const ink=Array.from('Aproofofﬁnalplacement',(unicode,j)=>({
    unicode,font,page:1,x:j*50,y:40,a:1,b:0,c:0,d:1,code:unicode,advance:50,
  }));
  const {runs}=compiledRuns(doc,ink);
  assert.deepEqual(runs.filter(r=>!r.record).map(r=>r.label),['ﬁ']);
});

test('a compatibility character never substitutes for editable Latin text',()=>{
  const {runs}=place('A letter C with a distinct glyph',['Aletterℂwithadistinctglyph']);
  assert.deepEqual(runs.filter(r=>!r.record).map(r=>r.label),['ℂ']);
});
