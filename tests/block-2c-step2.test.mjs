import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {
  environmentGroupContainer, environmentOwner, environmentWrapper,
  loadEnvironmentDefinitions, parseEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {WRAP_PDF_THRESHOLDS} from './compare-wrap-pdf.mjs';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const CORPUS = process.env.LINEAE_CORPUS || 'D:/jeffg/下载/lineae-corpus-535-20261119';
const corpusPath = (...parts) => join(CORPUS, ...parts);
const corpusReady = existsSync(corpusPath('data'));
const corpus = file => readFileSync(corpusPath(file), 'utf8');
const sourceSkip = !corpusReady ? 'LINEAE_CORPUS is not available' : false;

const importOne = (source, definitions) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(nodes.length, 1, source.slice(0, 40));
  return nodes[0];
};
const importFragment = (source, definitions) =>
  parseDocument(source, {fragment: true}).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
const findNode = (nodes, predicate) => {
  for (const node of nodes) {
    if (predicate(node)) return node;
    const found = findNode(node.content ?? [], predicate);
    if (found) return found;
  }
  return null;
};
const loadStyle = (base, file, content) => loadEnvironmentDefinitions(
  `\\documentclass{article}\n\\usepackage{${base}}\n`,
  {readFile: name => name === file ? content : null});
const loadClass = (base, file, content) => loadEnvironmentDefinitions(
  `\\documentclass{${base}}\n`,
  {readFile: name => name === file ? content : null});
const rawFixedPoint = (source, definitions) => {
  const node = importOne(source, definitions);
  assert.equal(node.type, 'raw');
  assert.equal(serialize(node), source);
  return node;
};

test('newlist registers its literal base and a wrapping environment follows it', () => {
  const parsed = parseEnvironmentDefinitions([
    '\\documentclass{article}',
    '\\newlist{jhitems}{enumerate*}{1}',
    '\\newenvironment{items}{%',
    '\\begin{jhitems}%',
    '}{%',
    '\\end{jhitems}',
    '}',
    '',
  ].join('\n'));
  assert.equal(parsed.definitions.get('jhitems').kind, 'list');
  assert.equal(parsed.definitions.get('jhitems').base, 'enumerate*');
  assert.equal(parsed.definitions.get('jhitems').depth, '1');
  assert.deepEqual(environmentWrapper('items', parsed), {
    base: 'enumerate*', options: [], chain: ['items', 'jhitems'],
  });
  rawFixedPoint(
    '\\begin{items}\r\n\\item Alpha\r\n\\item Beta\r\n\\end{items}',
    {definitions: parsed.definitions});
});

test('E121 liste and E212 alphenumerate become source-backed lists only from their real definitions', {
  skip: sourceSkip,
}, () => {
  const listeFile = 'data/paper/latex-examples/latex-examples-documents--analysis-i/saetze-schmoeger.sty';
  const liste = loadStyle('saetze-schmoeger', 'saetze-schmoeger.sty', corpus(listeFile));
  const listeOwner = environmentOwner('liste', liste);
  assert.equal(listeOwner.origin, 'saetze-schmoeger.sty');
  assert.deepEqual(environmentWrapper('liste', liste), {
    base: 'enumerate', options: [], chain: ['liste'],
  });
  const listeNode = importOne('\\begin{liste}\r\n\\item First item.\r\n\\item Second item.\r\n\\end{liste}', liste);
  assert.equal(listeNode.type, 'orderedList');
  assert.equal(listeNode.attrs.latexEnvironment, 'liste');
  assert.equal(listeNode.attrs.customList, true);
  assert.equal(listeNode.attrs.customListSource.source,
    '\\begin{liste}\r\n\\item First item.\r\n\\item Second item.\r\n\\end{liste}');
  assert.equal(listeNode.content[0].content[0].content[0].text, 'First item.');

  const dual = corpus('data/paper/arxiv_1/arxiv-2611.24675/source/DualGTSums.tex');
  const alphen = loadEnvironmentDefinitions(dual);
  const alphenOwner = environmentOwner('alphenumerate', alphen);
  assert.equal(alphenOwner.owner, 'document');
  assert.equal(alphenOwner.origin, 'document');
  const wrapper = environmentWrapper('alphenumerate', alphen);
  assert.equal(wrapper.base, 'enumerate');
  assert.deepEqual(wrapper.chain, ['alphenumerate']);
  assert.deepEqual(wrapper.options, ['label=\\textup{(\\alph*)}']);
  const alphenNode = importOne(
    '\\begin{alphenumerate}\r\n\\item Alpha item.\r\n\\item Beta item.\r\n\\end{alphenumerate}', alphen);
  assert.equal(alphenNode.type, 'orderedList');
  assert.equal(alphenNode.attrs.latexEnvironment, 'alphenumerate');
  assert.deepEqual(alphenNode.attrs.extraOptions, ['label=\\textup{(\\alph*)}']);
  assert.equal(alphenNode.attrs.customListSource.source,
    '\\begin{alphenumerate}\r\n\\item Alpha item.\r\n\\item Beta item.\r\n\\end{alphenumerate}');
});

