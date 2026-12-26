const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createXeReferenceServer,openXeReference}=require('./xe-reference-page.cjs');
const {openFileRibbon}=require('./workspace-ui-helpers.cjs');

const server=createXeReferenceServer();
(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true,executablePath:process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:800},locale:'en-US'});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await openXeReference(page,`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    await openFileRibbon(page);
    await page.locator('input#file').setInputFiles({name:'escape.tex',mimeType:'text/plain',buffer:Buffer.from('\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n$x$\n\nProse\n\\end{document}\n')});
    const field=page.locator('math-field').first();
    await field.waitFor();
    await field.click();
    const menu=page.locator('.command-menu');
    const open=async()=>{
      await field.click();
      await page.keyboard.press('Backslash');
      await page.waitForFunction(()=>!document.querySelector('.command-menu')?.hidden);
    };
    await open();
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>document.querySelector('.command-menu')?.hidden);
    await open();
    await page.locator('.command-menu input').evaluate(input=>{
      input.focus();
      input.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',isComposing:true,bubbles:true,cancelable:true}));
    });
    await page.waitForFunction(()=>document.querySelector('.command-menu')?.hidden);
    const paper=page.locator('.ProseMirror').first();
    await paper.locator('p').last().click();
    await page.keyboard.press('End');
    await page.keyboard.type('\\\\');
    const text=()=>paper.evaluate(el=>el.editor.state.doc.lastChild.textContent);
    assert.equal(await text(),'Prose\\');
    assert.equal(await paper.locator('br:not(.ProseMirror-trailingBreak)').count(),0);
    await page.keyboard.press('ControlOrMeta+z');
    assert.ok(!(await text()).includes('\\'));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    assert.equal(await text(),'Prose\\');
    await page.locator('[data-source-mode=source]').click();
    const source=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.ok(source.includes('Prose\\textbackslash{}'),source);
    assert.deepEqual(errors,[]);
    console.log('PASS: Escape closes the LaTeX command menu, including during IME composition');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
