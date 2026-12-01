// Visual probe: screenshot the first text line at 2x DPR from the live app.
const { chromium } = require('playwright');
const { mkdirSync } = require('node:fs');
const OUT = __dirname + '/artifacts/visual';
mkdirSync(OUT, { recursive: true });

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
  page.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
  await page.goto('http://127.0.0.1:8799/');
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });
  await page.waitForTimeout(500);
  // Compute the canvas rect and the first row's y from geometry.
  const info = await page.evaluate(() => {
    const rect = document.getElementById('ink').getBoundingClientRect();
    const geoms = [...window.__lineae.editor.geometries.values()];
    const rows = geoms[0]?.rows ?? [];
    return {
      rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
      row0: rows[0] ? { y: rows[0].y, h: rows[0].h, d: rows[0].d, glyphs: rows[0].glyphs.map(g => ({ slot: g.slot, x: g.x, advance: g.advance, ch: String.fromCodePoint(g.slot) })) } : null,
      rowCount: rows.length,
    };
  });
  console.log(JSON.stringify(info, null, 1).slice(0, 2000));
  const { rect, row0 } = info;
  if (row0) {
    const y0 = rect.y + row0.y - row0.h - 8;
    const y1 = rect.y + row0.y + row0.d + 8;
    await page.screenshot({ path: OUT + '/line-1.png', clip: { x: rect.x - 4, y: y0, width: Math.min(rect.w + 8, 1400), height: y1 - y0 } });
  }

  // Type CJK at caret 11 (click at ~x=290 on the first line, then type).
  await page.mouse.click(rect.x + 290, rect.y + row0.y);
  await page.keyboard.type('原型测试');
  await page.waitForTimeout(1500);
  const info2 = await page.evaluate(() => {
    const rect = document.getElementById('ink').getBoundingClientRect();
    const geoms = [...window.__lineae.editor.geometries.values()];
    const rows = geoms[0]?.rows ?? [];
    return {
      rect: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
      rows: rows.map(r => ({ y: r.y, h: r.h, d: r.d, n: r.glyphs.length })),
      text: window.__lineae.editor.model.paragraphs[0].text,
    };
  });
  console.log('after type:', JSON.stringify(info2));
  const first = info2.rows[0];
  const y0b = info2.rect.y + first.y - first.h - 8;
  const y1b = info2.rect.y + first.y + first.d + 8;
  await page.screenshot({ path: OUT + '/line-2.png', clip: { x: info2.rect.x - 4, y: y0b, width: Math.min(info2.rect.w + 8, 1400), height: y1b - y0b } });
  await page.screenshot({ path: OUT + '/full-2.png' });
  await browser.close();
}

main().catch(e => { console.error('VISUAL FAIL', e); process.exit(1); });
