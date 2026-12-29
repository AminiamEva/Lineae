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
    // Pinning the Xe engine alone must not opt an article into xeCJK.
    for(const setup of ['','\\usepackage{xeCJK}','\\usepackage{xeCJK}\n\\xeCJKsetup{CJKspace=true}']){
      const page=await browser.newPage({locale:'en-US'});
      await openXeReference(page,url);
      const source=['\\documentclass{article}',setup,'\\begin{document}','','前 后','','\\end{document}'].join('\n');
      await page.locator('input[type=file]').first().setInputFiles({name:'article.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      const paragraph=page.locator('.ProseMirror p[data-tex-paragraph]').first();
      await paragraph.waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const measure=async expected=>{
        await page.waitForFunction(text=>document.querySelector('.ProseMirror p')?.textContent===text,expected);
        return paragraph.evaluate(async p=>{
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          const walker=document.createTreeWalker(p,NodeFilter.SHOW_TEXT);
          let node;
          while((node=walker.nextNode())&&!node.data.includes(' ')){}
          const range=document.createRange(),offset=node.data.indexOf(' ');
          range.setStart(node,offset);
          range.setEnd(node,offset+1);
          const rect=range.getBoundingClientRect();
          const dot=document.querySelector('.space-overlay circle')?.getBoundingClientRect();
          return {width:rect.width,marked:!!dot&&Math.abs(dot.left+dot.width/2-rect.left-rect.width/2)<1};
        });
      };
      const initial=await measure('前 后');
      console.log('article',setup,initial);
      if(setup==='\\usepackage{xeCJK}')assert.ok(initial.width<.1);
      else assert.ok(initial.width>2&&initial.marked);
      if(!setup){
        await paragraph.click();
        await page.keyboard.press('End');
        const cdp=await page.context().newCDPSession(page);
        const compose=text=>cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
        await compose('zhong');
        assert.deepEqual(await measure('前 后zhong'),initial);
        await cdp.send('Input.insertText',{text:'中'});
        assert.deepEqual(await measure('前 后中'),initial);
        await compose('wen');
        await compose('');
        assert.deepEqual(await measure('前 后中'),initial);
        await cdp.detach();
      }
      await page.close();
    }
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
