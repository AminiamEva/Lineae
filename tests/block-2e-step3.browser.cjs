const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readFile, writeFile, mkdir, mkdtemp, rm} = require('node:fs/promises');
const {resolve, extname, sep, join} = require('node:path');
const {tmpdir} = require('node:os');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname.replace(/\/$/, '/index.html');
  const file = resolve(root, '.' + pathname);
  if (!file.startsWith(root + sep)) return res.writeHead(403).end();
  try {
    res.setHeader('Content-Type', {'.js':'text/javascript','.mjs':'text/javascript',
      '.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}[extname(file)] ?? 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.writeHead(404).end(); }
});

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAGQAAAAyCAYAAACqNX6+AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAACGSURBVHhe7cgxAQAwEISw82/6KwABdGDIkm27fAURFyIuRFyIuBBxIeJCxIWICxEXIi5EXIi4EHEh4kLEhYgLERciLkRciLgQcSHiQsSFiAsRFyIuRFyIuBBxIeJCxIWICxEXIi5EXIi4EHEh4kLEhYgLERciLkRciLgQcSHiQsSFiAsR0QOzm3WWgj7GIwAAAABJRU5ErkJggg==', 'base64');
const px = value => Number.parseFloat(value);

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({headless: true});
  const assets = await mkdtemp(join(tmpdir(), 'lineae-2e-step3-browser-'));
  try {
    await mkdir(join(assets, 'figures'));
    await writeFile(join(assets, 'figures', 'unit.png'), png);
    const page = await browser.newPage({viewport: {width: 1440, height: 1000}, locale: 'en-US'});
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, {waitUntil: 'networkidle'});
    await page.waitForTimeout(700);
    const source = `\\documentclass{article}\n\\usepackage{graphicx}\n\\usepackage{adjustbox}\n\\begin{document}\n`
      + `\\begin{figure}[H]\\centering\\includegraphics[width=2cm]{figures/unit.png}\\caption{Width}\\end{figure}\n\n`
      + `\\begin{figure}[H]\\centering\\includegraphics[angle=90]{figures/unit.png}\\caption{Rotated}\\end{figure}\n\n`
      + `\\begin{figure}[H]\\centering\\includegraphics[trim=10bp 5bp 20bp 5bp,clip]{figures/unit.png}\\caption{Trim}\\end{figure}\n\n`
      + `\\end{document}\n`;
    await page.locator('input[type=file]').setInputFiles({
      name: 'geometry.tex', mimeType: 'text/plain', buffer: Buffer.from(source),
    });
    await page.locator('[data-source-mode=body]').click();
    await page.locator('[data-group=files]').click();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('[data-tool=assets]').click();
    await (await chooser).setFiles(assets);
    await page.waitForFunction(() => document.querySelectorAll('.document-image[data-image-geometry=complete]').length === 3);
    const result = await page.evaluate(() => [...document.querySelectorAll('.document-image')].map(element => ({
      width: element.dataset.imageWidth,
      height: element.dataset.imageHeight,
      depth: element.dataset.imageDepth,
      baseline: element.dataset.imageBaseline,
      visibleWidth: element.dataset.imageVisiblewidth,
      visibleHeight: element.dataset.imageVisibleheight,
      overflow: getComputedStyle(element.querySelector('.document-image-frame')).overflow,
      frameWidth: element.querySelector('.document-image-frame').getBoundingClientRect().width,
    })));
    assert.equal(result.length, 3);
    const [width, rotated, trimmed] = result;
    assert.ok(Math.abs(px(width.width) - 2 * 96 / 2.54) < 0.1, '2cm width');
    assert.ok(Math.abs(px(width.height) - 96 / 2.54) < 0.1, '2cm width preserves the 2:1 aspect');
    assert.ok(Math.abs(px(rotated.width) - 50) < 0.1 && Math.abs(px(rotated.height) - 100) < 0.1,
      '90 degree rotation swaps the TeX box axes');
    assert.equal(px(rotated.baseline), 0, 'rotation baseline comes from TeX box depth');
    assert.ok(Math.abs(px(trimmed.width) - (100 - 30 * 96 / 72)) < 0.1, 'trim removes left/right in bp');
    assert.ok(Math.abs(px(trimmed.height) - (50 - 10 * 96 / 72)) < 0.1, 'trim removes bottom/top in bp');
    assert.equal(trimmed.overflow, 'hidden', 'clip controls the visible area, not the resource file');
    assert.deepEqual(errors, []);
    console.log('PASS Block 2E geometry NodeView browser check');
  } finally {
    await browser.close();
    server.close();
    await rm(assets, {recursive: true, force: true});
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
  server.close();
});
