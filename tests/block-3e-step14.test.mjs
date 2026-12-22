import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {
  layoutLiteralLineBoxes, layoutVerbatimLineBoxes, layoutListingLineBoxes,
  layoutAllttLineBoxes, literalBoxProfile,
} from '../apps/web/src/typesetting/paragraph-layout.js';

const fixture = name => readFileSync(new URL('./fixtures/xelatex-3e/' + name, import.meta.url), 'utf8');
const step10 = name => readFileSync(new URL('./fixtures/xelatex-3e/step10/' + name, import.meta.url), 'utf8');
const files = {
  'memsty.sty': step10('memsty.sty'),
  'bookjhconcrete.sty': step10('bookjhconcrete.sty'),
  'scrguide.cls': step10('scrguide.cls'),
};
const definitionsFor = source => ({definitions: loadEnvironmentDefinitions(source, {
  readFile: name => Object.hasOwn(files, name) ? files[name] : null,
})});
const importAll = (source, {engine = 'xelatex', definitions = null} = {}) => {
  if (/^\s*\\documentclass\b/.test(source)) {
    const parsed = parseDocument(source);
    const loaded = definitions ?? loadEnvironmentDefinitions(parsed.start, {
      readFile: name => Object.hasOwn(files, name) ? files[name] : null,
    });
    return parsed.blocks.flatMap(block => importBlocks(block, {engine, environmentDefinitions: loaded}));
  }
  const loaded = definitions ?? loadEnvironmentDefinitions('\\documentclass{article}\n', {
    readFile: name => Object.hasOwn(files, name) ? files[name] : null,
  });
  return importBlocks(source, {engine, environmentDefinitions: loaded});
};
const importOne = (source, options) => {
  const nodes = importAll(source, options);
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};
const profileOf = (node, preamble) => literalBoxProfile(node, {
  preamble, paragraphIndent: '15pt',
  literal: {quoteGlyphs: {"'": '’', '`': '‘'}, visibleSpace: '␣', visibleTab: true},
});

test('step 14 literal line-box profiles resolve only for supported structured environments', () => {
  const article = '\\documentclass{article}\n';
  const verbatim = importOne('\\begin{verbatim}\r\n  a\tb  \r\n\\end{verbatim}', {engine: 'xelatex'});
  const verbatimProfile = profileOf(verbatim, article);
  assert.equal(verbatimProfile.kind, 'verbatim');
  assert.equal(verbatimProfile.text, '  a\tb  ');
  assert.equal(verbatimProfile.layout.fontSizePt, 10);
  assert.equal(verbatimProfile.layout.baselinePt, 12);

  const fancySource = '\\documentclass{article}\n\\usepackage{fancyvrb}\n';
  const unloadedFancy = importOne('\\begin{Verbatim*}\n  x y\t z\n\\end{Verbatim*}', {
    engine: 'xelatex',
  });
  assert.equal(unloadedFancy.type, 'raw');
  const parsedFancy = parseDocument(fancySource + '\\begin{document}\n\\begin{Verbatim*}\n  x y\t z\n\\end{Verbatim*}\n\\end{document}');
  const loadedFancy = definitionsFor(parsedFancy.start);
  const fancyBlock = parsedFancy.blocks.flatMap(block => importBlocks(block, {
    engine: 'xelatex', environmentDefinitions: loadedFancy.definitions,
  })).find(node => node.type === 'codeBlock');
  const fancyProfile = profileOf(fancyBlock, fancySource);
  assert.equal(fancyProfile.kind, 'fancyvrb');
  assert.equal(fancyProfile.visibleSpaces, true);

  const listingSource = fixture('listings-step4-layout.tex');
  const listingNode = importAll(listingSource).find(node => node.type === 'codeBlock' && node.attrs.caption);
  const listingProfile = profileOf(listingNode, listingSource);
  assert.equal(listingProfile.kind, 'lstlisting');
  assert.equal(listingProfile.structured, true);
  assert.ok(listingProfile.caption.length > 0);

  const lcodeSource = '\\documentclass{memoir}\n\\usepackage{memsty}\n';
  const lcode = importOne('\\begin{lcode}\n$x$ % \\alpha\n\\end{lcode}', {engine: 'xelatex'});
  // Wrapper definitions are only active when the owning style was really loaded.
  assert.equal(lcode.type, 'raw');
  const {definitions: lcodeDefs} = definitionsFor(lcodeSource);
  const wrapped = parseDocument(lcodeSource + '\\begin{document}\n\\begin{lcode}\n$x$ % \\alpha\n\\end{lcode}\n\\end{document}')
    .blocks.flatMap(block => importBlocks(block, {engine: 'xelatex', environmentDefinitions: lcodeDefs}))[0];
  const wrappedProfile = profileOf(wrapped, lcodeSource);
  assert.equal(wrappedProfile.kind, 'verbatim');
  assert.equal(wrappedProfile.layout.fontSizePt, 9);
  assert.equal(wrappedProfile.layout.baselinePt, 12);
  assert.ok(wrappedProfile.layout.firstIndentPx > 0);
  assert.ok(wrappedProfile.layout.marginTopPx > 0);
  assert.ok(wrappedProfile.layout.marginBottomPx > 0);

  const alltt = importAll('\\documentclass{article}\n\\usepackage{alltt}\n\\begin{document}\n\\begin{alltt}\nline\n\\end{alltt}\n\\end{document}')
    .find(node => node.type === 'blockquote');
  assert.equal(profileOf(alltt, article).kind, 'alltt');

  const rawAlltt = importOne('\\begin{alltt}\n\\input{evil}\n\\end{alltt}', {engine: 'xelatex'});
  assert.equal(rawAlltt.type, 'raw');
  assert.equal(profileOf(rawAlltt, article), null);
  assert.equal(serialize(rawAlltt), rawAlltt.attrs.source);
});

