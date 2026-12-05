// Check whether rtex spans ranges are UTF-8 byte offsets or char offsets.
const WebSocket = require('ws');
const WS = 'ws://127.0.0.1:8799/ws';
const SRC = '\\documentclass[10pt]{article}\n\\begin{document}\n原型测试 abc 原型\n\\end{document}\n';

function connect() {
  return new Promise((res, rej) => {
    const ws = new WebSocket(WS);
    const pending = new Map();
    const events = [];
    ws.on('open', () => res({ ws, pending, events }));
    ws.on('error', rej);
    ws.on('message', d => {
      const m = JSON.parse(d);
      if (m.type === 'rtex' && m.payload?.reply) {
        const e = pending.get(m.payload.reply);
        if (e) { pending.delete(m.payload.reply); e(m.payload); }
      } else if (m.type === 'rtex') events.push(m.payload);
    });
  });
}

async function main() {
  const { ws, pending, events } = await connect();
  await new Promise(r => setTimeout(r, 300));
  const send = obj => new Promise((res, rej) => {
    pending.set(obj.cmd, res);
    ws.send(JSON.stringify(obj));
    setTimeout(() => rej(new Error('timeout ' + obj.cmd)), 10000);
  });
  await send({ cmd: 'set_document', text: SRC });
  const spans = await send({ cmd: 'spans', path: 'main.tex' });
  console.log(JSON.stringify(spans.spans));
  for (const s of spans.spans) {
    if (s.kind !== 'Body') continue;
    const slice = SRC.slice(s.range.start, s.range.end);
    const bytes = Buffer.from(SRC).subarray(s.range.start, s.range.end).toString();
    console.log('char-slice:', JSON.stringify(slice));
    console.log('byte-slice:', JSON.stringify(bytes));
  }
  const charBodyStart = SRC.indexOf('原型测试');
  const byteBodyStart = Buffer.from(SRC).indexOf(Buffer.from('原型测试'));
  console.log('char body start:', charBodyStart, 'byte body start:', byteBodyStart);
  ws.close();
}

main().catch(e => { console.error('FAIL', e); process.exit(1); });
