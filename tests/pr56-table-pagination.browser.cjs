// Table pagination truth after the atomic-box fix:
//   - a long longtable starts where its preceding text ends (canMove:false),
//     splits between rows across pages and repeats its declared \endhead rows
//     as longtable-section clones, never via the synthetic generic header;
//   - a short longtable near the page bottom also splits in place instead of
//     jumping to the next page as a whole;
//   - a float table[H] with a caption stays one box on one page with its
//     caption and grows no continuation header.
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
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

async function tablesIn(page) {
  return page.evaluate(() => {
    const paper = document.querySelector('.document-page');
    const sheetBox = document.querySelector('.document-sheet').getBoundingClientRect();
    const pageGap = parseFloat(getComputedStyle(paper).getPropertyValue('--page-gap')) || 0;
    const stride = sheetBox.height + pageGap;
    const pageHeight = sheetBox.height;
    const marginTop = parseFloat(getComputedStyle(paper).paddingTop);
    const marginBottom = parseFloat(getComputedStyle(paper).paddingBottom);
    const pageOf = element => Math.floor((element.getBoundingClientRect().top - sheetBox.top + 1) / stride);
    // A break row carries the page jump as cell padding-top, so its row box
    // starts in the gap. Measure the text box that the reader actually sees.
    const offsetOf = element => {
      const anchor = element.querySelector?.('p') ?? element;
      const rect = anchor.getBoundingClientRect();
      const page = pageOf(anchor);
      return { page, top: rect.top - sheetBox.top - page * stride, bottom: rect.bottom - sheetBox.top - page * stride };
    };
    return [...document.querySelectorAll('.ProseMirror .tableWrapper')].map((wrapper, index) => {
      const table = wrapper.querySelector('table');
      const rows = [...table.rows];
      const visible = rows.filter(row => getComputedStyle(row).display !== 'none');
      const rowPages = visible.map(row => offsetOf(row).page);
      const last = visible.at(-1);
      const after = wrapper.nextElementSibling;
      const caption = wrapper.previousElementSibling?.matches('.table-caption-widget') ? wrapper.previousElementSibling : null;
      return {
        index,
        longtable: table.hasAttribute('data-longtable'),
        atomic: !table.hasAttribute('data-longtable') && (table.hasAttribute('data-atomic-tabular') ||
          table.hasAttribute('data-tabularx') || table.hasAttribute('data-tblr') || table.hasAttribute('data-column-layout')),
        hiddenRows: rows.length - visible.length,
        rowPages: [...new Set(rowPages)],
        rowsOutOfBody: visible.map((row, rowIndex) => ({ rowIndex, ...offsetOf(row) }))
          .filter(item => item.top < marginTop - 1 || item.top > pageHeight - marginBottom + 1),
        body: { pageHeight, marginTop, marginBottom, pageGap },
        wrapperPage: pageOf(wrapper),
        previousPage: wrapper.previousElementSibling ? pageOf(wrapper.previousElementSibling) : null,
        lastRowBottom: last ? (() => { const offset = offsetOf(last); return offset.page * stride + offset.bottom; })() : null,
        afterPage: after ? pageOf(after) : null,
        afterTop: after ? (() => { const offset = offsetOf(after); return offset.page * stride + offset.top; })() : null,
        captionPage: caption ? pageOf(caption) : null,
      };
    });
  });
}

async function sectionHeadersIn(page) {
  return page.evaluate(() => {
    const paper = document.querySelector('.document-page');
    const sheetBox = document.querySelector('.document-sheet').getBoundingClientRect();
    const pageGap = parseFloat(getComputedStyle(paper).getPropertyValue('--page-gap')) || 0;
    const stride = sheetBox.height + pageGap;
    const marginTop = parseFloat(getComputedStyle(paper).paddingTop);
    const pageOf = element => Math.floor((element.getBoundingClientRect().top - sheetBox.top + 1) / stride);
    const headers = [...document.querySelectorAll('.table-continuation-header')].map(element => {
      const page = pageOf(element);
      return {
        section: element.dataset.section ?? null,
        page,
        offset: element.getBoundingClientRect().top - sheetBox.top - page * stride,
        marginTop,
      };
    });
    return {
      sections: headers.filter(header => header.section),
      synthetic: headers.filter(header => !header.section),
    };
  });
}

