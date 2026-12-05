// Phase 0 baseline reproduction: drives main's editor (HEAD) through the
// basic text-editing sequence and records what the user would see and feel.
// Outputs: artifacts/measurements.jsonl (per-event timing and geometry),
// artifacts/step-<n>.png screenshots, and a console summary.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { mkdirSync, writeFileSync } = require('node:fs');
const { readFile, mkdir } = require('node:fs/promises');
const { resolve, extname, join } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const artifacts = resolve('experiments/unified-editor-core/baseline/artifacts');
const server = createServer(async (req, res) => {
  const path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const data = await readFile(path);
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.otf': 'font/otf' })[extname(path)] ?? 'application/octet-stream');
    res.end(data);
  } catch { res.writeHead(404).end(); }
});

const measurements = [];
const record = (kind, fields) => {
  measurements.push({ t: Date.now(), kind, ...fields });
  console.log(`${kind.padEnd(14)} ${JSON.stringify(fields)}`);
};

async function settle(page) {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function caretGeometry(page) {
  return page.evaluate(() => {
    const caret = document.querySelector('.document-caret');
    const painted = caret && !caret.hidden ? caret.getBoundingClientRect() : null;
    const sel = document.getSelection();
    let native = null;
    if (sel?.rangeCount) {
      const r = sel.getRangeAt(0).cloneRange();
      r.collapse(sel.direction === 'backward');
      const b = r.getBoundingClientRect();
      native = { left: b.left, top: b.top };
    }
    const glide = caret?.getAnimations().some(a => a.id === 'lineae-caret-glide');
    return { painted, native, glide };
  });
}

async function glyphStability(page, sampleText) {
  // Locate the last occurrence of sampleText in the paper and watch its rect
  // across frames for N ms; reports maximum displacement (text jumping).
  return page.evaluate(async (text) => {
    const find = () => {
      const walker = document.createTreeWalker(document.querySelector('.ProseMirror'), NodeFilter.SHOW_TEXT);
      let node, last = null;
      while ((node = walker.nextNode())) if (node.data.includes(text)) last = node;
      return last;
    };
    const node = find();
    if (!node) return { found: false };
    const idx = node.data.lastIndexOf(text);
    const range = document.createRange();
    range.setStart(node, idx);
    range.setEnd(node, idx + text.length);
    const start = range.getBoundingClientRect();
    let maxDx = 0, maxDy = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < 2500) {
      await new Promise(r => requestAnimationFrame(r));
      const now = range.getBoundingClientRect();
      maxDx = Math.max(maxDx, Math.abs(now.left - start.left));
      maxDy = Math.max(maxDy, Math.abs(now.top - start.top));
    }
    return { found: true, maxDx, maxDy, start: { left: start.left, top: start.top } };
  }, sampleText);
}

