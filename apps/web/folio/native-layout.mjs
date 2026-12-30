import {displayResources} from '../src/typesetting/rtex/display-resources.mjs';
import {Painter} from '../src/typesetting/rtex/upstream/webview/render.ts';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {stagedRasterPath} from '../src/typesetting/rtex/raster-assets.mjs';
import {warmRows} from '../src/typesetting/rtex/warm-rows.mjs';
import {placedRow,placedRowIndex} from '../src/typesetting/rtex/placed-rows.mjs';
import {owners,nativeRows,paragraphBox} from './native-rows.mjs';
import {textRows} from './pending-ink.mjs';
import {pdfViews} from './native-pdf.mjs';
import {fields,inside} from './model.mjs';
import {ink} from './type.mjs';
import {W,H,PITCH,paragraphInset,paragraphMetrics} from './layout.mjs';

import {editableRow,canPatchPdf,previewBounds,samePreviewOrigin,liveStrip,fontPrefetch} from './eligible-row.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';

function projectRow(row,view){
  const {scale,left,top}=view;
  const x=n=>left+scale*n,y=n=>top+scale*n;
  const g=row.grid;
  const grid=g&&{x:x(g.x),y:y(g.y),width:g.width*scale,height:g.height*scale};
  return {...row,grid,x:x(row.x),y:y(row.y),base:y(row.base),
    width:row.width*scale,height:row.height*scale,ascent:row.ascent*scale,
    stops:row.stops.map(s=>({...s,x:x(s.x)})),
    cells:row.cells.map(c=>({...c,x:x(c.x),y:y(c.y),height:scale*c.height,
      width:scale*c.width,ascent:scale*c.ascent}))};
}

// Native struts have a baseline but no glyph from which to measure the
// first insertion point. Use the paragraph's own indent until it has ink.
function emptyStop(line,view,source,doc){
  if(line.block.type!=='paragraph'||line.cells.length||line.part.emptyTo==null)return;
  const indent=paragraphInset(source,doc,doc.blocks.indexOf(line.block),paragraphMetrics(source,doc));
  line.x+=indent*view.scale;
  line.stops=[{...line.stops[0],x:line.x,estimated:true}];
}

// TeX discards trailing glue. Preserve each explicit source interval as an
// editor-only advance so the caret does not disappear on convergence.
function trailingStops(lines,views,fontSize){
  for(const [i,line] of lines.entries()){
    const {part,cells,stops}=line;
    if(!part.runs||part===lines[i+1]?.part||!cells.length||line.to>=part.bodyTo)continue;
    const rest=part.runs.filter(r=>r.from>=line.to);
    if(!rest.length||rest.some(r=>r.type!=='text'||r.text!==' '))continue;
    const scale=views[line.page-1].scale;
    for(const run of rest){
      const x=stops.at(-1).x;
      const width=Math.max(0,run.glue?texDimension(run.glue,fontSize):fontSize/3)*scale;
      if(stops.at(-1).pos!==run.from)stops.push({pos:run.from,x,estimated:true});
      cells.push({from:run.from,to:run.to,text:' ',x,y:line.y,width,height:line.height,ascent:line.ascent,estimated:true});
      stops.push({pos:run.to,x:x+width,estimated:true});
      line.to=run.to;line.width=x+width-line.x;
    }
  }
}

// The printable column is the hbox width, not the width of the last
// visible glyph or the sheet. Retain the actual column for this baseline.
export function measureAt(view,row){
  const k=view.scale*CSS_PER_SP;
  const line=view.dl.lines.find(l=>Math.abs(l.y*k+view.top-row.base)<.01&&
    l.w>0&&l.w*k<=view.width&&l.x*k+view.left<=row.x+.01);
  if(line)return {x:view.left+line.x*k,width:line.w*k,scale:view.scale};
}

