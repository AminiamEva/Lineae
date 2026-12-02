// Step 9: import, render, export and re-import each read-only .tex of the
// physics lab course. Original files are only read; exports go to a temp dir.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { readFile, readdir, writeFile, mkdir } = require('node:fs/promises');
const { readFileSync, existsSync } = require('node:fs');
const { resolve, extname, sep, join, basename, dirname } = require('node:path');
const { tmpdir } = require('node:os');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');

const root = resolve('apps/web');
const docsRoot = process.env.PR56_REAL_DOCS || resolve('D:/jeffg/Documents/大一/课程文件/普物实验二');
const outRoot = join(tmpdir(), 'pr56-real-documents');
const ASSET_DIRS = {
  '光信息处理/光信息处理.tex': '实验23',
};
const DOCUMENTS = [
  '9 期末论文tex模板（学生制作）.tex',
  'DVD_spectrometer_paper/DVD_spectrometer_paper.tex',
  '光信息处理/光信息处理.tex',
  '基于虚拟仪器技术的电路实验/基于虚拟仪器技术的电路实验.tex',
  '基于虚拟仪器技术的电路实验/基于虚拟仪器技术的电路实验_Fano.tex',
  '实验23/实验23.tex',
  '实验26真空镀膜/实验26真空镀膜.tex',
];

