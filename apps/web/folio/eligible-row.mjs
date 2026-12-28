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

// The PDF is just a fallback for the document. Only redraw a page from
// records when the original page is exact and still registered to the
// current display list. The rest keep their original PDF views.
export function canPatchPdf(full,pages,changes){
  if(!full.registered||!changes?.size||full.views.length!==pages.size)return false;
  if(full.views.some((view,i)=>view.dl!==pages.get(i+1)?.dl))return false;
  for(const n of changes.keys())if(pages.get(n)?.exact!==true)return false;
  return true;
}
