import {displayLifetime} from './native-residency.mjs';
import {pdfBuffer} from '../src/typesetting/rtex/pdf.mjs';
import {SP_PER_BP} from '../src/typesetting/rtex/page-pixels.mjs';
import {W,H} from './layout.mjs';

// Folio lives one level below the editor's staged vendor directory.
export async function openPdf(bytes,pool){
  const base=new URL('../vendor/pdfjs/',document.baseURI);
  const api=await import(new URL('legacy/build/pdf.mjs?v=4.10.38',base).href);
  api.GlobalWorkerOptions.workerSrc=new URL('legacy/build/pdf.worker.mjs?v=4.10.38',base).href;
  // An explicitly supplied PDFWorker outlives its individual loading tasks.
  // Keep the worker local to one Xe document, including its observation.
  if(pool?.closed)throw Error('This PDF session was closed.');
  const worker=pool?(pool.worker??=new api.PDFWorker()):undefined;
  const task=api.getDocument({data:bytes,worker,cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',base).href,
    useSystemFonts:false,isEvalSupported:false,enableXfa:false});
  return {api,task};
}

// A clean export can have a different origin, line breaks or pagination.
// Only the registered layout and a matching, untransformed PDF page box
// can carry editor coordinates. Allow PDF writer rounding of 0.001 bp.
function matches(page,size,dl){
  return page.rotate===0&&page.userUnit===1&&page.view[0]===0&&page.view[1]===0&&
    Array.isArray(dl?.lines)&&Math.abs(dl.page_width-size.page_width)<=66&&
    Math.abs(dl.page_height-size.page_height)<=66;
}

// Equal glyphs alone do not prove that rules, clipping, images or colours
// survived. Retain an existing surface only for an identical backing page.
// Compare small strips so a large document needs no second pixel cache.
const sheets=new WeakMap();
function identical(previous,bitmap,position){
  const old=sheets.get(previous);
  const {width,height}=bitmap;
  if(!old||width!==old.width||height!==old.height||previous.width!==position.width||
      previous.height!==position.height||previous.scale!==position.scale)return false;
  for(let y=0;y<height;y+=96){
    const read=c=>new Uint32Array(c.getContext('2d').getImageData(0,y,width,Math.min(96,height-y)).data.buffer);
    const a=read(old),b=read(bitmap);
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  }
  return true;
}

// Render directly into the destination pixel grid. A fractional destination
// rectangle stretches even a same-sized PDF bitmap by a fraction of a row.
function paintPage(page,size,width,height,print){
  const bitmap=pdfBuffer(width,height);
  const task=page.render({canvasContext:bitmap.getContext('2d',{willReadFrequently:true}),viewport:size,
    transform:[width/size.width,0,0,height/size.height,0,0],intent:'print',...(print?{}:{annotationMode:0})});
  return {bitmap,cancel:()=>task.cancel(),promise:task.promise};
}

// One task per resident page. A late completion must not replace a
// bitmap requested after scrolling back to this page.
export function rasterPage(page,position,size,density,buffer=pdfBuffer){
  let bitmap,job,error;
  const width=Math.max(1,Math.ceil(position.width*density));
  const height=Math.max(1,Math.ceil(position.height*density));
  return {
    ...position,
    get ready(){return !!bitmap;},
    get error(){return error;},
    load(){
      if(bitmap)return Promise.resolve();
      if(job)return job.promise;
      const next={};
      job=next;error=null;
      next.promise=Promise.resolve().then(async()=>{
        if(job!==next)return;
        const tile=buffer(width,height);
        next.paint=page.render({canvasContext:tile.getContext('2d',{willReadFrequently:true}),viewport:size,
          transform:[width/size.width,0,0,height/size.height,0,0],intent:'print',annotationMode:0});
        await next.paint.promise;
        if(job===next)bitmap=tile;
      }).catch(reason=>{
        if(job===next){error=reason;throw reason;}
      }).finally(()=>{
        if(job===next)job=null;
        if(!job)page.cleanup();
      });
      return next.promise;
    },
    release(){
      const old=job;job=null;
      old?.paint?.cancel();
      if(bitmap)bitmap.width=0;
      bitmap=null;error=null;
    },
    draw(ctx,ratio){
      if(!bitmap)throw Error('PDF page is not ready');
      ctx.drawImage(bitmap,0,0,ctx.canvas?.width??position.width*ratio,ctx.canvas?.height??position.height*ratio);
    }
  };
}

