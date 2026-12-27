// Step 12 browser evidence: date/time packages show a labelled sample in the
// title, fancy header and body from the declared options, while the source
// keeps the original macros. A body edit must not freeze the sample string.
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

async function load(page, url, file, marker, minPages = 2) {
  // Each fixture starts from a clean editor. Reusing the previous document
  // left the already painted page-2 header in place in earlier runs.
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(600);
  await page.locator('input[type=file]').first().setInputFiles({
    name: file, mimeType: 'text/plain', buffer: readFileSync(resolve(__dirname, 'fixtures', file)),
  });
  await page.waitForFunction(({minimum, marker}) => {
    const page = document.querySelector('.document-page[data-engine="xelatex"]');
    return page && Number(page.dataset.pageCount) >= minimum &&
      document.querySelector('.ProseMirror')?.textContent.includes(marker);
  }, {minimum:minPages, marker}, { timeout: 30000 });
  await page.waitForTimeout(1600);
}

async function preview(page) {
  return page.evaluate(() => {
    const headers = [...document.querySelectorAll('.document-page-header-left')]
      .map(element => element.textContent ?? '').filter(Boolean);
    return {
      title: document.querySelector('#document-meta .doc-title')?.textContent ?? '',
      date: document.querySelector('#document-meta .doc-date')?.textContent ?? '',
      header: headers.at(-1) ?? '',
      headers,
      body: document.querySelector('.ProseMirror')?.textContent ?? '',
    };
  });
}

