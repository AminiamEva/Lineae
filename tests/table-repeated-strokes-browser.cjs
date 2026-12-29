const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');

const input=String.raw`\documentclass{article}
\begin{document}
\begin{tabular}{ll}
\hline\hline
\multicolumn{1}{|l|}{Time} & Position \\
0 s & 10 mm \\
2 s & 16 mm \\
\hline\hline
\end{tabular}

Next

\begin{tabular}{ll}
\hline\hline
\multicolumn{2}{c}{Time} \\
\hline\hline
0 s & 10 mm \\
\hline\hline
\end{tabular}

Next

\begin{tabular}{ll}
\hline\hline
Time & Position \\
0 s & 10 mm \\
\hline\hline
\end{tabular}

Next
\end{document}`;

async function bands(page,table){
  const {x,y,width,height}=await table.boundingBox();
  const png=await page.screenshot({clip:{x:x-3,y:y-4,width:width+6,height:height+8}});
  return page.evaluate(async data=>{
    const image=new Image();
    image.src='data:image/png;base64,'+data;
    await image.decode();
    const canvas=document.createElement('canvas');
    const w=canvas.width=image.width,h=canvas.height=image.height;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0);
    const rgba=ctx.getImageData(0,0,w,h).data;
    const runs=[];
    let prev=false;
    for(let y=0;y<h;y++){
      let count=0;
      for(let x=0;x<w;x++)if(rgba[(y*w+x)*4]<205)count++;
      const stripe=count>w*.8;
      if(stripe&&!prev)runs.push(y);
      prev=stripe;
    }
    return runs;
  },png.toString('base64'));
}

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch();
  try{
    for(const deviceScaleFactor of [1,1.25,2]){
      const page=await browser.newPage({viewport:{width:1350,height:1010},deviceScaleFactor});
      await openXeReference(page,process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port+'/');
      const tables=page.locator('.ProseMirror table');
      const load=async text=>{
        await page.locator('#file').setInputFiles({name:'rules.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
        await tables.nth(2).waitFor();
        await page.evaluate(()=>document.fonts.ready);
      };
      const check=async()=>{
        assert.ok(await tables.first().locator('td').first().evaluate(el=>{
          const s=getComputedStyle(el);
          return parseFloat(s.borderLeftWidth)>0&&parseFloat(s.borderRightWidth)>0;
        }));
        for(const [index,expected] of [4,6,4].entries()){
          const strokes=await bands(page,tables.nth(index));
          console.log({deviceScaleFactor,index,strokes});
          assert.equal(strokes.length,expected);
        }
      };
      await load(input);
      await check();
      await tables.first().locator('td').nth(3).click();
      await page.keyboard.insertText('Z');
      await page.locator('[data-source-mode=source]').click();
      const text=await page.locator('.tex-code .cm-content').first().evaluate(el=>el.cmView.view.state.doc.toString());
      assert.ok(text.includes('Z'));
      assert.equal(text.match(/\\hline/g).length,14);
      await page.locator('[data-source-mode=body]').click();
      await load(text);
      await check();
      await page.close();
    }
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
