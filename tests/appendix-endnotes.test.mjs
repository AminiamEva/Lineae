// Step 10 model: appendix option surfaces are independent (environment body,
// TOC entry, start page, toc prefix, body title prefix) and the appendices
// environment is scoped instead of becoming a permanent \appendix. Endnotes
// keep source-driven note numbers while deferring note content to \theendnotes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDocument } from '../apps/web/latex/document.mjs';
import { importBlocks } from '../apps/web/latex/blocks.mjs';
import { serialize } from '../apps/web/src/editor/latex-codec.js';
import { loadEnvironmentDefinitions } from '../apps/web/latex/environment-definitions.mjs';
import { headingOutline } from '../apps/web/latex/heading-numbering.mjs';
import {
  appendixConfiguration, endnotesConfiguration, appendixEnvironmentsInSource,
} from '../apps/web/latex/appendix-package.mjs';
import { buildTocModel, buildEndnotesModel } from '../apps/web/latex/toc-model.mjs';

function wrapNode(node, parent = null) {
  const wrapped = {
    type: { name: node.type },
    attrs: node.attrs ?? {},
    content: [],
    parent,
    textContent: '',
  };
  wrapped.content = (node.content ?? []).map(child => wrapNode(child, wrapped));
  wrapped.textContent = node.textContent ?? node.text ?? (node.content ?? [])
    .map(child => child.type === 'text' ? child.text ?? '' : wrapNodeText(child))
    .join('');
  return wrapped;
}
function wrapNodeText(node) {
  return (node.content ?? []).map(child => child.type === 'text' ? child.text ?? '' : wrapNodeText(child)).join('');
}
function makeDoc(nodes, preamble) {
  const roots = nodes.map(node => wrapNode(node));
  return {
    attrs: { layoutPreamble: preamble },
    descendants(visit) {
      let position = 0;
      const walk = (node, parent) => {
        const current = ++position;
        visit(node, current, parent);
        for (const child of node.content ?? []) walk(child, node);
      };
      for (const root of roots) walk(root, undefined);
    },
  };
}
function imported(source) {
  const parsed = parseDocument(source);
  assert.ok(parsed, 'fixture parses');
  const environmentDefinitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block => importBlocks(block, {
    engine: 'xelatex', environmentDefinitions,
  }));
  return { parsed, nodes, environmentDefinitions, doc: makeDoc(nodes, parsed.start) };
}
function findAll(nodes, predicate, found = []) {
  for (const node of nodes) {
    if (predicate(node)) found.push(node);
    if (node.content) findAll(node.content, predicate, found);
  }
  return found;
}

const ARTICLE = String.raw`\documentclass{article}
\usepackage[$OPTIONS$]{appendix}
\renewcommand{\appendixtocname}{Appendices Name}
\renewcommand{\appendixpagename}{Appendices Page}
\renewcommand{\appendixname}{Appendix Name}
\begin{document}
\tableofcontents
\section{Main 正文}
Body.
\begin{appendices}

\section{第一 Appendix}

Text.

\subsection{细节 Detail}

More.

\section{Second App}

Text.

\end{appendices}
\section{After 正文}
Text.
\end{document}
`;
const articleSource = options => ARTICLE.replace('$OPTIONS$', options);

test('appendix configuration reads every option and user-facing name', () => {
  const config = appendixConfiguration(articleSource('toc,page,titletoc,title'));
  assert.equal(config.present, true);
  assert.equal(config.supported, true);
  assert.deepEqual(config.options, { toc: true, page: true, title: true, titletoc: true, header: false });
  assert.equal(config.appendixtocname, 'Appendices Name');
  assert.equal(config.appendixpagename, 'Appendices Page');
  assert.equal(config.appendixname, 'Appendix Name');
  const endnotes = endnotesConfiguration(String.raw`\documentclass{article}
\usepackage{endnotes}
\renewcommand{\notesname}{注释 Notes}`);
  assert.equal(endnotes.present, true);
  assert.equal(endnotes.notesname, '注释 Notes');
});

test('appendices environment imports as a source-backed scope, never \appendix', () => {
  const { nodes } = imported(articleSource('toc,page,titletoc,title'));
  const wrapper = findAll(nodes, node => node.type === 'blockquote' && node.attrs.latexEnvironment === 'appendices');
  assert.equal(wrapper.length, 1);
  assert.equal(wrapper[0].attrs.environmentSource.name, 'appendices');
  const source = nodes.map(serialize).join('');
  assert.match(source, /\\begin\{appendices\}/);
  assert.match(source, /\\end\{appendices\}/);
  assert.doesNotMatch(source, /\\appendix\b/);
  const reimported = imported(`\\documentclass{article}\n\\usepackage[toc,page,titletoc,title]{appendix}\n\\begin{document}\n${source}\\end{document}\n`);
  assert.equal(reimported.nodes.map(serialize).join(''), source);
});

