import {openPdf,pdfViews} from './native-pdf.mjs';
import {assemble,dimensions} from './native-layout.mjs';
import {xePage} from './xe-geometry.mjs';
import {xeRows} from './xe-rows.mjs';

async function readPage(api,page){
  try{return await xePage(api,page);}
  catch{return undefined;} // Unsupported positioning must not suppress clean PDF ink.
}

async function readProbe(bytes,count,current){
  if(!bytes||!current())return [];
  const {api,task}=await openPdf(bytes);
  try{
    const pdf=await task.promise,observed=[];
    if(pdf.numPages!==count)return [];
    for(let i=1;i<=count&&current();i++){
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
  async function accept(frame,m,fontSize){
    const {source,revision}=frame;
    const current=()=>!closed&&frame.isCurrent()&&m.revision===revision&&m.source===source;
    if(!current())return;
    pending?.abort();
    const controller=pending=new AbortController();
    const clean=[];
    const result=await pdfViews({getPdf:()=>({bytes:frame.bytes,registered:false})},
      dimensions,current,controller.signal,async(api,page)=>{
        if(frame.observed)clean.push(await readPage(api,page));
      },previous);
    if(!result||!current())return;
    const {views}=result;
    const observed=await readProbe(frame.observed,views.length,current).catch(()=>[]);
    if(!current())return;
    const {lines,targets}=xeRows(source,m.doc,views,clean,observed);
    const layout=assemble(source,m.doc,lines,views,'converged',revision,fontSize);
    previous=views;
    return {...layout,targets,xe:true,pdfBacked:true};
  }
  return {accept,close(){closed=true;pending?.abort();previous=null;}};
}
