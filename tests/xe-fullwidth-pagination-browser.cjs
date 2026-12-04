const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openXeReference}=require('./xe-reference-page.cjs');

async function verifyFullwidth(url='http://127.0.0.1:8000/'){
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1400,height:1050}});
    await openXeReference(page,url);
    const lines=Array.from({length:70},(_,i)=>`Word${String(i+1).padStart(2,'0')} sample.`).join('\\\\\n');
    const source=String.raw`\documentclass[twoside]{article}
\usepackage{fullwidth}
\begin{document}
Before.

\begin{fullwidth}[innermargin=15pt,outermargin=40pt,splittopskip=15pt,splitbottomskip=6pt]
${lines}
\end{fullwidth}

After.
\end{document}`;
    await page.locator('input[type=file]').first().setInputFiles({name:'fullwidth.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const paper=page.locator('.document-page[data-page-count="2"]');
    await paper.waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const words=await paper.evaluate(root=>{
      const sheets=[...root.querySelectorAll('.document-sheet')].map(sheet=>sheet.getBoundingClientRect());
      const text=root.querySelector('[data-latex-environment=fullwidth]');
      const walker=document.createTreeWalker(text,NodeFilter.SHOW_TEXT);
      const coords={};
      while(walker.nextNode()){
        const node=walker.currentNode;
        for(const word of node.data.matchAll(/Word(?:01|44|45|70)/g)){
          const range=document.createRange();
          range.setStart(node,word.index);
          range.setEnd(node,word.index+word[0].length);
          const rect=range.getBoundingClientRect();
          const index=sheets.findIndex(sheet=>rect.top>=sheet.top&&rect.bottom<=sheet.bottom);
          coords[word[0]]={index,x:rect.left-sheets[index]?.left,y:rect.top-sheets[index]?.top};
        }
      }
      return coords;
    });
    const {Word01:first,Word44:boundary,Word45:continued,Word70:last}=words;
    assert.deepEqual([first.index,boundary.index,continued.index,last.index],[0,0,1,1]);
    // Coordinates from pdftotext -bbox after two XeLaTeX passes for zref's facing margins.
    assert.ok(Math.abs(first.x-121.813*4/3)<1);
    assert.ok(Math.abs(continued.x-200.518*4/3)<1);
    assert.ok(Math.abs(boundary.y-first.y-(660.782144-146.710144)*4/3)<.5);
    assert.ok(Math.abs(last.y-continued.y-(430.595144-131.716144)*4/3)<.5);
  }finally{await browser.close();}
}

if(require.main===module)verifyFullwidth().catch(error=>{console.error(error);process.exitCode=1;});
module.exports=verifyFullwidth;