function assemble(source,doc,lines,views,phase,revision,fontSize){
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
function unchanged(base,source,doc,changed){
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
function remap(base,map,blocks){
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

function dimensions(dl,index){
  const width=CSS_PER_SP*dl.page_width,height=CSS_PER_SP*dl.page_height;
  const scale=Math.min(W/width,H/height);
  if(!(scale>0&&Number.isFinite(scale)))throw Error('Invalid TeX page size');
  return {scale,width:width*scale,height:height*scale,left:(W-width*scale)/2,top:PITCH*index};
}

// A matching MediaBox does not validate a local PDF transform. Keep the
// placement in the duplicate check, but withhold every fragment if a row
// uses an opaque operator. The image mapper validates its own matrix stack.
function pdfGeometry(frame){
  const {layout,pages}=frame;
  const placements=(layout.placements??[]).map(place=>{
    const safe=place.fragments?.every(f=>{
      const dl=pages.get(f.page)?.dl;
      if(!dl||f.approximate||!f.xs?.length||f.xs.length!==f.baselines?.length)return false;
      return f.xs.every((x,i)=>{
        const line=placedRow(placedRowIndex(dl),x,f.baselines[i])?.line;
        if(!line)return false;
        const allowed=line.items.some(it=>it[0]==='i')?['i','M','c']:['g','r','c','m'];
        return line.items.every(it=>allowed.includes(it[0]));
      });
    });
    return safe?place:{...place,fragments:[]};
  });
  return {...frame,layout:{...layout,placements}};
}

// An uneditable printed span can still be a precise navigation target.
// Refuse a partial match, a repeated placement or a synthesized glyph.
function sourceTargets(frame,doc,views,lines){
  const groups=owners(frame.source,doc.blocks,frame.sourceSpans);
  const mapped=new Set(lines.map(l=>l.block)),out=[];
  const seen=new Set(),duplicate=new Set();
  for(const p of frame.layout.placements??[]){
    if(seen.has(p.par_id))duplicate.add(p.par_id);
    seen.add(p.par_id);
  }
  for(const place of frame.layout.placements??[]){
    const blocks=groups.get(place.par_id);
    if(!blocks?.length||duplicate.has(place.par_id)||blocks.some(b=>mapped.has(b)))continue;
    for(const f of place.fragments??[]){
      const view=views[f.page-1];
      if(f.approximate||!view||!f.xs||f.xs.length!==f.baselines?.length)continue;
      const k=view.scale*CSS_PER_SP;
      for(let i=0;i<f.xs.length;i++){
        const row=placedRow(placedRowIndex(view.dl),f.xs[i],f.baselines[i])?.line;
        if(!row||!row.items.length||!(row.h+row.d>0))continue;
        out.push({from:blocks[0].from,to:blocks.at(-1).to,x:view.left+row.x*k,
          y:view.top+(row.y-row.h)*k,width:row.w*k,height:(row.h+row.d)*k});
      }
    }
  }
  return out;
}

function opaqueStrip({left,width,start,finish},paint){
  return (ctx,ratio)=>{
    ctx.save();
    try{
      ctx.resetTransform();
      ctx.beginPath();
      // Pixel-aligned clipping replaces the complete previous edge on
      // repeated edits instead of accumulating antialiasing.
      const x=Math.floor(left*ratio),y=Math.floor(start*ratio);
      ctx.rect(x,y,Math.ceil((left+width)*ratio)-x,Math.ceil(finish*ratio)-y);
      ctx.clip();
      ctx.fillStyle='#fff';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
      paint(ctx,ratio);
    }finally{ctx.restore();}
  };
}

function stripPainter(bounds,k,resources,dl,rows){
  return opaqueStrip(bounds,(ctx,ratio)=>{
    const scale=k*ratio;
    const painter=new Painter(ctx,[scale,0,0,scale,0,0],resources.fonts,resources.images);
    for(const {line,dx,dy} of rows)painter.draw(dl,line.items,dx,dy);
  });
}

// Only used when neither native paragraph nor shipout arrived promptly.
// Reuse the draft compositor for ONE plain paragraph at the original TeX
// baseline. It can guide the keyboard, never mouse targeting or pagination.
export function isolatedText(layout,model,compositor){
  const {source,doc,selection,revision,change}=model,base=layout.held;
  if(!base||!change?.paperText||selection.anchor!==selection.head||
     layout.prefix||layout.preview?.revision===revision||doc.blocks.length!==base.doc.blocks.length)return;
  const {block}=inside(doc,selection.head);
  if(block?.type!=='paragraph'||block.wrapper||!block.runs.length||
     block.runs.some(r=>r.type!=='text'||r.marks?.length||r.atomic))return;
  const old=base.doc.blocks[doc.blocks.indexOf(block)];
  if(old?.type!=='paragraph'||old.from!==block.from||old.wrapper||
     old.runs.some(r=>r.type!=='text'||r.marks?.length||r.atomic)||
     base.source.slice(0,old.from)!==source.slice(0,block.from)||
     base.source.slice(old.to)!==source.slice(block.to))return;
  const before=base.lines.filter(l=>l.block===old);
  const first=before[0],page=first?.page,view=base.views[page-1];
  if(!view||view.ready===false||page!==layout.firstPending||
     !before.some(l=>l.stops.some(s=>s.pos===layout.anchor?.pos))&&!layout.typing)return;
  const measure=measureAt(view,first);
  if(!measure||!before.every(row=>{
    const column=row.page===page&&measureAt(view,row);
    return column&&column.x===measure.x&&column.width===measure.width;
  }))return;
  const {x,width}=measure;
  const local=compositor.layout(source,{...doc,blocks:[block]},
    {...measure,indents:new Map([[block,first.x-x]])});
  // Keep repainting an active draft even when backspace restores the
  // original line count. Otherwise the removed line stays on screen.
  if(local.pages!==1||!local.lines.length||
     (local.lines.length===before.length&&!layout.preview?.keyboardOnly)||
     !local.lines.some(l=>l.stops.some(s=>s.pos===selection.head)))return;
  const dy=first.base-local.lines[0].base;
  const lines=local.lines.map(l=>({...l,page,y:l.y+dy,base:l.base+dy,stops:l.stops,
    cells:l.cells.map(c=>({...c,y:c.y+dy}))}));
  if(lines.some(l=>l.x<x-.1||l.x+l.width>x+width+.1))return;
  const bottom=l=>l.y+l.height;
  const bounds=previewBounds(view,view.scale*CSS_PER_SP,x-view.left,width,
    Math.min(first.y,lines[0].y)-view.top,Math.max(bottom(before.at(-1)),bottom(lines.at(-1)))-view.top);
  if(!bounds)return;
  const draw=opaqueStrip(bounds,(ctx,ratio)=>{
    ctx.setTransform(ratio,0,0,ratio,-ratio*view.left,-ratio*view.top);
    ctx.fillStyle='#202222';
    for(const line of lines)for(const cell of line.cells)
      ink(ctx,cell,cell.x,line.base+(cell.shift||0));
  });
  return {page,revision,lines,draw,bounds,keyboardOnly:true};
}

// Reuse the last verified origin for an isolated paragraph, even when a
// change of height invalidates pagination. Never use approximate fragment
// positions for hit testing. All coordinates below come from the new box.
function placeBox(frame,doc,full,resources){
  const {event,layout,revision,source}=frame;
  const v=event.versions,prior=layout.versions,dl=event.dl;
  const interrupted=samePreviewOrigin(frame);
  if(event.context_stale!==false||!interrupted&&(event.pagination_stale!==true||
    v.context_revision!==prior.context_revision||v.engine_generation!==prior.engine_generation||
    v.layout_version!==prior.layout_version||v.source_revision<=prior.source_revision)||
    dl?.kind!=='paragraph'||dl.other?.length||!dl.lines?.every(l=>editableRow(l.items)))return;
  const placements=layout.placements.filter(p=>p.par_id===event.par_id);
  if(placements.length!==1||placements[0].fragments?.length!==1)return;
  const f=placements[0].fragments[0],view=full.views[f.page-1];
  if(!view||f.approximate||!f.xs?.length||!f.baselines?.length)return;
  const first=placedRow(placedRowIndex(view.dl),f.xs[0],f.baselines[0]);
  if(!first||first.line.w!==dl.width)return;
  const rows=paragraphBox(frame,doc);
  if(!rows.length)return;
  const i=doc.blocks.indexOf(rows[0].block),previous=full.doc.blocks[i];
  const before=full.lines.filter(l=>l.block===previous);
  if(before.length!==f.xs.length||before.some(l=>l.page!==f.page))return;
  const k=view.scale*CSS_PER_SP;
  if(Math.abs(before[0].base-view.top-k*f.baselines[0])>.01)return;
  // Only this paragraph will be addressable. Compare the untouched
  // source directly instead of rebuilding every other row in the document.
  const current=rows[0].block;
  if(previous?.type!=='paragraph'||previous.from!==current.from||
      full.source.slice(0,previous.from)!==source.slice(0,current.from)||
      full.source.slice(previous.to)!==source.slice(current.to))return;
  const dx=f.xs[0]-dl.lines[0].x,dy=f.baselines[0]-dl.lines[0].y;
  const projection={left:view.left+dx*k,top:view.top+dy*k,scale:view.scale};
  const lines=rows.map(r=>projectRow({...r,page:f.page},projection));
  trailingStops(lines,full.views,full.fontSize);
  const top=Math.min(before[0].y,lines[0].y),bottom=before.at(-1).y+before.at(-1).height;
  if(full.lines.some(l=>l.block!==previous&&l.page===f.page&&
      l.y<bottom&&l.y+l.height>top+.1&&l.x<view.left+(f.xs[0]+dl.width)*k&&
      l.x+l.width>view.left+f.xs[0]*k))return;
  const last=lines.at(-1),end=last.y+last.height;
  // Only the paragraph is current. Never translate other PDF content,
  // or use approximate fragment positions for selection.
  if(!before.length||f.xs.some(x=>x!==f.xs[0])||
      !f.baselines.every((y,i)=>{
        const old=placedRow(placedRowIndex(view.dl),f.xs[i],y)?.line;
        return old?.w===dl.width&&editableRow(old.items);
      }))return;
  const left=f.xs[0]*k,width=dl.width*k;
  const bounds=previewBounds(view,k,left,width,top-view.top,Math.max(end,bottom)-view.top);
  if(!bounds)return;
  const draw=stripPainter(bounds,k,resources,dl,dl.lines.map(line=>({line,dx,dy})));
  // The new glyph stops are usable inside this strip only. An interrupted
  // context can supply ink, but must not supply an editing surface.
  const editable=!interrupted;
  return {preview:{page:f.page,revision,lines,draw,editable,bounds}};
}

export function createNativeLayout(project,windowRange=pages=>({start:0,end:Math.min(1,pages-1)})){
  let store,full,recent,session,pending,closed=false,prepared=new WeakSet();
  // PDF fallback is document-wide. A registered, exact page may still
  // support the native paragraph protocol. Prepare only resident pages.
  const preparing=new WeakMap();
  function prepare(dl,resources){
    if(prepared.has(dl))return Promise.resolve();
    if(preparing.has(dl))return preparing.get(dl);
    const valid=()=>!closed&&store===resources;
    const work=resources.prepare(dl,valid).then(()=>{
      if(valid())prepared.add(dl);
    }).finally(()=>preparing.delete(dl));
    preparing.set(dl,work);
    return work;
  }
  function resourcesFor(frame){
    // Inserting an asset can restage the project in another host session.
    // Dispose the previous textures only once its last visible page retires.
    if(session!==frame.sessionId){
      if(store!==full?.store)store?.close();
      store=null;session=frame.sessionId;prepared=new WeakSet();
    }
    return store??=displayResources({
      getRaster:file=>project.assets.get(stagedRasterPath(file)),
      getFont:frame.getFont,getTypeOneFont:frame.getTypeOneFont
    });
  }
  const prefetched=new WeakSet(),queues=new WeakMap();
  function prefetch(dl,resources,wholePage=false){
    if(prefetched.has(dl))return;
    prefetched.add(dl);
    if(!queues.has(resources))
      queues.set(resources,fontPrefetch(face=>prepare({fonts:[face],lines:[]},resources)));
    queues.get(resources)(dl,wholePage);
  }
  function prime(frame){
    if(closed||full?.session===frame.sessionId)return;
    const resources=resourcesFor(frame);
    const {start,end}=windowRange(frame.pages.size);
    for(let i=start;i<=end;i++){
      const page=frame.pages.get(i+1);
      if(page?.exact===true)prefetch(page.dl,resources,i<2);
    }
  }
  function inkView(dl,index,resources,rows,replacementDl){
    const position=dimensions(dl,index);
    return {...position,dl,draw(ctx,ratio){
      const k=CSS_PER_SP*position.scale*ratio;
      const painter=new Painter(ctx,[k,0,0,k,0,0],resources.fonts,resources.images);
      painter.draw(dl,dl.other??[]);
      for(const [i,line] of dl.lines.entries()){
        const replacement=rows?.get(i);
        if(replacement)painter.draw(replacementDl,replacement.line.items,replacement.dx,replacement.dy);
        else painter.draw(dl,line.items);
      }
    }};
  }
  async function prefix(frame,model){
    if(!full||full.session!==frame.sessionId||!frame.isCurrent())return;
    const resources=full.store;
    const views=await Promise.all([...frame.pages.values()].map(async(page,index)=>{
      if(page.exact!==true)return null;
      try{
        await prepare(page.dl,resources);
        return inkView(page.dl,index,resources);
      }catch{
        // An unsupported drawing or a missing font needs the registered PDF.
        return null;
      }
    }));
    if(!frame.isCurrent()||model.revision!==frame.revision||model.source!==frame.source)return;
    if(!views.some(Boolean))return;
    const rows=nativeRows({...frame,prefix:true,doc:model.doc})
      .filter(row=>views[row.page-1]&&row.block.type==='paragraph');
    const lines=textRows(rows).map(row=>projectRow(row,views[row.page-1]));
    return {views,lines};
  }
  async function accept(frame,m,fontSize){
    const {event,pages,source,revision,layout,isCurrent}=frame;
    const warm=event.event==='ParagraphUpdate';
    const current=()=>!closed&&isCurrent()&&source===m.source&&revision===m.revision;
    if(!current())return;
    const doc=m.doc;
    if(warm&&(!full||full.version!==layout.versions.layout_version||full.session!==frame.sessionId))return;
    const changes=warm?warmRows(event,layout,pages,editableRow):null;
    const overPdf=warm&&full.pdfBacked;
    const origin=overPdf&&!changes&&(event.pagination_stale===true||frame.previewBase)&&layout.placements
      ?.find(p=>p.par_id===event.par_id)?.fragments?.[0]?.page;
    if(overPdf&&!canPatchPdf(full,pages,changes||(origin&&new Set([origin]))))return;
    pending?.abort();
    const resources=resourcesFor(frame);
    let usePdf=!warm&&(layout.pdf_fallback_registered||layout.pdf_fallback||!pages.size||
      pages.size!==layout.pages_total||[...pages.values()].some(p=>p.exact===false));
    let patch;
    if(overPdf&&changes?.size===1){
      const [[page,rows]]=changes;
      const view=full.views[page-1],k=view.scale*CSS_PER_SP;
      const strip=liveStrip(view.dl,rows,k);
      if(strip)patch={page,revision,bounds:strip,draw:stripPainter(strip,k,resources,event.dl,[...rows.values()])};
    }
    if(!usePdf){
      const lists=warm?[event.dl]:[...pages.values()].map(page=>page.dl);
      if(overPdf&&changes&&!patch)for(const number of changes.keys())lists.push(pages.get(number).dl);
      for(const dl of lists){
        if(prepared.has(dl))continue;
        try{await prepare(dl,resources);}
        catch{
          if(warm||!current())return;
          usePdf=true;
          break;
        }
        if(!current())return;
      }
    }
    if(warm&&!changes)return placeBox(frame,doc,full,resources);
    let pdf;
    if(usePdf){
      const controller=pending=new AbortController();
      const wanted=()=>!controller.signal.aborted&&current();
      try{pdf=await pdfViews(frame,dimensions,wanted,controller.signal,windowRange);}
      catch(error){if(wanted())throw error;}
      finally{if(pending===controller)pending=null;}
      if(!pdf||!wanted()){pdf?.close();return;}
    }
    let installed=false;
    try{
      const views=pdf?.views??Array.from({length:pages.size},(_,index)=>{
        const dl=pages.get(index+1).dl,rows=changes&&changes.get(index+1);
        if((!rows||patch)&&full?.store===resources&&(!full.pdfBacked||overPdf)&&full.views[index]?.dl===dl)return full.views[index];
        return inkView(dl,index,resources,rows,event.dl);
      });
      if(overPdf)for(const view of views)view.cache=full.views[0].cache;
      if(pdf?.mapped)for(const [i,view] of views.entries()){
        if(pages.get(i+1).exact!==true)continue;
        view.prefetch=()=>prefetch(view.dl,resources,i<2);
      }
      const geometry=pdf?(pdf.mapped?pdfGeometry(frame):null):frame;
      let lines=geometry?nativeRows({...geometry,doc,intermediate:frame.intermediate,
        warmFromIntermediate:warm&&full.phase==='intermediate',replacements:changes}).map(row=>projectRow(row,views[row.page-1])):[];
      if(!pdf){
        for(const line of lines)emptyStop(line,views[line.page-1],source,doc);
        trailingStops(lines,views,fontSize);
      }
      if(warm){
        if(!lines.length)return;
        const rest=unchanged(full,source,doc,new Set(lines.map(l=>l.part)));
        if(!rest)return;
        lines=rest.concat(lines).sort((a,b)=>a.from-b.from);
      }
      if(!current()||frame.intermediate&&!lines.length)return;
      recent=assemble(source,doc,lines,views,warm?'paragraph':frame.intermediate?'intermediate':'converged',revision,fontSize);
      recent.patch=patch;
      recent.pdfBacked=!!pdf||overPdf;
      recent.registered=!!pdf?.mapped;
      recent.targets=geometry?sourceTargets(overPdf?pdfGeometry(geometry):geometry,doc,views,lines):[];
      recent.version=layout.versions.layout_version;
      recent.session=frame.sessionId;
      if(!warm){
        if(full&&full.store!==resources)full.store.close();
        full?.pdf?.retire();
        recent.pdf=pdf;
        recent.store=resources;
        full=recent;
      }
      installed=true;
      return recent;
    }finally{if(!installed)pdf?.close();}
  }
  return {accept,prime,prefix,get recent(){return recent;},close(){
    closed=true;pending?.abort();full?.pdf?.close();store?.close();if(full?.store!==store)full?.store.close();
  }};
}


// Until new TeX ink arrives, splice a small input echo into one existing
// line. Never run a local line breaker over the rest of a native page.
// Unmapped or structural edits keep their separate draft representation.
export function echo(base,m,compose){
  if(!base||!base.lines.length)return;
  const {source,doc,revision}=m,old=base.source;
  if(source===old)return;
  const edits=m.change?.before===old?m.change.edits:null;
  let start=edits?.[0].from??0,n=edits?old.length-edits.at(-1).to:0;
  if(!edits){
    const limit=Math.min(old.length,source.length);
    while(start<limit&&old[start]===source[start])start++;
    while(n<limit-start&&old[old.length-1-n]===source[source.length-1-n])n++;
  }
  let end=old.length-n,after=source.length-n;
  const delta=after-end;
  // A changed argument replaces the formula box at its own established
  // baseline. The source edit itself is still restricted to the argument.
  const formula=base.objects.find(c=>c.atom.type==='math'&&c.from<start&&end<c.to);
  if(formula){start=formula.from;end=formula.to;after=end+delta;}
  const row=base.lines.findLast(l=>l.from<=start&&l.to>=end&&l.part.runs);
  if(!row||row.part.runs.some(r=>r.marks?.some(mark=>mark.startsWith('resize:')||mark.startsWith('width:'))))return;
  const left=row.stops.find(s=>s.pos===start)?.x,right=row.stops.find(s=>s.pos===end)?.x;
  if(left==null||right==null||right<left)return;
  const index=fields(base.doc).indexOf(row.part),part=fields(doc)[index];
  if(!part?.runs||part.type!==row.part.type||part.from!==row.part.from||part.to!==row.part.to+delta)return;
  const lines=unchanged(base,source,doc,new Set([part]));
  if(!lines)return;
  const owner=doc.blocks[base.doc.blocks.indexOf(row.block)];
  if(!owner||owner.type!==row.block.type)return;
  const view=base.views[row.page-1];
  const measure=row.block.type==='paragraph'?measureAt(view,row):undefined;
  const local=compose(owner,measure??{scale:view.scale});
  const candidates=local.lines.filter(l=>l.part===part);
  const block=candidates[0]?.block;
  if(!block)return;
  const add=candidates.flatMap(l=>l.cells).filter(c=>c.from>=start&&c.to<=after);
  if((after!==start&&(add[0]?.from!==start||add.at(-1)?.to!==after))||add.some(c=>c.atom&&c.atom.type!=='math'||c.hard))return;
  const insert=[];
  let x=left;
  for(const c of add){
    insert.push({...c,x,y:row.base-c.ascent,local:true});
    x+=c.width;
  }
  const shift=x-right;
  const rightEdge=measure?measure.x+measure.width:W;
  if(row.x+row.width+shift>rightEdge+.1||base.lines.some(l=>l!==row&&l.y===row.y&&l.x>row.x&&l.x<row.x+row.width+shift))return;
  for(const l of base.lines){
    if(l.part!==row.part)continue;
    const cells=[];
    const copy=(c,d,dx)=>{
      const from=c.from+d,to=c.to+d;
      const atom=c.atom&&part.runs.find(r=>r.from===from&&r.to===to&&r.type===c.atom.type);
      if(c.atom&&!atom)return false;
      cells.push({...c,from,to,atom,x:c.x+dx});
      return true;
    };
    const move=l!==row&&l.from>=end?delta:0;
    if(l===row){
      for(const c of l.cells)if(c.to<=start&&!copy(c,0,0))return;
      cells.push(...insert);
      for(const c of l.cells)if(c.from>=end&&!copy(c,delta,shift))return;
    }else for(const c of l.cells)if(!copy(c,move,0))return;
    const stops=[];
    for(const c of cells){
      if(stops.at(-1)?.pos===c.from)stops.at(-1).x=c.x;
      else stops.push({pos:c.from,x:c.x});
      stops.push({pos:c.to,x:c.x+c.width});
    }
    if(!stops.length)stops.push({pos:start,x:left});
    lines.push({...l,block,part,cells,stops,hasObject:cells.some(c=>c.atom),from:stops[0].pos,to:stops.at(-1).pos,
      width:l.width+(l===row?shift:0)});
  }
  const result=assemble(source,doc,lines.sort((a,b)=>a.from-b.from),base.views,'draft',revision,local.fontSize);
  result.echo={left,right,shift,row,insert};
  result.parent=base;
  return result;
}
// A resize is projected from the clean raster, never from a previous
// scaled preview. Keep a single object hit target during reconciliation.
export function imageVeil(base,m,plan){
  const {source,doc,revision}=m;
  const original=base?.doc.blocks.find(b=>b.type==='image'&&b.from===plan.from);
  if(!original)return;
  const block=doc.blocks[base.doc.blocks.indexOf(original)];
  if(block?.type!=='image'||block.path!==original.path||block.from!==original.from||
      source.slice(0,block.from)!==base.source.slice(0,original.from)||
      source.slice(block.to)!==base.source.slice(original.to))return;
  const first=base.lines.find(l=>l.block===original&&l.cells.some(c=>c.atom===original));
  if(!first)return;
  const {page}=first,view=base.views?.[page-1];
  if(!view||view.ready===false)return;
  const old=first.cells.find(c=>c.atom===original);
  const {x,y,width,height}=plan;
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
  lines.push(line);
  const result=assemble(source,doc,lines,base.views,'draft',revision,base.fontSize);
  result.frames=[];
  result.veil={kind:'image',base,first,mask,dirtyPages:new Set([page]),
    boxes:new Map([[block,{...old,page}]]),from:block.from,to:block.to};
  return result;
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
  if(!first||block.rows.some(row=>row.some(c=>c.runs.some(r=>r.type==='raw'))))return;
  const {page,grid}=first,view=base.views[page-1];
  if(!view?.dl||view.ready===false)return;
  const width=Math.max(grid.width,block.centered?
    2*Math.min(grid.x+grid.width/2-view.left,view.left+view.width-grid.x-grid.width/2)-64:
    view.left+view.width-grid.x-32);
  const x=block.centered?grid.x+(grid.width-width)/2:grid.x;
  const local=compositor.layout(source,{...doc,blocks:[block]},{x,width,scale:view.scale,gridOnly:true});
  if(local.pages!==1||!local.rules.length)return;
  const dy=grid.y-local.rules[0].y;
  const rules=local.rules.map(r=>({...r,y:r.y+dy}));
  const bottom=rules.at(-1).y+rules.at(-1).height;
  if(bottom>view.top+view.height)return;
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
  for(const row of local.lines)lines.push({...row,page,local:true,y:row.y+dy,base:row.base+dy,
    stops:row.stops,cells:row.cells.map(c=>({...c,y:c.y+dy,local:true}))});
  if(!lines.some(l=>l.local&&l.part===part&&l.stops.some(s=>s.pos===selection.head)))return;
  const result=assemble(source,doc,lines,base.views,'draft',revision,local.fontSize);
  result.frames=[];
  result.rules=rules;
  result.areas=local.areas.map(a=>({...a,y:a.y+dy}));
  const edges=rules[0].edges;
  result.veil={kind:'table',base,first,mask,dirtyPages:new Set([page]),boxes:new Map(),
    from:block.from,to:block.to,cover:{x:edges[0],y:grid.y,width:edges.at(-1)-edges[0],height:bottom-grid.y}};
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
  // Copy a reference or other opaque inline from the clean native bitmap.
  // Pair by ordinal and exact spelling, never search for repeated labels.
  const boxes=new Map(),raw=previousPart.runs.filter(r=>r.type==='raw');
  let ordinal=0;
  for(const segment of field?[part]:parts)for(const run of segment.runs){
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
  if(ordinal!==raw.length)return;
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
  let page=first.page,baseline=first.base,previous;
  const leading=profile.leading*view.scale;
  for(const [i,row] of local.lines.entries()){
    const slot=before[i];
    if(slot&&slot.page!==page){
      page=slot.page;baseline=slot.base;
    }else if(previous){
      baseline+=Math.max(leading,previous.height-previous.ascent+row.ascent);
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

// For a split, promotion to display math or list insertion, retain the
// surrounding native ink. The temporary band and all hit targets move by
// the same amount. Only horizontal, single-page bands with room are safe.
export function blockDraft(base,m,compositor){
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
  const oldLast=before.at(-1),newLast=local.lines.at(-1);
  const sameProse=from.every(b=>b.type==='paragraph')&&to.every(b=>b.type==='paragraph');
  const origin=append?oldLast.base+profile.leading*view.scale:before[0].base;
  const dy=sameProse?origin-local.lines[0].base:top-local.lines[0].y;
  const end=Math.max(...local.lines.map(l=>l.y+l.height+dy));
  // The draft rows include line leading. Compare baselines to avoid
  // moving every following object by that extra padding on a split.
  const lower=rest.filter(l=>l.page===page&&l.y>=bottom);
  let shift=Math.ceil(end-bottom);
  if(sameProse){
    const intervals=before.slice(1).map((l,i)=>l.base-before[i].base);
    const even=intervals.length&&intervals.every(n=>Math.abs(n-intervals[0])<.05);
    const delta=even&&!append?(local.lines.length-before.length)*intervals[0]:newLast.base+dy-oldLast.base;
    // A tall following box uses TeX's line skip. Its top tracks the
    // actual depth of the final text row, unlike a normal baseline.
    const depth=Math.max(0,...newLast.cells.map(c=>c.inkDepth??c.height-c.ascent));
    shift=Math.round(delta+(lower[0]?.block.type==='image'?depth-(bottom-oldLast.base):0));
  }else if(Math.abs(shift)<4)shift=0;
  if(rest.some(l=>l.page===page&&l.y<bottom-.1&&l.y+l.height>top+.1))return;
  if(lower.length&&shift>0&&!sameProse){
    const gap=Math.min(...lower.map(l=>l.y))-bottom;
    shift=Math.max(0,shift-Math.max(0,Math.floor(gap-3)));
  }
  const nativeEnd=Math.max(...view.dl.lines.map(l=>view.top+(l.y+l.d)*scale));
  const last=Math.max(end,nativeEnd+shift,...lower.map(l=>l.y+l.height+shift));
  if(last>view.top+view.height-24)return;
  for(const line of lower){
    line.y+=shift;line.base+=shift;
    line.cells=line.cells.map(c=>({...c,y:c.y+shift}));
  }
  for(const line of local.lines){
    rest.push({...line,page,y:line.y+dy,base:line.base+dy,local:true,stops:line.stops,
      cells:line.cells.map(c=>({...c,y:c.y+dy,local:true}))});
  }
  const result=assemble(source,doc,rest.sort((a,b)=>a.from-b.from),base.views,'draft',revision,local.fontSize);
  result.band={page,top,bottom,end,shift};
  result.left=x;result.width=width;
  result.parent=base;
  result.rules=local.rules.map(r=>({...r,y:r.y+dy}));
  return result;
}

// Reserve space for a live inline field without changing the authored math
// or drawing a second copy of its TeX glyphs beneath it.
export function reserveField(layout,atom,measurement){
  if(!layout.views||layout.band||atom.display)return layout;
  const row=layout.lines.find(l=>l.hasObject!==false&&l.cells.some(c=>c.atom===atom));
  if(!row||row.block.type==='table'||row.cells.find(c=>c.atom===atom)?.local)return layout;
  const c=row.cells.find(c=>c.atom===atom);
  const shift=Math.max(0,measurement.width-c.width);
  if(shift<.5)return layout;
  const left=c.x,right=left+c.width;
  const cells=row.cells.map(cell=>cell===c?{...c,width:measurement.width}:
    cell.x>=right?{...cell,x:cell.x+shift}:cell);
  const stops=row.stops.map(s=>s.pos>=c.to?{...s,x:s.x+shift}:s);
  const line={...row,cells,stops,width:row.width+shift};
  const lines=layout.lines.map(l=>l===row?line:l);
  const objects=layout.objects.map(o=>cells.find(c=>c.atom===o.atom)??o);
  return {...layout,lines,objects,host:layout,field:{left,right,shift,row}};
}
