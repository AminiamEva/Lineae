import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {
  applyLineNumberEvent, assignLineNumbers, lineNumberCommandAt,
  lineLabelTarget, marginNoteCommandAt, marginNoteSide, marginNoteText,
  lineNumberPackageConfiguration, marginNotePackageConfiguration,
  planMarginNotes, publishLineLabels, readTexLength,
} from '../apps/web/latex/line-notes.mjs';
import {marginNoteAt, parseInline} from '../apps/web/latex/inline.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const roundTrip = source => {
  const nodes = importBlocks(source, {engine: 'xelatex'});
  return serialize({type: 'doc', content: nodes});
};
const findNodes = (nodes, predicate, found = []) => {
  for (const node of nodes ?? []) {
    if (predicate(node)) found.push(node);
    findNodes(node.content, predicate, found);
  }
  return found;
};

test('lineno package options and commands keep mode, side, modulo and reset', () => {
  const pagewise = lineNumberPackageConfiguration([
    '\\documentclass{article}',
    '\\usepackage[pagewise,switch,sep=6pt,width=8pt]{lineno}',
    '\\linenumbers',
    '\\modulolinenumbers[3]',
    '\\firstlinenumber{2}',
  ].join('\n'), {emPt: 11});
  assert.equal(pagewise.loaded, true);
  assert.equal(pagewise.enabled, true);
  assert.equal(pagewise.mode, 'pagewise');
  assert.equal(pagewise.side, 'switch');
  assert.equal(pagewise.modulo, 3);
  assert.equal(pagewise.first, 2);
  assert.ok(Math.abs(pagewise.numbersep - 6) < 0.001);
  assert.ok(Math.abs(pagewise.numberwidth - 8) < 0.001);

  const right = lineNumberPackageConfiguration([
    '\\documentclass{article}',
    '\\usepackage{lineno}',
    '\\pagewiselinenumbers',
    '\\rightlinenumbers',
    '\\resetlinenumber{5}',
  ].join('\n'), {emPt: 10});
  assert.equal(right.enabled, true);
  assert.equal(right.mode, 'pagewise');
  assert.equal(right.side, 'right');
  assert.equal(right.pendingReset, 5);

  const disabled = lineNumberPackageConfiguration([
    '\\documentclass{article}',
    '\\usepackage{lineno}',
    '\\linenumbers*',
    '\\nolinenumbers',
  ].join('\n'));
  assert.equal(disabled.enabled, false);

  assert.equal(lineNumberCommandAt('\\linenumbers[7]').reset, 7);
  assert.equal(lineNumberCommandAt('\\linenumbers*').reset, 1);
  assert.equal(lineNumberCommandAt('\\modulolinenumbers*[4]').moduloStar, true);
  assert.equal(lineNumberCommandAt('\\modulolinenumbers*[4]').modulo, 4);
  assert.equal(lineNumberCommandAt('\\leftlinenumbers*').side, 'left');
  assert.equal(lineNumberCommandAt('\\switchlinenumbers*').side, 'switch*');
  assert.equal(lineNumberCommandAt('\\firstlinenumber{6}').first, 6);
  assert.equal(lineNumberCommandAt('\\unknowncommand'), null);
});

