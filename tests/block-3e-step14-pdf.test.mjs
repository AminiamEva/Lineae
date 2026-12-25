import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {
  layoutLiteralLineBoxes, literalBoxProfile,
} from '../apps/web/src/typesetting/paragraph-layout.js';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const have = command => {
  try {
    if (/[\\/]/.test(command) || command.endsWith('.exe')) {
      execFileSync(command, ['-v'], {stdio: 'ignore'});
      return true;
    }
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'});
    return true;
  } catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skip = !have('xelatex') ? 'xelatex not available'
  : !have(popplerBinary('pdffonts')) ? 'pdffonts not available'
  : !have(pdftotextBinary()) ? 'pdftotext not available'
  : !havePyMuPDF() ? 'PyMuPDF not available' : false;
const env = {...process.env, PYTHONIOENCODING: 'utf-8'};
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000,
  maxBuffer: 32 * 1024 * 1024, env,
});
const fixture = name => readFileSync(new URL('./fixtures/xelatex-3e/' + name, import.meta.url), 'utf8');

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
                spans.append({
                    'text': ''.join(chr(ch['c']) for ch in chars),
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
    pages.append({
        'width': round(page.rect.width, 3), 'height': round(page.rect.height, 3),
        'text': page.get_text(), 'spans': spans, 'drawings': drawings,
    })
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=True))
`;

function compile(root, name, source, {passes = 1} = {}) {
  writeFileSync(join(root, `${name}.tex`), source);
  for (let pass = 0; pass < passes; pass++) {
    execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 180000,
      maxBuffer: 32 * 1024 * 1024, env,
    });
  }
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error\n${log.slice(-3000)}`);
  writeFileSync(join(root, 'probe.py'), probeSource);
  const pdf = JSON.parse(run('python', ['probe.py', root, name], root));
  const fonts = run(popplerBinary('pdffonts'), [join(root, `${name}.pdf`)], root);
  const bbox = run(pdftotextBinary(), ['-bbox-layout', join(root, `${name}.pdf`), '-'], root);
  const bboxPages = [...bbox.matchAll(/<page width="([\d.]+)" height="([\d.]+)">([\s\S]*?)<\/page>/g)].map(match => ({
    width: Number(match[1]), height: Number(match[2]),
    words: [...match[3].matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([\s\S]*?)<\/word>/g)]
      .map(word => ({text: word[5].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'"),
      xMin: Number(word[1]), yMin: Number(word[2]), xMax: Number(word[3]), yMax: Number(word[4])})),
  }));
  const pages = pdf.pages.map((page, index) => ({
    ...page,
    index,
    spans: page.spans.map(span => ({...span, page: index})),
  }));
  return {name, log, fonts, pages, spans: pages.flatMap(page => page.spans), bboxPages};
}
const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
const spanWith = (spans, needle, font = null) =>
  spans.find(span => span.text.includes(needle) && (!font || span.font?.includes(font)));
const spansWith = (spans, needle, font = null) =>
  spans.filter(span => span.text.includes(needle) && (!font || span.font?.includes(font)));
const horizontalRules = (source, minWidth = 200) => (Array.isArray(source) ? source : source.drawings).filter(drawing =>
  drawing.rect[2] - drawing.rect[0] >= minWidth && Math.abs(drawing.rect[3] - drawing.rect[1]) <= 0.5 &&
  drawing.width <= 2 && !drawing.fill);
const verticalRules = drawings => drawings.filter(drawing =>
  drawing.rect[3] - drawing.rect[1] > 2 && drawing.rect[2] - drawing.rect[0] <= 1.5);
