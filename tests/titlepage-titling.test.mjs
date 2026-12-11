import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {titlePageProviders,exportDocument} from '../apps/web/latex/packages.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {displayPageNumber} from '../apps/web/latex/document-numbering.mjs';
import {
  documentMetadata,nativeTitleSource,writeDocumentMetadata,
} from '../apps/web/latex/document-metadata.mjs';

function imported(source, documentClass, preamble = '') {
  const full = /\\begin\{document\}/.test(source) ? source
    : `${preamble}\\begin{document}\r\n${source}\r\n\\end{document}\r\n`;
  const parsed = parseDocument(full);
  assert.ok(parsed, 'source parses');
  const environmentDefinitions = loadEnvironmentDefinitions(preamble);
  return parsed.blocks.flatMap(block => importBlocks(block, {
    documentClass, environmentDefinitions, engine: 'xelatex',
  }));
}

test('titlePageProviders recognises titlepages and titling without inventing a title layout', () => {
  assert.deepEqual(titlePageProviders('\\usepackage{titlepages}'), {titlepages: true, titling: false});
  assert.deepEqual(titlePageProviders('\\usepackage[anonymous]{titling}'), {titlepages: false, titling: true});
  assert.deepEqual(titlePageProviders('\\usepackage{titlepages,titling}'), {titlepages: true, titling: true});
  assert.deepEqual(titlePageProviders('\\usepackage{article}'), {titlepages: false, titling: false});
  // A commented declaration is not a provider.
  assert.deepEqual(titlePageProviders('% \\usepackage{titlepages}'), {titlepages: false, titling: false});
});

test('titlepages examples stay Raw and metadata edits never add a generic maketitle', () => {
  const source = String.raw`\documentclass{article}
\usepackage{titlepages}
\title{Example}
\begin{document}
\titleJT

{\titleTH}
Body.
\end{document}
`;
  const parsed = parseDocument(source);
  const nodes = parsed.blocks.flatMap(block => importBlocks(block, {documentClass: 'article'}));
  assert.equal(nodes[0].type, 'raw');
  assert.match(serialize(nodes[0]), /\\titleJT/);
  assert.ok(nodes.some(node => node.type === 'raw' && /\\titleTH/.test(node.attrs.source)));

  const edited = writeDocumentMetadata(source, 'title', 'New Example');
  assert.ok(edited);
  assert.equal((edited.draft.match(/\\maketitle\b/g) ?? []).length, 0);
  assert.match(edited.draft, /\\titleJT/);
  assert.match(edited.draft, /\{\\titleTH\}/);
  assert.equal(edited.addMaketitle, false);

  const exported = exportDocument(parsed, parsed.blocks.join(''), {});
  assert.equal((exported.match(/\\maketitle\b/g) ?? []).length, 0);
  assert.match(exported, /\\titleJT/);
});

test('titlingpage is provider-aware, keeps its own name and round-trips byte for byte', () => {
  const body = '\\begin{titlingpage}\r\nText $x$.\r\n\\end{titlingpage}';
  const source = `\\documentclass{article}\r\n\\usepackage{titling}\r\n\\begin{document}\r\n${body}\r\n\\end{document}\r\n`;
  const nodes = imported(source, 'article', '\\documentclass{article}\r\n\\usepackage{titling}\r\n');
  assert.equal(nodes[0].type, 'blockquote');
  assert.equal(nodes[0].attrs.latexEnvironment, 'titlingpage');
  assert.equal(serialize(nodes[0]), body + '\r\n');

  // Without titling the environment has no known provider and stays Raw.
  const raw = imported(source, 'article', '\\documentclass{article}\r\n');
  assert.equal(raw[0].type, 'raw');

  // memoir defines titlingpage in the class itself.
  const memoir = imported('\\begin{titlingpage}\r\nText.\r\n\\end{titlingpage}', 'memoir', '\\documentclass{memoir}\r\n');
  assert.equal(memoir[0].attrs.latexEnvironment, 'titlingpage');

  // A project definition is also an acceptable provider.
  const defined = imported('\\begin{titlingpage}\r\nText.\r\n\\end{titlingpage}', 'article',
    '\\documentclass{article}\r\n\\newenvironment{titlingpage}{}{}\r\n');
  assert.equal(defined[0].attrs.latexEnvironment, 'titlingpage');

  // Standard titlepage and titlingpage never substitute for each other.
  const standard = imported('\\begin{titlepage}\r\nText.\r\n\\end{titlepage}', 'article',
    '\\documentclass{article}\r\n\\usepackage{titling}\r\n');
  assert.equal(standard[0].attrs.latexEnvironment, 'titlepage');
  assert.match(serialize(standard[0]), /\\begin\{titlepage\}/);
  assert.doesNotMatch(serialize(standard[0]), /titlingpage/);
});

