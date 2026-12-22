const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {resolve, extname, sep} = require('node:path');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html');
  const path = resolve(root, '.' + pathname);
  if (!path.startsWith(root + sep)) return res.writeHead(403).end();
  try {
    res.setHeader('Content-Type', {'.js': 'text/javascript', '.mjs': 'text/javascript',
      '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml'}[extname(path)] ?? 'application/octet-stream');
    res.end(await readFile(path));
  } catch {
    res.writeHead(404).end();
  }
});

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({headless: true});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 900}, locale: 'en-US'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, {waitUntil: 'networkidle'});
    await page.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')?.editor));
    await page.evaluate(() => {
      window.savedLatex = null;
      window.showSaveFilePicker = async () => ({
        name: 'colors.tex',
        createWritable: async () => ({
          write: async value => { window.savedLatex = value; },
          close: async () => {},
        }),
      });
    });
    const source = '% !TEX program = xelatex\n\\documentclass{article}\n\\usepackage{xcolor}\n' +
      '\\definecolor{myred}{HTML}{123456}\n\\begin{document}\n' +
      'Named $\\textcolor{red}{x}$ and custom $\\textcolor{myred}{y}$ and html ' +
      '$\\textcolor[HTML]{00FF00}{z}$.\n\\end{document}\n';
    await page.locator('#file').setInputFiles({name: 'colors.tex', mimeType: 'text/plain', buffer: Buffer.from(source)});
    await page.waitForFunction(() => document.querySelectorAll('math-field').length === 3);
    await page.waitForTimeout(500);
    const fields = page.locator('math-field');
    assert.deepEqual(await fields.evaluateAll(list => list.map(field => field.value)),
      ['\\textcolor{red}{x}', '\\textcolor{myred}{y}', '\\textcolor{#00FF00}{z}']);
    const colors = await fields.evaluateAll(list => list.map(field => {
      const glyph = [...field.shadowRoot.querySelectorAll('span')]
        .find(node => ['x', 'y', 'z'].includes(node.textContent) && !node.children.length);
      return glyph ? getComputedStyle(glyph).color : null;
    }));
    assert.deepEqual(colors, ['rgb(255, 0, 0)', 'rgb(18, 52, 86)', 'rgb(0, 255, 0)']);

    await page.locator('main .ProseMirror').click();
    await page.keyboard.press('ControlOrMeta+s');
    await page.waitForFunction(() => window.savedLatex !== null);
    const saved = await page.evaluate(() => window.savedLatex);
    assert.ok(saved.includes('$\\textcolor{red}{x}$'), saved);
    assert.ok(saved.includes('$\\textcolor{myred}{y}$'), saved);
    assert.ok(saved.includes('$\\textcolor[HTML]{00FF00}{z}$'), saved);
    assert.equal((saved.match(/\\usepackage\{xcolor\}/g) || []).length, 1, saved);
    assert.deepEqual(errors, []);
    console.log('PASS named math colors');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