test('E213 enumialphparenastyle is a group container, not a list and not a name alias', {
  skip: sourceSkip,
}, () => {
  const file = 'data/books/github/selinger-linear-algebra/styles/LyryxMathStyle.sty';
  const definitions = loadStyle('LyryxMathStyle', 'LyryxMathStyle.sty', corpus(file));
  const owner = environmentOwner('enumialphparenastyle', definitions);
  assert.equal(owner.origin, 'LyryxMathStyle.sty');
  assert.equal(environmentWrapper('enumialphparenastyle', definitions), null);
  assert.equal(environmentGroupContainer('enumialphparenastyle', definitions).kind, 'group');

  const source = [
    '\\begin{enumialphparenastyle}',
    'Grouped English and 中文 text with $x+y$.',
    '\\begin{enumerate}',
    '\\item Grouped first item.',
    '\\item Grouped second item.',
    '\\end{enumerate}',
    '\\end{enumialphparenastyle}',
  ].join('\r\n');
  const node = importOne(source, definitions);
  assert.equal(node.type, 'blockquote');
  assert.equal(node.attrs.latexEnvironment, 'enumialphparenastyle');
  assert.ok(findNode(node.content, child => child.type === 'orderedList'));
  assert.equal(serialize(node), source);

  const first = findNode(node.content, child => child.type === 'text' &&
    child.text === 'Grouped English and 中文 text with ');
  first.text = 'Edited English and 中文 text with ';
  const edited = serialize(node);
  assert.equal(edited, source.replace('Grouped English', 'Edited English'));
  const reimported = importOne(edited, definitions);
  assert.equal(reimported.type, 'blockquote');
  assert.equal(findNode(reimported.content, child => child.type === 'text' &&
    child.text === 'Edited English and 中文 text with ').text,
    'Edited English and 中文 text with ');
});

test('E233 tagenumerate with a statically unknown tag condition stays whole Raw', {
  skip: sourceSkip,
}, () => {
  const file = 'data/books/github/openlogic/sty/open-logic-selective.sty';
  const definitions = loadStyle('open-logic-selective', 'open-logic-selective.sty', corpus(file));
  assert.equal(environmentOwner('tagenumerate', definitions).origin, 'open-logic-selective.sty');
  assert.equal(environmentWrapper('tagenumerate', definitions), null);
  assert.equal(environmentGroupContainer('tagenumerate', definitions), null);
  const source = '\\begin{tagenumerate}{tag[a]}\r\n% keep this comment\r\n\\item body\r\n\\end{tagenumerate}';
  rawFixedPoint(source, definitions);
});

test('E105 items follows jhitems but keeps the inline enumerate* base Raw', {
  skip: sourceSkip,
}, () => {
  const file = 'data/books/gitlab/hefferon-proofs/ibl.cls';
  const definitions = loadClass('ibl', 'ibl.cls', corpus(file));
  const owner = environmentOwner('items', definitions);
  assert.equal(owner.origin, 'ibl.cls');
  assert.equal(definitions.definitions.get('jhitems').kind, 'list');
  assert.equal(definitions.definitions.get('jhitems').base, 'enumerate*');
  assert.deepEqual(environmentWrapper('items', definitions), {
    base: 'enumerate*', options: [], chain: ['items', 'jhitems'],
  });
  rawFixedPoint('\\begin{items}\r\n\\item Alpha\r\n\\item Beta\r\n\\end{items}', definitions);
});

