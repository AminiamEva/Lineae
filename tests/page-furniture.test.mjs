import test from 'node:test';
import assert from 'node:assert/strict';

import {
  readPageFurniture, writePageFurniture, pageFurnitureText, furnitureSlots, furnitureTextKey, explicitMarks,
  PAGE_FIELD, LEFTMARK_FIELD, RIGHTMARK_FIELD,
} from '../apps/web/latex/page-furniture.mjs';

test('only literal top-level furniture slots are ignored in the body layout key',()=>{
  const source=String.raw`\fancyhead[L]{Chapter \leftmark}\setlength{\headheight}{16pt}`;
  assert.equal(furnitureTextKey(source),furnitureTextKey(source.replace('Chapter','Section')));
  assert.notEqual(furnitureTextKey(source),furnitureTextKey(source.replace('16pt','18pt')));
  assert.notEqual(furnitureTextKey(source),furnitureTextKey(source.replace('Chapter',String.raw`\newgeometry{margin=1in}`)));
  const hidden=String.raw`\ifdefined\x \fancyhead[L]{Chapter}\fi`;
  assert.notEqual(furnitureTextKey(hidden),furnitureTextKey(hidden.replace('Chapter','Section')));
});

test('reads plain and empty page styles', () => {
  const plain = readPageFurniture('\\documentclass{article}');
  assert.equal(plain.style, 'plain');
  assert.equal(plain.headerEnabled, false);
  assert.equal(plain.footerEnabled, true);
  assert.equal(pageFurnitureText(plain.footer.center.odd, 1), '1');
  const empty = readPageFurniture('\\documentclass{article}\n\\pagestyle{empty}');
  assert.equal(empty.style, 'empty');
  assert.equal(empty.headerEnabled, false);
  assert.equal(empty.footerEnabled, false);
});

test('reads and writes all twelve fancyhdr slots', () => {
  const source = [
    '\\documentclass[a4paper]{article}',
    '\\usepackage{fancyhdr}',
    '\\pagestyle{fancy}',
    '\\fancyhf{}',
    '\\fancyhead[LE]{Even left}',
    '\\fancyhead[RO]{Odd right}',
    '\\fancyfoot[CO]{Page \\thepage}',
    '\\renewcommand{\\headrulewidth}{0.8pt}',
  ].join('\n');
  const state = readPageFurniture(source);
  assert.equal(state.oddEven, true);
  assert.equal(state.header.left.even, 'Even left');
  assert.equal(state.header.right.odd, 'Odd right');
  assert.equal(pageFurnitureText(state.footer.center.odd, 4), 'Page 4');
  assert.equal(furnitureSlots(state, 'header', 2).left, 'Even left');
  assert.equal(state.rules.headWidth, '0.8pt');

  const written = writePageFurniture(source, state);
  assert.match(written, /\\documentclass\[a4paper, twoside\]\{article\}/);
  assert.match(written, /\\fancyhead\[LE\]\{Even left\}/);
  assert.match(written, /\\fancyhead\[RO\]\{Odd right\}/);
  assert.match(written, /\\fancyfoot\[CO\]\{Page \\thepage\}/);
  assert.doesNotMatch(written, /@@lineae-page@@/);
  const readBack = readPageFurniture(written);
  assert.equal(readBack.header.left.even, 'Even left');
  assert.equal(readBack.header.right.odd, 'Odd right');
});

test('plain footer toggles without adding fancyhdr', () => {
  const source = '\\documentclass{article}\r\n\\begin{document}\r\n';
  const state = readPageFurniture(source);
  assert.equal(writePageFurniture(source, state), source);
  const empty = writePageFurniture(source, {...state, footerEnabled: false});
  assert.match(empty, /\\pagestyle\{empty\}/);
  assert.doesNotMatch(empty, /fancy/);
  assert.equal(readPageFurniture(empty).footerEnabled, false);
  assert.equal(writePageFurniture(empty, state), source);
});