// Images are not attached to the standalone import, but serve them when the
// importer asks so the recorded render is not polluted by avoidable 404s.
function assetResolver() {
  return async (pathname) => {
    const relative = decodeURIComponent(pathname.replace(/^\//, ''));
    for (const document of DOCUMENTS) {
      const directory = join(docsRoot, dirname(document));
      const candidate = join(directory, relative);
      if (existsSync(candidate) && !candidate.endsWith('.tex')) return candidate;
      const flat = join(directory, basename(relative));
      if (existsSync(flat) && !flat.endsWith('.tex')) return flat;
    }
    return null;
  };
}

async function serve() {
  const resolveAsset = assetResolver();
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const path = resolve(root, '.' + pathname.replace(/\/$/, '/index.html'));
    if (!path.startsWith(root + sep)) return response.writeHead(403).end();
    try {
      response.setHeader('Content-Type', { '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml' }[extname(path)] ?? 'application/octet-stream');
      response.end(await readFile(path));
    } catch {
      const asset = await resolveAsset(pathname);
      if (!asset) return response.writeHead(404).end();
      const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.pdf': 'application/pdf' }[extname(asset)] ?? 'application/octet-stream';
      response.setHeader('Content-Type', type);
      response.end(await readFile(asset));
    }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  return server;
}

function unzipFirstTex(buffer) {
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) return null;
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let index = 0; index < count; index++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) return null;
    const method = buffer.readUInt16LE(offset + 10);
    const compSize = buffer.readUInt32LE(offset + 20);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.slice(offset + 46, offset + 46 + nameLen).toString('utf8');
    if (name.endsWith('.tex')) {
      if (buffer.readUInt32LE(localOffset) !== 0x04034b50) return null;
      const localNameLen = buffer.readUInt16LE(localOffset + 26);
      const localExtraLen = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLen + localExtraLen;
      const data = buffer.slice(start, start + compSize);
      return { name, content: method === 0 ? data.toString('utf8') : zlib.inflateRawSync(data).toString('utf8') };
    }
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

async function settle(page) {
  await page.waitForFunction(() => {
    const paper = document.querySelector('.document-page');
    const editor = document.querySelector('.ProseMirror')?.editor;
    return Boolean(paper?.dataset.pageCount) && !paper.dataset.paginationMeasuring && editor?.state?.doc?.childCount;
  }, { timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
  await page.waitForFunction(() => !document.querySelector('.document-page')?.dataset.paginationMeasuring, { timeout: 120000 });
  await page.waitForTimeout(400);
}

async function snapshot(page) {
  return page.evaluate(() => {
    const editor = document.querySelector('.ProseMirror')?.editor;
    const doc = editor.state.doc;
    const types = {};
    const math = { display: 0, inline: 0 };
    const captions = [];
    doc.descendants(node => {
      types[node.type.name] = (types[node.type.name] || 0) + 1;
      if (node.type.name === 'mathBlock') math.display++;
      if (node.type.name === 'math') math.inline++;
      if (node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, 'caption')) {
        captions.push({
          type: node.type.name,
          caption: node.attrs.caption ?? null,
          label: node.attrs.label ?? null,
          numbered: node.attrs.captionNumbered !== false,
          tikz: Boolean(node.attrs.tikzSource ?? node.attrs.figureSource?.includes('tikzpicture')),
          sourceHasCaption: /\caption\*?\{/.test(String(node.attrs.figureSource ?? node.attrs.tikzSource ?? node.attrs.tblr?.source ?? node.attrs.tabularx?.source ?? '')),
        });
      }
    });
    const paper = document.querySelector('.document-page');
    const sheets = [...document.querySelectorAll('.document-sheet')];
    const numbers = sheets.map(sheet => {
      const number = sheet.querySelector('.document-page-number');
      if (!number) return null;
      const rect = number.getBoundingClientRect();
      const box = sheet.getBoundingClientRect();
      return {
        text: number.textContent,
        x: Math.round(rect.left - box.left),
        y: Math.round(rect.top - box.top),
        center: Math.round(rect.left - box.left + rect.width / 2),
        width: Math.round(box.width),
        height: Math.round(box.height),
        plain: sheet.dataset.plainPage === 'true',
      };
    });
    const furniture = sheets.map(sheet => {
      const box = sheet.getBoundingClientRect();
      const slots = [...sheet.querySelectorAll('.document-page-header span, .document-page-footer span')]
        .filter(element => element.textContent.trim())
        .map(element => {
          const rect = element.getBoundingClientRect();
          return {
            text: element.textContent.trim(),
            slot: element.className.replace('document-page-', ''),
            x: Math.round(rect.left - box.left),
            y: Math.round(rect.top - box.top),
          };
        });
      return {
        header: sheet.querySelector('.document-page-header')?.innerText.trim() ?? '',
        footer: sheet.querySelector('.document-page-footer')?.innerText.trim() ?? '',
        slots,
      };
    });
    const captionTexts = [...document.querySelectorAll('.document-caption-text, .table-caption-text, .document-subfigures-caption .document-caption-text')]
      .map(element => element.textContent);
    const captionMath = [...document.querySelectorAll('.document-caption-text math-field, .table-caption-text math-field')].length;
    const literalDollar = captionTexts.filter(text => /\$[^$]+\$/.test(text));
    const toc = [...document.querySelectorAll('.toc-entry')].map(row => ({
      text: row.querySelector('.toc-entry-text')?.textContent ?? '',
      number: row.querySelector('.toc-number')?.textContent ?? '',
      page: row.querySelector('.toc-page')?.textContent ?? '',
      position: row.dataset.headingPosition,
      command: row.dataset.tocCommand,
      dotStep: Number.parseFloat(getComputedStyle(row.querySelector('.toc-leader')).backgroundSize),
    }));
    // Title/TOC vertical rhythm, normalized to the sheet and reported in TeX
    // points so the Fano page can be compared with the XeLaTeX reference
    // (date→目录 56.251pt, 目录→first entry 35.253pt).
    const sheetRect = document.querySelector('.document-sheet')?.getBoundingClientRect();
    const zoom = sheetRect ? sheetRect.width / (595.28 * 96 / 72) : 1;
    const sheetTop = sheetRect?.top ?? 0;
    const sheetLeft = sheetRect?.left ?? 0;
    const lineTop = element => {
      if (!element || !sheetRect) return null;
      const range = document.createRange();
      range.selectNodeContents(element);
      const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
      return (rects.length ? Math.min(...rects.map(rect => rect.top)) : element.getBoundingClientRect().top) - sheetRect.top;
    };
    const tocLine = document.querySelector('.toc-title');
    const firstEntry = document.querySelector('.toc-entry .toc-entry-text') ?? document.querySelector('.toc-entry');
    const tocBlock = document.querySelector('.toc-block');
    const tocRow = document.querySelector('.toc-entry');
    const tocLineStyle = tocLine ? getComputedStyle(tocLine) : null;
    const tocBlockStyle = tocBlock ? getComputedStyle(tocBlock) : null;
    const tocRowStyle = tocRow ? getComputedStyle(tocRow) : null;
    const titleToc = {
      title: lineTop(document.querySelector('#document-meta .doc-title')),
      author: lineTop(document.querySelector('#document-meta .doc-author')),
      date: lineTop(document.querySelector('#document-meta .doc-date')),
      tocTitle: lineTop(tocLine),
      firstEntry: lineTop(firstEntry),
      blockTop: tocBlock ? tocBlock.getBoundingClientRect().top - sheetTop : null,
      titleBoxTop: tocLine ? tocLine.getBoundingClientRect().top - sheetTop : null,
      titleBoxBottom: tocLine ? tocLine.getBoundingClientRect().bottom - sheetTop : null,
      firstRowTop: tocRow ? tocRow.getBoundingClientRect().top - sheetTop : null,
      blockMarginTop: Number.parseFloat(tocBlockStyle?.marginTop),
      blockMarginBottom: Number.parseFloat(tocBlockStyle?.marginBottom),
      titleMarginTop: Number.parseFloat(tocLineStyle?.marginTop),
      titleMarginBottom: Number.parseFloat(tocLineStyle?.marginBottom),
      titleLineHeight: Number.parseFloat(tocLineStyle?.lineHeight),
      firstRowMarginTop: Number.parseFloat(tocRowStyle?.marginTop),
    };
    const pt = value => value == null ? null : Number((value * 72 / 96 / zoom).toFixed(3));
    titleToc.dateToTocTitle = titleToc.date != null && titleToc.tocTitle != null ? pt(titleToc.tocTitle - titleToc.date) : null;
    titleToc.tocTitleToFirstEntry = titleToc.tocTitle != null && titleToc.firstEntry != null ? pt(titleToc.firstEntry - titleToc.tocTitle) : null;
    // Step 7 geometry report: caption continuation edges and table struts are
    // recorded in page-relative CSS px so a real document can be compared with
    // the XeLaTeX fixture without depending on the window scroll position.
    const tableGeometry = [...document.querySelectorAll('.ProseMirror table')].map((table, tableIndex) => {
      const rows = [...table.rows].map(row => {
        const rowBox = row.getBoundingClientRect();
        const cellStyle = getComputedStyle(row.cells[0]);
        const backgroundSize = cellStyle.backgroundSize.split(' ');
        const backgroundPosition = cellStyle.backgroundPosition.split(' ');
        const baselines = [...row.cells].map(cell => {
          const p = cell.querySelector('p');
          if (!p) return null;
          const probe = document.createElement('span');
          probe.style.cssText = 'display:inline-block;width:0;height:0;overflow:hidden;vertical-align:baseline';
          p.insertBefore(probe, p.firstChild);
          const bottom = probe.getBoundingClientRect().bottom;
          probe.remove();
          return bottom;
        }).filter(value => value != null);
        return {
          top: Number(rowBox.top.toFixed(2)),
          pageTop: Number(((rowBox.top - sheetTop) / zoom).toFixed(3)),
          pageBottom: Number(((rowBox.bottom - sheetTop) / zoom).toFixed(3)),
          height: Number(rowBox.height.toFixed(2)),
          ruleThickness: Number.parseFloat(backgroundSize[1]) / zoom,
          ruleOffset: Number.parseFloat(backgroundPosition[1]) / zoom,
          paddingBottom: Number.parseFloat(cellStyle.paddingBottom),
          spread: baselines.length > 1 ? Number((Math.max(...baselines) - Math.min(...baselines)).toFixed(2)) : 0,
        };
      });
      const strut = [...new Set([...table.querySelectorAll(':is(td,th) > p')].map(p => getComputedStyle(p).top))];
      const rect = table.getBoundingClientRect();
      return { index: tableIndex, stretch: table.dataset.arrayStretch ?? null, columns: table.dataset.columns ?? null, trailingRule: table.dataset.trailingRule ?? null, strut, rows,
        top: Number(((rect.top - sheetTop) / zoom).toFixed(3)),
        bottom: Number(((rect.bottom - sheetTop) / zoom).toFixed(3)),
        left: Number((rect.left - sheetLeft).toFixed(2)),
        right: Number((rect.right - sheetLeft).toFixed(2)),
        width: Number(rect.width.toFixed(2)),
        cells: [...table.rows[0].cells].map(cell => {
          const box = cell.getBoundingClientRect();
          return { text: cell.textContent, x: Number((box.x - rect.x).toFixed(2)), width: Number(box.width.toFixed(2)) };
        }),
        content: [...table.rows].map(row => [...row.cells].map(cell => {
          const paragraph = cell.querySelector('p');
          const range = document.createRange();
          if (paragraph) range.selectNodeContents(paragraph);
          const box = paragraph ? range.getBoundingClientRect() : null;
          return {
            text: cell.textContent,
            breaks: cell.querySelectorAll('.tex-paragraph-break').length,
            left: box ? Number((box.left - sheetLeft).toFixed(2)) : null,
            right: box ? Number((box.right - sheetLeft).toFixed(2)) : null,
            width: box ? Number(box.width.toFixed(2)) : null,
            math: [...cell.querySelectorAll('math-field')].map(field => {
              const math = field.getBoundingClientRect();
              return { value: field.value, left: Number((math.left - sheetLeft).toFixed(2)), right: Number((math.right - sheetLeft).toFixed(2)), width: Number(math.width.toFixed(2)) };
            }),
          };
        })) };
    });
    const captionGeometry = [...document.querySelectorAll('.ProseMirror figcaption, .ProseMirror .table-caption-widget, .ProseMirror .document-subfigures-caption')].map((caption, captionIndex) => {
      const text = caption.querySelector('.document-caption-text, .table-caption-text');
      const block = caption.getBoundingClientRect();
      const range = document.createRange();
      if (text) range.selectNodeContents(text);
      const rows = [];
      for (const rect of (text ? [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0) : []).sort((a, b) => a.top - b.top || a.left - b.left)) {
        const row = rows.find(candidate => Math.abs(candidate.top - rect.top) <= 10);
        if (row) row.rects.push(rect);
        else rows.push({ top: rect.top, rects: [rect] });
      }
      const label = caption.querySelector('.document-caption-label,.table-caption-label');
      const labelBox = label?.getBoundingClientRect();
      const captionStyle = getComputedStyle(caption);
      const textStyle = text ? getComputedStyle(text) : captionStyle;
      const nextTable = caption.matches('.table-caption-widget') && caption.nextElementSibling?.matches('.tableWrapper') ? caption.nextElementSibling : null;
      const mathBoxes = text ? [...text.querySelectorAll('math-field')].map(field => {
        const box = field.getBoundingClientRect();
        return { value: field.value, width: Number(box.width.toFixed(2)), left: Number((box.left - sheetLeft).toFixed(2)) };
      }) : [];
      const walker = text ? document.createTreeWalker(text, NodeFilter.SHOW_TEXT) : null;
      while (walker?.nextNode()) {
        const node = walker.currentNode;
        for (let offset = 0; offset < node.length; offset++) {
          const character = node.data[offset];
          const range = document.createRange();
          range.setStart(node, offset); range.setEnd(node, offset + 1);
          const rect = range.getBoundingClientRect();
          if ((!rect.width && !rect.height) || /\s/.test(character)) continue;
          const row = rows.find(candidate => Math.abs(candidate.top - rect.top) <= 10);
          if (row) row.text = (row.text ?? '') + character;
        }
      }
      return {
        index: captionIndex,
        style: caption.dataset.captionStyle ?? null,
        fontSize: captionStyle.fontSize,
        lineHeight: captionStyle.lineHeight,
        textFontSize: textStyle.fontSize,
        fontFamily: captionStyle.fontFamily,
        placement: caption.dataset.placement ?? null,
        marginTop: Number.parseFloat(captionStyle.marginTop),
        marginBottom: Number.parseFloat(captionStyle.marginBottom),
        tableGap: nextTable ? nextTable.getBoundingClientRect().top - block.bottom : null,
        label: labelBox ? {
          top: Number((labelBox.top - sheetTop).toFixed(2)),
          left: Number((labelBox.left - sheetLeft).toFixed(2)),
          right: Number((labelBox.right - sheetLeft).toFixed(2)),
          width: Number(labelBox.width.toFixed(2)),
          content: getComputedStyle(label, '::before').content,
        } : null,
        blockLeft: Number((block.left - sheetLeft).toFixed(2)),
        blockRight: Number((block.right - sheetLeft).toFixed(2)),
        mathBoxes,
        lines: rows.map(row => ({
          top: Number((row.top - sheetTop).toFixed(2)),
          left: Number((Math.min(...row.rects.map(rect => rect.left)) - sheetLeft).toFixed(2)),
          right: Number((Math.max(...row.rects.map(rect => rect.right)) - sheetLeft).toFixed(2)),
          text: row.text ?? '',
        })),
      };
    });
    // breaks rows for longtable; a tabular/table[H] box and its caption must
    // stay on one page and must not grow a synthetic repeated header.
    const sheetBox = document.querySelector('.document-sheet')?.getBoundingClientRect();
    const pageGap = parseFloat(getComputedStyle(paper).getPropertyValue('--page-gap')) || 0;
    const pageStride = (sheetBox?.height ?? 0) + pageGap;
    const pageOf = rect => pageStride > 0 ? Math.floor((rect.top - sheetBox.top + 1) / pageStride) : 0;
    const tablePagination = [...document.querySelectorAll('.ProseMirror .tableWrapper')].map((wrapper, tableIndex) => {
      const table = wrapper.querySelector('table');
      const rows = table ? [...table.rows].filter(row => getComputedStyle(row).display !== 'none') : [];
      const pages = [...new Set(rows.map(row => pageOf(row.getBoundingClientRect())))].sort((a, b) => a - b);
      const caption = wrapper.previousElementSibling?.matches('.table-caption-widget') ? wrapper.previousElementSibling : null;
      return {
        index: tableIndex,
        longtable: Boolean(table?.hasAttribute('data-longtable')),
        atomic: Boolean(table && !table.hasAttribute('data-longtable') &&
          (table.hasAttribute('data-atomic-tabular') || table.hasAttribute('data-tabularx') ||
           table.hasAttribute('data-tblr') || table.hasAttribute('data-column-layout'))),
        pages,
        captionPage: caption ? pageOf(caption.getBoundingClientRect()) : null,
      };
    });
    const continuationHeaders = document.querySelectorAll('.table-continuation-header').length;
    return {
      types,
      math,
      captions,
      pageStyle: paper.dataset.pageStyle,
      twoside: paper.dataset.twoside,
      documentClass: paper.dataset.documentClass,
      pageCount: Number(paper.dataset.pageCount),
      numbers,
      furniture,
      captionMath,
      literalDollar,
      toc,
      tocTitle: document.querySelector('.toc-title')?.textContent ?? null,
      titleToc,
      tableGeometry,
      tablePagination,
      continuationHeaders,
      captionGeometry,
      bodyTextLength: doc.textContent.length,
    };
  });
}

async function headingFonts(cdp) {
  try {
    const { root: documentNode } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: documentNode.nodeId, selector: 'h1[data-heading-command="section"]' });
    if (!nodeId) return [];
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    return fonts.map(font => ({ postScriptName: font.postScriptName, familyName: font.familyName, glyphCount: font.glyphCount, custom: font.isCustomFont }));
  } catch { return []; }
}

async function captionFonts(page, cdp, selector = '.document-image:not([data-subfigure="true"]) .document-caption-text') {
  const captions = page.locator(selector);
  const result = [];
  for (let index = 0; index < await captions.count(); index++) {
    const caption = captions.nth(index);
    const visible = await caption.evaluate(element => {
      const container = element.closest('figcaption,.table-caption-widget');
      return !container?.hidden && element.getClientRects().length > 0;
    });
    if (!visible) continue;
    await caption.evaluate(element => element.scrollIntoView({ block: 'center' }));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: nodeIds[index] });
    result.push(fonts.map(font => ({ postScriptName: font.postScriptName, familyName: font.familyName, glyphCount: font.glyphCount, custom: font.isCustomFont })));
  }
  return result;
}

