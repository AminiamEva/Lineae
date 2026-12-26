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

const fixturePath = name => resolve(__dirname, 'fixtures', 'xelatex-3e', 'step15', name);
const forbiddenNames = [
  'timeline.txt', 'jobname_preamble_M.tex', 'jobname_myverb.tex', 'jobname.tmp',
  'plot.js', 'VerbEnv', 'example_mylisting', 'article.tmp', 'lineae-step15-should-not-exist.txt',
];

const rawSources = page => page.locator('.ProseMirror pre[data-raw]')
  .evaluateAll(elements => elements.map(element =>
    JSON.parse(element.getAttribute('data-raw-source'))));
const waitRawAt = (page, index, value) => page.waitForFunction(([at, expected]) => {
  const element = document.querySelectorAll('.ProseMirror pre[data-raw]')[at];
  if (!element) return false;
  try { return JSON.parse(element.getAttribute('data-raw-source')) === expected; }
  catch { return false; }
}, [index, value], {timeout: 30000});

async function editRawTarget(page, sources, marker, replacement) {
  const index = sources.findIndex(source => source.includes(marker));
  assert.ok(index >= 0, `raw target ${marker}`);
  const original = sources[index];
  const edited = original.replace(marker, replacement);
  assert.notEqual(edited, original, marker + ' edit changes source');
  const expected = [...sources];
  expected[index] = edited;
  const raw = page.locator('.ProseMirror pre[data-raw]').nth(index);
  await raw.dblclick();
  const input = raw.locator('.cm-content');
  await input.waitFor({state: 'visible'});
  await input.click();
  await page.keyboard.press('ControlOrMeta+a');
  // Chromium types CR and LF as separate line breaks. Enter one break per
  // line and compare the committed Raw bytes with the original file's EOL.
  await page.keyboard.insertText(edited.replaceAll('\r\n', '\n'));
  await page.keyboard.press('ControlOrMeta+Enter');
  await waitRawAt(page, index, edited);
  assert.deepEqual(await rawSources(page), expected, `${marker} edit changes only its target`);
  await page.keyboard.press('ControlOrMeta+z');
  await waitRawAt(page, index, original);
  assert.deepEqual(await rawSources(page), sources, `${marker} undo restores every Raw byte`);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await waitRawAt(page, index, edited);
  assert.deepEqual(await rawSources(page), expected, `${marker} redo reapplies only target`);
  await page.keyboard.press('ControlOrMeta+z');
  await waitRawAt(page, index, original);
  assert.deepEqual(await rawSources(page), sources, `${marker} second undo restores all`);
}

async function loadFile(page, name) {
  const source = await readFile(fixturePath(name), 'utf8');
  await page.locator('input#file').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(source),
  });
  return source;
}

async function editMinted(page, provider, marker) {
  const code = page.locator('.ProseMirror pre[data-tex-listing=' + provider + ']');
  await code.waitFor();
  const body = await code.textContent();
  assert.ok(body.includes(marker));
  await code.evaluate((pre, marker) => {
    const editor = pre.closest('.ProseMirror').editor;
    editor.state.doc.descendants((node, pos) => {
      if(node.type.name !== 'codeBlock' || !node.textContent.includes(marker))return;
      editor.commands.setTextSelection(pos + 1 + node.textContent.indexOf(marker) + marker.length);
    });
    editor.view.focus();
  },marker);
  await page.keyboard.insertText('!');
  const edited = body.replace(marker,marker+'!');
  assert.equal(await code.textContent(),edited);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await code.textContent(),body);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  assert.equal(await code.textContent(),edited);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await code.textContent(),body);
  return body;
}