async function importFixture(page, name) {
  await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(400);
  await page.locator('input[type=file]').first().setInputFiles({
    name,
    mimeType: 'text/plain',
    buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', name)),
  });
  await page.waitForFunction(() => !document.querySelector('.document-page')?.dataset.paginationMeasuring, null, { timeout: 60000 });
  await page.waitForTimeout(800);
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const check = (label, run) => {
    try { run(); } catch (error) { failures.push(`${label}: ${error.message}`); }
  };
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1200 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await importFixture(page, 'pr56-pagination-longtable.tex');
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror table[data-longtable]').length === 1 &&
      document.querySelector('.table-continuation-header'), null, { timeout: 30000 });
    const [long] = await tablesIn(page);
    const longHeaders = await sectionHeadersIn(page);
    console.log(`[long] body=${JSON.stringify(long.body)} pages=${JSON.stringify(long.rowPages)} hidden=${long.hiddenRows} wrapperPage=${long.wrapperPage} lastRowBottom=${long.lastRowBottom?.toFixed(1)} afterPage=${long.afterPage} afterTop=${long.afterTop?.toFixed(1)}`);
    console.log(`[long] sectionCopies=${JSON.stringify(longHeaders.sections.map(header => ({ section: header.section, page: header.page, offset: Number(header.offset.toFixed(1)) })))} synthetic=${longHeaders.synthetic.length}`);
    check('long longtable', () => {
      assert.ok(long.longtable, 'table is not marked data-longtable');
      assert.equal(long.hiddenRows, 2, `hides ${long.hiddenRows} source head rows, expected firsthead+head`);
      assert.ok(long.rowPages.length >= 2, `body rows stay on page(s) ${JSON.stringify(long.rowPages)}; a longtable must split between rows`);
      assert.deepEqual(long.rowsOutOfBody, [], `rows sit outside the body area: ${JSON.stringify(long.rowsOutOfBody)}`);
      assert.deepEqual(longHeaders.synthetic, [], 'a longtable must not use the synthetic continuation header');
      assert.ok(longHeaders.sections.some(header => header.section === 'firsthead'), 'first page head was not cloned from \\endfirsthead');
      assert.ok(longHeaders.sections.some(header => header.section === 'head'), 'continuation pages did not repeat \\endhead rows');
      longHeaders.sections.filter(header => header.section === 'head').forEach(header => {
        assert.equal(header.page, long.rowPages.find(pageIndex => pageIndex > long.wrapperPage) ?? header.page,
          `\\endhead copy landed on page ${header.page}, rows continue on ${JSON.stringify(long.rowPages)}`);
        assert.ok(header.offset >= header.marginTop - 1 && header.offset <= header.marginTop + 40,
          `\\endhead copy starts at ${header.offset.toFixed(1)}px, body top is ${header.marginTop.toFixed(1)}px`);
      });
      assert.ok(long.afterTop >= long.lastRowBottom - 1, `text after the longtable starts at ${long.afterTop.toFixed(1)} before the last row ends at ${long.lastRowBottom.toFixed(1)}`);
      assert.ok(long.afterPage >= long.rowPages.at(-1), `text after the longtable is on page ${long.afterPage}, table rows end on ${long.rowPages.at(-1)}`);
    });

    await importFixture(page, 'pr56-pagination-short-longtable.tex');
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror table').length === 2 &&
      document.querySelectorAll('.ProseMirror table[data-longtable]').length === 1, null, { timeout: 30000 });
    const tables = await tablesIn(page);
    const shortHeaders = await sectionHeadersIn(page);
    const float = tables.find(table => !table.longtable);
    const short = tables.find(table => table.longtable);
    console.log(`[float] atomic=${float?.atomic} pages=${JSON.stringify(float?.rowPages)} captionPage=${float?.captionPage} synthetic=${shortHeaders.synthetic.length}`);
    console.log(`[short] pages=${JSON.stringify(short?.rowPages)} hidden=${short?.hiddenRows} wrapperPage=${short?.wrapperPage} previousPage=${short?.previousPage} afterPage=${short?.afterPage}`);
    console.log(`[short] sectionCopies=${JSON.stringify(shortHeaders.sections.map(header => ({ section: header.section, page: header.page, offset: Number(header.offset.toFixed(1)) })))}`);
    check('float table[H]', () => {
      assert.ok(float, 'the float table was not imported');
      assert.ok(float.atomic, 'a table[H]/tabular is not classified as a single TeX box');
      assert.equal(float.rowPages.length, 1, `a table[H] split across pages ${JSON.stringify(float.rowPages)}`);
      assert.equal(float.captionPage, float.rowPages[0], `caption on page ${float.captionPage}, table on page ${float.rowPages[0]}`);
      assert.deepEqual(float.rowsOutOfBody, [], `float rows sit outside the body area: ${JSON.stringify(float.rowsOutOfBody)}`);
    });
    check('short longtable', () => {
      assert.ok(short, 'the short longtable was not imported');
      assert.equal(short.rowPages.length, 2, `short longtable rows span pages ${JSON.stringify(short.rowPages)}; it must split in place`);
      assert.equal(short.rowPages[0], short.previousPage, `short longtable starts on page ${short.rowPages[0]}, its preceding text is on ${short.previousPage}`);
      assert.equal(short.rowPages[0], short.wrapperPage, `first body row is on page ${short.rowPages[0]}, the table box is on ${short.wrapperPage}`);
      assert.deepEqual(short.rowsOutOfBody, [], `short longtable rows sit outside the body area: ${JSON.stringify(short.rowsOutOfBody)}`);
      assert.ok(shortHeaders.sections.some(header => header.section === 'head' && header.page === short.rowPages[1]),
        `continuation page ${short.rowPages[1]} has no \\endhead copy`);
      assert.deepEqual(shortHeaders.synthetic, [], 'the generic continuation header must not be used for longtables');
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} table pagination failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('PASS PR56 table pagination');
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });