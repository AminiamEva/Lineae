import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {Node as PMNode, Schema} from '@tiptap/pm/model';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument, listPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {
  ancestorListOrdinals, listPresentation, listVariantLabel, parseParalistDeclarations,
} from '../apps/web/latex/list-numbering.mjs';
import {resolveListLayout, listGeometryFor} from '../apps/web/latex/typeset-layout.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const ARTICLE = '\\documentclass{article}\n';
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
const bodyOf = source => {
  const start = source.indexOf('\\begin{document}') + '\\begin{document}'.length;
  const end = source.lastIndexOf('\\end{document}');
  return source.slice(start, end);
};

// ---------------------------------------------------------------------------
// Package options and declarations.

test('paralist options stay package options and are never enumitem keys', () => {
  const plain = listPackageConfiguration(ARTICLE + '\\usepackage{paralist}\n');
  assert.equal(plain.paralist.loaded, true);
  assert.deepEqual(plain.paralist.options, []);
  assert.equal(plain.paralist.pointlessenum, false);
  assert.equal(plain.paralist.flushleft, false);
  assert.equal(plain.enumitem.loaded, false);
  assert.equal(plain.grammar, 'paralist');
  assert.equal(plain.itemGrammar, 'paralist');

  const enumitemLast = listPackageConfiguration(
    ARTICLE + '\\usepackage{paralist}\n\\usepackage{enumitem}\n');
  assert.equal(enumitemLast.grammar, 'enumitem');
  const paralistLast = listPackageConfiguration(
    ARTICLE + '\\usepackage{enumitem}\n\\usepackage{paralist}\n');
  assert.equal(paralistLast.grammar, 'paralist');

  const adjust = listPackageConfiguration(ARTICLE + '\\usepackage[alwaysadjust]{paralist}\n');
  assert.deepEqual(adjust.paralist.options, ['alwaysadjust']);
  assert.equal(adjust.paralist.alwaysadjust, true);
  assert.deepEqual(adjust.enumitem.options, []);

  const pointless = listPackageConfiguration(
    ARTICLE + '\\usepackage[pointlessenum,flushleft]{paralist}\n');
  assert.deepEqual(pointless.paralist.options, ['pointlessenum', 'flushleft']);
  assert.equal(pointless.paralist.pointlessenum, true);
  assert.equal(pointless.paralist.flushleft, true);
  assert.equal(pointless.paralist.alwaysadjust, false);

  const mdw = listPackageConfiguration(ARTICLE + '\\usepackage{mdwlist}\n');
  assert.equal(mdw.mdwlist.loaded, true);
  assert.equal(mdw.paralist.loaded, false);
});

