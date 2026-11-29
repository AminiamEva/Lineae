// Step 6 caption geometry truth: automatic multi-line captions must use a
// full-width inline line box, so every continuation line returns to the caption
// container's left edge instead of the first-line text column (the width left
// over after the Grid label). Covers figure, table, subfigure and subfigure
// group captions. Single-line, explicit-break and empty captions are covered by
// pr56-caption.browser.cjs and table-caption-preview-browser.cjs.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');
const { chooseEngine } = require('./workspace-ui-helpers.cjs');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const EXPECTED = [
  { name: 'figure', kind: 'figure' },
  { name: 'table', kind: 'table' },
  { name: 'subfigure-a', kind: 'subfigure' },
  { name: 'subfigure-b', kind: 'subfigure' },
  { name: 'subfigure-group', kind: 'group' },
];

async function captionsIn(page) {
  return page.evaluate(() => {
    const containers = [...document.querySelectorAll('.ProseMirror figcaption, .ProseMirror .table-caption-widget, .ProseMirror .document-subfigures-caption')];
    return containers.map((caption, index) => {
      const text = caption.querySelector('.document-caption-text, .table-caption-text');
      const range = document.createRange();
      if (text) range.selectNodeContents(text);
      const rects = text ? [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0) : [];
      const rows = [];
      for (const rect of rects.map(rect => ({ left: rect.left, top: rect.top, right: rect.right })).sort((a, b) => a.top - b.top || a.left - b.left)) {
        const line = rows.find(candidate => Math.abs(candidate.top - rect.top) < 10);
        if (line) line.rects.push(rect);
        else rows.push({ top: rect.top, rects: [rect] });
      }
      const block = caption.getBoundingClientRect();
      return {
        index,
        kind: caption.matches('.table-caption-widget') ? 'table' : caption.matches('.document-subfigures-caption') ? 'group' : caption.closest('.document-image[data-subfigure="true"]') ? 'subfigure' : 'figure',
        style: caption.getAttribute('data-caption-style'),
        block: { left: block.left, right: block.right },
        lines: rows.map(row => ({ top: row.top, left: Math.min(...row.rects.map(rect => rect.left)), right: Math.max(...row.rects.map(rect => rect.right)) })),
      };
    });
  });
}

async function rendererCaptionState(page) {
  return page.evaluate(() => [...document.querySelectorAll('.document-image:not([data-subfigure="true"]) > figcaption, .table-caption-widget')].map(caption => {
    const text = caption.querySelector('.document-caption-text, .table-caption-text');
    const label = caption.querySelector('.document-caption-label, .table-caption-label');
    return {
      artifacts: text.querySelectorAll('[data-tex-caption-break], [data-tex-caption-glue], [data-tex-caption-word-glue], [data-tex-caption-punctuation], [data-tex-caption-box]').length,
      whiteSpace: text.style.whiteSpace,
      wordSpacing: label?.style.wordSpacing ?? '',
      separator: caption.style.getPropertyValue('--caption-label-sep'),
    };
  }));
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  const failures = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1200 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'pr56-visual-caption.tex',
      mimeType: 'text/plain',
      buffer: readFileSync(resolve(__dirname, 'fixtures', 'chinese', 'pr56-visual-caption.tex')),
    });
    await page.waitForFunction(() => document.querySelector('.table-caption-widget') && document.querySelectorAll('.ProseMirror figcaption').length >= 4, null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    const captions = await captionsIn(page);
    assert.equal(captions.length, EXPECTED.length, `rendered ${captions.length} captions, expected ${EXPECTED.length}`);
    captions.forEach((caption, index) => {
      const label = `${EXPECTED[index].name} caption`;
      try {
        assert.equal(caption.kind, EXPECTED[index].kind, `${label} is a ${caption.kind} caption`);
        assert.equal(caption.style, 'multi', `${label} is ${caption.style}, expected multi`);
        assert.ok(caption.lines.length >= 2, `${label} stays on ${caption.lines.length} line(s)`);
        const firstTextLeft = caption.lines[0].left;
        assert.ok(firstTextLeft > caption.block.left + 5, `${label} first line starts at ${firstTextLeft.toFixed(1)}, at the container edge`);
        caption.lines.slice(1).forEach((line, lineIndex) => {
          assert.ok(Math.abs(line.left - caption.block.left) <= 1, `${label} continuation line ${lineIndex + 2} starts at ${line.left.toFixed(1)}, container left is ${caption.block.left.toFixed(1)} (first line text column ${firstTextLeft.toFixed(1)})`);
        });
        caption.lines.forEach((line, lineIndex) => {
          assert.ok(line.right <= caption.block.right + 1, `${label} line ${lineIndex + 1} overflows the container right by ${(line.right - caption.block.right).toFixed(1)}px`);
        });
      } catch (error) {
        failures.push(error.message);
      }
      console.log(`[caption] ${EXPECTED[index].name} kind=${caption.kind} style=${caption.style} block=${caption.block.left.toFixed(1)}..${caption.block.right.toFixed(1)} lines=${JSON.stringify(caption.lines.map(line => ({ top: Number(line.top.toFixed(1)), left: Number(line.left.toFixed(1)), right: Number(line.right.toFixed(1)) })))}`);
    });
    const signature = values => values.map(caption => ({
      kind: caption.kind,
      style: caption.style,
      lines: caption.lines.map(line => ({ left: line.left, right: line.right })),
    }));
    await chooseEngine(page, 'xelatex');
    await page.waitForFunction(() => document.querySelector('.ProseMirror')?.dataset.paragraphProfile === 'xelatex');
    await page.waitForTimeout(900);
    const xeState = await rendererCaptionState(page);
    assert.ok(xeState.some(caption => caption.artifacts > 0), 'XeLaTeX caption calibration was not exercised');
    await chooseEngine(page, 'lualatex');
    await page.waitForFunction(() => document.querySelector('.ProseMirror')?.dataset.paragraphProfile === 'lualatex');
    await page.waitForTimeout(900);
    const restoredState = await rendererCaptionState(page);
    restoredState.forEach((caption, index) => {
      assert.equal(caption.artifacts, 0, `caption ${index + 1} retained XeLaTeX layout nodes`);
      assert.equal(caption.whiteSpace, '', `caption ${index + 1} retained XeLaTeX white-space`);
      assert.equal(caption.wordSpacing, '', `caption ${index + 1} retained XeLaTeX label spacing`);
      assert.equal(caption.separator, '', `caption ${index + 1} retained XeLaTeX label separator`);
    });
    assert.deepEqual(signature(await captionsIn(page)), signature(captions), 'LuaLaTeX caption layout changed after a XeLaTeX round-trip');
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} caption failure(s):\n${failures.map(line => ` - ${line}`).join('\n')}`);
    process.exitCode = 1;
  } else {
    console.log('PASS PR56 caption continuation');
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });