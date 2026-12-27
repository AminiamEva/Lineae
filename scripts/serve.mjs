import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {extname, join, normalize, resolve, sep} from 'node:path';

const root = resolve(process.argv[2] ?? 'apps/web');
const port = Number(process.argv[3] ?? process.env.PORT ?? 8000);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.otf': 'font/otf',
  '.ttf': 'font/ttf',
  '.zip': 'application/zip',
  '.pdf': 'application/pdf',
};

const hosted = process.argv[4] === '--collab-accounts';
const site = hosted && process.env.LINEAE_COLLAB_SITE ? resolve(process.env.LINEAE_COLLAB_SITE) : null;
const accounts = hosted
  ? (await import('./collab-accounts.mjs')).roomAccounts(process.env.LINEAE_COLLAB_ORIGIN)
  : null;
const room = hosted ? await (await import('./collab-projects.mjs')).hostProjects(process.env.LINEAE_COLLAB_STATE,root,accounts)
  : process.argv[4] === '--collab'
  ? await (await import('./collab-room.mjs')).createRoom(process.argv[5],process.env.LINEAE_COLLAB_STATE,root,accounts)
  : null;
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);
    if (accounts && pathname.startsWith('/api/')) return await accounts.handle(request,response,pathname);
    let directory = root;
    if (site && (request.method === 'GET' || request.method === 'HEAD')) {
      response.setHeader('X-Robots-Tag', 'noindex');
      if (pathname === '/projects' || pathname === '/projects/') {
        // A fresh window has no bearer token. POST /projects remains the room API.
        response.writeHead(303, {location: '/login', 'cache-control': 'no-store'}).end();
        return;
      }
      if (/^\/(login|register)\/?$/.test(pathname)) {
        pathname = '/account' + pathname.replace(/\/$/, '') + '.html';
      }
      if (/^\/(?:account|homepage|docs|donate|en)(?:\/|$)/.test(pathname) ||
          ['/beian.png', '/favicon-96x96.png', '/site-registration.css'].includes(pathname)) {
        directory = site;
        if (pathname.startsWith('/account/')) {
          response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
          response.setHeader('Referrer-Policy', 'no-referrer');
        }
      }
    }
    if (room && (pathname === '/collab'||hosted && pathname==='/projects')) return await room.handle(request, response,pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = normalize(join(directory, pathname));
    if (file !== directory && !file.startsWith(directory + sep)) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    const info = await stat(file);
    if (info.isDirectory()) {
      response.writeHead(301, {location: pathname + '/'}).end();
      return;
    }
    let body = await readFile(file);
    if(room && file===join(root,'index.html')){
      const mode=accounts?'account':'link';
      body=body.toString('utf8').replace('<head>',`<head><meta name="lineae-room" content="${mode}">`);
      response.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      response.setHeader('Referrer-Policy','no-referrer');
    }
    response.writeHead(200, {
      'content-type': types[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'cache-control': /^\/assets\/templates\/thumbnails\/[a-f0-9]{64}\.webp$/.test(pathname)
        ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    response.end(body);
  } catch (error) {
    const status = error.code === 'ENOENT' ? 404 : 500;
    response.writeHead(status, {'content-type': 'text/plain; charset=utf-8'});
    response.end(status === 404 ? 'Not found' : 'Internal server error');
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Serving ${root} at http://127.0.0.1:${server.address().port}/${room?.fragment ?? ''}`);
});
