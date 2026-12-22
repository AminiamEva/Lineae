const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {existsSync, readdirSync} = require('node:fs');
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

const fixturePath = resolve(__dirname, 'fixtures', 'xelatex-3e', 'step12', 'step12-raw.tex');
const expectedNames = [
  'VerbatimOut', 'SaveVerbatim', 'sourcecode', 'fulldocumentlisting', 'code',
  'exmyownlisting', 'insDLJS', 'lstquestion', 'myjava', 'myverbatim',
  'Example', 'CenterExample', 'SideBySideExample', 'PCenterExample', 'PSideBySideExample',
];
const forbiddenNames = [
  'timeline.txt', 'hello.f90', 'file.txt', 'metro.txt', 'plot.js',
  'article-ex1.lst', 'article-sol1.lst', 'lineae-step12-should-not-exist.txt',
];

async function loadFile(page, name, text) {
  await page.locator('input#file').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(text),
  });
}

const rawSources = page => page.locator('.ProseMirror pre[data-raw]')
  .evaluateAll(elements => elements.map(element =>
    JSON.parse(element.getAttribute('data-raw-source'))));
const waitRawAt = (page, index, value) => page.waitForFunction(([at, expected]) => {
  const element = document.querySelectorAll('.ProseMirror pre[data-raw]')[at];
  if (!element) return false;
  try { return JSON.parse(element.getAttribute('data-raw-source')) === expected; }
  catch { return false; }
}, [index, value], {timeout: 30000});

