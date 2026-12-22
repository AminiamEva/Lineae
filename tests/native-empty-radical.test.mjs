import test from 'node:test';
import assert from 'node:assert/strict';
import {previewEmptyRadical} from '../apps/web/src/typesetting/rtex/page-pixels.mjs';

const fonts={51:{name:'cmsy10',size:690708},54:{name:'cmex10',size:690708}};
// Actual rtex items for a display containing only \sqrt{\sqrt{}}.
const line={par:0,x:18932532,w:1293212,items:[
  ['g',54,112,null,18932532,14665567,717621,0],
  ['r',19650153,14636863,575591,28704],
  ['g',51,112,null,19650153,14829942,575591,0]
]};

test('split proof gives the empty radicand width and keeps the overbars aligned without modifying TeX geometry',()=>{
  const original=structuredClone(line);
  const items=previewEmptyRadical(line,fonts);
  assert.deepEqual(line,original);
  const [outer,inner]=items.filter(item=>item[0]==='r');
  assert.ok(inner[3]>0 && inner[4]>0);
  assert.equal(inner[1],items[2][4]+items[2][6]);
  assert.equal(inner[2]+inner[4],items[2][5]);
  assert.equal(outer[1]+outer[3],inner[1]+inner[3]);
  assert.ok(Math.abs(items[0][4]+inner[1]+inner[3]-(2*line.x+line.w))<=1);
});

test('filled roots, unmarked text rows and unrelated fonts retain their original display lists',()=>{
  const filled=[...line.items,['r',20225744,14802315,300000,27627],['g',51,97,null,20225744,15000000,300000,0]];
  assert.equal(previewEmptyRadical({...line,w:line.w+300000,items:filled},fonts),filled);
  assert.equal(previewEmptyRadical({...line,par:1},fonts),line.items);
  assert.equal(previewEmptyRadical(line,{51:{name:'lmroman10',size:690708}}),line.items);
});

// The second math run in "$\displaystyle\lim_{h\to3^{+}}\frac23+$32+$\displaystyle\sqrt{\sqrt{\sqrt{}}}$".
const inline={par:3,x:4102289,w:30953698,items:[
  ['g',19,43,89,8789472,13327848,537371,0],
  ['m','on',9326843],
  ['g',54,113,null,9326843,12484889,717621,0],
  ['r',10044464,12456185,1293212,28704],
  ['g',54,112,null,10044464,12780407,717621,0],
  ['r',10762085,12751703,575591,28704],
  ['g',51,112,null,10762085,12944782,575591,0],
  ['m','off',11337676]
]};

test('split proof completes nested inline roots at the math boundary without moving adjacent content',()=>{
  const original=structuredClone(inline);
  const items=previewEmptyRadical(inline,fonts);
  const rules=items.filter(item=>item[0]==='r');
  assert.equal(rules.length,3);
  const end=rules.at(-1)[1]+rules.at(-1)[3];
  assert.equal(end-11337676,Math.round(fonts[51].size*.8));
  assert.ok(rules.every(item=>item[1]+item[3]===end));
  assert.deepEqual(items.filter(item=>item[0]!=='r'),inline.items.filter(item=>item[0]!=='r'));
  assert.deepEqual(inline,original);
  const adjacent=[...inline.items,['g',19,97,28,11337676,13327848,345354,0]];
  assert.equal(previewEmptyRadical({...inline,items:adjacent},fonts),adjacent);
});
