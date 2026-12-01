// Focused probe: type 4 CJK chars one keystroke at a time and compare
// model text / source mirror / engine display-list glyphs at each step.
const { chromium } = require('playwright');

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('console', m => { if (m.text().startsWith('EDIT-REPLY') || m.type() === 'warning' || m.type() === 'error') console.log('[c]', m.text().slice(0, 300)); });
  await page.goto('http://127.0.0.1:8799/');
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });

  const snap = (label) => page.evaluate((label) => {
    const ed = window.__lineae.editor;
    const dl = ed.engine.pages.get(1)?.dl;
    const slots = (dl?.lines ?? []).flatMap(l => (l.items ?? []).filter(i => i[0] === 'g').map(i => i[2]));
    const cjk = slots.map(s => String.fromCodePoint(s)).filter(ch => /[\u4e00-\u9fff]/.test(ch));
    return {
      model: ed.model.paragraphs[0].text,
      srcHas: ed.source.includes('原型测试'),
      engineRev: ed.engine.sourceRevision,
      spans: ed.engine.spans.length,
      glyphCount: slots.length,
      cjkGlyphs: cjk,
    };
  }, label).then(r => console.log(label, JSON.stringify(r)));

  await page.mouse.click(300, 130);
  await page.evaluate(() => {
    window.__dbg = { msgs: [] };
    const ed = window.__lineae.editor;
    const orig = ed.engine.edit.bind(ed.engine);
    ed.engine.edit = async (start, end, text) => {
      const r = await orig(start, end, text);
      console.log('EDIT-REPLY', JSON.stringify({ start, end, text, result: r.result }));
      return r;
    };
    ed.session.ws.addEventListener('message', ev => {
      try {
        const m = JSON.parse(ev.data);
        const rec = { t: performance.now() | 0, k: m.payload?.event ?? m.payload?.reply ?? m.type, rev: m.payload?.versions?.source_revision ?? m.payload?.result?.source_revision, pages: m.payload?.pages_changed?.length };
        if (rec.k === 'error' || rec.k === 'SessionFailure' || rec.k === 'rtex-raw') rec.body = JSON.stringify(m).slice(0, 400);
        window.__dbg.msgs.push(rec);
      } catch {}
    });
  });
  for (const ch of ['原', '型', '测', '试']) {
    await page.keyboard.type(ch);
    await page.waitForTimeout(900);
    await snap(`after ${ch}`);
  }
  await page.waitForTimeout(2000);
  await snap('settled');
  const dbg = await page.evaluate(() => window.__dbg.msgs);
  console.log('WS MSGS:', JSON.stringify(dbg.slice(-24)));
  await browser.close();
}

main().catch(e => { console.error('FAIL', e); process.exit(1); });
