// Footnote area browser check: the inline mark, the page footnote layer and the
// per-page reset are published by the same layout pass on the real editor.
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {openXeReference, createXeReferenceServer} = require('./xe-reference-page.cjs');

const source = [
  '\\documentclass[11pt]{article}',
  '\\usepackage[perpage,symbol*,multiple]{footmisc}',
  '\\begin{document}',
  'First note\\footnote{First area note.}\\footnote{Second area note.}',
  'then text followed by another\\footnote{Third area note.}',
  '\\newpage',
  'Second page note\\footnote{Fourth area note.}',
  '\\end{document}',
  '',
].join('\n');

(async () => {
  const server = createXeReferenceServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);
    await page.locator('input[type=file]').setInputFiles({
      name: 'footnote.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror .footnote-node').length === 4);
    // The page layout publishes symbols and the multiple separator.
    await page.waitForFunction(() => {
      const marks = [...document.querySelectorAll('.ProseMirror .footnote-node')]
        .map(node => node.textContent);
      return marks.length === 4 && marks[0] === '*' && marks[1] === ',†'
        && marks[3] === '*';
    }, null, {timeout: 30_000});
    const marks = await page.locator('.ProseMirror .footnote-node').allTextContents();
    assert.deepEqual(marks, ['*', ',†', '‡', '*'], 'perpage + symbol* + multiple marks');

    await page.waitForFunction(() => document.querySelectorAll('.page-footnotes').length >= 1,
      null, {timeout: 30_000});
    const notes = await page.locator('.page-footnotes').allInnerTexts();
    assert.match(notes.join('\n'), /First area note\./);
    assert.match(notes.join('\n'), /Fourth area note\./);
    const pages = await page.locator('.page-footnotes').evaluateAll(layers =>
      layers.map(layer => Number(getComputedStyle(layer).top.replace('px', ''))));
    assert.ok(pages.length >= 2, 'both pages carry a footnote layer');
    assert.ok(pages[1] > pages[0], 'the second layer is on the following page');
    assert.deepEqual(errors, [], 'the footnote layout runs without page errors');
    console.log('footnote browser check passed:', JSON.stringify({marks, layers: pages.length}));

    const dblSource = [
      '\\documentclass[11pt]{article}',
      '\\usepackage{dblfnote}',
      '\\DFNalwaysdouble',
      '\\begin{document}',
      'One\\footnote{First two-column note.} two\\footnote{Second two-column note.}',
      'three\\footnote{Third two-column note.} four\\footnote{Fourth two-column note.}',
      '\\end{document}',
      '',
    ].join('\n');
    await page.locator('input[type=file]').setInputFiles({
      name: 'dblfnote.tex', mimeType: 'text/plain', buffer: Buffer.from(dblSource),
    });
    await page.waitForFunction(() => document.querySelectorAll('.ProseMirror .footnote-node').length === 4 &&
      document.querySelector('.ProseMirror').textContent.includes('One'));
    await page.waitForFunction(() => [...document.querySelectorAll('.page-footnotes')]
      .some(layer => layer.textContent.includes('two-column note')),
      null, {timeout: 30_000});
    const columns = await page.locator('.page-footnotes .page-footnote').evaluateAll(rows =>
      rows.map(row => Math.round(parseFloat(getComputedStyle(row).left))));
    assert.ok(new Set(columns).size >= 2, 'dblfnote paints two footnote columns');
    assert.deepEqual(errors, [], 'dblfnote layout runs without page errors');

    const longNote = ('alpha beta gamma delta epsilon zeta eta theta iota kappa '
      + 'lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega. ').repeat(100);
    const longSource = [
      '\\documentclass[11pt]{article}',
      '\\begin{document}',
      'Body before the long note\\footnote{Long note marker ' + longNote + '}.',
      '\\end{document}',
      '',
    ].join('\n');
    await page.locator('input[type=file]').setInputFiles({
      name: 'long-note.tex', mimeType: 'text/plain', buffer: Buffer.from(longSource),
    });
    await page.waitForFunction(() => [...document.querySelectorAll('.ProseMirror .footnote-node')]
      .some(node => (node.dataset.footnote ?? '').includes('Long note marker')));
    await page.waitForFunction(() => document.querySelectorAll('.page-footnotes').length >= 2,
      null, {timeout: 30_000});
    const longLayers = await page.locator('.page-footnotes').evaluateAll(layers =>
      layers.map(layer => layer.querySelectorAll('.page-footnote').length));
    assert.ok(longLayers.filter(count => count > 0).length >= 2,
      'a long note continues in the footnote area of the next page');
    assert.deepEqual(errors, [], 'long note layout runs without page errors');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
