import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {inlinePackageConfiguration} from '../apps/web/latex/packages.mjs';
import {parseInline} from '../apps/web/latex/inline.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {paragraphParameters} from '../apps/web/src/typesetting/paragraph-parameters.mjs';
import {lettrineParshape} from '../apps/web/src/typesetting/paragraph-layout.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const roundTrip = source => {
  const nodes = importBlocks(source, {engine: 'xelatex'});
  return serialize({type: 'doc', content: nodes});
};

// ---------------------------------------------------------------------------
// Package options.

test('ragged2e keeps command and document modes distinct', () => {
  const plain = inlinePackageConfiguration('\\documentclass{article}\n\\usepackage{ragged2e}\n');
  assert.equal(plain.ragged2e.loaded, true);
  assert.equal(plain.ragged2e.document, false);
  assert.equal(plain.ragged2e.defaultAlign, null);
  assert.equal(plain.ragged2e.originalcommands, true);

  const global = inlinePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[document]{ragged2e}\n');
  assert.equal(global.ragged2e.document, true);
  assert.equal(global.ragged2e.defaultAlign, 'left');
  assert.equal(global.defaults.align, 'left');

  const redefined = inlinePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[newcommands,originalparameters]{ragged2e}\n');
  assert.equal(redefined.ragged2e.originalcommands, false);
  assert.equal(redefined.ragged2e.newparameters, false);
});

test('hyphenat, ulem, soul, embrac and lettrine preserve their option semantics', () => {
  const config = inlinePackageConfiguration([
    '\\documentclass{article}',
    '\\usepackage[none,htt]{hyphenat}',
    '\\usepackage[normalem]{ulem}',
    '\\usepackage{soul}',
    '\\usepackage[biblatex]{embrac}',
    '\\usepackage[lines=3,lhang=.2,nindent=1em]{lettrine}',
  ].join('\n'));
  assert.equal(config.hyphenat.none, true);
  assert.equal(config.hyphenat.htt, true);
  assert.equal(config.defaults.hyphenation, 'none');
  assert.equal(config.ulem.normalem, true);
  assert.equal(config.ulem.ulForEm, false);
  assert.equal(config.soul.loaded, true);
  assert.equal(config.embrac.biblatex, true);
  assert.deepEqual(config.embrac.brackets['['], {inner: 0.04, outer: 0});
  assert.equal(config.lettrine.defaults.lines, 3);
  assert.equal(config.lettrine.defaults.lhang, 0.2);
  assert.equal(config.lettrine.defaults.nindent, '1em');

  const bare = inlinePackageConfiguration(
    '\\documentclass{article}\n\\usepackage{ulem}\n\\usepackage{embrac}\n');
  assert.equal(bare.ulem.normalem, false);
  assert.equal(bare.ulem.ulForEm, true);
  assert.equal(bare.embrac.biblatex, false);
});

test('paragraphParameters carries the global ragged and hyphenation defaults', () => {
  const params = paragraphParameters([
    '\\documentclass{article}',
    '\\usepackage[document]{ragged2e}',
    '\\usepackage[none]{hyphenat}',
    '\\usepackage[normalem]{ulem}',
  ].join('\n'), null, true);
  assert.equal(params.defaultAlign, 'left');
  assert.equal(params.hyphenationDisabled, true);
  assert.equal(params.inlinePackages.ulem.normalem, true);
  assert.equal(params.inlinePackages.ragged2e.document, true);
});

// ---------------------------------------------------------------------------
// Inline parsing and source round-trip.

test('hyphenat commands keep their source spelling and break semantics', () => {
  assert.equal(roundTrip(String.raw`a\hyp{}b`), 'a\\hyp{}b\n\n');
  assert.equal(roundTrip(String.raw`\nohyphens{internationalization}`),
    '\\nohyphens{internationalization}\n\n');
  assert.equal(roundTrip(String.raw`\textnhtt{long-identifier}`),
    '\\textnhtt{long-identifier}\n\n');
  const [hyphen] = parseInline(String.raw`\hyp{}`);
  assert.equal(hyphen.latexStyle.command, 'hyp');
  assert.deepEqual(hyphen.children, ['-']);
  const no = parseInline(String.raw`\nohyphens{word}`)[0];
  assert.equal(no.latexStyle.noHyphenate, true);
});

