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

const source = `\\documentclass{article}
\\usepackage[margin=2.5cm]{geometry}
\\usepackage{graphicx}
\\usepackage{float}
\\usepackage{floatpagestyle}
\\begin{document}
\\listoffigures
First paragraph before the deferred floats.
\\begin{figure}[p]
\\centering
\\emptyfloatpage
\\includegraphics[width=3cm]{unit.png}
\\caption{BIGONE}\\label{fig:big1}
\\end{figure}
Second paragraph between the floats.
\\begin{figure}[p]
\\centering
\\emptyfloatpage
\\includegraphics[width=3cm]{unit.png}
\\caption{BIGTWO}\\label{fig:big2}
\\end{figure}
\\clearpage
After clear: \\ref{fig:big1} on page \\pageref{fig:big1}.
\\end{document}
`;

async function load(page, name, body) {
  await page.locator('input[type=file]').first().setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(body),
  });
  await page.waitForFunction(() => document.querySelector('.ProseMirror')?.childElementCount > 0,
    null, {timeout: 30000});
  await chooseEngine(page, 'xelatex');
  await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'xelatex' ||
    document.querySelector('.ProseMirror')?.dataset.paragraphProfile === 'xelatex', null, {timeout: 30000});
  await page.waitForTimeout(1600);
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
    await load(page, 'float-pages.tex', source);

    const result = await page.evaluate(() => {
      const documentPage = document.querySelector('.document-page');
      const sheets = [...document.querySelectorAll('.document-sheet')];
      const rect = documentPage.getBoundingClientRect();
      const zoom = rect.width / documentPage.offsetWidth;
      const gap = Number.parseFloat(getComputedStyle(documentPage).getPropertyValue('--page-gap')) || 0;
      const pitch = sheets.length > 1
        ? (sheets[1].getBoundingClientRect().top - sheets[0].getBoundingClientRect().top) / zoom
        : sheets[0].getBoundingClientRect().height / zoom + gap;
      const figures = [...document.querySelectorAll('.document-image[data-float-environment]')].map(element => ({
        text: element.textContent.replace(/\s+/g, ' ').trim(),
        page: Math.floor(((element.getBoundingClientRect().top - rect.top) / zoom + .01) / pitch),
      }));
      return {
        count: sheets.length,
        pageCount: Number(documentPage.dataset.pageCount),
        convergence: documentPage.dataset.floatConvergence,
        sheets: sheets.map((sheet, index) => ({
          index,
          floatPage: sheet.dataset.floatPage === 'true',
          numbers: sheet.querySelectorAll('.document-page-number').length,
          footers: sheet.querySelectorAll('.document-page-footer').length,
          headers: sheet.querySelectorAll('.document-page-header').length,
        })),
        figures,
        lof: [...document.querySelectorAll('.toc-entry[data-toc-list="lof"]')].map(row => ({
          text: row.querySelector('.toc-entry-text')?.textContent?.trim() ?? '',
          page: row.querySelector('.toc-page')?.textContent?.trim() ?? '',
        })),
      };
    });

    assert.ok(result.count >= 3, `expected a list page, text page and float page, got ${result.count}`);
    assert.equal(result.pageCount, result.count);
    const floatPages = result.sheets.filter(sheet => sheet.floatPage);
    assert.ok(floatPages.length >= 1, 'expected at least one float page');
    for (const sheet of floatPages) {
      assert.equal(sheet.numbers, 0, `float page ${sheet.index} uses \\floatpagestyle{empty}`);
      assert.equal(sheet.footers, 0);
    }
    assert.ok(result.sheets.some(sheet => !sheet.floatPage && sheet.numbers > 0),
      'ordinary text pages keep their page number');
    assert.equal(result.lof.length, 2);
    assert.equal(result.convergence, 'stable');
    for (const entry of result.lof) {
      const figure = result.figures.find(item => item.text.includes(entry.text));
      assert.ok(figure, `figure ${entry.text} is rendered`);
      assert.equal(Number(entry.page), figure.page + 1,
        `list entry ${entry.text} converges to the float page`);
    }
    assert.deepEqual(errors, []);
    console.log('PASS Block 2E Step 7 float pages, floatpagestyle and list convergence browser check');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
  server.close();
});
