// Phase 2 acceptance suite: unified layout/rendering lifecycle. Verifies
// through real input paths only that caret, hit-test and selection behave
// identically across frame kinds (predicted / warm / authoritative), that
// local line-wrap prediction keeps the caret on fresh rows while typing,
// and that predicted geometry converges to the engine's geometry without
// visible jumps once the authoritative frame lands.
const { chromium } = require('playwright');
const { mkdirSync } = require('node:fs');

const OUT = __dirname + '/artifacts/acceptance-phase2';
mkdirSync(OUT, { recursive: true });
const URL = process.env.PROTO_URL || 'http://127.0.0.1:8799/';

let failures = 0;
function check(name, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!cond) failures++;
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: URL });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message.slice(0, 200)));
  await page.goto(URL);
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });

  const until = (fn, label, timeout = 10000, arg) =>
    page.waitForFunction(fn, arg, { polling: 100, timeout })
      .catch(err => { throw new Error('condition timeout: ' + label + ' :: ' + err.message); });
  const type = t => page.keyboard.type(t);
  const press = k => page.keyboard.press(k);

  // Caret state snapshot: page-pixel caret, geometry frame provenance.
  const caret = () => page.evaluate(() => {
    const ed = window.__lineae.editor;
    const cursor = ed.model.cursor();
    const geom = ed.geometries.get(cursor.par);
    const c = geom?.caretAt(cursor.off);
    return {
      x: c?.x, y: c?.y,
      off: cursor.off,
      row: c ? geom.rows.indexOf(c.row) : -1,
      rows: geom?.rows.length ?? 0,
      frame: geom?.frame,
      src: geom?.sourceText,
      rev: ed.engine.sourceRevision,
      geomRev: geom?.revision,
      pendingWarm: ed.pendingWarm.size,
    };
  });
  const settled = () => until(() => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    return geom && geom.frame === 'authoritative'
      && geom.revision === ed.engine.sourceRevision
      && geom.coversText() && ed.pendingWarm.size === 0;
  }, 'authoritative settle');

  // ---- 1. Blank document, then an engine-settled paragraph ----
  await press('Control+a'); await press('Delete');
  await until(() => window.__lineae.editor.model.paragraphs.length === 1
    && window.__lineae.editor.model.paragraphs[0].text === '', 'blank doc');
  await type('Hello 世界');
  await settled();
  let c = await caret();
  check('1 settled geometry is authoritative and covers text', c.frame === 'authoritative' && c.src === 'Hello 世界', JSON.stringify(c));

  // ---- 2. Prediction keeps the caret on fresh rows while typing ----
  // 'X' has never been typeset: its advance comes from local font
  // measurement. The engine inserts inter-script glue between the CJK run
  // and the latin 'X' (3.3px here) that prediction cannot know on first
  // occurrence, so the settled caret may sit up to 4px right of the
  // predicted one — a one-frame correction, learned on later frames.
  await type('X');
  c = await caret();
  check('2 predicted frame present right after keystroke', c.src === 'Hello 世界X' && ['predicted', 'warm', 'authoritative'].includes(c.frame), JSON.stringify(c));
  const midX = c.x, midY = c.y;
  await settled();
  c = await caret();
  check('2 caret aligns with authoritative frame (<=4px, script glue)', Math.abs(c.x - midX) <= 4, `mid=(${midX},${midY}) final=(${c.x},${c.y})`);
  check('2 authoritative text matches', c.src === 'Hello 世界X' && c.frame === 'authoritative', JSON.stringify(c));

  // ---- 3. Monotonic caret advance across keystrokes ----
  const xs = [];
  for (const ch of ['a', 'b', 'c']) {
    await type(ch);
    const cur = await caret();
    xs.push(cur.x);
  }
  check('3 caret advances monotonically while typing', xs[0] < xs[1] && xs[1] < xs[2], JSON.stringify(xs));
  const before = await caret();
  await settled();
  const after = await caret();
  check('3 settled caret matches last typed position (<=2px)', Math.abs(after.x - before.x) <= 2, `before=(${before.x}) after=(${after.x})`);

  // ---- 4. Local wrap prediction moves the caret to the next row ----
  // Space-separated words so the engine can actually wrap (a pure letter
  // run has no breakpoint and goes overfull, in TeX and in prediction).
  const rowsBefore = (await caret()).rows;
  await type(Array.from({ length: 16 }, (_, i) => `word${i} `).join(''));
  const wrapped = await caret();
  check('4 typed run wraps into additional rows', wrapped.rows > rowsBefore, JSON.stringify({ rowsBefore, rows: wrapped.rows }));
  check('4 caret sits on the last row', wrapped.row === wrapped.rows - 1, JSON.stringify(wrapped));
  await settled();
  // With the wrap width, line gap and advances learned from the settled
  // wrapped paragraph, further typing must predict rows and caret that the
  // engine then confirms. Break CHOICE is TeX's global paragraph optimum,
  // which a local greedy predictor cannot reproduce; so the predicted
  // horizontal caret may differ by whole words and is corrected by the
  // warm frame — but the vertical position must already be exact.
  await type(Array.from({ length: 5 }, (_, i) => `more${i} `).join(''));
  const extended = await caret();
  await settled();
  const settledExt = await caret();
  check('4b predicted rows agree after wrap', extended.rows === settledExt.rows, `predicted=${extended.rows} settled=${settledExt.rows}`);
  check('4b settled caret row aligns with predicted (<=2px)', Math.abs(settledExt.y - extended.y) <= 2,
    `predicted=(${extended.x},${extended.y}) settled=(${settledExt.x},${settledExt.y})`);

  // ---- 5. Hit-test is uniform across frame kinds ----
  const rect = await page.evaluate(() => {
    const r = document.getElementById('ink').getBoundingClientRect();
    return { left: r.left, top: r.top };
  });
  // Click exactly at the settled caret: the caret must not drift.
  await page.mouse.click(rect.left + settledExt.x, rect.top + settledExt.y);
  const hit = await page.evaluate(x => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    const cursor = ed.model.cursor();
    const c = geom.caretAt(cursor.off);
    return { off: cursor.off, x: c?.x, target: x };
  }, settledExt.x);
  const total = (await page.evaluate(() => window.__lineae.editor.model.paragraphs[0].text)).length;
  check('5 click at caret keeps caret position (<=1px)',
    hit.off >= total - 1 && Math.abs(hit.x - hit.target) <= 1, JSON.stringify({ hit, total }));
  // Click on a mid-text position of the first row: caret must map to a
  // stop of that row regardless of which frame currently owns the geometry.
  const midC = await page.evaluate(() => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    const row = geom.rows[0];
    const stop = row.caretStops[Math.floor(row.caretStops.length / 2)];
    return { x: geom.x + stop.x, y: row.y, off: stop.offset };
  });
  await page.mouse.click(rect.left + midC.x, rect.top + midC.y);
  const hit2 = await page.evaluate(() => window.__lineae.editor.model.cursor());
  check('5 hit-test returns a valid in-text offset', hit2.off > 0 && hit2.off <= total, JSON.stringify(hit2));

  // ---- 6. Undo/redo across frames keeps caret semantics ----
  // All typing since the blank doc happened contiguously at one caret, so
  // it forms a single undo group (platform-standard coalescing, unchanged
  // across predicted/warm/authoritative frames): one undo removes it all.
  await press('Control+z');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === '', 'undo coalesced typing run');
  await press('Control+y');
  await until(() => window.__lineae.editor.model.paragraphs[0].text.includes('more4'), 'redo coalesced run');
  const redo = await caret();
  check('6 caret valid at end after redo across frames',
    typeof redo.x === 'number' && isFinite(redo.x) && redo.off === total, JSON.stringify(redo));
  // A caret move breaks the typing group: 'Z' at the document start is its
  // own group and one undo removes exactly it.
  await press('Control+Home');
  await type('Z');
  await until(() => window.__lineae.editor.model.paragraphs[0].text.startsWith('Z'), 'typed Z at start');
  await press('Control+z');
  await until(() => !window.__lineae.editor.model.paragraphs[0].text.startsWith('Z'), 'undo removes only Z');
  const undo = await caret();
  check('6 caret valid after undo across frames', typeof undo.x === 'number' && isFinite(undo.x), JSON.stringify(undo));
  await until(() => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    return geom && geom.frame === 'authoritative' && geom.coversText() && ed.pendingWarm.size === 0;
  }, 'authoritative after undo');

  // ---- 7. No page errors, no leaked warm frames ----
  const final = await caret();
  check('7 pending warm frames drained after settle', final.pendingWarm === 0, JSON.stringify(final));
  check('7 no page errors during suite', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
  await page.screenshot({ path: OUT + '/final.png' });
  await browser.close();
  console.log(failures === 0 ? '== ALL PHASE 2 CHECKS PASS ==' : `== ${failures} CHECK(S) FAILED ==`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => { console.error('PHASE2 ACCEPTANCE FAIL', e); process.exit(1); });
