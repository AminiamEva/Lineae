// Step 13 browser evidence: standard titlepage, the class titlepage option and
// titling's titlingpage remain three distinct environments. Each occupies its
// own unnumbered first sheet, the following body starts on the reset page 1,
// and the page number placement follows article plain (footer) or ctex
// headings (top right) without renaming the source environment.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    let body = await readFile(path);
    if (path.endsWith('index.html')) {
      body = Buffer.from(body.toString('utf8').replace('data-typesetting-engine="auto"', 'data-typesetting-engine="xelatex"'));
    }
    response.end(body);
  } catch { response.writeHead(404).end(); }
});

async function load(page, url, file, source, marker = 'BODYSTART', minPages = 2) {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.locator('input[type=file]').first().setInputFiles({
    name: file, mimeType: 'text/plain', buffer: Buffer.from(source, 'utf8'),
  });
  await page.waitForFunction(({ minimum, marker }) => {
    const documentPage = document.querySelector('.document-page[data-engine="xelatex"]');
    return documentPage && Number(documentPage.dataset.pageCount) >= minimum &&
      document.querySelector('.ProseMirror')?.textContent.includes(marker);
  }, { minimum: minPages, marker }, { timeout: 40000 });
  await page.waitForTimeout(1800);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const documentPage = document.querySelector('.document-page[data-engine="xelatex"]');
    const sheets = [...document.querySelectorAll('.document-sheets > *')];
    const sheetFor = element => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return sheets.findIndex(sheet => {
        const box = sheet.getBoundingClientRect();
        return rect.top >= box.top - 1 && rect.top < box.bottom - 1;
      });
    };
    const relative = (element, sheet) => {
      if (!element || !sheet) return null;
      const rect = element.getBoundingClientRect(), box = sheet.getBoundingClientRect();
      return {
        x: (rect.left + rect.width / 2 - box.left) / box.width,
        y: (rect.top - box.top) / box.height,
      };
    };
    const titleElement = document.querySelector('[data-latex-environment="titlepage"]') ??
      document.querySelector('[data-latex-environment="titlingpage"]') ??
      document.querySelector('#document-meta');
    const meta = document.querySelector('#document-meta');
    const bodyElement = [...document.querySelectorAll('.ProseMirror p')]
      .find(element => element.textContent.includes('BODYSTART'));
    const titleSheet = sheetFor(titleElement), bodySheet = sheetFor(bodyElement);
    return {
      pageCount: documentPage?.dataset.pageCount,
      pageOffset: documentPage?.dataset.pageOffset ?? null,
      pageReset: documentPage?.dataset.pageReset ?? null,
      sheetCount: sheets.length,
      numbers: sheets.map(sheet => sheet.querySelector('.document-page-number')?.textContent ?? null),
      numberRects: sheets.map(sheet => relative(sheet.querySelector('.document-page-number'), sheet)),
      plain: sheets.map(sheet => sheet.dataset.plainPage),
      title: titleElement?.textContent.replace(/\s+/g, ' ').trim() ?? '',
      metaTitle: meta?.querySelector('.doc-title')?.textContent ?? '',
      titleRect: relative(titleElement, sheets[titleSheet]),
      titleSheet,
      bodySheet,
      body: bodyElement?.textContent ?? '',
      environments: [...document.querySelectorAll('[data-latex-environment]')]
        .map(element => element.dataset.latexEnvironment),
    };
  });
}

async function source(page) {
  await page.locator('[data-source-mode=source]').click();
  await page.waitForFunction(() => document.querySelector('.cm-content'));
  return page.locator('.cm-content').innerText();
}

