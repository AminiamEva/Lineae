import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {
  FOOTNOTE_SYMBOLS, LAMPORT_FNSYMBOLS, footnoteAreaLayout, footnoteMark,
  footnotePackageConfiguration, assignFootnoteMarks, splitFootnoteArea,
} from '../apps/web/latex/footnotes.mjs';
import {footnoteAt, parseInline} from '../apps/web/latex/inline.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {planPagination} from '../apps/web/latex/typeset-layout.mjs';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const roundTrip = source => {
  const nodes = importBlocks(source, {engine: 'xelatex'});
  return serialize({type: 'doc', content: nodes});
};

// ---------------------------------------------------------------------------
// Package options and marker sequence.

test('footmisc, footnote, tablefootnote and dblfnote keep their option semantics', () => {
  const bare = footnotePackageConfiguration(
    '\\documentclass{article}\n\\usepackage{footmisc}\n');
  assert.equal(bare.footmisc.loaded, true);
  assert.equal(bare.footmisc.perpage, false);
  assert.equal(bare.footmisc.multiple, false);
  assert.equal(bare.footmisc.footnotemargin, 1.8);

  const perpage = footnotePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[perpage]{footmisc}\n');
  assert.equal(perpage.footmisc.perpage, true);

  const combined = footnotePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[perpage,symbol*,para,multiple]{footmisc}\n');
  assert.equal(combined.footmisc.perpage, true);
  assert.equal(combined.footmisc.symbolStar, true);
  assert.equal(combined.footmisc.para, true);
  assert.equal(combined.footmisc.multiple, true);
  assert.deepEqual(combined.footmisc.unknownOptions, []);

  const bottom = footnotePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[bottom]{footmisc}\n');
  assert.equal(bottom.footmisc.bottom, true);

  const hang = footnotePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[hang, flushmargin]{footmisc}\n');
  assert.equal(hang.footmisc.hang, true);
  assert.equal(hang.footmisc.flushmargin, true);
  assert.equal(hang.footmisc.footnotemargin, 0);

  const multiple = footnotePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[multiple]{footmisc}\n');
  assert.equal(multiple.footmisc.multiple, true);
  assert.equal(multiple.footmisc.perpage, false);

  const others = footnotePackageConfiguration([
    '\\documentclass{article}',
    '\\usepackage{footnote}',
    '\\usepackage{tablefootnote}',
    '\\usepackage{dblfnote}',
    '\\DFNalwaysdouble',
    '\\DFNruleboth',
  ].join('\n'));
  assert.equal(others.footnote.loaded, true);
  assert.equal(others.tablefootnote.loaded, true);
  assert.equal(others.dblfnote.loaded, true);
  assert.equal(others.dblfnote.trySingle, false);
  assert.equal(others.dblfnote.ruleBoth, true);
});

test('symbol*, perpage and multiple compose exactly as footmisc', () => {
  assert.equal(footnoteMark(1, {symbolStar: true}), FOOTNOTE_SYMBOLS[0]);
  assert.equal(footnoteMark(16, {symbolStar: true}), FOOTNOTE_SYMBOLS[15]);
  assert.equal(footnoteMark(17, {symbolStar: true}), '17');
  assert.equal(footnoteMark(9, {symbol: true}), LAMPORT_FNSYMBOLS[8]);
  assert.equal(footnoteMark(10, {symbol: true}), '10');

  const notes = [
    {page: 0, text: 'a'},
    {page: 0, text: 'b', gapBefore: false},
    {page: 0, text: 'c'},
    {page: 1, text: 'd'},
  ];
  const perpageSymbol = assignFootnoteMarks(notes, {perpage: true, symbolStar: true});
  assert.deepEqual(perpageSymbol.map(note => note.mark),
    ['*', '\u2020', '\u2021', '*']);
  assert.deepEqual(perpageSymbol.map(note => note.textMark),
    ['*', '\u2020', '\u2021', '*']);
  assert.equal(perpageSymbol[1].adjacent, true);

  const multiple = assignFootnoteMarks(notes, {multiple: true});
  assert.deepEqual(multiple.map(note => note.mark), ['1', '2', '3', '4']);
  assert.deepEqual(multiple.map(note => note.textMark), ['1', ',2', '3', '4']);

  const explicit = assignFootnoteMarks([
    {page: 0, text: 'a'},
    {page: 0, text: 'b', explicit: 'iv'},
    {page: 0, text: 'c'},
  ], {});
  assert.deepEqual(explicit.map(note => note.mark), ['1', 'iv', '2']);
  assert.equal(explicit[1].explicit, true);
});

// ---------------------------------------------------------------------------
// Optional footnote arguments and source round-trip.

test('\\footnote optional marks and \\tablefootnote are preserved', () => {
  const plain = footnoteAt(String.raw`\footnote{A note}`);
  assert.equal(plain.content, 'A note');
  assert.equal(plain.command, 'footnote');
  assert.equal(plain.number, undefined);

  const numbered = footnoteAt(String.raw`\footnote[7]{A note}`);
  assert.equal(numbered.number, '7');
  assert.equal(numbered.content, 'A note');
  assert.equal(numbered.source, String.raw`\footnote[7]{A note}`);

  const nested = footnoteAt(String.raw`\footnote[a{b}]{D[E]}`);
  assert.equal(nested.number, 'a{b}');
  assert.equal(nested.content, 'D[E]');

  const table = footnoteAt(String.raw`\tablefootnote[3]{Cell note}`);
  assert.equal(table.command, 'tablefootnote');
  assert.equal(table.number, '3');

  const [node] = parseInline(String.raw`\footnote[7]{A note}`);
  assert.equal(node.footnote, 'A note');
  assert.equal(node.footnoteNumber, '7');

  assert.equal(roundTrip(String.raw`\footnote[7]{A note}`),
    '\\footnote[7]{A note}\n\n');
  assert.equal(roundTrip(String.raw`\tablefootnote[iv]{Cell note}`),
    '\\tablefootnote[iv]{Cell note}\n\n');
});

test('optional marks survive a document import/export fixed point', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage{footmisc}',
    '\\begin{document}',
    'Text\\footnote[3]{Explicit mark with $x+y$ math.} and \\footnote{Auto note.}',
    '\\begin{table}[htbp]',
    '\\begin{tabular}{ll}',
    'A\\tablefootnote[9]{Table note.} & B\\\\',
    '\\end{tabular}',
    '\\end{table}',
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
  assert.match(once, /\\footnote\[3\]\{Explicit mark with \$x\+y\$ math\.\}/);
});

test('text edits around a footnote keep the footnote bytes intact', () => {
  const source = [
    '\\documentclass{article}',
    '\\begin{document}',
    'Before\\footnote[2]{A note.} after.',
    '\\end{document}',
    '',
  ].join('\n');
  const nodes = parseDocument(source).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex'}));
  const before = {type: 'doc', content: nodes};
  const projection = sourceProjection(source, before);
  const after = structuredClone(before);
  after.content[0].content[0].text = 'Start';
  const patches = richSourceChanges(projection, after);
  const edited = patches.reduceRight((value, {from, to, insert}) =>
    value.slice(0, from) + insert + value.slice(to), source);
  assert.equal(edited, source.replace('Before', 'Start'));
  assert.match(edited, /\\footnote\[2\]\{A note\.\}/);
});

// ---------------------------------------------------------------------------
// Footnote area layout.

test('the footnote area keeps plain, hang, flushmargin and para geometry', () => {
  const long = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu';
  const measure = (text, style) => text.length * style.fontSize * 0.5;
  const plain = footnoteAreaLayout([{mark: '1', text: long}], {
    textWidth: 90, fontSize: 10, baseline: 12, measure,
  });
  assert.ok(plain.lines.length >= 2);
  assert.equal(plain.noteBoxes[0].markX, 10);
  assert.equal(plain.noteBoxes[0].x, 0);

  const hang = footnoteAreaLayout([{mark: '1', text: long}], {
    textWidth: 90, fontSize: 10, baseline: 12, measure,
    hang: true, footnotemargin: 1.8,
  });
  assert.equal(hang.noteBoxes[0].markX, 0);
  assert.equal(hang.noteBoxes[0].x, 18);
  assert.equal(hang.lines[1].x, 18);

  const flush = footnoteAreaLayout([{mark: '1', text: long}], {
    textWidth: 90, fontSize: 10, baseline: 12, measure,
    flushmargin: true, footnotemargin: 0,
  });
  assert.equal(flush.noteBoxes[0].markX, 0);
  assert.equal(flush.noteBoxes[0].x, 0);

  const hangFlush = footnoteAreaLayout([{mark: '1', text: long}], {
    textWidth: 90, fontSize: 10, baseline: 12, measure,
    hang: true, flushmargin: true, footnotemargin: 0, markWidth: 6,
  });
  assert.equal(hangFlush.noteBoxes[0].markX, 0);
  assert.equal(hangFlush.noteBoxes[0].x, 6);

  const para = footnoteAreaLayout([
    {mark: '1', text: 'short'},
    {mark: '2', text: 'short'},
    {mark: '3', text: 'short'},
  ], {textWidth: 400, fontSize: 10, baseline: 12, measure, para: true});
  assert.equal(para.lines.length, 1);
  assert.match(para.lines[0].text, /1 short 2 short 3 short/);

  const twoColumns = footnoteAreaLayout([
    {mark: '1', text: 'first column note'},
    {mark: '2', text: 'second column note'},
    {mark: '3', text: 'third column note'},
    {mark: '4', text: 'fourth column note'},
  ], {textWidth: 200, fontSize: 10, baseline: 12, measure, columns: 2, columnsep: 10});
  assert.equal(twoColumns.columns, 2);
  assert.ok(new Set(twoColumns.lines.map(line => Math.round(line.x))).size >= 2,
    'dblfnote offsets the right column');
  assert.ok(twoColumns.height > 0);
});

test('a footnote taller than the area splits into continuation lines', () => {
  const measure = (text, style) => text.length * style.fontSize * 0.5;
  const layout = footnoteAreaLayout([{mark: '1', text: 'word '.repeat(80)}], {
    textWidth: 100, fontSize: 10, baseline: 12, measure,
  });
  assert.ok(layout.lines.length > 4);
  const chunks = splitFootnoteArea(layout, 36);
  assert.equal(chunks[0].length, 3);
  assert.equal(chunks.flat().length, layout.lines.length);
});

// ---------------------------------------------------------------------------
// Page plan footnote reserve.

test('planPagination reserves footnote height and carries split notes forward', () => {
  const geometry = {pageHeight: 100, pageGap: 10, marginTop: 10, marginBottom: 10};
  const tall = [
    {top: 10, height: 50},
    {top: 60, height: 25},
  ];
  const fits = planPagination(tall, geometry);
  assert.equal(fits.pageCount, 1);
  assert.equal(fits.translations[1], 0);

  const reserved = [
    {top: 10, height: 50},
    {top: 60, height: 25, footnoteHeight: 20},
  ];
  const moved = planPagination(reserved, geometry);
  assert.equal(moved.pageCount, 2);
  assert.ok(moved.translations[1] > 0, 'the second block moves to the next page');

  const split = [
    {top: 10, height: 30, footnoteSplit: [10, 40]},
    {top: 50, height: 35},
  ];
  const carried = planPagination(split, geometry);
  assert.equal(carried.pageCount, 2);
  assert.ok(carried.translations[1] > 0,
    'the continuation on the next page is reserved before the block lands there');
});

