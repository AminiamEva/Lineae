const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { createXeReferenceServer, openXeReference } = require('./xe-reference-page.cjs');

const server = createXeReferenceServer();
(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch();
  let releaseLetters, releaseSymbols;
  const letters = new Promise(resolve => { releaseLetters = resolve; });
  const symbols = new Promise(resolve => { releaseSymbols = resolve; });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1100 } });
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);
    await page.route(/lineae-.*\.otf/, async route => {
      const response = await route.fetch();
      await (route.request().url().includes('symbol') ? symbols : letters);
      await route.fulfill({ response });
    });
    const source = ['\\documentclass{article}', '\\begin{document}',
      "A $a_{1}>x^{2n}+y^{2n}>x'$ and ".repeat(7) + 'a short sentence.', '\\end{document}'].join('\n');
    await page.locator('#file').setInputFiles({ name: 'math.tex', mimeType: 'text/plain', buffer: Buffer.from(source) });
    await page.waitForFunction(() => document.querySelector('.ProseMirror > p:has(.math-inline)') &&
      [...document.fonts].some(face => face.status === 'loading' && face.family.includes('Lineae Math Italic')));
    await page.evaluate(() => {
      window.overflowSamples = [];
      const sample = () => {
        const p = document.querySelector('.ProseMirror > p');
        if (p?.querySelector('.math-inline')) window.overflowSamples.push(p.scrollWidth - p.clientWidth);
        window.frameId = requestAnimationFrame(sample);
      };
      sample();
    });
    await page.waitForFunction(() => window.overflowSamples.length >= 5);
    releaseLetters();
    await page.waitForFunction(() => [...document.fonts].some(face =>
      face.status === 'loading' && face.family.includes('Lineae Symbol')));
    releaseSymbols();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.querySelector('.ProseMirror > p .tex-paragraph-break'));
    const overflow = await page.evaluate(() => {
      cancelAnimationFrame(window.frameId);
      return window.overflowSamples;
    });
    assert.ok(overflow.every(value => value <= 1), 'Overflow per frame during font swap ' + overflow);
  } finally {
    releaseLetters();
    releaseSymbols();
    await browser.close();
  }
  console.log('PASS editable formula paragraph fits through font swaps');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
