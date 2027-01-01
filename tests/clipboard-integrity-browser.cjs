// node tests/run-one-browser.cjs tests/clipboard-integrity-browser.cjs
const assert=require('node:assert/strict');

module.exports=async(context,url)=>{
  const page=await context.newPage();
  const paper=page.locator('.ProseMirror').first(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const select=(from,to=from)=>paper.evaluate((el,range)=>{
    el.editor.view.focus();
    el.editor.commands.setTextSelection(range);
  },{from,to});
  const button=name=>page.locator('button[data-en-title="'+name+'"]').click();
  const waitText=value=>page.waitForFunction(text=>document.querySelector('.ProseMirror').editor.state.doc.textContent===text,value,{timeout:4000});
  const waitClipboard=value=>page.waitForFunction(async text=>await navigator.clipboard.readText()===text,value,{timeout:4000});
  const open=async(name,body,text)=>{
    const source='\\documentclass{article}\n\\begin{document}\n'+body+'\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name,mimeType:'text/plain',buffer:Buffer.from(source)});
    await waitText(text);
    return source;
  };
  const init=(html,from,to=from)=>paper.evaluate((el,{html,from,to})=>{
    el.editor.commands.setContent(html);
    el.editor.view.focus();
    el.editor.commands.setTextSelection({from,to});
  },{html,from,to});
  const inspect=()=>paper.evaluate(el=>el.editor.state.doc.toString());
  const paste=(text,html='')=>paper.evaluate((el,{text,html})=>{
    const data=new DataTransfer();
    if(text)data.setData('text/plain',text);
    if(html)data.setData('text/html',html);
    el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },{text,html});
  const point=pos=>paper.evaluate((el,pos)=>{
    const {left,top,bottom}=el.editor.view.coordsAtPos(pos);
    return [left+.4,(top+bottom)/2];
  },pos);
  const multi=async()=>{
    await init('<p>ABCDEF</p>',1,3);
    const mod=await page.evaluate(()=>/Mac/.test(navigator.platform)?'Meta':'Control');
    await page.keyboard.down(mod);
    await page.mouse.move(...await point(5));
    await page.mouse.down();
    await page.mouse.move(...await point(7),{steps:4});
    await page.mouse.up();
    await page.keyboard.up(mod);
    assert.deepEqual(await paper.locator('.lineae-multi-selected').allTextContents(),['AB','EF']);
  };
  try{
    await page.goto(url,{waitUntil:'networkidle'});
    await require('./workspace-ui-helpers.cjs').setIndentOnSave(page,false);
    await open('a.tex','\\textbf{old} end','old end');
    await select(1,4);
    await button('Copy');
    await waitClipboard('old');
    await open('b.tex','AB','AB');
    await select(2);
    await button('Paste');
    await waitText('AoldB');
    assert.equal(await inspect(),'doc(paragraph("A", bold("old"), "B"))');
    await button('Paste');
    await waitText('AoldoldB');
    await page.keyboard.press('ControlOrMeta+z');
    await waitText('AoldB');
    await page.keyboard.press('ControlOrMeta+z');
    await waitText('AB');
    await page.evaluate(()=>navigator.clipboard.writeText('old'));
    await select(2);
    await button('Paste');
    await waitText('AoldB');
    assert.equal(await inspect(),'doc(paragraph("AoldB"))');
    await page.evaluate(()=>navigator.clipboard.write([new ClipboardItem({
      'text/plain':new Blob(['old'],{type:'text/plain'}),
      'text/html':new Blob(['<p><i>old</i></p>'],{type:'text/html'}),
    })]));
    await select(2,5);
    await button('Paste');
    await page.waitForFunction(()=>document.querySelector('.ProseMirror em')?.textContent==='old');
    assert.equal(await inspect(),'doc(paragraph("A", italic("old"), "B"))');
    console.log('External clipboard ownership, cross-file inline formatting and history passed.');
    await page.reload({waitUntil:'networkidle'});
    await paper.click();

    await init('<p>A<br>B</p>',1,4);
    await button('Copy');
    await waitClipboard('A\nB');
    for(const text of ['$x$','$$x$$','\\(x\\)']){
      await init('<pre><code>AB</code></pre>',2);
      await paste(text);
      await waitText('A'+text+'B');
      assert.equal(await paper.locator('pre').count(),1);
    }
    for(const text of ['$$a$$ and $$b$$','\\(a\\) and \\(b\\)']){
      await init('<p>AB</p>',2);
      await paste(text);
      await waitText('A'+text+'B');
    }
    await init('<p>AB</p>',2);
    await paste('$x$');
    assert.equal(await paper.locator('math-field').count(),1);
    await init('<p>ABCD</p>',1,4);
    await paste('','<img src="about:blank">');
    await waitText('ABCD');
    await paste('ALT','<p><img src="about:blank"></p>');
    await waitText('ALTD');

    await init('<p>ABCDEF</p>',1,4);
    await page.evaluate(()=>{
      navigator.clipboard.write=()=>new Promise(resolve=>window.completeCut=resolve);
    });
    await page.mouse.click(...await point(2),{button:'right'});
    await page.locator('.editor-context-menu [data-command=cut]').click();
    await select(5,7);
    await page.evaluate(async()=>{
      window.completeCut();
      delete navigator.clipboard.write;
      await new Promise(done=>requestAnimationFrame(done));
    });
    await waitText('ABCDEF');
    console.log('Hard break, code, single/mixed math, empty HTML and delayed cut passed.');

    await multi();
    await button('Cut');
    await waitClipboard('AB\nEF');
    await waitText('CD');
    await page.keyboard.press('ControlOrMeta+z');
    await waitText('ABCDEF');
    await multi();
    await paste('A  B\nC');
    assert.equal(await inspect(),'doc(paragraph("A", typedSpace("  "), "B", hardBreak, "CCD"))');
    await select(1,5);
    await button('Copy');
    await waitClipboard('A  B');
    await select(6);
    await page.locator('[data-en-title="Merge formatting"]').evaluate(el=>el.click());
    await waitText('A  BA  BCCD');
    assert.equal((await inspect()).match(/typedSpace/g)?.length,2);

    for(const stale of [false,true]){
      await init('<p>ABCDEFG</p>',1,3);
      await paper.evaluate((el,stale)=>{
        const dataTransfer=new DataTransfer();
        for(const [type,pos] of [['dragstart',2],['drop',8],['dragend',8]]){
          if(stale&&type==='drop')el.editor.commands.setTextSelection({from:4,to:6});
          const {left,top,bottom}=el.editor.view.coordsAtPos(pos);
          el.dispatchEvent(new DragEvent(type,{dataTransfer,bubbles:true,cancelable:true,clientX:left,clientY:(top+bottom)/2}));
        }
      },stale);
      await waitText(stale?'ABCDEFG':'CDEFGAB');
    }
    console.log('Multi-range cut, whitespace, merge and internal drag ownership passed.');

    const body='A\\opaque{X}B';
    await open('raw.tex',body,'AB');
    await select(1,4);
    await page.keyboard.press('ControlOrMeta+c');
    await waitClipboard(body);
    // An imported protected paragraph may reject structural edits. Use an
    // authorable new sheet so the source guard remains in charge.
    await page.locator('[data-document-action=new]').evaluate(el=>el.click());
    await waitText('');
    await select(1);
    await page.keyboard.press('ControlOrMeta+v');
    await waitText('AB');
    await page.keyboard.press('ControlOrMeta+v');
    await waitText('ABAB');
    assert.equal(await paper.locator('[data-raw-inline]').count(),2);
    await page.locator('[data-source-mode=source]').click();
    const source=await page.locator('.tex-code .cm-content').evaluate(el=>el.cmView.view.state.doc.toString());
    assert.ok(source.includes(body+body),source);
    assert.deepEqual(errors,[]);
    console.log('Native shortcut Raw source preservation passed.');
  }finally{
    await page.close();
  }
};
