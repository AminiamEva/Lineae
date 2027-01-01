import {openPdf,pdfViews} from './native-pdf.mjs';
import {assemble,dimensions} from './native-layout.mjs';
import {xePage} from './xe-geometry.mjs';
import {xeRows} from './xe-rows.mjs';
import {xeLiveLayout} from './xe-live.mjs';

async function readPage(api,page){
  try{return await xePage(api,page);}
  catch{return undefined;} // Unsupported positioning must not suppress clean PDF ink.
}

async function readProbe(bytes,current,pool){
  if(!bytes||!current())return [];
  const {api,task}=await openPdf(bytes,pool);
  try{
    const pdf=await task.promise,observed=[];
    for(let i=1;i<=pdf.numPages&&current();i++){
      const page=await pdf.getPage(i);
      observed.push(await readPage(api,page));
      page.cleanup();
    }
    return observed;
  }finally{await task.destroy();}
}

// A paper revision is one publication. No observation page can become
// visible, supply pixels for export or install hits on another revision.
export function createXeLayout(){
  let pending,closed=false,previous;
  const live=xeLiveLayout();
  const pool={};
  async function accept(frame,m,fontSize,density=1.5){
    const {source,revision}=frame;
    const current=()=>!closed&&frame.isCurrent()&&m.revision===revision&&m.source===source;
    if(!current())return;
    if(frame.page)return live.accept(frame,m,fontSize,current);
    pending?.abort();
    const controller=pending=new AbortController();
    const clean=[];
    const [result,observed]=await Promise.all([pdfViews({pool,density,getPdf:()=>({bytes:frame.bytes,registered:false})},
      dimensions,current,controller.signal,async(api,page)=>{
        if(frame.observed)clean.push(await readPage(api,page));
      },previous?.views),readProbe(frame.observed,current,pool).catch(()=>[])]);
    if(!result)return;
    try{
      if(!current())return;
      const {views,refine}=result;
      const {lines,targets}=xeRows(source,m.doc,views,clean,observed);
      const layout=assemble(source,m.doc,lines,views,'converged',revision,fontSize);
      // An editable argument can be printed inside an opaque wrapper.
      // The exact argument ink takes priority over the outer object's box.
      for(const line of lines)if(line.part.argument)layout.areas.unshift(line);
      frame.pageCount?.(views.length);
      live.confirm(frame,layout,clean,observed);
      previous?.release();
      previous=result;
      return {...layout,refine,targets,xe:true,pdfBacked:true};
    }finally{if(previous!==result)result.release();}
  }
  return {accept,close(){
    closed=true;pending?.abort();previous?.release();previous=null;live.close();
    pool.closed=true;pool.worker?.destroy();
  }};
}
