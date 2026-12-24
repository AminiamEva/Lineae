const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const {createXeReferenceServer} = require('./xe-reference-page.cjs');
const {openFileRibbon} = require('./workspace-ui-helpers.cjs');

const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jB9kAAAAASUVORK5CYII=',
  'base64');
const projectSource = graphicspath => String.raw`\documentclass{article}
\usepackage{graphicx}
${graphicspath ? '\\graphicspath{{figures/}}\n' : ''}\begin{document}

Body text before the figure.
\end{document}`;

async function listProjectFiles(page, name) {
  return page.evaluate(async name => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(name);
    const files = [];
    const visit = async (handle, prefix) => {
      for await (const [childName, child] of handle.entries()) {
        const path = prefix ? prefix + '/' + childName : childName;
        if (child.kind === 'directory') await visit(child, path);
        else files.push(path);
      }
    };
    await visit(dir, '');
    return files.sort();
  }, name);
}

async function runProject(browser, url, {name, source, imageName, expectedPath, expectedFiles}) {
  const page = await browser.newPage({locale: 'en-US', viewport: {width: 1440, height: 900}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url, {waitUntil: 'networkidle'});
  await openFileRibbon(page);
  await page.evaluate(async ({name, source, pixel, imageName}) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(name, {create: true});
    const handle = await dir.getFileHandle('main.tex', {create: true});
    const writable = await handle.createWritable();
    await writable.write(source);
    await writable.close();
    window.__projectImage = Uint8Array.from(atob(pixel), char => char.charCodeAt(0));
    window.showDirectoryPicker = async () => dir;
  }, {name, source, pixel: pixel.toString('base64'), imageName});
  await page.locator('#project-open').click();
  await page.waitForFunction(() => {
    const tree = document.querySelector('.project-tree');
    const listed = tree && [...tree.querySelectorAll('[data-file-id]')].some(node => node.textContent.includes('main.tex'));
    const text = document.querySelector('.ProseMirror')?.textContent ?? '';
    return listed && text.includes('Body text before the figure.');
  }, null, {timeout: 20000});
  await page.evaluate(({imageName}) => {
    const paper = document.querySelector('.ProseMirror');
    const rect = paper.getBoundingClientRect();
    const transfer = new DataTransfer();
    transfer.items.add(new File([window.__projectImage], imageName, {type: 'image/png'}));
    paper.dispatchEvent(new DragEvent('drop', {
      bubbles: true, cancelable: true, dataTransfer: transfer,
      clientX: rect.left + rect.width / 2, clientY: rect.top + 40,
    }));
  }, {imageName});
  await page.waitForFunction(() =>
    document.querySelectorAll('.document-image[data-resource-state=ready]').length === 1, null, {timeout: 15000});
  const path = await page.evaluate(() => document.querySelector('.ProseMirror').editor.getJSON()
    .content.find(node => node.type === 'documentImage')?.attrs.path ?? null);
  const files = await listProjectFiles(page, name);
  assert.equal(path, expectedPath, 'the inserted reference matches the stored file');
  for (const file of expectedFiles) assert.ok(files.includes(file), `${file} exists: ${files.join(', ')}`);
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const server = createXeReferenceServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const url = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({headless: true, executablePath: process.env.LINEAE_CHROMIUM_EXECUTABLE});
  try {
    const withGraphicspath = 'graphicspath-' + crypto.randomUUID();
    await runProject(browser, url, {
      name: withGraphicspath, source: projectSource(true), imageName: 'plot.png',
      expectedPath: 'figures/plot.png', expectedFiles: ['figures/plot.png'],
    });
    const withoutGraphicspath = 'root-' + crypto.randomUUID();
    await runProject(browser, url, {
      name: withoutGraphicspath, source: projectSource(false), imageName: 'photo.png',
      expectedPath: 'photo.png', expectedFiles: ['photo.png'],
    });
    console.log('PASS: inserted project figures are saved in the .tex graphicspath directory (or the root)');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
