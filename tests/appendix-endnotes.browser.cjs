// Step 10 browser evidence: the appendices environment is a scoped editable
// container (not a permanent \appendix), each option changes its own surface
// (TOC entry, start page title, TOC label, body label), and an endnotes TOC
// entry stays separate from the deferred note body.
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

function snapshot(page) {
  return page.evaluate(() => ({
    environments: [...document.querySelectorAll('[data-latex-environment="appendices"]')].map(element => ({
      pageTitle: element.getAttribute('data-appendix-page-title'),
      pageMode: element.getAttribute('data-appendix-page-mode'),
      toc: element.getAttribute('data-appendix-toc'),
      before: getComputedStyle(element, '::before').content,
      raw: element.hasAttribute('data-raw'),
    })),
    toc: [...document.querySelectorAll('[data-toc-view] .toc-entry')].map(row => ({
      number: row.querySelector('.toc-number')?.textContent?.trim() ?? '',
      text: row.querySelector('.toc-entry-text')?.textContent?.trim() ?? '',
      prefix: row.dataset.tocPrefix ?? null,
      start: row.dataset.tocAppendicesStart === 'true',
      endnotes: row.dataset.tocEndnotes === 'true',
    })),
    appendixStartPage: (() => {
      const page=document.querySelector('.document-page'),sheet=page?.querySelector('.document-sheet');
      const start=page?.querySelector('.appendix-start-page'),chapter=page?.querySelector('h1[data-appendix-heading]');
      if(!page||!sheet||!start||!chapter)return null;
      const pageRect=page.getBoundingClientRect();
      const pitch=sheet.offsetHeight+(parseFloat(getComputedStyle(page).getPropertyValue('--page-gap'))||0);
      const zoom=pageRect.width/page.offsetWidth||1;
      const index=element=>Math.floor((element.getBoundingClientRect().top-pageRect.top)/zoom/pitch);
      return {start:index(start),chapter:index(chapter)};
    })(),
    headings: [...document.querySelectorAll('.ProseMirror h1, .ProseMirror h2, .ProseMirror h3')].map(heading => ({
      command: heading.dataset.headingCommand ?? null,
      number: heading.dataset.sectionNumber ?? null,
      chapterLabel: heading.dataset.chapterLabel ?? null,
      bodyPrefix: heading.getAttribute('data-appendix-section-prefix'),
      text: heading.textContent,
    })),
  }));
}

async function load(page, file, { environment = true } = {}) {
  await page.locator('input[type=file]').first().setInputFiles({
    name: file, mimeType: 'text/plain', buffer: readFileSync(resolve(__dirname, 'fixtures', file)),
  });
  await page.waitForFunction(() => document.querySelector('[data-toc-view]'), null, { timeout: 30000 });
  await page.waitForFunction(expectEnvironment => {
    const page = document.querySelector('.document-page[data-engine="xelatex"]');
    if (!page) return false;
    return expectEnvironment ? page.querySelectorAll('[data-latex-environment="appendices"]').length === 1 : true;
  }, environment, { timeout: 30000 });
  await page.waitForTimeout(1800);
  return snapshot(page);
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    const article = await load(page, 'appendix-step10-article.tex');
    assert.deepEqual(errors, []);
    assert.equal(article.environments.length, 1, 'appendices environment is an editable source-backed container');
    assert.equal(article.environments[0].raw, false);
    assert.equal(article.environments[0].pageTitle, '附录起始页 Appendices Page');
    assert.equal(article.environments[0].pageMode, 'inline');
    assert.equal(article.environments[0].toc, '附录目录 Appendices');
    assert.match(article.environments[0].before, /附录起始页 Appendices Page/);
    const articleStart = article.toc.find(row => row.start);
    assert.ok(articleStart, 'toc option adds the appendices entry');
    assert.equal(articleStart.text, '附录目录 Appendices');
    const firstAppendix = article.toc.find(row => row.text === '第一 Appendix 标题');
    assert.ok(firstAppendix, 'first appendix entry is rendered');
    assert.equal(firstAppendix.number, '附录 Appendix A');
    assert.equal(firstAppendix.prefix, '附录 Appendix');
    assert.ok(article.headings.some(heading => heading.bodyPrefix === '附录 Appendix' && heading.text.includes('第一 Appendix 标题')),
      'title option prefixes article appendix body headings');

    const alone = await load(page, 'appendix-step10-alone.tex');
    assert.equal(alone.environments.length, 1);
    assert.equal(alone.environments[0].pageTitle, null);
    assert.equal(alone.environments[0].toc, null);
    assert.ok(!alone.toc.some(row => row.start), 'optionless appendix adds no TOC entry');
    assert.ok(alone.toc.every(row => !row.prefix), 'optionless appendix adds no TOC label');
    assert.ok(alone.headings.every(heading => !heading.bodyPrefix), 'optionless appendix adds no body label');

    const tocOnly = await load(page, 'appendix-step10-toc.tex');
    assert.ok(tocOnly.toc.some(row => row.start && row.text === '附录目录 Appendices'));
    assert.equal(tocOnly.environments[0].pageTitle, null, 'toc alone does not create the start page');

    const pageOnly = await load(page, 'appendix-step10-page.tex');
    assert.equal(pageOnly.environments[0].pageTitle, '附录起始页 Appendices Page');
    assert.ok(!pageOnly.toc.some(row => row.start), 'page alone does not add the TOC entry');

    const book = await load(page, 'appendix-step10-book.tex');
    assert.equal(book.environments.length, 1);
    assert.equal(book.environments[0].pageMode, 'chapter');
    assert.equal(book.environments[0].pageTitle, 'Appendices Page');
    const bookFirst = book.toc.find(row => row.text === 'First Appendix Chapter');
    assert.ok(bookFirst, 'book appendix chapter entry is rendered');
    assert.equal(bookFirst.prefix, 'Appendix Supplement');
    assert.ok(book.headings.some(heading => heading.chapterLabel === 'Appendix Supplement A'),
      'chapter body heading keeps \@chapapp + number');
    assert.ok(book.headings.every(heading => !heading.bodyPrefix),
      'title option does not duplicate the chapter label');
    assert.ok(book.appendixStartPage, 'chapter appendix page and chapter are measurable');
    assert.notEqual(book.appendixStartPage.start, book.appendixStartPage.chapter,
      'chapter class puts the appendix start page before the first appendix chapter');

    const endnotes = await load(page, 'endnotes-step10.tex', { environment: false });
    const notesRow = endnotes.toc.find(row => row.endnotes);
    assert.ok(notesRow, 'addtoendnotes TOC entry is rendered');
    assert.equal(notesRow.text, '注释 Notes');

    // Local edit inside the appendices scope: only the heading text changes and
    // the begin/end bytes plus package options survive into Source mode.
    await load(page, 'appendix-step10-article.tex');
    const heading = page.locator('[data-latex-environment="appendices"] h1').filter({ hasText: '第一 Appendix 标题' });
    await heading.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Edited');
    await page.locator('[data-source-mode=source]').click();
    await page.waitForFunction(() => document.querySelector('.cm-content'));
    const source = await page.locator('.cm-content').innerText();
    assert.match(source, /\\begin\{appendices\}/);
    assert.match(source, /\\end\{appendices\}/);
    assert.match(source, /Edited/);
    assert.match(source, /\\usepackage\[toc,page,titletoc,title\]\{appendix\}/);

    console.log('PASS Step 10 browser: appendix option surfaces and endnotes TOC');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
