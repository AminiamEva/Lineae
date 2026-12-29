const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const server=createXeReferenceServer();
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    page.setDefaultTimeout(4000);
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    const root=page.locator('.ProseMirror').first();
    const read=async()=>{
      await page.locator('[data-source-mode=source]').click();
      const text=await page.locator('.tex-code .cm-content').first().evaluate(e=>e.cmView.view.state.doc.toString());
      await page.locator('[data-source-mode=body]').click();
      return text;
    };
    let index=0;
    async function check(body,action,edited){
      const id='Control'+(++index);
      const text='\\documentclass{article}\n\\begin{document}\n'+body+'\n\n'+id+' text.\n\\end{document}';
      await page.locator('#file').setInputFiles({name:id+'.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
      await page.waitForFunction(id=>document.querySelector('.ProseMirror')?.innerText.includes(id),id);
      await root.evaluate((el,key)=>{
        const e=el.editor;
        let a,b;
        e.state.doc.descendants((n,k)=>{
          if(n.isText&&n.text.includes('Alpha'))a=k+n.text.indexOf('Alpha')+5;
          if(n.isText&&n.text.includes('Beta'))b=k+n.text.indexOf('Beta');
        });
        if(!a||!b)throw Error('Missing text');
        e.view.focus();
        e.commands.setTextSelection(key==='range'?{from:a-1,to:b+1}:key==='Delete'?a:b);
      },action);
      if(action==='range')await page.keyboard.insertText('Z');
      else await page.keyboard.press(action);
      const changed=text.replace(body,edited);
      console.log(index,action,body);
      assert.equal(await read(),changed);
      await root.evaluate(e=>e.editor.view.focus());
      await page.keyboard.press('ControlOrMeta+z');
      assert.equal(await read(),text);
      await root.evaluate(e=>e.editor.view.focus());
      await page.keyboard.press('ControlOrMeta+Shift+z');
      assert.equal(await read(),changed);
    }
    for(const sep of ['\\\\','\\\\\n','\\linebreak ','\\newline ','\\\\[4pt]']){
      for(const action of ['Backspace','Delete','range'])
        await check('Alpha'+sep+'Beta $x$',action,(action==='range'?'AlphZeta':'AlphaBeta')+' $x$');
    }
    await check('Alpha\\\\% note\nBeta','Backspace','Alpha% note\nBeta');
    for(const env of ['itemize','enumerate'])for(const sep of ['','\n  ']){
      const open='\\begin{'+env+'}'+sep+'\\item First'+sep+'\\item ';
      const close=sep+'\\item Last'+sep+'\\end{'+env+'}';
      const body=open+'Alpha'+sep+'\\item Beta'+close;
      await check(body,'range',open+'AlphZeta'+close);
      await check(body,'Backspace',open+'Alpha\n\nBeta'+close);
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