// Prepare the whole viewport before replacing the mounted PDF. Recheck it
// after asynchronous painting and again if publication waits for silence.
export async function prepareViewport(views,windowRange,current,progress){
  while(current()){
    const {first=0,last=first}=windowRange(views.length);
    const visible=views.slice(first,last+1);
    for(const view of views)if(view.ready&&!visible.includes(view))view.release?.();
    const missing=visible.filter(view=>view.ready===false);
    if(!missing.length)return true;
    let done=visible.length-missing.length;
    progress?.(done,visible.length,true);
    await Promise.all(missing.map(async view=>{
      await view.load();
      if(progress&&current()&&view.ready)progress(++done,visible.length,true);
    }));
  }
  return false;
}

// Stage the whole revision offscreen. The synchronous view.draw() contract
// lets the surface repaint at any scroll position without a blank first frame.
export async function pdfViews(frame,dimensions,current,signal,inspect,previous,viewport){
  const {bytes,registered}=await frame.getPdf();
  if(!current())return;
  const {api,task}=await openPdf(bytes,frame.pool);
  let paint,retained=false;
  const pages=[],direct=frame.density!=null;
  const abort=()=>{paint?.cancel();};
  signal.addEventListener('abort',abort);
  try{
    // Even if another revision won during the dynamic import, observe
    // the loading promise before destroying its worker. PDF.js rejects
    // that promise on shutdown, independently of destroy()'s promise.
    const doc=await task.promise;
    if(!current())return;
    if(!doc.numPages)throw Error('PDF contains no pages');
    const views=[];
    let mapped=registered&&frame.pages.size===doc.numPages&&frame.layout.pages_total===doc.numPages;
    // Share the editor's 64 MP budget across all backing sheets.
    const density=Math.min(frame.density??3,Math.sqrt(64000000/(doc.numPages*W*H)));
    for(let number=1;number<=doc.numPages;number++){
      if(!current())return;
      const page=await doc.getPage(number);
      if(!current())return;
      const size=page.getViewport({scale:1});
      const box={page_width:size.width*SP_PER_BP,page_height:size.height*SP_PER_BP,lines:[]};
      mapped&&=matches(page,box,frame.pages.get(number)?.dl);
      const position=dimensions(box,number-1);
      if(inspect){
        await inspect(api,page,position);
        if(!current())return;
      }
      if(viewport){
        views.push(Object.assign(rasterPage(page,position,size,viewport.density),{dl:box}));
        continue;
      }
      const round=direct?Math.ceil:Math.floor;
      const width=Math.max(1,round(position.width*density));
      const height=Math.max(1,round(position.height*density));
      paint=paintPage(page,size,width,height,direct);
      const {bitmap}=paint;
      await paint.promise;
      paint=null;
      page.cleanup();
      if(direct)pages.push({page,size});
      const prior=previous?.[number-1];
      if(prior&&identical(prior,bitmap,position)){
        views.push(prior);
        continue;
      }
      const view={...position,dl:box,draw(ctx,sx,sy=sx){
        if(direct)ctx.drawImage(bitmap,0,0,ctx.canvas.width,ctx.canvas.height);
        else ctx.drawImage(bitmap,0,0,position.width*sx,position.height*sy);
      }};
      if(inspect)sheets.set(view,bitmap);
      views.push(view);
    }
    if(!current())return;
    if(mapped)for(const [i,view] of views.entries())view.dl=frame.pages.get(i+1).dl;
    if(viewport){
      const close=()=>{
        for(const view of views)view.release();
        void task.destroy().catch(()=>{});
      };
      if(!await prepareViewport(views,viewport.range,current)||!current())return;
      const cache=displayLifetime(close);
      for(const view of views)view.cache=cache;
      retained=true;
      return {views,mapped,close,retire:cache.retire};
    }
    if(!direct)return {views,mapped};
    // Only the current clean document is retained, never a probe. Visible
    // sheets may request a different pixel grid on zoom or display change.
    retained=true;
    return {views,mapped,refine(index,width,height){
      const base=sheets.get(views[index]);
      if(!retained||!base||base.width===width&&base.height===height)return;
      const {page,size}=pages[index];
      return paintPage(page,size,width,height,true);
    },release(){
      if(!retained)return;
      retained=false;
      pages.length=0;
      void task.destroy().catch(()=>{});
    }};
  }finally{
    signal.removeEventListener('abort',abort);
    if(!retained)await task.destroy();
  }
}
