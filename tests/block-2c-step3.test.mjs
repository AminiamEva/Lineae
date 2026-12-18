import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {
  enumitemHierarchy, enumitemLabel, enumitemModel, enumitemRef,
  parseEnumitemDeclarations, parseEnumitemOptions, parseListCounter,
} from '../apps/web/latex/list-numbering.mjs';
import {WRAP_PDF_THRESHOLDS} from './compare-wrap-pdf.mjs';

const definitions = source => loadEnvironmentDefinitions(source);
const importFragment = (source, environmentDefinitions) =>
  parseDocument(source, {fragment: true}).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions}));
const importOne = (source, environmentDefinitions) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions});
  assert.equal(nodes.length, 1, source.slice(0, 60));
  return nodes[0];
};
const findNode = (nodes, predicate) => {
  for (const node of nodes) {
    if (predicate(node)) return node;
    const found = findNode(node.content ?? [], predicate);
    if (found) return found;
  }
  return null;
};
const textNode = (node, text) => findNode(node.content ?? [],
  child => child.type === 'text' && child.text.includes(text));
const listNodes = node => {
  const lists = [];
  const walk = current => {
    if (['orderedList', 'bulletList', 'descriptionList'].includes(current?.type)) lists.push(current);
    for (const child of current?.content ?? []) walk(child);
  };
  walk(node);
  return lists;
};

test('enumitem options scan nested braces, brackets, math and environments', () => {
  const raw = String.raw`label={\textup{([\alph*])}}, ref=(\arabic*), leftmargin=*, widest=!, before={\begin{small}[a,b]\end{small}}, unknown-key={a,b}`;
  const parsed = parseEnumitemOptions(raw);
  assert.deepEqual(parsed.options.map(option => option.key),
    ['label', 'ref', 'leftmargin', 'widest', 'before', 'unknown-key']);
  assert.equal(parsed.options[0].value, String.raw`{\textup{([\alph*])}}`);
  assert.equal(parsed.options[4].value, String.raw`{\begin{small}[a,b]\end{small}}`);
  assert.equal(parsed.options[5].value, '{a,b}');
  assert.equal(parseEnumitemOptions('label={unclosed'), null);
  assert.equal(parseEnumitemOptions('label={[a,b]},widest=!').options[0].value, '{[a,b]}');
  assert.equal(parseEnumitemOptions('label=$a,b$,start=0').options[0].value, '$a,b$');
  assert.deepEqual(parseEnumitemOptions('resume*,nosep').options,
    [{key: 'resume*', value: null, raw: 'resume*'}, {key: 'nosep', value: null, raw: 'nosep'}]);
});

test('label, ref, counter and length semantics stay distinct', () => {
  assert.deepEqual(enumitemLabel(String.raw`(\alph*)`), {
    template: String.raw`(\alph*)`, style: 'lower-alpha-parens',
    base: 'lower-alpha', token: String.raw`\alph*`, prefix: '(', suffix: ')',
  });
  assert.equal(enumitemLabel(String.raw`\chinese*、`).style, 'cjk-heavenly-stem-comma');
  const ref = enumitemRef(String.raw`\Alph*`);
  assert.equal(ref.style, 'upper-alpha');
  assert.equal(ref.ref, true);
  assert.notEqual(enumitemLabel(String.raw`(\alph*)`).template, ref.template);
  assert.deepEqual(parseListCounter('0'), {kind: 'literal', value: 0, source: '0'});
  assert.deepEqual(parseListCounter('-3'), {kind: 'literal', value: -3, source: '-3'});
  assert.deepEqual(parseListCounter(String.raw`\value{enumi}+1`),
    {kind: 'expression', source: String.raw`\value{enumi}+1`});
  const model = enumitemModel(parseEnumitemOptions(
    'labelwidth=!,labelsep=*,leftmargin=*,widest=iv,itemsep=*').options);
  assert.equal(model.lengths.labelwidth.primary, true);
  assert.equal(model.lengths.labelwidth.computed, true);
  assert.equal(model.lengths.labelsep.auto, true);
  assert.equal(model.lengths.leftmargin.auto, true);
  assert.equal(model.lengths.itemsep.auto, true);
  assert.deepEqual(model.widest, {template: 'iv', star: false});
});

