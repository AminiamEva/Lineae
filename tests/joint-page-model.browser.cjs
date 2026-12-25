// Step 15 browser acceptance: the same class/option/paper sources are compiled
// with XeLaTeX, loaded into the editor, and the printed page objects are
// compared with the PDF page order. This test deliberately runs in print media
// only after the visible layout has settled, so every sheet is mounted without
// changing the page count.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { resolve, extname, sep, join, dirname } = require('node:path');
const { execFileSync } = require('node:child_process');
const {pdftotextBinary,popplerBinary}=require('./poppler-bin.cjs');
const {withTocloftTaggingFirstaid}=require('./tocloft-tagging.cjs');
const { tmpdir } = require('node:os');
const assert = require('node:assert/strict');

const here = __dirname;
const root = resolve(here, '..', 'apps', 'web');
const logo = resolve(here, '..', 'apps', 'web', 'assets', 'brand', 'lineae-logo.png');
const CASES = [
  'article-twoside-onecolumn-landscape-standard',
  'report-oneside-onecolumn-portrait-standard',
  'book-oneside-onecolumn-portrait-standard',
];

const server = createServer(async (request, response) => {
  const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname.replace(/\/$/, '/index.html'));
  if (!path.startsWith(root + sep)) return response.writeHead(403).end();
  try {
    response.setHeader('Content-Type', { '.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.wasm':'application/wasm','.png':'image/png','.svg':'image/svg+xml','.otf':'font/otf','.woff2':'font/woff2' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});
const tool = name => {
  if (name === 'pdftotext' || name === 'pdffonts' || name === 'pdfinfo') return popplerBinary(name);
  try { const dir = execFileSync('kpsewhich', ['--var-value', 'SELFAUTOLOC'], {encoding:'utf8'}).trim(); return join(dir, process.platform === 'win32' ? name + '.exe' : name); }
  catch { return name; }
};
const has = (command, args) => { try { execFileSync(command, args, {stdio:'ignore'}); return true; } catch { return false; } };

function balanced(text, start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}' && --depth === 0) return {value:text.slice(start + 1, index), end:index + 1};
  }
  return null;
}
function stripTex(value) {
  return String(value ?? '').replace(/\\numberline\s*\{[^{}]*\}/g, '').replace(/\\ignorespaces\b/g, '')
    .replace(/\$[^$]*\$/g, '').replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, '').replace(/[{}]/g, '')
    .replace(/\s+/g, ' ').trim();
}
function parseContents(text) {
  const entries = [];
  let index = 0;
  while ((index = text.indexOf('\\contentsline', index)) >= 0) {
    let cursor = index + '\\contentsline'.length;
    const skip = () => { while (cursor < text.length && /\s/.test(text[cursor])) cursor++; };
    skip();
    const level = balanced(text, cursor); if (!level) { index = cursor; continue; }
    cursor = level.end; skip();
    const title = balanced(text, cursor); if (!title) { index = cursor; continue; }
    cursor = title.end; skip();
    const page = balanced(text, cursor); if (!page) { index = cursor; continue; }
    const split = /^\\numberline\s*\{([^{}]*)\}([\s\S]*)$/.exec(title.value.trim());
    entries.push({number:split?.[1]?.trim() ?? '', title:stripTex(split?.[2] ?? title.value), page:page.value.trim()});
    index = page.end;
  }
  return entries;
}
function bboxPages(pdf, dir) {
  const xml = join(dir, 'browser-words-' + Math.random().toString(36).slice(2) + '.xhtml');
  execFileSync(tool('pdftotext'), ['-bbox-layout', '-enc', 'UTF-8', pdf, xml], {encoding:'utf8'});
  return [...readFileSync(xml, 'utf8').matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)].map(page =>
    [...page[2].matchAll(/<word\b[^>]*>([^<]*)<\/word>/g)].map(word => word[1]).join(' ').replace(/\s+/g, ' ').trim());
}
// A single-file browser import cannot resolve the bitmap referenced by
// \includegraphics and renders a tall missing-resource placeholder. The browser
// comparison therefore compiles the same text/tables without figure floats;
// figure, caption and LOF fidelity is covered by the full PDF matrix.
const browserSource = source => source.replace(/\\begin\{figure\}[\s\S]*?\\end\{figure\}\n/g, '');
const compact = value => String(value ?? '').replace(/\s+/g, '');
const normalized = value => compact(value).toLowerCase();

