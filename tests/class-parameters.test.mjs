// Block 1A step 1: lossless class declarations and the ID disposition matrix.
import test from 'node:test';
import assert from 'node:assert/strict';
import {classDeclaration, counterProfile} from '../apps/web/latex/counter-profile.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

// ID, class, verbatim option slice (null when the corpus line has no [...]),
// and the options the local XeLaTeX profile must leave opaque/Source.
const classRows = [
  ['D002', 'article', null, []],
  ['D005', 'article', 'a4paper', []],
  ['D006', 'article', '11pt', []],
  ['D009', 'article', '12pt', []],
  ['D016', 'article', 'a4paper,12pt', []],
  ['D017', 'book', null, []],
  ['D035', 'article', '11pt,a4paper', []],
  ['D039', 'article', 'a4paper,11pt', []],
  ['D041', 'book', '12pt,letterpaper, openany', []],
  ['D042', 'book', 'a4paper,oneside', []],
  ['D043', 'book', 'headsepline', ['headsepline']],
  ['D050', 'book', '12pt', []],
  ['D055', 'article', 'a4paper,oneside', []],
  ['D059', 'report', 'a4paper,12pt', []],
  ['D064', 'article', '10pt', []],
  ['D065', 'article', '11pt, a4paper', []],
  ['D066', 'book', 'a4paper', []],
  ['D067', 'book', 'twoside', []],
  ['D072', 'minimal', null, []],
  ['D073', 'report', 'a4paper', []],
  ['D086', 'article', '11pt,letterpaper', []],
  ['D087', 'article', '11pt,table,a4paper', ['table']],
  ['D088', 'article', '12pt, letterpaper', []],
  ['D089', 'article', '12pt,draft,a4paper,twoside', []],
  ['D090', 'article', '12pt,letterpaper', []],
  ['D091', 'article', 'a4paper, 10pt, twoside', []],
  ['D092', 'article', 'a4paper,10pt', []],
  ['D093', 'article', 'leqno,12pt', []],
  ['D094', 'article', 'twocolumn', []],
  ['D095', 'article', 'twoside', []],
  ['D096', 'article', 'twoside, 12pt', []],
  ['D097', 'article', 'twoside,11pt', []],
  ['D099', 'book', '12pt,letterpaper', []],
  ['D100', 'book', 'twocolumn', []],
  ['D113', 'report', null, []],
  ['D114', 'report', 'a4paper,BCOR=8.25mm', ['BCOR=8.25mm']],
  ['D115', 'report', 'twoside', []],
  ['D151', 'article', '\\fsc', ['\\fsc']],
  ['D152', 'article', '\\papertype', ['\\papertype']],
  ['D153', 'article', '10pt,a4paper', []],
  ['D154', 'article', '10pt,a4paper,ngerman', ['ngerman']],
  ['D155', 'article', '11pt,twoside', []],
  ['D156', 'article', '12pt,a4paper', []],
  ['D157', 'article', '12pt,a4paper,twocolumn,twoside,draft', []],
  ['D158', 'article', '12pt,a4paper,twoside', []],
  ['D159', 'article', '12pt,letterpaper, onecolumn', []],
  ['D160', 'article', '12pt,lettersize,twoside', ['lettersize']],
  ['D161', 'article', '9pt,letterpaper', ['9pt']],
  ['D162', 'article', 'a4paper, 11pt', []],
  ['D163', 'article', 'a4paper, 12pt', []],
  ['D164', 'article', 'a4paper,10pt,french', ['french']],
  ['D165', 'article', 'a4paper,landscape', []],
  ['D166', 'article', 'a4paper,twocolumn', []],
  ['D167', 'article', 'a5paper', []],
  ['D168', 'article', 'british,american,australian,canadian,newzealand,en-GG,en-JE,en-IM,en-MT,en-IE',
    ['british', 'american', 'australian', 'canadian', 'newzealand', 'en-GG', 'en-JE', 'en-IM', 'en-MT', 'en-IE']],
  ['D169', 'article', 'draft', []],
  ['D170', 'article', 'draft, pdftex, a4paper, 12pt, openbib,', ['pdftex', 'openbib']],
  ['D171', 'article', 'en-GB,en-US,en-AU', ['en-GB', 'en-US', 'en-AU']],
  ['D172', 'article', 'english', ['english']],
  ['D173', 'article', 'english,a4paper,10pt', ['english']],
  ['D174', 'article', 'fleqn', []],
  ['D175', 'article', 'letterpaper', []],
  ['D176', 'article', 'letterpaper, 10pt', []],
  ['D177', 'article', 'ngerman', ['ngerman']],
  ['D178', 'article', 'paper=a4', ['paper=a4']],
  ['D179', 'article', 'spanish', ['spanish']],
  ['D180', 'article', 'titlepage', []],
  ['D181', 'article', 'twocolumn, twoside', []],
  ['D188', 'book', '10pt,letterpaper', []],
  ['D189', 'book', '12pt, a4paper', []],
  ['D190', 'book', '12pt,a4paper', []],
  ['D191', 'book', '12pt,german,makeidx,oneside', ['german', 'makeidx']],
  ['D192', 'book', 'a4paper,10pt', []],
  ['D193', 'book', 'a4paper,12pt', []],
  ['D194', 'book', 'a4paper,12pt,oneside', []],
  ['D195', 'book', 'letter,12pt', ['letter']],
  ['D196', 'book', 'oneside', []],
  ['D210', 'extarticle', '12pt', []],
  ['D211', 'extbook', 'a4paper,8pt,twocolumn', []],
  ['D242', 'report', '10pt,a4paper', []],
  ['D243', 'report', '11pt', []],
  ['D244', 'report', '12pt, a4paper, oneside, fleqn', []],
  ['D245', 'report', 'english', ['english']],
];

const declarationLine = (className, optionsRaw) => optionsRaw === null
  ? `\\documentclass{${className}}`
  : `\\documentclass[${optionsRaw}]{${className}}`;

for (const [id, className, optionsRaw, unsupported] of classRows) {
  for (const eol of ['\r\n', '\n', '\r']) {
    test(`${id} ${className} class parameters stay lossless with ${JSON.stringify(eol)}`, () => {
      const line = declarationLine(className, optionsRaw);
      const source = ['% corpus sample ' + id, '% \\documentclass{book}', line,
        '\\begin{document}', 'Body.', '\\end{document}', ''].join(eol);
      const declaration = classDeclaration(source);
      assert.equal(declaration.present, true, 'present');
      assert.equal(declaration.rawClassName, className, 'class');
      assert.equal(declaration.classOptionsRaw, optionsRaw, 'raw');
      assert.deepEqual(declaration.options,
        optionsRaw === null ? [] : optionsRaw.split(',').map(option => option.trim()).filter(Boolean));
      assert.deepEqual(declaration.unsupportedClassOptions, unsupported);

      const counters = counterProfile(source);
      assert.equal(counters.classPresent, true, 'counter present');
      assert.equal(counters.classOptionsRaw, optionsRaw, 'counter raw');
      assert.deepEqual(counters.unsupportedClassOptions, unsupported);

      const document = parseDocument(source);
      assert.ok(document);
      assert.equal(document.start + document.blocks.join('') + document.end, source);
    });
  }
}

test('D151 and D152 keep their macro tokens byte for byte', () => {
  const fsc = '\\documentclass[\\fsc]{article}';
  const papertype = '\\documentclass[\\papertype]{article}';
  assert.equal(classDeclaration(fsc).classOptionsRaw, '\\fsc');
  assert.deepEqual(classDeclaration(fsc).unsupportedClassOptions, ['\\fsc']);
  assert.equal(classDeclaration(papertype).classOptionsRaw, '\\papertype');
  assert.deepEqual(classDeclaration(papertype).unsupportedClassOptions, ['\\papertype']);
  const source = `${fsc}\r\n${papertype}\r\n\\begin{document}\r\nBody.\r\n\\end{document}\r\n`;
  const document = parseDocument(source);
  assert.equal(document.start + document.blocks.join('') + document.end, source);
  assert.equal(classDeclaration(source).classOptionsRaw, '\\fsc');
});

test('D170 keeps pdftex, openbib and the trailing empty option verbatim', () => {
  const line = '\\documentclass[draft, pdftex, a4paper, 12pt, openbib,]{article}';
  const declaration = classDeclaration(line);
  assert.equal(declaration.classOptionsRaw, 'draft, pdftex, a4paper, 12pt, openbib,');
  assert.deepEqual(declaration.options, ['draft', 'pdftex', 'a4paper', '12pt', 'openbib']);
  assert.deepEqual(declaration.unsupportedClassOptions, ['pdftex', 'openbib']);
  assert.equal(declarationLine('article', declaration.classOptionsRaw), line);
});

