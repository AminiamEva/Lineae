import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {layoutFancyvrbLineBoxes} from '../apps/web/latex/fancyvrb.mjs';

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
                chars = []
                for ch in span.get('chars', []):
                    value = ch.get('c')
                    code = ord(value) if isinstance(value, str) else (value if isinstance(value, int) else ord(str(value)))
                    chars.append({
                        'c': code,
                        'origin': [round(ch['origin'][0], 3), round(ch['origin'][1], 3)],
                        'bbox': [round(x, 3) for x in ch['bbox']],
                    })
                text = ''.join(chr(ch['c']) for ch in chars)
                spans.append({
                    'text': text,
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
    pages.append({'width': page.rect.width, 'height': page.rect.height, 'spans': spans, 'drawings': drawings})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;
function compile(root, name, fixture) {
  const source = readFileSync(new URL('./fixtures/xelatex-3e/' + fixture, import.meta.url), 'utf8');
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
  const spans = pages.flatMap(page => page.spans);
  return {source, log, fonts, pages, spans};
}
function fixtureProfiles(fixture) {
  const source = readFileSync(new URL('./fixtures/xelatex-3e/' + fixture, import.meta.url), 'utf8');
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  return {source, definitions, nodes, profiles: nodes.filter(node => node.type === 'codeBlock')
    .map(node => node.attrs.listingProfile)};
}
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
const spanWith = (spans, needle, font = null) =>
  spans.find(span => span.text.includes(needle) && (!font || span.font?.includes(font)));
const markerRegion = (spans, start, end) => {
  const startSpan = spans.find(span => span.text === start);
  assert.ok(startSpan, `marker ${start}`);
  if (!end) return spans.filter(span => span.page === startSpan.page && span.origin[1] > startSpan.origin[1] + 0.5);
  const endSpan = spans.find(span => span.text === end);
  assert.ok(endSpan, `marker ${end}`);
  return spans.filter(span => span.page === startSpan.page &&
    span.origin[1] > startSpan.origin[1] + 0.5 && span.origin[1] < endSpan.origin[1] - 0.5);
};
const charAdvance = span => {
  assert.ok(span?.chars?.length >= 2, `advance span ${span?.text}`);
  return span.chars[1].origin[0] - span.chars[0].origin[0];
};
const pageDrawings = (result, pageIndex, yMin, yMax) =>
  result.pages[pageIndex].drawings.filter(drawing =>
    drawing.rect[1] >= yMin && drawing.rect[3] <= yMax);
const horizontalRules = (drawings, minWidth = 200) => drawings.filter(drawing =>
  drawing.rect[2] - drawing.rect[0] >= minWidth &&
  Math.abs(drawing.rect[3] - drawing.rect[1]) <= 0.5);
const verticalRules = (drawings) => drawings.filter(drawing =>
  drawing.rect[3] - drawing.rect[1] > 2 && drawing.rect[2] - drawing.rect[0] <= 1.5);
const boxOf = (profile, lineWidthPx = 456.57) => layoutFancyvrbLineBoxes(profile, {lineWidthPx});
test('real XeLaTeX PDF matches fancyvrb Verbatim/Verbatim* tabs, spaces, gobble, numbers and frames', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step5-verbatim-'));
  try {
    const result = compile(root, 'verbatim', 'fancyvrb-step5-verbatim.tex');
    const {profiles} = fixtureProfiles('fancyvrb-step5-verbatim.tex');
    assert.equal(profiles.length, 8);
    assert.equal(profiles[0].environment, 'Verbatim');
    assert.equal(profiles[0].layout.gobble, 2);
    assert.equal(profiles[1].layout.showspaces, true);
    for (const font of ['LMMono10-Regular', 'LMRoman10-Regular', 'LMRoman5-Regular',
      'CMTT10', 'CMSY5', 'CMSY7', 'FandolFang-Regular']) {
      assert.ok(result.fonts.includes(font) || result.spans.some(span => span.font?.includes(font)),
        `verbatim PDF font ${font}`);
    }
    assert.equal(result.pages.length, 1);

    const markV = markerRegion(result.spans, 'MARKV', 'MARKVSTAR');
    const a = markV.find(span => span.text === 'a');
    const b = markV.find(span => span.text === 'b');
    const c = markV.find(span => span.text === 'c');
    const number1 = markV.find(span => span.text === '1');
    const number2 = markV.find(span => span.text === '2');
    const second = spanWith(markV, 'second', 'LMMono10-Regular');
    assert.ok(a && b && c && number1 && number2 && second);
    const advance = charAdvance(spanWith(markV, 'second', 'LMMono10-Regular'));
    near(b.origin[0] - a.origin[0], 5 * advance, 0.6, 'obeytabs=false tabsize=4 adds a fixed 4-cell tab');
    near(c.origin[0] - b.origin[0], 5 * advance, 0.6, 'second fixed tab keeps fixed width');
    near(second.origin[0], a.origin[0], 0.3, 'gobble=2 removes the two leading spaces');
    near(number1.origin[1], a.origin[1], 0.3, 'left number shares the first line baseline');
    near(number2.origin[1], second.origin[1], 0.3, 'left number shares the second line baseline');
    near(second.origin[0] - number1.bbox[2], 4 * 72 / 72.27, 0.5, 'numbersep=4pt gap to left number');
    assert.ok(markV.filter(span => span.font?.includes('CMSY5') && span.text.includes('\u2212\u27e9')).length >= 2);
    assert.ok(markV.filter(span => span.font?.includes('CMSY7') && span.text.includes('|')).length >= 2);
    near(second.origin[1] - a.origin[1], 12 * 72 / 72.27, 0.2, 'Verbatim baseline skip is 12pt');

    const markStar = markerRegion(result.spans, 'MARKVSTAR', 'MARKVSTAROFF');
    const visibleSpaces = spanWith(markStar, '\u2423\u2423', 'CMTT10');
    const starX = spanWith(markStar, 'x', 'LMMono10-Regular');
    const starY = spanWith(markStar, 'y', 'LMMono10-Regular');
    const starZ = spanWith(markStar, 'z', 'LMMono10-Regular');
    assert.ok(visibleSpaces && starX && starY && starZ);
    near(starY.origin[0] - starX.origin[0], 3 * advance, 0.6, 'x plus two visible spaces plus y');
    near(starZ.origin[0] - starY.origin[0], 9 * advance, 0.6, 'two spaces plus y then tabsize=8 tab');
    assert.equal(profiles[1].layout.showspaces, true);
    assert.deepEqual(profiles[1].displayLines[0].segments.map(segment => segment.kind),
      ['text', 'visible-space', 'visible-space', 'text', 'tab', 'text']);

    const markOff = markerRegion(result.spans, 'MARKVSTAROFF', 'MARKOBEY');
    assert.equal(spanWith(markOff, '\u2423', 'CMTT10'), undefined,
      'showspaces=false instance override hides visible spaces');
    const offY = spanWith(markOff, 'y', 'LMMono10-Regular');
    const offZ = spanWith(markOff, 'z', 'LMMono10-Regular');
    near(offY.origin[0], starY.origin[0], 0.3, 'hidden spaces keep the same advance');
    near(offZ.origin[0] - offY.origin[0], 9 * advance, 0.6, 'tab width is unchanged by showspaces');
    assert.equal(profiles[2].layout.showspaces, false);

    const markObey = markerRegion(result.spans, 'MARKOBEY', 'MARKFIXED');
    const obeyRows = [...new Set(markObey.map(span => span.origin[1]))].sort((left, right) => left - right);
    assert.equal(obeyRows.length, 3);
    const obeyLine = y => markObey.filter(span => Math.abs(span.origin[1] - y) < 0.5)
      .sort((left, right) => left.origin[0] - right.origin[0]);
    const line1 = obeyLine(obeyRows[0]);
    const line2 = obeyLine(obeyRows[1]);
    const line3 = obeyLine(obeyRows[2]);
    near(line1.find(span => span.text === 'b').origin[0] - line1.find(span => span.text === 'a').origin[0],
      4 * advance, 0.6, 'obeytabs line 1 a to b stop');
    near(line1.find(span => span.text === 'cd').origin[0] - line1.find(span => span.text === 'b').origin[0],
      4 * advance, 0.6, 'obeytabs line 1 b to cd stop');
    near(line2.find(span => span.text === 'cd').origin[0] - line2.find(span => span.text === 'ab').origin[0],
      4 * advance, 0.6, 'obeytabs line 2 ab to cd stop');
    near(line3.find(span => span.text === 'ef').origin[0] - line3.find(span => span.text === 'abcd').origin[0],
      8 * advance, 0.6, 'obeytabs at an exact stop advances to the next multiple');

    const markFixed = markerRegion(result.spans, 'MARKFIXED', 'MARKFRAME');
    const fixedRows = [...new Set(markFixed.map(span => span.origin[1]))].sort((left, right) => left - right);
    assert.equal(fixedRows.length, 2);
    const fixedLine = y => markFixed.filter(span => Math.abs(span.origin[1] - y) < 0.5)
      .sort((left, right) => left.origin[0] - right.origin[0]);
    const fixed1 = fixedLine(fixedRows[0]);
    const fixed2 = fixedLine(fixedRows[1]);
    near(fixed1.find(span => span.text === 'b').origin[0] - fixed1.find(span => span.text === 'a').origin[0],
      5 * advance, 0.6, 'fixed tab adds 4 cells after one column');
    near(fixed1.find(span => span.text === 'cd').origin[0] - fixed1.find(span => span.text === 'b').origin[0],
      5 * advance, 0.6, 'second fixed tab adds 4 cells');
    near(fixed2.find(span => span.text === 'cd').origin[0] - fixed2.find(span => span.text === 'ab').origin[0],
      6 * advance, 0.6, 'fixed tab adds 4 cells after two columns');

    const markFrame = markerRegion(result.spans, 'MARKFRAME', 'MARKLINES');
    const aa = spanWith(markFrame, 'AA', 'LMMono10-Regular');
    const bb = spanWith(markFrame, 'BB', 'LMMono10-Regular');
    const frameNumber = markFrame.find(span => span.text === '1');
    assert.ok(aa && bb && frameNumber);
    near(aa.origin[0], bb.origin[0], 0.2, 'frame lines align');
    near(frameNumber.origin[1], aa.origin[1], 0.2, 'frame number shares baseline');
    const frameDrawings = pageDrawings(result, 0, 405, 452);
    const frameHorizontals = horizontalRules(frameDrawings);
    assert.equal(frameHorizontals.length, 2, 'frame=single draws top and bottom rules');
    const frameFrameLeft = Math.min(...frameHorizontals.map(drawing => drawing.rect[0]));
    assert.ok(verticalRules(frameDrawings).length >= 4, 'frame=single draws left/right rules');
    near(aa.origin[0] - frameFrameLeft, (1.2 + 4) * 72 / 72.27, 0.35,
      'frame=single insets framerule and framesep before text');
    near(frameFrameLeft - frameNumber.bbox[2], 5 * 72 / 72.27, 0.4, 'numbersep=5pt gap to frame left');
    for (const rule of frameHorizontals)
      near(rule.width, 1.2, 0.15, 'frame=single framerule=1.2pt');
    assert.equal(profiles[5].layout.frame, 'single');
    assert.equal(profiles[5].layout.framerule, 1.2);
    near(boxOf(profiles[5], 343.71 * 96 / 72.27).contentLeftPx,
      (6 * 96 / 72.27) + (4 * 96 / 72.27) + (1.2 * 96 / 72.27), 0.01,
      'model frame left inset includes xleftmargin');

    const markLines = markerRegion(result.spans, 'MARKLINES', 'MARKCJK');
    const l1 = spanWith(markLines, 'L1', 'LMMono10-Regular');
    const l2 = spanWith(markLines, 'L2', 'LMMono10-Regular');
    const l3 = spanWith(markLines, 'L3', 'LMMono10-Regular');
    const l4 = spanWith(markLines, 'L4', 'LMMono10-Regular');
    const right11 = markLines.find(span => span.text === '11');
    const right13 = markLines.find(span => span.text === '13');
    assert.ok(l1 && l2 && l3 && l4 && right11 && right13);
    assert.equal(markLines.some(span => ['10', '12'].includes(span.text)), false);
    near(right11.origin[1], l2.origin[1], 0.2, 'right number 11 shares L2 baseline');
    near(right13.origin[1], l4.origin[1], 0.2, 'right number 13 shares L4 baseline');
    assert.ok(right11.font.includes('LMRoman5-Regular'));
    const lineDrawings = pageDrawings(result, 0, 480, 545);
    const lineHorizontals = horizontalRules(lineDrawings);
    assert.equal(lineHorizontals.length, 2, 'frame=lines draws only top and bottom rules');
    assert.equal(verticalRules(lineDrawings).length, 0, 'frame=lines has no side rules');
    for (const rule of lineHorizontals) near(rule.width, 0.8, 0.15, 'frame=lines framerule=0.8pt');
    const rightEdge = Math.max(...lineHorizontals.map(drawing => drawing.rect[2]));
    near(right11.origin[0] - rightEdge, 12 * 72 / 72.27, 0.4, 'default numbersep=12pt at right');
    assert.deepEqual(profiles[6].displayLines.map(line => line.visibleNumber), [null, 11, null, 13]);

    const markCjk = markerRegion(result.spans, 'MARKCJK', null);
    const cjk = markCjk.find(span => span.text === '中文' && span.font?.includes('FandolFang-Regular'));
    const mixed = spanWith(markCjk, 'mixed', 'LMMono10-Regular');
    const english = markCjk.find(span => span.text.startsWith('English') && span.font?.includes('LMMono10-Regular'));
    assert.ok(cjk && mixed && english);
    near(cjk.bbox[2] - cjk.bbox[0], 2 * cjk.size, 0.25, 'two CJK glyphs occupy 2em');
    near(mixed.origin[0] - cjk.bbox[2], advance, 0.4, 'space follows CJK at normal mono advance');
    near(Math.abs(english.origin[1] - cjk.origin[1]), 12 * 72 / 72.27, 0.2, 'Verbatim CJK/English baseline step');
    assert.doesNotMatch(result.log, /Missing character/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});test('real XeLaTeX PDF matches BVerbatim box width/baseline/long-line/page limits and LVerbatim alignment', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step5-box-'));
  try {
    const result = compile(root, 'box', 'fancyvrb-step5-box.tex');
    const {profiles} = fixtureProfiles('fancyvrb-step5-box.tex');
    assert.equal(profiles.length, 4);
    assert.equal(result.pages.length, 2, 'page-split fixture produces two pages');
    assert.match(result.log, /Overfull \\hbox/);
    for (const font of ['LMMono10-Regular', 'LMRoman10-Regular', 'LMRoman10-Bold', 'FandolFang-Regular']) {
      assert.ok(result.fonts.includes(font) || result.spans.some(span => span.font?.includes(font)),
        `box PDF font ${font}`);
    }
    const page1 = result.spans.filter(span => span.page === 0);
    const xs = page1.filter(span => span.text === 'X' && span.font?.includes('LMRoman10-Regular'));
    const l1s = page1.filter(span => span.text === 'L1' && span.font?.includes('LMMono10-Regular'));
    const l2s = page1.filter(span => span.text === 'L2' && span.font?.includes('LMMono10-Regular'));
    const ys = page1.filter(span => span.text === 'Y' && span.font?.includes('LMRoman10-Regular'));
    assert.ok(xs.length >= 5 && l1s.length >= 3 && l2s.length >= 3 && ys.length >= 5);
    const sortedX = xs.slice(0, 5).sort((left, right) => left.origin[1] - right.origin[1]);
    const sortedL1 = l1s.slice(0, 3).sort((left, right) => left.origin[1] - right.origin[1]);
    const sortedL2 = l2s.slice(0, 3).sort((left, right) => left.origin[1] - right.origin[1]);
    const sortedY = ys.slice(0, 5).sort((left, right) => left.origin[1] - right.origin[1]);

    near(sortedX[0].origin[1], sortedL2[0].origin[1], 0.2, 'baseline=b aligns the last box line');
    near(sortedX[1].origin[1], sortedL1[1].origin[1], 0.2, 'baseline=t aligns the first box line');
    near(sortedY[1].origin[1], sortedX[1].origin[1], 0.2, 'following Y shares t baseline');
    const middle = (sortedL1[2].origin[1] + sortedL2[2].origin[1]) / 2;
    assert.ok(Math.abs(sortedX[2].origin[1] - middle) < 1.1, 'baseline=c centers the box on the line');
    assert.ok(sortedL1[2].origin[1] < sortedX[2].origin[1] &&
      sortedX[2].origin[1] < sortedL2[2].origin[1], 'baseline=c lies between the two line baselines');
    near(sortedY[0].origin[0] - sortedX[0].bbox[2], 3 * 72 / 2.54, 0.35,
      'boxwidth=3cm occupies a fixed horizontal box');
    near(sortedY[1].origin[0] - sortedX[1].bbox[2], sortedL1[1].bbox[2] - sortedL1[1].bbox[0], 0.35,
      'boxwidth=auto uses the longest line width');
    assert.equal(profiles[0].layout.boxwidth, Number((3 * 72.27 / 2.54).toFixed(4)));
    assert.equal(profiles[0].layout.baseline, 't');
    assert.equal(profiles[1].layout.baseline, 'b');

    const longLine = spanWith(page1, '1234567890', 'LMMono10-Regular');
    const longY = ys.find(span => Math.abs(span.origin[1] - longLine.origin[1]) < 0.3 && span.text === 'Y');
    assert.ok(longLine && longY);
    near(longY.origin[0] - sortedX[3].bbox[2], 2.5 * 72 / 2.54, 0.35,
      'long line does not widen a fixed box');
    assert.ok(longLine.bbox[2] > longY.origin[0] + 20, 'long BVerbatim line overhangs to the right');
    const longBox = layoutFancyvrbLineBoxes(profiles[1]);
    assert.equal(longBox.lines.length, 1);
    assert.equal(longBox.lines[0].overfull, true);
    assert.ok(longBox.lines[0].widthPx > longBox.boxWidthPx);

    const cjk = page1.find(span => span.text === '中文' && span.font?.includes('FandolFang-Regular') &&
      Math.abs(span.origin[1] - 205.77) < 2);
    const mixed = page1.find(span => span.text === 'mixed' && span.font?.includes('LMMono10-Regular') &&
      Math.abs(span.origin[1] - 205.77) < 2);
    assert.ok(cjk && mixed);
    near(cjk.bbox[2] - cjk.bbox[0], 2 * cjk.size, 0.25, 'BVerbatim CJK width is 2em');
    near(mixed.origin[0] - cjk.bbox[2], charAdvance(mixed), 0.4, 'space after CJK');
    const mixedY = ys.find(span => span.text === 'Y' && Math.abs(span.origin[1] - cjk.origin[1]) < 0.3);
    assert.ok(mixedY);
    near(mixedY.origin[0], mixed.bbox[2], 0.35, 'auto box width includes mixed CJK/Latin line');

    const lr1 = spanWith(page1, 'LR1', 'LMMono10-Regular');
    const v1 = spanWith(page1, 'V1', 'LMMono10-Regular');
    assert.ok(lr1 && v1);
    near(lr1.origin[0] - v1.origin[0], 2.5 * 10 * 72 / 72.27, 0.35,
      'LVerbatim keeps the top-level 2.5em list margin while Verbatim resets margins');
    assert.equal(profiles[2].literalType, 'LVerbatim');
    assert.equal(profiles[2].layout.listLeftMarginEm, 2.5);
    const lrBox = layoutFancyvrbLineBoxes(profiles[2], {lineWidthPx: 343.71 * 96 / 72.27});
    const vBox = layoutFancyvrbLineBoxes(profiles[3], {lineWidthPx: 343.71 * 96 / 72.27});
    near(lrBox.lines[0].leftPx - vBox.lines[0].leftPx, 2.5 * 10 * 96 / 72.27, 0.01,
      'model LVerbatim line inset matches list margin');
    assert.equal(lrBox.frameParts.left, false);

    const page2 = result.spans.filter(span => span.page === 1);
    const bLines = page2.filter(span => /^B[1-6]$/.test(span.text) && span.font?.includes('LMMono10-Regular'))
      .sort((left, right) => left.origin[1] - right.origin[1]);
    assert.deepEqual(bLines.map(span => span.text), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'],
      'BVerbatim box moves to the next page as one unit instead of splitting lines');
    assert.equal(page1.some(span => /^B[1-6]$/.test(span.text)), false);
    assert.ok(bLines[0].origin[0] > 140 && bLines[0].origin[0] < 160);
    for (let index = 1; index < bLines.length; index++)
      near(bLines[index].origin[1] - bLines[index - 1].origin[1], 12 * 72 / 72.27, 0.2,
        'BVerbatim line baseline step');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});test('real XeLaTeX PDF matches MyVerbatim defaults, instance overrides and independent definitions', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step5-my-'));
  try {
    const result = compile(root, 'myverbatim', 'fancyvrb-step5-myverbatim.tex');
    const {profiles} = fixtureProfiles('fancyvrb-step5-myverbatim.tex');
    assert.equal(profiles.length, 5);
    assert.equal(result.pages.length, 1);
    for (const font of ['LMMono10-Regular', 'LMRoman10-Regular', 'LMRoman10-Bold',
      'LMRoman5-Regular', 'CMTT10', 'FandolFang-Regular']) {
      assert.ok(result.fonts.includes(font) || result.spans.some(span => span.font?.includes(font)),
        `MyVerbatim PDF font ${font}`);
    }

    const defaults = markerRegion(result.spans, 'MARKMYDEFAULT', 'MARKMYOVERRIDE');
    const first = spanWith(defaults, 'First', 'LMMono10-Regular');
    const second = spanWith(defaults, 'Second', 'LMMono10-Regular');
    const num1 = defaults.find(span => span.text === '1');
    const num2 = defaults.find(span => span.text === '2');
    assert.ok(first && second && num1 && num2);
    near(first.origin[0], 133.77, 0.4, 'gobble=2 removes both spaces');
    near(second.origin[0], first.origin[0], 0.2, 'gobbled lines align');
    near(num1.origin[1], first.origin[1], 0.2, 'MyVerbatim left number shares baseline');
    near(num2.origin[1], second.origin[1], 0.2, 'MyVerbatim second number shares baseline');
    near(first.origin[0] - num1.bbox[2], 2 * 72 / 25.4, 0.4, 'numbersep=2mm gap');
    near(second.origin[1] - first.origin[1], 12 * 72 / 72.27, 0.2, 'MyVerbatim baseline step');
    assert.ok(num1.font.includes('LMRoman5-Regular'));
    const defaultDrawings = pageDrawings(result, 0, 150, 190);
    const defaultRules = horizontalRules(defaultDrawings);
    assert.equal(defaultRules.length, 2, 'frame=lines draws top and bottom rules only');
    assert.equal(verticalRules(defaultDrawings).length, 0);
    for (const rule of defaultRules) near(rule.width, 0.8 * 72 / 25.4, 0.2, 'framerule=0.8mm');
    assert.equal(profiles[0].layout.gobble, 2);
    assert.equal(profiles[0].layout.numbers, 'left');
    near(profiles[0].layout.numbersep, 2 * 72.27 / 25.4, 0.001);
    assert.equal(profiles[0].layout.frame, 'lines');
    near(profiles[0].layout.framerule, 0.8 * 72.27 / 25.4, 0.001);

    const override = markerRegion(result.spans, 'MARKMYOVERRIDE', 'MARKOTHER');
    assert.equal(override.some(span => span.font?.includes('LMRoman5-Regular')), false,
      'instance numbers=none suppresses numbering');
    const overrideFirst = spanWith(override, 'First', 'LMMono10-Regular');
    const overrideSecond = spanWith(override, 'Second', 'LMMono10-Regular');
    assert.ok(overrideFirst && overrideSecond);
    near(overrideFirst.origin[0], 133.77, 0.4, 'instance override keeps gobble default');
    near(overrideSecond.origin[1] - overrideFirst.origin[1], 12 * 72 / 72.27, 0.2);
    const overrideDrawings = pageDrawings(result, 0, 215, 260);
    const overrideRules = horizontalRules(overrideDrawings);
    assert.equal(overrideRules.length, 2, 'instance override keeps frame=lines');
    for (const rule of overrideRules) near(rule.width, 1, 0.2, 'instance framerule=1pt overrides 0.8mm');
    assert.equal(profiles[1].layout.numbers, 'none');
    assert.equal(profiles[1].layout.framerule, 1);
    assert.equal(profiles[1].layout.frame, 'lines');

    const other = markerRegion(result.spans, 'MARKOTHER', 'MARKMYSTAR');
    const otherLine = spanWith(other, 'Other', 'LMMono10-Regular');
    const otherNumber = other.find(span => span.text === '1');
    assert.ok(otherLine && otherNumber);
    near(otherLine.origin[0] - 133.77, (2 + 3) * 72 / 72.27, 0.4,
      'OtherVerbatim frame=single insets framerule=2pt + framesep=3pt');
    near(otherNumber.origin[1], otherLine.origin[1], 0.2, 'right number shares baseline');
    const otherDrawings = pageDrawings(result, 0, 270, 315);
    const otherHorizontals = horizontalRules(otherDrawings);
    assert.equal(otherHorizontals.length, 2);
    assert.ok(verticalRules(otherDrawings).length >= 4);
    for (const rule of otherHorizontals) near(rule.width, 2 * 72 / 72.27, 0.2, 'OtherVerbatim framerule=2pt');
    const otherRight = Math.max(...otherHorizontals.map(drawing => drawing.rect[2]));
    near(otherNumber.origin[0] - otherRight, 3 * 72 / 72.27, 0.4, 'OtherVerbatim numbersep=3pt');
    assert.equal(profiles[2].layout.gobble, 4);
    assert.equal(profiles[2].layout.numbers, 'right');
    assert.equal(profiles[2].layout.frame, 'single');
    assert.equal(profiles[2].layout.framerule, 2);
    assert.notEqual(profiles[2].layout.frame, profiles[0].layout.frame,
      'the two document definitions remain independent');

    const star = markerRegion(result.spans, 'MARKMYSTAR', 'MARKMYCJK');
    const starSpace = spanWith(star, '\u2423\u2423', 'CMTT10');
    const starWord = spanWith(star, 'space', 'LMMono10-Regular');
    assert.ok(starSpace && starWord);
    near(starWord.origin[0], 133.77, 0.4, 'MyVerbatim* gobble default applies');
    assert.ok(star.some(span => span.text === '1' && span.font?.includes('LMRoman5-Regular')),
      'MyVerbatim* inherits numbers=left default');
    assert.equal(profiles[3].layout.showspaces, true);

    const cjkRegion = markerRegion(result.spans, 'MARKMYCJK', null);
    const cjk = cjkRegion.find(span => span.text === '中文' && span.font?.includes('FandolFang-Regular'));
    const mixed = spanWith(cjkRegion, 'mixed', 'LMMono10-Regular');
    const english = spanWith(cjkRegion, 'English', 'LMMono10-Regular');
    const cjkNumber = cjkRegion.find(span => span.text === '1');
    const englishNumber = cjkRegion.find(span => span.text === '2');
    assert.ok(cjk && mixed && english && cjkNumber && englishNumber);
    near(cjk.bbox[2] - cjk.bbox[0], 2 * cjk.size, 0.25, 'MyVerbatim CJK width is 2em');
    near(mixed.origin[0] - cjk.bbox[2], charAdvance(mixed), 0.4, 'MyVerbatim CJK/Latin space');
    near(cjkNumber.origin[1], cjk.origin[1], 0.2, 'MyVerbatim CJK line number baseline');
    near(englishNumber.origin[1], english.origin[1], 0.2, 'MyVerbatim English line number baseline');
    near(english.origin[1] - cjk.origin[1], 12 * 72 / 72.27, 0.2, 'MyVerbatim mixed baseline step');
    assert.equal(profiles[4].displayLines[0].text, '中文 mixed Latin 123');
    assert.equal(profiles[4].displayLines[0].visibleNumber, 1);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});test('real XeLaTeX PDF matches safe commandchars, codes math and formatcom projection', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step5-escapes-'));
  try {
    const result = compile(root, 'escapes', 'fancyvrb-step5-escapes.tex');
    const {profiles} = fixtureProfiles('fancyvrb-step5-escapes.tex');
    assert.equal(profiles.length, 3);
    assert.ok(profiles.every(profile => profile.structured));
    assert.deepEqual(profiles.map(profile => profile.escapes.length), [3, 1, 0]);
    const command = markerRegion(result.spans, 'MARKCMD', 'MARKMATH');
    const italic = spanWith(command, 'This', 'LMMono10-Italic');
    const bold = spanWith(command, 'bold', 'LMMonoLt10-Bold');
    const red = spanWith(command, 'red', 'LMMono10-Regular');
    assert.ok(italic && bold && red);
    assert.equal(red.color, '#ff0000');
    assert.equal(command.some(span => span.text.includes('\\textit')), false,
      'commandchars syntax is consumed');
    assert.equal(command.some(span => span.text.includes('\\textbf')), false);

    const math = markerRegion(result.spans, 'MARKMATH', 'MARKFMT');
    assert.ok(math.some(span => span.font?.includes('CMMI7') && span.text.includes('z')));
    assert.ok(math.some(span => span.font?.includes('CMSY7') && span.text.includes('\u221a')));
    assert.ok(math.some(span => span.font?.includes('CMR10') && span.text.includes('+')));
    assert.ok(math.some(span => span.font?.includes('CMMI10') && span.text.includes('y')));
    assert.equal(math.some(span => span.text.includes('$') || span.text.includes('\\frac')), false,
      'codes math removes delimiters and macro spelling');
    assert.equal(profiles[1].escapes[0].kind, 'math');
    assert.equal(profiles[1].layout.codes.math, true);

    const format = markerRegion(result.spans, 'MARKFMT', null);
    const formatted = spanWith(format, 'format', 'LMMono10-Italic');
    assert.ok(formatted);
    assert.equal(formatted.color, '#ff0000');
    assert.equal(profiles[2].basicStyle.color, '#ff0000');
    assert.equal(profiles[2].basicStyle.shape, 'italic');
    assert.doesNotMatch(result.log, /Missing character/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});test('real XeLaTeX PDF keeps a second document MyVerbatim definition separate', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step5-my-other-'));
  try {
    const result = compile(root, 'myverbatim-other', 'fancyvrb-step5-myverbatim-other.tex');
    const {profiles} = fixtureProfiles('fancyvrb-step5-myverbatim-other.tex');
    assert.equal(profiles.length, 1);
    const profile = profiles[0];
    assert.equal(profile.environment, 'MyVerbatim');
    assert.equal(profile.layout.gobble, 4);
    assert.equal(profile.layout.numbers, 'right');
    assert.equal(profile.layout.numbersep, 3);
    assert.equal(profile.layout.frame, 'single');
    assert.equal(profile.layout.framerule, 2);
    const region = markerRegion(result.spans, 'MARKOTHERMY', null);
    const right = spanWith(region, 'Right', 'LMMono10-Regular');
    const number = region.find(span => span.text === '1' && span.font?.includes('LMRoman5-Regular'));
    const cjk = region.find(span => span.text === '中文' && span.font?.includes('FandolFang-Regular'));
    assert.ok(right && number && cjk);
    near(right.origin[0] - 133.77, (2 + 3) * 72 / 72.27, 0.4,
      'second MyVerbatim defaults frame=single inset after gobbling four spaces');
    near(number.origin[1], right.origin[1], 0.2, 'second MyVerbatim right number baseline');
    assert.ok(number.origin[0] > right.bbox[2] + 200, 'second MyVerbatim uses numbers=right');
    const drawings = pageDrawings(result, 0, 140, 180);
    const horizontals = horizontalRules(drawings);
    assert.equal(horizontals.length, 2);
    assert.ok(verticalRules(drawings).length >= 4);
    for (const rule of horizontals) near(rule.width, 2 * 72 / 72.27, 0.2);
    const rightEdge = Math.max(...horizontals.map(drawing => drawing.rect[2]));
    near(number.origin[0] - rightEdge, 3 * 72 / 72.27, 0.4, 'second MyVerbatim numbersep=3pt');
    near(cjk.bbox[2] - cjk.bbox[0], 2 * cjk.size, 0.25, 'second MyVerbatim CJK width');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});