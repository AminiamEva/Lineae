import {placedRow,placedRowIndex} from '../src/typesetting/rtex/placed-rows.mjs';

// ulem builds \uwave from lowered lasy6 glyphs, not rules. Keep them
// in the painted display list, but exclude these leaders from the text
// comparison for this placement. All source letters must still match.
export function underlineRows(entries,place,pages,warm){
  if(!entries.some(e=>e.part.runs?.some(r=>r.scopes?.some(t=>t.underlineStyle==='wavy'))))return warm;
  const update=warm?.update??place;
  let changes;
  for(const frag of update.fragments??[]){
    const dl=pages.get(frag.page)?.dl;
    if(!dl?.fonts||!frag.xs||!frag.baselines)continue;
    const previous=warm?.pages.get(frag.page);
    const rows=placedRowIndex(dl,previous);
    for(const [i,x] of frag.xs.entries()){
      const record=placedRow(rows,x,frag.baselines[i]);
      if(!record)continue;
      const {line,index,dx,dy}=record;
      const items=line.items.filter(g=>!(g[0]==='g'&&g[2]===58&&g[3]==null&&g[5]>line.y&&dl.fonts[g[1]]?.name==='lasy6'));
      if(items.length===line.items.length)continue;
      changes??=new Map(warm?.pages);
      if(changes.get(frag.page)===previous)changes.set(frag.page,new Map(previous));
      changes.get(frag.page).set(index,{line:{...line,items},dx,dy});
    }
  }
  return changes?{update,pages:changes}:warm;
}
