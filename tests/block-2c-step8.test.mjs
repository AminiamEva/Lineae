import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {
  environmentDefinitionContainer, environmentListDefinition, environmentOwner,
  loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {listGeometryFor, resolveListLayout} from '../apps/web/latex/typeset-layout.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const CORPUS = process.env.LINEAE_CORPUS || 'D:/jeffg/下载/lineae-corpus-535-20261119';
const corpusReady = existsSync(join(CORPUS, 'data'));
const corpus = file => readFileSync(join(CORPUS, ...file.split('/')), 'utf8');
const sourceSkip = !corpusReady ? 'LINEAE_CORPUS is not available' : false;

const source = fixture('list-definitions-en.tex');
const definitions = loadEnvironmentDefinitions(source);

const importOne = (text, defs = definitions) => {
  const nodes = importBlocks(text, {engine: 'xelatex', environmentDefinitions: defs});
  assert.equal(nodes.length, 1, text.slice(0, 50));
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
const listNodes = node => {
  const lists = [];
  const walk = current => {
    if (['orderedList', 'bulletList', 'descriptionList'].includes(current?.type)) lists.push(current);
    for (const child of current?.content ?? []) walk(child);
  };
  walk(node);
  return lists;
};
const rawFixedPoint = (text, defs = definitions) => {
  const node = importOne(text, defs);
  assert.equal(node.type, 'raw', text.slice(0, 40));
  assert.equal(serialize(node), text);
  return node;
};
const roundTrip = (text, defs = definitions) => {
  const node = importOne(text, defs);
  assert.notEqual(node.type, 'raw', text.slice(0, 40));
  const exported = serialize(node);
  assert.equal(exported.trimEnd(), text);
  assert.deepEqual(importOne(exported.trimEnd(), defs), node);
  return node;
};
const editText = (node, from, to) => {
  const text = findNode(node.content, child => child.type === 'text' && child.text.includes(from));
  assert.ok(text, from);
  text.text = text.text.replace(from, to);
};

// ---------------------------------------------------------------------------
// The definition model reads the exact corpus definitions.

test('the model reads plainlist, itdesc, lineitems, myindentpar and midpage from their definitions', () => {
  const plain = environmentListDefinition('plainlist', definitions);
  assert.equal(plain.type, 'descriptionList');
  assert.equal(plain.variant.lengths.labelwidth, '\\z@');
  assert.equal(plain.variant.lengths.itemindent, '-\\leftmargin');
  assert.equal(plain.variant.makelabel, '\\plainlistlabel');

  const itdesc = environmentListDefinition('itdesc', definitions);
  assert.equal(itdesc.type, 'descriptionList');
  assert.equal(itdesc.variant.lengths.labelsep, '0.5em');
  assert.equal(itdesc.variant.lengths.itemindent, '0pt');
  assert.equal(itdesc.variant.lengths.leftmargin, '\\parindent');
  assert.equal(itdesc.variant.lengths.labelwidth, '\\leftmargin');
  assert.equal(itdesc.variant.lengths.listparindent, '\\parindent');
  assert.equal(itdesc.variant.lengths.parsep, '\\parskip');
  assert.equal(itdesc.variant.lengths.itemsep, '0.5\\onelineskip');
  assert.equal(itdesc.variant.labelwidthFromLeftmargin, true);
  assert.equal(itdesc.variant.labelFont, 'italic');

  const lineitems = environmentListDefinition('lineitems', definitions);
  assert.equal(lineitems.type, 'bulletList');
  assert.equal(lineitems.inline, true);
  assert.equal(lineitems.variant.kind, 'lineitems');
  assert.equal(lineitems.variant.itemSeparator, ', ');

  const indent = environmentListDefinition('myindentpar', definitions);
  assert.equal(indent.type, 'bulletList');
  assert.equal(indent.autoItem, true);
  assert.equal(indent.variant.lengths.leftmargin, '#1');

  assert.equal(environmentListDefinition('midpage', definitions), null);
  assert.equal(environmentDefinitionContainer('midpage', definitions).kind, 'fill');
});

test('the model reads the pseudofootnotes and textenum definitions', () => {
  const pseudo = environmentListDefinition('pseudofootnotes', definitions);
  assert.equal(pseudo.type, 'orderedList');
  assert.equal(pseudo.variant.itemAlias, '\\footnote');
  assert.equal(pseudo.variant.labelTemplate, '\\arabic*');
  assert.equal(pseudo.variant.lengths.leftmargin, '0pt');
  assert.equal(pseudo.variant.lengths.labelsep, '0.75em');
  assert.equal(pseudo.variant.lengths.itemsep, '0pt');
  assert.equal(pseudo.variant.lengths.parsep, '0pt');

  const star = environmentListDefinition('pseudofootnotes*', definitions);
  assert.equal(star.type, 'orderedList');
  assert.equal(star.variant.star, true);
  assert.equal(star.variant.itemAlias, '\\footnote');

  const textenum = environmentListDefinition('textenum', definitions);
  assert.equal(textenum.kind, 'inline-list');
  assert.equal(textenum.type, 'orderedList');
  assert.equal(textenum.variant.kind, 'textenum');
});

test('desc, desclist and tcolorbox myitemize stay whole Raw from their real definitions', {
  skip: sourceSkip,
}, () => {
  const enumitem = corpus('data/paper/ctan/ctan-enumitem/package/enumitem/enumitem.tex');
  const enumDefs = loadEnvironmentDefinitions(enumitem);
  assert.equal(environmentOwner('desc', enumDefs).origin, 'document');
  assert.equal(environmentListDefinition('desc', enumDefs), null);
  rawFixedPoint('\\begin{desc}\n|label=<commands>|\n\\end{desc}', enumDefs);

  const scrguide = corpus('data/paper/ctan/ctan-koma-script/package/koma-script/doc/scrguide.cls');
  const koma = loadEnvironmentDefinitions('\\documentclass{scrguide}\n', {
    readFile: name => name === 'scrguide.cls' ? scrguide : null,
  });
  assert.equal(environmentOwner('desclist', koma).origin, 'scrguide.cls');
  assert.equal(environmentListDefinition('desclist', koma), null);
  rawFixedPoint('\\begin{desclist}\n\\entry{term}{body}\n\\end{desclist}', koma);
  rawFixedPoint('\\begin{desclist}[1em]\n\\entry{term}{body}\n\\end{desclist}', koma);

  const tcolor = loadEnvironmentDefinitions([
    '\\documentclass{article}',
    '\\usepackage{tcolorbox}',
    '\\newenvironment{myitemize}{\\begin{itemize}}{\\end{itemize}}',
    '\\tcolorboxenvironment{myitemize}{blanker,',
    '  before skip=6pt,after skip=6pt,',
    '  borderline west={3mm}{0pt}{red}}',
    '',
  ].join('\n'));
  assert.equal(environmentListDefinition('myitemize', tcolor).kind, 'raw');
  rawFixedPoint('\\begin{myitemize}\n\\item Alpha\n\\end{myitemize}', tcolor);
});

test('the same name never becomes a list without the exact definition', () => {
  const plain = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{desc}{A}{B}\n');
  assert.equal(environmentListDefinition('desc', plain), null);
  rawFixedPoint('\\begin{desc}\nBody.\n\\end{desc}', plain);

  // The very same name is a real ordered list when its definition wraps an
  // enumerate, which proves the decision follows the definition, not the name.
  const enumerated = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{desc}{\\begin{enumerate}}{\\end{enumerate}}\n');
  const desc = importOne('\\begin{desc}\n\\item First.\n\\item Second.\n\\end{desc}', enumerated);
  assert.equal(desc.type, 'orderedList');
  assert.equal(desc.attrs.latexEnvironment, 'desc');
  assert.equal(serialize(desc).trimEnd(),
    '\\begin{desc}\n\\item First.\n\\item Second.\n\\end{desc}');
});

test('a missing definition or a dynamic tcolorbox target never grants a list', () => {
  const plain = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const name of ['plainlist', 'itdesc', 'lineitems', 'myindentpar',
    'pseudofootnotes', 'pseudofootnotes*', 'textenum', 'midpage']) {
    assert.equal(environmentListDefinition(name, plain), null, name);
    assert.equal(environmentDefinitionContainer(name, plain), null, name);
  }
  const dynamic = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\tcolorboxenvironment{\\mystery}{blanker}\n');
  rawFixedPoint('\\begin{\\mystery}Text\\end{\\mystery}', dynamic);
  rawFixedPoint('\\begin{myindentpar}{\\mysterywidth}\nBody.\n\\end{myindentpar}');
});

// ---------------------------------------------------------------------------
// Source-backed list and container editing.

test('definition-driven lists round-trip and splice only the edited item', () => {
  const cases = [
    ['\\begin{plainlist}\n\\item[Short] Plainlist body one.\n\\end{plainlist}',
      'Plainlist body one', 'Plainlist body two'],
    ['\\begin{itdesc}\n\\item[Italic term] Itdesc body.\n\\end{itdesc}',
      'Itdesc body', 'Edited itdesc body'],
    ['\\begin{lineitems}Alpha\\item Beta\\end{lineitems}',
      'Beta', 'Changed Beta'],
    ['\\begin{myindentpar}{2em}\nIndented body with $x+y$.\n\\end{myindentpar}',
      'Indented body', 'Changed body'],
    ['\\begin{pseudofootnotes}\n\\footnote{First note with $x$.}\n\\end{pseudofootnotes}',
      'First note', 'Changed note'],
    ['\\begin{pseudofootnotes*}\n\\footnote{Star note.}\n\\end{pseudofootnotes*}',
      'Star note', 'Changed star'],
    ['\\begin{textenum}\n\\item First inline item.\n\\item Second inline item.\n\\end{textenum}',
      'Second inline item', 'Changed inline item'],
  ];
  for (const [text, from, to] of cases) {
    const node = roundTrip(text);
    const before = serialize(node);
    editText(node, from, to);
    assert.ok(serialize(node).includes(to), text.slice(0, 30));
    editText(node, to, from);
    assert.equal(serialize(node), before, text.slice(0, 30));
  }
});

test('the pseudofootnote item keeps its \\footnote wrapper and label count', () => {
  const text = '\\begin{pseudofootnotes}\n\\footnote{First note.}\n\\footnote{Second note.}\n\\end{pseudofootnotes}';
  const node = roundTrip(text);
  assert.equal(node.type, 'orderedList');
  assert.equal(node.attrs.listVariant.itemAlias, '\\footnote');
  assert.equal(node.attrs.listVariant.labelTemplate, '\\arabic*');
  assert.equal(node.content.length, 2);
  editText(node, 'First note', 'Changed note');
  assert.equal(serialize(node).trimEnd(),
    '\\begin{pseudofootnotes}\n\\footnote{Changed note.}\n\\footnote{Second note.}\n\\end{pseudofootnotes}');
});

test('lineitems keeps the first item text and the \\item separators', () => {
  const text = '\\begin{lineitems}Alpha\\item Beta\\item Gamma\\end{lineitems}';
  const node = roundTrip(text);
  assert.equal(node.content.length, 3);
  assert.equal(node.attrs.listVariant.itemSeparator, ', ');
  editText(node, 'Beta', 'Changed Beta');
  assert.equal(serialize(node).trimEnd(),
    '\\begin{lineitems}Alpha\\item Changed Beta\\item Gamma\\end{lineitems}');
});

test('myindentpar keeps its width argument and the automatic empty item', () => {
  const text = '\\begin{myindentpar}{3em}\nBody with $x+y$.\n\\end{myindentpar}';
  const node = roundTrip(text);
  assert.equal(node.content.length, 1);
  assert.deepEqual(node.attrs.environmentParameters, ['3em']);
  assert.equal(node.attrs.listVariant.lengths.leftmargin, '3em');
  const math = findNode(node.content, child => child.type === 'math');
  assert.ok(math);
  math.attrs.latex = 'x-y';
  assert.ok(serialize(node).includes('$x-y$'));
  math.attrs.latex = 'x+y';
  assert.equal(serialize(node).trimEnd(), text);
});

test('midpage is a source-backed fill container, not a footnote or list', () => {
  const text = '\\begin{midpage}\nCentered text with $x$.\n\\end{midpage}';
  const node = importOne(text);
  assert.equal(node.type, 'blockquote');
  assert.equal(node.attrs.verticalFill, true);
  assert.equal(node.attrs.latexEnvironment, 'midpage');
  assert.equal(serialize(node), text);
  editText(node, 'Centered text', 'Changed text');
  assert.equal(serialize(node),
    '\\begin{midpage}\nChanged text with $x$.\n\\end{midpage}');
});

test('textenum keeps the enclosing enumerate depth and is not Raw', () => {
  const node = importOne([
    '\\begin{enumerate}',
    '\\item Outer item.',
    '\\begin{textenum}',
    '\\item Inner item.',
    '\\end{textenum}',
    '\\end{enumerate}',
  ].join('\n'));
  assert.equal(node.type, 'orderedList');
  const lists = listNodes(node);
  assert.equal(lists.length, 2);
  assert.equal(lists[1].attrs.listVariant.kind, 'textenum');
  assert.equal(lists[1].attrs.inline, true);
});

// ---------------------------------------------------------------------------
// Geometry: the exact lengths resolve from the record.

test('the resolved geometry follows the recorded list lengths', () => {
  const base = listGeometryFor('\\documentclass{article}\n\\begin{document}');
  assert.ok(base);
  const definition = name => environmentListDefinition(name, definitions);
  const resolve = (environment, variant) => resolveListLayout(base, {
    environment, depth: 1, emPx: 10 * 96 / 72.27, variant,
  });

  const plain = resolve('description', definition('plainlist').variant);
  assert.equal(plain.labelwidth, 0);
  assert.ok(plain.itemindent < 0);
  assert.ok(Math.abs(plain.itemindent + plain.leftmargin) < 0.001);

  const itdesc = resolve('description', definition('itdesc').variant);
  assert.ok(Math.abs(itdesc.labelsep - plain.labelsep) < 0.001);
  assert.equal(itdesc.listparindent, base.paragraphIndentPx);
  assert.ok(Math.abs(itdesc.itemsep - 0.5 * base.baselinePx) < 0.001);
  assert.ok(Math.abs(itdesc.labelwidth - (itdesc.leftmargin - itdesc.labelsep)) < 0.001);

  const pseudo = resolve('enumerate', definition('pseudofootnotes').variant);
  assert.equal(pseudo.leftmargin, 0);
  assert.equal(pseudo.itemsep, 0);
  assert.equal(pseudo.parsep, 0);
  assert.ok(pseudo.labelsep > plain.labelsep);

  const indent = resolve('itemize', definition('myindentpar').variant);
  assert.ok(indent.leftmargin > 20);
  assert.equal(indent.labelwidth, 0);
  assert.equal(indent.labelsep, 0);

  const inline = resolve('enumerate', definition('textenum').variant);
  assert.deepEqual(
    [inline.leftmargin, inline.labelwidth, inline.labelsep, inline.itemindent,
      inline.itemsep, inline.parsep, inline.topsep, inline.partopsep],
    [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('the definition-driven fixtures are source and AST fixed points', () => {
  for (const name of ['list-definitions-en.tex', 'list-definitions-zh.tex',
    'list-definitions-mixed.tex']) {
    const text = fixture(name);
    const parsed = parseDocument(text);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')).trimEnd(),
      text.trimEnd(), name);
    const defs = loadEnvironmentDefinitions(text);
    const bodyStart = text.indexOf('\\begin{document}') + '\\begin{document}'.length;
    const bodyEnd = text.lastIndexOf('\\end{document}');
    const nodes = parseDocument(text.slice(bodyStart, bodyEnd), {fragment: true}).blocks
      .flatMap(block => importBlocks(block, {engine: 'xelatex', environmentDefinitions: defs}));
    assert.ok(!nodes.some(node => node.type === 'raw'), name);
    for (const node of nodes) {
      if (!node.attrs?.customListSource && node.type !== 'blockquote') continue;
      const text = serialize(node).trimEnd();
      const again = importBlocks(text, {engine: 'xelatex', environmentDefinitions: defs});
      assert.equal(again.length, 1, name);
      assert.equal(serialize(again[0]).trimEnd(), text, name);
    }
  }
});

test('CRLF definition bodies keep their exact bytes', () => {
  const text = '\\begin{plainlist}\r\n\\item[Short] Body one.\r\n\\end{plainlist}';
  const node = importOne(text);
  assert.equal(node.type, 'descriptionList');
  assert.equal(serialize(node), text + '\n\n');
  assert.deepEqual(importOne((text + '\n\n').trimEnd()), node);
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
    words, spans, lines = [], [], []
    for word in page.get_text('words'):
        words.append({'text': word[4], 'x0': word[0], 'y0': word[1], 'x1': word[2], 'y1': word[3],
                      'bbox': [word[0], word[1], word[2], word[3]]})
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            text = ''.join(span.get('text', '') for span in line.get('spans', []))
            if text.strip():
                lines.append({'text': text, 'bbox': line['bbox'],
                              'baseline': line['spans'][0].get('origin', [0, 0])[1]})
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

function compilePdf(root, name, text) {
  writeFileSync(join(root, `${name}.tex`), text);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  let log = '';
  try { log = readFileSync(join(root, `${name}.log`), 'utf8'); } catch {}
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), PROBE);
  return JSON.parse(run('python', ['probe.py', root, name], root)).pages;
}

const allSpans = pages => pages.flatMap((page, index) => page.spans.map(span => ({page: index, ...span})));
const allWords = pages => pages.flatMap((page, index) => page.words.map(word => ({page: index, ...word})));
const allLines = pages => pages.flatMap((page, index) => page.lines.map(line => ({page: index, ...line})));
const pageText = pages => pages.map(page => page.lines.map(line => line.text).join('\n')).join('\n\f\n');
const span = (pages, text) => allSpans(pages).find(entry => entry.text.includes(text));
const word = (pages, text) => allWords(pages).find(entry => entry.text.includes(text));
const line = (pages, text) => allLines(pages).find(entry => entry.text.includes(text));
const spansOnLine = (pages, text) => {
  const entry = line(pages, text);
  assert.ok(entry, text);
  return allSpans(pages).filter(candidate => candidate.page === entry.page &&
    candidate.bbox[1] >= entry.bbox[1] - .6 && candidate.bbox[3] <= entry.bbox[3] + .6);
};
const insidePage = pages => {
  for (const [index, page] of pages.entries()) {
    for (const word of page.words) {
      assert.ok(word.x0 > 8, `page ${index + 1} left edge ${word.x0} of ${word.text}`);
      assert.ok(word.x1 < page.width - 8, `page ${index + 1} right edge ${word.x1} of ${word.text}`);
    }
  }
};
const centredContent = pages => {
  const entry = line(pages, 'Midpage centered content') ?? line(pages, '居中的');
  assert.ok(entry, 'midpage content');
  const page = pages[entry.page];
  const y = (entry.bbox[1] + entry.bbox[3]) / 2;
  assert.ok(Math.abs(y - page.height / 2) < 60,
    `midpage content centre ${y} vs page centre ${page.height / 2}`);
};

test('English definitions keep list geometry, fill and no page footnotes', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c8-en-'));
  try {
    const pages = compilePdf(root, 'definitions', fixture('list-definitions-en.tex'));
    const text = pageText(pages);
    assert.match(text, /Alpha, Beta, Gamma/);
    assert.match(text, /1 Pseudo note one\./);
    assert.match(text, /2 Pseudo note two\./);
    assert.match(text, /1 Star note one\./);
    assert.doesNotMatch(text, /^1\.\s*Pseudo note/m);

    const short = word(pages, 'Short');
    const plainBody = word(pages, 'Plainlist');
    assert.ok(short && plainBody);
    assert.ok(short.bbox[0] < plainBody.bbox[0]);
    assert.ok(Math.abs(plainBody.bbox[0] - short.bbox[2] - 5.455) < 2,
      'plainlist labelsep before the body');

    const italic = spansOnLine(pages, 'Itdesc first body')
      .find(entry => /Italic|Oblique/i.test(entry.font));
    assert.ok(italic, 'itdesc italic label');
    const first = line(pages, 'Itdesc first body');
    const second = line(pages, 'Itdesc second body');
    const gap = second.baseline - first.baseline;
    assert.ok(gap > 19 && gap < 22, 'itdesc itemsep ' + gap);

    const before = word(pages, 'Before');
    const indent = word(pages, 'Myindentpar');
    assert.ok(before && indent);
    assert.ok(indent.bbox[0] - before.bbox[0] > 30, 'myindentpar left margin');

    assert.match(text, /1\. First inline item, 2\. second inline item\./);

    const pseudoOne = line(pages, 'Pseudo note one');
    const pseudoTwo = line(pages, 'Pseudo note two');
    const pseudoGap = pseudoTwo.baseline - pseudoOne.baseline;
    assert.ok(pseudoGap > 13 && pseudoGap < 15, 'pseudofootnote itemsep ' + pseudoGap);

    centredContent(pages);
    insidePage(pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('Chinese and mixed definitions keep the same geometry and fill', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c8-cjk-'));
  try {
    const zh = compilePdf(root, 'zh', fixture('list-definitions-zh.tex'));
    const zhText = pageText(zh);
    assert.match(zhText, /甲, 乙, 丙/);
    assert.match(zhText, /1 伪脚注一。/);
    assert.match(zhText, /1\. 第一个行内项，2\. 第二个行内项。/);
    assert.match(zhText, /居中的中文内容。/);
    const zhPlain = line(zh, '短标签');
    assert.ok(zhPlain && /短标签.*列表正文一/.test(zhPlain.text));
    centredContent(zh);
    insidePage(zh);

    const mixed = compilePdf(root, 'mixed', fixture('list-definitions-mixed.tex'));
    const mixedText = pageText(mixed);
    assert.match(mixedText, /Mixed 甲, 中文乙, Latin Gamma/);
    assert.match(mixedText, /Mixed pseudo note one 一。/);
    assert.match(mixedText, /Mixed first 行内项/);
    const italic = spansOnLine(mixed, 'Itdesc mixed body one')
      .find(entry => /Italic|Oblique/i.test(entry.font));
    assert.ok(italic, 'mixed itdesc italic label');
    const mixedLabel = word(mixed, 'MixedShort');
    const mixedBody = word(mixed, 'Plainlist');
    assert.ok(mixedLabel && mixedBody && mixedLabel.bbox[0] < mixedBody.bbox[0]);
    centredContent(mixed);
    insidePage(mixed);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('article and ctexart keep every definition list text and math editable', () => {
  for (const name of ['list-definitions-en.tex', 'list-definitions-mixed.tex',
    'list-definitions-zh.tex']) {
    const text = fixture(name);
    const defs = loadEnvironmentDefinitions(text);
    const bodyStart = text.indexOf('\\begin{document}') + '\\begin{document}'.length;
    const bodyEnd = text.lastIndexOf('\\end{document}');
    const nodes = parseDocument(text.slice(bodyStart, bodyEnd), {fragment: true}).blocks
      .flatMap(block => importBlocks(block, {engine: 'xelatex', environmentDefinitions: defs}));
    assert.ok(!nodes.some(node => node.type === 'raw'), name);
    for (const environment of ['plainlist', 'itdesc', 'lineitems', 'myindentpar',
      'pseudofootnotes', 'pseudofootnotes*', 'textenum']) {
      const node = findNode(nodes, child => child.attrs?.latexEnvironment === environment);
      assert.ok(node, name + ' ' + environment);
      const original = serialize(node);
      const prose = findNode(node.content, child => child.type === 'text' &&
        child.text.trim().length > 2);
      if (prose) {
        const value = prose.text;
        prose.text = value + 'X';
        assert.ok(serialize(node).includes('X'), name + ' ' + environment);
        prose.text = value;
        assert.equal(serialize(node), original, name + ' ' + environment);
      }
      const math = findNode(node.content, child => child.type === 'math');
      if (math) {
        const latex = math.attrs.latex;
        math.attrs.latex = 'x-y';
        assert.ok(serialize(node).includes('$x-y$'), name + ' ' + environment);
        math.attrs.latex = latex;
        assert.equal(serialize(node), original, name + ' ' + environment);
      }
    }
  }
});