async function inputLatency(page, text) {
  // Time from dispatching the CDP insertText until the editor DOM shows the
  // inserted text at the end of the focused paragraph, sampled per frame.
  // The sampler is installed before the keystroke; the result is read after.
  await page.evaluate((text) => {
    const editor = document.querySelector('.ProseMirror')?.editor;
    const before = editor?.state?.doc?.textContent ?? '';
    const t0 = performance.now();
    window.__latencySample = new Promise(resolve => {
      const tick = () => {
        const now = performance.now();
        const dom = document.querySelector('.ProseMirror')?.textContent ?? '';
        const paintedAt = dom.length > before.length ? now - t0 : null;
        const state = editor?.state?.doc?.textContent ?? '';
        const settled = state.endsWith(before + text);
        if ((settled && paintedAt !== null) || now - t0 > 2000) resolve({ paintedAt, settledAt: settled ? now - t0 : null });
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, text);
  await page.keyboard.insertText(text);
  return page.evaluate(() => window.__latencySample);
}

(async () => {
  await mkdir(artifacts, { recursive: true });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } });
  page.on('console', msg => { if (msg.type() === 'error') console.log('[page error]', msg.text().slice(0, 200)); });
  page.on('response', r => { if (r.status() >= 400) console.log('[http]', r.status(), r.url()); });
  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  // 1. Blank document via file import (same path the tests use). The file
  // input lives on the start screen; an empty body yields an empty document,
  // so we wait for the editor mount + pagination, not for text content.
  const settleAfterImport = () => page.waitForFunction(() => {
    const paper = document.querySelector('.document-page');
    const editor = document.querySelector('.ProseMirror')?.editor;
    return Boolean(paper?.dataset.pageCount) && !paper.dataset.paginationMeasuring && editor?.state?.doc?.childCount;
  }, null, { timeout: 120000 });
  const importSource = async (name, body) => {
    const buffer = Buffer.from('\\documentclass{article}\n\\begin{document}\n\n' + body + '\n\n\\end{document}\n');
    await page.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/plain', buffer });
    await page.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')), null, { timeout: 120000 });
    await settleAfterImport();
  };

  // 2. Baseline: an empty-ish document.
  await importSource('baseline.tex', '');
  await page.screenshot({ path: join(artifacts, 'step-00-empty.png') });

  // 3. Type a mixed CJK/Latin sentence.
  await page.locator('.ProseMirror').click();
  const typed = '汉字输入yingyu wenzi 测试';
  for (const chunk of ['汉字输入', 'yingyu ', 'wenzi 测试']) {
    const timing = await inputLatency(page, chunk);
    record('input', { chunk, ...timing });
  }
  await settle(page);
  await page.screenshot({ path: join(artifacts, 'step-01-typed.png') });

  // 4. Caret geometry: painted vs native divergence after settling.
  record('caret', await caretGeometry(page));

  // 5. Glyph stability over 2.5s (does native confirmation move ink?).
  const stability = await glyphStability(page, '测试');
  record('glyph-stability', stability);
  await page.screenshot({ path: join(artifacts, 'step-02-settled.png') });

  // 6. Structural editing: Enter splits, Backspace merges, arrows move.
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const splitTiming = await inputLatency(page, '第二段');
  record('input', { chunk: '第二段', ...splitTiming });
  await settle(page);
  record('caret-after-enter', await caretGeometry(page));
  await page.screenshot({ path: join(artifacts, 'step-03-split.png') });

  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  record('caret-after-arrows', await caretGeometry(page));
  await page.screenshot({ path: join(artifacts, 'step-04-arrows.png') });

  // 7. Selection across paragraphs: Shift+End, Shift+ArrowDown, then delete.
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Shift+ArrowDown');
  await settle(page);
  await page.screenshot({ path: join(artifacts, 'step-05-selection.png') });
  await page.keyboard.press('Backspace');
  await settle(page);
  record('after-cross-paragraph-delete', { text: await page.locator('.ProseMirror').textContent() });
  await page.screenshot({ path: join(artifacts, 'step-06-deleted.png') });

  // 8. Undo / redo.
  const undo0 = performance.now();
  await page.keyboard.press('Control+z');
  await settle(page);
  record('undo', { ms: performance.now() - undo0, text: await page.locator('.ProseMirror').textContent() });
  await page.keyboard.press('Control+Shift+z');
  await settle(page);
  await page.screenshot({ path: join(artifacts, 'step-07-redone.png') });

  // 9. Clipboard round trip.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await settle(page);
  await page.screenshot({ path: join(artifacts, 'step-08-pasted.png') });

  // 10. Long continuous typing (per-keystroke latency sampling).
  const bursts = [];
  for (let i = 0; i < 12; i++) {
    const timing = await inputLatency(page, '行');
    bursts.push(timing.paintedAt);
  }
  const sorted = [...bursts].sort((a, b) => a - b);
  const pct = p => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  record('typing-burst', { n: bursts.length, p50: pct(0.5), p95: pct(0.95), max: sorted[sorted.length - 1], samples: bursts });

  await settle(page);
  await page.screenshot({ path: join(artifacts, 'step-09-final.png') });

  await writeFileSync(join(artifacts, 'measurements.jsonl'), measurements.map(m => JSON.stringify(m)).join('\n') + '\n');
  console.log('\nSUMMARY');
  console.log(JSON.stringify(measurements, null, 1));
  await browser.close();
  server.close();
})().catch(err => { console.error(err); process.exit(1); });
