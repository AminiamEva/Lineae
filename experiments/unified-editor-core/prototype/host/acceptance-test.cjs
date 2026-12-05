// Phase 1 acceptance suite (P1-d): all 14 features through real input
// paths only — keyboard, mouse, clipboard, CDP IME composition. No direct
// model mutation. Assertions poll concrete observable conditions; there
// are no arbitrary sleeps.
const { chromium } = require('playwright');
const { mkdirSync } = require('node:fs');

const OUT = __dirname + '/artifacts/acceptance';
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
  console.log('== boot ok ==');

  const st = () => page.evaluate(() => {
    const ed = window.__lineae.editor;
    return {
      text: ed.model.paragraphs.map(p => p.text),
      src: ed.source,
      sel: ed.model.selection,
      rev: ed.engine.sourceRevision,
      rows: [...ed.geometries.values()].map(g => g.rows.length),
      cursor: ed.model.cursor(),
    };
  });
  // Poll a concrete condition with a timeout. `arg` is passed through to
  // the condition (Node-side values are not visible inside it).
  const until = (fn, label, timeout = 8000, arg) =>
    page.waitForFunction(fn, arg, { polling: 100, timeout })
      .catch(err => { throw new Error('condition timeout: ' + label + ' :: ' + err.message); });
  // Real keyboard/mouse helpers.
  const type = t => page.keyboard.type(t);
  const press = k => page.keyboard.press(k);

  // ---- 1. Blank document (select all + delete through real keys) ----
  await press('Control+a'); await press('Delete');
  await until(() => window.__lineae.editor.model.paragraphs.length === 1 && window.__lineae.editor.model.paragraphs[0].text === '', 'blank doc');
  let s = await st();
  check('1 blank doc model empty', s.text.join('') === '', JSON.stringify(s.text));
  check('1 blank doc source body empty', /\\begin\{document\}\s*\\end\{document\}/.test(s.src.replace(/\s+/g, ' ')), '');

  // ---- 2. Latin + CJK input ----
  await type('Hello 世界');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'Hello 世界', 'latin+cjk model');
  s = await st();
  check('2 latin+cjk model', s.text[0] === 'Hello 世界', JSON.stringify(s.text));
  check('2 latin+cjk source sync', s.src.includes('Hello 世界'));

  // ---- 3. IME composition via CDP (real browser IME pipeline) ----
  // Note: replacementStart/replacementEnd must be omitted, not -1; this
  // Chromium's DevTools handler traps on negative optional values.
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: '原型', selectionStart: 2, selectionEnd: 2 });
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'Hello 世界原型', 'ime composition first');
  check('3 ime composition first update', (await st()).text[0] === 'Hello 世界原型');
  // Candidate change: composition replaced with new text (same session).
  await cdp.send('Input.imeSetComposition', { text: '测试', selectionStart: 2, selectionEnd: 2 });
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'Hello 世界测试', 'ime composition replace');
  check('3 ime candidate replace', (await st()).text[0] === 'Hello 世界测试');
  // Empty composition text cancels the session; the preview is removed.
  await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'Hello 世界', 'ime cancel');
  check('3 ime cancel removes preview', (await st()).text[0] === 'Hello 世界', JSON.stringify((await st()).text));
  // Commit: a real text insertion after the composition session ends.
  await cdp.send('Input.insertText', { text: '测试' });
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'Hello 世界测试', 'ime commit insert');
  s = await st();
  check('3 ime commit model', s.text[0] === 'Hello 世界测试', JSON.stringify(s.text));
  check('3 ime commit synced to source', s.src.includes('Hello 世界测试'));

  // ---- 4. Char and word delete ----
  await press('Backspace'); await press('Backspace');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'Hello 世界', 'char delete');
  check('4 char delete', (await st()).text[0] === 'Hello 世界');
  await press('Alt+Backspace');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'Hello ', 'word delete cjk');
  check('4 word delete (cjk run)', (await st()).text[0] === 'Hello ');
  await press('Home'); await press('Delete');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'ello ', 'forward delete');
  check('4 forward delete', (await st()).text[0] === 'ello ');

  // ---- 5. Paragraph split and merge ----
  await press('End'); // section 4 left the caret at offset 0
  await type('alpha'); await press('Enter'); await type('beta');
  await until(() => {
    const m = window.__lineae.editor.model.paragraphs;
    return m.length === 2 && m[0].text === 'ello alpha' && m[1].text === 'beta';
  }, 'split');
  s = await st();
  check('5 split model', s.text.length === 2 && s.text[0] === 'ello alpha' && s.text[1] === 'beta', JSON.stringify(s.text));
  check('5 split source paragraph break', s.src.includes('alpha\n\nbeta'));
  await press('Home'); // caret to start of par 2
  await press('Backspace'); // merge with par 1
  await until(() => window.__lineae.editor.model.paragraphs.length === 1
    && window.__lineae.editor.model.paragraphs[0].text === 'ello alphabeta', 'merge');
  s = await st();
  check('5 merge model', s.text[0] === 'ello alphabeta', JSON.stringify(s.text));
  check('5 merge source single paragraph', !s.src.includes('alpha\n\nbeta') && s.src.includes('alphabeta'));

  // ---- 6. Auto-wrap and cross-line editing ----
  await press('Control+a'); await press('Delete');
  const longLine = Array.from({ length: 40 }, (_, i) => `word${i} `).join('');
  await type(longLine);
  await until(() => {
    const ed = window.__lineae.editor;
    const g = [...ed.geometries.values()][0];
    return g && g.rows.length >= 2 && g.sourceText.length === ed.model.paragraphs[0].text.length;
  }, 'auto wrap rows>=2 on current text');
  s = await st();
  check('6 auto wrap produces >=2 rows', s.rows[0] >= 2, JSON.stringify(s.rows));
  const before = await page.evaluate(() => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    const cur = geom.caretAt(ed.model.cursor().off);
    return { off: ed.model.cursor().off, row: cur?.row?.lineIndex ?? -1 };
  });
  await press('ArrowUp'); // move to previous line from the end of line 2
  const afterUp = await page.evaluate(() => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    const cur = geom.caretAt(ed.model.cursor().off);
    return { off: ed.model.cursor().off, row: cur?.row?.lineIndex ?? -1 };
  });
  check('6 arrow-up crosses line', before.row > afterUp.row, `${JSON.stringify(before)} -> ${JSON.stringify(afterUp)}`);
  await press('ArrowDown');
  const afterDown = await page.evaluate(() => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    const cur = geom.caretAt(ed.model.cursor().off);
    return { off: ed.model.cursor().off, row: cur?.row?.lineIndex ?? -1 };
  });
  check('6 arrow-down returns line', afterDown.row === before.row, JSON.stringify(afterDown));
  await type('X'); // edit on line 2 after cross-line navigation
  await until(() => window.__lineae.editor.source.includes('X'), 'cross-line edit source');
  check('6 cross-line edit lands in source', (await st()).src.includes('X'));

  // ---- 7. Caret + arrow keys (offset precision) ----
  await press('Control+a'); await press('Delete');
  await type('abcdef');
  await press('Home');
  check('7 home -> offset 0', (await st()).cursor.off === 0);
  await press('ArrowRight'); await press('ArrowRight'); await press('ArrowRight');
  check('7 arrows -> offset 3', (await st()).cursor.off === 3);
  await press('End');
  check('7 end -> offset 6', (await st()).cursor.off === 6);
  await press('Control+a'); await press('Delete');

  // ---- 8. Mouse click and drag selection ----
  await type('1234567890');
  await until(() => window.__lineae.editor.source.includes('1234567890'), 'mouse test text');
  await until(() => {
    const ed = window.__lineae.editor;
    const g = [...ed.geometries.values()][0];
    return g && g.sourceText === '1234567890';
  }, 'mouse test geometry current');
  const stops = await page.evaluate(() => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    const canvas = document.getElementById('ink').getBoundingClientRect();
    const pageGeom = ed.renderer.pageGeom.find(g => g.page === 1);
    return {
      row: geom.rows[0],
      // Caret stops are paragraph-local; the paragraph's page-relative
      // left edge is geom.x.
      x0: canvas.x + pageGeom.x + geom.x,
      y: canvas.y + pageGeom.y + geom.rows[0].y,
    };
  });
  const stopX = off => {
    const found = stops.row.caretStops.find(c => c.offset === off);
    if (!found) throw new Error('no stop at ' + off);
    return stops.x0 + found.x;
  };
  await page.mouse.click(stopX(4), stops.y);
  await until(() => window.__lineae.editor.model.cursor().off === 4, 'mouse click caret');
  check('8 mouse click sets caret', (await st()).cursor.off === 4);
  await page.mouse.move(stopX(4), stops.y);
  await page.mouse.down();
  await page.mouse.move(stopX(8), stops.y, { steps: 5 });
  await page.mouse.up();
  await until(() => {
    const sel = window.__lineae.editor.model.selection;
    return sel.anchor.off === 4 && sel.head.off === 8;
  }, 'mouse drag selection');
  check('8 mouse drag selects [4,8)', (await st()).sel.anchor.off === 4 && (await st()).sel.head.off === 8);

  // ---- 9. Cross-paragraph select-delete ----
  await press('Control+a'); await press('Delete');
  await type('AAAA BBBB'); await press('Enter'); await type('CCCC DDDD');
  await until(() => {
    const ed = window.__lineae.editor;
    if (ed.model.paragraphs.length !== 2) return false;
    // Geometry must be current for both paragraphs, not just present: a
    // stale page dl could build rows from an older source text.
    return ed.model.paragraphs.every(p => {
      const g = ed.geometries.get(p.id);
      if (!g || g.sourceText !== p.text || !g.rows.length) return false;
      const stops = g.rows[0].caretStops;
      return stops.length && stops[stops.length - 1].offset === p.text.length;
    });
  }, 'two paragraphs with current geometry');
  // Caret at end of par2. Move up to par1's end, extend back down to
  // par2's end (same x -> same offset), then shrink five chars left:
  // selection [(par1,9), (par2,4)) = '\n\nCCCC'.
  await press('ArrowUp');
  await press('Shift+ArrowDown');
  await press('Shift+ArrowLeft'); await press('Shift+ArrowLeft');
  await press('Shift+ArrowLeft'); await press('Shift+ArrowLeft'); await press('Shift+ArrowLeft');
  const selBefore = await st();
  check('9 selection spans paragraphs',
    selBefore.sel.anchor.par !== selBefore.sel.head.par, JSON.stringify(selBefore.sel));
  const selOk = await page.evaluate(() => {
    const ed = window.__lineae.editor;
    const { anchor, head } = ed.model.selection;
    return ed.model.parIndex(anchor.par) === 0 && anchor.off === 9
      && ed.model.parIndex(head.par) === 1 && head.off === 4;
  });
  check('9 selection range', selOk, JSON.stringify(selBefore.sel));
  await press('Delete');
  await until(() => window.__lineae.editor.model.paragraphs.length === 1
    && window.__lineae.editor.model.paragraphs[0].text === 'AAAA BBBB DDDD', 'cross-par delete merges');
  s = await st();
  check('9 cross-paragraph select-delete', s.text[0] === 'AAAA BBBB DDDD', JSON.stringify(s.text));

  // ---- 10. Copy, cut, paste ----
  await press('Control+a'); await press('Delete');
  await type('copy me');
  await press('Home');
  await press('Shift+ArrowRight'); await press('Shift+ArrowRight'); await press('Shift+ArrowRight'); await press('Shift+ArrowRight'); // 'copy'
  await press('Control+c');
  await press('End');
  await type(' ');
  await press('Control+v');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'copy me copy', 'paste');
  check('10 copy+paste', (await st()).text[0] === 'copy me copy', JSON.stringify((await st()).text));
  await press('Home');
  await press('Shift+ArrowRight'); await press('Shift+ArrowRight'); await press('Shift+ArrowRight'); await press('Shift+ArrowRight');
  await press('Control+x');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === ' me copy', 'cut');
  check('10 cut', (await st()).text[0] === ' me copy');
  await press('End');
  await type(' ');
  await press('Control+v');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === ' me copy copy', 'paste after cut');
  check('10 cut+paste moves text', (await st()).text[0] === ' me copy copy');

  // ---- 11. Undo / redo chain + typing coalescing ----
  await type('ONE');
  await until(() => window.__lineae.editor.model.paragraphs[0].text.endsWith('ONE'), 'typed ONE');
  await press('Home');
  await type('X'); // non-adjacent edit: separate undo group
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'X me copy copyONE', 'typed X');
  await press('Control+z');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === ' me copy copyONE', 'undo X');
  check('11 undo removes X', (await st()).text[0] === ' me copy copyONE');
  await press('Control+z');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === ' me copy copy', 'undo ONE');
  check('11 undo removes ONE', (await st()).text[0] === ' me copy copy');
  await press('Control+y');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === ' me copy copyONE', 'redo ONE');
  await press('Control+y');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'X me copy copyONE', 'redo X');
  check('11 redo restores both', (await st()).text[0] === 'X me copy copyONE');
  check('11 source synced through undo/redo', (await st()).src.includes('X me copy copyONE'));
  // Continuous typing at one caret forms a single undo group (platform
  // behavior): one undo removes the whole run.
  await press('End');
  await type('TWOTHREE');
  await until(() => window.__lineae.editor.model.paragraphs[0].text.endsWith('TWOTHREE'), 'typed for coalescing');
  await press('Control+z');
  await until(() => window.__lineae.editor.model.paragraphs[0].text === 'X me copy copyONE', 'undo coalesced run');
  check('11 continuous typing coalesces into one undo group', (await st()).text[0] === 'X me copy copyONE');
  await press('Control+y');
  await until(() => window.__lineae.editor.model.paragraphs[0].text.endsWith('TWOTHREE'), 'redo coalesced run');
  check('11 redo coalesced run', (await st()).text[0] === 'X me copy copyONETWOTHREE');

  // ---- 12. LaTeX source sync with escaping ----
  await press('Control+a'); await press('Delete');
  await type('a#b_c');
  await until(() => window.__lineae.editor.source.includes('a\\#b\\_c'), 'escaped source');
  s = await st();
  check('12 special chars escaped in source', s.src.includes('a\\#b\\_c'), '');
  check('12 model keeps literal text', s.text[0] === 'a#b_c', JSON.stringify(s.text));

  // ---- 13. Save and reopen ----
  await page.click('#btn-save');
  await until(() => document.getElementById('status').textContent === 'saved', 'save status');
  await page.click('#btn-reload');
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });
  s = await st();
  check('13 reopen restores text', s.text[0] === 'a#b_c', JSON.stringify(s.text));
  check('13 reopen source intact', s.src.includes('a\\#b\\_c'));

  // ---- 14. Async native layout updates (no full recompile per input) ----
  await page.mouse.click(300, 130);
  const revBefore = (await st()).rev;
  await type('Z');
  await until(v => window.__lineae.editor.engine.sourceRevision > v, 'edit revision bump', 8000, revBefore);
  await until(() => {
    const ed = window.__lineae.editor;
    const geom = [...ed.geometries.values()][0];
    return geom && geom.frame !== 'predicted'
      && geom.revision === ed.engine.sourceRevision && geom.sourceText.includes('Z');
  }, 'authoritative geometry for edit');
  s = await st();
  check('14 warm/authoritative geometry applied', s.rows.length > 0 && (await st()).src.includes('Z'));
  const metrics = await page.evaluate(() => window.__lineae.metricsJson());
  const m = JSON.parse(metrics);
  const editLat = m.filter(x => x.kind === 'edit' && !x.error).map(x => x.t1 - x.t0);
  if (editLat.length) {
    const sorted = [...editLat].sort((a, b) => a - b);
    const p = q => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
    console.log(`edit latency ms: n=${editLat.length} p50=${p(0.5).toFixed(1)} p95=${p(0.95).toFixed(1)} p99=${p(0.99).toFixed(1)} max=${sorted[sorted.length - 1].toFixed(1)}`);
  }
  check('14 no page errors during suite', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
  await page.screenshot({ path: OUT + '/final.png' });
  await browser.close();
  console.log(failures === 0 ? '== ALL ACCEPTANCE CHECKS PASS ==' : `== ${failures} CHECK(S) FAILED ==`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => { console.error('ACCEPTANCE FAIL', e); process.exit(1); });
