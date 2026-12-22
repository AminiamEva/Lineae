const assert = require('node:assert/strict');
const {chromium,webkit} = require('playwright');
const {expect} = require('playwright/test');
const source=String.raw`\documentclass{article}
\begin{document}
Body text

\begin{tabular}{|l|l|l|}
\hline
A B & B & C \\
\hline
 & & \\
\hline
\end{tabular}

Tail text
\end{document}`;

async function verify(type,url){
  const browser=await type.launch();
  try {
    const page=await browser.newPage({viewport:{width:1400,height:960},deviceScaleFactor:2});
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{waitUntil:'networkidle'});
    await page.locator('#file').setInputFiles({name:'table.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const table=page.locator('.ProseMirror table').first(),cell=table.locator('td').first();
    await cell.waitFor();
    await page.locator('#document-zoom').evaluate(el=>{el.value='128';el.dispatchEvent(new Event('input',{bubbles:true}));});
    await page.evaluate(()=>document.fonts.ready);
    await expect(page.locator('.space-overlay text').filter({hasText:'¶'})).toHaveCount(2);
    await expect(page.locator('.space-overlay circle')).toHaveCount(2);
    const plus=page.locator(':is(.table-insert-row,.table-insert-column):visible');
    const handle=page.locator('.table-select-handle');
    const hover=async row=>{
      const b=await cell.boundingBox();
      await page.mouse.move(b.x+(row?2:b.width-2),b.y+(row?b.height-2:2));
      await expect(plus).toHaveCount(1);
      await expect(plus).toHaveClass(row?'table-insert-row':'table-insert-column');
      const box=await plus.boundingBox();
      const distance=row?box.y+box.height/2-b.y-b.height:box.x+box.width/2-b.x-b.width;
      assert.ok(Math.abs(distance)<.6,JSON.stringify({b,box,distance}));
      assert.ok(row?box.x+box.width<b.x:box.y+box.height<b.y);
      await page.mouse.move(box.x+box.width/2,box.y+box.height/2,{steps:5});
      await expect(plus).toHaveCount(1);
    };
    await cell.hover();
    await expect(plus).toHaveCount(0);
    await hover(true);
    for(const n of [3,4]){
      await plus.click();
      await expect(table.locator('tr')).toHaveCount(n);
    }
    await hover(false);
    for(const n of [4,5]){
      await plus.click();
      await expect(table.locator('tr').first().locator('td')).toHaveCount(n);
    }
    await cell.hover();
    await expect(plus).toHaveCount(0);
    const b=await handle.boundingBox(),t=await table.boundingBox();
    assert.ok(b.x+b.width<t.x&&b.y+b.height<t.y,JSON.stringify({b,t}));
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});
    await handle.click();
    await expect(table.locator('.selectedCell')).toHaveCount(20);
    assert.deepEqual(errors,[]);
    console.log('PASS',type.name(),'table controls and formatting marks at 128%');
  } finally { await browser.close(); }
}
(async()=>{
  for (const type of [webkit,chromium]) await verify(type,process.argv[2]||'http://127.0.0.1:8000');
})().catch(e=>{console.error(e);process.exitCode=1;});
