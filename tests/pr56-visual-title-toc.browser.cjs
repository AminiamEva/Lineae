// Step 3 title/TOC spacing truth. The XeLaTeX reference comes from the same
// fixture compiled by tests/chinese-xelatex.spec.mjs: the 目录 title sits
// 55.89pt below the date and the first entry 35.36pt below the 目录 title
// (the Fano PDF measures 56.25pt / 35.25pt with the same 1.2cm top margin).
// Coordinates are text line-box tops in CSS px, divided by the sheet zoom and
// converted to TeX points, so they are independent of the window size.
const { chromium } = require('playwright');
const { openXeReference } = require('./xe-reference-page.cjs');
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

const PDF_TO_CSS = 96 / 72;
const TOLERANCE_PT = 3;

function reference() {
  const data = JSON.parse(readFileSync(resolve(__dirname, 'fixtures', 'chinese', 'expected', 'pr56-visual-title-toc.json'), 'utf8'));
  assert.equal(data.ok, true, 'title/TOC fixture did not compile');
  const lines = data.pages[0].lines;
  const date = lines.find(line => line.text.includes('2026.11.10'));
  const title = lines.find(line => line.text.includes('目录'));
  const entry = lines.find(line => line.y > title.y && line.text.includes('概述'));
  assert.ok(date && title && entry, 'title/TOC fixture is missing date, 目录 or the first entry');
  return {
    pageWidthPt: data.pages[0].width,
    dateY: date.y,
    titleY: title.y,
    entryY: entry.y,
    dateToTitle: Number((title.y - date.y).toFixed(3)),
    titleToEntry: Number((entry.y - title.y).toFixed(3)),
  };
}

async function measure(page) {
  return page.evaluate(() => {
    const lineTop = element => {
      if (!element) return null;
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
      return rects.length ? Math.min(...rects.map(rect => rect.top)) : element.getBoundingClientRect().top;
    };
    const meta = document.querySelector('#document-meta');
    const date = meta?.querySelector('.doc-date');
    const toc = document.querySelector('.toc-block');
    const tocTitle = toc?.querySelector('.toc-title');
    const firstEntry = toc?.querySelector('.toc-entry');
    const firstText = firstEntry?.querySelector('.toc-entry-text');
    const sheet = document.querySelector('.document-sheet');
    const page = document.querySelector('.document-page');
    const editable = document.querySelector('.ProseMirror');
    const style = document.querySelector('style[data-lineae-pagination]')?.textContent ?? '';
    const translate = Number(/nth-child\(2\)\{translate:0 ([\d.]+)px\}/.exec(style)?.[1] ?? 0);
    const first = editable?.firstElementChild;
    const firstRect = first?.getBoundingClientRect();
    return {
      sheetWidth: sheet?.getBoundingClientRect().width ?? 0,
      sheetTop: sheet?.getBoundingClientRect().top ?? 0,
      pageWidth: page?.getBoundingClientRect().width ?? 0,
      date: lineTop(date),
      title: lineTop(tocTitle),
      entry: lineTop(firstText ?? firstEntry),
      dateBottom: date?.getBoundingClientRect().bottom ?? null,
      titleTop: tocTitle?.getBoundingClientRect().top ?? null,
      firstTop: firstEntry?.getBoundingClientRect().top ?? null,
      translate,
      hiddenFirst: first ? { display: getComputedStyle(first).display, width: firstRect.width, height: firstRect.height, top: firstRect.top } : null,
      gaps: [...(toc?.querySelectorAll('.toc-page-gap') ?? [])].map(gap => gap.getBoundingClientRect().height),
      pages: document.querySelectorAll('.document-sheet').length,
    };
  });
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, `http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'pr56-visual-title-toc.tex',
      mimeType: 'text/plain',
      buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', 'pr56-visual-title-toc.tex')),
    });
    await page.waitForFunction(() => document.querySelector('.toc-block .toc-entry'), null, { timeout: 30000 });
    await page.waitForTimeout(1600);
    const expected = reference();
    const checkSpacing = (actual, label) => {
      const zoom = actual.sheetWidth / (expected.pageWidthPt * PDF_TO_CSS);
      const pt = (from, to) => Number(((to - from) * 72 / 96 / zoom).toFixed(3));
      const dateToTitle = pt(actual.date, actual.title);
      const titleToEntry = pt(actual.title, actual.entry);
      const translatePt = actual.translate * 72 / 96 / zoom;
      const unshifted = Number((dateToTitle - translatePt).toFixed(3));
      console.log(`[title-toc${label}] zoom=${zoom.toFixed(4)} pages=${actual.pages} dateToTitle=${dateToTitle}pt (xelatex ${expected.dateToTitle}pt) titleToEntry=${titleToEntry}pt (xelatex ${expected.titleToEntry}pt) translate=${actual.translate}px (${translatePt.toFixed(3)}pt) unshiftedDateToTitle=${unshifted}pt gaps=${JSON.stringify(actual.gaps)}`);
      try {
        assert.ok(Math.abs(dateToTitle - expected.dateToTitle) <= TOLERANCE_PT, `${label} date→目录 is ${dateToTitle}pt, XeLaTeX ${expected.dateToTitle}pt (pagination translate ${actual.translate}px from the hidden layout command; without it the gap is ${unshifted}pt)`);
      } catch (error) { failures.push(error.message); }
      try {
        assert.ok(Math.abs(titleToEntry - expected.titleToEntry) <= TOLERANCE_PT, `${label} 目录→first entry is ${titleToEntry}pt, XeLaTeX ${expected.titleToEntry}pt`);
      } catch (error) { failures.push(error.message); }
      try {
        for (const [index, height] of actual.gaps.entries()) assert.equal(height, 0, `${label} short TOC gap ${index + 1} has height ${height}px`);
      } catch (error) { failures.push(error.message); }
      try {
        assert.ok(!(actual.hiddenFirst && actual.hiddenFirst.width === 0 && actual.hiddenFirst.height === 0 && actual.translate > 0), `${label} hidden zero-size layout command at the TOC start adds ${actual.translate}px of translation`);
      } catch (error) { failures.push(error.message); }
    };
    const actual = await measure(page);
    checkSpacing(actual, '');
    console.log(`[title-toc] px dateTop=${actual.date?.toFixed(2)} titleTop=${actual.title?.toFixed(2)} entryTop=${actual.entry?.toFixed(2)} hiddenFirst=${JSON.stringify(actual.hiddenFirst)}`);

    // Resize and re-import must converge to the same normalized spacing with
    // no accumulated translate or TOC spacer height.
    await page.setViewportSize({ width: 1180, height: 900 });
    await page.waitForTimeout(900);
    checkSpacing(await measure(page), ' resized');
    await page.setViewportSize({ width: 1400, height: 1000 });
    await page.waitForTimeout(900);
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'pr56-visual-title-toc.tex',
      mimeType: 'text/plain',
      buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', 'pr56-visual-title-toc.tex')),
    });
    await page.waitForFunction(() => document.querySelector('.toc-block .toc-entry'), null, { timeout: 30000 });
    await page.waitForTimeout(1600);
    checkSpacing(await measure(page), ' reimported');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} title/TOC failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('PASS PR56 title/TOC spacing');
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
