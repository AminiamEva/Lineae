const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:900},locale:'en-US'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await openXeReference(page,`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    const source='\\documentclass{article}\n\\newcommand{\\ip}[2]{(#1, #2)}\n'+
      '\\newcommand{\\barx}{OK}\\newcommand{\\barxy}{WRONG}\\newcommand{\\foo}[1]{#1y}\n'+
      '\\newcommand{\\name}{John}\\let\\name\\relax\n'+
      '\\newcommand{\\important}[1]{\\textbf{#1}}\n\\def\\hello#1{Hello, \\important{#1}!}\n'+
      '\\begin{document}\n\\hello {World}\n\n'+
      'A\\foo{\\barx}B\n\nValue: \\name after\n\n'+
      'Inline $\\ip{A}{B}$ and display.\n\n\\[\\ip{\\Gamma}{\\psi\'}=x\\name\\]\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name:'macros.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const fields=page.locator('.ProseMirror math-field');
    await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror math-field').length===2);
    await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror math-field')].every(field=>
      field.shadowRoot.textContent.includes('(')&&!field.shadowRoot.textContent.includes('\\ip')));
    for(let index=0;index<2;index++){
      const field=fields.nth(index);
      assert.match(await field.evaluate(field=>field.value),/\\ip(?:\{| )/,'the macro invocation stays in the LaTeX value');
      assert.doesNotMatch(await field.evaluate(field=>field.shadowRoot.textContent),/\\ip/,'MathLive renders the expanded macro');
      assert.match(await field.evaluate(field=>field.shadowRoot.textContent),/\(/);
    }
    const greeting=page.locator('.ProseMirror [data-raw-inline-label]').filter({hasText:'Hello,'});
    async function checkPreviews(){
      const paragraphs=await page.locator('.ProseMirror p').allTextContents();
      assert.ok(paragraphs.includes('AOKyB'),JSON.stringify(paragraphs));
      assert.ok(paragraphs.includes('Value: after'),JSON.stringify(paragraphs));
      assert.doesNotMatch(await fields.last().evaluate(field=>field.shadowRoot.textContent),/John|\\name/);
    }
    await checkPreviews();
    assert.equal(await greeting.innerText(),'Hello, World!');
    assert.equal(await greeting.locator('strong').innerText(),'World');
    await greeting.dblclick();
    const dialog=page.locator('dialog#macro-arguments[open]');
    await dialog.locator('textarea').fill('Lineae');
    await dialog.locator('button[type=submit]').click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(await greeting.innerText(),'Hello, Lineae!');
    await page.keyboard.press('ControlOrMeta+z');
    await greeting.filter({hasText:'World'}).waitFor();
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await greeting.filter({hasText:'Lineae'}).waitFor();
    await page.keyboard.press('ControlOrMeta+z');
    await greeting.filter({hasText:'World'}).waitFor();
    await fields.first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText('+C');
    await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex==='\\ip{A}{B}+C');
    assert.equal(await fields.first().evaluate(field=>field.value),'\\ip{A}{B}+C');
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(()=>document.querySelector('.math-inline')?.dataset.latex==='\\ip{A}{B}');
    await page.evaluate(()=>{
      window.macroSaved=null;
      window.showSaveFilePicker=async()=>({createWritable:async()=>({
        write:value=>{window.macroSaved=value;},close:async()=>{},
      })});
      document.querySelector('[data-tool=saveAs]').click();
    });
    await page.waitForFunction(()=>typeof window.macroSaved==='string');
    assert.equal(await page.evaluate(()=>window.macroSaved),source,'editing and undo preserve the original bytes');
    await page.locator('[data-source-mode=source]').click();
    assert.equal((await page.locator('.cm-content .cm-line').allTextContents()).join('\n').trimEnd(),source.trimEnd());
    await page.locator('[data-source-mode=body]').click();
    await page.waitForFunction(()=>[...document.querySelectorAll('.ProseMirror math-field')].length===2&&
      [...document.querySelectorAll('.ProseMirror math-field')].every(field=>!field.shadowRoot.textContent.includes('\\ip')));
    await checkPreviews();
    assert.deepEqual(errors,[]);
    console.log('PASS: XeLaTeX preamble macros render, edit and round-trip without source expansion');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
