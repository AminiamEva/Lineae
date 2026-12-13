const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {resolve, extname, sep} = require('node:path');
const assert = require('node:assert/strict');
const {chooseEngine} = require('./workspace-ui-helpers.cjs');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', {'.js':'text/javascript','.mjs':'text/javascript',
      '.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const document = (preamble, body) =>
  `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`;
const table = (type, placement, caption, label) =>
  `\\begin{${type}}[${placement}]\n\\centering\n\\begin{tabular}{ll}\nA & B \\\\\nC & D\n` +
  `\\end{tabular}\n\\caption{${caption}}\\label{${label}}\n\\end{${type}}`;

async function load(page, name, source, ready) {
  await page.locator('input[type=file]').first().setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(source),
  });
  await page.waitForFunction(ready, null, {timeout: 30000});
  await chooseEngine(page, 'xelatex');
  await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'xelatex' ||
    document.querySelector('.ProseMirror')?.dataset.paragraphProfile === 'xelatex', null, {timeout: 30000});
  await page.waitForTimeout(1200);
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({headless: true});
  const page = await browser.newPage({viewport: {width: 1440, height: 1000}, locale: 'en-US'});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}`, {waitUntil: 'networkidle'});
    await page.waitForTimeout(600);
    await chooseEngine(page, 'xelatex');

    // P027/P862: H is a fixed float on the declared custom type; h keeps the
    // ordinary placement value. The custom environment is not a raw block.
    await load(page, 'custom-table.tex', document(
      '\\usepackage{float}\n\\newfloat{tablehere}{H}{lof}',
      table('tablehere', 'H', 'Fixed custom', 'tab:fixed') + '\n\n' +
      table('tablehere', 'h', 'Deferred custom', 'tab:deferred')),
    () => document.querySelectorAll('.ProseMirror table[data-float-environment="tablehere"]').length === 2 &&
      document.querySelectorAll('.table-caption-widget').length === 2);
    const customTables = await page.evaluate(() => ({
      raw: document.querySelectorAll('.ProseMirror pre[data-raw]').length,
      tables: [...document.querySelectorAll('.ProseMirror table[data-float-environment="tablehere"]')]
        .map(element => ({environment: element.dataset.floatEnvironment,
          type: element.dataset.floatType, placement: element.dataset.placement})),
      captions: [...document.querySelectorAll('.table-caption-label')]
        .map(label => ({value: label.dataset.captionValue,
          placement: label.closest('.table-caption-widget')?.dataset.placement})),
    }));
    assert.equal(customTables.raw, 0);
    assert.deepEqual(customTables.tables, [
      {environment: 'tablehere', type: 'tablehere', placement: 'H'},
      {environment: 'tablehere', type: 'tablehere', placement: 'h'},
    ]);
    assert.deepEqual(customTables.captions, [
      {value: '1', placement: 'H'},
      {value: '2', placement: 'h'},
    ]);

    // P547: two newfloat types own independent counters but intentionally share
    // the lof file; the list selects by extension, not by environment name.
    await load(page, 'shared-lof.tex', document(
      '\\usepackage{float}\n\\usepackage{newfloat}\n' +
      '\\DeclareFloatingEnvironment[fileext=lof,placement=H,name=Example]{example}\n' +
      '\\DeclareFloatingEnvironment[fileext=lof,placement=H,name=Problem]{problem}',
      '\\listoffigures\n\n' +
      table('example', 'H', 'EXONE', 'ex:a') + '\n\n' +
      table('problem', 'H', 'PROONE', 'pr:a') + '\n\n' +
      '\\begin{figure}[H]\n\\centering\n\\includegraphics[width=2cm]{unit.png}\n' +
      '\\caption{FIGONE}\\label{fig:a}\n\\end{figure}'),
    () => document.querySelectorAll('.toc-entry[data-toc-list="lof"]').length === 3);
    const lof = await page.evaluate(() => ({
      rows: [...document.querySelectorAll('.toc-entry[data-toc-list="lof"]')].map(row => ({
        command: row.dataset.tocCommand,
        number: row.querySelector('.toc-number')?.textContent?.trim(),
        text: row.querySelector('.toc-entry-text')?.textContent?.trim(),
      })),
      figures: [...document.querySelectorAll('.document-image .document-caption-label')]
        .map(label => label.dataset.captionValue ?? label.textContent.trim()),
    }));
    assert.deepEqual(lof.rows, [
      {command: 'example', number: '1', text: 'EXONE'},
      {command: 'problem', number: '1', text: 'PROONE'},
      {command: 'figure', number: '1', text: 'FIGONE'},
    ]);
    assert.deepEqual(lof.figures, ['1']);
    assert.deepEqual(errors, []);
    console.log('PASS Block 2E Step 6 custom float declarations, H/h and shared lists browser check');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
  server.close();
});