test('enumitem spacing presets apply in declaration order', () => {
  const lengths = source => enumitemModel(parseEnumitemOptions(source).options).lengths;
  const compact = lengths('itemsep=5pt,noitemsep,itemsep=2pt');
  assert.equal(compact.itemsep.value, '2pt');
  assert.equal(compact.parsep.value, '0pt');
  assert.equal(compact.topsep, undefined);
  const tight = lengths('topsep=3pt,nosep');
  for (const key of ['topsep','partopsep','itemsep','parsep']) assert.equal(tight[key].value, '0pt');
});

test('setlist scope, levels, newlist, starred additions and setlistdepth are parsed', () => {
  const preamble = String.raw`\documentclass{article}
\usepackage{enumitem}
\setlist{itemsep=2pt}
\setlist[enumerate]{label=(\alph*)}
\setlist[enumerate,1]{leftmargin=*,label=\arabic*.}
\setlist[enumerate,2]{label=\roman*),ref=\theenumi.\roman*}
\setlist*[enumerate]{before=\bfseries}
\setlist[enumerate,1]{before*=\itshape}
\newlist{steps}{enumerate}{3}
\setlist[steps,1]{label=Step \arabic*}
\setlistdepth{7}`;
  const declarations = parseEnumitemDeclarations(preamble);
  assert.equal(declarations.setlistdepth, 7);
  assert.equal(declarations.lists.get('steps').base, 'enumerate');
  assert.equal(declarations.setlists.find(entry => entry.star).star, true);
  const one = enumitemModel(enumitemHierarchy(declarations, 'enumerate', 1));
  assert.equal(one.label.template, String.raw`\arabic*.`);
  assert.equal(one.lengths.leftmargin.auto, true);
  assert.equal(one.values.itemsep, '2pt');
  const two = enumitemModel(enumitemHierarchy(declarations, 'enumerate', 2));
  assert.equal(two.label.template, String.raw`\roman*)`);
  assert.equal(two.explicitRef.template, String.raw`\theenumi.\roman*`);
  assert.equal(two.before, String.raw`\bfseries`);
  const steps = enumitemModel(enumitemHierarchy(declarations, 'steps', 1));
  assert.equal(steps.label.template, String.raw`Step \arabic*`);

  const legal = parseEnumitemDeclarations(String.raw`\documentclass{article}
\usepackage{enumitem}
\newlist{legal}{enumerate}{10}
\setlist[legal]{label*=\arabic*.}`);
  const legalModel = enumitemModel(enumitemHierarchy(legal, 'legal', 2));
  assert.equal(legalModel.label, null);
  assert.equal(legalModel.labelStar.template, String.raw`\arabic*.`);
});

