import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument, listPackageConfiguration, resolvePackages} from '../apps/web/latex/packages.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {
  enumitemShortLabel, listConfiguration, parseEnumerateTemplate,
} from '../apps/web/latex/list-numbering.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {WRAP_PDF_THRESHOLDS} from './compare-wrap-pdf.mjs';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const ARTICLE = '\\documentclass{article}\n';
const definitions = preamble => loadEnvironmentDefinitions(preamble);
const importOne = (source, environmentDefinitions) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions});
  assert.equal(nodes.length, 1, source.slice(0, 60));
  return nodes[0];
};
const findNode = (nodes, predicate) => {
  for (const node of nodes ?? []) {
    if (predicate(node)) return node;
    const found = findNode(node.content, predicate);
    if (found) return found;
  }
  return null;
};
const bodyOf = source => {
  const start = source.indexOf('\\begin{document}') + '\\begin{document}'.length;
  const end = source.lastIndexOf('\\end{document}');
  return source.slice(start, end);
};

// ---------------------------------------------------------------------------
// Package option resolution and load order.

test('enumitem shortlabels, inline, checklist and enumerate stay separate switches', () => {
  const short = listPackageConfiguration(ARTICLE + '\\usepackage[shortlabels]{enumitem}\n');
  assert.equal(short.shortlabels, true);
  assert.equal(short.inline, false);
  assert.equal(short.grammar, 'enumitem');
  assert.deepEqual(short.diagnostics, []);

  const inline = listPackageConfiguration(ARTICLE + '\\usepackage[inline]{enumitem}\n');
  assert.equal(inline.inline, true);
  assert.equal(inline.shortlabels, false);

  const checklist = listPackageConfiguration(ARTICLE +
    '\\usepackage{enumerate}\n\\usepackage[checklist]{enumitem}\n');
  assert.equal(checklist.inline, false);
  assert.equal(checklist.shortlabels, false);
  assert.equal(checklist.enumitem.effective, true);
  assert.equal(checklist.grammar, 'enumitem');
  assert.equal(checklist.diagnostics.length, 1);
  assert.equal(checklist.diagnostics[0].option, 'checklist');
  assert.equal(checklist.diagnostics[0].severity, 'error');

  const enumerateOnly = listPackageConfiguration(ARTICLE + '\\usepackage{enumerate}\n');
  assert.equal(enumerateOnly.enumerate.effective, true);
  assert.equal(enumerateOnly.grammar, 'enumerate');

  const enumitemLast = listPackageConfiguration(ARTICLE +
    '\\usepackage{enumerate}\n\\usepackage[shortlabels]{enumitem}\n');
  assert.equal(enumitemLast.grammar, 'enumitem');
  assert.equal(enumitemLast.shortlabels, true);

  const enumerateLast = listPackageConfiguration(ARTICLE +
    '\\usepackage[shortlabels]{enumitem}\n\\usepackage{enumerate}\n');
  assert.equal(enumerateLast.grammar, 'enumerate');
  assert.equal(enumerateLast.shortlabels, false);

  // enumitem's inline environments survive the enumerate package reclaiming
  // the plain enumerate environment; only the short-label converter is tied to
  // enumitem's own enumerate definition.
  const inlineThenEnumerate = listPackageConfiguration(ARTICLE +
    '\\usepackage[inline]{enumitem}\n\\usepackage{enumerate}\n');
  assert.equal(inlineThenEnumerate.inline, true);
  assert.equal(inlineThenEnumerate.grammar, 'enumerate');

  // A repeated enumitem load keeps the first option set, like LaTeX.
  const clash = listPackageConfiguration(ARTICLE +
    '\\usepackage[shortlabels]{enumitem}\n\\usepackage[inline]{enumitem}\n');
  assert.equal(clash.shortlabels, true);
  assert.equal(clash.inline, false);

  const loaded = definitions(ARTICLE + '\\usepackage[shortlabels,inline]{enumitem}\n');
  const config = listConfiguration(loaded);
  assert.equal(config.shortlabels, true);
  assert.equal(config.inline, true);

  // The exporter must not append enumitem to a document that chose the
  // enumerate package: inserting it after \begin{document} would silently
  // reinterpret the template as enumitem key/value syntax.
  const exported = resolvePackages(ARTICLE + '\\usepackage{enumerate}\n',
    '\\begin{enumerate}[(i)]\n\\item A\n\\end{enumerate}');
  assert.equal(exported.some(rule => rule.name === 'enumitem'), false);
});

