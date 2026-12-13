import {planPagination} from '../../latex/typeset-layout.mjs';

export function paginationSegments(blocks){
  const starts=[0];
  for(const [index,block] of blocks.entries()){
    if(block.table||block.toc||block.minimumRemaining||block.reserveBottom||block.crossesBoundary||block.shrinkBefore)return null;
    if(!index||!block.forceBreak)continue;
    const previous=blocks[index-1];
    if(block.keepWithPrevious||previous.keepWithNext||previous.atomicTable)return null;
    starts.push(index);
  }
  return starts.map((from,index)=>({from,to:starts[index+1]??blocks.length}));
}

export function planSegment(blocks,{from,to},geometry,pageIndex=0,translation=0){
  const {pageHeight,pageGap,marginTop}=geometry;
  const pitch=pageHeight+pageGap;
  const parity=pageIndex%2,basePage=pageIndex-parity;
  const offset=translation-basePage*pitch;
  const local=blocks.slice(from,to).map(block=>({...block,top:block.top+offset}));
  // Seed the physical parity with a break that leaves the incoming translation at zero.
  if(parity)local.unshift({top:marginTop+pitch,height:0,forceBreak:true});
  const plan=planPagination(local,geometry);
  return {
    breaks:plan.breaks.slice(parity).map(entry=>({...entry,index:entry.index+from-parity,page:entry.page+basePage})),
    translations:plan.translations.slice(parity).map(value=>value+translation),
    pageCount:plan.pageCount+basePage,
  };
}

export function partitionPlan(blocks,geometry,measure){
  const ranges=paginationSegments(blocks);
  if(!ranges)return null;
  let pageIndex=0,translation=0;
  const parts=ranges.map(range=>{
    measure?.(range.to-range.from);
    const plan=planSegment(blocks,range,geometry,pageIndex,translation);
    pageIndex=plan.pageCount-1;
    translation=plan.translations.at(-1)??0;
    return plan;
  });
  return {blocks,ranges,parts};
}

export function replanSegment(previous,blocks,geometry,dirtyIndex,measure){
  const ranges=paginationSegments(blocks);
  if(!previous||!ranges||ranges.length!==previous.ranges.length)return null;
  const changed=ranges.findIndex(({from,to})=>blocks[from].blockIndex<=dirtyIndex&&blocks[to-1].blockIndex>=dirtyIndex);
  if(changed<0)return null;
  const {pageHeight,pageGap,marginTop}=geometry,pitch=pageHeight+pageGap;
  const parts=previous.parts.slice(0,changed);
  for(let index=changed;index<ranges.length;index++){
    const range=ranges[index],oldRange=previous.ranges[index],oldPart=previous.parts[index];
    const prior=parts.at(-1),incoming=(prior?.pageCount??1)-1,translation=prior?.translations.at(-1)??0;
    if(index===changed){
      measure(range.to-range.from);
      parts.push(planSegment(blocks,range,geometry,incoming,translation));
      continue;
    }
    const first=blocks[range.from],oldFirst=previous.blocks[oldRange.from];
    const delta=first.top-oldFirst.top;
    if(range.to-range.from!==oldRange.to-oldRange.from||!oldPart.breaks[0]||
        blocks.slice(range.from,range.to).some((block,i)=>{
          const old=previous.blocks[oldRange.from+i];
          return Math.abs(block.top-old.top-delta)>1/64||Math.abs(block.height-old.height)>1/64;
        }))return null;
    const target=incoming+1+(first.forceBreak==='odd'&&(incoming+1)%2?1:0);
    const pageDelta=target+1-oldPart.breaks[0].page;
    const top=first.top+translation,bodyTop=target*pitch+marginTop;
    // Match the planner's forced-break tolerance without planning the unchanged suffix again.
    const startSpace=(first.pageStartAdjustment??0)+(top<bodyTop-3?0:bodyTop-top);
    parts.push({
      pageCount:oldPart.pageCount+pageDelta,
      translations:oldPart.translations.map(value=>value+pageDelta*pitch-delta),
      breaks:oldPart.breaks.map((entry,i)=>({...entry,index:entry.index+range.from-oldRange.from,
        page:entry.page+pageDelta,space:i===0?startSpace:entry.space})),
    });
  }
  return {blocks,ranges,parts,plan:{pageCount:parts.at(-1).pageCount,
    translations:parts.flatMap(part=>part.translations),breaks:parts.flatMap(part=>part.breaks)}};
}
