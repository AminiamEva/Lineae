import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {Node as PMNode, Schema} from '@tiptap/pm/model';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {pifontLabelCode, pifontLabelCommand} from '../apps/web/latex/list-numbering.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {WRAP_PDF_THRESHOLDS} from './compare-wrap-pdf.mjs';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const bodyOf = source => {
  const start = source.indexOf('\\begin{document}') + '\\begin{document}'.length;
  const end = source.lastIndexOf('\\end{document}');
  return source.slice(start, end);
};
const environmentBody = (source, name) => {
  const body = bodyOf(source).trim();
  const open = '\\begin{' + name + '}';
  const close = '\\end{' + name + '}';
  const from = body.indexOf(open);
  const to = body.lastIndexOf(close);
  return body.slice(from, to + close.length);
};
const importOne = (source, environmentDefinitions) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions});
  assert.equal(nodes.length, 1, source.slice(0, 60));
  return nodes[0];
};
const importFragment = (source, environmentDefinitions) =>
  parseDocument(source, {fragment: true}).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions}));
const findNode = (nodes, predicate) => {
  for (const node of nodes ?? []) {
    if (predicate(node)) return node;
    const found = findNode(node.content, predicate);
    if (found) return found;
  }
  return null;
};
const listNodes = node => {
  const lists = [];
  const walk = current => {
    if (['orderedList', 'bulletList', 'descriptionList'].includes(current?.type)) lists.push(current);
    for (const child of current?.content ?? []) walk(child);
  };
  walk(node);
  return lists;
};

const LIST_SCHEMA = new Schema({nodes: {
  doc: {content: 'block*', attrs: {layoutPreamble: {default: ''}}},
  text: {group: 'inline'},
  paragraph: {content: 'inline*', group: 'block'},
  heading: {group: 'block', content: 'inline*', attrs: {
    level: {default: 1}, command: {default: null}, numbered: {default: true},
    label: {default: null}}},
  theoremBlock: {content: 'block+', group: 'block', attrs: {
    kind: {default: ''}, title: {default: null}}},
  label: {inline: true, atom: true, group: 'inline', attrs: {
    key: {default: ''}, command: {default: null}, sourceCommand: {default: null},
    starred: {default: false}}},
  math: {inline: true, atom: true, group: 'inline', attrs: {latex: {default: ''}}},
  ref: {inline: true, atom: true, group: 'inline', attrs: {
    key: {default: ''}, command: {default: null}, sourceCommand: {default: null},
    starred: {default: false}}},
  orderedList: {content: 'listItem+', group: 'block', attrs: {
    start: {default: null}, enumitem: {default: null}, listVariant: {default: null},
    latexEnvironment: {default: null}, customList: {default: false},
    customListSource: {default: null}, labelStyle: {default: null}}},
  bulletList: {content: 'listItem+', group: 'block', attrs: {
    start: {default: null}, enumitem: {default: null}, listVariant: {default: null},
    latexEnvironment: {default: null}, customList: {default: false},
    customListSource: {default: null}, marker: {default: null}}},
  listItem: {content: 'paragraph+', attrs: {itemLabel: {default: null}}},
}});

const numbersFor = (source, definitions = loadEnvironmentDefinitions(source)) => {
  const nodes = importFragment(bodyOf(source), definitions);
  assert.ok(!nodes.some(node => node.type === 'raw'), 'fixture has an unsupported block');
  const doc = LIST_SCHEMA.nodeFromJSON({
    type: 'doc', attrs: {layoutPreamble: source}, content: nodes,
  });
  return {nodes, numbers: documentNumbers(doc)};
};

// ---------------------------------------------------------------------------
// pifont: mandatory symbol, fixed and auto-incrementing labels.

test('dinglist and Pilist keep the symbol font and a fixed label code', () => {
  const definitions = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{pifont}\n');
  const ding = importOne(
    '\\begin{dinglist}{74}\n\\item One.\n\\item Two.\n\\end{dinglist}', definitions);
  assert.equal(ding.type, 'bulletList');
  assert.equal(ding.attrs.latexEnvironment, 'dinglist');
  assert.equal(ding.attrs.listVariant.kind, 'pifont');
  assert.equal(ding.attrs.listVariant.font, 'pzd');
  assert.equal(ding.attrs.listVariant.auto, false);
  assert.equal(ding.attrs.listVariant.symbol, '74');
  assert.equal(ding.attrs.listVariant.symbolCode, 74);
  assert.equal(pifontLabelCode(ding.attrs.listVariant, 1), 74);
  assert.equal(pifontLabelCode(ding.attrs.listVariant, 9), 74);
  assert.equal(pifontLabelCommand(ding.attrs.listVariant, 9),
    String.raw`\Pisymbol{pzd}{74}`);

  const pi = importOne(
    '\\begin{Pilist}{psy}{\'254}\n\\item One.\n\\end{Pilist}', definitions);
  assert.equal(pi.type, 'bulletList');
  assert.equal(pi.attrs.listVariant.font, 'psy');
  assert.equal(pi.attrs.listVariant.symbol, "'254");
  assert.equal(pi.attrs.listVariant.symbolCode, 172);
  assert.equal(pifontLabelCode(pi.attrs.listVariant, 4), 172);
  assert.equal(pifontLabelCommand(pi.attrs.listVariant, 4),
    String.raw`\Pisymbol{psy}{172}`);
});

test('Piautolist and dingautolist increment the character code with the item', () => {
  const definitions = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{pifont}\n');
  const auto = importOne(
    '\\begin{Piautolist}{pzd}{\'254}\n\\item One.\n\\item Two.\n\\item Three.\n\\end{Piautolist}',
    definitions);
  assert.equal(auto.type, 'orderedList');
  assert.equal(auto.attrs.listVariant.kind, 'pifont');
  assert.equal(auto.attrs.listVariant.auto, true);
  assert.equal(auto.attrs.listVariant.startCode, 172);
  assert.deepEqual([1, 2, 3].map(ordinal =>
    pifontLabelCode(auto.attrs.listVariant, ordinal)), [172, 173, 174]);
  assert.equal(pifontLabelCommand(auto.attrs.listVariant, 3),
    String.raw`\Pisymbol{pzd}{174}`);
  assert.equal(auto.attrs.customListSource.source,
    '\\begin{Piautolist}{pzd}{\'254}\n\\item One.\n\\item Two.\n\\item Three.\n\\end{Piautolist}');

  const ding = importOne(
    '\\begin{dingautolist}{\'56}\n\\item One.\n\\item Two.\n\\end{dingautolist}', definitions);
  assert.equal(ding.type, 'orderedList');
  assert.equal(ding.attrs.listVariant.font, 'pzd');
  assert.equal(ding.attrs.listVariant.symbolCode, 46);
  assert.deepEqual([1, 2, 3].map(ordinal =>
    pifontLabelCode(ding.attrs.listVariant, ordinal)), [46, 47, 48]);
});

test('missing symbol glyphs are still modelled, while dynamic codes stay Raw', () => {
  const definitions = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{pifont}\n');
  const missing = importOne(
    '\\begin{Pilist}{psy}{0}\n\\item Body.\n\\end{Pilist}', definitions);
  assert.equal(missing.type, 'bulletList');
  assert.equal(missing.attrs.listVariant.symbolCode, 0);
  assert.equal(serialize(missing).trim(),
    '\\begin{Pilist}{psy}{0}\n\\item Body.\n\\end{Pilist}');

  const dynamic = '\\begin{Piautolist}{pzd}{\\value{dingsymbol}}\n\\item Body.\n\\end{Piautolist}';
  const raw = importOne(dynamic, definitions);
  assert.equal(raw.type, 'raw');
  assert.equal(serialize(raw), dynamic);

  const withoutPackage = importOne(
    '\\begin{dinglist}{74}\n\\item Body.\n\\end{dinglist}',
    loadEnvironmentDefinitions('\\documentclass{article}\n'));
  assert.equal(withoutPackage.type, 'raw');
  assert.equal(serialize(withoutPackage), '\\begin{dinglist}{74}\n\\item Body.\n\\end{dinglist}');
});

test('pifont lists round-trip CRLF and local edits splice only the item body', () => {
  const definitions = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{pifont}\n');
  const source = [
    '\\begin{Piautolist}{pzd}{120}',
    '\\item First with $x+y$.',
    '',
    'Continuation paragraph.',
    '\\item Second.',
    '\\end{Piautolist}',
  ].join('\r\n');
  const list = importOne(source, definitions);
  assert.equal(serialize(list), source + '\n\n');
  assert.deepEqual(importOne(serialize(list).trimEnd(), definitions), list);

  const first = findNode(list.content, node => node.type === 'text' && node.text === 'First with ');
  first.text = 'Changed with ';
  assert.equal(serialize(list), source.replace('First with ', 'Changed with ') + '\n\n');
  first.text = 'First with ';
  assert.equal(serialize(list), source + '\n\n');
});

// ---------------------------------------------------------------------------
// enumitem \newlist: itemize labels, four levels and per-item refs.

test('todolist is a two-level newlist over itemize with the square label', () => {
  const source = fixture('list-newlist-en.tex');
  const definitions = loadEnvironmentDefinitions(source);
  const nodes = importFragment(bodyOf(source), definitions);
  const todo = nodes.find(node => node.attrs?.latexEnvironment === 'todolist');
  assert.ok(todo);
  assert.equal(todo.type, 'bulletList');
  assert.equal(todo.attrs.listVariant.kind, 'newlist');
  assert.equal(todo.attrs.listVariant.base, 'itemize');
  assert.equal(todo.attrs.marker, '□');
  assert.equal(todo.attrs.enumitem.label.template, '$\\square$');
  const nested = findNode(todo.content, node => node.type === 'bulletList');
  assert.ok(nested);
  assert.equal(nested.attrs.latexEnvironment, 'todolist');
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  assert.equal(serialize(todo).trimEnd(), [
    '\\begin{todolist}',
    '\t\\item TodoOne.',
    '\t\\begin{todolist}',
    '\t\t\\item TodoNestedOne.',
    '\t\\end{todolist}',
    '\\end{todolist}',
  ].join(eol));
});

test('myenumerate reaches four levels with arabic, Roman, Alph and roman labels', () => {
  const source = fixture('list-newlist-en.tex');
  const definitions = loadEnvironmentDefinitions(source);
  const nodes = importFragment(bodyOf(source), definitions);
  const outer = nodes.find(node => node.attrs?.latexEnvironment === 'myenumerate');
  assert.ok(outer);
  const lists = listNodes(outer);
  assert.equal(lists.length, 4);
  assert.deepEqual(lists.map(list => list.attrs.enumitem.label.template),
    ['(\\arabic*)', '(\\Roman*)', '(\\Alph*)', '(\\roman*)']);
  assert.deepEqual(lists.map(list => list.attrs.enumitem.label.style),
    ['decimal-parens', 'upper-roman-parens', 'upper-alpha-parens', 'lower-roman-parens']);
  const expected = environmentBody(source, 'myenumerate');
  assert.equal(serialize(outer).trimEnd(), expected);

  const fourth = findNode(lists[3].content, node => node.type === 'text' && node.text.includes('MyLevelFour'));
  fourth.text = fourth.text.replace('MyLevelFour', 'ChangedLevelFour');
  assert.ok(serialize(outer).includes('ChangedLevelFour.'));
  fourth.text = fourth.text.replace('ChangedLevelFour', 'MyLevelFour');
  assert.equal(serialize(outer).trimEnd(), expected);
});

test('defenum refs use the enclosing theorem counter and the item counter', () => {
  const source = fixture('list-newlist-en.tex');
  const {numbers} = numbersFor(source);
  const byKey = Object.fromEntries(numbers.labels.map(label => [label.key, label]));
  assert.equal(byKey['def:a'].number, '1.a');
  assert.equal(byKey['def:j'].number, '1.j', 'the tenth item still fits the alph counter');
  assert.equal(byKey['defprop:h'].number, '2.viii', 'the second definition and an eight-item roman ref');
  assert.equal(byKey['bsp:one'].number, '1.1');
  assert.equal(byKey['bem:one'].number, '1.a');
  assert.equal(byKey['item:four'].number, '(i)', 'nested myenumerate ref defaults to its label');
  for (const key of ['def:a', 'def:j', 'defprop:h', 'bsp:one', 'bem:one', 'item:four']) {
    assert.equal(byKey[key].kind, 'item', key);
  }
});

