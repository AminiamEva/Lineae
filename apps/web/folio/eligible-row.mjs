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
export function canPatchPdf(full,pages,affected){
  if(!full.registered||!affected?.size||full.views.length!==pages.size)return false;
  if(full.views.some((view,i)=>view.dl!==pages.get(i+1)?.dl))return false;
  for(const n of affected.keys())if(pages.get(n)?.exact!==true)return false;
  return true;
}

// Clip provisional rtex ink to a single uniform column. Never erase half
// a line at the lower edge or paint over a footer, image or transform.
export function previewBounds(view,k,left,width,start,finish){
  if(!(left>=0&&width>0&&left+width<=view.width&&start>=0&&start<finish))return;
  const low=finish;
  for(const row of view.dl.lines){
    const y=(row.y-row.h)*k,end=(row.y+row.d)*k;
    if(y>=low||end<=start||row.x*k>=left+width||(row.x+row.w)*k<=left)continue;
    if(row.x*k<left-.1||(row.x+row.w)*k>left+width+.1||
      !editableRow(row.items.filter(op=>op[0]!=='c')))return;
    finish=Math.max(finish,end);
  }
  if(finish>view.height-24)return;
  return {left,width,start,finish};
}
