// Phase 1 smoke test: boot, first paint, type Latin+CJK, backspace,
// arrows, undo/redo, paragraph split, source sync, save/reopen.
// Uses only real input paths (clicks, keyboard, clipboard).
const { chromium } = require('playwright');
const { mkdirSync } = require('node:fs');

const OUT = __dirname + '/artifacts/smoke';
mkdirSync(OUT, { recursive: true });
const URL = process.env.PROTO_URL || 'http://127.0.0.1:8799/';

function check(name, cond, detail = '') {
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!cond) process.exitCode = 1;
}

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 300)));
  await page.goto(URL);
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });
  check('boot to ready', true);
  const state = () => page.evaluate(() => ({
    sel: window.__lineae.editor.model.selection,
    text: window.__lineae.editor.model.paragraphs.map(p => p.text),
    src: window.__lineae.editor.source,
    bounds: window.__lineae.editor.srcBounds,
    status: document.getElementById('status').textContent,
  }));

  let s = await state();
  check('initial model has body text', s.text[0].startsWith('The quick brown fox'));
  check('source has preamble', s.src.includes('\\begin{document}'));
  await page.screenshot({ path: OUT + '/step-1-boot.png' });

  // Click mid-text (inside the page) and type Latin + CJK.
  await page.mouse.click(300, 130);
  await page.keyboard.type('Hello原型测试');
  await page.waitForTimeout(1200);
  s = await state();
  check('typed text in model', s.text[0] === 'The quick bHello原型测试rown fox jumps over the lazy dog. Lineae is a lossless LaTeX editor.', JSON.stringify(s.text[0].slice(0, 30)));
  check('typed text in source mirror', s.src.includes('Hello原型测试'));
  check('caret after typed text', s.sel.head.off === 20, JSON.stringify(s.sel));
  const byteDelta = Buffer.byteLength('Hello原型测试');
  check('bounds shifted by typed byte length', s.bounds[0].end - s.bounds[0].start === 80 + byteDelta, JSON.stringify(s.bounds));
  await page.screenshot({ path: OUT + '/step-2-typed.png' });

  // Backspace removes one CJK char.
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(800);
  s = await state();
  check('backspace removed 试', s.text[0].includes('Hello原型测rown'), JSON.stringify(s.text[0].slice(0, 30)));
  check('backspace synced to source', s.src.includes('Hello原型测rown'));

  // ArrowLeft + X insertion.
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('X');
  await page.waitForTimeout(800);
  s = await state();
  check('X inserted before 测', s.text[0].includes('原型X测rown'), JSON.stringify(s.text[0].slice(0, 32)));

  // Undo X, redo X.
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(600);
  s = await state();
  check('undo removed X', s.text[0].includes('原型测rown') && !s.text[0].includes('X测'), JSON.stringify(s.text[0].slice(0, 32)));
  await page.keyboard.press('Control+y');
  await page.waitForTimeout(600);
  s = await state();
  check('redo restored X', s.text[0].includes('原型X测rown'), JSON.stringify(s.text[0].slice(0, 32)));
  check('source matches model after undo/redo', s.src.includes('原型X测rown'));

  // Enter splits the paragraph.
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  s = await state();
  check('enter split paragraph', s.text.length === 2, JSON.stringify(s.text));
  check('source has paragraph break', s.src.includes('原型X\n\n测rown'), JSON.stringify(s.src.slice(s.src.indexOf('Hello'), s.src.indexOf('Hello') + 30)));

  // Ctrl+A replaces everything (single paragraph now: select all, type).
  await page.keyboard.press('Control+a');
  await page.keyboard.type('fresh start');
  await page.waitForTimeout(900);
  s = await state();
  check('select-all replace', s.text.join('\n') === 'fresh start', JSON.stringify(s.text));
  check('source after replace', s.src.includes('fresh start'));

  const metrics = await page.evaluate(() => window.__lineae.metricsJson());
  console.log('metrics:', metrics.slice(0, 500));

  // Save and reopen.
  await page.click('#btn-save');
  await page.waitForTimeout(300);
  await page.click('#btn-reload');
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });
  s = await state();
  check('reopen restores saved text', s.text.join('\n') === 'fresh start', JSON.stringify(s.text));

  await page.screenshot({ path: OUT + '/step-3-final.png' });
  await browser.close();
}

main().catch(e => { console.error('SMOKE FAIL', e); process.exit(1); });
