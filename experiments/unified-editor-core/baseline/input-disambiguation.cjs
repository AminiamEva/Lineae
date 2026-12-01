// Disambiguates why chunks after the first CJK edit fail to settle in the
// sampler: records document mutations (MutationObserver), focus, full doc
// text, and selection after every chunk.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { writeFileSync } = require('node:fs');
const { readFile } = require('node:fs/promises');
const { resolve, extname, join } = require('node:path');

const root = resolve('apps/web');
const server = createServer(async (req, res) => {
  const path = resolve(root, '.' + new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root)) { res.writeHead(403).end(); return; }
  try {
    const data = await readFile(path);
    res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css' })[extname(path)] ?? 'application/octet-stream');
    res.end(data);
  } catch { res.writeHead(404).end(); }
});

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 1400 } });
  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);

  const buffer = Buffer.from('\\documentclass{article}\n\\begin{document}\n\n\n\n\\end{document}\n');
  await page.locator('input[type=file]').setInputFiles({ name: 'probe.tex', mimeType: 'text/plain', buffer });
  await page.waitForFunction(() => Boolean(document.querySelector('.ProseMirror')), null, { timeout: 120000 });
  await page.waitForFunction(() => {
    const paper = document.querySelector('.document-page');
    const editor = document.querySelector('.ProseMirror')?.editor;
    return Boolean(paper?.dataset.pageCount) && !paper.dataset.paginationMeasuring && editor?.state?.doc?.childCount;
  }, null, { timeout: 120000 });

  await page.evaluate(() => {
    window.__events = [];
    const pm = document.querySelector('.ProseMirror');
    new MutationObserver(() => {
      window.__events.push({ t: performance.now(), kind: 'mutation', text: pm.textContent.slice(-40) });
    }).observe(pm, { subtree: true, childList: true, characterData: true });
    window.__snap = () => {
      const editor = pm.editor;
      const sel = editor?.state?.selection;
      const ae = document.activeElement;
      return {
        t: performance.now(),
        active: ae ? (ae.className || ae.tagName) : null,
        doc: JSON.stringify(editor?.state?.doc?.textContent ?? ''),
        sel: sel ? { from: sel.from, to: sel.to, empty: sel.empty } : null,
        events: window.__events.splice(0),
      };
    };
  });

  await page.locator('.ProseMirror').click();
  const log = [];
  const type = async (chunk, pause) => {
    await page.keyboard.insertText(chunk);
    if (pause) await page.waitForTimeout(pause);
    const snap = await page.evaluate(() => window.__snap());
    log.push({ chunk, ...snap });
    console.log(JSON.stringify({ chunk, doc: snap.doc.slice(0, 80), events: snap.events.length }));
  };

  await type('汉字输入', 3000);
  await type('yingyu ', 3000);
  await type('wenzi 测试', 3000);
  await type('更多中文内容继续输入', 3000);
  await type('another latin sentence here', 1000);

  writeFileSync(join('experiments/unified-editor-core/baseline/artifacts', 'input-disambiguation.json'), JSON.stringify(log, null, 1));
  await browser.close();
  server.close();
})().catch(err => { console.error(err); process.exit(1); });