test('verbatim line boxes keep spaces, tabs, visible star glyphs, trailing spaces and overfull lines', () => {
  const source = '\\begin{verbatim}\n  a  b\tc  \n中文 English mixed 123\n' + 'LONG_'.repeat(30) + '\n\\end{verbatim}';
  const node = importOne(source, {engine: 'xelatex'});
  const profile = profileOf(node, '\\documentclass{article}\n');
  const box = layoutVerbatimLineBoxes(profile, {lineWidthPx: 100, measure: (text, style) =>
    Array.from(text).length * parseFloat(style.fontSize) * 0.5});
  assert.equal(box.lines.length, 3);
  assert.deepEqual(box.lines[0].segments.map(segment => segment.kind),
    ['space', 'space', 'text', 'space', 'space', 'text', 'visible-space', 'text', 'trailing']);
  assert.equal(box.lines[0].segments.at(-1).widthPx, 0);
  assert.equal(box.lines[0].segments.find(segment => segment.kind === 'visible-space').glyph, ' ');
  assert.equal(box.lines[1].text, '中文 English mixed 123');
  assert.equal(box.lines[2].overfull, true);
  assert.equal(box.lines[0].heightPx, box.lines[1].heightPx);

  const star = importOne('\\begin{verbatim*}\n  a  b\tc  \n\\end{verbatim*}', {engine: 'xelatex'});
  const starBox = layoutLiteralLineBoxes(profileOf(star, '\\documentclass{article}\n'), {});
  assert.ok(starBox.lines[0].segments.filter(segment => segment.kind === 'visible-space').length >= 4);
  assert.equal(starBox.lines[0].segments.at(-1).kind, 'trailing');

  const quoted = importOne("\\begin{verbatim}\n'q' `g`\n\\end{verbatim}", {engine: 'xelatex'});
  const quotedBox = layoutLiteralLineBoxes(profileOf(quoted, '\\documentclass{article}\n\\usepackage[T1]{fontenc}\n'), {});
  assert.deepEqual(quotedBox.lines[0].segments.filter(segment => segment.kind === 'glyph').map(segment => segment.glyph),
    ['’', '’', '‘', '‘']);
  assert.equal(quoted.content[0].text, "'q' `g`", 'source quote characters are never rewritten');
});