test('enumitem short labels map every shorthand and keep the source spelling', () => {
  const cases = [
    ['a', '\\alph*', 'lower-alpha-bare'],
    ['A', '\\Alph*', 'upper-alpha-bare'],
    ['i', '\\roman*', 'lower-roman-bare'],
    ['I', '\\Roman*', 'upper-roman-bare'],
    ['1', '\\arabic*', 'decimal-bare'],
    ['(a)', '(\\alph*)', 'lower-alpha-parens'],
    ['a)', '\\alph*)', 'lower-alpha-paren'],
    ['i.', '\\roman*.', 'lower-roman-dot'],
    ['(1)', '(\\arabic*)', 'decimal-parens'],
    ['(\\alph*)', '(\\alph*)', 'lower-alpha-parens'],
    ['\\roman*.', '\\roman*.', 'lower-roman-dot'],
  ];
  for (const [short, template, style] of cases) {
    const parsed = enumitemShortLabel(short);
    assert.equal(parsed.template, template, short);
    assert.equal(parsed.style, style, short);
    assert.equal(parsed.ref, template, short);
  }
  assert.equal(enumitemShortLabel('aa'), null, 'a repeated shorthand is invalid');
  assert.equal(enumitemShortLabel('nosep'), null, 'known keys are not shorthands');

  const shortDefinitions = definitions(ARTICLE + '\\usepackage[shortlabels]{enumitem}\n');
  for (const [short, template, style] of cases) {
    const source = '\\begin{enumerate}[' + short + ']\n\\item Alpha.\n\\item Beta.\n\\end{enumerate}';
    const node = importOne(source, shortDefinitions);
    assert.equal(node.type, 'orderedList');
    assert.equal(node.attrs.labelStyle, style, short);
    assert.equal(node.attrs.shortLabel.template, template, short);
    assert.equal(node.attrs.enumitemLocal.ref.template, template, short);
    assert.equal(serialize(node).trimEnd(), source, short);
  }

  // Without shortlabels the same bytes must not become a label; the source is
  // preserved and the list keeps the default marker.
  const plain = definitions(ARTICLE + '\\usepackage{enumitem}\n');
  const source = '\\begin{enumerate}[a)]\n\\item Alpha.\n\\end{enumerate}';
  const node = importOne(source, plain);
  assert.equal(node.attrs.labelStyle, undefined);
  assert.equal(node.attrs.shortLabel, undefined);
  assert.equal(serialize(node).trimEnd(), source);
});

