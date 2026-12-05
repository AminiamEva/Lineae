// Focused probe: isolate the ~2s main-thread stall observed after the first
// edit in the web baseline. Types chunks with pauses, records long tasks,
// font status, and per-chunk input-processing latency.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { mkdirSync, writeFileSync } = require('node:fs');
const { readFile, mkdir } = require('node:fs/promises');
const { resolve, extname, join } = require('node:path');

const root = resolve('apps/web');
const artifacts = resolve('experiments/unified-editor-core/baseline/artifacts');
const server = createServer(async (req, res) => {
  const path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const data = await readFile(path);
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' })[extname(path)] ?? 'application/octet-stream');
    res.end(data);
  } catch { res.writeHead(404).end(); }
});

(async () => {
  await mkdir(artifacts, { recursive: true });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } });
  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const buffer = Buffer.from('\\documentclass{article}\n\\begin{document}\n\n\n\n\\end{document}\n');
  await page.locator('input[type=file]').setInputFiles({ name: 'stall.tex', mimeType: 'text/plain', buffer });
  await page.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')), null, { timeout: 120000 });
  await page.waitForFunction(() => {
    const paper = document.querySelector('.document-page');
    const editor = document.querySelector('.ProseMirror')?.editor;
    return Boolean(paper?.dataset.pageCount) && !paper.dataset.paginationMeasuring && editor?.state?.doc?.childCount;
  }, null, { timeout: 120000 });

  // Install longtask + font observers before typing.
  await page.evaluate(() => {
    window.__longtasks = [];
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) window.__longtasks.push({ start: e.startTime, dur: e.duration });
    }).observe({ entryTypes: ['longtask'] });
    window.__fonts = () => ({ status: document.fonts.status, size: document.fonts.size });
    window.__settle = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    window.__type = (text) => {
      const editor = document.querySelector('.ProseMirror')?.editor;
      const before = editor?.state?.doc?.textContent ?? '';
      const t0 = performance.now();
      return new Promise(resolve => {
        const tick = () => {
          const now = performance.now();
          const state = editor?.state?.doc?.textContent ?? '';
          const settled = state.endsWith(before + text);
          if (settled || now - t0 > 4000) resolve({ settled, ms: settled ? now - t0 : null });
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    };
  });

  await page.locator('.ProseMirror').click();
  const results = [];
  for (const chunk of ['汉字输入', 'yingyu ', 'wenzi 测试', '更多中文内容继续输入', 'another latin sentence here']) {
    await page.evaluate(() => window.__settle());
    const sample = page.evaluate((text) => window.__type(text), chunk);
    await page.keyboard.insertText(chunk);
    const latency = await sample;
    const fonts = await page.evaluate(() => window.__fonts());
    results.push({ chunk, ...latency, fonts });
    console.log(JSON.stringify({ chunk, ...latency, fonts }));
    if (latency.settled) await page.waitForTimeout(2500);
  }
  const longtasks = await page.evaluate(() => window.__longtasks);
  const long = longtasks.filter(t => t.dur >= 100);
  console.log('longtasks>=100ms:', long.length);
  for (const t of long.slice(0, 12)) console.log(JSON.stringify(t));

  await writeFileSync(join(artifacts, 'stall-probe.json'), JSON.stringify({ results, longtasks }, null, 1));
  await browser.close();
  server.close();
})().catch(err => { console.error(err); process.exit(1); });