async function settle(page) {
  await page.waitForFunction(() => {
    const node = document.querySelector('.document-page');
    return node && Number(node.dataset.pageCount) > 0 && !node.dataset.paginationMeasuring;
  }, null, {timeout:60000});
  let last = -1;
  for (let attempt = 0; attempt < 20; attempt++) {
    await page.waitForTimeout(250);
    const count = await page.evaluate(() => Number(document.querySelector('.document-page')?.dataset.pageCount ?? 0));
    if (count === last) return count;
    last = count;
  }
  return last;
}

function snapshot(page) {
  return page.evaluate(() => {
    const sheets = [...document.querySelectorAll('.document-sheet')];
    const rects = sheets.map(sheet => {
      const rect = sheet.getBoundingClientRect();
      return {top:rect.top, bottom:rect.bottom, left:rect.left, right:rect.right};
    });
    const pageAt = top => rects.findIndex(rect => top >= rect.top - 1 && top < rect.bottom + 1);
    return {
      pageCount: Number(document.querySelector('.document-page').dataset.pageCount),
      sheets: sheets.map((sheet, index) => ({
        index, parity:sheet.dataset.parity ?? '', plain:sheet.dataset.plainPage ?? '',
        header:[...sheet.querySelectorAll('.document-page-header span')].map(node => node.textContent).filter(Boolean),
        footer:[...sheet.querySelectorAll('.document-page-footer span')].map(node => node.textContent).filter(Boolean),
        number:sheet.querySelector('.document-page-number')?.textContent ?? '',
        rect:rects[index],
      })),
      headings: [...document.querySelectorAll('.ProseMirror h1,.ProseMirror h2,.ProseMirror h3,.ProseMirror h4')].map(heading => ({
        command: heading.dataset.headingCommand ?? '', number: heading.dataset.sectionNumber ?? '',
        text: heading.textContent.replace(/[\u2800-\u28FF][\s\S]*$/, ''), page: pageAt(heading.getBoundingClientRect().top + 2),
      })).filter(heading => heading.page >= 0),
      lists: [...document.querySelectorAll('[data-toc-view]')].map(block => ({
        kind: block.dataset.tocList ?? 'toc',
        rows: [...block.querySelectorAll('.toc-entry')].map(row => ({
          number: row.querySelector('.toc-number')?.textContent ?? '',
          text: row.querySelector('.toc-entry-text')?.textContent ?? '',
          page: row.querySelector('.toc-page')?.textContent?.trim() ?? '',
          leader: row.querySelector('.toc-leader')?.textContent ?? '',
          leaderKind: row.querySelector('.toc-leader')?.dataset.tocLeader ?? '',
          pageNumbers: row.dataset.tocPageNumbers !== 'false',
        })),
      })),
    };
  });
}