test('the enumerate package template drives label and ref only when it owns enumerate', () => {
  const parsed = parseEnumerateTemplate('Step 1:');
  assert.equal(parsed.label, 'Step \\arabic*:');
  assert.equal(parsed.ref, '\\arabic*');
  assert.equal(parsed.style, null);
  assert.equal(parseEnumerateTemplate('(i)').style, 'lower-roman-parens');
  assert.equal(parseEnumerateTemplate('{a}').counters, 0, 'braced text is literal');

  const cases = [
    ['(i)', '(\\roman*)', '\\roman*', 'lower-roman-parens'],
    ['a.', '\\alph*.', '\\alph*', 'lower-alpha-dot'],
    ['I', '\\Roman*', '\\Roman*', 'upper-roman-bare'],
    ['1.', '\\arabic*.', '\\arabic*', 'decimal-dot'],
    ['Step 1:', 'Step \\arabic*:', '\\arabic*', null],
  ];
  const enumerate = definitions(ARTICLE + '\\usepackage{enumerate}\n');
  for (const [template, label, ref, style] of cases) {
    const source = '\\begin{enumerate}[' + template + ']\n\\item Alpha.\n\\item Beta.\n\\end{enumerate}';
    const node = importOne(source, enumerate);
    assert.equal(node.attrs.enumerate.label, label, template);
    assert.equal(node.attrs.enumerate.ref, ref, template);
    assert.equal(node.attrs.enumerate.style, style, template);
    assert.equal(node.attrs.labelStyle, style ?? undefined, template);
    assert.equal(node.attrs.shortLabel, undefined, template);
    assert.equal(serialize(node).trimEnd(), source, template);
  }

  // enumerate loaded last wins the optional argument grammar.
  const enumerateLast = definitions(ARTICLE +
    '\\usepackage[shortlabels]{enumitem}\n\\usepackage{enumerate}\n');
  const templateNode = importOne(
    '\\begin{enumerate}[a.]\n\\item Alpha.\n\\end{enumerate}', enumerateLast);
  assert.equal(templateNode.attrs.enumerate.label, '\\alph*.');
  assert.equal(templateNode.attrs.shortLabel, undefined);

  // enumitem loaded last wins instead: the same bytes are a short label.
  const enumitemLast = definitions(ARTICLE +
    '\\usepackage{enumerate}\n\\usepackage[shortlabels]{enumitem}\n');
  const shortNode = importOne(
    '\\begin{enumerate}[a.]\n\\item Alpha.\n\\end{enumerate}', enumitemLast);
  assert.equal(shortNode.attrs.enumerate, undefined);
  assert.equal(shortNode.attrs.labelStyle, 'lower-alpha-dot');
});

test('checklist is diagnosed and never becomes a checkbox switch', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage{enumerate}',
    '    %\\usepackage{enumitem}',
    '\\usepackage[checklist]{enumitem}',
    '\\renewcommand{\\theenumi}{\\square{enumi}}',
    '\\renewcommand{\\labelenumi}{\\theenumi}',
    '\\begin{document}',
    '\\begin{enumerate}',
    '\\item One.',
    '\\item Two.',
    '\\end{enumerate}',
    '\\end{document}',
    '',
  ].join('\n');
  const parsed = parseDocument(source);
  const loaded = loadEnvironmentDefinitions(parsed.start);
  const config = listConfiguration(loaded);
  assert.equal(config.diagnostics.length, 1);
  assert.equal(config.diagnostics[0].option, 'checklist');
  const [list] = importBlocks(parsed.blocks[0], {engine: 'xelatex', environmentDefinitions: loaded});
  assert.equal(list.type, 'orderedList');
  assert.equal(list.attrs.checklist, undefined);
  assert.equal(list.attrs.shortLabel, undefined);
  // The invalid declaration and its diagnostic survive an untouched export.
  assert.equal(exportDocument(parsed, parsed.blocks.join('')), source);
});

// ---------------------------------------------------------------------------
// inline lists.

test('inline lists import as horizontal list nodes with before/after/itemjoin', () => {
  const inline = definitions(ARTICLE + '\\usepackage[inline]{enumitem}\n');
  for (const [environment, type] of [['enumerate*', 'orderedList'],
    ['itemize*', 'bulletList'], ['description*', 'descriptionList']]) {
    const item = environment === 'description*' ? '\\item[Term] body' : '\\item body';
    const source = '\\begin{' + environment + '}[itemjoin={; },itemjoin*=,before=\\bfseries,after=\\mdseries]\n' +
      item + '\n' + item + '\n\\end{' + environment + '}';
    const node = importOne(source, inline);
    assert.equal(node.type, type, environment);
    assert.equal(node.attrs.inline, true, environment);
    assert.equal(node.attrs.listEnvironment, environment, environment);
    assert.equal(node.attrs.enumitem.itemjoin, ';', environment);
    assert.equal(node.attrs.enumitem.itemjoinStar, '', environment);
    assert.equal(node.attrs.enumitem.before, '\\bfseries', environment);
    assert.equal(node.attrs.enumitem.after, '\\mdseries', environment);
    assert.equal(serialize(node).trimEnd(), source, environment);
  }

  // Without inline the same environments stay byte-exact Raw.
  const withoutInline = definitions(ARTICLE + '\\usepackage{enumitem}\n');
  for (const environment of ['enumerate*', 'itemize*', 'description*']) {
    const source = '\\begin{' + environment + '}\n\\item body\n\\end{' + environment + '}';
    const node = importOne(source, withoutInline);
    assert.equal(node.type, 'raw', environment);
    assert.equal(serialize(node), source, environment);
  }
});

