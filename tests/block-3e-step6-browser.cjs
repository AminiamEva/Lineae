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
    const code = page.locator('.ProseMirror pre[data-tex-listing=minted]');
    await code.waitFor();
    const body = text => text.slice(text.indexOf('# 中文'), text.lastIndexOf('\n\\end{minted}'));
    const waitBody = expected => page.waitForFunction(text =>
      document.querySelector('.ProseMirror pre[data-tex-listing=minted]')?.textContent === text, expected);
    await waitBody(body(DOC));
    const node = await page.locator('.ProseMirror').evaluate(element =>
      element.editor.getJSON().content.find(node => node.type === 'codeBlock'));
    assert.equal(node.attrs.listingProfile.provider.package, 'minted');
    assert.equal(node.attrs.listingSource, DOC.slice(DOC.indexOf('\\begin{minted}'), DOC.indexOf('\nAfter 中文.') - 1));
    await code.locator('.code-token').first().waitFor();
    const numbers=code.locator('.minted-line-number');
    const measured=await numbers.evaluateAll(items=>items.map(item=>({
      label:item.dataset.number,x:item.getBoundingClientRect().right,
      y:item.getBoundingClientRect().top,start:item.closest('pre').getBoundingClientRect().left,
    })));
    assert.deepEqual(measured.map(item=>item.label),body(DOC).split('\n').map((_,i)=>String(i+1)));
    for(const [index,item] of measured.entries()){
      assert.ok(item.x<item.start,'numbers stay outside code');
      if(index)assert.ok(measured[index-1].y<item.y,'line number order');
    }
    await code.evaluate(pre => {
      const editor = pre.closest('.ProseMirror').editor;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'codeBlock') editor.commands.setTextSelection(pos + 1 + '# 中文'.length);
      });
      editor.view.focus();
    });
    await page.keyboard.insertText(' EDITED');
    await waitBody(body(EDITED));
    await page.keyboard.press('ControlOrMeta+z');
    await waitBody(body(DOC));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await waitBody(body(EDITED));
    await page.keyboard.press('ControlOrMeta+z');
    await waitBody(body(DOC));
    await code.evaluate(pre => {
      const editor = pre.closest('.ProseMirror').editor;
      editor.view.dispatch(editor.state.tr.insertText('\n\\end{minted}  \nunsafe'));
    });
    assert.equal(await code.textContent(), body(DOC), 'a pasted closing line cannot escape the code block');

    const sideEffects = await page.evaluate(() => ({...window.__lineaeStep6SideEffects}));
    assert.deepEqual(sideEffects, {
      fetch: 0, xhr: 0, beacon: 0, websocket: 0, worker: 0, eventSource: 0, caches: 0, picker: 0,
    }, 'no spawn/worker/cache/network API is used by minted editing');
    const externalRequests = requests.filter(requestUrl => {
      try { return new URL(requestUrl).origin !== localOrigin; } catch { return true; }
    });
    assert.deepEqual(externalRequests, [], 'no external network request');
    assert.deepEqual(requests.filter(requestUrl =>
      /\/(?:_minted|minted|pyg|api|exec|compile)\b|cache/i.test(requestUrl)), [],
      'minted import and code undo/redo request no highlighter/cache/compile endpoint');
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
      console.log('PASS Step 6 browser: minted in-place highlighting, capture, edit/undo/redo and zero side effects');
      await context.close();
    } finally {
      await browser.close();
      server.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
}
