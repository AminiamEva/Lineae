import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toRoman, displayPageNumber } from '../apps/web/latex/document-numbering.mjs';
import { importBlock, setHeadingBase } from '../apps/web/latex/blocks.mjs';
import { serialize, setSerializationClass } from '../apps/web/src/editor/latex-codec.js';
import { isChapteredClass } from '../apps/web/latex/counter-profile.mjs';
import { documentClassFromSource, isChapteredDocument } from '../apps/web/src/ui/style-presets.mjs';

// The app wires the chapter base from the normalized document class, exactly
// like main.js load() before importing blocks.
function headingBaseFor(source) {
  const documentClass = documentClassFromSource(source);
  setSerializationClass(documentClass);
  setHeadingBase(isChapteredDocument(documentClass) ? 'chapter' : null);
  return documentClass;
}

test('roman + mainmatter restart numbering', () => {
  assert.equal(toRoman(1), 'i'); assert.equal(toRoman(4), 'iv'); assert.equal(toRoman(9), 'ix');
  const fm = displayPageNumber(2, { frontmatter: true, mainStart: 3 });
  assert.equal(fm.text, 'iii'); assert.equal(fm.value, 3); assert.equal(fm.odd, true);
  const mm = displayPageNumber(3, { frontmatter: true, mainStart: 3 });
  assert.equal(mm.text, '1'); assert.equal(mm.value, 1); assert.equal(mm.odd, true);
  const art = displayPageNumber(4, {});
  assert.equal(art.text, '5'); assert.equal(art.value, 5);
});

test('report: \\chapter imports as heading level 1, \\section as level 2', () => {
  setHeadingBase('chapter');
  const ch = importBlock('\\chapter{引言}');
  assert.equal(ch.attrs.level, 1);
  assert.equal(ch.content[0].text, '引言');
  const se = importBlock('\\section{排版基础}');
  assert.equal(se.attrs.level, 2);
  setHeadingBase(null);
  const art = importBlock('\\section{保持一级}');
  assert.equal(art.attrs.level, 1);
});

test('report/book: heading levels export as chapter/section/subsection', () => {
  setSerializationClass('report');
  const h = (level, text) => serialize({ type: 'heading', content: [{ type: 'text', text }], attrs: { level, text, numbered: true, shortTitle: null, label: null } });
  assert.equal(h(1, '引言'), '\\chapter{引言}\n\n');
  assert.equal(h(2, '排版'), '\\section{排版}\n\n');
  assert.equal(h(3, '字体'), '\\subsection{字体}\n\n');
  setSerializationClass('article');
  assert.equal(h(1, '保持'), '\\section{保持}\n\n');
});

test('book/report: \\part imports and round-trips as a level-1 heading', () => {
  setHeadingBase('chapter');
  const part = importBlock('\\part{第一部}');
  assert.equal(part.type, 'heading');
  assert.equal(part.attrs.level, 1);
  assert.equal(part.attrs.command, 'part');
  assert.equal(part.content[0].text, '第一部');
  setSerializationClass('book');
  assert.equal(serialize(part), '\\part{第一部}\n\n');
  setSerializationClass('article');
  setHeadingBase(null);
  const articlePart = importBlock('\\part{Part One}');
  assert.equal(articlePart.type, 'heading');
  assert.equal(articlePart.attrs.command, 'part');
  assert.equal(articlePart.attrs.level, 1);
});

test('matter commands retain their complete source spelling',()=>{
 for(const matter of ['front','main','back'])assert.equal(serialize(importBlock('\\'+matter+'matter')).trim(),'\\'+matter+'matter');
});

test('a local matter macro shadows the standard command under XeLaTeX', () => {
  setSerializationClass('report');
  const environmentDefinitions = { commands: new Map([
    ['backmatter', { name: 'backmatter', kind: 'command', body: '\\setcounter{chapter}{0}' }],
  ]) };
  const node = importBlock('\\backmatter', { engine: 'xelatex', environmentDefinitions });
  assert.equal(node.type, 'counterDirective');
  assert.equal(node.attrs.latex, '\\backmatter');
  assert.equal(node.attrs.expanded, '\\setcounter{chapter}{0}');
  assert.equal(serialize(node), '\\backmatter\n\n');
  assert.equal(importBlock('\\backmatter').type, 'matterStart');
  setSerializationClass('article');
});

test('extbook keeps the full chapter hierarchy, including level-4 subsubsection', () => {
  for (const kind of ['book', 'report', 'extbook']) {
    setHeadingBase('chapter');
    setSerializationClass(kind);
    for (const [name, level] of [['chapter', 1], ['section', 2], ['subsection', 3], ['subsubsection', 4]]) {
      const node = importBlock(`\\${name}{${name}}`);
      assert.equal(node.type, 'heading', kind);
      assert.equal(node.attrs.level, level, `${kind} ${name}`);
      assert.equal(node.attrs.command, name);
      assert.equal(serialize(node), `\\${name}{${name}}\n\n`, `${kind} ${name}`);
    }
    setHeadingBase(null);
  }
  setSerializationClass('article');
});

test('starred headings keep short titles and labels through chaptered round-trips', () => {
  for (const kind of ['book', 'report', 'extbook']) {
    setHeadingBase('chapter');
    setSerializationClass(kind);
    for (const source of [
      '\\chapter*[短]{长标题}\\label{ch:long}',
      '\\section*[Short]{Long Title}\\label{sec:long}',
      '\\subsubsection*[短]{细节}\\label{sub:x}',
    ]) {
      const node = importBlock(source);
      assert.equal(node.type, 'heading', kind);
      assert.equal(node.attrs.numbered, false);
      assert.equal(serialize(node), source + '\n\n', kind);
    }
    setHeadingBase(null);
  }
  setSerializationClass('article');
});

test('only chaptered classes activate the chapter heading base', () => {
  const classes = [
    ['\\documentclass{book}', true], ['\\documentclass{report}', true],
    ['\\documentclass{extbook}', true], ['\\documentclass{ctexbook}', true],
    ['\\documentclass{ctexrep}', true], ['\\documentclass{article}', false],
    ['\\documentclass{extarticle}', false], ['\\documentclass{minimal}', false],
  ];
  for (const [preamble, chaptered] of classes) {
    headingBaseFor(preamble);
    assert.equal(isChapteredClass(documentClassFromSource(preamble)), chaptered, preamble);
    const section = importBlock('\\section{Heading}');
    assert.equal(section.attrs.level, chaptered ? 2 : 1, preamble);
    assert.equal(serialize(section), '\\section{Heading}\n\n', preamble);
    // An unknown \chapter outside chaptered classes never becomes level 2.
    const chapter = importBlock('\\chapter{Chap}');
    assert.equal(chapter.attrs.level, 1, preamble);
  }
  setHeadingBase(null);
  setSerializationClass('article');
});

test('matter commands round-trip under every class serializer', () => {
  for (const kind of ['article', 'extarticle', 'minimal', 'book', 'report', 'extbook', 'ctexbook', 'ctexrep']) {
    setSerializationClass(kind);
    for (const matter of ['front', 'main', 'back']) {
      const node = importBlock('\\' + matter + 'matter');
      assert.equal(node.type, 'matterStart', kind);
      assert.equal(node.attrs.matter, matter);
      assert.equal(serialize(node), '\\' + matter + 'matter\n\n', kind);
    }
  }
  setSerializationClass('article');
});