test('editing an appendix heading changes only that title and keeps the environment', () => {
  const { nodes } = imported(articleSource('toc,page,titletoc,title'));
  const headings = findAll(nodes, node => node.type === 'heading');
  const target = headings.find(node => node.content?.[0]?.text === 'Second App');
  assert.ok(target, 'second appendix heading imported');
  target.content[0].text = 'Second App Edited';
  const source = nodes.map(serialize).join('');
  assert.match(source, /\\begin\{appendices\}/);
  assert.match(source, /\\end\{appendices\}/);
  assert.match(source, /\\section\{Second App Edited\}/);
  assert.match(source, /\\section\{第一 Appendix\}/);
});

test('appendices scope resets and restores article section numbering', () => {
  const { doc } = imported(articleSource('toc'));
  const items = headingOutline(doc);
  assert.deepEqual(items.map(item => item.text), ['Main 正文', '第一 Appendix', '细节 Detail', 'Second App', 'After 正文']);
  assert.deepEqual(items.map(item => item.number), ['1', 'A', 'A.1', 'B', '2']);
  assert.deepEqual(items.map(item => item.appendixEnvironment), [false, true, true, true, false]);
  assert.deepEqual(items.map(item => Boolean(item.bodyPrefix)), [false, false, false, false, false]);
});

test('title option adds the appendix name only to article appendix body sections', () => {
  const article = headingOutline(imported(articleSource('toc,title')).doc);
  assert.equal(article[1].bodyPrefix, 'Appendix Name');
  assert.equal(article[3].bodyPrefix, 'Appendix Name');
  assert.equal(article[2].bodyPrefix, null);
  assert.equal(article[4].bodyPrefix, null);
  const withoutTitle = headingOutline(imported(articleSource('toc')).doc);
  assert.ok(withoutTitle.every(item => item.bodyPrefix == null));

  const book = String.raw`\documentclass{book}
\usepackage[title]{appendix}
\renewcommand{\appendixname}{Supplement}
\begin{document}
\chapter{Main}
\begin{appendices}
\chapter{Proof}
\section{Detail}
\end{appendices}
\chapter{After}
\end{document}
`;
  const bookItems = headingOutline(imported(book).doc);
  assert.deepEqual(bookItems.map(item => item.number), ['1', 'A', 'A.1', '2']);
  assert.ok(bookItems.every(item => item.bodyPrefix == null), 'chapter classes print \@chapapp in the heading');
  assert.equal(bookItems[1].chapterLabel, 'Supplement A');
});

test('toc and page options change independent surfaces; titletoc prefixes TOC entries only', () => {
  const noOptions = buildTocModel(imported(articleSource('')).doc);
  assert.equal(noOptions.entries.filter(entry => entry.appendicesStart).length, 0);
  assert.equal(noOptions.appendixStarts.length, 1);
  assert.equal(noOptions.appendixStarts[0].page, null);
  assert.equal(noOptions.appendixStarts[0].toc, null);
  assert.deepEqual(noOptions.entries.map(entry => entry.tocText), ['Main 正文', '第一 Appendix', '细节 Detail', 'Second App', 'After 正文']);

  const toc = buildTocModel(imported(articleSource('toc')).doc);
  assert.equal(toc.entries.filter(entry => entry.appendicesStart).length, 1);
  assert.equal(toc.entries[1].tocText, 'Appendices Name');
  assert.equal(toc.entries[1].command, 'section');
  assert.equal(toc.appendixStarts[0].page, null);
  assert.ok(toc.entries.every(entry => !entry.tocPrefix));

  const page = buildTocModel(imported(articleSource('page')).doc);
  assert.equal(page.entries.filter(entry => entry.appendicesStart).length, 0);
  assert.equal(page.appendixStarts[0].page, 'Appendices Page');
  assert.equal(page.appendixStarts[0].toc, null);

  const both = buildTocModel(imported(articleSource('toc,page')).doc);
  assert.equal(both.entries.filter(entry => entry.appendicesStart).length, 1);
  assert.equal(both.appendixStarts[0].page, 'Appendices Page');
  assert.equal(both.appendixStarts[0].toc, 'Appendices Name');

  const titled = buildTocModel(imported(articleSource('toc,titletoc')).doc);
  assert.equal(titled.entries.find(entry => entry.tocText === '第一 Appendix').tocPrefix, 'Appendix Name');
  assert.equal(titled.entries.find(entry => entry.tocText === 'Second App').tocPrefix, 'Appendix Name');
  assert.equal(titled.entries.find(entry => entry.tocText === '细节 Detail').tocPrefix, null);
  assert.equal(titled.entries.find(entry => entry.tocText === 'Main 正文').tocPrefix, null);
  assert.equal(titled.entries.find(entry => entry.appendicesStart).tocPrefix, null);
});