(async () => {
  if (!has('xelatex', ['--version']) || !has(tool('pdftotext'), ['-v']) || !has(tool('pdfinfo'), ['-v'])) {
    console.log('SKIP Step 15 browser: xelatex + poppler required');
    return;
  }
  const { jointDocument, jointCases } = await import('./fixtures/joint-page-model-cases.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'lineae-joint-browser-'));
  copyFileSync(logo, join(dir, 'logo.png'));
  const pdfFacts = new Map();
  try {
    for (const id of CASES) {
      const spec = jointCases.find(item => item.id === id);
      assert.ok(spec, id);
      writeFileSync(join(dir, id + '.tex'), withTocloftTaggingFirstaid(browserSource(jointDocument(spec))));
      let state = null, stable = false;
      for (let pass = 1; pass <= 4; pass++) {
        execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', id + '.tex'], {cwd:dir, encoding:'utf8', stdio:['ignore','pipe','pipe'], maxBuffer:16*1024*1024});
        const next = ['aux','toc','lof','lot'].map(ext => readFileSync(join(dir, `${id}.${ext}`), 'utf8')).join('\u0000');
        if (pass >= 2 && next === state) { stable = true; break; }
        state = next;
      }
      assert.ok(stable, `${id}: PDF lists stabilize`);
      const info = execFileSync(tool('pdfinfo'), [join(dir, id + '.pdf')], {encoding:'utf8'});
      pdfFacts.set(id, {
        pages: Number(/^Pages:\s+(\d+)/m.exec(info)[1]),
        texts: bboxPages(join(dir, id + '.pdf'), dir),
        toc: parseContents(readFileSync(join(dir, id + '.toc'), 'utf8')),
        lof: parseContents(readFileSync(join(dir, id + '.lof'), 'utf8')),
        lot: parseContents(readFileSync(join(dir, id + '.lot'), 'utf8')),
      });
    }

    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const browser = await chromium.launch({headless:true});
    try {
      const page = await browser.newPage({viewport:{width:1400,height:1000}, locale:'en-US'});
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}`, {waitUntil:'networkidle'});
      await page.waitForTimeout(500);

      for (const id of CASES) {
        const source = readFileSync(join(dir, id + '.tex'), 'utf8');
        await page.emulateMedia({media:'screen'});
        await page.locator('input[type=file]').first().setInputFiles({name:id + '.tex', mimeType:'text/plain', buffer:Buffer.from(source)});
        const beforePrint = await settle(page);
        const facts = pdfFacts.get(id);
        assert.equal(beforePrint, facts.pages, `${id}: browser page count equals PDF`);
        await page.emulateMedia({media:'print'});
        await page.waitForTimeout(500);
        const data = await snapshot(page);
        assert.equal(data.pageCount, beforePrint, `${id}: print media keeps the page count`);
        assert.equal(data.sheets.length, facts.pages, `${id}: every PDF page has a mounted sheet`);

        // Heading order and page assignment.
        for (const heading of data.headings) {
          const prefix = normalized(heading.text).slice(0, 24);
          if (!prefix) continue;
          const expected = facts.texts.findLastIndex(text => normalized(text).includes(prefix));
          assert.equal(heading.page, expected, `${id}: heading ${JSON.stringify(heading.text.slice(0, 30))} page`);
        }

        // TOC/LOF/LOT rows: order, text, page column and leader glyphs.
        for (const list of data.lists) {
          const real = facts[list.kind];
          assert.equal(list.rows.length, real.length, `${id}: ${list.kind} row count`);
          for (const [index, row] of list.rows.entries()) {
            assert.equal(compact(row.number + row.text), compact(real[index].number + real[index].title),
              `${id}: ${list.kind} row ${index + 1} text`);
            if (row.pageNumbers && row.page) assert.equal(row.page, real[index].page, `${id}: ${list.kind} row ${index + 1} page`);
            if (row.leaderKind === 'dots' && row.page) assert.match(row.leader, /^\.+$/, `${id}: ${list.kind} row ${index + 1} leaders`);
          }
        }

        // Running heads/footers found in the PDF and on the same sheet.
        for (const sheet of data.sheets) {
          const pdfText = normalized(facts.texts[sheet.index] ?? '');
          for (const header of sheet.header) {
            const prefix = normalized(header).replace(/[0-9ivxlcdm]+$/g, '').slice(0, 6);
            if (prefix) assert.ok(pdfText.includes(prefix), `${id}: page ${sheet.index + 1} header ${JSON.stringify(header)}`);
          }
          if (sheet.number) assert.ok(pdfText.includes(normalized(sheet.number)), `${id}: page ${sheet.index + 1} number ${sheet.number}`);
        }

        console.log(`PASS ${id}: ${data.pageCount} pages, ${data.headings.length} headings, ${data.lists.map(list => list.kind + ':' + list.rows.length).join(' ')}`);
      }

      // A narrow title edit in the first fancy document must survive the
      // source round-trip with all class/package lines intact.
      const id = CASES[0];
      const source = readFileSync(join(dir, id + '.tex'), 'utf8');
      await page.emulateMedia({media:'screen'});
      await page.locator('input[type=file]').first().setInputFiles({name:id + '.tex', mimeType:'text/plain', buffer:Buffer.from(source)});
      await settle(page);
      const heading = page.locator('.ProseMirror h1[data-heading-command="chapter"], .ProseMirror h1[data-heading-command="section"]').first();
      await heading.click();
      await page.keyboard.press('End');
      await page.keyboard.insertText('Q');
      await page.waitForTimeout(800);
      await page.locator('[data-source-mode="source"]').click();
      await page.waitForFunction(() => document.querySelector('.cm-content'));
      const edited = await page.locator('.cm-content').innerText();
      assert.match(edited, /Q/);
      for (const line of source.split('\n').filter(line => line.startsWith('\\documentclass') || line.startsWith('\\usepackage[') || line.startsWith('\\setCJK'))) {
        assert.ok(edited.includes(line), `${id}: source edit keeps ${line}`);
      }
      assert.deepEqual(errors, []);
      console.log('PASS Step 15 browser: page order, furniture, TOC leaders and source edit');
    } finally {
      await browser.close();
    }
  } finally {
    server.close();
    rmSync(dir, {recursive:true, force:true});
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });



