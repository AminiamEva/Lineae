import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions, algorithmicEnvironmentDescriptor,
} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';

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
    rows_by_y = {}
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
                text = ''.join(chars)
                item = {
                    'text': text,
                    'font': span.get('font'),
                    'size': round(span.get('size', 0), 3),
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                    'bbox': [round(x, 3) for x in span['bbox']],
                }
                spans.append(item)
                if text.strip():
                    key = round(item['origin'][1] * 10)
                    rows_by_y.setdefault(key, []).append(item)
    rows = []
    for key in sorted(rows_by_y):
        items = sorted(rows_by_y[key], key=lambda item: item['origin'][0])
        rows.append({
            'y': round(key / 10, 1),
            'text': ''.join(item['text'] for item in items),
            'x': items[0]['origin'][0],
            'spans': items,
        })
    pages.append({
        'width': page.rect.width, 'height': page.rect.height,
        'text': page.get_text(), 'spans': spans, 'rows': rows,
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
    hashes.push({aux: sha(join(root, `${name}.aux`))});
  }
  assert.deepEqual(hashes.at(-1), hashes.at(-2), `${name}: aux converges`);
  assert.ok(hashes.at(-1).aux, `${name}: XeLaTeX wrote aux`);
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
function modelRows(result, file) {
  const imported = importedDocument(result.source);
  const outer = imported.nodes.find(node => node.attrs?.environmentSource);
  const algorithmic = outer?.content?.find(node => node.attrs?.algorithmicSource);
  const lines = algorithmic?.attrs?.algorithmicSource?.lines ?? [];
  return {
    imported, outer, algorithmic, lines,
    printedNumbers: lines.filter(line => line.showNumber && line.number != null)
      .map(line => line.number),
    rowNumbers: result.pages.flatMap(page => page.rows)
      .map(row => /^(\d+):/.exec(row.text.trim())?.[1])
      .filter(Boolean)
      .map(Number),
    allText: result.pages.map(page => page.text).join('\n'),
    rowText: result.pages.flatMap(page => page.rows).map(row => row.text).join('\n'),
    compact: result.pages.flatMap(page => page.rows).map(row => row.text).join(' ')
      .replace(/\s+/g, ''),
    spans: result.pages.flatMap(page => page.spans),
    rows: result.pages.flatMap(page => page.rows),
  };
}
function expectFont(result, pattern, label) {
  const found = result.fonts.match(pattern) ||
    result.pages.some(page => page.spans.some(span => pattern.test(span.font ?? '') ||
      pattern.test(span.text ?? '')));
  assert.ok(found, `${label}: ${pattern}`);
}
function findSpan(model, text) {
  return model.spans.find(span => span.text.includes(text)) ?? null;
}

test('real XeLaTeX P633/P048/P120/corpus algorithmicx line trees match numbers, refs, fonts, comments and wrapping', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step8-'));
  try {
    const core = compileFixture(root, 'p633', 'algorithmic-p633.tex');
    const coreModel = modelRows(core, 'algorithmic-p633.tex');
    assert.equal(coreModel.algorithmic.attrs.algorithmicSource.provider.package, 'algorithmicx');
    assert.equal(coreModel.algorithmic.attrs.algorithmicSource.keywords, false);
    assert.deepEqual(coreModel.printedNumbers, [1, 2, 3]);
    assert.deepEqual(coreModel.rowNumbers, [1, 2, 3]);
    assert.deepEqual(coreModel.lines.map(line => line.kind), ['state', 'statex', 'state', 'state']);
    assert.ok(coreModel.compact.includes('空行note'));
    assert.ok(coreModel.compact.includes('这是一个') === false);
    assert.ok(coreModel.compact.includes('mixed') && coreModel.compact.includes('Longstatement'));
    assert.ok(coreModel.rowText.includes('\u25b7') || coreModel.compact.includes('\u25b7'));
    expectFont(core, /FandolSong|Song/i, 'core Chinese');
    expectFont(core, /LMRoman10-Regular|LMRoman/i, 'core Latin');
    const coreLabels = parseLabels(core.aux);
    const coreNumbers = new Map(documentNumbers(coreModel.imported.doc).labels
      .map(label => [label.key, label]));
    assert.equal(coreLabels.get('alg:core')?.number, '1');
    assert.equal(coreLabels.get('core:init')?.number, coreNumbers.get('core:init').number);
    assert.equal(coreNumbers.get('core:init').number, '1');
    assert.ok(coreModel.compact.includes('Refs:1,1.'));

    const p048 = compileFixture(root, 'p048', 'algorithmic-p048.tex');
    const p048Model = modelRows(p048, 'algorithmic-p048.tex');
    assert.equal(p048Model.algorithmic.attrs.algorithmicSource.provider.package, 'algpseudocode');
    assert.deepEqual(p048Model.printedNumbers, [
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
      18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29,
    ]);
    assert.deepEqual(p048Model.rowNumbers, p048Model.printedNumbers);
    assert.ok(p048Model.lines.some(line => line.kind === 'statex' && line.number == null));
    const p048Text = p048Model.compact;
    for (const phrase of [
      '这是一个非常长的中文语句', 'mixedEnglishstatement', 'thatcontinuesacrossphys',
      'icallines', '中文comment', '自定义comment中文', 'Compute(x,k)', 'returny',
      'endwhile', 'endif', 'endfor', 'endloop', 'endprocedure',
    ]) assert.ok(p048Text.includes(phrase), `P048 PDF text ${phrase}`);
    assert.ok(p048Text.includes('\u25b7'), 'P048 comment/LineComment triangle glyph');
    const p048Aux = parseLabels(p048.aux);
    const p048Numbers = new Map(documentNumbers(p048Model.imported.doc).labels
      .map(label => [label.key, label]));
    for (const key of ['alg:p048', 'p048:while', 'p048:wend']) {
      assert.equal(p048Aux.get(key)?.number, p048Numbers.get(key).number, `P048 aux ${key}`);
    }
    assert.deepEqual(['alg:p048', 'p048:while', 'p048:wend']
      .map(key => p048Aux.get(key).number), ['1', '3', '8']);
    assert.ok(p048Text.includes('Refs:1,3,8.'));
    const procedureSpan = findSpan(p048Model, 'procedure');
    const whileSpan = findSpan(p048Model, 'while');
    assert.ok(procedureSpan && whileSpan);
    assert.ok(whileSpan.origin[0] > procedureSpan.origin[0], 'nested while is indented');
    const keywordBold = p048Model.spans.some(span => /procedure|while|if|for|end/i.test(span.text) &&
      /Bold|bx/i.test(span.font ?? ''));
    assert.ok(keywordBold, 'pseudocode keywords use bold font');
    const wrapRow = p048Model.rows.findIndex(row => /^7:/.test(row.text.trim()));
    assert.ok(wrapRow >= 0);
    assert.ok(/^8:/.test(p048Model.rows[wrapRow + 1]?.text.trim() ?? '') === false,
      'line 7 wraps onto at least one unnumbered PDF row');
    assert.ok((p048Model.rows[wrapRow + 1]?.text ?? '').length > 0);
    expectFont(p048, /FandolSong|Song/i, 'P048 Chinese');
    expectFont(p048, /LMRoman10-Bold|Bold/i, 'P048 keyword bold');

    const noend = compileFixture(root, 'p120', 'algorithmic-p120-noend.tex');
    const noendModel = modelRows(noend, 'algorithmic-p120-noend.tex');
    assert.equal(noendModel.algorithmic.attrs.algorithmicSource.noend, true);
    assert.deepEqual(noendModel.printedNumbers, [2, 4, 6, 8]);
    assert.deepEqual(noendModel.rowNumbers, [2, 4, 6, 8]);
    assert.ok(noendModel.lines.filter(line => line.suppressed)
      .map(line => line.kind).join(',') === 'endwhile,endif,endprocedure');
    const noendText = noendModel.compact.toLowerCase();
    assert.ok(noendText.includes('procedure'));
    assert.ok(noendText.includes('while'));
    assert.ok(noendText.includes('if'));
    assert.ok(noendText.includes('else'));
    assert.ok(!compact(noendText).includes('endprocedure'));
    assert.ok(!compact(noendText).includes('endwhile'));
    assert.ok(!compact(noendText).includes('endif'));
    assert.ok(noendModel.compact.includes('Refs:1,2,4.'));
    const noendAux = parseLabels(noend.aux);
    const noendNumbers = new Map(documentNumbers(noendModel.imported.doc).labels
      .map(label => [label.key, label]));
    for (const key of ['alg:noend', 'noend:state', 'noend:wend']) {
      assert.equal(noendAux.get(key)?.number, noendNumbers.get(key).number, `P120 aux ${key}`);
    }
    assert.deepEqual(['alg:noend', 'noend:state', 'noend:wend']
      .map(key => noendAux.get(key).number), ['1', '2', '4']);
    const noendProcedure = findSpan(noendModel, 'procedure');
    const noendWhile = findSpan(noendModel, 'while');
    assert.ok(noendProcedure && noendWhile);
    assert.ok(noendWhile.origin[0] > noendProcedure.origin[0]);

    const corpus = compileFixture(root, 'corpus', 'algorithmic-corpus-texse-29429.tex');
    const corpusModel = modelRows(corpus, 'algorithmic-corpus-texse-29429.tex');
    assert.deepEqual(corpusModel.printedNumbers, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(corpusModel.rowNumbers, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.ok(corpusModel.compact.includes('procedureEuclid(a,b)'));
    assert.ok(corpusModel.compact.includes('while'));
    assert.ok(corpusModel.compact.includes('endwhile'));
    assert.ok(corpusModel.compact.includes('Theg.c.d.ofaandb'));
    assert.ok(corpusModel.compact.includes('\u25b7'));
    assert.ok(corpusModel.compact.includes('returnb'));
    const corpusAux = parseLabels(corpus.aux);
    const corpusNumbers = new Map(documentNumbers(corpusModel.imported.doc).labels
      .map(label => [label.key, label]));
    assert.equal(corpusAux.get('euclid')?.number, '1');
    assert.equal(corpusAux.get('euclidendwhile')?.number,
      corpusNumbers.get('euclidendwhile').number);
    assert.equal(corpusNumbers.get('euclidendwhile').number, '7');
    expectFont(corpus, /FandolSong|Song/i, 'corpus Chinese');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

function compact(value) {
  return String(value).replace(/\s+/g, '');
}

test('real XeLaTeX E177 separates algpseudocode from the original algorithms-bundle algorithmic', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step8-e177-'));
  try {
    const original = compileFixture(root, 'original', 'algorithmic-e177-algorithmic.tex');
    const source = original.source;
    const parsed = parseDocument(source);
    const definitions = loadEnvironmentDefinitions(parsed.start);
    assert.equal(environmentOwner('algorithmic', definitions).package, 'algorithmic');
    const descriptor = algorithmicEnvironmentDescriptor('algorithmic', definitions);
    assert.equal(descriptor.family, 'algorithms-bundle');
    assert.equal(descriptor.structured, false);
    const nodes = parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
    const outer = nodes.find(node => node.attrs?.environmentSource);
    assert.ok(outer);
    const rawChild = outer.content.find(node => node.type === 'raw');
    assert.ok(rawChild);
    assert.ok(rawChild.attrs.source.includes('\\STATE'));
    assert.ok(rawChild.attrs.source.includes('\\WHILE'));
    assert.ok(rawChild.attrs.source.includes('\\COMMENT'));
    assert.equal(serialize(outer), parsed.blocks.find(block => block.includes('\\begin{algorithm}')).trim());
    const labels = parseLabels(original.aux);
    assert.equal(labels.get('alg:original')?.number, '1');
    const allRows = original.pages.flatMap(page => page.rows);
    const rowNumbers = allRows.map(row => /^(\d+):/.exec(row.text.trim())?.[1])
      .filter(Boolean).map(Number);
    assert.deepEqual(rowNumbers, [1, 2, 3, 4, 5]);
    const originalText = compact(allRows.map(row => row.text).join(' '));
    assert.ok(originalText.includes('while'));
    assert.ok(originalText.includes('endwhile'));
    assert.ok(originalText.includes('return'));
    assert.ok(originalText.includes('Englishcomment'));
    assert.ok(originalText.includes('Refs:1.'));

    const pseudoFixture = fixture('algorithmic-p048.tex');
    const pseudoParsed = parseDocument(pseudoFixture);
    const pseudoDefs = loadEnvironmentDefinitions(pseudoParsed.start);
    assert.equal(environmentOwner('algorithmic', pseudoDefs).package, 'algpseudocode');
    assert.equal(algorithmicEnvironmentDescriptor('algorithmic', pseudoDefs).family, 'algorithmicx');
    const pseudoNodes = pseudoParsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: pseudoDefs}));
    const pseudoOuter = pseudoNodes.find(node => node.attrs?.environmentSource);
    const pseudoAlgorithmic = pseudoOuter.content.find(node => node.attrs?.algorithmicSource);
    assert.ok(pseudoAlgorithmic);
    assert.equal(pseudoAlgorithmic.type, 'blockquote');
    assert.equal(pseudoAlgorithmic.attrs.algorithmicSource.provider.package, 'algpseudocode');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
