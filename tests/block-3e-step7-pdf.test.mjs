import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLoaModel} from '../apps/web/latex/toc-model.mjs';

const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skip = !have('xelatex') ? 'xelatex not available'
  : !have('pdffonts') ? 'pdffonts not available'
  : !havePyMuPDF() ? 'PyMuPDF not available' : false;
const env = {...process.env, PYTHONIOENCODING: 'utf-8'};
const fixture = name => readFileSync(
  new URL('./fixtures/xelatex-3e/' + name, import.meta.url), 'utf8');
const sha = path => existsSync(path)
  ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;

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
                    chars.append(chr(code))
                spans.append({
                    'text': ''.join(chars),
                    'font': span.get('font'),
                    'size': round(span.get('size', 0), 3),
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                    'bbox': [round(x, 3) for x in span['bbox']],
                })
    drawings = []
    for drawing in page.get_drawings():
        rect = drawing['rect']
        drawings.append({
            'rect': [round(rect.x0, 3), round(rect.y0, 3), round(rect.x1, 3), round(rect.y1, 3)],
            'fill': drawing.get('fill') is not None,
            'color': drawing.get('color') is not None,
            'width': round(drawing.get('width') or 0, 3),
        })
    links = []
    for link in page.get_links():
        links.append({
            'kind': link.get('kind'),
            'page': link.get('page'),
            'uri': link.get('uri'),
            'from': [round(link['from'].x0, 3), round(link['from'].y0, 3),
                     round(link['from'].x1, 3), round(link['from'].y1, 3)],
        })
    pages.append({
        'width': page.rect.width, 'height': page.rect.height,
        'text': page.get_text(), 'spans': spans, 'drawings': drawings, 'links': links,
    })
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=True))
`;

function compileFixture(root, name, fixtureName, {passes = 3} = {}) {
  const source = fixture(fixtureName);
  writeFileSync(join(root, `${name}.tex`), source);
  const hashes = [];
  for (let pass = 0; pass < passes; pass++) {
    execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000,
      maxBuffer: 32 * 1024 * 1024, env,
    });
    hashes.push(Object.fromEntries(['aux', 'loa'].map(ext =>
      [ext, sha(join(root, `${name}.${ext}`))])));
  }
  assert.deepEqual(hashes.at(-1), hashes.at(-2), `${name}: aux/loa converge`);
  assert.ok(hashes.at(-1).aux && hashes.at(-1).loa, `${name}: XeLaTeX wrote aux and loa`);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name}: XeLaTeX errors\n${log.slice(-3000)}`);
  writeFileSync(join(root, 'probe.py'), probeSource);
  const pdf = JSON.parse(execFileSync('python', ['probe.py', root, name], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
    maxBuffer: 32 * 1024 * 1024, env,
  }));
  const fonts = execFileSync('pdffonts', [join(root, `${name}.pdf`)], {
    cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, env,
  });
  return {
    source, log, fonts, pages: pdf.pages,
    loa: readFileSync(join(root, `${name}.loa`), 'utf8'),
    aux: readFileSync(join(root, `${name}.aux`), 'utf8'),
    hashes,
  };
}

function balanced(text, start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}' && --depth === 0)
      return {value: text.slice(start + 1, index), end: index + 1};
  }
  return null;
}
function stripTex(value) {
  return String(value ?? '')
    .replace(/\\numberline\s*\{[^{}]*\}/g, '')
    .replace(/\\ignorespaces\b/g, '')
    .replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function numberFromTitle(title) {
  const numberline = /^\\numberline\s*\{([^{}]*)\}([\s\S]*)$/.exec(title.trim());
  if (numberline) return {number: numberline[1].trim(), rest: numberline[2]};
  return {number: '', rest: title};
}
function parseContents(text) {
  const entries = [];
  let index = 0;
  while ((index = text.indexOf('\\contentsline', index)) >= 0) {
    let cursor = index + '\\contentsline'.length;
    const skipSpace = () => { while (cursor < text.length && /\s/.test(text[cursor])) cursor++; };
    skipSpace();
    const level = balanced(text, cursor);
    if (!level) { index = cursor; continue; }
    cursor = level.end; skipSpace();
    const title = balanced(text, cursor);
    if (!title) { index = cursor; continue; }
    cursor = title.end; skipSpace();
    const page = balanced(text, cursor);
    if (!page) { index = cursor; continue; }
    cursor = page.end; skipSpace();
    const anchor = text[cursor] === '{' ? balanced(text, cursor) : null;
    if (anchor) cursor = anchor.end;
    const split = numberFromTitle(title.value);
    entries.push({
      level: level.value.trim(), number: split.number,
      title: stripTex(split.rest), page: page.value.trim(),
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
    if (parts.length >= 2) labels.set(match[1], {
      number: parts[0], page: parts[1], title: parts[2] ?? '', anchor: parts[3] ?? '',
    });
  }
  return labels;
}

function nodeSize(node) {
  if (node.type === 'text') return node.text?.length ?? 1;
  return 2 + (node.content ?? []).reduce((total, child) => total + nodeSize(child), 0);
}
function toDocNode(node) {
  const copy = {...node, attrs: {...(node.attrs ?? {})}, type: {name: node.type}};
  copy.nodeSize = nodeSize(node);
  if (node.content) copy.content = node.content.map(toDocNode);
  copy.forEach = callback => {
    let offset = 0;
    for (const child of copy.content ?? []) { callback(child, offset); offset += child.nodeSize; }
  };
  return copy;
}
function importedDocument(source) {
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const content = nodes.map(toDocNode);
  const doc = {
    attrs: {layoutPreamble: parsed.start}, content,
    descendants(callback) {
      const walk = (children, start, parent) => {
        let position = start;
        for (const child of children) {
          callback(child, position, parent);
          walk(child.content ?? [], position + 1, child);
          position += child.nodeSize;
        }
      };
      walk(content, 0, null);
    },
  };
  return {parsed, definitions, nodes, doc};
}
const compact = value => String(value ?? '').replace(/\s+/g, '');
const horizontalRules = page => page.drawings.filter(drawing =>
  drawing.rect[2] - drawing.rect[0] > 60 && drawing.rect[3] - drawing.rect[1] < 2);

test('real XeLaTeX algorithm float, captions, rules, LOA, labels and links match the model', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step7-'));
  try {
    const result = compileFixture(root, 'algorithm', 'algorithm-step7.tex');
    const loa = parseContents(result.loa);
    const labels = parseLabels(result.aux);
    const {doc} = importedDocument(result.source);
    const model = buildLoaModel(doc);
    const numbers = documentNumbers(doc);
    assert.equal(loa.length, model.entries.length);
    assert.equal(loa.length, 4);
    const normalized = [];
    for (let index = 0; index < model.entries.length; index++) {
      const expected = model.entries[index], actual = loa[index];
      assert.equal(actual.level, 'algorithm');
      assert.equal(actual.number, expected.number, `LOA[${index}] number`);
      assert.equal(compact(stripTex(actual.title)), compact(expected.tocText),
        `LOA[${index}] title ${actual.title} vs ${expected.tocText}`);
      assert.equal(actual.anchor, expected.anchor, `LOA[${index}] anchor`);
    }
    const modelLabels = new Map(numbers.labels.map(label => [label.key, label]));
    for (const [key, auxLabel] of labels) {
      const modelLabel = modelLabels.get(key);
      assert.ok(modelLabel, `model label ${key}`);
      assert.equal(modelLabel.number, auxLabel.number, `label ${key} number`);
      if (auxLabel.anchor && modelLabel.anchor) {
        assert.equal(modelLabel.anchor, auxLabel.anchor, `label ${key} anchor`);
      }
      const matching = loa.find(entry => entry.anchor === auxLabel.anchor);
      if (matching) assert.equal(matching.page, auxLabel.page, `label ${key} page matches list entry`);
    }

    for (const font of ['LMRoman10-Regular', 'LMRoman10-Bold', 'FandolSong-Regular']) {
      assert.ok(result.fonts.includes(font) || result.pages.some(page =>
        page.spans.some(span => span.font?.includes(font))), `PDF font ${font}`);
    }
    const allText = result.pages.map(page => page.text).join('\n');
    assert.ok(allText.includes('List of Algorithms'));
    assert.ok(allText.includes('\u7b97\u6cd5\u76ee\u5f55') === false);
    assert.ok(allText.includes('\u4e2d\u6587\u9898\u6ce8'));
    assert.ok(allText.includes('Mixed'));
    assert.ok(allText.includes('Third algorithm'));
    assert.ok(allText.includes('Float page algorithm'));

    const captionLabel = result.pages.flatMap(page => page.spans)
      .find(span => span.text.trim() === 'Algorithm' && /Bold|bx/i.test(span.font ?? ''));
    assert.ok(captionLabel, 'caption label Algorithm rendered in bold');
    assert.match(captionLabel.font, /Bold|bx/i, `caption label uses bold font: ${captionLabel.font}`);
    const captionRows = result.pages.flatMap(page => {
      const rows = new Map();
      for (const span of page.spans) {
        const key = Math.round(span.origin[1] * 10);
        rows.set(key, [...(rows.get(key) ?? []), span]);
      }
      return [...rows.values()].map(spans =>
        spans.sort((a, b) => a.bbox[0] - b.bbox[0]).map(span => span.text).join(''));
    });
    assert.ok(captionRows.some(line => line.includes('Algorithm 1') && line.includes('\u4e2d\u6587\u9898\u6ce8')));
    const chineseCaption = result.pages.flatMap(page => page.spans)
      .find(span => span.text.includes('\u4e2d\u6587\u9898\u6ce8'));
    assert.ok(chineseCaption, 'Chinese caption span rendered');
    assert.match(chineseCaption.font, /Fandol|Song|Kai|Hei/i);

    const rulePages = result.pages.map(page => horizontalRules(page).length);
    assert.ok(rulePages.some(count => count >= 2), `ruled algorithm horizontal rules: ${rulePages}`);
    assert.ok(rulePages.reduce((sum, count) => sum + count, 0) >= 6,
      `ruled rules across algorithms: ${rulePages}`);

    const captionChecks = [
      ['\u4e2d\u6587\u9898\u6ce8', 1],
      ['English caption with Mixed', 2],
      ['Third algorithm', 3],
      ['Float page algorithm', 4],
    ];
    for (const [phrase, number] of captionChecks) {
      const entry = loa.find(item => item.number === String(number));
      const pageIndexes = result.pages.flatMap((page, index) => page.text.includes(phrase) ? [index] : []);
      assert.ok(pageIndexes.length > 0, `caption page for ${phrase}`);
      assert.ok(pageIndexes.includes(Number(entry.page) - 1),
        `${phrase} sits on listed page ${entry.page}; found pages ${pageIndexes.map(i => i + 1)}`);
    }

    const links = result.pages.flatMap(page => page.links);
    const internalLinks = links.filter(link => Number.isInteger(link.page));
    assert.ok(internalLinks.length >= 4, `LOA/caption link annotations: ${internalLinks.length}`);
    const targets = new Set(internalLinks.map(link => link.page));
    for (const entry of loa) {
      const target = Number(entry.page) - 1;
      assert.ok(targets.has(target), `link target page ${target} for algorithm ${entry.number}`);
    }
    assert.ok(result.pages.some(page => page.links.length >= 4), 'List of Algorithms entries are links');
    void normalized;
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('real XeLaTeX twocolumn and section-numbered algorithm floats keep LOA convergence', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step7-variants-'));
  try {
    const two = compileFixture(root, 'twocol', 'algorithm-step7-twocol.tex');
    const twoLoa = parseContents(two.loa);
    const twoModel = buildLoaModel(importedDocument(two.source).doc);
    assert.deepEqual(twoLoa.map(entry => entry.number), ['1', '2']);
    assert.deepEqual(twoModel.entries.map(entry => entry.number), ['1', '2']);
    for (let index = 0; index < twoLoa.length; index++) {
      assert.equal(twoLoa[index].number, twoModel.entries[index].number);
      assert.equal(compact(stripTex(twoLoa[index].title)), compact(twoModel.entries[index].tocText));
      assert.equal(twoLoa[index].anchor, twoModel.entries[index].anchor);
    }
    assert.ok(two.pages.some(page => page.text.includes('Single column algorithm')));
    assert.ok(two.pages.some(page => page.text.includes('Double column algorithm')));

    const section = compileFixture(root, 'section', 'algorithm-step7-section.tex');
    const sectionLoa = parseContents(section.loa);
    const sectionModel = buildLoaModel(importedDocument(section.source).doc);
    assert.deepEqual(sectionLoa.map(entry => entry.number), ['1.1', '1.2', '2.1']);
    assert.deepEqual(sectionModel.entries.map(entry => entry.number), ['1.1', '1.2', '2.1']);
    for (let index = 0; index < sectionLoa.length; index++) {
      assert.equal(sectionLoa[index].anchor, sectionModel.entries[index].anchor);
      assert.equal(compact(stripTex(sectionLoa[index].title)), compact(sectionModel.entries[index].tocText));
    }
    const sectionLabels = parseLabels(section.aux);
    for (const [key, number] of [['alg:a1', '1.1'], ['alg:a2', '1.2'], ['alg:b1', '2.1']]) {
      assert.equal(sectionLabels.get(key)?.number, number, `section label ${key}`);
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
