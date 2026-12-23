const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createXeReferenceServer, openXeReference } = require('./xe-reference-page.cjs');

const TEX_PX = 0.75;

async function loadSource(page, name, source, pages = 1) {
  await page.locator('input#file').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(source),
  });
  await page.waitForFunction(count => {
    const paper = document.querySelector('.document-page');
    return paper && !paper.hasAttribute('data-pagination-measuring') &&
      Number(paper.dataset.pageCount) >= count && document.fonts.status === 'loaded';
  }, pages, { timeout: 30000 });
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let count = 0, last = '', stable = 0; count < 12;) {
      await new Promise(requestAnimationFrame);
      const paper = document.querySelector('.document-page');
      const key = paper?.dataset.pageCount + ':' + paper?.textContent?.slice(0, 80);
      stable = key === last ? stable + 1 : 0;
      last = key;
      count = stable >= 3 ? 12 : count + 1;
    }
  });
}

async function textBaseline(page, needle, sheetIndex = 0) {
  return page.evaluate(({ needle, sheetIndex, texPx }) => {
    const sheet = document.querySelectorAll('.document-sheet')[sheetIndex];
    const origin = sheet.getBoundingClientRect();
    const walker = document.createTreeWalker(document.querySelector('.ProseMirror'), NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const index = node.data.indexOf(needle);
      if (index < 0) continue;
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + needle.length);
      const rect = range.getBoundingClientRect();
      const style = getComputedStyle(node.parentElement);
      const canvas = document.createElement('canvas').getContext('2d');
      canvas.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
      const metrics = canvas.measureText('Mg');
      const ascent = metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent ?? 0;
      return (rect.top - origin.top + ascent) * texPx;
    }
    return null;
  }, { needle, sheetIndex, texPx: TEX_PX });
}

async function pageNumberTop(page, sheetIndex = 0) {
  return page.evaluate(index => {
    const sheet = document.querySelectorAll('.document-sheet')[index];
    const number = sheet?.querySelector('.document-page-number');
    if (!number) return null;
    const sheetRect = sheet.getBoundingClientRect();
    const rect = number.getBoundingClientRect();
    return { top: rect.top - sheetRect.top, left: rect.left - sheetRect.left, width: sheetRect.width };
  }, sheetIndex);
}

(async () => {
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 2500 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);

    const plainTop = async () => {
      await loadSource(page, 'plain.tex', '\\documentclass{article}\n\\begin{document}\nPlain text.\n\\end{document}\n');
      return pageNumberTop(page);
    };
    const baseline = await plainTop();
    assert.ok(baseline, 'plain page number exists');
    await loadSource(page, 'math.tex', '\\documentclass{article}\n\\begin{document}\n$x^2$ inline math.\n\\end{document}\n');
    const withMath = await pageNumberTop(page);
    assert.ok(withMath, 'math page number exists');
    assert.ok(Math.abs(withMath.top - baseline.top) <= 1,
      `page number follows the text baseline, not MathLive's placeholder: ${withMath.top} vs ${baseline.top}`);

    await loadSource(page, 'book.tex',
      '\\documentclass{book}\n\\begin{document}\n\\chapter{One}\nBody.\n\\newpage\nText on page two.\n\\end{document}\n', 2);
    const bookNumber = await pageNumberTop(page, 1);
    assert.ok(bookNumber, 'book running head page number exists');
    assert.ok(bookNumber.left < bookNumber.width / 2, 'book even page number sits in the left margin');
    assert.ok(bookNumber.top > 120 && bookNumber.top < 140,
      `book heading page number uses the class head baseline, got ${bookNumber.top}`);

    await loadSource(page, 'align.tex',
      '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n\\begin{align}\nE=mc^2 \\\\\nF=ma\n\\end{align}\nref\n\\end{document}\n');
    const refBaseline = await textBaseline(page, 'ref');
    assert.ok(refBaseline !== null, 'reference text exists');
    assert.ok(Math.abs(refBaseline - 193.54) <= 2,
      `first align keeps the amsmath display skip, got ${refBaseline}`);

    const floatBody = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Duis malesuada efficitur volutpat.';
    await loadSource(page, 'float-flow.tex',
      '\\documentclass[a4paper]{scrartcl}\n\\begin{document}\n' + floatBody + '\n\\end{document}\n');
    const flowTop = await textBaseline(page, 'Lorem');
    await loadSource(page, 'float-table.tex',
      '\\documentclass[a4paper]{scrartcl}\n\\begin{document}\n' + floatBody +
      '\n\n\\begin{table}[ht]\\centering\\begin{tabular}{ll}A&B\\\\C&D\\end{tabular}\\end{table}\n\\end{document}\n');
    const floatTop = await textBaseline(page, 'Lorem');
    assert.ok(Math.abs(floatTop - flowTop) <= .5,
      `a deferred table float keeps the first line at \\topskip, got ${floatTop} vs ${flowTop}`);

    await loadSource(page, 'headings.tex',
      '\\documentclass{article}\n\\begin{document}\n\\section{Alpha}\n\\subsection{Beta}\nText.\n\\end{document}\n');
    const section = await textBaseline(page, 'Alpha');
    const subsection = await textBaseline(page, 'Beta');
    assert.ok(Math.abs((subsection - section) - 23.87) <= 1.2,
      `adjacent heading before-skip is suppressed, got ${subsection - section}`);

    assert.deepEqual(errors, []);
    console.log('PASS XeLaTeX page number, book heading, align and adjacent-heading parity');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