test('\\setdefaultenum, \\setdefaultitem, \\setdefaultleftmargin and \\pl... lengths stay literal', () => {
  const preamble = String.raw`\documentclass{article}
\usepackage{paralist}
\setdefaultenum{1.}{(a)}{i.}{A.}
\setdefaultitem{\textbullet}{\textendash}{}{}
\setdefaultleftmargin{1.5em}{}{}{}{}{}
\setlength{\pltopsep}{2pt plus 1pt}
\setlength{\plitemsep}{3pt}
\setlength{\plpartopsep}{1pt}
\setlength{\plparsep}{4pt}`;
  const declarations = parseParalistDeclarations(preamble);
  assert.deepEqual(declarations.enumLabels, ['1.', '(a)', 'i.', 'A.']);
  assert.deepEqual(declarations.itemLabels, ['\\textbullet', '\\textendash', '', '']);
  assert.deepEqual(declarations.leftMargins, ['1.5em', '', '', '', '', '']);
  assert.deepEqual(declarations.lengths, {
    pltopsep: '2pt plus 1pt', plitemsep: '3pt', plpartopsep: '1pt', plparsep: '4pt',
  });

  const definitions = loadEnvironmentDefinitions(preamble);
  const [list] = importBlocks(
    String.raw`\begin{compactenum}
\item One.
\item Two.
\end{compactenum}`, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(list.attrs.listVariant.kind, 'paralist');
  assert.equal(list.attrs.listVariant.compact, true);
  assert.deepEqual(list.attrs.listVariant.enumLabels, ['1.', '(a)', 'i.', 'A.']);
  assert.deepEqual(list.attrs.listVariant.lengths,
    {pltopsep: '2pt plus 1pt', plitemsep: '3pt', plpartopsep: '1pt', plparsep: '4pt'});
});

// ---------------------------------------------------------------------------
// Source-backed import and edit fixed points.

test('compactitem, compactenum, asparaenum and inparaenum import with their real structure', () => {
  const definitions = loadEnvironmentDefinitions(ARTICLE + '\\usepackage{paralist}\n');
  const compactItem = importOne(
    '\\begin{compactitem}\n\\item One.\n\\item Two.\n\\end{compactitem}', definitions);
  assert.equal(compactItem.type, 'bulletList');
  assert.equal(compactItem.attrs.latexEnvironment, 'compactitem');
  assert.equal(compactItem.attrs.listVariant.compact, true);
  assert.equal(compactItem.attrs.listVariant.base, 'itemize');

  const compactEnum = importOne(
    '\\begin{compactenum}[{Step} 1.][9]\n\\item One.\n\\item Two.\n\\end{compactenum}', definitions);
  assert.equal(compactEnum.type, 'orderedList');
  assert.equal(compactEnum.attrs.latexEnvironment, 'compactenum');
  assert.equal(compactEnum.attrs.listVariant.labelTemplate, String.raw`{Step} \arabic*.`);
  assert.equal(compactEnum.attrs.listVariant.widestLabel, '9');
  assert.equal(compactEnum.attrs.customListSource.source,
    '\\begin{compactenum}[{Step} 1.][9]\n\\item One.\n\\item Two.\n\\end{compactenum}');

  const aspara = importOne(
    '\\begin{asparaenum}\n\\item One paragraph.\n\nSecond paragraph.\n\\item Two.\n\\end{asparaenum}',
    definitions);
  assert.equal(aspara.type, 'orderedList');
  assert.equal(aspara.attrs.listVariant.aspara, true);
  assert.equal(aspara.attrs.inline, undefined);
  assert.ok(findNode(aspara.content, node => node.type === 'paragraph' && node.content?.some(child =>
    child.type === 'text' && child.text.includes('Second paragraph'))));

  const inlineSource = 'Before \\begin{inparaenum}\\item one,\\item two\\end{inparaenum} after.';
  const inline = importOne(inlineSource, definitions);
  assert.equal(inline.type, 'blockquote');
  assert.equal(inline.attrs.inlineListParagraph, true);
  assert.deepEqual(inline.content.map(child => child.type), ['paragraph', 'orderedList', 'paragraph']);
  const inlineList = inline.content[1];
  assert.equal(inlineList.type, 'orderedList');
  assert.equal(inlineList.attrs.inline, true);
  assert.equal(inlineList.attrs.listVariant.inpara, true);
  assert.equal(serialize(inline), inlineSource);
});

test('paralist also owns the plain enumerate and itemize optional arguments', () => {
  const definitions = loadEnvironmentDefinitions(ARTICLE + '\\usepackage{paralist}\n');
  const enumerate = importOne(
    '\\begin{enumerate}[(a)][9]\n\\item One.\n\\item Two.\n\\end{enumerate}', definitions);
  assert.equal(enumerate.type, 'orderedList');
  assert.equal(enumerate.attrs.labelStyle, 'lower-alpha-parens');
  assert.equal(enumerate.attrs.listVariant.labelTemplate, String.raw`(\alph*)`);
  assert.equal(enumerate.attrs.listVariant.widestLabel, '9');
  assert.equal(serialize(enumerate).trimEnd(),
    '\\begin{enumerate}[(a)][9]\n\\item One.\n\\item Two.\n\\end{enumerate}');

  const itemize = importOne(
    '\\begin{itemize}[$\\star$]\n\\item One.\n\\item Two.\n\\end{itemize}', definitions);
  assert.equal(itemize.type, 'bulletList');
  assert.equal(itemize.attrs.listVariant.itemLabel, '$\\star$');
  assert.equal(serialize(itemize).trimEnd(),
    '\\begin{itemize}[$\\star$]\n\\item One.\n\\item Two.\n\\end{itemize}');
});

test('paralist source round-trips byte-exactly and local edits splice only the item body', () => {
  const definitions = loadEnvironmentDefinitions(
    ARTICLE + '\\usepackage[pointlessenum,flushleft]{paralist}\n');
  const source = [
    '\\begin{compactenum}[(a)]',
    '\\item First item with $x+y$.',
    '',
    'Continuation paragraph.',
    '\\item Second item.',
    '\\end{compactenum}',
  ].join('\r\n');
  const list = importOne(source, definitions);
  assert.equal(list.type, 'orderedList');
  assert.equal(serialize(list), source + '\n\n');
  const again = importOne(serialize(list).trimEnd(), definitions);
  assert.deepEqual(again, list);

  const first = findNode(list.content, node => node.type === 'text' && node.text === 'First item with ');
  first.text = 'Changed item with ';
  const edited = serialize(list);
  assert.equal(edited, source.replace('First item with ', 'Changed item with ') + '\n\n');
  first.text = 'First item with ';
  assert.equal(serialize(list), source + '\n\n');

  const aspara = importOne(
    '\\begin{asparaenum}\r\n\\item Alpha.\r\n\r\nBeta continuation.\r\n\\item Gamma.\r\n\\end{asparaenum}',
    definitions);
  assert.equal(serialize(aspara),
    '\\begin{asparaenum}\r\n\\item Alpha.\r\n\r\nBeta continuation.\r\n\\item Gamma.\r\n\\end{asparaenum}\n\n');
  const beta = findNode(aspara.content, node => node.type === 'text' && node.text.includes('Beta'));
  beta.text = beta.text.replace('Beta', 'Changed');
  assert.ok(serialize(aspara).includes('Changed continuation.'));
});

test('mdwlist compact variants import, while \\suspend/\\resume keep the whole environment Raw', () => {
  const definitions = loadEnvironmentDefinitions(ARTICLE + '\\usepackage{mdwlist}\n');
  const itemize = importOne(
    '\\begin{itemize*}\n\\item One.\n\\item Two.\n\\end{itemize*}', definitions);
  assert.equal(itemize.type, 'bulletList');
  assert.equal(itemize.attrs.listVariant.kind, 'mdwlist');
  assert.equal(itemize.attrs.listVariant.environment, 'itemize*');

  const enumerate = importOne(
    '\\begin{enumerate*}[[{i}]]\n\\item One.\n\\item Two.\n\\end{enumerate*}', definitions);
  assert.equal(enumerate.type, 'orderedList');
  assert.equal(enumerate.attrs.listVariant.baseOption, '[{i}]');
  assert.equal(serialize(enumerate).trimEnd(),
    '\\begin{enumerate*}[[{i}]]\n\\item One.\n\\item Two.\n\\end{enumerate*}');

  const description = importOne(
    '\\begin{description*}\n\\item[Term] Body.\n\\end{description*}', definitions);
  assert.equal(description.type, 'descriptionList');
  assert.equal(description.content[0].attrs.term, 'Term');
  assert.equal(description.attrs.listVariant.kind, 'mdwlist');

  // basedescript takes arbitrary declarations and is not modelled by the
  // browser backend; the whole environment stays byte-exact Raw.
  const based = '\\begin{basedescript}{\\desclabelstyle{\\nextlinelabel}}\n' +
    '\\item[Short] Body.\n\\end{basedescript}';
  const basedRaw = importOne(based, definitions);
  assert.equal(basedRaw.type, 'raw');
  assert.equal(serialize(basedRaw), based);

  const suspended = [
    '\\begin{enumerate*}',
    '\\item One.',
    '\\suspend{enumerate*}',
    'Text between the pieces.',
    '\\resume{enumerate*}',
    '\\item Two.',
    '\\end{enumerate*}',
  ].join('\n');
  const raw = importOne(suspended, definitions);
  assert.equal(raw.type, 'raw');
  assert.equal(serialize(raw), suspended);
});

test('enumitem[inline] and mdwlist star environments follow package load order', () => {
  const mdwOnly = loadEnvironmentDefinitions(ARTICLE + '\\usepackage{mdwlist}\n');
  const mdw = importOne('\\begin{enumerate*}\n\\item One.\n\\end{enumerate*}', mdwOnly);
  assert.equal(mdw.attrs.listVariant.kind, 'mdwlist');

  const enumAfter = loadEnvironmentDefinitions(
    ARTICLE + '\\usepackage{mdwlist}\n\\usepackage[inline]{enumitem}\n');
  const inline = importOne('\\begin{enumerate*}\n\\item One.\n\\end{enumerate*}', enumAfter);
  assert.equal(inline.attrs.inline, true);
  assert.equal(inline.attrs.listVariant, undefined);

  const mdwAfter = loadEnvironmentDefinitions(
    ARTICLE + '\\usepackage[inline]{enumitem}\n\\usepackage{mdwlist}\n');
  const compact = importOne('\\begin{enumerate*}\n\\item One.\n\\end{enumerate*}', mdwAfter);
  assert.equal(compact.attrs.listVariant.kind, 'mdwlist');
  assert.equal(compact.attrs.inline, undefined);
});

test('nested paralist and mdwlist lists keep their own environment and source', () => {
  const definitions = loadEnvironmentDefinitions(ARTICLE + '\\usepackage{paralist}\n');
  const source = [
    '\\begin{compactenum}',
    '\\item Outer.',
    '  \\begin{compactitem}',
    '  \\item Inner bullet.',
    '  \\end{compactitem}',
    '\\end{compactenum}',
  ].join('\n');
  const outer = importOne(source, definitions);
  assert.equal(outer.type, 'orderedList');
  const inner = findNode(outer.content, node => node.type === 'bulletList');
  assert.ok(inner);
  assert.equal(inner.attrs.latexEnvironment, 'compactitem');
  assert.equal(serialize(outer).trimEnd(), source);
});

// ---------------------------------------------------------------------------
// Layout model: compact glue, aspara indentation, flushleft/alwaysadjust.

test('compact and mdwlist layout replace glue while preserving counters', () => {
  const base = listGeometryFor('\\documentclass[11pt]{article}', 'xelatex');
  const normal = resolveListLayout(base, {environment: 'enumerate', depth: 1, emPx: 11});
  const compact = resolveListLayout(base, {
    environment: 'compactenum', depth: 1, emPx: 11,
    variant: {kind: 'paralist', compact: true, lengths: {}},
  });
  assert.ok(compact.topsep === 0 && compact.partopsep === 0 &&
    compact.itemsep === 0 && compact.parsep === 0);
  assert.equal(compact.leftmargin, normal.leftmargin);
  assert.equal(compact.labelwidth, normal.labelwidth);

  const mdw = resolveListLayout(base, {
    environment: 'enumerate*', depth: 1, emPx: 11,
    variant: {kind: 'mdwlist', compact: true},
  });
  assert.equal(mdw.itemsep, 0);
  assert.equal(mdw.parsep, 0);
  assert.equal(mdw.topsep, normal.topsep);
  assert.equal(mdw.partopsep, normal.partopsep);
});

test('aspara uses paragraph indentation and flushleft/alwaysadjust move the label box', () => {
  const base = listGeometryFor('\\documentclass[11pt]{article}', 'xelatex');
  const aspara = resolveListLayout(base, {
    environment: 'asparaenum', depth: 1, emPx: 11,
    variant: {kind: 'paralist', aspara: true, align: 'left', lengths: {}},
  });
  assert.equal(aspara.leftmargin, 0);
  assert.equal(aspara.labelwidth, 0);
  assert.equal(aspara.itemindent, base.paragraphIndentPx + aspara.labelsep);
  assert.equal(aspara.itemsep, 0);
  assert.equal(aspara.parsep, 0);

  const flush = resolveListLayout(base, {
    environment: 'compactenum', depth: 1, emPx: 11,
    variant: {kind: 'paralist', compact: true, align: 'left', lengths: {}},
  });
  assert.equal(flush.align, 'left');

  const adjusted = resolveListLayout(base, {
    environment: 'compactenum', depth: 1, emPx: 11, widestPx: 24,
    variant: {kind: 'paralist', compact: true, alwaysadjust: true, lengths: {}},
  });
  assert.equal(adjusted.labelwidth, 24);
  assert.equal(adjusted.leftmargin, 24 + adjusted.labelsep);
});

test('ancestor ordinals follow the real ProseMirror list path', () => {
  const schema = new Schema({nodes: {
    doc: {content: 'block+'}, orderedList: {content: 'listItem+', group: 'block',
      attrs: {start: {default: 1}}},
    listItem: {content: 'paragraph+', attrs: {itemLabel: {default: null}}},
    paragraph: {content: 'inline*', group: 'block'}, text: {group: 'inline'},
  }});
  const doc = PMNode.fromJSON(schema, {type: 'doc', content: [{type: 'orderedList',
    attrs: {start: 3}, content: [
      {type: 'listItem', content: [{type: 'paragraph', content: [{type: 'text', text: 'a'}]}]},
      {type: 'listItem', content: [
        {type: 'paragraph', content: [{type: 'text', text: 'b'}]},
        {type: 'orderedList', attrs: {start: 1}, content: [
          {type: 'listItem', content: [{type: 'paragraph', content: [{type: 'text', text: 'c'}]}]},
        ]},
      ]},
    ]}]});
  const positions = [];
  doc.descendants((node, position) => {
    if (node.type.name === 'orderedList') positions.push(position);
  });
  assert.deepEqual(positions.map(position => ancestorListOrdinals(doc, position, 'orderedList')),
    [[], [4]]);
});

test('pointlessenum composes nested counters without a trailing point', () => {
  const variant = {kind: 'paralist', pointlessenum: true};
  assert.equal(listVariantLabel({variant, depth: 1, ordinal: 2, ancestors: []}), '2');
  assert.equal(listVariantLabel({variant, depth: 2, ordinal: 1, ancestors: [2]}), '2.1');
  assert.equal(listVariantLabel({variant, depth: 3, ordinal: 4, ancestors: [2, 1]}), '2.1.4');
  const pointed = {...variant, pointlessenum: false, pointedenum: true};
  assert.equal(listVariantLabel({variant: pointed, depth: 2, ordinal: 1, ancestors: [2]}), '2.1.');
  assert.equal(listVariantLabel({
    variant: {kind: 'paralist', enumLabels: ['1.', '(a)', 'i.', 'A.']},
    depth: 2, ordinal: 2, ancestors: [],
  }), '(b)');
});

test('listPresentation emits pointless and template markers per item', () => {
  const definitions = loadEnvironmentDefinitions(
    ARTICLE + '\\usepackage[pointlessenum]{paralist}\n');
  const list = importOne('\\begin{enumerate}\n\\item One.\n\\item Two.\n\\end{enumerate}', definitions);
  // A ProseMirror node exposes childCount; imported plain nodes expose content.
  const pmLike = {...list, type: {name: 'orderedList'}, childCount: list.content.length,
    child(index) { return list.content[index]; }};
  const labels = listPresentation(pmLike, 1, {ancestors: []});
  assert.deepEqual(labels.map(label => JSON.parse(
    /--lineae-marker:(.+)$/.exec(label.style)[1])), ['1 ', '2 ']);

  const custom = importOne(
    '\\begin{compactenum}[(a)]\n\\item One.\n\\item Two.\n\\end{compactenum}', definitions);
  const customLike = {...custom, type: {name: 'orderedList'}, childCount: custom.content.length,
    child(index) { return custom.content[index]; }};
  assert.deepEqual(listPresentation(customLike, 1, {ancestors: []}).map(label => JSON.parse(
    /--lineae-marker:(.+)$/.exec(label.style)[1])), ['(a) ', '(b) ']);
});

test('article, ctexart and memoir keep paralist text and math edits local', () => {
  const body = String.raw`Before.
\begin{compactenum}[(a)]
\item Alpha with $x+y$.

Second paragraph.
\item Beta.
\end{compactenum}
\begin{asparaenum}
\item Aspara with

$$z=1$$

.
\item Aspara two.
\end{asparaenum}`;
  for (const [name, preamble] of [
    ['article', '\\documentclass{article}\n\\usepackage{paralist}\n\\usepackage{amsmath}\n'],
    ['ctexart', '\\documentclass{ctexart}\n\\usepackage{paralist}\n\\usepackage{amsmath}\n'],
    ['memoir', '\\documentclass{memoir}\n\\usepackage{paralist}\n\\usepackage{amsmath}\n'],
  ]) {
    const definitions = loadEnvironmentDefinitions(preamble);
    const nodes = importFragment(body, definitions);
    assert.equal(nodes.length, 3, name);
    const [paragraph, compact, aspara] = nodes;
    assert.equal(paragraph.type, 'paragraph', name);
    assert.equal(compact.type, 'orderedList', name);
    assert.equal(aspara.type, 'orderedList', name);
    assert.equal(aspara.attrs.listVariant.aspara, true, name);

    const alpha = findNode(compact.content, node => node.type === 'text' && node.text === 'Alpha with ');
    const original = serialize(compact);
    alpha.text = 'Changed with ';
    assert.equal(serialize(compact), original.replace('Alpha with ', 'Changed with '), name);
    const inline = findNode(compact.content, node => node.type === 'math' && node.attrs.latex === 'x+y');
    inline.attrs.latex = 'x-y';
    assert.equal(serialize(compact), original.replace('Alpha with ', 'Changed with ').replace('$x+y$', '$x-y$'), name);
    const display = findNode(aspara.content, node => node.type === 'mathBlock');
    display.attrs.latex = 'z=2';
    assert.ok(serialize(aspara).includes('z=2'), name);
  }
});

test('paralist fixtures reach a source fixed point in the editor body', () => {
  for (const name of ['list-paralist-en.tex', 'list-paralist-zh.tex', 'list-paralist-mixed.tex',
    'list-mdwlist-en.tex']) {
    const source = fixture(name);
    const definitions = loadEnvironmentDefinitions(source);
    const nodes = importFragment(bodyOf(source), definitions);
    assert.ok(!nodes.some(node => node.type === 'raw'), name);
    const serialized = serialize({type: 'doc', content: nodes}).trimEnd();
    const again = importFragment(serialized, definitions);
    assert.equal(serialize({type: 'doc', content: again}).trimEnd(), serialized, name);
  }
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
const word = (pages, text) => allWords(pages).find(entry => entry.text === text);
const insidePage = pages => {
  for (const [index, page] of pages.entries()) {
    for (const entry of page.words) {
      assert.ok(entry.x0 > 8, `page ${index + 1} left edge ${entry.x0} of ${entry.text}`);
      assert.ok(entry.x1 < page.width - 8, `page ${index + 1} right edge ${entry.x1} of ${entry.text}`);
    }
  }
};

test('English paralist PDF keeps compact, aspara, inpara and page-break structure', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c6-en-'));
  try {
    const pages = compilePdf(root, 'en', fixture('list-paralist-en.tex'));
    assert.equal(pages.length, 2);
    assert.match(pageText([pages[0]]), /CompactItemOne/);
    assert.match(pageText([pages[0]]), /AsparaItemOne/);
    assert.match(pageText([pages[0]]), /In paragraph before inline: 1\. InparaOne,2\. InparaTwo/);
    assert.match(pageText([pages[1]]), /CompactPageTen/);
    insidePage(pages);

    const bodyFirst = word(pages, 'CompactItemOne');
    const continuationLine = pages[0].lines.find(line =>
      line.text.includes('the next item follows without the class item glue.'));
    assert.ok(bodyFirst && continuationLine);
    assert.ok(Math.abs(continuationLine.bbox[0] - bodyFirst.x0) < 1,
      'compact item continuation returns to the body left edge');

    const asparaLineOne = pages[0].lines.find(line => line.text.includes('AsparaItemOne'));
    const asparaLineTwo = pages[0].lines.find(line => line.text.includes('AsparaItemTwo'));
    assert.ok(asparaLineOne && asparaLineTwo);
    assert.ok(asparaLineTwo.bbox[1] > asparaLineOne.bbox[1] + 5,
      'aspara items are separate paragraphs');

    const inlineLine = pageText([pages[0]]).split('\n').find(line => line.includes('InparaOne'));
    assert.ok(inlineLine && inlineLine.includes('InparaTwo') && inlineLine.includes('InparaThree'),
      'inparaenum items share one paragraph');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('compact glue is smaller than kernel list glue in the real PDF', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c6-glue-'));
  try {
    const template = environment => String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
${environment === 'compactitem' ? '\\usepackage{paralist}\n' : ''}\begin{document}
\begin{${environment}}
\item GlueItemOne.
\item GlueItemTwo.
\item GlueItemThree.
\end{${environment}}
\end{document}
`;
    const normal = compilePdf(root, 'normal', template('itemize'));
    const compact = compilePdf(root, 'compact', template('compactitem'));
    const baseline = (pages, text) => word(pages, text)?.y0;
    const normalGap = baseline(normal, 'GlueItemTwo.') - baseline(normal, 'GlueItemOne.');
    const compactGap = baseline(compact, 'GlueItemTwo.') - baseline(compact, 'GlueItemOne.');
    assert.ok(normalGap - compactGap > 6,
      `kernel item glue ${normalGap} must exceed compact glue ${compactGap}`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('pointlessenum removes the trailing point at every depth', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c6-pointless-'));
  try {
    const pages = compilePdf(root, 'pointless', fixture('list-paralist-pointless-en.tex'));
    const spans = allSpans(pages);
    for (const marker of ['1', '2', '2.1', '2.2']) {
      assert.ok(spans.some(span => span.text.trim() === marker), marker);
    }
    assert.equal(spans.some(span => /^\d+\.$/.test(span.text.trim())), false);
    const body = spans.find(span => span.text === 'PointlessTopOne.');
    const top = spans.find(span => span.text.trim() === '1' && span.bbox[0] < 100 &&
      body && Math.abs(span.origin[1] - body.origin[1]) < 2);
    assert.ok(top && body && top.bbox[2] <= body.bbox[0] + 1);
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('alwaysadjust narrows the label box and moves the body left', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c6-adjust-'));
  try {
    const source = fixture('list-paralist-adjust-en.tex');
    const adjusted = compilePdf(root, 'adjusted', source);
    const fallback = compilePdf(root, 'fallback', source.replace('[alwaysadjust]', ''));
    const adjustedBody = word(adjusted, 'AdjustOne.');
    const fallbackBody = word(fallback, 'AdjustOne.');
    assert.ok(adjustedBody && fallbackBody);
    assert.ok(adjustedBody.x0 < fallbackBody.x0 - 5,
      `alwaysadjust body ${adjustedBody.x0} must precede default ${fallbackBody.x0}`);
    const wide = word(adjusted, 'AdjustWideOne');
    const wideLabel = allWords(adjusted).find(entry => entry.text === 'Stage');
    assert.ok(wide && wideLabel && wideLabel.x1 <= wide.x0 + 1, 'wide label does not overlap its body');
    insidePage(adjusted);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('Chinese and mixed paralist PDFs keep markers, aspara/inpara structure and text', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c6-cjk-'));
  try {
    const zh = compilePdf(root, 'zh', fixture('list-paralist-zh.tex'));
    const zhText = pageText(zh);
    assert.match(zhText, /中文紧凑项一/);
    assert.match(zhText, /段内列表：1\. 段内中文一/);
    assert.match(zhText, /\(一\) 中文标签模板项一/);
    const zhAsparaOne = zh[0].lines.find(line => line.text.includes('段式枚举项一'));
    const zhAsparaTwo = zh[0].lines.find(line => line.text.includes('段式枚举项二'));
    assert.ok(zhAsparaOne && zhAsparaTwo && zhAsparaTwo.bbox[1] > zhAsparaOne.bbox[1] + 5);
    insidePage(zh);

    const mixed = compilePdf(root, 'mixed', fixture('list-paralist-mixed.tex'));
    const mixedText = pageText(mixed);
    assert.match(mixedText, /MixedCompactOne with 中文/);
    assert.match(mixedText, /段内混排：1\. 混排InlineOne/);
    const mixedAsparaOne = mixed[0].lines.find(line => line.text.includes('段式Mixed AsparaOne'));
    const mixedAsparaTwo = mixed[0].lines.find(line => line.text.includes('段式Mixed AsparaTwo'));
    assert.ok(mixedAsparaOne && mixedAsparaTwo &&
      mixedAsparaTwo.bbox[1] > mixedAsparaOne.bbox[1] + 5);
    insidePage(mixed);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('mdwlist compact environments compile with their labels and description terms', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c6-mdw-'));
  try {
    const pages = compilePdf(root, 'mdw', fixture('list-mdwlist-en.tex'));
    const text = pageText(pages);
    assert.match(text, /MdwEnumOne/);
    assert.match(text, /MdwItemOne/);
    assert.match(text, /MdwTermAlpha MdwDescriptionOne/);
    assert.ok(allWords(pages).some(entry => entry.text === '1.'));
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('article and memoir keep the paralist fixture editable end to end', () => {
  const source = fixture('list-paralist-en.tex');
  for (const replacement of ['\\documentclass[11pt]{article}', '\\documentclass[11pt]{memoir}']) {
    const variant = source.replace('\\documentclass[11pt]{article}', replacement);
    const definitions = loadEnvironmentDefinitions(variant);
    const parsed = parseDocument(variant);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')), variant);
    const nodes = importFragment(bodyOf(variant), definitions);
    assert.ok(nodes.some(node => node.type === 'orderedList'));
    assert.ok(nodes.some(node => node.type === 'bulletList'));
    const text = findNode(nodes, node => node.type === 'text' && node.text.includes('CompactItemOne'));
    assert.ok(text);
  }
});