module.exports = async function test(context, url) {
  const page = await context.newPage();
  const errors = [];
  const requests = [];
  const downloads = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(request.url()));
  page.on('download', download => downloads.push(download.suggestedFilename()));
  await page.addInitScript(() => {
    const counts = {
      fetch: 0, xhr: 0, beacon: 0, websocket: 0, worker: 0, sharedWorker: 0,
      eventSource: 0, caches: 0, indexedDB: 0, serviceWorker: 0, picker: 0,
      open: 0, objectUrl: 0,
    };
    window.__lineaeStep12SideEffects = counts;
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
    for (const [key, prop] of [
      ['websocket', 'WebSocket'], ['worker', 'Worker'],
      ['sharedWorker', 'SharedWorker'], ['eventSource', 'EventSource'],
    ]) {
      const Native = window[prop];
      if (!Native) continue;
      window[prop] = class extends Native {
        constructor(...args) { counts[key]++; super(...args); }
      };
    }
    if (window.caches) {
      for (const method of ['open', 'keys', 'delete', 'has']) {
        if (typeof window.caches[method] !== 'function') continue;
        const original = window.caches[method].bind(window.caches);
        window.caches[method] = (...args) => { counts.caches++; return original(...args); };
      }
    }
    const indexedDBObject = window.indexedDB;
    if (indexedDBObject?.open) {
      const original = indexedDBObject.open.bind(indexedDBObject);
      indexedDBObject.open = (...args) => { counts.indexedDB++; return original(...args); };
    }
    if (navigator.serviceWorker?.register) {
      const original = navigator.serviceWorker.register.bind(navigator.serviceWorker);
      navigator.serviceWorker.register = (...args) => { counts.serviceWorker++; return original(...args); };
    }
    for (const method of ['showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker']) {
      if (typeof window[method] === 'function') {
        window[method] = (...args) => {
          counts.picker++;
          return Promise.reject(new Error('picker disabled in test'));
        };
      }
    }
    const originalWindowOpen = window.open?.bind(window);
    if (originalWindowOpen) {
      window.open = (...args) => { counts.open++; return originalWindowOpen(...args); };
    }
    const originalCreateObjectURL = URL.createObjectURL?.bind(URL);
    if (originalCreateObjectURL) {
      URL.createObjectURL = (...args) => {
        counts.objectUrl++;
        return originalCreateObjectURL(...args);
      };
    }
  });
  const snapshot = directory => readdirSync(directory).sort();
  try {
    await openXeReference(page, url, {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const roots = [
      process.cwd(),
      resolve(__dirname, '..'),
      resolve(__dirname, 'fixtures', 'xelatex-3e'),
      resolve(__dirname, 'fixtures', 'xelatex-3e', 'step12'),
    ];
    const beforeSnapshots = roots.map(snapshot);
    const beforeForbidden = roots.map(directory =>
      forbiddenNames.filter(name => existsSync(resolve(directory, name))));
    assert.deepEqual(beforeForbidden.flat(), [], 'forbidden output files are absent before import');
    const localOrigin = new URL(url).origin;
    requests.length = 0;
    await page.evaluate(() => {
      for (const key of Object.keys(window.__lineaeStep12SideEffects)) {
        window.__lineaeStep12SideEffects[key] = 0;
      }
    });

    const source = await readFile(fixturePath, 'utf8');
    await loadFile(page, 'step12-raw.tex', source);
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror pre[data-raw]').length === 15 &&
      document.querySelector('.ProseMirror')?.textContent.includes('Before.'));
    const original = await rawSources(page);
    assert.equal(original.length, 15);
    for (const name of expectedNames) {
      assert.equal(original.filter(raw => raw.includes('\\begin{' + name + '}')).length, 1,
        name + ' is one complete Raw atom');
    }
    const types = await page.locator('.ProseMirror').evaluate(element =>
      element.editor.getJSON().content.map(node => node.type));
    assert.equal(types.includes('codeBlock'), false, 'side-effect environments never become codeBlock');
    assert.ok(types.filter(type => type === 'raw').length >= 15);
    const rawText = await page.locator('.ProseMirror').textContent();
    assert.ok(rawText.includes('globalThis.__lineaeStep12JsExecuted'));
    assert.equal(await page.evaluate(() => globalThis.__lineaeStep12JsExecuted ?? null), null,
      'insDLJS body is never executed as JavaScript');

    const targetIndex = original.findIndex(raw => raw.includes('\\begin{VerbatimOut}'));
    assert.ok(targetIndex >= 0);
    const targetOriginal = original[targetIndex];
    const targetEdited = targetOriginal.replace('line one', 'line one EDITED');
    assert.notEqual(targetEdited, targetOriginal);
    const expectedEdited = [...original];
    expectedEdited[targetIndex] = targetEdited;

    const raw = page.locator('.ProseMirror pre[data-raw]').nth(targetIndex);
    await raw.dblclick();
    const input = raw.locator('.cm-content');
    await input.waitFor({state: 'visible'});
    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(targetEdited);
    await page.keyboard.press('ControlOrMeta+Enter');
    await waitRawAt(page, targetIndex, targetEdited);
    assert.deepEqual(await rawSources(page), expectedEdited,
      'editing one Raw target changes no other target bytes');
    assert.ok((await page.locator('.ProseMirror').textContent()).includes('Before.'));
    assert.ok((await page.locator('.ProseMirror').textContent()).includes('After.'));

    await page.keyboard.press('ControlOrMeta+z');
    await waitRawAt(page, targetIndex, targetOriginal);
    assert.deepEqual(await rawSources(page), original, 'undo restores all Raw bytes');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await waitRawAt(page, targetIndex, targetEdited);
    assert.deepEqual(await rawSources(page), expectedEdited, 'redo reapplies only the target Raw bytes');
    await page.keyboard.press('ControlOrMeta+z');
    await waitRawAt(page, targetIndex, targetOriginal);
    assert.deepEqual(await rawSources(page), original, 'second undo keeps all Raw bytes intact');

    await page.locator('.ProseMirror').evaluate(element => {
      const editor = element.editor;
      let at;
      editor.state.doc.forEach((node, pos) => {
        if (node.type.name === 'paragraph' && node.textContent === 'Before.') at = pos + 1;
      });
      if (at === undefined) throw new Error('editable paragraph missing');
      editor.view.dispatch(editor.state.tr.insertText(' edited', at + 6));
    });
    assert.deepEqual(await rawSources(page), original,
      'editing neighboring prose leaves every Raw target byte unchanged');
    await page.evaluate(() => document.querySelector('.ProseMirror').editor.chain().focus().undo().run());
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror')?.editor;
      return editor?.getJSON().content.some(node =>
        node.type === 'paragraph' && node.content?.some(child => child.text === 'Before.'));
    });
    assert.deepEqual(await rawSources(page), original);

    const sideEffects = await page.evaluate(() => ({...window.__lineaeStep12SideEffects}));
    assert.deepEqual(sideEffects, {
      fetch: 0, xhr: 0, beacon: 0, websocket: 0, worker: 0, sharedWorker: 0,
      eventSource: 0, caches: 0, indexedDB: 0, serviceWorker: 0, picker: 0,
      open: 0, objectUrl: 0,
    }, 'no spawn/worker/cache/network/picker/object-URL API is used by side-effect Raw handling');
    const externalRequests = requests.filter(requestUrl => {
      try { return new URL(requestUrl).origin !== localOrigin; } catch { return true; }
    });
    assert.deepEqual(externalRequests, [], 'no external network request');
    assert.deepEqual(requests.filter(requestUrl =>
      /\/(?:_minted|minted|pyg|api|exec|compile|write|external)\b|cache/i.test(requestUrl)), [],
      'side-effect import and Raw undo/redo request no highlighter/write/compile endpoint');
    assert.deepEqual(downloads, [], 'no file or PDF download is triggered');
    assert.deepEqual(roots.map(snapshot), beforeSnapshots,
      'browser test creates no workspace/fixture output files');
    const afterForbidden = roots.map(directory =>
      forbiddenNames.filter(name => existsSync(resolve(directory, name))));
    assert.deepEqual(afterForbidden.flat(), [], 'no side-effect output file is created');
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
      const context = await browser.newContext({
        viewport: {width: 1400, height: 1000}, locale: 'zh-CN', acceptDownloads: true,
      });
      await module.exports(context, `http://127.0.0.1:${server.address().port}`);
      console.log('PASS Step 12 browser: side-effect Raw capture, edit/undo/redo and zero side effects');
      await context.close();
    } finally {
      await browser.close();
      server.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
}
