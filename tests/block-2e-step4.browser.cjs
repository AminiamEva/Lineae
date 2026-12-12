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

const LONG = 'A deliberately long caption that must wrap onto a second line so hanging indentation and last-line justification can be measured in the browser preview.';
const figure = (caption, command = '\\caption') =>
  `\\begin{figure}[H]\\centering\\includegraphics[width=3cm]{unit.png}${command}{${caption}}\\end{figure}`;
const document = (preamble, body, cls = 'article') =>
  `\\documentclass{${cls}}\n${preamble}\n\\begin{document}\n${body}\n\\end{document}\n`;

async function load(page, name, source) {
  await page.locator('input[type=file]').first().setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(source),
  });
  await page.waitForFunction(() => document.querySelector('.document-image > figcaption, .table-caption-widget'), null, {timeout: 30000});
  await chooseEngine(page, 'xelatex');
  await page.waitForFunction(() => document.querySelector('.document-page')?.dataset.engine === 'xelatex' ||
    document.querySelector('.ProseMirror')?.dataset.paragraphProfile === 'xelatex', null, {timeout: 30000});
  await page.waitForTimeout(900);
}

function captionState(page, selector = '.document-image > figcaption') {
  return page.evaluate(selector => {
    const caption = document.querySelector(selector);
    if (!caption) return null;
    const label = caption.querySelector('.document-caption-label,.table-caption-label');
    const text = caption.querySelector('.document-caption-text,.table-caption-text');
    const captionStyle = getComputedStyle(caption);
    const labelStyle = label ? getComputedStyle(label) : null;
    const textStyle = text ? getComputedStyle(text) : null;
    const range = document.createRange();
    if (text) range.selectNodeContents(text);
    const rects = text ? [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0) : [];
    const rows = [];
    for (const rect of rects.map(rect => ({left: rect.left, top: rect.top, right: rect.right}))
      .sort((a, b) => a.top - b.top || a.left - b.left)) {
      const row = rows.find(candidate => Math.abs(candidate.top - rect.top) <= 10);
      if (row) row.rects.push(rect);
      else rows.push({top: rect.top, rects: [rect]});
    }
    return {
      labelsep: caption.dataset.captionLabelsep,
      justification: caption.dataset.captionJustification,
      singlelinecheck: caption.dataset.captionSinglelinecheck,
      format: caption.dataset.captionFormat,
      position: caption.closest('.document-image')?.dataset.captionPosition ??
        caption.dataset.captionPosition,
      style: caption.dataset.captionStyle,
      width: caption.getBoundingClientRect().width,
      parentWidth: caption.parentElement.getBoundingClientRect().width,
      paddingLeft: Number.parseFloat(captionStyle.paddingLeft) || 0,
      textAlign: captionStyle.textAlign,
      textAlignLast: captionStyle.textAlignLast,
      labelWeight: labelStyle?.fontWeight ?? null,
      labelStyle: labelStyle?.fontStyle ?? null,
      labelDisplay: labelStyle?.display ?? null,
      labelColor: labelStyle?.color ?? null,
      labelColorUndefined: label?.dataset.captionColorUndefined ?? null,
      textWeight: textStyle?.fontWeight ?? null,
      textStyle: textStyle?.fontStyle ?? null,
      textFontSize: Number.parseFloat(textStyle?.fontSize ?? '0'),
      captionFontSize: Number.parseFloat(captionStyle.fontSize),
      lines: rows.length,
      lineLefts: rows.map(row => Math.min(...row.rects.map(rect => rect.left))),
    };
  }, selector);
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

    await load(page, 'p387.tex', document('\\usepackage[font=normal,labelfont=bf,labelsep=quad]{caption}', figure('Short')));
    const p387 = await captionState(page);
    assert.deepEqual([p387.labelsep, p387.labelWeight, p387.textWeight],
      ['quad', '700', '400']);

    await load(page, 'p388.tex', document('\\usepackage[font=small,labelfont=bf,labelsep=period,justification=centerlast]{caption}', figure(LONG)));
    const p388 = await captionState(page);
    assert.deepEqual([p388.labelsep, p388.justification, p388.textAlignLast],
      ['period', 'centerlast', 'center']);

    await load(page, 'p389.tex', document('\\usepackage[font=small,labelfont=bf,labelsep=period,justification=justified,singlelinecheck=no]{caption}', figure('Short caption')));
    const p389 = await captionState(page);
    assert.deepEqual([p389.singlelinecheck, p389.style, p389.textAlign],
      ['false', 'multi', 'justify']);

    await load(page, 'p390.tex', document('\\usepackage[font=small,labelfont=bf,labelsep=period,justification=raggedright,singlelinecheck=no]{caption}', figure(LONG)));
    const p390 = await captionState(page);
    assert.deepEqual([p390.justification, p390.textAlign, p390.textAlignLast],
      ['raggedright', 'left', 'left']);

    await load(page, 'p391.tex', document('\\usepackage[labelsep=newline]{caption}', figure('Short')));
    const p391 = await captionState(page);
    assert.deepEqual([p391.labelsep, p391.labelDisplay], ['newline', 'block']);

    await load(page, 'p737.tex', document(
      '\\usepackage{xcolor}\n\\definecolor{lredblack}{RGB}{153,0,0}\n' +
      '\\usepackage[font={small,color=lredblack},labelfont=bf,labelsep=period,singlelinecheck=no]{caption}',
      figure('Short')));
    const p737 = await captionState(page);
    assert.equal(p737.labelColor, 'rgb(153, 0, 0)');
    assert.equal(p737.labelColorUndefined, null);

    await load(page, 'p737-missing.tex', document(
      '\\usepackage{xcolor}\n' +
      '\\usepackage[font={small,color=lredblack},labelfont=bf,labelsep=period,singlelinecheck=no]{caption}',
      figure('Short')));
    const missing = await captionState(page);
    assert.equal(missing.labelColorUndefined, 'lredblack');
    assert.notEqual(missing.labelColor, 'rgb(153, 0, 0)');

    await load(page, 'p742.tex', document('\\usepackage[format=hang,font=bf]{caption}', figure(LONG)));
    const p742 = await captionState(page);
    assert.equal(p742.format, 'hang');
    assert.equal(p742.labelWeight, '700');
    assert.ok(p742.lines > 1, `hang caption did not wrap (${p742.lines})`);
    assert.ok(p742.paddingLeft > 0, 'hanging indent was not applied');
    assert.ok(p742.lineLefts[1] > 1, 'continuation line returned to the container edge');
    assert.ok(Math.abs(p742.lineLefts[1] - p742.lineLefts[0]) < 12,
      'continuation line does not sit in the caption text column');

    await load(page, 'p743.tex', document('\\usepackage[labelfont={bf},textfont={it}]{caption}', figure('Short')));
    const p743 = await captionState(page);
    assert.deepEqual([p743.labelWeight, p743.textStyle], ['700', 'italic']);

    await load(page, 'p744.tex', document('\\usepackage[labelfont=sl,font=small,width=0.9\\textwidth]{caption}', figure(LONG)));
    const p744 = await captionState(page);
    assert.ok(Math.abs(p744.width / p744.parentWidth - 0.9) < 0.02,
      `caption width ${p744.width}/${p744.parentWidth} is not 0.9 textwidth`);
    assert.ok(['italic', 'oblique'].includes(p744.labelStyle), `label style ${p744.labelStyle}`);

    await load(page, 'p220.tex', document('\\usepackage[bf,footnotesize]{caption2}', figure('Short')));
    const p220 = await captionState(page);
    assert.equal(p220.labelWeight, '700');
    assert.ok(Math.abs(p220.textFontSize / p220.captionFontSize - 1) < 0.01,
      'caption2 size applies once to the shared caption font');

    await load(page, 'p1053.tex', document('\\usepackage{topcapt}', figure('Top caption', '\\topcaption')));
    const top = await captionState(page);
    const order = await page.evaluate(() => {
      const caption = document.querySelector('.document-image > figcaption');
      const image = caption.parentElement.querySelector('.document-image-frame');
      return {caption: caption.getBoundingClientRect().top, image: image.getBoundingClientRect().top};
    });
    assert.equal(top.position, 'above');
    assert.ok(order.caption < order.image, 'topcaption must precede the object');
    assert.equal(await page.locator('.document-caption-label').getAttribute('data-caption-value'), '1');

    await load(page, 'mixed.tex', document(
      '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}\n\\usepackage[font=small,labelfont=bf,labelsep=period,justification=centerlast]{caption}',
      figure('中文 English 混排题注 $x_1$ 与第二行文字'), 'article'));
    const mixed = await captionState(page);
    assert.ok(mixed.lines >= 1);
    assert.equal(mixed.labelWeight, '700');
    assert.ok(await page.locator('.document-caption-text math-field').count() >= 1);
    assert.deepEqual(errors, []);
    console.log('PASS Block 2E caption paragraph model browser check');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
  server.close();
});