test('a mid-paragraph inline list keeps the paragraph and edits stay local', () => {
  const inline = definitions(ARTICLE + '\\usepackage[inline]{enumitem}\n');
  const source = 'Before \\begin{enumerate*}[label=(\\alph*),itemjoin={; },' +
    'itemjoin*={AND}]\n\\item one with $x+y$\n\\item two\n\\item three\n' +
    '\\end{enumerate*} after.';
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: inline});
  assert.equal(nodes.length, 1);
  const paragraph = nodes[0];
  assert.equal(paragraph.type, 'blockquote');
  assert.equal(paragraph.attrs.latexEnvironment, 'inline-list');
  assert.equal(paragraph.attrs.inlineListParagraph, true);
  assert.deepEqual(paragraph.content.map(child => child.type),
    ['paragraph', 'orderedList', 'paragraph']);
  assert.equal(serialize(paragraph), source);

  const prefix = paragraph.content[0].content[0];
  prefix.text = 'Edited ';
  assert.equal(serialize(paragraph), source.replace('Before', 'Edited'));

  const list = paragraph.content[1];
  const itemText = findNode(list.content, node => node.type === 'text' && node.text === 'one with ');
  itemText.text = 'ONE with ';
  assert.equal(serialize(paragraph), source.replace('Before', 'Edited').replace('one with ', 'ONE with '));

  const math = findNode(list.content, node => node.type === 'math' && node.attrs.latex === 'x+y');
  math.attrs.latex = 'x-y';
  const edited = serialize(paragraph);
  assert.ok(edited.includes('ONE with $x-y$'));
  const again = importBlocks(edited, {engine: 'xelatex', environmentDefinitions: inline});
  assert.equal(serialize(again[0]), edited);
});

test('E262 parenum consumes the inline definition and its beamer namesake stays Raw', () => {
  const computing = loadEnvironmentDefinitions('\\documentclass{computing}\n', {
    readFile: name => name === 'computing.cls' ? fixture('custom-parenum-computing.sty') : null,
  });
  const parenum = importOne(
    '\\begin{parenum}\r\n\\item Alpha\r\n\\item Beta\r\n\\end{parenum}', computing);
  assert.equal(parenum.type, 'orderedList');
  assert.equal(parenum.attrs.inline, true);
  assert.equal(parenum.attrs.inlineEnvironment, 'enumerate*');
  assert.equal(parenum.attrs.latexEnvironment, 'parenum');

  const presentation = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{presentation}\n', {
    readFile: name => name === 'presentation.sty' ? fixture('custom-parenum-presentation.sty') : null,
  });
  const raw = importOne(
    '\\begin{parenum}\r\n\\item Alpha\r\n\\item Beta\r\n\\end{parenum}', presentation);
  assert.equal(raw.type, 'raw');
});

// ---------------------------------------------------------------------------
// Three-language source round-trip and local edits.

