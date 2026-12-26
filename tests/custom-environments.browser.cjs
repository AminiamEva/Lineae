// Step 14 browser evidence: the real custom environments appear as editable
// text/list/theorem/box nodes only when their provider is resolved. The Raw
// cases stay byte-exact <pre data-raw> atoms, and a local text edit keeps the
// wrapper arguments and closing bytes.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve, extname, sep } = require('node:path');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    let body = await readFile(path);
    if (path.endsWith('index.html')) {
      body = Buffer.from(body.toString('utf8').replace('data-typesetting-engine="auto"', 'data-typesetting-engine="xelatex"'));
    }
    response.end(body);
  } catch { response.writeHead(404).end(); }
});

async function load(page, file, marker) {
  await page.locator('input[type=file]').first().setInputFiles({
    name: file, mimeType: 'text/plain', buffer: readFileSync(resolve(__dirname, 'fixtures', file)),
  });
  await page.waitForFunction(value => document.querySelector('.ProseMirror')?.textContent.includes(value),
    marker, { timeout: 40000 });
  await page.waitForTimeout(1400);
}

function environments(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-latex-environment]')].map(element => ({
    tag: element.tagName.toLowerCase(),
    name: element.dataset.latexEnvironment,
    parameters: JSON.parse(element.dataset.environmentParameters ?? 'null'),
    listTocSuppressor: element.dataset.listTocSuppressor ?? null,
    text: element.textContent.replace(/\s+/g, ' ').trim().slice(0, 120),
  })));
}

function rawSources(page) {
  return page.evaluate(() => [...document.querySelectorAll('pre[data-raw]')].map(element => {
    try { return JSON.parse(element.dataset.rawSource); } catch { return element.textContent; }
  }));
}

async function source(page) {
  await page.locator('[data-source-mode=source]').click();
  await page.waitForFunction(() => document.querySelector('.cm-content'));
  return page.locator('.cm-content').innerText();
}

async function backToRich(page) {
  await page.locator('[data-source-mode=body]').click();
  await page.waitForFunction(() => document.querySelector('.ProseMirror'));
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const page = await browser.newPage({ viewport: { width: 1400, height: 4200 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);

    await load(page, 'custom-step14-subsect.tex', 'Editable body with math');
    let items = await environments(page);
    const subsect = items.find(item => item.name === 'subsect');
    assert.ok(subsect, 'subsect container');
    assert.deepEqual(subsect.parameters, ['EM', 'Elementary Matrices']);
    assert.equal(subsect.tag, 'blockquote');
    const paragraph = page.locator('[data-latex-environment="subsect"] p').first();
    await paragraph.click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Edited');
    let text = await source(page);
    assert.match(text, /\\begin\{subsect\}\{EM\}\{Elementary Matrices\}/);
    assert.match(text, /Editable body with math .* Edited/);
    assert.match(text, /\\end\{subsect\}/);
    await backToRich(page);

    await load(page, 'custom-step14-subsec.tex', 'Editable body with');
    items = await environments(page);
    const subsec = items.find(item => item.name === 'subsec');
    assert.ok(subsec);
    assert.deepEqual(subsec.parameters, ['A title']);
    assert.equal(items.filter(item => item.name === 'subsec').length, 1);

    await load(page, 'custom-step14-parag.tex', 'Theorem-like body');
    const theorem = await page.evaluate(() => {
      const element = document.querySelector('section[data-theorem="parag"]');
      return element ? {heading: element.dataset.theoremHeading ?? null, number: element.dataset.theoremNumber,
        text: element.textContent.replace(/\s+/g, ' ').trim()} : null;
    });
    assert.ok(theorem);
    assert.equal(theorem.heading, null, 'parag has no printed theorem heading');
    assert.equal(theorem.number, '1.1.2.', 'the shared subsubsection number still prints');
    assert.match(theorem.text, /Theorem-like body/);

    await load(page, 'custom-step14-outline.tex', 'Prologue');
    items = await environments(page);
    assert.deepEqual(items.map(item => item.name), ['chapters', 'sections', 'subsections', 'sections']);
    assert.ok(items.every(item => item.tag === 'ol'));
    const headings = await page.evaluate(() => [...document.querySelectorAll('.ProseMirror h1,.ProseMirror h2,.ProseMirror h3,.ProseMirror h4')].map(h => h.textContent.trim()));
    assert.deepEqual(headings, [], 'list wrappers do not create headings');
    const chapterItem = page.locator('[data-latex-environment="chapters"] > li').first();
    await chapterItem.locator('p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Edited');
    text = await source(page);
    assert.match(text, /\\begin\{chapters\}/);
    assert.match(text, /\\item Prologue Edited/);
    assert.match(text, /\\begin\{sections\}/);
    assert.doesNotMatch(text, /\\chapter|\\section\{/);
    await backToRich(page);

    await load(page, 'custom-step14-showtitle.tex', 'SHOWTITLE MARKER');
    items = await environments(page);
    assert.ok(items.some(item => item.name === 'showtitle'));
    text = await source(page);
    assert.doesNotMatch(text, /\\maketitle/);
    await backToRich(page);

    await load(page, 'custom-step14-textblock.tex', 'TEXTBLOCK MARKER');
    items = await environments(page);
    const textblock = items.find(item => item.name === 'textblock');
    assert.ok(textblock);
    assert.deepEqual(textblock.parameters, ['10', '0,0', '4,2.5', '']);

    await load(page, 'custom-step14-heading.tex', 'HEADING MARKER');
    items = await environments(page);
    assert.ok(items.some(item => item.name === 'heading'));
    const headingTags = await page.evaluate(() => [...document.querySelectorAll('[data-latex-environment="heading"]')].map(element => element.tagName.toLowerCase()));
    assert.deepEqual(headingTags, ['blockquote']);

    await load(page, 'custom-step14-keepfromtoc.tex', 'Figure');
    items = await environments(page);
    const keep = items.find(item => item.name === 'KeepFromToc');
    assert.ok(keep);
    assert.equal(keep.listTocSuppressor, 'true');

    for (const [file, marker, beginning] of [
      ['custom-step14-para.tex', 'PARA MARKER', '\\begin{para}'],
      ['custom-step14-mysection.tex', 'MYSECTION MARKER', '\\begin{mysection}'],
      ['custom-step14-overlay.tex', 'OVERLAY MARKER', '\\begin{overlay}'],
      ['custom-step14-prepareformargin.tex', 'PREPARE MARKER', '\\begin{prepareformargin}'],
    ]) {
      await load(page, file, marker);
      const raws = await rawSources(page);
      assert.ok(raws.some(source => source.includes(beginning)), `${file} stays Raw`);
      const names = (await environments(page)).map(item => item.name);
      assert.ok(!names.includes(beginning.slice(7, -1)), `${file} is not an editable container`);
    }

    assert.deepEqual(errors, []);
    console.log('PASS Step 14 browser: custom environment containers, lists, theorem and Raw diagnostics');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
