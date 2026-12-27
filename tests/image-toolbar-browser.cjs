const { revealToolbar, revealRibbonControl } = require('./workspace-ui-helpers.cjs');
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
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=', 'base64');

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('http://127.0.0.1:' + server.address().port, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);
    await page.locator('input[type=file]').setInputFiles({
      name: 'image.tex', mimeType: 'text/plain',
      buffer: Buffer.from('\\documentclass{article}\n\\begin{document}\n\n\\includegraphics[width=0.5\\linewidth]{plot.png}\n\n\\end{document}\n'),
    });
    const imageNode = page.locator('figure.document-image');
    await imageNode.waitFor();
    const chooser = page.waitForEvent('filechooser');
    await imageNode.getByRole('button', { name: /plot\.png/ }).click();
    await (await chooser).setFiles({ name: 'plot.png', mimeType: 'image/png', buffer: PNG });
    await imageNode.locator('img').waitFor({ state: 'visible' });
    await imageNode.click();
    await revealToolbar(page);
    await page.locator('.ribbon-tabs [data-group=image]').click();
    await page.locator('.image-tools').waitFor({ state: 'visible' });

    const origin = page.locator('.image-tools select[aria-label="Origin"]');
    assert.deepEqual(await origin.locator('option').allTextContents(), [
      'Center', 'Center left', 'Center right', 'Top center', 'Bottom center',
      'Top left', 'Bottom left', 'Top right', 'Bottom right',
    ]);

    // Caption-dependent controls follow the Enable caption toggle.
    assert.equal(await page.getByLabel('Enable caption').isChecked(), false);
    assert.equal(await page.getByLabel('Numbered caption').isDisabled(), true, 'numbered caption is disabled');
    assert.equal(await page.getByLabel('Caption position').isDisabled(), true, 'caption position is disabled');
    assert.equal(await page.getByLabel('Label', { exact: true }).isDisabled(), true, 'caption label is disabled');
    const enableCaption = page.getByLabel('Enable caption');
    await revealRibbonControl(page,'image-layout',enableCaption);
    await enableCaption.check();
    await page.waitForFunction(() => document.querySelector('select[aria-label="Caption position"]')?.disabled === false);
    assert.equal(await page.getByLabel('Numbered caption').isDisabled(), false);
    assert.equal(await page.getByLabel('Caption position').isDisabled(), false);
    assert.equal(await page.getByLabel('Label', { exact: true }).isDisabled(), false);

    // An empty caption shows only its number until its label is clicked to edit.
    const caption = imageNode.locator('figcaption');
    const captionLabel = caption.locator('.document-caption-label');
    const captionText = caption.locator('.document-caption-text');
    const captionPseudo = (locator, pseudo) => locator.evaluate((el, pseudo) => getComputedStyle(el, pseudo).content, pseudo);
    assert.equal(await caption.getAttribute('data-caption-empty'), 'true');
    const emptyLabel = await captionPseudo(captionLabel, '::before');
    assert.ok(emptyLabel.includes('Figure') && !emptyLabel.includes(':'), `empty caption label shows no delimiter: ${emptyLabel}`);
    assert.equal(await captionPseudo(captionText, '::before'), 'none');
    await page.locator('.document-page').first().evaluate(page => { page.dataset.captionLanguage = 'zh'; });
    const emptyLabelZh = await captionPseudo(captionLabel, '::before');
    assert.ok(emptyLabelZh.includes('图') && !emptyLabelZh.includes(':'), `empty Chinese caption label shows no delimiter: ${emptyLabelZh}`);
    await page.locator('.document-page').first().evaluate(page => { page.dataset.captionLanguage = 'en'; });
    await captionLabel.click();
    await page.waitForFunction(() => document.activeElement?.matches('.document-caption-text'));
    assert.ok((await captionPseudo(captionLabel, '::before')).includes(':'), 'editing reveals the label delimiter');
    assert.equal(await captionPseudo(captionText, '::before'), '"Caption"');
    await captionText.type('Temporary caption');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.document-image figcaption')?.dataset.captionEmpty === 'false');
    assert.ok((await captionPseudo(captionLabel, '::before')).includes(':'));
    assert.equal(await captionPseudo(captionText, '::before'), 'none');
    await captionText.click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.document-image figcaption')?.dataset.captionEmpty === 'true');
    const returnedLabel = await captionPseudo(captionLabel, '::before');
    assert.ok(returnedLabel.includes('Figure') && !returnedLabel.includes(':'), `empty caption returns to its number: ${returnedLabel}`);
    assert.equal(await captionPseudo(captionText, '::before'), 'none');

    // Crop is a single button that enters the interactive crop overlay.
    assert.equal(await page.locator('.image-crop').count(), 0, 'numeric crop fields are gone');
    const beforeCrop = await imageNode.locator('.document-image-frame').evaluate(frame => ({ width: frame.clientWidth, height: frame.clientHeight }));
    await page.locator('.image-tools [data-ribbon-group="image-appearance"] .ribbon-group-toggle').click();
    await page.locator('.ribbon-flyout .image-crop-button').click();
    await page.locator('.image-crop-layer').waitFor({ state: 'visible' });
    assert.equal(await page.locator('.image-crop-mask').count(), 4);
    assert.equal(await page.locator('.image-crop-handle').count(), 8);
    const handle = await page.locator('.image-crop-handle[data-crop-dir="e"]').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x - 24, handle.y + handle.height / 2, { steps: 6 });
    await page.mouse.up();
    await page.locator('.image-crop-apply').click();
    await page.waitForFunction(width => document.querySelector('.document-image-frame')?.clientWidth < width, beforeCrop.width);
    const cropGeometry = await imageNode.locator('.document-image-frame').evaluate(frame => {
      const image = frame.querySelector('img');
      const style = getComputedStyle(frame);
      return { width: frame.clientWidth, height: frame.clientHeight, overflow: style.overflow, position: getComputedStyle(image).position, left: image.style.left, top: image.style.top, clip: image.style.clipPath };
    });
    assert.ok(cropGeometry.width < beforeCrop.width, 'the frame shrinks to the visible cropped width');
    assert.equal(cropGeometry.height, beforeCrop.height, 'a horizontal crop keeps the full height');
    assert.notEqual(cropGeometry.overflow, 'hidden', 'resize handles stay usable outside the frame');
    assert.match(cropGeometry.clip, /^inset\(/, 'cropped pixels stay hidden');
    assert.equal(cropGeometry.position, 'absolute', 'the image keeps its uncropped size inside the frame');
    assert.equal(cropGeometry.left, '0px', 'an east-only crop does not shift the image');
    assert.equal(cropGeometry.top, '0px');
    const attrs = await page.locator('.ProseMirror').evaluate(element => element.editor.getJSON().content.find(node => node.type === 'documentImage').attrs);
    assert.match(attrs.cropRight, /cm$/, 'crop is stored as a LaTeX length');
    assert.ok(Number.parseFloat(attrs.cropRight) > 0, 'dragging the east handle crops from the right');

    // The context menu exposes the same crop action; re-entering restores the full image for editing.
    await imageNode.click({ button: 'right' });
    const menu = page.locator('.editor-context-menu');
    await menu.locator('[data-command="image-crop"]').waitFor();
    await menu.locator('[data-command="image-crop"]').click();
    await page.locator('.image-crop-layer').waitFor({ state: 'visible' });
    await page.waitForFunction(width => document.querySelector('.document-image-frame')?.clientWidth > width, cropGeometry.width);
    await page.keyboard.press('Escape');
    await page.locator('.image-crop-layer').waitFor({ state: 'hidden' });
    await page.waitForFunction(width => document.querySelector('.document-image-frame')?.clientWidth === width, cropGeometry.width);

    // With keep-aspect-ratio on, width, height and scale move together.
    const widthNumber = page.locator('.image-tools .image-line input').nth(0);
    const heightNumber = page.locator('.image-tools .image-line input').nth(1);
    const scale = page.locator('.image-tools input[aria-label="Scale"]');
    assert.ok(await widthNumber.evaluate(element => element.getBoundingClientRect().width) >= 53, 'dimension number inputs are 10px wider');
    assert.equal(await page.getByLabel('Keep aspect ratio').isChecked(), true);
    await widthNumber.fill('0.6');
    await widthNumber.dispatchEvent('input');
    await page.waitForFunction(() => document.querySelectorAll('.image-tools .image-line input')[1]?.value === '0.6');
    assert.equal(await heightNumber.inputValue(), '0.6', 'width drives height through the image aspect ratio');
    assert.ok(Number(await scale.inputValue()) > 100, 'width drives the scale value');
    await heightNumber.fill('0.3');
    await heightNumber.dispatchEvent('input');
    await page.waitForFunction(() => document.querySelectorAll('.image-tools .image-line input')[0]?.value === '0.3');
    assert.equal(await widthNumber.inputValue(), '0.3', 'height drives width');
    await scale.fill('100');
    await scale.dispatchEvent('input');
    await page.waitForFunction(() => document.querySelectorAll('.image-tools .image-line input')[0]?.value === document.querySelectorAll('.image-tools .image-line input')[1]?.value);
    assert.equal(await widthNumber.inputValue(), await heightNumber.inputValue(), 'scale 100% restores the natural size in both dimensions');
    assert.ok(Number(await widthNumber.inputValue()) > 0);

    // Relative widths cannot exceed the full text width and remain editable.
    const widthUnit = page.locator('.image-tools .image-line select').nth(0);
    const imageAttrs = () => page.locator('.ProseMirror').evaluate(element => element.editor.getJSON().content.find(node => node.type === 'documentImage').attrs);
    await widthUnit.selectOption('\\textwidth');
    await widthNumber.fill('5');
    await widthNumber.dispatchEvent('input');
    assert.equal(await widthNumber.inputValue(), '1');
    assert.equal((await imageAttrs()).width, '1\\textwidth', 'width above 1\\textwidth is clamped');
    await widthNumber.fill('0.25');
    await widthNumber.dispatchEvent('input');
    assert.equal((await imageAttrs()).width, '0.25\\textwidth', 'a smaller width can still be entered');
    await widthNumber.fill('0.2');
    await widthNumber.dispatchEvent('input');
    await widthNumber.click();
    await page.keyboard.press('End');
    await page.keyboard.type('5');
    assert.equal(await widthNumber.inputValue(), '0.25', 'typing appends without the live update resetting the focused field');
    assert.equal((await imageAttrs()).width, '0.25\\textwidth');

    // Wrap text exposes the centered control immediately after it.
    const wrapText = page.getByLabel('Wrap text');
    const centerWrap = page.getByLabel('Center in wrap');
    for (const label of ['Center in wrap','Wrap side','Wrap width','Overhang','Wrapped lines']) {
      assert.equal(await page.getByLabel(label,{exact:true}).isDisabled(), true, label+' is disabled until wrap text is enabled');
    }
    await revealRibbonControl(page,'image-layout',wrapText);
    await wrapText.check();
    await page.waitForFunction(() => document.querySelector('input[aria-label="Center in wrap"]')?.disabled === false);
    for (const label of ['Center in wrap','Wrap side','Wrap width','Overhang','Wrapped lines']) {
      assert.equal(await page.getByLabel(label,{exact:true}).isDisabled(), false, label+' is enabled when wrap text is on');
    }
    await centerWrap.check();
    await page.waitForFunction(() => document.querySelector('.document-image')?.dataset.centered === 'true');
    const wrapAttrs = await page.locator('.ProseMirror').evaluate(element => element.editor.getJSON().content.find(node => node.type === 'documentImage').attrs);
    assert.equal(wrapAttrs.wrap, true);
    assert.equal(wrapAttrs.centered, true);
    assert.equal(wrapAttrs.align, 'center');
    const wrapNumber = page.getByLabel('Wrap width', { exact: true });
    const wrapUnit = page.getByLabel('Wrap width unit', { exact: true });
    assert.equal(await centerWrap.evaluate(element => element.closest('label').textContent), 'Center in wrap', 'wrap centering label omits the serialized command');
    assert.equal(await wrapNumber.evaluate(element => element.type), 'number', 'wrap width uses the shared number input');
    assert.equal(await wrapNumber.evaluate(element => element.getBoundingClientRect().width), 54, 'wrap width input uses the wider dimension size');
    assert.equal(await wrapUnit.inputValue(), '\\textwidth');
    await wrapNumber.fill('0.5');
    await wrapNumber.dispatchEvent('input');
    assert.equal((await imageAttrs()).wrapWidth, '0.5\\textwidth');
    await wrapNumber.fill('5');
    await wrapNumber.dispatchEvent('input');
    assert.equal(await wrapNumber.inputValue(), '1');
    assert.equal((await imageAttrs()).wrapWidth, '1\\textwidth', 'wrap width above 1\\textwidth is clamped');
    await wrapUnit.selectOption('cm');
    await wrapNumber.fill('4');
    await wrapNumber.dispatchEvent('input');
    assert.equal((await imageAttrs()).wrapWidth, '4cm', 'wrap width keeps its unit separate');
    const gaps = await imageNode.evaluate(figure => {
      const outer = figure.getBoundingClientRect();
      const frame = figure.querySelector('.document-image-frame').getBoundingClientRect();
      return [frame.left - outer.left, outer.right - frame.right];
    });
    assert.ok(Math.abs(gaps[0] - gaps[1]) < 1.5, `Wrap centering balances the side gaps: ${gaps}`);

    const ruleSource = '\\documentclass{article}\n\n\\begin{document}\ntext\n\\begin{figure}[h]\n\\centering\\rule{4cm}{4cm}\n\\end{figure}\ntext\n\\end{document}\n';
    await page.locator('input[type=file]').setInputFiles({
      name: 'rule-figure.tex', mimeType: 'text/plain', buffer: Buffer.from(ruleSource),
    });
    const ruleFigure = page.locator('figure.document-image');
    await ruleFigure.waitFor();
    assert.equal(await page.locator('.ProseMirror [data-raw]').count(), 0,
      'a fixed rule figure is rendered instead of falling back to raw source');
    const ruleBox = ruleFigure.locator('.document-fixed-rule');
    await ruleBox.waitFor({state: 'visible'});
    const rule = await ruleBox.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return {width: rect.width, height: rect.height, background: getComputedStyle(element).backgroundColor};
    });
    assert.ok(rule.width > 100 && Math.abs(rule.width - rule.height) < 1, `a 4cm rule renders square: ${JSON.stringify(rule)}`);
    assert.notEqual(rule.background, 'rgba(0, 0, 0, 0)', 'the rule is painted');
    assert.equal(await ruleFigure.getAttribute('data-figure'), 'true');
    assert.equal(await ruleFigure.getAttribute('data-placement'), 'h');
    assert.equal(await ruleFigure.getAttribute('data-align'), 'center');
    const ruleGaps = await ruleFigure.evaluate(figure => {
      const outer = figure.getBoundingClientRect();
      const frame = figure.querySelector('.document-image-frame').getBoundingClientRect();
      return [frame.left - outer.left, outer.right - frame.right];
    });
    assert.ok(Math.abs(ruleGaps[0] - ruleGaps[1]) < 1.5, `the centered rule figure balances its side gaps: ${ruleGaps}`);
    await page.locator('[data-source-mode="source"]').click();
    const keptRuleSource = await page.locator('.tex-code .cm-content').evaluate(element => element.cmView.view.state.doc.toString());
    assert.equal(keptRuleSource, ruleSource, 'the rule figure source round-trips byte for byte');

    assert.deepEqual(errors, []);
    console.log('PASS image caption, crop and aspect-ratio toolbar');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
