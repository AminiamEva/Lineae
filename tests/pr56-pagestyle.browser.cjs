// Step 1 page-number truth: compare the visible page number of every sheet
// with the XeLaTeX snapshot. A number is classified as top/bottom and
// left/center/right from its real rectangle inside the sheet.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');
const { revealToolbar, revealRibbonControl } = require('./workspace-ui-helpers.cjs');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

function baseline(name) {
  return JSON.parse(readFileSync(resolve(__dirname, 'fixtures/chinese/expected', `${name}.json`), 'utf8'));
}

function pageNumberPlacement(data, pageIndex) {
  const number = String(pageIndex + 1);
  const page = data.pages[pageIndex];
  for (const [vertical, inRegion] of [['top', word => word.y < 60], ['bottom', word => word.y > 780]]) {
    const region = page.words.filter(inRegion);
    let candidates = region.filter(word => word.text === number);
    if (!candidates.length) continue;
    if (candidates.length > 1) {
      const cjk = region.filter(word => /[\u4e00-\u9fff]/.test(word.text));
      const score = word => cjk.length ? Math.min(...cjk.map(item => Math.abs(item.x - word.x))) : Math.abs(word.x - 297.6);
      candidates = [candidates.reduce((best, item) => score(item) > score(best) ? item : best)];
    }
    const word = candidates[0];
    return { vertical, horizontal: word.x < 150 ? 'left' : word.x > 450 ? 'right' : 'center', x: word.x, y: word.y };
  }
  return { vertical: 'none', horizontal: 'none' };
}

async function visibleNumbers(page) {
  return page.evaluate(() => [...document.querySelectorAll('.document-sheet')].map(sheet => {
    const sheetRect = sheet.getBoundingClientRect();
    const classify = element => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || (!rect.width && !rect.height)) return null;
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const ratio = (centerX - sheetRect.left) / sheetRect.width;
      return {
        vertical: centerY < sheetRect.top + sheetRect.height / 2 ? 'top' : 'bottom',
        horizontal: ratio < 0.34 ? 'left' : ratio > 0.66 ? 'right' : 'center',
        text: element.textContent.trim(),
      };
    };
    const numbers = [...sheet.querySelectorAll('.document-page-number')].map(classify).filter(Boolean);
    const slots = [...sheet.querySelectorAll('.document-page-header span,.document-page-footer span')].map(classify).filter(Boolean);
    return numbers.length ? numbers : slots;
  }));
}

