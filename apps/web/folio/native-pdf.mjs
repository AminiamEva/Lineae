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

// Stage the whole revision offscreen. The synchronous view.draw() contract
// lets the surface repaint at any scroll position without a blank first frame.
export async function pdfViews(frame,dimensions,current,signal){
  const {bytes,registered}=await frame.getPdf();
  if(!current())return;
  const task=await openPdf(bytes);
  let paint;
  const abort=()=>{paint?.cancel();};
  signal.addEventListener('abort',abort);
  try{
    if(!current())return;
    const doc=await task.promise;
    if(!doc.numPages)throw Error('PDF contains no pages');
    const views=[];
    let mapped=registered&&frame.pages.size===doc.numPages&&frame.layout.pages_total===doc.numPages;
    // Share the editor's 64 MP budget across all backing sheets.
    const density=Math.min(3,Math.sqrt(64000000/(doc.numPages*W*H)));
    for(let number=1;number<=doc.numPages;number++){
      if(!current())return;
      const page=await doc.getPage(number);
      if(!current())return;
      const size=page.getViewport({scale:1});
      const box={page_width:size.width*SP_PER_BP,page_height:size.height*SP_PER_BP,lines:[]};
      mapped&&=matches(page,box,frame.pages.get(number)?.dl);
      const position=dimensions(box,number-1);
      const width=Math.max(1,Math.floor(position.width*density));
      const height=Math.max(1,Math.floor(position.height*density));
      const bitmap=pdfBuffer(width,height);
      paint=page.render({canvasContext:bitmap.getContext('2d',{willReadFrequently:true}),viewport:size,
        transform:[width/size.width,0,0,height/size.height,0,0],intent:'print',annotationMode:0});
      await paint.promise;
      paint=null;
      page.cleanup();
      views.push({...position,dl:box,draw(ctx,ratio){
        ctx.drawImage(bitmap,0,0,position.width*ratio,position.height*ratio);
      }});
    }
    if(!current())return;
    if(mapped)for(const [i,view] of views.entries())view.dl=frame.pages.get(i+1).dl;
    return {views,mapped};
  }finally{
    signal.removeEventListener('abort',abort);
    await task.destroy();
  }
}
