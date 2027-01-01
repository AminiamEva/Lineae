// Compare the actual unselected desktop paper, not its layout model, with
// an independent PDF.js print render of the exact exported revision.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {chromium} from 'playwright';
import {createXeHost} from '../scripts/folio-xe-host.mjs';
import {xeProbe} from '../apps/web/folio/xe-source.mjs';

const text=String.raw`\documentclass[11pt]{article}
\usepackage[paperwidth=386pt,paperheight=492pt,margin=28pt]{geometry}
\usepackage{amsmath,graphicx,xcolor}
\usepackage[fontset=fandol]{ctex}
\usepackage[colorlinks]{hyperref}
\begin{document}
\section{中文排版与 Hello}
Office --- efficient AVATAR. \textcolor{blue}{蓝色} T\kern-.15em eX. Inline $f(x)=\sqrt{1+x^2}$ ends.
\begin{enumerate}
\item First point.
\item 第二项。\begin{itemize}\item Inner $x_i$ after.\end{itemize}
\end{enumerate}
\begin{equation}\label{eq:first}
 \int_0^1 \frac{x^2}{1+x^2}\,dx=1-\frac{\pi}{4}
\end{equation}
\begin{tabular}{|c|r|}\hline
Alpha & 314 \\ \hline
中文 & $x^2$ \\ \hline
\end{tabular}

\noindent Last line. 参考\eqref{eq:first}。
\newpage
\noindent\textbf{Second page.} \rotatebox{20}{rotated} after.

\noindent\rule{135pt}{0.3pt} \fbox{Box}
Gap\ \ end.

\begin{center}Centre 中文 English.\end{center}
\end{document}`;
const allowed=new Set([text,xeProbe(text)]);
const host=createXeHost({trust:job=>job.source===text});
const server=spawn(process.execPath,['scripts/serve.mjs','apps/web','0'],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let browser;
try{
  const url=(await once(server.stdout,'data'))[0].toString().match(/http:\/\/127\.0\.0\.1:\d+\//)[0];
  browser=await chromium.launch();
  const page=await browser.newPage({viewport:{width:1340,height:1130},deviceScaleFactor:1.25});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let clean;
  await page.exposeFunction('invoke',async(cmd,args)=>{
    if(cmd==='native_tex_open'||cmd==='native_tex_update'){
      assert.ok(allowed.has(args.source));assert.equal(args.files.length,0);
      clean=args.source===text;
    }
    const result=await host.invoke(cmd,args);
    return result instanceof Uint8Array?[...result]:result;
  });
  await page.route(url+'fixture',route=>route.fulfill({contentType:'text/html',body:'<body></body>'}));
  await page.goto(url+'fixture');
  await page.evaluate(source=>{
    const el=document.createElement('iframe');
    el.style='display:block;border:0;width:100%;height:1080px';
    el.folioHost={
      data:{source,path:'main.tex',engine:'xe',embedded:true,view:'paper',name:'main.tex',zoom:90,marks:false,assets:new Map()},
      runtime:{invoke:window.invoke,windowOwner:'fixture'},
      ready(c){window.client=c;},state(s){window.latest=s;},
      sync(t){return t===source;},download(blob){window.exported=blob;}
    };
    el.src='/folio/index.html?inspect';
    document.body.append(el);
  },text);
  await page.waitForFunction(()=>window.latest?.phase==='converged'||window.latest?.phase==='error',null,{timeout:90000});
  const frame=page.frames().find(f=>f.url().endsWith('index.html?inspect'));
  assert.equal(await page.evaluate(()=>latest.phase),'converged',await frame.locator('#typesetter').getAttribute('title'));
  assert.ok(clean);
  const spaces=await frame.evaluate(()=>{
    const start=folio.model.source.indexOf('Gap')+3;
    return folio.layout.lines.flatMap(l=>l.cells).filter(c=>c.from===start||c.from===start+2).map(c=>c.width);
  });
  assert.equal(spaces.length,2);
  assert.ok(spaces.every(n=>n>0));
  await page.evaluate(()=>client.command('pdf'));
  await page.waitForFunction(()=>window.exported);
  const fresh=createXeHost({trust:job=>job.source===text});
  let reference;
  try{
    const ticket=await fresh.invoke('native_tex_open',{source:text,xeLayout:true});
    reference=await fresh.invoke('native_tex_render_pdf',{...ticket,xeEditing:false});
  }finally{await fresh.close();}
  const results=await frame.evaluate(async reference=>{
    const root=new URL('../vendor/pdfjs/',document.baseURI);
    const api=await import(new URL('legacy/build/pdf.mjs?v=4.10.38',root));
    const bytes=new Uint8Array(await parent.exported.arrayBuffer());
    const open=data=>api.getDocument({data,cMapUrl:new URL('cmaps/',root).href,cMapPacked:true,
      standardFontDataUrl:new URL('standard_fonts/',root).href,useSystemFonts:false,isEvalSupported:false,enableXfa:false});
    const task=open(bytes),control=open(reference);
    try{
      const pdf=await task.promise,print=await control.promise,results=[];
      if(pdf.numPages!==print.numPages)throw Error('export pagination differs from XeLaTeX');
      if(folio.layout.pages!==pdf.numPages||pdf.numPages<2)throw Error('page count');
      for(const zoom of [90,137,240,90]){
        if(zoom===137)parent.client.command('zoom',202);
        parent.client.command('zoom',zoom);
        for(let index=0;index<pdf.numPages;index++){
          const p=await pdf.getPage(index+1),size=p.getViewport({scale:1});
          const canvas=document.querySelector('#sheets').children[index];
          canvas.scrollIntoView({block:'center'});
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          await canvas.native?.paint?.promise;
          const {width,height}=canvas;
          const expected=document.createElement('canvas');
          expected.width=width;expected.height=height;
          const ctx=expected.getContext('2d',{willReadFrequently:true});
          await p.render({canvasContext:ctx,viewport:size,intent:'print',
            transform:[width/size.width,0,0,height/size.height,0,0]}).promise;
          const pixels=c=>new Uint32Array(c.getImageData(0,0,width,height).data.buffer);
          const a=pixels(ctx),b=pixels(canvas.getContext('2d'));
          let diff=0,ink=0;
          for(let k=0;k<a.length;k++){if(a[k]!==b[k])diff++;if(a[k]!==0xffffffff)ink++;}
          const original=await print.getPage(index+1),view=original.getViewport({scale:1});
          if(size.width!==view.width||size.height!==view.height)throw Error('page size');
          await original.render({canvasContext:ctx,viewport:view,intent:'print',
            transform:[width/view.width,0,0,height/view.height,0,0]}).promise;
          const c=pixels(ctx);
          let printDiff=0;
          for(let k=0;k<a.length;k++)if(c[k]!==a[k])printDiff++;
          results.push({zoom,page:index+1,width,height,ink,diff,printDiff});
        }
      }
      return results;
    }finally{await task.destroy();await control.destroy();}
  },reference);
  console.table(results);
  assert.deepEqual(errors,[]);
  assert.ok(results.every(r=>r.ink>100&&r.diff===0&&r.printDiff===0));
}finally{
  await browser?.close();await host.close();server.kill();
}
