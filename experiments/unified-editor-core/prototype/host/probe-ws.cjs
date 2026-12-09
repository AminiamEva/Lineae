const WebSocket = require('/home/ubuntu/Documents/Codex/2026-11-28/lineae/work/unified-editor-core/experiments/unified-editor-core/prototype/node_modules/ws');
const SOURCE = '\\documentclass[10pt]{article}\n\\begin{document}\nhello world\n\\end{document}\n';
const ws = new WebSocket('ws://127.0.0.1:8799/ws');
const send = (o) => ws.send(JSON.stringify(o));
ws.on('open', () => { console.error('[open]'); send({ cmd: 'set_document', text: SOURCE }); });
ws.on('message', (d) => {
  const m = JSON.parse(d);
  if (m.type !== 'rtex') return console.error('[other]', JSON.stringify(m).slice(0, 120));
  const p = m.payload;
  if (p.event === 'EngineState') console.error('[EngineState]', p.state);
  else if (p.reply === 'set_document') { console.error('[set_document]', JSON.stringify(p.result)); send({ cmd: 'request_layout' }); }
  else if (p.reply === 'request_layout') console.error('[request_layout reply]');
  else if (p.event === 'LayoutUpdate') {
    console.error('[LayoutUpdate] pages_changed', (p.pages_changed ?? []).length, 'placements', (p.placements ?? []).length, 'gen', p.versions.engine_generation);
    setTimeout(() => { ws.close(); process.exit(0); }, 100);
  } else console.error('[msg]', p.event ?? p.reply, JSON.stringify(p).slice(0, 120));
});
setTimeout(() => { console.error('[timeout]'); process.exit(2); }, 60000);