test('fancyvrb dispatch keeps frame padding, fractions, numbers, margins and atomic BVerbatim boxes', () => {
  const preamble = '\\documentclass{article}\n\\usepackage{fancyvrb}\n';
  const {definitions} = definitionsFor(preamble);
  const parse = body => parseDocument(preamble + '\\begin{document}\n' + body + '\n\\end{document}')
    .blocks.flatMap(block => importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}))[0];
  const profile = profileOf(parse('\\begin{Verbatim}[frame=single,framerule=1.2pt,framesep=4pt,numbers=left,numbersep=5pt,gobble=2,xleftmargin=6pt]\n  AA\n  BB\n\\end{Verbatim}'), preamble);
  const box = layoutLiteralLineBoxes(profile, {lineWidthPx: 500, measure: null});
  assert.equal(box.kind, 'fancyvrb');
  assert.equal(box.lines.length, 2);
  assert.equal(box.frameParts.left, true);
  assert.ok(box.contentLeftPx > 6 * 96 / 72.27 + 4 * 96 / 72.27);
  assert.ok(box.lines[0].numberX < box.frameGeometry.leftPx);
  assert.equal(box.lines[0].visibleNumber, 1);
  assert.ok(box.heightPx >= 2 * box.lineHeightPx);
  assert.ok(box.marginTopPx > 0);

  const linesProfile = profileOf(parse('\\begin{Verbatim}[frame=lines]\nL1\nL2\n\\end{Verbatim}'), preamble);
  const linesBox = layoutLiteralLineBoxes(linesProfile, {lineWidthPx: 500});
  const singleProfile = profileOf(parse('\\begin{Verbatim}[frame=single]\nL1\nL2\n\\end{Verbatim}'), preamble);
  const singleBox = layoutLiteralLineBoxes(singleProfile, {lineWidthPx: 500});
  near(linesBox.marginTopPx - singleBox.marginTopPx, 6 * 96 / 72.27, 0.01,
    'frame=lines adds half the baselineskip before its top rule');

  const boxProfile = profileOf(parse('\\begin{BVerbatim}[boxwidth=3cm,baseline=t]\nL1\nL2\n\\end{BVerbatim}'), preamble);
  const boxBox = layoutLiteralLineBoxes(boxProfile, {lineWidthPx: 500});
  assert.equal(boxBox.atomic, true);
  assert.equal(boxBox.frame, 'none');
  assert.equal(boxBox.numbers, 'none');
  assert.ok(boxBox.boxWidthPx > 0);
});

test('listing line boxes expose captions, frame geometry, spacing, numbers and escape segments', () => {
  const source = fixture('listings-step4-layout.tex');
  const nodes = importAll(source);
  const node = nodes.find(entry => entry.type === 'codeBlock' && entry.attrs.caption === 'Bottom caption');
  assert.ok(node);
  const profile = profileOf(node, source);
  const box = layoutLiteralLineBoxes(profile, {lineWidthPx: 400, captionNumber: 1});
  assert.ok(box.caption);
  assert.equal(box.caption.position, 'bottom');
  assert.match(box.caption.fullText, /^Listing 1: Bottom caption$/);
  assert.ok(box.caption.topPx > 0);
  assert.ok(box.heightPx >= box.caption.topPx + box.caption.heightPx);
  assert.ok(box.marginTopPx > 0 && box.marginBottomPx > 0);
  assert.deepEqual(box.lines.map(line => line.visibleNumber), [98, null, 100, null]);
  assert.equal(box.frame, 'single');
  assert.equal(box.frameParts.left, true);
  assert.equal(box.background, '#ffeeaa');
  assert.equal(box.numberStyle.color, '#c80000');

  const top = nodes.find(entry => entry.type === 'codeBlock' && entry.attrs.caption === 'Top caption');
  const topBox = layoutLiteralLineBoxes(profileOf(top, source), {lineWidthPx: 400, captionNumber: 2});
  assert.equal(topBox.caption.position, 'top');
  assert.ok(topBox.lines[0].topPx >= topBox.caption.heightPx);

  const escapeSource = fixture('listings-step4-escapes.tex');
  const escapeNode = importAll(escapeSource).find(entry => entry.type === 'codeBlock' && entry.attrs.caption == null);
  const escapeBox = layoutLiteralLineBoxes(profileOf(escapeNode, escapeSource), {lineWidthPx: 400});
  assert.ok(escapeBox.lines.some(line => line.segments.some(segment => segment.kind === 'escape')));
});