test('a complete local declaration keeps every key in order and all lengths', () => {
  const source = [
    String.raw`\begin{enumerate}[start=0,label={\textup{([\alph*])}},ref=\Alph*,font=\bfseries,`,
    String.raw`format=\normalfont,align=left,labelindent=1em,labelwidth=!,widest=!,`,
    String.raw`labelsep=*,leftmargin=*,itemindent=0pt,rightmargin=1em,listparindent=2em,`,
    String.raw`topsep=3pt,partopsep=1pt,itemsep=*,parsep=0.5em,parskip=0pt,`,
    String.raw`before={\bfseries},after={\mdseries},first=\item[],resume*,series=probe,`,
    String.raw`unknown-key={x,y}]`,
    String.raw`\item First.`,
    String.raw`\item Second.`,
    String.raw`\end{enumerate}`,
  ].join('\n');
  const node = importOne(source, null);
  assert.equal(node.type, 'orderedList');
  assert.equal(node.attrs.customListSource.source, source);
  assert.equal(node.attrs.listOptionsSource,
    source.slice(source.indexOf('[') + 1, source.indexOf(']\n')));
  const model = node.attrs.enumitem;
  assert.equal(model.start.kind, 'literal');
  assert.equal(model.start.value, 0);
  assert.equal(model.label.template, String.raw`\textup{([\alph*])}`);
  assert.equal(model.explicitRef.template, String.raw`\Alph*`);
  assert.equal(model.font, String.raw`\bfseries`);
  assert.equal(model.format, String.raw`\normalfont`);
  assert.equal(model.align, 'left');
  assert.equal(model.before, String.raw`\bfseries`);
  assert.equal(model.after, String.raw`\mdseries`);
  assert.equal(model.first, String.raw`\item[]`);
  assert.equal(model.resume.star, true);
  assert.equal(model.series, 'probe');
  assert.equal(model.widest.template, '!');
  assert.equal(model.lengths.labelwidth.primary, true);
  assert.equal(model.lengths.labelsep.auto, true);
  assert.equal(model.lengths.leftmargin.auto, true);
  assert.equal(model.lengths.itemindent.value, '0pt');
  assert.equal(model.lengths.rightmargin.value, '1em');
  assert.equal(model.lengths.listparindent.value, '2em');
  assert.equal(model.lengths.topsep.value, '3pt');
  assert.equal(model.lengths.partopsep.value, '1pt');
  assert.equal(model.lengths.itemsep.auto, true);
  assert.equal(model.lengths.parsep.value, '0.5em');
  assert.equal(model.lengths.parskip.value, '0pt');
  assert.deepEqual(model.unknown, ['unknown-key']);
  assert.equal(model.values['unknown-key'], '{x,y}');
  assert.equal(serialize(node), source + '\n\n');
  const again = importOne(serialize(node).trimEnd(), null);
  assert.deepEqual(again, node);
  assert.equal(serialize(again), serialize(node));
});

test('description item labels keep nested brackets, wide labels, empty and multi-paragraph items', () => {
  const source = [
    String.raw`\begin{description}[font=\bfseries,leftmargin=2em]`,
    String.raw`\item[[a]] Nested bracket.`,
    String.raw`\item[] Empty.`,
    String.raw`\item[{wide [x] label}] Wide label.`,
    String.raw`\end{description}`,
  ].join('\n');
  const node = importOne(source, null);
  assert.equal(node.type, 'descriptionList');
  assert.deepEqual(node.content.map(item => item.attrs.term), ['[a]', '', '{wide [x] label}']);
  assert.equal(serialize(node), source + '\n\n');
  const body = textNode(node, 'Nested bracket.');
  body.text = 'Changed bracket.';
  const edited = serialize(node);
  assert.ok(edited.includes(String.raw`\item[[a]] Changed bracket.`));
  assert.ok(edited.includes(String.raw`\item[] Empty.`));
  assert.ok(edited.includes(String.raw`\item[{wide [x] label}] Wide label.`));
  const again = importOne(edited.trimEnd(), null);
  assert.equal(serialize(again), edited);
  body.text = 'Nested bracket.';
  assert.equal(serialize(node), source + '\n\n');
});

