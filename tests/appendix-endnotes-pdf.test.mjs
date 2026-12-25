// Step 10 real XeLaTeX evidence. Every appendix option surface is compiled and
// compared with the front-end model; endnotes defer their content to \theendnotes
// while the body marks and .ent numbering stay source-driven. Auxiliary files
// must stabilise before the comparison.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseDocument } from '../apps/web/latex/document.mjs';
import { importBlocks } from '../apps/web/latex/blocks.mjs';
import { loadEnvironmentDefinitions } from '../apps/web/latex/environment-definitions.mjs';
import { buildTocModel, buildEndnotesModel } from '../apps/web/latex/toc-model.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const texBin = (() => {
  try {
    return execFileSync('kpsewhich', ['--var-value', 'SELFAUTOLOC'], { encoding: 'utf8' }).trim() || null;
  } catch { return null; }
})();
const tool = name => {
  if (name === 'pdftotext' || name === 'pdffonts' || name === 'pdfinfo') return popplerBinary(name);
  const candidate = texBin ? join(texBin, process.platform === 'win32' ? name + '.exe' : name) : null;
  return candidate && existsSync(candidate) ? candidate : name;
};
const has = (command, args) => {
  try { execFileSync(command, args, { stdio: 'ignore' }); return true; }
  catch (error) { return error.code !== 'ENOENT' && error.code !== 'EACCES'; }
};
const available = has('xelatex', ['--version']) && has(tool('pdftotext'), ['-v']);

function sha(path) {
  return existsSync(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : null;
}
function balanced(text, start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}' && --depth === 0) return { value: text.slice(start + 1, index), end: index + 1 };
  }
  return null;
}
function stripTex(value) {
  return String(value ?? '')
    .replace(/\\numberline\s*\{[^{}]*\}/g, '')
    .replace(/\\hbox\s+to\s*\\@tempdima\s*\{[^{}]*\\hfil\s*\}/g, '')
    .replace(/\\hspace\s*\{[^{}]*\}/g, '')
    .replace(/\\[a-zA-Z@]+\*?(\[[^\]]*\])?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function splitTitle(title) {
  const text = title.trim();
  const match = /\\numberline\b/.exec(text);
  if (!match) return { prefix: '', number: '', title: stripTex(text) };
  let cursor = match.index + match[0].length;
  while (/\s/.test(text[cursor] ?? '')) cursor++;
  const group = balanced(text, cursor);
  if (!group) return { prefix: '', number: '', title: stripTex(text) };
  return {
    prefix: stripTex(text.slice(0, match.index)),
    number: stripTex(group.value),
    title: stripTex(text.slice(group.end)),
  };
}
function parseContents(text) {
  const entries = [];
  let index = 0;
  while ((index = text.indexOf('\\contentsline', index)) >= 0) {
    let cursor = index + '\\contentsline'.length;
    const skip = () => { while (cursor < text.length && /\s/.test(text[cursor])) cursor++; };
    skip();
    const level = balanced(text, cursor);
    if (!level) { index = cursor; continue; }
    cursor = level.end; skip();
    const title = balanced(text, cursor);
    if (!title) { index = cursor; continue; }
    cursor = title.end; skip();
    const page = balanced(text, cursor);
    if (!page) { index = cursor; continue; }
    cursor = page.end;
    const split = splitTitle(title.value);
    entries.push({ level: level.value.trim(), ...split, page: page.value.trim() });
    index = cursor;
  }
  return entries;
}
function wrapNode(node, parent = null) {
  const wrapped = { type: { name: node.type }, attrs: node.attrs ?? {}, content: [], parent, textContent: '' };
  wrapped.content = (node.content ?? []).map(child => wrapNode(child, wrapped));
  wrapped.textContent = node.textContent ?? (node.content ?? [])
    .map(child => child.type === 'text' ? child.text ?? '' : wrapNodeText(child)).join('');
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
  const nodes = parsed.blocks.flatMap(block => importBlocks(block, { engine: 'xelatex', environmentDefinitions }));
  return makeDoc(nodes, parsed.start);
}
function compile(source, dir) {
  writeFileSync(join(dir, 'main.tex'), source, 'utf8');
  const hashes = [];
  for (let pass = 1; pass <= 3; pass++) {
    execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'main.tex'], {
      cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    });
    hashes.push(Object.fromEntries(['aux', 'toc', 'ent'].map(ext => [ext, sha(join(dir, `main.${ext}`))])));
  }
  assert.deepEqual(hashes[2], hashes[1], 'aux/toc/ent must be stable after the feedback pass');
  return {
    toc: parseContents(readFileSync(join(dir, 'main.toc'), 'utf8')),
    ent: existsSync(join(dir, 'main.ent')) ? readFileSync(join(dir, 'main.ent'), 'utf8') : '',
    pdfText: execFileSync(tool('pdftotext'), [join(dir, 'main.pdf'), '-'], { encoding: 'utf8' }),
  };
}