test('ulem, soul, embrac and lettrine commands parse into source-backed marks', () => {
  const cases = [
    [String.raw`\uline{word}`, '\\uline{word}'],
    [String.raw`\uuline{word}`, '\\uuline{word}'],
    [String.raw`\uwave{word}`, '\\uwave{word}'],
    [String.raw`\dashuline{word}`, '\\dashuline{word}'],
    [String.raw`\dotuline{word}`, '\\dotuline{word}'],
    [String.raw`\sout{word}`, '\\sout{word}'],
    [String.raw`\hl{word}`, '\\hl{word}'],
    [String.raw`\st{word}`, '\\st{word}'],
    [String.raw`\ul{word}`, '\\ul{word}'],
    [String.raw`\so{word}`, '\\so{word}'],
    [String.raw`\caps{word}`, '\\caps{word}'],
    [String.raw`\embparen{word}`, '\\embparen{word}'],
    [String.raw`\embbracket{word}`, '\\embbracket{word}'],
    [String.raw`\lettrine[lines=2]{D}{rop cap}`, '\\lettrine[lines=2]{D}{rop cap}'],
  ];
  for (const [source, expected] of cases) assert.equal(roundTrip(source), expected + '\n\n', source);
  const [soul] = parseInline(String.raw`\so{word}`);
  assert.deepEqual(soul.latexStyle.letterSpacing, {letter: 0.25, inner: 0.65, outer: 0.55});
  const [lettrine, following] = parseInline(String.raw`\lettrine[lines=3,lhang=.2]{D}{rop cap} Text`);
  assert.equal(lettrine.latexStyle.lettrine.initial, 'D');
  assert.equal(lettrine.latexStyle.lettrine.options.lines, 3);
  assert.equal(lettrine.latexStyle.lettrine.options.lhang, 0.2);
  assert.deepEqual(lettrine.children, ['rop cap']);
  assert.equal(following, ' Text');
});

test('ulem default redefines emphasis only when the caller supplies the option', () => {
  const [normal] = parseInline(String.raw`\emph{word}`);
  assert.equal(normal.tag, 'em');
  const [bare] = parseInline(String.raw`\emph{word}`, 0, {ulem: 'ulforem'});
  assert.equal(bare.latexStyle.ulforem, true);
  assert.equal(bare.children[0].tag, 'u');
  const imported = importBlocks(String.raw`\emph{word}`, {engine: 'xelatex'})[0];
  assert.equal(imported.type, 'paragraph');
  assert.ok(imported.content[0].marks.some(mark => mark.type === 'italic'));
});

test('alignment declarations stay editable inside a paragraph', () => {
  assert.equal(roundTrip(String.raw`\RaggedRight some words`),
    '\\RaggedRight some words\n\n');
  const [centered] = parseInline(String.raw`\Centering text`);
  assert.equal(centered.latexStyle.align, 'center');
  const [flush] = parseInline(String.raw`\FlushRight text`);
  assert.equal(flush.latexStyle.align, 'right');
});

// ---------------------------------------------------------------------------
// lettrine parshape.

test('lettrine parshape indents the dropped lines and returns to full measure', () => {
  const measure = (text, style) => (text?.length ?? 0) * (Number.parseFloat(style.fontSize) || 16) * .5;
  const shape = lettrineParshape({initial: 'D', options: {lines: 3, nindent: '1em', slope: '1em'}},
    {lines: 2, nindent: '.5em', findent: '0pt', slope: '0pt'},
    {measure, font: {fontFamily: 'x', fontWeight: '400'}, em: 16, baseline: 19.2});
  assert.equal(shape.shaped, 4);
  assert.ok(shape.indentAt(0) > 0);
  assert.ok(shape.indentAt(1) > shape.indentAt(0));
  assert.ok(shape.indentAt(2) > shape.indentAt(1));
  assert.equal(shape.indentAt(3), 0);
  assert.ok(shape.widthAt(400, 1) < 400);
  assert.equal(shape.widthAt(400, 3), 400);
});

// ---------------------------------------------------------------------------
// Source round-trip and local edits.

test('a document with all step-11 commands is a canonical fixed point', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage[document]{ragged2e}',
    '\\usepackage[none]{hyphenat}',
    '\\usepackage[normalem]{ulem}',
    '\\usepackage{soul}',
    '\\usepackage[biblatex]{embrac}',
    '\\usepackage{lettrine}',
    '\\begin{document}',
    '\\RaggedRight A paragraph with \\uline{underlined words}, \\hyp{} break, \\hl{highlight}, and $a+b$ math.',
    '',
    '\\lettrine[lines=2]{D}{rop cap text} follows.',
    '\\end{document}',
    '',
  ].join('\n');
  const canonical = source => {
    const parsed = parseDocument(source);
    return exportDocument(parsed, serialize({type: 'doc', content:
      parsed.blocks.flatMap(block => importBlocks(block, {engine: 'xelatex'}))}));
  };
  const once = canonical(source);
  assert.equal(canonical(once), once);
});

test('text and formula edits patch only their own range inside decorated paragraphs', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage[normalem]{ulem}',
    '\\usepackage{soul}',
    '\\begin{document}',
    'A paragraph with \\uline{underlined words}, \\hyp{} break, \\hl{highlight}, and $a+b$ math.',
    '\\end{document}',
    '',
  ].join('\n');
  const nodes = parseDocument(source).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex'}));
  const before = {type: 'doc', content: nodes};
  const projection = sourceProjection(source, before);
  const find = (value, type) => {
    for (const node of value.content ?? []) {
      if (node.type === type) return node;
      const found = find(node, type); if (found) return found;
    }
    return null;
  };
  const textAfter = structuredClone(before);
  find(textAfter, 'text').text = 'B paragraph with ';
  assert.deepEqual(richSourceChanges(projection, textAfter),
    [{from: source.indexOf('A paragraph'), to: source.indexOf('A paragraph') + 1, insert: 'B'}]);
  const mathAfter = structuredClone(before);
  find(mathAfter, 'math').attrs.latex = 'a-b';
  assert.deepEqual(richSourceChanges(projection, mathAfter), [{
    from: source.indexOf('a+b') + 1, to: source.indexOf('a+b') + 2, insert: '-'}]);
});

// ---------------------------------------------------------------------------
// Real XeLaTeX PDF gate.

const have = (command, args = ['--version']) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; } catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const PDF_READY = have('xelatex') && have('kpsewhich') && havePyMuPDF();
const pdfSkip = !PDF_READY ? 'xelatex/kpsewhich/PyMuPDF not available' : false;
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024});