test('editing the body never rewrites an opaque class declaration', () => {
  const source = '\\documentclass[draft, pdftex, a4paper, 12pt, openbib,]{article}\r\n'
    + '\\begin{document}\r\nFirst.\r\n\r\nSecond.\r\n\\end{document}';
  const document = {type: 'doc', content: parseDocument(source).blocks.flatMap(importBlocks)};
  const projection = sourceProjection(source, document);
  document.content[0].content[0].text = 'Edited.';
  const edits = richSourceChanges(projection, document);
  assert.ok(edits);
  const actual = edits.toReversed().reduce((text, edit) =>
    text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
  assert.equal(actual, source.replace('First.', 'Edited.'));
  assert.ok(actual.includes('\\documentclass[draft, pdftex, a4paper, 12pt, openbib,]{article}'));
});

test('a missing class declaration is reported, not invented', () => {
  const source = '\\begin{document}\r\nBody.\r\n\\end{document}\r\n';
  const declaration = classDeclaration(source);
  assert.equal(declaration.present, false);
  assert.equal(declaration.className, null);
  assert.equal(declaration.rawClassName, null);
  assert.equal(declaration.classOptionsRaw, null);
  assert.deepEqual(declaration.unsupportedClassOptions, []);
  const counters = counterProfile(source);
  assert.equal(counters.classPresent, false);
  assert.equal(counters.className, 'article');
  const profile = typesetProfile(source);
  assert.equal(profile.classPresent, false);
  assert.equal(profile.rawClassName, 'article');
  assert.equal(profile.classOptionsRaw, null);
  assert.deepEqual(profile.unsupportedClassOptions, []);
  const document = parseDocument(source);
  assert.equal(document.start + document.blocks.join('') + document.end, source);
});

test('typesetProfile carries the same raw slice and diagnostics', () => {
  for (const [id, className, optionsRaw, unsupported] of classRows) {
    if (!['D002', 'D064', 'D072', 'D151', 'D170', 'D210', 'D211', 'D245'].includes(id)) continue;
    const profile = typesetProfile(declarationLine(className, optionsRaw));
    assert.equal(profile.classPresent, true);
    assert.equal(profile.classOptionsRaw, optionsRaw);
    assert.deepEqual(profile.unsupportedClassOptions, unsupported);
  }
});

test('minimal declares no option, so every option stays opaque', () => {
  const declaration = classDeclaration('\\documentclass[10pt,a4paper]{minimal}');
  assert.equal(declaration.rawClassName, 'minimal');
  assert.deepEqual(declaration.unsupportedClassOptions, ['10pt', 'a4paper']);
  const counters = counterProfile('\\documentclass[10pt,a4paper]{minimal}');
  assert.equal(counters.className, 'minimal');
  assert.equal(counters.chapters, false);
});

const environment = body => `\\begin{document}\r\nBefore.\r\n\r\n${body}\r\n\r\nAfter.\r\n\\end{document}\r\n`;
const wrap = (className, body) => `\\documentclass{${className}}\r\n${environment(body)}`;

test('E019 keeps the document boundary and normal paragraphs flat', () => {
  const source = wrap('article', 'Plain $x+1$ paragraph.');
  const document = parseDocument(source);
  assert.equal(document.start + document.blocks.join('') + document.end, source);
  const nodes = document.blocks.flatMap(importBlocks);
  assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'paragraph', 'paragraph']);
  assert.equal(serialize(nodes[1]).trim(), 'Plain $x+1$ paragraph.');
});

test('E078 keeps abstract source and article/report/extarticle editing', () => {
  const abstract = '\\begin{abstract}\r\nSimple $x$ text.\r\n\\end{abstract}';
  for (const className of ['article', 'report', 'extarticle']) {
    const nodes = importBlocks(abstract);
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'blockquote');
    assert.equal(nodes[0].attrs.latexEnvironment, 'abstract');
    assert.equal(serialize(nodes[0]), abstract);
  }
  // The class gating (book/extbook/minimal stay Raw) lands in step 6; the
  // source bytes are already authoritative for every class.
  for (const className of ['book', 'extbook', 'minimal']) {
    const nodes = importBlocks(abstract);
    assert.equal(serialize(nodes[0]), abstract);
    const source = parseDocument(wrap(className, abstract));
    assert.equal(source.start + source.blocks.join('') + source.end, wrap(className, abstract));
  }
});

for (const [id, name] of [
  ['E258', 'titlepage'],
  ['E390', 'titlingpage'],
  ['E451', 'appendices'],
  ['E503', 'appendix'],
  ['E520', 'frontmatter'],
  ['E758', 'onecolabstract'],
]) {
  test(`${id} ${name} stays a single opaque Source node`, () => {
    const body = `\\begin{${name}}\r\nText $x$.\r\n\\end{${name}}`;
    const nodes = importBlocks(body);
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'raw');
    assert.equal(serialize(nodes[0]), body);
    const source = wrap('article', body);
    const document = parseDocument(source);
    assert.equal(document.start + document.blocks.join('') + document.end, source);
  });
}
