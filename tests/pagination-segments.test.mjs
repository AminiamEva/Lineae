import test from 'node:test';
import assert from 'node:assert/strict';
import {planPagination} from '../apps/web/latex/typeset-layout.mjs';
import {paginationSegments,partitionPlan,planSegment,replanSegment} from '../apps/web/src/editor/pagination-segments.mjs';

const geometry={pageHeight:110,pageGap:10,marginTop:10,marginBottom:10};
const box=(top,height,options={})=>({top,height,...options});

function segmented(blocks){
  const breaks=[],translations=[];
  let pageCount=1;
  for(const range of paginationSegments(blocks)){
    const part=planSegment(blocks,range,geometry,pageCount-1,translations.at(-1)??0);
    breaks.push(...part.breaks);
    translations.push(...part.translations);
    pageCount=part.pageCount;
  }
  return {breaks,translations,pageCount};
}

test('ordinary breaks and openRight retain their page alignment and offsets',()=>{
  for(const height of [20,86,100]){
    const blocks=[box(25,height),box(27+height,20,{forceBreak:true}),box(49+height,25,{forceBreak:'odd',pageStartAdjustment:2}),box(80+height,15)];
    assert.deepEqual(paginationSegments(blocks),[{from:0,to:1},{from:1,to:2},{from:2,to:4}]);
    assert.deepEqual(segmented(blocks),planPagination(blocks,geometry));
  }
  const leading=[box(25,20,{forceBreak:'odd'})];
  assert.deepEqual(segmented(leading),planPagination(leading,geometry));
});

test('keep chains, crossing tables and page-sensitive boxes require FULL',()=>{
  for(const property of ['keepWithNext','atomicTable','table','crossesBoundary','minimumRemaining','reserveBottom','shrinkBefore']){
    assert.equal(paginationSegments([box(10,12,{[property]:1}),box(24,14,{forceBreak:true})]),null,property);
  }
  assert.equal(paginationSegments([box(10,12),box(24,14,{forceBreak:'odd',keepWithPrevious:true})]),null);
});

test('page fitting distributes only the needed shrink across same-page glue',()=>{
  const blocks=[box(10,20),box(35,38,{shrinkBefore:4}),box(82,25,{shrinkBefore:4}),
    box(115,20,{shrinkBefore:12,forceBreak:true})];
  const plan=planPagination(blocks,geometry);
  assert.deepEqual(plan.translations,[0,-2,-4,15]);
  assert.deepEqual(plan.breaks.map(({index,page})=>[index,page]),[[3,2]]);
  const withoutEnoughGlue=blocks.slice(0,3).map(({shrinkBefore,...block})=>({...block,shrinkBefore:1}));
  assert.equal(planPagination(withoutEnoughGlue,geometry).pageCount,2);
});

test('a later fixed float cannot compress a preceding page of displays',()=>{
  const blocks=[box(10,20),box(35,38,{shrinkBefore:4}),box(82,25,{shrinkBefore:4})];
  const later=planPagination([...blocks,box(115,20,{fixedFloat:true,shrinkBefore:4})],geometry);
  assert.equal(later.breaks[0].index,2);
  assert.deepEqual(later.translations.slice(0,2),[0,0]);
  const same=planPagination(blocks.map((b,i)=>({...b,fixedFloat:i===2})),geometry);
  assert.deepEqual(same.translations,[0,-2,-4]);
});

test('segment planning preserves every FULL break across many block sequences',()=>{
  let seed=1;
  const random=n=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)%n;
  for(let trial=0;trial<300;trial++){
    let top=random(25);
    const blocks=Array.from({length:1+random(55)},()=>{
      const height=random(140),forceBreak=[false,true,'odd'][random(3)];
      const block=box(top,height,{forceBreak,pageStartAdjustment:random(15)-5});
      top+=height+random(16);
      return block;
    });
    assert.deepEqual(segmented(blocks),planPagination(blocks,geometry),`trial ${trial}`);
  }
});

test('changing one segment shifts subsequent segments without planning them again',()=>{
  for(const entries of [[1,2],[1,3],[2,1]])for(const align of [true,'odd']){
    const create=lines=>{
      const specs=[box(10,20,{blockIndex:0}),...Array.from({length:lines},(_,i)=>
        box(32+i*88,85,{blockIndex:1,forceBreak:i===0})),box(35+lines*88,25,{blockIndex:2,forceBreak:align}),
      box(65+lines*88,18,{blockIndex:3}),box(89+lines*88,35,{blockIndex:4,forceBreak:'odd'})];
      return specs;
    };
    const before=create(entries[0]),after=create(entries[1]),planned=[];
    const result=replanSegment(partitionPlan(before,geometry),after,geometry,1,count=>planned.push(count));
    assert.deepEqual(result.plan,planPagination(after,geometry));
    assert.deepEqual(planned,[entries[1]]);
  }
});