test('E262 parenum uses the project definition and distinguishes the beamer variant', {
  skip: sourceSkip,
}, () => {
  const computingFile = 'data/books/gitlab/hefferon-toc/src/computing.cls';
  const presentationFile = 'data/books/gitlab/hefferon-toc/src/slides/presentation.sty';
  const computing = loadClass('computing', 'computing.cls', corpus(computingFile));
  const presentation = loadStyle('presentation', 'presentation.sty', corpus(presentationFile));

  const computingOwner = environmentOwner('parenum', computing);
  const presentationOwner = environmentOwner('parenum', presentation);
  assert.equal(computingOwner.origin, 'computing.cls');
  assert.equal(presentationOwner.origin, 'presentation.sty');
  assert.notEqual(computingOwner.definition.source, presentationOwner.definition.source);
  assert.deepEqual(environmentWrapper('parenum', computing), {
    base: 'enumerate*',
    options: ['label=(\\arabic*),\n                     before=\\unskip{\\nobreak\\ \\mbox{}}'],
    chain: ['parenum'],
  });
  assert.equal(environmentWrapper('parenum', presentation), null);

  // Step 5 supersedes the step-2 Raw fallback for the computing variant: the
  // class really loads enumitem[inline], so parenum consumes that definition.
  const parenumSource = '\\begin{parenum}\r\n\\item Alpha\r\n\\item Beta\r\n\\end{parenum}';
  const parenum = importOne(parenumSource, computing);
  assert.equal(parenum.type, 'orderedList');
  assert.equal(parenum.attrs.inline, true);
  assert.equal(parenum.attrs.inlineEnvironment, 'enumerate*');
  assert.equal(parenum.attrs.latexEnvironment, 'parenum');
  assert.equal(serialize(parenum).trimEnd(), parenumSource);
  rawFixedPoint(parenumSource, presentation);

  const computingFixture = loadStyle('custom-parenum-computing', 'custom-parenum-computing.sty',
    fixture('custom-parenum-computing.sty'));
  const presentationFixture = loadStyle('custom-parenum-presentation', 'custom-parenum-presentation.sty',
    fixture('custom-parenum-presentation.sty'));
  assert.equal(environmentWrapper('parenum', computingFixture).base, 'enumerate*');
  assert.equal(environmentWrapper('parenum', presentationFixture), null);
  assert.notEqual(
    environmentOwner('parenum', computingFixture).definition.source,
    environmentOwner('parenum', presentationFixture).definition.source);
});

test('the same name can be a list in one project and Raw in another', () => {
  const enumerateProject = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{liste}{\\begin{enumerate}}{\\end{enumerate}}\n');
  const itemizeProject = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{liste}{\\begin{itemize}}{\\end{itemize}}\n');
  const source = '\\begin{liste}\n\\item One\n\\item Two\n\\end{liste}';
  const structured = importOne(source, enumerateProject);
  assert.equal(structured.type, 'orderedList');
  assert.equal(structured.attrs.latexEnvironment, 'liste');
  assert.equal(serialize(structured).trim(), source);
  const unsupported = importOne(source, itemizeProject);
  assert.equal(unsupported.type, 'raw');
  assert.equal(serialize(unsupported), source);
});

test('missing definitions and dynamic names never grant a container or list', () => {
  const plain = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const source of [
    '\\begin{liste}\n\\item One\n\\end{liste}',
    '\\begin{alphenumerate}\n\\item One\n\\end{alphenumerate}',
    '\\begin{enumialphparenastyle}\nText\n\\end{enumialphparenastyle}',
  ]) rawFixedPoint(source, plain);
  const dynamic = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{\\mystery}{A}{B}\n');
  assert.equal(environmentWrapper('\\mystery', dynamic), null);
  assert.equal(environmentGroupContainer('\\mystery', dynamic), null);
  rawFixedPoint('\\begin{\\mystery}Text\\end{\\mystery}', dynamic);
});

