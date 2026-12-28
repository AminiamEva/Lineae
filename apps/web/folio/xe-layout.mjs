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
  async function accept(frame,m,fontSize){
    const {source,revision}=frame;
    const current=()=>!closed&&frame.isCurrent()&&m.revision===revision&&m.source===source;
    if(!current())return;
    if(frame.page)return live.accept(frame,m,fontSize,current);
    pending?.abort();
    const controller=pending=new AbortController();
    const clean=[];
    const [result,observed]=await Promise.all([pdfViews({pool,getPdf:()=>({bytes:frame.bytes,registered:false})},
      dimensions,current,controller.signal,async(api,page)=>{
        if(frame.observed)clean.push(await readPage(api,page));
      },previous),readProbe(frame.observed,current,pool).catch(()=>[])]);
    if(!result||!current())return;
    const {views}=result;
    const {lines,targets}=xeRows(source,m.doc,views,clean,observed);
    const layout=assemble(source,m.doc,lines,views,'converged',revision,fontSize);
    frame.pageCount?.(views.length);
    if(views.length===1)live.confirm(frame,views[0],clean[0],observed[0]);
    previous=views;
    return {...layout,targets,xe:true,pdfBacked:true};
  }
  return {accept,close(){
    closed=true;pending?.abort();previous=null;live.close();
    pool.closed=true;pool.worker?.destroy();
  }};
}
