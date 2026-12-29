const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');
const { createXeReferenceServer, openXeReference } = require('./xe-reference-page.cjs');

const words = 'AAAA BBBB CCCC DDDD EEEE FFFF GGGG HHHH IIII JJJJ KKKK LLLL MMMM NNNN OOOO PPPP QQQQ RRRR SSSS TTTT.';
const server = createXeReferenceServer();
async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
  await openXeReference(page, 'http://127.0.0.1:' + server.address().port);
  // The short rule ends well above the first full line in XeLaTeX.
  for (const [side, count] of [['l', 4], ['l', 6], ['r', 6]]) {
    const tex = ['\\documentclass{article}', '\\usepackage{amsmath,wrapfig}', '\\begin{document}',
      '\\begin{wrapfigure}[' + count + ']{' + side + '}{120pt}', '\\rule{120pt}{12pt}',
      '\\end{wrapfigure}', 'Before \\[x=1\\]', words + ' ' + words, '\\end{document}'].join('\n');
    await page.evaluate(({ side, count }) => {
      window.samples = [];
      window.measureWrap = () => {
        const p = document.querySelector('.math-display + p[data-tex-paragraph]');
        const figure = p?.parentElement.querySelector('figure');
        if (figure?.dataset.wrapResolvedSide !== (side === 'l' ? 'left' : 'right') ||
            Number(figure.dataset.wrapLines) !== count) return;
        const range = document.createRange();
        const lines = new Map();
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          if (!walker.currentNode.data.trim()) continue;
          range.selectNodeContents(walker.currentNode);
          for (const rect of range.getClientRects()) {
            const y = Math.round(rect.top);
            if (!lines.has(y)) lines.set(y, rect.left);
          }
        }
        const x = [...lines.values()][count - 4];
        window.samples.push({ x: x - p.getBoundingClientRect().left, overflow: p.scrollWidth - p.clientWidth });
      };
      window.addEventListener('lineae-layout', window.measureWrap);
    }, { side, count });
    await page.locator('#file').setInputFiles({ name: 'wrap.tex', mimeType: 'text/plain', buffer: Buffer.from(tex) });
    await page.waitForFunction(() => window.samples.length > 0);
    for (const zoom of [100, 90, 150, 100]) {
      await page.locator('#document-zoom').evaluate(async (el, zoom) => {
        el.value = zoom;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
        window.measureWrap();
      }, zoom);
    }
    const samples = await page.evaluate(() => {
      window.removeEventListener('lineae-layout', window.measureWrap);
      return window.samples;
    });
    assert.ok(samples.every(({ x, overflow }) => Math.abs(x) < 1 && overflow <= 1),
      JSON.stringify({ side, count, samples }));
  }
}
(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try { await check(browser); } finally { await browser.close(); }
  }
  console.log('PASS interrupted wrapfigure margins on every layout and zoom');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