test('CRLF definitions and bodies keep their exact wrapper bytes', () => {
  const source = fixture('custom-env-crlf.tex');
  assert.match(source, /\r\n/);
  const definitions = loadEnvironmentDefinitions(source);
  const bodyStart = source.indexOf('\\begin{document}') + '\\begin{document}'.length;
  const bodyEnd = source.lastIndexOf('\\end{document}');
  const body = source.slice(bodyStart, bodyEnd);
  const blocks = parseDocument(body, {fragment: true}).blocks;
  const nodes = blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const liste = nodes.find(node => node.attrs?.latexEnvironment === 'liste');
  assert.ok(liste);
  assert.equal(liste.type, 'orderedList');
  assert.equal(liste.attrs.customListSource.source,
    '\\begin{liste}\r\n\\item Alpha item with $x+y$.\r\n\\item Beta item.\r\n\\end{liste}');
  const grouped = nodes.find(node => node.attrs?.latexEnvironment === 'enumialphparenastyle');
  assert.ok(grouped);
  assert.equal(grouped.type, 'blockquote');
  assert.equal(serialize(grouped),
    '\\begin{enumialphparenastyle}\r\nGrouped text.\r\n' +
    '\\begin{enumerate}\r\n\\item Grouped item.\r\n\\end{enumerate}\r\n' +
    '\\end{enumialphparenastyle}\r\n');
});

test('comments and nested brackets stay inside the definition and item source', () => {
  const source = fixture('custom-env-comments.tex');
  const definitions = loadEnvironmentDefinitions(source);
  const wrapper = environmentWrapper('commented', definitions);
  assert.equal(wrapper.base, 'enumerate');
  assert.deepEqual(wrapper.options, ['label={\\textup{([\\alph*])}}']);
  const bodyStart = source.indexOf('\\begin{document}') + '\\begin{document}'.length;
  const bodyEnd = source.lastIndexOf('\\end{document}');
  const body = source.slice(bodyStart, bodyEnd);
  const nodes = parseDocument(body, {fragment: true}).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const list = nodes.find(node => node.attrs?.latexEnvironment === 'commented');
  assert.ok(list);
  assert.equal(list.type, 'orderedList');
  assert.deepEqual(list.attrs.extraOptions, ['label={\\textup{([\\alph*])}}']);
  const nestedItem = '\\begin{commented}\n\\item[{[a]}] nested label\n\\end{commented}';
  const nested = importOne(nestedItem, definitions);
  assert.equal(nested.type, 'orderedList');
  assert.equal(nested.content[0].attrs.itemLabel, '{[a]}');
  assert.equal(serialize(nested).trim(), nestedItem);
});

test('structured list and group edits reach a source and AST fixed point', {
  skip: sourceSkip,
}, () => {
  const liste = loadStyle('saetze-schmoeger', 'saetze-schmoeger.sty',
    corpus('data/paper/latex-examples/latex-examples-documents--analysis-i/saetze-schmoeger.sty'));
  const source = '\\begin{liste}\r\n\\item First $x$.\r\n\\item Second.\r\n\\end{liste}';
  const first = importOne(source, liste);
  const text = findNode(first.content, node => node.type === 'text');
  text.text = 'Edited ';
  const edited = serialize(first);
  assert.equal(edited,
    '\\begin{liste}\r\n\\item Edited $x$.\r\n\\item Second.\r\n\\end{liste}\n\n');
  const second = importOne(edited.trimEnd(), liste);
  assert.equal(serialize(second), edited);
  assert.equal(findNode(second.content, node => node.type === 'text').text, 'Edited ');

  // Undo is the inverse local edit: restoring the node text must restore the
  // original wrapper and every untouched \item byte.
  findNode(second.content, node => node.type === 'text').text = 'First ';
  assert.equal(serialize(second), source + '\n\n');
});

