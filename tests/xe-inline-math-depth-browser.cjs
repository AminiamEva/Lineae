const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');

const source=String.raw`\documentclass[a4paper,9pt]{scrartcl}
\usepackage[ngerman]{babel}
\usepackage[utf8]{inputenc}
\usepackage{amssymb,amsmath}
\usepackage{geometry}
\geometry{a4paper,left=18mm,right=18mm, top=2cm, bottom=2cm}
\begin{document}
\section{frac}
Lorem ipsum dolor sit amet.
\begin{itemize}
\item $\frac{1}{3}$ is less than $\frac{1}{3}$
\item $\frac{ab \cdot x^5 + x^2 + 2 \cdot x + 123}{t}$ is a really long fraction.
\item $\frac{ab \cdot x^5 + x^2 + 2 \cdot x + 123 + \frac{xyz}{\cos \alpha}}{t}$ is double fraction
\end{itemize}
\section{dfrac}
Lorem ipsum dolor sit amet.
\begin{itemize}
\item $\dfrac{1}{3}$ is less than $\dfrac{1}{3}$
\item $\dfrac{ab \cdot x^5 + x^2 + 2 \cdot x + 123}{t}$ is a really long fraction.
\item $\dfrac{ab \cdot x^5 + x^2 + 2 \cdot x + 123 + \dfrac{xyz}{\cos \alpha}}{t}$ is double fraction
\end{itemize}
\end{document}`;

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    const page=await browser.newPage({viewport:{width:1440,height:1200}});
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    await page.locator('input[type=file]').first().setInputFiles({name:'fractions.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.waitForFunction(()=>document.querySelector('.document-page')?.dataset.pageCount&&
      !document.querySelector('.document-page')?.dataset.paginationMeasuring,{timeout:30000});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForTimeout(600);
    const items=await page.evaluate(()=>[...document.querySelectorAll('.ProseMirror li p')].slice(0,6).map(p=>({
      tex:p.getAttribute('data-tex-paragraph'),
      strut:parseFloat(p.querySelector('.tex-line-strut')?.style.marginTop)||0,
      marginBottom:parseFloat(getComputedStyle(p.querySelector('math-field')).marginBottom)||0,
    })));
    assert.equal(items.length,6,'six inline-math list items render');
    for(const item of items)assert.equal(item.tex,'true','single-line math paragraphs keep TeX vertical layout');
    // The first item of the first list follows a plain paragraph whose depth fits
    // baselineskip; deeper fraction boxes push the following baselines down.
    assert.equal(items[0].strut,0);
    assert.ok(items[1].strut>5&&items[2].strut>items[1].strut&&items[3].tex==='true',
      'list 1 line struts grow with fraction height');
    assert.ok(items[4].marginBottom<-1&&items[5].marginBottom<-1,
      '\dfrac field boxes are constrained to their TeX descent '+items.map(item=>item.marginBottom));
    console.log('PASS XeLaTeX inline math vertical depth');
  }finally{
    await browser?.close();
    await new Promise(done=>server.close(done));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
