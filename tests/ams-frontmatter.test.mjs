// 2A-3a: amsclass ordered front matter, abstract layout, \maketitle order.
import test from 'node:test';
import assert from 'node:assert/strict';
import {amsClassName, amsFrontmatter, amsPageMarks, documentMetadata, writeDocumentMetadata} from '../apps/web/latex/document-metadata.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';

const article = [
  '\\documentclass{amsart}',
  '\\title[Short]{Long $x$ Title}',
  '\\author[SA]{Alice}',
  '\\address{Dept A}',
  '\\email{a@b}',
  '\\author{Bob \\and Carol}',
  '\\address{Dept B}',
  '\\date{2026}',
  '\\subjclass[2020]{00A00}',
  '\\keywords{math}',
  '\\begin{document}',
  'Body.',
  '\\end{document}',
  '',
].join('\r\n');

test('amsclass front matter keeps order, spans and author ownership', () => {
  const front = amsFrontmatter(article);
  assert.equal(front.className, 'amsart');
  assert.deepEqual(front.records.map(record => record.command),
    ['title', 'author', 'address', 'email', 'author', 'address', 'date', 'subjclass', 'keywords']);
  assert.equal(front.title.value, 'Long $x$ Title');
  assert.equal(front.title.optional, 'Short');
  assert.equal(front.shortTitle, 'Short');
  assert.deepEqual(front.authors.map(author => author.value), ['Alice', 'Bob \\and Carol']);
  assert.deepEqual(front.authors.map(author => author.fields.map(field => field.command)),
    [['address', 'email'], ['address']]);
  assert.deepEqual(front.authors.map(author => author.fields.map(field => field.value)),
    [['Dept A', 'a@b'], ['Dept B']]);
  for (const record of front.records) {
    assert.equal(article.slice(record.start, record.end),
      '\\' + record.command + (record.optional === null ? '' : '[' + record.optional + ']')
        + '{' + record.value + '}', record.command);
    assert.equal(article.slice(record.from, record.to), record.value);
  }
  // \and splits the second author; only Alice has a short argument, and
  // \author appends to \shortauthors only when one is given.
  assert.equal(front.shortAuthors, 'SA');
  assert.deepEqual(front.marks, {left: 'SA', right: 'SHORT'});
});

test('editing the full AMS title and author preserves their short forms', () => {
  const source='\\documentclass{amsart}\n\\title[Short {]} title]{Original title}\n\\author[A. B.]{Ada Byron}\n'+
    '\\begin{document}\n\\maketitle\nBody.\n\\end{document}\n';
  assert.equal(documentMetadata(source,'title').value,'Original title');
  assert.equal(documentMetadata(source,'author').value,'Ada Byron');
  const title=writeDocumentMetadata(source,'title','Revised title').draft;
  assert.equal(title,source.replace('{Original title}','{Revised title}'));
  assert.equal(writeDocumentMetadata(title,'author','Ada Lovelace').draft,title.replace('{Ada Byron}','{Ada Lovelace}'));
});

test('marks follow \maketitle: both sides uppercase, no short name falls back to the title', () => {
  const front = amsFrontmatter([
    '\\documentclass{amsart}',
    '\\title{Continuity and $f(x)$}',
    '\\author{Ada}',
    '\\begin{document}',
    '\\maketitle',
    '\\end{document}',
  ].join('\n'));
  assert.deepEqual(front.marks, {left: 'CONTINUITY AND $f(x)$', right: 'CONTINUITY AND $f(x)$'});
  // No author: amsclass copies the short title into \shortauthors.
  const solo = amsFrontmatter('\\documentclass{amsart}\n\\title{Only $y$}\n\\begin{document}\n\\end{document}');
  assert.deepEqual(solo.marks, {left: 'ONLY $y$', right: 'ONLY $y$'});
  // CJK is untouched; \\ becomes a space in the head.
  const chinese = amsFrontmatter('\\documentclass{amsart}\n\\title{连续函数的性质}\n\\author{孙伟祺}\n\\begin{document}\n\\end{document}');
  assert.deepEqual(chinese.marks, {left: '连续函数的性质', right: '连续函数的性质'});
  const broken = amsFrontmatter('\\documentclass{amsart}\n\\title{First\\\\Second}\n\\author[A \\\\ B]{X}\n\\begin{document}\n\\end{document}');
  assert.deepEqual(broken.marks, {left: 'A B', right: 'FIRST SECOND'});
  // amsbook takes its marks from chapter/section, not \maketitle.
  assert.equal(amsFrontmatter('\\documentclass{amsbook}\n\\title{T}\n\\begin{document}\n\\end{document}').marks, null);
});

