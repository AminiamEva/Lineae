const { spawn } = require('node:child_process');
const { mkdirSync, writeFileSync, existsSync } = require('node:fs');
const { join, resolve } = require('node:path');
const REPO = resolve(__dirname, '../../../..');
const RTEX = join(REPO, 'apps/desktop/src-tauri/resources/rtex/bin/rtex');
const PROJECT = '/tmp/lineae-proto-project';
const SOURCE = '\\documentclass[10pt]{article}\n\\usepackage[UTF8]{ctex}\n\\begin{document}\nhello world\n\\end{document}\n';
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
  if (m.reply === 'set_document') return send({ cmd: 'request_layout' });
  if (m.event === 'LayoutUpdate' && (m.pages_changed ?? []).length) {
    const p = m.pages_changed[0];
    console.error('[page entry keys]', Object.keys(p).join(','));
    console.error('[p.page]', JSON.stringify(p.page));
    console.error('[p.exact]', JSON.stringify(p.exact), '[p.hash]', JSON.stringify(p.hash));
    console.error('[dl keys]', Object.keys(p.dl).join(','));
    console.error('[dl]', JSON.stringify(p.dl).slice(0, 800));
    child.kill(); process.exit(0);
  }
}
setTimeout(() => { child.kill(); process.exit(2); }, 40000);
