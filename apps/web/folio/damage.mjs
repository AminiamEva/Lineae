import {selectionBox} from './xe-table-selection.mjs';
import {H,PITCH} from './layout.mjs';
import {bounds,intersectsSelection} from './model.mjs';

function fullOverlay({active,layout}){
  return active&&active.amsRow==null||layout.field&&layout.field.row.part.amsRow==null;
}

// Drafts anchored to the same native sheets only change their own rows.
// Include both footprints so that shortening a line or clearing a selection
// also restores the ink and marks that were underneath it.
export function nativeDamage(sheet,prior,state){
  const {layout}=state,old=prior?.layout,page=sheet+1;
  const top=sheet*PITCH,end=top+layout.views[sheet].height;
  if(old?.views!==layout.views||prior.marks!==state.marks||old.fontSize!==layout.fontSize||
    fullOverlay(prior)||fullOverlay(state))return [top,end];
  // The insertion point is a DOM element. Only table guides depend on
  // which row contains a collapsed caret.
  if(old===layout&&prior.active===state.active&&prior.math===state.math&&!layout.rules.length&&!prior.preedit&&!state.preedit&&
    prior.selection.anchor===prior.selection.head&&state.selection.anchor===state.selection.head)return null;
  let low=end,high=top;
  const include=(a,b)=>{low=Math.min(low,a);high=Math.max(high,b);};
  const before=old.band?.page===page?old.band:null,after=layout.band?.page===page?layout.band:null;
  if(before?.draw||after?.draw)return [top,end];
  for(const band of [before,after])if(band)include(band.top,Math.max(band.bottom,band.end));
  // A different downstream translation invalidates the rest of this page.
  if((before?.shift??0)!==(after?.shift??0)||before?.shift&&before.bottom!==after?.bottom)high=end;
  for(const {layout:view,selection} of [prior,state]){
    if(old.prefix!==layout.prefix)for(const {row} of view.prefix?.ink??[])
      if(row.page===page)include(row.y,row.y+row.height);
    const row=view.echo?.row;
    if(row?.page===page)include(row.y,row.y+row.height);
    const slot=view.field?.row;
    if(slot?.page===page)include(slot.y,slot.y+slot.height);
    for(const oldCell of view.alignmentRows??[])if(oldCell.page===page)include(oldCell.y,oldCell.y+oldCell.height);
    if(selection.anchor===selection.head)continue;
    if(selection.grid){
      for(const area of view.areas)
        if(area.page===page&&selection.grid.starts.has(area.part?.bodyFrom))include(area.y,area.y+area.height);
      continue;
    }
    if(selection.cellRange){
      const box=selectionBox(view,selection);
      if(box?.page===page)include(box.y,box.y+box.height);
      continue;
    }
    for(const line of view.lines)
      if(line.page===page&&intersectsSelection(selection,line))include(line.y,line.y+line.height);
  }
  if(high<=low)return null;
  const pad=layout.fontSize*layout.views[sheet].scale;
  return [Math.max(top,low-pad),Math.min(end,high+pad)];
}

// Rows carry local glyph geometry. Rebasing their UTF-16 addresses or moving
// a caret does not change the ink. Compare both old and new positions so a
// deleted or displaced line is erased even when its replacement is shorter.
function sameInk(a,b,old,state){
  if(a.decoration!==b.decoration||a.row!==b.row||a.x!==b.x||a.y!==b.y||a.marker!==b.marker||a.number!==b.number)return false;
  if(intersectsSelection(old.selection,a)||intersectsSelection(state.selection,b))return false;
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
  if(old.layout===state.layout&&old.active===state.active&&old.selection.grid===state.selection.grid&&
      old.selection.ranges===state.selection.ranges&&
      before[0]===after[0]&&before[1]===after[1])return null;
  let low=end,high=top;
  const include=row=>{
    low=Math.min(low,row.y);
    high=Math.max(high,row.y+row.height);
  };
  const here=row=>row.y>=top&&row.y<end;
  for(const {layout:view,selection} of [old,state])if(selection.grid)
    for(const area of view.areas)if(here(area)&&selection.grid.starts.has(area.part?.bodyFrom))include(area);
  for(const key of ['lines','rules']){
    const a=old.layout[key].filter(here),b=state.layout[key].filter(here);
    const equal=(left,right)=>key==='lines'?sameInk(left,right,old,state):sameRule(left,right,old,state);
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