test('setlist and newlist declarations in a loaded style file reach the list model', () => {
  const style = String.raw`\newlist{defenum}{enumerate}{1}
\setlist[defenum]{label=\alph*),ref=\textup{\thedefinition.\alph*}}
\crefalias{defenumi}{definition}
\newlist{bspenum}{enumerate}{1}
\setlist[bspenum]{label=\arabic*),ref=\textup{\thebeispiel.\arabic*}}`;
  const source = String.raw`\documentclass{article}
\usepackage{enumitem}
\newtheorem{definition}{Definition}
\newtheorem{beispiel}{Beispiel}
\usepackage{shortcuts}
\begin{document}
\begin{definition}
\begin{defenum}
\item Alpha.\label{style:a}
\item Beta.\label{style:b}
\end{defenum}
\end{definition}
\end{document}
`;
  const definitions = loadEnvironmentDefinitions(source, {
    readFile: name => name === 'shortcuts.sty' ? style : null,
  });
  assert.equal(definitions.files.includes('shortcuts.sty'), true);
  const {nodes, numbers} = numbersFor(source, definitions);
  const defenum = findNode(nodes, node => node.type === 'orderedList');
  assert.equal(defenum.attrs.enumitem.label.template, '\\alph*)');
  assert.equal(defenum.attrs.enumitem.explicitRef.template,
    String.raw`\textup{\thedefinition.\alph*}`);
  const byKey = Object.fromEntries(numbers.labels.map(label => [label.key, label]));
  assert.equal(byKey['style:a'].number, '1.a');
  assert.equal(byKey['style:b'].number, '1.b');
});

test('newlist definitions stay source-backed and never expand on export', () => {
  for (const name of ['list-newlist-en.tex', 'list-newlist-zh.tex', 'list-newlist-mixed.tex']) {
    const source = fixture(name);
    const parsed = parseDocument(source);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')).trimEnd(), source.trimEnd(), name);
    const definitions = loadEnvironmentDefinitions(source);
    const nodes = importFragment(bodyOf(source), definitions);
    assert.ok(!nodes.some(node => node.type === 'raw'), name);
    const text = nodes.map(serialize).join('');
    assert.ok(text.includes('\\begin{defenum}'), name);
    assert.ok(text.includes('\\begin{myenumerate}'), name);
    assert.ok(text.includes('\\begin{todolist}'), name);
    const again = importFragment(text, definitions);
    assert.equal(again.map(serialize).join('').trimEnd(), text.trimEnd(), name);
  }
});

test('pifont and newlist bodies survive import-export-reimport byte for byte', () => {
  for (const name of ['list-pifont-en.tex', 'list-pifont-zh.tex', 'list-pifont-mixed.tex',
    'list-newlist-en.tex', 'list-newlist-zh.tex', 'list-newlist-mixed.tex']) {
    const source = fixture(name);
    const definitions = loadEnvironmentDefinitions(source);
    const nodes = importFragment(bodyOf(source), definitions);
    assert.ok(!nodes.some(node => node.type === 'raw'), name);
    const text = nodes.map(serialize).join('').trimEnd();
    const again = importFragment(text + '\n', definitions);
    assert.equal(again.map(serialize).join('').trimEnd(), text, name);
    assert.ok(!text.includes('\\begin{enumerate}[label='), name + ' must not expand newlist');
  }
});

// ---------------------------------------------------------------------------
// Real XeLaTeX PDF gate: glyph bbox, left edge, baseline and reference text.

const have = (command, args = ['--version']) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; } catch { return false; }
};
const hasFile = file => {
  try { execFileSync('kpsewhich', [file], {stdio: ['ignore', 'pipe', 'ignore']}); return true; }
  catch { return false; }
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
    words, spans, lines = [], [], []
    for word in page.get_text('words'):
        words.append({'text': word[4], 'x0': word[0], 'y0': word[1], 'x1': word[2], 'y1': word[3]})
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            text = ''.join(span.get('text', '') for span in line.get('spans', []))
            if text.strip():
                lines.append({'text': text, 'bbox': line['bbox']})
            for span in line.get('spans', []):
                if span.get('text', '').strip():
                    spans.append({'text': span['text'], 'bbox': span['bbox'],
                                  'origin': span.get('origin', [0, 0]),
                                  'font': span.get('font', '')})
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'words': words, 'spans': spans, 'lines': lines})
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

