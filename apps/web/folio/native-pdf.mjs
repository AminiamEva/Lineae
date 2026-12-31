import {displayLifetime} from './native-residency.mjs';
import {pdfBuffer} from '../src/typesetting/rtex/pdf.mjs';
import {SP_PER_BP} from '../src/typesetting/rtex/page-pixels.mjs';
import {W,H} from './layout.mjs';

// Folio lives one level below the editor's staged vendor directory.
async function openPdf(bytes){
  const base=new URL('../vendor/pdfjs/',document.baseURI);
  const api=await import(new URL('legacy/build/pdf.mjs?v=4.10.38',base).href);
  api.GlobalWorkerOptions.workerSrc=new URL('legacy/build/pdf.worker.mjs?v=4.10.38',base).href;
  return api.getDocument({data:bytes,cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',base).href,
    useSystemFonts:false,isEvalSupported:false,enableXfa:false});
}

// A clean export can have a different origin, line breaks or pagination.
// Only the registered layout and a matching, untransformed PDF page box
// can carry editor coordinates. Allow PDF writer rounding of 0.001 bp.
function matches(page,size,dl){
  return page.rotate===0&&page.userUnit===1&&page.view[0]===0&&page.view[1]===0&&
    Array.isArray(dl?.lines)&&Math.abs(dl.page_width-size.page_width)<=66&&
    Math.abs(dl.page_height-size.page_height)<=66;
}

// One task per resident page. A late completion must not replace a
// bitmap requested after scrolling back to this page.
export function rasterPage(page,position,size,density,buffer=pdfBuffer){
  let bitmap,job,error;
  const width=Math.max(1,Math.floor(position.width*density));
  const height=Math.max(1,Math.floor(position.height*density));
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
      ctx.drawImage(bitmap,0,0,position.width*ratio,position.height*ratio);
    }
  };
}

// Prepare the whole viewport before replacing the mounted PDF. Recheck it
// after asynchronous painting and again if publication waits for silence.
export async function prepareViewport(views,windowRange,current,progress){
  while(current()){
    const {first=0,last=first}=windowRange(views.length);
    const visible=views.slice(first,last+1);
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

export async function pdfViews(frame,dimensions,current,signal,windowRange,progress){
  const {bytes,registered}=await frame.getPdf();
  if(!current())return;
  const task=await openPdf(bytes);
  const views=[];
  let retained=false,closed=false;
  const close=()=>{
    if(closed)return;
    closed=true;
    for(const view of views)view.release();
    void task.destroy().catch(()=>{});
  };
  signal.addEventListener('abort',close);
  try{
    if(!current())return;
    const doc=await task.promise;
    if(!doc.numPages)throw Error('PDF contains no pages');
    let mapped=registered&&frame.pages.size===doc.numPages&&frame.layout.pages_total===doc.numPages;
    const density=Math.min(3,Math.sqrt(64000000/(doc.numPages*W*H)));
    // Batch page-tree reads without queueing the whole document on the worker.
    for(let start=0;start<doc.numPages;start+=16){
      const count=Math.min(16,doc.numPages-start);
      const batch=await Promise.all(Array.from({length:count},(_,i)=>doc.getPage(start+i+1)));
      if(!current())return;
      for(const page of batch){
        const number=views.length+1;
        const size=page.getViewport({scale:1});
        const box={page_width:size.width*SP_PER_BP,page_height:size.height*SP_PER_BP,lines:[]};
        mapped&&=matches(page,box,frame.pages.get(number)?.dl);
        const view=rasterPage(page,dimensions(box,number-1),size,density);
        view.dl=box;
        views.push(view);
        progress?.(views.length,doc.numPages);
      }
    }
    if(mapped)for(const [i,view] of views.entries())view.dl=frame.pages.get(i+1).dl;
    await prepareViewport(views,windowRange,()=>current()&&!closed,progress);
    if(!current()||closed)return;
    // A formula or pointer gesture can pin the displayed revision after
    // its successor is computed. Retire that PDF only after the swap.
    const cache=displayLifetime(close);
    for(const view of views)view.cache=cache;
    retained=true;
    return {views,mapped,close,retire:cache.retire};
  }finally{
    signal.removeEventListener('abort',close);
    if(!retained)close();
  }
}
