// Source is authoritative; a preview refresh publishes only the differences
// in its parsed ProseMirror projection. Unchanged owners keep their positions,
// node views and selection mapping. No separate editing history is created.
export function reconcileSourceDocument(state, target) {
  const tr=state.tr.setMeta('addToHistory',false);
  const before=state.doc;
  if(before.childCount===target.childCount){
    const edits=[];
    before.forEach((old,at,index)=>{
      const next=target.child(index);
      if(!old.eq(next))edits.push({old,next,at});
    });
    for(const {old,next,at} of edits.reverse()){
      if(old.isTextblock&&old.sameMarkup(next)){
        const start=old.content.findDiffStart(next.content);
        let {a,b}=old.content.findDiffEnd(next.content);
        // Repeated text can make the common prefix and suffix overlap.
        const overlap=Math.max(0,start-Math.min(a,b));
        a+=overlap;b+=overlap;
        tr.replaceWith(at+1+start,at+1+a,next.content.cut(start,b));
      }else tr.replaceWith(at,at+old.nodeSize,next);
    }
  }else{
    let first=0,oldEnd=before.childCount,newEnd=target.childCount;
    let from=0,to=before.content.size;
    while(first<oldEnd&&first<newEnd&&before.child(first).eq(target.child(first))){
      from+=before.child(first++).nodeSize;
    }
    while(oldEnd>first&&newEnd>first&&before.child(oldEnd-1).eq(target.child(newEnd-1))){
      to-=before.child(--oldEnd).nodeSize;newEnd--;
    }
    tr.replaceWith(from,to,target.content.cutByIndex(first,newEnd));
  }
  for(const name of Object.keys(target.attrs)){
    if(JSON.stringify(before.attrs[name])!==JSON.stringify(target.attrs[name]))
      tr.setDocAttribute(name,target.attrs[name]);
  }
  return tr.doc.eq(target)?tr:null;
}