async function mathTextFonts(cdp) {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const nodes = [];
  const visit = node => {
    const attributes = node.attributes ?? [];
    const classIndex = attributes.indexOf('class');
    if (node.nodeName === 'SPAN' && classIndex >= 0 && attributes[classIndex + 1].split(/\s+/).includes('ML__text')) nodes.push(node);
    [...node.children ?? [], ...node.shadowRoots ?? []].forEach(visit);
  };
  visit(root);
  const result = [];
  for (const node of nodes) {
    const { outerHTML } = await cdp.send('DOM.getOuterHTML', { nodeId: node.nodeId });
    const { computedStyle } = await cdp.send('CSS.getComputedStyleForNode', { nodeId: node.nodeId });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: node.nodeId });
    result.push({
      text: outerHTML.replace(/<[^>]*>/g, ''),
      html: outerHTML,
      fontFamily: computedStyle.find(property => property.name === 'font-family')?.value ?? null,
      fonts: fonts.map(font => ({ postScriptName: font.postScriptName, familyName: font.familyName, glyphCount: font.glyphCount, custom: font.isCustomFont })),
    });
  }
  return result;
}

async function mathGlyphFonts(page, cdp) {
  await page.evaluate(() => {
    for (const field of document.querySelectorAll('.ProseMirror p math-field')) {
      if (['R_1', 'L_1=19.1\\,\\mathrm{mH}'].includes(field.value)) field.dataset.mathGlyphProbe = field.value;
    }
  });
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const nodes = [];
  const visit = (node, formula = null) => {
    const attributes = node.attributes ?? [];
    const probe = attributes.indexOf('data-math-glyph-probe');
    if (node.nodeName === 'MATH-FIELD' && probe >= 0) formula = attributes[probe + 1];
    const classIndex = attributes.indexOf('class');
    const classes = classIndex >= 0 ? attributes[classIndex + 1].split(/\s+/) : [];
    const text = (node.children ?? []).filter(child => child.nodeType === 3).map(child => child.nodeValue).join('');
    if (formula && node.nodeName === 'SPAN' && classes.some(name => ['ML__mathit', 'ML__cmr'].includes(name)) && text.trim()) nodes.push({ node, formula });
    for (const child of [...node.children ?? [], ...node.shadowRoots ?? []]) visit(child, formula);
  };
  visit(root);
  const result = [];
  for (const { node, formula } of nodes) {
    const { object } = await cdp.send('DOM.resolveNode', { nodeId: node.nodeId });
    const { result: geometry } = await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: 'function(){const style=getComputedStyle(this);return {text:this.textContent,width:this.getBoundingClientRect().width,fontSize:style.fontSize}}',
      returnByValue: true,
    });
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: node.nodeId });
    result.push({ formula, ...geometry.value, fonts: fonts.map(font => ({ postScriptName: font.postScriptName, familyName: font.familyName, glyphCount: font.glyphCount, custom: font.isCustomFont })) });
  }
  return result;
}

async function mathGreekFonts(cdp) {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const nodes = [];
  const visit = node => {
    if (node.nodeName === 'SPAN') {
      const text = (node.children ?? []).filter(child => child.nodeType === 3).map(child => child.nodeValue).join('').trim();
      if (text === 'Ω' || text === 'μ') nodes.push({ node, text });
    }
    [...node.children ?? [], ...node.shadowRoots ?? []].forEach(visit);
  };
  visit(root);
  const result = [];
  for (const { node, text } of nodes) {
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: node.nodeId });
    result.push({ text, fonts: fonts.map(font => ({ postScriptName: font.postScriptName, familyName: font.familyName, glyphCount: font.glyphCount, custom: font.isCustomFont })) });
  }
  return result;
}

async function mathSymbolFonts(cdp) {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  const nodes = [];
  const visit = node => {
    if (node.nodeName === 'SPAN') {
      const text = (node.children ?? []).filter(child => child.nodeType === 3).map(child => child.nodeValue).join('').trim();
      if (/^[<>≈×∼−]$/.test(text)) nodes.push({ node, text });
    }
    [...node.children ?? [], ...node.shadowRoots ?? []].forEach(visit);
  };
  visit(root);
  const result = [];
  for (const { node, text } of nodes) {
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId: node.nodeId });
    result.push({ text, fonts: fonts.map(font => ({ postScriptName: font.postScriptName, familyName: font.familyName, glyphCount: font.glyphCount, custom: font.isCustomFont })) });
  }
  return result;
}

async function mathRuleThickness(page) {
  return page.evaluate(() => [...document.querySelectorAll('math-field')].flatMap(field => {
    const root = field.shadowRoot;
    if (!root || !/\\frac|\\sqrt/.test(field.value)) return [];
    const frac = root.querySelector('.ML__frac-line');
    const sqrt = root.querySelector('.ML__sqrt-line');
    return [{
      fracFontSize: frac ? parseFloat(getComputedStyle(frac).fontSize) : null,
      fracMinHeight: frac ? parseFloat(getComputedStyle(frac, '::after').minHeight) : null,
      sqrtFontSize: sqrt ? parseFloat(getComputedStyle(sqrt).fontSize) : null,
      sqrtHeight: sqrt ? parseFloat(getComputedStyle(sqrt).height) : null,
    }];
  }));
}

