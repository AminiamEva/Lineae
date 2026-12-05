const { spawn } = require('node:child_process');
const { join, resolve } = require('node:path');
const REPO = resolve(__dirname, '../../../..');
const RTEX = join(REPO, 'apps/desktop/src-tauri/resources/rtex/bin/rtex');
const child = spawn(RTEX, ['serve', '--project', '/tmp/lineae-proto-project', '--main', 'main.tex', '--eligibility', 'allowlist', '--compile-timeout-ms', '30000', '--pass-timeout-ms', '120000']);
let buf = '';
child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) handle(l); } });
child.on('exit', () => process.exit(1));
function handle(line) {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.event === 'EngineState' && m.state === 'Ready') child.stdin.write(JSON.stringify({ cmd: 'status' }) + '\n');
  if (m.reply === 'status') { console.error('[status]', JSON.stringify(m)); child.kill(); process.exit(0); }
}
setTimeout(() => { child.kill(); process.exit(2); }, 30000);
