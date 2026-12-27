// A soft-wrap offset is shared by two visual rows. ProseMirror can normalize
// the native selection onto the next row without moving the model position.
const clickedEnds=new WeakMap();
export function rememberLineEnd(view,end){
  const {node,offset}=end?.endpoint??{};
  if(!end?.upstream||!view.state.selection.empty||!node||offset<=0||offset>node.data.length||node.data[offset]==='\n'){
    clickedEnds.delete(view);
    return;
  }
  clickedEnds.set(view,{doc:view.state.doc,head:view.state.selection.head,node,offset,data:node.data});
}
export function clickedLineEndRect(view){
  const edge=clickedEnds.get(view);
  if(!edge || view.state.doc!==edge.doc || !view.state.selection.empty ||
      view.state.selection.head!==edge.head || !view.dom.contains(edge.node)||edge.node.data!==edge.data){
    clickedEnds.delete(view);
    return null;
  }
  const range=view.dom.ownerDocument.createRange();
  const pair=/[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(edge.data.slice(Math.max(0,edge.offset-2),edge.offset));
  range.setStart(edge.node,edge.offset-(pair?2:1));range.setEnd(edge.node,edge.offset);
  const glyph=range.getBoundingClientRect();
  return glyph.height?{left:glyph.right,right:glyph.right,top:glyph.top,bottom:glyph.bottom}:null;
}
// A paragraph may continue in a different column on the same visual row.
// Its layout box still occupies the original narrow, unpaginated galley.
export function columnHit(view,section,target,x,y){
  const run=target.closest('.pagination-line-shift');
  if(run){
    // The editor's block-based coordinate lookup can clamp a shifted
    // inline to the very end of its paragraph. Prefer the native caret
    // only when the actual hit run owns that text.
    const doc=section.ownerDocument;
    const caret=doc.caretPositionFromPoint?.(x,y)??doc.caretRangeFromPoint?.(x,y);
    const node=caret?.offsetNode??caret?.startContainer;
    const offset=caret?.offset??caret?.startOffset;
    if(node?.nodeType===Node.TEXT_NODE&&node.isConnected!==false&&run.contains(node)&&offset>=0&&offset<=node.length){
      return {endpoint:{node,offset}};
    }
  }
  const rect=section.getBoundingClientRect(),count=Number(section.dataset.multicol);
  const css=getComputedStyle(section);
  const width=rect.width*parseFloat(css.getPropertyValue('--multicol-column-width'))/
    parseFloat(css.getPropertyValue('--multicol-text-width'));
  if(!(count>1&&width>0&&width<rect.width))return null;
  const stride=(rect.width-width)/(count-1);
  const left=rect.left+Math.floor((x-rect.left)/stride)*stride;
  for(const block of section.querySelectorAll(':scope > p:has(.pagination-line-shift)')){
    const end=visualLineEnd(view,block,x,y,{left,right:left+width});
    if(end)return end;
  }
  return null;
}

export function visualLineEnd(view,block,x,y,column){
  if(!block?.isConnected)return null;
  const bounds=block.getBoundingClientRect();
  if(!column && (y<bounds.top || y>bounds.bottom || x<bounds.left))return null;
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
      if(column && (rect.right<=column.left || rect.left>=column.right))continue;
      let edge=rect.right;
      if(column && text && x>=rect.left && x<edge && /\s$/.test(node.data)){
        // Justification can extend a trailing space to the gutter even
        // though the browser hits the section background at that point.
        range.setEnd(node,node.data.trimEnd().length);
        const ink=Array.from(range.getClientRects()).find(r=>r.top<=y&&y<=r.bottom);
        edge=ink?.right??rect.left;
      }
      if(x>=rect.left && x<edge)return null;
      right=Math.max(right,edge);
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
