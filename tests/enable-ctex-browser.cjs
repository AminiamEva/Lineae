// CTeX document setting, including defaults and source edits.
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
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const ENGLISH = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\nEnglish only.\n\\end{document}\n';
const CHINESE = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n中文正文。\n\\end{document}\n';

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(900);

    assert.equal(await page.locator('.document-status #enable-ctex').count(), 0);
    const openSettings = () => page.locator('#settings-open').click();
    const closeSettings = () => page.locator('#settings-close').click();
    const ctex = page.locator('#settings-panel [data-settings-group=typesetting] #enable-ctex');
    await openSettings();
    assert.equal(await ctex.isChecked(), true, 'new documents start with CTeX enabled');
    assert.equal(await ctex.isDisabled(), false);
    await closeSettings();

    await page.locator('[data-source-mode=source]').click();
    const code = page.locator('.cm-content');
    await code.waitFor();
    const sourceText = () => page.evaluate(() => [...document.querySelectorAll('.cm-line')].map(line => line.textContent).join('\n'));
    const replaceSource = async text => {
      await code.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.insertText(text);
    };
    assert.match(await sourceText(), /\\usepackage\[UTF8\]\{ctex\}/);
    await replaceSource(ENGLISH);
    await openSettings();
    assert.equal(await ctex.isChecked(), false, 'the checkbox reflects an imported or edited preamble');
    await ctex.check();
    await closeSettings();
    assert.equal(((await sourceText()).match(/\\usepackage\[UTF8\]\{ctex\}/g) || []).length, 1);

    await openSettings();
    await ctex.uncheck();
    await closeSettings();
    assert.equal(await sourceText(), ENGLISH);

    await replaceSource(CHINESE);
    await openSettings();
    assert.equal(await ctex.isChecked(), false);
    await ctex.check();
    assert.equal(await ctex.isDisabled(), true, 'CTeX stays enabled while the source contains Chinese text');
    await closeSettings();
    assert.match(await sourceText(), /\\usepackage\[UTF8\]\{ctex\}/);

    await code.focus();
    await page.keyboard.press('ControlOrMeta+Z');
    await openSettings();
    assert.equal(await ctex.isChecked(), false, 'undo updates the checkbox');
    await closeSettings();
    await code.focus();
    await page.keyboard.press('ControlOrMeta+Y');
    await openSettings();
    assert.equal(await ctex.isChecked(), true, 'redo updates the checkbox');
    await closeSettings();

    assert.deepEqual(errors, []);
    console.log('PASS CTeX settings control');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
