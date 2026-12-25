// Step 8: real XeLaTeX multi-run evidence for \tableofcontents,
// \listoffigures and \listoftables. The compiled .aux/.toc/.lof/.lot are the
// reference: entries must converge after re-running (page numbers feed back
// into the lists) and the front-end model must reproduce the same order, text,
// numbers and 1E anchors. PDF page checks use pdftotext -bbox.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {buildTocModel, buildLofModel, buildLotModel} from '../apps/web/latex/toc-model.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const fixture = join(root, 'tests', 'fixtures', 'toc-lof-lot.tex');
const logo = join(root, 'apps', 'web', 'assets', 'brand', 'lineae-logo.png');

const texBin = (() => {
  try {
    return execFileSync('kpsewhich', ['--var-value', 'SELFAUTOLOC'], {encoding: 'utf8'}).trim() || null;
  } catch { return null; }
})();
const tool = name => {
  if (name === 'pdftotext' || name === 'pdffonts' || name === 'pdfinfo') return popplerBinary(name);
  const candidate = texBin ? join(texBin, process.platform === 'win32' ? name + '.exe' : name) : null;
  return candidate && existsSync(candidate) ? candidate : name;
};
const has = (command, args) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; }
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
    else if (text[index] === '}' && --depth === 0) return {value: text.slice(start + 1, index), end: index + 1};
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
  if (numberline) return {number: numberline[1].trim(), rest: numberline[2]};
  const hbox = /^\\hbox\s+to\s*\\@tempdima\s*\{([^{}]*)\\hfil\s*\}([\s\S]*)$/.exec(title.trim());
  if (hbox) return {number: hbox[1].trim(), rest: hbox[2]};
  return {number: '', rest: title};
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
    entries.push({
      level: level.value.trim(),
      number: split.number,
      title: stripTex(split.rest),
      page: page.value.trim(),
      anchor: anchor?.value.trim() ?? '',
    });
    index = cursor;
  }
  return entries;
}

function parseLabels(aux) {
  const labels = new Map();
  for (const match of aux.matchAll(/\\newlabel\{([^{}]+)\}\{/g)) {
    const group = balanced(aux, match.index + match[0].length - 1);
    if (!group) continue;
    const parts = [];
    let cursor = 0;
    while (cursor < group.value.length) {
      const part = balanced(group.value, cursor);
      if (!part) break;
      parts.push(part.value);
      cursor = part.end;
      while (/\s/.test(group.value[cursor] ?? '')) cursor++;
    }
    if (parts.length >= 2) labels.set(match[1], {number: parts[0], page: parts[1], title: parts[2] ?? '', anchor: parts[3] ?? ''});
  }
  return labels;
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
    attrs: {layoutPreamble: parsed.start},
    descendants(visit) {
      serial = 0;
      const walk = (node, parent) => {
        const position = ++serial;
        visit({type: {name: node.type}, attrs: node.attrs ?? {}, textContent: nodeText(node)}, position, parent);
        for (const child of node.content ?? []) walk(child, {type: {name: node.type}});
      };
      for (const node of nodes) walk(node, null);
    },
  };
  return {doc, nodes};
}

function pdfPages(path, dir) {
  const bbox = join(dir, 'words.xhtml');
  execFileSync(tool('pdftotext'), ['-bbox', path, bbox], {encoding: 'utf8'});
  const xml = readFileSync(bbox, 'utf8');
  return [...xml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)].map(page =>
    [...page[2].matchAll(/<word\b[^>]*>([^<]*)<\/word>/g)].map(word => word[1])
      .join(' ').replace(/\s+/g, ' ').trim());
}