async function source(page) {
  await page.locator('[data-source-mode=source]').click();
  await page.waitForFunction(() => document.querySelector('.cm-content'));
  return page.locator('.cm-content').innerText();
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    // Use a browser locale deliberately different from every fixture language.
    const appUrl = `http://127.0.0.1:${server.address().port}`;
    const browserPage = await browser.newPage({ viewport: { width: 1400, height: 2400 }, locale: 'fr-FR' });
    const errors = [];
    browserPage.on('pageerror', error => errors.push(error.message));

    await load(browserPage, appUrl, 'date-step12-isodate.tex', 'Deutsch:');
    assert.deepEqual(errors, []);
    const isodateFixture = readFileSync(resolve(__dirname, 'fixtures', 'date-step12-isodate.tex'), 'utf8');
    const isodateTodayCount = (isodateFixture.match(/\\today/g) ?? []).length;
    let shown = await preview(browserPage);
    const german = /\d{2}\. \d{2}\. \d{4}/;
    assert.match(shown.title, german);
    assert.match(shown.header, german);
    assert.match(shown.date, german);
    assert.match(shown.body, german);
    assert.doesNotMatch(shown.body, /\\today|December/);
    const title=browserPage.locator('#document-meta .doc-title');
    await title.click();
    await browserPage.keyboard.press(process.platform==='darwin'?'Meta+ArrowRight':'End');
    await browserPage.keyboard.type('!');
    assert.equal(await title.textContent(),shown.title+'!');
    await browserPage.keyboard.press('Control+z');
    assert.equal(await title.textContent(),shown.title);
    await browserPage.keyboard.press('Control+Shift+z');
    assert.equal(await title.textContent(),shown.title+'!');
    await browserPage.keyboard.press('Enter');
    let text = await source(browserPage);
    assert.match(text,/\\title\{[^{}\n]*\\today!\}/);
    assert.match(text, /\\usepackage\[ngerman,num\]\{isodate\}/);
    assert.match(text, /\\today/);
    assert.match(text, /\\printdate\{2024-02-29\}/);
    assert.equal((text.match(/\\today/g) ?? []).length, isodateTodayCount, 'all authored \\today commands remain');
    assert.equal(text.includes(shown.date), false, 'source has no sampled date string');

    await load(browserPage, appUrl, 'date-step12-eukdate.tex', 'EUK:');
    shown = await preview(browserPage);
    const euk = /(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), \d{1,2} [A-Z][a-z]+ \d{4}/;
    assert.match(shown.header, euk);
    assert.match(shown.date, euk);
    assert.match(shown.title, euk);
    assert.match(shown.body, /weekday (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/);
    assert.match(shown.body, /month January|month February|month March|month April|month May|month June|month July|month August|month September|month October|month November|month December/);
    text = await source(browserPage);
    assert.match(text, /\\today/);
    assert.match(text, /\\weekday/);
    assert.match(text, /\\monthname/);

    await load(browserPage, appUrl, 'date-step12-datetime2-engb.tex', 'GB:');
    shown = await preview(browserPage);
    const gb = /(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) \d{1,2}(st|nd|rd|th) [A-Z][a-z]+ \d{4}/;
    assert.match(shown.header, gb);
    assert.match(shown.date, gb);
    assert.match(shown.title, gb);
    assert.match(shown.body, gb);
    assert.match(shown.body, /\d{1,2}:\d{2}(am|pm)/);
    assert.match(shown.body, /Weekday: (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/);
    text = await source(browserPage);
    assert.match(text, /\\usepackage\[en-GB,showdow,calc\]\{datetime2\}/);
    assert.match(text, /\\DTMnow/);
    assert.match(text, /\\DTMweekdayname\{3\}/);

    await load(browserPage, appUrl, 'date-step12-datetime2-sep.tex', 'SEP:');
    shown = await preview(browserPage);
    assert.match(shown.header, /SEP: \d{4}\/\d{2}\/\d{2}/);
    assert.match(shown.date, /^\d{4}\/\d{2}\/\d{2}$/);
    assert.match(shown.body, /SEP: \d{4}\/\d{2}\/\d{2}; now \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}\+05; zone \+05\./);
    text = await source(browserPage);
    assert.match(text, /datesep=\/,showzoneminutes=false,useregional,showzone=true/);
    assert.match(text, /\\DTMsetcurrentzone\{05\}\{30\}/);
    assert.match(text, /\\DTMcurrentzone/);

    await load(browserPage, appUrl, 'date-step12-datetime2-iso.tex', 'ISO:');
    shown = await preview(browserPage);
    assert.match(shown.header, /ISO: \d{4}-\d{2}-\d{2}/);
    assert.match(shown.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(shown.body, /now \d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
    text = await source(browserPage);
    assert.match(text, /\\usepackage\[style=iso\]\{datetime2\}/);
    assert.match(text, /\\DTMdate\{2024-02-29\}/);

    await load(browserPage, appUrl, 'date-step12-time.tex', 'Time:');
    shown = await preview(browserPage);
    assert.match(shown.header, /TIME: \d{1,2}:\d{2}(am|pm)/);
    assert.match(shown.date, /^\d{1,2}:\d{2}(am|pm)$/);
    assert.match(shown.body, /Time: \d{1,2}:\d{2}(am|pm)\./);
    text = await source(browserPage);
    assert.match(text, /\\usepackage\{time\}/);
    assert.match(text, /\\now/);

    await load(browserPage, appUrl, 'date-step12-ctex.tex', '中文');
    shown = await preview(browserPage);
    const chinese = /\d{4} 年 \d{1,2} 月 \d{1,2} 日/;
    assert.match(shown.header, chinese);
    assert.match(shown.date, chinese);
    assert.match(shown.title, chinese);
    assert.match(shown.body, chinese);
    text = await source(browserPage);
    assert.match(text, /\\documentclass\[UTF8\]\{ctexart\}/);
    assert.match(text, /\\today/);

    // A body edit keeps every date macro and does not replace it with the
    // sample that was visible before the edit.
    await load(browserPage, appUrl, 'date-step12-isodate.tex', 'Deutsch:');
    const paragraph = browserPage.locator('.ProseMirror p').filter({ hasText: 'Deutsch:' }).first();
    await paragraph.click();
    await browserPage.keyboard.press('End');
    await browserPage.keyboard.type(' ZUSATZ');
    await browserPage.waitForTimeout(600);
    text = await source(browserPage);
    assert.match(text, /Deutsch: \\today\. 中文：\\today。English: \\today\. ZUSATZ\\par/);
    assert.equal((text.match(/\\today/g) ?? []).length, isodateTodayCount, 'body edit keeps every \\today command');

    console.log('PASS Step 12 browser: date/time title, header, body, source macros and body edit');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