test('per-type and per-depth defaults reach four nested levels and Chinese labels', () => {
  const preamble = String.raw`\documentclass{article}
\usepackage{enumitem}
\setlist[enumerate,1]{label=\arabic*.}
\setlist[enumerate,2]{label=(\alph*)}
\setlist[enumerate,3]{label=\roman*.}
\setlist[enumerate,4]{label=\Alph*.}`;
  const source = String.raw`\begin{enumerate}
\item L1
\begin{enumerate}
\item L2
\begin{enumerate}
\item L3
\begin{enumerate}
\item L4
\end{enumerate}
\end{enumerate}
\end{enumerate}
\end{enumerate}`;
  const node = importOne(source, definitions(preamble));
  const lists = listNodes(node);
  assert.equal(lists.length, 4);
  assert.deepEqual(lists.map(list => list.attrs.enumitem.label.template),
    [String.raw`\arabic*.`, String.raw`(\alph*)`, String.raw`\roman*.`, String.raw`\Alph*.`]);
  assert.equal(serialize(node).trimEnd(), source);

  const chinese = String.raw`\documentclass{ctexart}
\usepackage{enumitem}
\setlist[enumerate]{label=\chinese*、,ref=\chinese*}`;
  const [zh] = importBlocks(String.raw`\begin{enumerate}
\item 第一项。
\item Second 混排项。
\end{enumerate}`, {engine: 'xelatex', environmentDefinitions: definitions(chinese)});
  assert.equal(zh.type, 'orderedList');
  assert.equal(zh.attrs.enumitem.label.style, 'cjk-heavenly-stem-comma');
  assert.equal(zh.attrs.enumitem.ref.style, 'cjk-heavenly-stem');
  assert.ok(textNode(zh, '混排项'));
});

test('series and resume keys stay distinct from environment-local overrides', () => {
  const source = [
    String.raw`\begin{enumerate}[label=\arabic*(a),leftmargin=1cm,series=l_after]`,
    String.raw`\item A`,
    String.raw`\item B`,
    String.raw`\end{enumerate}`,
    String.raw`\begin{enumerate}[resume*=l_after,label=\arabic*(b)]`,
    String.raw`\item C`,
    String.raw`\item D`,
    String.raw`\end{enumerate}`,
  ].join('\n');
  const nodes = importBlocks(source, {engine: 'xelatex'});
  assert.equal(nodes.length, 2);
  assert.equal(nodes[0].attrs.enumitem.series, 'l_after');
  assert.equal(nodes[0].attrs.enumitem.resume, null);
  assert.equal(nodes[0].attrs.listOptionsSource,
    String.raw`label=\arabic*(a),leftmargin=1cm,series=l_after`);
  assert.deepEqual(nodes[1].attrs.enumitem.resume, {star: true, name: 'l_after'});
  assert.equal(nodes[1].attrs.enumitemLocal.values.label, String.raw`\arabic*(b)`);
  const expected = source.replace(String.raw`\end{enumerate}
\begin{enumerate}[resume*`, String.raw`\end{enumerate}

\begin{enumerate}[resume*`) + '\n\n';
  assert.equal(serialize(nodes[0]) + serialize(nodes[1]), expected);
  const reimport = importBlocks(nodes.map(serialize).join(''), {engine: 'xelatex'});
  assert.deepEqual(reimport, nodes);
});

test('start accepts zero, negative, padded and TeX-assignment values', () => {
  const plain = source => importOne(source, null);
  const zero = plain('\\begin{enumerate}[start=0]\n\\item A\n\\end{enumerate}');
  assert.equal(zero.type, 'orderedList');
  assert.equal(zero.attrs.start, 0);
  assert.match(serialize(zero), /\[start=0\]/);
  const negative = plain('\\begin{enumerate}[start=-3]\n\\item A\n\\end{enumerate}');
  assert.equal(negative.attrs.start, -3);
  assert.match(serialize(negative), /\[start=-3\]/);
  const padded = plain('\\begin{enumerate}[start=02]\n\\item A\n\\end{enumerate}');
  assert.equal(padded.attrs.start, 2);
  assert.equal(padded.attrs.listOptionsSource, 'start=02');
  assert.equal(serialize(padded).trimEnd(),
    '\\begin{enumerate}[start=02]\n\\item A\n\\end{enumerate}');
  const expression = plain(String.raw`\begin{enumerate}[start=\value{enumi}+1]
\item A
\end{enumerate}`);
  assert.equal(expression.attrs.start, undefined);
  assert.deepEqual(expression.attrs.enumitem.start,
    {kind: 'expression', source: String.raw`\value{enumi}+1`});
  assert.equal(expression.attrs.customListSource.source,
    String.raw`\begin{enumerate}[start=\value{enumi}+1]
\item A
\end{enumerate}`);
  assert.equal(serialize(expression).trimEnd(), expression.attrs.customListSource.source);
});

