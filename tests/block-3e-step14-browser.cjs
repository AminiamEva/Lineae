const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const {readFileSync, mkdtempSync, writeFileSync, rmSync} = require('node:fs');
const {resolve, extname, sep, join} = require('node:path');
const {execFileSync} = require('node:child_process');
const {tmpdir} = require('node:os');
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
const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const pdfTools = have('xelatex') && have('python') && have('pdffonts');
const fixture = name => readFileSync(resolve(__dirname, 'fixtures', 'xelatex-3e', name), 'utf8');

const probeSource = String.raw`
import json, os, sys
import pymupdf
root, name = sys.argv[1], sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    spans = []
    for block in page.get_text('rawdict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            for span in line.get('spans', []):
                chars = []
                for ch in span.get('chars', []):
                    value = ch.get('c')
                    code = ord(value) if isinstance(value, str) else (value if isinstance(value, int) else ord(str(value)))
                    chars.append({'c': code, 'origin': [round(ch['origin'][0], 3), round(ch['origin'][1], 3)]})
                spans.append({
                    'text': ''.join(chr(ch['c']) for ch in chars),
                    'font': span.get('font'),
                    'size': round(span.get('size', 0), 3),
                    'color': '#%06x' % span.get('color', 0),
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                    'bbox': [round(x, 3) for x in span['bbox']],
                    'chars': chars,
                })
    drawings = []
    for drawing in page.get_drawings():
        rect = drawing['rect']
        drawings.append({
            'rect': [round(rect.x0, 3), round(rect.y0, 3), round(rect.x1, 3), round(rect.y1, 3)],
            'fill': [round(v, 4) for v in drawing['fill']] if drawing.get('fill') is not None else None,
            'color': [round(v, 4) for v in drawing['color']] if drawing.get('color') is not None else None,
            'width': round(drawing.get('width') or 0, 3),
        })
    pages.append({
        'width': round(page.rect.width, 3), 'height': round(page.rect.height, 3),
        'text': page.get_text(), 'spans': spans, 'drawings': drawings,
    })
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=True))
`;

function compileReference(dir, name, source, passes = 1) {
  writeFileSync(join(dir, `${name}.tex`), source);
  for (let pass = 0; pass < passes; pass++)
    execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], {
      cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000, maxBuffer: 32 * 1024 * 1024,
      env: {...process.env, PYTHONIOENCODING: 'utf-8'},
    });
  const log = readFileSync(join(dir, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(dir, 'probe.py'), probeSource);
  const pdf = JSON.parse(execFileSync('python', ['probe.py', dir, name], {
    cwd: dir, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    env: {...process.env, PYTHONIOENCODING: 'utf-8'},
  }));
  const fonts = execFileSync('pdffonts', [join(dir, `${name}.pdf`)], {
    cwd: dir, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
    env: {...process.env, PYTHONIOENCODING: 'utf-8'},
  });
  return {log, fonts, pages: pdf.pages};
}

async function loadSource(page, name, source) {
  await page.locator('input#file').setInputFiles({
    name, mimeType: 'text/plain', buffer: Buffer.from(source),
  });
  await page.waitForFunction(() => !document.querySelector('.document-page')?.hasAttribute('data-pagination-measuring'),
    null, {timeout: 30000});
}

async function waitStable(page) {
  await page.waitForFunction(async () => {
    await document.fonts.ready;
    const paper = document.querySelector('.document-page');
    return paper && !paper.hasAttribute('data-pagination-measuring') &&
      paper.dataset.pageCount && document.querySelector('.ProseMirror');
  }, null, {timeout: 30000});
  await page.evaluate(async () => {
    for (let count = 0, last = -1, stable = 0; count < 8;) {
      await new Promise(requestAnimationFrame);
      const text = document.querySelector('.document-page')?.dataset.pageCount + ':' +
        document.querySelector('.ProseMirror')?.textContent?.slice(0, 120);
      stable = text === last ? stable + 1 : 0;
      last = text;
      count = stable >= 2 ? 8 : count + 1;
    }
  });
}

async function geometry(page, pdf, needles = [], selectors = []) {
  const measured = await page.evaluate(({pdfPages, needles, selectors}) => {
    const paper = document.querySelector('.document-page');
    const sheet = paper.querySelector('.document-sheets').firstElementChild;
    const sheetRect = sheet.getBoundingClientRect();
    const paperStyle = getComputedStyle(paper);
    const pageWidthPx = parseFloat(paperStyle.getPropertyValue('--page-width')) || sheetRect.width;
    const pageHeightPx = parseFloat(paperStyle.getPropertyValue('--page-height')) || sheetRect.height;
    const scaleX = 0.75 * sheetRect.width / pageWidthPx;
    const scaleY = 0.75 * sheetRect.height / pageHeightPx;
    const gap = parseFloat(paperStyle.getPropertyValue('--page-gap')) || 0;
    const pitch = sheetRect.height + gap;
    const pageFor = rect => Math.max(0, Math.min(pdfPages.length - 1,
      Math.floor((rect.top - sheetRect.top + .01) / pitch)));
    const toPdfRect = rect => {
      const pageIndex = pageFor(rect);
      const pageTop = sheetRect.top + pageIndex * pitch;
      return {
        page: pageIndex,
        x: (rect.left - sheetRect.left) * scaleX,
        top: (rect.top - pageTop) * scaleY,
        y: (rect.bottom - pageTop) * scaleY,
        width: rect.width * scaleX,
        height: rect.height * scaleY,
      };
    };
    const textRect = (needle, occurrence = 0) => {
      let seen = 0;
      const walker = document.createTreeWalker(document.querySelector('.ProseMirror'), NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        let index = 0;
        while ((index = node.data.indexOf(needle, index)) >= 0) {
          if (seen++ === occurrence) {
            const range = document.createRange();
            range.setStart(node, index);
            range.setEnd(node, index + needle.length);
            const rect = range.getBoundingClientRect();
            const style = getComputedStyle(node.parentElement);
            const canvas = document.createElement('canvas').getContext('2d');
            canvas.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ');
            const metrics = canvas.measureText(needle);
            const pageIndex = pageFor(rect);
            const pageTop = sheetRect.top + pageIndex * pitch;
            const ascent = metrics.fontBoundingBoxAscent ?? metrics.actualBoundingBoxAscent ?? 0;
            return {
              page: pageIndex,
              x: (rect.left - sheetRect.left) * scaleX,
              top: (rect.top - pageTop) * scaleY,
              y: (rect.top - pageTop + ascent) * scaleY,
              width: rect.width * scaleX,
              height: rect.height * scaleY,
              font: style.fontFamily,
              fontSize: parseFloat(style.fontSize),
              fontWeight: style.fontWeight,
              color: style.color,
            };
          }
          index += needle.length;
        }
      }
      return null;
    };
    const measureElements = selector => [...document.querySelectorAll(selector)].map(element => {
      const style = getComputedStyle(element);
      return {
        ...toPdfRect(element.getBoundingClientRect()),
        text: element.textContent,
        className: element.className,
        color: style.color,
        backgroundColor: style.backgroundColor,
        font: style.fontFamily,
        fontSize: parseFloat(style.fontSize),
        fontWeight: style.fontWeight,
        whiteSpace: style.whiteSpace,
        marginTop: style.marginTop,
        marginBottom: style.marginBottom,
        dataset: {...element.dataset},
      };
    });
    return {
      pageCount: Number(paper.dataset.pageCount),
      floatPages: [...paper.querySelectorAll('.document-sheet')].map(sheet => sheet.dataset.floatPage === 'true'),
      texts: Object.fromEntries(needles.map(needle => [needle, textRect(needle)])),
      elementGroups: Object.fromEntries(selectors.map(selector => [selector, measureElements(selector)])),
      sheetWidth: sheetRect.width,
      sheetHeight: sheetRect.height,
      boxRects: [...document.querySelector('.ProseMirror').children].map(element => {
        const rect = element.getBoundingClientRect();
        const box = toPdfRect(rect);
        return {...box, tag: element.tagName, className: element.className,
          text: element.textContent.slice(0, 160),
          borderTopWidth: parseFloat(getComputedStyle(element).borderTopWidth) * 72 / 72.27,
          borderBottomWidth: parseFloat(getComputedStyle(element).borderBottomWidth) * 72 / 72.27,
          borderColor: getComputedStyle(element).borderTopColor};
      }),
    };
  }, {pdfPages: pdf.pages, needles, selectors});
  return {
    ...measured,
    text: needle => measured.texts[needle],
    elements: selector => measured.elementGroups[selector] ?? [],
  };
}

