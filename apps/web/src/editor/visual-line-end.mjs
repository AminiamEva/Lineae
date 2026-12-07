export function visualLineEnd(view,block,x,y){
  if(!block?.isConnected)return null;
  const bounds=block.getBoundingClientRect();
  if(y<bounds.top || y>bounds.bottom || x<bounds.left)return null;
  const start=view.posAtDOM(block,0);
  const node=view.state.doc.resolve(start).parent;
  if(!node.isTextblock)return null;
  // Measure the trailing glyph, not a collapsed range. At a soft wrap
  // the latter may be reported at the start of the following visual line.
  const range=block.ownerDocument.createRange();
  range.selectNodeContents(block);
  if([...range.getClientRects()].some(r=>x>=r.left && x<r.right && y>=r.top && y<=r.bottom))return null;
  function glyphEnd(offset){
    const from=view.domAtPos(start+offset-1,1),to=view.domAtPos(start+offset,-1);
    range.setStart(from.node,from.offset);range.setEnd(to.node,to.offset);
    return [...range.getClientRects()].at(-1)??view.coordsAtPos(start+offset,-1);
  }
  let lo=0,hi=node.content.size;
  while(lo<hi){
    const mid=Math.ceil((lo+hi)/2);
    if(glyphEnd(mid).top<=y)lo=mid;else hi=mid-1;
  }
  const rect=lo?glyphEnd(lo):view.coordsAtPos(start);
  if(x<=rect.right || y<rect.top-2 || y>rect.bottom+2)return null;
  return {element:block,offset:lo,upstream:lo<node.content.size};
}
