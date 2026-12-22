import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {scientificPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {scientificMathAlphabets} from '../apps/web/latex/math-symbols.mjs';
import {mathFontContract, xeMathWidth12} from '../apps/web/src/typesetting/font-measurement.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {withXeLaTeXOracle} from './fixtures/xelatex-3f/oracle.mjs';

const alphabets = source => scientificMathAlphabets(scientificPackageConfiguration(source));
const metrics = JSON.parse(readFileSync(new URL('../apps/web/assets/fonts/xe-alphabets/metrics.json', import.meta.url)));
const makeDocument = (preamble, body) =>
  ['\\documentclass{article}', ...preamble, '\\begin{document}', ...body, '\\end{document}', ''].join('\n');

function box(face, glyph, size) {
  const [depth, height, italic, width] = metrics[face].glyphs[glyph];
  return [(width + italic) * size, height * size, depth * size];
}

test('dsfont selects the default or sans face and refuses unproven options', () => {
  assert.equal(alphabets('\\usepackage{dsfont}').get('mathds').face.family, 'dsrom');
  assert.equal(alphabets('\\usepackage[sans]{dsfont}').get('mathds').face.family, 'dsss');
  assert.equal(alphabets('\\usepackage[unknown]{dsfont}').get('mathds').face, null);
  assert.equal(alphabets('\\iftrue\\usepackage{dsfont}\\fi').get('mathds').face, null);
});

test('bbold and mathbbol own mathbb according to first successful load', () => {
  assert.equal(alphabets('\\usepackage{bbold}').get('mathbb').face.family, 'bbold');
  assert.equal(alphabets('\\usepackage{bbold}\\usepackage{bbold}').get('mathbb').face.family, 'bbold');
  assert.equal(alphabets('\\usepackage{amssymb}\\usepackage{bbold}').get('mathbb').face.family, 'bbold');
  assert.equal(alphabets('\\usepackage{bbold}\\usepackage{amssymb}').get('mathbb').face.family, 'bbold');
  assert.equal(alphabets('\\usepackage{amsfonts}\\usepackage[bbgreekl]{mathbbol}')
    .get('mathbb').face.family, 'bbold');
  assert.equal(alphabets('\\usepackage{amssymb}').has('mathbb'), false);
  assert.equal(alphabets('{\\usepackage{bbold}}').get('mathbb').face, null);
  assert.equal(alphabets('\\usepackage{amssymb}\\iftrue\\usepackage{bbold}\\fi')
    .get('mathbb').face, null);
});

test('mathbbol declares the six fixed brackets and the optional Greek closure', () => {
  const plain = alphabets('\\usepackage{mathbbol}');
  for (const command of ['Lbrack', 'Rbrack', 'Langle', 'Rangle', 'Lparen', 'Rparen', 'Eins'])
    assert.equal(plain.get(command).owner, 'mathbbol', command);
  for (const command of ['bbalpha', 'bbespilon', 'bbomega']) assert.equal(plain.has(command), false);
  const greek = alphabets('\\usepackage[bbgreekl]{mathbbol}');
  for (const command of ['bbalpha', 'bbespilon', 'bbomega']) {
    assert.equal(greek.get(command).owner, 'mathbbol', command);
    assert.equal(greek.get(command).face, null, command);
  }
  assert.equal(greek.has('bbvarsigma'), false);
  assert.equal(greek.has('bbGamma'), false);
  assert.equal(alphabets('\\usepackage[cspex]{mathbbol}').get('Lbrack').face, null);
});

test('bbm is recorded as a METAFONT/Type 3 provider and never gets a webfont', () => {
  const configuration = scientificPackageConfiguration('\\usepackage{bbm}');
  assert.equal(configuration.providers[0].capability, 'diagnostic');
  assert.equal(configuration.providers[0].diagnostics[0].code, 'metafont-type3-font');
  const bbm = scientificMathAlphabets(configuration);
  for (const command of ['mathbbm', 'mathbbmss', 'mathbbmtt']) {
    assert.equal(bbm.get(command).face, null, command);
    assert.equal(bbm.get(command).owner, 'bbm', command);
  }
  assert.equal(bbm.has('mathbb'), false);
});

test('scientific double-struck packages prevent stock math advances', () => {
  for (const source of ['dsfont', 'bbold', 'mathbbol', 'bbm']) {
    assert.equal(mathFontContract('\\usepackage{' + source + '}', 'xelatex'), null, source);
  }
  const em = 12 * 96 / 72.27;
  const stock = mathFontContract('', 'xelatex');
  assert.ok(xeMathWidth12('x+y', em, stock) > 0);
  for (const formula of ['\\mathbb{A}', '\\mathds{1}', '\\mathbb{R}^n'])
    assert.equal(xeMathWidth12(formula, em, stock), null, formula);
});

test('unverified double-struck formulas stay Raw byte-for-byte beside editable math', () => {
  for (const [preamble, formula] of [
    ['\\usepackage{bbm}', '$\\mathbbm{1}$'],
    ['\\usepackage[bbgreekl]{mathbbol}', '$\\bbalpha$'],
    ['\\usepackage{mathbbol}', '$\\Lbrack x\\Rbrack$'],
    ['\\usepackage{dsfont}', '$\\mathds{b}$'],
    ['\\usepackage{bbold}', '$\\mathbb{A}+1$'],
  ]) {
    const environmentDefinitions = loadEnvironmentDefinitions(preamble);
    const body = '中文 English ' + formula + ' and $x+1$.';
    const [paragraph] = importBlocks(body, {engine: 'xelatex', environmentDefinitions});
    assert.deepEqual(paragraph.content.filter(node => node.type === 'rawInline').map(node => node.attrs.source),
      [formula], formula);
    assert.deepEqual(paragraph.content.filter(node => node.type === 'math').map(node => node.attrs.latex),
      ['x+1'], formula);
    assert.equal(serialize(paragraph).trimEnd(), body, formula);
  }
  const [plain] = importBlocks('$\\mathbb{R}$');
  assert.equal(plain.type, 'paragraph');
  assert.equal(plain.content[0].type, 'math');
});

test('TeX Live 2025 matches the audited double-struck metrics at 10pt', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  const cases = [
    ['\\mathbb{A}', 'bbold10', 'A', 10],
    ['\\mathbb{a}', 'bbold10', 'a', 10],
    ['\\mathbb{1}', 'bbold10', '1', 10],
    ['\\relax\\mathbb{ab}', 'bbold10', 'ab', 10],
    ['\\scriptstyle\\mathbb{A}', 'bbold7', 'A', 7],
    ['\\scriptscriptstyle\\mathbb{A}', 'bbold5', 'A', 5],
    ['\\mathds{1}', 'dsrom10', '1', 10],
    ['\\mathds{A}', 'dsrom10', 'A', 10],
    ['\\mathds{a}', 'dsrom10', 'a', 10],
    ['\\mathds{h}', 'dsrom10', 'h', 10],
    ['\\mathds{k}', 'dsrom10', 'k', 10],
    ['\\scriptstyle\\mathds{A}', 'dsrom8', 'A', 7],
    ['\\scriptscriptstyle\\mathds{A}', 'dsrom8', 'A', 5],
  ];
  const body = cases.map(([latex], index) => '\\setbox0=\\hbox{$' + latex +
    '$}\\typeout{LINEAE-3F3 ' + index + ': \\the\\wd0,\\the\\ht0,\\the\\dp0}\\box0');
  const result = compile('step3-10pt',
    makeDocument(['\\usepackage{dsfont,bbold}', '\\listfiles', '\\tracinglostchars=3'], body));
  assert.equal(result.status, 0, result.stdout);
  const actual = [...result.stdout.matchAll(/^LINEAE-3F3 (\d+): (-?[\d.]+)pt,(-?[\d.]+)pt,(-?[\d.]+)pt/gm)];
  assert.equal(actual.length, cases.length);
  for (const [, index, width, height, depth] of actual) {
    const [latex, face, glyph, size] = cases[Number(index)];
    const expected = glyph === 'ab' ? [box(face, 'a', size)[0] + box(face, 'b', size)[0],
      Math.max(box(face, 'a', size)[1], box(face, 'b', size)[1]),
      Math.max(box(face, 'a', size)[2], box(face, 'b', size)[2])] : box(face, glyph, size);
    for (const [axis, value] of [width, height, depth].map(Number).entries())
      assert.ok(Math.abs(value - expected[axis]) < .0003,
        JSON.stringify({latex, actual: [Number(width), Number(height), Number(depth)], expected}));
  }
  const pdf = fonts('step3-10pt');
  assert.equal(pdf.status, 0, pdf.stderr);
  for (const font of ['dsrom10', 'dsrom8', 'BBOLD10', 'BBOLD7', 'BBOLD5'])
    assert.ok(pdf.stdout.includes(font), font);

  const missing = compile('step3-missing', makeDocument(['\\usepackage{dsfont}', '\\tracinglostchars=3'],
    ['$\\mathds{b}$']));
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /Missing character: There is no b \("62\) in font dsrom10/);
}));