const articleSource = options => String.raw`\documentclass[UTF8,fontset=fandol]{ctexart}
\usepackage[margin=22mm]{geometry}
\usepackage[${options}]{appendix}
\renewcommand{\appendixtocname}{附录目录 Appendices}
\renewcommand{\appendixpagename}{附录起始页 Appendices Page}
\renewcommand{\appendixname}{附录 Appendix}
\begin{document}
\tableofcontents
\section{正文 Main 第一章}
Main paragraph.

\begin{appendices}

\section{第一 Appendix 标题}

Appendix body.

\subsection{细节 Detail 小节}

Detail body.

\section{Second 附录 App}

Second body.

\end{appendices}

\section{后记 After 正文}
After paragraph.
\end{document}
`;

const bookSource = options => String.raw`\documentclass{book}
\usepackage[margin=22mm]{geometry}
\usepackage[${options}]{appendix}
\renewcommand{\appendixtocname}{Appendices Name}
\renewcommand{\appendixpagename}{Appendices Page}
\renewcommand{\appendixname}{Appendix Supplement}
\begin{document}
\frontmatter
\tableofcontents
\mainmatter
\chapter{Main Chapter}
Main paragraph.
\section{English Section}
Section body.

\begin{appendices}

\chapter{First Appendix Chapter}

Appendix body.

\section{English Detail}

Detail body.

\chapter{Second Appendix Chapter}

Second body.

\end{appendices}

\chapter{After Chapter}
After paragraph.
\end{document}
`;

function hasOption(options, name) {
  return String(options).split(',').map(option => option.trim()).includes(name);
}

function compareAppendix(label, source, dir) {
  const real = compile(source, dir);
  const model = buildTocModel(imported(source));
  assert.equal(model.entries.length, real.toc.length, `${label} entry count`);
  for (let index = 0; index < real.toc.length; index++) {
    const expected = real.toc[index];
    const actual = model.entries[index];
    assert.equal(actual.displayLabel ?? actual.number, expected.number, `${label}[${index}] number`);
    assert.equal(actual.tocText, expected.title, `${label}[${index}] title`);
    if (expected.prefix) assert.equal(actual.tocPrefix, expected.prefix, `${label}[${index}] toc prefix`);
  }
  return { real, model };
}