const FIXTURES = [
  'pr56-pagestyle-plain',
  'pr56-pagestyle-headings',
  'pr56-pagestyle-headings-twoside',
  'pr56-pagestyle-empty',
  'pr56-pagestyle-fancy-twoside',
  'pr56-pagestyle-fancy-firstpage',
  'pr56-pagestyle-thispage',
  'pr56-pagestyle-lastwins',
  'pr56-pagestyle-maketitle',
  'pr56-pagestyle-book',
  'pr56-pagestyle-report',
];

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    const failures = [];
    for (const name of FIXTURES) {
      const data = baseline(name);
      const source = readFileSync(resolve(__dirname, 'fixtures', 'chinese', `${name}.tex`));
      try {
        await page.locator('input[type=file]').first().setInputFiles({ name: `${name}.tex`, mimeType: 'text/plain', buffer: source });
        await page.waitForFunction(pages => document.querySelectorAll('.document-sheet').length >= pages, data.pages.length, { timeout: 30000 });
        await page.waitForTimeout(1600);
        const sheets = await visibleNumbers(page);
        assert.equal(sheets.length, data.pages.length, `${name} sheet count ${sheets.length} != ${data.pages.length}`);
        for (let index = 0; index < data.pages.length; index++) {
          const expected = pageNumberPlacement(data, index);
          const candidates = sheets[index];
          const label = `${name} page ${index + 1}`;
          if (expected.vertical === 'none') {
            assert.equal(candidates.length, 0, `${label} should show no page number, got ${JSON.stringify(candidates)}`);
            continue;
          }
          assert.ok(
            candidates.some(item => item.vertical === expected.vertical && item.horizontal === expected.horizontal),
            `${label} expected ${expected.vertical}-${expected.horizontal} got ${JSON.stringify(candidates)}`,
          );
        }
        console.log(`ok   ${name}`);
      } catch (error) {
        failures.push(`${name}: ${error.message}`);
        console.log(`FAIL ${name}: ${error.message}`);
      } finally {
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForTimeout(400);
      }
    }
    const perPage=[
      {name:'thispage-empty',source:String.raw`\documentclass{article}
\begin{document}
Page one.
\newpage
\thispagestyle{empty}
Page two.
\end{document}`,expected:[['1'],[]]},
      {name:'emptypage-blank',source:String.raw`\documentclass[twoside]{article}
\usepackage{emptypage}
\begin{document}
Page one.
\cleardoublepage
Page three.
\end{document}`,expected:[['1'],[],['3']]},
      {name:'named-thispage',source:String.raw`\documentclass{article}
\usepackage{fancyhdr}
\pagestyle{plain}
\fancypagestyle{stamped}{\fancyhead[C]{Draft}\fancyfoot[C]{Mark \thepage}}
\begin{document}
Page one.
\newpage
\thispagestyle{stamped}
Page two.
\end{document}`,expected:[['1'],['Draft','Mark 2']]},
    ];
    for(const {name,source,expected} of perPage){
      await page.locator('input[type=file]').first().setInputFiles({name:name+'.tex',mimeType:'text/plain',buffer:Buffer.from(source)});
      await page.waitForTimeout(1200);
      const text=await page.evaluate(()=>[...document.querySelectorAll('.document-sheet')].map(sheet=>
        [...sheet.querySelectorAll('.document-page-number,.document-page-header span,.document-page-footer span')]
          .map(node=>node.textContent.trim()).filter(Boolean)));
      assert.equal(text.length,expected.length,name);
      for(const [index,wanted] of expected.entries())
        assert.deepEqual(text[index],wanted,`${name} page ${index+1}: ${JSON.stringify(text[index])}`);
      console.log(`ok   ${name}`);
      await page.reload({waitUntil:'networkidle'});
      await page.waitForTimeout(300);
    }
    const plain = '\\documentclass{article}\n\\begin{document}\nTest document.\n\\end{document}\n';
    await page.locator('input#file').setInputFiles({name:'plain-footer.tex',mimeType:'text/plain',buffer:Buffer.from(plain)});
    const header = page.locator('.hf-switch[data-en="Enable header"]');
    const footer = page.locator('.hf-switch[data-en="Enable footer"]');
    const openFurniture = async () => {
      await revealToolbar(page);
      await page.locator('[data-group=headerFooter]').click();
      await revealRibbonControl(page,'hf-options',header);
    };
    const checkSource = async verify => {
      await page.locator('[data-source-mode=source]').click();
      const source = (await page.locator('.cm-line').allTextContents()).join('\n');
      verify(source);
      await page.locator('[data-source-mode=body]').click();
      await openFurniture();
    };
    await openFurniture();
    assert.equal(await header.getAttribute('aria-checked'),'false');
    assert.equal(await footer.getAttribute('aria-checked'),'true');
    await page.mouse.move(0,0);
    assert.equal(await footer.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    for (const control of [header,footer]) {
      const geometry=await control.evaluate(el=>{
        const button=getComputedStyle(el),track=getComputedStyle(el,'::before'),thumb=getComputedStyle(el,'::after');
        return {trackStart:parseFloat(button.paddingInlineStart),trackWidth:parseFloat(track.inlineSize),
          thumbStart:parseFloat(thumb.insetInlineStart),thumbWidth:parseFloat(thumb.blockSize)};
      });
      const left=geometry.thumbStart-geometry.trackStart;
      const right=geometry.trackWidth-left-geometry.thumbWidth;
      const inset=(await control.getAttribute('aria-checked')==='true')?right:left;
      assert.ok(Math.abs(inset-3)<.1,JSON.stringify(geometry));
    }
    await checkSource(source=>assert.equal(source,plain));
    await footer.click();
    await checkSource(source=>{
      assert.match(source,/\\pagestyle\{empty\}/);
      assert.doesNotMatch(source,/fancyhdr|\\fancyfoot/);
    });
    assert.equal(await footer.getAttribute('aria-checked'),'false');
    await footer.click();
    await checkSource(source=>assert.equal(source,plain));
    await header.click();
    await checkSource(source=>{
      assert.match(source,/\\usepackage\{fancyhdr\}/);
      assert.doesNotMatch(source,/\\fancyfoot/);
    });
    assert.equal(await header.getAttribute('aria-checked'),'true');
    assert.equal(await footer.getAttribute('aria-checked'),'true');
    await footer.click();
    await checkSource(source=>assert.match(source,/\\fancyfoot\{\}/));
    assert.equal(await header.getAttribute('aria-checked'),'true');
    assert.equal(await footer.getAttribute('aria-checked'),'false');
    assert.deepEqual(errors, []);
    if (failures.length) {
      console.error(`\n${failures.length} page-number failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
      process.exitCode = 1;
    } else {
      console.log('PASS PR56 page-number positions');
    }
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
