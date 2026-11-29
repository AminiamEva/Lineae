// Chinese heading faces follow ctex's fontset: heading formats use \bfseries,
// which maps to the hei family for the default/auto and platform fontsets, and
// to FandolSong-Bold only when the document explicitly asks for fontset=fandol.
// An explicit \heiti in the heading format overrides either default. The real
// glyph fonts are asserted in pr56-heading.browser.cjs; this suite pins the
// declared face, including for standard classes that keep their own heading
// block.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const document = (preamble, setup = '') => String.raw`${preamble}
\usepackage[margin=22mm]{geometry}
${setup}
\begin{document}
\section{中文标题}
正文段落。
\end{document}`;
const CTEXART = '\\documentclass[UTF8,scheme=chinese]{ctexart}';
const ARTICLE_CTEX = '\\documentclass{article}\n\\usepackage[UTF8]{ctex}';

async function measure(browser, source, name) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(source) });
    await page.waitForFunction(() => document.querySelector('.ProseMirror h1'), { timeout: 30000 });
    await page.waitForTimeout(800);
    const result = await page.evaluate(() => {
      const heading = document.querySelector('.ProseMirror h1[data-heading-command="section"]') ?? document.querySelector('.ProseMirror h1');
      const style = getComputedStyle(heading);
      return {
        styled: heading.hasAttribute('data-heading-style'),
        cjkFace: heading.dataset.headingCjkFace ?? null,
        family: style.fontFamily,
        weight: Number(style.fontWeight),
        align: style.textAlign,
      };
    });
    assert.deepEqual(errors, [], `${name} page errors`);
    return result;
  } finally { await page.close(); }
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const defaults = await measure(browser, document(CTEXART), 'heading-default.tex');
    assert.ok(defaults.styled, 'ctex heading uses the styled path');
    assert.equal(defaults.cjkFace, 'hei', 'default fontset heading bold face is the hei family');
    assert.ok(defaults.family.includes('FandolHei'), `heading CJK family uses FandolHei: ${defaults.family}`);
    assert.ok(!defaults.family.includes('FandolSong'), 'default heading does not fall back to FandolSong');
    assert.equal(defaults.align, 'center', 'ctex section is centered');
    assert.equal(defaults.weight, 700, 'ctex section is bold');

    const fandol = await measure(browser, document('\\documentclass[UTF8,scheme=chinese,fontset=fandol]{ctexart}'), 'heading-fandol.tex');
    assert.equal(fandol.cjkFace, 'song', 'explicit fontset=fandol heading bold face is FandolSong');
    assert.ok(fandol.family.includes('FandolSong'), `fandol heading CJK family uses FandolSong: ${fandol.family}`);
    assert.ok(!fandol.family.includes('FandolHei'), 'fandol heading does not declare FandolHei');

    const heiti = await measure(browser, document(CTEXART, '\\ctexset{section/format=\\Large\\bfseries\\centering\\heiti}'), 'heading-heiti.tex');
    assert.equal(heiti.cjkFace, 'hei', '\\heiti is parsed into the heading face');
    assert.ok(heiti.family.includes('FandolHei'), 'explicit heiti face uses FandolHei');

    const ignored = await measure(browser, document('\\documentclass[UTF8,scheme=chinese,heading=false]{ctexart}'), 'heading-class-false.tex');
    assert.ok(ignored.styled, 'ctex classes ignore the heading option');
    assert.equal(ignored.align, 'center', 'ctex classes keep the ctex heading layout');

    // Standard classes keep their own section block, but ctex still maps CJK
    // \bfseries through the fontset, so the heading face must be resolved too.
    const standard = await measure(browser, document(ARTICLE_CTEX), 'heading-article.tex');
    assert.equal(standard.styled, false, 'standard article+ctex keeps its own heading block');
    assert.equal(standard.cjkFace, 'hei', 'standard article+ctex heading uses the ctex bold face');
    assert.ok(standard.family.includes('FandolHei'), `standard article heading uses FandolHei: ${standard.family}`);
    assert.notEqual(standard.align, 'center', 'standard article heading is not centered');

    const standardFandol = await measure(browser, document('\\documentclass{article}\n\\usepackage[UTF8,fontset=fandol]{ctex}'), 'heading-article-fandol.tex');
    assert.equal(standardFandol.styled, false, 'standard article+ctex stays unstyled');
    assert.equal(standardFandol.cjkFace, 'song', 'explicit fontset=fandol standard heading uses the serif bold face');
    assert.ok(standardFandol.family.includes('FandolSong'), `standard fandol heading uses FandolSong: ${standardFandol.family}`);

    const explicit = await measure(browser, document('\\documentclass{article}\n\\usepackage[UTF8,heading=true]{ctex}'), 'heading-true.tex');
    assert.ok(explicit.styled, 'heading=true enables the ctex heading block');
    assert.equal(explicit.align, 'center', 'heading=true is centered');

    console.log('PASS Chinese heading faces follow the fontset');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });