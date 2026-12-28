// m is a paired positional annotation, not an instruction to draw ink.
// Check both the old row and the incoming one. Unknown operations, split
// boundaries, context changes and repagination still require a full layout.
export function editableRow(items){
  if(!Array.isArray(items))return false;
  let depth=0;
  for(const item of items){
    if(item[0]==='g'||item[0]==='r')continue;
    if(item[0]!=='m'||!Number.isSafeInteger(item[2]))return false;
    if(item[1]==='on')depth++;
    else if(item[1]!=='off'||--depth<0)return false;
  }
  return depth===0;
}