test('TeX Live 2025 maps the 12pt bbold designs onto the reviewed outlines', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  const cases = [
    ['\\mathbb{A}', 'bbold12', 12],
    ['\\scriptstyle\\mathbb{A}', 'bbold8', 8],
    ['\\scriptscriptstyle\\mathbb{A}', 'bbold6', 6],
  ];
  const body = cases.map(([latex], index) => '\\setbox0=\\hbox{$' + latex +
    '$}\\typeout{LINEAE-3F3-12 ' + index + ': \\the\\wd0,\\the\\ht0,\\the\\dp0}\\box0');
  const result = compile('step3-12pt',
    makeDocument(['\\usepackage{bbold}', '\\listfiles'], body)
      .replace('\\documentclass{article}', '\\documentclass[12pt]{article}'));
  assert.equal(result.status, 0, result.stdout);
  const actual = [...result.stdout.matchAll(/^LINEAE-3F3-12 (\d+): ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt/gm)];
  assert.equal(actual.length, cases.length);
  for (const [, index, width, height, depth] of actual) {
    const [, face, size] = cases[Number(index)];
    const expected = box(face, 'A', size);
    for (const [axis, value] of [width, height, depth].map(Number).entries())
      assert.ok(Math.abs(value - expected[axis]) < .0003, JSON.stringify({face, expected, value}));
  }
  const pdf = fonts('step3-12pt');
  assert.equal(pdf.status, 0, pdf.stderr);
  // bbold6/8/12 have no separate Type 1 files here; the map aliases them to
  // the reviewed 5/7/10pt outlines while each design keeps its own TFM.
  for (const font of ['BBOLD10', 'BBOLD7', 'BBOLD5']) assert.ok(pdf.stdout.includes(font), font);
}));

