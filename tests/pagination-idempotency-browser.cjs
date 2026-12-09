const {openXeReference}=require('./xe-reference-page.cjs');
const { revealToolbar } = require('./workspace-ui-helpers.cjs');
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const paragraph = index => `Paragraph ${String(index + 1).padStart(3, '0')}. The quick brown fox jumps over the lazy dog while the typesetter chooses line endings across several pages.`;
const paragraphs = Array.from({ length: 48 }, (_, index) => paragraph(index)).join('\n\n');
const main = `\\documentclass[a4paper]{article}\\usepackage[margin=2.2cm]{geometry}\\usepackage{indentfirst}\n\\begin{document}\n\\section{Stable layout}\n\n${paragraphs}\n\n\\input{child}\n\nAfter the child.\n\\end{document}\n`;
const child = `\\section{Child section}\n\n${paragraphs.slice(0, 900)}\n`;

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page,'http://127.0.0.1:' + server.address().port);
    await page.evaluate(async ({ main, child }) => {
      const root = await navigator.storage.getDirectory();
      window.folder = await root.getDirectoryHandle('stability', { create: true });
      const put = async (name, text) => {
        const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      };
      await put('main.tex', main);
      await put('child.tex', child);
      window.showDirectoryPicker = async () => folder;
    }, { main, child });
    await revealToolbar(page);
    await page.locator('[data-group=files]').click();
    await page.locator('#project-open').click();
    await page.locator('[data-file-path="child.tex"] h1').waitFor();

    const snapshot = () => page.evaluate(() => {
      const pageElement = document.querySelector('.document-page');
      const pageRect = pageElement.getBoundingClientRect();
      const zoom = pageRect.width / pageElement.offsetWidth || 1;
      return {
        pageCount: Number(pageElement.dataset.pageCount),
        editorWidth: document.querySelector('.ProseMirror')?.clientWidth,
        regions: [...document.querySelectorAll('[data-project-region]')].map(region => {
          const rect = region.getBoundingClientRect();
          return [region.dataset.filePath, Math.round((rect.top - pageRect.top) / zoom), Math.round(rect.height / zoom)];
        }),
      };
    });
    const stable = async () => {
      let previous = '';
      let same = 0;
      for (let attempt = 0; attempt < 60; attempt++) {
        const current = JSON.stringify(await snapshot());
        same = current === previous ? same + 1 : 1;
        previous = current;
        if (same >= 3) return JSON.parse(current);
        await page.waitForTimeout(150);
      }
      throw new Error('Pagination did not stabilize');
    };

    const baseline = await stable();
    assert.ok(baseline.pageCount >= 2, 'The fixture spans multiple pages');

    await page.locator('[data-source-mode=split]').click();
    await page.waitForTimeout(800);
    await page.locator('[data-source-mode=body]').click();
    const afterFirstSwitch = await stable();
    assert.equal(afterFirstSwitch.pageCount, baseline.pageCount, 'Split round-trip keeps the page count');
    assert.deepEqual(afterFirstSwitch.regions, baseline.regions, 'Split round-trip keeps file boundaries in place');

    await page.locator('[data-source-mode=split]').click();
    await page.waitForTimeout(800);
    await page.locator('[data-source-mode=body]').click();
    const afterSecondSwitch = await stable();
    assert.equal(afterSecondSwitch.pageCount, baseline.pageCount, 'Repeated split round-trips stay stable');
    assert.deepEqual(afterSecondSwitch.regions, baseline.regions);

    await page.evaluate(() => { window.__layoutCount = 0; window.addEventListener('lineae-layout', () => window.__layoutCount += 1); });
    await page.locator('.document-status input[type=range]').evaluate(node => { node.value = 150; node.dispatchEvent(new Event('input', { bubbles: true })); });
    const at150 = await stable();
    assert.equal(await page.evaluate(() => window.__layoutCount), 0, 'Zooming does not schedule pagination');
    assert.equal(at150.pageCount, baseline.pageCount, 'Zoom 150 keeps the page count');
    assert.deepEqual(at150.regions, baseline.regions, 'Zoom 150 keeps file boundaries');
    await page.evaluate(() => { window.__layoutCount = 0; });
    await page.locator('.document-status input[type=range]').evaluate(node => { node.value = 100; node.dispatchEvent(new Event('input', { bubbles: true })); });
    const afterZoom = await stable();
    assert.equal(await page.evaluate(() => window.__layoutCount), 0, 'Returning to 100% does not schedule pagination');
    assert.equal(afterZoom.pageCount, baseline.pageCount, 'Returning to 100% zoom restores the same pagination');
    assert.deepEqual(afterZoom.regions, baseline.regions);

    const standalone = await browser.newPage({ viewport:{width:1440,height:950},locale:'en-US' });
    standalone.on('pageerror',error=>errors.push(error.message));
    await openXeReference(standalone,'http://127.0.0.1:' + server.address().port);
    await revealToolbar(standalone);
    const paper = standalone.locator('.document-page');
    const editable = paper.locator('.ProseMirror');
    const sheets = paper.locator('.document-sheet');
    const gap = paper.locator('.document-page-gap').first();
    const readSource = async () => {
      await standalone.evaluate(()=>{
        navigator.clipboard.writeText=async value=>{window.copied=value;};
      });
      await standalone.locator('[data-source-mode=source]').click();
      await standalone.locator('.tex-actions button').nth(2).click();
      const text=await standalone.evaluate(()=>window.copied);
      await standalone.locator('[data-source-mode=body]').click();
      return text;
    };
    const load = text => standalone.locator('input[type=file]').first().setInputFiles({
      name:'page-break.tex',mimeType:'text/plain',buffer:Buffer.from(text),
    });
    const latex = body => '\\documentclass{article}\n\\begin{document}\n\n'+body+'\n\n\\end{document}\n';
    const waitForPages = count => standalone.waitForFunction(count=>
      document.querySelector('.document-page')?.dataset.pageCount===String(count),count);
    await standalone.locator('[data-group=insert]').click();
    await standalone.locator('.ribbon').getByRole('button',{name:/New page/i}).click();
    await waitForPages(2);
    assert.deepEqual(await editable.evaluate(el=>[...el.children].map(node=>node.tagName)),['P','DIV','P']);
    await standalone.keyboard.insertText('After from toolbar');
    await editable.locator('p').first().click();
    await standalone.keyboard.insertText('Before from toolbar');
    assert.match(await readSource(),/Before from toolbar\s+\\newpage\s+After from toolbar/);

    const leading = latex('\\newpage\n\nSecond sheet');
    await load(leading);
    await editable.locator('p').filter({hasText:'Second sheet'}).waitFor();
    await waitForPages(2);
    assert.equal(await readSource(),leading,'A synthetic line before an imported break preserves the source');
    await editable.locator('p').first().click();
    await standalone.keyboard.insertText('First sheet');
    assert.equal(await readSource(),latex('First sheet\n\n\\newpage\n\nSecond sheet'));

    const statusBar = standalone.locator('.document-status');
    const pageLabel = statusBar.locator('.document-status-page');
    const wordLabel = statusBar.locator('.document-status-words');
    const characterLabel = statusBar.locator('.document-status-characters');
    const waitForStatus = (selector,text) => standalone.waitForFunction(({selector,text})=>
      document.querySelector(selector)?.textContent===text,{selector,text});
    await waitForStatus('.document-status-words','4 words');
    assert.equal(await characterLabel.textContent(),'23 characters');
    await standalone.locator('main').evaluate(main=>{main.scrollTop=0;});
    await waitForStatus('.document-status-page','Page 1 of 2');
    await standalone.locator('main').evaluate(main=>{main.scrollTop=main.scrollHeight;});
    await waitForStatus('.document-status-page','Page 2 of 2');
    await editable.locator('p').first().click();
    await standalone.keyboard.press(process.platform==='darwin'?'Meta+ArrowLeft':'Home');
    await standalone.keyboard.press(process.platform==='darwin'?'Meta+Shift+ArrowRight':'Shift+End');
    await waitForStatus('.document-status-words','2 words selected');
    assert.equal(await characterLabel.textContent(),'11 characters');
    await statusBar.getByRole('button',{name:'Zoom in',exact:true}).click();
    assert.equal(await statusBar.locator('input[type=range]').inputValue(),'105');
    assert.equal(await wordLabel.textContent(),'2 words selected','Zoom buttons retain the document selection');
    await statusBar.getByRole('button',{name:'Zoom out',exact:true}).click();
    assert.equal(await statusBar.locator('input[type=range]').inputValue(),'100');
    await standalone.keyboard.press('ArrowLeft');
    await waitForStatus('.document-status-words','4 words');
    // A compilation notice can arrive while the narrow status bar is visible.
    const compileNotice = statusBar.locator('.document-status-compile');
    await compileNotice.evaluate(notice => {
      notice.hidden = false;
      notice.textContent = 'Compilation failed';
    });
    // 358 CSS pixels also exercises the space left by a classic scrollbar on a 375px window.
    for (const width of [375,358]) {
      await standalone.setViewportSize({width,height:800});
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
        const result=[word.top===characters.top,characters.right<=actions.left,
          zoomButtons.length===2&&zoomButtons.every(button=>button.width>0&&
            button.left>=modes.getBoundingClientRect().right-1&&button.right<=bounds.right-1),
          tabs.length===3&&tabs.every(tab=>tab.scrollWidth<=tab.clientWidth+1)&&Math.max(...widths)-Math.min(...widths)<.1];
        notice.textContent=previous.text;notice.hidden=previous.hidden;
        return result;
      });
      assert.deepEqual(compactStats,[true,true,true,true],`Counts, zoom and mode labels remain visible with a notice at ${width}px`);
      assert.ok(await compileNotice.isVisible(), `The notice remains visible at ${width}px`);
    }
    await compileNotice.evaluate(notice => {
      notice.hidden = true;
      notice.textContent = '';
    });
    await standalone.setViewportSize({width:1440,height:950});

    await standalone.waitForTimeout(400);
    const headerFooter = await standalone.evaluate(async()=>{
      const geometry=()=>[...document.querySelectorAll('.document-sheet,#editor,.header-footer-tools > section')].map(el=>{
        const {x,y,width,height}=el.getBoundingClientRect();
        return [x,y,width,height];
      });
      let layouts=0;
      const count=()=>layouts++;
      window.addEventListener('lineae-layout',count);
      document.querySelector('[data-group="headerFooter"]').click();
      const initial=geometry();
      await new Promise(resolve=>setTimeout(resolve,240));
      window.removeEventListener('lineae-layout',count);
      return {initial,settled:geometry(),layouts,focused:document.activeElement.closest('.hf-cell')!==null};
    });
    assert.deepEqual(headerFooter.initial,headerFooter.settled);
    assert.equal(headerFooter.layouts,0,'Switching to Header & Footer schedules no pagination');
    assert.equal(headerFooter.focused,false);
    assert.equal(await editable.getAttribute('contenteditable'),'false');
    assert.equal(await sheets.first().locator('.page-region-guide[data-region=header]').isVisible(),true);
    await editable.locator('p').first().dblclick();
    assert.equal(await editable.getAttribute('contenteditable'),'true');
    await standalone.locator('[data-group=headerFooter]').click();
    await standalone.keyboard.press('Escape');
    assert.equal(await editable.getAttribute('contenteditable'),'true');

    const positions = () => paper.evaluate(el=>{
      const {top}=el.getBoundingClientRect();
      const rect = node=>{
        const box=node.getBoundingClientRect();
        return [Math.round(box.top-top),Math.round(box.height)];
      };
      return {sheets:[...el.querySelectorAll('.document-sheet')].map(rect),
        paragraphs:[...el.querySelectorAll('.ProseMirror > p')].map(rect)};
    });
    const original = await positions();
    const sourceBeforeToggle = await readSource();
    await gap.dblclick();
    const compact = await positions();
    assert.equal(compact.sheets.length,2);
    assert.ok(compact.sheets[0][1]<original.sheets[0][1]-100,'Double-click hides the vertical margins');
    assert.ok(compact.paragraphs[1][0]>=compact.sheets[1][0],'Second-page text stays on the second sheet');
    assert.equal(await readSource(),sourceBeforeToggle);
    await standalone.emulateMedia({media:'print'});
    assert.deepEqual(await positions(),original,'Print uses the original physical page layout');
    await standalone.emulateMedia({media:'screen'});
    await gap.dblclick();
    assert.deepEqual(await positions(),original,'Double-click restores the exact page geometry');
    const longParagraph = Array.from({length:90},(_,index)=>paragraph(index)).join(' ');
    await load(latex(longParagraph));
    await standalone.waitForFunction(()=>document.querySelector('.pagination-line-break'));
    const slots=paper.locator('.document-sheets > [data-physical-page]');
    const longCount = await slots.count();
    await gap.dblclick();
    const textFits = await paper.evaluate(el=>{
      const range=document.createRange();
      const prose=el.querySelector('.ProseMirror > p');
      const pages=[...el.querySelectorAll('.document-sheets > [data-physical-page]')].map(sheet=>sheet.getBoundingClientRect());
      return [...prose.childNodes].filter(node=>node.nodeType===Node.TEXT_NODE).every(node=>{
        range.selectNodeContents(node);
        return [...range.getClientRects()].every(line=>pages.some(sheet=>line.top>=sheet.top-1&&line.bottom<=sheet.bottom+1));
      });
    });
    assert.equal(await slots.count(),longCount);
    assert.equal(textFits,true,'Automatically wrapped text stays within the compact pages');
    await load(latex('你好世界'));
    await waitForStatus('.document-status-words','2 words');
    assert.equal(await characterLabel.textContent(),'4 characters');
    await load(latex('Hi 👩🏽‍💻'));
    await waitForStatus('.document-status-words','1 word');
    await waitForStatus('.document-status-characters','4 characters');
    assert.equal(await wordLabel.textContent(),'1 word');
    await standalone.locator('[data-source-mode=source]').click();
    await pageLabel.waitFor({state:'hidden'});
    await waitForStatus('.document-status-words','7 words');
    assert.equal(await wordLabel.evaluate(node=>node.parentElement.title),'LaTeX source statistics');
    await standalone.locator('[data-source-mode=body]').click();
    await waitForStatus('.document-status-words','1 word');

    await standalone.evaluate(()=>{
      window.showSaveFilePicker=async()=>({
        name:'page-break.tex',
        async createWritable(){
          return {write:()=>new Promise(resolve=>{window.finishSave=resolve;}),close:async()=>{}};
        },
      });
    });
    await standalone.locator('[data-group=files]').click();
    await standalone.locator('.file-ribbon').getByRole('button',{name:/Save as/i}).click();
    const saving = statusBar.locator('.document-status-save');
    await saving.waitFor();
    await standalone.waitForFunction(()=>typeof window.finishSave==='function');
    await standalone.evaluate(()=>window.finishSave());
    await saving.waitFor({state:'hidden'});
    await waitForStatus('#status','Saved');
    await statusBar.locator('#status').waitFor({state:'hidden'});
    await standalone.close();

    assert.deepEqual(errors, []);
    console.log('PASS pagination stability, page breaks, and document status');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
