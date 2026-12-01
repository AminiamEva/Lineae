// Debug: trace transact internals during a burst.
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
    const origTransact = ed.transact.bind(ed);
    let n = 0;
    ed.transact = async (ops, sel) => {
      const id = ++n;
      try {
        const srcEdits = ops.map(op => ed.sourceEditForOp(op));
        console.log(`[t${id}] srcEdits=`, JSON.stringify(srcEdits));
        const ok = ed.model.transact(ops, sel);
        console.log(`[t${id}] model.transact=`, ok, 'sel=', JSON.stringify(ed.model.selection));
        if (!ok) return false;
        const ordered = srcEdits.map((e, i) => ({ ...e, i })).sort((a, b) => a.start - b.start);
        let shift = 0;
        for (const e of ordered) {
          ed.applySourceEdit(e.start + shift, e.end + shift, e.text);
          shift += e.text.length - (e.end - e.start);
        }
        const s = typeof sel === 'function' ? sel() : sel;
        if (s) ed.model.setSelection(s.anchor, s.head);
        console.log(`[t${id}] after sel=`, JSON.stringify(ed.model.selection), 'src=', JSON.stringify(ed.source.slice(65, 110)));
        return origTransact(ops, sel);
      } catch (err) {
        console.log(`[t${id}] THREW`, err.message);
        throw err;
      }
    };
  });
  await page.mouse.click(300, 130);
  await page.evaluate(() => console.log('[click sel]', JSON.stringify(window.__lineae.model.selection)));
  await page.keyboard.type('Hello');
  await page.waitForTimeout(800);
  await page.evaluate(() => console.log('[final]', JSON.stringify({
    sel: window.__lineae.model.selection,
    text: window.__lineae.model.paragraphs.map(p => p.text),
    bounds: window.__lineae.editor.srcBounds,
  })));
  await browser.close();
}
main().catch(e => { console.error('FAIL', e); process.exit(1); });
