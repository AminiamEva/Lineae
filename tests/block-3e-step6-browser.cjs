const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readdirSync} = require('node:fs');
const {readFile} = require('node:fs/promises');
const {resolve, extname, sep} = require('node:path');
const {openXeReference} = require('./xe-reference-page.cjs');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname
    .replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', {
      '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
      '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png',
      '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2',
    }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const DOC = [
  '\\documentclass{article}',
  '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}',
  '\\usepackage{minted}',
  '\\begin{document}',
  'Before 中文.',
  '',
  '\\begin{minted}[linenos,breaklines,escapeinside=||]{python}',
  '# 中文 English mixed 123',
  'def greet(name):',
  '\tvalue = "中文 mixed Latin 123"',
  '  \\end{minted}',
  'prefix\\end{minted}',
  '\\end{minted} trailing',
  '\\end{minted}% comment',
  '|\\textbf{中文 escape}|',
  '\\end{minted}',
  '',
  'After 中文.',
  '\\end{document}',
  '',
].join('\n');
const EDITED = DOC.replace('# 中文 English mixed 123', '# 中文 EDITED English mixed 123');

async function loadFile(page, name, text) {
  await page.locator('input#file').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(text),
  });
}
const rawSource = page => page.locator('.ProseMirror pre[data-raw]').first()
  .evaluate(element => JSON.parse(element.getAttribute('data-raw-source')));
const waitRaw = (page, value) => page.waitForFunction(expected => {
  const element = document.querySelector('.ProseMirror pre[data-raw]');
  if (!element) return false;
  try { return JSON.parse(element.getAttribute('data-raw-source')) === expected; }
  catch { return false; }
}, value, {timeout: 30000});

