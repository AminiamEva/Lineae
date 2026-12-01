// Minimal debug probe: trace input events -> model/selection/source state.
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 200)));
  page.on('console', m => console.log('[page]', m.text().slice(0, 300)));
  await page.goto('http://127.0.0.1:8799/');
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });
  console.log('BOOT ok');
  // Instrument input events.
  await page.evaluate(() => {
    const ta = document.querySelector('textarea[data-lineae-input]');
    for (const ev of ['input', 'keydown', 'compositionstart', 'compositionupdate', 'compositionend', 'beforeinput']) {
      ta.addEventListener(ev, (e) => console.log('[ta]', ev, JSON.stringify({ value: ta.value, composing: e.isComposing ?? null })));
    }
    window.dump = (label) => console.log('[dump]', label, JSON.stringify({
      sel: window.__lineae.model.selection,
      text: window.__lineae.model.paragraphs.map(p => p.text),
      srcTail: window.__lineae.source.slice(60, 140),
    }));
  });
  await page.mouse.click(300, 120);
  await page.evaluate(() => window.dump('after click'));
  await page.keyboard.type('A');
  await page.waitForTimeout(600);
  await page.evaluate(() => window.dump('after A'));
  await page.keyboard.type('B');
  await page.waitForTimeout(600);
  await page.evaluate(() => window.dump('after B'));
  await page.keyboard.type('汉字');
  await page.waitForTimeout(600);
  await page.evaluate(() => window.dump('after 汉字'));
  await browser.close();
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