test('memoir keeps optional footnote marks and math editable', () => {
  const source = [
    '\\documentclass{memoir}',
    '\\usepackage[perpage,multiple]{footmisc}',
    '\\begin{document}',
    'Memoir text\\footnote[4]{A memoir note with $x^2+y^2=z^2$.} and more.',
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
  assert.match(once, /\\footnote\[4\]\{A memoir note with \$x\^2\+y\^2=z\^2\$\.\}/);

  const nodes = parseDocument(source).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex'}));
  const before = {type: 'doc', content: nodes};
  const after = structuredClone(before);
  const text = after.content[0].content.find(node => node.type === 'text');
  text.text = text.text.replace('Memoir', 'Book');
  const edited = richSourceChanges(sourceProjection(source, before), after)
    .reduceRight((value, {from, to, insert}) => value.slice(0, from) + insert + value.slice(to), source);
  assert.match(edited, /Book text\\footnote\[4\]\{A memoir note with \$x\^2\+y\^2=z\^2\$\.\}/);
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
// Footnotes are set in a smaller size at the bottom of the text block. The
// first span of a note line may be a superscript mark, so use the largest span
// size on the line.
const noteLines = page => page.lines.filter(line =>
  (line.maxSize ?? line.size ?? 99) < 10.2);
const bodyLines = page => {
  const notes = new Set(noteLines(page));
  return page.lines.filter(line => !notes.has(line));
};

test('XeLaTeX footmisc perpage symbol* resets every page and keeps multiple marks', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-perpage-'));
  try {
    const pages = compilePdf(root, 'perpage', fixture('footnote-perpage-symbol-en.tex'));
    assert.equal(pages.length, 2);
    const first = pageText([pages[0]]);
    assert.match(first, /English prose with a first note/);
    assert.match(first, /[\u2217\u2020\u2021]/, 'symbol marks are typeset');
    const firstNotes = noteLines(pages[0]);
    assert.ok(firstNotes.length >= 3);
    assert.match(firstNotes[0].text, /^\u2217/);
    const second = pageText([pages[1]]);
    assert.match(second, /New page prose/);
    const secondNotes = noteLines(pages[1]);
    assert.ok(secondNotes.length >= 2);
    assert.match(secondNotes[0].text, /^\u2217/, 'perpage restarts the symbol sequence');
    // Both pages print their notes near the bottom of the text block.
    for (const page of pages) {
      const notes = noteLines(page);
      assert.ok(notes.every(line => line.y0 > page.height * .7),
        'footnote area sits at the page bottom');
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX footmisc multiple joins adjacent marks with a comma', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-multiple-'));
  try {
    const pages = compilePdf(root, 'multiple', fixture('footnote-multiple-en.tex'));
    assert.match(pageText(pages), /Adjacent notes1,2,3/);
    const notes = noteLines(pages[0]);
    assert.deepEqual(notes.map(line => line.text.slice(0, 1)), ['1', '2', '3', '4', '5']);
    // The note area keeps each note on its own line while the text mark is combined.
    const unique = new Set(notes.map(line => Math.round(line.baseline)));
    assert.equal(unique.size, notes.length);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX footmisc para merges notes into one paragraph', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-para-'));
  try {
    const pages = compilePdf(root, 'para', fixture('footnote-para-en.tex'));
    const notes = noteLines(pages[0]);
    assert.equal(notes.length, 3);
    const rows = new Set(notes.map(line => Math.round(line.baseline)));
    assert.equal(rows.size, 1, 'para notes share one baseline');
    assert.ok(notes[0].x1 < notes[1].x0, 'para notes flow left to right');

    const plain = compilePdf(root, 'plain',
      fixture('footnote-para-en.tex').replace('[para]{footmisc}', '{footmisc}'));
    const plainNotes = noteLines(plain[0]);
    const plainRows = new Set(plainNotes.map(line => Math.round(line.baseline)));
    assert.ok(plainRows.size > 1, 'without para each note is its own line');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX footmisc hang and flushmargin move the mark and hanging body', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-hang-'));
  try {
    const pages = compilePdf(root, 'hang', fixture('footnote-hang-en.tex'));
    const textLeft = 2.5 / 2.54 * 72;
    const notes = noteLines(pages[0]);
    assert.ok(notes.length >= 2);
    const first = notes[0], continuation = notes[1];
    assert.ok(Math.abs(first.x0 - textLeft) < 1.5, 'flush margin starts at the text left');
    assert.ok(continuation.x0 > first.x0, 'the body hangs to the right of the mark');
    assert.ok(Math.abs(continuation.x0 - notes[2].x0) < .5,
      'every continuation line shares the hanging left edge');
    assert.ok(continuation.x0 - first.x0 > 2);

    const plain = compilePdf(root, 'plain',
      fixture('footnote-hang-en.tex').replace('[hang,flushmargin]{footmisc}', '{footmisc}'));
    const plainNotes = noteLines(plain[0]);
    assert.ok(Math.abs(plainNotes[1].x0 - textLeft) < 1.5,
      'without hang the continuation returns to the text left');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX symbol* falls back to Arabic after sixteen symbols', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-symbols-'));
  try {
    const pages = compilePdf(root, 'symbols', fixture('footnote-symbol-overflow-en.tex'));
    const text = pageText(pages);
    assert.match(text, /x\u2217x\u2020/);
    assert.match(text, /x17\./);
    const last = noteLines(pages[0]).at(-1);
    assert.match(last.text, /^17N17/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX long footnotes continue on following pages', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-long-'));
  try {
    const pages = compilePdf(root, 'long', fixture('footnote-long-en.tex'));
    assert.ok(pages.length >= 2, 'the long note pushes output past one page');
    const first = noteLines(pages[0]);
    const second = noteLines(pages[1]);
    assert.ok(first.length > 0, 'the note starts on the reference page');
    assert.ok(second.length > 0, 'the note continues on the next page');
    assert.match(pageText([pages[0]]), /This\s+long footnote must continue/);
    // The body paragraph stays on the first page; the continuation is footnote-only.
    assert.ok(bodyLines(pages[0]).some(line => /paragraph near the top/.test(line.text)));
    assert.equal(bodyLines(pages[1]).filter(line => /paragraph near the top/.test(line.text)).length, 0);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX tablefootnote prints table notes at the page bottom', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-table-'));
  try {
    const pages = compilePdf(root, 'table', fixture('footnote-table-en.tex'));
    const text = pageText(pages);
    assert.match(text, /First cell1/);
    const notes = noteLines(pages[0]);
    assert.ok(notes.some(line => /First table footnote/.test(line.text)));
    assert.ok(notes.some(line => /Second table footnote/.test(line.text)));
    assert.ok(notes.every(line => line.y0 > pages[0].height * .7));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX dblfnote splits the footnote area into two columns', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-dbl-'));
  try {
    const pages = compilePdf(root, 'dbl', fixture('footnote-dblfnote-en.tex'));
    const notes = noteLines(pages[0]);
    assert.ok(notes.length >= 4);
    const columns = new Set(notes.map(line => Math.round(line.x0 / 10)));
    assert.ok(columns.size >= 2, 'notes occupy more than one x column');
    const left = notes.filter(line => line.x0 < pages[0].width / 2);
    const right = notes.filter(line => line.x0 >= pages[0].width / 2);
    assert.ok(left.length >= 2 && right.length >= 2);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX footnote package collects notes from a minipage', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-package-'));
  try {
    const pages = compilePdf(root, 'package', fixture('footnote-package-en.tex'));
    const text = pageText(pages);
    assert.match(text, /Text inside the box/);
    assert.match(text, /Footnote collected inside the minipage/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX Chinese and mixed footnotes keep text, math and page reset', {
  skip: pdfSkip || !have('kpsewhich', ['ctexart.cls']) ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-cjk-'));
  try {
    const zh = compilePdf(root, 'zh', fixture('footnote-zh.tex'));
    assert.equal(zh.length, 2);
    assert.match(pageText([zh[0]]), /中文正文带一个脚注/);
    assert.match(pageText([zh[0]]), /第一条中文脚注/);
    assert.match(pageText([zh[1]]), /第二页重新编号/);
    assert.match(pageText([zh[1]]), /第四条中文脚注/);
    const secondNotes = noteLines(zh[1]);
    assert.match(secondNotes[0].text, /^1/, 'perpage restarts Chinese numbering');
    assert.match(pageText([zh[1]]), /a2\s*\+\s*b2/);

    const mixed = compilePdf(root, 'mixed', fixture('footnote-mixed.tex'));
    const mixedText = pageText(mixed);
    assert.match(mixedText, /中文与Latin/);
    assert.match(mixedText, /English 混排/);
    assert.match(mixedText, /包含/);
    const mixedNotes = noteLines(mixed[0]);
    assert.ok(mixedNotes.length >= 3);
    assert.ok(mixedNotes.some(line => /公式/.test(line.text)));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX footmisc bottom places notes below a bottom float', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-bottom-'));
  try {
    const bottom = compilePdf(root, 'bottom', fixture('footnote-bottom-en.tex'));
    const plain = compilePdf(root, 'plain',
      fixture('footnote-bottom-en.tex').replace('[bottom]{footmisc}', '{footmisc}'));
    const caption = pages => pages[0].lines.find(line => /Figure 1:/.test(line.text));
    const note = pages => noteLines(pages[0]).find(line => /A note for bottom ordering/.test(line.text));
    assert.ok(caption(bottom) && note(bottom));
    assert.ok(note(bottom).y0 > caption(bottom).y0,
      'bottom moves the note below the bottom float');
    assert.ok(note(plain).y0 < caption(plain).y0,
      'without bottom the note stays above the bottom float');
    assert.ok(note(bottom).y0 > bottom[0].height * .8, 'the note is at the page bottom');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('the same footmisc fixture compiles under memoir', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c12-memoir-'));
  try {
    const source = fixture('footnote-perpage-symbol-en.tex')
      .replace('\\documentclass[11pt]{article}', '\\documentclass[11pt]{memoir}');
    const pages = compilePdf(root, 'memoir', source);
    assert.ok(pages.length >= 2);
    assert.match(pageText([pages[0]]), /English prose with a first note/);
    assert.match(pageText([pages[1]]), /New page prose/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
