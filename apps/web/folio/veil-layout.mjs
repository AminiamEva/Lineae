import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {graphicPreview} from './graphic-edit.mjs';
import {measureAt,assemble,unchanged,remap} from './native-geometry.mjs';
import {PITCH,paragraphInset,paragraphMetrics} from './layout.mjs';
import {fields,inside} from './model.mjs';

// The only entry point for local editing over a verified native page.
// Returning undefined leaves the caller in charge of pending native ink.
export function composeVeil(base,layout,model,compositor){
  // A host resize or a mode change can repaint after the caret has
  // moved to another field. Preserve the original active block.
  const resize=model.change?.resize;
  const asset=resize?.asset??(resize&&layout?.veil?.asset);
  const version=asset?compositor.metrics.imageVersion(asset):0;
  if((layout?.veil||layout?.restored)&&layout.doc===model.doc&&layout.revision===model.revision&&
      (!asset||version===layout.veil?.imageVersion))return layout;
  if(model.change?.replay&&layout?.veil){
    const back=restoreBacking(base,model);
    if(back)return back;
  }
  if(resize){
    const image=asset&&compositor.metrics.loaded(asset);
    const plan=asset?{...resize,asset,version,ratio:image&&image.naturalHeight/image.naturalWidth}:resize;
    const preview=imageVeil(layout?.veil?.base??base,model,plan);
    if(preview)return preview;
  }
  if(model.change?.paperText||model.change?.localEdit||model.change?.replay){
    let anchor=layout?.veil?.base??base;
    if(layout?.source===model.change.before&&
        (layout.prefix||layout.veil&&model.change.edits[0]?.from<layout.veil.from)){
      // Reuse only the still-verified prefix when the user moves back
      // during a burst. Keep a flat snapshot across subsequent keys.
      const {source,doc,lines,views}=layout;
      anchor={source,doc,views,lines:lines.filter(l=>!l.local)};
    }
    const draft=tableVeil(anchor,model,compositor)??paragraphDraft(anchor,model,compositor);
    if(draft)return draft;
  }
}

// Undo can return to the exact currently displayed native document.
// Rebind parser objects without waiting for another identical shipout.
export function restoreBacking(base,model){
  if(!base?.views||base.source!==model.source||!base.lines.length)return;
  const lines=unchanged(base,model.source,model.doc,new Set());
  if(!lines)return;
  const back=assemble(model.source,model.doc,lines,base.views,'draft',model.revision,base.fontSize);
  back.pdfBacked=base.pdfBacked;
  back.patch=base.patch;
  back.targets=base.targets;
  back.restored=true;
  return back;
}

// A resize is projected from the clean raster, never from a previous
// scaled preview. Keep a single object hit target during reconciliation.
export function imageVeil(base,m,plan){
  const {source,doc,revision}=m;
  const original=base?.doc.blocks.find(b=>b.type==='image'&&b.from===plan.from);
  if(!original)return;
  const block=doc.blocks[base.doc.blocks.indexOf(original)];
  if(block?.type!=='image'||block.path!==(plan.asset??original.path)||block.from!==original.from||
      source.slice(0,block.from)!==base.source.slice(0,original.from)||
      source.slice(block.to)!==base.source.slice(original.to))return;
  const first=base.lines.find(l=>l.block===original&&l.cells.some(c=>c.atom===original));
  if(!first)return;
  const {page}=first,view=base.views?.[page-1];
  if(!view||view.ready===false)return;
  const old=first.cells.find(c=>c.atom===original);
  const replacement=plan.asset&&!plan.natural&&!plan.width;
  const preview=replacement?{x:old.x,y:old.y,width:old.width,
    height:plan.ratio&&!block.height?old.width*plan.ratio:old.height}:
    plan.natural?graphicPreview(base.source,original,source,block,old,plan):plan;
  if(!preview)return;
  const {x,y,width,height}=preview;
  const cell={...old,x,y,width,height,ascent:height,local:true,atom:block,from:block.from,to:block.to};
  const line={...first,block,part:block,local:true,x,y,width,height,base:y+height,ascent:height,
    from:block.from,to:block.to,cells:[cell],stops:[{pos:block.from,x},{pos:block.to,x:x+width}]};
  const mask=new Map([[page,[{...old,erase:true}]]]),lines=[];
  for(const l of base.lines){
    if(l===first)continue;
    if(l.page<page||l.page===page&&l.y+l.height<=old.y){
      if(l.block.from<original.from)lines.push(l);
    }else{
      if(!mask.has(l.page))mask.set(l.page,[]);
      mask.get(l.page).push({x:l.x,y:l.y,width:l.width,height:l.height});
    }
  }
  bindPrefix(base,doc,source,lines,block.from);
  lines.push(line);
  const result=assemble(source,doc,lines,base.views,'draft',revision,base.fontSize);
  result.frames=[];
  result.veil={kind:'image',base,first,mask,dirtyPages:new Set([page]),
    asset:plan.asset,imageVersion:plan.version,
    boxes:plan.asset?new Map():new Map([[block,{...old,page}]]),from:block.from,to:block.to};
  return result;
}

