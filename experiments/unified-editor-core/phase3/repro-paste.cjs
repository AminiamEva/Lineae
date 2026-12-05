// Repro of the known Phase 3 paste/undo/redo divergence
// (docs/03-kernel-reuse-guide.md §已知限制). Sequence: type, select-all
// delete, retype, split, move caret into par 1, cross-paragraph delete,
// undo (composite rebuild -> set_document), redo, select-all/copy/End/
// Enter/paste, 12x CJK burst.
//
// Observed failure: after the redo the engine's source has lost the '\'
// of '\end{document}'; every subsequent spans reply reports the trailer
// line "end{document}\n" as a Body paragraph, reconcileSpans can never
// match the model again (bodyParIds stays []), LayoutUpdates arrive with
// no pages_changed, and the burst paragraph never receives authoritative
// geometry (its rows stay synthesized, coversText() false) so the
// settle gate below fails.
//
// The byte-accurate span dump at the end makes the divergence visible:
// engine spans contain a Body unit whose text is exactly "end{document}\n".
//
// Usage: node experiments/unified-editor-core/phase3/repro-paste.cjs
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');

const PORT = 8931;
const PROTOTYPE = __dirname + '/../prototype';

(async () => {
  const hostProc = spawn(process.execPath, ['host/proto-host.cjs'], {
    cwd: PROTOTYPE, detached: true,
    env: { ...process.env, PROTO_PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((done, fail) => {
    let buf = '';
    hostProc.stdout.on('data', d => {
      buf += d;
      if (buf.includes('listening on')) done();
    });
    hostProc.on('exit', c => fail(new Error('host exited: ' + c)));
    setTimeout(() => fail(new Error('boot timeout')), 30000);
  });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${PORT}` });
  const page = await context.newPage();
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 300)));
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });

  const settle = () => page.waitForFunction(() => {
    const ed = window.__lineae.editor;
    return ed.model.paragraphs.every(p => {
      const g = ed.geometries.get(p.id);
      return g && g.frame === 'authoritative'
        && g.revision === ed.engine.sourceRevision
        && g.sourceText === p.text
        && g.coversText();
    }) && ed.pendingWarm.size === 0;
  }, null, { timeout: 30000 });

  const dump = () => page.evaluate(() => {
    const ed = window.__lineae.editor;
    // Span ranges are UTF-8 byte offsets; slice in byte space or CJK text
    // shifts every decoded range.
    const byteSlice = (s, a, b) => {
      const bytes = new TextEncoder().encode(s);
      return new TextDecoder().decode(bytes.slice(a, b));
    };
    return {
      sourceRevision: ed.engine.sourceRevision,
      pendingWarm: [...ed.pendingWarm.entries()].map(([k, v]) => ({ k, rev: v.versions?.source_revision, lines: v.dl?.lines?.length })),
      bodyParIds: ed.bodyParIds,
      source: ed.source,
      srcBounds: ed.srcBounds,
      spans: ed.engine.spans.map(s => ({
        kind: s.kind, id: s.id, range: s.range,
        text: byteSlice(ed.source, s.range.start, s.range.end),
      })),
      pars: ed.model.paragraphs.map(p => {
        const g = ed.geometries.get(p.id);
        return {
          id: p.id, text: p.text,
          has: !!g, frame: g?.frame ?? null, rows: g?.rows.length ?? null,
          gText: g?.sourceText ?? null, rev: g?.revision ?? null,
          covers: g ? g.coversText() : null,
        };
      }),
    };
  });

  // blank doc
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => {
    const m = window.__lineae.editor.model.paragraphs;
    return m.length === 1 && m[0].text === '';
  }, null, { timeout: 10000 });

  // type, settle
  await page.keyboard.insertText('abc def');
  console.log('after type settle:');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL'); }
  console.log(JSON.stringify(await dump(), null, 1));

  // copy all, Enter, paste
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  console.log('after select-all delete settle:');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL'); }
  console.log(JSON.stringify(await dump(), null, 1));

  // Mirror compare.cjs steps 4-7: split, cross-paragraph delete, undo, redo.
  await page.keyboard.insertText('abc def');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL type2'); }
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('xyz');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL split'); }
  // compare.cjs moves the caret up into par 1 before the delete.
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Backspace');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL delete'); }
  console.log('after cross-paragraph delete:', JSON.stringify(await dump(), null, 1));
  await page.keyboard.press('Control+z');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL undo'); }
  await page.keyboard.press('Control+y');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL redo'); }
  console.log('after redo:', JSON.stringify(await dump(), null, 1));

  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  console.log('after paste settle:');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL'); }
  console.log(JSON.stringify(await dump(), null, 1));

  // typing burst: 12 x CJK char
  for (let i = 0; i < 12; i++) await page.keyboard.insertText('行');
  console.log('after burst settle:');
  try { await settle(); } catch (e) { console.log('SETTLE FAIL'); }
  console.log(JSON.stringify(await dump(), null, 1));

  await browser.close();
  try { process.kill(-hostProc.pid, 'SIGTERM'); } catch {}
})().catch(e => { console.error('REPRO FAIL', e); process.exit(1); });