const allSpans = pages => pages.flatMap((page, index) => page.spans.map(span => ({page: index, ...span})));
const pageText = pages => pages.map(page => page.lines.map(line => line.text).join('\n')).join('\n\f\n');
const span = (pages, text) => allSpans(pages).find(entry => entry.text.includes(text));
const insidePage = pages => {
  for (const [index, page] of pages.entries()) {
    for (const word of page.words) {
      assert.ok(word.x0 > 8, `page ${index + 1} left edge ${word.x0} of ${word.text}`);
      assert.ok(word.x1 < page.width - 8, `page ${index + 1} right edge ${word.x1} of ${word.text}`);
    }
  }
};
const symbolFont = font => /Dingbats|StandardSymL|Symbol/.test(font ?? '');
const allLines = pages => pages.flatMap((page, index) => page.lines.map(line => ({page: index, ...line})));
const glyphFor = (pages, bodyText) => {
  const line = allLines(pages).find(entry => entry.text.includes(bodyText));
  assert.ok(line, bodyText);
  const spans = allSpans(pages).filter(entry => entry.page === line.page &&
    entry.bbox[1] >= line.bbox[1] - .6 && entry.bbox[3] <= line.bbox[3] + .6);
  const glyph = spans.find(entry => symbolFont(entry.font));
  assert.ok(glyph, 'symbol glyph on ' + bodyText);
  const body = spans.find(entry => !symbolFont(entry.font) && entry.bbox[0] > glyph.bbox[2] - 1);
  assert.ok(body, 'body span on ' + bodyText);
  return {body, glyph};
};

