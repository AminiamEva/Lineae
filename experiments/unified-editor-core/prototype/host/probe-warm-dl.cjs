// One-off protocol probe: verify page display lists (pages_changed) and
// warm paragraph display lists (ParagraphUpdate) after an edit.
const { spawn } = require('node:child_process');
const { mkdirSync, writeFileSync, existsSync } = require('node:fs');
const { join, resolve } = require('node:path');

const REPO = resolve(__dirname, '../../../..');
const RTEX = process.argv[2] || join(REPO, 'apps/desktop/src-tauri/resources/rtex/bin/rtex');
const PROJECT = '/tmp/lineae-proto-project';
const SOURCE = String.raw`\documentclass[10pt]{article}
\usepackage[UTF8]{ctex}
\begin{document}
hello world alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega
\end{document}
`;

if (!existsSync(PROJECT)) mkdirSync(PROJECT, { recursive: true });
writeFileSync(join(PROJECT, 'main.tex'), SOURCE);

const child = spawn(RTEX, ['serve', '--project', PROJECT, '--main', 'main.tex',
  '--eligibility', 'allowlist', '--compile-timeout-ms', '30000', '--pass-timeout-ms', '120000']);
child.on('error', (e) => { console.error('[spawn error]', e); process.exit(1); });
let buf = '';
child.stdout.on('data', (d) => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (line) handle(line);
  }
});
child.stderr.on('data', (d) => process.stderr.write('[rtex-err] ' + d));
child.on('exit', (c) => { console.error('[rtex exited]', c); process.exit(1); });

const send = (o) => { console.error('[->]', o.cmd); child.stdin.write(JSON.stringify(o) + '\n'); };
const dump = (label, m) => console.error(label, JSON.stringify(m).slice(0, 4000));
let phase = 0; // 0: initial layout, 1: after edit
const done = () => { child.kill(); process.exit(0); };

function handle(line) {
  let m;
  try { m = JSON.parse(line); } catch { console.error('[unparsed]', line.slice(0, 200)); return; }
  if (m.event === 'EngineState') {
    console.error('[EngineState]', m.state, 'gen', m.engine_generation);
    if (m.state === 'Ready' && phase === 0) send({ cmd: 'set_document', text: SOURCE });
    return;
  }
  if (m.event === 'Diagnostics') return;
  if (m.reply === 'set_document') {
    console.error('[set_document]', JSON.stringify(m.result));
    send({ cmd: 'request_layout' });
    return;
  }
  if (m.reply === 'request_layout') return;
  if (m.event === 'LayoutUpdate') {
    const pc = m.pages_changed ?? [];
    console.error('[LayoutUpdate] gen', m.versions.engine_generation,
      'pages_changed', pc.length, 'placements', (m.placements ?? []).length,
      'wall_ms', m.wall_ms, 'pdf_fallback', m.pdf_fallback);
    for (const p of pc) {
      dump('[page entry]', { keys: Object.keys(p) });
      const dl = p.dl;
      if (dl) {
        console.error('[page dl] lines', dl.lines.length, 'w', dl.w, 'h', dl.h,
          'd', dl.d, 'x', dl.x, 'y', dl.y,
          'fonts', dl.fonts?.length, 'pages', dl.pages?.length);
        const l0 = dl.lines[0];
        console.error('[first line]', JSON.stringify(l0));
        console.error('[first item]', JSON.stringify(l0?.items?.[0]));
        console.error('[last item]', JSON.stringify(l0?.items?.[l0.items.length - 1]));
      }
    }
    for (const pl of m.placements ?? []) {
      dump('[placement]', pl);
    }
    if (phase === 0) {
      phase = 1;
      // Insert into the middle of the body paragraph.
      const off = SOURCE.indexOf('alpha') + 2;
      send({ cmd: 'edit', start: off, end: off, text: 'INSERTED-汉字-测试' });
    } else {
      done();
    }
    return;
  }
  if (m.reply === 'edit') {
    console.error('[edit reply]', JSON.stringify(m.result));
    send({ cmd: 'request_layout' });
    return;
  }
  if (m.event === 'ParagraphUpdate') {
    console.error('[ParagraphUpdate] par_id', m.par_id, 'kind', m.kind, 'gen', m.versions.engine_generation);
    const dl = m.dl;
    console.error('[warm dl] lines', dl?.lines?.length, 'x', dl?.x, 'y', dl?.y, 'w', dl?.w, 'h', dl?.h);
    for (const ln of (dl?.lines ?? [])) {
      console.error('[warm line]', JSON.stringify({ i: ln.i, par: ln.par, x: ln.x, y: ln.y, w: ln.w, h: ln.h, d: ln.d }));
      console.error('[warm item0]', JSON.stringify(ln.items?.[0]));
    }
    return;
  }
}
setTimeout(() => { console.error('[timeout]'); child.kill(); process.exit(2); }, 60000);
