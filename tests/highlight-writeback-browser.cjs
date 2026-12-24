const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createXeReferenceServer,openXeReference}=require('./xe-reference-page.cjs');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

const server=createXeReferenceServer();
const source='\\documentclass{article}\n\\begin{document}\nHello world\n\\end{document}\n';
(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:800},locale:'en-US'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await openXeReference(page,`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await openFileRibbon(page);
    await page.locator('input#file').setInputFiles({name:'highlight.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.locator('.ProseMirror').waitFor();
    await page.waitForTimeout(300);
    await page.locator('.ProseMirror').evaluate(root=>{
      const editor=root.editor;
      editor.commands.selectAll();
      editor.chain().setMark('textStyle',{backgroundColor:'#fff3a3'}).run();
    });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#status').isHidden(),true,'background colour writes back without a round-trip refusal');
    await page.locator('[data-source-mode=source]').click();
    const written=await page.locator('.cm-content').innerText();
    assert.match(written,/\\colorbox\[HTML\]\{fff3a3\}\{Hello world\}/);
    await page.locator('[data-source-mode=body]').click();
    await page.locator('.ProseMirror').evaluate(root=>{
      const editor=root.editor;
      editor.commands.selectAll();
      editor.chain().unsetMark('textStyle').run();
    });
    await page.waitForTimeout(300);
    await page.locator('[data-source-mode=source]').click();
    const removed=await page.locator('.cm-content').innerText();
    assert.doesNotMatch(removed,/\\colorbox/);
    assert.deepEqual(errors,[]);
    console.log('PASS: text background colour applies, removes and round-trips');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
