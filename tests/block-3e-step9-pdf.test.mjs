import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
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
            'width': round(drawing.get('width') or 0, 3),
        })
    pages.append({
        'width': page.rect.width, 'height': page.rect.height,
        'text': page.get_text(), 'spans': spans, 'drawings': drawings,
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
function docFromNodes(nodes, preamble) {
  const content = nodes.map(toDocNode);
  return {
    attrs: {layoutPreamble: preamble}, content,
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
}
function importedDocument(source) {
  const parsed = parseDocument(source);
  assert.ok(parsed, 'fixture parses');
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const doc = docFromNodes(nodes, parsed.start);
  const outers = nodes.filter(node => node.attrs?.environmentSource);
  const algorithms = outers.map(outer => {
    const child = outer.content.find(node => node.attrs?.algorithm2eSource);
    assert.ok(child, 'algorithm2e child');
    return {outer, child, saved: child.attrs.algorithm2eSource};
  });
  return {parsed, definitions, nodes, doc, algorithms};
}
const compact = value => String(value ?? '').replace(/\s+/g, '');
const horizontalRules = page => page.drawings.filter(drawing => {
  const width = drawing.rect[2] - drawing.rect[0];
  const height = drawing.rect[3] - drawing.rect[1];
  return width > 60 && height < 2;
}).sort((a, b) => a.rect[1] - b.rect[1]);
const hookDrawings = page => page.drawings.filter(drawing => {
  const width = drawing.rect[2] - drawing.rect[0];
  const height = drawing.rect[3] - drawing.rect[1];
  return width >= 1 && width < 20 && height < 2;
});
const verticalDrawings = page => page.drawings.filter(drawing => {
  const width = drawing.rect[2] - drawing.rect[0];
  const height = drawing.rect[3] - drawing.rect[1];
  return width <= 1 && height > 0.2;
});
const numberSpans = (page, region) => page.spans.filter(span =>
  /LMRoman7-Bold/.test(span.font ?? '') && /^\d+$/.test(span.text.trim()) &&
  span.origin[1] > region.top && span.origin[1] < region.bottom)
  .sort((a, b) => a.origin[1] - b.origin[1] || a.origin[0] - b.origin[0]);
function regionRows(page, region) {
  const rows = new Map();
  for (const span of page.spans) {
    if (span.origin[1] <= region.top || span.origin[1] >= region.bottom) continue;
    const key = Math.round(span.origin[1] * 10);
    rows.set(key, [...(rows.get(key) ?? []), span]);
  }
  return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([key, spans]) => ({
    y: key / 10,
    text: spans.sort((a, b) => a.origin[0] - b.origin[0]).map(span => span.text).join(''),
    spans: spans.sort((a, b) => a.origin[0] - b.origin[0]),
  }));
}
function expectFont(result, pattern, label) {
  const found = result.fonts.match(pattern) ||
    result.pages.some(page => page.spans.some(span => pattern.test(span.font ?? '') ||
      pattern.test(span.text ?? '')));
  assert.ok(found, `${label}: ${pattern}`);
}

const CASES = [
  {
    id: 'p349', file: 'algorithm2e-p349.tex', compile: 'algorithm2e-p349',
    pages: 1, captions: ['P349'], loa: ['1'],
    printed: [Array.from({length: 15}, (_, index) => index + 1)],
    ends: [5], hooks: 1, vlines: 5,
    labels: {'alg:p349': '1', 'p349:in': '1', 'p349:init': '1', 'p349:while': '7'},
    tokens: ['P349中文算法mixed', '输入', '输出', 'Long中文commentwithEnglishmixedandmath',
      '条件', 'Calc中文', '局部vlined', 'After1,1,7.'],
    semicolon: {1: true, 2: true, 3: true, 15: false},
  },
  {
    id: 'p350', file: 'algorithm2e-p350.tex', compile: 'algorithm2e-p350',
    pages: 1, captions: ['P350'], loa: ['1'],
    printed: [Array.from({length: 19}, (_, index) => index + 1)],
    ends: [6], hooks: 0, vlines: 5,
    labels: {'alg:p350': '1', 'p350:data': '1', 'p350:start': '1', 'p350:while': '10'},
    tokens: ['P350lined中文', '数据D', '结果y', '长注释Longcomment中文mixedLatin',
      '条件', 'Step中文', '局部noline', 'After1and1.'],
    semicolon: {1: true, 3: true, 10: true, 17: false, 19: true},
  },
  {
    id: 'p351', file: 'algorithm2e-p351.tex', compile: 'algorithm2e-p351',
    pages: 1, captions: ['P351'], loa: ['1'],
    printed: [Array.from({length: 17}, (_, index) => index + 1)],
    ends: [6], hooks: 0, vlines: 5,
    labels: {'alg:p351': '1', 'p351:in': '1', 'p351:init': '1', 'p351:while': '7'},
    tokens: ['P351默认lined中文', '输入', '输出', 'Longcomment中文mixedEnglish',
      '条件', 'Update中文', '局部longend', 'returnt;', 'After1,1,7.'],
    semicolon: {1: true, 3: true, 7: true, 15: true, 17: true},
    longEnd: 16,
  },
  {
    id: 'p352', file: 'algorithm2e-p352.tex', compile: 'algorithm2e-p352',
    pages: 2, captions: ['P352', 'P352'], loa: ['1.1', '2.1'],
    printed: [
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      [1, 2, 3],
    ],
    ends: [1, 0], hooks: 0, vlines: [5, 1],
    labels: {
      'alg:p352a': '1.1', 'p352a:in': '1.1', 'p352a:init': '1', 'p352a:while': '7',
      'alg:p352b': '2.1', 'p352b:in': '2.1', 'p352b:step': '1',
    },
    tokens: ['P352noend中文', 'P352second中文', 'First中文', 'SecondEnglish',
      '输入', '局部shortend', 'After1.1,1,2.1.'],
    semicolon: {1: true, 3: true, 10: false},
    loaPages: ['1', '2'],
    pageCrossing: true,
  },
  {
    id: 'p353', file: 'algorithm2e-p353.tex', compile: 'algorithm2e-p353',
    pages: 1, captions: ['P353'], loa: ['1'],
    printed: [[]], ends: [1], hooks: 5, vlines: 6,
    labels: {'alg:p353': '1', 'p353:in': '1', 'p353:loop': '1'},
    tokens: ['P353vlined中文', '输入', '输出', 'Long中文commentmixedEnglish',
      '条件', 'Vline中文', '局部lined', 'After1and1.'],
    vlined: true,
  },
];

test('real XeLaTeX algorithm2e P349-P353 option profiles, rules, numbers, blocks and edits match', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step9-'));
  try {
    for (const scenario of CASES) {
      const result = compileFixture(root, scenario.compile, scenario.file);
      const model = importedDocument(result.source);
      assert.equal(result.pages.length, scenario.pages, `${scenario.id} page count`);
      assert.equal(model.algorithms.length, scenario.pages, `${scenario.id} algorithm count`);
      assert.equal(hooksSum(result.pages), scenario.hooks, `${scenario.id} hooks`);
      assert.equal(verticalSum(result.pages), Array.isArray(scenario.vlines)
        ? scenario.vlines.reduce((sum, value) => sum + value, 0) : scenario.vlines,
        `${scenario.id} vertical block lines`);

      const auxLabels = parseLabels(result.aux);
      const numbers = documentNumbers(model.doc);
      const modelLabels = new Map(numbers.labels.map(label => [label.key, label]));
      for (const [key, expected] of Object.entries(scenario.labels)) {
        assert.equal(auxLabels.get(key)?.number, expected, `${scenario.id} aux label ${key}`);
        assert.equal(modelLabels.get(key)?.number, expected, `${scenario.id} model label ${key}`);
        if (auxLabels.get(key)?.anchor && modelLabels.get(key)?.anchor)
          assert.equal(modelLabels.get(key).anchor, auxLabels.get(key).anchor,
            `${scenario.id} label anchor ${key}`);
      }
      const loa = parseContents(result.loa);
      const modelLoa = buildLoaModel(model.doc);
      assert.equal(loa.length, scenario.loa.length, `${scenario.id} LOA count`);
      assert.deepEqual(loa.map(entry => entry.number), scenario.loa, `${scenario.id} LOA numbers`);
      assert.deepEqual(modelLoa.entries.map(entry => entry.number), scenario.loa,
        `${scenario.id} model LOA numbers`);
      for (let index = 0; index < loa.length; index++) {
        assert.equal(loa[index].level, 'algocf', `${scenario.id} LOA level`);
        assert.equal(compact(stripTex(loa[index].title)),
          compact(modelLoa.entries[index].tocText), `${scenario.id} LOA title ${index}`);
        assert.equal(loa[index].anchor, modelLoa.entries[index].anchor,
          `${scenario.id} LOA anchor ${index}`);
      }
      if (scenario.loaPages) {
        assert.deepEqual(loa.map(entry => entry.page), scenario.loaPages,
          `${scenario.id} LOA page crossing`);
      }

      const allText = result.pages.map(page => page.text).join('\n');
      assert.ok(allText.includes('List of Algorithms'), `${scenario.id} LOA title`);
      const compactText = compact(allText);
      for (const token of scenario.tokens)
        assert.ok(compactText.includes(compact(token)), `${scenario.id} PDF text ${token}`);

      expectFont(result, /FandolSong|Song/i, `${scenario.id} Chinese song`);
      expectFont(result, /FandolKai|Kai/i, `${scenario.id} Chinese kai`);
      expectFont(result, /LMMono10-Regular|LMMono/i, `${scenario.id} comment/function mono`);
      expectFont(result, /LMRoman10-Bold|Bold/i, `${scenario.id} bold keyword`);
      expectFont(result, /CMMI10|CMSY10/i, `${scenario.id} math`);

      model.algorithms.forEach((algorithm, algorithmIndex) => {
        const pageIndex = scenario.pages === 1 ? 0 : algorithmIndex;
        const page = result.pages[pageIndex];
        const caption = scenario.captions[algorithmIndex];
        const rules = horizontalRules(page);
        assert.equal(rules.length, 3, `${scenario.id}[${algorithmIndex}] horizontal rules`);
        const [topRule, captionRule, bottomRule] = rules;
        const captionSpan = page.spans.find(span => span.text.includes(caption) &&
          span.origin[1] > topRule.rect[1] && span.origin[1] < captionRule.rect[1]);
        assert.ok(captionSpan, `${scenario.id}[${algorithmIndex}] caption between top and caption rule`);
        assert.ok(topRule.rect[1] < captionSpan.bbox[1], `${scenario.id} top rule above caption`);
        assert.ok(captionSpan.bbox[3] < captionRule.rect[1], `${scenario.id} caption above caption rule`);
        assert.ok(captionRule.rect[1] < bottomRule.rect[1], `${scenario.id} rule order`);
        assert.ok(Math.abs(topRule.rect[0] - captionRule.rect[0]) < 0.5 &&
          Math.abs(captionRule.rect[0] - bottomRule.rect[0]) < 0.5 &&
          Math.abs(topRule.rect[2] - bottomRule.rect[2]) < 0.5,
        `${scenario.id} ruled rule geometry`);
        const region = {top: captionRule.rect[1], bottom: bottomRule.rect[1]};
        const bodySpans = page.spans.filter(span =>
          span.origin[1] > region.top && span.origin[1] < region.bottom);
        assert.ok(bodySpans.length > 0, `${scenario.id} algorithm body spans`);
        const firstBody = bodySpans.reduce((best, span) =>
          !best || span.origin[1] < best.origin[1] ? span : best, null);
        assert.ok(captionRule.rect[1] < firstBody.origin[1] || captionRule.rect[1] < firstBody.bbox[1],
          `${scenario.id} caption rule above body`);
        assert.ok(bodySpans.every(span => span.bbox[1] < bottomRule.rect[1] + 1),
          `${scenario.id} bottom rule below body`);

        const numbersInPdf = numberSpans(page, region).map(span => Number(span.text.trim()));
        assert.deepEqual(numbersInPdf, scenario.printed[algorithmIndex],
          `${scenario.id}[${algorithmIndex}] numbered lines excluding comments and I/O`);

        const rows = regionRows(page, region);
        const rowByNumber = new Map();
        for (const row of rows) {
          const match = /^(\d+)(.*)$/.exec(row.text.trim());
          if (match && numbersInPdf.includes(Number(match[1]))) rowByNumber.set(Number(match[1]), row);
        }
        const modelEndLines = algorithm.saved.lines.filter(line =>
          line.rendered.prefix && /^end(?:\s|$)/.test(line.rendered.prefix));
        assert.equal(modelEndLines.length, scenario.ends[algorithmIndex],
          `${scenario.id}[${algorithmIndex}] model end lines`);
        const endRows = rows.filter(row => {
          const match = /^(\d+)(.*)$/.exec(row.text.trim());
          const content = match && numbersInPdf.includes(Number(match[1])) ? match[2] : row.text;
          return /^end(?:\s|$)/.test(content.trim());
        });
        assert.equal(endRows.length, modelEndLines.length,
          `${scenario.id}[${algorithmIndex}] end presence and noend/vlined suppression`);
        for (const line of modelEndLines) {
          if (line.showNumber) {
            const row = rowByNumber.get(line.number);
            assert.ok(row, `${scenario.id} row for end line ${line.number}`);
            const content = row.text.trim().replace(/^\d+/, '').trim();
            assert.ok(content.startsWith(line.rendered.prefix),
              `${scenario.id} end text line ${line.number}: ${content}`);
            if (scenario.longEnd === line.number)
              assert.equal(content, 'end if', `${scenario.id} longend line ${line.number}`);
          }
        }
        for (const line of algorithm.saved.lines) {
          if (line.semicolon?.source !== '\\;' || !line.showNumber) continue;
          const row = rowByNumber.get(line.number);
          assert.ok(row, `${scenario.id} row ${line.number} for semicolon`);
          const content = row.text.trim().replace(/^\d+/, '').trim();
          assert.equal(content.endsWith(';'), line.semicolon.printed,
            `${scenario.id} semicolon line ${line.number}: ${content}`);
        }
        if (scenario.vlined) {
          assert.deepEqual(numbersInPdf, [], 'P353 has no invented linesnumbered');
          const endRow = rows.find(row => row.text.trim() === 'end');
          assert.ok(endRow, 'P353 local SetAlgoLined end keyword');
          assert.ok(compact(page.text).includes('p←0;') &&
            compact(page.text).includes('s←r') &&
            !compact(page.text).includes('s←r;'), 'P353 semicolons and local DontPrintSemicolon');
        }
        if (algorithmIndex === 0) {
          const bold = name => page.spans.find(span =>
            span.origin[1] > region.top && span.origin[1] < region.bottom &&
            /Bold|bx/i.test(span.font ?? '') && span.text.trim() === name);
          const spansByKind = {
            if: bold('if'), for: bold('for'), while: bold('while'), function: bold('Function'),
          };
          const depths = {};
          for (const line of algorithm.saved.lines) {
            if (['if', 'for', 'while', 'function'].includes(line.kind) &&
                depths[line.kind] === undefined) depths[line.kind] = line.depth;
          }
          for (const kind of Object.keys(depths))
            assert.ok(spansByKind[kind], `${scenario.id} keyword span ${kind}`);
          const kinds = Object.keys(depths);
          for (let a = 0; a < kinds.length; a++) {
            for (let b = a + 1; b < kinds.length; b++) {
              const left = kinds[a], right = kinds[b];
              const leftX = spansByKind[left].origin[0], rightX = spansByKind[right].origin[0];
              if (depths[left] < depths[right])
                assert.ok(leftX < rightX, `${scenario.id} indent ${left}<${right}`);
              else if (depths[left] > depths[right])
                assert.ok(leftX > rightX, `${scenario.id} indent ${left}>${right}`);
              else assert.ok(Math.abs(leftX - rightX) < 1,
                `${scenario.id} same-depth indent ${left}/${right}: ${leftX} vs ${rightX}`);
            }
          }
        }
        if (algorithmIndex === 1) {
          assert.ok(rows.every(row => !/^end(?:\s|$)/.test(row.text.trim())),
            'P352 second algorithm keeps noend');
        }
      });
      if (scenario.pageCrossing) {
        const labels = parseLabels(result.aux);
        assert.equal(labels.get('alg:p352a')?.page, '1');
        assert.equal(labels.get('alg:p352b')?.page, '2');
        assert.equal(labels.get('p352b:step')?.page, '2');
        assert.ok(result.pages[0].text.includes('P352 noend'));
        assert.ok(result.pages[1].text.includes('P352 second'));
      }
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

function hooksSum(pages) {
  return pages.reduce((sum, page) => sum + hookDrawings(page).length, 0);
}
function verticalSum(pages) {
  return pages.reduce((sum, page) => sum + verticalDrawings(page).length, 0);
}
