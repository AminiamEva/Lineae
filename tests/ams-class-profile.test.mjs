// Block 2A step 2: AMS class profiles measured from XeLaTeX 2026.
// Every expected value below was read from a real \typeout probe of
// amsart/amsbook/amsproc (10/11/12pt, letter/a4paper), not from a guess.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classDeclaration, counterProfile } from '../apps/web/latex/counter-profile.mjs';
import { namedFontSizes, typesetProfile } from '../apps/web/latex/typeset-layout.mjs';
import { xeMathOptions } from '../apps/web/src/typesetting/paragraph-parameters.mjs';
import { readPageSetup } from '../apps/web/latex/geometry.mjs';

// ID, class, raw option slice, size, paper, twoside, tag side, unsupported.
const rows = [
  ['D011', 'amsart', '11pt', 11, 'letter', true, 'left', []],
  ['D018', 'amsart', '12pt', 12, 'letter', true, 'left', []],
  ['D022', 'amsart', null, 10, 'letter', true, 'left', []],
  ['D025', 'amsart', '11pt,reqno', 11, 'letter', true, 'right', []],
  ['D029', 'amsart', '11pt,a4paper', 11, 'a4', true, 'left', []],
  ['D038', 'amsart', '11pt, a4paper', 11, 'a4', true, 'left', []],
  ['D048', 'amsart', '10pt', 10, 'letter', true, 'left', []],
  ['D049', 'amsart', 'a4paper,10pt', 10, 'a4', true, 'left', []],
  ['D053', 'amsart', '11pt,letterpaper,reqno', 11, 'letter', true, 'right', []],
  ['D054', 'amsart', '12pt,reqno', 12, 'letter', true, 'right', []],
  ['D062', 'amsart', '12pt,a4paper', 12, 'a4', true, 'left', []],
  ['D063', 'amsart', 'a4paper,11pt', 11, 'a4', true, 'left', []],
  ['D075', 'amsart', '11pt,centertags,oneside', 11, 'letter', false, 'left', []],
  ['D076', 'amsart', '11pt,reqno,a4paper', 11, 'a4', true, 'right', []],
  ['D077', 'amsart', '12pt,letter', 12, 'letter', true, 'left', ['letter']],
  ['D078', 'amsart', '12pt, reqno', 12, 'letter', true, 'right', []],
  ['D079', 'amsart', 'a4,reqno,11pt', 11, 'letter', true, 'right', ['a4']],
  ['D080', 'amsart', 'a4paper', 10, 'a4', true, 'left', []],
  ['D081', 'amsart', 'a4paper,11pt,twoside', 11, 'a4', true, 'left', []],
  ['D082', 'amsart', 'leqno,10pt', 10, 'letter', true, 'left', []],
  ['D083', 'amsart', 'leqno,12pt', 12, 'letter', true, 'left', []],
  ['D084', 'amsart', 'letter, reqno,11pt', 11, 'letter', true, 'right', ['letter']],
  ['D085', 'amsart', 'reqno', 10, 'letter', true, 'right', []],
  ['D135', 'amsart', '11pt,a4paper,leqno', 11, 'a4', true, 'left', []],
  ['D136', 'amsart', '11pt,leqno,oneside', 11, 'letter', false, 'left', []],
  ['D137', 'amsart', '11pt,letterpaper', 11, 'letter', true, 'left', []],
  ['D138', 'amsart', '12pt,leqno', 12, 'letter', true, 'left', []],
  ['D139', 'amsart', '12pt,twoside', 12, 'letter', true, 'left', []],
  ['D140', 'amsart', 'a4paper, 11pt', 11, 'a4', true, 'left', []],
  ['D141', 'amsart', 'a4paper,11pt,oneside', 11, 'a4', false, 'left', []],
  ['D142', 'amsart', 'intlimits,tbtags,reqno', 10, 'letter', true, 'right', []],
  ['D143', 'amsart', 'leqno', 10, 'letter', true, 'left', []],
  ['D144', 'amsart', 'oneside', 10, 'letter', false, 'left', []],
];

