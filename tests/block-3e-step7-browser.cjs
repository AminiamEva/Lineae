const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {resolve, extname, sep} = require('node:path');
const {openXeReference} = require('./xe-reference-page.cjs');

const root = resolve('apps/web');
const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname
    .replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', {
      '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
      '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png',
      '.svg': 'image/svg+xml', '.otf': 'font/otf', '.woff2': 'font/woff2',
    }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const DOC = [
  '\\documentclass{article}',
  '\\usepackage{algorithm}',
  '\\begin{document}',
  '\\listofalgorithms',
  '',
  '\\section{Alpha}',
  '',
  '\\begin{algorithm}[H]',
  '\\caption{Mixed 中文 Caption $y=x^2$}',
  '\\label{alg:browser}',
  'Body text $a+b$.',
  '\\end{algorithm}',
  '',
  'After.',
  '\\end{document}',
  '',
].join('\n');

async function loadFile(page, name, text) {
  await page.locator('input#file').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(text),
  });
}
const sourceText = page => page.evaluate(() =>
  [...document.querySelectorAll('.cm-content .cm-line')].map(line => line.textContent).join('\n'));

module.exports = async function test(context, url) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await openXeReference(page, url, {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    await loadFile(page, 'algorithm-step7-browser.tex', DOC);
    await page.waitForFunction(() => document.querySelector('.ProseMirror [data-latex-environment="algorithm"]') &&
      document.querySelector('[data-toc-list="loa"] .toc-entry'));
    await page.waitForTimeout(1200);

    const initial = await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      const json = editor.getJSON();
      const block = json.content.find(node => node.type === 'blockquote');
      const caption = block?.content?.find(node => node.attrs?.algorithmCaption);
      const list = document.querySelector('[data-toc-list="loa"]');
      return {
        blockType: block?.type,
        environment: block?.attrs?.latexEnvironment,
        placement: block?.attrs?.placement,
        fixed: block?.attrs?.fixed,
        captionPosition: block?.attrs?.captionPosition,
        captionText: caption?.content?.filter(node => node.type === 'text').map(node => node.text).join(''),
        captionHasMath: caption?.content?.some(node => node.type === 'math' && node.attrs.latex === 'y=x^2'),
        listTitle: list?.querySelector('.toc-title')?.textContent?.trim(),
        rows: [...(list?.querySelectorAll('.toc-entry') ?? [])].map(row => ({
          number: row.querySelector('.toc-number')?.textContent?.trim(),
          text: row.querySelector('.toc-entry-text')?.textContent?.trim(),
          page: row.querySelector('.toc-page')?.textContent?.trim(),
        })),
        label: document.querySelector('.algorithm-caption-label')?.textContent?.trim(),
        rawBodyPresent: Boolean(block?.content?.some(node => node.type === 'paragraph')),
      };
    });
    assert.equal(initial.blockType, 'blockquote');
    assert.equal(initial.environment, 'algorithm');
    assert.equal(initial.placement, 'H');
    assert.equal(initial.fixed, true);
    assert.equal(initial.captionPosition, 'above');
    assert.ok(initial.captionText.includes('Mixed 中文 Caption'));
    assert.equal(initial.captionHasMath, true);
    assert.equal(initial.listTitle, 'List of Algorithms');
    assert.equal(initial.rows.length, 1);
    assert.equal(initial.rows[0].number, '1');
    assert.ok(initial.rows[0].text.includes('Mixed 中文 Caption'));
    assert.match(initial.rows[0].page, /^\d+$/);
    assert.equal(initial.label, 'Algorithm 1:');

    const sourceBefore = await page.evaluate(async () => {
      document.querySelector('[data-source-mode="source"]').click();
      await new Promise(resolve => setTimeout(resolve, 150));
      return [...document.querySelectorAll('.cm-content .cm-line')].map(line => line.textContent).join('\n');
    });
    assert.ok(sourceBefore.includes('\\begin{algorithm}[H]'));
    assert.ok(sourceBefore.includes('\\caption{Mixed 中文 Caption $y=x^2$}'));
    await page.locator('[data-source-mode="body"]').click();
    await page.waitForTimeout(300);

    await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let target = null;
      editor.state.doc.descendants((node, position) => {
        if (target !== null) return false;
        if (node.type.name === 'paragraph' && node.attrs.algorithmCaption) {
          target = position + node.nodeSize - 1;
        }
        return true;
      });
      if (target === null) throw new Error('algorithm caption paragraph not found');
      editor.chain().focus().setTextSelection(target).insertContent(' Edited').run();
    });
    await page.waitForFunction(() => {
      const list = document.querySelector('[data-toc-list="loa"]');
      return list?.querySelector('.toc-entry-text')?.textContent?.includes('Edited');
    });
    const edited = await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      const block = editor.getJSON().content.find(node => node.type === 'blockquote');
      const caption = block?.content?.find(node => node.attrs?.algorithmCaption);
      return {
        text: caption?.content?.filter(node => node.type === 'text').map(node => node.text).join(''),
        listText: document.querySelector('[data-toc-list="loa"] .toc-entry-text')?.textContent?.trim(),
        label: document.querySelector('.algorithm-caption-label')?.textContent?.trim(),
      };
    });
    assert.ok(edited.text.includes('Edited'));
    assert.ok(edited.listText.includes('Edited'));
    assert.equal(edited.label, 'Algorithm 1:');
    const sourceEdited = await page.evaluate(async () => {
      document.querySelector('[data-source-mode="source"]').click();
      await new Promise(resolve => setTimeout(resolve, 150));
      return [...document.querySelectorAll('.cm-content .cm-line')].map(line => line.textContent).join('\n');
    });
    assert.ok(sourceEdited.includes('\\caption{Mixed 中文 Caption $y=x^2$ Edited}'));
    assert.ok(sourceEdited.includes('\\label{alg:browser}'));
    assert.ok(sourceEdited.includes('Body text $a+b$.'));
    assert.ok(sourceEdited.includes('\\begin{algorithm}[H]'));
    await page.locator('[data-source-mode="body"]').click();
    await page.waitForTimeout(300);

    await page.evaluate(() => document.querySelector('.ProseMirror').editor.chain().focus().undo().run());
    await page.waitForFunction(() => {
      const list = document.querySelector('[data-toc-list="loa"]');
      return list?.querySelector('.toc-entry-text')?.textContent?.includes('Caption') &&
        !list.querySelector('.toc-entry-text').textContent.includes('Edited');
    });
    const undone = await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      const block = editor.getJSON().content.find(node => node.type === 'blockquote');
      const caption = block?.content?.find(node => node.attrs?.algorithmCaption);
      return caption?.content?.filter(node => node.type === 'text').map(node => node.text).join('') ?? '';
    });
    assert.ok(!undone.includes('Edited'));
    await page.evaluate(() => document.querySelector('.ProseMirror').editor.chain().focus().redo().run());
    await page.waitForFunction(() => {
      const list = document.querySelector('[data-toc-list="loa"]');
      return list?.querySelector('.toc-entry-text')?.textContent?.includes('Edited');
    });
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
};

if (require.main === module) {
  (async () => {
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const browser = await chromium.launch({headless: true});
    try {
      const context = await browser.newContext({viewport: {width: 1400, height: 1000}, locale: 'zh-CN'});
      await module.exports(context, `http://127.0.0.1:${server.address().port}`);
      console.log('PASS Step 7 browser: algorithm caption edit, LOA page, undo/redo and source patch');
      await context.close();
    } finally {
      await browser.close();
      server.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
}