const PROBE = String.raw`
import json, os, sys
import pymupdf
sys.stdout.reconfigure(encoding='utf-8')
root, name = sys.argv[1], sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    lines = []
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            text = ''.join(span.get('text', '') for span in line.get('spans', []))
            if not text.strip():
                continue
            lines.append({'text': text, 'x0': line['bbox'][0], 'x1': line['bbox'][2],
                          'y0': line['bbox'][1], 'y1': line['bbox'][3],
                          'baseline': line['spans'][0].get('origin', [0, 0])[1]})
    words = [{'text': word[4], 'x0': word[0], 'y0': word[1], 'x1': word[2], 'y1': word[3]}
             for word in page.get_text('words')]
    drawings = []
    for drawing in page.get_drawings():
        rect = drawing['rect']
        drawings.append({'type': drawing['type'], 'fill': drawing.get('fill'),
                         'color': drawing.get('color'), 'width': drawing.get('width'),
                         'x0': rect.x0, 'y0': rect.y0, 'x1': rect.x1, 'y1': rect.y1})
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'lines': lines, 'words': words, 'drawings': drawings})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;

function compilePdf(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  let log = '';
  try { log = readFileSync(join(root, `${name}.log`), 'utf8'); } catch {}
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), PROBE);
  return JSON.parse(run('python', ['probe.py', root, name], root)).pages;
}
const lineText = pages => pages.map(page => page.lines.map(line => line.text).join('\n')).join('\n\f\n');
const allWords = pages => pages.flatMap(page => page.words.map(word => word.text));
const textRight = page => page.width - 2.5 / 2.54 * 72;
const closeToRight = (page, tolerance = 2) =>
  page.lines.filter(line => Math.abs(line.x1 - textRight(page)) < tolerance).length;

test('XeLaTeX ragged2e[document] changes the default justification observably', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c11-align-'));
  try {
    const source = fixture('inline-alignment-en.tex');
    const ragged = compilePdf(root, 'ragged', source);
    const justified = compilePdf(root, 'justified',
      source.replace('[document]{ragged2e}', '{ragged2e}'));
    assert.deepEqual(allWords(ragged).sort(), allWords(justified).sort(),
      'both option sets typeset the same words');
    const raggedClose = ragged.reduce((sum, page) => sum + closeToRight(page), 0);
    const justifiedClose = justified.reduce((sum, page) => sum + closeToRight(page), 0);
    assert.ok(justifiedClose > raggedClose + 2,
      `justified lines reach the right edge (${justifiedClose} vs ${raggedClose})`);
    // The explicit \justifying group is justified even under the document option.
    const page = ragged[0];
    const edge = textRight(page);
    const group = page.lines.filter(line => /This paragraph restores|omicron pi rho/.test(line.text));
    assert.ok(group.some(line => Math.abs(line.x1 - edge) < 2),
      'the \justifying group returns to the justified frame');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX hyphenat[ none ] removes automatic hyphenation but keeps \hyp', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c11-hyphen-'));
  try {
    const source = fixture('inline-hyphenation-en.tex');
    const automatic = compilePdf(root, 'automatic', source);
    const disabled = compilePdf(root, 'disabled',
      source.replace('\\usepackage{hyphenat}', '\\usepackage[none]{hyphenat}'));
    const firstParagraph = pages => {
      const text = lineText(pages);
      return text.slice(0, text.indexOf('The explicit'));
    };
    const automaticHyphens = firstParagraph(automatic).split('\n')
      .filter(line => line.trimEnd().endsWith('-')).length;
    const disabledHyphens = firstParagraph(disabled).split('\n')
      .filter(line => line.trimEnd().endsWith('-')).length;
    assert.ok(automaticHyphens > 0, 'automatic hyphenation inserts a hyphen at a break');
    assert.equal(disabledHyphens, 0, 'hyphenat[ none ] disables automatic hyphenation');
    // The explicit \hyp{} still typesets its literal hyphen in both documents.
    for (const pages of [automatic, disabled]) {
      assert.ok(pages[0].words.some(word => word.text === '-' || word.text.endsWith('-')),
        'explicit \\hyp{} hyphen is present');
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX underlines, strikes and highlights span lines with real drawings', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c11-deco-'));
  try {
    const pages = compilePdf(root, 'decorations', fixture('inline-decorations-en.tex'));
    const drawings = pages.flatMap(page => page.drawings);
    const strokes = drawings.filter(drawing => drawing.type === 's' &&
      drawing.x1 - drawing.x0 > 20 && drawing.y1 - drawing.y0 < 3);
    const rows = new Set(strokes.map(drawing => Math.round(drawing.y0)));
    assert.ok(strokes.length >= 4, `underline/strike rules are drawn (${strokes.length})`);
    assert.ok(rows.size >= 3, `decorations occur on several baselines (${rows.size})`);
    const highlights = drawings.filter(drawing => drawing.type === 'f' &&
      drawing.fill && drawing.fill[0] > .8 && drawing.fill[1] > .8 && drawing.fill[2] < .2 &&
      drawing.x1 - drawing.x0 > 20);
    assert.ok(highlights.length >= 1, 'soul \\hl draws a filled highlight');
    assert.ok(highlights.every(drawing => drawing.y1 - drawing.y0 < 25),
      'highlight is a line-local run, not a paragraph-wide background');
    assert.match(lineText(pages), /underlined phrase/);
    assert.match(lineText(pages), /small caps words/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX lettrine parshape indents the dropped lines and then returns', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c11-lettrine-'));
  try {
    const pages = compilePdf(root, 'lettrine', fixture('inline-lettrine-en.tex'));
    const page = pages[0];
    const start = page.lines.findIndex(line => line.text.includes('rop caps'));
    assert.ok(start >= 0, 'the first line text follows the initial');
    const shapedRows = [];
    const seen = new Set();
    for (const line of page.lines.slice(start)) {
      if (seen.has(line.y0)) {
        const row = shapedRows.find(entry => entry.y === line.y0);
        row.x0 = Math.min(row.x0, line.x0);
        continue;
      }
      seen.add(line.y0);
      shapedRows.push({y: line.y0, x0: line.x0});
      if (shapedRows.length === 4) break;
    }
    const shaped = shapedRows.map(row => row.x0);
    assert.equal(shaped.length, 4);
    assert.ok(shaped.slice(0, 3).every(value => value > shaped[3] + 4),
      `first three lines are indented (${shaped.join(',')})`);
    const cap = page.words.find(word => word.text === 'D');
    assert.ok(cap && cap.x0 < shaped[0], 'the initial sits left of the first text');
    const leaked = page.lines.find(line => line.text.includes('does not leak'));
    assert.ok(leaked && Math.abs(leaked.x0 - shaped[3]) < 0.5,
      'the following paragraph returns to the full measure');

    // An explicit page break before the dropped paragraph keeps the parshape
    // on the new page instead of silently reverting to an unindented paragraph.
    const split = compilePdf(root, 'lettrine-page',
      fixture('inline-lettrine-en.tex').replace('\\lettrine', '\\newpage\n\\lettrine'));
    assert.ok(split.length >= 2, 'the explicit break creates a second page');
    const splitPage = split.find(candidate =>
      candidate.lines.some(line => line.text.includes('rop caps')));
    assert.ok(splitPage, 'the dropped paragraph is typeset after the break');
    const splitStart = splitPage.lines.findIndex(line => line.text.includes('rop caps'));
    assert.ok(splitStart >= 0);
    const splitRows = [];
    const splitSeen = new Set();
    for (const line of splitPage.lines.slice(splitStart)) {
      if (splitSeen.has(line.y0)) continue;
      splitSeen.add(line.y0);
      splitRows.push(line.x0);
      if (splitRows.length === 2) break;
    }
    const splitLeft = 2.5 / 2.54 * 72;
    assert.ok(splitRows.length === 2 && splitRows.every(x0 => x0 > splitLeft + 4),
      `the dropped lines stay indented after the page break (${splitRows.join(',')})`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX CJK punctuation and CJK-Latin spacing survive the same breaker', {
  skip: pdfSkip || !have('kpsewhich', ['ctexart.cls']) ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c11-cjk-'));
  try {
    const forbiddenStart = /^[。，、！？；：）」』】]/u;
    const forbiddenEnd = /[（「『【]$/u;
    for (const name of ['inline-alignment-zh.tex', 'inline-mixed.tex']) {
      const pages = compilePdf(root, name.replace(/\W/g, ''), fixture(name));
      assert.match(lineText(pages), /中文/);
      for (const page of pages) {
        for (const line of page.lines) {
          assert.doesNotMatch(line.text.trim(), forbiddenStart, `${name} line starts with punctuation: ${line.text}`);
          assert.doesNotMatch(line.text.trim(), forbiddenEnd, `${name} line ends with opening punctuation: ${line.text}`);
        }
        for (const word of page.words) {
          assert.ok(word.x0 > 8 && word.x1 < page.width - 8, `${name} margin ${word.text}`);
        }
      }
    }
    // The document option is exercised on the English fixture; here both
    // forms must keep the same CJK text and punctuation prohibition.
    const ragged = compilePdf(root, 'zh-ragged', fixture('inline-alignment-zh.tex'));
    const plain = compilePdf(root, 'zh-plain',
      fixture('inline-alignment-zh.tex').replace('[document]{ragged2e}', '{ragged2e}'));
    assert.equal(lineText(ragged).replace(/\s+/g, ''), lineText(plain).replace(/\s+/g, ''),
      'the same CJK text is typeset with both option sets');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('step-11 packages also load under memoir', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c11-classes-'));
  try {
    const source = fixture('inline-lettrine-en.tex')
      .replace('\\documentclass[11pt]{article}', '\\documentclass[11pt]{memoir}');
    const pages = compilePdf(root, 'memoir-lettrine', source);
    assert.match(lineText(pages), /Drop cap parshape/);
    assert.match(lineText(pages), /rop caps/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
