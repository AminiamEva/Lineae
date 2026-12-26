import {alignPageCanvas,sizePageCanvas} from './page-pixels.mjs';
import {visiblePageWindow} from './page-window.mjs';

let library;
export async function pdfjs() {
  if(!library)library=(async()=>{
    const base=new URL('vendor/pdfjs/',document.baseURI);
    const url=new URL('legacy/build/pdf.mjs?v=4.10.38',base);
    const api=await import(url.href);
    api.GlobalWorkerOptions.workerSrc=new URL('legacy/build/pdf.worker.mjs?v=4.10.38',base).href;
    return {api,base};
  })();
  return library;
}

// Use the same detached raster surface for PDF previews and editable artwork.
// Repeated paints on a DOM canvas can choose different antialiasing paths.
export function pdfBuffer(width,height){
  if(typeof OffscreenCanvas==='function')return new OffscreenCanvas(width,height);
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  return canvas;
}

// Compile, load and rasterize a candidate independently of the mounted PDF.
// A session, revision or zoom change can cancel it without clearing old ink.
export function installNativePdf({host,onPaint,onError}) {
  let zoom=.75,revision=-1,frame=0,documentTask=null,staging=null;
  let pages=[],resident=new Set(),announce=false;
  const pageWindow=visiblePageWindow();
  const dpr=()=>window.devicePixelRatio||1;
  const dispose=task=>{if(task)void task.destroy().catch(()=>{});};
  const viewport=(page,scale)=>page.getViewport({scale:scale*96/72});

  function raster(page,scale,ratio){
    const size=viewport(page,scale);
    if(size.width*ratio>16384||size.height*ratio>16384)throw new Error('PDF page exceeds supported Canvas size at this zoom');
    const buffer=pdfBuffer(Math.max(1,Math.round(size.width*ratio)),Math.max(1,Math.round(size.height*ratio)));
    const task=page.render({canvasContext:buffer.getContext('2d',{willReadFrequently:true}),viewport:size,
      transform:ratio===1?null:[ratio,0,0,ratio,0,0],intent:'print',annotationMode:0});
    return {task,buffer,size,scale,ratio};
  }
  function publish(entry,paint){
    const {canvas,dom}=entry,{size,ratio,buffer}=paint;
    sizePageCanvas(canvas,size.width,size.height,ratio);
    canvas.getContext('2d').drawImage(buffer,0,0);
    entry.painted={scale:paint.scale,ratio};
    dom.dataset.paintRevision=String(revision);
  }
  function stopDraw(entry){entry.pending?.cancel();entry.pending=null;}
  async function draw(entry){
    if(entry.pending||entry.painted?.scale===zoom&&entry.painted.ratio===dpr())return;
    const paint=raster(entry.page,zoom,dpr());
    entry.pending=paint.task;
    try{
      await paint.task.promise;
      if(entry.pending===paint.task){
        publish(entry,paint);
        onPaint(revision);
      }
    }catch(error){if(entry.pending===paint.task)onError(error);}
    finally{if(entry.pending===paint.task)entry.pending=null;}
  }
  function redraw(){
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const area=host.getBoundingClientRect();
      if(!area.width||!area.height)return;
      const scroll=host.parentElement?.getBoundingClientRect()??area;
      const visible=pageWindow(pages,host.dataset.skippedPages,Math.max(0,scroll.top)-600,Math.min(window.innerHeight,scroll.bottom)+600);
      const next=new Set(visible.map(({entry})=>entry));
      for(const entry of resident)if(!next.has(entry)){
        stopDraw(entry);entry.canvas.width=1;entry.canvas.height=1;entry.painted=null;
        delete entry.dom.dataset.paintRevision;
      }
      resident=next;
      for(const {entry,box} of visible){
        alignPageCanvas(entry.canvas,box,dpr());
        void draw(entry).catch(onError);
      }
      if(announce&&visible.some(({entry})=>entry.painted)){
        announce=false;onPaint(revision);
      }
    });
  }
  function cancelPending(){
    const previous=staging;staging=null;
    if(!previous)return;
    for(const paint of previous.paints)paint.cancel();
    dispose(previous.task);
  }
  async function show(bytes,sourceRevision,stillWanted=()=>true){
    cancelPending();
    const candidate={task:null,paints:new Set()};
    staging=candidate;
    const current=()=>staging===candidate&&stillWanted();
    try{
      const {api,base}=await pdfjs();
      if(!current())return;
      candidate.task=api.getDocument({data:new Uint8Array(bytes),
        cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
        standardFontDataUrl:new URL('standard_fonts/',base).href,
        useSystemFonts:false,isEvalSupported:false,enableXfa:false});
      const documentPdf=await candidate.task.promise;
      const next=[];
      for(let number=1;number<=documentPdf.numPages;number++){
        if(!current())return;
        next.push({number,page:await documentPdf.getPage(number),painted:null,pending:null});
      }
      if(!next.length)throw new Error('PDF contains no pages');
      // The reader can scroll while a PDF worker is rasterizing. Re-evaluate
      // the actual viewport after each await, including a native-to-PDF swap.
      const mountedSheets=Array.from(host.children,dom=>({dom,number:Number(dom.dataset.pdfPage??dom.dataset.nativePage)}))
        .filter(sheet=>Number.isInteger(sheet.number)&&sheet.number>0);
      const stagedWindow=visiblePageWindow();
      let scale,ratio;
      const ready=new Map();
      while(current()){
        if(scale!==zoom||ratio!==dpr()){scale=zoom;ratio=dpr();ready.clear();}
        const area=host.getBoundingClientRect(),scroll=host.parentElement?.getBoundingClientRect()??area;
        const visible=stagedWindow(mountedSheets,host.dataset.skippedPages,Math.max(0,area.top,scroll.top)-600,
          Math.min(window.innerHeight,area.bottom,scroll.bottom)+600);
        const priority=new Set(visible.map(({entry})=>Math.min(entry.number,next.length)));
        if(!priority.size)priority.add(1);
        for(const number of ready.keys())if(!priority.has(number))ready.delete(number);
        const number=[...priority].find(n=>!ready.has(n));
        if(number===undefined)break;
        const paint=raster(next[number-1].page,scale,ratio);
        candidate.paints.add(paint.task);
        try{await paint.task.promise;}finally{candidate.paints.delete(paint.task);}
        ready.set(number,paint);
      }
      if(!current())return;

      // Nothing above mutated the visible document. This commit has no awaits.
      for(const entry of resident)stopDraw(entry);
      dispose(documentTask);documentTask=candidate.task;staging=null;
      revision=sourceRevision;
      const mounted=new Map(Array.from(host.children,sheet=>[Number(sheet.dataset.pdfPage??sheet.dataset.nativePage),sheet]));
      for(const entry of next){
        const {number,page}=entry,size=viewport(page,zoom);
        const dom=mounted.get(number)??document.createElement('div');
        const canvas=dom.querySelector('canvas')??document.createElement('canvas');
        dom.className='native-tex-page';dom.dataset.pdfPage=String(number);
        delete dom.dataset.nativePage;delete dom.dataset.paintRevision;
        dom.querySelector('.native-indent-marks')?.remove();
        dom.style.width=size.width+'px';dom.style.height=size.height+'px';
        canvas.setAttribute('aria-label','LuaLaTeX PDF page '+number);
        if(!canvas.parentNode){canvas.width=1;canvas.height=1;dom.append(canvas);}
        entry.dom=dom;entry.canvas=canvas;
        if(ready.has(number))publish(entry,ready.get(number));
      }
      pages=next;resident=new Set(next.filter(entry=>entry.painted));announce=true;
      if(host.children.length!==pages.length||pages.some((entry,i)=>host.children[i]!==entry.dom))
        host.replaceChildren(...pages.map(entry=>entry.dom));
      redraw();
      return pages.map(({number,dom,canvas,page})=>{
        const standard=page.rotate===0&&page.userUnit===1&&page.view[0]===0&&page.view[1]===0;
        const {width,height}=page.getViewport({scale:1});
        return {number,dom,canvas,width:standard?width:NaN,height:standard?height:NaN};
      });
    }catch(error){
      if(current())throw error;
    }finally{if(staging===candidate)cancelPending();}
  }
  function reset({clear=true}={}){
    cancelPending();cancelAnimationFrame(frame);frame=0;revision=-1;announce=false;
    for(const entry of resident)stopDraw(entry);
    resident.clear();pages=[];pageWindow(pages,undefined,0,0);
    dispose(documentTask);documentTask=null;
    if(clear)host.replaceChildren();
  }
  host.addEventListener('scroll',redraw,{passive:true});
  host.parentElement?.addEventListener('scroll',redraw,{passive:true});
  window.addEventListener('resize',redraw);
  return {show,reset,redraw,cancelPending,setZoom(value){
    if(zoom===value)return;
    zoom=value;
    for(const entry of pages){
      stopDraw(entry);delete entry.dom.dataset.paintRevision;
      const size=viewport(entry.page,zoom);
      entry.dom.style.width=size.width+'px';entry.dom.style.height=size.height+'px';
    }
    redraw();
  }};
}
