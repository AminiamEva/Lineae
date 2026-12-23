// Step 11 browser evidence: textpos absolute/overlay boxes are placed from the
// paper origin (not the body margin), background pages=some only paints marked
// pages, pagecolor colours only its page objects, and a textblock local edit
// keeps every parameter and the overlay semantics.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');

const draftWatermarkSource=String.raw`\documentclass{article}
\usepackage[letterpaper]{geometry}
\usepackage{xcolor}
\usepackage[firstpage]{draftwatermark}
\SetWatermarkScale{0.4}
\SetWatermarkAngle{0}
\SetWatermarkColor[gray]{0.9}
\SetWatermarkText{\textsc{Proof}}
\begin{document}
First page.
\newpage
Second page.
\end{document}
`;

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  const path = resolve(root, '.' + url.pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    let body = await readFile(path);
    if (path.endsWith('index.html')) {
      const engine = url.searchParams.get('engine') === 'lualatex' ? 'lualatex' : 'xelatex';
      body = Buffer.from(body.toString('utf8').replace('data-typesetting-engine="auto"', 'data-typesetting-engine="'+engine+'"'));
    }
    response.end(body);
  } catch { response.writeHead(404).end(); }
});

async function load(page, file, minPages = 2) {
  await page.locator('input[type=file]').first().setInputFiles({
    name: file, mimeType: 'text/plain', buffer: readFileSync(resolve(__dirname, 'fixtures', file)),
  });
  await page.waitForFunction(minimum => {
    const page = document.querySelector('.document-page[data-engine="xelatex"]');
    return page && Number(page.dataset.pageCount) >= minimum;
  }, minPages, { timeout: 30000 });
  await page.waitForTimeout(1600);
}

