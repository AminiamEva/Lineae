const assert=require('node:assert/strict');
const {chromium,webkit}=require('playwright');
const {createXeReferenceServer}=require('./xe-reference-page.cjs');
const {revealToolbar}=require('./workspace-ui-helpers.cjs');

async function verify(browserType,url){
  const browser=await browserType.launch();
  try{
    const page=await browser.newPage({viewport:{width:1400,height:960}});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(url,{waitUntil:'networkidle'});
    const paper=page.locator('.ProseMirror').first(),table=paper.locator('table').first();
    const load=text=>page.locator('input#file').setInputFiles({name:'size.tex',mimeType:'text/plain',buffer:Buffer.from(text)});
    await load('\\documentclass{article}\n\\begin{document}\nOriginal text\n\\end{document}');
    await paper.getByText('Original text').first().click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await page.keyboard.press('Enter');
    await revealToolbar(page);
    const button=page.getByRole('button',{name:'▦',exact:true});
    const grid=page.locator('.table-size-grid');
    const cell=(rows,cols)=>grid.locator(`[data-rows="${rows}"][data-cols="${cols}"]`);
    const open=async()=>{
      await page.locator('[data-group=insert]').click();
      await button.click();
      await grid.waitFor();
    };
    await open();
    await page.keyboard.press('Escape');
    assert.equal(await grid.count(),0);
    assert.equal(await table.count(),0);

    await button.focus();
    await page.keyboard.press('Enter');
    await grid.waitFor();
    await page.keyboard.press('ArrowRight');
    assert.equal(await grid.locator('[data-picked]').count(),6);
    await page.keyboard.press('Enter');
    await table.waitFor();
    assert.equal(await table.locator('td').count(),6);
    await paper.evaluate(el=>el.editor.commands.undo());
    assert.equal(await table.count(),0);

    await open();
    const point=async el=>{
      const r=await el.boundingBox();
      await page.mouse.move(r.x+r.width/2,r.y+r.height/2,{steps:3});
    };
    await point(cell(1,1));
    await page.mouse.down();
    await point(cell(2,5));
    assert.equal(await grid.locator('[data-picked]').count(),10);
    await page.mouse.up();
    await table.waitFor();
    assert.equal(await table.locator('tr').count(),2);
    assert.equal(await table.locator('td').count(),10);
    const layout=await table.evaluate(t=>{
      const editor=t.closest('.ProseMirror'),cell=t.querySelector('td');
      return {offset:t.getBoundingClientRect().left-editor.getBoundingClientRect().left,
        center:(editor.getBoundingClientRect().width-t.getBoundingClientRect().width)/2,
        bg:getComputedStyle(cell).backgroundColor,shadow:getComputedStyle(cell).boxShadow};
    });
    assert.ok(Math.abs(layout.offset-layout.center)<1,JSON.stringify(layout));
    assert.equal(layout.bg,'rgba(0, 0, 0, 0)');
    assert.equal(layout.shadow,'none');
    await page.locator('[data-source-mode=split]').click();
    const source=page.locator('.tex-code .cm-content').first();
    const readSource=()=>source.evaluate(el=>el.cmView.view.state.doc.toString());
    assert.match(await readSource(),/\\begin\{tabular\}\{ccccc\}/);
    await page.locator('[data-source-mode=body]').click();
    await paper.evaluate(el=>el.editor.commands.undo());
    assert.equal(await table.count(),0);

    await page.locator('#document-zoom').evaluate(control=>{
      control.value='128';
      control.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await open();
    await page.locator('.table-size-picker > button').click();
    const bounds=await paper.boundingBox();
    await page.mouse.move(bounds.x+25,bounds.y+55);
    await page.mouse.down();
    await page.mouse.move(bounds.x+325,bounds.y+155,{steps:5});
    await page.mouse.up();
    await table.waitFor();
    const verifySize=async()=>{
      const {width,height}=await table.boundingBox();
      assert.ok(Math.abs(width-300)<5&&Math.abs(height-100)<5,JSON.stringify({width,height}));
    };
    await verifySize();
    await page.keyboard.type('A');
    await page.keyboard.press('Tab');
    await page.keyboard.type('B');
    assert.deepEqual((await table.locator('td').allTextContents()).slice(0,2),['A','B']);
    await page.locator('[data-source-mode=split]').click();
    const tex=await readSource();
    assert.match(tex,/\\centering/);
    assert.match(tex,/\\arraystretch/);
    assert.match(tex,/\\begin\{tabular\}\{\|p\{[\d.]+pt\}/);
    await page.locator('[data-source-mode=body]').click();
    await load(tex.replace('Original text','Reloaded text'));
    await paper.getByText('Reloaded text').first().waitFor();
    await verifySize();
    await table.locator('td').first().click();
    const rows=await table.locator('tr').count(),cols=await table.locator('tr').first().locator('td').count();
    await paper.evaluate(el=>{el.editor.commands.addRowAfter();el.editor.commands.addColumnAfter();});
    assert.equal(await table.locator('td').count(),(rows+1)*(cols+1));
    await paper.evaluate(el=>{el.editor.commands.undo();el.editor.commands.undo();});
    await verifySize();
    const drag=async(selector,dx,dy)=>{
      await table.locator('td').first().hover();
      assert.equal(await page.locator('.column-resize-handle').count(),0);
      const handle=page.locator(selector).first();
      const r=await handle.boundingBox();
      const x=r.x+r.width/2,y=r.y+r.height/2;
      await page.mouse.move(x,y);
      await page.mouse.down();
      await page.mouse.move(x+dx,y+dy,{steps:5});
      if(selector!=='.table-select-handle')await page.locator('.table-resize-guide').waitFor();
      await page.mouse.up();
    };
    const cellWidth=async()=> (await table.locator('td').first().boundingBox()).width;
    await drag('.table-resize-handle',70,45);
    const enlarged=await table.boundingBox(),before=await cellWidth();
    assert.ok(Math.abs(enlarged.width-370)<5&&Math.abs(enlarged.height-145)<5,JSON.stringify(enlarged));
    await drag('.table-column-resize',25,0);
    const after=await cellWidth();
    assert.ok(Math.abs(after-before-25)<2);
    await paper.evaluate(el=>el.editor.commands.undo());
    assert.ok(Math.abs(await cellWidth()-before)<1);
    await paper.evaluate(el=>el.editor.commands.undo());
    await verifySize();
    await paper.evaluate(el=>{el.editor.commands.redo();el.editor.commands.redo();});
    await page.locator('[data-source-mode=split]').click();
    const resized=await readSource();
    assert.notEqual(resized,tex);
    await page.locator('[data-source-mode=body]').click();
    await load(resized.replace('Reloaded text','Resized text'));
    await paper.getByText('Resized text').first().waitFor();
    const restored=await table.boundingBox();
    assert.ok(Math.abs(restored.width-enlarged.width)<2&&Math.abs(restored.height-enlarged.height)<2);
    assert.ok(Math.abs(await cellWidth()-after)<2);
    assert.deepEqual((await table.locator('td').allTextContents()).slice(0,2),['A','B']);
    const frame=await paper.boundingBox();
    assert.ok(Math.abs(restored.x+restored.width/2-frame.x-frame.width/2)<2);
    await drag('.table-select-handle',-70,60);
    const moved=await table.boundingBox();
    assert.ok(Math.abs(moved.y-restored.y-60)<2,JSON.stringify({moved,restored}));
    assert.ok(Math.abs(moved.x-restored.x+70)<2,JSON.stringify({moved,restored}));
    await page.locator('[data-source-mode=split]').click();
    const spaced=await readSource();
    assert.match(spaced,/\\vspace\*\{/);
    assert.match(spaced,/\\hspace\*\{/);
    await page.locator('[data-source-mode=body]').click();
    await paper.evaluate(el=>el.editor.commands.undo());
    assert.ok(Math.abs((await table.boundingBox()).x-restored.x)<2);
    await drag('.table-select-handle',-70,-45);
    assert.ok((await table.boundingBox()).y<(await paper.getByText('Resized text').first().boundingBox()).y);
    await page.locator('[data-source-mode=split]').click();
    const shifted=await readSource();
    assert.match(shifted,/\\hspace\*\{/);
    assert.ok(shifted.indexOf('\\begin{tabular}')<shifted.indexOf('Resized text'));
    await page.locator('[data-source-mode=body]').click();
    await load(shifted.replace('Resized text','Moved text'));
    await paper.getByText('Moved text').first().waitFor();
    assert.equal(await paper.locator('table').count(),1);
    assert.ok(Math.abs((await table.boundingBox()).x-moved.x)<2);
    assert.deepEqual((await table.locator('td').allTextContents()).slice(0,2),['A','B']);
    await load(spaced.replace('Resized text','Spaced text'));
    await paper.getByText('Spaced text').first().waitFor();
    const reopened=await table.boundingBox();
    const newFrame=await paper.boundingBox();
    assert.ok(Math.abs((reopened.x-newFrame.x)-(moved.x-frame.x))<2&&
      Math.abs((reopened.y-newFrame.y)-(moved.y-frame.y))<2,JSON.stringify({moved,reopened,frame,newFrame}));
    await load('\\documentclass{article}\n\\usepackage[UTF8]{ctex}\n\\begin{document}\nTyping here\n\\end{document}');
    await paper.getByText('Typing here').first().click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ControlOrMeta+Shift+6');
    await table.waitFor();
    const sizes=()=>table.evaluate(t=>({
      page:t.closest('.ProseMirror').clientWidth,width:t.offsetWidth,
      cells:[...t.rows[0].cells].map(c=>c.offsetWidth),
      rows:[...t.rows].map(r=>r.offsetHeight),
    }));
    const contentSized=await sizes();
    assert.ok(contentSized.width<contentSized.page-20,JSON.stringify(contentSized));
    await page.locator('[data-source-mode=split]').click();
    assert.match(await readSource(),/\\begin\{tabular\}\{cc\}/);
    await page.locator('[data-source-mode=body]').click();
    await table.locator('td').first().click();
    await revealToolbar(page);
    await page.locator('.ribbon-tabs [data-group=table]').click();
    const fitPage=page.getByLabel(/适应页宽|Fit page width/);
    if(!await fitPage.isVisible()){
      await page.locator('.ribbon-group.is-collapsed').filter({has:fitPage}).locator('.ribbon-group-toggle').click();
      await fitPage.waitFor({state:'visible'});
    }
    await fitPage.check();
    await table.locator('td').first().click();
    const initial=await sizes();
    assert.ok(Math.abs(initial.width-initial.page)<2,JSON.stringify(initial));
    assert.equal(initial.cells.length,2);
    assert.ok(Math.abs(initial.cells[0]-initial.cells[1])<=1);
    assert.equal(initial.rows.length,2);
    assert.ok(initial.rows[0]>20);
    const phrase='These words stay in one cell and wrap naturally when they reach its edge.';
    await page.keyboard.type('These words');
    assert.deepEqual(await sizes(),initial,'ordinary spaces do not force line breaks');
    await page.keyboard.type(phrase.slice('These words'.length));
    const grown=await sizes();
    assert.ok(grown.rows[0]>initial.rows[0]);
    assert.deepEqual(grown.cells,initial.cells);
    assert.equal(grown.rows[1],initial.rows[1]);
    await page.keyboard.press('Tab');
    const chinese='中文内容写到列边界时自动折行，所在行随文字增加而增高。'.repeat(3);
    await page.keyboard.insertText(chinese);
    assert.ok((await sizes()).rows[0]>grown.rows[0]);
    assert.deepEqual((await sizes()).cells,initial.cells);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.type('D');
    await page.keyboard.press('Tab');
    await page.keyboard.type('E');
    const expected=[phrase,chinese,'','D','E',''];
    assert.deepEqual(await table.locator('td').allTextContents(),expected);
    const filled=await sizes();
    await page.locator('[data-source-mode=split]').click();
    const wrapped=await readSource();
    assert.ok(wrapped.includes(phrase)&&wrapped.includes(chinese));
    assert.match(wrapped,/\\begin\{tabular\}\{(?:>\{\\centering\\arraybackslash\})?p\{[\d.]+pt\}(?:>\{\\centering\\arraybackslash\})?p\{[\d.]+pt\}\}/);
    assert.match(wrapped,/\\toprule/);
    assert.doesNotMatch(wrapped,/\\newline/);
    await page.locator('[data-source-mode=body]').click();
    await load(wrapped.replace('Typing here','Reopened grid'));
    await paper.getByText('Reopened grid').first().waitFor();
    assert.deepEqual(await table.locator('td').allTextContents(),expected);
    assert.deepEqual(await sizes(),filled,'reopening preserves the wrapping grid');

    assert.deepEqual(errors,[]);
    console.log('PASS',browserType.name(),'table grid, draw, resize, move, split, reload, edit and undo');
  }finally{await browser.close();}
}

(async()=>{
  const server=createXeReferenceServer();
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  try{await verify(process.env.WEBKIT?webkit:chromium,'http://127.0.0.1:'+server.address().port);}
  finally{server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