test('custom header inherits the default footer and can be toggled independently', () => {
  const source = '\\documentclass{article}\n\\begin{document}\n';
  const state = readPageFurniture(source);
  state.headerEnabled = true;
  state.header.left.odd = state.header.left.even = 'Draft heading';
  const custom = writePageFurniture(source, state);
  assert.match(custom, /\\usepackage\{fancyhdr\}/);
  assert.doesNotMatch(custom, /\\fancyfoot/);
  const readBack = readPageFurniture(custom);
  assert.equal(readBack.headerEnabled, true);
  assert.equal(readBack.footerEnabled, true);
  const headerOnly = writePageFurniture(custom, {...readBack, footerEnabled: false});
  assert.match(headerOnly, /\\fancyfoot\{\}/);
  assert.equal(readPageFurniture(headerOnly).footerEnabled, false);
  const plain = writePageFurniture(custom, {...readBack, headerEnabled: false});
  assert.doesNotMatch(plain, /\\usepackage\{fancyhdr\}|\\fancyfoot/);
  const restored = readPageFurniture(plain);
  assert.equal(restored.headerEnabled, false);
  assert.equal(restored.header.left.odd, 'Draft heading');
  assert.equal(restored.footerEnabled, true);
});

test('the last pagestyle wins and thispagestyle comes from the body', () => {
  const state = readPageFurniture('\\pagestyle{headings}\n\\pagestyle{plain}');
  assert.equal(state.style, 'plain');
  assert.equal(state.headerEnabled, false);
  assert.equal(state.footerEnabled, true);

  const first = readPageFurniture('\\pagestyle{headings}', '\\thispagestyle{empty}\n\\section{首页}');
  assert.equal(first.firstPage, 'empty');
  assert.equal(readPageFurniture('\\pagestyle{headings}').firstPage, '');
});

test('amsclass running heads centre the mark and keep the page number in the margin', () => {
  // amsclass executes \ExecuteOptions{...,twoside,...}.
  const twoside = readPageFurniture('\\documentclass{amsart}\\pagestyle{headings}');
  assert.equal(twoside.style, 'headings');
  assert.equal(twoside.headerEnabled, true);
  assert.equal(twoside.header.center.odd, RIGHTMARK_FIELD);
  assert.equal(twoside.header.center.even, LEFTMARK_FIELD);
  // A oneside class uses the odd head on every page.
  const oneside = readPageFurniture('\\documentclass[oneside]{amsart}\\pagestyle{headings}');
  assert.equal(oneside.header.center.odd, RIGHTMARK_FIELD);
  assert.equal(oneside.header.center.even, RIGHTMARK_FIELD);
  // article keeps the plain page-number header.
  const article = readPageFurniture('\\documentclass{article}\\pagestyle{headings}');
  assert.equal(article.header.right.odd, PAGE_FIELD);
  assert.equal(article.header.center.odd, '');
});

test('myheadings takes its marks only from explicit commands', () => {
  assert.deepEqual(explicitMarks('Body\\markboth{Left side}{Right side}more'),
    {left: 'Left side', right: 'Right side'});
  assert.deepEqual(explicitMarks('\\markright{Only right}'), {left: '', right: 'Only right'});
  assert.equal(explicitMarks('no marks'), null);
  assert.equal(explicitMarks('\\section{Heading}'), null);
});

test('toggling either region preserves formatting in the other authored fancyhdr region', () => {
  const source = '\\usepackage{fancyhdr}\n\\pagestyle{fancy}\n\\fancyhead[L]{\\textbf{Heading}}\n\\fancyfoot[C]{\\textit{Footer}}\n\\begin{document}\n';
  const original = readPageFurniture(source);
  const headerOnly = writePageFurniture(source,{...original,footerEnabled:false});
  const footerOnly = writePageFurniture(source,{...original,headerEnabled:false});
  assert.doesNotMatch(headerOnly.slice(source.indexOf('\\begin{document}')), /\\fancyhead/);
  assert.doesNotMatch(footerOnly.slice(source.indexOf('\\begin{document}')), /\\fancyfoot/);
  assert.equal(readPageFurniture(headerOnly).footerEnabled,false);
  assert.equal(readPageFurniture(footerOnly).headerEnabled,false);
});

test('a named fancypagestyle does not clear the document style', () => {
  const preamble = [
    '\\usepackage{fancyhdr}',
    '\\pagestyle{fancy}',
    '\\fancyhf{}',
    '\\fancyhead[RO,LE]{\\thepage}',
    '\\renewcommand{\\headrulewidth}{0.4pt}',
    '\\fancypagestyle{firstpage}',
    '{',
    '  \\fancyhf{}',
    '  \\renewcommand{\\headrulewidth}{0pt}',
    '}',
  ].join('\n');
  const state = readPageFurniture(preamble, '\\thispagestyle{firstpage}\nTitle');
  assert.equal(pageFurnitureText(state.header.right.odd, 2), '2');
  assert.equal(pageFurnitureText(state.header.left.even, 2), '2');
  assert.equal(state.footer.center.odd, '');
  assert.equal(state.firstPage, 'empty');
});