async function verifyRawDocument(page, {name, expectedRaw, marker, targets, expectedTypes = []}) {
  const source = await loadFile(page, name);
  await page.waitForFunction(([count, marker]) =>
    document.querySelectorAll('.ProseMirror pre[data-raw]').length === count &&
    document.querySelector('.ProseMirror')?.textContent.includes(marker),
  [expectedRaw, marker], {timeout: 30000});
  const sources = await rawSources(page);
  assert.equal(sources.length, expectedRaw, name + ' raw atom count');
  for (const [markerText, replacement] of targets) {
    assert.ok(sources.some(raw => raw.includes(markerText)),
      `${name} has Raw target ${markerText}`);
    await editRawTarget(page, sources, markerText, replacement);
  }
  const types = await page.locator('.ProseMirror').evaluate(element =>
    element.editor.getJSON().content.map(node => node.type));
  assert.equal(types.includes('codeBlock'), expectedTypes.includes('codeBlock'), `${name} only provider-backed listings become codeBlock`);
  for (const type of expectedTypes) assert.ok(types.includes(type), `${name} ${type}`);
  for (const sourceText of sources) assert.ok(source.includes(sourceText.trim()),
    `${name} Raw source bytes match fixture`);
  return sources;
}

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
      open: 0, objectUrl: 0, alert: 0,
    };
    window.__lineaeStep15SideEffects = counts;
    const originalFetch = window.fetch?.bind(window);
    if (originalFetch) window.fetch = (...args) => { counts.fetch++; return originalFetch(...args); };
    const originalOpen = XMLHttpRequest?.prototype?.open;
    if (originalOpen) XMLHttpRequest.prototype.open = function(...args) {
      counts.xhr++; return originalOpen.apply(this, args);
    };
    const originalBeacon = navigator.sendBeacon?.bind(navigator);
    if (originalBeacon) navigator.sendBeacon = (...args) => { counts.beacon++; return originalBeacon(...args); };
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
          counts.picker++; return Promise.reject(new Error('picker disabled in test'));
        };
      }
    }
    const originalWindowOpen = window.open?.bind(window);
    if (originalWindowOpen) window.open = (...args) => { counts.open++; return originalWindowOpen(...args); };
    const originalCreateObjectURL = URL.createObjectURL?.bind(URL);
    if (originalCreateObjectURL) URL.createObjectURL = (...args) => {
      counts.objectUrl++; return originalCreateObjectURL(...args);
    };
    const originalAlert = window.alert?.bind(window);
    if (originalAlert) window.alert = (...args) => { counts.alert++; return originalAlert(...args); };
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
      resolve(__dirname, 'fixtures', 'xelatex-3e', 'step15'),
    ];
    const beforeSnapshots = roots.map(snapshot);
    const beforeForbidden = roots.map(directory =>
      forbiddenNames.filter(name => existsSync(resolve(directory, name))));
    assert.deepEqual(beforeForbidden.flat(), [], 'forbidden output files absent before import');
    const localOrigin = new URL(url).origin;
    requests.length = 0;
    await page.evaluate(() => {
      for (const key of Object.keys(window.__lineaeStep15SideEffects)) {
        window.__lineaeStep15SideEffects[key] = 0;
      }
    });

    await verifyRawDocument(page, {
      name: 'raw-matrix.tex', expectedRaw: 18, marker: 'Before.',
      targets: [
        ['ID:E364', 'ID:E364!'], ['ID:E536', 'ID:E536!'], ['ID:E134', 'ID:E134!'],
        ['ID:E381', 'ID:E381!'], ['ID:E682', 'ID:E682!'], ['ID:E711', 'ID:E711!'],
        ['ID:E725', 'ID:E725!'], ['ID:E733', 'ID:E733!'], ['ID:E748', 'ID:E748!'],
        ['ID:E754', 'ID:E754!'], ['ID:E658', 'ID:E658!'],
        ['ID:E773', 'ID:E773!'], ['ID:E793', 'ID:E793!'],
        ['ID:P415-Example', 'ID:P415-Example!'],
      ],
      expectedTypes: ['paragraph','codeBlock'],
    });
    const mintedBody = await editMinted(page,'minted','ID:P079');
    assert.ok((await page.locator('.ProseMirror').textContent()).includes('After.'));
    assert.ok((await page.locator('.ProseMirror').textContent()).includes('globalThis.__lineaeStep15JsExecuted'));
    assert.equal(await page.evaluate(() => globalThis.__lineaeStep15JsExecuted ?? null), null,
      'insDLJS body is never executed as JavaScript');
    await page.locator('.ProseMirror').evaluate(element => {
      const editor = element.editor;
      let at;
      editor.state.doc.forEach((node, pos) => {
        if (node.type.name === 'paragraph' && node.textContent === 'Before.') at = pos + 1;
      });
      if (at === undefined) throw new Error('editable paragraph missing');
      editor.view.dispatch(editor.state.tr.insertText(' edited', at + 6));
    });
    const afterProse = await rawSources(page);
    assert.equal(afterProse.length, 18);
    assert.equal(await page.locator('.ProseMirror pre[data-tex-listing=minted]').textContent(),mintedBody);
    await page.evaluate(() => document.querySelector('.ProseMirror').editor.chain().focus().undo().run());
    await page.waitForFunction(() => document.querySelector('.ProseMirror')?.editor.getJSON()
      .content.some(node => node.type === 'paragraph' &&
        node.content?.some(child => child.text === 'Before.')));

    await verifyRawDocument(page, {
      name: 'e163-lverbatim-unresolved.tex', expectedRaw: 1, marker: 'MARKE163',
      targets: [['E163 中文', 'E163! 中文']],
      expectedTypes: ['paragraph'],
    });
    const legacy = await loadFile(page, 'raw-minted2.tex');
    assert.ok(legacy.includes(await editMinted(page,'minted2','P939')));
    await verifyRawDocument(page, {
      name: 'p980-programsp.tex', expectedRaw: 1, marker: 'MARKP980',
      targets: [['P980 中文', 'P980! 中文']],
      expectedTypes: ['paragraph'],
    });

    const sideEffects = await page.evaluate(() => ({...window.__lineaeStep15SideEffects}));
    assert.deepEqual(sideEffects, {
      fetch: 0, xhr: 0, beacon: 0, websocket: 0, worker: 0, sharedWorker: 0,
      eventSource: 0, caches: 0, indexedDB: 0, serviceWorker: 0, picker: 0,
      open: 0, objectUrl: 0, alert: 0,
    }, 'Raw import/edit/undo uses no fetch/worker/cache/network/picker/object-URL/JS dialog API');
    const externalRequests = requests.filter(requestUrl => {
      try { return new URL(requestUrl).origin !== localOrigin; } catch { return true; }
    });
    assert.deepEqual(externalRequests, [], 'no external network request');
    assert.deepEqual(requests.filter(requestUrl =>
      /\/(?:_minted|minted|pyg|api|exec|compile|write|external)\b|cache/i.test(requestUrl)), [],
      'Raw handling requests no highlighter/write/compile endpoint');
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
      console.log('PASS Step 15 browser: Raw and minted source-faithful edit/undo/redo and zero side effects');
      await context.close();
    } finally {
      await browser.close();
      server.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
}