test('running numbers continue across pages, pagewise restarts and resets apply once', () => {
  const state = () => ({
    enabled: true, mode: 'running', side: 'left', modulo: 1, first: 0,
    moduloStar: false, numberDisplayMath: false,
  });
  const running = assignLineNumbers([
    {page: 0, numberable: true, state: state()},
    {page: 0, numberable: true, state: state()},
    {page: 1, numberable: true, state: state()},
  ], {stateFor: record => record.state});
  assert.deepEqual(running.map(record => record.number), [1, 2, 3]);

  const pagewise = assignLineNumbers([
    {page: 0, numberable: true, state: {...state(), mode: 'pagewise'}},
    {page: 0, numberable: false, state: {...state(), mode: 'pagewise'}},
    {page: 0, numberable: true, state: {...state(), mode: 'pagewise'}},
    {page: 1, numberable: true, state: {...state(), mode: 'pagewise'}},
  ], {stateFor: record => record.state});
  assert.deepEqual(pagewise.map(record => record.number), [1, null, 2, 1]);

  const reset = assignLineNumbers([
    {page: 0, numberable: true, state: state(), reset: 10},
    {page: 0, numberable: true, state: state()},
    {page: 0, numberable: true, state: state()},
  ], {stateFor: record => record.state});
  assert.deepEqual(reset.map(record => record.number), [10, 11, 12]);

  const modulo = {...state(), modulo: 3, first: 2};
  const visible = assignLineNumbers(
    Array.from({length: 9}, (_, index) => ({page: 0, numberable: true, state: modulo})),
    {stateFor: record => record.state});
  assert.deepEqual(visible.filter(record => record.visible).map(record => record.number),
    [2, 5, 8]);
});

test('line number side follows parity and inner/outer switching', () => {
  assert.equal(marginNoteSide({reverse: false}, 0, {twoside: false}), 'right');
  assert.equal(marginNoteSide({reverse: false}, 1, {twoside: false}), 'right');
  assert.equal(marginNoteSide({reverse: false}, 0, {twoside: true}), 'right');
  assert.equal(marginNoteSide({reverse: false}, 1, {twoside: true}), 'left');
  assert.equal(marginNoteSide({reverse: true}, 0, {twoside: true}), 'left');
  assert.equal(lineNumberPackageConfiguration(
    '\\documentclass{article}\n\\usepackage[switch]{lineno}\n').side, 'switch');
});

test('marginnote options, offsets, text selection and marginpar displacement', () => {
  const configuration = marginNotePackageConfiguration([
    '\\documentclass{article}',
    '\\usepackage{marginnote}',
    '\\usepackage{mparhack}',
    '\\marginnotevadjust=2pt',
    '\\reversemarginpar',
  ].join('\n'), {emPt: 11});
  assert.equal(configuration.marginnote, true);
  assert.equal(configuration.mparhack, true);
  assert.equal(configuration.reverse, true);
  assert.ok(Math.abs(configuration.vadjust - 2) < 0.001);
  assert.equal(marginNoteCommandAt('\\normalmarginpar').reverse, false);
  assert.equal(marginNoteCommandAt('\\marginnotevadjust{1.5em}', 11).value, 1.5 * 11);

  assert.equal(marginNoteText({text: 'right', left: 'left'}, 'left'), 'left');
  assert.equal(marginNoteText({text: 'right', left: 'left'}, 'right'), 'right');
  assert.equal(marginNoteText({text: 'right'}, 'left'), 'right');

  const planned = planMarginNotes([
    {top: 10, height: 20, command: 'marginpar', text: 'first', page: 0, side: 'right',
      textLeft: 50, textRight: 350},
    {top: 12, height: 20, command: 'marginpar', text: 'second', page: 0, side: 'right',
      textLeft: 50, textRight: 350, offset: 2},
    {top: 12, height: 20, command: 'marginnote', text: 'overlap', page: 0, side: 'right',
      textLeft: 50, textRight: 350},
  ], {marginparWidth: 80, marginparSep: 10, marginparpush: 7});
  assert.equal(planned[0].x, 360);
  assert.ok(planned[1].planTop >= planned[0].planTop + 27,
    'floating marginpars are displaced past the previous note');
  assert.equal(planned[2].planTop, 12,
    'marginnote has no floating displacement');
});

// ---------------------------------------------------------------------------
// Source entry and round-trips.

