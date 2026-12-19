// Step 12: TOC layout follows standard-class indent/numwidth/leader rules and
// keeps part/chapter/article-section entries out of the dotted-entry branch.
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
    response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.svg': 'image/svg+xml' }[extname(path)] ?? 'application/octet-stream');
    response.end(await readFile(path));
  } catch { response.writeHead(404).end(); }
});

const longTitle = Array.from({ length: 6 }, () => '长标题悬掛縮排测试').join('');

const articleSource = [
  '\\documentclass{article}',
  '\\usepackage[margin=22mm]{geometry}',
  '\\begin{document}',
  '\\tableofcontents',
  '\\section{第一节}',
  '短段落。',
  '\\subsection{短小节}',
  '短段落。',
  '\\subsection{改变$R_1$的影响}',
  '短段落。',
  `\\subsection{${longTitle}}`,
  '短段落。',
  '\\subsubsection{三级小节}',
  '短段落。',
  '\\end{document}',
].join('\n\n');

const bookSource = [
  '\\documentclass{book}',
  '\\usepackage[margin=22mm]{geometry}',
  '\\begin{document}',
  '\\tableofcontents',
  '\\part{第一部分}',
  '\\chapter{第一章测试}',
  '正文。',
  '\\section{小节标题}',
  '正文。',
  '\\end{document}',
].join('\n\n');

const chineseSource = articleSource
  .replace('\\documentclass{article}', '\\documentclass[12pt]{article}')
  .replace('\\begin{document}', '\\usepackage[UTF8]{ctex}\n\\begin{document}');

async function readToc(page) {
  return page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-toc-view] .toc-entry')].map(row => {
      const number = row.querySelector('.toc-number');
      const text = row.querySelector('.toc-entry-text');
      const leader = row.querySelector('.toc-leader');
      const pageNumber = row.querySelector('.toc-page');
      const rowRect = row.getBoundingClientRect();
      const style = getComputedStyle(row);
      const leaderStyle = leader ? getComputedStyle(leader) : null;
      const pageRect = pageNumber.getBoundingClientRect();
      const textRect = text.getBoundingClientRect();
      const numberRect = number.getBoundingClientRect();
      const lineHeight = Number.parseFloat(style.lineHeight) || textRect.height;
      return {
        command: row.dataset.tocCommand,
        depth: Number(row.dataset.tocDepth),
        special: row.dataset.tocSpecial === 'true',
        bold: Number(style.fontWeight) >= 700,
        indent: row.style.getPropertyValue('--toc-indent'),
        numwidth: row.style.getPropertyValue('--toc-numwidth'),
        paddingRight: Number.parseFloat(style.paddingRight),
        leaderDisplay: leaderStyle?.display ?? 'none',
        leaderType: leader?.dataset.tocLeader ?? null,
        leaderWidth: leader ? leader.getBoundingClientRect().width : 0,
        leaderRight: leader ? leader.getBoundingClientRect().right : 0,
        math: text.querySelector('math-field')?.getAttribute('aria-label'),
        firstDot: (() => {
          if (!leader?.firstChild) return null;
          const range = document.createRange();
          range.setStart(leader.firstChild, 0); range.setEnd(leader.firstChild, 1);
          return range.getBoundingClientRect().left - rowRect.left;
        })(),
        dotStep: (() => {
          const dot = leader?.firstChild;
          if (!dot || dot.nodeType !== Node.TEXT_NODE || dot.data.length < 2) return NaN;
          const first = document.createRange(), second = document.createRange();
          first.setStart(dot, 0); first.setEnd(dot, 1);
          second.setStart(dot, 1); second.setEnd(dot, 2);
          return second.getBoundingClientRect().left - first.getBoundingClientRect().left;
        })(),
        fontSize: Number.parseFloat(style.fontSize),
        font: leaderStyle?.font,
        fontFamily: leaderStyle?.fontFamily,
        text: text.textContent,
        lines: Math.round(textRect.height / (lineHeight || textRect.height)) || 1,
        textHeight: textRect.height,
        textLeft: textRect.left,
        numberRight: numberRect.right,
        pageRight: pageRect.right,
        pageBottom: pageRect.bottom,
        rowRight: rowRect.right,
        rowBottom: rowRect.bottom,
        overflow: row.scrollWidth - row.clientWidth,
      };
    });
    const title = document.querySelector('[data-toc-view] .toc-title');
    const titleStyle = title ? getComputedStyle(title) : null;
    const body = document.querySelector('.ProseMirror');
    return {
      chapters: document.querySelector('[data-toc-view]')?.dataset.tocChapters,
      rows,
      title: title ? {
        textAlign: titleStyle.textAlign,
        fontSize: Number.parseFloat(titleStyle.fontSize),
        lineHeight: Number.parseFloat(titleStyle.lineHeight),
        top: title.getBoundingClientRect().top,
        bodyTop: body.getBoundingClientRect().top,
        baseline: (() => {
          const mark = document.createElement('i');
          mark.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
          title.append(mark);
          const y = mark.getBoundingClientRect().top;
          mark.remove();
          return y;
        })(),
      } : null,
    };
  });
}