module.exports = async function test(context, url) {
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  const downloads = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(request.url()));
  page.on('download', download => downloads.push(download.suggestedFilename()));
  await page.addInitScript(() => {
    const counts = {fetch: 0, xhr: 0, beacon: 0, websocket: 0, worker: 0, eventSource: 0, caches: 0, picker: 0};
    window.__lineaeStep6SideEffects = counts;
    const originalFetch = window.fetch?.bind(window);
    if (originalFetch) {
      window.fetch = (...args) => { counts.fetch++; return originalFetch(...args); };
    }
    const originalOpen = XMLHttpRequest?.prototype?.open;
    if (originalOpen) {
      XMLHttpRequest.prototype.open = function(...args) {
        counts.xhr++;
        return originalOpen.apply(this, args);
      };
    }
    const originalBeacon = navigator.sendBeacon?.bind(navigator);
    if (originalBeacon) {
      navigator.sendBeacon = (...args) => { counts.beacon++; return originalBeacon(...args); };
    }
    if (window.WebSocket) {
      const Native = window.WebSocket;
      window.WebSocket = class extends Native {
        constructor(...args) { counts.websocket++; super(...args); }
      };
    }
    if (window.Worker) {
      const Native = window.Worker;
      window.Worker = class extends Native {
        constructor(...args) { counts.worker++; super(...args); }
      };
    }
    if (window.EventSource) {
      const Native = window.EventSource;
      window.EventSource = class extends Native {
        constructor(...args) { counts.eventSource++; super(...args); }
      };
    }
    if (window.caches) {
      for (const method of ['open', 'keys', 'delete', 'has']) {
        if (typeof window.caches[method] !== 'function') continue;
        const original = window.caches[method].bind(window.caches);
        window.caches[method] = (...args) => { counts.caches++; return original(...args); };
      }
    }
    for (const method of ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) {
      if (typeof window[method] === 'function') {
        window[method] = (...args) => { counts.picker++; return Promise.reject(new Error('picker disabled in test')); };
      }
    }
  });
  try {
    await openXeReference(page, url, {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const beforeRoot = readdirSync(resolve(__dirname, '..')).sort();
    const beforeFixtures = readdirSync(resolve(__dirname, 'fixtures', 'xelatex-3e')).sort();
    const localOrigin = new URL(url).origin;
    requests.length = 0;
    await page.evaluate(() => {
      for (const key of Object.keys(window.__lineaeStep6SideEffects)) {
        window.__lineaeStep6SideEffects[key] = 0;
      }
    });

    await loadFile(page, 'minted-step6-browser.tex', DOC);
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror pre[data-raw]').length === 1 &&
      document.querySelector('.ProseMirror')?.textContent.includes('Before 中文.'));
    assert.equal(await rawSource(page), DOC.slice(DOC.indexOf('\\begin{minted}'),
      DOC.indexOf('\nAfter 中文.') - 1));
    const types = await page.locator('.ProseMirror').evaluate(element =>
      element.editor.getJSON().content.map(node => node.type));
    assert.equal(types.includes('codeBlock'), false, 'minted never becomes structured codeBlock');
    assert.ok(types.includes('raw'), 'minted stays a Raw atom');
    const rawText = await page.locator('.ProseMirror pre[data-raw]').textContent();
    assert.ok(rawText.includes('  \\end{minted}'));
    assert.ok(rawText.includes('prefix\\end{minted}'));
    assert.ok(rawText.includes('\\end{minted} trailing'));
    assert.ok(rawText.includes('\\end{minted}% comment'));
    assert.ok(rawText.includes('|\\textbf{中文 escape}|'));

    const raw = page.locator('.ProseMirror pre[data-raw]').first();
    await raw.dblclick();
    const input = raw.locator('.cm-content');
    await input.waitFor({state: 'visible'});
    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(EDITED.slice(EDITED.indexOf('\\begin{minted}'),
      EDITED.indexOf('\nAfter 中文.') - 1));
    await page.keyboard.press('ControlOrMeta+Enter');
    const expectedRaw = EDITED.slice(EDITED.indexOf('\\begin{minted}'),
      EDITED.indexOf('\nAfter 中文.') - 1);
    await waitRaw(page, expectedRaw);
    assert.equal(await rawSource(page), expectedRaw);
    await page.keyboard.press('ControlOrMeta+z');
    await waitRaw(page, DOC.slice(DOC.indexOf('\\begin{minted}'), DOC.indexOf('\nAfter 中文.') - 1));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await waitRaw(page, expectedRaw);
    await page.keyboard.press('ControlOrMeta+z');
    await waitRaw(page, DOC.slice(DOC.indexOf('\\begin{minted}'), DOC.indexOf('\nAfter 中文.') - 1));

    const sideEffects = await page.evaluate(() => ({...window.__lineaeStep6SideEffects}));
    assert.deepEqual(sideEffects, {
      fetch: 0, xhr: 0, beacon: 0, websocket: 0, worker: 0, eventSource: 0, caches: 0, picker: 0,
    }, 'no spawn/worker/cache/network API is used by minted Raw handling');
    const externalRequests = requests.filter(requestUrl => {
      try { return new URL(requestUrl).origin !== localOrigin; } catch { return true; }
    });
    assert.deepEqual(externalRequests, [], 'no external network request');
    assert.deepEqual(requests.filter(requestUrl =>
      /\/(?:_minted|minted|pyg|api|exec|compile)\b|cache/i.test(requestUrl)), [],
      'minted import and Raw undo/redo request no highlighter/cache/compile endpoint');
    assert.deepEqual(downloads, [], 'no cache/PDF download is triggered');
    assert.deepEqual(readdirSync(resolve(__dirname, '..')).sort(), beforeRoot,
      'browser test writes no workspace cache');
    assert.deepEqual(readdirSync(resolve(__dirname, 'fixtures', 'xelatex-3e')).sort(), beforeFixtures,
      'browser test writes no fixture/cache files');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

if (require.main === module) {
  (async () => {
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const browser = await chromium.launch({headless: true});
    try {
      const context = await browser.newContext({viewport: {width: 1400, height: 1000}, locale: 'zh-CN'});
      await module.exports(context, `http://127.0.0.1:${server.address().port}`);
      console.log('PASS Step 6 browser: minted Raw capture, diagnostics, edit/undo/redo and zero side effects');
      await context.close();
    } finally {
      await browser.close();
      server.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
}
