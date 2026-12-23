const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

const server=createXeReferenceServer();
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=','base64');
const source=String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
\begin{figure}[H]
\centering
\includegraphics[width=0.6\textwidth]{figures/plot.png}
\caption{First}
\end{figure}
\begin{figure}[H]
\centering
\includegraphics[width=0.35\linewidth]{panel.png}
\caption{Second}
\end{figure}
\end{document}`;

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:900}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await openFileRibbon(page);
    await page.evaluate(async({source,pixel})=>{
      const root=await navigator.storage.getDirectory();
      const dir=await root.getDirectoryHandle('images-'+crypto.randomUUID(),{create:true});
      const put=async(path,data)=>{
        const parts=path.split('/');let folder=dir;
        for(const part of parts.slice(0,-1))folder=await folder.getDirectoryHandle(part,{create:true});
        const handle=await folder.getFileHandle(parts.at(-1),{create:true});
        const writable=await handle.createWritable();await writable.write(data);await writable.close();
      };
      await put('main.tex',source);
      const bytes=Uint8Array.from(atob(pixel),char=>char.charCodeAt(0));
      await put('figures/plot.png',bytes);
      await put('panel.png',bytes);
      window.showDirectoryPicker=async()=>dir;
    },{source,pixel:pixel.toString('base64')});
    await page.locator('#project-open').click();
    await page.waitForFunction(()=>document.querySelectorAll('.document-image[data-resource-state=ready]').length===2);
    const images=await page.evaluate(()=>{
      const width=document.querySelector('.ProseMirror').clientWidth;
      return [...document.querySelectorAll('.document-image')].map(dom=>({
        path:dom.querySelector('img')?.alt,
        frame:dom.querySelector('.document-image-frame').getBoundingClientRect().width,
        width,
        locateVisible:Boolean(dom.querySelector('.document-image-locate')?.getClientRects().length),
      }));
    });
    assert.deepEqual(images.map(image=>image.path),['figures/plot.png','panel.png']);
    assert.ok(images.every(image=>!image.locateVisible),'project images do not wait for manual locating');
    assert.ok(Math.abs(images[0].frame-images[0].width*0.6)<1.5,'width=\\textwidth fraction survives project open');
    assert.ok(Math.abs(images[1].frame-images[1].width*0.35)<1.5,'width=\\linewidth fraction survives project open');
    assert.deepEqual(errors,[]);
    console.log('PASS: project images resolve without locating and keep authored width parameters');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
