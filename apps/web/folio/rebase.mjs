// A source offset is an address within one revision, not an object's
// identity. Move untouched fields through their actual ordered splices before
// measuring anything. An edit inside a formula invalidates only that field.
export function mapped(from,to,edits){
  let delta=0;
  for(const edit of edits){
    const end=edit.to??edit.from;
    if(edit.from>=to)break;
    if(end>from)return null;
    delta+=(edit.insert?.length??0)-(end-edit.from);
  }
  return from+delta;
}

// A preview, its cancellation or a group undo can span several transactions.
// Use only the unchanged prefix and suffix when there is no direct mapping.
function difference(before,after){
  let from=0,length=0;
  const limit=Math.min(before.length,after.length);
  while(from<limit&&before[from]===after[from])from++;
  while(length<limit-from&&before[before.length-1-length]===after[after.length-1-length])length++;
  return [{from,to:before.length-length,insert:after.slice(from,after.length-length)}];
}
export function retainFields(entries,remove){
  let previous;
  return (source,change)=>{
    if(previous!=null&&previous!==source&&entries.size){
      const edits=change?.before===previous?change.edits:difference(previous,source);
      const kept=[];
      for(const [from,entry] of entries){
        const at=mapped(from,entry.node.to,edits);
        if(at===null)remove(entry);
        else kept.push([at,entry]);
      }
      // Publish together. Shifting one map key at a time can overwrite a
      // following identical occurrence when the delta equals their distance.
      entries.clear();
      for(const [at,entry] of kept){
        entries.set(at,entry);
        if(entry.node.from!==at)entry.field.dataset.from=at;
      }
    }
    previous=source;
    for(const entry of entries.values())entry.placed=false;
  };
}
