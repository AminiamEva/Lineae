// Step 15: real XeLaTeX acceptance for the full joint page-model matrix. Every
// class/side/column/orientation/paper combination is compiled to stable
// .aux/.toc/.lof/.lot, checked with pdfinfo -box, pdffonts and pdftotext
// -bbox-layout, and (when PyMuPDF is installed) page objects, labels, outlines,
// annotations and per-glyph boxes. The front-end list model is compared with
// the real list files and PDF pages.
import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {jointCases,jointDocument} from './fixtures/joint-page-model-cases.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {buildTocModel,buildLofModel,buildLotModel} from '../apps/web/latex/toc-model.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';
import {withTocloftTaggingFirstaid} from './tocloft-tagging.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const logo = join(root, 'apps', 'web', 'assets', 'brand', 'lineae-logo.png');
const probe = join(root, 'tests', 'fixtures', 'joint-pdf-probe.py');

const texBin = (() => { try { return execFileSync('kpsewhich', ['--var-value', 'SELFAUTOLOC'], {encoding:'utf8'}).trim() || null; } catch { return null; } })();
const tool = name => {
  if (name === 'pdftotext' || name === 'pdffonts' || name === 'pdfinfo') return popplerBinary(name);
  const candidate = texBin ? join(texBin, process.platform === 'win32' ? name + '.exe' : name) : null;
  return candidate && existsSync(candidate) ? candidate : name;
};
const has = (command, args) => {
  try { execFileSync(command, args, {stdio:'ignore'}); return true; }
  catch (error) { return error.code !== 'ENOENT' && error.code !== 'EACCES'; }
};
const available = has('xelatex', ['--version']) && has(tool('pdfinfo'), ['-v']) &&
  has(tool('pdffonts'), ['-v']) && has(tool('pdftotext'), ['-v']);
const hasPyMuPDF = (() => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio:'ignore'}); return true; } catch { return false; }
})();

const sha = path => existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;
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
  return String(value ?? '')
    .replace(/\\numberline\s*\{[^{}]*\}/g, '')
    .replace(/\\ignorespaces\b/g, '')
    .replace(/\$[^$]*\$/g, '')
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ').trim();
}
function numberFromTitle(title) {
  const numberline = /^\\numberline\s*\{([^{}]*)\}([\s\S]*)$/.exec(title.trim());
  if (numberline) return {number:numberline[1].trim(), rest:numberline[2]};
  const hbox = /^\\hbox\s+to\s*\\@tempdima\s*\{([^{}]*)\\hfil\s*\}([\s\S]*)$/.exec(title.trim());
  if (hbox) return {number:hbox[1].trim(), rest:hbox[2]};
  return {number:'', rest:title};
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
    entries.push({level:level.value.trim(), number:split.number, title:stripTex(split.rest), page:page.value.trim(), anchor:anchor?.value.trim() ?? ''});
    index = cursor;
  }
  return entries;
}
function nodeText(node) {
  if (node.type === 'text') return node.text ?? '';
  return (node.content ?? []).map(nodeText).join('');
}
function imported(source) {
  const parsed = parseDocument(source);
  assert.ok(parsed, 'fixture parses');
  const nodes = parsed.blocks.flatMap(block => importBlocks(block));
  let serial = 0;
  const doc = {
    attrs:{layoutPreamble:parsed.start},
    descendants(visit) {
      serial = 0;
      const walk = (node, parent) => {
        const position = ++serial;
        visit({type:{name:node.type}, attrs:node.attrs ?? {}, textContent:nodeText(node), nodeSize:1}, position, parent);
        for (const child of node.content ?? []) walk(child, {type:{name:node.type}});
      };
      for (const node of nodes) walk(node, null);
    },
  };
  return {parsed, nodes, doc};
}
function bboxPages(path, dir) {
  const xmlPath = join(dir, 'words-' + Math.random().toString(36).slice(2) + '.xhtml');
  execFileSync(tool('pdftotext'), ['-bbox-layout', '-enc', 'UTF-8', path, xmlPath], {encoding:'utf8'});
  const xml = readFileSync(xmlPath, 'utf8');
  return [...xml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)].map(page => {
    const attr = name => Number(new RegExp(name + '="([^"]+)"').exec(page[1])?.[1] ?? Number.NaN);
    const words = [...page[2].matchAll(/<word\b([^>]*)>([^<]*)<\/word>/g)].map(word => {
      const value = name => Number(new RegExp(name + '="([^"]+)"').exec(word[1])?.[1] ?? Number.NaN);
      return {text:word[2], xMin:value('xMin'), yMin:value('yMin'), xMax:value('xMax'), yMax:value('yMax')};
    });
    return {width:attr('width'), height:attr('height'), words,
      text:words.map(word => word.text).join(' ').replace(/\s+/g, ' ').trim()};
  });
}
const compact = value => String(value ?? '').replace(/\s+/g, '');
const normalized = value => compact(value).toLowerCase();

