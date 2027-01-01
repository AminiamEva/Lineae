import {displayResources} from '../src/typesetting/rtex/display-resources.mjs';
import {Painter} from '../src/typesetting/rtex/upstream/webview/render.ts';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {stagedRasterPath} from '../src/typesetting/rtex/raster-assets.mjs';
import {imagePath} from './files.mjs';
import {warmRows} from '../src/typesetting/rtex/warm-rows.mjs';
import {placedRow,placedRowIndex} from '../src/typesetting/rtex/placed-rows.mjs';
import {owners,nativeRows,paragraphBox} from './native-rows.mjs';
import {pdfViews} from './native-pdf.mjs';
import {fields} from './model.mjs';
import {W,H,PITCH,paragraphInset,paragraphMetrics} from './layout.mjs';

import {editableRow} from './eligible-row.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';

function projectRow(row,view){
  const {scale,left,top}=view;
  const x=n=>left+scale*n,y=n=>top+scale*n;
  return {...row,x:x(row.x),y:y(row.y),base:y(row.base),
    boxRight:row.boxRight!=null?x(row.boxRight):undefined,
    ...(row.markerLeft!=null?{markerLeft:x(row.markerLeft)}:{}),
    width:row.width*scale,height:row.height*scale,ascent:row.ascent*scale,
    stops:row.stops.map(s=>({...s,x:x(s.x)})),
    cells:row.cells.map(c=>({...c,x:x(c.x),y:y(c.y),height:scale*c.height,
      ...(c.atom?.type==='image'&&c.measure?{measure:c.measure*scale}:{}),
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
      cells.push({from:run.from,to:run.to,text:' ',glue:!!run.glue,x,y:line.y,width,height:line.height,ascent:line.ascent,estimated:true});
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
    l.w>0&&l.w*k<=view.width&&l.x*k+view.left<=row.x+.01&&
    (l.x+l.w)*k+view.left>=row.x-.01);
  if(line)return {x:view.left+line.x*k,width:line.w*k,scale:view.scale};
}

// The space below a verified final paragraph belongs to the body only up
// to its bottom margin. Never insert through a float, footnote or a footer.
export function trailingLines(m,layout,{x,y}){
  const last=m.doc.blocks.at(-1),line=layout.lines.at(-1);
  if(!line||last?.type!=='paragraph'||last.wrapper||last.paragraphAttrs||m.doc.inherited||
    line.block!==last||line.part!==last||line.to!==last.bodyTo||layout.inputOnly||layout.waiting||
    m.source.slice(last.to,m.doc.to).trim()||y<=line.y+line.height+2)return 0;
  const profile=paragraphMetrics(m.source,m.doc),p=profile.page;
  if(p.twocolumn)return 0;
  let left=layout.left,width=layout.width,bottom=(layout.pages-1)*PITCH+layout.bottom;
  let step=line.height+profile.parskipPx;
  if(layout.views){
    const view=layout.views.at(-1);
    if(!view?.dl||layout.phase!=='converged'||layout.revision!==m.revision||
      line.page!==layout.views.length||!p.authoritative||p.twoside)return 0;
    // The output medium may be A4 even with the class's letter text
    // area. Use actual scaled points and check both edges of the body.
    const measure=measureAt(view,line),k=view.scale*CSS_PER_SP*65536;
    if(!measure||Math.abs(measure.width-p.textWidth*k)>.1||
      Math.abs(measure.x-view.left-p.leftMargin*k)>.1)return 0;
    left=measure.x;width=measure.width;
    bottom=view.top+(p.topMargin+p.textHeight)*k;
    if(bottom>view.top+view.height)return 0;
    step=(profile.leading+profile.parskipPx)*view.scale;
    for(const row of view.dl.lines){
      const base=view.top+row.y*view.scale*CSS_PER_SP;
      if(base>line.base+1&&base<=bottom&&row.items.length)return 0;
    }
  }
  if(!(step>0&&x>=left&&x<=left+width&&y<=bottom&&line.base>=bottom-H))return 0;
  return Math.max(0,Math.min(Math.round((y-line.base)/step),Math.floor((bottom-line.base)/step)));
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
    }else frame.bottom=Math.max(frame.bottom,line.y+line.height);
    if(line.block.type==='table')areas.push({...line});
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
      const atom=c.atom&&((part.runs??part.pictures)?.find(r=>r.from===from&&r.to===to)??part);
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

export function dimensions(dl,index){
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
function sourceTargets(frame,doc,views,lines,printed){
  const groups=owners(frame.source,doc.blocks,frame.sourceSpans);
  const mapped=new Set(lines.map(l=>l.block)),out=[];
  const seen=new Set(),duplicate=new Set();
  for(const p of frame.layout.placements??[]){
    if(seen.has(p.par_id))duplicate.add(p.par_id);
    seen.add(p.par_id);
  }
  for(const [index,place] of (frame.layout.placements??[]).entries()){
    const blocks=groups.get(place.par_id);
    if(!blocks?.length||duplicate.has(place.par_id)||blocks.some(b=>mapped.has(b)&&!b.prose))continue;
    // PDF literals inside a picture obscure all inner offsets. Only the
    // outer TeX box, owned by one complete environment, is selectable.
    // pdfGeometry retains placement order. A page-size mismatch rejects
    // all targets before this function. Never give a literal a text caret.
    const outer=printed.layout.placements[index];
    const drawing=/^env:(?:tikzpicture|circuitikz)$/.test(place.kind)&&
      outer.fragments?.length===1&&outer.fragments[0].xs?.length===1&&
      blocks.every(b=>b.type==='raw')&&
      blocks.slice(0,-1).every(b=>/^\\ctikzset\{[^{}]*\}$/.test(frame.source.slice(b.from,b.to)))&&
      frame.source.startsWith('\\begin{'+place.kind.slice(4)+'}',blocks.at(-1).from)&&
      frame.source.endsWith('\\end{'+place.kind.slice(4)+'}',blocks.at(-1).to);
    for(const f of (drawing?outer:place).fragments??[]){
      const view=views[f.page-1];
      if(f.approximate||!view||!f.xs||f.xs.length!==f.baselines?.length)continue;
      const k=view.scale*CSS_PER_SP;
      for(let i=0;i<f.xs.length;i++){
        const row=placedRow(placedRowIndex(view.dl),f.xs[i],f.baselines[i])?.line;
        if(!row||!row.items.length||!(row.h+row.d>0))continue;
        out.push({from:blocks[0].from,to:blocks.at(-1).to,...(drawing&&{drawing}),x:view.left+row.x*k,
          y:view.top+(row.y-row.h)*k,width:row.w*k,height:(row.h+row.d)*k});
      }
    }
  }
  return out;
}

// Only retain source actions above the replaced ink and wholly within
// the unchanged source prefix. Floats need both checks.
function retainTargets(view,base,top,from){
  if(!base.targets?.length)return;
  if(base.source.slice(0,from)!==view.source.slice(0,from))return;
  view.targets=base.targets.filter(t=>t.to<=from&&t.y+t.height<=top);
}

// Reuse the last verified origin for an isolated paragraph, even when a
// change of height invalidates pagination. Never use approximate fragment
// positions for hit testing. All coordinates below come from the new box.
function placeBox(frame,doc,full,resources){
  const {event,layout,revision,source}=frame;
  const v=event.versions,prior=layout.versions,dl=event.dl;
  if(event.context_stale!==false||event.pagination_stale!==true||
    v.context_revision!==prior.context_revision||v.engine_generation!==prior.engine_generation||
    v.layout_version!==prior.layout_version||v.source_revision<=prior.source_revision||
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
  const rest=unchanged(full,source,doc,new Set([rows[0].part]));
  if(!rest)return;
  const dx=f.xs[0]-dl.lines[0].x,dy=f.baselines[0]-dl.lines[0].y;
  const projection={left:view.left+dx*k,top:view.top+dy*k,scale:view.scale};
  const lines=rows.map(r=>projectRow({...r,page:f.page},projection));
  trailingStops(lines,full.views,full.fontSize);
  const top=Math.min(before[0].y,lines[0].y),bottom=before.at(-1).y+before.at(-1).height;
  const after=rest.filter(l=>l.page===f.page&&l.y>=bottom);
  if(rest.some(l=>l.page===f.page&&l.y<bottom&&l.y+l.height>top+.1))return;
  const last=lines.at(-1),end=last.y+last.height;
  const shift=after[0]?.block.type==='image'?end-bottom:last.base-before.at(-1).base;
  const pageBottom=Math.max(...view.dl.lines.map(l=>view.top+k*(l.y+l.d)));
  if(Math.max(end,pageBottom+shift)>view.top+view.height-24||
      after.length&&after[0].y+shift<end-.01)return;
  for(const l of after){
    l.y+=shift;l.base+=shift;
    l.cells=l.cells.map(c=>({...c,y:c.y+shift}));
  }
  const result=assemble(source,doc,rest.concat(lines).sort((a,b)=>a.from-b.from),full.views,
    'paragraph',revision,full.fontSize);
  result.anchor=full;
  retainTargets(result,full,top,previous.from);
  result.band={page:f.page,top,bottom,shift,draw(ctx,sx,sy=sx){
    const painter=new Painter(ctx,[k*sx,0,0,k*sy,0,0],resources.fonts,resources.images);
    for(const l of dl.lines)painter.draw(dl,l.items,dx,dy);
  }};
  return result;
}

export function createNativeLayout(project,surface){
  let pdfCache,store,full,recent,session,pending,closed=false,prepared=new WeakSet();
  async function accept(frame,m,fontSize){
    const {event,pages,source,revision,layout,isCurrent}=frame;
    const warm=event.event==='ParagraphUpdate';
    const current=()=>!closed&&isCurrent()&&source===m.source&&revision===m.revision;
    if(!current())return;
    const doc=m.doc;
    if(warm&&(!full||full.pdfBacked||full.version!==layout.versions.layout_version||full.session!==frame.sessionId))return;
    const changes=warm?warmRows(event,layout,pages,editableRow):null;
    pending?.abort();
    // Inserting an asset can restage the project in another host session.
    // Dispose the previous textures only once its last visible page retires.
    if(session!==frame.sessionId){
      if(store!==full?.store)store?.close();
      store=null;session=frame.sessionId;prepared=new WeakSet();
    }
    const resources=store??=displayResources({
      getRaster:file=>project.assets.get(stagedRasterPath(file)),
      getFont:frame.getFont,getTypeOneFont:frame.getTypeOneFont
    });
    let usePdf=!warm&&(layout.pdf_fallback_registered||layout.pdf_fallback||!pages.size||
      pages.size!==layout.pages_total||[...pages.values()].some(p=>p.exact===false));
    if(!usePdf){
      const lists=warm?[event.dl]:[...pages.values()].map(page=>page.dl);
      for(const dl of lists){
        if(prepared.has(dl))continue;
        try{await resources.prepare(dl,current);}
        catch{
          if(warm||!current())return;
          usePdf=true;
          break;
        }
        if(!current())return;
        prepared.add(dl);
      }
    }
    if(warm&&!changes)return placeBox(frame,doc,full,resources);
    let pdf;
    if(usePdf){
      const controller=pending=new AbortController();
      const wanted=()=>!controller.signal.aborted&&current();
      try{pdf=await pdfViews(frame,dimensions,wanted,controller.signal,undefined,undefined,surface&&{
        range:surface.pageRange,density:surface.density
      });}
      catch(error){if(wanted())throw error;}
      finally{if(pending===controller)pending=null;}
      if(!pdf||!wanted()){pdf?.close?.();return;}
    }
    const geometry=pdf?(pdf.mapped?pdfGeometry(frame):null):frame;
    const rows=geometry?nativeRows({...geometry,doc,replacements:changes,rasterPath:path=>imagePath(project,path,source)}):[];
    const clips=warm?full.clips:new Map();
    if(!warm)for(const row of rows)if(row.clip){
      if(!clips.has(row.page))clips.set(row.page,new Map());
      clips.get(row.page).set(row.clip.line,row.clip);
    }
    const views=pdf?.views??Array.from({length:pages.size},(_,index)=>{
      const dl=pages.get(index+1).dl,rows=changes&&changes.get(index+1);
      const cropped=clips.get(index+1);
      if(!rows&&!cropped&&!full?.clips?.has(index+1)&&full?.store===resources&&!full.pdfBacked&&full.views[index]?.dl===dl)return full.views[index];
      const position=dimensions(dl,index);
      return {...position,dl,draw(ctx,sx,sy=sx){
        const k=CSS_PER_SP*position.scale;
        const painter=new Painter(ctx,[k*sx,0,0,k*sy,0,0],resources.fonts,resources.images);
        painter.draw(dl,dl.other??[]);
        for(const [i,line] of dl.lines.entries()){
          const replacement=rows?.get(i);
          if(replacement)painter.draw(event.dl,replacement.line.items,replacement.dx,replacement.dy);
          else if(cropped?.has(line)){
            const {rule,rect,image}=cropped.get(line),at=line.items.indexOf(rule);
            painter.draw(dl,line.items.slice(0,at));
            ctx.save();
            ctx.setTransform(k*sx,0,0,k*sy,0,0);
            ctx.beginPath();ctx.rect(...rect);ctx.clip();
            painter.draw(dl,[image]);
            ctx.restore();
            painter.draw(dl,line.items.slice(at+1));
          }else painter.draw(dl,line.items);
        }
      }};
    });
    let lines=rows.map(row=>projectRow(row,views[row.page-1]));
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
    if(!current()){pdf?.close?.();return;}
    recent=assemble(source,doc,lines,views,warm?'paragraph':'converged',revision,fontSize);
    recent.clips=clips;
    recent.pdfBacked=!!pdf;
    recent.targets=geometry?sourceTargets(geometry,doc,views,lines,frame):[];
    recent.version=layout.versions.layout_version;
    recent.session=frame.sessionId;
    if(!warm){
      pdfCache?.retire?.();
      pdfCache=pdf;
      if(full&&full.store!==resources)full.store.close();
      recent.store=resources;
      full=recent;
    }
    return recent;
  }
  return {accept,get recent(){return recent;},close(){
    closed=true;pending?.abort();pdfCache?.close?.();store?.close();if(full?.store!==store)full?.store.close();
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
  const local=compose(owner.prose?part:owner,measure??{scale:view.scale});
  const candidates=local.lines.filter(l=>l.part===part);
  const block=owner.prose?owner:candidates[0]?.block;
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
  const rightEdge=row.boxRight??(measure?measure.x+measure.width:W);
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
  retainTargets(result,base,row.y,start);
  result.parent=base;
  return result;
}

// Keep adjacent cells and tags pinned. A wider field can use the verified
// space before it when ink directly follows the original expression.
function alignmentSlot(row,view,size,part,local){
  const left=view.left+Math.max(0,row.amsLeft*view.scale);
  const right=view.left+Math.min(view.width,row.amsRight*view.scale);
  const maxWidth=right-left;
  const {from,to}=part,{height,ascent}=size;
  const width=Math.min(maxWidth,size.width),x=Math.min(row.x,right-width);
  const cell={...row.cells[0],atom:part,from,to,x,width,maxWidth,
    ...(local?{y:row.base-ascent,height,ascent,local:true}:{})};
  return {...row,part,from,to,x,width,cells:[cell],stops:[{pos:from,x},{pos:to,x:x+width}]};
}

// A cell edit need not be at the current selection: the user can already
// be typing in another slot when the previous TeX revision is in flight.
// Match each slot by owner and index and verify all intervening source.
function alignmentDraft(base,m,metrics){
  const {doc,source,revision}=m;
  const changes=new Map(),changed=new Set();
  let before=0,after=0;
  for(const [i,block] of doc.blocks.entries()){
    if(!block.aligned)continue;
    const prior=base.doc.blocks[i];
    if(!prior?.aligned||block.prose.length!==prior.prose.length)return;
    for(const [j,part] of block.prose.entries()){
      const old=prior.prose[j];
      if(old.amsRow!==part.amsRow||old.amsColumn!==part.amsColumn)return;
      if(source.slice(part.from,part.to)===base.source.slice(old.from,old.to))continue;
      if(source.slice(after,part.from)!==base.source.slice(before,old.from))return;
      changes.set(old,{block,part});
      changed.add(part);
      before=old.to;after=part.to;
    }
  }
  if(!changes.size||source.slice(after)!==base.source.slice(before))return;
  const lines=unchanged(base,source,doc,changed);
  if(!lines)return;
  const rows=base.lines.filter(row=>changes.has(row.part));
  if(rows.length!==changes.size)return;
  for(const row of rows){
    const {block,part}=changes.get(row.part);
    const size=metrics.math(part,source.slice(part.from,part.to),base.fontSize);
    const draft=alignmentSlot(row,base.views[row.page-1],size,part,true);
    if(!(draft.width>0))return;
    lines.push({...draft,block});
  }
  const result=assemble(source,doc,lines.sort((a,b)=>a.from-b.from),base.views,'draft',revision,base.fontSize);
  result.alignmentRows=rows;
  result.parent=base;
  retainTargets(result,base,rows[0].y,rows[0].from);
  return result;
}

// Split or join inside one verified environment. The provisional layout
// may expose only the replacement for a previously mapped body. Do not
// carry that permission through an edit to the heading, options or end tag.
export function bodyDraft(base,m,compositor,fallback){
  const index=m.doc.blocks.findIndex(b=>b.prose&&b.from<m.selection.head&&m.selection.head<b.to);
  const owner=m.doc.blocks[index],prior=base.doc.blocks[index];
  if(owner?.aligned)return alignmentDraft(base,m,compositor.metrics);
  if(!prior?.prose||owner.from!==prior.from)return;
  const visible=new Set(base.lines.filter(l=>l.block===prior).map(l=>l.part));
  const a=prior.prose.filter(p=>visible.has(p));
  if(!a.length)return;
  // Keep unplaced objects opaque. Match them by their absolute offset
  // before the edit or by their distance from EOF after it, never by text.
  const hidden=new Set();
  for(const part of prior.prose){
    if(visible.has(part))continue;
    const delta=m.source.length-base.source.length;
    const p=owner.prose.find(p=>p.to<=m.selection.head&&p.from===part.from||
      p.from>=m.selection.head&&p.from===part.from+delta);
    if(!p||hidden.has(p)||m.source.slice(p.from,p.to)!==base.source.slice(part.from,part.to))return;
    hidden.add(p);
  }
  const b=owner.prose.filter(p=>!hidden.has(p));
  if(!b.length)return;
  if(base.source.slice(0,a[0].from)!==m.source.slice(0,b[0].from)||
     base.source.slice(a.at(-1).to)!==m.source.slice(b.at(-1).to))return;
  // A source edit can introduce a conditional inside a previously mapped
  // paragraph. Its text must not inherit the old paragraph's hit targets.
  function boundaries(source,parts){
    const result=[];
    for(const [i,p] of parts.entries()){
      const gap=i?source.slice(parts[i-1].to,p.from):'';
      if(!/^(?:\s|\\par\b)*$/.test(gap))result.push(gap);
      for(const run of p.runs??[])if(run.type==='raw')result.push(source.slice(run.from,run.to));
    }
    return result;
  }
  const before=boundaries(base.source,a),after=boundaries(m.source,b);
  if(before.length!==after.length||before.some((gap,i)=>gap!==after[i]))return;
  const expand=(doc,parts)=>({...doc,blocks:doc.blocks.slice(0,index).concat(parts,doc.blocks.slice(index+1))});
  const lines=base.lines.map(l=>l.block===prior?{...l,block:l.part}:l);
  const doc=expand(m.doc,b);
  const view=blockDraft({...base,doc:expand(base.doc,a),lines},{...m,doc},compositor)??
    fallback.layout(m.source,doc);
  const body=new Set(b);
  for(const line of view.lines)if(body.has(line.part))line.block=owner;
  view.frames=[];
  if(view.views){view.doc=m.doc;view.parent=base;}
  return view;
}

// A paragraph can start several sheets before the typing position. Reflow
// its last sheet from a verified source stop, keeping the actual TeX break
// on the preceding sheet. Never cut through a command or an atomic run.
function continuedParagraph(part,at){
  if(part?.type!=='paragraph'||part.wrapper||at<part.bodyFrom||at>part.bodyTo)return;
  const runs=part.runs.filter(run=>run.to>at);
  const run=runs[0];
  if(run&&run.from<at){
    if(run.type!=='text'||run.atomic)return;
    const i=run.offsets?run.offsets.indexOf(at):at-run.from;
    if(i<0||i>=run.text.length)return;
    runs[0]={...run,from:at,text:run.text.slice(i),offsets:run.offsets?.slice(i)};
  }
  return {...part,bodyFrom:at,runs};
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
  let before=base.lines.filter(line=>append?line.block===old[first-1]:from.includes(line.block));
  const page=before.at(-1)?.page;
  if(!page||new Set(before.map(l=>l.block)).size!==(append?1:from.length))return;
  let prefix,continuation;
  if(before[0].page!==page){
    const cut=before.findIndex(line=>line.page===page);
    const earlier=before.slice(0,cut);
    before=before.slice(cut);
    if(earlier.some(line=>line.page>=page))return;
    if(!append){
      const a=from[0],b=to[0],at=before[0].from;
      if(a.type!=='paragraph'||a.from!==b.from||before[0].part!==a||
        earlier.some(l=>l.part!==a||l.to>at)||base.source.slice(a.from,at)!==source.slice(b.from,at))return;
      continuation=continuedParagraph(b,at);
      if(!continuation)return;
      const binding=new Map([[a,b]]);
      prefix=remap({lines:earlier},binding,binding);
      if(!prefix)return;
      to[0]=continuation;
    }
  }
  if(before.some(line=>line.page!==page))return;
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
  if(prefix)rest.push(...prefix);
  const scale=view.scale*CSS_PER_SP;
  const measured=measureAt(view,before[0]);
  let measure=measured;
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
  const oldLast=before.at(-1);
  const sameProse=from.every(b=>b.type==='paragraph')&&to.every(b=>b.type==='paragraph');
  const origin=append?oldLast.base+(profile.leading+profile.parskipPx)*view.scale:before[0].base;
  // Only the end of a verified single-column body can grow independently.
  // Keep the existing sheet (including its footer) and give the compositor
  // the real first baseline. Extra sheets have no native ink yet.
  const paper=profile.page,k=view.height/paper.paperHeight;
  const extend=measured&&!tail&&sameProse&&page===base.views.length&&
    paper.authoritative&&!paper.twocolumn&&!paper.twoside&&Math.abs(view.height-H)<.1&&
    Math.abs(paper.paperWidth*k-view.width)<.1&&Math.abs(paper.textWidth*k-width)<.1&&
    Math.abs(paper.leftMargin*k+view.left-x)<.1&&before[0].part===before[0].block&&
    !to.some(b=>b.wrapper||b.runs.some(r=>r.type==='raw'))&&
    !rest.some(l=>l.page===page&&l.y>=bottom);
  const body=extend?{firstBaseline:origin-view.top,bodyTop:paper.topMargin*k,
    bodyBottom:(paper.topMargin+paper.textHeight)*k}:null;
  const local=compositor.layout(source,{...doc,blocks:to},{...measure,indents,...body});
  if(!local.lines.length||!extend&&local.pages!==1)return;
  const newLast=local.lines.at(-1);
  const dy=extend?view.top:sameProse?origin-local.lines[0].base:top-local.lines[0].y;
  // A new tall first box can invalidate the baseline from the old row.
  // Let the normal draft place it instead of drawing above the sheet.
  if(local.lines[0].y+dy<view.top)return;
  const end=Math.max(top,...local.lines.filter(l=>l.y<H).map(l=>l.y+l.height+dy));
  // The draft rows include line leading. Compare baselines to avoid
  // moving every following object by that extra padding on a split.
  const lower=rest.filter(l=>l.page===page&&l.y>=bottom);
  let shift=extend?0:Math.ceil(end-bottom);
  if(sameProse&&!extend){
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
  if((extend?end:last)>view.top+view.height-24)return;
  for(const line of lower){
    line.y+=shift;line.base+=shift;
    line.cells=line.cells.map(c=>({...c,y:c.y+shift}));
  }
  // Local line height includes leading, native height measures the
  // typeset box. Reuse that box for the same text on the same baseline
  // while formatting it. Keep the new glyph advances and source stops.
  const stableRows=!append&&sameProse&&before.length===local.lines.length;
  for(const [i,line] of local.lines.entries()){
    const owner=line.block===continuation?next[first]:line.block;
    const previous=stableRows&&before[i];
    const sameRow=previous&&Math.abs(line.base+dy-previous.base)<.01&&
      !line.row.hasObject&&!previous.cells.some(c=>c.atom)&&
      line.cells.every(c=>!c.shift&&c.size===local.fontSize*view.scale)&&
      line.cells.map(c=>c.text).join('')===previous.cells.map(c=>c.text).join('');
    rest.push({...line,block:owner,part:line.part===continuation?owner:line.part,page:page+Math.floor(line.y/PITCH),
      ...(sameRow?{y:previous.y,height:previous.height,ascent:previous.ascent}:{y:line.y+dy}),
      base:line.base+dy,local:true,stops:line.stops,
      cells:line.cells.map(c=>({...c,y:c.y+dy,local:true}))});
  }
  const result=assemble(source,doc,rest.sort((a,b)=>a.from-b.from),base.views,'draft',revision,local.fontSize);
  result.pages+=local.pages-1;
  result.band={page,top,bottom,end,shift};
  retainTargets(result,base,top,append?old[first-1].to:from[0].from);
  result.left=x;result.width=width;
  result.parent=base;
  result.rules=local.rules.map(r=>({...r,y:r.y+dy}));
  return result;
}

// Reserve space for a live inline field without changing the authored math
// or drawing a second copy of its TeX glyphs beneath it.
export function reserveField(layout,atom,measurement){
  if(!layout.views||layout.band||atom.display&&atom.amsRow==null)return layout;
  const row=layout.lines.find(l=>l.hasObject!==false&&l.cells.some(c=>c.atom===atom));
  if(!row||row.block.type==='table'||row.cells.find(c=>c.atom===atom)?.local)return layout;
  const c=row.cells.find(c=>c.atom===atom);
  if(atom.amsRow!=null){
    const slot=alignmentSlot(row,layout.views[row.page-1],measurement,atom,false);
    if(!(slot.width>0))return layout;
    return {...layout,host:layout,field:{row,left:c.x,right:c.x+c.width,shift:0},
      lines:layout.lines.map(l=>l===row?slot:l),objects:layout.objects.map(o=>o===c?slot.cells[0]:o)};
  }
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