function assertTextMatches(actual, expected, label, {x = 2.5, y = 3.5} = {}) {
  assert.ok(actual, `${label} browser text found`);
  assert.ok(expected, `${label} PDF text found`);
  assert.equal(actual.page, expected.page, `${label} page`);
  assert.ok(Math.abs(actual.x - expected.origin[0]) <= x,
    `${label} x ${actual.x} vs ${expected.origin[0]}`);
  assert.ok(Math.abs(actual.y - expected.origin[1]) <= y,
    `${label} baseline ${actual.y} vs ${expected.origin[1]}`);
}

function pdfSpan(pdf, needle, pageIndex = null) {
  return pdf.pages.flatMap((page, index) => page.spans.map(span => ({...span, page: index})))
    .find(span => span.text.includes(needle) && (pageIndex === null || span.page === pageIndex));
}

async function scenarioGeometry(context, url, dir) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await openXeReference(page, url, {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);

    const listingSource = fixture('listings-step4-layout.tex');
    const listingPdf = compileReference(dir, 'listing', listingSource);
    await loadSource(page, 'listing.tex', listingSource);
    await waitStable(page);
    const listing = await geometry(page, listingPdf,
      ['alpha', 'line01', 'line60', '中文', 'topbody'],
      ['.page-literal-line-number', '.page-literal-caption', '.page-literal-frame-rule',
        '.page-literal-background', 'pre[data-tex-literal-box="lstlisting"]']);
    assert.equal(listing.pageCount, listingPdf.pages.length, 'listing page count');
    assertTextMatches(listing.text('alpha'), pdfSpan(listingPdf, 'alpha'), 'listing alpha');
    assertTextMatches(listing.text('line01'), pdfSpan(listingPdf, 'line01'), 'listing line01');
    assertTextMatches(listing.text('line60'), pdfSpan(listingPdf, 'line60'), 'listing line60');
    const cjk = listing.text('中文');
    const cjkPdf = pdfSpan(listingPdf, '中文');
    assert.ok(cjk?.page === 1 && cjkPdf?.page === 1, 'listing Chinese row moved to page 2');
    const numbers = listing.elements('.page-literal-line-number');
    const numbers98 = numbers.find(entry => entry.text === '98');
    const caption = listing.elements('.page-literal-caption');
    assert.ok(numbers98 && numbers98.color === 'rgb(200, 0, 0)', 'listing configured number color');
    assert.ok(numbers98.font.includes('Latin Modern Roman'), 'listing number font');
    assert.ok(Math.abs(numbers98.fontSize - 5 * 96 / 72.27) < 0.4, 'listing number size');
    assert.ok(caption.some(entry => entry.text === 'Listing 1: Bottom caption'));
    assert.ok(caption.some(entry => entry.text === 'Listing 2: Top caption'));
    const bottomCaption = caption.find(entry => entry.text === 'Listing 1: Bottom caption');
    const alpha = listing.text('alpha');
    assert.ok(bottomCaption.top > alpha.y, 'bottom caption below listing');
    const topCaption = caption.find(entry => entry.text === 'Listing 2: Top caption');
    const topBody = listing.text('topbody');
    assert.ok(topCaption.y < topBody.top, 'top caption above listing');
    assert.ok(caption.every(entry => entry.font.includes('Latin Modern Roman')));
    const frameRules = listing.elements('.page-literal-frame-rule');
    const firstCrossRules = frameRules.filter(rule => rule.page === 2);
    const lastCrossRules = frameRules.filter(rule => rule.page === 3);
    assert.ok(firstCrossRules.some(rule => rule.dataset.side === 'top'));
    assert.ok(!firstCrossRules.some(rule => rule.dataset.side === 'bottom'));
    assert.ok(lastCrossRules.some(rule => rule.dataset.side === 'bottom'));
    assert.ok(!lastCrossRules.some(rule => rule.dataset.side === 'top'));
    assert.ok(listing.elements('.page-literal-background').some(entry => entry.page === 2));
    assert.ok(listing.elements('.page-literal-background').some(entry => entry.page === 3));
    assert.ok(listing.elements('pre[data-tex-literal-box="lstlisting"]').every(entry =>
      entry.whiteSpace === 'pre' && entry.marginTop !== '0px' && entry.marginBottom !== '0px'));

    const fancySource = fixture('fancyvrb-step5-verbatim.tex');
    const fancyPdf = compileReference(dir, 'fancy', fancySource);
    await loadSource(page, 'fancy.tex', fancySource);
    await waitStable(page);
    const fancy = await geometry(page, fancyPdf, ['MARKV', 'second', 'AA', 'mixed'],
      ['.page-literal-line-number', '.page-literal-frame-rule', '.tex-literal-glyph',
        'pre[data-tex-literal]']);
    assert.equal(fancy.pageCount, fancyPdf.pages.length, 'fancyvrb page count');
    assertTextMatches(fancy.text('MARKV'), pdfSpan(fancyPdf, 'MARKV'), 'fancy MARKV');
    assertTextMatches(fancy.text('second'), pdfSpan(fancyPdf, 'second'), 'fancy second');
    assertTextMatches(fancy.text('AA'), pdfSpan(fancyPdf, 'AA'), 'fancy AA');
    assertTextMatches(fancy.text('mixed'), pdfSpan(fancyPdf, 'mixed'), 'fancy mixed');
    const fancyNumbers = fancy.elements('.page-literal-line-number');
    assert.ok(fancyNumbers.some(entry => entry.text === '11' && entry.font.includes('Latin Modern Roman')));
    assert.ok(fancyNumbers.some(entry => entry.text === '13'));
    const fancyFrames = fancy.elements('.page-literal-frame-rule');
    assert.ok(fancyFrames.filter(entry => entry.dataset.side === 'top' && entry.page === 0).length >= 2);
    assert.ok(fancyFrames.filter(entry => entry.dataset.side === 'left').length >= 1);
    const glyphs = fancy.elements('.tex-literal-glyph');
    assert.ok(glyphs.some(entry => entry.dataset.texGlyph === '\u2423'));
    const pre = fancy.elements('pre[data-tex-literal]');
    assert.ok(pre.length >= 8 && pre.every(entry => entry.whiteSpace === 'pre'));
    assert.ok(pre.every(entry => entry.marginTop !== '0px' || entry.text.length === 0));

    const boxSource = fixture('fancyvrb-step5-box.tex');
    const boxPdf = compileReference(dir, 'box', boxSource);
    await loadSource(page, 'box.tex', boxSource);
    await waitStable(page);
    const box = await geometry(page, boxPdf, [],
      ['pre[data-raw]', 'pre[data-tex-literal-box="fancyvrb"]']);
    assert.equal(box.pageCount, boxPdf.pages.length, 'BVerbatim fixture page count');
    assert.ok(box.elements('pre[data-raw]').some(entry => entry.whiteSpace === 'pre-wrap' &&
      'texRawPlaceholder' in entry.dataset), 'inline BVerbatim stays a distinct Raw placeholder');
    assert.ok(box.elements('pre[data-tex-literal-box="fancyvrb"]').length >= 3);

    const mixedSource = [
      '\\documentclass{article}',
      '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}',
      '\\usepackage{alltt}',
      '\\begin{document}',
      '\\begin{verbatim}',
      '  lead  two\ttrail  ',
      'line2',
      '',
      '中文 English mixed 123',
      'LONGOVERFULL_' + '0123456789'.repeat(12),
      '\\end{verbatim}',
      '',
      '\\begin{verbatim*}',
      '  a  b\tc  ',
      'starline',
      '',
      'starlast',
      '\\end{verbatim*}',
      '',
      '\\begin{alltt}',
      '  lead  two\ttrail  ',
      'line2',
      '',
      '  {\\textbf{bold  bold}} {\\large big} {\\itshape it} \\textrm{rm} \\texttt{tt}',
      '\\(x^2\\) and \\[y=1\\]',
      '$dollar$ 50% 中文 mixed Latin 123',
      '\\end{alltt}',
      '\\end{document}',
      '',
    ].join('\n');
    const mixedPdf = compileReference(dir, 'mixed', mixedSource);
    await loadSource(page, 'mixed.tex', mixedSource);
    await waitStable(page);
    const mixed = await geometry(page, mixedPdf,
      ['lead', 'line2', 'LONGOVERFULL', '中文', '$dollar$'],
      ['pre[data-tex-literal]']);
    assertTextMatches(mixed.text('lead'), pdfSpan(mixedPdf, 'lead'), 'verbatim lead');
    assertTextMatches(mixed.text('line2'), pdfSpan(mixedPdf, 'line2'), 'verbatim line2');
    assertTextMatches(mixed.text('LONGOVERFULL'), pdfSpan(mixedPdf, 'LONGOVERFULL'), 'overlong verbatim');
    assertTextMatches(mixed.text('中文'), pdfSpan(mixedPdf, '中文'), 'mixed Chinese');
    assertTextMatches(mixed.text('$dollar$'), pdfSpan(mixedPdf, '$dollar$'), 'alltt dollar');
    const literalPres = mixed.elements('pre[data-tex-literal]');
    assert.ok(literalPres.length >= 2 && literalPres.every(entry => entry.whiteSpace === 'pre'));
    const overfull = await page.evaluate(() => {
      const pre = [...document.querySelectorAll('.ProseMirror pre[data-tex-literal]')]
        .find(element => element.textContent.includes('LONGOVERFULL_'));
      const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const start = node.data.indexOf('LONGOVERFULL_');
        if (start < 0) continue;
        const end = node.data.indexOf('\n', start);
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, end < 0 ? node.data.length : end);
        const rects = [...range.getClientRects()];
        return {rects: rects.length, width: rects[0]?.width ?? 0,
          scrollWidth: pre.scrollWidth, clientWidth: pre.clientWidth,
          text: range.toString()};
      }
      return null;
    });
    assert.ok(overfull && overfull.text.length > 100, 'overfull verbatim line keeps source text');
    assert.equal(overfull.rects, 1, 'overfull verbatim remains one line');
    assert.ok(overfull.scrollWidth > overfull.clientWidth, 'overfull verbatim extends past the text width');
    const alltt = await page.evaluate(() => {
      const block = document.querySelector('.ProseMirror blockquote[data-alltt]');
      const paragraphs = [...block.children].filter(child => child.tagName === 'P');
      const first = paragraphs[0];
      const style = getComputedStyle(first);
      const strong = block.querySelector('strong, [style*="font-weight"]');
      const big = [...block.querySelectorAll('span')].find(span => span.textContent.trim() === 'big');
      const math = block.querySelector('math-field');
      const display = block.querySelector('.math-display');
      return {
        whiteSpace: getComputedStyle(block).whiteSpace,
        paragraphHeight: first.getBoundingClientRect().height,
        lineHeight: parseFloat(style.lineHeight),
        allParagraphsFixed: paragraphs.every(paragraph =>
          Math.abs(paragraph.getBoundingClientRect().height - parseFloat(getComputedStyle(paragraph).lineHeight)) <= 0.6),
        strongWeight: strong ? getComputedStyle(strong).fontWeight : null,
        bigSize: big ? parseFloat(getComputedStyle(big).fontSize) : null,
        math: Boolean(math),
        display: Boolean(display),
        glyphs: block.querySelectorAll('.tex-literal-glyph').length,
      };
    });
    assert.equal(alltt.whiteSpace, 'pre');
    assert.ok(Math.abs(alltt.paragraphHeight - alltt.lineHeight) <= 0.6);
    assert.equal(alltt.allParagraphsFixed, true, 'alltt paragraphs keep TeX single-line boxes');
    assert.equal(alltt.strongWeight, '700');
    assert.ok(alltt.bigSize >= 15.5 && alltt.bigSize <= 16.5, 'alltt large font size');
    assert.equal(alltt.math, true);
    assert.equal(alltt.display, true);
    assert.ok(alltt.glyphs > 0);

    const algorithmSource = fixture('algorithm-step7.tex');
    const algorithmPdf = compileReference(dir, 'algorithm', algorithmSource, 3);
    await loadSource(page, 'algorithm.tex', algorithmSource);
    await waitStable(page);
    const algorithm = await geometry(page, algorithmPdf, ['Require:', 'Body on a float page.']);
    assert.equal(algorithm.pageCount, 3, 'algorithm float pages');
    assert.equal(algorithm.floatPages[2], true, 'float page object on page 3');
    assert.equal(algorithm.floatPages[0], false);
    const requireBrowser = algorithm.text('Require:');
    const requirePdf = pdfSpan(algorithmPdf, 'Require:');
    assert.ok(requireBrowser && requirePdf, 'algorithm Require text found');
    assert.equal(requireBrowser.page, requirePdf.page, 'algorithm Require page');
    assert.ok(Math.abs(requireBrowser.x - requirePdf.origin[0]) <= 2.5,
      `algorithm Require x ${requireBrowser.x} vs ${requirePdf.origin[0]}`);
    const algorithmBlock = algorithm.boxRects.find(entry =>
      entry.tag === 'BLOCKQUOTE' && entry.page === requireBrowser.page && entry.text.includes('Require'));
    const topRule = algorithmPdf.pages[requirePdf.page].drawings
      .filter(drawing => drawing.color && drawing.color.every(value => value < 0.02) &&
        Math.abs(drawing.width - 0.8) < 0.05 && drawing.rect[2] - drawing.rect[0] > 400)
      .sort((left, right) => left.rect[1] - right.rect[1])[0];
    assert.ok(algorithmBlock && topRule, 'algorithm block and top rule found');
    const browserOffset = requireBrowser.y - algorithmBlock.top;
    const pdfOffset = requirePdf.origin[1] - (topRule.rect[1] - topRule.width / 2);
    assert.ok(Math.abs(browserOffset - pdfOffset) <= 4,
      `algorithm Require baseline offset ${browserOffset} vs ${pdfOffset}`);
    const floatText = algorithm.text('Body on a float page.');
    assert.equal(floatText?.page, 2, 'float-page algorithm body lands on page 3');
    assert.ok(algorithm.boxRects.some(entry => entry.text.includes('Float page algorithm') && entry.page === 2));
    const algorithmDom = await page.evaluate(() => {
      const blocks = [...document.querySelectorAll('.ProseMirror blockquote[data-latex-environment="algorithm"]')];
      return blocks.map(block => {
        const caption = block.querySelector(':scope > p[data-algorithm-caption]');
        const rulePx = (element, pseudo) => {
          if (!element) return 0;
          const value = parseFloat(getComputedStyle(element, pseudo).height);
          return Number.isFinite(value) ? value : 0;
        };
        const label = block.querySelector('.algorithm-caption-label');
        const lines = [...block.querySelectorAll('p[data-algorithm-line]')].map(line => ({
          height: line.getBoundingClientRect().height,
          lineHeight: parseFloat(getComputedStyle(line).lineHeight),
          paddingLeft: parseFloat(getComputedStyle(line).paddingLeft),
          textIndent: parseFloat(getComputedStyle(line).textIndent),
          depth: Number(line.dataset.algorithmDepth) || 0,
        }));
        return {
          placement: block.dataset.placement,
          fixed: block.dataset.fixed,
          deferred: block.dataset.deferred,
          topBorder: rulePx(block, '::before') * 0.75,
          bottomBorder: rulePx(block, '::after') * 0.75,
          captionBorder: rulePx(caption, '::after') * 0.75,
          captionFontWeight: label ? getComputedStyle(label).fontWeight : null,
          lines,
        };
      });
    });
    assert.equal(algorithmDom.length, 4);
    assert.equal(algorithmDom[0].fixed, 'true');
    assert.equal(algorithmDom[1].deferred, 'true');
    assert.ok(Math.abs(algorithmDom[0].topBorder - 0.8) < 0.08);
    assert.ok(Math.abs(algorithmDom[0].bottomBorder - 0.4) < 0.08);
    assert.ok(Math.abs(algorithmDom[1].captionBorder - 0.4) < 0.08);
    assert.equal(algorithmDom[0].captionFontWeight, '700');
    assert.ok(algorithmDom[0].lines.every(line =>
      Math.abs(line.height - line.lineHeight) <= 0.2 && Math.abs(line.lineHeight - 12 * 96 / 72.27) <= 0.1));

    const twoEContent = fixture('algorithm2e-p350.tex');
    const twoEPdf = compileReference(dir, 'twoe', twoEContent);
    await loadSource(page, 'twoe.tex', twoEContent);
    await waitStable(page);
    const twoE = await geometry(page, twoEPdf, ['Data:', 'Function']);
    const dataBrowser = twoE.text('Data:');
    const dataPdf = pdfSpan(twoEPdf, 'Data:');
    const functionBrowser = twoE.text('Function');
    const functionPdf = pdfSpan(twoEPdf, 'Function');
    assert.ok(dataBrowser && dataPdf && functionBrowser && functionPdf, 'algorithm2e text found');
    assert.equal(dataBrowser.page, dataPdf.page, 'algorithm2e Data page');
    assert.equal(functionBrowser.page, functionPdf.page, 'algorithm2e Function page');
    assert.ok(Math.abs(dataBrowser.x - dataPdf.origin[0]) <= 2.5,
      `algorithm2e Data x ${dataBrowser.x} vs ${dataPdf.origin[0]}`);
    assert.ok(Math.abs(functionBrowser.x - functionPdf.origin[0]) <= 2.5,
      `algorithm2e Function x ${functionBrowser.x} vs ${functionPdf.origin[0]}`);
    const browserRows = functionBrowser.y - dataBrowser.y;
    const pdfRows = functionPdf.origin[1] - dataPdf.origin[1];
    assert.ok(Math.abs(browserRows - pdfRows) <= 6,
      `algorithm2e row spacing ${browserRows} vs ${pdfRows}`);
    const twoEBlock = twoE.boxRects.find(entry =>
      entry.tag === 'BLOCKQUOTE' && entry.page === dataBrowser.page && entry.text.includes('Data:'));
    const twoERule = twoEPdf.pages[dataPdf.page].drawings
      .filter(drawing => drawing.color && drawing.color.every(value => value < 0.02) &&
        Math.abs(drawing.width - 0.8) < 0.05 && drawing.rect[2] - drawing.rect[0] > 380)
      .sort((left, right) => left.rect[1] - right.rect[1])[0];
    assert.ok(twoEBlock && twoERule, 'algorithm2e block and top rule found');
    const twoEOffsetBrowser = dataBrowser.y - twoEBlock.top;
    const twoEOffsetPdf = dataPdf.origin[1] - (twoERule.rect[1] - twoERule.width / 2);
    assert.ok(Math.abs(twoEOffsetBrowser - twoEOffsetPdf) <= 6,
      `algorithm2e Data baseline offset ${twoEOffsetBrowser} vs ${twoEOffsetPdf}`);
    const twoEDom = await page.evaluate(() => {
      const outer = document.querySelector('.ProseMirror blockquote[data-latex-environment="algorithm"]');
      const outerRect = outer.getBoundingClientRect();
      const lines = [...outer.querySelectorAll('p[data-algorithm-line]')].map(line => {
        const style = getComputedStyle(line);
        const rect = line.getBoundingClientRect();
        const marker = line.querySelector(':scope > .algorithm-line-marker');
        const number = marker?.querySelector('.algorithm-line-number');
        const keyword = marker?.querySelector('.algorithm-line-keyword');
        const numberStyle = number ? getComputedStyle(number) : null;
        return {
          left: rect.left - outerRect.left,
          width: rect.width,
          marginLeft: parseFloat(style.marginLeft),
          paddingLeft: parseFloat(style.paddingLeft),
          textIndent: parseFloat(style.textIndent),
          backgroundPosition: style.backgroundPosition,
          backgroundImage: style.backgroundImage,
          numberText: number?.textContent ?? null,
          numberLeft: number ? number.getBoundingClientRect().left - outerRect.left : null,
          numberFontWeight: numberStyle?.fontWeight ?? null,
          numberFontSize: numberStyle ? parseFloat(numberStyle.fontSize) : null,
          keywordLeft: keyword ? keyword.getBoundingClientRect().left - outerRect.left : null,
          keyword: keyword?.textContent ?? null,
          depth: Number(line.dataset.algorithmDepth) || 0,
        };
      });
      return {outerWidth: outerRect.width, lines};
    });
    const dataLine = twoEDom.lines.find(line => line.keyword?.trim() === 'Data:');
    const ifLine = twoEDom.lines.find(line => line.keyword?.trim() === 'if');
    const forLine = twoEDom.lines.find(line => line.keyword?.trim() === 'for');
    const functionLine = twoEDom.lines.find(line => line.keyword?.trim() === 'Function');
    assert.ok(dataLine && ifLine && forLine && functionLine);
    const blockLeftPdf = pdfSpan(twoEPdf, 'Data:').origin[0] - 14.9;
    const browserToPdfX = px => px * 0.75;
    assert.ok(Math.abs(browserToPdfX(dataLine.keywordLeft) - 14.9) < 2, 'algorithm2e base indent');
    assert.ok(Math.abs(browserToPdfX(ifLine.keywordLeft) - 14.9) < 2, 'algorithm2e depth 0 indent');
    assert.ok(Math.abs(browserToPdfX(forLine.keywordLeft) - 30.3) < 2.2, 'algorithm2e depth 1 indent');
    assert.ok(Math.abs(browserToPdfX(functionLine.keywordLeft) - 45.6) < 2.4, 'algorithm2e depth 2 indent');
    assert.ok(twoEDom.lines.filter(line => line.numberText).every(line =>
      line.numberText && !line.numberText.includes(':') && line.numberFontWeight === '700' &&
      Math.abs(line.numberFontSize - 7 * 96 / 72.27) < 0.4), 'algorithm2e number font/label');
    const vlineLine = twoEDom.lines.find(line => line.backgroundPosition && line.backgroundPosition !== '0% 0%');
    assert.ok(vlineLine && vlineLine.backgroundImage.includes('linear-gradient'), 'algorithm2e block line layers');
    const firstVlineX = vlineLine.left + parseFloat(vlineLine.backgroundPosition.split(',')[0]);
    assert.ok(Math.abs(browserToPdfX(firstVlineX) - 20.1) < 3,
      `algorithm2e vertical rule x ${browserToPdfX(firstVlineX)}`);
    const outerStyle = await page.evaluate(() => {
      const outer = document.querySelector('.ProseMirror blockquote[data-latex-environment="algorithm"]');
      const caption = outer.querySelector(':scope > p[data-algorithm-caption]');
      const rule = (element, pseudo) => {
        const value = parseFloat(getComputedStyle(element, pseudo).height);
        return Number.isFinite(value) ? value * 0.75 : 0;
      };
      return {top: rule(outer, '::before'), bottom: rule(outer, '::after'),
        caption: rule(caption, '::after')};
    });
    assert.ok(Math.abs(outerStyle.top - 0.8) < 0.08 && Math.abs(outerStyle.bottom - 0.8) < 0.08 &&
      Math.abs(outerStyle.caption - 0.8) < 0.08, 'algorithm2e rule widths');

    const twoColumnSource = fixture('algorithm-step7-twocol.tex');
    const twoColumnPdf = compileReference(dir, 'twocol', twoColumnSource, 3);
    await loadSource(page, 'twocol.tex', twoColumnSource);
    await waitStable(page);
    const twoColumn = await page.evaluate(() => {
      const paper = document.querySelector('.document-page');
      const editable = document.querySelector('.ProseMirror');
      const columnWidth = parseFloat(getComputedStyle(editable).getPropertyValue('--tex-column-width')) || 0;
      const algorithm = [...editable.querySelectorAll(
        'blockquote[data-latex-environment="algorithm"], blockquote[data-latex-environment="algorithm*"]')];
      return {
        pageCount: Number(paper.dataset.pageCount),
        columnWidth,
        widths: algorithm.map(block => block.getBoundingClientRect().width),
        starred: algorithm.find(block => block.dataset.latexEnvironment === 'algorithm*')?.getBoundingClientRect().width ?? 0,
      };
    });
    assert.equal(twoColumn.pageCount, twoColumnPdf.pages.length,
      `two-column algorithm pages ${twoColumn.pageCount} vs ${twoColumnPdf.pages.length} starred ${twoColumn.starred} col ${twoColumn.columnWidth} widths ${twoColumn.widths}`);
    assert.ok(twoColumn.starred > twoColumn.columnWidth * 1.6, 'algorithm* spans both columns');

    const longAlltt = Array.from({length: 80}, (_, index) =>
      'line' + String(index + 1).padStart(3, '0') + ' 中文 mixed Latin 123').join('\n');
    const longAllttSource = [
      '\\documentclass{article}',
      '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}',
      '\\usepackage{alltt}',
      '\\begin{document}',
      '\\begin{alltt}',
      longAlltt,
      '\\end{alltt}',
      '\\end{document}',
      '',
    ].join('\n');
    await loadSource(page, 'long-alltt.tex', longAllttSource);
    await waitStable(page);
    const allttPages = await page.evaluate(() => {
      const paper = document.querySelector('.document-page');
      const sheet = paper.querySelector('.document-sheets').firstElementChild;
      const firstRect = sheet.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(paper).getPropertyValue('--page-gap')) || 0;
      const pitch = firstRect.height + gap;
      const paragraphs = [...document.querySelectorAll('.ProseMirror blockquote[data-alltt] > p')];
      const rows = paragraphs.map(paragraph => {
        const rect = paragraph.getBoundingClientRect();
        const page = Math.floor((rect.top - firstRect.top + .01) / pitch);
        return {page, top: rect.top - firstRect.top - page * pitch, text: paragraph.textContent};
      });
      const transition = rows.findIndex((row, index) => index > 0 && row.page !== rows[index - 1].page);
      const marginTop = parseFloat(getComputedStyle(paper).getPropertyValue('--page-margin-top'));
      return {pageCount: Number(paper.dataset.pageCount), transition, rows, marginTop};
    });
    assert.ok(allttPages.pageCount >= 2);
    assert.ok(allttPages.transition > 0, 'alltt breaks between source lines');
    const firstSecondPage = allttPages.rows[allttPages.transition];
    assert.ok(Math.abs(firstSecondPage.top - allttPages.marginTop) <= 2.5,
      `alltt continuation line starts at page top margin: ${firstSecondPage.top} vs ${allttPages.marginTop}`);

    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function scenarioRapidState(context, url) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await openXeReference(page, url, {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);
    const source = [
      '\\documentclass{article}',
      '\\usepackage{listings}',
      '\\usepackage{algorithm}',
      '\\usepackage{algpseudocode}',
      '\\begin{document}',
      'Before paragraph.',
      '',
      '\\begin{lstlisting}[language=Python,numbers=left]',
      'print(1)',
      'print(2)',
      '\\end{lstlisting}',
      '',
      '\\begin{algorithm}[H]',
      '\\caption{Rapid caption}',
      '\\begin{algorithmic}[1]',
      '\\State $x \\gets 1$',
      '\\end{algorithmic}',
      '\\end{algorithm}',
      '',
      'After paragraph.',
      '\\end{document}',
      '',
    ].join('\n');
    await loadSource(page, 'rapid.tex', source);
    await waitStable(page);

    const result = await page.evaluate(async () => {
      const editor = document.querySelector('.ProseMirror').editor;
      const paper = document.querySelector('.document-page');
      const findText = needle => {
        let found = null;
        editor.state.doc.descendants((node, pos) => {
          if (!found && node.isText) {
            const index = node.text.indexOf(needle);
            if (index >= 0) found = {from: pos + index, to: pos + index + needle.length};
          }
          return !found;
        });
        return found;
      };
      const listingBlock = () => {
        let found = null;
        editor.state.doc.descendants((node, pos) => {
          if (!found && node.type.name === 'codeBlock') found = {pos, node};
          return !found;
        });
        return found;
      };
      const insertText = (pos, text) => editor.view.dispatch(editor.state.tr.insertText(text, pos));
      const snapshot = () => {
        const sheets = [...document.querySelectorAll('.document-sheet')];
        return {
          text: document.querySelector('.ProseMirror').textContent,
          pages: Number(paper.dataset.pageCount),
          sheets: sheets.length,
          visibleSheets: sheets.filter(sheet =>
            sheet.getClientRects().length && sheet.textContent.trim().length).length,
          measuring: paper.hasAttribute('data-pagination-measuring'),
          fragments: document.querySelectorAll('.page-literal-fragments').length,
          numbers: [...document.querySelectorAll('.page-literal-line-number')].map(entry => entry.textContent),
          captions: [...document.querySelectorAll('.page-literal-caption')].map(entry => entry.textContent),
        };
      };
      const layouts = [];
      const onLayout = () => layouts.push(snapshot());
      const states = [];
      const record = label => states.push({label, ...snapshot(), layoutEvents: layouts.length});
      const originalRaf = window.requestAnimationFrame;
      const originalCancel = window.cancelAnimationFrame;
      await new Promise(resolve => originalRaf(resolve));
      window.addEventListener('lineae-layout', onLayout);
      record('initial');
      const queue = [];
      let nextId = 1;
      window.requestAnimationFrame = callback => {
        const item = {id: nextId++, callback, cancelled: false, ran: false};
        queue.push(item);
        return item.id;
      };
      window.cancelAnimationFrame = id => {
        const item = queue.find(entry => entry.id === id);
        if (item) item.cancelled = true;
      };
      const runItem = item => {
        if (!item || item.ran) return null;
        item.ran = true;
        try { item.callback(performance.now()); return null; } catch (error) { return error; }
      };
      const runPending = (limit = 80) => {
        for (let guard = 0; guard < limit; guard++) {
          const pending = queue.find(item => !item.ran && !item.cancelled);
          if (!pending) break;
          const error = runItem(pending);
          if (error) return error;
        }
        return null;
      };
      let error = null;
      let simulated = null;
      let failureTriggered = false;

      // Rapid edits: edit A is queued, edit B supersedes it before layout starts.
      const captionA = findText('Rapid caption');
      insertText(captionA.to, ' A');
      const listingA = listingBlock();
      insertText(listingA.pos + listingA.node.nodeSize - 1, '\nprint(3)');
      await Promise.resolve();
      record('queued A');
      const staleCommitA = queue.find(item => !item.ran && !item.cancelled);
      const captionB = findText('Rapid caption A');
      const listingB = listingBlock();
      const editB = editor.state.tr;
      editB.delete(captionB.to - 2, captionB.to);
      editB.insertText('\nprint(4)', listingB.pos + listingB.node.nodeSize - 1);
      editor.view.dispatch(editB);
      await Promise.resolve();
      record('queued B');
      const layoutCountBeforeStale = layouts.length;
      error ??= runItem(staleCommitA);
      record('stale A completed');
      const afterStaleA = snapshot();
      const layoutCountAfterStale = layouts.length;
      error ??= runPending();
      record('latest B completed');
      const afterLatest = snapshot();
      const publishedCaptions = layouts.flatMap(entry => entry.captions);
      // A delayed duplicate of the superseded commit must not publish after the latest one.
      const layoutCountAfterB = layouts.length;
      error ??= runItem(staleCommitA);
      error ??= runPending();
      const afterLateStale = snapshot();
      const layoutCountAfterLateStale = layouts.length;

      // Delayed render: keep callbacks queued while typing continues.
      const beforeDelayed = snapshot();
      const paragraph = findText('After paragraph.');
      insertText(paragraph.to, ' typed-while-delayed');
      await Promise.resolve();
      record('queued delayed edit');
      const captionC = findText('Rapid caption');
      insertText(captionC.from, '中文 mixed ');
      await Promise.resolve();
      record('typed while delayed');
      const delayedState = snapshot();
      const delayedCount = layouts.length;
      const delayedStale = queue.find(item => !item.ran && item.cancelled);
      error ??= runItem(delayedStale);
      error ??= runPending();
      record('delayed render completed');
      const afterDelayed = snapshot();
      const layoutCountAfterDelayed = layouts.length;

      // Failed render: throw once inside a measurement, then keep the last valid view.
      while (queue.length) queue.pop();
      const beforeFailure = snapshot();
      const failureTarget = findText('After paragraph.');
      insertText(failureTarget.to, ' failed-edit');
      await Promise.resolve();
      record('queued failed render');
      const originalRect = Element.prototype.getBoundingClientRect;
      let throwOnce = true;
      Element.prototype.getBoundingClientRect = function() {
        if (throwOnce && this.matches?.('pre[data-tex-listing]')) {
          throwOnce = false;
          throw new Error('simulated render failure');
        }
        return originalRect.call(this);
      };
      const failureCommit = queue.find(item => !item.ran && !item.cancelled);
      const failed = runItem(failureCommit) ?? runPending();
      Element.prototype.getBoundingClientRect = originalRect;
      failureTriggered = !throwOnce;
      if (failed && failed.message === 'simulated render failure') simulated = failed.message;
      else error ??= failed;
      record('failed render retained');
      const afterFailed = snapshot();
      const layoutCountAfterFailed = layouts.length;

      // Recovery edit after a failed render.
      while (queue.length) queue.pop();
      const recoveryTarget = findText('Rapid caption');
      insertText(recoveryTarget.from, 'Recovered ');
      await Promise.resolve();
      record('queued recovery');
      error ??= runPending();
      record('recovered');
      const afterRecovery = snapshot();
      const layoutCountAfterRecovery = layouts.length;
      window.removeEventListener('lineae-layout', onLayout);
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCancel;
      return {
        states, layouts, afterStaleA, afterLatest, afterLateStale, delayedState, afterDelayed,
        afterFailed, afterRecovery, beforeDelayed, beforeFailure,
        layoutCountBeforeStale, layoutCountAfterStale, layoutCountAfterB, layoutCountAfterLateStale,
        delayedCount, layoutCountAfterDelayed, layoutCountAfterFailed, layoutCountAfterRecovery,
        publishedCaptions, simulated, failureTriggered,
        error: error ? String(error.message ?? error) : null,
      };
    });
    await waitStable(page);
    const finalText = await page.locator('.ProseMirror').textContent();
    assert.ok(result.afterStaleA.fragments > 0 && result.afterStaleA.sheets > 0 &&
      result.afterStaleA.visibleSheets > 0, 'stale completion keeps last valid visible sheets');
    assert.equal(result.layoutCountAfterStale, result.layoutCountBeforeStale,
      'superseded queued callback does not publish a layout');
    assert.ok(result.afterStaleA.numbers.join(',') === '1,2',
      'stale completion does not publish edit A: ' + result.afterStaleA.numbers.join(','));
    assert.ok(result.layoutCountAfterB > result.layoutCountBeforeStale, 'latest edit B publishes');
    assert.equal(result.layoutCountAfterLateStale, result.layoutCountAfterB,
      'late stale completion does not publish after latest state');
    assert.ok(result.afterLatest.numbers.join(',') === '1,2,3,4',
      'latest edit B publishes by document version: ' + result.afterLatest.numbers.join(','));
    assert.ok(result.delayedState.text.includes('typed-while-delayed'), 'input continues while render is delayed');
    assert.ok(result.delayedState.visibleSheets > 0 && result.delayedState.sheets > 0,
      'delayed render keeps visible sheets');
    assert.ok(result.delayedState.text.includes('中文 mixed Rapid caption'),
      'second edit applies while render is delayed');
    assert.equal(result.delayedCount, result.layoutCountAfterLateStale,
      'no layout publishes while delayed callbacks are queued');
    assert.ok(result.layoutCountAfterDelayed > result.delayedCount, 'delayed edit publishes once run');
    assert.ok(result.afterDelayed.text.includes('typed-while-delayed') &&
      result.afterDelayed.text.includes('中文 mixed Rapid caption'), 'delayed state retains latest edits');
    assert.ok(result.beforeFailure.visibleSheets > 0 && result.beforeFailure.text.length > 0,
      'failed render keeps last valid presentation');
    assert.equal(result.failureTriggered, true, 'simulated measurement failure executed');
    assert.equal(result.simulated, 'simulated render failure');
    assert.equal(result.layoutCountAfterFailed, result.layoutCountAfterDelayed,
      'failed render publishes no partial layout');
    assert.ok(result.afterFailed.visibleSheets > 0 && result.afterFailed.pages > 0 &&
      result.afterFailed.text.length > 0, 'failed render does not blank the document');
    assert.ok(result.layoutCountAfterRecovery > result.layoutCountAfterFailed,
      'recovery edit publishes layout after failed render');
    assert.ok(!result.afterRecovery.measuring, 'recovery clears measuring state');
    for (const state of result.states) {
      assert.ok(state.text.length > 0, `visible state ${state.label} is not blank`);
      assert.ok(state.sheets > 0 && state.pages > 0, `visible page count ${state.label}`);
      assert.ok(state.visibleSheets > 0, `visible sheets in state ${state.label}`);
    }
    assert.ok(finalText.includes('print(3)') && finalText.includes('print(4)') &&
      finalText.includes('typed-while-delayed') && finalText.includes('failed-edit') &&
      finalText.includes('中文 mixed Recovered Rapid caption'), 'latest edits publish after recovery');
    assert.equal(result.error, null, `no uncaught layout error: ${result.error}`);
  } finally {
    await page.close();
  }
}