for (const [id, className, optionsRaw, size, paper, twoside, side, unsupported] of rows) {
  const source = optionsRaw === null
    ? `\\documentclass{${className}}` : `\\documentclass[${optionsRaw}]{${className}}`;
  test(`${id} ${source} matches the AMS class profile`, () => {
    const declaration = classDeclaration(source);
    assert.equal(declaration.rawClassName, className);
    assert.equal(declaration.classOptionsRaw, optionsRaw);
    assert.deepEqual(declaration.unsupportedClassOptions, unsupported);
    const profile = typesetProfile(source);
    assert.equal(profile.classSize, size, 'class size');
    assert.equal(profile.pageLayout.paper, paper, 'paper');
    assert.equal(profile.pageLayout.twoside, twoside, 'twoside');
    assert.equal(profile.pageLayout.textWidth, 360, '30pc text block');
    assert.equal(profile.pageLayout.textHeight, paper === 'a4' ? 632 : 584, 'calclayout height');
    assert.equal(profile.pageLayout.columnSep, 10);
    assert.equal(profile.displayMath.numberSide, side, 'tag side');
    assert.equal(profile.paragraphContext.frame, 'class');
    assert.equal(profile.pageStyle, 'headings');
    assert.equal(xeMathOptions(source).numberOnLeft, side === 'left', 'amsmath tag side');
  });
}

test('D022 amsart defaults: 10pt letter twoside leqno centertags', () => {
  const profile = typesetProfile('\\documentclass{amsart}');
  assert.equal(profile.pageLayout.paperWidth, 614.295);
  assert.equal(profile.pageLayout.paperHeight, 794.97);
  assert.equal(profile.pageLayout.leftMargin, 127.1475);
  assert.equal(profile.pageLayout.rightMargin, 127.1475);
  assert.equal(profile.pageLayout.topMargin, 116.485);
  assert.equal(profile.pageLayout.columnWidth, 360);
  assert.deepEqual(profile.displayMath, { numberSide: 'left', align: 'center', indent: 25 });
  assert.equal(profile.paragraphContext.parIndent, '11.9552pt');
  const counters = counterProfile('\\documentclass{amsart}');
  assert.equal(counters.chapters, false);
  assert.equal(counters.openRight, false);
  assert.equal(counters.secnumdepth, 3);
  assert.equal(counters.tocdepth, 2);
  assert.equal(counters.formats.section, '\\arabic{section}');
  assert.equal(counters.formats.subsection, '\\thesection.\\arabic{subsection}');
  assert.deepEqual(counters.resets, { equation: null, figure: null, table: null });
});

test('D029/D080 a4paper keeps 30pc width and raises the height to 54.5pc', () => {
  const profile = typesetProfile('\\documentclass[a4paper]{amsart}');
  assert.equal(profile.pageLayout.paper, 'a4');
  assert.equal(profile.pageLayout.textHeight, 632);
  assert.equal(profile.pageLayout.textWidth, 360);
  assert.ok(Math.abs(profile.pageLayout.leftMargin - 118.75394) < 1e-4);
  assert.ok(Math.abs(profile.pageLayout.topMargin - 117.52343) < 1e-4);
});

test('unknown paper spellings are reported, never mapped to a paper option', () => {
  for (const [source, option] of [
    ['\\documentclass[12pt,letter]{amsart}', 'letter'],
    ['\\documentclass[a4,reqno,11pt]{amsart}', 'a4'],
    ['\\documentclass[paper=a4]{amsart}', 'paper=a4'],
  ]) {
    const profile = typesetProfile(source);
    assert.deepEqual(profile.unsupportedClassOptions, [option], source);
    assert.equal(profile.pageLayout.paper, 'letter', source);
  }
});

test('D145 amsbook is the chaptered class with an openright default', () => {
  const counters = counterProfile('\\documentclass{amsbook}');
  assert.equal(counters.chapters, true);
  assert.equal(counters.openRight, true);
  assert.equal(counters.secnumdepth, 3);
  assert.equal(counters.formats.chapter, '\\arabic{chapter}');
  assert.equal(counters.formats.section, '\\arabic{section}');
  assert.deepEqual(counters.resets, { equation: null, figure: null, table: null });
  assert.equal(counterProfile('\\documentclass[openany]{amsbook}').openRight, false);
  assert.deepEqual(counterProfile('\\documentclass[openany]{amsbook}').unsupportedClassOptions, []);
  // amsart declares no openright/openany; the option stays reported.
  assert.deepEqual(counterProfile('\\documentclass[openright]{amsart}').unsupportedClassOptions, ['openright']);
  const profile = typesetProfile('\\documentclass{amsbook}');
  assert.ok(profile.headingParameters.chapter);
  assert.equal(profile.paragraphContext.parIndent, '17.9328pt');
  assert.equal(profile.pageStyle, 'headings');
});

