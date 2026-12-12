const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {readFile}=require('node:fs/promises');
const {resolve,extname,sep}=require('node:path');
const assert=require('node:assert/strict');
const {chooseEngine}=require('./workspace-ui-helpers.cjs');

const root=resolve('apps/web');
const server=createServer(async(request,response)=>{
  const path=resolve(root,'.'+new URL(request.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));
  if(!path.startsWith(root+sep))return response.writeHead(403).end();
  try{
    response.setHeader('Content-Type',{'.js':'text/javascript','.mjs':'text/javascript',
      '.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[extname(path)]??'application/octet-stream');
    response.end(await readFile(path));
  }catch{response.writeHead(404).end();}
});

const spanningSource=String.raw`\documentclass[twocolumn]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage{stfloats}
\usepackage{placeins}
\begin{document}
First paragraph before the spanning floats. Alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha alpha.
\begin{figure*}[t]
\centering
\includegraphics[width=3cm]{unit.png}
\caption{WIDETOP}\label{fig:widetop}
\end{figure*}
\newpage
Second column paragraph. Beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta beta.
\newpage
\begin{figure*}[b]
\centering
\includegraphics[width=3cm]{unit.png}
\caption{WIDEBOTTOM}\label{fig:widebottom}
\end{figure*}
Third paragraph above the bottom spanning float. Gamma gamma gamma gamma gamma gamma gamma gamma gamma gamma gamma gamma gamma.
\FloatBarrier
After the barrier. \ref{fig:widetop} and \ref{fig:widebottom}.
\end{document}
`;

const dpfloatSource=String.raw`\documentclass[twoside]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage{dpfloat}
\begin{document}
Intro page.
\begin{figure}[p]
\begin{leftfullpage}
\centering\includegraphics[width=3cm]{unit.png}
\caption{LEFTFULL}\label{fig:leftfull}
\end{leftfullpage}
\end{figure}
\begin{figure}[p]
\begin{fullpage}
\centering\includegraphics[width=3cm]{unit.png}
\caption{RIGHTFULL}\label{fig:rightfull}
\end{fullpage}
\end{figure}
After the spread. See \pageref{fig:leftfull} and \pageref{fig:rightfull}.
\end{document}
`;

async function load(page,name,body){
  await page.locator('input[type=file]').first().setInputFiles({
    name,mimeType:'text/plain',buffer:Buffer.from(body),
  });
  await page.waitForFunction(()=>document.querySelector('.ProseMirror')?.childElementCount>0,
    null,{timeout:30000});
  await chooseEngine(page,'xelatex');
  await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.engine==='xelatex'||
    document.querySelector('.ProseMirror')?.dataset.paragraphProfile==='xelatex',null,{timeout:30000});
  await page.waitForTimeout(1600);
}

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  try{
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await page.waitForTimeout(600);
    await chooseEngine(page,'xelatex');

    await load(page,'spanning.tex',spanningSource);
    const spanning=await page.evaluate(()=>{
      const documentPage=document.querySelector('.document-page');
      const sheets=[...document.querySelectorAll('.document-sheet')];
      const rect=documentPage.getBoundingClientRect();
      const zoom=rect.width/documentPage.offsetWidth;
      const gap=Number.parseFloat(getComputedStyle(documentPage).getPropertyValue('--page-gap'))||0;
      const pitch=sheets.length>1
        ?(sheets[1].getBoundingClientRect().top-sheets[0].getBoundingClientRect().top)/zoom
        :sheets[0].getBoundingClientRect().height/zoom+gap;
      const column=(document.querySelector('.ProseMirror p')?.getBoundingClientRect().width/zoom)||0;
      const figures=[...document.querySelectorAll('.document-image[data-float-environment]')].map(element=>{
        const box=element.getBoundingClientRect();
        const page=Math.floor(((box.top-rect.top)/zoom+.01)/pitch);
        return {text:element.textContent.replace(/\s+/g,' ').trim(),
          page,y:(box.top-rect.top)/zoom-page*pitch,x:(box.left-rect.left)/zoom,
          width:box.width/zoom,height:box.height/zoom};
      });
      return {
        pageCount:Number(documentPage.dataset.pageCount),
        convergence:documentPage.dataset.floatConvergence,
        columnShipout:documentPage.hasAttribute('data-column-shipout'),
        sheetHeight:sheets[0].getBoundingClientRect().height/zoom,
        sheetPages:sheets.map(sheet=>sheet.dataset.floatPage==='true'),
        column,figures,
      };
    });
    assert.equal(spanning.convergence,'stable');
    assert.equal(spanning.columnShipout,true);
    assert.ok(spanning.pageCount>=2);
    const top=spanning.figures.find(figure=>figure.text.includes('WIDETOP'));
    const bottom=spanning.figures.find(figure=>figure.text.includes('WIDEBOTTOM'));
    assert.ok(top&&bottom,'both spanning figures are rendered');
    assert.ok(top.width>spanning.column*1.5,`spanning float width ${top.width} > column ${spanning.column}`);
    assert.ok(bottom.width>spanning.column*1.5);
    assert.equal(top.page,bottom.page,'top and bottom spanning queues share the page');
    assert.ok(top.y<spanning.sheetHeight*.5,'the top spanning float stays at the page top');
    assert.ok(bottom.y>spanning.sheetHeight*.5,'the bottom spanning float stays at the page bottom');
    assert.ok(bottom.y>top.y);

    await load(page,'dpfloat.tex',dpfloatSource);
    const facing=await page.evaluate(()=>{
      const documentPage=document.querySelector('.document-page');
      const sheets=[...document.querySelectorAll('.document-sheet')];
      const rect=documentPage.getBoundingClientRect();
      const zoom=rect.width/documentPage.offsetWidth;
      const gap=Number.parseFloat(getComputedStyle(documentPage).getPropertyValue('--page-gap'))||0;
      const pitch=sheets.length>1
        ?(sheets[1].getBoundingClientRect().top-sheets[0].getBoundingClientRect().top)/zoom
        :sheets[0].getBoundingClientRect().height/zoom+gap;
      return [...document.querySelectorAll('[data-raw]')].flatMap(element=>{
        const text=element.textContent??'';
        if(!/LEFTFULL|RIGHTFULL/.test(text))return [];
        const box=element.getBoundingClientRect();
        return [{text:text.includes('LEFTFULL')?'LEFTFULL':'RIGHTFULL',
          page:Math.floor(((box.top-rect.top)/zoom+.01)/pitch)}];
      });
    });
    const left=facing.find(item=>item.text==='LEFTFULL');
    const right=facing.find(item=>item.text==='RIGHTFULL');
    assert.ok(left&&right,'both dpfloat raw floats reach the output routine');
    assert.equal((left.page+1)%2,0,'leftfullpage is on an even page');
    assert.equal(right.page,left.page+1,'fullpage follows on the facing page');
    assert.deepEqual(errors,[]);
    console.log('PASS Block 2E Step 8 double-column spanning queues, placeins barrier and dpfloat facing browser check');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{
  console.error(error);
  process.exitCode=1;
  server.close();
});