async function paragraphLineBreaks(page) {
  return page.evaluate(() => [...document.querySelectorAll('.ProseMirror p')].flatMap((paragraph, index) => {
    if (paragraph.closest('td,th,figcaption,.table-caption-widget,.document-toc,#document-meta')) return [];
    const lines = new Map();
    let previousLine = null;
    const walk = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode;
      if (text.parentElement.closest('[data-math-view],.ProseMirror-widget')) continue;
      for (let offset = 0; offset < text.length; offset++) {
        const character = text.data[offset];
        const range = document.createRange();
        range.setStart(text, offset); range.setEnd(text, offset + 1);
        const rect = range.getBoundingClientRect();
        if (/\s/.test(character)) {
          if (previousLine !== null) lines.get(previousLine).text += character;
          continue;
        }
        if (!rect.width && !rect.height) continue;
        const key = [...lines.keys()].find(top => Math.abs(top - rect.top) < 6) ?? Math.round(rect.top * 10) / 10;
        previousLine = key;
        if (!lines.has(key)) lines.set(key, { text: '', top: rect.top, left: rect.left, right: rect.right });
        const line = lines.get(key);
        line.text += character;
        line.left = Math.min(line.left, rect.left);
        line.right = Math.max(line.right, rect.right);
      }
    }
    return [{ index, text: paragraph.textContent,
      lines: [...lines.values()].filter(line => line.text.trim()).map(line => line.text.trim().replace(/\u00a0/g, ' ')) }];
  }));
}

async function fanoParagraphMathWidths(page) {
  return page.evaluate(() => {
    const paragraph = [...document.querySelectorAll('.ProseMirror p')].find(element => element.textContent.includes('为使Fano'));
    const sheet = document.querySelector('.document-sheet');
    const zoom = sheet ? sheet.getBoundingClientRect().width / (595.28 * 96 / 72) : 1;
    return paragraph ? [...paragraph.querySelectorAll('math-field')].map(field => ({
      value: field.value,
      width: field.getBoundingClientRect().width / zoom,
    })) : [];
  });
}

async function fanoJustifiedRightEdges(page) {
  return page.evaluate(() => {
    const paragraph = [...document.querySelectorAll('.ProseMirror p')].find(element => element.textContent.includes('为使Fano'));
    if (!paragraph) return null;
    const style = getComputedStyle(paragraph), box = paragraph.getBoundingClientRect();
    const contentRight = box.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth);
    const entries = [];
    const centre = rect => (rect.top + rect.bottom) / 2;
    const walk = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const text = walk.currentNode;
      if (text.parentElement.closest('math-field,.ProseMirror-widget')) continue;
      const punctuation = text.parentElement.closest('.tex-cjk-punctuation');
      for (let offset = 0; offset < text.length; offset++) {
        if (!text.data[offset].trim()) continue;
        const range = document.createRange();
        range.setStart(text, offset); range.setEnd(text, offset + 1);
        const rect = range.getBoundingClientRect();
        if (!rect.width && !rect.height) continue;
        const right = punctuation
          ? punctuation.getBoundingClientRect().right + parseFloat(getComputedStyle(punctuation).marginRight)
          : rect.right;
        entries.push({ centre: centre(rect), right });
      }
    }
    for (const field of paragraph.querySelectorAll('math-field')) {
      const rect = field.getBoundingClientRect();
      entries.push({ centre: centre(rect), right: field.parentElement.getBoundingClientRect().right });
    }
    const lines = [];
    for (const entry of entries.sort((a, b) => a.centre - b.centre)) {
      let line = lines.find(item => Math.abs(item.centre - entry.centre) < 6);
      if (!line) lines.push(line = { centre: entry.centre, right: -Infinity });
      line.right = Math.max(line.right, entry.right);
    }
    return { contentRight, lines: lines.map(line => line.right) };
  });
}

async function fanoL1Line(page) {
  return page.evaluate(() => {
    const paragraph = [...document.querySelectorAll('.ProseMirror p')].find(element => element.textContent.includes('为使Fano'));
    const math = [...(paragraph?.querySelectorAll('math-field') ?? [])].find(field => field.value === 'L_1');
    if (!paragraph || !math) return null;
    const centre = rect => rect.top + rect.height / 2;
    const characterCentre = character => {
      const walk = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const offset = walk.currentNode.data.indexOf(character);
        if (offset < 0) continue;
        const range = document.createRange();
        range.setStart(walk.currentNode, offset); range.setEnd(walk.currentNode, offset + 1);
        return centre(range.getBoundingClientRect());
      }
      return null;
    };
    return { math: centre(math.getBoundingClientRect()), inductor: characterCentre('感'), carry: characterCentre('携') };
  });
}

async function casesGeometry(page) {
  return page.evaluate(() => {
    const result = [];
    for (const field of document.querySelectorAll('math-field')) {
      if (!field.value.includes('\\begin{cases}')) continue;
      const model = field._mathfield?.model;
      let array = null;
      for (let offset = 0; model && offset <= field.lastOffset; offset++) {
        const atom = model.at(offset);
        if (atom?.type === 'array' && atom.environmentName === 'cases') { array = atom; break; }
      }
      const sheet = field.closest('.document-sheet');
      const zoom = sheet ? sheet.getBoundingClientRect().width / (595.28 * 96 / 72) : 1;
      const rows = (array?.rows ?? []).map((row, rowIndex) => {
        const atom = row[0]?.find(item => item.type !== 'first' && item.id);
        const element = atom && field.shadowRoot.querySelector(`[data-atom-id="${atom.id}"]`);
        const target = element?.querySelector('.ML__mathit') ?? element;
        if (!target) return { rowIndex, missing: true };
        const probe = document.createElement('span');
        probe.style.cssText = 'display:inline-block;width:0;height:0;overflow:hidden;vertical-align:baseline';
        target.insertBefore(probe, target.firstChild);
        const baseline = probe.getBoundingClientRect().bottom;
        probe.remove();
        const rect = target.getBoundingClientRect();
        return { rowIndex, baseline, top: rect.top, height: rect.height, html: element.outerHTML.slice(0, 500) };
      });
      result.push({
        latex: field.value,
        rows,
        pitch: rows.length >= 2 && rows.every(row => row.baseline != null) ? (rows[1].baseline - rows[0].baseline) / zoom : null,
      });
    }
    return result;
  });
}

