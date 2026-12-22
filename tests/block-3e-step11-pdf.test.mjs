import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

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
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024, env,
});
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
                text = ''
                for ch in span.get('chars', []):
                    value = ch.get('c')
                    if isinstance(value, str):
                        text += value
                    elif isinstance(value, int):
                        text += chr(value)
                spans.append({
                    'text': text,
                    'font': span.get('font'),
                    'size': round(span.get('size', 0), 3),
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                    'bbox': [round(x, 3) for x in span['bbox']],
                })
    drawings = []
    for item in page.get_drawings():
        rect = item.get('rect')
        drawings.append({
            'type': item.get('type'),
            'width': round(item.get('width') or 0, 3),
            'rect': [round(rect.x0, 3), round(rect.y0, 3), round(rect.x1, 3), round(rect.y1, 3)],
            'color': list(item['color']) if item.get('color') else None,
            'fill': list(item['fill']) if item.get('fill') else None,
        })
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'text': page.get_text(), 'spans': spans, 'drawings': drawings})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;
const fixtureDir = new URL('./fixtures/xelatex-3e/step11/', import.meta.url);
const fixtureFile = name => readFileSync(new URL(name, fixtureDir), 'utf8');
const stringsStyle = fixtureFile('linalgjh-strings.sty');

function compile(root, name, source, {copyFiles = []} = {}) {
  for (const file of copyFiles) {
    if (file === 'linalgjh-strings.sty') writeFileSync(join(root, file), stringsStyle);
    else copyFileSync(new URL(file, fixtureDir), join(root, file));
  }
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error\n${log.slice(-3000)}`);
  writeFileSync(join(root, 'probe.py'), probeSource);
  const pdf = JSON.parse(run('python', ['probe.py', root, name], root));
  const fonts = run('pdffonts', [join(root, `${name}.pdf`)], root);
  const pages = pdf.pages.map((page, index) => ({
    ...page,
    spans: page.spans.map(span => ({...span, page: index})),
  }));
  return {source, log, fonts, pages, spans: pages.flatMap(page => page.spans),
    drawings: pages.flatMap(page => page.drawings)};
}
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
const spanWith = (spans, needle, font = null) =>
  spans.find(span => span.text.includes(needle) && (!font || span.font?.includes(font)));
const pdfPt = texPt => texPt * 72 / 72.27;
const markerY = (spans, name) => spanWith(spans, name).origin[1];
const lineAt = (spans, y, tolerance = 0.35) =>
  spans.filter(span => Math.abs(span.origin[1] - y) <= tolerance && span.text.trim());
const lineBounds = spans => ({
  left: Math.min(...spans.map(span => span.bbox[0])),
  right: Math.max(...spans.map(span => span.bbox[2])),
  y: spans[0].origin[1],
});
const loadDocument = source => {
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start, {
    readFile: name => name === 'linalgjh-strings.sty' ? stringsStyle : null,
  });
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  return {parsed, definitions, nodes};
};

test('real XeLaTeX PDF: E256 strings match array[t] columns, rows, scripts and mixed strings', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step11-strings-'));
  try {
    const source = fixtureFile('step11-strings.tex');
    const result = compile(root, 'strings', source, {copyFiles: ['linalgjh-strings.sty']});
    const controlDir = join(root, 'control');
    mkdirSync(controlDir);
    const controlSource = source.replace('\\begin{strings}{ccccc}', '\\arraycolsep=.222em\\begin{array}[t]{ccccc}')
      .replace('\\end{strings}', '\\end{array}');
    const control = compile(controlDir, 'control', controlSource, {copyFiles: ['linalgjh-strings.sty']});
    assert.equal(result.pages.length, 1);
    assert.equal(result.spans.length, control.spans.length);
    for (let index = 0; index < result.spans.length; index++) {
      const actual = result.spans[index], expected = control.spans[index];
      assert.equal(actual.text, expected.text, `span ${index} text`);
      assert.equal(actual.font, expected.font, `span ${index} font`);
      near(actual.size, expected.size, 0.02, `span ${index} size`);
      near(actual.origin[0], expected.origin[0], 0.02, `span ${index} x`);
      near(actual.origin[1], expected.origin[1], 0.02, `span ${index} baseline`);
    }
    assert.ok(result.fonts.includes('FandolSong-Regular'));
    assert.ok(result.fonts.includes('LMRoman10-Regular'));
    assert.ok(result.fonts.includes('CMR7'));
    assert.ok(spanWith(result.spans, '中文', 'FandolSong'));
    assert.ok(spanWith(result.spans, 'English', 'LMRoman10-Regular'));
    assert.ok(spanWith(result.spans, '1', 'CMR7') && spanWith(result.spans, '2', 'CMR7'));
    const firstRow = lineAt(result.spans, markerY(result.spans, '中文'));
    const secondRow = lineAt(result.spans, spanWith(result.spans, 'a', 'CMMI10').origin[1]);
    near(secondRow[0].origin[1] - firstRow[0].origin[1], pdfPt(12), 0.15,
      'strings matrix row baseline');
    const columns = [spanWith(result.spans, '中文', 'FandolSong'),
      spanWith(result.spans, 'English', 'LMRoman10-Regular'), spanWith(result.spans, '混排', 'FandolSong')];
    assert.ok(columns.every(Boolean));
    assert.ok(columns[0].origin[0] < columns[1].origin[0] && columns[1].origin[0] < columns[2].origin[0],
      'strings array columns stay ordered');

    const {nodes} = loadDocument(source);
    const math = nodes.find(node => node.type === 'mathBlock');
    assert.ok(math);
    assert.match(math.attrs.latex, /\\begin\{array\}\[t\]\{ccccc\}/);
    assert.equal(math.attrs.mathWrappers[0].arraycolsep, '.222em');
    assert.equal(nodes.some(node => node.type === 'codeBlock'), false);
    assert.equal(serialize(math).trimEnd(),
      source.match(/\\begin\{equation\*\}[\s\S]*?\\end\{equation\*\}/)[0].trimEnd());
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('real XeLaTeX PDF: E265 source/result minipages are side by side at 0.61/0.37 linewidth', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step11-source-'));
  try {
    const source = fixtureFile('step11-source-result.tex');
    const result = compile(root, 'source-result', source);
    assert.equal(result.pages.length, 1);
    assert.ok(result.fonts.includes('LMMono10-Regular'));
    assert.ok(result.fonts.includes('LMRoman10-Regular'));
    assert.ok(result.fonts.includes('FandolSong-Regular'));
    assert.ok(result.fonts.includes('CMMI10'));

    const sourceStart = spanWith(result.spans, '(+', 'LMMono10-Regular');
    const sourceLine = spanWith(result.spans, 'Source', 'LMRoman10-Regular');
    const resultCode = spanWith(result.spans, 'value', 'LMMono10-Regular');
    const resultLine = spanWith(result.spans, 'Result', 'LMRoman10-Regular');
    assert.ok(sourceStart && sourceLine && resultCode && resultLine);
    near(sourceStart.origin[0], sourceLine.origin[0], 0.2, 'source minipage left edge');
    near(resultCode.origin[0], resultLine.origin[0], 0.2, 'result minipage left edge');
    const textWidth = pdfPt(345);
    near(resultCode.origin[0] - sourceStart.origin[0], textWidth * (0.61 + 0.02), 0.6,
      'result minipage starts after 0.61 linewidth plus gap');
    assert.ok(Math.abs(sourceStart.origin[1] - resultCode.origin[1]) < pdfPt(12),
      'source and result minipages share the same side-by-side row');

    const sourceWrap = lineAt(result.spans, markerY(result.spans, 'enough'));
    const sourceBounds = lineBounds(sourceWrap);
    assert.ok(sourceBounds.right < resultCode.origin[0] - 2,
      `source wraps inside 0.61 linewidth before result (${sourceBounds.right} vs ${resultCode.origin[0]})`);
    const resultWrap = lineAt(result.spans, markerY(result.spans, 'line that also wraps'));
    const resultBounds = lineBounds(resultWrap);
    assert.ok(resultBounds.right < sourceStart.origin[0] + textWidth + 1,
      'result wraps inside the right text edge');
    near(sourceWrap[0].origin[1] - sourceLine.origin[1], pdfPt(12), 0.2, 'source internal baseline');
    near(lineAt(result.spans, markerY(result.spans, 'result')).at(-1).origin[1] - resultLine.origin[1],
      pdfPt(24), 0.25, 'result internal wraps across two baselines');
    assert.equal(result.spans.some(span => span.text.includes('中文') && span.font?.includes('FandolSong')), true);

    const {nodes} = loadDocument(source);
    const sourceNode = nodes.find(node => node.attrs?.latexEnvironment === 'source');
    const resultNode = nodes.find(node => node.attrs?.latexEnvironment === 'result');
    assert.equal(sourceNode?.type, 'blockquote');
    assert.equal(resultNode?.type, 'blockquote');
    assert.deepEqual(sourceNode.attrs.environmentParameters, ['t', '0.61\\linewidth']);
    assert.deepEqual(resultNode.attrs.environmentParameters, ['t', '0.37\\linewidth']);
    assert.equal(nodes.some(node => node.type === 'codeBlock'), false);
    assert.equal(serialize(sourceNode), sourceNode.attrs.environmentSource.source);
    assert.equal(serialize(resultNode), resultNode.attrs.environmentSource.source);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('real XeLaTeX PDF: E530 noverb has ragged right paragraphs and local zero parskip', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step11-noverb-'));
  try {
    const source = fixtureFile('step11-noverb.tex');
    const result = compile(root, 'noverb', source);
    assert.equal(result.pages.length, 1);
    assert.ok(result.fonts.includes('FandolSong-Regular'));
    assert.ok(result.fonts.includes('LMRoman10-Regular'));
    assert.ok(spanWith(result.spans, '这是一段中文与', 'FandolSong'));
    assert.ok(spanWith(result.spans, 'English'));

    const outer1 = markerY(result.spans, 'MARKOUTER1');
    const outer2 = markerY(result.spans, 'MARKOUTER2');
    const before = markerY(result.spans, 'MARKNOVERB');
    const after = markerY(result.spans, 'MARKAFTER');
    const outerLast = Math.max(...result.spans.filter(span =>
      span.origin[1] > outer1 + 1 && span.origin[1] < outer2 - 1).map(span => span.origin[1]));
    near(outer2 - outerLast, pdfPt(12 + 8), 0.25, 'outer paragraph parskip is still 8pt');
    assert.ok(before - outer2 >= pdfPt(12 + 8), 'noverb keeps the outer parskip before its body');
    assert.ok(before - outer2 <= pdfPt(12 + 8 + 12), 'noverb before gap stays bounded by one line plus skips');

    const firstY = before;
    const firstWrappedY = markerY(result.spans, 'long');
    const lastFirstLineY = markerY(result.spans, 'environment.');
    const secondStartY = markerY(result.spans, '第二段中文');
    const secondEndY = markerY(result.spans, 'spacing.');
    near(firstWrappedY - firstY, pdfPt(12), 0.2, 'noverb first line baseline');
    near(lastFirstLineY - firstWrappedY, pdfPt(12), 0.2, 'noverb second baseline');
    near(secondStartY - lastFirstLineY, pdfPt(12), 0.25, 'noverb local parskip is zero between paragraphs');
    near(secondEndY - secondStartY, pdfPt(12), 0.25, 'noverb second paragraph line');
    assert.ok(after - secondEndY >= pdfPt(12 + 8), 'noverb after spacing returns to outer layout');
    assert.ok(after - secondEndY <= pdfPt(12 + 8 + 12), 'noverb after gap stays bounded');

    const left = spanWith(result.spans, 'MARKNOVERB').origin[0];
    const right = left + pdfPt(345);
    const longLine = lineBounds(lineAt(result.spans, firstWrappedY));
    near(longLine.left, left, 0.25, 'ragged wrapped line stays flush left');
    assert.ok(longLine.right < right - 5,
      `ragged line is not justified to the right margin (${longLine.right} vs ${right})`);

    const {nodes, definitions} = loadDocument(source);
    const container = nodes.find(node => node.attrs?.latexEnvironment === 'noverb');
    assert.equal(container?.type, 'blockquote');
    assert.ok(container.content.filter(node => node.type === 'paragraph').length >= 2);
    assert.equal(serialize(container), container.attrs.environmentSource.source);
    assert.equal(loadEnvironmentDefinitions(source).definitions.get('noverb').definitionType, 'paragraph');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('real XeLaTeX PDF: E793 SourceCodeFrame draws addmargin/minipage rules; display example stays literal', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step11-frame-'));
  try {
    const source = fixtureFile('step11-sourcecodeframe.tex');
    const result = compile(root, 'sourcecodeframe', source);
    assert.equal(result.pages.length, 1);
    assert.ok(result.fonts.includes('FandolSong-Regular'));
    assert.ok(result.fonts.includes('LMRoman10-Regular'));
    assert.ok(result.fonts.includes('CMMI10'));
    const rules = result.drawings.filter(item => item.width > 1.5 && Math.abs(item.rect[1] - item.rect[3]) < 0.05);
    assert.equal(rules.length, 2, JSON.stringify(result.drawings));
    for (const rule of rules) {
      assert.ok(rule.rect[2] - rule.rect[0] > 300, 'rule spans the KOMA text width');
    }
    const topRule = rules[0], bottomRule = rules[1];
    const before = spanWith(result.spans, 'MARKBEFORE');
    const frame = spanWith(result.spans, 'MARKFRAME');
    const after = spanWith(result.spans, 'MARKAFTER');
    assert.ok(before && frame && after);
    assert.ok(frame.origin[1] > topRule.rect[1] && frame.origin[1] < bottomRule.rect[1],
      'frame text lies between the two rules');
    near(topRule.rect[0] - before.origin[0], frame.size, 0.6,
      'addmargin* shifts the minipage by the 1em addmargin');
    assert.ok(frame.origin[0] >= topRule.rect[0] - 0.5, 'frame content is inside the rule width');
    assert.ok(spanWith(result.spans, '中文', 'FandolSong'));
    assert.ok(spanWith(result.spans, 'a', 'CMMI10'));

    const {nodes, definitions} = loadDocument(source);
    const container = nodes.find(node => node.attrs?.latexEnvironment === 'SourceCodeFrame');
    assert.equal(container?.type, 'blockquote');
    assert.equal(container.attrs.boxKind, 'definition');
    assert.equal(container.attrs.boxWrapper, 'addmargin*');
    assert.equal(nodes.some(node => node.type === 'codeBlock'), false);
    assert.equal(serialize(container), container.attrs.environmentSource.source);

    const exampleSource = fixtureFile('step11-sourcecodeframe-example.tex');
    const exampleDir = join(root, 'example');
    mkdirSync(exampleDir);
    const example = compile(exampleDir, 'example', exampleSource);
    assert.match(example.pages[0].text, /\\newenvironment\{SourceCodeFrame\}/);
    assert.match(example.pages[0].text, /\\begin\{addmargin\*\}\[1em\]\{-1em\}/);
    const exampleDoc = loadDocument(exampleSource);
    assert.equal(exampleDoc.definitions.definitions.has('SourceCodeFrame'), false);
    const literal = exampleDoc.nodes.find(node => node.type === 'codeBlock' || node.type === 'raw');
    assert.ok(literal);
    assert.equal(exampleDoc.nodes.some(node => node.attrs?.latexEnvironment === 'SourceCodeFrame'), false);
    assert.equal(serialize(literal).trimEnd(), (literal.attrs.listingSource ?? literal.attrs.source).trimEnd());
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
