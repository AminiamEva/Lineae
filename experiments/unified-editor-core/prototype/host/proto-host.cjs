// Unified-editor-core prototype host: bridges the browser kernel to a real
// `rtex serve` session (JSONL over stdio) via WebSocket, serves the kernel
// page statically, and serves the TeX fonts referenced by display lists
// from a whitelist of system font directories.
const { spawn } = require('node:child_process');
const { createServer } = require('node:http');
const { readFile, mkdir, writeFile, rm } = require('node:fs/promises');
const { existsSync } = require('node:fs');
const { resolve, extname, join, dirname } = require('node:path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PROTO_PORT || 8799);
const ROOT = resolve(__dirname, '..');
const REPO = resolve(ROOT, '..', '..', '..');
const RTEX = process.env.LINEAE_RTEX || resolve(REPO, 'apps/desktop/src-tauri/resources/rtex/bin/rtex');
const PROJECT = process.env.PROTO_PROJECT || '/tmp/lineae-proto-project';
const BUILD = join(PROJECT, 'build');
const MAIN = 'main.tex';

// Font roots served at /fonts/<i>/<relative-path>. Display lists carry
// absolute filenames; the kernel rewrites them through the map below.
const FONT_ROOTS = [
  '/usr/share/texmf/fonts/opentype',
  '/usr/share/texlive/texmf-dist/fonts/opentype',
  '/usr/share/fonts/opentype',
  '/usr/share/fonts/truetype',
];
const FONT_TYPES = { '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };

// fontId -> absolute filename, captured from display lists observed on the
// rtex stream (the browser never sees absolute paths).
const fontMap = new Map();

function captureFonts(msg) {
  const pages = msg?.payload?.pages_changed;
  if (!Array.isArray(pages)) return;
  for (const p of pages) {
    for (const [id, entry] of Object.entries(p?.dl?.fonts ?? {})) {
      if (typeof entry.filename === 'string' && entry.filename.startsWith('/')) {
        fontMap.set(id, entry.filename);
      }
    }
  }
}

function fontAbsolute(fontId) {
  const abs = fontMap.get(fontId);
  if (!abs) return null;
  for (const root of FONT_ROOTS) {
    if (abs.startsWith(root + '/') || abs === root) return abs;
  }
  return null;
}

const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/fonts/')) {
      const fontId = url.pathname.slice('/fonts/'.length).split('/')[0];
      const abs = fontAbsolute(decodeURIComponent(fontId));
      if (!abs) { res.writeHead(404).end(); return; }
      const data = await readFile(abs);
      res.setHeader('Content-Type', FONT_TYPES[extname(abs).toLowerCase()] ?? 'application/octet-stream');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.end(data);
      return;
    }
    let path = resolve(__dirname, '..', 'web', '.' + url.pathname);
    if (url.pathname === '/') path = resolve(__dirname, '..', 'web', 'index.html');
    if (!path.startsWith(resolve(__dirname, '..', 'web'))) { res.writeHead(403).end(); return; }
    const data = await readFile(path);
    res.setHeader('Content-Type', mime[extname(path)] ?? 'application/octet-stream');
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});

let rtex = null;
let lineBuf = '';
let lastEngineState = null;
const sockets = new Set();

function rtexSend(obj) {
  if (!rtex || !rtex.stdin.writable) return false;
  rtex.stdin.write(JSON.stringify(obj) + '\n');
  return true;
}

function broadcast(msg) {
  const data = JSON.stringify(msg);
  for (const ws of sockets) if (ws.readyState === 1) ws.send(data);
}

async function startRtex() {
  await mkdir(PROJECT, { recursive: true });
  await mkdir(BUILD, { recursive: true });
  const mainPath = join(PROJECT, MAIN);
  if (!existsSync(mainPath)) {
    await writeFile(mainPath, '\\documentclass{article}\n\\begin{document}\n\n\\end{document}\n');
  }
  rtex = spawn(RTEX, [
    'serve', '--project', PROJECT, '--main', MAIN, '--build', BUILD,
    '--eligibility', 'allowlist',
    '--compile-timeout-ms', '30000', '--pass-timeout-ms', '120000',
  ], { stdio: ['pipe', 'pipe', 'inherit'] });
  rtex.stdout.on('data', d => {
    lineBuf += d;
    let i;
    while ((i = lineBuf.indexOf('\n')) >= 0) {
      const line = lineBuf.slice(0, i);
      lineBuf = lineBuf.slice(i + 1);
      if (!line.trim()) continue;
      try {
        const msg = { type: 'rtex', payload: JSON.parse(line) };
        captureFonts(msg);
        if (msg.payload?.event === 'EngineState') lastEngineState = msg.payload;
        broadcast(msg);
      } catch {
        broadcast({ type: 'rtex-raw', payload: line });
      }
    }
  });
  rtex.on('exit', (code, signal) => {
    broadcast({ type: 'rtex-exit', payload: { code, signal } });
    console.log(`[host] rtex exited (${code} ${signal ?? ''}); restarting in 1s`);
    rtex = null;
    setTimeout(startRtex, 1000);
  });
  await new Promise(res => setTimeout(res, 300));
}

const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', ws => {
  sockets.add(ws);
  // Replay the last engine state so late clients know the engine is Ready.
  if (lastEngineState) ws.send(JSON.stringify({ type: 'rtex', payload: lastEngineState }));
  ws.on('message', data => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg.cmd !== 'string') return;
    const { id, cmd, ...rest } = msg;
    if (cmd === 'write-main') {
      writeFile(join(PROJECT, MAIN), rest.text ?? '')
        .then(() => ws.send(JSON.stringify({ type: 'host-reply', id, ok: true })))
        .catch(err => ws.send(JSON.stringify({ type: 'host-reply', id, ok: false, error: String(err) })));
      return;
    }
    if (cmd === 'reset-engine') {
      // The engine never resends page dls for an already-compiled source,
      // so a fresh client with no cached state restarts it for a clean
      // authoritative compile. Reply in rtex shape so the kernel's
      // correlation resolves; the exit handler respawns the engine.
      if (rtex) rtex.kill();
      ws.send(JSON.stringify({ type: 'rtex', payload: { reply: 'reset-engine', result: { ok: true } } }));
      return;
    }
    rtexSend(msg);
  });
  ws.on('close', () => sockets.delete(ws));
});

server.listen(PORT, '127.0.0.1', async () => {
  await startRtex();
  console.log(`[host] listening on http://127.0.0.1:${PORT} (rtex: ${RTEX})`);
  console.log(`[host] font roots: ${FONT_ROOTS.join(', ')}`);
});