test('XeLaTeX appendix options and titletoc/title surfaces match the model', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-appendix-article-'));
  try {
    for (const options of ['', 'toc', 'page', 'toc,page', 'toc,page,titletoc,title', 'titletoc', 'title']) {
      const { real, model } = compareAppendix(options || 'alone', articleSource(options), dir);
      const start = model.entries.find(entry => entry.appendicesStart);
      const firstAppendix = model.entries.find(entry => entry.appendixEnvironment && !entry.appendicesStart);
      if (hasOption(options, 'toc')) {
        assert.ok(start, `${options}: appendixtocname entry exists`);
        assert.equal(start.tocText, '附录目录 Appendices');
        const realStart = real.toc.find(entry => entry.title === '附录目录 Appendices');
        assert.ok(realStart, `${options}: real .toc has appendixtocname`);
        assert.equal(realStart.page, real.toc.find(entry => entry.title === firstAppendix.tocText)?.page,
          `${options}: article appendices toc entry shares the first appendix page`);
      } else {
        assert.ok(!start, `${options}: toc option is off`);
      }
      if (hasOption(options, 'page')) {
        assert.ok(real.pdfText.includes('附录起始页 Appendices Page'), `${options}: appendix page title is in the PDF`);
        assert.equal(model.appendixStarts[0].page, '附录起始页 Appendices Page');
      }
      if (hasOption(options, 'titletoc')) {
        assert.equal(firstAppendix.tocPrefix, '附录 Appendix');
        assert.ok(real.pdfText.includes('附录 Appendix'), `${options}: PDF shows the appendix name in the TOC or heading`);
      }
      if (hasOption(options, 'title')) {
        assert.equal(firstAppendix.bodyPrefix, '附录 Appendix');
        assert.ok(/附录\s*Appendix\s*A/.test(real.pdfText), `${options}: body appendix heading carries \appendixname`);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('XeLaTeX chapter appendices use a separate start page and part-style title', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-appendix-book-'));
  try {
    const source = bookSource('toc,page,titletoc,title');
    const { real, model } = compareAppendix('book', source, dir);
    const start = model.entries.find(entry => entry.appendicesStart);
    assert.ok(start, 'book appendices toc entry');
    const realStart = real.toc.find(entry => entry.title === 'Appendices Name');
    const firstAppendix = real.toc.find(entry => entry.title === 'First Appendix Chapter');
    assert.ok(realStart && firstAppendix, 'book .toc has the start entry and first appendix');
    assert.notEqual(realStart.page, firstAppendix.page, 'chapter class inserts the appendix start page before the first chapter');
    assert.ok(real.pdfText.includes('Appendices Page'));
    assert.ok(/Appendix\s*Supplement\s*A/.test(real.pdfText), 'chapter body heading uses \@chapapp');
    assert.equal(model.entries.find(entry => entry.tocText === start.tocText).tocPrefix, null,
      'the start page entry itself is not an appendix TOC label');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const ctexbookSource = options => String.raw`\documentclass[UTF8,fontset=fandol]{ctexbook}
\usepackage[margin=22mm]{geometry}
\usepackage[${options}]{appendix}
\renewcommand{\appendixtocname}{附录目录 Appendices}
\renewcommand{\appendixpagename}{附录起始页 Appendices Page}
\renewcommand{\appendixname}{附录 Appendix}
\begin{document}
\frontmatter
\tableofcontents
\mainmatter
\chapter{正文 Main}
Main paragraph.
\section{Section 节}
Section body.

\begin{appendices}

\chapter{第一 Appendix 章}

Appendix body.

\section{Detail 小节}

Detail body.

\chapter{Second 附录 章}

Second body.

\end{appendices}

\chapter{后记 After}
After paragraph.
\end{document}
`;

test('XeLaTeX ctexbook appendices keep \CTEXthechapter in the TOC slot', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-appendix-ctexbook-'));
  try {
    const source = ctexbookSource('toc,page,titletoc,title');
    const { real, model } = compareAppendix('ctexbook', source, dir);
    const start = model.entries.find(entry => entry.appendicesStart);
    const realStart = real.toc.find(entry => entry.title === '附录目录 Appendices');
    const firstAppendix = real.toc.find(entry => entry.title === '第一 Appendix 章');
    assert.ok(start && realStart && firstAppendix, 'ctexbook .toc has the start and appendix entries');
    assert.notEqual(realStart.page, firstAppendix.page, 'chapter class appendix page precedes the first chapter');
    assert.equal(model.entries.find(entry => entry.tocText === '第一 Appendix 章').tocPrefix, '附录 Appendix');
    assert.ok(real.pdfText.includes('附录起始页 Appendices Page'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('XeLaTeX endnotes defer content while notes numbers and TOC stay data-driven', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-endnotes-'));
  try {
    const source = String.raw`\documentclass[UTF8,fontset=fandol]{ctexart}
\usepackage{endnotes}
\renewcommand{\notesname}{注释 Notes}
\begin{document}
\tableofcontents
\section{正文 Main}
Text.\endnote{First endnote 第一条.}
More.\endnote[7]{Manual 手工注释.}
\addtoendnotes{\protect\addcontentsline{toc}{section}{\notesname}}
\clearpage
\theendnotes
\end{document}
`;
    const real = compile(source, dir);
    const model = buildEndnotesModel(imported(source));
    assert.deepEqual(model.notes.map(note => [note.kind, note.number, note.text]), [
      ['endnote', 1, 'First endnote 第一条.'],
      ['endnote', 7, 'Manual 手工注释.'],
    ]);
    assert.match(real.ent, /\\@doanenote \{1\}/);
    assert.match(real.ent, /\\@doanenote \{7\}/);
    assert.match(real.pdfText, /注释\s*NOTES/);
    assert.match(real.pdfText, /First endnote/);
    assert.match(real.pdfText, /Manual/);
    const notesEntry = real.toc.find(entry => entry.level === 'section' && entry.title.includes('注释 Notes'));
    assert.ok(notesEntry, '.toc contains the addtoendnotes entry');
    const tocModel = buildTocModel(imported(source));
    const modelled = tocModel.entries.find(entry => entry.endnotesEntry);
    assert.ok(modelled, 'model contains the addtoendnotes entry');
    assert.equal(modelled.tocText, notesEntry.title);
    assert.equal(modelled.number, notesEntry.number);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
