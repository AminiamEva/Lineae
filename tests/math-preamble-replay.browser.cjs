const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const server=createXeReferenceServer();
const source=String.raw`\documentclass{article}
\newif\ifdraft
\usepackage% AMS
[fleqn,leqno]{amsmath}
\setlength\arraycolsep{16pt}
\setlength{\jot}% height
{12pt}
\setlength{\mathindent}{46pt}
\def\unused{\usepackage[reqno]{amsmath}\setlength{\mathindent}{1pt}}
\begin{document}
Example.
\begin{equation}
\begin{pmatrix}a&b\\c&d\end{pmatrix}
\end{equation}
\begin{align}
a&=b\tag{A% ignored
B}\label{x}\\[18pt]
c&=d\label{y}
\end{align}
\begin{equation*}q=0\tag{T}\label{star}\end{equation*}
See \ref{x}, \ref{y}, \ref{star}.
\end{document}`;
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:980}});
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    await page.locator('#file').setInputFiles({name:'spacing.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror math-field')]
      .filter(f=>f.shadowRoot?.querySelector('.ML__base')).length===3);
    const metrics=await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const [matrix,align]=document.querySelectorAll('.ProseMirror .math-display');
      const formula=matrix.querySelector('math-field').shadowRoot.querySelector('.ML__base').getBoundingClientRect();
      const tags=[...align.querySelectorAll('.math-equation-numbers>span')].map(n=>n.getBoundingClientRect());
      const cells=[...align.querySelector('math-field').shadowRoot.querySelectorAll('.ML__base span')]
        .filter(n=>/^[ac]$/.test(n.textContent)&&!n.childElementCount).map(n=>n.getBoundingClientRect());
      return {width:formula.width,indent:formula.left-matrix.getBoundingClientRect().left,
        left:tags[0].right<align.getBoundingClientRect().left+60,
        gap:cells[1].top-cells[0].top,numberGap:tags[1].top-tags[0].top,
        refs:[...document.querySelectorAll('.ProseMirror .ref-node')].map(n=>n.textContent)};
    });
    console.log(metrics);
    assert.ok(Math.abs(metrics.gap-metrics.numberGap)<1);
    assert.ok(Math.abs(metrics.gap-42*96/72.27)<1);
    assert.ok(Math.abs(metrics.width-75.98)<1);
    assert.ok(Math.abs(metrics.indent-46*96/72.27)<1);
    assert.ok(metrics.left);
    assert.deepEqual(metrics.refs,['AB','2','T']);
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await page.locator('.tex-code .cm-content').evaluate(e=>e.cmView.view.state.doc.toString()),source);
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