// A full parse replaces even nodes preceding the edit. A verified row's
// source coordinates still match there, but references to old parser
// objects break the next hit, particularly when switching grids mid-burst.
function bindPrefix(base,doc,source,lines,limit){
  const map=new Map(),blocks=new Map();
  for(let i=0;i<base.doc.blocks.length;i++){
    const old=base.doc.blocks[i],block=doc.blocks[i];
    if(old.from>=limit||!block||block.type!==old.type||block.from!==old.from)break;
    blocks.set(old,block);
    if(old===block)continue;
    const before=fields({blocks:[old]}),after=fields({blocks:[block]});
    for(const [j,part] of before.entries()){
      const next=after[j];
      if(part.to<=limit&&part.type===next?.type&&part.from===next.from&&part.to===next.to&&
        base.source.slice(part.from,part.to)===source.slice(next.from,next.to))map.set(part,next);
    }
  }
  let out=0;
  for(const row of lines){
    if(row.block===blocks.get(row.block)){lines[out++]=row;continue;}
    const next=remap({lines:[row]},map,blocks)?.[0];
    if(next)lines[out++]=next;
  }
  lines.length=out;
}

function mapInlineBoxes(base,source,previousPart,segments,before,boxes){
  // Copy a reference or other opaque inline from the clean native bitmap.
  // Pair by ordinal and exact spelling, never search for repeated labels.
  // MathLive measures its own DOM. Reuse the exact native ink for intact
  // inline formulas instead, but only on the same resident sheet. A changed
  // formula still uses the live field and never borrows another atom's box.
  const math=previousPart.runs.filter(r=>r.type==='math');
  let index=0;
  for(const segment of segments)for(const run of segment.runs){
    if(run.type!=='math')continue;
    const old=math[index++];
    if(!old||source.slice(run.from,run.to)!==base.source.slice(old.from,old.to))continue;
    const row=before.find(l=>l.from<=old.from&&l.to>=old.to);
    const cell=row?.cells.find(c=>c.atom===old);
    if(cell?.width>0&&cell.height>0&&base.views[row.page-1]?.ready!==false)
      boxes.set(run,{page:row.page,x:cell.x,y:cell.y,width:cell.width,height:cell.height,ascent:cell.ascent});
  }
  const raw=previousPart.runs.filter(r=>r.type==='raw');
  let ordinal=0;
  for(const segment of segments)for(const run of segment.runs){
    if(run.type!=='raw')continue;
    const oldRun=raw[ordinal++],literal=source.slice(run.from,run.to);
    if(!oldRun||literal!==base.source.slice(oldRun.from,oldRun.to))return;
    const row=before.find(l=>l.from<=oldRun.from&&l.to>=oldRun.to);
    const cell=row?.cells.find(c=>c.from===oldRun.from&&c.to===oldRun.to);
    if(cell)boxes.set(run,{page:row.page,x:cell.x,y:cell.y,width:cell.width,height:cell.height,ascent:cell.ascent});
    else if(/^\\(?:clearpage|newpage|noindent|pagebreak|label\{[^{}]*\})$/.test(literal))
      boxes.set(run,{width:0,height:0,ascent:0});
    else return;
  }
  return ordinal===raw.length;
}

