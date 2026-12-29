const {openEngineReference,openXeReference,createXeReferenceServer}=require('./xe-reference-page.cjs');
const { revealToolbar } = require('./workspace-ui-helpers.cjs');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const server = createXeReferenceServer();

const paragraph = index => `Paragraph ${String(index + 1).padStart(3, '0')}. The quick brown fox jumps over the lazy dog while the typesetter chooses line endings across several pages.`;
const paragraphs = Array.from({ length: 48 }, (_, index) => paragraph(index)).join('\n\n');
const main = `\\documentclass[a4paper]{article}\\usepackage[margin=2.2cm]{geometry}\\usepackage{indentfirst}\n\\begin{document}\n\\section{Stable layout}\n\n${paragraphs}\n\n\\input{child}\n\nAfter the child.\n\\end{document}\n`;
const child = `\\section{Child section}\n\n${paragraphs.slice(0, 900)}\n`;

async function fontLayout(browser,url,delayed) {
  const page = await browser.newPage({viewport:{width:1440,height:950},locale:'en-US'});
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  let release,held=false;
  const gate=new Promise(resolve=>{release=resolve;});
  if(delayed)await page.route(/\/FandolSong-Regular\.woff2(?:\?|$)/i,async route=>{
    held=true;
    await gate;
    await route.continue();
  });
  await openEngineReference(page,url,'lualatex');
  const prefix='实验记录：本段用于检验字体加载前后编辑器的光标与排版是否稳定。每次测量使用同样的文字和输入速度。';
  const filler='这段文字记录两栏版式、目录以及公式引用的基础数据。研究者应核对每页的文字顺序、行高与页面边界。测量时逐步记录每个输入事件并验证原始文稿。'.repeat(3);
  const source='\\documentclass[a4paper]{article}\n\\ifdefined\\directlua\\PassOptionsToPackage{fontset=fandol}{ctex}\\fi\n\\usepackage[UTF8]{ctex}\n\\begin{document}\n'+[prefix,...Array(27).fill(filler)].join('\n\n')+'\n\\end{document}\n';
  await page.locator('#file').setInputFiles({name:'font-probe.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
  const el=page.locator('.document-page .ProseMirror').first();
  const p=el.locator(':scope > p').first();
  await p.waitFor({state:'attached'});
  await page.waitForFunction(()=>document.querySelector('.document-page .ProseMirror')?.textContent.includes('实验记录'));
  await p.click({position:{x:50,y:5}});
  await el.evaluate(el=>{
    const view=el.editor.view,{doc,selection}=view.state;
    view.dispatch(view.state.tr.setSelection(selection.constructor.create(doc,doc.firstChild.nodeSize-1)));
  });
  if(!delayed)await page.evaluate(()=>document.fonts.ready);
  await page.evaluate(()=>{
    window.trace={loaded:false,full:0,local:0};
    document.fonts.addEventListener('loadingdone',event=>{
      if(event.fontfaces.some(face=>face.family==='FandolSong'&&face.status==='loaded'))trace.loaded=true;
    });
    window.addEventListener('lineae-layout',event=>{
      if(event.detail?.scope==='paragraph')trace.local++;
      else if(trace.loaded)trace.full++;
    });
  });
  await page.keyboard.type('abcdefgh',{delay:32});
  await page.waitForFunction(()=>trace.local>0);
  if(delayed)assert.ok(held);
  release();
  await page.keyboard.type('ijklmnopqrstuvwx',{delay:32});
  if(delayed)await page.waitForFunction(()=>trace.loaded&&trace.full>0);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const count=await page.evaluate(()=>trace.local);
  await page.keyboard.type('y');
  await page.waitForFunction(count=>trace.local>count,count);
  const result=await el.evaluate(el=>{
    const view=el.editor.view,{doc,selection}=view.state;
    const box=el.getBoundingClientRect();
    const point=r=>[r.left-box.left,r.top-box.top];
    const paragraphs=[...el.children].map(p=>{
      const breaks=[...p.querySelectorAll('.tex-paragraph-break,.pagination-line-break')];
      return [point(p.getBoundingClientRect()),breaks.map(b=>[view.posAtDOM(b,0),point(b.getBoundingClientRect())])];
    });
    return {text:doc.textContent,caret:point(view.coordsAtPos(selection.head)),paragraphs,
      pos:selection.head,focus:document.activeElement===el,full:trace.full,
      sheets:document.querySelectorAll('.document-sheet').length};
  });
  assert.deepEqual(errors,[]);
  assert.equal(result.text,[prefix+'abcdefghijklmnopqrstuvwxy',...Array(27).fill(filler)].join(''));
  assert.equal(result.pos,prefix.length+26);
  assert.ok(result.focus);
  assert.ok(result.sheets>1&&result.paragraphs.some(([,breaks])=>breaks.length>0));
  assert.equal(result.full,delayed?1:0,'One full layout for the loaded font, then paragraph updates');
  await page.close();
  return {caret:result.caret,paragraphs:result.paragraphs,sheets:result.sheets};
}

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
    assert.ok(Math.abs(compact.sheets[1][0]-compact.sheets[0][0]-compact.sheets[0][1])<=1,'Folded sheets share one seam');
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
    await standalone.close();

    const url='http://127.0.0.1:'+server.address().port;
    const warm=await fontLayout(browser,url,false);
    assert.deepEqual(await fontLayout(browser,url,true),warm,'Late fonts preserve breaks, pages and caret');

    assert.deepEqual(errors, []);
    console.log('PASS pagination stability and page breaks');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
