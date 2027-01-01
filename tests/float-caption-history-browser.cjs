const {chromium}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const assert=require('node:assert/strict');

const source=['\\documentclass{article}','\\usepackage{graphicx}','\\begin{document}',
  '\\begin{table}[htbp]','\\centering','\\begin{tabular}{cc}','A & B \\\\','\\end{tabular}',
  '\\caption % note',' [short] {Long}','\\end{table}','','\\begin{figure}','\\includegraphics{x}',
  '\\caption[short]{Old}','\\end{figure}','\\end{document}'].join('\n');
(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'});
    page.setDefaultTimeout(6000);
    await openXeReference(page,process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port);
    await revealToolbar(page);
    await page.locator('input[type=file]').first().setInputFiles({name:'float.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    await page.locator('.ProseMirror table').waitFor();
    const editor=page.locator('.ProseMirror').first();
    const read=()=>page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    const matches=async text=>{
      await page.locator('[data-source-mode=source]').click();
      const current=await read();
      console.log(current);
      assert.ok(current.includes(text));
      await page.locator('[data-source-mode=body]').click();
    };
    await page.locator('.ProseMirror td').first().click();
    await page.locator('[data-group=table]').click();
    await page.getByLabel('Table caption',{exact:true}).fill('Revised');
    await matches('\\caption % note\n [short] {Revised}');
    await editor.evaluate(el=>el.editor.commands.undo());
    await matches('\\caption % note\n [short] {Long}');
    await editor.evaluate(el=>el.editor.commands.redo());
    await matches('\\caption % note\n [short] {Revised}');
    await editor.evaluate(el=>el.editor.state.doc.forEach((node,pos)=>{
      if(node.type.name==='documentImage')el.editor.commands.setNodeSelection(pos);
    }));
    await page.locator('[data-group=image]').click();
    await page.getByLabel('Caption position').selectOption('above');
    await matches('\\caption[short]{Old}\n\\includegraphics{x}');
    await editor.evaluate(el=>el.editor.commands.undo());
    await matches('\\includegraphics{x}\n\\caption[short]{Old}');
    await editor.evaluate(el=>el.editor.commands.redo());
    await matches('\\caption[short]{Old}\n\\includegraphics{x}');
    await matches('\\caption % note\n [short] {Revised}');
  }finally{
    await browser.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
