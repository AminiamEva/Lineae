import {placedRowIndex,placedRow} from './placed-rows.mjs';
import {pdfjs} from './pdf.mjs';

// Never substitute a nearby row. Source spans, placements, page geometry and
// the captured PDF must all describe the same converged revision.
export function sourceOnlyRegions(event,pages,owners){
  const regions=new Map();
  for(const place of event.placements??[]){
    const element=owners.get(place.par_id)?.element;
    if(!element?.querySelector(':scope > .lua-atom-proof')||element.querySelector('[data-picture-editable]'))continue;
    const boxes=[];
    for(const fragment of place.fragments??[]){
      const dl=pages.get(fragment.page)?.dl;
      const count=fragment.last_line-fragment.first_line+1;
      if(!dl||fragment.approximate||count<=0||fragment.xs?.length!==count||fragment.baselines?.length!==count){boxes.length=0;break;}
      const rows=placedRowIndex(dl);
      let box;
      const lines=[];
      for(let i=0;i<count;i++){
        const line=placedRow(rows,fragment.xs[i],fragment.baselines[i])?.line;
        if(!line || !(dl.page_width>0 && dl.page_height>0)){box=null;break;}
        lines.push(line);
        const x=line.x/dl.page_width,y=(line.y-line.h)/dl.page_height;
        const right=(line.x+line.w)/dl.page_width,bottom=(line.y+line.d)/dl.page_height;
        box=box?{x:Math.min(box.x,x),y:Math.min(box.y,y),right:Math.max(box.right,right),bottom:Math.max(box.bottom,bottom)}:{x,y,right,bottom};
      }
      if(!box||!(box.right>box.x&&box.bottom>box.y)){boxes.length=0;break;}
      boxes.push({...box,page:fragment.page,lines,dl});
    }
    if(boxes.length)regions.set(element,boxes);
  }
  return regions;
}

export async function paintSourceOnly(regions,bytes,current,zoom){
  const {api,base}=await pdfjs();
  if(!current())return;
  const task=api.getDocument({data:new Uint8Array(bytes),cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',base).href,useSystemFonts:false,isEvalSupported:false,enableXfa:false});
  try{
    const pdf=await task.promise;
    for(const [element,boxes] of regions){
      const surfaces=[];
      for(const box of boxes){
        if(!current()||!element.isConnected)return;
        const page=await pdf.getPage(box.page);
        const ratio=Math.max(1,zoom*(window.devicePixelRatio||1));
        const size=page.getViewport({scale:96/72});
        const width=(box.right-box.x)*size.width,height=(box.bottom-box.y)*size.height;
        const canvas=document.createElement('canvas');
        if(width*ratio>16384||height*ratio>16384||width*height*ratio*ratio>32000000)break;
        canvas.width=Math.ceil(width*ratio);canvas.height=Math.ceil(height*ratio);
        canvas.style.width=width+'px';
        await page.render({canvasContext:canvas.getContext('2d'),viewport:page.getViewport({scale:96/72*ratio}),
          transform:[1,0,0,1,-ratio*box.x*size.width,-ratio*box.y*size.height],annotationMode:0}).promise;
        surfaces.push(canvas);
      }
      if(current()&&element.isConnected&&surfaces.length===boxes.length){
        element.querySelector(':scope > .lua-atom-proof').replaceChildren(...surfaces);
        element.dataset.proofReady='';
      }
    }
  }finally{await task.destroy();}
}
