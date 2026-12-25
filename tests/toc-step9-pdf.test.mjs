// Step 9 real XeLaTeX evidence: titletoc \titlecontents/\dottedcontents and
// tocloft \cft... formatting must match the compiled .toc/.lof/.lot, and the
// PDF leader glyphs must sit in the gap after the title instead of crossing it.
// Runs are repeated until the page-number feedback stabilises.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseDocument } from '../apps/web/latex/document.mjs';
import { importBlocks } from '../apps/web/latex/blocks.mjs';
import { buildTocModel, buildLofModel, buildLotModel } from '../apps/web/latex/toc-model.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';
import {withTocloftTaggingFirstaid} from './tocloft-tagging.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const logo = join(root, 'apps', 'web', 'assets', 'brand', 'lineae-logo.png');
const fixtures = {
  titletoc: join(root, 'tests', 'fixtures', 'toc-step9-titletoc.tex'),
  tocloft: join(root, 'tests', 'fixtures', 'toc-step9-tocloft.tex'),
};

const texBin = (() => {
  try {
    return execFileSync('kpsewhich', ['--var-value', 'SELFAUTOLOC'], { encoding: 'utf8' }).trim() || null;
  } catch { return null; }
})();
const tool = name => {
  if (name === 'pdftotext' || name === 'pdffonts' || name === 'pdfinfo') return popplerBinary(name);
  const candidate = texBin ? join(texBin, process.platform === 'win32' ? name + '.exe' : name) : null;
  return candidate && existsSync(candidate) ? candidate : name;
};
const has = (command, args) => {
  try { execFileSync(command, args, { stdio: 'ignore' }); return true; }
  catch (error) { return error.code !== 'ENOENT' && error.code !== 'EACCES'; }
};
const available = has('xelatex', ['--version']) && has(tool('pdftotext'), ['-v']);

function sha(path) {
  return existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;
}