// The table owns the overlay only while its original native envelope
// and both source neighbours can be proved. Rebuild from the same base
// on every edit, never from a resampled draft.
export function tableVeil(base,m,compositor){
  const {source,doc,selection,revision}=m;
  const {block,part}=inside(doc,selection.head);
  if(block?.type!=='table'||!part||part===block.caption||!base?.views)return;
  const original=base.doc.blocks[doc.blocks.indexOf(block)];
  if(original?.type!=='table'||original.from!==block.from||
    base.source.slice(0,original.from)!==source.slice(0,block.from)||
    base.source.slice(original.to)!==source.slice(block.to))return;
  const first=base.lines.find(l=>l.block===original&&l.grid);
  if(!first)return;
  const boxes=new Map(),measured=new Map(),bands=[];
  for(const line of base.lines){
    if(line.block!==original||line.page!==first.page)continue;
    if(!measured.has(line.part))measured.set(line.part,[]);
    measured.get(line.part).push(line);
  }
  // Native row bands include struts, booktabs skips and local font sizes.
  // Keep those measurements only for the same grid topology. A newly
  // wrapped cell can still grow its row without moving the next block.
  const sameGrid=block.columns===original.columns&&block.rows.length===original.rows.length&&
    block.rows.every((row,i)=>row.length===original.rows[i].length&&
      row.every((part,j)=>part.colspan===original.rows[i][j].colspan));
  if(sameGrid)for(const row of original.rows){
    const cells=row.map(part=>measured.get(part));
    const ref=cells[0]?.[0];
    bands.push(ref&&ref.y>=first.grid.y-.1&&ref.y+ref.height<=first.grid.y+first.grid.height+.1&&
      cells.every(group=>group?.length===1&&Math.abs(group[0].base-ref.base)<.1)?
      {ascent:ref.base-ref.y,height:ref.height}:null);
  }
  for(const [i,row] of block.rows.entries())for(const [j,part] of row.entries()){
    const prior=original.rows[i]?.[j],before=measured.get(prior)??[];
    const raw=part.runs.some(r=>r.type==='raw');
    if(!raw&&(!sameGrid||!part.runs.some(r=>r.type==='math')))continue;
    if(!sameGrid)return;
    if(!mapInlineBoxes(base,source,prior,[part],before,boxes))return;
  }
  const {page,grid}=first,view=base.views[page-1];
  if(!view?.dl||view.ready===false)return;
  const width=Math.max(grid.width,block.centered?
    2*Math.min(grid.x+grid.width/2-view.left,view.left+view.width-grid.x-grid.width/2)-64:
    view.left+view.width-grid.x-32);
  const x=block.centered?grid.x+(grid.width-width)/2:grid.x;
  const local=compositor.layout(source,{...doc,blocks:[block]},{x,width,scale:view.scale,gridOnly:true,boxes,bands});
  if(!local.rules.length)return;
  // Keep the first row anchored. If typing grows a grid through the
  // bottom of the page, carry complete rows onto temporary sheets.
  // Only TeX decides final pagination and placement of the float.
  const views=base.views.slice(),rules=[],placement=new Map(),covers=new Map();
  let number=page,y=grid.y;
  for(const row of local.rules){
    let sheet=views[number-1];
    if(y+row.height>sheet.top+sheet.height-24){
      if(!views[number])views.push({width:view.width,height:view.height,scale:view.scale,
        left:view.left,top:number*PITCH,draw(){}});
      sheet=views[number++];
      y=sheet.top+48;
    }
    if(y+row.height>sheet.top+sheet.height||Math.abs(sheet.width-view.width)>.1)return;
    placement.set(row.y,{page:number,dy:y-row.y});
    rules.push({...row,y});
    const edges=row.edges;
    if(!covers.has(number))covers.set(number,{x:edges[0],y,width:edges.at(-1)-edges[0]});
    const cover=covers.get(number);
    y+=row.height;
    cover.height=y-cover.y;
  }
  // Copied atoms require their original raster to remain resident.
  if(covers.size>1&&[...boxes.keys()].some(r=>r.type!=='math'))return;
  const lines=[],mask=new Map([[page,[{...grid,erase:true}]]]);
  for(const l of base.lines){
    if(l.block===original&&l.part!==original.caption)continue;
    if(l.block.from<original.from&&l.page<=page&&(l.page<page||l.y+l.height<=grid.y)){
      lines.push(l);
    }else if(l.page>page||l.page===page&&l.y>=grid.y){
      if(!mask.has(l.page))mask.set(l.page,[]);
      mask.get(l.page).push({x:l.x,y:l.y,width:l.width,height:l.height});
    }
  }
  bindPrefix(base,doc,source,lines,block.from);
  const cells=new Map(),areas=[];
  for(const area of local.areas){
    const slot=placement.get(area.y);
    if(!slot)return;
    cells.set(area.part,slot);
    areas.push({...area,y:area.y+slot.dy});
  }
  for(const row of local.lines){
    const {page,dy}=cells.get(row.part);
    lines.push({...row,page,local:true,y:row.y+dy,base:row.base+dy,
      stops:row.stops,cells:row.cells.map(c=>({...c,y:c.y+dy,local:true}))});
  }
  if(!lines.some(l=>l.local&&l.part===part&&l.stops.some(s=>s.pos===selection.head)))return;
  const result=assemble(source,doc,lines,views,'draft',revision,local.fontSize);
  result.frames=[];
  result.rules=rules;
  result.areas=areas;
  result.veil={kind:'table',base,first,mask,dirtyPages:new Set([page,...covers.keys()]),boxes,
    from:block.from,to:block.to,covers};
  return result;
}

