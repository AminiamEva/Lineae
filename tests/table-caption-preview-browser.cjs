// Step 5/6 table caption truth: table captions share the figure preview, so
// inline math renders as MathLive fields, source newlines collapse, and the
// single/multi flag follows the rendered line boxes through a resize without
// replacing the caption widget DOM.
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
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const LONG = 'A deliberately long table caption whose rendered width must decide the single or multi layout, with $\\alpha$ and $\\beta$ coefficients, sample identifiers A1 through A6, three measurement temperatures and a repeated fit description that clearly exceeds one line of the edition column.';
const SHORT = 'Short source\nsoft wrap $R_1$ and $C_2$.';

function documentFor(caption) {
  return String.raw`\documentclass{article}
\usepackage[margin=22mm]{geometry}
\usepackage{booktabs}
\begin{document}
\begin{table}[htbp]
\centering
\caption{${caption}}
\begin{tabular}{ll}
\toprule
alpha & beta \\
\midrule
one & two \\
\bottomrule
\end{tabular}
\end{table}
\end{document}`;
}

function widgetOf(page) {
  return page.evaluate(() => {
    const widget = document.querySelector('.table-caption-widget');
    if (!widget) return null;
    const text = widget.querySelector('.table-caption-text');
    const range = document.createRange();
    if (text) range.selectNodeContents(text);
    const rects = text ? [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0) : [];
    const tops = [];
    for (const top of [...rects].map(rect => rect.top).sort((a, b) => a - b)) {
      if (!tops.length || top - tops[tops.length - 1] > 10) tops.push(top);
    }
    const clone = text ? text.cloneNode(true) : widget.cloneNode(true);
    for (const field of clone.querySelectorAll('math-field')) field.remove();
    const block = widget.getBoundingClientRect();
    return {
      style: widget.getAttribute('data-caption-style'),
      plain: clone.textContent,
      math: [...widget.querySelectorAll('math-field')].map(field => String(field.getValue?.() ?? '')),
      lines: tops.length,
      blockLeft: block.left,
      rects: rects.map(rect => ({ left: rect.left, top: rect.top, right: rect.right })),
    };
  });
}

function checkWidget(label, widget, mathCount) {
  assert.ok(widget, `${label} widget is missing`);
  assert.equal(widget.plain.includes('$'), false, `${label} shows raw dollars: ${JSON.stringify(widget.plain.slice(0, 60))}`);
  assert.equal(widget.plain.includes('\\'), false, `${label} shows raw TeX: ${JSON.stringify(widget.plain.slice(0, 60))}`);
  assert.equal(widget.math.length, mathCount, `${label} renders ${widget.math.length} math fields, expected ${mathCount}`);
  assert.equal(widget.style, widget.lines > 1 ? 'multi' : 'single', `${label} style ${widget.style} disagrees with ${widget.lines} rendered line(s)`);
  if (widget.lines > 1) {
    // Inline math fields split a rendered line into several rects; group them
    // per line and check the line's left edge, not every inline fragment.
    const rows = [];
    for (const rect of [...widget.rects].sort((a, b) => a.top - b.top || a.left - b.left)) {
      const row = rows.find(candidate => Math.abs(candidate.top - rect.top) <= 10);
      if (row) row.rects.push(rect);
      else rows.push({ top: rect.top, rects: [rect] });
    }
    const firstLeft = Math.min(...rows[0].rects.map(rect => rect.left));
    rows.slice(1).forEach((row, lineIndex) => {
      const left = Math.min(...row.rects.map(rect => rect.left));
      assert.ok(Math.abs(left - widget.blockLeft) <= 1, `${label} continuation line ${lineIndex + 2} starts at ${left.toFixed(1)}, widget left is ${widget.blockLeft.toFixed(1)} (first line text column ${firstLeft.toFixed(1)})`);
      assert.ok(Math.abs(left - firstLeft) > 1, `${label} continuation line ${lineIndex + 2} still starts at the first-line text column ${firstLeft.toFixed(1)}`);
    });
  }
  return widget;
}

async function importCaption(page, caption) {
  await page.locator('input[type=file]').first().setInputFiles({ name: 'table-caption.tex', mimeType: 'text/plain', buffer: Buffer.from(documentFor(caption)) });
  await page.waitForFunction(() => document.querySelector('.ProseMirror table') && document.querySelector('.table-caption-widget'), { timeout: 30000 });
  await page.waitForTimeout(1200);
  return widgetOf(page);
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' });
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);

    try {
      const short = checkWidget('short table caption', await importCaption(page, SHORT), 2);
      assert.equal(short.style, 'single', 'short table caption stays on one line');
      assert.equal(short.plain.includes('\n'), false, 'source soft newline is collapsed');
    } catch (error) { failures.push(error.message); }

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    try {
      const wide = checkWidget('long table caption', await importCaption(page, LONG), 2);
      assert.equal(wide.style, 'multi', 'long table caption wraps');
      await page.evaluate(() => { document.querySelector('.table-caption-widget').dataset.lifecycleProbe = 'same'; });
      await page.setViewportSize({ width: 760, height: 1000 });
      await page.waitForTimeout(900);
      const narrow = checkWidget('narrow table caption', await widgetOf(page), 2);
      assert.ok(narrow.lines >= wide.lines, 'narrowing the column does not reduce rendered lines');
      assert.equal(await page.evaluate(() => document.querySelectorAll('.table-caption-widget').length), 1, 'resize keeps one caption widget');
      assert.equal(await page.evaluate(() => document.querySelector('.table-caption-widget').dataset.lifecycleProbe), 'same', 'resize reuses the caption widget DOM');
    } catch (error) { failures.push(error.message); }

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} table caption failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('PASS table caption math preview');
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });