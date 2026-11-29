// Step 1 TOC baseline, browser side. The expected TOC title page comes from
// the pdftotext coordinates of the "目录" word; the entry titles and target
// page numbers come from the real .toc snapshot. The browser assertions are
// geometric: title and first entry share a sheet, every entry row sits fully
// inside one sheet (never in a page gap), rows do not overlap, wrapped rows are
// taller but keep their page column, and the printed page numbers match both
// the .toc data and the sheet each heading actually lands on.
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

function snapshot(name) {
  return JSON.parse(readFileSync(resolve(__dirname, 'fixtures', 'chinese', 'expected', `${name}.json`), 'utf8'));
}

function truth(name) {
  const data = snapshot(name);
  assert.equal(data.ok, true, `${name} did not compile`);
  const titlePage = data.pages.findIndex(page => page.words.some(word => word.text === '目录'));
  assert.ok(titlePage >= 0, `${name} has no 目录 heading in the PDF`);
  return { data, titlePage };
}

function compact(value) {
  return String(value ?? '').replace(/\s+/g, '');
}

async function measure(page) {
  return page.evaluate(() => {
    const sheets = [...document.querySelectorAll('.document-sheet')].map(sheet => {
      const rect = sheet.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    });
    const pageOf = rect => {
      const center = (rect.top + rect.bottom) / 2;
      return sheets.findIndex(sheet => center >= sheet.top && center < sheet.bottom);
    };
    const inside = rect => sheets.findIndex(sheet => rect.top >= sheet.top - 1 && rect.bottom <= sheet.bottom + 1);
    const block = document.querySelector('.toc-block');
    if (!block) return null;
    const title = block.querySelector('.toc-title');
    const body = document.querySelector('p[data-tex-paragraph="true"]');
    const previous = block.previousElementSibling;
    const describe = element => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, height: rect.height, page: pageOf(rect), inside: inside(rect) >= 0, centerGap: pageOf(rect) < 0 };
    };
    const entries = [...block.querySelectorAll('.toc-entry')].map(entry => {
      const rect = entry.getBoundingClientRect();
      const text = entry.querySelector('.toc-entry-text');
      const range = document.createRange();
      if (text) range.selectNodeContents(text);
      const lines = text ? [...range.getClientRects()].filter(line => line.width > 0 && line.height > 0) : [];
      const tops = [];
      for (const top of lines.map(line => line.top).sort((a, b) => a - b)) {
        if (!tops.length || top - tops[tops.length - 1] > 10) tops.push(top);
      }
      return {
        number: entry.querySelector('.toc-number')?.textContent ?? '',
        text: text?.textContent ?? '',
        pageNumber: entry.querySelector('.toc-page')?.textContent?.trim() ?? '',
        top: rect.top, bottom: rect.bottom, right: rect.right, height: rect.height,
        page: pageOf(rect), inside: inside(rect) >= 0,
        lines: tops.length,
        lineRight: lines.length ? Math.max(...lines.map(line => line.right)) : rect.right,
      };
    });
    const headings = [...document.querySelectorAll('h1[data-heading-command="section"]')].map(heading => {
      const rect = heading.getBoundingClientRect();
      return { number: heading.getAttribute('data-section-number'), page: pageOf(rect) };
    });
    return {
      sheets,
      title: { text: title?.textContent?.trim() ?? '', ...describe(title) },
      block: describe(block),
      previous: previous ? describe(previous) : null,
      body: body ? { right: body.getBoundingClientRect().right } : null,
      entries,
      headings,
    };
  });
}

