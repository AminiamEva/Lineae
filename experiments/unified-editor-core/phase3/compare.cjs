// Phase 3 comparison harness: runs one canonical editing sequence against
// one target editor through real input paths only and records a common
// measurement schema. Targets:
//   baseline   - main's web editor (dual-plane hybrid), served statically
//   prototype  - the unified-editor-core kernel (spawns its rtex host)
// Usage: node phase3/compare.cjs <baseline|prototype> [runIndex]
// Output: phase3/artifacts/<target>/run-<n>/measurements.jsonl + screenshots.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { spawn } = require('node:child_process');
const { mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync } = require('node:fs');
const { readFile, mkdir } = require('node:fs/promises');
const { resolve, extname, join } = require('node:path');

const TARGET = process.argv[2];
const RUN = Number(process.argv[3] || 1);
if (!['baseline', 'prototype'].includes(TARGET)) {
  console.error('usage: node phase3/compare.cjs <baseline|prototype> [runIndex]');
  process.exit(2);
}

const PHASE3 = __dirname;
const REPO = resolve(PHASE3, '..', '..', '..');
const PROTOTYPE = resolve(PHASE3, '..', 'prototype');
const OUT = join(PHASE3, 'artifacts', TARGET, `run-${RUN}`);
mkdirSync(OUT, { recursive: true });

const measurements = [];
const record = (kind, fields) => {
  measurements.push({ t: Date.now(), kind, ...fields });
  console.log(`${kind.padEnd(16)} ${JSON.stringify(fields)}`);
};

const statCpu = pid => {
  try {
    const s = readFileSync(`/proc/${pid}/stat`, 'utf8');
    const rest = s.slice(s.lastIndexOf(')') + 2).split(' ');
    return Number(rest[11]) + Number(rest[12]);
  } catch { return null; }
};
// All live descendants of pid (rtex compile passes may fork).
const descendants = pid => {
  const out = new Set();
  const walk = p => {
    for (const e of readdirSync('/proc')) {
      if (!/^\d+$/.test(e)) continue;
      try {
        const stat = readFileSync(`/proc/${e}/stat`, 'utf8');
        const m = stat.match(/^(\d+) \([^)]*\) [A-Za-z] (\d+)/);
        if (m && Number(m[2]) === p) { out.add(Number(e)); walk(Number(e)); }
      } catch {}
    }
  };
  walk(pid);
  return [...out];
};
const cpuTicks = pids => pids.map(statCpu).filter(x => x != null).reduce((a, b) => a + b, 0);
const cpuSnapshot = pids => ({ t: Date.now(), ticks: cpuTicks(pids) });

const CLK_TCK = 100; // Linux USER_HZ