test('TeX Live 2025 exposes mathbbol brackets, Eins and lowercase Greek', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile}) => {
  const greek = [
    ['bbalpha', 'α'], ['bbbeta', 'β'], ['bbgamma', 'γ'], ['bbdelta', 'δ'],
    ['bbespilon', 'ε'], ['bbzeta', 'ζ'], ['bbeta', 'η'], ['bbtheta', 'θ'],
    ['bbiota', 'ι'], ['bbkappa', 'κ'], ['bblambda', 'λ'], ['bbmu', 'μ'],
    ['bbnu', 'ν'], ['bbxi', 'ξ'], ['bbpi', 'π'], ['bbrho', 'ρ'],
    ['bbsigma', 'σ'], ['bbtau', 'τ'], ['bbupsilon', 'υ'], ['bbphi', 'φ'],
    ['bbchi', 'χ'], ['bbpsi', 'ψ'], ['bbomega', 'ω'],
  ];
  const symbols = [['Lbrack', '['], ['Rbrack', ']'], ['Langle', '<'], ['Rangle', '>'],
    ['Lparen', '('], ['Rparen', ')'], ['Eins', '1']];
  const cases = [...greek, ...symbols];
  const body = cases.map(([command], index) => '\\setbox0=\\hbox{$\\' + command +
    '$}\\typeout{LINEAE-3F3-MB ' + index + ': \\the\\wd0,\\the\\ht0,\\the\\dp0}\\box0');
  const result = compile('step3-mathbbol', makeDocument(['\\usepackage[bbgreekl]{mathbbol}'], body));
  assert.equal(result.status, 0, result.stdout);
  const actual = [...result.stdout.matchAll(/^LINEAE-3F3-MB (\d+): ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt/gm)];
  assert.equal(actual.length, cases.length);
  for (const [, index, width, height, depth] of actual) {
    const [, glyph] = cases[Number(index)];
    const expected = box('bbold10', glyph, 10);
    for (const [axis, value] of [width, height, depth].map(Number).entries())
      assert.ok(Math.abs(value - expected[axis]) < .0003, JSON.stringify({glyph, expected, value}));
  }
  const missingOption = compile('step3-mathbbol-plain', makeDocument(['\\usepackage{mathbbol}'],
    ['$\\bbalpha$']));
  assert.notEqual(missingOption.status, 0);
  assert.match(missingOption.stdout, /Undefined control sequence/);
  const unbounded = compile('step3-mathbbol-left', makeDocument(['\\usepackage[bbgreekl]{mathbbol}'],
    ['$\\left\\Lbrack x\\right\\Rbrack$']));
  assert.equal(unbounded.status, 1, unbounded.stdout);
  assert.match(unbounded.stdout, /Missing delimiter/);
}));