test('simple lists stay editable while complex declarations use the source-backed list', () => {
  const simpleSource = '\\begin{enumerate}[start=2]\n\\item Alpha.\n\\item Beta.\n\\end{enumerate}';
  const simple = importOne(simpleSource, null);
  assert.equal(simple.attrs.customListSource, undefined);
  textNode(simple, 'Alpha.').text = 'Changed.';
  assert.equal(serialize(simple),
    '\\begin{enumerate}[start=2]\n\\item Changed.\n\\item Beta.\n\\end{enumerate}\n\n');

  const complexSource = [
    '\\begin{enumerate}[label=(\\alph*),leftmargin=*,widest=!,unknown-key={a,b}]',
    '\\item Alpha.',
    '\\item Beta.',
    '\\end{enumerate}',
  ].join('\n');
  const complex = importOne(complexSource, null);
  assert.equal(complex.attrs.customListSource.source, complexSource);
  assert.equal(complex.attrs.enumitem.unknown[0], 'unknown-key');
  textNode(complex, 'Alpha.').text = 'Changed.';
  const edited = serialize(complex);
  assert.equal(edited, complexSource.replace('Alpha.', 'Changed.') + '\n\n');
  assert.ok(edited.includes('unknown-key={a,b}'));
  assert.ok(edited.includes('leftmargin=*'));
  textNode(complex, 'Changed.').text = 'Alpha.';
  assert.equal(serialize(complex), complexSource + '\n\n');

  const noncanonical = '\\begin{enumerate}[leftmargin=*]\n\\item Alpha.\n\n\n\nBeta.\n\\end{enumerate}';
  const unsafe = importOne(noncanonical, null);
  const alpha = textNode(unsafe, 'Alpha');
  alpha.text = alpha.text.replace('Alpha', 'Changed');
  assert.equal(serialize(unsafe), noncanonical + '\n\n',
    'a noncanonical item body must not be rewritten by a canonical patch');
});

test('key order and untouched option bytes survive import-export-reimport with CRLF', () => {
  const source = [
    '\\begin{enumerate}[ label = {(\\alph*)} ,start = 02 , leftmargin = * ,unknown = {a,b} ]',
    '\\item Alpha.',
    '\\end{enumerate}',
  ].join('\r\n');
  const node = importOne(source, null);
  assert.equal(node.type, 'orderedList');
  assert.equal(node.attrs.customListSource.source, source);
  assert.equal(serialize(node), source + '\n\n');
  const again = importOne(serialize(node).trimEnd(), null);
  assert.deepEqual(again, node);
  assert.equal(serialize(again), serialize(node));
});

const EDIT_BODY = String.raw`\section{Editable list}
Before.

\begin{enumerate}[label=(\alph*),leftmargin=*]
\item Alpha with $x+y$.

Second paragraph.
\item Beta.
\end{enumerate}

\begin{enumerate}[start=2]
\item Display item.
$$z=1$$
\end{enumerate}

After.`;

