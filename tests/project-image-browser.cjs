const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {openFileRibbon,setIndentOnSave}=require('./workspace-ui-helpers.cjs');

const server=createXeReferenceServer();
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=','base64');
const source=String.raw`\documentclass{article}
\usepackage{graphicx}
\usepackage{float,subcaption}
\newcommand{\pairfig}[4]{%
\begin{figure}[H]
  \centering
  \begin{subfigure}[t]{0.38\textwidth}
    \centering
    \includegraphics[width=\textwidth]{#3}
    \caption{}
  \end{subfigure}\hfill
  \begin{subfigure}[t]{0.38\textwidth}
    \centering
    \includegraphics[width=\textwidth]{#4}
    \caption{}
  \end{subfigure}
  \caption{#2}
  \label{#1}
\end{figure}}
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

\pairfig{fig:pair}{Paired images}{figures/plot.png}{panel.png}

See Figure~\ref{fig:pair}.
\end{document}`;

(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:900}});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await openFileRibbon(page);
    await setIndentOnSave(page,false);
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
    await page.waitForFunction(()=>document.querySelectorAll('.document-image[data-resource-state=ready]').length===4);
    const images=await page.evaluate(()=>{
      const width=document.querySelector('.ProseMirror').clientWidth;
      return [...document.querySelectorAll('.document-image')].map(dom=>({
        path:dom.querySelector('img')?.alt,
        frame:dom.querySelector('.document-image-frame').getBoundingClientRect().width,
        width,
        locateVisible:Boolean(dom.querySelector('.document-image-locate')?.getClientRects().length),
      }));
    });
    assert.deepEqual(images.map(image=>image.path),['figures/plot.png','panel.png','figures/plot.png','panel.png']);
    const group=page.locator('.ProseMirror .document-subfigures[data-raw]');
    assert.equal(await group.locator('.document-subfigures-caption .document-caption-text').textContent(),'Paired images');
    assert.equal(await group.locator('.document-subfigures-caption .document-caption-label').getAttribute('data-caption-value'),'3');
    assert.deepEqual(await group.locator('.document-image').evaluateAll(nodes=>nodes.map(n=>n.dataset.subfigureNumber)),['a','b']);
    assert.equal(await group.locator('[contenteditable=true]').count(),0);
    assert.ok(images.slice(2).every(image=>Math.abs(image.frame-image.width*0.38)<1.5));
    assert.ok(images.every(image=>!image.locateVisible),'project images do not wait for manual locating');
    assert.ok(Math.abs(images[0].frame-images[0].width*0.6)<1.5,'width=\\textwidth fraction survives project open');
    assert.ok(Math.abs(images[1].frame-images[1].width*0.35)<1.5,'width=\\linewidth fraction survives project open');
    assert.equal(await page.locator('[data-ref-view="fig:pair"]').innerText(),'3');
    const original=JSON.parse(await group.getAttribute('data-raw-source'));
    assert.equal(original.trim(),source.split('\n').find(line=>line.startsWith('\\pairfig{')));
    await group.dblclick();
    const dialog=page.locator('dialog#macro-arguments[open]');
    await dialog.locator('textarea').nth(1).fill('Revised');
    await dialog.locator('button[type=submit]').click();
    await group.filter({hasText:'Revised'}).waitFor();
    assert.equal(JSON.parse(await group.getAttribute('data-raw-source')),original.replace('Paired images','Revised'));
    await page.keyboard.press('ControlOrMeta+z');
    await group.filter({hasText:'Paired images'}).waitFor();
    assert.equal(JSON.parse(await group.getAttribute('data-raw-source')),original);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await group.filter({hasText:'Revised'}).waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(()=>document.querySelector('#project-explorer > [role=status]').textContent==='Saved');
    const saved=await page.evaluate(async()=>{
      const dir=await window.showDirectoryPicker();
      return (await (await dir.getFileHandle('main.tex')).getFile()).text();
    });
    assert.equal(saved,source.replace('Paired images','Revised'));
    assert.deepEqual(errors,[]);
    console.log('PASS: project images resolve without locating and keep authored width parameters');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
