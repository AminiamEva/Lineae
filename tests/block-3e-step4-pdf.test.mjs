import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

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

function compile(root, name, fixture, {halt = true} = {}) {
  const source = readFileSync(new URL('./fixtures/xelatex-3e/' + fixture, import.meta.url), 'utf8');
  writeFileSync(join(root, `${name}.tex`), source);
  const args = ['-interaction=nonstopmode', ...(halt ? ['-halt-on-error'] : []), `${name}.tex`];
  try {
    run('xelatex', args, root);
  } catch (error) {
    if (halt) throw error;
  }
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  if (halt) assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error\n${log.slice(-3000)}`);
  writeFileSync(join(root, 'probe.py'), probeSource);
  const pdf = JSON.parse(run('python', ['probe.py', root, name], root));
  const fonts = run('pdffonts', [join(root, `${name}.pdf`)], root);
  const pages = pdf.pages.map((page, index) => ({
    ...page,
    spans: page.spans.map(span => ({...span, page: index})),
  }));
  return {source, log, fonts, pages, spans: pages.flatMap(page => page.spans)};
}

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
const spanWith = (spans, needle, font = null) =>
  spans.find(span => span.text.includes(needle) && (!font || span.font?.includes(font)));
const spansWith = (spans, needle, font = null) =>
  spans.filter(span => span.text.includes(needle) && (!font || span.font?.includes(font)));
const rowSpans = (spans, y, tolerance = 0.6) =>
  spans.filter(span => Math.abs(span.origin[1] - y) <= tolerance).sort((left, right) => left.bbox[0] - right.bbox[0]);
const rowText = (spans, y) => rowSpans(spans, y).map(span => span.text).join('');
const region = (spans, startNeedle, endNeedle) => {
  const start = spanWith(spans, startNeedle);
  assert.ok(start, `marker ${startNeedle}`);
  const end = endNeedle ? spanWith(spans, endNeedle) : null;
  if (endNeedle) assert.ok(end, `marker ${endNeedle}`);
  return spans.filter(span => span.page === start.page &&
    span.origin[1] > start.origin[1] + 1 &&
    (!end || span.page === end.page && span.origin[1] < end.origin[1] - 1));
};
const charAdvance = span => {
  assert.ok(span?.chars?.length >= 2, `advance span ${span?.text}`);
  return span.chars[1].origin[0] - span.chars[0].origin[0];
};

test('real XeLaTeX PDF matches listings step 4 spacing, breaks, frames, numbers, captions and colors', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step4-layout-'));
  try {
    const result = compile(root, 'layout', 'listings-step4-layout.tex');
    assert.ok(result.pages.length >= 4, `layout pages: ${result.pages.length}`);
    assert.ok((result.log.match(/Overfull \\hbox/g) ?? []).length >= 2, 'break fixtures record overfull lines');
    for (const font of ['LMMono9-Regular', 'LMRoman10-Regular', 'LMRoman5-Regular', 'CMTT9',
      'CMMI5', 'CMSY5', 'FandolFang-Regular']) {
      assert.ok(result.fonts.includes(font) || result.spans.some(span => span.font?.includes(font)),
        `layout PDF font ${font}`);
    }

    const advance = charAdvance(result.spans.find(span =>
      span.font?.includes('LMMono9-Regular') && span.chars?.length >= 30 && span.text.startsWith('aaaa')));
    const tabRegion = region(result.spans, 'MARKTAB', 'MARKSHOW');
    const tabA = spanWith(tabRegion, 'a', 'LMMono9-Regular');
    const tabB = spanWith(tabRegion, 'b', 'LMMono9-Regular');
    assert.ok(tabA && tabB);
    near(tabB.origin[0] - tabA.origin[0], 8 * advance, 0.6, 'default tabsize stops at column 9');
    const margin = tabA.origin[0];

    const showRegion = region(result.spans, 'MARKSHOW', 'MARKSPACEONLY');
    const showRowY = spanWith(showRegion, 'ab', 'LMMono9-Regular').origin[1];
    const showC = spanWith(showRegion, 'c', 'LMMono9-Regular');
    near(showC.origin[0] - margin, 4 * advance, 0.8, 'showtabs tabsize 4 stop');
    assert.ok(spanWith(showRegion, '\u2423\u2423', 'CMTT9'), 'showspaces renders visible spaces');

    const spaceOnly = region(result.spans, 'MARKSPACEONLY', 'MARKFRACT');
    const spaceRowY = spanWith(spaceOnly, 'x', 'LMMono9-Regular').origin[1];
    const spaceText = rowText(spaceOnly, spaceRowY);
    assert.ok(spaceText.includes('x\u2423\u2423y\u2423\u2423\u2423\u2423z'), `showtabs=false visible tab spaces: ${JSON.stringify(spaceText)}`);

    const fixedRegion = region(result.spans, 'MARKFRACT', 'MARKFLEX');
    const fixedRow = rowSpans(fixedRegion, spanWith(fixedRegion, 'i', 'LMMono9-Regular').origin[1]);
    const fixedM = fixedRow.find(span => span.text === 'm');
    const flexRegion = region(result.spans, 'MARKFLEX', 'MARKGOBBLE');
    const flexRow = rowSpans(flexRegion, spanWith(flexRegion, 'i', 'LMMono9-Regular').origin[1]);
    const flexM = flexRow.find(span => span.text === 'm');
    assert.ok(fixedM && flexM);
    near(fixedM.origin[0] - margin, 2 * advance, 0.6, 'fixed columns use cell widths');
    assert.ok(flexM.origin[0] < fixedM.origin[0] - 0.5, 'flexible columns use natural advances');

    const gobbleRegion = region(result.spans, 'MARKGOBBLE', 'MARKBREAK');
    const gobbledSpan = spanWith(gobbleRegion, 'gobbled');
    const keepSpan = spanWith(gobbleRegion, 'keep-two');
    assert.ok(gobbledSpan && keepSpan);
    near(gobbledSpan.origin[0], margin, 0.6, 'gobbled line starts at margin');
    near(keepSpan.origin[0] - margin, 2 * advance, 0.8, 'gobble keeps two source spaces');

    const breakRegion = region(result.spans, 'MARKBREAK', 'MARKWSBREAK');
    const dottedStart = spanWith(breakRegion, 'aaaa.bbbb');
    const dottedLine = rowText(breakRegion, dottedStart.origin[1]);
    assert.ok(dottedLine.includes('aaaa.bbbb.cccc'), `breaklines first break: ${JSON.stringify(dottedLine)}`);
    assert.ok(!dottedLine.includes('dddd'), 'long dotted line wraps before dddd');
    const dddd = spanWith(breakRegion, 'dddd');
    const dotLine2 = rowText(breakRegion, dddd.origin[1]);
    assert.ok(dotLine2.includes('.dddd.'), `continuation token starts with dot: ${JSON.stringify(dotLine2)}`);
    assert.ok(dddd.origin[0] - dottedStart.origin[0] > 20, 'continuation indent shifts right by breakindent');
    const nextDotted = spanWith(breakRegion, 'eeee.ffff');
    assert.ok(nextDotted && rowText(breakRegion, nextDotted.origin[1]).includes('eeee.ffff'));
    const oneLine = spanWith(breakRegion, 'one', 'LMMono9-Regular');
    const oneRow = rowText(breakRegion, oneLine.origin[1]);
    assert.ok(oneRow.includes('one two three'), `token-space line break: ${JSON.stringify(oneRow)}`);
    const fourLine = spanWith(breakRegion, 'four', 'LMMono9-Regular');
    assert.ok(fourLine && rowText(breakRegion, fourLine.origin[1]).includes('four five'));
    const sixLine = spanWith(breakRegion, 'six', 'LMMono9-Regular');
    assert.ok(sixLine && rowText(breakRegion, sixLine.origin[1]).includes('six'));
    const longToken = spanWith(breakRegion, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.ok(longToken, 'unbreakable long token stays one span');
    assert.ok((breakRegion.filter(span => span.font?.includes('CMSY5') && span.text.includes('\u2192')).length) >= 8,
      'prebreak/postbreak arrow marks are rendered');
    assert.ok(breakRegion.filter(span => span.font?.includes('CMMI5')).length >= 4,
      'hook prebreak marks are rendered');
    assert.ok(spanWith(result.spans, 'MARKBREAK') &&
      breakRegion.some(span => span.font?.includes('LMMono9-Regular') && span.text.includes('aaaa')));

    const wsRegion = region(result.spans, 'MARKWSBREAK', 'MARKNUMFRAME');
    const dottedWs = spansWith(wsRegion, 'aaaa.bbbb', 'LMMono9-Regular');
    assert.ok(dottedWs.length >= 1);
    const dottedWsRow = dottedWs[0].origin[1];
    const dottedWsText = rowText(wsRegion, dottedWsRow);
    assert.ok(dottedWsText.includes('aaaa.bbbb.cccc.dddd.eeee.ffff.gggg'),
      `breakatwhitespace keeps dotted token whole: ${JSON.stringify(dottedWsText)}`);
    assert.equal(wsRegion.filter(span => span.text.includes('dddd') &&
      Math.abs(span.origin[1] - dottedWsRow) > 0.5).length, 0, 'dotted token is not split');
    const wsOne = spanWith(wsRegion, 'one', 'LMMono9-Regular');
    const wsFour = spanWith(wsRegion, 'four', 'LMMono9-Regular');
    const wsSix = spanWith(wsRegion, 'six', 'LMMono9-Regular');
    assert.ok(wsOne && wsFour && wsSix);
    assert.ok(rowText(wsRegion, wsOne.origin[1]).includes('one two three'));
    assert.ok(rowText(wsRegion, wsFour.origin[1]).includes('four five'));
    assert.ok(rowText(wsRegion, wsSix.origin[1]).includes('six'));
    assert.equal(wsRegion.filter(span => span.font?.includes('CMSY5')).length, 0,
      'breakatwhitespace listing has no pre/postbreak tokens');

    const numRegion = region(result.spans, 'MARKNUMFRAME', 'MARKRIGHT');
    const numbers = numRegion.filter(span => ['98', '99', '100', '101'].includes(span.text))
      .sort((left, right) => left.origin[1] - right.origin[1]);
    assert.deepEqual(numbers.map(span => span.text), ['98', '100']);
    for (const number of numbers) {
      assert.equal(number.color, '#c80000');
      assert.ok(number.font.includes('LMRoman5-Regular'));
    }
    const alpha = spanWith(numRegion, 'alpha', 'LMMono9-Regular');
    const beta = spanWith(numRegion, 'beta', 'LMMono9-Regular');
    const gamma = spanWith(numRegion, 'gamma', 'LMMono9-Regular');
    const delta = spanWith(numRegion, 'delta', 'LMMono9-Regular');
    assert.ok(alpha && beta && gamma && delta);
    near(alpha.origin[0] - margin, 10, 0.7, 'xleftmargin shifts listing content');
    near(beta.origin[0], alpha.origin[0], 0.3, 'left margin keeps lines aligned');
    near(numbers[0].origin[1], alpha.origin[1], 0.3, 'line number shares line baseline');
    near(numbers[1].origin[1], gamma.origin[1], 0.3, 'stepnumber=2 skips beta');
    near(alpha.origin[0] - numbers[0].bbox[2], 5, 1.2, 'numbersep gap to left number');
    const captionSpans = numRegion.filter(span =>
      ['Bottom', 'caption', 'Listing', '1:'].some(needle => span.text.includes(needle)) &&
      span.origin[1] > delta.origin[1] && span.font.includes('LMRoman10-Regular'));
    assert.ok(captionSpans.length >= 3, 'bottom caption is below listing lines');
    const layoutPage = result.pages[alpha.page];
    const backgrounds = layoutPage.drawings.filter(drawing => drawing.fill &&
      drawing.fill.some(value => Math.abs(value - 0.933) < 0.02) &&
      drawing.rect[1] >= alpha.origin[1] - 20 && drawing.rect[1] <= delta.origin[1] + 20);
    assert.ok(backgrounds.length >= 4, 'backgroundcolor paints behind listing lines');
    const frameRules = layoutPage.drawings.filter(drawing => drawing.color &&
      drawing.color.every(value => value < 0.02) && Math.abs(drawing.width - 0.8) < 0.15 &&
      drawing.rect[1] >= alpha.origin[1] - 20 && drawing.rect[1] <= delta.origin[1] + 20);
    assert.ok(frameRules.length >= 4, 'frame=single rules use framerule width');

    const rightRegion = region(result.spans, 'MARKRIGHT', 'MARKTOP');
    const rightLabel = spanWith(rightRegion, 'right-a', 'LMMono9-Regular');
    const rightNumbers = rightRegion.filter(span => ['7', '8'].includes(span.text))
      .sort((left, right) => left.origin[1] - right.origin[1]);
    assert.deepEqual(rightNumbers.map(span => span.text), ['7', '8']);
    assert.ok(rightNumbers.every(span => span.origin[0] > rightLabel.bbox[2] + 100),
      'numbers=right sits at the right of the listing');

    const topBody = spanWith(result.spans, 'topbody', 'LMMono9-Regular');
    assert.ok(topBody, 'top caption listing body');
    const topCaption = result.spans.filter(span => span.page === topBody.page &&
      (span.text.includes('Top caption') || span.text.includes('Listing') || span.text === '2:') &&
      span.origin[1] < topBody.origin[1] && span.origin[1] > topBody.origin[1] - 60);
    assert.ok(topCaption.length >= 2);
    assert.ok(topCaption.every(span => span.origin[1] < topBody.origin[1]),
      'captionpos=t places the caption above the listing');
    const topPage = result.pages[topBody.page];
    assert.ok(topPage.drawings.some(drawing => drawing.color &&
      drawing.color.every(value => value < 0.02) && Math.abs(drawing.width - 1.2) < 0.2 &&
      drawing.rect[1] > topBody.origin[1] - 30 && drawing.rect[1] < topBody.origin[1] + 30),
      'frame=lines with framerule=1.2pt draws horizontal rules');

    const cjkMarker = spanWith(result.spans, 'MARKCJK');
    const cjkRegion = result.spans.filter(span => span.page === cjkMarker.page &&
      span.origin[1] > cjkMarker.origin[1] + 1 && span.origin[1] < 700);
    const cjk = spanWith(cjkRegion, '中文', 'FandolFang-Regular');
    assert.ok(cjk, 'ctex listing renders direct CJK');
    assert.ok(spanWith(cjkRegion, 'mixed', 'LMMono9-Regular'));
    assert.ok(spanWith(cjkRegion, 'Latin', 'LMMono9-Regular'));
    const cjkNumbers = cjkRegion.filter(span => ['1', '2'].includes(span.text) && span.font.includes('LMRoman9-Regular'));
    assert.ok(cjkNumbers.length >= 2, 'listing numbers with default firstnumber/stepnumber');

    const crossPages = result.pages.filter(page =>
      page.spans.some(span => span.text.includes('line01') || span.text.includes('line60')));
    assert.ok(crossPages.length === 2, 'cross-page listing splits across two pages');
    const firstCross = crossPages.find(page => page.spans.some(span => span.text.includes('line01')));
    const lastCross = crossPages.find(page => page.spans.some(span => span.text.includes('line60')));
    assert.ok(spanWith(firstCross.spans, 'line48', 'LMMono9-Regular'));
    assert.ok(!spanWith(firstCross.spans, 'line49', 'LMMono9-Regular'));
    assert.ok(spanWith(lastCross.spans, 'line49', 'LMMono9-Regular'));
    assert.ok(!spanWith(lastCross.spans, 'line48', 'LMMono9-Regular'));
    const firstCrossNumbers = firstCross.spans.filter(span => /^\d+$/.test(span.text) &&
      span.font.includes('LMRoman9-Regular') && span.origin[1] > 120 && span.origin[1] < 700)
      .map(span => Number(span.text));
    const lastCrossNumbers = lastCross.spans.filter(span => /^\d+$/.test(span.text) &&
      span.font.includes('LMRoman9-Regular') && span.origin[1] > 120 && span.origin[1] < 700)
      .map(span => Number(span.text));
    assert.ok(firstCrossNumbers.includes(1) && firstCrossNumbers.includes(48));
    assert.ok(lastCrossNumbers.includes(49) && lastCrossNumbers.includes(60));
    const fillColor = drawing => drawing.fill && Math.abs(drawing.fill[0] - 1) < 0.02 &&
      Math.abs(drawing.fill[1] - 0.933) < 0.02 && Math.abs(drawing.fill[2] - 0.667) < 0.02;
    assert.ok(firstCross.drawings.some(fillColor), 'cross-page background on first page');
    assert.ok(lastCross.drawings.some(fillColor), 'cross-page background on continuation page');
    const verticalRule = drawing => drawing.color && drawing.color.every(value => value < 0.02) &&
      Math.abs(drawing.width - 0.6) < 0.15 && drawing.rect[3] - drawing.rect[1] > 5 &&
      drawing.rect[2] - drawing.rect[0] < 2;
    assert.ok(firstCross.drawings.some(verticalRule), 'cross-page left/right rules on first page');
    assert.ok(lastCross.drawings.some(verticalRule), 'cross-page left/right rules on continuation page');
    const horizontalRule = drawing => drawing.color && drawing.color.every(value => value < 0.02) &&
      Math.abs(drawing.width - 0.6) < 0.15 && drawing.rect[2] - drawing.rect[0] > 200 &&
      Math.abs(drawing.rect[3] - drawing.rect[1]) < 1;
    const firstHorizontal = firstCross.drawings.filter(horizontalRule);
    const lastHorizontal = lastCross.drawings.filter(horizontalRule);
    assert.equal(firstHorizontal.length, 1, 'top frame rule only on first fragment');
    assert.equal(lastHorizontal.length, 1, 'bottom frame rule only on final fragment');
    assert.ok(firstHorizontal[0].rect[1] < lastHorizontal[0].rect[1] + 2000);
    const line60 = spanWith(lastCross.spans, 'line60', 'LMMono9-Regular');
    assert.ok(lastHorizontal[0].rect[1] > line60.origin[1], 'bottom frame rule closes the final line');
    const line01 = spanWith(firstCross.spans, 'line01', 'LMMono9-Regular');
    assert.ok(firstHorizontal[0].rect[1] < line01.origin[1], 'top frame rule opens the first line');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('real XeLaTeX PDF matches listings escapes, math, comments and literate replacement', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step4-escapes-'));
  try {
    const result = compile(root, 'escapes', 'listings-step4-escapes.tex');
    assert.doesNotMatch(result.log, /^! /m);
    for (const font of ['LMMono9-Regular', 'LMMono10-Italic', 'LMMonoLt10-Bold',
      'CMMI9', 'CMR6', 'CMR9', 'CMSY9', 'FandolFang-Regular']) {
      assert.ok(result.fonts.includes(font) || result.spans.some(span => span.font?.includes(font)),
        `escapes PDF font ${font}`);
    }

    const escape = region(result.spans, 'MARKESCAPE', 'MARKCHAR');
    const escapeY = spanWith(escape, 'x', 'LMMono9-Regular').origin[1];
    const escapeText = rowText(escape, escapeY);
    assert.ok(escapeText.includes('x = 1'));
    assert.ok(!escapeText.includes('(*@') && !escapeText.includes('@*)') && !escapeText.includes('$'),
      `escape delimiters are consumed: ${JSON.stringify(escapeText)}`);
    assert.ok(spanWith(escape, 'a', 'CMMI9'));
    assert.ok(spanWith(escape, '2', 'CMR6'));
    assert.ok(spanWith(escape, 'Hi', 'LMMonoLt10-Bold'));
    assert.ok(spanWith(escape, '中文', 'FandolFang-Regular'));
    assert.ok(spanWith(escape, '\u03b1', 'CMMI9'));

    const charEscape = region(result.spans, 'MARKCHAR', 'MARKMATH');
    const charY = spanWith(charEscape, 'calc', 'LMMono9-Regular').origin[1];
    const charText = rowText(charEscape, charY);
    assert.ok(charText.includes('calc') && charText.includes('end'));
    assert.ok(!charText.includes('%') && !charText.includes('$') && !charText.includes('\\'),
      `escapechar delimiters consumed: ${JSON.stringify(charText)}`);
    assert.ok(spanWith(charEscape, 'x', 'CMMI9'));
    assert.ok(spanWith(charEscape, 'y', 'CMMI9'));
    assert.ok(charEscape.some(span => span.font.includes('CMR9') && span.text.includes('+')));

    const mathEscape = region(result.spans, 'MARKMATH', 'MARKCL');
    const mathRows = [...new Set(mathEscape.map(span => span.origin[1]))].sort((a, b) => a - b);
    assert.ok(mathRows.length >= 2);
    assert.ok(spanWith(mathEscape, 'a', 'CMMI9'));
    assert.ok(spanWith(mathEscape, 'b', 'CMMI9'));
    assert.ok(spanWith(mathEscape, 'note', 'LMMono10-Italic'));
    assert.ok(spanWith(mathEscape, 'z', 'CMMI9'));
    assert.ok(!mathEscape.some(span => span.text.includes('$')));

    const texcl = region(result.spans, 'MARKCL', 'MARKLIT');
    const clRows = [...new Set(texcl.map(span => span.origin[1]))].sort((a, b) => a - b);
    const commentHash = texcl.find(span => span.text === '#');
    assert.ok(commentHash?.font.includes('LMMono10-Italic'), 'comment delimiter keeps comment style');
    const commentWord = spanWith(texcl, 'comment', 'LMMono9-Regular');
    assert.ok(commentWord, 'texcl \\upshape comment text is upright');
    assert.ok(spanWith(texcl, 'x', 'CMMI9'));
    assert.ok(spanWith(texcl, '2', 'CMR6'));
    assert.ok(spanWith(texcl, '中文', 'FandolFang-Regular'));
    const print = spanWith(texcl, 'print', 'LMMonoLt10-Bold');
    assert.ok(print, 'texcl applies to comment lines only; code stays highlighted');

    const literate = region(result.spans, 'MARKLIT', 'MARKMATHCJK');
    assert.ok(literate.some(span => span.font.includes('CMSY9') && span.text.includes('\u2264')));
    assert.ok(literate.some(span => span.font.includes('CMSY9') && span.text.includes('\u2265')));
    assert.ok(literate.some(span => span.font.includes('CMSY9') && span.text.includes('\u2190')));
    const litText = literate.map(span => span.text).join('');
    assert.ok(!litText.includes('<=') && !litText.includes('>=') && !litText.includes(':='),
      'literate replacements do not print source sequences');

    const mathCjk = region(result.spans, 'MARKMATHCJK', null);
    assert.ok(spanWith(mathCjk, '中文', 'FandolFang-Regular'));
    assert.ok(spanWith(mathCjk, 'x', 'CMMI9'));
    assert.ok(spanWith(mathCjk, '2', 'CMR6') || spanWith(mathCjk, 'mixed', 'LMMono9-Regular'));
    assert.ok(spanWith(mathCjk, 'mixed', 'LMMono9-Regular'));
    assert.ok(spanWith(mathCjk, 'Latin', 'LMMono9-Regular'));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('direct CJK in lstlisting records real XeLaTeX missing-glyph diagnostics without source loss', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step4-cjk-'));
  try {
    const result = compile(root, 'cjk', 'listings-step4-cjk-direct.tex');
    assert.match(result.log, /Missing character: There is no/);
    assert.match(result.log, /U\+4E2D/);
    assert.match(result.log, /U\+6587/);
    const text = result.spans.map(span => span.text).join('');
    assert.ok(text.includes('mixed') && text.includes('Latin') && text.includes('123'),
      'Latin fallback still typesets');
    assert.equal(text.includes('中文'), false, 'native XeLaTeX does not silently typeset direct CJK');
    assert.equal(readFileSync(join(root, 'cjk.tex'), 'utf8'), result.source,
      'failure preserves the same source bytes');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
