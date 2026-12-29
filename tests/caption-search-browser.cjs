// Caption source text participates in document find: live typing counts it
// without stealing focus, explicit navigation focuses/selects it, and replace
// updates the caption attribute.
const {chromium} = require('playwright');
const {createXeReferenceServer, openXeReference} = require('./xe-reference-page.cjs');
const {revealToolbar} = require('./workspace-ui-helpers.cjs');
const assert = require('node:assert/strict');

const source = String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
Alpha needle text.

\begin{figure}
\centering
\includegraphics[width=2cm]{plot.png}
\caption{A distinctive needle here.}
\end{figure}
\end{document}
`;
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=', 'base64');

const captionOf = () => document.querySelector('.ProseMirror').editor.getJSON()
  .content.find(node => node.type === 'documentImage')?.attrs.caption ?? null;

(async () => {
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({headless: true, executablePath: process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try {
    const page = await browser.newPage({viewport: {width: 1450, height: 1000}});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);
    await revealToolbar(page);
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'caption-search.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    await page.locator('figure.document-image').waitFor();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('figure.document-image').getByRole('button', {name: /plot\.png/}).click();
    await (await chooser).setFiles({name: 'plot.png', mimeType: 'image/png', buffer: png});
    await page.waitForFunction(() => document.querySelector('figcaption')?.textContent.includes('needle'));

    await page.locator('.ProseMirror > p').first().click();
    await page.keyboard.press('ControlOrMeta+e');
    await page.keyboard.press('f');
    const find = page.locator('.document-find');
    const input = find.locator('input').first();
    await input.fill('needle');
    await page.waitForTimeout(150);
    assert.equal(await find.locator('output').textContent(), '1 / 2',
      'body and caption matches are both counted');
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.document-find input')),
      true, 'live caption matching keeps focus in the find field');

    await input.press('Enter');
    await page.waitForFunction(() =>
      document.activeElement?.classList.contains('document-caption-text') &&
      getSelection()?.toString() === 'needle', null, {timeout: 5000});
    assert.equal(await find.locator('output').textContent(), '2 / 2');
    assert.equal(await find.isVisible(), true);
    assert.equal(await page.evaluate(() => {
      const selection = document.querySelector('.ProseMirror').editor.state.selection;
      return selection.node?.type.name ?? null;
    }), 'documentImage', 'jumping to a caption selects its figure node');
    assert.match(await page.evaluate(() => document.querySelector('.document-caption-text').textContent),
      /needle/, 'the caption stays on its raw source while focused');

    await find.locator('.document-find-row input').fill('replacedneedle');
    await find.locator('[data-action=replace]').click();
    await page.waitForFunction(() => /replacedneedle/.test(document.querySelector('.ProseMirror')
      .editor.getJSON().content.find(node => node.type === 'documentImage')?.attrs.caption ?? ''));
    assert.equal(await page.evaluate(captionOf), 'A distinctive replacedneedle here.',
      'replace rewrites the caption attribute');
    await find.locator('.document-find-row input').fill('50%');
    await find.locator('[data-action=replace-all]').click();
    assert.equal(await page.evaluate(captionOf),'A distinctive replaced50\\% here.');
    assert.match(await page.locator('.ProseMirror').innerText(),/Alpha 50% text/);
    assert.deepEqual(errors, []);
    console.log('PASS caption text is searchable, navigable and replaceable');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
