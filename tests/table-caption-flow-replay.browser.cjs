const assert=require('node:assert/strict');
const {createXeReferenceServer,openEngineReference}=require('./xe-reference-page.cjs');
const {chromium,webkit}=require('playwright');
const server=createXeReferenceServer();
const tex=String.raw;
function table(name,above=false){
  const caption='\\caption{'+name+'}';
  return tex`\begin{table}[h]
\centering
${above?caption:''}
\begin{tabular}{cc}
A & B\\
C & D
\end{tabular}
${above?'':caption}
\end{table}`;
}

(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    for(const engine of ['xelatex','lualatex']){
      const page=await browser.newPage({viewport:{width:1370,height:1240}});
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      await openEngineReference(page,'http://127.0.0.1:'+server.address().port,engine);
      for(const [name,body] of [
        ['heading',tex`\section{Title}`],
        ['display',tex`\[a=b\]`],
        ['plain',''],
        ['above',tex`\section{Other}`],
        ['page',tex`\section{Start}
First sheet.
\newpage
\section{Next}`],
        ['pair',tex`\section{Tables}`],
      ]){
        const source=tex`\documentclass{article}
\usepackage{amsmath}
\begin{document}
${body}

Before ${name}.

${table(name,name==='above')}
${name==='pair'?table('Second'):''}

End ${name}.
\end{document}`;
        await page.locator('#file').setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
        await page.waitForFunction(key=>document.querySelector('.table-caption-widget')?.textContent.includes(key),name);
        const result=await page.evaluate(async()=>{
          await document.fonts.ready;
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const root=document.querySelector('.ProseMirror');
          const boxes=[...root.querySelectorAll('.table-caption-widget')].map(c=>{
            const t=c.nextElementSibling.querySelector('table');
            const bounds=node=>{const r=node.getBoundingClientRect();return [r.top,r.bottom]};
            return {caption:bounds(c),table:bounds(t),position:c.dataset.captionPosition};
          });
          const p=[...root.querySelectorAll(':scope > p')].find(n=>n.textContent.startsWith('End '));
          return {boxes,end:p.getBoundingClientRect().top,pages:Number(root.closest('.document-page').dataset.pageCount)};
        });
        console.log(engine,name,JSON.stringify(result));
        assert.equal(result.boxes.length,name==='pair'?2:1);
        let bottom=-Infinity;
        for(const {caption,table,position} of result.boxes){
          assert.equal(position,name==='above'?'above':'below');
          const [first,last]=position==='below'?[table,caption]:[caption,table];
          assert.ok(first[0]>=bottom-1&&last[0]>=first[1]-1,engine+' '+name+' caption order');
          assert.ok(last[0]-first[1]<40,engine+' '+name+' caption detached');
          bottom=last[1];
        }
        if(name!=='plain')assert.ok(result.end>=bottom-1);
        if(name==='page')assert.ok(result.pages>=2);
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1;server.close()});
