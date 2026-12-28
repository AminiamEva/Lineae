import {H,PITCH} from './layout.mjs';
import {bounds} from './model.mjs';

// Rows carry local glyph geometry. Rebasing their UTF-16 addresses or moving
// a caret does not change the ink. Compare both old and new positions so a
// deleted or displaced line is erased even when its replacement is shorter.
function sameInk(a,b,old,state,oldRange,range){
  if(a.row!==b.row||a.x!==b.x||a.y!==b.y||a.marker!==b.marker||a.number!==b.number)return false;
  const [u,v]=oldRange,[x,y]=range;
  if(u!==v&&u<a.to&&v>a.from||x!==y&&x<b.to&&y>b.from)return false;
  if(old.preedit&&old.preedit.from<a.to&&old.preedit.to>a.from||
      state.preedit&&state.preedit.from<b.to&&state.preedit.to>b.from)return false;
  if(old.active!==state.active&&a.row.hasObject&&
    (old.active?.type==='image'||state.active?.type==='image'))return false;
  return true;
}
function sameRule(a,b,old,state){
  return a.y===b.y&&a.height===b.height&&a.top===b.top&&a.bottom===b.bottom&&
    a.edges.length===b.edges.length&&a.edges.every((x,i)=>x===b.edges[i]&&a.bars[i]===b.bars[i])&&
    (a.from<=old.selection.head&&old.selection.head<=a.to)===
    (b.from<=state.selection.head&&state.selection.head<=b.to);
}
export function damage(page,old,state){
  const top=page*PITCH,end=top+H;
  if(!old||old.marks!==state.marks||old.layout.fontSize!==state.layout.fontSize)return [top,end];
  const before=bounds(old.selection),after=bounds(state.selection);
  if(old.layout===state.layout&&old.active===state.active&&
      before[0]===after[0]&&before[1]===after[1])return null;
  let low=end,high=top;
  const include=row=>{
    low=Math.min(low,row.y);
    high=Math.max(high,row.y+row.height);
  };
  const here=row=>row.y>=top&&row.y<end;
  for(const key of ['lines','rules']){
    const a=old.layout[key].filter(here),b=state.layout[key].filter(here);
    const equal=(left,right)=>key==='lines'?sameInk(left,right,old,state,before,after):sameRule(left,right,old,state);
    let i=0,j=a.length,k=b.length;
    while(i<j&&i<k&&equal(a[i],b[i]))i++;
    while(i<j&&i<k&&equal(a[j-1],b[k-1])){j--;k--;}
    for(let n=i;n<j;n++)include(a[n]);
    for(let n=i;n<k;n++)include(b[n]);
  }
  if(high<=low)return null;
  // Include glyph overhangs, antialiasing and table strokes.
  return [Math.max(top,Math.floor(low)-5),Math.min(end,Math.ceil(high)+5)];
}