test('XeLaTeX reference: TOC/LOF/LOT converge and match the front-end model', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-toc-list-'));
  try {
    writeFileSync(join(dir, 'main.tex'), readFileSync(fixture));
    copyFileSync(logo, join(dir, 'logo.png'));
    const hashes = [];
    for (let pass = 1; pass <= 3; pass++) {
      execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], {
        cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
      });
      hashes.push(Object.fromEntries(['aux', 'toc', 'lof', 'lot'].map(ext => [ext, sha(join(dir, `main.${ext}`))])));
    }
    assert.deepEqual(hashes[2], hashes[1], 'aux/toc/lof/lot must be stable after the page-number feedback pass');
    assert.ok(hashes[1].toc && hashes[1].lof && hashes[1].lot, 'XeLaTeX produced all list files');

    const toc = parseContents(readFileSync(join(dir, 'main.toc'), 'utf8'));
    const lof = parseContents(readFileSync(join(dir, 'main.lof'), 'utf8'));
    const lot = parseContents(readFileSync(join(dir, 'main.lot'), 'utf8'));
    const aux = readFileSync(join(dir, 'main.aux'), 'utf8');
    const labels = parseLabels(aux);

    const {doc} = importedDoc(readFileSync(fixture, 'utf8'));
    const modelToc = buildTocModel(doc);
    const modelLof = buildLofModel(doc);
    const modelLot = buildLotModel(doc);

    const compare = (label, expected, actual) => {
      assert.equal(actual.length, expected.length, `${label} entry count`);
      for (let index = 0; index < expected.length; index++) {
        assert.equal(actual[index].number, expected[index].number, `${label}[${index}] number`);
        assert.equal(actual[index].title, expected[index].tocText, `${label}[${index}] title`);
        if (expected[index].anchor) {
          assert.equal(actual[index].anchor, expected[index].anchor, `${label}[${index}] anchor`);
        }
      }
    };
    compare('toc', modelToc.entries, toc);
    compare('lof', modelLof.entries, lof);
    compare('lot', modelLot.entries, lot);

    for (const [model, real] of [[modelLof, lof], [modelLot, lot]]) {
      const byAnchor = new Map(real.filter(entry => entry.anchor).map(entry => [entry.anchor, entry]));
      for (const entry of model.entries.filter(item => item.source === 'caption' && item.label)) {
        const label = labels.get(entry.label);
        const listEntry = byAnchor.get(entry.anchor);
        assert.ok(label, `aux newlabel ${entry.label}`);
        assert.ok(listEntry, `list entry ${entry.anchor}`);
        assert.equal(label.page, listEntry.page, `aux page for ${entry.label} matches its list entry`);
      }
    }

    const pages = pdfPages(join(dir, 'main.pdf'), dir);
    for (const title of ['Contents', 'List of Figures', 'List of Tables']) {
      assert.ok(pages.some(text => text.includes(title)), `PDF contains ${title}`);
    }
    const locate = (text, from = 0) => {
      for (let index = from; index < pages.length; index++) if (pages[index].includes(text)) return index;
      return -1;
    };
    const firstFigure = modelLof.entries.find(entry => entry.source === 'caption');
    const firstPage = locate(firstFigure.captionText.split(' ').slice(0, 3).join(' '));
    assert.ok(firstPage >= 0, 'first figure caption is in the PDF');
    const realFirst = lof.find(entry => entry.anchor === firstFigure.anchor);
    const base = firstPage - (Number(realFirst.page) - 1);
    for (const entry of modelLof.entries.filter(item => item.source === 'caption')) {
      const real = lof.find(item => item.anchor === entry.anchor);
      const page = locate(entry.captionText.split(' ').slice(0, 3).join(' '), base);
      assert.equal(page, base + Number(real.page) - 1, `${entry.anchor} caption sits on its listed PDF page`);
    }
    for (const entry of modelLot.entries.filter(item => item.source === 'caption')) {
      const real = lot.find(item => item.anchor === entry.anchor);
      const page = locate(entry.captionText.split(' ').slice(0, 3).join(' '), base);
      assert.equal(page, base + Number(real.page) - 1, `${entry.anchor} caption sits on its listed PDF page`);
    }
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});