test('three language option fixtures reach a source fixed point and edit locally', () => {
  const fixtures = ['list-shortlabels-en.tex', 'list-enumerate-en.tex',
    'list-inline-en.tex', 'list-options-zh.tex'];
  for (const name of fixtures) {
    const source = fixture(name);
    const loaded = loadEnvironmentDefinitions(source);
    const body = bodyOf(source);
    const nodes = parseDocument(body, {fragment: true}).blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: loaded}));
    assert.ok(nodes.length > 0, name);
    assert.ok(!nodes.some(node => node.type === 'raw'), name);
    const serialized = serialize({type: 'doc', content: nodes}).trimEnd();
    const again = parseDocument(serialized, {fragment: true}).blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: loaded}));
    assert.equal(serialize({type: 'doc', content: again}).trimEnd(), serialized, name);
  }

  // A local text edit in each list kind changes only that run of source.
  const shortSource = fixture('list-shortlabels-en.tex');
  const short = importOne('\\begin{enumerate}[a)]\n\\item Alpha short item.\n' +
    '\\item Beta short item.\n\\end{enumerate}', loadEnvironmentDefinitions(shortSource));
  const text = findNode(short.content, node => node.type === 'text' && node.text === 'Alpha short item.');
  text.text = 'Changed short item.';
  assert.equal(serialize(short).trimEnd(),
    '\\begin{enumerate}[a)]\n\\item Changed short item.\n\\item Beta short item.\n\\end{enumerate}');

  const inlineSource = 'Before \\begin{enumerate*}[label=(\\alph*),itemjoin={; }]' +
    '\\item first with $x+y$\\item second\\end{enumerate*} after.';
  const inline = importOne(inlineSource,
    loadEnvironmentDefinitions(ARTICLE + '\\usepackage[inline]{enumitem}\n'));
  const math = findNode(inline.content, node => node.type === 'math' && node.attrs.latex === 'x+y');
  math.attrs.latex = 'x-y';
  assert.equal(serialize(inline), inlineSource.replace('$x+y$', '$x-y$'));

  const zhSource = fixture('list-options-zh.tex');
  const zhLoaded = loadEnvironmentDefinitions(zhSource);
  const zhBody = bodyOf(zhSource);
  const zhNodes = parseDocument(zhBody, {fragment: true}).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: zhLoaded}));
  const zhText = findNode(zhNodes, node => node.type === 'text' && node.text.includes('中文第一项'));
  assert.ok(zhText);
  const whole = zhNodes.map(serialize).join('');
  const original = zhText.text;
  zhText.text = original.replace('中文第一项', '中文首项');
  const changed = zhNodes.map(serialize).join('');
  assert.equal(changed, whole.replace('中文第一项', '中文首项'));
  zhText.text = original;
  assert.equal(zhNodes.map(serialize).join(''), whole);
});

// ---------------------------------------------------------------------------
// Real XeLaTeX PDF gate.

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
    words = [{'text': w[4], 'x0': w[0], 'y0': w[1], 'x1': w[2], 'y1': w[3]}
             for w in page.get_text('words')]
    lines, spans = [], []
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
                                  'origin': span.get('origin', [0, 0])})
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'words': words, 'lines': lines, 'spans': spans})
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

const allWords = pages => pages.flatMap((page, index) => page.words.map(word => ({page: index, ...word})));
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