test('pifont PDF puts the real Dingbat glyph in the label box and refs it', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c7-pifont-'));
  try {
    const pages = compilePdf(root, 'pifont', fixture('list-pifont-en.tex'));
    const ding = glyphFor(pages, 'DingItemOne.');
    assert.ok(ding.glyph.bbox[0] < ding.body.bbox[0]);
    assert.ok(Math.abs(ding.glyph.bbox[2] - (ding.body.bbox[0] - 5.455)) < 1,
      'label box right edge sits one labelsep before the body');
    assert.ok(Math.abs(ding.glyph.origin[1] - ding.body.origin[1]) < .5,
      'label and body share the baseline');

    const pi = glyphFor(pages, 'PiItemOne.');
    assert.match(pi.glyph.font, /StandardSymL|Symbol/);
    const autoOne = glyphFor(pages, 'AutoItemOne.');
    const autoTwo = glyphFor(pages, 'AutoItemTwo.');
    assert.notEqual(autoOne.glyph.text, autoTwo.glyph.text,
      'Piautolist advances to the next Dingbat character');

    const referenceLine = pages[0].lines.find(line => line.text.startsWith('References:'));
    assert.ok(referenceLine);
    assert.ok(referenceLine.text.includes(autoOne.glyph.text) &&
      referenceLine.text.includes(autoTwo.glyph.text),
      'the reference text is the same symbol used by the item labels');

    const missing = span(pages, 'MissingGlyphBody.');
    assert.ok(missing);
    assert.ok(Math.abs(missing.bbox[0] - ding.body.bbox[0]) < 1,
      'a missing glyph keeps the same body left edge');

    const dingAutoOne = glyphFor(pages, 'DingAutoOne.');
    const dingAutoTwo = glyphFor(pages, 'DingAutoTwo.');
    assert.notEqual(dingAutoOne.glyph.text, dingAutoTwo.glyph.text);
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('newlist PDF keeps four-level markers, square labels and wide refs', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c7-newlist-'));
  try {
    const pages = compilePdf(root, 'newlist', fixture('list-newlist-en.tex'));
    const text = pageText(pages);
    for (const marker of ['(1)', '(I)', '(A)', '(i)']) assert.ok(text.includes(marker), marker);
    assert.ok(text.includes('□TodoOne.'));
    assert.match(text, /References: 1\.a, 1\.j, 2\.viii, 1\.1, 1\.a, \(i\)\./);

    const bodies = ['MyLevelOne.', 'MyLevelTwo.', 'MyLevelThree.', 'MyLevelFour.']
      .map(name => span(pages, name));
    assert.ok(bodies.every(Boolean));
    for (let index = 1; index < bodies.length; index++) {
      assert.ok(bodies[index].bbox[0] > bodies[index - 1].bbox[0] + .5,
        'each nested level moves the body right');
    }
    const todo = span(pages, 'TodoOne.');
    const todoNested = span(pages, 'TodoNestedOne.');
    assert.ok(todoNested.bbox[0] > todo.bbox[0] + .5);
    const square = allSpans(pages).find(entry => entry.text === '□' && entry.font === 'MSAM10');
    assert.ok(square && square.bbox[2] <= todo.bbox[0] + WRAP_PDF_THRESHOLDS.left);

    const wideLabel = span(pages, '(viii)');
    const wideBody = span(pages, 'PropTheta.');
    assert.ok(wideLabel && wideBody);
    assert.ok(wideLabel.bbox[2] <= wideBody.bbox[0] + WRAP_PDF_THRESHOLDS.left,
      'a wide roman ref stays inside its label box');
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('pifont Chinese and mixed PDFs keep glyph labels, symbols and refs', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c7-pifont-cjk-'));
  try {
    const zh = compilePdf(root, 'zh', fixture('list-pifont-zh.tex'));
    assert.match(pageText(zh), /中文钉子项一/);
    assert.match(pageText(zh), /引用：.*与/);
    const zhDing = glyphFor(zh, '中文钉子项一。');
    assert.ok(symbolFont(zhDing.glyph.font));
    insidePage(zh);

    const mixed = compilePdf(root, 'mixed', fixture('list-pifont-mixed.tex'));
    assert.match(pageText(mixed), /MixedDingOne 中文混排/);
    const mixedDing = glyphFor(mixed, 'MixedDingOne 中文混排。');
    assert.ok(symbolFont(mixedDing.glyph.font));
    const mixedAuto = glyphFor(mixed, 'MixedAutoOne 中文自动混排。');
    const referenceLine = mixed[0].lines.find(line => line.text.startsWith('引用：'));
    assert.ok(referenceLine && referenceLine.text.includes(mixedAuto.glyph.text));
    insidePage(mixed);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('newlist Chinese and mixed PDFs keep counters, square labels and ref text', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c7-newlist-cjk-'));
  try {
    const zh = compilePdf(root, 'zh', fixture('list-newlist-zh.tex'));
    const zhText = pageText(zh);
    assert.match(zhText, /中文待办一/);
    assert.match(zhText, /引用：1\.a、1\.j 与\(i\)。/);
    assert.ok(zhText.includes('□'));
    for (const marker of ['(1)', '(I)', '(A)', '(i)']) assert.ok(zhText.includes(marker), marker);
    insidePage(zh);

    const mixed = compilePdf(root, 'mixed', fixture('list-newlist-mixed.tex'));
    const mixedText = pageText(mixed);
    assert.match(mixedText, /MixedTodoOne 中文待办/);
    assert.match(mixedText, /引用：1\.a、1\.j 与\(i\)。/);
    assert.ok(mixedText.includes('□'));
    insidePage(mixed);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('article and ctexart keep pifont and newlist text/math/undo local', () => {
  for (const [name, source] of [
    ['article', fixture('list-newlist-en.tex')],
    ['ctexart', fixture('list-newlist-mixed.tex')],
  ]) {
    const definitions = loadEnvironmentDefinitions(source);
    const nodes = importFragment(bodyOf(source), definitions);
    const list = findNode(nodes, node => node.type === 'orderedList' &&
      node.attrs?.latexEnvironment === 'myenumerate');
    assert.ok(list, name);
    const original = serialize(list);
    const text = findNode(list.content, node => node.type === 'text' && node.text.includes('MixedLevelOne'));
    if (text) {
      text.text = text.text.replace('MixedLevelOne', 'ChangedLevelOne');
      assert.ok(serialize(list).includes('ChangedLevelOne'));
      text.text = text.text.replace('ChangedLevelOne', 'MixedLevelOne');
      assert.equal(serialize(list), original, name);
    }
    const math = findNode(list.content, node => node.type === 'math');
    if (math) {
      const latex = math.attrs.latex;
      math.attrs.latex = 'x-y';
      assert.ok(serialize(list).includes('$x-y$'));
      math.attrs.latex = latex;
      assert.equal(serialize(list), original, name);
    }
    const preview = PMNode.fromJSON(LIST_SCHEMA, {
      type: 'doc', attrs: {layoutPreamble: source}, content: nodes,
    });
    assert.ok(preview.textContent.includes('MyLevelOne') ||
      preview.textContent.includes('MixedLevelOne'), name);
  }
});
