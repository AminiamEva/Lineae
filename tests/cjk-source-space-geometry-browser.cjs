const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch();
  try{
    const url=process.env.LINEAE_TEST_URL||'http://127.0.0.1:'+server.address().port;
    const sample=await browser.newPage();
    await openXeReference(sample,url);
    const tableSource=['\\documentclass{article}','\\parskip=8pt \\parindent=27pt','\\begin{document}',
      'Before.','','After.','','\\begin{tabular}{cc}','A & B \\\\','C & D \\\\','\\end{tabular}','\\end{document}'].join('\n');
    await sample.locator('input[type=file]').first().setInputFiles({name:'table.tex',mimeType:'text/plain',buffer:Buffer.from(tableSource)});
    await sample.locator('.ProseMirror table tr').nth(1).waitFor();
    const geometry=await sample.evaluate(()=>{
      const p=document.querySelector('.ProseMirror > p'),table=document.querySelector('.ProseMirror table');
      return {margin:parseFloat(getComputedStyle(p).marginBottom),height:table.getBoundingClientRect().height,
        cell:parseFloat(getComputedStyle(table.querySelector('td p')).marginTop)};
    });
    console.log(geometry);
    assert.ok(Math.abs(geometry.margin-8*96/72.27)<.1);
    assert.ok(Math.abs(geometry.height-24*96/72.27)<1);
    assert.equal(geometry.cell,0);
    await sample.close();
    for(const setting of ['','\\xeCJKsetup{CJKspace={false}}','\\xeCJKsetup{CJKspace=true}',
        '\\newcommand{\\unused}{\\xeCJKsetup{CJKspace=true}}','\\ziju{0.2}','\\ziju{-0.1}']){
      const page=await browser.newPage({viewport:{width:1440,height:1000},locale:'en-US'});
      await openXeReference(page,url);
      const source=['\\documentclass[fontset=fandol]{ctexart}',setting,'\\begin{document}',
        '中 文','','中文','','中\\space{}文','\\end{document}'].join('\n');
      await page.locator('input[type=file]').first().setInputFiles({name:'space.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      await page.waitForFunction(()=>document.querySelectorAll('.ProseMirror p[data-tex-paragraph]').length>=3);
      await page.evaluate(()=>document.fonts.ready);
      const editor=page.locator('.ProseMirror').first();
      const [plain,joined,explicit]=await editor.evaluate(element=>[...element.querySelectorAll('p[data-tex-paragraph]')].map(p=>{
        const range=document.createRange();
        range.selectNodeContents(p);
        return range.getBoundingClientRect().width;
      }));
      console.log(setting,plain,joined,explicit);
      if(setting==='\\xeCJKsetup{CJKspace=true}')assert.ok(plain>joined+2);
      else assert.ok(Math.abs(plain-joined)<.1);
      assert.ok(explicit>joined+1);
      if(setting===''){
        const state=await editor.evaluate(el=>{
          const editor=el.editor;
          editor.commands.setTextSelection({from:2,to:3});
          const text=editor.state.doc.textBetween(2,3);
          const {left,right,top,bottom}=editor.view.coordsAtPos(3);
          const click=editor.view.posAtCoords({left:Math.max(left,right)+1,top:(top+bottom)/2});
          return {text,click:click.pos};
        });
        assert.equal(state.text,' ');
        assert.equal(state.click,3);
        await editor.evaluate(el=>el.editor.commands.insertContent('甲'));
        assert.equal(await editor.evaluate(el=>el.editor.state.doc.firstChild.textContent),'中甲文');
        await editor.evaluate(el=>el.editor.commands.undo());
        assert.equal(await editor.evaluate(el=>el.editor.state.doc.firstChild.textContent),'中 文');
        await page.locator('[data-source-mode=source]').click();
        const saved=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
        assert.equal(saved,source);
      }
      await page.close();
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
