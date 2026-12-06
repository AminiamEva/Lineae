import {test} from 'node:test';
import assert from 'node:assert/strict';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {sourceProjection,richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const wrap=source=>'\\begin{document}\n'+source+'\n\\end{document}\n';
const doc=source=>({type:'doc',content:parseDocument(wrap(source)).blocks.flatMap(importBlocks)});
const apply=(text,changes)=>changes.toReversed().reduce((text,c)=>text.slice(0,c.from)+c.insert+text.slice(c.to),text);

test('typing before the first letter beside a comment terminates and preserves its bytes',()=>{
  const original='Start% note\nagain';
  const before=doc(original),after=structuredClone(before);
  after.content[0].content[0].text='X'+after.content[0].content[0].text;
  const projection=sourceProjection(wrap(original),before);
  const plain=richSourceChanges(projection,after);
  if(plain)assert.equal(apply(wrap(original),plain),wrap('X'+original));
  const throughEditor=richSourceChanges(projection,after,{editProse:true});
  assert.ok(throughEditor);
  assert.equal(apply(wrap(original),throughEditor),wrap('X'+original));
});

test('editing the tab between comment lines preserves the physical insertion side',()=>{
  const original='\t% first\n\t% second';
  const before=doc(original),after=structuredClone(before);
  assert.equal(before.content[0].content[0].text,'\t');
  after.content[0].content[0].text+='Lineae';
  const changes=richSourceChanges(sourceProjection(wrap(original),before),after,{editProse:true});
  assert.ok(changes);
  const saved=apply(wrap(original),changes);
  assert.equal(saved,wrap('\t% first\n\tLineae% second'));
  assert.deepEqual(parseDocument(saved).blocks.flatMap(importBlocks),after.content);
});

test('L16: typing in a paragraph with a trailing comment patches only the changed word',()=>{
  const body='Hello world % a comment\nNext line.';
  const before=doc(body),projection=sourceProjection(wrap(body),before);
  assert.ok(projection,'the commented paragraph still projects');
  const after=structuredClone(before);
  after.content[0].content[0].text='Hello there ';
  const changes=richSourceChanges(projection,after);
  assert.ok(changes,'typing in a commented paragraph is allowed');
  assert.equal(apply(wrap(body),changes),wrap('Hello there % a comment\nNext line.'));
});
test('L16b: typing after a mid-line comment keeps the comment byte-identical',()=>{
  const body='Line one % note\ncontinues here';
  const before=doc(body),projection=sourceProjection(wrap(body),before);
  const after=structuredClone(before);
  after.content[0].content[1].text='continues there';
  const changes=richSourceChanges(projection,after);
  assert.ok(changes,'the word after a mid-line comment is reachable');
  assert.equal(apply(wrap(body),changes),wrap('Line one % note\ncontinues there'));
});
test('L16c: an ambiguous or cross-comment edit is refused rather than corrupted',()=>{
  const body='Same % note\nSame.';
  const before=doc(body),projection=sourceProjection(wrap(body),before);
  const after=structuredClone(before);
  after.content[0].content[0].text='Same? Same.';
  const changes=projection?richSourceChanges(projection,after):null;
  assert.equal(changes,null,'an edit that cannot be located safely is refused');
});
