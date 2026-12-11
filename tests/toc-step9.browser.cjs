// Step 9 browser evidence: titletoc/tocloft entry formatting is rendered from
// the model. Leaders are real measured dot glyphs (never a tiled background
// that can paint through text), long mixed titles wrap, page-number width and
// suppression come from the preamble, and tocdata stays a separate element.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { readFileSync: readSync } = require('node:fs');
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

async function measure(page) {
  return page.evaluate(() => [...document.querySelectorAll('[data-toc-view]')].map(block => ({
    list: block.dataset.tocList ?? 'toc',
    title: block.querySelector('.toc-title')?.textContent?.trim() ?? '',
    pnumwidth: getComputedStyle(block).getPropertyValue('--toc-pnumwidth').trim(),
    tocrmarg: getComputedStyle(block).getPropertyValue('--toc-tocrmarg').trim(),
    separators: [...block.querySelectorAll('.toc-inline-separator')].map(node => node.textContent),
    rows: [...block.querySelectorAll('.toc-entry')].map(row => {
      const inline = row.dataset.tocInline;
      const text = row.querySelector('.toc-entry-text');
      const data = row.querySelector('.toc-data');
      const leader = row.querySelector('.toc-leader');
      const page = row.querySelector('.toc-page');
      const range = document.createRange();
      if (text) range.selectNodeContents(text);
      const lines = text ? [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0) : [];
      const tops = [];
      for (const top of lines.map(rect => rect.top).sort((a, b) => a - b)) {
        if (!tops.length || top - tops[tops.length - 1] > 10) tops.push(top);
      }
      const leaderStyle = leader ? getComputedStyle(leader) : null;
      const lastLine = lines.at(-1) ?? null;
      return {
        lastLineRight: lastLine?.right ?? 0,
        lastLineTop: lastLine?.top ?? 0,
        leaderTop: leader ? leader.getBoundingClientRect().top : 0,
        number: row.querySelector('.toc-number')?.textContent?.trim() ?? '',
        text: text?.textContent?.trim() ?? '',
        data: data && !data.hidden ? data.textContent.trim() : '',
        page: page?.textContent?.trim() ?? '',
        pageNumbers: row.dataset.tocPageNumbers,
        indent: getComputedStyle(row).getPropertyValue('--toc-indent').trim(),
        numwidth: getComputedStyle(row).getPropertyValue('--toc-numwidth').trim(),
        leaderType: leader?.dataset.tocLeader ?? null,
        leaderBackground: leaderStyle?.backgroundImage ?? null,
        leaderText: leader?.textContent ?? '',
        leaderWidth: leader ? leader.getBoundingClientRect().width : 0,
        leaderLeft: leader ? leader.getBoundingClientRect().left : 0,
        leaderPosition: leaderStyle?.position ?? '', leaderDisplay: leaderStyle?.display ?? '',
        inlineLeft: leader?.style?.left ?? '', textLeft: text?.getBoundingClientRect().left ?? 0,
        bodyLeft: row.querySelector('.toc-entry-body')?.getBoundingClientRect().left ?? 0,
        textRight: text ? text.getBoundingClientRect().right : 0,
        dataRight: data && !data.hidden ? data.getBoundingClientRect().right : 0,
        lines: tops.length,
        inline,
      };
    }),
  })));
}

async function load(page, file, count = 3) {
  await page.locator('input[type=file]').first().setInputFiles({
    name: file.split(/[\\/]/).pop(), mimeType: 'text/plain', buffer: readSync(file),
  });
  await page.waitForFunction(expected => document.querySelectorAll('[data-toc-view]').length === expected,
    count, { timeout: 30000 });
  await page.waitForTimeout(2000);
  return measure(page);
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    const titletoc = await load(page, resolve(__dirname, 'fixtures', 'toc-step9-titletoc.tex'));
    assert.deepEqual(errors, []);
    const [toc, lof, lot] = titletoc;
    assert.deepEqual(titletoc.map(block => block.title), ['目录', '插图', '表格']);
    assert.equal(toc.pnumwidth, '2.8em');
    assert.equal(toc.tocrmarg, '2.55em');
    assert.equal(toc.rows[0].data, 'Author One', 'tocdata renders separately from the title');
    assert.ok(!toc.rows[0].text.includes('Author'), 'tocdata is not mixed into the title');
    assert.equal(toc.rows[1].data, '', 'tocdata is consumed by one entry');
    assert.equal(lof.rows[1].data, 'Artist One');
    assert.equal(lot.rows[0].leaderType, 'none');
    assert.ok(toc.rows.some(row => row.leaderType === 'none' && row.pageNumbers === 'true'), 'a level without a leader still prints its page');
    assert.ok(toc.rows.some(row => row.lines > 1), 'long mixed titles wrap in the browser');
    for (const row of toc.rows.filter(item => item.number.startsWith('1.') || item.number.startsWith('2.1'))) {
      assert.ok(Number.parseFloat(row.indent) > 0, `subsection ${row.number} is indented`);
    }

    const tocloft = await load(page, resolve(__dirname, 'fixtures', 'toc-step9-tocloft.tex'));
    assert.deepEqual(errors, []);
    const [bookToc, bookLof, bookLot] = tocloft;
    assert.equal(bookToc.pnumwidth, '2.8em');
    assert.equal(bookToc.tocrmarg, '3.4em');
    const subsection = bookToc.rows.find(row => row.number === '1.1.1');
    assert.ok(subsection, 'tocloft subsection entry exists');
    assert.equal(subsection.pageNumbers, 'false');
    assert.equal(subsection.page, '', 'cftpagenumbersoff removes the page number');
    assert.equal(subsection.leaderType, 'none', 'cftpagenumbersoff removes the leader');
    assert.equal(bookLot.rows[0].leaderType, 'none', 'table has no leader');
    assert.equal(bookLof.rows[0].leaderType, 'dots', 'figure keeps its leader');

    for (const block of [...titletoc, ...tocloft]) {
      for (const row of block.rows) {
        assert.equal(row.leaderBackground, 'none', `${block.list} ${row.text} uses no tiled background dots`);
        if (row.leaderType === 'dots' && row.leaderWidth > 0) {
          assert.match(row.leaderText, /^\.+$/, `${row.text} leader is real dot glyphs`);
          const right = Math.max(row.textRight, row.dataRight);
          assert.ok(row.leaderLeft >= right - 1.5,
            `${row.text} leader starts after the text (${row.leaderLeft} vs ${right})`);
        }
        if (row.leaderType === 'none') assert.equal(row.leaderText, '');
      }
    }

    const inline = await load(page, resolve(__dirname, 'fixtures', 'toc-step9-inline.tex'), 1);
    const [inlineToc] = inline;
    assert.ok(inlineToc.rows.length >= 3, 'inline titlecontents keeps every section row');
    assert.ok(inlineToc.rows.every(row => row.inline === 'true'), 'inline titlecontents rows carry the inline flag');
    assert.deepEqual(inlineToc.separators, ['·', '·'], 'inline titlecontents reuses the authored separator');
    for (const row of inlineToc.rows) assert.equal(row.leaderType, 'none', 'inline entries do not add a dotted leader');

    console.log(`PASS Step 9 browser: titletoc ${toc.rows.length}/${lof.rows.length}/${lot.rows.length}, tocloft ${bookToc.rows.length}/${bookLof.rows.length}/${bookLot.rows.length}`);
  } finally {
    await browser.close();
  }
  server.close();
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
