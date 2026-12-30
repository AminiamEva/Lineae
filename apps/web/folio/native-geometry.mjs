import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {fields} from './model.mjs';
import {W} from './layout.mjs';

// The printable column is the hbox width, not the width of the last
// visible glyph or the sheet. Retain the actual column for this baseline.
export function measureAt(view,row){
  const k=view.scale*CSS_PER_SP;
  const line=view.dl.lines.find(l=>Math.abs(l.y*k+view.top-row.base)<.01&&
    l.w>0&&l.w*k<=view.width&&l.x*k+view.left<=row.x+.01);
  if(line)return {x:view.left+line.x*k,width:line.w*k,scale:view.scale};
}

export function assemble(source,doc,lines,views,phase,revision,fontSize){
  const objects=[],frames=[],areas=[];
  const groups=new Map();
  for(const line of lines){
    line.hasObject??=line.cells.some(c=>c.atom);
    if(line.hasObject)for(const c of line.cells)if(c.atom)objects.push(c);
    let frame=groups.get(line.block);
    if(!frame){
      frame={block:line.block,x:line.x,width:line.width,y:line.y,bottom:line.y+line.height,first:line};
      groups.set(line.block,frame);frames.push(frame);
    }else{
      // A centered caption can start well inside the first column.
      // Anchor the move grip outside the union of all visible cells.
      if(line.block.type==='table'){
        const right=Math.max(frame.x+frame.width,line.x+line.width);
        frame.x=Math.min(frame.x,line.x);
        frame.width=right-frame.x;
        frame.y=Math.min(frame.y,line.y);
      }
      frame.bottom=Math.max(frame.bottom,line.y+line.height);
    }
    if(line.block.type==='table'&&line.part!==line.block.caption)areas.push({...line});
  }
  // Drag/drop requires every original block to have a visible drop target.
  if(frames.length!==doc.blocks.length)frames.length=0;
  return {source,doc,lines,views,pages:views.length,phase,revision,objects,frames,areas,rules:[],
    fontSize,width:W,left:0,top:0};
}

// Never identify a paragraph by its printed text. Require the same block
// structure and exactly one changed source region. Rebind all object
// identities through the current parser before making the new ink clickable.
export function unchanged(base,source,doc,changed){
  const before=fields(base.doc),after=fields(doc);
  if(before.length!==after.length||doc.blocks.length!==base.doc.blocks.length)return;
  const map=new Map();
  for(let i=0;i<before.length;i++){
    const a=before[i],b=after[i];
    if(a.type!==b.type)return;
    if(changed.has(b))continue;
    if(source.slice(b.from,b.to)!==base.source.slice(a.from,a.to))return;
    map.set(a,b);
  }
  const blocks=new Map(base.doc.blocks.map((b,i)=>[b,doc.blocks[i]]));
  return remap(base,map,blocks);
}
export function remap(base,map,blocks){
  const result=[];
  for(const line of base.lines){
    const part=map.get(line.part);
    if(!part)continue;
    const block=blocks.get(line.block),d=part.from-line.part.from;
    if(!block||block.type!==line.block.type)return;
    if(line.hasObject===false){
      // Plain native rows retain their verified geometry. A splice before
      // the row changes only its addresses, not every glyph on every page.
      if(!d)result.push({...line,part,block,cells:line.cells,stops:line.stops});
      else result.push(new ShiftedRow(line,part,block,d));
      continue;
    }
    const cells=[];
    for(const c of line.cells){
      const from=c.from+d,to=c.to+d;
      const atom=c.atom&&(part.runs?.find(r=>r.from===from&&r.to===to)??part);
      if(c.atom&&(!atom||atom.type!==c.atom.type||atom.from!==from||atom.to!==to))return;
      cells.push({...c,from,to,atom});
    }
    result.push({...line,part,block,from:line.from+d,to:line.to+d,cells,
      stops:line.stops.map(s=>({pos:s.pos+d,x:s.x}))});
  }
  return result;
}

class ShiftedRow{
  constructor(line,part,block,delta){
    const {cells,stops,...geometry}=line;
    Object.assign(this,geometry,{part,block,from:line.from+delta,to:line.to+delta});
    this.originalCells=cells;this.originalStops=stops;this.delta=delta;
  }
  get cells(){
    return this.movedCells??=this.originalCells.map(c=>({...c,from:c.from+this.delta,to:c.to+this.delta}));
  }
  set cells(value){this.movedCells=value;}
  get stops(){
    return this.movedStops??=this.originalStops.map(s=>({...s,pos:s.pos+this.delta}));
  }
}
