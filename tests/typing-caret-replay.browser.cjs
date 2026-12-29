const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const server=createXeReferenceServer();
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({locale:'zh-CN'});
    page.setDefaultTimeout(8000);
    await page.goto(process.env.URL_TEST||'http://127.0.0.1:'+server.address().port,{waitUntil:'networkidle'});
    const source='% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{ctex}\n\\begin{document}\n观察记录。\n\\end{document}';
    await page.locator('#file').setInputFiles({name:'input.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
    const paper=page.locator('.ProseMirror').first();
    await paper.getByText('观察记录。').first().waitFor();
    await paper.evaluate(async el=>{
      await document.fonts.ready;
      el.editor.view.focus();
      el.editor.commands.setTextSelection(el.editor.state.doc.content.size-1);
      // Reproduce the browser scheduling selectionchange after the spacing frame.
      // Leave the native key action, DOM selection and document edits intact.
      document.addEventListener('keydown',e=>{
        if(e.key==='ArrowRight'&&window.delaySelection){
          const defer=e=>e.stopImmediatePropagation();
          document.addEventListener('selectionchange',defer,true);
          requestAnimationFrame(()=>requestAnimationFrame(()=>{
            document.removeEventListener('selectionchange',defer,true);
            document.dispatchEvent(new Event('selectionchange'));
          }));
        }
      },true);
    });
    const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))));
    const snapshot=()=>paper.evaluate(el=>{
      const e=el.editor,dom=document.getSelection(),end=e.state.doc.content.size-1;
      return [e.state.doc.lastChild.textContent,e.state.selection.head-end,e.view.posAtDOM(dom.focusNode,dom.focusOffset)-end];
    });
    let text='观察记录。';
    for(let i=1;i<=10;i++){
      await page.evaluate(delay=>{window.delaySelection=delay;},i%2===1);
      const phrase='第'+i+'次测量。左侧区间内，斜率';
      for(const ch of phrase)await page.keyboard.insertText(ch);
      text+=phrase;
      await settle();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.insertText('暂');
      await page.keyboard.press('Backspace');
      await page.keyboard.press('ArrowRight');
      await settle();
      assert.deepEqual(await snapshot(),[text,0,0]);
      await page.keyboard.insertText('增');
      text+='增';
      await settle();
      assert.deepEqual(await snapshot(),[text,0,0]);
    }
    console.log('PASS: native CJK typing, delete, arrow and subsequent insertion');
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
