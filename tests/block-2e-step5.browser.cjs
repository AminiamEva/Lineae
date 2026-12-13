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

const sub = (caption, label, extra = '') =>
  `\\begin{subfigure}{0.4\\textwidth}\\includegraphics[width=\\linewidth]{unit.png}` +
  (caption === null ? '' : `\\caption${caption.short ? '[' + caption.short + ']' : ''}{${caption.long}}\\label{${label}}`) +
  `${extra}\\end{subfigure}`;
const figure = (children, caption = 'Group', label = 'fig:group') =>
  `\\begin{figure}[H]\\centering\n${children.join('\\hfill\n')}\n\\caption{${caption}}\\label{${label}}\\end{figure}`;
const document = (preamble, body) =>
  `\\documentclass{article}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`;

async function load(page, name, source) {
  await page.locator('input[type=file]').first().setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(source),
  });
  await page.waitForFunction(() => document.querySelector('.document-subfigures'), null, {timeout: 30000});
  await chooseEngine(page, 'xelatex');
  await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'xelatex' ||
    document.querySelector('.ProseMirror')?.dataset.paragraphProfile === 'xelatex', null, {timeout: 30000});
  await page.waitForTimeout(1600);
}

const subLabels = page => page.evaluate(() => [...document.querySelectorAll('.document-image[data-subfigure="true"] .document-caption-label')]
  .map(label => ({text: label.textContent.trim(), number: label.closest('.document-image')?.dataset.subfigureNumber ?? null})));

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

    // subcaption increments only captioned subfigures: the empty one must not
    // steal (a) from the following caption (the old fixed-index bug).
    await load(page, 'empty-first.tex', document('\\usepackage{subcaption}',
      figure([sub(null, null), sub({long: 'Second'}, 'fig:b')])));
    assert.deepEqual(await subLabels(page), [
      {text: '', number: null},
      {text: '(a)', number: 'a'},
    ]);

    await load(page, 'two.tex', document('\\usepackage{subcaption}',
      figure([sub({long: 'First'}, 'fig:a'), sub({long: 'Second'}, 'fig:b')]) +
      '\n\nSee \\subref{fig:b} and \\pageref{fig:b}.\n'));
    assert.deepEqual(await subLabels(page), [
      {text: '(a)', number: 'a'},
      {text: '(b)', number: 'b'},
    ]);
    const refText = await page.locator('.ref-node').first().textContent();
    assert.equal(refText, 'b');
    assert.equal(await page.locator('.ref-node').nth(1).textContent(), '1');

    // P1028: legacy subfigure[hang] uses its own hanging caption model.
    await load(page, 'legacy-hang.tex', document('\\usepackage[hang,bf]{subfigure}',
      figure([sub({long: 'legacy child caption that is deliberately long enough to wrap onto a second line'},
        'fig:a'), sub({long: 'second'}, 'fig:b')])));
    const legacy = await page.evaluate(() => {
      const caption = document.querySelector('.document-image[data-subfigure="true"] figcaption');
      const label = caption.querySelector('.document-caption-label');
      return {format: caption.dataset.captionFormat, weight: getComputedStyle(label).fontWeight,
        paddingLeft: Number.parseFloat(getComputedStyle(caption).paddingLeft) || 0,
        style: caption.dataset.captionStyle};
    });
    assert.deepEqual([legacy.format, legacy.weight], ['hang', '700']);
    assert.ok(legacy.paddingLeft > 0, `legacy hang indentation ${legacy.paddingLeft}`);
    assert.equal(legacy.style, 'multi');

    // P1027: subfig position=top puts the sub-caption above the object even
    // when the source caption follows the image. nearskip/farskip are exposed
    // from the authored option values, not guessed from CSS.
    await load(page, 'position-top.tex', document(
      '\\usepackage[position=top,nearskip=10pt,lofdepth,lotdepth]{subfig}',
      figure([sub({long: 'top child'}, 'fig:a'), sub({long: 'second'}, 'fig:b')])));
    const top = await page.evaluate(() => {
      const image = document.querySelector('.document-image[data-subfigure="true"]');
      const caption = image.querySelector('figcaption');
      const frame = image.querySelector('.document-image-frame');
      return {position: image.dataset.subfigurePosition,
        package: image.dataset.subfigurePackage,
        near: image.dataset.subfigureNearskip,
        captionAbove: caption.getBoundingClientRect().top < frame.getBoundingClientRect().top};
    });
    assert.deepEqual(top, {position: 'above', package: 'subfig', near: '10pt', captionAbove: true});

    // P1026: bold sub-label, oblique+bold sub-caption text, and level-2 LOF
    // entries from lofdepth/lotdepth.
    await load(page, 'p1026.tex', document(
      '\\usepackage[labelfont=bf,textfont={sl,bf},lofdepth,lotdepth]{subfig}',
      '\\listoffigures\n\n' +
      figure([sub({long: 'Short child', short: 'Short child'}, 'fig:a'),
        sub({long: 'Second child'}, 'fig:b')])));
    const fonts = await page.evaluate(() => {
      const caption = document.querySelector('.document-image[data-subfigure="true"] figcaption');
      const label = caption.querySelector('.document-caption-label');
      const text = caption.querySelector('.document-caption-text');
      return {labelWeight: getComputedStyle(label).fontWeight,
        textWeight: getComputedStyle(text).fontWeight,
        textStyle: getComputedStyle(text).fontStyle};
    });
    assert.deepEqual([fonts.labelWeight, fonts.textWeight], ['700', '700']);
    assert.ok(['italic', 'oblique'].includes(fonts.textStyle), `text style ${fonts.textStyle}`);
    const lofRows = await page.evaluate(() => [...document.querySelectorAll('.toc-entry[data-toc-list="lof"]')]
      .map(row => ({text: row.querySelector('.toc-entry-text')?.textContent,
        number: row.querySelector('.toc-number')?.textContent})));
    assert.deepEqual(lofRows, [
      {text: 'Group', number: '1'},
      {text: 'Short child', number: '(a)'},
      {text: 'Second child', number: '(b)'},
    ]);

    assert.deepEqual(errors, []);
    console.log('PASS Block 2E Step 5 subfigure counters, labels and layout browser check');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
  server.close();
});
