const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');
const server=createXeReferenceServer();
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await (process.env.BROWSER==='webkit'?webkit:chromium).launch();
  try{
    const page=await browser.newPage({viewport:{width:1720,height:990}});
    page.setDefaultTimeout(4500);
    await openXeReference(page,'http://127.0.0.1:'+server.address().port);
    await revealToolbar(page);
    const root=page.locator('.ProseMirror').first();
    const painter=page.getByRole('button',{name:/format painter|格式刷/i});
    let index=0;
    const load=async body=>{
      const name='Trial'+(++index);
      const text='\\documentclass{article}\n\\usepackage{xcolor}\n\\begin{document}\n'+name+' '+body+' end.\n\\end{document}';
      await page.locator('#file').setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
      await page.waitForFunction(name=>document.querySelector('.ProseMirror')?.innerText.includes(name+' '),name);
      return text;
    };
    const read=async()=>{
      await page.locator('[data-source-mode=source]').click();
      const text=await page.locator('.tex-code .cm-content').first().evaluate(e=>e.cmView.view.state.doc.toString());
      await page.locator('[data-source-mode=body]').click();
      return text;
    };
    const select=async(word,mode='select')=>root.evaluate((el,[word,mode])=>{
      const e=el.editor;
      let pos;
      e.state.doc.descendants((n,k)=>{if(n.isText&&n.text.includes(word))pos=k+n.text.indexOf(word);});
      if(!pos)throw Error(word);
      e.view.focus();
      if(mode==='select')e.commands.setTextSelection({from:pos,to:pos+word.length});
      if(mode==='caret')e.commands.setTextSelection(pos);
      const a=e.view.coordsAtPos(pos),b=e.view.coordsAtPos(pos+word.length);
      return [a.left,(a.top+a.bottom)/2,b.left];
    },[word,mode]);
    const arm=async(sticky=false)=>{
      await select('Test');
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      if(!await painter.isVisible())await page.locator('[data-ribbon-group=clipboard] .ribbon-group-toggle').click();
      if(sticky)await painter.dblclick();else await painter.click();
      assert.equal(await painter.getAttribute('aria-pressed'),'true');
    };
    const done=()=>page.waitForFunction(()=>!document.body.classList.contains('format-painter-active'));
    const history=async(original,result)=>{
      assert.equal(await read(),result);
      await root.evaluate(el=>el.editor.view.focus());
      await page.keyboard.press('ControlOrMeta+z');
      assert.equal(await read(),original);
      await root.evaluate(el=>el.editor.view.focus());
      await page.keyboard.press('ControlOrMeta+Shift+z');
      assert.equal(await read(),result);
    };
    for(const [body,target] of [
      ['\\textsf{Mouse}','\\textsf{\\textbf{Mouse}}'],
      ['\\textbf{Outer \\textit{Mouse} End}','\\textbf{Outer }\\textit{Mouse}\\textbf{ End}'],
      ['\\emph{Outer \\textbf{Mouse} End}','\\emph{Outer Mouse End}'],
      ['\\textit{Outer \\textsc{Mouse} End}','\\textit{Outer \\textsc{\\textbf{Mouse}} End}'],
    ]){
      const original=await load(body);
      await select('Mouse');
      await page.keyboard.press('ControlOrMeta+b');
      await history(original,original.replace(body,target));
      console.log('toggle',body);
    }
    const sample='\\textbf{Test} to Mouse then Cat';
    await load(sample);await arm();
    const fresh=await load('New file Mouse');
    await done();
    assert.equal(await read(),fresh);
    for(const action of ['Escape','mode','mouse','keyboard','sticky']){
      const original=await load(sample);
      await arm(action==='sticky');
      let expected=original;
      if(action==='Escape'||action==='mode'){
        if(action==='Escape')await page.keyboard.press('Escape');
        else assert.equal(await read(),original);
        await select('Mouse');
      }else{
        expected=original.replace('Mouse','\\textbf{Mouse}');
        if(action==='mouse'){
          const [x,y,end]=await select('Mouse','geometry');
          await page.mouse.move(x,y);
          await page.mouse.down();
          for(let n=1;n<=10;n++){
            await page.mouse.move(x+(end-x)*n/10,y);
            await page.waitForTimeout(35);
          }
          await page.mouse.up();
        }else if(action==='keyboard'){
          await select('Mouse','caret');
          await page.keyboard.down('Shift');
          for(let i=0;i<5;i++)await page.keyboard.press('ArrowRight');
          await page.keyboard.up('Shift');
        }else{
          await select('Mouse');await select('Cat');
          expected=expected.replace('Cat','\\textbf{Cat}');
          await page.keyboard.press('Escape');
        }
      }
      await done();
      if(action==='mouse'||action==='keyboard')await history(original,expected);
      else assert.equal(await read(),expected);
      console.log(action);
    }
    for(const command of ['\\textcolor{red}','\\colorbox{yellow}']){
      const original=await load(command+'{Test} to Mouse');
      await arm();
      await select('Mouse');
      await done();
      await history(original,original.replace('Mouse',command+'{Mouse}'));
      console.log(command);
    }
  }finally{await browser.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
