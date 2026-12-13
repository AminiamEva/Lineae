// Block 2E step 14: article editing and corpus fixed-point lifecycle. The
// article single-image, table-caption and synthetic-figure flows are reused
// verbatim from the existing browser helpers; this runner only adds the real
// corpus subset load/neighbor-edit checks.
const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {resolve, extname, sep} = require('node:path');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const {build} = require('esbuild');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', {'.js': 'text/javascript', '.mjs': 'text/javascript',
      '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png',
      '.wasm': 'application/wasm'}[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const runHelper = file => {
  execFileSync(process.execPath, [file], {stdio: 'inherit', cwd: process.cwd()});
};

const corpus = JSON.parse(require('node:fs').readFileSync(
  __dirname + '/fixtures/block-2e-step14/corpus-figures.json', 'utf8'));
// Only declarations the default article loader already understands; advanced
// packages are covered by their dedicated step suites and the PDF gate.
const defaultFigures = corpus.cases.filter(entry => !/sidecap|wrapfig|rotating|floatrow/.test(entry.preamble));

(async () => {
  // 1. Article single-image geometry, replacement and undo/redo.
  runHelper('tests/image-layout-browser.cjs');
  console.log('step14 browser: PASS article image geometry, replacement and history');
  // 2. Table row additions keep the caption widget identity through edits.
  runHelper('tests/table-caption-lifecycle-browser.cjs');
  console.log('step14 browser: PASS table row edit and caption DOM identity');

  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({headless: true});
  try {
    const context = await browser.newContext({viewport: {width: 1440, height: 1000}, locale: 'en-US'});

    // 3. The synthetic fixture lifecycle from the shared helper.
    await require('./source-figures.cjs')(context, url);
    console.log('step14 browser: PASS synthetic figure lifecycle helper');

    // 4. Real corpus subset: import, export, neighbor edit and undo.
    const page = await context.newPage();
    const errors = [];
    page.setDefaultTimeout(20000);
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    const bundle = await build({stdin: {contents:
      "export {DOMParser} from '@tiptap/pm/model';export {serialize,importBlocks} from './apps/web/src/editor/latex-codec.js';",
      resolveDir: process.cwd()}, bundle: true, format: 'iife', globalName: 'step14', write: false});
    await page.addScriptTag({content: bundle.outputFiles[0].text});

    const source = '\\begin{document}\r\nBefore.\n\n' +
      defaultFigures.map(entry => entry.source).join('\r\n\n') +
      '\n\nAfter.\n\\end{document}\r\n';
    await page.locator('input[type=file]').setInputFiles({
      name: 'corpus-figures.tex', mimeType: 'text/plain', buffer: Buffer.from(source)});
    await page.locator('[data-source-mode=split]').click();
    const read = async () => {
      await page.evaluate(() => { navigator.clipboard.writeText = async text => { window.step14Copy = text; }; });
      await page.locator('.tex-actions button').nth(2).click();
      return page.evaluate(() => window.step14Copy);
    };
    const nodes = await page.locator('.ProseMirror').evaluate(element =>
      element.editor.getJSON().content.filter(node => node.type === 'documentImage'));
    assert.equal(nodes.length, defaultFigures.filter(entry => entry.kind === 'documentImage').length);
    assert.ok(nodes.every(node => node.attrs.figureSource));
    assert.equal(await read(), source, 'corpus figures export their authored bytes');
    const missing = page.locator('.document-image[data-resource-state=missing]');
    const imageNodes = await page.locator('.document-image').count();
    assert.equal(await missing.count(), imageNodes, 'missing corpus assets stay explicit');
    assert.equal(await missing.locator('img[src]').count(), 0);

    // A neighbor edit must not serialize the corpus figures.
    await page.locator('.ProseMirror').evaluate(element =>
      element.editor.view.dispatch(element.editor.state.tr.insertText('Edited.', 1, 8)));
    await page.locator('[data-source-mode=source]').click();
    assert.equal(await read(), source.replace('Before.', 'Edited.'));
    await page.locator('.cm-content').focus();
    await page.keyboard.press('Control+z');
    assert.equal(await read(), source, 'undo restores the authored corpus source');
    console.log('step14 browser: PASS corpus figure import/export, neighbor edit and undo');

    // A corpus figure attribute edit patches only its own span.
    await page.locator('[data-source-mode=body]').click();
    await page.locator('.document-image').first().waitFor();
    const position = await page.locator('.ProseMirror').evaluate(element => {
      let found;
      element.editor.state.doc.descendants((node, pos) => {
        if (found === undefined && node.type.name === 'documentImage') found = pos;
      });
      return found;
    });
    await page.locator('.ProseMirror').evaluate((element, pos) => {
      const tr = element.editor.state.tr;
      const node = element.editor.state.doc.nodeAt(pos);
      element.editor.view.dispatch(tr.setNodeMarkup(pos, undefined, {
        ...node.attrs, caption: 'Corpus caption 中文', placement: 'H',
      }));
    }, position);
    await page.locator('[data-source-mode=source]').click();
    const edited = await read();
    assert.ok(edited.includes('Corpus caption 中文'));
    assert.ok(edited.includes('\\begin{figure}[H]') || edited.includes('\\begin{figure*}[H]'));
    assert.ok(edited.includes('\\begin{figure') && edited.includes('\\end{figure'));
    assert.ok(edited.includes('\\includegraphics'));
    // Every other corpus figure survives byte-for-byte.
    for (const entry of defaultFigures.slice(1)) {
      assert.ok(edited.includes(entry.source), entry.id + ' survives the neighbor edit');
    }
    await page.locator('.cm-content').focus();
    await page.keyboard.press('Control+z');
    await page.locator('[data-source-mode=source]').click();
    const undone = await read();
    assert.equal(undone, source, 'undo restores the corpus document');
    assert.deepEqual(errors, []);
    console.log('step14 browser: PASS corpus figure attribute edit patches locally and undoes');
    await page.close();
  } finally {
    await browser.close();
    server.close();
  }
  console.log('step14 browser: PASS all reused lifecycles and corpus subsets');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
  server.close();
});