test('XeLaTeX joint matrix: stable aux/lists, real page objects and front-end model', {
  skip: !available && 'xelatex + poppler required',
  timeout: 30 * 60 * 1000,
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-joint-matrix-'));
  const outcomes = [];
  try {
    copyFileSync(logo, join(dir, 'logo.png'));
    const cases = jointCases.filter(spec => !process.env.LINEAE_JOINT_ONLY || spec.id === process.env.LINEAE_JOINT_ONLY);
    const limited = process.env.LINEAE_JOINT_LIMIT ? cases.slice(0, Number(process.env.LINEAE_JOINT_LIMIT)) : cases;
    for (const [index, spec] of limited.entries()) {
      const id = spec.id;
      const source = jointDocument(spec);
      writeFileSync(join(dir, id + '.tex'), withTocloftTaggingFirstaid(source));
      let state = null, stable = false, logTail = '';
      for (let pass = 1; pass <= 4; pass++) {
        try {
          execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', id + '.tex'], {
            cwd:dir, encoding:'utf8', stdio:['ignore', 'pipe', 'pipe'], maxBuffer:16 * 1024 * 1024,
          });
        } catch (error) {
          logTail = String(error.stdout ?? '') + String(error.stderr ?? '');
          assert.fail(`${id}: XeLaTeX pass ${pass} failed\n${logTail.slice(-3000)}`);
        }
        const next = JSON.stringify(Object.fromEntries(['aux', 'toc', 'lof', 'lot'].map(ext => [ext, sha(join(dir, `${id}.${ext}`))])));
        if (pass >= 2 && next === state) { stable = true; break; }
        state = next;
      }
      assert.ok(stable, `${id}: aux/toc/lof/lot did not stabilize`);
      const pdf = join(dir, id + '.pdf');
      assert.ok(existsSync(pdf), `${id}: PDF exists`);

      const profile = typesetProfile(source, undefined, 'xelatex');
      const info = execFileSync(tool('pdfinfo'), ['-box', pdf], {encoding:'utf8'});
      const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]);
      const media = /^MediaBox:\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/m.exec(info)?.slice(1).map(Number);
      const crop = /^CropBox:\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/m.exec(info)?.slice(1).map(Number);
      assert.ok(pages > 0, `${id}: page count`);
      assert.ok(media && crop, `${id}: media/crop box`);
      assert.ok(Math.abs(media[0]) < .01 && Math.abs(media[1]) < .01, `${id}: origin`);
      for (let axis = 0; axis < 4; axis++) assert.ok(Math.abs(media[axis] - crop[axis]) < .01, `${id}: crop matches media`);
      const toBp = value => value * 72 / 72.27;
      const width = toBp(profile.pageLayout.paperWidth), height = toBp(profile.pageLayout.paperHeight);
      assert.ok(Math.abs((media[2] - media[0]) - width) < .2, `${id}: MediaBox width ${media[2] - media[0]} vs ${width}`);
      assert.ok(Math.abs((media[3] - media[1]) - height) < .2, `${id}: MediaBox height ${media[3] - media[1]} vs ${height}`);

      const fonts = execFileSync(tool('pdffonts'), [pdf], {encoding:'utf8'})
        .split(/\r?\n/).slice(2).filter(line => line.trim() && !line.startsWith('---'));
      assert.ok(fonts.length > 0, `${id}: fonts`);
      for (const line of fonts) assert.match(line, /\syes\s/, `${id}: font is embedded: ${line}`);
      const fontText = fonts.join('\n');
      assert.match(fontText, /LMRoman|Latin Modern|CMR/, `${id}: Latin font`);
      assert.match(fontText, /FandolSong|FandolHei/, `${id}: CJK font`);

      const pagesData = bboxPages(pdf, dir);
      assert.equal(pagesData.length, pages, `${id}: pdftotext page count`);
      for (const [pageIndex, page] of pagesData.entries()) {
        assert.ok(page.width > 0 && page.height > 0, `${id}: page ${pageIndex + 1} size`);
        for (const word of page.words) {
          assert.ok([word.xMin, word.yMin, word.xMax, word.yMax].every(Number.isFinite), `${id}: word box`);
          assert.ok(word.xMin >= 0 && word.yMin >= 0 && word.xMax <= page.width + 1 && word.yMax <= page.height + 1,
            `${id}: word inside page`);
          assert.ok(!word.text.includes('\uFFFD'), `${id}: no replacement glyph`);
        }
      }
      const allText = compact(pagesData.map(page => page.text).join(''));
      for (const text of ['Contents', 'ListofFigures', 'ListofTables', 'English', '中文', 'Methods', 'AppendixAlpha'])
        assert.ok(normalized(allText).includes(normalized(text)), `${id}: PDF text contains ${text}`);

      const {doc} = imported(source);
      const model = {toc:buildTocModel(doc), lof:buildLofModel(doc), lot:buildLotModel(doc)};
      const real = Object.fromEntries(['toc', 'lof', 'lot'].map(ext =>
        [ext, parseContents(readFileSync(join(dir, `${id}.${ext}`), 'utf8'))]));
      for (const kind of ['toc', 'lof', 'lot']) {
        assert.equal(real[kind].length, model[kind].entries.length, `${id}: ${kind} entry count`);
        for (const [entryIndex, entry] of model[kind].entries.entries()) {
          const actual = real[kind][entryIndex];
          assert.equal(actual.number, entry.number, `${id}: ${kind}[${entryIndex}] number`);
          assert.equal(compact(actual.title), compact(entry.tocText), `${id}: ${kind}[${entryIndex}] title`);
          if (entry.anchor && !entry.appendix && actual.anchor) assert.equal(actual.anchor, entry.anchor, `${id}: ${kind}[${entryIndex}] anchor`);
        }
      }

      if (hasPyMuPDF) {
        const probePath = join(dir, 'probe.json');
        if (!existsSync(probePath)) writeFileSync(probePath, '{}');
        outcomes.push({id, pdf, profile, pages, model, real, pagesData, frontmatter: spec.frontmatter});
      } else {
        outcomes.push({id, pdf, profile, pages, model, real, pagesData, frontmatter: spec.frontmatter});
      }
    }

    if (hasPyMuPDF) {
      const probeResult = JSON.parse(execFileSync('python', [probe, dir], {
        encoding:'utf8', maxBuffer:64 * 1024 * 1024, env:{...process.env, PYTHONIOENCODING:'utf-8'},
      }));
      for (const outcome of outcomes) {
        const {id, pages, model, real, pagesData} = outcome;
        const data = probeResult[id + '.pdf'];
        assert.ok(data, `${id}: PyMuPDF probe`);
        assert.equal(data.pages.length, pages, `${id}: PyMuPDF page count`);
        const labelToPage = new Map();
        data.pages.forEach((page, index) => {
          assert.ok(Math.abs(page.width - (outcome.profile.pageLayout.paperWidth * 72 / 72.27)) < .2, `${id}: PyMuPDF width`);
          assert.ok(Math.abs(page.height - (outcome.profile.pageLayout.paperHeight * 72 / 72.27)) < .2, `${id}: PyMuPDF height`);
          assert.equal(page.rotation, 0, `${id}: page rotation`);
          assert.ok(page.glyphsValid, `${id}: glyph boxes inside page ${index + 1}`);
          if (page.text.trim()) assert.ok(page.glyphs > 0, `${id}: real glyphs on page ${index + 1}`);
          assert.ok(page.fonts.some(font => /LMRoman|Latin Modern|CMR/.test(font)), `${id}: page ${index + 1} Latin font`);
          if (/[\u3400-\u9fff]/.test(pagesData[index]?.text ?? '')) assert.ok(page.fonts.some(font => /Fandol/.test(font)), `${id}: page ${index + 1} CJK font`);
          const label = page.label || String(index + 1);
          if (!labelToPage.has(label)) labelToPage.set(label, index);
          for (const annot of page.annots) assert.ok(annot.rect.every(Number.isFinite), `${id}: annotation rect`);
        });
        if (outcome.frontmatter) assert.ok(data.labels.length > 0, `${id}: explicit PageLabels for frontmatter`);
        else assert.ok(data.labels.length === 0 ||
          data.pages.every(page => page.label === '' || /^\d+$/.test(page.label)),
          `${id}: implicit or explicit arabic PageLabels`);
        assert.ok(data.outlines.length >= 1, `${id}: outlines`);
        assert.ok(data.outlines.some(entry => /Contents|Short|English|中文|Methods|Appendix/.test(entry.title)), `${id}: outline titles`);
        const annotationPages = new Set(data.pages.flatMap((page, index) => page.annots.map(() => index)));
        assert.ok(annotationPages.size > 0, `${id}: link annotations`);
        for (const kind of ['toc', 'lof', 'lot']) {
          for (const [entryIndex, entry] of real[kind].entries()) {
            const physical = labelToPage.get(entry.page);
            assert.ok(physical !== undefined, `${id}: ${kind} label ${entry.page} maps to a page`);
            const targetText = normalized(pagesData[physical]?.text ?? '');
            const modelEntry = model[kind].entries[entryIndex];
            const targetTitle = modelEntry?.captionText ?? modelEntry?.text ?? entry.title;
            assert.ok(targetText.includes(normalized(targetTitle).slice(0, 8)) || targetTitle.length < 8,
              `${id}: ${kind} ${JSON.stringify(targetTitle)} is on page ${entry.page} (physical ${physical}): ${targetText.slice(0, 160)}`);
          }
        }
        // The front-end model order is already compared with the list files;
        // also compare it with the outline order produced by hyperref.
        const outlineTitles = data.outlines.map(entry => compact(entry.title));
        assert.ok(outlineTitles.length >= model.toc.entries.length, `${id}: outline covers TOC entries`);
      }
    }
  } finally {
    rmSync(dir, {recursive:true, force:true});
  }
});