async function settle(page) {
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function memoryMetrics(cdp) {
  const m = await cdp.send('Performance.getMetrics');
  const get = n => m.metrics.find(x => x.name === n)?.value ?? null;
  return {
    JSHeapUsed: get('JSHeapUsedSize'), JSHeapTotal: get('JSHeapTotalSize'),
    Nodes: get('Nodes'), Documents: get('Documents'),
    LayoutCount: get('LayoutCount'), RecalcStyleCount: get('RecalcStyleCount'),
    TaskDuration: get('TaskDuration'), ScriptDuration: get('ScriptDuration'),
  };
}

const percentiles = values => {
  const sorted = [...values].filter(v => v != null).sort((a, b) => a - b);
  const p = q => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : null;
  return { n: sorted.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: sorted[sorted.length - 1] ?? null };
};

let server = null, hostProc = null, origin = null, hostPid = null;

async function main() {
  if (TARGET === 'baseline') {
    const root = resolve(REPO, 'apps/web');
    server = createServer(async (req, res) => {
      const path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
      if (!path.startsWith(root)) { res.writeHead(403).end(); return; }
      try {
        const data = await readFile(path);
        res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.otf': 'font/otf' })[extname(path)] ?? 'application/octet-stream');
        res.end(data);
      } catch { res.writeHead(404).end(); }
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    origin = 'http://127.0.0.1:' + server.address().port + '/';
  } else {
    const port = 8910 + RUN;
    hostProc = spawn(process.execPath, ['host/proto-host.cjs'], {
      cwd: PROTOTYPE, detached: true,
      env: { ...process.env, PROTO_PORT: String(port) },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    hostPid = hostProc.pid;
    await new Promise((done, fail) => {
      let buf = '';
      hostProc.stdout.on('data', d => {
        buf += d;
        if (buf.includes('listening on')) done();
      });
      hostProc.on('exit', c => fail(new Error('proto host exited early: ' + c)));
      setTimeout(() => fail(new Error('proto host boot timeout')), 30000);
    });
    origin = `http://127.0.0.1:${port}/`;
  }

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', e => pageErrors.push(e.message.slice(0, 200)));
  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');

  // ---- target-specific helpers ----
  let blankDoc, caretSnapshot, stabilityProbe, inputLatency, wrapSnapshot, settleTarget, redoKeys;
  if (TARGET === 'baseline') {
    const settleAfterImport = () => page.waitForFunction(() => {
      const paper = document.querySelector('.document-page');
      const editor = document.querySelector('.ProseMirror')?.editor;
      return Boolean(paper?.dataset.pageCount) && !paper.dataset.paginationMeasuring && editor?.state?.doc?.childCount;
    }, null, { timeout: 120000 });
    blankDoc = async () => {
      const buffer = Buffer.from('\\documentclass{article}\n\\begin{document}\n\n\\end{document}\n');
      await page.locator('input[type=file]').setInputFiles({ name: 'blank.tex', mimeType: 'text/plain', buffer });
      await page.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')), null, { timeout: 120000 });
      await settleAfterImport();
      await page.locator('.ProseMirror').click();
    };
    caretSnapshot = () => page.evaluate(() => {
      const caret = document.querySelector('.document-caret');
      const painted = caret && !caret.hidden ? caret.getBoundingClientRect() : null;
      const sel = document.getSelection();
      let native = null;
      if (sel?.rangeCount) {
        const r = sel.getRangeAt(0).cloneRange();
        r.collapse(sel.direction === 'backward');
        const b = r.getBoundingClientRect();
        native = { left: b.left, top: b.top };
      }
      const glide = caret?.getAnimations().some(a => a.id === 'lineae-caret-glide');
      return { painted: painted ? { left: painted.left, top: painted.top } : null, native, glide };
    });
    stabilityProbe = (text) => page.evaluate(async (text) => {
      const find = () => {
        const walker = document.createTreeWalker(document.querySelector('.ProseMirror'), NodeFilter.SHOW_TEXT);
        let node, last = null;
        while ((node = walker.nextNode())) if (node.data.includes(text)) last = node;
        return last;
      };
      const node = find();
      if (!node) return { found: false };
      const idx = node.data.lastIndexOf(text);
      const range = document.createRange();
      range.setStart(node, idx);
      range.setEnd(node, idx + text.length);
      const start = range.getBoundingClientRect();
      let maxDx = 0, maxDy = 0;
      const t0 = performance.now();
      while (performance.now() - t0 < 2500) {
        await new Promise(r => requestAnimationFrame(r));
        const now = range.getBoundingClientRect();
        maxDx = Math.max(maxDx, Math.abs(now.left - start.left));
        maxDy = Math.max(maxDy, Math.abs(now.top - start.top));
      }
      return { found: true, maxDx, maxDy };
    }, text);
    inputLatency = async (text) => {
      await page.evaluate((text) => {
        const editor = document.querySelector('.ProseMirror')?.editor;
        const before = editor?.state?.doc?.textContent ?? '';
        const t0 = performance.now();
        window.__latencySample = new Promise(resolve => {
          let paintedAt = null, settledAt = null;
          const tick = () => {
            const now = performance.now();
            if (paintedAt === null) {
              const dom = document.querySelector('.ProseMirror')?.textContent ?? '';
              if (dom.length > before.length) paintedAt = now - t0;
            }
            if (settledAt === null) {
              const state = editor?.state?.doc?.textContent ?? '';
              if (state.endsWith(before + text)) settledAt = now - t0;
            }
            if ((paintedAt !== null && settledAt !== null) || now - t0 > 3000) resolve({ paintedAt, settledAt });
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      }, text);
      await page.keyboard.insertText(text);
      return page.evaluate(() => window.__latencySample);
    };
    wrapSnapshot = () => page.evaluate(() => {
      const pm = document.querySelector('.ProseMirror');
      const caret = document.querySelector('.document-caret');
      return {
        contentH: pm?.getBoundingClientRect().height ?? null,
        caretTop: caret && !caret.hidden ? caret.getBoundingClientRect().top : null,
      };
    });
    settleTarget = () => settle(page);
    redoKeys = 'Control+Shift+z';
  } else {
    blankDoc = async () => {
      await page.waitForFunction(() => window.__lineae?.editor?.ready === true, null, { timeout: 90000 });
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Delete');
      await page.waitForFunction(() => {
        const m = window.__lineae.editor.model.paragraphs;
        return m.length === 1 && m[0].text === '';
      }, null, { timeout: 10000 });
    };
    caretSnapshot = () => page.evaluate(() => {
      const ed = window.__lineae.editor;
      const cursor = ed.model.cursor();
      const geom = ed.geometries.get(cursor.par);
      const c = geom?.caretAt(cursor.off);
      return {
        painted: c ? { x: c.x, y: c.y } : null,
        off: cursor.off,
        frame: geom?.frame ?? null,
        rev: ed.engine.sourceRevision,
      };
    });
    stabilityProbe = () => page.evaluate(async () => {
      const ed = window.__lineae.editor;
      const geom0 = ed.geometries.get(ed.model.cursor().par);
      const start = geom0?.caretAt(ed.model.cursor().off);
      if (!start) return { found: false };
      let maxDx = 0, maxDy = 0;
      const t0 = performance.now();
      while (performance.now() - t0 < 2500) {
        await new Promise(r => requestAnimationFrame(r));
        const geom = ed.geometries.get(ed.model.cursor().par);
        const now = geom?.caretAt(ed.model.cursor().off);
        if (!now) continue;
        maxDx = Math.max(maxDx, Math.abs(now.x - start.x));
        maxDy = Math.max(maxDy, Math.abs(now.y - start.y));
      }
      return { found: true, maxDx, maxDy };
    });
    inputLatency = async (text) => {
      await page.evaluate((text) => {
        const ed = window.__lineae.editor;
        const before = ed.model.paragraphs.map(p => p.text).join('\n');
        const t0 = performance.now();
        window.__latencySample = new Promise(resolve => {
          let paintedAt = null, authoritativeAt = null;
          const tick = () => {
            const now = performance.now();
            if (paintedAt === null) {
              const cur = ed.model.paragraphs.map(p => p.text).join('\n');
              if (cur === before + text) paintedAt = now - t0;
            }
            if (authoritativeAt === null) {
              const parId = ed.model.cursor().par;
              const geom = ed.geometries.get(parId);
              const par = ed.model.par(parId);
              const authoritative = geom?.frame === 'authoritative'
                && geom.sourceText === par?.text
                && geom.revision === ed.engine.sourceRevision;
              if (authoritative) authoritativeAt = now - t0;
            }
            if ((paintedAt !== null && authoritativeAt !== null) || now - t0 > 5000) {
              resolve({ paintedAt, authoritativeAt });
            } else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      }, text);
      await page.keyboard.insertText(text);
      return page.evaluate(() => window.__latencySample);
    };
    wrapSnapshot = () => page.evaluate(() => {
      const ed = window.__lineae.editor;
      const cursor = ed.model.cursor();
      const geom = ed.geometries.get(cursor.par);
      const c = geom?.caretAt(cursor.off);
      return {
        rows: geom?.rows.length ?? null,
        frame: geom?.frame ?? null,
        caretX: c?.x ?? null, caretY: c?.y ?? null,
        par: cursor.par,
      };
    });
    settleTarget = async () => {
      try {
        await page.waitForFunction(() => {
          const ed = window.__lineae.editor;
          // Every model paragraph — including empty ones — must hold an
          // authoritative geometry covering its text for the current revision.
          return ed.model.paragraphs.every(p => {
            const g = ed.geometries.get(p.id);
            return g && g.frame === 'authoritative'
              && g.revision === ed.engine.sourceRevision
              && g.sourceText === p.text
              && g.coversText();
          }) && ed.pendingWarm.size === 0;
        }, null, { timeout: 30000 });
      } catch (err) {
        try {
          const state = await page.evaluate(() => {
            const ed = window.__lineae.editor;
            return {
              sourceRevision: ed.engine.sourceRevision,
              bodyParIds: ed.bodyParIds,
              pendingWarm: [...ed.pendingWarm.entries()].map(([k, v]) => ({
                k, rev: v.versions?.source_revision, lines: v.dl?.lines?.length,
              })),
              pars: ed.model.paragraphs.map(p => {
                const g = ed.geometries.get(p.id);
                return {
                  id: p.id, text: p.text, has: !!g, frame: g?.frame ?? null,
                  rows: g?.rows.length ?? null, gText: g?.sourceText ?? null,
                  rev: g?.revision ?? null, covers: g ? g.coversText() : null,
                };
              }),
            };
          });
          console.log('SETTLE-DEBUG', JSON.stringify(state));
        } catch {}
        throw err;
      }
      await settle(page);
    };
    redoKeys = 'Control+y';
  }

  const shot = n => page.screenshot({ path: join(OUT, `step-${String(n).padStart(2, '0')}.png`) });

  // ---- canonical sequence ----
  record('target', { target: TARGET, run: RUN, ua: await page.evaluate(() => navigator.userAgent) });
  await blankDoc();
  record('memory-boot', await memoryMetrics(cdp));

  // 1. Mixed CJK/Latin typing with per-chunk latency.
  const chunks = ['汉字输入', 'yingyu ', 'wenzi 测试'];
  for (const chunk of chunks) {
    const timing = await inputLatency(chunk);
    record('input', { chunk, ...timing });
  }
  await settleTarget();
  record('memory-typed', await memoryMetrics(cdp));
  await shot(1);

  // 2. Caret geometry divergence (painted vs native).
  record('caret', await caretSnapshot());

  // 3. Ink stability over 2.5s after settling (jump/glide magnitude).
  const stability = TARGET === 'baseline' ? await stabilityProbe('测试') : await stabilityProbe();
  record('stability', stability);
  await shot(2);

  // 4. Structural editing: split, type, arrows.
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  const splitTiming = await inputLatency('第二段');
  record('input', { chunk: '第二段', ...splitTiming });
  await settleTarget();
  record('caret-after-enter', await caretSnapshot());
  await shot(3);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  record('caret-after-arrows', await caretSnapshot());
  await shot(4);

  // 5. Cross-paragraph selection delete.
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.press('Shift+ArrowDown');
  await settleTarget();
  await shot(5);
  await page.keyboard.press('Backspace');
  await settleTarget();
  record('after-cross-paragraph-delete', {
    text: await page.evaluate(t => t === 'baseline'
      ? document.querySelector('.ProseMirror')?.textContent
      : window.__lineae.editor.model.paragraphs.map(p => p.text).join('\n'), TARGET),
  });
  await shot(6);

  // 6. Undo / redo timing.
  let t0 = Date.now();
  await page.keyboard.press('Control+z');
  await settleTarget();
  const undoMs = Date.now() - t0;
  t0 = Date.now();
  await page.keyboard.press(redoKeys);
  await settleTarget();
  record('undo-redo', { undoMs, redoMs: Date.now() - t0 });
  await shot(7);

  // 7. Clipboard round trip.
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await settleTarget();
  await shot(8);

  // 8. Typing burst: per-keystroke latency + CPU over the settle window.
  const browserCdp = await browser.newBrowserCDPSession();
  const procs = await browserCdp.send('SystemInfo.getProcessInfo');
  const chromePids = procs.processInfo.map(p => p.id);
  const cpuPids = TARGET === 'baseline' ? chromePids : [...chromePids, hostPid, ...descendants(hostPid)];
  const burst = [];
  const cpu0 = cpuSnapshot(cpuPids);
  for (let i = 0; i < 12; i++) {
    const timing = await inputLatency('行');
    burst.push(timing);
  }
  // The baseline's native confirmation swap lands up to ~1s after the last
  // keystroke (its stability window); the CPU window must cover the work
  // the editor actually performs to reach its settled state.
  if (TARGET === 'baseline') await page.waitForTimeout(2500);
  await settleTarget();
  const cpu1 = cpuSnapshot(cpuPids);
  const cpuMs = Math.max(0, cpu1.ticks - cpu0.ticks) * 1000 / CLK_TCK;
  const burstPainted = percentiles(burst.map(b => b.paintedAt));
  const burstSettled = percentiles(burst.map(b => b.settledAt ?? b.authoritativeAt));
  record('typing-burst', {
    painted: burstPainted, settled: burstSettled,
    cpuMs, cpuWindowMs: cpu1.t - cpu0.t, samples: burst.map(b => b.paintedAt),
    cpuDebug: { pids: cpuPids, t0: cpu0.ticks, t1: cpu1.ticks },
  });
  record('memory-burst', await memoryMetrics(cdp));
  await shot(9);

  // 9. Wrap stability: long word run, immediate vs settled geometry.
  const words = Array.from({ length: 16 }, (_, i) => `word${i} `).join('');
  const wrapBefore = await wrapSnapshot();
  await page.keyboard.type(words);
  const wrapImmediate = await wrapSnapshot();
  await settleTarget();
  const wrapSettled = await wrapSnapshot();
  record('wrap-stability', { before: wrapBefore, immediate: wrapImmediate, settled: wrapSettled });
  await shot(10);

  record('memory-end', await memoryMetrics(cdp));
  record('page-errors', { errors: pageErrors });
  await writeFileSync(join(OUT, 'measurements.jsonl'), measurements.map(m => JSON.stringify(m)).join('\n') + '\n');
  console.log('\nSUMMARY ' + TARGET + ' run ' + RUN);
  console.log(JSON.stringify(measurements, null, 1));
  await browser.close();
  if (server) server.close();
  if (hostProc) { try { process.kill(-hostPid, 'SIGTERM'); } catch {} }
}

main().catch(err => {
  console.error('COMPARE FAIL', err);
  if (hostProc) { try { process.kill(-hostPid, 'SIGTERM'); } catch {} }
  if (server) server.close();
  process.exit(1);
});
