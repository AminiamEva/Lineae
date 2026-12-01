// Targeted: type CJK, backspace once, check states.
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 300)));
  page.on('console', m => console.log('[page]', m.text().slice(0, 300)));
  await page.goto('http://127.0.0.1:8799/');
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });
  console.log('BOOT ok');
  await page.evaluate(() => {
    const ed = window.__lineae.editor;
    window.state = () => JSON.stringify({
      sel: ed.model.selection,
      text: ed.model.paragraphs.map(p => p.text),
      src: ed.source.slice(65, 140),
      bounds: ed.srcBounds,
      undo: ed.model.undoStack.length,
    });
    const ta = document.querySelector('textarea[data-lineae-input]');
    ta.addEventListener('keydown', e => console.log('[ta keydown]', e.key));
  });
  await page.mouse.click(300, 130);
  await page.evaluate(() => console.log('[s0]', window.state()));
  await page.keyboard.type('Hello原型测试');
  await page.waitForTimeout(1200);
  await page.evaluate(() => console.log('[s1]', window.state()));
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(800);
  await page.evaluate(() => console.log('[s2]', window.state()));
  await browser.close();
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
