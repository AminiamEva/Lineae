const { openXeReference, createXeReferenceServer } = require('./xe-reference-page.cjs');
const { revealToolbar } = require('./workspace-ui-helpers.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const source = [
  '\\documentclass{article}',
  '\\begin{document}',
  '',
  'First sheet',
  '',
  '\\newpage',
  '',
  'Second sheet',
  '',
  '\\end{document}',
].join('\n');

(async () => {
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({viewport:{width:1440,height:950},locale:'en-US'});
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    await openXeReference(page,'http://127.0.0.1:' + server.address().port);
    const editable = page.locator('.document-page .ProseMirror');
    await page.locator('input[type=file]').first().setInputFiles({
      name:'status.tex',mimeType:'text/plain',buffer:Buffer.from(source),
    });
    await editable.locator('p').filter({hasText:'Second sheet'}).waitFor();
    await page.locator('.document-page[data-page-count="2"]').waitFor();

    const statusBar = page.locator('.document-status');
    const chrome = await statusBar.evaluate(footer=>{
      const bounds=footer.getBoundingClientRect();
      return {height:bounds.height,gap:bounds.top-document.querySelector('main').getBoundingClientRect().bottom};
    });
    assert.deepEqual(chrome,{height:26,gap:4},'The compact bar returns space to the editor');
    const pageLabel = statusBar.locator('.document-status-page');
    const wordLabel = statusBar.locator('.document-status-words');
    const characterLabel = statusBar.locator('.document-status-characters');
    const waitForStatus = (selector,text) => page.waitForFunction(({selector,text})=>
      document.querySelector(selector)?.textContent===text,{selector,text});
    await waitForStatus('.document-status-words','4 words');
    assert.equal(await characterLabel.textContent(),'23 characters');
    await page.locator('main').evaluate(main=>{main.scrollTop=0;});
    await waitForStatus('.document-status-page','Page 1 of 2');
    const countText=await wordLabel.evaluateHandle(label=>label.firstChild);
    await page.locator('main').evaluate(main=>{main.scrollTop=main.scrollHeight;});
    await waitForStatus('.document-status-page','Page 2 of 2');
    assert.ok(await countText.evaluate(text=>text.isConnected),'scrolling should leave word counts intact');
    await countText.dispose();
    await editable.locator('p').first().click();
    await page.keyboard.press(process.platform==='darwin'?'Meta+ArrowLeft':'Home');
    await page.keyboard.press(process.platform==='darwin'?'Meta+Shift+ArrowRight':'Shift+End');
    await waitForStatus('.document-status-words','2 words selected');
    assert.equal(await characterLabel.textContent(),'11 characters');
    await statusBar.getByRole('button',{name:'Zoom in',exact:true}).click();
    assert.equal(await statusBar.locator('input[type=range]').inputValue(),'105');
    assert.equal(await wordLabel.textContent(),'2 words selected','Zoom buttons retain the document selection');
    await statusBar.getByRole('button',{name:'Zoom out',exact:true}).click();
    assert.equal(await statusBar.locator('input[type=range]').inputValue(),'100');
    await page.keyboard.press('ArrowLeft');
    await waitForStatus('.document-status-words','4 words');
    // A compilation notice can arrive while the narrow status bar is visible.
    const compileNotice = statusBar.locator('.document-status-compile');
    await compileNotice.evaluate(notice => {
      notice.hidden = false;
      notice.textContent = 'Compilation failed';
    });
    // 358 CSS pixels also exercises the space left by a classic scrollbar on a 375px window.
    for (const width of [375,358]) {
      await page.setViewportSize({width,height:800});
      const compactStats = await statusBar.evaluate(footer=>{
        // A save can finish at any time during a resize. Exercise the
        // occupied notice region even on a fast machine where it has cleared.
        const notice=footer.querySelector('#status');
        const previous={text:notice.textContent,hidden:notice.hidden};
        notice.textContent='Saved';notice.hidden=false;
        const word=footer.querySelector('.document-status-words').getBoundingClientRect();
        const characters=footer.querySelector('.document-status-characters').getBoundingClientRect();
        const actions=footer.querySelector('.document-status-actions').getBoundingClientRect();
        const bounds=footer.getBoundingClientRect();
        const modes=footer.querySelector('.tex-modes');
        const tabs=[...modes.querySelectorAll('button')];
        const widths=tabs.map(tab=>tab.getBoundingClientRect().width);
        const zoomButtons=[...footer.querySelectorAll('.document-zoom button')].map(button=>button.getBoundingClientRect());
        const result=[bounds.height===26,word.top===characters.top,characters.right<=actions.left,
          zoomButtons.length===2&&zoomButtons.every(button=>button.width>0&&
            button.left>=modes.getBoundingClientRect().right-1&&button.right<=bounds.right-1),
          tabs.length===3&&tabs.every(tab=>tab.scrollWidth<=tab.clientWidth+1)&&Math.max(...widths)-Math.min(...widths)<.1];
        notice.textContent=previous.text;notice.hidden=previous.hidden;
        return result;
      });
      assert.deepEqual(compactStats,[true,true,true,true,true],`Counts, zoom and mode labels fit the compact bar with a notice at ${width}px`);
      assert.ok(await compileNotice.isVisible(), `The notice remains visible at ${width}px`);
    }
    await compileNotice.evaluate(notice => {
      notice.hidden = true;
      notice.textContent = '';
    });
    await page.setViewportSize({width:1440,height:950});
    const latex = body => '\\documentclass{article}\n\\begin{document}\n\n'+body+'\n\n\\end{document}\n';
    const load = text => page.locator('input[type=file]').first().setInputFiles({
      name:'status.tex',mimeType:'text/plain',buffer:Buffer.from(text),
    });
    await load(latex('你好世界'));
    await waitForStatus('.document-status-words','2 words');
    assert.equal(await characterLabel.textContent(),'4 characters');
    await load(latex('Hi 👩🏽‍💻'));
    await waitForStatus('.document-status-words','1 word');
    await waitForStatus('.document-status-characters','4 characters');
    assert.equal(await wordLabel.textContent(),'1 word');
    await page.locator('[data-source-mode=source]').click();
    await pageLabel.waitFor({state:'hidden'});
    await waitForStatus('.document-status-words','7 words');
    assert.equal(await wordLabel.evaluate(node=>node.parentElement.title),'LaTeX source statistics');
    // A combining mark can join the preceding character when statistics
    // strip newlines, even across CodeMirror Text storage boundaries.
    const sourceEditor=page.locator('.tex-code .cm-content');
    const initial=await sourceEditor.evaluate(el=>el.cmView.view.state.doc.toString());
    const replaceCode=text=>sourceEditor.evaluate((el,text)=>{
      const view=el.cmView.view;
      view.dispatch({changes:{from:0,to:view.state.doc.length,insert:text},selection:{anchor:0}});
    },text);
    await replaceCode('e'+'\n\u0301e'.repeat(128));
    await waitForStatus('.document-status-characters','129 characters');
    await sourceEditor.evaluate(el=>el.cmView.view.dispatch({changes:{from:1,insert:'x'}}));
    await waitForStatus('.document-status-characters','130 characters');
    await replaceCode(initial);
    await waitForStatus('.document-status-words','7 words');
    await page.locator('[data-source-mode=body]').click();
    await waitForStatus('.document-status-words','1 word');

    // Tauri's confirm is asynchronous. On macOS the save sheet cannot open
    // while the unfinished-formula warning is still attached to the window.
    await load(latex('$\\displaystyle\\sqrt{\\sqrt{\\placeholder{}}}$'));
    await editable.locator('math-field').first().waitFor();
    await page.evaluate(()=>{
      window.pickerCalls = 0;
      window.confirm = message => new Promise(resolve=>{
        window.saveWarning = message;
        window.chooseSave = resolve;
      });
      window.showSaveFilePicker = async()=>{
        window.pickerCalls++;
        throw new DOMException('Cancelled','AbortError');
      };
    });
    await revealToolbar(page);
    await page.locator('[data-group=files]').click();
    const save = page.locator('[data-document-action=save]');
    const saving = statusBar.locator('.document-status-save');
    await save.click();
    await page.waitForFunction(()=>window.saveWarning?.includes('placeholders'));
    assert.equal(await page.evaluate(()=>window.pickerCalls),0,'Await the warning before launching the file picker');
    await save.click();
    await page.evaluate(()=>window.chooseSave(false));
    await saving.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.pickerCalls),0,'Cancelling leaves the document untouched');
    assert.doesNotMatch(await statusBar.locator('#status').innerText(),/Save in progress/);
    await page.evaluate(()=>{window.confirm=async()=>{throw new Error('Dialog unavailable');};});
    await save.click();
    await waitForStatus('#status','Dialog unavailable');
    await saving.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.pickerCalls),0,'A failed confirmation must never approve a save');
    await page.evaluate(()=>{window.confirm=async()=>true;});
    await save.click();
    await waitForStatus('#status','Save cancelled');
    await saving.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.pickerCalls),1);
    await page.evaluate(()=>{
      window.showSaveFilePicker=async()=>({
        name:'page-break.tex',
        async createWritable(){
          return {write:()=>new Promise(resolve=>{window.finishSave=resolve;}),close:async()=>{}};
        },
      });
    });
    await page.locator('.file-ribbon').getByRole('button',{name:/Save as/i}).click();
    await saving.waitFor();
    await page.waitForFunction(()=>typeof window.finishSave==='function');
    await page.evaluate(()=>window.finishSave());
    await saving.waitFor({state:'hidden'});
    await waitForStatus('#status','Saved');
    await statusBar.locator('#status').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('PASS document status counts, zoom, and compact layout');
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