const modelNodes = source => {
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  return parsed.blocks.flatMap(block => importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
};
const lineBoxOf = (node, preamble = '\\documentclass{article}\n', extra = {}) => {
  const profile = literalBoxProfile(node, {preamble, paragraphIndent: '15pt',
    literal: {quoteGlyphs: {"'": "'", '`': '`'}, visibleSpace: '\u2423', visibleTab: true}});
  return {profile, box: layoutLiteralLineBoxes(profile, {lineWidthPx: 450, ...extra})};
};
const assertBboxMatchesPdf = (result, pageIndex, text) => {
  const page = result.pages[pageIndex];
  const word = result.bboxPages[pageIndex]?.words.find(entry => entry.text.includes(text));
  assert.ok(word, `pdftotext word ${text} on page ${pageIndex + 1}`);
  const span = page.spans.find(entry => entry.text.includes(text));
  assert.ok(span, `PyMuPDF span ${text} on page ${pageIndex + 1}`);
  near(span.origin[0], word.xMin, 1.5, `${text} xMin pdf tools`);
  near(span.origin[1], word.yMax, 2.5, `${text} baseline bbox`);
};

test('real XeLaTeX literal line boxes match fonts, baselines, x/y, colors, rules, numbers, captions and pagination', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step14-literals-'));
  try {
    const listing = compile(root, 'listing', fixture('listings-step4-layout.tex'));
    assert.ok(listing.pages.length >= 4, `listing pages ${listing.pages.length}`);
    assert.match(listing.log, /Overfull \\hbox/);
    for (const font of ['LMMono9-Regular', 'LMRoman10-Regular', 'LMRoman5-Regular',
      'CMMI5', 'CMSY5', 'FandolFang-Regular']) {
      assert.ok(listing.fonts.includes(font) || listing.spans.some(span => span.font?.includes(font)),
        `listing font ${font}`);
    }
    const listingNodes = modelNodes(fixture('listings-step4-layout.tex'));
    const bottomNode = listingNodes.find(node => node.type === 'codeBlock' && node.attrs.caption === 'Bottom caption');
    const {box: bottomBox} = lineBoxOf(bottomNode, fixture('listings-step4-layout.tex'), {captionNumber: 1});
    assert.equal(bottomBox.caption.position, 'bottom');
    assert.deepEqual(bottomBox.lines.map(line => line.visibleNumber), [98, null, 100, null]);
    const numberSpans = listing.spans.filter(span => ['98', '100'].includes(span.text));
    assert.deepEqual(numberSpans.map(span => span.text), ['98', '100']);
    assert.ok(numberSpans.every(span => span.color === '#c80000'));
    assert.ok(numberSpans.every(span => span.font.includes('LMRoman5-Regular')));
    const alpha = spanWith(listing.spans, 'alpha', 'LMMono9-Regular');
    const caption = listing.spans.find(span => span.text.includes('Bottom') && span.font?.includes('LMRoman10-Regular'));
    assert.ok(alpha && caption);
    assert.ok(caption.origin[1] > alpha.origin[1], 'bottom caption sits below the listing body');
    const crossPages = listing.pages.filter(page =>
      page.spans.some(span => ['line01', 'line60'].some(word => span.text.includes(word))));
    assert.equal(crossPages.length, 2);
    const firstCross = crossPages.find(page => page.spans.some(span => span.text.includes('line01')));
    const lastCross = crossPages.find(page => page.spans.some(span => span.text.includes('line60')));
    assert.ok(spanWith(firstCross.spans, 'line48', 'LMMono9-Regular'));
    assert.ok(!spanWith(firstCross.spans, 'line49', 'LMMono9-Regular'));
    assert.ok(spanWith(lastCross.spans, 'line49', 'LMMono9-Regular'));
    assert.ok(!spanWith(lastCross.spans, 'line48', 'LMMono9-Regular'));
    const crossNode = listingNodes.find(node => node.type === 'codeBlock' && node.content?.[0]?.text?.includes('line01'));
    const {box: crossBox} = lineBoxOf(crossNode, fixture('listings-step4-layout.tex'));
    assert.equal(crossBox.lines.length, 60);
    assert.deepEqual(crossBox.lines.map(line => line.visibleNumber), Array.from({length: 60}, (_, index) => index + 1));
    assert.ok(firstCross.drawings.some(drawing => drawing.rect[2] - drawing.rect[0] <= 2 &&
      drawing.rect[3] - drawing.rect[1] > 5), 'vertical frame rule on first fragment');
    assert.ok(lastCross.drawings.some(drawing => drawing.rect[2] - drawing.rect[0] <= 2 &&
      drawing.rect[3] - drawing.rect[1] > 5), 'vertical frame rule on continuation fragment');
    assert.equal(horizontalRules(firstCross).length, 1, 'top rule only on first fragment');
    assert.equal(horizontalRules(lastCross).length, 1, 'bottom rule only on final fragment');
    const bg = drawing => drawing.fill && drawing.fill.some(value => Math.abs(value - 0.933) < 0.02);
    assert.ok(firstCross.drawings.some(bg) && lastCross.drawings.some(bg), 'background on both fragments');
    assertBboxMatchesPdf(listing, 0, 'MARKTAB');
    assertBboxMatchesPdf(listing, 1, 'MARKCJK');

    const fancySource = fixture('fancyvrb-step5-verbatim.tex');
    const fancy = compile(root, 'fancy', fancySource);
    assert.equal(fancy.pages.length, 1);
    for (const font of ['LMMono10-Regular', 'LMRoman10-Regular', 'LMRoman5-Regular',
      'CMSY5', 'CMSY7', 'FandolFang-Regular']) {
      assert.ok(fancy.fonts.includes(font) || fancy.spans.some(span => span.font?.includes(font)),
        `fancyvrb font ${font}`);
    }
    const markV = fancy.pages[0].spans.filter(span => span.origin[1] > 145 && span.origin[1] < 160);
    const a = markV.find(span => span.text === 'a');
    const b = markV.find(span => span.text === 'b');
    const c = markV.find(span => span.text === 'c');
    const second = spanWith(fancy.spans, 'second', 'LMMono10-Regular');
    assert.ok(a && b && c && second);
    const advance = second.chars[1].origin[0] - second.chars[0].origin[0];
    near(b.origin[0] - a.origin[0], 5 * advance, 0.6, 'fixed tab stop');
    near(second.origin[1] - a.origin[1], 12 * 72 / 72.27, 0.2, 'Verbatim baseline skip');
    const frameRegion = fancy.pages[0].drawings.filter(drawing =>
      drawing.rect[1] >= 405 && drawing.rect[3] <= 452);
    assert.equal(horizontalRules(frameRegion).length, 2);
    assert.ok(verticalRules(frameRegion).length >= 4);
    const frameLeft = Math.min(...horizontalRules(frameRegion).map(drawing => drawing.rect[0]));
    const aa = spanWith(fancy.spans, 'AA', 'LMMono10-Regular');
    assert.ok(aa);
    near(aa.origin[0] - frameLeft, (1.2 + 4) * 72 / 72.29, 0.4, 'frame inset includes framerule and framesep');
    const rightNumbers = fancy.spans.filter(span => ['11', '13'].includes(span.text));
    assert.deepEqual(rightNumbers.map(span => span.text), ['11', '13']);
    assert.ok(rightNumbers.every(span => span.font.includes('LMRoman5-Regular')));
    assertBboxMatchesPdf(fancy, 0, 'MARKV');
    assertBboxMatchesPdf(fancy, 0, 'AA');

    const boxSource = fixture('fancyvrb-step5-box.tex');
    const boxResult = compile(root, 'box', boxSource);
    assert.equal(boxResult.pages.length, 2);
    assert.match(boxResult.log, /Overfull \\hbox/);
    const page2BoxLines = boxResult.pages[1].spans.filter(span => /^B[1-6]$/.test(span.text) &&
      span.font?.includes('LMMono10-Regular'));
    assert.deepEqual(page2BoxLines.map(span => span.text).sort(), ['B1', 'B2', 'B3', 'B4', 'B5', 'B6']);
    assert.equal(boxResult.pages[0].spans.some(span => /^B[1-6]$/.test(span.text)), false);
    assert.ok(boxResult.bboxPages[1].words.some(word => word.text === 'B1'));
    const boxNode = modelNodes(boxSource).find(node => node.type === 'codeBlock' &&
      node.attrs.listingProfile?.literalType === 'BVerbatim');
    const {box: bverbatimBox} = lineBoxOf(boxNode, boxSource);
    assert.equal(bverbatimBox.atomic, true);
    assert.equal(bverbatimBox.lines.length, 2);
    near(bverbatimBox.heightPx, 2 * 12 * 96 / 72.27, 0.02, 'BVerbatim box height');

    const mixedSource = [
      '\\documentclass{article}',
      '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}',
      '\\usepackage{alltt}',
      '\\begin{document}',
      '\\begin{verbatim}',
      '  lead  two\ttrail  ',
      'line2',
      '',
      '中文 English mixed 123',
      'LONGOVERFULL_' + '0123456789'.repeat(12),
      '\\end{verbatim}',
      '',
      '\\begin{verbatim*}',
      '  a  b\tc  ',
      'starline',
      '',
      'starlast',
      '\\end{verbatim*}',
      '',
      '\\begin{alltt}',
      '  lead  two\ttrail  ',
      'line2',
      '',
      '  {\\textbf{bold  bold}} {\\large big} {\\itshape it} \\textrm{rm} \\texttt{tt}',
      '\\(x^2\\) and \\[y=1\\]',
      '$dollar$ 50% 中文 mixed Latin 123',
      '\\end{alltt}',
      '\\end{document}',
      '',
    ].join('\n');
    const mixed = compile(root, 'mixed', mixedSource);
    assert.match(mixed.log, /Overfull \\hbox/);
    for (const font of ['LMMono10-Regular', 'LMMonoLt10-Bold', 'LMMono12-Regular',
      'LMMono10-Italic', 'LMRoman10-Regular', 'FandolFang-Regular']) {
      assert.ok(mixed.fonts.includes(font) || mixed.spans.some(span => span.font?.includes(font)),
        `mixed literal font ${font}`);
    }
    const lead = spansWith(mixed.spans, 'lead', 'LMMono10-Regular')[0];
    const line2 = spansWith(mixed.spans, 'line2', 'LMMono10-Regular')[0];
    const mixedWord = spanWith(mixed.spans, 'mixed', 'LMMono10-Regular');
    const long = spanWith(mixed.spans, 'LONGOVERFULL', 'LMMono10-Regular');
    assert.ok(lead && line2 && mixedWord && long);
    near(line2.origin[1] - lead.origin[1], 12 * 72 / 72.27, 0.1, 'verbatim baseline');
    near(mixedWord.origin[1] - lead.origin[1], 3 * 12 * 72 / 72.27, 0.1, 'verbatim blank line baseline');
    assert.ok(long.bbox[2] > 500, 'overfull verbatim line remains on one line');
    const starLine = spanWith(mixed.spans, 'starline', 'LMMono10-Regular');
    const starLast = spanWith(mixed.spans, 'starlast', 'LMMono10-Regular');
    assert.ok(starLine && starLast);
    near(starLast.origin[1] - starLine.origin[1], 2 * 12 * 72 / 72.27, 0.1, 'verbatim* baseline');
    assert.ok(mixed.spans.some(span => span.chars.some(ch => ch.c === 0x2423)), 'verbatim* visible space glyphs');
    const allttBold = spanWith(mixed.spans, 'bold', 'LMMonoLt10-Bold');
    const allttBig = spanWith(mixed.spans, 'big', 'LMMono12-Regular');
    const allttDollar = spanWith(mixed.spans, '$dollar$', 'LMMono10-Regular');
    assert.ok(allttBold && allttBig && allttDollar);
    near(allttBig.size, 11.96, 0.1, 'alltt large size');
    assert.ok(spanWith(mixed.spans, 'x', 'CMMI10') && spanWith(mixed.spans, '= 1', 'CMR10'),
      'alltt math escape spans');
    assertBboxMatchesPdf(mixed, 0, '中文');
    assertBboxMatchesPdf(mixed, 0, 'LONGOVERFULL');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('real XeLaTeX algorithm objects match line boxes, indentation, numbers, rules, captions, float pages and two columns', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step14-algorithms-'));
  try {
    const algorithmSource = fixture('algorithm-step7.tex');
    const algorithm = compile(root, 'algorithm', algorithmSource, {passes: 3});
    assert.equal(algorithm.pages.length, 3);
    assert.ok(algorithm.pages[2].text.includes('Float page algorithm'));
    assert.match(algorithm.pages[2].text, /Algorithm\s+4/);
    const rules = horizontalRules(algorithm.pages[0]);
    assert.ok(rules.length >= 6, `algorithm rules ${rules.length}`);
    const firstTop = rules[0], firstCaption = rules[1], firstBottom = rules[2];
    near(firstTop.rect[2] - firstTop.rect[0], 470.27, 1, 'algorithm rule width');
    near(firstTop.width, 0.8, 0.05, 'algorithm top rule width');
    near(firstCaption.width, 0.4, 0.05, 'algorithm caption separator width');
    near(firstBottom.width, 0.4, 0.05, 'algorithm bottom rule width');
    const captionLabel = algorithm.spans.find(span => span.text.trim() === 'Algorithm' &&
      /Bold|bx/i.test(span.font ?? ''));
    assert.ok(captionLabel, 'algorithm caption label bold');
    const captionChinese = algorithm.spans.find(span => span.text.includes('中文题注'));
    assert.ok(captionChinese && /Fandol|Song/i.test(captionChinese.font));
    assert.ok(captionChinese.origin[1] > firstTop.rect[1] && captionChinese.origin[1] < firstCaption.rect[1]);
    const bodyRows = algorithm.pages[0].spans.filter(span =>
      span.origin[1] > firstCaption.rect[1] && span.origin[1] < firstBottom.rect[1] && span.size >= 9.5)
      .map(span => span.origin[1]);
    const rowYs = [...new Set(bodyRows.map(y => Math.round(y * 100) / 100))].sort((a, b) => a - b);
    assert.ok(rowYs.length >= 10);
    for (let index = 1; index < rowYs.length; index++)
      near(rowYs[index] - rowYs[index - 1], 12 * 72 / 72.27, 0.3, 'algorithm body baseline');
    const numbers = algorithm.spans.filter(span => /^\d+:$/.test(span.text) &&
      span.font.includes('LMRoman8-Regular'));
    assert.ok(numbers.length >= 8);
    assertBboxMatchesPdf(algorithm, 0, 'Require:');
    assertBboxMatchesPdf(algorithm, 2, 'Float');

    const twoColumn = compile(root, 'twocol', fixture('algorithm-step7-twocol.tex'), {passes: 3});
    assert.ok(twoColumn.pages.some(page => page.text.includes('Single column algorithm')));
    assert.ok(twoColumn.pages.some(page => page.text.includes('Double column algorithm')));
    const wideRule = twoColumn.pages.flatMap(page => horizontalRules(page, 200))
      .sort((left, right) => (right.rect[2] - right.rect[0]) - (left.rect[2] - left.rect[0]))[0];
    assert.ok(wideRule, 'wide algorithm float rule');
    assert.ok(wideRule.rect[2] - wideRule.rect[0] > 350, 'algorithm* spans the text width');

    const twoESource = fixture('algorithm2e-p350.tex');
    const twoE = compile(root, 'twoe', twoESource);
    const twoERules = horizontalRules(twoE.pages[0]);
    assert.equal(twoERules.length, 3, 'algorithm2e ruled rules');
    assert.ok(twoERules.every(rule => Math.abs(rule.width - 0.8) < 0.05));
    const blockLeft = twoERules[0].rect[0];
    const data = spanWith(twoE.spans, 'Data:', 'LMRoman10-Bold');
    const ifWord = spanWith(twoE.spans, 'if', 'LMRoman10-Bold');
    const forWord = spanWith(twoE.spans, 'for', 'LMRoman10-Bold');
    const functionWord = spanWith(twoE.spans, 'Function', 'LMRoman10-Bold');
    assert.ok(data && ifWord && forWord && functionWord);
    near(data.origin[0] - blockLeft, 14.9, 0.7, 'algorithm2e base indent');
    near(ifWord.origin[0] - blockLeft, 14.9, 0.7, 'algorithm2e depth 0 keyword');
    near(forWord.origin[0] - blockLeft, 30.3, 0.8, 'algorithm2e depth 1 keyword');
    near(functionWord.origin[0] - blockLeft, 45.6, 0.9, 'algorithm2e depth 2 keyword');
    const lineNumbers = twoE.spans.filter(span => /^\d+$/.test(span.text) &&
      span.font.includes('LMRoman7-Bold'));
    assert.ok(lineNumbers.length >= 10);
    assert.ok(lineNumbers.every(span => span.origin[0] - blockLeft > 0.5 && span.origin[0] - blockLeft < 10),
      'algorithm2e line numbers live in the left margin');
    const vertical = twoE.pages[0].drawings.filter(drawing =>
      drawing.rect[2] - drawing.rect[0] <= 1 && drawing.rect[3] - drawing.rect[1] > 2);
    const verticalXs = [...new Set(vertical.map(drawing => Math.round(drawing.rect[0] * 10) / 10))].sort((a, b) => a - b);
    assert.ok(verticalXs.length >= 3, 'algorithm2e nested vertical block lines');
    for (const [index, expected] of [20.1, 35.4, 50.8].entries())
      near(verticalXs[index] - blockLeft, expected, 1.5, `algorithm2e vertical rule ${index}`);
    const commentContinuation = twoE.spans.find(span => span.text.trim() === 'visual');
    const commentFirst = twoE.spans.find(span => span.text.trim() === '/*');
    assert.ok(commentFirst && commentContinuation);
    near(commentContinuation.origin[0] - commentFirst.origin[0], 15.7, 1.2, 'wrapped comment continuation indent');
    assertBboxMatchesPdf(twoE, 0, 'Data:');
    assertBboxMatchesPdf(twoE, 0, 'Function');

    const pseudoSource = fixture('algorithmic-p048.tex');
    const pseudo = compile(root, 'pseudo', pseudoSource);
    const pseudoLeft = Math.min(...horizontalRules(pseudo.pages[0]).map(rule => rule.rect[0]));
    const procedure = spanWith(pseudo.spans, 'procedure', 'LMRoman10-Bold');
    const require = spanWith(pseudo.spans, 'Require:', 'LMRoman10-Bold');
    const whileWord = spanWith(pseudo.spans, 'while', 'LMRoman10-Bold');
    const nested = pseudo.spans.find(span => span.text.trim() === 'ok' && span.font.includes('CMMI10'));
    assert.ok(procedure && require && whileWord);
    near(require.origin[0] - pseudoLeft, 0, 0.6, 'Require label starts at left margin');
    near(procedure.origin[0] - pseudoLeft, 16.9, 0.8, 'algorithmicx base leftmargin 1.7em');
    near(whileWord.origin[0] - pseudoLeft, 31.8, 1.0, 'algorithmicx nested leftmargin');
    const pseudoNumbers = pseudo.spans.filter(span => /^\d+:$/.test(span.text) &&
      span.font.includes('LMRoman8-Regular'));
    assert.ok(pseudoNumbers.length >= 20);
    assert.ok(pseudoNumbers.every(span => span.origin[0] - pseudoLeft > 0 && span.origin[0] - pseudoLeft < 12),
      'algorithmicx line numbers stay in the label box');
    assert.ok(spanWith(pseudo.spans, '中文', 'FandolSong-Regular'));
    assert.ok(spanWith(pseudo.spans, 'Compute', 'LMRomanCaps10-Regular'));
    const wrapped = pseudo.spans.filter(span => ['ical', 'lines', 'source', 'body'].includes(span.text.trim()))
      .sort((left, right) => left.origin[1] - right.origin[1]);
    assert.ok(wrapped.length >= 2, 'long algorithm statement wraps');
    const continuation = pseudo.spans.find(span => span.text.trim() === 'ical') ?? wrapped[0];
    near(continuation.origin[0] - pseudoLeft, 16.9, 1.2, 'wrapped algorithmic continuation baseline indent');
    assertBboxMatchesPdf(pseudo, 0, 'Euclid');
    assertBboxMatchesPdf(pseudo, 0, 'Require:');
    void nested;
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
