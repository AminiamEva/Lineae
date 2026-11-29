// Pagination plans are computed from a measurement snapshot. Content that
// settles after the plan (a decoded image, a TikZ drawing, MathLive mounting,
// a re-measured caption) changes a block's height without touching the
// document. The plan must follow that height so a break made against the
// transient size does not survive once the block returns to its real size.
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

const filler = Array.from({ length: 12 }, (_, index) =>
  `Filler ${index + 1}: the typesetter places every line box at its natural height before the page builder runs.`).join('\n\n');
const documentText = `\\documentclass[a4paper]{article}\\usepackage[margin=2.2cm]{geometry}\\usepackage{indentfirst}\\usepackage{graphicx}\\usepackage{float}
\\begin{document}
\\section{Before the break}

${filler}

\\begin{figure}[H]
\\centering
\\includegraphics[width=0.6\\textwidth]{late-settle.png}
\\caption{A resource that decodes after the first plan}
\\end{figure}

\\subsection{Kept with its paragraph}

The heading above must stay with this paragraph.
\\end{document}
`;

const pageOf = `const pageOf = element => {
  const sheet = document.querySelector('.document-sheet').getBoundingClientRect();
  const pageGap = parseFloat(getComputedStyle(document.querySelector('.document-page')).getPropertyValue('--page-gap')) || 0;
  return Math.floor((element.getBoundingClientRect().top - sheet.top + 1) / (sheet.height + pageGap));
};`;
const measure = new Function(`${pageOf}
  const paper = document.querySelector('.document-page');
  const heading = [...document.querySelectorAll('h2')].find(element => element.textContent.includes('Kept with'));
  return {
    pageCount: Number(paper.dataset.pageCount),
    headingPage: heading ? pageOf(heading) : null,
    blocks: [...document.querySelector('.ProseMirror').children]
      .filter(element => element.getClientRects().length && element.tagName !== 'SPAN')
      .map(element => {
        const rect = element.getBoundingClientRect();
        return [element.tagName, pageOf(element), Math.round(rect.top), Math.round(rect.height)];
      }),
  };`);
const grow = new Function(`${pageOf}
  const paper = document.querySelector('.document-page');
  const heading = [...document.querySelectorAll('h2')].find(element => element.textContent.includes('Kept with'));
  const frame = document.querySelector('.document-image .document-image-frame');
  const sheet = document.querySelector('.document-sheet').getBoundingClientRect();
  const bodyBottom = sheet.top + sheet.height - parseFloat(getComputedStyle(paper).paddingBottom);
  const room = bodyBottom - heading.getBoundingClientRect().bottom;
  frame.style.minHeight = Math.ceil(frame.getBoundingClientRect().height + Math.max(120, room + 40)) + 'px';
  return frame.style.minHeight;`);
const settle = new Function(`
  document.querySelector('.document-image .document-image-frame').style.minHeight = '';
  return true;`);

const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1200 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    await page.locator('input[type=file]').first().setInputFiles({ name: 'settle-convergence.tex', mimeType: 'text/plain', buffer: Buffer.from(documentText) });
    await page.waitForFunction(() => document.querySelector('.document-image') && document.querySelector('.ProseMirror h2') &&
      !document.querySelector('.document-page')?.dataset.paginationMeasuring, null, { timeout: 60000 });
    await page.waitForTimeout(1500);

    const baseline = await page.evaluate(measure);
    assert.ok(baseline.headingPage !== null, 'fixture heading was not rendered');

    // Grow the figure box the way a late-settling resource does. Pagination
    // must follow: the heading no longer fits on its page.
    await page.evaluate(grow);
    let grown = baseline;
    for (let attempt = 0; attempt < 25; attempt++) {
      await page.waitForTimeout(200);
      grown = await page.evaluate(measure);
      if (grown.headingPage > baseline.headingPage) break;
    }
    assert.ok(grown.headingPage > baseline.headingPage,
      `a taller block did not reflow the heading: page ${grown.headingPage} of ${grown.pageCount}, baseline ${baseline.headingPage}`);

    // Clear the transient height. The plan must converge back to exactly the
    // geometry it had before the block grew.
    await page.evaluate(settle);
    let restored = grown;
    for (let attempt = 0; attempt < 30; attempt++) {
      await page.waitForTimeout(200);
      restored = await page.evaluate(measure);
      if (same(restored, baseline)) break;
    }
    assert.ok(same(restored, baseline),
      `plan did not return to its settled geometry\nbaseline ${JSON.stringify(baseline)}\nrestored ${JSON.stringify(restored)}`);
    await page.waitForTimeout(800);
    assert.ok(same(await page.evaluate(measure), baseline), 'pagination keeps rewriting after the block settled');
    assert.deepEqual(errors, []);
    console.log(`PASS pagination converges after a late height change (heading page ${baseline.headingPage} -> ${grown.headingPage} -> ${restored.headingPage})`);
  } finally { await browser.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