async function importSource(page, name, buffer, origin) {
  await page.goto(origin, { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  await page.locator('input[type=file]').first().setInputFiles({ name: basename(name), mimeType: 'text/plain', buffer });
  await page.waitForFunction(() => (document.querySelector('.ProseMirror')?.textContent || '').length > 0, { timeout: 120000 });
  await settle(page);
}

async function attachAssets(page, directory) {
  await page.locator('.ribbon-tabs [data-group=files]').click();
  await page.waitForTimeout(150);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-tool=assets]').click()]);
  await chooser.setFiles(directory);
  await page.waitForTimeout(600);
  await page.locator('.ribbon-tabs [data-group=files]').click();
  await page.waitForTimeout(200);
}

async function exportSource(page) {
  await page.locator('.ribbon-tabs [data-group=files]').click();
  await page.waitForTimeout(150);
  const downloadPromise = page.waitForEvent('download', { timeout: 120000 });
  await page.locator('#download').click();
  await page.waitForTimeout(800);
  const dialog = page.locator('.editor-dialog');
  if (await dialog.isVisible().catch(() => false)) {
    const text = await dialog.innerText();
    await dialog.locator('button[type=submit]').click();
    throw new Error(`unexpected save notice: ${text}`);
  }
  const download = await downloadPromise;
  const entry = unzipFirstTex(readFileSync(await download.path()));
  if (!entry) throw new Error('zip export did not contain a .tex');
  return entry.content;
}

function comparable(snapshot) {
  return {
    types: snapshot.types,
    math: snapshot.math,
    captions: snapshot.captions,
    pageStyle: snapshot.pageStyle,
    twoside: snapshot.twoside,
    documentClass: snapshot.documentClass,
    pageCount: snapshot.pageCount,
    numbers: snapshot.numbers,
    furniture: snapshot.furniture,
    captionMath: snapshot.captionMath,
    literalDollar: snapshot.literalDollar,
    toc: snapshot.toc,
    tocTitle: snapshot.tocTitle,
  };
}

const xeFanoParagraphLines = {
  21: [
    '其中。的线型特征为：以共振频率的Lorentz线型为背景，在附近因相位突变呈',
    '现Fano线型。',
  ],
  24: [
    '为使Fano共振现象明显，应满足。本实验选用与电容箱置于回路 2，以实现低',
    '损耗离散态与高损耗连续背景的耦合。实验测得的核心元件参数为：，，',
    "，。文件名采用“--.txt”格式，其中为电阻箱阻值，由于电感",
    '携带一个的电阻，实际阻值为；与的单位均为。',
  ],
  26: [
    '固定、，仅改变，测量结果如图 5所示。图中散点为实测数据，实线为',
    '根据式 (2)、(3)计算得到的理论曲线，二者符合良好。随着增大：',
  ],
  30: [
    '固定、，改变的测量结果如图 6所示。的变化直接改变回路 2的',
    '共振频率。实验观察到：',
  ],
  32: [
    '峰谷相对位置发生反转。当时（如），Fano峰位于谷的左侧；当时',
    '（如），峰位于谷的右侧。',
  ],
  34: [
    '固定、，仅改变耦合电容的测量结果如图 7所示。改变同时影响耦',
    '合强度和两个回路的共振频率（显著影响）。实验观察到：',
  ],
  35: [
    '愈小，愈大，Fano峰--谷的频率宽度愈大。因为随减小而增大，离散态对连续态的调',
    '制范围扩展。',
  ],
  41: [
    '耦合振子系统的丰富物理现象可以在损耗--耦合参数空间中进行统一理解。图 9展示了本实验各组',
    '数据在-参数空间中的分布（参考Limonov et al., Nature Photonics 2017的示意图）。',
  ],
  47: [
    '本实验基于虚拟仪器技术，对耦合RLC电路中的Fano共振现象进行了系统研究。实验测量结果',
    '与耦合振子模型理论预言高度一致，验证了该模型对电路Fano共振的有效描述。通过调节、和',
    '，实验完整展示了Fano线型的背景调控、峰谷反转、EIT透明窗以及弱耦合到强耦合的过渡行为。',
  ],
};

const xeFanoCaptionLines = {
  1: ['测量面板示例'],
  2: ['二极管伏安特性测量程序'],
  3: ['程序面板'],
  4: ['Fano线形探究电路图'],
  5: ['改变的实验与理论曲线对比（，）。散点为实测数据，实线为理论曲线。'],
  6: ['改变的实验与理论曲线对比（，）。散点为实测数据，实线为理论曲', '线。'],
  7: ['改变的实验与理论曲线对比（，）。散点为实测数据，实线为理论曲', '线。'],
  8: ['固定、改变（即改变）的实验与理论曲线对比。三组数据的保持不变。散', '点为实测数据，实线为理论曲线。'],
  9: ['本实验研究的参数空间散点图。横轴，纵轴；虚线为的对称线。不同颜', '色代表不同的实验扫描方向。'],
};

(async () => {
  const server = await serve();
  await mkdir(outRoot, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const report = [];
  let failures = 0;
  try {
    for (const document of DOCUMENTS.filter(name => !process.env.PR56_REAL_FILTER || name.includes(process.env.PR56_REAL_FILTER))) {
      const original = await readFile(join(docsRoot, document), 'utf8');
      const page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, locale: 'zh-CN' });
      if (process.env.PR56_REAL_ENGINE) await page.addInitScript(engine => {
        const pin = () => { document.documentElement.dataset.typesettingEngine = engine; };
        if (document.documentElement) pin();
        else document.addEventListener('readystatechange', pin, { once: true });
      }, process.env.PR56_REAL_ENGINE);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      const consoleErrors = [];
      page.on('console', message => { if (message.type() === 'error') consoleErrors.push(message.text()); });
      try {
        const origin = `http://127.0.0.1:${server.address().port}`;
        await importSource(page, document, Buffer.from(original, 'utf8'), origin);
        const first = await snapshot(page);
        first.headingFonts = await headingFonts(cdp);
        first.mathTextFonts = /\\text\{/.test(original) ? await mathTextFonts(cdp) : [];
        first.mathGlyphFonts = document.endsWith('_Fano.tex') ? await mathGlyphFonts(page, cdp) : [];
        first.mathGreekFonts = document.endsWith('_Fano.tex') ? await mathGreekFonts(cdp) : [];
        first.mathSymbolFonts = document.endsWith('_Fano.tex') && process.env.PR56_REAL_ENGINE === 'xelatex' ? await mathSymbolFonts(cdp) : [];
        first.mathRuleThickness = /\\frac|\\sqrt/.test(original) ? await mathRuleThickness(page) : [];
        first.casesGeometry = /\\begin\{cases\}/.test(original) ? await casesGeometry(page) : [];
        first.paragraphLineBreaks = document.endsWith('_Fano.tex') ? await paragraphLineBreaks(page) : [];
        first.paragraphMathWidths = document.endsWith('_Fano.tex') ? await fanoParagraphMathWidths(page) : [];
        first.fanoL1Line = document.endsWith('_Fano.tex') && process.env.PR56_REAL_ENGINE === 'xelatex' ? await fanoL1Line(page) : null;
        first.fanoJustifiedRightEdges = document.endsWith('_Fano.tex') && process.env.PR56_REAL_ENGINE === 'xelatex' ? await fanoJustifiedRightEdges(page) : null;
        first.captionFonts = document.endsWith('_Fano.tex') && process.env.PR56_REAL_ENGINE === 'xelatex' ? await captionFonts(page, cdp) : [];
        first.tableCaptionFonts = document.endsWith('_Fano.tex') && process.env.PR56_REAL_ENGINE === 'xelatex' ? await captionFonts(page, cdp, '.table-caption-text') : [];
        first.tableCaptionLabelFonts = document.endsWith('_Fano.tex') && process.env.PR56_REAL_ENGINE === 'xelatex' ? await captionFonts(page, cdp, '.table-caption-label') : [];
        if (document.endsWith('_Fano.tex') && process.env.PR56_REAL_ENGINE === 'xelatex') {
          const captionText = page.locator('.document-image:not([data-subfigure="true"]) .document-caption-text').nth(6);
          await captionText.focus();
          await captionText.evaluate(element => element.blur());
          await settle(page);
          const blurred = await snapshot(page);
          first.captionBlur = blurred.captionGeometry.slice(1, 10);
          first.captionZoom = [];
          for (const value of [125, 75]) {
            await page.locator('.document-status input[type="range"]').evaluate((element, zoom) => {
              element.value = String(zoom);
              element.dispatchEvent(new Event('input', { bubbles: true }));
            }, value);
            await settle(page);
            const zoomed = await snapshot(page);
            first.captionZoom.push({ value, captions: zoomed.captionGeometry.slice(5, 8) });
          }
          await page.locator('.document-status input[type="range"]').evaluate(element => {
            element.value = '100';
            element.dispatchEvent(new Event('input', { bubbles: true }));
          });
          await settle(page);
          first.paragraphAfterZoom = await paragraphLineBreaks(page);
          first.paragraphMathAfterZoom = await fanoParagraphMathWidths(page);
        }
        await attachAssets(page, join(docsRoot, ASSET_DIRS[document] ?? dirname(document)));
        const exported = await exportSource(page);
        const exportedPath = join(outRoot, document.replace(/[\\/]/g, '__'));
        await writeFile(exportedPath, exported, 'utf8');
        assert.equal(exported, original, `${document}: untouched import must export the original bytes`);
        await importSource(page, document, Buffer.from(exported, 'utf8'), origin);
        const second = await snapshot(page);
        assert.deepEqual(comparable(second), comparable(first), `${document}: re-import must reproduce the layout state`);
        assert.equal(pageErrors.length, 0, `${document}: page errors: ${pageErrors.join(' | ')}`);
        // Every real document loads ctex without a fontset option; XeLaTeX's
        // auto fontset then maps CJK \bfseries to SimHei on Windows, so the
        // section heading must render through the bundled Hei face rather than
        // the Song body face.
        assert.ok(first.headingFonts.some(font => font.custom && /Hei|SimHei/i.test(font.familyName) && font.glyphCount >= 1),
          `${document}: section heading does not use the ctex bold Hei face: ${JSON.stringify(first.headingFonts)}`);
        assert.ok(!first.headingFonts.some(font => /Song|SimSun/i.test(font.familyName)),
          `${document}: section heading fell back to a Song face: ${JSON.stringify(first.headingFonts)}`);
        const sourceCaptions = [...original.matchAll(/\\caption\*?\{/g)].length;
        const target = /Fano|实验23|光信息处理/.test(document);
        if (sourceCaptions && target) assert.ok(first.captions.length > 0, `${document}: no structured captions were imported`);
        if (document.includes('Fano')) {
          const values = first.captions.map(item => item.caption ?? '').join('\n');
          assert.ok(values.includes('C_2=0.8\\,\\mu\\mathrm{F}'), `${document}: the raster math caption lost its math`);
          assert.ok(values.includes('\\mathcal{PT}'), `${document}: the parameter-space caption lost its math`);
          assert.ok(first.captionMath >= 4, `${document}: only ${first.captionMath} caption formulas rendered`);
          if (document.endsWith('_Fano.tex')) {
            const chinese = first.mathTextFonts.filter(item => /^[实际电阻箱]$/.test(item.text));
            assert.ok(chinese.length >= 5, `${document}: Chinese math text was not rendered: ${JSON.stringify(first.mathTextFonts)}`);
            chinese.forEach(item => {
              const song = process.env.PR56_REAL_ENGINE === 'xelatex' ? /SimSun/i : /FandolSong|SimSun/i;
              assert.ok(item.fonts.some(font => song.test(font.familyName) && font.glyphCount >= 1),
                `${document}: \\text{${item.text}} is not Song: ${JSON.stringify(item)}`);
              assert.ok(!item.fonts.some(font => /Hei|SimHei/i.test(font.familyName)),
                `${document}: \\text{${item.text}} fell back to Hei: ${JSON.stringify(item.fonts)}`);
            });
            const latin = first.mathTextFonts.filter(item => /^[4mA-]$/.test(item.text));
            assert.ok(latin.length >= 3, `${document}: Latin math text was not rendered: ${JSON.stringify(first.mathTextFonts)}`);
            latin.forEach(item => assert.ok(item.fonts.some(font => font.custom && /LMRoman/i.test(font.postScriptName)),
              `${document}: math \\text Latin is not Latin Modern Roman: ${JSON.stringify(item)}`));
            const baseR = first.mathGlyphFonts.find(item => item.formula === 'R_1' && item.text === 'R');
            const scriptOne = first.mathGlyphFonts.find(item => item.formula === 'R_1' && item.text === '1');
            const baseOne = first.mathGlyphFonts.find(item => item.formula.startsWith('L_1=19.1') && item.text === '1' && parseFloat(item.fontSize) > 15);
            const expectedGlyphs = process.env.PR56_REAL_ENGINE === 'xelatex'
              ? ['LineaeMathItalic12', 'LineaeRoman8', 'LineaeRoman12']
              : ['KaTeX_Math-Italic', 'KaTeX_Main-Regular', 'KaTeX_Main-Regular'];
            [baseR, scriptOne, baseOne].forEach((item, index) => {
              assert.ok(item, `${document}: math glyph probe ${index + 1} was not found`);
              assert.ok(item.fonts.some(font => font.custom && font.postScriptName === expectedGlyphs[index] && font.glyphCount === 1),
                `${document}: math glyph ${item.text} does not use ${expectedGlyphs[index]}: ${JSON.stringify(item)}`);
            });
            if (process.env.PR56_REAL_ENGINE === 'xelatex') {
              const omegaGlyphs = first.mathGreekFonts.filter(item => item.text === 'Ω');
              const muGlyphs = first.mathGreekFonts.filter(item => item.text === 'μ');
              assert.ok(omegaGlyphs.length > 0 && muGlyphs.length > 0,
                `${document}: Greek math glyph probe did not find Ω and μ`);
              omegaGlyphs.forEach(item => assert.ok(item.fonts.some(font => font.custom && /^LineaeRoman(?:8|12)$/.test(font.postScriptName)),
                `${document}: Ω does not use a Lineae Computer Modern Roman face: ${JSON.stringify(item)}`));
              muGlyphs.forEach(item => assert.ok(item.fonts.some(font => font.custom && /^LineaeMathItalic(?:8|12)$/.test(font.postScriptName)),
                `${document}: μ does not use a Lineae Computer Modern math italic face: ${JSON.stringify(item)}`));
              assert.ok(!first.mathGreekFonts.some(item => item.fonts.some(font => /^KaTeX_/.test(font.familyName))),
                `${document}: Greek math glyphs fall back to KaTeX: ${JSON.stringify(first.mathGreekFonts.filter(item => item.fonts.some(font => /^KaTeX_/.test(font.familyName))))}`);
              assert.ok(Math.abs(baseR.width - .745293 * parseFloat(baseR.fontSize)) <= .03,
                `${document}: R advance is ${baseR.width}px, CMMI12 ${(.745293 * parseFloat(baseR.fontSize)).toFixed(4)}px`);
              assert.ok(Math.abs(parseFloat(scriptOne.fontSize) - parseFloat(baseR.fontSize) * 2 / 3) <= .02,
                `${document}: script size is ${scriptOne.fontSize}, XeLaTeX 12pt setup ${parseFloat(baseR.fontSize) * 2 / 3}px`);
              const relations = first.mathSymbolFonts.filter(item => /^[<>]$/.test(item.text));
              assert.ok(relations.length > 0, `${document}: math relation glyph probe did not find < or >`);
              relations.forEach(item => assert.ok(item.fonts.some(font => font.custom && font.postScriptName === 'LMRoman12-Regular' && font.glyphCount === 1),
                `${document}: ${item.text} does not use the cmr12 text face: ${JSON.stringify(item)}`));
              const symbols = first.mathSymbolFonts.filter(item => /^[≈×∼−]$/.test(item.text));
              assert.ok(symbols.length > 0, `${document}: math symbol glyph probe did not find ≈ × ∼ −`);
              symbols.forEach(item => assert.ok(item.fonts.some(font => font.custom && font.postScriptName === 'LatinModernMath-Regular' && font.glyphCount === 1),
                `${document}: ${item.text} does not use Latin Modern Math: ${JSON.stringify(item)}`));
              assert.ok(!first.mathSymbolFonts.some(item => item.fonts.some(font => /YaHei|KaTeX_/i.test(font.postScriptName ?? ''))),
                `${document}: math symbols fall back to a non-Computer-Modern face: ${JSON.stringify(first.mathSymbolFonts.filter(item => item.fonts.some(font => /YaHei|KaTeX_/i.test(font.postScriptName ?? ''))))}`);
              const rules = first.mathRuleThickness.filter(rule => rule.fracMinHeight !== null || rule.sqrtHeight !== null);
              assert.ok(rules.length > 0, `${document}: fraction/radical rule probe found no rules`);
              for (const rule of rules) {
                if (rule.fracMinHeight !== null) assert.ok(Math.abs(rule.fracMinHeight - .04 * rule.fracFontSize) <= .02,
                  `${document}: fraction rule is ${rule.fracMinHeight}px, TeX 0.04em ${(.04 * rule.fracFontSize).toFixed(4)}px`);
                if (rule.sqrtHeight !== null) assert.ok(Math.abs(rule.sqrtHeight - .04 * rule.sqrtFontSize) <= .02,
                  `${document}: radical rule is ${rule.sqrtHeight}px, TeX 0.04em ${(.04 * rule.sqrtFontSize).toFixed(4)}px`);
              }
            }
            assert.equal(first.casesGeometry.length, 2, `${document}: expected two cases environments`);
            const expectedPitches = [22.535 * 96 / 72, 32.293 * 96 / 72];
            first.casesGeometry.forEach((cases, index) => {
              assert.ok(Number.isFinite(cases.pitch), `${document}: cases ${index + 1} row baselines were not found: ${JSON.stringify(cases)}`);
              assert.ok(Math.abs(cases.pitch - expectedPitches[index]) <= 1,
                `${document}: cases ${index + 1} pitch is ${cases.pitch.toFixed(3)}px, XeLaTeX ${expectedPitches[index].toFixed(3)}px`);
            });
            if (process.env.PR56_REAL_ENGINE === 'xelatex') {
              for (const zoomed of first.captionZoom) {
                zoomed.captions.forEach((caption, offset) => {
                  const index = offset + 5;
                  assert.deepEqual(caption.lines.map(line => line.text), xeFanoCaptionLines[index],
                    `${document}: caption ${index} changed its XeLaTeX line breaks at ${zoomed.value}% zoom`);
                });
              }
              const paragraphBeforeZoom = first.paragraphLineBreaks.find(paragraph => paragraph.index === 24);
              const paragraphAfterZoom = first.paragraphAfterZoom.find(paragraph => paragraph.index === 24);
              assert.deepEqual(paragraphAfterZoom?.lines, paragraphBeforeZoom?.lines,
                `${document}: paragraph 24 changed its line breaks after zoom restoration`);
              assert.equal(first.paragraphMathAfterZoom.length, first.paragraphMathWidths.length,
                `${document}: paragraph 24 math count changed after zoom restoration`);
              first.paragraphMathAfterZoom.forEach((math, index) => {
                const before = first.paragraphMathWidths[index];
                assert.equal(math.value, before?.value, `${document}: paragraph 24 math ${index + 1} changed after zoom restoration`);
                assert.ok(Math.abs(math.width - before.width) <= .02,
                  `${document}: paragraph 24 math ${index + 1} is ${math.width}px after zoom restoration, expected ${before?.width}px`);
              });
              assert.ok(Math.abs(first.titleToc.dateToTocTitle - 56.251008) <= .01,
                `${document}: date to TOC title is ${first.titleToc.dateToTocTitle}pt, XeLaTeX 56.251008pt`);
              assert.ok(Math.abs(first.titleToc.tocTitleToFirstEntry - 35.252512) <= .01,
                `${document}: TOC title to first entry is ${first.titleToc.tocTitleToFirstEntry}pt, XeLaTeX 35.252512pt`);
              const tocSubsection = first.toc.find(row => row.command === 'subsection');
              const tocDotStep = 9.26392 * 96 / 72.27;
              assert.ok(tocSubsection && Math.abs(tocSubsection.dotStep - tocDotStep) <= .08,
                `${document}: TOC dot step is ${tocSubsection?.dotStep}px, XeLaTeX ${tocDotStep}px`);
              const paragraphs = new Map(first.paragraphLineBreaks.map(paragraph => [paragraph.index, paragraph]));
              for (const [index, expected] of Object.entries(xeFanoParagraphLines)) {
                const paragraph = paragraphs.get(Number(index));
                assert.ok(paragraph, `${document}: paragraph ${index} was not measured`);
                assert.deepEqual(paragraph.lines, expected,
                  `${document}: paragraph ${index} differs from the XeLaTeX reference line breaks`);
              }
              const l1Line = first.fanoL1Line;
              assert.ok(l1Line && l1Line.inductor != null && l1Line.carry != null,
                `${document}: standalone L_1 line probe was not found`);
              assert.ok(Math.abs(l1Line.math - l1Line.inductor) < 6 && Math.abs(l1Line.math - l1Line.carry) > 6,
                `${document}: standalone L_1 must end the 由于电感 line, before 携带一个: ${JSON.stringify(l1Line)}`);
              const rightEdges = first.fanoJustifiedRightEdges;
              assert.equal(rightEdges?.lines.length, 4, `${document}: justified paragraph right edges were not measured`);
              const justified = rightEdges.lines.slice(0, -1);
              // SimSun advances round to whole CSS pixels, so a justified line
              // can sit about one glyph-width fraction past the nominal margin.
              justified.forEach((right, index) => assert.ok(Math.abs(right - rightEdges.contentRight) <= 2,
                `${document}: justified line ${index + 1} ends at ${right}px, margin ${rightEdges.contentRight}px`));
              assert.ok(Math.max(...justified) - Math.min(...justified) <= .5,
                `${document}: justified lines do not share a right edge: ${JSON.stringify(justified)}`);
              const tableCaption = first.captionGeometry[0];
              assert.equal(tableCaption.placement, 'H', `${document}: table caption lost its [H] placement`);
              const tableCaptionAbove = 14 * 96 / 72.27;
              const tableCaptionBelow = 10 * 96 / 72.27;
              assert.ok(Math.abs(tableCaption.marginTop - tableCaptionAbove) <= .08,
                `${document}: table caption above skip is ${tableCaption.marginTop}px, XeLaTeX ${tableCaptionAbove}px`);
              assert.ok(Math.abs(tableCaption.marginBottom - tableCaptionBelow) <= .08 && Math.abs(tableCaption.tableGap - tableCaptionBelow) <= .08,
                `${document}: table caption below skip is ${tableCaption.marginBottom}px/${tableCaption.tableGap}px, XeLaTeX ${tableCaptionBelow}px`);
              assert.deepEqual(tableCaption.lines.map(line => line.text), ['电阻阻值测量数据'],
                `${document}: table caption text differs from the XeLaTeX reference`);
              assert.equal(tableCaption.style, 'single', `${document}: short table caption must stay centered on one line`);
              const tableCaptionReference = [234.738, 264.897, 360.538600].map(value => value * 96 / 72);
              const tableCaptionActual = [tableCaption.label.left, tableCaption.lines[0].left, tableCaption.lines[0].right];
              tableCaptionActual.forEach((value, index) => assert.ok(Math.abs(value - tableCaptionReference[index]) <= .2,
                `${document}: table caption coordinate ${index} is ${value}, XeLaTeX ${tableCaptionReference[index]}`));
              const fanoTable = first.tableGeometry[0];
              assert.equal(fanoTable.columns, 'lccc', `${document}: Fano table columns changed`);
              assert.equal(fanoTable.trailingRule, 'bottomrule', `${document}: Fano table lost its trailing bottomrule`);
              assert.equal(fanoTable.rows.length, 3, `${document}: Fano table row count changed`);
              fanoTable.content.flat().forEach(cell => assert.equal(cell.breaks, 0,
                `${document}: natural-width table cell wrapped: ${cell.text}`));
              const horizontalReferences = [
                ['table left', fanoTable.left, 177.16 * 96 / 72, .25],
                ['table width', fanoTable.width, (417.398 - 177.16) * 96 / 72, .65],
                ['header 1', fanoTable.content[0][1].left, 289.085 * 96 / 72, .15],
                ['header 2', fanoTable.content[0][2].left, 339.44 * 96 / 72, .15],
                ['header 3', fanoTable.content[0][3].left, 389.795 * 96 / 72, .15],
                ['1000', fanoTable.content[1][0].left, 183.351 * 96 / 72, .15],
                ['985.175', fanoTable.content[1][1].left, 272.814 * 96 / 72, .15],
                ['985.284', fanoTable.content[1][2].left, 323.157 * 96 / 72, .15],
                ['985.085', fanoTable.content[1][3].left, 373.525 * 96 / 72, .15],
                ['Omega right', fanoTable.content[1][0].math[0].right, 260.856326 * 96 / 72, .15],
              ];
              horizontalReferences.forEach(([label, actual, expected, budget]) => assert.ok(Math.abs(actual - expected) <= budget,
                `${document}: ${label} is ${actual}px, XeLaTeX ${expected}px`));
              const topCentre = fanoTable.top + fanoTable.rows[0].ruleThickness / 2;
              const midCentre = fanoTable.rows[1].pageTop + fanoTable.rows[1].ruleOffset + fanoTable.rows[1].ruleThickness / 2;
              const bottomCentre = fanoTable.bottom - fanoTable.rows[2].ruleThickness / 2;
              const headerRules = (122.234 - 102.926) * 96 / 72;
              const bodyRules = (155.016 - 122.234) * 96 / 72;
              assert.ok(Math.abs(midCentre - topCentre - headerRules) <= .12,
                `${document}: toprule→midrule is ${midCentre - topCentre}px, XeLaTeX ${headerRules}px`);
              assert.ok(Math.abs(bottomCentre - midCentre - bodyRules) <= .5,
                `${document}: midrule→bottomrule is ${bottomCentre - midCentre}px, XeLaTeX ${bodyRules}px`);
              assert.ok(fanoTable.rows[2].paddingBottom > fanoTable.rows[2].ruleThickness,
                `${document}: bottomrule spacing is not part of the last row box`);
              for (const [index, expected] of Object.entries(xeFanoCaptionLines)) {
                const caption = first.captionGeometry[Number(index)];
                assert.ok(caption, `${document}: caption ${index} was not measured`);
                assert.deepEqual(caption.lines.map(line => line.text), expected,
                  `${document}: caption ${index} differs from the XeLaTeX reference line breaks`);
                assert.equal(caption.style, Number(index) <= 4 ? 'single' : 'multi',
                  `${document}: caption ${index} uses the wrong caption paragraph mode`);
              }
              for (const index of [5, 6, 7]) {
                const caption = first.captionGeometry[index];
                assert.ok(Math.abs(caption.label.left - caption.blockLeft) <= .2,
                  `${document}: caption ${index} label does not start at the paragraph left edge`);
                assert.ok(Math.abs(caption.label.top - caption.lines[0].top) <= 1 && caption.label.width < 100,
                  `${document}: caption ${index} label is not on the first caption text line`);
              }
              const fanoCircuit = first.captionGeometry[4];
              const circuitReference = [226.327, 256.478419, 368.948400].map(value => value * 96 / 72);
              const circuitActual = [fanoCircuit.label.left, fanoCircuit.lines[0].left, fanoCircuit.lines[0].right];
              circuitActual.forEach((value, index) => assert.ok(Math.abs(value - circuitReference[index]) <= .2,
                `${document}: figure 4 caption coordinate ${index} is ${value}, XeLaTeX ${circuitReference[index]}`));
              for (const index of [6, 7]) {
                const caption = first.captionGeometry[index];
                const referenceRight = 561.259197 * 96 / 72;
                assert.ok(Math.abs(caption.lines[0].right - referenceRight) <= .2,
                  `${document}: caption ${index} first line ends at ${caption.lines[0].right}, XeLaTeX ${referenceRight}`);
              }
              assert.ok(Math.abs(first.captionGeometry[7].mathBoxes[0].width - 12.3115544662) <= .02,
                `${document}: isolated caption C does not use its Computer Modern TFM box`);
              assert.equal(first.captionFonts.length, 9, `${document}: expected platform fonts for all nine visible figure captions`);
              first.captionFonts.forEach((fonts, index) => {
                assert.ok(fonts.some(font => /SimSun/i.test(font.familyName) && font.glyphCount >= 1),
                  `${document}: figure caption ${index + 1} does not render Chinese through SimSun: ${JSON.stringify(fonts)}`);
              });
              assert.ok(first.captionFonts[3].some(font => font.custom && /LMRoman|Latin Modern Roman/i.test(font.postScriptName + font.familyName) && font.glyphCount >= 1),
                `${document}: figure 4 caption Latin does not use Latin Modern Roman`);
              assert.equal(first.tableCaptionFonts.length, 1, `${document}: expected platform fonts for the table caption`);
              assert.ok(first.tableCaptionFonts[0].some(font => /SimSun/i.test(font.familyName) && font.glyphCount >= 8),
                `${document}: table caption Chinese does not render through SimSun: ${JSON.stringify(first.tableCaptionFonts[0])}`);
              assert.ok(first.tableCaptionLabelFonts[0]?.some(font => font.custom && /LMRoman|Latin Modern Roman/i.test(font.postScriptName + font.familyName) && font.glyphCount >= 1),
                `${document}: table caption label does not render through Latin Modern Roman: ${JSON.stringify(first.tableCaptionLabelFonts)}`);
              const captionState = caption => ({ lines: caption.lines, label: caption.label, mathBoxes: caption.mathBoxes });
              assert.deepEqual(first.captionBlur.map(captionState), first.captionGeometry.slice(1, 10).map(captionState),
                `${document}: unchanged caption blur lost its calibrated math boxes or line breaks`);
            }
          }
        }
        if (document.includes('实验23') || document.includes('光信息处理')) {
          const values = first.captions.map(item => item.caption ?? '').join('\n');
          // These course files are read-only inputs that the author may revise;
          // assert preservation only when the source still carries the formula.
          if (original.includes('a\\times b\\times c')) {
            assert.ok(values.includes('a\\times b\\times c'), `${document}: multi-line TikZ caption lost a\\times b\\times c`);
          }
          if (original.includes('\\rho_a')) {
            assert.ok(values.includes('\\rho_a'), `${document}: multi-line TikZ caption lost \\rho_a`);
          }
        }
        first.tableGeometry.forEach(table => table.rows.forEach((row, rowIndex) => {
          assert.ok(row.spread <= 1, `${document}: table ${table.index} row ${rowIndex} same-row baselines differ by ${row.spread}px`);
        }));
        first.tablePagination.forEach(table => {
          assert.ok(table.atomic || table.longtable, `${document}: table ${table.index} has no TeX table marker`);
          if (table.longtable) return;
          assert.equal(table.pages.length, 1, `${document}: table ${table.index} spans pages ${JSON.stringify(table.pages)}; a tabular/table[H] is one box`);
          if (table.captionPage != null) {
            assert.equal(table.captionPage, table.pages[0], `${document}: table ${table.index} caption is on page ${table.captionPage}, table on page ${table.pages[0]}`);
          }
        });
        if (!first.tablePagination.some(table => table.longtable)) {
          assert.equal(first.continuationHeaders, 0, `${document}: ${first.continuationHeaders} synthetic continuation headers on non-longtable tables`);
        }
        first.captionGeometry.forEach(caption => {
          if (caption.style !== 'multi' || caption.lines.length < 2) return;
          caption.lines.slice(1).forEach((line, lineIndex) => {
            assert.ok(Math.abs(line.left - caption.blockLeft) <= 1, `${document}: caption ${caption.index} continuation line ${lineIndex + 2} starts at ${line.left}, block left is ${caption.blockLeft}`);
          });
        });
        const lost = first.captions.filter(item => item.caption === null && item.sourceHasCaption);
        assert.equal(lost.length, 0, `${document}: structured nodes lost their caption: ${lost.map(item => item.type).join(',')}`);
        assert.equal(first.literalDollar.length, 0, `${document}: raw $...$ left in caption previews: ${JSON.stringify(first.literalDollar)}`);
        if (/\\tableofcontents/.test(original)) assert.ok(first.toc.length > 0, `${document}: table of contents rendered no entries`);
        if (!/\\pagestyle\{fancy\}|\\fancyhead/.test(original)) {
          assert.equal(first.pageStyle, 'plain', `${document}: standard article without fancy must stay plain`);
          const number = first.numbers.find(item => item && !item.plain) ?? first.numbers.find(Boolean);
          if (number) assert.ok(number.center > number.width * 0.35 && number.center < number.width * 0.65 && number.y > number.height * 0.7,
            `${document}: plain page number is not centered in the footer: ${JSON.stringify(number)}`);
        } else {
          assert.equal(first.pageStyle, 'fancy', `${document}: fancy declaration must keep fancy page furniture`);
          assert.ok(first.furniture.some(item => /^\d+$/.test(item.header) || /^\d+$/.test(item.footer)), `${document}: fancy page number missing from furniture`);
        }
        report.push({
          document,
          bodyTextLength: first.bodyTextLength,
          types: first.types,
          math: first.math,
          captions: first.captions.length,
          captionMath: first.captionMath,
          pageStyle: first.pageStyle,
          twoside: first.twoside,
          pageCount: first.pageCount,
          pageNumbers: first.numbers,
          pageFurniture: first.furniture,
          sourceCaptions,
          rawNodes: first.types.raw ?? 0,
          tocEntries: first.toc.length,
          titleToc: first.titleToc,
          headingFonts: first.headingFonts,
          mathTextFonts: first.mathTextFonts,
          casesGeometry: first.casesGeometry,
          paragraphLineBreaks: first.paragraphLineBreaks,
          tableGeometry: first.tableGeometry,
          tablePagination: first.tablePagination,
          continuationHeaders: first.continuationHeaders,
          captionGeometry: first.captionGeometry,
          captionFonts: first.captionFonts,
          tableCaptionFonts: first.tableCaptionFonts,
          tableCaptionLabelFonts: first.tableCaptionLabelFonts,
          exportedTo: exportedPath,
          exportedByteIdentical: true,
          reimportEqual: true,
        });
        console.log(`PASS ${document}: ${first.bodyTextLength} chars, ${first.pageCount} pages, ${first.captions.length} captions, ${first.math.display}+${first.math.inline} math, ${first.toc.length} TOC entries, style ${first.pageStyle}`);
      } catch (error) {
        failures++;
        report.push({ document, error: String(error?.stack || error), pageErrors, consoleErrors });
        console.error(`FAIL ${document}: ${error?.message ?? error}`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise(done => server.close(done));
  }
  await writeFile(join(outRoot, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
  console.log(`report: ${join(outRoot, 'report.json')}`);
  if (failures) {
    console.error(`${failures} real document(s) failed`);
    process.exit(1);
  }
  console.log('All real documents import, render, export and re-import cleanly');
})().catch(error => { console.error(error); process.exit(1); });