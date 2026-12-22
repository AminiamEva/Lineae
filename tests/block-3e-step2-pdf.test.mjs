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
                    'origin': [round(span['origin'][0], 3), round(span['origin'][1], 3)],
                    'bbox': [round(x, 3) for x in span['bbox']],
                    'chars': chars,
                })
    pages.append({'width': page.rect.width, 'height': page.rect.height, 'spans': spans})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;

function compile(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), probeSource);
  const pdf = JSON.parse(run('python', ['probe.py', root, name], root));
  const fonts = run('pdffonts', [join(root, `${name}.pdf`)], root);
  const spans = pdf.pages.flatMap(page => page.spans);
  return {name, log, fonts, spans, pages: pdf.pages};
}

const near = (actual, expected, tolerance, label) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, got ${actual}`);
const baselineDelta = 12 * 72 / 72.27;
const spansWith = (result, needle, font = null) =>
  result.spans.filter(span => span.text.includes(needle) && (!font || span.font.includes(font)));
const spanWith = (result, needle, font = null) => spansWith(result, needle, font)[0];
const charOf = (span, char) => span.chars.find(ch => ch.c === char.codePointAt(0));
function textAtBaseline(result, y, tolerance = 0.6) {
  return result.spans
    .filter(span => Math.abs(span.origin[1] - y) <= tolerance)
    .sort((left, right) => left.bbox[0] - right.bbox[0])
    .map(span => span.text).join('');
}

test('real XeLaTeX PDF aligns verbatim/verbatim* spaces, baselines, overfull lines, alltt fonts and math', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-3e-step2-pdf-'));
  const longToken = 'LONGOVERFULL_' + '0123456789'.repeat(12);
  const source = [
    '\\documentclass{article}',
    '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}',
    '\\usepackage{alltt}',
    '\\begin{document}',
    '\\begin{verbatim}',
    '  lead  two\ttrail  ',
    'line2',
    '',
    'line4',
    "$(x)$ % \\alpha 'q' `g`",
    '中文 English mixed 123',
    longToken,
    '\\end{verbatim}',
    '\\begin{verbatim*}',
    '  a  b\tc  ',
    'starline',
    '',
    'starlast',
    '\\end{verbatim*}',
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
  try {
    const main = compile(root, 'main', source);
    assert.match(main.log, /Overfull \\hbox/, 'long verbatim line is overfull instead of wrapped');
    for (const font of ['LMMono10-Regular', 'LMMonoLt10-Bold',
      'LMMono12-Regular', 'LMMono10-Italic', 'LMRoman10-Regular', 'CMMI10', 'CMR10', 'Fandol']) {
      assert.ok(main.fonts.includes(font), `pdffonts has ${font}:\n${main.fonts}`);
    }

    const lead = spansWith(main, 'lead', 'LMMono10-Regular')[0];
    const line2 = spansWith(main, 'line2', 'LMMono10-Regular')[0];
    const line4 = spanWith(main, 'line4', 'LMMono10-Regular');
    const mixed = spanWith(main, 'mixed', 'LMMono10-Regular');
    const long = spanWith(main, 'LONGOVERFULL', 'LMMono10-Regular');
    assert.ok(lead && line2 && line4 && mixed && long, 'verbatim spans extracted');
    near(line2.origin[1] - lead.origin[1], baselineDelta, 0.08, 'verbatim line baseline');
    near(line4.origin[1] - line2.origin[1], 2 * baselineDelta, 0.08, 'verbatim blank line baseline');
    near(mixed.origin[1] - line4.origin[1], 2 * baselineDelta, 0.08, 'verbatim following lines baseline');
    const margin = line2.chars[0].origin[0];
    const advance = lead.chars[1].origin[0] - lead.chars[0].origin[0];
    near(lead.chars[0].origin[0] - margin, 2 * advance, 0.2, 'two leading spaces position');
    const two = spansWith(main, 'two', 'LMMono10-Regular')[0];
    const o = two && charOf(two, 'o');
    const trail = spanWith(main, 'trail', 'LMMono10-Regular');
    assert.ok(o && trail);
    near(trail.chars[0].origin[0] - (o.origin[0] + advance), advance, 0.2, 'tab becomes one space cell');
    assert.ok(!lead.text.endsWith(' '), 'verbatim trailing spaces discarded');
    const longSpans = main.spans.filter(span => Math.abs(span.origin[1] - long.origin[1]) < 0.5)
      .sort((left, right) => left.bbox[0] - right.bbox[0]);
    const longRight = Math.max(...longSpans.map(span => span.bbox[2]));
    assert.ok(longRight > 500, `overfull line extends past text column: ${longRight}`);
    const longText = longSpans.map(span => span.text).join('');
    assert.ok(longToken.startsWith(longText) && longText.length > 60, 'long token stays on one line past the column');

    const starLineSpan = spanWith(main, 'starline', 'LMMono10-Regular');
    const starLastSpan = spanWith(main, 'starlast', 'LMMono10-Regular');
    assert.ok(starLineSpan && starLastSpan, 'verbatim* lines extracted');
    near(starLastSpan.origin[1] - starLineSpan.origin[1], 2 * baselineDelta, 0.08, 'verbatim* blank line baseline');
    const visibleSpace = main.spans.find(span => span.chars.some(ch => ch.c === 0x2423));
    assert.ok(visibleSpace, 'verbatim* emits U+2423 visible-space glyphs');
    assert.ok(['LMMono10-Regular', 'CMTT10'].some(font => visibleSpace.font.includes(font)),
      `visible space font: ${visibleSpace.font}`);
    const starText = textAtBaseline(main, visibleSpace.origin[1]);
    assert.ok(starText.includes('␣␣a␣␣b c'), `xeCJK keeps tab as a normal space: ${JSON.stringify(starText)}`);
    assert.ok(!starText.endsWith('␣'), 'verbatim* trailing spaces discarded');
    const visibleChars = main.spans.filter(span => span.chars.some(ch => ch.c === 0x2423))
      .flatMap(span => span.chars.filter(ch => ch.c === 0x2423));
    assert.equal(visibleChars.length, 4, 'xeCJK leading and internal spaces are visible');
    near(visibleChars[1].origin[0] - visibleChars[0].origin[0], advance, 0.2, 'visible space advance');

    const allttLead = spansWith(main, 'lead', 'LMMono10-Regular')[1];
    const allttLine2 = spansWith(main, 'line2', 'LMMono10-Regular')[1];
    const allttBold = spanWith(main, 'bold', 'LMMonoLt10-Bold');
    const allttBig = spanWith(main, 'big', 'LMMono12-Regular');
    const allttIt = spanWith(main, 'it', 'LMMono10-Italic');
    const allttRm = spanWith(main, 'rm', 'LMRoman10-Regular');
    const allttTt = main.spans.find(span => span.text === 'tt' && span.font.includes('LMMono10-Regular'));
    const dollar = spanWith(main, '$dollar$', 'LMMono10-Regular');
    const percent = spanWith(main, '50%', 'LMMono10-Regular');
    assert.ok(allttLead && allttLine2 && allttBold && allttBig && allttIt && allttRm && allttTt && dollar && percent,
      'alltt spans extracted');
    near(allttLead.chars[0].origin[0] - margin, 2 * advance, 0.2, 'alltt leading spaces position');
    near(allttLine2.origin[1] - allttLead.origin[1], baselineDelta, 0.08, 'alltt line baseline');
    near(allttBold.origin[1] - allttLine2.origin[1], 2 * baselineDelta, 0.08, 'alltt blank line baseline');
    near(allttBig.origin[1], allttBold.origin[1], 0.2, 'alltt large font shares line baseline');
    near(allttBig.size, 11.96, 0.06, 'alltt \\large size');
    near(allttBold.size, 9.96, 0.06, 'alltt body size');
    assert.ok(dollar.text.includes('$dollar$') && percent.text.includes('50%'), 'alltt $ and % stay literal');
    assert.ok(spanWith(main, '中文', null), 'alltt Chinese text');
    assert.ok(spanWith(main, 'x', 'CMMI10') && spanWith(main, '2', 'CMR10'), 'alltt inline math spans');
    assert.ok(spanWith(main, 'y', 'CMMI10') && spanWith(main, '= 1', 'CMR10'), 'alltt display math spans');
    const display = spanWith(main, '= 1', 'CMR10');
    assert.ok(display.bbox[0] > 150, 'display math is centered in its box');
    assert.ok(main.fonts.includes('FandolFang'), 'CJK mono fallback font');

    const plainStar = compile(root, 'plainstar', [
      '\\documentclass{article}', '\\begin{document}', '\\begin{verbatim*}',
      '  a\tb', '\\end{verbatim*}', '\\end{document}', '',
    ].join('\n'));
    assert.ok(plainStar.fonts.includes('CMTT10'), 'plain XeLaTeX verbatim* uses cmtt10 visible spaces');
    const plainVisible = plainStar.spans.find(span => span.chars.some(ch => ch.c === 0x2423));
    assert.ok(plainVisible?.font.includes('CMTT10'));
    const plainStarText = plainStar.spans.map(span => span.text).join('');
    assert.ok(plainStarText.includes('␣␣a␣b'), `plain XeLaTeX visible tab: ${JSON.stringify(plainStarText)}`);

    const noUpquote = compile(root, 'noup', [
      '\\documentclass{article}', '\\usepackage[T1]{fontenc}', '\\usepackage{lmodern}',
      '\\begin{document}', '\\begin{verbatim}', "'q' `g`", '\\end{verbatim}', '\\end{document}', '',
    ].join('\n'));
    const withUpquote = compile(root, 'up', [
      '\\documentclass{article}', '\\usepackage[T1]{fontenc}', '\\usepackage{lmodern}',
      '\\usepackage{upquote}',
      '\\begin{document}', '\\begin{verbatim}', "'q' `g`", '\\end{verbatim}', '\\end{document}', '',
    ].join('\n'));
    assert.ok(noUpquote.fonts.includes('LMMono10-Regular'));
    assert.ok(withUpquote.fonts.includes('LMMono10-Regular'));
    const curly = noUpquote.spans.map(span => span.text).join('');
    const straight = withUpquote.spans.map(span => span.text).join('');
    assert.ok(curly.includes('\u2019q\u2019 \u2018g\u2018'), `T1 verbatim default quote glyphs: ${curly}`);
    assert.ok(straight.includes("'q' `g`"), `upquote ASCII quote glyphs: ${straight}`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
