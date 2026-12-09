// Probe: how rtex numbers dl-line `par` fields and Body spans when the
// model contains empty paragraphs at leading/trailing/interior positions.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');

const PORT = 8932;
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } });
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });

  const dump = (label) => page.evaluate((label) => {
    const ed = window.__lineae.editor;
    const dl = ed.engine.pages.get(1)?.dl;
    const dec = (s) => {
      try { return decodeURIComponent(escape(s)); } catch { return s; }
    };
    return {
      label,
      model: ed.model.paragraphs.map(p => p.text),
      source: ed.source,
      srcBounds: ed.srcBounds,
      bodyParIds: ed.bodyParIds,
      spans: ed.engine.spans.map(s => ({
        kind: s.kind, id: s.id, range: s.range,
        text: JSON.stringify(dec(ed.source.slice(s.range.start, s.range.end))),
      })),
      lines: (dl?.lines ?? []).map(l => ({
        par: l.par, x: l.x, y: l.y, items: (l.items ?? []).slice(0, 3),
      })),
      placements: [...ed.engine.placements.entries()].map(([k, v]) => ({ k, par_id: v.par_id })),
      geoms: [...ed.geometries.entries()].map(([id, g]) => ({
        id, frame: g.frame, rows: g.rows.length, covers: g.coversText(),
        gText: g.sourceText,
      })),
    };
  }, label);

  const settle = () => page.waitForFunction(() => {
    const ed = window.__lineae.editor;
    return ed.model.paragraphs.every(p => {
      const g = ed.geometries.get(p.id);
      return g && g.frame === 'authoritative' && g.revision === ed.engine.sourceRevision;
    }) && ed.pendingWarm.size === 0;
  }, null, { timeout: 20000 });

  // blank doc
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => window.__lineae.editor.model.paragraphs.length === 1, null, { timeout: 10000 });

  // Shape A: leading empty par + text par  ['', '行行']
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('行行');
  try { await settle(); } catch {}
  console.log(JSON.stringify(await dump('A: leading empty [\'\', \'行行\']'), null, 1));

  // Shape B: text par + trailing empty par  ['abc', '']
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  await page.keyboard.insertText('abc');
  await page.keyboard.press('Enter');
  try { await settle(); } catch {}
  console.log(JSON.stringify(await dump('B: trailing empty [\'abc\', \'\']'), null, 1));

  // Shape C: interior empty par  ['a', '', 'b']
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(300);
  await page.keyboard.insertText('a');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('b');
  try { await settle(); } catch {}
  console.log(JSON.stringify(await dump('C: interior empty [\'a\', \'\', \'b\']'), null, 1));

  await browser.close();
  try { process.kill(-hostProc.pid, 'SIGTERM'); } catch {}
})().catch(e => { console.error('PROBE FAIL', e); process.exit(1); });