test('class titlepage option is distinct from article\'s same-page maketitle', () => {
  assert.equal(typesetProfile('\\documentclass{article}').titlepageEnabled, false);
  assert.equal(typesetProfile('\\documentclass[titlepage]{article}').titlepageEnabled, true);
  assert.equal(typesetProfile('\\documentclass[titlepage,notitlepage]{article}').titlepageEnabled, false);
  assert.equal(typesetProfile('\\documentclass[notitlepage]{article}').titlepageEnabled, false);
  assert.equal(typesetProfile('\\documentclass{report}').titlepageEnabled, true);
  assert.equal(typesetProfile('\\documentclass[notitlepage]{report}').titlepageEnabled, false);
  assert.equal(typesetProfile('\\documentclass{book}').titlepageEnabled, true);
  assert.equal(typesetProfile('\\documentclass{extarticle}').titlepageEnabled, false);
  assert.equal(typesetProfile('\\documentclass{extbook}').titlepageEnabled, true);
});

test('editing titling metadata preserves hooks, \\thetitle/\\theauthor/\\thedate and body bytes', () => {
  const source = String.raw`\documentclass{article}
\usepackage{titling}
\pretitle{\begin{center}\LARGE}
\posttitle{\par\end{center}}
\maketitlehooka{\textsc{Preface}}
\title{English Title}
\author{Ada Lovelace}
\date{}
\begin{document}
\maketitle
\thetitle{} / \theauthor{} / \thedate{}
\end{document}
`;
  assert.equal(documentMetadata(parseDocument(source).start, 'title').value, 'English Title');
  const model = nativeTitleSource(source);
  assert.ok(model);
  assert.equal(model.fields.title.value, 'English Title');
  assert.equal(model.fields.author.value, 'Ada Lovelace');
  assert.equal(model.fields.date.value, '');

  const edited = writeDocumentMetadata(source, 'title', 'New Title');
  assert.equal(edited.draft, source.replace('{English Title}', '{New Title}'));
  assert.equal(edited.addMaketitle, false);
  for (const token of [
    String.raw`\pretitle{\begin{center}\LARGE}`,
    String.raw`\posttitle{\par\end{center}}`,
    String.raw`\maketitlehooka{\textsc{Preface}}`,
    String.raw`\thetitle{}`,
    String.raw`\theauthor{}`,
    String.raw`\thedate{}`,
  ]) assert.ok(edited.draft.includes(token), token);

  const author = writeDocumentMetadata(edited.draft, 'author', 'Grace Hopper');
  assert.equal(author.draft, edited.draft.replace('{Ada Lovelace}', '{Grace Hopper}'));
  assert.ok(author.draft.includes(String.raw`\maketitlehooka{\textsc{Preface}}`));
  assert.ok(author.draft.includes(String.raw`\thetitle{} / \theauthor{} / \thedate{}`));
});

test('titlepage page reset is explicit in the page-number model', () => {
  assert.deepEqual(displayPageNumber(0, {pageOffset: 1}), {text: '1', value: 1, odd: true});
  assert.deepEqual(displayPageNumber(1, {pageOffset: 1}), {text: '1', value: 1, odd: true});
  assert.deepEqual(displayPageNumber(2, {pageOffset: 1}), {text: '2', value: 2, odd: false});
  assert.deepEqual(displayPageNumber(1, {}), {text: '2', value: 2, odd: false});
});

test('pageReset restarts numbering after a mid-document titlepage',()=>{
  assert.equal(displayPageNumber(2,{pageReset:3}).value,3);
  assert.equal(displayPageNumber(3,{pageReset:3}).value,1);
  assert.equal(displayPageNumber(4,{pageReset:3}).value,2);
});
