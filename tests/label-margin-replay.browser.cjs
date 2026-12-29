const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const server=createXeReferenceServer();
const source=String.raw`% !TEX program = xelatex
\documentclass{article}
\usepackage{amsmath,ctex,geometry}
\geometry{margin=24mm}
\begin{document}
\section{实验记录}
\begin{enumerate}
\item 测量起始位置。
\item 记录相邻读数。\label{step:second}
\item First\label{very-long-key-for-the-left-margin}
\begin{itemize}
\item Next\label{inner}
\begin{enumerate}
\item Last\label{nested}
\end{enumerate}
\end{itemize}
\end{enumerate}

\begin{tabular}{ll}
a & b \label{tab:cell} \\
\end{tabular}

Plain\label{simple}.

见步骤\ref{step:second}。
\end{document}`;
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1400,height:955}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(5000);
    await page.goto(process.env.URL_TEST||'http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
    await page.locator('#file').setInputFiles({name:'labels.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const paper=page.locator('.ProseMirror').first(),marks=page.locator('.rb-marks').first();
    await paper.locator('[data-label-view=simple]').waitFor();
    const settle=()=>page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    });
    for(const [percent,enabled] of [[100,true],[125,true],[85,false],[100,true]]){
      if((await marks.getAttribute('aria-pressed')==='true')!==enabled)await marks.click();
      await page.locator('#document-zoom').evaluate((input,value)=>{
        input.value=String(value);
        input.dispatchEvent(new Event('input',{bubbles:true}));
      },percent);
      await settle();
      const metrics=await paper.evaluate(root=>{
        const left=root.getBoundingClientRect().left;
        const sheet=root.closest('.document-page');
        const {left:edge,width}=sheet.getBoundingClientRect();
        const scale=width/sheet.offsetWidth;
        // WebKit reports CSS-zoomed boxes in local pixels, but hit tests use viewport pixels.
        const toViewport=(parseFloat(sheet.style.zoom)||1)/scale;
        const hints=[...sheet.querySelectorAll('[data-structure-marker]')].map(e=>e.getBoundingClientRect());
        return [...root.querySelectorAll('.label-node')].map(label=>{
          const r=label.getBoundingClientRect();
          const mark=hints.find(m=>m.bottom>r.top&&m.top<r.bottom);
          const item=label.closest('li');
          const style=item&&getComputedStyle(item,'::before');
          const marker=item&&item.getBoundingClientRect().right-(parseFloat(style.right)+parseFloat(style.width))*scale;
          return {key:label.dataset.labelView,edge,left,scale,x:r.left,right:r.right,mark:mark?.left,marker,
            hit:document.elementFromPoint((r.x+r.width/2)*toViewport,(r.y+r.height/2)*toViewport)===label,
            tooltip:label.dataset.tooltip,rows:r.height/scale/(parseFloat(getComputedStyle(label).lineHeight)||r.height)};
        });
      });
      assert.equal(metrics.length,6);
      for(const m of metrics){
        assert.ok(m.edge<=m.x&&m.right<m.left&&m.rows<1.1,JSON.stringify(m));
        assert.ok(m.hit&&m.tooltip.includes(m.key),JSON.stringify(m));
        if(m.marker!==null){
          assert.ok(m.right+2<=m.marker,JSON.stringify(m));
          if(enabled)assert.ok(m.right+2<=m.mark,JSON.stringify(m));
          else assert.equal(m.mark,undefined);
        }
      }
      assert.equal(await paper.locator('.ref-node').textContent(),'2');
      console.log('PASS',percent,enabled,metrics.map(m=>[m.key,Math.round(m.x),Math.round(m.right)]));
    }
    for(const key of ['simple','step:second','inner','nested','tab:cell']){
      await paper.locator('[data-label-view="'+key+'"]').click();
      assert.deepEqual(await paper.evaluate(el=>{
        const node=el.editor.state.selection.node;
        return [node?.type.name,node?.attrs.key];
      }),['label',key]);
    }
    const line=await paper.locator('[data-label-view=simple]').boundingBox();
    const edge=await page.locator('.document-page').first().boundingBox();
    await page.mouse.click(edge.x+4,line.y+line.height/2);
    assert.equal(await paper.evaluate(el=>{
      const {doc,selection}=el.editor.state;
      return doc.textBetween(selection.from,selection.to);
    }),'Plain.');
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await page.locator('.tex-code .cm-content').first().evaluate(el=>el.cmView.view.state.doc.toString()),source);
    assert.deepEqual(errors,[]);
    console.log('PASS: label nodes, line selection and source');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
