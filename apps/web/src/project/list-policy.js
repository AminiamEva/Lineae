export function listDepthLimit(editor){
  const view=editor.view.dom;
  const em=Number.parseFloat(getComputedStyle(view).fontSize)||16;
  const available=view.getBoundingClientRect().width/em;
  return Math.min(6,Math.max(1,Math.floor((available-12)/2)));
}
export function canIndentList(editor,depthAt){
  const {selection,doc}=editor.state;
  const range=selection.$from.blockRange(selection.$to,node=>node.firstChild?.type.name==='listItem');
  if(!range)return false;
  const parentList=range.parent.type.name,limit=listDepthLimit(editor);
  let permitted=true;
  doc.nodesBetween(range.start,range.end,(node,position)=>{
    if(node.type.name!=='listItem'||position<range.start)return;
    const at=doc.resolve(position+1);
    let same=0;
    for(let depth=1;depth<=at.depth;depth++)if(at.node(depth).type.name===parentList)same++;
    if(same>=4||depthAt(at)>=limit)permitted=false;
  });
  return permitted;
}