test('XeLaTeX diagnoses the invalid enumitem checklist option', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c5-check-'));
  try {
    const source = '\\documentclass{article}\n\\usepackage{enumerate}\n' +
      '\\usepackage[checklist]{enumitem}\n\\begin{document}\n' +
      '\\begin{enumerate}\n\\item One.\n\\end{enumerate}\n\\end{document}\n';
    writeFileSync(join(root, 'check.tex'), source);
    try {
      run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'check.tex'], root);
    } catch {}
    const log = readFileSync(join(root, 'check.log'), 'utf8');
    assert.match(log, /Unknown option `checklist' for package `enumitem'/);
    assert.doesNotMatch(log, /checkbox/i);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('shortlabels PDF keeps every shorthand and the label-based ref', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c5-short-'));
  try {
    const pages = compilePdf(root, 'short', fixture('list-shortlabels-en.tex'));
    const text = pageText(pages);
    for (const marker of ['a)', '(A)', 'i.', '1)']) {
      assert.ok(allWords(pages).some(word => word.text === marker), marker);
    }
    assert.match(text, /Reference to the short item is b\)\./);
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('enumerate package PDF keeps template labels and bare counter refs', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c5-enum-'));
  try {
    const pages = compilePdf(root, 'enum', fixture('list-enumerate-en.tex'));
    const text = pageText(pages);
    for (const marker of ['(i)', '(ii)', 'a.', 'I', '1.', 'Step 1:']) {
      assert.ok(text.includes(marker), marker);
    }
    assert.match(text, /Reference to the second template item is ii\./);
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('inline PDF stays in the paragraph across itemjoin, itemjoin* and a page', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c5-inline-'));
  try {
    const pages = compilePdf(root, 'inline', fixture('list-inline-en.tex'));
    assert.ok(pages.length >= 2, 'inline fixture spans pages');
    const words = allWords(pages);
    const text = pageText(pages);
    assert.match(text, /Inline English before \(a\)/);
    // itemjoin* replaces the join before the last item with the literal code.
    assert.match(text, /mathand\(c\)/);
    assert.match(text, /trailing prose after the list/);
    assert.match(pageText([pages[1]]), /i\. one,ii\. two,iii\. three closes/);

    // (b) and (c) are mid-line, not the start of a block item.
    const middle = words.find(word => word.text.includes('(b)'));
    const last = words.find(word => word.text.includes('(c)'));
    assert.ok(middle && middle.text.indexOf('(b)') > 0, 'second inline label follows text');
    assert.ok(last && last.text.indexOf('(c)') > 0, 'third inline label follows text');

    // The bullets share one baseline and sit inside the running paragraph.
    const bullets = words.filter(word => word.text.includes('•'));
    assert.equal(bullets.length, 2);
    assert.ok(Math.abs(bullets[0].y0 - bullets[1].y0) < WRAP_PDF_THRESHOLDS.relativeBaseline,
      `bullet baselines ${bullets[0].y0} ${bullets[1].y0}`);
    assert.ok(bullets[1].x0 > bullets[0].x1);
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('a long inline list keeps one paragraph but paginates between its lines', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c5-pages-'));
  try {
    const items = Array.from({length: 48}, (_, index) =>
      `\\item inline entry ${index + 1} carries enough words to fill several lines of the same paragraph without any display block`).join('\n');
    const source = '\\documentclass[11pt]{article}\n\\usepackage[margin=1in]{geometry}\n' +
      '\\usepackage[inline]{enumitem}\n\\begin{document}\n' +
      'Long inline paragraph begins here \\begin{enumerate*}[label=(\\arabic*),itemjoin={; }]\n' +
      items + '\n\\end{enumerate*} and the paragraph ends after the page break.\n\\end{document}\n';
    const pages = compilePdf(root, 'pages', source);
    assert.ok(pages.length >= 2, `long inline list spans ${pages.length} page(s)`);
    const words = allWords(pages);
    const first = words.find(word => word.text.includes('(1)'));
    const last = words.find(word => word.text.includes('(48)'));
    assert.ok(first && first.page === 0, 'first inline item starts on page 1');
    assert.ok(last && last.page > 0, 'last inline item crosses to a later page');
    assert.match(pageText([pages[pages.length - 1]]), /paragraph ends after the page break/);
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('Chinese shortlabels and inline lists keep CJK-Latin glue on the line', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c5-zh-'));
  try {
    const pages = compilePdf(root, 'zh', fixture('list-options-zh.tex'));
    const words = allWords(pages);
    const text = pageText(pages);
    assert.match(text, /中文第一项/);
    assert.match(text, /引用短标签项第b\)/);
    const inlineLabel = words.find(word => word.text.includes('(一)'));
    const middle = words.find(word => word.text.includes('(二)'));
    const last = words.find(word => word.text.includes('(三)'));
    assert.ok(inlineLabel && middle && last);
    assert.ok(middle.text.indexOf('(二)') > 0, 'Chinese second label is mid-line');
    assert.ok(last.text.indexOf('(三)') > 0, 'Chinese third label is mid-line');
    assert.match(text, /以及/);
    const chineseWord = words.find(word => word.text === '中文与Latin');
    assert.ok(chineseWord, 'CJK and Latin glyphs stay in one glued run');
    assert.ok(/[\u4e00-\u9fff]/.test(chineseWord.text) && /[A-Za-z]/.test(chineseWord.text));
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
