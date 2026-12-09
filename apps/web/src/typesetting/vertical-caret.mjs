// Find the nearest visual row before choosing the closest horizontal caret.
// A decorated paragraph can occupy many sheets. Query ranges on the adjacent
// row, rather than forcing layout at every document position for one arrow.
export function verticalCaretTarget(blocks,rectAt,origin,direction,x) {
  const threshold=Math.max(2,(origin.bottom-origin.top)*.3);
  const lowerBound=block=>direction>0?block.top-origin.top:origin.top-block.bottom;
  const ordered=blocks.filter(block=>direction>0?block.bottom>origin.top:block.top<origin.bottom)
    .sort((a,b)=>lowerBound(a)-lowerBound(b));
  let nearest=Infinity;
  const row=[];
  for(const block of ordered){
    if(lowerBound(block)>=nearest+2)break;
    const distance=pos=>direction*(rectAt(pos).top-origin.top);
    let from=block.from,to=block.to;
    if(block.monotone){
      // Iterate in the arrow's direction so vertical distances are increasing
      // for both Up and Down. RTL text can still run either way within a row.
      const pos=index=>direction>0?block.from+index:block.to-index;
      let low=0,high=to-from+1;
      while(low<high){
        const mid=Math.floor((low+high)/2);
        if(distance(pos(mid))<=threshold)low=mid+1;else high=mid;
      }
      if(low>to-from)continue;
      if(direction>0)from=pos(low);else to=pos(low);
    }
    for(let i=0;i<=to-from;i++){
      const position=direction>0?from+i:to-i,rect=rectAt(position);
      const dy=direction*(rect.top-origin.top);
      if(dy<=threshold)continue;
      if(dy>=nearest+2){if(block.monotone)break;continue;}
      nearest=Math.min(dy,nearest);
      row.push({position,dy,dx:Math.abs(rect.left-x)});
    }
  }
  let best;
  for(const point of row){
    if(point.dy>=nearest+2)continue;
    if(!best || point.dx<best.dx || (point.dx===best.dx&&point.position<best.position))best=point;
  }
  return best?.position;
}