test('alltt line boxes keep TeX single-line paragraphs, font runs, math escapes and overfull lines', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}',
    '\\usepackage{alltt}',
    '\\begin{document}',
    '\\begin{alltt}',
    '  {\\textbf{bold} \\large big} \\(x^2\\)',
    '?? mixed Latin 123',
    'OVERFULL_' + '0123456789'.repeat(20),
    '\\[y=1\\]',
    '\\end{alltt}',
    '\\end{document}',
  ].join('\n');
  const node = importAll(source).find(entry => entry.type === 'blockquote');
  const profile = profileOf(node, source);
  assert.equal(profile.kind, 'alltt');
  const box = layoutAllttLineBoxes(profile, {lineWidthPx: 120});
  assert.equal(box.kind, 'alltt');
  assert.equal(box.lines.filter(line => line.kind === 'paragraph').length, 3);
  assert.equal(box.lines.some(line => line.kind === 'math'), true);
  assert.ok(box.lines.some(line => line.overfull));
  const boldRun = profile.blocks[0].runs.find(run => run.style.weight === 'bold');
  assert.ok(boldRun);
  assert.ok(profile.blocks[0].runs.some(run => run.math));
  assert.equal(box.lines.filter(line => line.kind === 'paragraph').every(line => Math.abs(line.heightPx - 12 * 96 / 72.27) < 0.01), true);
});

test('algorithm objects stay intact for pagination and Raw sources stay byte-stable', () => {
  const algorithm = fixture('algorithm-step7.tex');
  const nodes = importAll(algorithm);
  const outer = nodes.find(node => node.attrs?.floatType === 'algorithm');
  assert.ok(outer);
  assert.equal(outer.attrs.fixed, true);
  assert.equal(outer.attrs.floatEnvironment, 'algorithm');
  assert.equal(outer.attrs.captionPosition, 'above');
  const algorithmic = outer.content.find(node => node.attrs?.algorithmicSource);
  assert.ok(algorithmic.attrs.algorithmicSource.lines.length > 0);

  const twoE = importAll(fixture('algorithm2e-p350.tex'));
  const outer2e = twoE.find(node => node.attrs?.floatType === 'algorithm');
  const body2e = outer2e.content.find(node => node.attrs?.algorithm2eSource);
  assert.equal(body2e.attrs.algorithm2eSource.caption.rules.map(rule => rule.kind).join(','),
    'top,caption-separator,bottom');
  assert.ok(body2e.attrs.algorithm2eSource.vlines.length > 0);
  assert.ok(body2e.attrs.algorithm2eSource.lines.some(line => line.showNumber));

  for (const [name, source] of [
    ['minted', '\\begin{minted}[linenos]{python}\nprint(1)\n\\end{minted}'],
    ['VerbatimOut', '\\begin{VerbatimOut}{out.txt}\nsecret\n\\end{VerbatimOut}'],
    ['insDLJS', '\\begin{insDLJS}{x}{y}\napp.alert(1)\n\\end{insDLJS}'],
  ]) {
    const node = importOne(source, {engine: 'xelatex'});
    assert.equal(node.type, 'raw', name);
    assert.equal(serialize(node), source, name);
    assert.equal(literalBoxProfile(node, {preamble: '\\documentclass{article}\n'}), null, name);
  }
});

function near(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, label + ': expected ' + expected + ', got ' + actual);
}
