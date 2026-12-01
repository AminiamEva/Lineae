const { spawn } = require('node:child_process');
const { mkdirSync, writeFileSync, existsSync } = require('node:fs');
const { join, resolve } = require('node:path');
const REPO = resolve(__dirname, '../../../..');
const RTEX = join(REPO, 'apps/desktop/src-tauri/resources/rtex/bin/rtex');
const PROJECT = '/tmp/lineae-proto-project';
const SOURCE = '\\documentclass[10pt]{article}\n\\usepackage[UTF8]{ctex}\n\\begin{document}\nhello world\n\nsecond paragraph here\n\\end{document}\n';
if (!existsSync(PROJECT)) mkdirSync(PROJECT, { recursive: true });
writeFileSync(join(PROJECT, 'main.tex'), SOURCE);
const child = spawn(RTEX, ['serve', '--project', PROJECT, '--main', 'main.tex', '--eligibility', 'allowlist', '--compile-timeout-ms', '30000', '--pass-timeout-ms', '120000']);
let buf = '';
child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) handle(l); } });
child.on('exit', () => process.exit(1));
const send = (o) => child.stdin.write(JSON.stringify(o) + '\n');
function handle(line) {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.event === 'EngineState' && m.state === 'Ready') return send({ cmd: 'set_document', text: SOURCE });
  if (m.reply === 'set_document') return send({ cmd: 'spans', path: 'main.tex' });
  if (m.reply === 'spans') {
    console.error('[spans]', JSON.stringify(m));
    for (const s of m.spans ?? []) {
      console.error('  span', JSON.stringify(s), '=> text:', JSON.stringify(SOURCE.slice(s.range.start, s.range.end)));
    }
    child.kill(); process.exit(0);
  }
}
setTimeout(() => { child.kill(); process.exit(2); }, 40000);
