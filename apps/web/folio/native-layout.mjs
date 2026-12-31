import {displayLifetime} from './native-residency.mjs';
import {measureAt,assemble,unchanged} from './native-geometry.mjs';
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

// Replay the registered bitmap through the same matrix as the clipped
// form, instead of painting the opaque rule used by the rtex display list.
function drawClip(ctx,resources,clip,k){
  const image=resources.images.get(clip.file)?.image;
  if(!image)return false;
  const [x,y,w,h]=clip.box,[l,b,r,t]=clip.trim;
  const sx=image.width/(w*CSS_PER_SP+l+r),sy=image.height/(h*CSS_PER_SP+t+b);
  ctx.save();
  try{
    ctx.setTransform(k,0,0,k,0,0);
    ctx.transform(...clip.transform);
    ctx.drawImage(image,l*sx,t*sy,w*CSS_PER_SP*sx,h*CSS_PER_SP*sy,x,y,w,h);
  }finally{ctx.restore();}
  return true;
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

function dimensions(dl,index){
  const width=CSS_PER_SP*dl.page_width,height=CSS_PER_SP*dl.page_height;
  const scale=Math.min(W/width,H/height);
  if(!(scale>0&&Number.isFinite(scale)))throw Error('Invalid TeX page size');
  return {scale,width:width*scale,height:height*scale,left:(W-width*scale)/2,top:PITCH*index};
}

// A matching MediaBox does not validate a local PDF transform. Keep the
// placement in the duplicate check, but withhold every fragment if a row
// uses an opaque operator. The image mapper validates its own matrix stack.
function pdfGeometry(frame,doc){
  const {layout,pages}=frame;
  const groups=owners(frame.source,doc.blocks,frame.sourceSpans);
  const placements=(layout.placements??[]).map(place=>{
    const blocks=groups.get(place.par_id);
    const vector=blocks?.length===1&&blocks[0].tikzSource;
    const safe=place.fragments?.every(f=>{
      const dl=pages.get(f.page)?.dl;
      if(!dl||f.approximate||!f.xs?.length||f.xs.length!==f.baselines?.length)return false;
      return f.xs.every((x,i)=>{
        const line=placedRow(placedRowIndex(dl),x,f.baselines[i])?.line;
        if(!line)return false;
        if(vector&&line.items.some(it=>it[0]==='l')&&
          line.items.every(it=>['l','M','g','c','r','m'].includes(it[0])))return true;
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
    if(store)return store;
    store=displayResources({
      getRaster:file=>project.assets.get(stagedRasterPath(file)),
      getFont:frame.getFont,getTypeOneFont:frame.getTypeOneFont
    });
    store.cache=displayLifetime(store.close);
    return store;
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
    return {...position,dl,cache:resources.cache,draw(ctx,ratio){
      const k=CSS_PER_SP*position.scale*ratio;
      const painter=new Painter(ctx,[k,0,0,k,0,0],resources.fonts,resources.images);
      painter.draw(dl,dl.other??[]);
      for(const [i,line] of dl.lines.entries()){
        const replacement=rows?.get(i);
        if(replacement)painter.draw(replacementDl,replacement.line.items,replacement.dx,replacement.dy);
        else{
          const clip=this.clips?.get(i);
          if(!clip||!drawClip(ctx,resources,clip,k))painter.draw(dl,line.items);
        }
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
  async function accept(frame,m,fontSize,progress){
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
      let done=0;
      for(const dl of lists){
        try{if(!prepared.has(dl))await prepare(dl,resources);}
        catch{
          if(warm||!current())return;
          usePdf=true;
          break;
        }
        if(!current())return;
        progress?.(++done,lists.length);
      }
    }
    if(warm&&!changes)return placeBox(frame,doc,full,resources);
    let pdf;
    if(usePdf){
      const controller=pending=new AbortController();
      const wanted=()=>!controller.signal.aborted&&current();
      try{pdf=await pdfViews(frame,dimensions,wanted,controller.signal,windowRange,progress);}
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
      const geometry=pdf?(pdf.mapped?pdfGeometry(frame,doc):null):frame;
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
      if(!pdf&&!overPdf){
        const clipped=new Map();
        for(const row of lines)if(row.clipRaster){
          const index=row.page-1;
          if(!clipped.has(index))clipped.set(index,new Map());
          clipped.get(index).set(row.clipRaster.index,row.clipRaster);
        }
        for(const [i,view] of views.entries()){
          if(view.clips||clipped.has(i))views[i]={...view,clips:clipped.get(i)};
        }
      }
      if(!current()||frame.intermediate&&!lines.length)return;
      recent=assemble(source,doc,lines,views,warm?'paragraph':frame.intermediate?'intermediate':'converged',revision,fontSize);
      recent.patch=patch;
      recent.pdfBacked=!!pdf||overPdf;
      recent.registered=!!pdf?.mapped;
      recent.targets=geometry?sourceTargets(overPdf?pdfGeometry(geometry,doc):geometry,doc,views,lines):[];
      recent.version=layout.versions.layout_version;
      recent.session=frame.sessionId;
      if(!warm){
        if(full&&full.store!==resources)full.store.cache.retire();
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

// Reserve space for a live inline field without changing the authored math
// or drawing a second copy of its TeX glyphs beneath it.
export function reserveField(layout,atom,measurement){
  if(!layout.views||layout.veil?.kind==='structure'||atom.display)return layout;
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