test('D148 amsproc stays article-like with its own 18pt parindent', () => {
  const counters = counterProfile('\\documentclass{amsproc}');
  assert.equal(counters.chapters, false);
  assert.equal(counters.openRight, false);
  assert.equal(counters.formats.section, '\\arabic{section}');
  const profile = typesetProfile('\\documentclass{amsproc}');
  assert.equal(profile.classSize, 10);
  assert.equal(profile.paragraphContext.parIndent, '17.9328pt');
  assert.equal(profile.pageLayout.textHeight, 584);
  assert.equal(profile.headingParameters.chapter, undefined);
});

// amsclass \@typesizes per size option, in tiny..Huge order.
const amsSizes = {
  8: [5, 5, 6, 7, 8, 9, 10, 10.95, 12, 14.4],
  9: [5, 6, 7, 8, 9, 10, 10.95, 12, 14.4, 17.28],
  10: [6, 7, 8, 9, 10, 10.95, 12, 14.4, 17.28, 20.74],
  11: [7, 8, 9, 10, 10.95, 12, 14.4, 17.28, 20.74, 24.88],
  12: [8, 9, 10, 10.95, 12, 14.4, 17.28, 20.74, 24.88, 24.88],
};
const amsBaselines = {
  8: [6, 6, 7, 8, 10, 11, 12, 13, 14, 17],
  9: [6, 7, 8, 10, 11, 12, 13, 14, 17, 20],
  10: [7, 8, 10, 11, 12, 13, 14, 17, 20, 24],
  11: [8, 10, 11, 12, 13, 14, 17, 20, 24, 30],
  12: [10, 11, 12, 13, 14, 17, 20, 24, 30, 30],
};

for (const size of [8, 9, 10, 11, 12]) {
  test(`amsart ${size}pt uses the amsclass size and baseline tables`, () => {
    const sizes = namedFontSizes(`\\documentclass[${size}pt]{amsart}`);
    assert.deepEqual(Object.values(sizes), amsSizes[size]);
    assert.deepEqual(Object.values(sizes.baselines), amsBaselines[size]);
  });
}

test('the standard class size tables are unchanged', () => {
  const article = namedFontSizes('\\documentclass{article}');
  assert.equal(article.tiny, 5);
  assert.equal(article.large, 12);
  assert.equal(article.Huge, 24.88);
  assert.equal(namedFontSizes('\\documentclass[11pt]{article}').normalsize, 10.95);
});

test('D142 intlimits reaches the amsmath profile from the class options', () => {
  const defaults = xeMathOptions('\\documentclass{amsart}');
  assert.equal(defaults.numberOnLeft, true);
  assert.equal(defaults.intLimits, undefined);
  assert.deepEqual(xeMathOptions('\\documentclass[intlimits]{amsart}'), { numberOnLeft: true, intLimits: true });
  assert.deepEqual(xeMathOptions('\\documentclass[intlimits,reqno]{amsart}'),
    { numberOnLeft: false, intLimits: true });
  // Outside AMS nothing changes: amsmath options still come from \usepackage.
  assert.deepEqual(xeMathOptions('\\documentclass{article}'),
    { numberOnLeft: undefined, intLimits: undefined });
});

test('AMS page setup reports the class margins, not article geometry', () => {
  assert.deepEqual(readPageSetup('\\documentclass{amsart}', 'xelatex').margins,
    { top: '40.940mm', right: '44.691mm', bottom: '33.208mm', left: '44.691mm' });
  const a4 = readPageSetup('\\documentclass[a4paper]{amsart}', 'xelatex');
  assert.equal(a4.paper, 'a4');
  assert.deepEqual(a4.margins, { top: '41.305mm', right: '41.737mm', bottom: '33.573mm', left: '41.737mm' });
});