for (const [name, preamble] of [
  ['article', '\\documentclass{article}\n\\usepackage{enumitem}\n\\usepackage{amsmath}\n'],
  ['ctexart', '\\documentclass{ctexart}\n\\usepackage{enumitem}\n\\usepackage{amsmath}\n'],
  ['memoir', '\\documentclass{memoir}\n\\usepackage{enumitem}\n\\usepackage{amsmath}\n'],
]) {
  test(`${name} list text, inline math and display math edits stay local`, () => {
    const environmentDefinitions = definitions(preamble + EDIT_BODY);
    const lists = importFragment(EDIT_BODY, environmentDefinitions)
      .filter(node => node.type === 'orderedList');
    assert.equal(lists.length, 2);
    const [list, displayList] = lists;
    const original = serialize(list);

    const alpha = textNode(list, 'Alpha');
    alpha.text = alpha.text.replace('Alpha', 'Changed');
    const textEdited = serialize(list);
    assert.equal(textEdited, original.replace('Alpha', 'Changed'));
    const textAgain = importOne(textEdited.trimEnd(), environmentDefinitions);
    assert.ok(textNode(textAgain, 'Changed'));

    const inline = findNode(list.content, node => node.type === 'math' && node.attrs.latex === 'x+y');
    inline.attrs.latex = 'x-y';
    const inlineEdited = serialize(list);
    assert.equal(inlineEdited, textEdited.replace('$x+y$', '$x-y$'));
    const inlineAgain = importOne(inlineEdited.trimEnd(), environmentDefinitions);
    assert.ok(textNode(inlineAgain, 'Changed'));
    assert.ok(findNode(inlineAgain.content, node => node.type === 'math' && node.attrs.latex === 'x-y'));

    const displayBefore = serialize(displayList);
    const display = findNode(displayList.content,
      node => node.type === 'mathBlock' && node.attrs.latex.includes('z=1'));
    display.attrs.latex = display.attrs.latex.replace('z=1', 'z=2');
    const displayEdited = serialize(displayList);
    assert.equal(displayEdited, displayBefore.replace('z=1', 'z=2'));
    const displayAgain = importOne(displayEdited.trimEnd(), environmentDefinitions);
    assert.ok(findNode(displayAgain.content, node => node.type === 'mathBlock' && node.attrs.latex.includes('z=2')));
  });
}

// ---------------------------------------------------------------------------
// Real XeLaTeX PDF gate: marker/ref text and first/continuation coordinates.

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
const assertInsideMargins = pages => {
  for (const [index, page] of pages.entries()) {
    for (const word of page.words) {
      assert.ok(word.x0 > 8, `page ${index + 1} left edge ${word.x0} of ${word.text}`);
      assert.ok(word.x1 < page.width - 8, `page ${index + 1} right edge ${word.x1} of ${word.text}`);
    }
  }
};

const ENGLISH_PDF = String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{enumitem}
\usepackage{amsmath}
\begin{document}
\section{Enumitem model}
Text before.

\begin{enumerate}[label=(\alph*),ref=\Alph*,leftmargin=*,widest=b]
\item Alpha first paragraph.

Continues second paragraph with $x+y$.
\item Beta item.\label{item:beta}
\item Gamma item with a nested list.
  \begin{enumerate}[label=\roman*.,leftmargin=*]
  \item Roman first.
  \item Roman second.
  \end{enumerate}
\end{enumerate}
Reference to item~\ref{item:beta}.

\begin{enumerate}[label=\arabic*(a),leftmargin=1cm,series=l_after]
\item Series A
\item Series B
\end{enumerate}
\begin{enumerate}[label=\arabic*(b),resume*=l_after]
\item Series C
\item Series D
\end{enumerate}

\begin{enumerate}[label=\arabic*.]
\item L1
\begin{enumerate}[label=(\alph*)]
\item L2
\begin{enumerate}[label=\roman*.]
\item L3
\begin{enumerate}[label=\Alph*.]
\item L4
\end{enumerate}
\end{enumerate}
\end{enumerate}
\end{enumerate}