test('marginnote and marginpar entry keep optional left text and the offset', () => {
  const plain = marginNoteAt(String.raw`\marginnote{A note}`);
  assert.equal(plain.command, 'marginnote');
  assert.equal(plain.text, 'A note');
  assert.equal(plain.left, undefined);
  assert.equal(plain.offset, undefined);

  const full = marginNoteAt(String.raw`\marginnote[Left]{Right with [brackets]}[1.5em]`);
  assert.equal(full.left, 'Left');
  assert.equal(full.text, 'Right with [brackets]');
  assert.equal(full.offset, '1.5em');
  assert.equal(full.source, String.raw`\marginnote[Left]{Right with [brackets]}[1.5em]`);

  const marginpar = marginNoteAt(String.raw`\marginpar[Left]{Right}`);
  assert.equal(marginpar.command, 'marginpar');
  assert.equal(marginpar.left, 'Left');
  assert.equal(marginpar.text, 'Right');

  const nodes = parseInline(String.raw`Text \marginnote[L]{R}[2pt] more`);
  const note = nodes.find(child => child.marginNote)?.marginNote;
  assert.equal(note.text, 'R');
  assert.equal(note.left, 'L');
  assert.equal(note.offset, '2pt');

  assert.equal(roundTrip(String.raw`Text\marginnote[L]{R}[2pt] more`),
    'Text\\marginnote[L]{R}[2pt] more\n\n');
  assert.equal(roundTrip(String.raw`Text\marginpar[L]{R} more`),
    'Text\\marginpar[L]{R} more\n\n');
});

test('line labels round-trip and resolve through the published line map', () => {
  assert.equal(roundTrip(String.raw`Text\linelabel{ln:one} more`),
    'Text\\linelabel{ln:one} more\n\n');
  publishLineLabels(new Map([['ln:one', {number: 7, page: 2}]]));
  assert.deepEqual(lineLabelTarget('ln:one'), {number: 7, page: 2});
  assert.equal(lineLabelTarget('missing'), null);
  publishLineLabels(new Map());
});

test('a document with line labels, margin notes and line commands is a fixed point', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage[pagewise]{lineno}',
    '\\usepackage{marginnote}',
    '\\begin{document}',
    '\\linenumbers',
    '\\modulolinenumbers[2]',
    'First line\\marginnote[L]{R}[1em] with \\linelabel{ln:alpha} and $x+y$.',
    '\\reversemarginpar',
    'Second line\\marginpar{Note}.',
    '\\normalmarginpar',
    '\\end{document}',
    '',
  ].join('\n');
  const canonical = value => {
    const parsed = parseDocument(value);
    return exportDocument(parsed, serialize({type: 'doc', content:
      parsed.blocks.flatMap(block => importBlocks(block, {engine: 'xelatex'}))}));
  };
  const once = canonical(source);
  assert.equal(canonical(once), once);
  assert.match(once, /\\marginnote\[L\]\{R\}\[1em\]/);
  assert.match(once, /\\linelabel\{ln:alpha\}/);
  assert.match(once, /\\linenumbers/);
  assert.match(once, /\\reversemarginpar/);
});

test('text and formula edits next to a note keep its bytes intact', () => {
  const source = [
    '\\documentclass{article}',
    '\\begin{document}',
    'Before\\marginnote[L]{R}[1em] $x+y$ after \\linelabel{ln:a}.',
    '\\end{document}',
    '',
  ].join('\n');
  const nodes = parseDocument(source).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex'}));
  const before = {type: 'doc', content: nodes};
  const after = structuredClone(before);
  const paragraph = after.content[0];
  const text = paragraph.content.find(node => node.type === 'text');
  text.text = text.text.replace('Before', 'Start');
  const math = paragraph.content.find(node => node.type === 'math');
  math.attrs.latex = 'a+b';
  const edited = richSourceChanges(sourceProjection(source, before), after)
    .reduceRight((value, {from, to, insert}) => value.slice(0, from) + insert + value.slice(to), source);
  assert.match(edited, /Start\\marginnote\[L\]\{R\}\[1em\]/);
  assert.match(edited, /\$a\+b\$/);
  assert.match(edited, /\\linelabel\{ln:a\}/);
});

