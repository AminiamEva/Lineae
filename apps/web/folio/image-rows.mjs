import {placedRow,placedRowIndex} from '../src/typesetting/rtex/placed-rows.mjs';
import {registeredRasterHits} from '../src/typesetting/rtex/raster-assets.mjs';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';

// A private view for paragraphFrame, never supplied to the painter. Use
// the PDF matrix for placement: the raw raster op carries its natural
// dimensions, sometimes wider than the entire page. The paragraph mapper
// must still prove the complete sequence of text, formulas and pictures.
export function pictureRows(place,pages,pictures,pictureRect,wrap,rasterPath){
  const overlays=new Map(),boxes=new Map();
  for(const f of place.fragments??[]){
    const dl=pages.get(f.page)?.dl;
    if(!dl||f.approximate||f.xs?.length!==f.last_line-f.first_line+1||f.baselines?.length!==f.xs.length)return;
    for(const [i,x] of f.xs.entries()){
      const record=placedRow(placedRowIndex(dl),x,f.baselines[i]);
      if(!record)return;
      const {line,index}=record;
      if(!line.items.some(item=>item[0]==='i'))continue;
      if(wrap&&(f!==place.fragments[0]||i!==0))return;
      const hits=registeredRasterHits({lines:[line],images_info:dl.images_info},()=>true);
      const items=[];
      let n=0,depth=0;
      for(const item of line.items){
        if(item[0]==='M'){
          if(item[1]==='save')depth++;
          if(item[1]==='restore')depth--;
          if(!depth&&item[1]==='set')return;
        }else if(item[0]==='i'){
          const hit=hits[n++],node=pictures[boxes.size];
          if(!node||!hit||rasterPath(node.path)!==hit.path)return;
          const [row]=pictureRect(node,f.page,line,hit);
          if(!row)return;
          boxes.set(node,row.cells[0]);
          const left=row.x/CSS_PER_SP,width=row.width/CSS_PER_SP;
          if(wrap){
            const l=left+width<=line.x,r=left>=line.x+line.w;
            if(node.wrapSide==='l'?!l:node.wrapSide==='r'?!r:!l&&!r)return;
            items.push(['i',item[1],left,row.y/CSS_PER_SP,width,row.height/CSS_PER_SP]);
          }else items.push(['g',0,0xfffc,0,left,line.y,width]);
        }else{
          if(depth&&item[0]!=='c')return;
          items.push(item);
        }
      }
      if(depth||n!==hits.length)return;
      if(!overlays.has(f.page))overlays.set(f.page,new Map());
      overlays.get(f.page).set(index,{line:{...line,items}});
    }
  }
  if(boxes.size===pictures.length)return {update:place,pages:overlays,boxes};
}