function balanced(text, start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}' && --depth === 0) return { value: text.slice(start + 1, index), end: index + 1 };
  }
  return null;
}
function stripTex(value) {
  return String(value ?? '')
    .replace(/\\numberline\s*\{[^{}]*\}/g, '')
    .replace(/\\hbox\s+to\s*\\@tempdima\s*\{[^{}]*\\hfil\s*\}/g, '')
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function numberFromTitle(title) {
  const numberline = /^\\numberline\s*\{([^{}]*)\}([\s\S]*)$/.exec(title.trim());
  if (numberline) return { number: numberline[1].trim(), rest: numberline[2] };
  const hbox = /^\\hbox\s+to\s*\\@tempdima\s*\{([^{}]*)\\hfil\s*\}([\s\S]*)$/.exec(title.trim());
  if (hbox) return { number: hbox[1].trim(), rest: hbox[2] };
  return { number: '', rest: title };
}
function parseContents(text) {
  const entries = [];
  let index = 0;
  while ((index = text.indexOf('\\contentsline', index)) >= 0) {
    let cursor = index + '\\contentsline'.length;
    const skip = () => { while (cursor < text.length && /\s/.test(text[cursor])) cursor++; };
    skip();
    const level = balanced(text, cursor);
    if (!level) { index = cursor; continue; }
    cursor = level.end; skip();
    const title = balanced(text, cursor);
    if (!title) { index = cursor; continue; }
    cursor = title.end; skip();
    const page = balanced(text, cursor);
    if (!page) { index = cursor; continue; }
    cursor = page.end; skip();
    const anchor = text[cursor] === '{' ? balanced(text, cursor) : null;
    if (anchor) cursor = anchor.end;
    const split = numberFromTitle(title.value);
    entries.push({ level: level.value.trim(), number: split.number, title: stripTex(split.rest), page: page.value.trim() });
    index = cursor;
  }
  return entries;
}
function nodeText(node) {
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(nodeText).join('');
}
function importedDoc(source) {
  const parsed = parseDocument(source);
  assert.ok(parsed, 'fixture parses');
  const nodes = parsed.blocks.flatMap(importBlocks);
  let serial = 0;
  const doc = {
    attrs: { layoutPreamble: parsed.start },
    descendants(visit) {
      serial = 0;
      const walk = (node, parent) => {
        const position = ++serial;
        visit({ type: { name: node.type }, attrs: node.attrs ?? {}, textContent: nodeText(node) }, position, parent);
        for (const child of node.content ?? []) walk(child, { type: { name: node.type } });
      };
      for (const node of nodes) walk(node, null);
    },
  };
  return { doc, nodes };
}
function decode(value) {
  return value.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}
function attrs(text) {
  const result = {};
  for (const match of text.matchAll(/([A-Za-z]+)="([^"]*)"/g)) result[match[1]] = Number(match[2]);
  return result;
}
function bboxPages(path, dir) {
  const out = join(dir, 'layout.html');
  execFileSync(tool('pdftotext'), ['-bbox-layout', path, out], { encoding: 'utf8' });
  const xml = readFileSync(out, 'utf8');
  return [...xml.matchAll(/<page\b[^>]*>([\s\S]*?)<\/page>/g)].map(match => ({
    lines: [...match[1].matchAll(/<line\b([^>]*)>([\s\S]*?)<\/line>/g)].map(line => {
      const lineBox = attrs(line[1]);
      return {
        y: lineBox.yMin, x0: lineBox.xMin, x1: lineBox.xMax,
        words: [...line[2].matchAll(/<word\b([^>]*)>([^<]*)<\/word>/g)].map(word => {
          const box = attrs(word[1]);
          return { text: decode(word[2]), x0: box.xMin, x1: box.xMax, y0: box.yMin, y1: box.yMax };
        }),
      };
    }),
  }));
}
const isDots = word => /^\.+$/.test(word.text);
const isRightNumber = word => /^\d+$/.test(word.text) && word.x0 > 450;
const lineText = line => line.words.map(word => word.text).join(' ');
const dotGap = line => {
  const xs = line.words.filter(isDots).map(word => word.x0);
  return xs.slice(1).map((x, index) => x - xs[index]);
};
function pageWith(pages, title) {
  return pages.findIndex(page => page.lines.some(line => lineText(line).includes(title)));
}
function blockFor(lines, token, entryPattern = /[A-Z]\d\d/) {
  const start = lines.findIndex(line => lineText(line).includes(token));
  if (start < 0) return null;
  const block = [lines[start]];
  for (let index = start + 1; index < lines.length; index++) {
    const text = lineText(lines[index]);
    if (entryPattern.test(text) || /插图|表格|目录/.test(text)) break;
    block.push(lines[index]);
    if (block.length > 4) break;
  }
  return block;
}

test('XeLaTeX reference: titletoc formatting, leaders and tocdata match the PDF', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-step9-titletoc-'));
  try {
    writeFileSync(join(dir, 'main.tex'), readFileSync(fixtures.titletoc));
    copyFileSync(logo, join(dir, 'logo.png'));
    const hashes = [];
    for (let pass = 1; pass <= 3; pass++) {
      execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], {
        cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
      });
      hashes.push(Object.fromEntries(['aux', 'toc', 'lof', 'lot'].map(ext => [ext, sha(join(dir, `main.${ext}`))])));
    }
    assert.deepEqual(hashes[2], hashes[1], 'aux/toc/lof/lot stable after feedback pass');

    const toc = parseContents(readFileSync(join(dir, 'main.toc'), 'utf8'));
    const lof = parseContents(readFileSync(join(dir, 'main.lof'), 'utf8'));
    const lot = parseContents(readFileSync(join(dir, 'main.lot'), 'utf8'));
    const { doc } = importedDoc(readFileSync(fixtures.titletoc, 'utf8'));
    const modelToc = buildTocModel(doc);
    const modelLof = buildLofModel(doc);
    const modelLot = buildLotModel(doc);
    for (const [label, model, real] of [['toc', modelToc, toc], ['lof', modelLof, lof], ['lot', modelLot, lot]]) {
      assert.equal(model.entries.length, real.length, `${label} entry count`);
      for (let index = 0; index < real.length; index++) {
        assert.equal(model.entries[index].number, real[index].number, `${label}[${index}] number`);
        assert.equal(model.entries[index].tocText, real[index].title, `${label}[${index}] title`);
      }
    }
    assert.equal(modelToc.entries[0].tocDataText, 'Author One');
    assert.equal(modelLof.entries[1].tocDataText, 'Artist One');
    assert.equal(modelLof.style.levels.figure.labelWidth, '2.3em');
    assert.equal(modelLot.style.levels.table.leader.type, 'none');
    assert.equal(modelToc.style.levels.subsubsection.leader.type, 'none');

    const pages = bboxPages(join(dir, 'main.pdf'), dir);
    const tocPage = pageWith(pages, '目录');
    const lofPage = pageWith(pages, '插图');
    const lotPage = pageWith(pages, '表格');
    assert.ok(tocPage >= 0 && lofPage >= 0 && lotPage >= 0, 'TOC/LOF/LOT titles exist');
    assert.ok(lofPage - tocPage >= 1, 'the TOC spans more than one page');

    const tocLines = pages.slice(tocPage, lofPage + 1).flatMap(page => page.lines);
    const allTocText = tocLines.map(lineText).join('\n');
    assert.ok(tocLines.some(line => line.words.every(isDots) && line.words.length > 3), 'a wrapped entry put its leader on a continuation line');
    assert.ok(allTocText.includes('Author'), 'tocdata author is printed in the TOC');

    const gaps = [...new Set(tocLines.flatMap(dotGap).map(gap => Math.round(gap * 100) / 100))];
    assert.ok(gaps.some(gap => gap > 11 && gap < 13), `section leader uses 1pc boxes: ${gaps.join(',')}`);
    assert.ok(gaps.some(gap => gap > 7.8 && gap < 9), `subsection leader uses 0.7pc boxes: ${gaps.join(',')}`);
    const lofLines = pages[lofPage].lines;
    const figureGaps = [...new Set(lofLines.flatMap(dotGap).map(gap => Math.round(gap * 100) / 100))];
    assert.ok(figureGaps.some(gap => gap > 5 && gap < 7), `figure leader uses 0.5pc boxes: ${figureGaps.join(',')}`);
    const tableBlock = blockFor(pages[lotPage].lines, 'S03 table short');
    assert.ok(tableBlock && !tableBlock.some(line => line.words.some(isDots)), 'LOT table leader is not dotted');

    // Real glyph boxes: a dot word must never intersect another word on its line.
    for (const page of pages) for (const line of page.lines) {
      const dots = line.words.filter(isDots);
      if (!dots.length) continue;
      for (const dot of dots) {
        for (const word of line.words) {
          if (isDots(word)) continue;
          const overlapX = word.x0 < dot.x1 - 0.01 && word.x1 > dot.x0 + 0.01;
          const overlapY = word.y0 < dot.y1 - 0.01 && word.y1 > dot.y0 + 0.01;
          assert.ok(!(overlapX && overlapY), `dot overlaps ${JSON.stringify(word.text)} on page ${pages.indexOf(page) + 1}`);
        }
      }
    }
    assert.ok(toc.some(entry => entry.page === '1' || entry.page === '2'), 'compiled TOC records pages');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('XeLaTeX reference: tocloft per-list dotsep, no page numbers and no leader', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-step9-tocloft-'));
  try {
    writeFileSync(join(dir, 'main.tex'), withTocloftTaggingFirstaid(readFileSync(fixtures.tocloft, 'utf8')));
    copyFileSync(logo, join(dir, 'logo.png'));
    const hashes = [];
    for (let pass = 1; pass <= 3; pass++) {
      execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], {
        cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
      });
      hashes.push(Object.fromEntries(['aux', 'toc', 'lof', 'lot'].map(ext => [ext, sha(join(dir, `main.${ext}`))])));
    }
    assert.deepEqual(hashes[2], hashes[1], 'aux/toc/lof/lot stable after feedback pass');

    const toc = parseContents(readFileSync(join(dir, 'main.toc'), 'utf8'));
    const lof = parseContents(readFileSync(join(dir, 'main.lof'), 'utf8'));
    const lot = parseContents(readFileSync(join(dir, 'main.lot'), 'utf8'));
    const { doc } = importedDoc(readFileSync(fixtures.tocloft, 'utf8'));
    const modelToc = buildTocModel(doc);
    const modelLof = buildLofModel(doc);
    const modelLot = buildLotModel(doc);
    for (const [label, model, real] of [['toc', modelToc, toc], ['lof', modelLof, lof], ['lot', modelLot, lot]]) {
      assert.equal(model.entries.length, real.length, `${label} entry count`);
      for (let index = 0; index < real.length; index++) {
        assert.equal(model.entries[index].number, real[index].number, `${label}[${index}] number`);
        assert.equal(model.entries[index].tocText, real[index].title, `${label}[${index}] title`);
      }
    }
    const style = modelToc.style;
    assert.equal(style.pageWidthCss, '2.8em');
    assert.equal(style.rightMarginCss, '3.4em');
    assert.equal(style.levels.chapter.indentCss, '0em');
    assert.equal(style.levels.chapter.numwidthCss, '1.8em');
    assert.equal(style.levels.section.indentCss, '1.8em');
    assert.equal(style.levels.subsection.pageNumbers, false);
    assert.equal(style.levels.subsection.leader.type, 'none');
    assert.equal(modelLof.style.levels.figure.leader.type, 'dots');
    assert.equal(modelLot.style.levels.table.leader.type, 'none');

    const pages = bboxPages(join(dir, 'main.pdf'), dir);
    const tocPage = pageWith(pages, '目录');
    const lofPage = pageWith(pages, '插图');
    const lotPage = pageWith(pages, '表格');
    assert.ok(tocPage >= 0 && lofPage >= 0 && lotPage >= 0, 'TOC/LOF/LOT titles exist');
    assert.ok(lofPage - tocPage >= 1, 'the TOC spans more than one page');

    const tocLines = pages.slice(tocPage, lofPage + 1).flatMap(page => page.lines);
    const gaps = [...new Set(tocLines.flatMap(dotGap).map(gap => Math.round(gap * 100) / 100))];
    assert.ok(gaps.some(gap => gap < 7), `chapter dotsep=2 is tighter than the default: ${gaps.join(',')}`);
    assert.ok(gaps.some(gap => gap > 9), `section dotsep=7 is wider than the default: ${gaps.join(',')}`);

    // No page number for \cftpagenumbersoff{subsection}: its block has no
    // right-margin number and no leader dots.
    const subsection = blockFor(tocLines, 'C01.1.1');
    assert.ok(subsection, 'subsection entry is in the PDF');
    assert.ok(!subsection.some(line => line.words.some(isRightNumber)), 'subsection prints no page number');
    assert.ok(!subsection.some(line => line.words.some(isDots)), 'subsection prints no leader');

    // No leader for \cfttableader{\hfill}: the LOT entry has title and page
    // number but no dot glyphs.
    const tableBlock = blockFor(pages[lotPage].lines, 'C01 table short');
    assert.ok(tableBlock, 'table entry is in the LOT');
    assert.ok(!tableBlock.some(line => line.words.some(isDots)), 'LOT table entry has no leader dots');

    // Right-aligned page numbers share the same right edge.
    const rightNumbers = tocLines.flatMap(line => line.words.filter(isRightNumber));
    assert.ok(rightNumbers.length > 5, 'TOC page numbers are rendered');
    const rightEdges = rightNumbers.map(word => word.x1);
    assert.ok(Math.max(...rightEdges) - Math.min(...rightEdges) < 3, 'page numbers share the right margin');

    // Real glyph boxes: no dot crosses any title glyph.
    for (const page of pages) for (const line of page.lines) {
      const dots = line.words.filter(isDots);
      if (!dots.length) continue;
      for (const dot of dots) {
        for (const word of line.words) {
          if (isDots(word)) continue;
          const overlapX = word.x0 < dot.x1 - 0.01 && word.x1 > dot.x0 + 0.01;
          const overlapY = word.y0 < dot.y1 - 0.01 && word.y1 > dot.y0 + 0.01;
          assert.ok(!(overlapX && overlapY), `dot overlaps ${JSON.stringify(word.text)} on page ${pages.indexOf(page) + 1}`);
        }
      }
    }
    assert.ok(lof.length && lot.length, 'compiled LOF/LOT entries exist');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