// Freeze the last native page geometry throughout a typing burst. The
// compositor measures just the edited paragraph (or its split pieces).
// No following source addresses are exposed until pagination converges.
export function paragraphDraft(base,m,compositor){
  const {doc,source,selection,revision}=m;
  const {block,part}=inside(doc,selection.head);
  if(!part||!base?.views)return;
  const field=part===block.caption?'caption':block.type==='list'?'item':block.type==='heading'?'heading':null;
  if(!field&&block.type!=='paragraph')return;
  const old=base.doc.blocks,next=doc.blocks;
  let index=next.indexOf(block);
  const extra=next.length-old.length;
  if(extra<0||field&&extra)return;
  if(extra){
    while(index>0&&(!old[index]||old[index].from!==next[index].from||
          base.source.slice(0,old[index].from)!==source.slice(0,next[index].from)))index--;
  }
  const original=old[index],parts=next.slice(index,index+extra+1);
  if(!original||original.type!==block.type||!parts.includes(block)||parts.some(b=>b.type!==block.type))return;
  const previousPart=field==='caption'?original.caption:field==='item'?
    original.items[block.items.indexOf(part)]:original;
  const from=field?part.bodyFrom:parts[0].from,to=field?part.bodyTo:parts.at(-1).to;
  if(!previousPart||from!==(field?previousPart.bodyFrom:original.from)||
      base.source.slice(0,from)!==source.slice(0,from)||
      base.source.slice(field?previousPart.bodyTo:original.to)!==source.slice(to))return;
  const before=base.lines.filter(l=>l.block===original&&l.part===previousPart);
  if(!before.length)return;
  const first=field?{...before[0],keepLabel:true}:before[0];
  const view=base.views[first.page-1];
  if(!view?.dl?.lines)return;
  const measure=measureAt(view,first)??{x:first.x,width:Math.max(...before.map(l=>l.width)),scale:view.scale};
  if(field){
    // Generated numbers and bullets are never part of the editable field.
    measure.width=Math.max(first.width,measure.x+measure.width-first.x);
    measure.x=first.x;
    measure.field=part;
  }
  if(!(measure.width>0))return;
  const profile=paragraphMetrics(source,doc);
  const indents=new Map(parts.map((b,i)=>[b,i?paragraphInset(source,doc,index+i,profile)*view.scale:
    Math.max(0,first.x-measure.x)]));
  const boxes=new Map();
  if(!mapInlineBoxes(base,source,previousPart,field?[part]:parts,before,boxes))return;
  // A wrapfigure can change both margins midway through one paragraph.
  // Only use declared hboxes, never a short final line's visible width.
  if(!field&&!extra&&!block.wrapper&&before.length>1){
    const rows=before.map(row=>{
      const sheet=base.views[row.page-1];
      if(!sheet?.dl?.lines)return;
      const bounds=measureAt(sheet,row);
      if(bounds&&bounds.width>=row.width-.5&&bounds.width>2*base.fontSize)return bounds;
    });
    if(rows.some(r=>r&&(Math.abs(r.x-measure.x)>.1||Math.abs(r.width-measure.width)>.1)))
      measure.measures=new Map([[block,rows]]);
  }
  const local=compositor.layout(source,{...doc,blocks:parts},{...measure,indents,boxes});
  if(!local.lines.length)return;
  const views=base.views.slice(),lines=[],mask=new Map(),dirtyPages=new Set();
  for(const row of base.lines){
    const erase=row.block===original&&row.part===previousPart;
    const earlier=row.page<first.page||row.page===first.page&&row.base<first.base-.1;
    if(!erase&&row.to<=from&&(!field||earlier)){
      lines.push(row);
      continue;
    }
    if(field&&earlier&&!erase)continue;
    if(!mask.has(row.page))mask.set(row.page,[]);
    mask.get(row.page).push({x:row.x,y:row.y,width:row.width,height:row.height,erase});
  }
  bindPrefix(base,doc,source,lines,from);
  let page=first.page,baseline=first.base,previous;
  const leading=profile.leading*view.scale;
  for(const [i,row] of local.lines.entries()){
    const slot=before[i];
    if(slot&&slot.page!==page){
      page=slot.page;baseline=slot.base;
    }else if(previous){
      const skip=slot&&!extra?slot.base-before[i-1].base:leading;
      baseline+=Math.max(skip>0?skip:leading,previous.height-previous.ascent+row.ascent);
    }
    const sheet=views[page-1];
    if(!slot&&baseline+row.height-row.ascent>sheet.top+sheet.height-48){
      page++;
      if(!views[page-1])views.push({width:view.width,height:view.height,scale:view.scale,
        left:view.left,top:(page-1)*PITCH,draw(){}});
      baseline=views[page-1].top+Math.max(48,first.base-view.top>view.height/2?72:first.base-view.top);
    }
    dirtyPages.add(page);
    const dy=baseline-row.base;
    const line={...row,page,base:baseline,y:row.y+dy,local:true,stops:row.stops,
      cells:row.cells.map(c=>({...c,y:c.y+dy,local:true}))};
    lines.push(line);
    previous=line;
  }
  if(!lines.some(l=>l.local&&l.stops.some(s=>s.pos===selection.head)))return;
  const result=assemble(source,doc,lines,views,'draft',revision,local.fontSize);
  result.paragraph=result.veil={kind:field??'paragraph',mask,boxes,base,dirtyPages,first,from,to};
  result.frames=[];
  result.left=measure.x;result.width=measure.width;
  return result;
}