test('chapter appendices environments use the TOC number, not the body chapter label', () => {
  const book = String.raw`\documentclass{book}
\usepackage[toc,titletoc]{appendix}
\renewcommand{\appendixname}{Supplement}
\begin{document}
\tableofcontents
\chapter{Main}
\begin{appendices}
\chapter{Proof}
\section{Detail}
\chapter{Data}
\end{appendices}
\chapter{After}
\end{document}
`;
  const model = buildTocModel(imported(book).doc);
  assert.deepEqual(model.entries.map(entry => entry.tocText), ['Main', 'Appendices', 'Proof', 'Detail', 'Data', 'After']);
  assert.deepEqual(model.entries.map(entry => entry.displayLabel), ['1', '', 'A', 'A.1', 'B', '2']);
  assert.deepEqual(model.entries.map(entry => entry.tocPrefix), [null, null, 'Supplement', null, 'Supplement', null]);
});

test('raw appendices fallback models real entries without fabricating option entries', () => {
  const source = String.raw`\begin{appendices}
\section{遗留 Appendix}
\subsection{Legacy Detail}
\end{appendices}`;
  const nodes = [
    { type: 'heading', attrs: { command: 'section', level: 1 }, text: 'Main' },
    { type: 'raw', attrs: { source } },
  ];
  const preamble = String.raw`\documentclass{article}
\usepackage[toc,titletoc]{appendix}
\renewcommand{\appendixname}{Appendix Name}`;
  const model = buildTocModel(makeDoc(nodes, preamble));
  assert.deepEqual(model.entries.map(entry => entry.tocText), ['Main', 'Appendices', '遗留 Appendix', 'Legacy Detail']);
  assert.equal(model.entries[1].appendicesStart, true);
  assert.equal(model.entries[2].tocPrefix, 'Appendix Name');

  const opaque = String.raw`\documentclass{article}
\iftrue
\usepackage[toc,page]{appendix}
\fi`;
  const opaqueModel = buildTocModel(makeDoc([{ type: 'raw', attrs: { source } }], opaque));
  assert.equal(opaqueModel.appendix.supported, false);
  assert.equal(opaqueModel.entries.filter(entry => entry.appendicesStart).length, 0);
  assert.equal(opaqueModel.appendixStarts[0].page, null);
  assert.deepEqual(appendixEnvironmentsInSource(source)[0].headings.map(item => item.title), ['遗留 Appendix', 'Legacy Detail']);
});

test('endnotes keep data-driven numbers and defer content to the notes section', () => {
  const source = String.raw`\documentclass{article}
\usepackage{endnotes}
\renewcommand{\notesname}{注释 Notes}
\begin{document}
\tableofcontents
\section{Main}
Text.\endnote{First note}
More.\endnote[7]{Manual note}
\endnotemark
\endnotetext{Deferred text}
\addtoendnotes{\protect\addcontentsline{toc}{section}{\notesname}}
\clearpage
\theendnotes
\end{document}
`;
  const { doc } = imported(source);
  const model = buildEndnotesModel(doc);
  assert.equal(model.present, true);
  assert.equal(model.notesname, '注释 Notes');
  assert.ok(model.section, 'notes section found');
  assert.equal(model.section.title, '注释 Notes');
  assert.deepEqual(model.notes.map(note => [note.kind, note.number]), [
    ['endnote', 1], ['endnote', 7], ['endnotetext', 2],
  ]);
  assert.equal(model.notes[0].text, 'First note');
  assert.equal(model.notes[1].text, 'Manual note');
  const toc = buildTocModel(doc);
  const notesEntry = toc.entries.find(entry => entry.endnotesEntry);
  assert.ok(notesEntry, 'addtoendnotes TOC entry is modelled');
  assert.equal(notesEntry.tocText, '注释 Notes');
  const section = headingOutline(doc).find(item => item.endnotesSection);
  assert.ok(section, '\\theendnotes adds an unnumbered notes heading');
  assert.equal(section.text, '注释 Notes');
  assert.equal(section.toc, false);
});

test('unsupported/undeclared appendices environments stay Raw', () => {
  const source = String.raw`\begin{appendices}
\section{Not Appendix}
\end{appendices}`;
  const model = buildTocModel(makeDoc([{ type: 'raw', attrs: { source } }], '\\documentclass{article}'));
  assert.equal(model.entries.length, 0);
  assert.equal(model.appendixStarts.length, 0);
});
