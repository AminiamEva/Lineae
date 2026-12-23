import assert from 'node:assert/strict';
import test from 'node:test';
import {withXeLaTeXOracle} from './fixtures/xelatex-3f/oracle.mjs';

const makeDocument = (declaration, body) =>
  ['\\documentclass{article}', declaration, '\\begin{document}', body, '\\end{document}', ''].join('\n');

const groups = [
  ['stmaryrd', '\\usepackage{stmaryrd}', ['\\llbracket x\\rrbracket', '\\Yup', '\\shortrightarrow', '\\bigbox']],
  ['mathabx', '\\usepackage{mathabx}', ['\\bigast', '\\diamond', '\\Aries']],
  ['MnSymbol', '\\usepackage{MnSymbol}', ['\\mathcal{A}', '\\sum', '\\int', '\\medsquare']],
  ['yhmath', '\\usepackage{yhmath}', ['\\widetilde{abc}', '\\widering{abc}', '\\wideparen{abc}']],
  ['cmll', '\\usepackage{cmll}', ['\\with', '\\oc', '\\wn']],
  ['esint', '\\usepackage{esint}', ['\\int', '\\oiint', '\\fint', '\\sqint']],
  ['latexsym', '\\usepackage{latexsym}', ['\\mho', '\\Join', '\\Box', '\\leadsto']],
  ['wasysym', '\\usepackage{wasysym}', ['\\phone', '\\male', '\\female', '\\sun']],
  ['braket', '\\usepackage{braket}', ['\\bra{x}', '\\ket{x}', '\\braket{x}', '\\set{x}', '\\Bra{x}']],
  ['colonequals', '\\usepackage{colonequals}', ['\\colonequals', '\\equalscolon', '\\colonapprox', '\\ratio']],
  ['mleftright', '\\usepackage{mleftright}', ['\\mleft(x\\mright)', '\\mleftright']],
  ['extarrows', '\\usepackage{extarrows}', ['\\xlongequal{a}', '\\xlongleftrightarrow{b}']],
  ['cancel', '\\usepackage{cancel}', ['\\cancel{x}', '\\bcancel{x}', '\\xcancel{x}', '\\cancelto{0}{x}']],
  ['old-arrows', '\\usepackage{amsmath}\\usepackage[new]{old-arrows}', ['\\to', '\\varto', '\\longmapsto', '\\varvarinjlim']],
  ['upgreek', '\\usepackage{upgreek}', ['\\upalpha', '\\Upgamma', '\\upvarepsilon']],
  ['sansmath', '\\usepackage{sansmath}', ['\\sansmath x\\unsansmath', '\\mathsfbf{a}']],
  ['relsize', '\\usepackage{relsize}', ['\\relsize{2}x', '\\mathlarger{x}']],
  ['mathdots', '\\usepackage{mathdots}', ['\\iddots', '\\ddots', '\\vdots']],
  ['tensor', '\\usepackage{tensor}', ['\\tensor{T}{^a_b}', '\\indices{^a_b}', '\\nuclide{^{14}_{6}C}']],
  ['scalerel', '\\usepackage{scalerel}', ['\\scaleobj{2}{x}', '\\scalerel*{X}{Y}']],
  ['nicefrac', '\\usepackage{nicefrac}', ['\\nicefrac{1}{2}']],
  ['units', '\\usepackage{units}', ['\\unit{1}{m}', '\\unitfrac{1}{2}{m}']],
  ['polynom', '\\usepackage{polynom}', ['\\polylongdiv{x^2-1}{x-1}', '\\polyhornerscheme[x=1]{x^2-1}']],
  ['faktor', '\\usepackage{amsmath,amssymb}\\usepackage{faktor}', ['\\faktor{a}{b}']],
  ['steinmetz', '\\usepackage{steinmetz}', ['\\phase{30}']],
  ['gensymb', '\\usepackage{amsmath}\\usepackage{gensymb}', ['\\text{\\degree}', '\\text{\\celsius}', '\\text{\\ohm}']],
  ['eurosym', '\\usepackage{amsmath}\\usepackage{eurosym}', ['\\text{\\euro}', '\\EUR{1}']],
  ['hieroglf', '\\usepackage{amsmath}\\usepackage{hieroglf}', ['\\text{\\HA}', '\\text{\\He}']],
  ['dingbat', '\\usepackage{amsmath}\\usepackage{dingbat}', ['\\text{\\eye}', '\\text{\\checkmark}']],
  ['ifsym', '\\usepackage{amsmath}\\usepackage[misc,weather]{ifsym}', ['\\text{\\Telephone}', '\\text{\\Cloud}']],
  ['phaistos', '\\usepackage{amsmath}\\usepackage{phaistos}', ['\\text{\\PHpedestrian}', '\\text{\\PHcat}']],
  ['skull', '\\usepackage{skull}', ['\\skull']],
];

test('TeX Live 2025 compiles each audited scientific provider surface', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  for (const [index, [name, declaration, samples]] of groups.entries()) {
    const body = samples.map((sample, sampleIndex) => '\\setbox0=\\hbox{$' + sample +
      '$}\\typeout{LINEAE-3F-SCI ' + sampleIndex + ': \\the\\wd0,\\the\\ht0,\\the\\dp0}\\box0').join('\n');
    const result = compile('scientific-' + index + '-' + name, makeDocument(declaration, body));
    assert.equal(result.status, 0, name + '\n' + result.stdout);
    const boxes = [...result.stdout.matchAll(/^LINEAE-3F-SCI (\d+): ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt/gm)];
    assert.equal(boxes.length, samples.length, name);
    const pdf = fonts('scientific-' + index + '-' + name);
    assert.equal(pdf.status, 0, name + ' ' + pdf.stderr);
    assert.match(pdf.stdout, /Type 1|CID Type 0/, name);
  }
}));

