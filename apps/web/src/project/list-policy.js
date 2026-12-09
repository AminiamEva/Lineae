export function listDepthLimit(editor){
  const view=editor.view.dom;
  const em=Number.parseFloat(getComputedStyle(view).fontSize)||16;
  const available=view.getBoundingClientRect().width/em;
  return Math.min(6,Math.max(1,Math.floor((available-12)/2)));
}
export function canIndentList(editor,depthAt){
  const {selection,doc}=editor.state;
  const parentList=selection.$from.node(-2)?.type.name;
  const sameKind=pos=>{
    let count=0;
    for(let depth=1;depth<=pos.depth;depth++)if(pos.node(depth).type.name===parentList)count++;
    return count;
  };
  let same=sameKind(selection.$from),deepest=depthAt(selection.$from);
  doc.nodesBetween(selection.from,selection.to,(node,position)=>{
    if(node.type.name==='listItem'){
      const at=doc.resolve(position+1);
      deepest=Math.max(deepest,depthAt(at));same=Math.max(same,sameKind(at));
    }
  });
  return same<4 && deepest<listDepthLimit(editor);
}
