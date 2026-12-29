const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const server=createXeReferenceServer();
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(5000);
    await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
    const keys=page.keyboard,paper=page.locator('.ProseMirror').first(),panel=page.locator('.document-find');
    const query=panel.locator('input').first(),replacement=panel.locator('input').last();
    const status=()=>panel.locator('output').textContent();
    const open=async body=>{
      const source='\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}';
      await page.locator('#file').setInputFiles({name:body[0]+'.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      await paper.getByText(body).first().waitFor();
    };
    const show=async()=>{
      await paper.locator('p').first().click();
      await keys.press('ControlOrMeta+e');
      await keys.press('f');
      await panel.waitFor();
    };
    await open('Docs abc abc');
    await show();
    await query.fill('abc');
    await keys.press('Shift+Enter');
    assert.equal(await status(),'2 / 2');
    await open('abcabcabc end');
    assert.equal(await status(),'3');
    assert.equal(await paper.locator('.find-match').count(),3);
    await query.fill('');
    await query.fill('abc');
    await keys.press('Enter');
    await keys.press('Shift+Enter');
    await replacement.fill('');
    await keys.press('Enter');
    assert.equal(await status(),'1 / 2');
    assert.equal(await paper.evaluate(el=>el.editor.state.selection.from),1);
    await replacement.fill('XX');
    await panel.locator('[data-action=replace-all]').click();
    assert.equal(await paper.evaluate(el=>el.editor.state.doc.textContent),'XXXX end');
    await paper.locator('p').first().click();
    await keys.press('ControlOrMeta+z');
    const restored=await paper.locator('.find-match').count();
    assert.ok(restored>=2);
    assert.equal((await status()).split(' / ').at(-1),String(restored));
    for(const mode of ['source','split']){
      await page.locator('[data-source-mode='+mode+']').click();
      assert.equal(await panel.isVisible(),false);
      const code=page.locator('.tex-code .cm-content').first();
      await code.click();
      await keys.press('ControlOrMeta+End');
      await keys.insertText('%keep-'+mode);
      await page.locator('[data-source-mode=body]').click();
      await show();
      assert.equal(await query.inputValue(),'abc');
      assert.equal(await status(),'1 / '+restored);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: switch documents, navigate both ways, delete adjacent match, undo, source and split');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
