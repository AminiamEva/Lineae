// Debug: focus state + key routing + click hit-testing.
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 200)));
  page.on('console', m => console.log('[page]', m.text().slice(0, 300)));
  await page.goto('http://127.0.0.1:8799/');
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });
  console.log('BOOT ok');
  await page.evaluate(() => {
    window.addEventListener('keydown', (e) => console.log('[doc keydown]', e.key, 'target=', e.target.tagName, e.target.id || e.target.getAttribute('data-lineae-input') || ''));
    const ink = document.getElementById('ink');
    ink.addEventListener('mousedown', () => console.log('[ink mousedown]'));
    const ed = window.__lineae.editor;
    window.geomInfo = () => JSON.stringify([...ed.geometries.values()].map(g => ({ parId: g.parId, rows: g.rows.length, x: g.x, firstY: g.rows[0]?.y })));
  });
  console.log('geomInfo:', await page.evaluate(() => window.geomInfo()));
  await page.mouse.click(300, 120);
  await page.evaluate(() => console.log('[activeElement]', document.activeElement.tagName, document.activeElement.getAttribute('data-lineae-input')));
  await page.keyboard.type('A');
  await page.waitForTimeout(300);
  await page.evaluate(() => console.log('[activeElement2]', document.activeElement.tagName, document.activeElement.getAttribute('data-lineae-input'),
    'sel=', JSON.stringify(window.__lineae.model.selection), 'text=', JSON.stringify(window.__lineae.model.paragraphs[0].text.slice(0, 20))));
  // Try clicking deeper into the text.
  await page.mouse.click(400, 130);
  await page.keyboard.type('Z');
  await page.waitForTimeout(300);
  await page.evaluate(() => console.log('[after deep click]', 'sel=', JSON.stringify(window.__lineae.model.selection), 'text=', JSON.stringify(window.__lineae.model.paragraphs[0].text.slice(0, 30))));
  await browser.close();
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
