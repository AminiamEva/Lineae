// Step 8 browser evidence: \tableofcontents, \listoffigures and \listoftables
// are front-end list blocks. The source keeps manual \addcontentsline entries;
// the rendered rows show the same short captions, explicit entries and page
// numbers as the model, and starred captions stay out of LOF/LOT.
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
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const source = [
  '\\documentclass{article}',
  '\\usepackage[margin=25mm]{geometry}',
  '\\begin{document}',
  '\\tableofcontents',
  '\\listoffigures',
  '\\listoftables',
  '\\section{Alpha}',
  'Body.',
  '\\subsection{Beta}',
  'Body.',
  '\\begin{figure}[htbp]',
  '\\centering',
  '\\includegraphics[width=2cm]{missing.png}',
  '\\caption[Short figure]{Long figure}',
  '\\end{figure}',
  '\\begin{figure}[htbp]',
  '\\centering',
  '\\includegraphics[width=2cm]{missing.png}',
  '\\caption*{Starred figure}',
  '\\end{figure}',
  '\\begin{table}[htbp]',
  '\\centering',
  '\\begin{tabular}{ll}',
  'A & B \\\\',
  'C & D',
  '\\end{tabular}',
  '\\caption[Short table]{Long table}',
  '\\end{table}',
  '\\begin{table}[htbp]',
  '\\centering',
  '\\begin{tabular}{ll}',
  'A & B \\\\',
  'C & D',
  '\\end{tabular}',
  '\\caption*{Starred table}',
  '\\end{table}',
  '\\addcontentsline{toc}{section}{\\numberline{9}Manual section}',
  '\\addcontentsline{lof}{figure}{\\numberline{1}Manual figure}',
  '\\addcontentsline{lot}{table}{\\numberline{1}Manual table}',
  '\\addtocontents{toc}{\\protect\\addvspace{6pt}}',
  '\\end{document}',
].join('\n\n');

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'lists.tex', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await page.waitForFunction(() => document.querySelectorAll('[data-toc-view]').length === 3, { timeout: 30000 });
    await page.waitForTimeout(1800);
    const result = await page.evaluate(() => [...document.querySelectorAll('[data-toc-view]')].map(block => ({
      list: block.dataset.tocList ?? 'toc',
      title: block.querySelector('.toc-title')?.textContent?.trim() ?? '',
      rows: [...block.querySelectorAll('.toc-entry')].map(row => ({
        number: row.querySelector('.toc-number')?.textContent?.trim() ?? '',
        text: row.querySelector('.toc-entry-text')?.textContent?.trim() ?? '',
        page: row.querySelector('.toc-page')?.textContent?.trim() ?? '',
        explicit: row.dataset.tocExplicit,
      })),
    })));
    assert.deepEqual(errors, []);
    assert.deepEqual(result.map(block => block.title), ['Contents', 'List of Figures', 'List of Tables']);
    assert.deepEqual(result.map(block => block.list), ['toc', 'lof', 'lot']);
    const [toc, lof, lot] = result;
    assert.deepEqual(toc.rows.map(row => row.number + ' ' + row.text), ['1 Alpha', '1.1 Beta', '9 Manual section']);
    assert.deepEqual(lof.rows.map(row => row.number + ' ' + row.text), ['1 Short figure', '1 Manual figure']);
    assert.deepEqual(lot.rows.map(row => row.number + ' ' + row.text), ['1 Short table', '1 Manual table']);
    assert.deepEqual(lof.rows.map(row => row.explicit), ['false', 'true']);
    assert.deepEqual(lot.rows.map(row => row.explicit), ['false', 'true']);
    for (const block of result) for (const row of block.rows) assert.match(row.page, /^\d+$/, `${block.list} row ${row.text} has a page number`);
    console.log('PASS TOC/LOF/LOT list blocks');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
