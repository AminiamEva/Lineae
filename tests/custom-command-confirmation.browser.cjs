// A desktop confirmation is asynchronous. Exercise the editor and real Definitions dialog.
const {chromium}=require('playwright');
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const server=createXeReferenceServer();
let browser;
before(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  browser=await chromium.launch();
});
after(async()=>{await browser?.close();server.close();});
for(const approved of [false,true]){
  test('removing a command in use waits for confirmation '+approved,async t=>{
    const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:950}});
    t.after(()=>page.close());
    page.setDefaultTimeout(4500);
    await page.addInitScript(()=>{
      window.confirm=()=>new Promise(resolve=>window.decide=resolve);
    });
    await page.goto('http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
    const def='\\newcommand{\\auditcmd}{Chosen}';
    const source=['\\documentclass{article}',def,'\\begin{document}','Body \\auditcmd.','\\end{document}',''].join('\n');
    await page.locator('#file').setInputFiles({name:'commands.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const body=page.locator('.document-page .ProseMirror').first();
    await body.getByText('Body',{exact:false}).first().waitFor();
    await revealToolbar(page);
    await page.locator('.ribbon-tabs').getByRole('button',{name:'Modules',exact:true}).click();
    await page.locator('#modules-panel').getByRole('button',{name:'Definitions'}).click();
    const modal=page.getByRole('dialog',{name:'Definitions'});
    const preamble=()=>body.evaluate(el=>el.editor.state.doc.attrs.layoutPreamble);
    const original=await preamble();
    assert.ok(original.includes(def));
    await modal.getByRole('button',{name:'Remove command'}).click();
    await page.waitForFunction(()=>typeof window.decide==='function');
    const pending=await preamble();
    await page.evaluate(answer=>window.decide(answer),approved);
    assert.equal(pending,original,'definition is still present while the dialog is open');
    if(approved){
      await page.waitForFunction(def=>!document.querySelector('.document-page .ProseMirror').editor.state.doc.attrs.layoutPreamble.includes(def),def);
      await page.keyboard.press('Escape');
      await body.evaluate(el=>el.editor.commands.undo());
    }
    assert.equal(await preamble(),original);
  });
}