test('TeX Live 2025 keeps amsfonts ownership after bbold and records bbm Type 3', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  for (const [index, preamble] of ['\\usepackage{bbold}\\usepackage{amssymb}',
    '\\usepackage{amssymb}\\usepackage{bbold}', '\\usepackage{amsfonts}\\usepackage{bbold}'].entries()) {
    const result = compile('step3-owner-' + index, makeDocument([preamble], ['$\\mathbb{A}$']));
    assert.equal(result.status, 0, result.stdout);
    const pdf = fonts('step3-owner-' + index);
    assert.equal(pdf.status, 0, pdf.stderr);
    assert.match(pdf.stdout, /BBOLD10/);
    assert.doesNotMatch(pdf.stdout, /MSBM10/);
  }
  const defaultMathbb = compile('step3-owner-default',
    makeDocument(['\\usepackage{amssymb}'], ['$\\mathbb{A}$']));
  assert.equal(defaultMathbb.status, 0, defaultMathbb.stdout);
  const defaultPdf = fonts('step3-owner-default');
  assert.equal(defaultPdf.status, 0, defaultPdf.stderr);
  assert.match(defaultPdf.stdout, /MSBM10/);
  assert.doesNotMatch(defaultPdf.stdout, /BBOLD10/);
  const bbm = compile('step3-bbm', makeDocument(['\\usepackage{bbm}'], [
    '\\setbox0=\\hbox{$\\mathbbm{1}$}\\typeout{LINEAE-3F3-BBM: \\the\\wd0,\\the\\ht0,\\the\\dp0}\\box0',
    '\\setbox0=\\hbox{$\\mathbbmss{A}$}\\typeout{LINEAE-3F3-BBMS: \\the\\wd0,\\the\\ht0,\\the\\dp0}\\box0',
    '\\setbox0=\\hbox{$\\mathbbmtt{A}$}\\typeout{LINEAE-3F3-BBMT: \\the\\wd0,\\the\\ht0,\\the\\dp0}\\box0',
  ]));
  assert.equal(bbm.status, 0, bbm.stdout);
  assert.match(bbm.stdout, /LINEAE-3F3-BBM: 6\.02777pt,6\.44444pt,0\.0pt/);
  assert.match(bbm.stdout, /LINEAE-3F3-BBMS: 7\.55559pt,6\.94444pt,0\.0pt/);
  assert.match(bbm.stdout, /LINEAE-3F3-BBMT: 5\.24995pt,6\.11111pt,0\.0pt/);
  const pdf = fonts('step3-bbm');
  assert.equal(pdf.status, 0, pdf.stderr);
  assert.match(pdf.stdout, /Type 3\s+Custom/);
}));
