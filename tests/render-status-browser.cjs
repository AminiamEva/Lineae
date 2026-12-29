const assert = require('node:assert/strict');
const { chromium, webkit } = require('playwright');
const { createXeReferenceServer } = require('./xe-reference-page.cjs');

async function check(browser, locale) {
  const page = await browser.newPage({ locale });
  try {
    await page.addInitScript(() => {
      window.__LINEAE_DESKTOP_ENGINE_TOGGLE__ = true;
      window.__LINEAE_TEX_WINDOW__ = 'example';
      window.__TAURI__ = { core: { invoke: async () => null } };
      window.lineaeDesktop = {
        isMac: false, windowControls: { isMaximized: async () => false },
        setTitle: async () => {}, onMenuAction: async () => {}, onCloseRequested: async () => {},
        onFinderOpen: async () => {}, takeFinderDocument: async () => null,
      };
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.locator('#start-page [data-start-action=blank-tile]').dblclick();
    await page.locator('#folio-toggle').waitFor();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [960, 941, 881, 800, 720, 540, 420, 390, 1024, 1200]) {
      await page.setViewportSize({ width, height: 760 });
      const actions = page.locator('.document-status-actions');
      const bounds = await actions.evaluate(el => {
        const right = node => node.getBoundingClientRect().right;
        return { right: right(el), end: right(el.querySelector('output')), overflow: el.scrollWidth - el.clientWidth };
      });
      const context = JSON.stringify({ locale, width, bounds });
      assert.ok(bounds.right <= width, context);
      if (width >= 720) {
        assert.ok(bounds.end <= bounds.right + 1 && bounds.overflow <= 1, context);
      }
    }
    assert.ok(await page.locator('#document-zoom').isVisible());
    await page.locator('.ProseMirror').click();
    await page.keyboard.insertText('A short sentence and another one. '.repeat(42));
    for (const mode of ['body', 'source', 'split']) {
      await page.setViewportSize({ width: 1200, height: 760 });
      await page.locator('[data-source-mode=' + mode + ']').click();
      for (const width of [960, 800, 720]) {
        await page.setViewportSize({ width, height: 760 });
        const overflow = await page.locator('.document-status-actions').evaluate(async el => {
          await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
          return el.scrollWidth - el.clientWidth;
        });
        assert.ok(overflow <= 1, JSON.stringify({ locale, width, mode, overflow }));
      }
    }
  } finally {
    await page.close();
  }
}

const server = createXeReferenceServer();
(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      for (const locale of ['en-US', 'zh-CN']) await check(browser, locale);
    } finally {
      await browser.close();
    }
  }
  console.log('PASS desktop status controls across widths and locales');
})().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => server.close());