function assertDotStep(row, texWidth, label) {
  const expected = texWidth * 96 / 72.27;
  assert.ok(Math.abs(row.dotStep - expected) <= .08,
    `${label} dot step is ${row.dotStep}px at font size ${row.fontSize}px (${row.font}; ${row.fontFamily}), XeLaTeX ${expected}px`);
}

async function run(browser, source, name) {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.addInitScript(() => {
      const pin = () => { document.documentElement.dataset.typesettingEngine = 'xelatex'; };
      if (document.documentElement) pin();
      else document.addEventListener('readystatechange', pin, { once: true });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    await page.locator('input[type=file]').first().setInputFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(source) });
    await page.waitForFunction(() => document.querySelector('[data-toc-view] .toc-entry'), { timeout: 30000 });
    await page.waitForTimeout(1600);
    const result = await readToc(page);
    assert.deepEqual(errors, [], `${name} page errors`);
    for (const row of result.rows) {
      assert.ok(row.overflow <= 1, `${row.command} overflows horizontally by ${row.overflow}px`);
      assert.ok(Math.abs(row.pageRight - (row.rowRight - row.paddingRight)) < 2.5, `${row.command} page number not right-aligned (${row.pageRight} vs ${row.rowRight - row.paddingRight})`);
      assert.ok(row.textLeft >= row.numberRight - 0.5, `${row.command} title overlaps number box`);
    }
    return result;
  } finally { await page.close(); }
}

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ headless: true });
  try {
    const article = await run(browser, articleSource, 'article.tex');
    assert.equal(article.chapters, 'false');
    const section = article.rows.find(row => row.command === 'section');
    const subsection = article.rows.find(row => row.command === 'subsection' && row.text.includes('短小节'));
    const wrapped = article.rows.find(row => row.command === 'subsection' && row.text.startsWith('长标题'));
    const subsubsection = article.rows.find(row => row.command === 'subsubsection');
    assert.ok(section && subsection && wrapped && subsubsection, 'article TOC has all levels');
    assert.deepEqual([section.indent, section.numwidth, section.special], ['0em', '1.5em', true], 'article section special');
    assert.ok(section.leaderDisplay === 'none', 'article section has no dotted leader');
    assert.ok(section.bold, 'article section is bold');
    assert.deepEqual([subsection.indent, subsection.numwidth, subsection.special], ['1.5em', '2.3em', false], 'article subsection params');
    assert.ok(subsection.leaderDisplay !== 'none' && subsection.leaderWidth > 0, 'article subsection has dotted leader');
    assertDotStep(subsection, 7.77988, '10pt article subsection');
    const dotted = article.rows.filter(row => row.leaderType === 'dots' && row.leaderWidth > 0);
    const leaderRights = dotted.map(row => row.leaderRight);
    assert.ok(dotted.length >= 2 && Math.max(...leaderRights) - Math.min(...leaderRights) < 1,
      'TOC leaders share the right edge: ' + JSON.stringify(leaderRights));
    assert.ok(article.rows.some(row => row.math === 'R_1'), 'TOC preserves inline heading math');
    assert.ok(dotted.every(row => row.paddingRight === 0), 'the final line cancels the right skip');
    for (const row of dotted.filter(row => row.firstDot != null)) {
      const steps = (row.firstDot - subsection.firstDot) / subsection.dotStep;
      assert.ok(Math.abs(steps - Math.round(steps)) < .08, 'leader dots share one horizontal grid');
    }
    assert.ok(!subsection.bold, 'article subsection is not bold');
    assert.deepEqual([subsubsection.indent, subsubsection.numwidth], ['3.8em', '3.2em'], 'article subsubsection params');
    assert.ok(wrapped.lines > 1, 'long subsection title wraps');
    assert.ok(Math.abs(wrapped.pageBottom - wrapped.rowBottom) < 3, 'page number sits on the last line of a wrapped entry');

    const book = await run(browser, bookSource, 'book.tex');
    assert.equal(book.chapters, 'true');
    const part = book.rows.find(row => row.command === 'part');
    const chapter = book.rows.find(row => row.command === 'chapter');
    const bookSection = book.rows.find(row => row.command === 'section');
    assert.ok(part && chapter && bookSection, 'book TOC has part/chapter/section');
    assert.equal(part.special, true, 'part is special');
    assert.ok(part.leaderDisplay === 'none' && part.bold, 'part is bold without dotted leader');
    assert.deepEqual([chapter.indent, chapter.numwidth, chapter.special], ['0em', '1.5em', true], 'book chapter params');
    assert.ok(chapter.leaderDisplay === 'none' && chapter.bold, 'book chapter is bold without dotted leader');
    assert.deepEqual([bookSection.indent, bookSection.numwidth, bookSection.special], ['1.5em', '2.3em', false], 'book section params');
    assert.ok(bookSection.leaderDisplay !== 'none' && bookSection.leaderWidth > 0, 'book section has dotted leader');
    // Standard class \tableofcontents: \Large/\Huge left-aligned title on
    // \topskip (article) or after the chapter head (book), baselines from TeX.
    assert.equal(article.title.textAlign, 'left', 'article TOC title alignment');
    assert.ok(Math.abs(article.title.fontSize - 14.4 * 96 / 72.27) < .01, 'article TOC title font size');
    assert.ok(Math.abs(article.title.lineHeight - 18 * 96 / 72.27) < .01, 'article TOC title baseline skip');
    assert.ok(Math.abs(article.title.baseline - article.title.bodyTop - 10 * 96 / 72.27) < 1, 'article TOC title starts at topskip');
    assert.equal(book.title.textAlign, 'left', 'book TOC title alignment');
    assert.ok(Math.abs(book.title.fontSize - 24.88 * 96 / 72.27) < .01, 'book TOC title font size');
    assert.ok(Math.abs(book.title.lineHeight - 30 * 96 / 72.27) < .01, 'book TOC title baseline skip');
    assert.ok(Math.abs(book.title.baseline - book.title.bodyTop - 90 * 96 / 72.27) < 1, 'book TOC title follows chapter head skip');

    const chinese = await run(browser, chineseSource, 'chinese-article.tex');
    const chineseSubsection = chinese.rows.find(row => row.command === 'subsection' && row.text.includes('短小节'));
    assert.ok(chineseSubsection, 'Chinese article TOC has a subsection');
    assertDotStep(chineseSubsection, 9.26392, '12pt Chinese article subsection');

    console.log('PASS TOC standard layout (article + book + Chinese dot leaders)');
  } finally {
    await browser.close();
    server.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
