import {matchingRasterHit,rasterContains,registeredRasterHits,stagedRasterPath} from './raster-assets.mjs';
import {nativeFontFace} from './font-collection.mjs';
import {alignPageCanvas,sizePageCanvas,previewEmptyRadical,CSS_PER_SP,SP_PER_BP} from './page-pixels.mjs';
import {FontStore,Painter,inexactReason} from './upstream/webview/render.ts';
import {fontKey} from './upstream/src/fontKey.ts';
import {parseMapFile,parseEncFile,type1Outlines} from './upstream/src/type1.ts';
import {hitMathField,hitMathGlyph} from '../../editor/native-math/hit.mjs';
import {warmRows} from './warm-rows.mjs';
import {nativeFrameStream} from './frame-stream.mjs';
import {visiblePageWindow} from './page-window.mjs';
import {cachedDrawingBox,matchObservedDrawingFonts,sameCachedDrawingItems} from './cached-drawings.mjs';
import {indentStroke,markCenter} from '../../editor/paragraph-marks.mjs';

// Strict read-only full-page adapter. No browser font fallback or inferred
// glyph positions: a page is shown only when all its resources are exact.
export function installNativePages({host,previewEmptyRoots,getFont,getTypeOneFont,getRaster,paragraphIndent,onPaint,onFrame,onError,onMathHit,onImageHit,onDrawingHit,onReferenceHit,proseRanges,foldLabel,onExpandFile,canPresent,canWarmParagraph}) {
  let generation=0,zoom=.75,revision=-1,layoutVersion=-1;
  let fonts=new FontStore();
  const imageResources=new Map(),imageLoads=new Map();
  const images={get:file=>imageResources.get(file)};
  const pages=new Map(),loaded=new Map();
  const pageWindow=visiblePageWindow();
  let orderedPages=[],resident=new Set();
  let frame=0;
  let ownership=null;
  let boundaries=[],boundaryMarks=[];
  let foldedRanges=[],foldMasks=[],hiddenPages=[];
  let complete=null,warm=null;
  let pdfBacked=false;
  function drawing(dl,includeItems=true) {
    const resources=Object.entries(dl.images_info??{}).map(([key,info])=>
      [key,{...info,file:stagedRasterPath(info.file)??info.file}]);
    const paintable=items=>includeItems?items.filter(item=>item[0]!=='m'):[];
    return JSON.stringify([dl.page_width,dl.page_height,dl.fonts,paintable(dl.other),resources,
      dl.lines.map(line=>[line.x,line.y,line.w,line.h,line.d,paintable(line.items)])]);
  }
  function attachOwners(observed,stamp,owners) {
    if(warm||stamp.sourceRevision!==revision||observed.length!==pages.size)return false;
    const fields=new Map(),glyphs=new Map(),references=new Map(),selectionGlyphs=new Map(),seen=new Set();
    const corners=new Map();
    const proseByFile=new Map(),formulaParagraphs=new Map();
    for(const {paragraph} of owners.values()){
      if(!paragraph)continue;
      if(!proseByFile.has(paragraph.filePath))proseByFile.set(paragraph.filePath,new Set());
      proseByFile.get(paragraph.filePath).add(paragraph);
    }
    const addGlyph=(group,entry)=>{
      if(!selectionGlyphs.has(group))selectionGlyphs.set(group,[]);
      selectionGlyphs.get(group).push(entry);
    };
    for(const page of observed) {
      const entry=pages.get(page.page);
      if(!entry||page.exact!==entry.exact)return false;
      const targets=page.dl.math_owners?.fields?.filter(field=>{
        if(!field.empty)return false;
        const owner=owners.get(field.owner);
        if(owner?.drawing){
          const {drawing,corner}=owner;
          if(!corners.has(drawing))corners.set(drawing,new Map());
          const pair=corners.get(drawing);
          if(pair.has(corner)||!field.bbox.every(Number.isFinite))pair.set(corner,null);
          else pair.set(corner,{number:page.page,bbox:field.bbox});
          return false;
        }
        return ['num','den','radicand','degree','sup','sub'].includes(field.role)||
          (field.role==='cell'&&owner?.atom?.kind==='cell')||
          (['body','math'].includes(field.role)&&owner?.atom?.kind==='fence')||
          (['math','cell'].includes(field.role)&&(owner?.glyph?.terminal||
            owner?.paragraph?.tableCell&&owner.paragraph.text===''));
      })??[];
      for(const field of targets){
        const key=`${field.owner}/${field.role}`;
        if(seen.has(key))return false;
        seen.add(key);
      }
      fields.set(page.page,targets);
      references.set(page.page,page.dl.math_owners?.glyphs?.filter(glyph=>owners.get(glyph.owner)?.reference)??[]);
      const tokens=page.dl.math_owners?.glyphs?.filter(glyph=>{
        const owner=owners.get(glyph.owner);
        return owner?.paragraph||owner?.formula;
      })??[];
      glyphs.set(page.page,tokens);
      for(const glyph of tokens){
        const owner=owners.get(glyph.owner);
        const group=owner.formula??owner.paragraph;
        const from16=owner.formula?owner.formula.from16+owner.atom.from16:owner.paragraph.from16+owner.glyph.from16;
        const to16=owner.formula
          ?owner.formula.from16+(owner.atom.nucleus===undefined?owner.atom.to16:owner.atom.from16+owner.atom.nucleus.length)
          :owner.paragraph.from16+owner.glyph.to16;
        const entry={number:page.page,glyph,from16,to16};
        addGlyph(group,entry);
        const formula=owner.formula;
        if(!formula)continue;
        if(!formulaParagraphs.has(formula)){
          const paragraphs=proseByFile.get(formula.filePath);
          const matches=[...(paragraphs??[])].filter(paragraph=>paragraph.occurrence===formula.occurrence&&paragraph.parts.some(part=>
            part.kind==='math'&&paragraph.from16+part.from16<=formula.from16&&
            paragraph.from16+part.to16>=formula.to16));
          formulaParagraphs.set(formula,matches);
        }
        for(const paragraph of formulaParagraphs.get(formula))addGlyph(paragraph,entry);
      }
    }
    const drawings=[];
    for(const [drawing,pair] of corners){
      const top=pair.get('top'),bottom=pair.get('bottom');
      if(!top||!bottom||top.number!==bottom.number)continue;
      const [left,y]=top.bbox,[right,edge]=bottom.bbox;
      if(right>left&&edge>y)drawings.push({drawing,number:top.number,box:[left,y,right-left,edge-y]});
    }
    const verifiedDrawings=[];
    for(const page of observed){
      const entry=pages.get(page.page),raw=entry.dl,measured=page.dl;
      const originalItems=[raw.other,...raw.lines.map(line=>line.items)];
      const boxes=originalItems.flat().map(cachedDrawingBox).filter(Boolean);
      const pageDrawings=drawings.filter(candidate=>candidate.number===page.page&&!candidate.drawing.raster);
      const matched=pageDrawings.filter(candidate=>
        boxes.filter(box=>box.every((value,axis)=>value===candidate.box[axis])).length===1);
      const visible=drawing(raw);
      // Each LuaTeX process allocates its own font numbers. Instrumenting a
      // drawing can change those numbers even when every glyph, stroke and
      // coordinate in the two PDF passes is identical.
      let comparable=measured;
      let identical=visible===drawing(measured);
      if(!identical&&pdfBacked){
        comparable=matchObservedDrawingFonts(raw,measured);
        if(!comparable)return false;
        identical=visible===drawing(comparable);
      }
      if(identical){
        const rasters=drawings.filter(candidate=>candidate.number===page.page&&candidate.drawing.raster);
        const hits=rasters.length?registeredRasterHits(raw,getRaster):[];
        for(const candidate of rasters){
          const rasterHit=matchingRasterHit(hits,candidate.drawing.raster,candidate.box);
          if(rasterHit)verifiedDrawings.push({...candidate,rasterHit});
        }
      }else{
        if(!pdfBacked||page.exact||!matched.length)return false;
        if(drawing(raw,false)!==drawing(comparable,false))return false;
        const measuredItems=[comparable.other,...comparable.lines.map(line=>line.items)];
        if(originalItems.some((items,index)=>!sameCachedDrawingItems(items,measuredItems[index],matched)))return false;
      }
      verifiedDrawings.push(...matched);
      // The uncached host emits literal PDF operators for TikZ. The two
      // measured corners delimit the original drawing when the full page
      // matches, including pen widths, glyphs and the surrounding text.
      verifiedDrawings.push(...pageDrawings.filter(candidate=>{
        const [x,y,width,height]=candidate.box;
        return (identical||candidate.drawing.scaled)&&!matched.includes(candidate)&&x>=0&&y>=0&&
          x+width<=raw.page_width&&y+height<=raw.page_height;
      }));
    }
    if(!verifiedDrawings.length&&![...fields.values(),...glyphs.values(),...references.values()].some(items=>items.length))return false;
    ownership={stamp:{...stamp,layoutVersion},fields,glyphs,references,selectionGlyphs,formulaParagraphs,owners,drawings:verifiedDrawings};
    return true;
  }
  function locate(canvas,event) {
    if(!canvas||!ownership||canvas.parentElement.dataset.paintRevision!==String(revision))return null;
    const page=Number(canvas.parentElement.dataset.nativePage);
    const args=[canvas.getBoundingClientRect(),{x:event.clientX,y:event.clientY},zoom,ownership.stamp,
      {...ownership.stamp,sourceRevision:revision,layoutVersion}];
    const hit=hitMathGlyph(ownership.glyphs.get(page)??[],...args)||
      hitMathField(ownership.fields.get(page)??[],...args);
    return hit?{...hit,page}:null;
  }
  let drag=null,caret=null,selection=[],gesture=0;
  function clearSelection(){
    for(const box of selection)box.remove();
    selection=[];
  }
  let previousCaret=null;
  function takeCaret(){
    if(caret){
      previousCaret={page:caret.parentElement,x:parseFloat(caret.style.left),y:parseFloat(caret.style.top),
        time:performance.now()};
      caret.remove();caret=null;
    }
  }
  function clearCaret(){gesture++;takeCaret();clearSelection();}
  function showFileBoundaries(next){
    for(const mark of boundaryMarks)mark.remove();
    boundaryMarks=[];
    boundaries=next;
    for(const {path,page,y,atPageStart} of next){
      const dom=pages.get(page)?.dom;
      if(!dom)continue;
      const mark=document.createElement('span');
      mark.className='native-tex-file-boundary';
      mark.dataset.file=path;
      mark.setAttribute('aria-hidden','true');
      mark.style.top=Math.max(0,y*CSS_PER_SP*zoom-(atPageStart?6:0))+'px';
      dom.append(mark);
      boundaryMarks.push(mark);
    }
  }
  function showFoldedFiles(next,repaint=true){
    if(!next.length&&!foldedRanges.length)return;
    for(const mask of foldMasks)mask.remove();
    for(const entry of hiddenPages)entry.hidden=false;
    foldedRanges=next;foldMasks=[];hiddenPages=[];
    const skipped=new Set(),scale=CSS_PER_SP*zoom;
    for(const {path,firstPage,lastPage,from,to,lineMasks=[],sameLine} of next){
      const interior=[];
      for(let number=firstPage+1;number<lastPage;number++){
        const dom=pages.get(number)?.dom;
        if(!dom)continue;
        dom.hidden=true;hiddenPages.push(dom);
        skipped.add(number);interior.push(number);
      }
      function maskFor(number){
        const dom=pages.get(number)?.dom;
        if(!dom)return null;
        const mask=document.createElement('button');
        mask.type='button';mask.className='native-tex-fold-mask';
        mask.dataset.foldPath=path;mask.dataset.originalPage=String(number);
        mask.textContent=mask.title=foldLabel(path,interior);
        mask.onclick=()=>onExpandFile(path);
        dom.append(mask);foldMasks.push(mask);
        return mask;
      }
      if(!sameLine)for(const number of new Set([firstPage,lastPage])){
        if(firstPage===lastPage&&from>=to)continue;
        const mask=maskFor(number);
        if(!mask)continue;
        mask.style.top=(number===firstPage?from*scale:0)+'px';
        mask.style.bottom=number===lastPage?`calc(100% - ${to*scale}px)`:'0';
      }
      for(const {page,left,right,top,bottom} of lineMasks){
        const mask=maskFor(page);
        if(!mask)continue;
        mask.classList.add('native-tex-fold-inline');
        Object.assign(mask.style,{left:`${left*scale}px`,right:'auto',top:`${top*scale}px`,
          width:`${(right-left)*scale}px`,height:`${(bottom-top)*scale}px`});
      }
    }
    if(skipped.size)host.dataset.skippedPages=[...skipped].sort((a,b)=>a-b).join(',');
    else delete host.dataset.skippedPages;
    if(repaint)redraw();
  }
  function showCaret(hit){
    if(!ownership||ownership.stamp.sourceRevision!==revision||ownership.stamp.layoutVersion!==layoutVersion)return;
    clearSelection();
    takeCaret();
    const candidates=hit.role==='nucleus'?ownership.glyphs:ownership.fields;
    const targets=[];
    for(const [number,entries] of candidates)
      for(const field of entries)
        if(field.owner===hit.owner&&(hit.role==='nucleus'||field.role===hit.role))targets.push({number,field});
    const target=hit.caretBox?targets.find(target=>target.number===hit.page):targets.length===1?targets[0]:null;
    if(!target)return;
    const {number,field}=target;
    const [left,top,right,bottom]=hit.page===number&&hit.caretBox?hit.caretBox:field.bbox,scale=CSS_PER_SP*zoom;
    const height=Math.max(12,(bottom-top)*scale);
    caret=document.createElement('span');caret.className='native-tex-caret';caret.setAttribute('aria-hidden','true');
    if(hit.operatorHint){
      caret.classList.add('native-tex-operator-caret');
      caret.style.fontSize=height+'px';
    }
    const x=(hit.after?right:left)*scale,y=(top+bottom)*scale/2-height/2,page=pages.get(number)?.dom;
    caret.style.left=x+'px';caret.style.top=y+'px';
    caret.style.height=height+'px';page?.append(caret);
    if(previousCaret?.page===page&&performance.now()-previousCaret.time<250&&
       Math.hypot(previousCaret.x-x,previousCaret.y-y)<96&&
       !window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      caret.animate([{transform:`translate(${previousCaret.x-x}px,${previousCaret.y-y}px)`},{transform:'none'}],
        {duration:85,easing:'ease-out'});
    }
    previousCaret=null;
  }
  function showSelection(start,end,documentRanges){
    clearSelection();
    caret?.remove();caret=null;
    previousCaret=null;
    if(!ownership||ownership.stamp.sourceRevision!==revision||ownership.stamp.layoutVersion!==layoutVersion)return;
    if(!documentRanges&&(start?.role!=='nucleus'||end?.role!=='nucleus'))return;
    const a=ownership.owners.get(start.owner),b=ownership.owners.get(end.owner);
    if(documentRanges||a?.paragraph&&b?.paragraph){
      for(const {paragraph,formula,from,to} of documentRanges??proseRanges?.(start,end)??[]){
        if(formula)paintRange(formula,formula.from16,formula.to16);
        else paintRange(paragraph,paragraph.from16+from,paragraph.from16+to);
      }
      return;
    }
    const group=a?.formula??a?.paragraph;
    if(!a||!b||group!==(b?.formula??b?.paragraph))return;
    const at=(owner,hit)=>owner.formula
      ?owner.formula.from16+owner.atom.from16+(hit.after?owner.atom.nucleus.length:0)
      :owner.paragraph.from16+owner.glyph.from16+(hit.after?owner.glyph.to16-owner.glyph.from16:0);
    const x=at(a,start),y=at(b,end);
    if(x===y)return;
    paintRange(group,Math.min(x,y),Math.max(x,y));
  }
  function paintRange(group,from,to){
    const scale=CSS_PER_SP*zoom;
    for(const {number,glyph,from16,to16} of ownership.selectionGlyphs.get(group)??[]){
      if(from16<from||to16>to)continue;
      const [left,top,right,bottom]=glyph.bbox;
      if(right<=left||bottom<=top)continue;
      const marker=document.createElement('span');marker.className='native-tex-selection';
      marker.setAttribute('aria-hidden','true');
      Object.assign(marker.style,{left:left*scale+'px',top:top*scale+'px',width:(right-left)*scale+'px',height:(bottom-top)*scale+'px'});
      pages.get(number)?.dom.append(marker);selection.push(marker);
    }
  }
  window.addEventListener('keydown',event=>{
    if(event.isComposing||(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='c')return;
    if(!['Shift','Control','Alt','Meta','AltGraph'].includes(event.key))clearCaret();
  },true);
  window.addEventListener('pointerdown',clearCaret,true);
  host.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return;
    const canvas=event.target.closest?.('canvas');
    const hit=locate(canvas,event);
    drag=hit?{canvas,hit,ownership,id:event.pointerId,x:event.clientX,y:event.clientY}:null;
    if(drag){try{canvas.setPointerCapture(event.pointerId);}catch{/* synthetic or already released pointer */}}
  });
  host.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId||drag.ownership!==ownership)return;
    showSelection(drag.hit,locate(canvasAt(event)??drag.canvas,event));
  });
  function canvasAt(event){
    const canvas=document.elementFromPoint(event.clientX,event.clientY)?.closest('canvas');
    return canvas&&host.contains(canvas)?canvas:null;
  }
  host.addEventListener('pointerup',async event=>{
    if(drag?.id!==event.pointerId)return;
    const start=drag;drag=null;
    if(start.ownership!==ownership){clearSelection();return;}
    const hit=locate(canvasAt(event)??start.canvas,event);
    if(!hit){clearSelection();return;}
    const moved=Math.hypot(start.x-event.clientX,start.y-event.clientY)>=4;
    const attempt=gesture,stamp=ownership.stamp;
    const sameGesture=()=>attempt===gesture&&ownership?.stamp===stamp;
    let accepted;
    try {accepted=await onMathHit?.(hit,stamp,moved?start.hit:null,sameGesture);}
    catch {accepted=false;}
    if(!sameGesture())return;
    if(!accepted||accepted==='rich'){clearSelection();return;}
    if(moved){showSelection(start.hit,hit);return;}
    clearSelection();
    showCaret(hit);
  });
  host.addEventListener('pointercancel',()=>{drag=null;clearSelection();});
  host.addEventListener('click',event=>{
    if(warm||event.button!==0)return;
    const canvas=event.target.closest?.('canvas');
    if(!canvas)return;
    const pageNumber=Number(canvas.parentElement.dataset.nativePage);
    const entry=pages.get(pageNumber);
    if(entry?.canvas!==canvas||entry.dom.dataset.paintRevision!==String(revision))return;
    const rect=canvas.getBoundingClientRect(),scale=CSS_PER_SP*zoom;
    const x=(event.clientX-rect.left)/scale,y=(event.clientY-rect.top)/scale;
    if(ownership?.stamp.sourceRevision===revision&&ownership?.stamp.layoutVersion===layoutVersion){
      if(event.ctrlKey||event.metaKey){
        const references=(ownership.references.get(pageNumber)??[]).filter(({bbox:[left,top,right,bottom]})=>
          x>=left&&x<=right&&y>=top&&y<=bottom);
        const unique=new Set(references.map(glyph=>glyph.owner));
        if(unique.size===1){
          onReferenceHit?.(ownership.owners.get(references[0].owner).reference,ownership.stamp,event);
          return;
        }
      }
      if(locate(canvas,event))return;
      const drawings=ownership.drawings.filter(({number,box:[left,top,width,height],rasterHit})=>
        number===pageNumber&&(rasterHit?rasterContains(rasterHit,x,y):x>=left&&x<=left+width&&y>=top&&y<=top+height));
      if(drawings.length===1){onDrawingHit?.(drawings[0].drawing,ownership.stamp);return;}
      if(drawings.length>1)return;
    }
    dispatchRaster(event,entry,canvas,scale,x,y);
  });
  function selectRaster(event){
    if(warm)return;
    const canvas=event.target.closest?.('canvas');
    const entry=canvas && pages.get(Number(canvas.parentElement.dataset.nativePage));
    if(!entry || entry.canvas!==canvas || entry.dom.dataset.paintRevision!==String(revision))return;
    const rect=canvas.getBoundingClientRect(),scale=CSS_PER_SP*zoom;
    const x=(event.clientX-rect.left)/scale,y=(event.clientY-rect.top)/scale;
    return dispatchRaster(event,entry,canvas,scale,x,y);
  }
  function dispatchRaster(event,entry,canvas,scale,x,y){
    const hits=entry.rasterHits?.filter(hit=>rasterContains(hit,x,y));
    if(hits?.length===1){
      const hit=hits[0];
      const unique=[...pages.values()].reduce((count,page)=>count+
        (page.rasterHits?.filter(other=>other.path===hit.path).length??0),0)===1;
      const selected=onImageHit?.(hit.path,revision,unique?{hit,canvas,scale,event}:null);
      if(selected)event.stopImmediatePropagation();
    }
    // Even an ambiguous raster blocks text commands behind its pixels.
    return Boolean(hits?.length);
  }
  async function prepare(dl,attempt,current) {
    for(const info of Object.values(dl.images_info??{})){
      if(!current())return;
      if(info.cached_picture||info.page>1||info.pages>1)throw new Error('Native image requires PDF rendering');
      if(!imageLoads.has(info.file)){
        const resource=getRaster?.(info.file);
        if(!resource)throw new Error('Native image is not a raster asset in the current snapshot');
        imageLoads.set(info.file,createImageBitmap(new Blob([resource.data],{type:resource.mime})).then(image=>{
          if(attempt===generation)imageResources.set(info.file,{kind:'bitmap',image});
          else image.close();
        }));
      }
      await imageLoads.get(info.file);
    }
    if(!current())return;
    const checkItems=items=>{
      for(const item of items){
        if(!['g','r','c','m','M','i'].includes(item[0]))throw new Error('Unsupported native drawing operation: '+item[0]);
        if(item[0]==='i'&&!Object.hasOwn(dl.images_info??{},item[1]))
          throw new Error('Native image requires a matching raster resource');
      }
    };
    checkItems(dl.other??[]);
    for(const line of dl.lines??[]){
      checkItems(line.items);
    }
    for(const desc of Object.values(dl.fonts??{})) {
      if(!current())return;
      if(desc.squeeze&&desc.squeeze!==1000)throw new Error('Unsupported native font squeeze');
      const key=fontKey(desc);
      if(!loaded.has(key))loaded.set(key,(async()=>{
        if(!desc.filename&&desc.name){
          const {bytes,mapEntry,encoding}=await getTypeOneFont(key);
          if(attempt!==generation)return;
          const entry=parseMapFile(mapEntry).get(desc.name),enc=encoding&&parseEncFile(encoding);
          if(!entry||encoding&&!enc.length)throw new Error('Invalid Type 1 font encoding');
          const {upem,glyphs}=type1Outlines(new Uint8Array(bytes),enc||undefined);
          if(!Number.isFinite(upem)||upem<=0||!Object.keys(glyphs).length)throw new Error('No usable Type 1 font outlines');
          fonts.add(key,{kind:'type1',upem,glyphs,slant:entry.slant,extend:entry.extend});
        }else {
          if(!/\.(?:otf|ttf|otc|ttc)$/i.test(desc.filename??''))throw new Error('Unsupported native font format');
          const bytes=await getFont(key);
          if(attempt!==generation)return;
          fonts.add(key,{kind:'sfnt',data:nativeFontFace(new Uint8Array(bytes),desc.subfont)});
        }
      })());
      await loaded.get(key);
    }
    if(!current())return;
    const reason=inexactReason(dl,fonts,images);
    if(reason)throw new Error('Inexact native display list: '+reason);
  }
  function drawIndentMarks(entry,rows){
    entry.dom.querySelector('.native-indent-marks')?.remove();
    const indent=paragraphIndent?.()/CSS_PER_SP;
    if(!Number.isFinite(indent)||indent<=0)return;
    const dl=entry.dl,commands=[];
    for(const [index,line] of dl.lines.entries()){
      const replacement=rows?.get(index);
      const current=replacement?.line??line;
      const first=current.items.find(item=>item[0]==='g'||item[0]==='i'||item[0]==='r');
      if(first?.[0]!=='g'||!Number.isFinite(current.x))continue;
      const gap=first[4]-current.x;
      // TeX's actual first-line indent box; skip centered lines, noindent
      // paragraphs, and lines that start with a drawing or a rule.
      if(Math.abs(gap-indent)>Math.max(256,indent*.015))continue;
      const x=current.x+(replacement?.dx??0);
      const fonts=replacement?warm.dl.fonts:dl.fonts;
      const y=markCenter(first[5]+(replacement?.dy??0),fonts[first[1]]?.size??655360);
      commands.push(indentStroke(x,x+gap,y,1/CSS_PER_SP));
    }
    if(!commands.length)return;
    const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
    svg.setAttribute('class','native-indent-marks');svg.setAttribute('aria-hidden','true');
    svg.setAttribute('viewBox','0 0 '+dl.page_width+' '+dl.page_height);
    path.setAttribute('vector-effect','non-scaling-stroke');path.setAttribute('d',commands.join(' '));
    svg.append(path);entry.dom.prepend(svg);
  }
  function pageSize(dl) {
    const width=dl.page_width*CSS_PER_SP*zoom,height=dl.page_height*CSS_PER_SP*zoom;
    const dpr=window.devicePixelRatio||1;
    if(!Number.isFinite(width) || !Number.isFinite(height) || width<=0 || height<=0 ||
        width*dpr>16384 || height*dpr>16384)throw new Error('Unsupported native page dimensions or zoom');
    return {width,height,dpr};
  }
  function preparePaint(entry) {
    const {dl}=entry;
    const {width,height,dpr}=pageSize(dl);
    const rows=warm?.pages.get(Number(entry.dom.dataset.nativePage));
    const previous=entry.painted,emptyRoots=previewEmptyRoots?.();
    if(previous?.dl===dl&&previous.rows===rows&&previous.emptyRoots===emptyRoots&&previous.zoom===zoom&&previous.dpr===dpr)return null;
    const back=entry.back??=document.createElement('canvas');
    sizePageCanvas(back,width,height,dpr);
    const ctx=back.getContext('2d');
    const rasterHits=[];
    ctx.resetTransform();
    ctx.fillStyle='#fff';ctx.fillRect(0,0,back.width,back.height);
    const scale=CSS_PER_SP*zoom*dpr;
    const painter=new Painter(ctx,[scale,0,0,scale,0,0],fonts,images,(file,transform,box)=>{
      const path=stagedRasterPath(file);
      if(path)rasterHits.push({path,transform,box});
    });
    painter.draw(dl,dl.other??[]);
    for(const [index,line] of (dl.lines??[]).entries()){
      const replacement=rows?.get(index);
      if(replacement)painter.draw(warm.dl,replacement.line.items,replacement.dx,replacement.dy);
      else painter.draw(dl,emptyRoots?previewEmptyRadical(line,dl.fonts):line.items);
    }
    return {width,height,dpr,rows,dl,rasterHits,emptyRoots};
  }

  function publishPaint(entry,paint){
    const {canvas,back}=entry;
    if(paint){
      const {width,height,dpr,rows,dl,rasterHits,emptyRoots}=paint;
      sizePageCanvas(canvas,width,height,dpr);
      const front=canvas.getContext('2d');
      front.resetTransform();
      front.drawImage(back,0,0);
      entry.rasterHits=rasterHits;
      entry.painted={dl,rows,zoom,dpr,emptyRoots};
      drawIndentMarks(entry,rows);
    }
    entry.dom.dataset.paintRevision=String(warm?.revision??revision);
  }
  function redraw() {
    if(pdfBacked||frame)return;
    frame=requestAnimationFrame(paintVisible);
  }
  function paintVisible(){
      frame=0;
      try {
        const viewport=host.getBoundingClientRect();
        if(viewport.width&&viewport.height){
          const scrollBox=host.parentElement?.getBoundingClientRect()??viewport;
          const top=Math.max(0,viewport.top,scrollBox.top)-1000;
          const bottom=Math.min(viewport.bottom,scrollBox.bottom,window.innerHeight)+1000;
          const windowPages=pageWindow(orderedPages,host.dataset.skippedPages,top,bottom);
          // A failure drawing a later visible sheet must leave earlier fronts
          // intact while the clean PDF is prepared.
          const paints=windowPages.map(({entry})=>preparePaint(entry));
          const next=new Set(windowPages.map(({entry})=>entry));
          for(const entry of resident){
            if(!next.has(entry)){
              entry.canvas.width=1;entry.canvas.height=1;entry.back=null;
              entry.painted=null;entry.rasterHits=[];delete entry.dom.dataset.paintRevision;
            }
          }
          resident=next;
          for(const [index,{entry,box}] of windowPages.entries()){
            alignPageCanvas(entry.canvas,box,window.devicePixelRatio||1);
            publishPaint(entry,paints[index]);
          }
        }
        if(revision>=0&&!warm)onPaint(revision);
        // Status and document actions may move the paper. Read its pixel
        // origin only after those controls have assumed their final size.
        if(revision>=0)onFrame?.();
      } catch(error) {onError(error,revision);}
  }
  async function layout(message,next,current) {
    const stamp=message.versions;
    if(stamp.source_revision<(warm?.revision??revision))return;
    for(const page of next.values()){
        if(pages.get(page.page)?.dl===page.dl)continue;
        if(page.exact!==true)throw new Error('LuaLaTeX reported a page that requires PDF rendering');
        await prepare(page.dl,generation,current);
        if(!current())return;
    }
    // Font loading can span zoom changes. Validate the whole candidate at
    // the current scale before changing the mounted sheets or their owners.
    for(const page of next.values())pageSize(page.dl);
    present(message,next);
  }
  function present(message,next){
      const stamp=message.versions;
      for(const page of next.values()) {
        let entry=pages.get(page.page);
        if(!entry) {
          // A preamble change restarts the host. Keep the presented canvas
          // and its pending edits mounted until we paint their replacement.
          const retained=host.querySelector(':scope > [data-native-page="'+page.page+'"], :scope > [data-pdf-page="'+page.page+'"]');
          const dom=retained??document.createElement('div'),canvas=retained?.querySelector('canvas')??document.createElement('canvas');
          dom.className='native-tex-page';canvas.setAttribute('aria-label','LuaLaTeX page '+page.page);
          if(!retained){canvas.width=1;canvas.height=1;dom.append(canvas);}
          delete dom.dataset.pdfPage;
          dom.dataset.nativePage=String(page.page);
          entry={dom,canvas};pages.set(page.page,entry);
        }
        entry.dl=page.dl;entry.exact=page.exact;
      }
      for(const [number,entry] of pages) {
        if(number>message.pages_total){entry.dom.remove();pages.delete(number);}
      }
      if(pages.size!==message.pages_total)throw new Error('Native layout is missing page geometry');
      orderedPages=Array.from({length:message.pages_total},(_,i)=>pages.get(i+1));
      const ordered=orderedPages.map(entry=>entry.dom);
      // A list growing across a page break must not detach the other
      // canvases (and their caret, draft ink and compositor surfaces).
      for(const [index,dom] of ordered.entries()){
        const existing=host.children[index];
        if(existing!==dom)host.insertBefore(dom,existing??null);
      }
      while(host.childElementCount>ordered.length)host.lastElementChild.remove();
      revision=stamp.source_revision;layoutVersion=stamp.layout_version;
      complete=message;warm=null;
      delete host.dataset.warmRevision;
      clearCaret();
      showFileBoundaries([]);
      showFoldedFiles([],false);
      for(const entry of pages.values()) {
        entry.dom.style.width=entry.dl.page_width*CSS_PER_SP*zoom+'px';
        entry.dom.style.height=entry.dl.page_height*CSS_PER_SP*zoom+'px';
      }
      // A new sheet, its display list and its ownership map become visible
      // together. A separately scheduled redraw exposes a blank/stale frame.
      cancelAnimationFrame(frame);
      paintVisible();
  }
  const stream=nativeFrameStream({layout,onError,canPresent,
    async paragraph(message,current){
      if(canWarmParagraph && !canWarmParagraph(message))return;
      if(warm && (message.versions.source_revision<=warm.revision || message.par_id!==warm.update.par_id))return;
      const overlay=warmRows(message,complete,pages);
      if(!overlay)return;
      try {
        await prepare(message.dl,generation,current);
        if(!current())return;
        warm={pages:overlay,dl:message.dl,revision:message.versions.source_revision,update:message};
        host.dataset.warmRevision=String(warm.revision);
        ownership=null;clearCaret();showFileBoundaries([]);showFoldedFiles([],false);
        cancelAnimationFrame(frame);paintVisible();
      } catch {/* Complete layout will handle unsupported resources. */}
    }
  });
  function reset({clear=true}={}) {
    stream.reset();generation++;revision=-1;layoutVersion=-1;ownership=null;drag=null;
    complete=null;warm=null;pdfBacked=false;orderedPages=[];resident.clear();
    pageWindow(orderedPages,undefined,0,0);
    delete host.dataset.warmRevision;
    clearCaret();showFileBoundaries([]);showFoldedFiles([],false);cancelAnimationFrame(frame);frame=0;previousCaret=null;pages.clear();loaded.clear();fonts=new FontStore();
    for(const resource of imageResources.values())resource.image.close();
    imageResources.clear();imageLoads.clear();if(clear)host.replaceChildren();
  }
  function bindPdfLayout(message,geometry,views) {
    const stamp=message.versions;
    if(geometry.size!==views.length||!views.length)return false;
    const entries=views.map(({number,dom,canvas,width,height})=>{
      const page=geometry.get(number);
      // The PDF writer rounds media boxes in bp. One thousandth of a bp is
      // smaller than a CSS pixel at every supported zoom.
      const tolerance=66;
      if(!page||!Number.isFinite(width)||!Number.isFinite(height)||
          Math.abs(width*SP_PER_BP-page.dl.page_width)>tolerance||
          Math.abs(height*SP_PER_BP-page.dl.page_height)>tolerance)return null;
      return {number,dom,canvas,dl:page.dl,exact:page.exact,rasterHits:registeredRasterHits(page.dl,getRaster)};
    });
    if(entries.some(entry=>!entry))return false;
    clearCaret();showFileBoundaries([]);showFoldedFiles([],false);ownership=null;pages.clear();pdfBacked=true;
    revision=stamp.source_revision;layoutVersion=stamp.layout_version;
    complete=message;warm=null;
    for(const entry of entries){
      const {number,dom}=entry;
      dom.dataset.nativePage=String(number);
      pages.set(number,entry);
      drawIndentMarks(entry);
    }
    return true;
  }
  host.addEventListener('scroll',redraw,{passive:true});
  host.parentElement?.addEventListener('scroll',redraw,{passive:true});
  window.addEventListener('resize',redraw);
  function blockAnchor(hit){
    const owner=ownership?.owners.get(hit.owner);
    const parents=ownership?.formulaParagraphs.get(owner?.formula);
    const group=owner?.paragraph??(parents?.length===1?parents[0]:owner?.formula);
    const glyphs=ownership?.selectionGlyphs.get(group);
    const page=hit.page,entry=pages.get(page);
    if(!entry||!glyphs)return {page};
    let first=null,top=Infinity;
    for(const glyph of glyphs){
      if(glyph.number!==page)continue;
      top=Math.min(top,glyph.glyph.bbox[1]);
      if(!first||glyph.from16<first.from16)first=glyph;
    }
    return {page,y:Number.isFinite(top)?top/entry.dl.page_height:undefined,
      x:first && group===owner?.paragraph && !glyphs.some(g=>g.number<page)
        ?first.glyph.bbox[0]/entry.dl.page_width:undefined};
  }
  function paragraphLayout(){
    return complete && {layout:complete,pages,warm,revision:warm?.revision??revision};
  }
  async function paintSourceLines(regions,current,scale){
    const attempt=generation;
    const prepared=new Map(),resources=new Map();
    for(const [element,boxes] of regions){
      const canvases=[];
      for(const box of boxes){
        if(!current()||!element.isConnected)return;
        const {dl,lines}=box;
        if(!resources.has(dl)){
          try{
            await prepare(dl,attempt,current);
            resources.set(dl,true);
          }catch(error){
            if(!current())return;
            console.warn('Native page resources unavailable',error);
            resources.set(dl,false);
          }
        }
        if(!current())return;
        if(!resources.get(dl))break;
        const width=(box.right-box.x)*dl.page_width*CSS_PER_SP,height=(box.bottom-box.y)*dl.page_height*CSS_PER_SP;
        const density=(window.devicePixelRatio||1)*scale;
        if(width*density>16384||height*density>16384||width*height*density*density>32000000)break;
        const canvas=document.createElement('canvas');
        sizePageCanvas(canvas,width,height,density);
        canvas.style.width=width+'px';
        const unit=CSS_PER_SP*density;
        const painter=new Painter(canvas.getContext('2d'),[unit,0,0,unit,-box.x*dl.page_width*unit,-box.y*dl.page_height*unit],fonts,images);
        for(const line of lines)painter.draw(dl,line.items);
        if(box.crop){
          // Transformed glyphs and tabular cells don't have their own row
          // bounds. Measure just their isolated native ink, never the page.
          const ctx=canvas.getContext('2d'),w=canvas.width,h=canvas.height;
          const pixels=ctx.getImageData(0,0,w,h).data;
          let left=w,right=0,top=h,bottom=0;
          for(let i=3;i<pixels.length;i+=4){
            if(!pixels[i])continue;
            const x=(i>>2)%w,y=Math.floor((i>>2)/w);
            left=Math.min(left,x);right=Math.max(right,x+1);
            top=Math.min(top,y);bottom=Math.max(bottom,y+1);
          }
          if(bottom<=top)break;
          const crop=document.createElement('canvas');
          sizePageCanvas(crop,(right-left)/density,(bottom-top)/density,density);
          crop.getContext('2d').drawImage(canvas,-left,-top);
          box.baseline+=(h-bottom)/density;
          canvases.push(crop);
        }else canvases.push(canvas);
      }
      if(canvases.length===boxes.length)prepared.set(element,canvases);
    }
    return prepared;
  }
  return {selectRaster,paintSourceLines,paragraphLayout,blockAnchor,accept:stream.accept,resume:stream.resume,suspend:stream.reset,reset,attachOwners,bindPdfLayout,showCaret,showSelection,showFileBoundaries,showFoldedFiles,clearCaret,redraw,setZoom(value){if(zoom===value)return;clearCaret();zoom=value;showFileBoundaries(boundaries);showFoldedFiles(foldedRanges,false);if(pdfBacked)return;for(const entry of pages.values()){
    delete entry.dom.dataset.paintRevision;
    // Keep the last complete raster in the same coordinate system as the sheet
    // until the next paint replaces it at the new device resolution.
    entry.canvas.style.width='100%';entry.canvas.style.height='100%';
    entry.dom.style.width=entry.dl.page_width*CSS_PER_SP*zoom+'px';
    entry.dom.style.height=entry.dl.page_height*CSS_PER_SP*zoom+'px';
  }redraw();}};
}