test('the line-number and margin-note fixtures reach an import-export-reimport fixed point', () => {
  const canonical = value => {
    const parsed = parseDocument(value);
    return exportDocument(parsed, serialize({type: 'doc', content:
      parsed.blocks.flatMap(block => importBlocks(block, {engine: 'xelatex'}))}));
  };
  for (const name of ['lineno-pages-en.tex', 'lineno-running-en.tex', 'lineno-mixed.tex',
    'marginnote-twoside.tex', 'marginnote-oneside.tex']) {
    const once = canonical(fixture(name));
    assert.equal(canonical(once), once, name);
    if (/lineno/.test(name)) assert.match(once, /\\linenumbers/);
    if (/marginnote/.test(name)) assert.match(once, /\\(?:marginnote|marginpar)/);
  }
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
            spans = line.get('spans', [])
            text = ''.join(span.get('text', '') for span in spans)
            if not text.strip():
                continue
            lines.append({'text': text, 'x0': line['bbox'][0], 'x1': line['bbox'][2],
                          'y0': line['bbox'][1], 'y1': line['bbox'][3],
                          'size': spans[0].get('size') if spans else None,
                          'maxSize': max((span.get('size') or 0) for span in spans) if spans else 0,
                          'baseline': spans[0].get('origin', [0, 0])[1] if spans else None})
    pages.append({'width': page.rect.width, 'height': page.rect.height, 'lines': lines})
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
const pageText = pages => pages.map(page => page.lines.map(line => line.text).join('\n')).join('\n\f\n');
const numberLines = page => page.lines.filter(line =>
  /^\d+$/.test(line.text.trim()) && (line.maxSize ?? line.size ?? 99) < 8);
const bodyLines = page => page.lines.filter(line => (line.maxSize ?? line.size ?? 0) >= 8.5);

test('XeLaTeX pagewise line numbers reset each page and align to the body baseline', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c13-numbers-'));
  try {
    const pages = compilePdf(root, 'pages', fixture('lineno-pages-en.tex'));
    assert.ok(pages.length >= 2, 'the fixture crosses a page');
    const textLeft = 2.5 / 2.54 * 72;
    for (const [pageIndex, page] of pages.entries()) {
      const numbers = numberLines(page);
      assert.ok(numbers.length > 5, `page ${pageIndex + 1} has line numbers`);
      for (const number of numbers) {
        assert.ok(Math.abs(number.x1 - (textLeft - 10)) < 1.5,
          'left margin number right edge is text left minus linenumbersep');
      }
      assert.equal(numbers[0].text.trim(), '1', 'each page restarts at one');
    }
    const firstPage = pages[0];
    const firstBody = bodyLines(firstPage).find(line => /^First numbered/.test(line.text));
    const firstNumber = numberLines(firstPage)[0];
    assert.ok(firstBody && firstNumber);
    assert.ok(Math.abs(firstBody.baseline - firstNumber.baseline) < 0.6,
      'line number baseline equals the body baseline');
    const listLine = bodyLines(firstPage).find(line => /^1\. First list item/.test(line.text));
    const listNumber = numberLines(firstPage).find(line =>
      Math.abs(line.baseline - listLine.baseline) < 0.6);
    assert.ok(listNumber, 'list lines receive numbers on the same baseline');
    assert.ok(listNumber.x1 < listLine.x0, 'the list number stays in the outer margin');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX display math is not numbered and does not step the counter', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c13-math-'));
  try {
    const pages = compilePdf(root, 'math', fixture('lineno-pages-en.tex'));
    const page = pages[0];
    const equation = page.lines.find(line => /n\(n \+ 1\)|n\(n\+1\)/.test(line.text));
    assert.ok(equation);
    const nearEquation = numberLines(page).filter(line =>
      line.y0 > equation.y0 - 2 && line.y0 < equation.y1 + 2);
    assert.equal(nearEquation.length, 0, 'the display row has no line number');
    const numbers = numberLines(page);
    const after = numbers.find(line => line.y0 > equation.y1);
    const before = [...numbers].reverse().find(line => line.y0 < equation.y0);
    assert.equal(Number(after.text) - Number(before.text), 1,
      'the display does not consume a number');
    assert.match(pageText([page]), /The reference to the earlier line is \d+/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX running modulo, first line and reset keep the printed sequence', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c13-running-'));
  try {
    const pages = compilePdf(root, 'running', fixture('lineno-running-en.tex'));
    assert.ok(pages.length >= 2, 'running numbers cross a page');
    const numbers = pages.flatMap(page => numberLines(page)).map(line => Number(line.text));
    assert.ok(numbers.length >= 3);
    assert.ok(numbers.every(value => value >= 2), 'firstlinenumber suppresses below the threshold');
    for (const value of numbers) assert.equal((value - 2) % 3, 0);
    assert.ok(!numbers.includes(10), 'the reset value itself is below the visible multiple');
    assert.ok(numbers.includes(11), 'the reset moves the next visible number to eleven');
    const firstPage = numberLines(pages[0]).map(line => Number(line.text));
    const secondPage = numberLines(pages[1]).map(line => Number(line.text));
    assert.ok(secondPage[0] > firstPage.at(-1), 'running numbers continue across the page');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX switch mode puts odd and even line numbers on opposite margins', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c13-switch-'));
  try {
    const source = fixture('lineno-pages-en.tex')
      .replace('\\usepackage[pagewise]{lineno}', '\\usepackage[switch,pagewise]{lineno}');
    const pages = compilePdf(root, 'switch', source);
    assert.ok(pages.length >= 2, 'the fixture crosses a page');
    const textLeft = 2.5 / 2.54 * 72;
    const textRight = pages[0].width - textLeft;
    const odd = numberLines(pages[0]);
    const even = numberLines(pages[1]);
    assert.ok(odd.length && even.length);
    assert.ok(odd.every(line => line.x0 > textRight), 'odd pages number the outer right margin');
    assert.ok(even.every(line => line.x1 < textLeft), 'even pages number the outer left margin');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX margin notes follow twoside parity, optional text and vertical offset', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c13-margin-'));
  try {
    const pages = compilePdf(root, 'margin', fixture('marginnote-twoside.tex'));
    const textLeft = 2.5 / 2.54 * 72;
    const textRight = pages[0].width - textLeft;
    const first = pages[0];
    const oddNote = first.lines.find(line => /^Odd note\.$/.test(line.text));
    const oddAnchor = bodyLines(first).find(line => /^Odd page first line/.test(line.text));
    assert.ok(oddNote && oddAnchor);
    assert.ok(oddNote.x0 >= textRight, 'odd page note is in the right margin');
    assert.ok(Math.abs(oddNote.y0 - oddAnchor.y0) < 1.5, 'the note top follows the anchor line');
    const overlap = first.lines.find(line => /^Overlap\.$/.test(line.text));
    assert.ok(Math.abs(overlap.y0 - oddNote.y0) < 1.0, 'marginnote does not displace collisions');

    const variant = first.lines.find(line => /^Right variant$/.test(line.text));
    const nextLine = bodyLines(first).find(line => /^Next/.test(line.text));
    assert.ok(variant && nextLine);
    assert.ok(variant.y0 - nextLine.y0 > 15 && variant.y0 - nextLine.y0 < 18,
      'the optional offset shifts the note by 1.5em');

    const firstFloat = first.lines.find(line => /^First float\.$/.test(line.text));
    const secondFloat = first.lines.find(line => /^Second float\.$/.test(line.text));
    assert.ok(firstFloat && secondFloat);
    assert.ok(secondFloat.y0 > firstFloat.y0, 'floating marginpars are displaced');

    const reversedBody = bodyLines(first).find(line => /^Reversed/.test(line.text));
    const reversed = first.lines.find(line => line.x1 <= textLeft &&
      Math.abs(line.y0 - reversedBody.y0) < 1.5);
    assert.ok(reversed, 'reversemarginpar moves the note to the left margin');

    const even = pages[1];
    const evenAnchor = bodyLines(even).find(line => /^Even page first line/.test(line.text));
    const evenNote = even.lines.find(line => line.x1 <= textLeft &&
      Math.abs(line.y0 - evenAnchor.y0) < 1.5);
    assert.ok(evenNote, 'even page note is in the left margin');
    const evenSecond = bodyLines(even).find(line => /Second even note text/.test(line.text));
    const evenVariant = even.lines.find(line => line.x1 <= textLeft &&
      Math.abs(line.y0 - evenSecond.y0) < 1.5);
    assert.ok(evenVariant, 'even pages use the optional left text');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX one-sided margin notes use the right margin unless reversed', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c13-oneside-'));
  try {
    const pages = compilePdf(root, 'oneside', fixture('marginnote-oneside.tex'));
    const page = pages[0];
    const textLeft = 2.5 / 2.54 * 72;
    const textRight = page.width - textLeft;
    const right = page.lines.find(line => /^Right used\.$/.test(line.text));
    const leftIgnored = page.lines.find(line => /^Left ignored/.test(line.text));
    assert.ok(right);
    assert.equal(leftIgnored, undefined, 'oneside ignores the left-only text');
    assert.ok(right.x0 >= textRight);
    const reversedBody = bodyLines(page).find(line => /^Reversed one-sided/.test(line.text));
    const reverse = page.lines.find(line => line.x1 <= textLeft &&
      Math.abs(line.y0 - reversedBody.y0) < 1.5);
    assert.ok(reverse, 'reversemarginpar moves the one-sided note left');
    const normal = page.lines.find(line => /^Normal note\.$/.test(line.text));
    assert.ok(normal && normal.x0 >= textRight);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX Chinese and mixed line numbers keep page reset and column offsets', {
  skip: pdfSkip || !have('kpsewhich', ['ctexart.cls']) ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c13-cjk-'));
  try {
    const zh = compilePdf(root, 'zh', fixture('lineno-zh.tex'));
    assert.ok(zh.length >= 2);
    assert.match(pageText([zh[0]]), /第一段中文行号测试开始/);
    assert.equal(numberLines(zh[0])[0].text.trim(), '1');
    assert.equal(numberLines(zh[1])[0].text.trim(), '1');
    const zhBody = bodyLines(zh[0]).find(line => /第一段中文行号测试开始/.test(line.text));
    const zhNumber = numberLines(zh[0])[0];
    assert.ok(Math.abs(zhBody.baseline - zhNumber.baseline) < 0.6);

    const mixed = compilePdf(root, 'mixed', fixture('lineno-mixed.tex'));
    assert.match(pageText(mixed), /Mixed prose 混排正文/);
    const numbers = numberLines(mixed[0]);
    assert.ok(numbers.length >= 5);
    const columns = new Set(numbers.map(line => Math.round(line.x1 / 20)));
    assert.ok(columns.size >= 2, 'multicol line numbers sit at each column left edge');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('the same line-number fixture compiles under memoir', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c13-memoir-'));
  try {
    const source = fixture('lineno-pages-en.tex')
      .replace('\\documentclass[11pt,a4paper]{article}', '\\documentclass[11pt,a4paper]{memoir}');
    const pages = compilePdf(root, 'memoir', source);
    assert.ok(pages.length >= 2);
    assert.equal(numberLines(pages[0])[0].text.trim(), '1');
    assert.equal(numberLines(pages[1])[0].text.trim(), '1');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
