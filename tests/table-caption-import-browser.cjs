// A table imported from external TeX must keep its caption enabled so the
// ribbon caption toggle and prompt recognize it and source round-trips.
const { chromium } = require('playwright');
const { createXeReferenceServer, openXeReference } = require('./xe-reference-page.cjs');
const { revealToolbar } = require('./workspace-ui-helpers.cjs');
const assert = require('node:assert/strict');

const source = String.raw`\documentclass{article}
\usepackage{booktabs}
\begin{document}
Body text.

\begin{table}[H]
\centering
\caption{Imported table caption}
\begin{tabular}{cc}
\toprule
a & b \\
\midrule
c & d \\
\bottomrule
\end{tabular}
\end{table}
\end{document}
`;
const tableAttrs = page => page.locator('.ProseMirror').evaluate(element =>
  element.editor.getJSON().content.find(node => node.type === 'table')?.attrs ?? null);
const sourceText = page => page.locator('.cm-content').evaluate(element =>
  element.cmView.view.state.doc.toString());

(async () => {
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.LINEAE_CHROMIUM_EXECUTABLE });
  try {
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1450, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openXeReference(page, 'http://127.0.0.1:' + server.address().port);
    await revealToolbar(page);
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'table-caption.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    await page.locator('.ProseMirror table').waitFor();
    await page.locator('.table-caption-widget .table-caption-text').filter({ hasText: 'Imported table caption' }).waitFor();
    const imported = await tableAttrs(page);
    assert.equal(imported.caption, 'Imported table caption');
    assert.equal(imported.captionEnabled, true, 'imported table caption is marked enabled');
    assert.equal(imported.captionPosition, 'above', 'a caption before the tabular stays above it');

    await page.locator('.ProseMirror table td').first().click();
    await page.locator('[data-group=table]').click();
    const captionToggle = page.getByLabel('Enable table caption');
    const captionInput = page.getByLabel('Table caption', { exact: true });
    assert.equal(await captionToggle.isChecked(), true, 'ribbon caption toggle recognizes the imported caption');
    assert.equal(await captionInput.inputValue(), 'Imported table caption');

    await page.locator('.ribbon button[data-source-action="题注"]').click();
    const dialog = page.locator('.editor-dialog');
    await dialog.waitFor();
    assert.equal(await dialog.locator('input').inputValue(), 'Imported table caption');
    await dialog.locator('input').fill('Updated table caption');
    await dialog.locator('button[type=submit]').click();
    await page.waitForFunction(() => document.querySelector('.table-caption-text')?.textContent.includes('Updated table caption'));
    const updated = await tableAttrs(page);
    assert.equal(updated.caption, 'Updated table caption');
    assert.equal(updated.captionEnabled, true);
    assert.equal(await captionToggle.isChecked(), true);
    assert.equal(await captionInput.inputValue(), 'Updated table caption');

    await page.locator('[data-source-mode=source]').click();
    await page.locator('.cm-content').waitFor();
    const exported = await sourceText(page);
    assert.equal((exported.match(/\\caption\{/g) ?? []).length, 1, 'caption round-trips once');
    assert.ok(exported.includes('\\caption{Updated table caption}'));
    assert.ok(!exported.includes('Imported table caption'));

    await page.locator('[data-source-mode=body]').click();
    await page.locator('.table-caption-widget .table-caption-text').filter({ hasText: 'Updated table caption' }).waitFor();

    await revealToolbar(page);
    await page.locator('.ProseMirror table td').first().click();
    await page.locator('[data-group=table]').click();
    await page.locator('.ribbon button[data-source-action="题注"]').click();
    await dialog.waitFor();
    await dialog.locator('input').fill('');
    await dialog.locator('button[type=submit]').click();
    await page.waitForFunction(() => !document.querySelector('.table-caption-widget'));
    const cleared = await tableAttrs(page);
    assert.equal(cleared.caption, null);
    assert.equal(cleared.captionEnabled, false);
    assert.equal(await captionToggle.isChecked(), false);
    await page.locator('[data-source-mode=source]').click();
    await page.locator('.cm-content').waitFor();
    assert.ok(!(await sourceText(page)).includes('\\caption'));

    assert.deepEqual(errors, []);
    console.log('PASS imported table caption is recognized and round-trips through the ribbon');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