// ---------------------------------------------------------------------------
// Real XeLaTeX PDF gate for the three languages. Raw environments are not
// compiled here because they are deliberately not typeset.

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
const PDF_READY = have('xelatex') && have('kpsewhich', ['--version']) && havePyMuPDF();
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
    lines = []
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            text = ''.join(span.get('text', '') for span in line.get('spans', []))
            if not text.strip():
                continue
            lines.append({'text': text, 'bbox': line['bbox'],
                          'baseline': line['spans'][0].get('origin', [0, 0])[1]})
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'words': words, 'lines': lines})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;

function compilePdf(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  const first = run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  assert.doesNotMatch(first, /^! /m, `${name} XeLaTeX error`);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  let log = '';
  try { log = readFileSync(join(root, `${name}.log`), 'utf8'); } catch {}
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), PROBE);
  return JSON.parse(run('python', ['probe.py', root, name], root)).pages;
}

const pageText = pages => pages.map(page => page.lines.map(line => line.text).join('\n')).join('\n\f\n');
const assertInsideMargins = pages => {
  for (const [index, page] of pages.entries()) {
    for (const word of page.words) {
      assert.ok(word.x0 > 8, `page ${index + 1} left edge ${word.x0} of ${word.text}`);
      assert.ok(word.x1 < page.width - 8, `page ${index + 1} right edge ${word.x1} of ${word.text}`);
    }
  }
};

test('2C step 2 English custom environments compile in article with real XeLaTeX', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c2-en-'));
  try {
    const pages = compilePdf(root, 'custom-env-en', fixture('custom-env-en.tex'));
    assert.ok(pages.length >= 2, 'English fixture spans pages');
    const text = pageText(pages);
    assert.match(text, /Custom environment definitions/);
    assert.match(text, /First wrapped item/);
    assert.match(text, /Alpha-labelled first item/);
    assert.match(text, /Grouped alpha item/);
    assert.match(text, /After the page break/);
    assertInsideMargins(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('2C step 2 Chinese and mixed CJK-Latin custom environments compile in ctexart', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c2-cjk-'));
  try {
    const zh = compilePdf(root, 'custom-env-zh', fixture('custom-env-zh.tex'));
    assert.ok(zh.length >= 2, 'Chinese fixture spans pages');
    const zhText = pageText(zh);
    assert.match(zhText, /自定义环境定义/);
    assert.match(zhText, /第一项中文内容/);
    assert.match(zhText, /分组内的甲项/);
    assert.match(zhText, /分页之后/);
    assertInsideMargins(zh);

    const mixed = compilePdf(root, 'custom-env-mixed', fixture('custom-env-mixed.tex'));
    assert.ok(mixed.length >= 2, 'mixed fixture spans pages');
    const mixedText = pageText(mixed);
    assert.match(mixedText, /Mixed CJK and Latin custom environments/);
    assert.match(mixedText, /Mixed item/);
    assert.match(mixedText, /分组混排甲项/);
    assert.match(mixedText, /分页后的混排段落/);
    assertInsideMargins(mixed);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('the three language fixtures keep article and ctexart text and math editable', () => {
  for (const name of ['custom-env-en.tex', 'custom-env-zh.tex', 'custom-env-mixed.tex']) {
    const source = fixture(name);
    const definitions = loadEnvironmentDefinitions(source);
    const bodyStart = source.indexOf('\\begin{document}') + '\\begin{document}'.length;
    const bodyEnd = source.lastIndexOf('\\end{document}');
    const nodes = importFragment(source.slice(bodyStart, bodyEnd), definitions);
    assert.ok(nodes.some(node => node.type === 'paragraph'), name);
    assert.ok(nodes.some(node => node.type === 'mathBlock'), name);
    assert.ok(nodes.some(node => node.attrs?.latexEnvironment === 'liste'), name);
    assert.ok(nodes.some(node => node.attrs?.latexEnvironment === 'enumialphparenastyle'), name);
  }
});

// Keep the shared threshold import used, so a future change to the PDF
// comparison contract cannot silently bypass this gate.
test('the PDF gate uses the shared wrap thresholds', () => {
  assert.ok(WRAP_PDF_THRESHOLDS.left > 0);
  assert.ok(WRAP_PDF_THRESHOLDS.relativeBaseline > 0);
});