function overlaySnapshot(page) {
  return page.evaluate(() => {
    const documentPage = document.querySelector('.document-page');
    const pageRect = documentPage.getBoundingClientRect();
    const sheets = [...document.querySelectorAll('.document-sheets > *')];
    return {
      textblocks: [...document.querySelectorAll('[data-latex-environment="textblock"],[data-latex-environment="textblock*"]')].map(element => {
        const rect = element.getBoundingClientRect();
        const sheet = sheets.find(candidate => {
          const box = candidate.getBoundingClientRect();
          return rect.top >= box.top - 1 && rect.top < box.bottom;
        });
        const sheetRect = sheet?.getBoundingClientRect() ?? pageRect;
        const style = getComputedStyle(element);
        return {
          text: element.textContent.trim(),
          environment: element.getAttribute('data-latex-environment'),
          parameters: JSON.parse(element.getAttribute('data-environment-parameters') ?? '[]'),
          leftMm: (rect.left - pageRect.left) * 210 / pageRect.width,
          topMm: (rect.top - sheetRect.top) * 297 / sheetRect.height,
          width: rect.width,
          height: rect.height,
          sheet: sheet ? sheets.indexOf(sheet) : -1,
          heightStyle: style.height,
          position: style.position,
          zIndex: style.zIndex,
        };
      }),
      sheets: sheets.map(sheet => ({
        background: sheet.style.backgroundColor,
        pageBackground: sheet.hasAttribute('data-page-background'),
        material: sheet.querySelector('.document-page-background-material')?.textContent?.trim() ?? '',
      })),
    };
  });
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const browserPage = await browser.newPage({ viewport: { width: 1400, height: 5200 }, locale: 'zh-CN' });
    const errors = [];
    browserPage.on('pageerror', error => errors.push(error.message));
    await browserPage.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await browserPage.waitForTimeout(600);

    await load(browserPage, 'textpos-step11.tex');
    assert.deepEqual(errors, []);
    let snapshot = await overlaySnapshot(browserPage);
    assert.equal(snapshot.textblocks.length, 2, 'both textblocks are editable containers');
    for (const block of snapshot.textblocks) {
      assert.equal(block.heightStyle, '0px', 'absolute overlay does not consume body height');
      assert.equal(block.position, 'relative');
      assert.ok(Number(block.zIndex) >= 2, 'overlay paints above body text');
    }
    // A4: 4 modules of a 16-column paper grid = 210mm/4 = 52.5mm from paper left.
    const first = snapshot.textblocks[0];
    assert.ok(Math.abs(first.leftMm - 52.5) < 1.5, `paper x (${first.leftMm}mm)`);
    assert.equal(first.sheet, 0, 'first textblock belongs to page one');
    assert.ok(Math.abs(first.topMm - 2.5 * 297 / 16) < 2.5, `paper y (${first.topMm}mm)`);
    // {6}(1,3) proves paper origin: 13.125mm is *outside* the 20mm body margin.
    const second = snapshot.textblocks[1];
    assert.ok(Math.abs(second.leftMm - 13.125) < 1.5, `paper x (${second.leftMm}mm)`);
    assert.equal(second.sheet, 1, 'second textblock follows \\newpage onto page two');
    assert.ok(Math.abs(second.topMm - 3 * 297 / 16) < 2.5, `paper y (${second.topMm}mm)`);
    assert.equal(snapshot.sheets[0].background, '', 'textpos does not colour the page');
    assert.equal(snapshot.sheets[0].pageBackground, false);

    await load(browserPage, 'titlepage-textpos-step11.tex', 1);
    snapshot = await overlaySnapshot(browserPage);
    assert.equal(snapshot.textblocks.length, 1, 'nested textblock is still a textpos box');
    const nested = snapshot.textblocks[0];
    assert.ok(Math.abs(nested.leftMm - 3 * 210 / 16) < 1.5, `nested paper x (${nested.leftMm}mm)`);
    assert.ok(Math.abs(nested.topMm - 3 * 297 / 16) < 2.5, `nested paper y (${nested.topMm}mm)`);
    assert.equal(nested.sheet, 0);

    await load(browserPage, 'background-step11.tex');
    snapshot = await overlaySnapshot(browserPage);
    assert.equal(snapshot.sheets.length >= 4, true);
    assert.deepEqual(snapshot.sheets.slice(0, 4).map(sheet => sheet.material), ['MARKBG', '', 'MARKBG', '']);
    assert.deepEqual(snapshot.sheets.slice(0, 4).map(sheet => sheet.pageBackground), [true, false, true, false]);

    await load(browserPage, 'pagecolor-step11.tex');
    snapshot = await overlaySnapshot(browserPage);
    assert.deepEqual(snapshot.sheets.slice(0, 4).map(sheet => sheet.background),
      ['rgb(255, 255, 0)', 'rgb(255, 255, 0)', '', '']);

    // Local edit of one textblock body: parameters, overlay and page stay.
    await load(browserPage, 'textpos-step11.tex');
    const block = browserPage.locator('[data-latex-environment="textblock"] p').first();
    await block.click();
    await browserPage.keyboard.press('End');
    await browserPage.keyboard.insertText(' Edited');
    await browserPage.locator('[data-source-mode=source]').click();
    await browserPage.waitForFunction(() => document.querySelector('.cm-content'));
    const source = await browserPage.locator('.cm-content').innerText();
    assert.match(source, /\\begin\{textblock\}\{10\}\[0,0\]\(4,2\.5\)/);
    assert.match(source, /\\noindent MARK-ONE text Edited/);
    assert.match(source, /\\begin\{textblock\}\{6\}\[0,0\]\(1,3\)/);
    assert.match(source, /\\end\{textblock\}/g);

    for(const engine of ['xelatex','lualatex']){
      const watermarkPage=await browser.newPage({viewport:{width:1400,height:3000},locale:'en-US'});
      try{
        await watermarkPage.goto('http://127.0.0.1:'+server.address().port+'/?engine='+engine);
        await watermarkPage.locator('#file').setInputFiles({
          name:'draft-watermark-proof.tex',mimeType:'text/plain',buffer:Buffer.from(draftWatermarkSource)
        });
        await watermarkPage.waitForFunction(()=>document.querySelector('.tex-filename')?.textContent==='draft-watermark-proof.tex'
          &&Number(document.querySelector('.document-page')?.dataset.pageCount)===2);
        await watermarkPage.waitForFunction(profile=>document.querySelector('.ProseMirror')?.dataset.paragraphProfile===profile,engine);
        const sheet=watermarkPage.locator('.document-sheet[data-physical-page="1"]');
        const mark=sheet.locator('[data-draft-watermark]');
        assert.equal(await mark.count(),1,engine+' paints the authored watermark');
        const metrics=await mark.evaluate(layer=>{
          const span=layer.firstElementChild;
          const style=getComputedStyle(span);
          const sheetRect=layer.parentElement.getBoundingClientRect(),rect=span.getBoundingClientRect();
          return {text:span.textContent,fontSize:parseFloat(style.fontSize),caps:style.fontVariantCaps,
            color:style.color,center:(rect.left+rect.right-sheetRect.left-sheetRect.right)/2,
            hidden:layer.getAttribute('aria-hidden'),
            engine:document.querySelector('.ProseMirror').dataset.paragraphProfile};
        });
        assert.equal(metrics.engine,engine);
        assert.equal(metrics.text,'Proof');
        assert.equal(metrics.caps,'small-caps');
        assert.equal(metrics.color,'rgb(230, 230, 230)');
        assert.equal(metrics.hidden,'true');
        assert.ok(Math.abs(metrics.fontSize-81.6)<0.4,engine+' scales from the physical letter paper width');
        assert.ok(Math.abs(metrics.center)<0.4,engine+' centers the text on the paper');
        assert.equal(await watermarkPage.locator('[data-draft-watermark]').count(),1,engine+' first physical page only');
      }finally{await watermarkPage.close();}
    }

    console.log('PASS Step 11 browser: textpos paper coordinates, background pages=some, pagecolor and textblock edits');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
