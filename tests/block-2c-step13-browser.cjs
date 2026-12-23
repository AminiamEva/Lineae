const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {chromium} = require('playwright');
const {openXeReference, createXeReferenceServer} = require('./xe-reference-page.cjs');

const fixture = name => readFileSync(resolve(__dirname, 'fixtures/xelatex-2c', name), 'utf8');

(async () => {
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport: {width: 1450, height: 1100}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);

    await page.locator('input[type=file]').first().setInputFiles({
      name: 'lineno.tex', mimeType: 'text/plain', buffer: Buffer.from(fixture('lineno-pages-en.tex')),
    });
    await page.waitForFunction(() => document.querySelectorAll('.page-line-numbers').length >= 2 &&
      document.querySelectorAll('.page-line-number').length > 8 &&
      document.fonts.status === 'loaded', null, {timeout: 30_000});

    const layers = await page.locator('.page-line-numbers').evaluateAll(nodes =>
      nodes.map(node => node.firstElementChild?.textContent ?? ''));
    assert.ok(layers.length >= 2, 'both pages publish a line-number layer');
    assert.deepEqual(layers.slice(0, 2), ['1', '1'], 'pagewise numbering restarts on every page');

    const alignment = await page.evaluate(() => {
      const editable = document.querySelector('.ProseMirror');
      const sheets = [...document.querySelectorAll('.document-sheet')];
      const numbers = [...document.querySelectorAll('.page-line-number')];
      const paragraph = editable.querySelector('p');
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      const text = walker.nextNode();
      if (!text) return null;
      const probe = document.createElement('span');
      probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;';
      text.parentNode.insertBefore(probe, text);
      const baseline = probe.getBoundingClientRect().bottom;
      probe.remove();
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 1);
      const glyph = range.getBoundingClientRect();
      const sheetElement = sheets.find(item => glyph.top >= item.getBoundingClientRect().top - 1 &&
        glyph.top < item.getBoundingClientRect().bottom);
      const sheet = sheetElement.getBoundingClientRect();
      const numberElement = numbers.find(item => {
        const itemRange = document.createRange();
        itemRange.selectNodeContents(item);
        const box = itemRange.getBoundingClientRect();
        return Math.abs(box.bottom - baseline) < 2 && box.left < glyph.left;
      });
      if (!numberElement) return null;
      const numberRange = document.createRange();
      numberRange.selectNodeContents(numberElement);
      const number = numberRange.getBoundingClientRect();
      const content = editable.getBoundingClientRect();
      return {numberRight: number.right - sheet.left, numberBottom: number.bottom,
        glyphBottom: baseline, textLeft: content.left - sheet.left};
    });
    assert.ok(alignment, 'the first body line has a painted number on the same baseline');
    const sep = 10 * 96 / 72.27;
    assert.ok(Math.abs(alignment.numberRight - (alignment.textLeft - sep)) < 1.2,
      'the left number ends one linenumbersep before the text block');
    assert.ok(Math.abs(alignment.numberBottom - alignment.glyphBottom) < 1.5,
      'the painted number baseline equals the body baseline');

    const beforeCount = await page.locator('.page-line-number').count();
    await page.evaluate(() => {
      const paragraph = document.querySelector('.ProseMirror p');
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      range.collapse(false);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await page.keyboard.type(' Alpha beta gamma delta epsilon zeta eta theta iota ' +
      'kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega.');
    await page.waitForFunction(count => document.querySelectorAll('.page-line-number').length > count,
      beforeCount, {timeout: 20_000});
    const restarted = await page.locator('.page-line-numbers').evaluateAll(nodes =>
      nodes.map(node => node.firstElementChild?.textContent ?? ''));
    assert.deepEqual(restarted.slice(0, 2), ['1', '1'],
      'pagewise numbering restarts after a local text edit');

    await page.locator('input[type=file]').first().setInputFiles({
      name: 'mixed.tex', mimeType: 'text/plain', buffer: Buffer.from(fixture('lineno-mixed.tex')),
    });
    await page.waitForFunction(() => {
      if (!document.querySelector('.ProseMirror')?.textContent.includes('混排正文') ||
          document.fonts.status !== 'loaded') return false;
      const range = document.createRange();
      const columns = new Set([...document.querySelectorAll('.page-line-number')].map(node => {
        range.selectNodeContents(node);
        return Math.round(range.getBoundingClientRect().right / 10);
      }));
      return columns.size >= 2;
    }, null, {timeout: 30_000});
    // Collect and measure the same published layer. A second pagination pass
    // can detach the locator's handles before evaluateAll reads their bounds.
    const columns = await page.evaluate(() => {
      const nodes = [...document.querySelectorAll('.page-line-number')];
      const range = document.createRange();
      return [...new Set(nodes.map(node => {
        range.selectNodeContents(node);
        return Math.round(range.getBoundingClientRect().right / 10);
      }))];
    });
    assert.ok(columns.length >= 2, 'multicol line numbers use each column left edge');

    await page.locator('input[type=file]').first().setInputFiles({
      name: 'margin.tex', mimeType: 'text/plain', buffer: Buffer.from(fixture('marginnote-twoside.tex')),
    });
    await page.waitForFunction(() => document.querySelectorAll('.page-margin-notes').length >= 2 &&
      document.querySelectorAll('.ProseMirror .marginnote-node').length >= 2 &&
      document.fonts.status === 'loaded', null, {timeout: 30_000});
    const margin = await page.evaluate(() => {
      const editable = document.querySelector('.ProseMirror').getBoundingClientRect();
      const sheets = [...document.querySelectorAll('.document-sheet')].map(sheet => sheet.getBoundingClientRect());
      return [...document.querySelectorAll('.page-margin-note')].map(note => {
        const box = note.getBoundingClientRect();
        const sheetIndex = sheets.findIndex(sheet => box.top >= sheet.top - 1 && box.top < sheet.bottom);
        return {page: sheetIndex, left: box.left - (sheets[sheetIndex]?.left ?? 0),
          right: box.right - (sheets[sheetIndex]?.left ?? 0), text: note.textContent};
      });
    });
    const odd = margin.filter(note => note.page === 0 && !note.text.includes('Reversed'));
    const even = margin.filter(note => note.page === 1);
    const reversed = margin.find(note => note.page === 0 && note.text.includes('Reversed'));
    assert.ok(odd.some(note => note.text.includes('Odd note.')), 'odd page note text is painted');
    assert.ok(even.some(note => note.text.includes('Even')), 'even page note text is painted');
    assert.ok(reversed, 'reversemarginpar moves the odd-page note to the left margin');
    const editableBox = await page.locator('.ProseMirror').evaluate(node => {
      const rect = node.getBoundingClientRect();
      return {left: rect.left, right: rect.right};
    });
    const sheetBoxes = await page.locator('.document-sheet').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().left));
    for (const note of odd) assert.ok(note.left >= editableBox.right - sheetBoxes[note.page] - 2,
      'odd page notes sit in the right margin');
    for (const note of even) assert.ok(note.right <= editableBox.left - sheetBoxes[note.page] + 2,
      'even page notes sit in the left margin');
    assert.deepEqual(errors, [], 'line number and margin note layout runs without page errors');
    console.log('step13 browser check passed:', JSON.stringify({
      layers: layers.length, noteCount: margin.length,
    }));
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