// Structural insertion needs an editable placeholder even if TeX has no
// glyphs for it. Only the old footprint is replaced. The following rows
// are dimmed in place and cannot become stale pointer targets.
export function structuralVeil(base,m,compositor){
  const {source,doc,revision}=m,old=base.doc.blocks,next=doc.blocks;
  const equal=(a,b)=>a.type===b.type&&base.source.slice(a.from,a.to)===source.slice(b.from,b.to);
  let first=0,tail=0;
  const limit=Math.min(old.length,next.length);
  while(first<limit&&equal(old[first],next[first]))first++;
  while(tail<limit-first&&equal(old.at(-1-tail),next.at(-1-tail)))tail++;
  if(old.length===next.length&&first===old.length){
    const lines=unchanged(base,source,doc,new Set());
    if(lines)return assemble(source,doc,lines,base.views,'draft',revision,base.fontSize);
    return;
  }
  // Appending a paragraph after an unchanged one should not reshape the
  // preceding lines with a different font or line breaker.
  const append=first+tail===old.length&&first>0&&next.length>old.length&&
    old[first-1].type==='paragraph'&&next.slice(first,next.length-tail).every(b=>b.type==='paragraph');
  if(first+tail===limit&&!append){
    // A pure insertion can use either neighbouring text block for its
    // origin. Never reshape opaque TeX just to anchor a new empty table.
    const prior=old[first-1];
    if(tail&&prior&&(!base.lines.some(l=>l.block===prior)||prior.runs?.some(r=>r.type==='raw')))tail--;
    else if(first)first--;
    else if(tail)tail--;
    else return;
  }
  const from=old.slice(first,old.length-tail),to=next.slice(first,next.length-tail);
  if(!append&&!from.length||!to.length)return;
  const before=base.lines.filter(line=>append?line.block===old[first-1]:from.includes(line.block));
  const page=before[0]?.page;
  if(!page||before.some(line=>line.page!==page)||new Set(before.map(l=>l.block)).size!==(append?1:from.length))return;
  const view=base.views[page-1];
  const bottom=Math.max(...before.map(l=>l.y+l.height));
  const top=append?bottom:Math.min(...before.map(l=>l.y));
  const map=new Map(),blocks=new Map();
  for(let i=0;i<old.length;i++){
    if(i>=first&&i<old.length-tail)continue;
    const a=old[i],b=next[i<first?i:i+next.length-old.length];
    const parts=fields({blocks:[a]}),mapped=fields({blocks:[b]});
    if(parts.length!==mapped.length)return;
    blocks.set(a,b);
    parts.forEach((part,j)=>map.set(part,mapped[j]));
  }
  const rest=remap(base,map,blocks);
  if(!rest)return;
  const scale=view.scale*CSS_PER_SP;
  let measure=measureAt(view,before[0]);
  if(!measure){
    const line=view.dl.lines.filter(l=>l.w>0&&l.w*scale<=view.width).sort((a,b)=>b.w-a.w)[0];
    if(!line)return;
    measure={x:view.left+scale*line.x,width:line.w*scale,scale:view.scale};
  }
  const {x,width}=measure,profile=paragraphMetrics(source,doc);
  const indents=new Map(to.map((b,i)=>[b,paragraphInset(source,doc,first+i,profile)*view.scale]));
  if(!append&&from[0].type==='paragraph'&&to[0].type==='paragraph'&&!to[0].wrapper&&
    source.slice(0,to[0].from)===base.source.slice(0,from[0].from))
    indents.set(to[0],before[0].x-x);
  const local=compositor.layout(source,{...doc,blocks:to},{...measure,indents});
  if(local.pages!==1||!local.lines.length)return;
  const oldLast=before.at(-1);
  const sameProse=from.every(b=>b.type==='paragraph')&&to.every(b=>b.type==='paragraph');
  const origin=append?oldLast.base+profile.leading*view.scale:before[0].base;
  const dy=sameProse?origin-local.lines[0].base:top-local.lines[0].y;
  const end=Math.max(...local.lines.map(l=>l.y+l.height+dy));
  if(end>view.top+view.height||rest.some(l=>l.page===page&&l.y<bottom-.1&&l.y+l.height>top+.1))return;
  const mask=new Map([[page,append?[]:[{x,y:top,width,height:bottom-top,erase:true}]]]);
  const lines=[];
  for(const line of rest){
    if(line.page<page||line.page===page&&line.y+line.height<=top+.1){
      if(line.block.from<to[0].from)lines.push(line);
      continue;
    }
    if(!mask.has(line.page))mask.set(line.page,[]);
    mask.get(line.page).push({x:line.x,y:line.y,width:line.width,height:line.height});
  }
  for(const line of local.lines){
    lines.push({...line,page,y:line.y+dy,base:line.base+dy,local:true,stops:line.stops,
      cells:line.cells.map(c=>({...c,y:c.y+dy,local:true}))});
  }
  const result=assemble(source,doc,lines.sort((a,b)=>a.from-b.from),base.views,'draft',revision,local.fontSize);
  result.veil={kind:'structure',base,boxes:new Map(),mask,dirtyPages:new Set([page]),
    first:{...before[0],y:top,base:top},from:to[0].from,to:to.at(-1).to,
    covers:new Map([[page,{x,y:top,width,height:end-top}]])};
  result.frames=[];
  result.areas=local.areas.map(area=>({...area,y:area.y+dy}));
  result.left=x;result.width=width;
  result.parent=base;
  result.rules=local.rules.map(r=>({...r,y:r.y+dy}));
  return result;
}