\begin{description}[font=\bfseries,leftmargin=*]
\item[\textbf{Wide label that is much longer than the body}] Wide body.
\item Short body.
\end{description}
\end{document}
`;

test('English PDF exposes enumitem marker/ref text and first/continuation coordinates', {
  skip: pdfSkip,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c3-en-'));
  try {
    const pages = compilePdf(root, 'en', ENGLISH_PDF);
    const text = pageText(pages);
    for (const marker of ['(a)', '(b)', '1(a)', '2(a)', '3(b)', '4(b)', '1.', 'i.', 'A.']) {
      assert.ok(allWords(pages).some(word => word.text === marker), marker);
    }
    assert.match(text, /Reference to item B\./);
    assert.match(text, /Wide label that is much longer than the body/);
    assertInsideMargins(pages);

    const words = allWords(pages);
    const alpha = words.find(word => word.text === 'Alpha');
    const marker = words.find(word => word.text === '(a)' && word.page === alpha.page);
    const continues = words.find(word => word.text === 'Continues');
    assert.ok(alpha && marker && continues);
    assert.ok(marker.x1 <= alpha.x0 + WRAP_PDF_THRESHOLDS.left,
      `marker right ${marker.x1} body left ${alpha.x0}`);
    assert.ok(Math.abs(continues.x0 - alpha.x0) < WRAP_PDF_THRESHOLDS.left,
      `continuation ${continues.x0} first-line body ${alpha.x0}`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('memoir PDF keeps the same enumitem markers and coordinates', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c3-mem-'));
  try {
    const source = ENGLISH_PDF.replace('\\documentclass[11pt]{article}',
      '\\documentclass[11pt]{memoir}');
    const pages = compilePdf(root, 'mem', source);
    assert.match(pageText(pages), /Reference to item B\./);
    const words = allWords(pages);
    const alpha = words.find(word => word.text === 'Alpha');
    const marker = words.find(word => word.text === '(a)' && word.page === alpha.page);
    const continues = words.find(word => word.text === 'Continues');
    assert.ok(marker.x1 <= alpha.x0 + WRAP_PDF_THRESHOLDS.left);
    assert.ok(Math.abs(continues.x0 - alpha.x0) < WRAP_PDF_THRESHOLDS.left);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

const CJK_PDF = String.raw`\documentclass{ctexart}
\usepackage{enumitem}
\usepackage{amsmath}
\begin{document}
中文前文。

\begin{enumerate}[label=\chinese*、,ref=\chinese*,leftmargin=*,widest=三]
\item Alpha 第一项第一段。

Continues 续段与公式 $x+y$。
\item Beta 第二项。\label{zh:item}
\end{enumerate}
引用第\ref{zh:item}项。

\begin{enumerate}[label=(\alph*),leftmargin=*]
\item Mixed Alpha with $a+b$.

MixedContinues.
\item Mixed Beta.
\end{enumerate}
\end{document}
`;

test('Chinese and mixed PDF keep Chinese markers, ref text and continuation coordinates', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c3-cjk-'));
  try {
    const pages = compilePdf(root, 'cjk', CJK_PDF);
    const spans = allSpans(pages);
    const markerOne = spans.find(span => span.text.trim() === '一、');
    const markerTwo = spans.find(span => span.text.trim() === '二、');
    assert.ok(markerOne && markerTwo, 'Chinese list markers');
    assert.match(pageText(pages), /引用第二项/);
    assert.ok(spans.some(span => span.text === 'Mixed'));
    assertInsideMargins(pages);

    const alpha = spans.find(span => span.text === 'Alpha');
    const continues = spans.find(span => span.text === 'Continues');
    assert.ok(alpha && continues);
    assert.ok(markerOne.bbox[2] <= alpha.bbox[0] + WRAP_PDF_THRESHOLDS.left,
      `Chinese marker right ${markerOne.bbox[2]} body left ${alpha.bbox[0]}`);
    assert.ok(Math.abs(continues.bbox[0] - alpha.bbox[0]) < WRAP_PDF_THRESHOLDS.left,
      `Chinese continuation ${continues.bbox[0]} first-line body ${alpha.bbox[0]}`);

    const mixedAlpha = spans.find(span => span.text === 'Mixed');
    const mixedContinuation = spans.find(span => span.text === 'MixedContinues.');
    assert.ok(mixedAlpha && mixedContinuation);
    assert.ok(Math.abs(mixedContinuation.bbox[0] - mixedAlpha.bbox[0]) < WRAP_PDF_THRESHOLDS.left);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
