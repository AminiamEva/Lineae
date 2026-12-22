// A soft-wrap offset is shared by two visual rows. ProseMirror can normalize
// the native selection onto the next row without moving the model position.
const clickedEnds=new WeakMap();
export function rememberLineEnd(view,end){
  if(!end?.upstream || !end.endpoint || end.endpoint.node.data[end.endpoint.offset]==='\n'){clickedEnds.delete(view);return;}
  clickedEnds.set(view,{doc:view.state.doc,head:view.state.selection.head,...end.endpoint});
}
export function clickedLineEndRect(view){
  const edge=clickedEnds.get(view);
  if(!edge || view.state.doc!==edge.doc || !view.state.selection.empty ||
      view.state.selection.head!==edge.head || !view.dom.contains(edge.node))return null;
  const range=view.dom.ownerDocument.createRange();
  range.setStart(edge.node,edge.offset-1);range.setEnd(edge.node,edge.offset);
  const glyph=range.getBoundingClientRect();
  return glyph.height?{left:glyph.right,right:glyph.right,top:glyph.top,bottom:glyph.bottom}:null;
}
export function visualLineEnd(view,block,x,y){
  if(!block?.isConnected)return null;
  const bounds=block.getBoundingClientRect();
  if(y<bounds.top || y>bounds.bottom || x<bounds.left)return null;
  const start=view.posAtDOM(block,0),model=view.state.doc.resolve(start).parent;
  if(!model.isTextblock)return null;
  const doc=block.ownerDocument,range=doc.createRange();
  const walker=doc.createTreeWalker(block,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT,{
    acceptNode(node){
      if(node.nodeType===Node.TEXT_NODE)return NodeFilter.FILTER_ACCEPT;
      if(node.matches('.ProseMirror-widget,.ProseMirror-trailingBreak,.ProseMirror-separator'))return NodeFilter.FILTER_REJECT;
      if(node.matches('img,.math-inline,[contenteditable=false],br'))return NodeFilter.FILTER_ACCEPT;
      return NodeFilter.FILTER_SKIP;
    },
  });
  let last=null,right=-Infinity;
  for(let node;(node=walker.nextNode());){
    if(node.parentElement.closest('[contenteditable=false]'))continue;
    const text=node.nodeType===Node.TEXT_NODE;
    if(text)range.selectNodeContents(node);else range.selectNode(node);
    for(const rect of range.getClientRects()){
      if(!rect.height || y<rect.top || y>rect.bottom)continue;
      if(x>=rect.left && x<rect.right)return null;
      right=Math.max(right,rect.right);
      last={node,text,rect};
    }
  }
  if(!last){
    if(model.content.size)return null;
    return x>=view.coordsAtPos(start).left?{element:block,offset:0}:null;
  }
  if(x<right)return null;
  const {node,text,rect}=last;
  let pos,endpoint;
  if(text){
    // Search the clicked text run itself. Its PM position can be shared
    // with layout widgets whose DOM rectangles belong to another line.
    // Adjacent code lines can overlap by a pixel. Compare against the row centre.
    const code=model.type.name==='codeBlock';
    const limit=code?(rect.top+rect.bottom)/2:rect.bottom-1;
    let lo=1,hi=node.length;
    while(lo<hi){
      const mid=Math.ceil((lo+hi)/2);
      range.setStart(node,mid-1);range.setEnd(node,mid);
      // WebKit may include the previous row's trailing edge for a newline.
      const boxes=code && node.data[mid-1]==='\n' && range.getClientRects();
      const box=boxes?.length?boxes[boxes.length-1]:range.getBoundingClientRect();
      if(box.top<limit)lo=mid;else hi=mid-1;
    }
    // A literal line break belongs to this row, but typing must precede it.
    if(code && node.data[lo-1]==='\n')lo--;
    endpoint={node,offset:lo};
    pos=view.posAtDOM(node,lo);
  }else{
    const parent=node.parentNode,index=Array.prototype.indexOf.call(parent.childNodes,node);
    pos=view.posAtDOM(parent,index+(node.nodeName==='BR'?0:1));
  }
  const offset=pos-start;
  return offset>=0 && offset<=model.content.size?{element:block,offset,endpoint,upstream:offset<model.content.size}:null;
}
