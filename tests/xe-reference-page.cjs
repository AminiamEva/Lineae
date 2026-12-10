// Pin the bootstrap input and verify the profile installed on the real editor.
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');

function createXeReferenceServer() {
  const root = resolve('apps/web');
  return createServer(async (request, response) => {
    const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
    if (!path.startsWith(root + sep)) return response.writeHead(403).end();
    try {
      response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' }[extname(path)] ?? 'application/octet-stream');
      response.end(await readFile(path));
    } catch { response.writeHead(404).end(); }
  });
}
async function openXeReference(page,url,options) {
  await page.addInitScript(() => {
    const pin = () => {document.documentElement.dataset.typesettingEngine = 'xelatex';};
    if (document.documentElement) pin();
    else document.addEventListener('readystatechange',pin,{once:true});
  });
  const response = await page.goto(url,options);
  const view = page.locator('.ProseMirror[data-paragraph-profile]').first();
  await view.waitFor({state:'attached'});
  assert.equal(await view.getAttribute('data-paragraph-profile'),'xelatex');
  return response;
}
module.exports = {openXeReference,createXeReferenceServer};