test('old-arrows and upgreek options swap the real reference faces', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  for (const [option, normal, variant] of [['new', 'OAMathSymbols', 'CMSY'], ['old', 'CMSY', 'OAMathSymbols']]) {
    for (const [label, command, expected, absent] of [
      ['to', '\\to', normal, variant], ['var', '\\varto', variant, normal],
    ]) {
      const source = makeDocument('\\usepackage[' + option + ']{old-arrows}', ['$' + command + '$']);
      const name = 'old-arrows-' + option + '-' + label;
      const result = compile(name, source);
      assert.equal(result.status, 0, result.stdout);
      const pdf = fonts(name);
      assert.equal(pdf.status, 0, pdf.stderr);
      assert.match(pdf.stdout, new RegExp(expected), option + ' ' + label);
      assert.doesNotMatch(pdf.stdout, new RegExp(absent), option + ' ' + label);
    }
  }
  for (const [option, expected] of [['', /EURM/], ['[Symbol]', /StandardSymL/]]) {
    const declaration = '\\usepackage' + (option ? option : '') + '{upgreek}';
    const result = compile('upgreek-' + (option || 'default'),
      makeDocument(declaration, ['$\\upalpha\\Upgamma$']));
    assert.equal(result.status, 0, result.stdout);
    const pdf = fonts('upgreek-' + (option || 'default'));
    assert.equal(pdf.status, 0, pdf.stderr);
    assert.match(pdf.stdout, expected, option);
  }
}));

test('mathenv and autobreak keep their source environments Raw', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile}) => {
  for (const [name, declaration, body] of [
    ['mathenv-spliteqn', '\\usepackage{mathenv}',
      '\\begin{spliteqn}\na = b \\\\\nc = d\n\\end{spliteqn}'],
    ['autobreak', '\\usepackage{amsmath,autobreak}',
      '\\begin{align}\n\\begin{autobreak}\n\\sum_{i=0}^{n} a_i = b_1 + b_2 + b_3\n\\end{autobreak}\n\\end{align}'],
  ]) {
    const result = compile(name, makeDocument(declaration, body));
    assert.equal(result.status, 0, name + '\n' + result.stdout);
  }
}));




test('physics, siunitx, mhchem, hpstatement and rsphrase compile their reference surfaces', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  const cases = [
    ['physics', '\\usepackage{physics}', ['\\qty(1)', '\\pdv{f}{x}', '\\braket{a|b}', '\\vb{v}', '\\abs{x}']],
    ['physics-arrowdel', '\\usepackage[arrowdel]{physics}', ['\\vnabla', '\\grad f', '\\div v', '\\curl v']],
    ['physics-italicdiff', '\\usepackage[italicdiff]{physics}', ['\\dd x', '\\dv{x}{t}', '\\pdv{f}{x}']],
    ['physics-notrig', '\\usepackage[notrig]{physics}', ['\\sin x', '\\qty(1)', '\\pdv{f}{x}']],
    ['mhchem', '\\usepackage[version=4]{mhchem}', ['\\ce{H2O}', '\\ce{A -> B}', '\\ce{SO4^2-}']],
    ['hpstatement', '\\usepackage{hpstatement}', ['\\hpstatement{H200}', '\\hpnumber{H200}']],
    ['hpstatement-date', '\\usepackage[date=2021-01-01]{hpstatement}', ['\\hpstatement{H200}']],
    ['rsphrase', '\\usepackage{rsphrase}', ['\\rsphrase{R1}', '\\rsnumber{R1}']],
  ];
  for (const [index, [name, declaration, samples]] of cases.entries()) {
    const body = samples.map(sample => '\\setbox0=\\hbox{$' + sample +
      '$}\\typeout{LINEAE-3F-SCI1819: \\the\\wd0}\\box0').join('\n');
    const result = compile('science-' + index + '-' + name, makeDocument(declaration, body));
    assert.equal(result.status, 0, name + '\n' + result.stdout);
    assert.equal([...result.stdout.matchAll(/^LINEAE-3F-SCI1819:/gm)].length, samples.length, name);
  }
  const siunitxOptions = [
    ['\\usepackage{siunitx}', ['\\num{1234}', '\\qty{1}{m}', '\\SI{1}{m}']],
    ['\\usepackage[locale=DE]{siunitx}', ['\\num{1234,5}', '\\qty{1}{m}']],
    ['\\usepackage[binary-units,group-separator={,}]{siunitx}', ['\\num{1234}']],
    ['\\usepackage[binary-units=true,detect-weight=true, detect-family=true]{siunitx}', ['\\num{1.2}']],
    ['\\usepackage[locale=DE,group-minimum-digits={3}]{siunitx}', ['\\num{1234}']],
  ];
  for (const [index, [declaration, samples]] of siunitxOptions.entries()) {
    const body = samples.map(sample => '$' + sample + '$').join('\\par\n');
    const result = compile('siunitx-' + index, makeDocument(declaration, body));
    assert.equal(result.status, 0, declaration + '\n' + result.stdout);
  }
  const binary = compile('siunitx-binary', makeDocument('\\usepackage[binary-units=true]{siunitx}',
    ['$\\byte$']));
  assert.equal(binary.status, 1);
  assert.match(binary.stdout, /Option "binary-units" has been removed/);
  const obsolete = compile('siunitx-obsolete', makeDocument('\\usepackage[locale=DE,per=slash]{siunitx}',
    ['$\\num{1.23}$']));
  assert.equal(obsolete.status, 1);
  assert.match(obsolete.stdout, /Unknown option 'per'/);
}));