async function readEditorSource(page) {
  await page.locator('[data-source-mode="source"]').click();
  await page.locator('.tex-code .cm-content').waitFor({state: 'visible'});
  const text = await page.locator('.tex-code .cm-content').evaluate(element =>
    element.cmView.view.state.doc.toString());
  await page.locator('[data-source-mode="body"]').click();
  await page.locator('.ProseMirror').waitFor({state: 'attached'});
  return text;
}

async function scenarioEditing(context, url) {
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await openXeReference(page, url, {waitUntil: 'networkidle'});
    await page.evaluate(() => document.fonts.ready);

    const listing = [
      '\\documentclass{article}',
      '\\usepackage{listings}',
      '\\begin{document}',
      'Before.',
      '',
      '\\begin{lstlisting}[language=Python,numbers=left]',
      'print(1)',
      'print(2)',
      '\\end{lstlisting}',
      '',
      'After.',
      '\\end{document}',
      '',
    ].join('\n');
    await loadSource(page, 'edit-listing.tex', listing);
    await waitStable(page);
    await page.bringToFront();
    await page.locator('.ProseMirror pre code').first().click();
    await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let target;
      editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.includes('print(1)')) target = pos + node.text.indexOf('print(1)') + 6;
      });
      editor.chain().focus().setTextSelection(target).run();
    });
    await page.keyboard.type('X');
    await page.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('print(X1)') ||
      document.querySelector('.ProseMirror').textContent.includes('printX(1)'));
    const listingCursor = await page.evaluate(() => {
      const {
        selection: {$head, empty},
      } = document.querySelector('.ProseMirror').editor.state;
      return {empty, parent: $head.parent.type.name, text: document.querySelector('.ProseMirror pre code').textContent};
    });
    assert.ok(listingCursor.empty && listingCursor.parent === 'codeBlock');
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(() => document.querySelector('.ProseMirror pre code').textContent === 'print(1)\nprint(2)');
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.waitForFunction(() => document.querySelector('.ProseMirror pre code').textContent.includes('X'));
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(() => document.querySelector('.ProseMirror pre code').textContent === 'print(1)\nprint(2)');
    assert.equal((await readEditorSource(page)).trimEnd(), listing.trimEnd());

    const fancy = [
      '\\documentclass{article}',
      '\\usepackage{fancyvrb}',
      '\\begin{document}',
      'Before.',
      '',
      '\\begin{Verbatim}[numbers=left]',
      'alpha',
      'beta',
      '\\end{Verbatim}',
      '',
      'After.',
      '\\end{document}',
      '',
    ].join('\n');
    await loadSource(page, 'edit-fancy.tex', fancy);
    await waitStable(page);
    await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let target;
      editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.includes('alpha')) target = pos + node.text.indexOf('alpha') + 5;
      });
      editor.chain().focus().setTextSelection(target).run();
    });
    await page.keyboard.type('Z');
    await page.waitForFunction(() => document.querySelector('.ProseMirror pre code').textContent.includes('alphaZ'));
    const fancySelection = await page.evaluate(() => {
      const {
        selection: {$head, empty},
      } = document.querySelector('.ProseMirror').editor.state;
      return {empty, parent: $head.parent.type.name};
    });
    assert.ok(fancySelection.empty && fancySelection.parent === 'codeBlock');
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(() => document.querySelector('.ProseMirror pre code').textContent.includes('alpha\n'));
    await readEditorSource(page);

    const alltt = [
      '\\documentclass{article}',
      '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}',
      '\\usepackage{alltt}',
      '\\begin{document}',
      'Before.',
      '',
      '\\begin{alltt}',
      'alpha \\(x^2\\) omega',
      '\\textbf{bold}',
      '\\end{alltt}',
      '',
      'After.',
      '\\end{document}',
      '',
    ].join('\r\n');
    await loadSource(page, 'edit-alltt.tex', alltt);
    await waitStable(page);
    const cdp = await context.newCDPSession(page);
    await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let target;
      editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.text.includes('omega')) target = pos + node.text.indexOf('omega');
      });
      editor.chain().focus().setTextSelection(target).run();
    });
    await cdp.send('Input.imeSetComposition', {text: '中', selectionStart: 1, selectionEnd: 1});
    await page.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('中'));
    await cdp.send('Input.insertText', {text: '中'});
    await page.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('中omega'));
    await cdp.detach();
    assert.ok((await readEditorSource(page)).includes('中omega'));
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(() => !document.querySelector('.ProseMirror').textContent.includes('中omega'));
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.waitForFunction(() => document.querySelector('.ProseMirror').textContent.includes('中omega'));
    await page.keyboard.press('ControlOrMeta+z');
    const allttSource = await readEditorSource(page);
    assert.ok(allttSource.includes('\\begin{alltt}\n') && allttSource.includes('\n\\end{alltt}') &&
      allttSource.includes('alpha \\(x^2\\) omega\n\\textbf{bold}'));
    await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let target;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'math') target = {pos, node};
      });
      editor.state.doc.descendants((node, pos) => {
        if (target) {
          editor.view.dispatch(editor.state.tr.setNodeMarkup(target.pos, undefined,
            {...target.node.attrs, latex: 'x^2+1'}));
          target = null;
        }
      });
    });
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let latex = null;
      editor.state.doc.descendants(node => { if (node.type.name === 'math') latex = node.attrs.latex; });
      return latex === 'x^2+1';
    });
    assert.ok((await readEditorSource(page)).includes('\\(x^2+1\\)'));

    const algorithm = [
      '\\documentclass{article}',
      '\\usepackage{algorithm}',
      '\\usepackage{algpseudocode}',
      '\\begin{document}',
      '\\begin{algorithm}[H]',
      '\\caption{中文 Caption}',
      '\\label{alg:edit}',
      '\\begin{algorithmic}[1]',
      '\\State $x \\gets 1$',
      '\\State \\Return $x$',
      '\\end{algorithmic}',
      '\\end{algorithm}',
      '\\end{document}',
      '',
    ].join('\n');
    await loadSource(page, 'edit-algorithm.tex', algorithm);
    await waitStable(page);
    await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let target = null;
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'paragraph' && node.attrs.algorithmCaption) target = pos + node.nodeSize - 1;
      });
      editor.chain().focus().setTextSelection(target).insertContent(' Edited').run();
    });
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let text = '';
      editor.state.doc.descendants(node => {
        if (node.type.name === 'paragraph' && node.attrs.algorithmCaption) text = node.textContent;
      });
      return text.includes('Edited');
    });
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let text = '';
      editor.state.doc.descendants(node => {
        if (node.type.name === 'paragraph' && node.attrs.algorithmCaption) text = node.textContent;
      });
      return !text.includes('Edited');
    });
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let text = '';
      editor.state.doc.descendants(node => {
        if (node.type.name === 'paragraph' && node.attrs.algorithmCaption) text = node.textContent;
      });
      return text.includes('Edited');
    });
    await page.evaluate(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let target = null;
      editor.state.doc.descendants((node, pos) => {
        if (target === null && node.type.name === 'paragraph' && node.attrs.algorithmLine) {
          target = pos + node.nodeSize - 1;
        }
      });
      if (target === null) throw new Error('algorithm line paragraph not found');
      editor.chain().focus().setTextSelection(target).run();
    });
    await page.keyboard.type('X');
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let edited = false;
      editor.state.doc.descendants(node => {
        if (node.type.name === 'paragraph' && node.attrs.algorithmLine && node.textContent.includes('X')) edited = true;
      });
      return edited;
    });
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(() => {
      const editor = document.querySelector('.ProseMirror').editor;
      let edited = false;
      editor.state.doc.descendants(node => {
        if (node.type.name === 'paragraph' && node.attrs.algorithmLine && node.textContent.includes('X')) edited = true;
      });
      return !edited;
    });
    const algorithmSource = await readEditorSource(page);
    assert.ok(algorithmSource.includes('\\caption{中文 Caption Edited}') && algorithmSource.includes('\\label{alg:edit}'));
    assert.ok(algorithmSource.includes('\\State \\Return $x$'));

    const raw = [
      '\\documentclass{article}',
      // Conflicting providers must keep the complete source editor fallback.
      '\\usepackage{minted,minted2}',
      '\\begin{document}',
      'Before.',
      '',
      '\\begin{minted}{python}',
      'print(1)',
      '\\end{minted}',
      '',
      'After.',
      '\\end{document}',
      '',
    ].join('\n');
    await loadSource(page, 'edit-raw.tex', raw);
    await waitStable(page);
    const rawInfo = await page.evaluate(() => {
      const pre = document.querySelector('.ProseMirror pre[data-raw]');
      const style = getComputedStyle(pre);
      return {
        whiteSpace: style.whiteSpace,
        placeholder: pre.hasAttribute('data-tex-raw-placeholder'),
        literal: pre.hasAttribute('data-tex-literal'),
        listing: pre.hasAttribute('data-tex-listing'),
        fragments: document.querySelectorAll('.page-literal-fragments').length,
        numbers: document.querySelectorAll('.page-literal-line-number').length,
        captions: document.querySelectorAll('.page-literal-caption').length,
        source: JSON.parse(pre.getAttribute('data-raw-source')),
      };
    });
    assert.equal(rawInfo.whiteSpace, 'pre-wrap');
    assert.equal(rawInfo.placeholder, true);
    assert.equal(rawInfo.literal, false);
    assert.equal(rawInfo.listing, false);
    assert.equal(rawInfo.fragments, 0);
    assert.equal(rawInfo.numbers, 0);
    assert.equal(rawInfo.captions, 0);
    const rawPre = page.locator('.ProseMirror pre[data-raw]').first();
    await rawPre.dblclick();
    const input = rawPre.locator('.cm-content');
    await input.waitFor({state: 'visible'});
    await input.click();
    await page.keyboard.press('ControlOrMeta+a');
    const rawEdited = rawInfo.source.replace('print(1)', 'print(2)');
    await page.keyboard.insertText(rawEdited);
    await page.keyboard.press('ControlOrMeta+Enter');
    await page.waitForFunction(expected => {
      const pre = document.querySelector('.ProseMirror pre[data-raw]');
      return pre && JSON.parse(pre.getAttribute('data-raw-source')) === expected;
    }, rawEdited);
    await page.keyboard.press('ControlOrMeta+z');
    await page.waitForFunction(expected => {
      const pre = document.querySelector('.ProseMirror pre[data-raw]');
      return pre && JSON.parse(pre.getAttribute('data-raw-source')) === expected;
    }, rawInfo.source);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    await page.waitForFunction(expected => {
      const pre = document.querySelector('.ProseMirror pre[data-raw]');
      return pre && JSON.parse(pre.getAttribute('data-raw-source')) === expected;
    }, rawEdited);
    await page.keyboard.press('ControlOrMeta+z');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

module.exports = async function test(context, url) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-3e-step14-browser-'));
  try {
    if (pdfTools) await scenarioGeometry(context, url, dir);
    await scenarioRapidState(context, url);
    await scenarioEditing(context, url);
    console.log('PASS Step 14 browser: literal/algorithm line boxes, pagination, rapid/failed state, editing, IME, undo/redo and Raw separation');
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
};

if (require.main === module) {
  (async () => {
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const browser = await chromium.launch({headless: true});
    try {
      const context = await browser.newContext({
        viewport: {width: 1600, height: 1100}, locale: 'zh-CN', acceptDownloads: true,
      });
      await module.exports(context, `http://127.0.0.1:${server.address().port}`);
      await context.close();
    } finally {
      await browser.close();
      server.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; server.close(); });
}