test('amsbook page marks follow the chapter and the last section', () => {
  const fixed = {left: 'SA', right: 'SHORT'};
  assert.deepEqual(amsPageMarks('amsart', 3, [], fixed), fixed);
  const headings = [
    {text: 'Introduction', level: 'H1', number: '1', page: 0},
    {text: 'Motivation', level: 'H2', number: '1.1', page: 2},
    {text: 'Method', level: 'H1', number: '2', page: 4},
  ];
  assert.deepEqual(amsPageMarks('amsbook', 0, headings, null), {left: '1. INTRODUCTION', right: '1. INTRODUCTION'});
  assert.deepEqual(amsPageMarks('amsbook', 2, headings, null), {left: '1. INTRODUCTION', right: '1.1. MOTIVATION'});
  assert.deepEqual(amsPageMarks('amsbook', 5, headings, null), {left: '2. METHOD', right: '2. METHOD'});
  assert.deepEqual(amsPageMarks('amsbook', 1, [], null), {left: '', right: ''});
  assert.equal(amsPageMarks('article', 0, [], null), null);
});

test('front matter reading is AMS-only and keeps unknown classes untouched', () => {
  assert.equal(amsFrontmatter('\\documentclass{article}\n\\title{T}'), null);
  assert.equal(amsClassName('\\documentclass[a4paper]{amsbook}'), 'amsbook');
  assert.equal(amsClassName('\\documentclass{article}'), 'article');
});

test('editing the title inserts \maketitle after the AMS abstract', () => {
  const source = ['\\documentclass{amsart}', '\\title{}',
    '\\begin{document}', '\\begin{abstract}', 'Abs.', '\\end{abstract}', '', 'Body.',
    '\\end{document}', ''].join('\n');
  const edited = writeDocumentMetadata(source, 'title', 'T');
  assert.equal(edited.addMaketitle, true);
  assert.equal(edited.maketitleAfterAbstract, true);
  assert.ok(edited.draft.indexOf('\\end{abstract}') < edited.draft.indexOf('\\maketitle'));
  assert.equal(edited.draft.match(/\\maketitle/g).length, 1);
  assert.equal(edited.draft.indexOf('\\maketitle'), edited.draft.indexOf('\\end{abstract}') + '\\end{abstract}'.length);
  const applied = source.slice(0, edited.change.from) + edited.change.insert + source.slice(edited.change.to);
  assert.equal(applied, edited.draft);
});

test('AMS without an abstract and standard article keep the start insertion', () => {
  const ams = writeDocumentMetadata('\\documentclass{amsart}\n\\title{}\n\\begin{document}\nBody.\n\\end{document}\n', 'title', 'T');
  assert.equal(ams.addMaketitle, true);
  assert.equal(ams.maketitleAfterAbstract, undefined);
  assert.equal(ams.draft.indexOf('\\maketitle'), ams.draft.indexOf('\\begin{document}') + '\\begin{document}'.length + 1);
  const standard = writeDocumentMetadata('\\documentclass{article}\n\\title{}\n\\begin{document}\n\\begin{abstract}\nA.\n\\end{abstract}\n\\end{document}\n', 'title', 'T');
  assert.equal(standard.maketitleAfterAbstract, undefined);
  assert.ok(standard.draft.indexOf('\\maketitle') < standard.draft.indexOf('\\begin{abstract}'));
});

test('amsclass abstract layout is the \Small 3pc list', () => {
  const ten = typesetProfile('\\documentclass{amsart}');
  assert.deepEqual(ten.abstractLayout, {
    kind: 'ams', size: 8, baseline: 10, parindent: 12, margin: 36,
    titleSize: 8, titleBaseline: 10, titleAlign: 'left', before: 20, titleGap: 0, after: 0,
  });
  assert.ok(Math.abs(Number.parseFloat(ten.titleDateFontSize) - 10 * 72 / 72.27) < 1e-3);
  const twelve = typesetProfile('\\documentclass[12pt]{amsbook}');
  assert.deepEqual(twelve.abstractLayout, {
    kind: 'ams', size: 10, baseline: 12, parindent: 18, margin: 36,
    titleSize: 10, titleBaseline: 12, titleAlign: 'left', before: 20, titleGap: 0, after: 0,
  });
  // The standard article abstract branch is unchanged.
  assert.equal(typesetProfile('\\documentclass{article}').abstractLayout.kind, 'quotation');
});

test('the abstract environment imports for AMS classes and stays Raw for book', () => {
  const body = '\\begin{abstract}\nText.\n\\end{abstract}';
  const ams = importBlocks(body, {documentClass: 'amsart'});
  assert.equal(ams.length, 1);
  assert.equal(ams[0].type, 'blockquote');
  assert.equal(ams[0].attrs.latexEnvironment, 'abstract');
  const book = importBlocks(body, {documentClass: 'book'});
  assert.equal(book[0].type, 'raw');
});