async function runFixture(page, name, options = {}) {
  const { data, titlePage } = truth(name);
  await page.locator('input[type=file]').first().setInputFiles({
    name: `${name}.tex`, mimeType: 'text/plain', buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', `${name}.tex`)),
  });
  await page.waitForFunction(() => document.querySelector('.toc-block .toc-entry'), null, { timeout: 30000 });
  await page.waitForTimeout(1800);
  const actual = await measure(page);
  assert.ok(actual, `${name} rendered no TOC`);

  console.log(`[toc] ${name} sheets=${actual.sheets.length} titlePage=${actual.title.page}/${titlePage} entries=${actual.entries.length}/${data.toc.length} tocPages=${[...new Set(actual.entries.map(entry => entry.page))].join(',')} wrapped=${actual.entries.filter(entry => entry.lines > 1).length}`);

  assert.equal(actual.title.text, '目录', `${name} TOC title is ${JSON.stringify(actual.title.text)}`);
  assert.equal(actual.title.page, titlePage, `${name} TOC title is on sheet ${actual.title.page}, XeLaTeX puts it on sheet ${titlePage}`);
  assert.ok(actual.title.inside, `${name} TOC title straddles a page gap`);
  assert.ok(actual.entries.length, `${name} has no TOC entries`);
  assert.equal(actual.entries[0].page, actual.title.page, `${name} first TOC entry is not on the title sheet`);

  assert.equal(actual.entries.length, data.toc.length, `${name} has ${actual.entries.length} TOC rows, .toc has ${data.toc.length}`);

  // Geometry: rows stay inside one sheet and never overlap each other.
  for (let index = 0; index < actual.entries.length; index++) {
    const entry = actual.entries[index];
    assert.ok(entry.inside, `${name} TOC row ${index + 1} straddles a page gap (page ${entry.page})`);
    if (index) assert.ok(entry.top >= actual.entries[index - 1].bottom - 1.5, `${name} TOC rows ${index} and ${index + 1} overlap`);
  }
  const tocPages = [...new Set(actual.entries.map(entry => entry.page))];
  for (let index = 1; index < tocPages.length; index++) {
    assert.equal(tocPages[index], tocPages[index - 1] + 1, `${name} TOC skips a sheet: ${tocPages.join(',')}`);
  }
  if (options.minSheets) assert.ok(tocPages.length >= options.minSheets, `${name} TOC uses ${tocPages.length} sheet(s), expected at least ${options.minSheets}`);
  if (options.maxSheets) assert.ok(tocPages.length <= options.maxSheets, `${name} TOC uses ${tocPages.length} sheet(s), expected at most ${options.maxSheets}`);

  // Content: every row carries the .toc title, and the printed page number is
  // the sheet the heading really lands on in this layout.
  const headingPages = new Map(actual.headings.map(heading => [heading.number, heading.page]));
  for (let index = 0; index < actual.entries.length; index++) {
    const entry = actual.entries[index];
    const expected = data.toc[index];
    assert.equal(compact(entry.number + entry.text), compact(expected.number + expected.title), `${name} row ${index + 1} text is ${JSON.stringify(compact(entry.number + entry.text))}`);
    const headingPage = headingPages.get(expected.number);
    assert.ok(headingPage !== undefined && headingPage >= 0, `${name} section ${expected.number} was not rendered on a sheet`);
    assert.equal(entry.pageNumber, String(headingPage + 1), `${name} row ${index + 1} prints page ${entry.pageNumber}, but its heading sits on page ${headingPage + 1}`);
  }
  for (const entry of actual.entries) {
    if (actual.body) assert.ok(entry.lineRight <= actual.body.right + 1, `${name} TOC row overflows the text column by ${(entry.lineRight - actual.body.right).toFixed(1)}px`);
  }

  // Wrapped rows: XeLaTeX wraps these titles inside the entry, so the browser
  // must do the same and keep the page column aligned.
  if (options.wrap) {
    const wrapped = actual.entries.filter(entry => entry.lines > 1);
    assert.ok(wrapped.length, `${name} long TOC titles did not wrap`);
    for (const entry of wrapped) assert.ok(entry.height > 30, `${name} wrapped row is only ${entry.height}px tall`);
  }

  // A TOC that follows body text on the same page must keep the title on that
  // page instead of relocating the whole block.
  if (options.afterContent) {
    assert.ok(actual.previous, `${name} TOC has no preceding block`);
    assert.equal(actual.title.page, actual.previous.page, `${name} TOC title moved to sheet ${actual.title.page} although the preceding text is on sheet ${actual.previous.page}`);
    assert.ok(actual.title.top >= actual.previous.bottom - 1, `${name} TOC title overlaps the preceding text`);
  }
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const fixtures = [
    ['pr56-toc-short', { minSheets: 1, maxSheets: 1 }],
    ['pr56-toc-medium', { minSheets: 1, maxSheets: 1 }],
    ['pr56-toc-wrap', { minSheets: 1, maxSheets: 1, wrap: true }],
    ['pr56-toc-long', { minSheets: 2 }],
    ['pr56-toc-remainder', { minSheets: 2, afterContent: true }],
  ];
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    for (const [name, options] of fixtures) {
      try {
        await runFixture(page, name, options);
        console.log(`ok   ${name}`);
      } catch (error) {
        failures.push(`${name}: ${error.message}`);
        console.log(`FAIL ${name}: ${error.message}`);
      } finally {
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForTimeout(400);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} TOC failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('PASS PR56 TOC');
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });