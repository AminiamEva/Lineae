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

// Stage the whole revision offscreen. The synchronous view.draw() contract
// lets the surface repaint at any scroll position without a blank first frame.
export async function pdfViews(frame,dimensions,current,signal,inspect,previous){
  const {bytes,registered}=await frame.getPdf();
  if(!current())return;
  const {api,task}=await openPdf(bytes,frame.pool);
  let paint,retained=false;
  const pages=[],direct=frame.density!=null;
  const abort=()=>{paint?.cancel();};
  signal.addEventListener('abort',abort);
  try{
    if(!current())return;
    const doc=await task.promise;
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
      const view={...position,dl:box,draw(ctx,ratio){
        if(direct)ctx.drawImage(bitmap,0,0,ctx.canvas.width,ctx.canvas.height);
        else ctx.drawImage(bitmap,0,0,position.width*ratio,position.height*ratio);
      }};
      if(inspect)sheets.set(view,bitmap);
      views.push(view);
    }
    if(!current())return;
    if(mapped)for(const [i,view] of views.entries())view.dl=frame.pages.get(i+1).dl;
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