const cases = [
  { file: 'title-step13-standard-en.tex', kind: 'standard', language: 'en', title: 'English Title' },
  { file: 'title-step13-standard-zh.tex', kind: 'standard', language: 'zh', title: '中文标题' },
  { file: 'title-step13-standard-mixed.tex', kind: 'standard', language: 'mixed', title: '中文 Mixed Title 标题' },
  { file: 'title-step13-class-en.tex', kind: 'class', language: 'en', title: 'English Title' },
  { file: 'title-step13-class-zh.tex', kind: 'class', language: 'zh', title: '中文标题' },
  { file: 'title-step13-class-mixed.tex', kind: 'class', language: 'mixed', title: '中文 Mixed Title 标题' },
  { file: 'title-step13-titling-en.tex', kind: 'titling', language: 'en', title: 'English Title' },
  { file: 'title-step13-titling-zh.tex', kind: 'titling', language: 'zh', title: '中文标题' },
  { file: 'title-step13-titling-mixed.tex', kind: 'titling', language: 'mixed', title: '中文 Mixed Title 标题' },
];

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const appUrl = `http://127.0.0.1:${server.address().port}`;
    const browserPage = await browser.newPage({ viewport: { width: 1400, height: 3200 }, locale: 'zh-CN' });
    const errors = [];
    browserPage.on('pageerror', error => errors.push(error.message));

    for (const item of cases) {
      const fixture = readFileSync(resolve(__dirname, 'fixtures', item.file), 'utf8');
      await load(browserPage, appUrl, item.file, fixture);
      const shown = await snapshot(browserPage);
      assert.equal(shown.pageCount, '2', `${item.file} physical pages`);
      assert.equal(shown.sheetCount, 2, `${item.file} sheets`);
      assert.equal(shown.pageOffset, '1', `${item.file} title page resets the counter`);
      assert.deepEqual(shown.plain, ['true', 'false'], `${item.file} only the title sheet is plain`);
      assert.deepEqual(shown.numbers, [null, '1'], `${item.file} title page empty, body page 1`);
      assert.equal(shown.titleSheet, 0, `${item.file} title is on page 1`);
      assert.equal(shown.bodySheet, 1, `${item.file} body starts on page 2`);
      assert.ok(shown.body.includes('BODYSTART'), `${item.file} body marker`);
      assert.ok(shown.titleRect && shown.titleRect.x > .35 && shown.titleRect.x < .65,
        `${item.file} title is horizontally centred (${JSON.stringify(shown.titleRect)})`);
      assert.ok(shown.titleRect.y >= 0 && shown.titleRect.y < .6,
        `${item.file} title stays in the upper page (${shown.titleRect.y})`);
      if (item.kind === 'standard') {
        assert.ok(shown.environments.includes('titlepage'), `${item.file} titlepage stays titlepage`);
        assert.ok(!shown.environments.includes('titlingpage'), `${item.file} titlepage is not renamed`);
        assert.ok(shown.title.includes(item.title), `${item.file} title text`);
      } else if (item.kind === 'titling') {
        assert.ok(shown.environments.includes('titlingpage'), `${item.file} titlingpage stays titlingpage`);
        assert.ok(!shown.environments.includes('titlepage'), `${item.file} titlingpage is not renamed`);
        assert.ok(shown.metaTitle.includes(item.title), `${item.file} titling title text`);
      } else {
        assert.ok(!shown.environments.includes('titlepage') && !shown.environments.includes('titlingpage'),
          `${item.file} class option does not create a titlepage environment node`);
        assert.ok(shown.metaTitle.includes(item.title), `${item.file} class title text`);
      }
      const number = shown.numberRects[1];
      if (item.language === 'en') {
        assert.ok(number && number.y > .8 && Math.abs(number.x - .5) < .06,
          `${item.file} plain footer number (${JSON.stringify(number)})`);
      } else {
        assert.ok(number && number.y < .2 && number.x > .75,
          `${item.file} ctex headings number (${JSON.stringify(number)})`);
      }

      const text = await source(browserPage);
      if (item.kind === 'standard') {
        assert.match(text, /\\begin\{titlepage\}/, `${item.file} source keeps titlepage`);
        assert.doesNotMatch(text, /titlingpage/, `${item.file} source does not rename titlepage`);
        assert.doesNotMatch(text, /\\maketitle\b/, `${item.file} source keeps manual layout`);
      } else if (item.kind === 'class') {
        assert.match(text, /\\documentclass\[[^\]]*titlepage/, `${item.file} source keeps class option`);
        assert.match(text, /\\maketitle\b/, `${item.file} source keeps maketitle`);
        assert.doesNotMatch(text, /\\begin\{titlepage\}/, `${item.file} class option not renamed to environment`);
        assert.doesNotMatch(text, /titlingpage/, `${item.file} class option not renamed to titlingpage`);
      } else {
        assert.match(text, /\\usepackage\{titling\}/, `${item.file} source keeps titling`);
        assert.match(text, /\\begin\{titlingpage\}/, `${item.file} source keeps titlingpage`);
        assert.match(text, /\\pretitle\{/, `${item.file} source keeps pretitle hook`);
        assert.match(text, /\\maketitlehooka\{/, `${item.file} source keeps maketitle hook`);
        assert.doesNotMatch(text, /\\begin\{titlepage\}/, `${item.file} titlingpage not renamed`);
      }
      console.log(`ok   ${item.file}`);
    }

    const midSource = '\\documentclass{article}\n\\begin{document}\nBefore.\n\\begin{titlepage}Mid Title\\end{titlepage}\nBODYSTART after.\n\\end{document}\n';
    await load(browserPage, appUrl, 'title-midpage.tex', midSource, 'BODYSTART', 3);
    const mid = await snapshot(browserPage);
    assert.equal(mid.pageReset, '2', 'a mid-document titlepage resets the page counter after it');
    assert.equal(mid.numbers[2], '1', 'the body after a mid-document titlepage restarts at page 1: '+JSON.stringify(mid.numbers));
    assert.equal(mid.numbers[1], null, 'the mid-document titlepage itself stays unnumbered');
    console.log('ok   title-midpage.tex');

    // Editing the title through the metadata bar only replaces the field; the
    // titling hooks and the titlingpage environment survive byte for byte.
    const titling = readFileSync(resolve(__dirname, 'fixtures', 'title-step13-titling-en.tex'), 'utf8');
    await load(browserPage, appUrl, 'title-step13-titling-en.tex', titling);
    const title = browserPage.locator('#document-meta .doc-title');
    await title.click();
    await browserPage.keyboard.press('Control+A');
    await browserPage.keyboard.type('Edited Title');
    await browserPage.keyboard.press('Enter');
    await browserPage.waitForTimeout(1000);
    let text = await source(browserPage);
    assert.match(text, /\\title\{Edited Title\}/);
    assert.match(text, /\\pretitle\{\\begin\{center\}\\LARGE\}/);
    assert.match(text, /\\posttitle\{\\par\\end\{center\}\}/);
    assert.match(text, /\\maketitlehooka\{\}/);
    assert.match(text, /\\begin\{titlingpage\}/);
    assert.equal((text.match(/\\maketitle\b/g) ?? []).length, 1, 'metadata edit does not duplicate maketitle');

    // titlepages examples are Raw; editing \title must not insert a generated
    // \maketitle or normalise \titleJT.
    const titlepagesSource = '\\documentclass{article}\n\\usepackage{titlepages}\n\\title{Example}\n\\begin{document}\n\\titleJT\n\nBody.\n\\end{document}\n';
    await load(browserPage, appUrl, 'titlepages.tex', titlepagesSource, 'Body.', 1);
    const exampleTitle = browserPage.locator('#document-meta .doc-title');
    await exampleTitle.click();
    await browserPage.keyboard.press('Control+A');
    await browserPage.keyboard.type('Edited Example');
    await browserPage.keyboard.press('Enter');
    await browserPage.waitForTimeout(800);
    text = await source(browserPage);
    assert.match(text, /\\title\{Edited Example\}/);
    assert.match(text, /\\titleJT/);
    assert.doesNotMatch(text, /\\maketitle\b/);

    assert.deepEqual(errors, []);
    console.log('PASS Step 13 browser: titlepage, class titlepage and titlingpage pagination, styles, metadata and Raw examples');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
