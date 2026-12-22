import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {importBlock, importBlocks} from '../apps/web/latex/blocks.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {prepareSourceTransaction, sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {getTypesettingProfile} from '../apps/web/src/typesetting/engine-profile.mjs';
import {mathFontContract, xeMathWidth12} from '../apps/web/src/typesetting/font-measurement.mjs';
import {scientificMathAlphabets} from '../apps/web/latex/math-symbols.mjs';
import {replaceXeAlphabetArgument, verifiedXeAlphabet} from '../apps/web/latex/xe-alphabet-fonts.mjs';
import {withXeLaTeXOracle} from './fixtures/xelatex-3f/oracle.mjs';

const {scientificPackageConfiguration: configuration} = getTypesettingProfile('xelatex');
const matrix = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3f/acceptance.json', import.meta.url)));
const makeDocument = (preamble, body, eol = '\n') =>
  ['\\documentclass{article}', ...preamble, '\\begin{document}', ...body, '\\end{document}', ''].join(eol);

test('XeLaTeX bold arguments preserve outer groups and reject unfinished input', () => {
  const incomplete = '\\bm{' + ' '.repeat(16000) + 'x';
  assert.equal(verifiedXeAlphabet(incomplete, '\\documentclass{article}\\usepackage{bm}'), null);
  assert.equal(replaceXeAlphabetArgument('x_{y_{\\mathscr{ A }}}', 'B'), 'x_{y_{\\mathscr{ B }}}');
  assert.equal(replaceXeAlphabetArgument('\\bm{\\sum_{i}^{n}}', '\\sum_{j}^{n}'), '\\bm{\\sum_{j}^{n}}');
  assert.equal(replaceXeAlphabetArgument('\\bm\\alpha', 'B'), '\\bm B');
});

test('3F package fixture retains every original option and preamble span on export', () => {
  assert.equal(matrix.packages.length, 70);
  assert.equal(matrix.environments.length, 13);
  assert.equal(new Set(matrix.packages.map(row => row.id)).size, 70);
  assert.equal(new Set(matrix.environments.map(row => row.id)).size, 13);
  for (const {id, name, optionsRaw} of matrix.packages) {
    const declaration = '\\usepackage' + (optionsRaw === null ? '' : '[' + optionsRaw + ']') + '{' + name + '}';
    const body = 'English 中文 English 中文 $x_2+1$.\r\n';
    const source = makeDocument([declaration], [body.slice(0, -2)], '\r\n');
    const parts = parseDocument(source);
    const [provider] = configuration(parts.start).providers;
    assert.equal(provider?.name, name, id);
    assert.equal(provider.optionsRaw, optionsRaw, id);
    assert.equal(source.slice(provider.from, provider.to), declaration, id);
    assert.equal(exportDocument(parts, body), source, id);
  }
});

test('3F environment names alone are insufficient to assign a structured editor node', () => {
  for (const {id, name} of matrix.environments) {
    const body = '\\begin{' + name + '}\r\nEnglish 中文 $x_2+1$.\r\n\\end{' + name + '}';
    const block = importBlock(body);
    assert.equal(block.type, 'raw', id);
    assert.equal(serialize(block), body, id);
  }
});

test('unsupported XeLaTeX science formulas keep their own bytes and leave adjacent formulas editable', () => {
  const environmentDefinitions = loadEnvironmentDefinitions('\\usepackage{mathrsfs,siunitx}');
  const xe = {engine: 'xelatex', environmentDefinitions};
  const body = '中文 English $\\mathscr{A}$ and $x+1$ with \\(\\mathcal{A}\\).';
  const [paragraph] = importBlocks(body, xe);
  assert.deepEqual(paragraph.content.filter(node => node.type === 'rawInline').map(node => node.attrs.source),
    ['$\\mathscr{A}$']);
  assert.deepEqual(paragraph.content.filter(node => node.type === 'math').map(node => node.attrs.latex),
    ['x+1', '\\mathcal{A}']);
  assert.equal(serialize(paragraph).trimEnd(), body);
  const source = makeDocument(['\\usepackage{mathrsfs,siunitx}'], [body]);
  const document = {type: 'doc', content: [paragraph]};
  const edited = structuredClone(document);
  edited.content[0].content.find(node => node.type === 'math').attrs.latex = 'x+12';
  assert.equal(prepareSourceTransaction(sourceProjection(source, document), edited)?.draft,
    source.replace('$x+1$', '$x+12$'));
  for (const source of [
    '\\[\\num{1.23}\\]', '$$\\mathscr{A}$$',
    '\\begin{equation}\\mathscr{A}\\end{equation}',
    '\\begin{align}x&=\\mathscr{A}\\end{align}',
  ]) {
    const [raw] = importBlocks(source, xe);
    assert.equal(raw.type, 'raw');
    assert.equal(serialize(raw), source);
  }
  for (const engine of ['lualatex', 'pdflatex']) {
    const [other] = importBlocks(body, {engine, environmentDefinitions});
    assert.equal(other.content.filter(node => node.type === 'math').length, 3);
  }
});

test('3F package loads keep exact case and leave grouped, conditional and body declarations ineffective', () => {
  const source = [
    '% \\usepackage{mathrsfs}',
    '\\usepackage{Mnsymbol,MnSymbol}',
    '{\\usepackage{calrsfs}}',
    '\\iftrue\\usepackage{mathe}\\fi',
    '\\usepackage[binary-units = true,group-separator={,}]{siunitx}',
    '\\usepackage[locale=DE]{siunitx}',
    '\\begin{document}\\usepackage{dutchcal}',
  ].join('\n');
  const result = configuration(source);
  assert.deepEqual(result.providers.map(entry => entry.name), ['MnSymbol', 'siunitx']);
  assert.deepEqual(result.ignoredDeclarations.map(entry => [entry.name, entry.scope]),
    [['calrsfs', 'group'], ['mathe', 'conditional']]);
  assert.equal(result.providers[1].referenceVersion, '3.4.6');
  assert.deepEqual(result.providers[1].effectiveOptions.map(option => option.raw),
    ['binary-units = true', 'group-separator={,}']);
  assert.deepEqual(result.optionClashes.map(repeat => repeat.addedOptions[0].raw), ['locale=DE']);
  assert.equal(getTypesettingProfile('lualatex').scientificPackageConfiguration, undefined);
  assert.equal(getTypesettingProfile('pdflatex').scientificPackageConfiguration, undefined);
});

const alias = '\\usepackage[cal=boondoxo]{mathalfa}';
const direct = '\\usepackage[scr=boondox]{mathalpha}';

test('mathalfa forwards the first load to mathalpha without merging the second load', () => {
  const forward = configuration(alias + '\n' + direct);
  assert.deepEqual(forward.providers.map(entry => entry.name), ['mathalfa', 'mathalpha']);
  assert.equal(forward.mathalpha.owner.name, 'mathalfa');
  assert.equal(forward.mathalpha.referenceVersion, '1.145');
  assert.deepEqual(forward.mathalpha.effectiveOptions.map(option => option.raw), ['cal=boondoxo']);
  assert.deepEqual(forward.optionClashes.map(repeat => repeat.addedOptions[0].raw), ['scr=boondox']);

  const reverse = configuration(direct + '\n' + alias);
  assert.equal(reverse.mathalpha.owner.name, 'mathalpha');
  assert.deepEqual(reverse.mathalpha.effectiveOptions.map(option => option.raw), ['scr=boondox']);
  assert.deepEqual(reverse.optionClashes, []);
  assert.deepEqual(configuration(alias + '\n\\usepackage[cal=boondoxo]{mathalpha}').optionClashes, []);
  assert.equal(configuration('\\iftrue' + alias + '\\fi\n' + direct).mathalpha.effectiveOptions, null);
  assert.equal(configuration('\\usepackage[cal=\\macro]{mathalfa}\n' + direct).mathalpha.effectiveOptions, null);
  assert.deepEqual(configuration('\\usepackage[cal = boondoxo]{mathalfa}\n'
    + '\\usepackage[cal=boondoxo]{mathalpha}').optionClashes, []);
});

test('the native option register is distinct from the options already executed', () => {
  const setOptions = '\\PassOptionsToPackage{cal=boondoxo}{mathalpha}';
  const first = '\\usepackage{mathalpha}';
  const repeat = '\\usepackage[cal=boondoxo]{mathalpha}';
  const early = configuration([setOptions, first, repeat].join('\n'));
  const late = configuration([first, setOptions, repeat].join('\n'));
  assert.deepEqual(early.mathalpha.effectiveOptions.map(option => option.raw), ['cal=boondoxo']);
  assert.deepEqual(late.mathalpha.effectiveOptions, []);
  assert.deepEqual(early.optionClashes, []);
  assert.deepEqual(late.optionClashes, []);

  const targetPass = '\\PassOptionsToPackage{scr=boondox}{mathalpha}';
  const wrapperPass = '\\PassOptionsToPackage{scr=boondox}{mathalfa}';
  assert.deepEqual(configuration([targetPass, alias].join('\n')).mathalpha.effectiveOptions.map(o => o.raw),
    ['cal=boondoxo']);
  assert.deepEqual(configuration([wrapperPass, alias].join('\n')).mathalpha.effectiveOptions.map(o => o.raw),
    ['scr=boondox', 'cal=boondoxo']);
  assert.deepEqual(configuration([direct, alias, direct].join('\n')).optionClashes.map(clash => clash.name),
    ['mathalpha']);
});

test('a release selector stays attached to the exact package load', () => {
  const line = '\\usepackage[binary-units]{siunitx}[ =v2 ]';
  const [provider] = configuration(line).providers;
  assert.equal(provider.release, ' =v2 ');
  assert.equal(line.slice(provider.from, provider.to), line);
  assert.equal(provider.referenceVersion, '2.8e');
  assert.equal(provider.capability, 'raw');
  assert.deepEqual(provider.diagnostics, []);
  for (const [requested, expected] of [['=2020-01-01', '2.8e'], ['=2023-01-01', '3.4.6'], ['=2008-01-01', null]]) {
    assert.equal(configuration('\\usepackage{siunitx}[' + requested + ']').providers[0].referenceVersion, expected);
  }
  const [unknown] = configuration('\\usepackage{siunitx}[=missing]').providers;
  assert.equal(unknown.referenceVersion, null);
  assert.equal(unknown.capability, 'diagnostic');
  const [obsolete] = configuration('\\usepackage[locale=DE,per=slash]{siunitx}').providers;
  assert.equal(obsolete.capability, 'diagnostic');
  assert.equal(obsolete.diagnostics[0].code, 'siunitx-unknown-option');
  const [removed] = configuration('\\usepackage[binary-units]{siunitx}').providers;
  assert.equal(removed.capability, 'raw');
  assert.equal(removed.diagnostics[0].severity, 'warning');
  for (const name of ['mathe', 'pbsifont']) {
    assert.equal(configuration('\\usepackage{' + name + '}').providers[0].projectOwned, true);
  }
});

test('units owns an indirect nicefrac load and forwards its non-spacing options', () => {
  const result = configuration('\\usepackage[loose,ugly]{units}\n\\usepackage[ugly]{nicefrac}');
  assert.deepEqual(result.declarations.map(load => load.name), ['units', 'nicefrac']);
  const [dependency] = result.dependencies;
  assert.equal(dependency.name, 'nicefrac');
  assert.equal(dependency.owner.name, 'units');
  assert.deepEqual(dependency.effectiveOptions.map(option => option.raw), ['ugly']);
  assert.deepEqual(result.optionClashes, []);
  const late = configuration('\\usepackage{nicefrac}\n\\usepackage[ugly]{units}\n\\usepackage[ugly]{nicefrac}');
  assert.deepEqual(late.providers[0].effectiveOptions, []);
  assert.deepEqual(late.optionClashes, []);
  assert.equal(configuration('\\usepackage{units}\n\\usepackage[ugly]{nicefrac}').optionClashes[0].name, 'nicefrac');
});

test('XeLaTeX refuses stock math advances when a scientific package can replace standard glyphs', () => {
  const em = 12 * 96 / 72.27;
  assert.ok(xeMathWidth12('x+y', em, mathFontContract('', 'xelatex')) > 0);
  assert.equal(mathFontContract('\\usepackage{mathrsfs}', 'xelatex'), null);
  const preamble = '\\usepackage{mathabx}';
  const contract = mathFontContract(preamble, 'xelatex');
  assert.equal(contract.status, 'unresolved');
  assert.equal(xeMathWidth12('x+y', em, contract), null);
  assert.equal(mathFontContract(preamble, 'lualatex'), null);
  assert.equal(mathFontContract(preamble, 'pdflatex'), null);
});

test('script and calligraphic commands use separate XeLaTeX package owners and scales', () => {
  const alphabets = source => scientificMathAlphabets(configuration(source));
  const rsfs = alphabets('\\usepackage{mathrsfs}');
  assert.equal(rsfs.get('mathscr').face.family, 'rsfs');
  assert.equal(rsfs.has('mathcal'), false);
  assert.equal(alphabets('\\usepackage{calrsfs}').get('mathcal').face.family, 'rsfs');
  assert.equal(alphabets('\\usepackage{dutchcal}').get('mathbcal').face.bold, 'dutchcal-b');
  assert.equal(alphabets('\\usepackage{bm}').get('boldsymbol').owner, 'bm');

  const alpha = alphabets('\\usepackage[cal=zapfc, calscaled=1.15, scr=boondox]{mathalpha}');
  assert.equal(alpha.get('mathcal').face.regular, 'urwchancal');
  assert.equal(alpha.get('mathcal').scale, 1.15);
  assert.equal(alpha.get('mathbfcal').face, null);
  assert.equal(alpha.get('mathscr').face.family, 'BOONDOX-scr');
  assert.equal(alpha.get('mathscr').scale, 1);
  assert.equal(alpha.get('mathbfscr').series, 'bold');
  assert.equal(alpha.has('mathbscr'), false);

  const boondoxo = alphabets('\\usepackage[cal=boondoxo]{mathalfa}');
  assert.equal(boondoxo.get('mathbfcal').face.bold, 'BOONDOX-b-calo');
  assert.equal(boondoxo.has('mathbcal'), false);
  const fileOrder = ['\\usepackage[scr=boondox]{mathalfa}', '\\usepackage{mathrsfs}'];
  assert.equal(alphabets(fileOrder.join('\n')).get('mathscr').owner, 'mathrsfs');
  assert.equal(alphabets(fileOrder.reverse().join('\n')).get('mathscr').owner, 'mathalfa');
});

test('TeX Live 2025 oracle distinguishes script and calligraphic fonts and reproduces the option clash', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => {
  withXeLaTeXOracle(({compile, fonts}) => {
    const cal = '\\setbox0=\\hbox{$\\mathcal{A}$}\\typeout{LINEAE-CAL: \\the\\wd0}\\copy0';
    const scr = '\\setbox0=\\hbox{$\\mathscr{A}$}\\typeout{LINEAE-SCR: \\the\\wd0}\\copy0';
    const run = (name, packages, body) => compile(name, makeDocument(['\\listfiles', ...packages], body));
    const metrics = [
      ['base', [], [cal], /LINEAE-CAL: 7\.98471pt/, /CMSY10/],
      ['rsfs', ['\\usepackage{mathrsfs}'], [cal, scr], /LINEAE-SCR: 10\.31778pt/, /rsfs10/],
      ['calrsfs', ['\\usepackage{calrsfs}'], [cal], /LINEAE-CAL: 10\.31778pt/, /rsfs10/],
      ['alpha', ['\\usepackage[cal=zapfc, calscaled=1.15, scr=boondox]{mathalpha}'],
        [cal, scr], /LINEAE-CAL: 8\.72844pt[\s\S]*LINEAE-SCR: 8\.98999pt/,
        /URWChanceryL-MediItal[\s\S]*BoondoxCalligraphic-Regular/],
    ];
    for (const [name, packages, math, advances, expectedFonts] of metrics) {
      const result = run(name, packages, math);
      assert.equal(result.status, 0, result.stdout);
      assert.match(result.stdout, advances);
      if (name === 'rsfs') assert.match(result.stdout, /LINEAE-CAL: 7\.98471pt/);
      const pdf = fonts(name);
      assert.equal(pdf.status, 0, pdf.stderr);
      assert.match(pdf.stdout, expectedFonts);
    }
    const alphabetPairs = [
      ['mathscr', scr, '\\usepackage{mathrsfs}', '\\usepackage[scr=boondox]{mathalfa}',
        ['rsfs', '10.31778', 'rsfs10'], ['BOONDOX-scr', '8.98999', 'BoondoxCalligraphic-Regular']],
      ['mathcal', cal, '\\usepackage{calrsfs}', '\\usepackage{dutchcal}',
        ['rsfs', '10.31778', 'rsfs10'], ['dutchcal', '9.93997', 'DutchCalligraphic-Regular']],
      ['mathcal', cal, '\\usepackage{calrsfs}', '\\usepackage[cal=boondoxo]{mathalfa}',
        ['rsfs', '10.31778', 'rsfs10'], ['BOONDOX-calo', '7.59999', 'BoondoxCalligraphic-Regular']],
    ];
    for (const [index, [command, body, first, second, firstFace, secondFace]] of alphabetPairs.entries()) {
      for (const [order, lastFace] of [[[first, second], secondFace], [[second, first], firstFace]]) {
        const [family, advance, pdfFont] = lastFace;
        const name = 'alphabet-order-' + index + '-' + family;
        const result = run(name, order, [body]);
        assert.equal(result.status, 0, result.stdout);
        assert.ok(result.stdout.includes('LINEAE-' + command.slice(4).toUpperCase() + ': ' + advance + 'pt'));
        const pdf = fonts(name);
        assert.equal(pdf.status, 0, pdf.stderr);
        assert.ok(pdf.stdout.includes(pdfFont), pdf.stdout);
        assert.equal(scientificMathAlphabets(configuration(order.join('\n'))).get(command).face.family, family);
      }
    }
    const unscaled = run('alpha-unscaled', ['\\usepackage[cal=zapfc, scr=boondox]{mathalpha}'], [cal, scr]);
    assert.equal(unscaled.status, 0, unscaled.stdout);
    const unscaledCal = Number(/LINEAE-CAL: ([\d.]+)pt/.exec(unscaled.stdout)?.[1]);
    assert.ok(Math.abs(1.15 * unscaledCal - 8.72844) < .0003, unscaled.stdout);
    assert.match(unscaled.stdout, /LINEAE-SCR: 8\.98999pt/);
    const forward = run('forward', [alias, direct], [cal]);
    assert.equal(forward.status, 1);
    assert.match(forward.stdout, /Option clash for package mathalpha/);
    const reverse = run('reverse', [direct, alias], [cal, scr]);
    assert.equal(reverse.status, 0, reverse.stdout);

    const siunitx = run('siunitx', ['\\usepackage[binary-units=true]{siunitx}'], ['\\num{1.23}']);
    assert.equal(siunitx.status, 0, siunitx.stdout);
    assert.match(siunitx.stdout, /Option "binary-units" has been removed/);
    assert.match(siunitx.stdout, /siunitx\.sty\s+2025-02-27 v3\.4\.6/);
    const obsoleteSyntax = run('obsolete', ['\\usepackage[locale=DE,per=slash]{siunitx}'], ['\\num{1.23}']);
    assert.equal(obsoleteSyntax.status, 1);
    assert.match(obsoleteSyntax.stdout, /Unknown option 'per' for package siunitx/);
    const v2 = run('siunitx-v2', ['\\usepackage[binary-units]{siunitx}[=v2]'], ['\\num{1.23}']);
    assert.equal(v2.status, 0, v2.stdout);
    assert.match(v2.stdout, /siunitx\.sty\s+2021-04-17 v2\.8e/);

    for (const [name, preamble, advance] of [
      ['pass-early', ['\\PassOptionsToPackage{cal=boondoxo}{mathalpha}', '\\usepackage{mathalpha}'], '7.59999pt'],
      ['pass-late', ['\\usepackage{mathalpha}', '\\PassOptionsToPackage{cal=boondoxo}{mathalpha}'], '7.98471pt'],
    ]) {
      const result = run(name, [...preamble, '\\usepackage[cal=boondoxo]{mathalpha}'], [cal]);
      assert.equal(result.status, 0, result.stdout);
      assert.ok(result.stdout.includes('LINEAE-CAL: ' + advance), result.stdout);
    }
    const repeatAfterWrapper = run('repeat-after-wrapper', [direct, alias, direct], [cal]);
    assert.equal(repeatAfterWrapper.status, 1);
    assert.match(repeatAfterWrapper.stdout, /Option clash for package mathalpha/);

    const fraction = '\\setbox0=\\hbox{\\nicefrac{1}{2}}\\typeout{LINEAE-NICEFRAC: \\the\\wd0}\\copy0';
    const unitsForward = run('units-forward', ['\\usepackage[ugly]{units}', '\\usepackage[ugly]{nicefrac}'], [fraction]);
    assert.equal(unitsForward.status, 0, unitsForward.stdout);
    assert.match(unitsForward.stdout, /LINEAE-NICEFRAC: 15\.0pt/);
    const unitsLate = run('units-late', ['\\usepackage{nicefrac}', '\\usepackage[ugly]{units}',
      '\\usepackage[ugly]{nicefrac}'], [fraction]);
    assert.equal(unitsLate.status, 0, unitsLate.stdout);
    assert.match(unitsLate.stdout, /LINEAE-NICEFRAC: 11\.29938pt/);
  });
});

test('the shared oracle collects font, box and page evidence for a mixed-language specimen', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts, bounds, outlines}) => {
  const source = readFileSync(new URL('./fixtures/xelatex-3f/metrics.tex', import.meta.url), 'utf8');
  const {status, stdout, log} = compile('metrics', source);
  assert.equal(status, 0, stdout);
  const boxes = new Map(Array.from(log.matchAll(/^LINEAE-BOX ([a-z-]+): ([\d.]+)pt, ([\d.]+)pt, ([\d.]+)pt/gm),
    ([, name, ...dimensions]) => [name, dimensions.map(Number)]));
  assert.equal(boxes.size, 8);
  assert.ok(boxes.get('script')[0] > boxes.get('scriptscript')[0]);
  assert.ok(boxes.get('large-delimiter')[1] > boxes.get('delimiter')[1]);
  assert.ok(boxes.get('fraction')[2] > 0);
  for (const metric of ['AXIS', 'RULE', 'ITALIC']) {
    assert.ok(Number(new RegExp('LINEAE-' + metric + ': ([\\d.]+)pt').exec(log)?.[1]) > 0, metric);
  }
  const pdfFonts = fonts('metrics');
  assert.equal(pdfFonts.status, 0, pdfFonts.stderr);
  // ursfs.fd selects rsfs10 at 8pt and rsfs5 at 6pt in this 12pt document.
  for (const name of ['FandolSong', 'rsfs10', 'rsfs5']) assert.ok(pdfFonts.stdout.includes(name), name);
  assert.doesNotMatch(pdfFonts.stdout, /rsfs7/);
  const smaller = compile('metrics10', source.replace('[12pt]', '[10pt]'));
  assert.equal(smaller.status, 0, smaller.stdout);
  assert.match(fonts('metrics10').stdout, /rsfs7/);
  const coordinates = bounds('metrics');
  assert.equal(coordinates.status, 0, coordinates.stderr);
  assert.match(coordinates.stdout, /<page width="[\d.]+" height="[\d.]+">/);
  assert.match(coordinates.stdout, /<word xMin="[\d.]+" yMin="[\d.]+" xMax="[\d.]+" yMax="[\d.]+">English<\/word>/);
  const vectors = outlines('metrics');
  assert.equal(vectors.status, 0, vectors.stderr);
  assert.match(vectors.stdout, /<symbol[^>]*id="glyph[\d-]+">[\s\S]*?<path[^>]* d="M [^"]+">?/);
  assert.match(vectors.stdout, /<use xlink:href="#glyph[\d-]+" x="[\d.]+" y="[\d.]+"/);
}));

test('XeLaTeX bold letter scripts distinguish authored inner and outer attachments', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile}) => {
  const cases = [
    ['\\bm{x_i}', 10.36436, 4.44444, 1.49998],
    ['\\bm{x}_i', 9.91956, 4.44444, 1.49998],
    ['\\bm{x^i}', 10.36436, 8.49002, 0],
    ['\\bm{x}^i', 9.91956, 8.26085, 0],
    ['\\bm{x_i^j}', 11.17639, 9.66663, 3.01659],
    ['\\bm{x}_i^j', 10.80383, 9.43745, 2.78741],
    ['\\bm{\\alpha_2^i}', 12.637, 8.49002, 2.4821],
    ['\\bm{v_0^2}', 11.06755, 8.14003, 2.4821],
    ['\\bm{v_2}', 10.69717, 4.44444, 1.49998],
    ['\\bm{v}_2', 10.15276, 4.44444, 1.49998],
    ['\\bm{v^2}', 11.06755, 8.14003, 0],
  ];
  const body = cases.map(([latex]) => '\\setbox0=\\hbox{$' + latex +
    '$}\\typeout{LINEAE-SCRIPTED: \\the\\wd0,\\the\\ht0,\\the\\dp0}');
  const result = compile('bold-letter-scripts', makeDocument(['\\usepackage{bm}'], body));
  assert.equal(result.status, 0, result.stdout);
  const dimensions = [...result.stdout.matchAll(/^LINEAE-SCRIPTED: ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt/gm)];
  assert.deepEqual(dimensions.map(([, ...box]) => box.map(Number)), cases.map(([, ...box]) => box));
}));

test('XeLaTeX gives AMS scripts optical operators and honors the owner of boldsymbol', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  const metrics = JSON.parse(readFileSync(new URL('../apps/web/assets/fonts/xe-alphabets/metrics.json', import.meta.url)));
  for (const [name, packages, ownsBoldsymbol, optical] of [
    ['ams-before', ['amsmath', 'bm'], true, true],
    ['ams-after', ['bm', 'amsmath'], false, true],
    ['ams-symbols', ['bm', 'amssymb'], true, true],
    ['ams-bold-after', ['bm', 'amsbsy'], false, false],
    ['mathtools-before', ['mathtools', 'graphicx', 'xcolor', 'hyperref', 'booktabs', 'amsthm', 'bm'], true, true],
    ['mathtools-after', ['bm', 'mathtools'], false, true],
    ['script-companions', ['mathrsfs', 'calrsfs', 'dutchcal', 'bm'], true, false],
  ]) {
    const body = ['\\ifx\\boldsymbol\\bm\\typeout{LINEAE-BM-OWNER}\\fi'];
    const dimensions = [];
    for (const [style, size] of [['script', 7], ['scriptscript', 5]]) {
      const {commands, glyphs} = metrics[optical ? 'cmex7-pmb-script' : 'cmex-pmb-' + style];
      for (const [command, glyph] of Object.entries(commands)) {
        const [depth, height, , width] = glyphs[glyph];
        dimensions.push([width * size, height * size, depth * size]);
        body.push('\\setbox0=\\hbox{$\\' + style + 'style\\bm{\\' + command +
          '}$}\\typeout{LINEAE-AMS-OP: \\the\\wd0,\\the\\ht0,\\the\\dp0}\\copy0');
      }
    }
    body.push(
      '\\setbox0=\\hbox{$x\\bm{\\mapsto}y$}\\typeout{LINEAE-AMS-MAP: \\the\\wd0}\\copy0',
      '\\setbox0=\\hbox{$\\boldsymbol{\\sum}_{i}^{n}$}\\typeout{LINEAE-AMS-SUM: \\the\\wd0}\\copy0',
      '\\setbox0=\\hbox{$\\scriptstyle\\bm{\\lgroup x\\rgroup}$}\\typeout{LINEAE-AMS-GROUP: \\the\\wd0,\\the\\dp0}\\copy0',
    );
    const result = compile(name, makeDocument(packages.map(pkg => '\\usepackage{' + pkg + '}'), body));
    assert.equal(result.status, 0, result.stdout);
    assert.equal(result.stdout.includes('LINEAE-BM-OWNER'), ownsBoldsymbol, name);
    assert.match(result.stdout, /LINEAE-AMS-MAP: 28\.03223pt/);
    assert.ok(result.stdout.includes('LINEAE-AMS-SUM: ' + (ownsBoldsymbol ? '16.44331pt' : '15.99892pt')));
    assert.ok(result.stdout.includes('LINEAE-AMS-GROUP: ' + (optical ? '19.38408pt,6.30006pt' : '22.93962pt,9.00009pt')));
    const actual = [...result.stdout.matchAll(/^LINEAE-AMS-OP: ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt/gm)];
    assert.equal(actual.length, dimensions.length);
    for (const [index, [, ...box]] of actual.entries()) {
      assert.ok(box.every((value, i) => Math.abs(Number(value) - dimensions[index][i]) < .0003),
        JSON.stringify({name, index, box, expected: dimensions[index]}));
    }
    const pdf = fonts(name);
    assert.equal(pdf.status, 0, pdf.stderr);
    assert.match(pdf.stdout, optical ? /CMEX7/ : /CMEX10/);
  }
}));

test('XeLaTeX places fixed bold accents using their own face and the nucleus skew', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile}) => {
  const data = JSON.parse(readFileSync(new URL('../apps/web/assets/fonts/xe-alphabets/metrics.json', import.meta.url)));
  const cases = [
    ['', 'hat', 'x', 'x', 10],
    ['', 'vec', 'v', 'v', 10],
    ['', 'bar', '\\alpha', 'α', 10],
    ['', 'tilde', 'A', 'A', 10],
    ...[['\\displaystyle', 10], ['\\scriptstyle', 7], ['\\scriptscriptstyle', 5]].flatMap(([style, size]) =>
      [...Object.keys(data['cmbx' + size].accents), 'vec'].map(accent => [style, accent, 'x', 'x', size])),
  ];
  const body = ['\\tracingoutput=1\\showboxbreadth=99\\showboxdepth=99'];
  const dimensions = [];
  const shifts = [];
  for (const [style, accent, texBase, base, size] of cases) {
    const baseFace = data['cmmib' + size];
    const accentFace = data[(accent === 'vec' ? 'cmmib' : 'cmbx') + size];
    const [depth, height, italic, width] = baseFace.glyphs[base];
    const [, accentHeight, accentItalic, accentWidth] = accentFace.glyphs[accentFace.accents[accent]];
    const overlap = Math.min(height, accentFace.accentXHeight);
    dimensions.push([(width + italic) * size, (height + Math.max(0, accentHeight - overlap)) * size, depth * size]);
    const skew = baseFace.accentSkew[base] ?? 0;
    shifts.push(((width + italic - accentWidth - accentItalic) / 2 + skew) * size);
    const latex = style + '\\bm{\\' + accent + '{' + texBase + '}}';
    body.push('\\setbox0=\\hbox{$' + latex + '$}' +
      '\\typeout{LINEAE-ACCENT: \\the\\wd0,\\the\\ht0,\\the\\dp0}\\shipout\\copy0');
  }
  const {status, stdout, log} = compile('bold-accents', makeDocument(['\\usepackage{bm}'], body));
  assert.equal(status, 0, stdout);
  const actual = [...stdout.matchAll(/^LINEAE-ACCENT: ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt/gm)];
  const tracedBoxes = log.split(/^LINEAE-ACCENT: .+$/m).slice(1);
  assert.equal(actual.length, dimensions.length);
  for (const [index, [, ...box]] of actual.entries()) {
    assert.ok(box.every((value, i) => Math.abs(Number(value) - dimensions[index][i]) < .0003),
      JSON.stringify({index, box, expected: dimensions[index]}));
    const shift = Number(/^\.\.\\hbox.*shifted (-?[\d.]+)/m.exec(tracedBoxes[index])?.[1] ?? '0');
    assert.ok(Math.abs(shift - shifts[index]) < .0002, JSON.stringify({case: cases[index], shift, expected: shifts[index]}));
  }
}));

test('XeLaTeX preserves the atom class of fixed bold delimiters', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile}) => {
  const cases = [
    ['x\\bm{\\langle}y', 15.44907],
    ['x\\bm{\\rangle}y', 15.44907],
    ['\\bm{\\langle x\\rangle}', 15.53467],
    ['\\bm{\\{x\\}}', 18.09021],
    ['x\\bm{\\vert}y', 14.1713],
    ['x\\bm|y', 14.1713],
    ['x\\bm{\\mid}y', 19.72672],
    ['x\\bm\\uparrow y', 22.28226],
    ['x\\bm{\\|}y', 16.72684],
    ['x\\bm{\\lgroup}y', 19.86577],
    ['x\\bm{\\rmoustache}y', 15.47691],
    ['\\scriptstyle\\bm{\\lgroup x\\rgroup}', 22.93962],
    ['\\scriptscriptstyle\\bm{\\lmoustache x\\rmoustache}', 13.32993],
  ];
  const body = cases.map(([latex]) => '\\setbox0=\\hbox{$' + latex +
    '$}\\typeout{LINEAE-DELIMITER: \\the\\wd0}');
  const result = compile('bold-delimiters', makeDocument(['\\usepackage{bm}'], body));
  assert.equal(result.status, 0, result.stdout);
  const advances = [...result.stdout.matchAll(/^LINEAE-DELIMITER: ([\d.]+)pt/gm)];
  assert.deepEqual(advances.map(([, value]) => Number(value)), cases.map(([, width]) => width));
}));

test('XeLaTeX expands document-owned bold wrappers before choosing fonts and accents', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  const definitions = ['\\usepackage{bm}', '\\newcommand{\\myBold}[1]{\\bm{#1}}',
    '\\newcommand{\\myVector}[1]{\\vec{\\myBold{#1}}}'];
  const probes = ['x', '\\bm{x}', '\\myBold{x}', '\\myVector{x}'];
  const body = probes.map(latex => '\\setbox0=\\hbox{$' + latex +
    '$}\\typeout{LINEAE-WRAP: \\the\\wd0,\\the\\ht0}\\copy0');
  const {status, stdout} = compile('bold-wrappers', makeDocument(definitions, body));
  assert.equal(status, 0, stdout);
  const boxes = [...stdout.matchAll(/^LINEAE-WRAP: ([\d.]+)pt,([\d.]+)pt/gm)];
  assert.deepEqual(boxes.map(([, width, height]) => [Number(width), Number(height)]),
    [[5.71527, 4.30554], [6.59027, 4.44444], [6.59027, 4.44444], [6.59027, 7.28334]]);
  const pdf = fonts('bold-wrappers');
  assert.equal(pdf.status, 0, pdf.stderr);
  assert.match(pdf.stdout, /CMMIB10/);
}));

test('XeLaTeX selects wide bold accent variants by physical nucleus width', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  const data = JSON.parse(readFileSync(new URL('../apps/web/assets/fonts/xe-alphabets/metrics.json', import.meta.url)));
  const samples = [
    ['', 'widehat', 'x', 10, 'b'], ['', 'widehat', 'xy', 10, 'c'],
    ['\\displaystyle', 'widehat', 'xyz', 10, 'd'], ['', 'widetilde', 'xyz', 10, 'g'],
    ['\\scriptstyle', 'widehat', 'xyz', 7, 'd'], ['\\scriptscriptstyle', 'widetilde', 'xyz', 5, 'f'],
  ];
  for (const optical of [false, true]) {
    const declarations = optical ? ['\\usepackage{amsmath,bm}'] : ['\\usepackage{bm}'];
    const records = samples.map(([style, accent, base, size, slot]) => {
      const face = data['cmmib' + size];
      const extension = optical && size !== 10 ? 7 : 10;
      const mark = data['cmex' + extension + '-extension'];
      const markSize = extension === 7 ? size : 10;
      const chosen = optical && size === 5 ? 'g' : slot;
      const glyph = String.fromCodePoint(0xE100 + chosen.charCodeAt(0));
      assert.ok(mark.accents[accent].includes(glyph));
      const [accentDepth, accentHeight, accentItalic, accentWidth] = mark.glyphs[glyph];
      const width = [...base].reduce((total, letter) => {
        const [, , italic, advance] = face.glyphs[letter];
        return total + (italic + advance) * size;
      }, 0);
      const height = Math.max(...[...base].map(letter => face.glyphs[letter][1])) * size;
      const depth = Math.max(...[...base].map(letter => face.glyphs[letter][0])) * size;
      const skew = base.length === 1 ? face.accentSkew[base] * size : 0;
      return {latex: style + '\\bm{\\' + accent + '{' + base + '}}', chosen,
        shift: (width - (accentWidth + accentItalic) * markSize) / 2 + skew,
        box: [width, height + (accentHeight + accentDepth) * markSize -
          Math.min(height, mark.accentXHeight * markSize), depth]};
    });
    const body = ['\\tracingoutput=1\\showboxbreadth=99\\showboxdepth=99',
      ...records.map(({latex}) => '\\setbox0=\\hbox{$' + latex +
        '$}\\typeout{LINEAE-WIDE: \\the\\wd0,\\the\\ht0,\\the\\dp0}\\shipout\\copy0')];
    const name = optical ? 'wide-accents-ams' : 'wide-accents-stock';
    const {status, stdout, log} = compile(name, makeDocument(declarations, body));
    assert.equal(status, 0, stdout);
    const boxes = [...stdout.matchAll(/^LINEAE-WIDE: ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt/gm)];
    const traces = log.split(/^LINEAE-WIDE: .+$/m).slice(1);
    assert.equal(boxes.length, records.length);
    for (const [index, [, ...measured]] of boxes.entries()) {
      const {chosen, shift, box} = records[index];
      const traceShift = Number(/^\.\.\\hbox.*shifted (-?[\d.]+)/m.exec(traces[index])?.[1] ?? '0');
      assert.ok(Math.abs(traceShift - shift) < .0003, traces[index]);
      assert.match(traces[index], new RegExp('\\\\OMX/cmex/m/n/\\d+ ' + chosen + '$', 'm'));
      assert.ok(measured.every((value, axis) => Math.abs(Number(value) - box[axis]) < .0003),
        JSON.stringify({name, index, measured, box}));
    }
    const pdf = fonts(name);
    assert.equal(pdf.status, 0, pdf.stderr);
    assert.match(pdf.stdout, /CMEX10/);
    assert.equal(pdf.stdout.includes('CMEX7'), optical);
  }
}));

test('XeLaTeX resolves all seven audited alphabet and bold configurations', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile, fonts}) => {
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const latin = upper + upper.toLowerCase();
  const metrics = JSON.parse(readFileSync(new URL('../apps/web/assets/fonts/xe-alphabets/metrics.json', import.meta.url)));
  const boldFamilies = [
    ['cmmib', latin],
    ['cmbx', '0123456789'],
    ['cmbsy', ''],
  ];
  const alphabet = {
    P017: [['mathscr', upper, 'rsfs']],
    P046: ['bm', 'boldsymbol'].flatMap(command => boldFamilies.map(([face, characters]) =>
      [command, [...characters, ...Object.keys(metrics[face + '10'].characters),
        ...Object.keys(metrics[face + '10'].commands).map(name => '\\' + name)], face])),
    P311: [['mathcal', latin, 'BOONDOX-r-calo'], ['mathbfcal', latin, 'BOONDOX-b-calo']],
    P386: [['mathcal', upper, 'rsfs'], ['mathrsfs', upper, 'rsfs']],
    P408: [['mathcal', latin, 'dutchcal-r'], ['mathbcal', latin, 'dutchcal-b']],
    P529: [['mathscr', latin, 'BOONDOX-r-cal'], ['mathbfscr', latin, 'BOONDOX-b-cal']],
    P530: [['mathcal', upper, 'urwchancal-115'], ['mathscr', latin, 'BOONDOX-r-cal'], ['mathbfscr', latin, 'BOONDOX-b-cal']],
  };
  const styles = [['textstyle', 10], ['scriptstyle', 7], ['scriptscriptstyle', 5]];
  const examples = [
    ['P017', '\\mathcal{A}+\\mathscr{A}', ['CMSY10', 'rsfs10']],
    ['P046', '\\bm{A}+\\bm{\\alpha}+\\bm{\\times}+\\bm{=}\\bm{\\sum}_{i}', ['CMMIB10', 'CMBX10', 'CMBSY10']],
    ['P311', '\\mathcal{A}+\\mathbfcal{A}', ['BoondoxCalligraphic-Regular', 'BoondoxCalligraphic-Bold']],
    ['P386', '\\mathcal{A}+\\mathrsfs{A}', ['rsfs10']],
    ['P408', '\\mathcal{Aa}+\\mathbcal{Aa}', ['DutchCalligraphic-Regular', 'DutchCalligraphic-Bold']],
    ['P529', '\\mathcal{A}+\\mathscr{A}+\\mathbfscr{A}', ['CMSY10', 'BoondoxCalligraphic-Regular', 'BoondoxCalligraphic-Bold']],
    ['P530', '\\mathcal{A}+\\mathscr{A}+\\mathbfscr{A}', ['URWChanceryL-MediItal', 'BoondoxCalligraphic-Regular']],
  ];
  for (const [id, formula, expectedFonts] of examples) {
    const {name, optionsRaw} = matrix.packages.find(row => row.id === id);
    const declaration = '\\usepackage' + (optionsRaw === null ? '' : '[' + optionsRaw + ']') + '{' + name + '}';
    const expected = [];
    const specimen = (alphabet[id] ?? []).flatMap(([command, letters, family]) =>
      styles.flatMap(([style, size]) => [...letters].map(letter => {
        const key = command + ' ' + style + ' ' + letter;
        let dimensions = null;
        if (family) {
          const face = metrics[family + size] ?? metrics[family];
          const glyph = face.commands?.[letter.slice(1)] ?? face.characters?.[letter] ?? letter;
          const [depth, height, italic, width] = face.glyphs[glyph];
          // An isolated glyph with negative depth does not extend its enclosing box below the baseline.
          dimensions = [width + italic, Math.max(height, 0), Math.max(depth, 0)].map(value => value * size);
        }
        const index = expected.push({key, dimensions}) - 1;
        return '\\setbox0=\\hbox{$\\' + style + '\\' + command + '{' + letter + '}$}' +
          '\\typeout{LINEAE-ALPHABET ' + index + ': \\the\\wd0,\\the\\ht0,\\the\\dp0}';
      })));
    const preamble = ['\\listfiles', declaration, '\\tracinglostchars=3'];
    const styledBoxes = [];
    if (id === 'P017') specimen.push(
      '\\setbox0=\\hbox{$x_{y_{\\mathscr{A}}}$}\\typeout{LINEAE-NESTED: \\the\\wd0}',
      '\\setbox0=\\hbox{$x^{\\mathscr{A}}$}\\typeout{LINEAE-SUP: \\the\\wd0}',
      '\\setbox0=\\hbox{$x_{\\mathscr{A}}$}\\typeout{LINEAE-SUB: \\the\\wd0}',
    );
    if (id === 'P046') {
      preamble.push('\\DeclareBoldMathCommand{\\Balpha}{\\alpha}', '\\bmdefine\\Bplus{+}');
      for (const [style, size] of [['display', 10], ['text', 10], ['script', 7], ['scriptscript', 5]]) {
        for (const face of [metrics['cmex-pmb-' + style],
          metrics['cm-bold-relations-' + (style === 'display' ? 'text' : style)]]) {
          for (const [command, glyph] of Object.entries(face.commands)) {
            const [depth, height, , width] = face.glyphs[glyph];
            const index = styledBoxes.push({style, command, box: [width, height, depth].map(value => value * size)}) - 1;
            specimen.push('\\setbox0=\\hbox{$\\' + style + 'style\\bm{\\' + command +
              '}$}\\typeout{LINEAE-BOLD-STYLED ' + index + ': \\the\\wd0,\\the\\ht0,\\the\\dp0}');
          }
        }
      }
      specimen.push(
        '\\ifx\\bm\\hm\\ifx\\bm\\heavysymbol\\typeout{LINEAE-BM-STOCK-HEAVY}\\fi\\fi',
        '\\setbox0=\\hbox{$x\\Bplus\\Balpha$}\\typeout{LINEAE-BM-DECLARATION: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{=}x$}\\setbox1=\\hbox{$x\\mathrel{\\bm{=}}x$}',
        '\\ifdim\\wd0=\\wd1\\typeout{LINEAE-BM-RELATION}\\fi',
        '\\setbox1=\\hbox{$x\\bm=x$}\\ifdim\\wd0=\\wd1\\typeout{LINEAE-BM-UNBRACED}\\fi',
        '\\setbox0=\\hbox{$x\\bm{\\sqcap}y$}\\typeout{LINEAE-BM-CLASS-BIN: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{\\neg}y$}\\typeout{LINEAE-BM-CLASS-ORD: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{\\Re}y$}\\typeout{LINEAE-BM-CLASS-REAL: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{\\mapsto}y$}\\typeout{LINEAE-BM-MAPSTO: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{\\neq}y$}\\typeout{LINEAE-BM-NEQ: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\boldsymbol{\\cong}y$}\\typeout{LINEAE-BM-CONG: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{\\hookrightarrow}y$}\\typeout{LINEAE-BM-HOOK: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{\\longmapsto}y$}\\typeout{LINEAE-BM-LONGMAPSTO: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{+}x$}\\setbox1=\\hbox{$x\\mathbin{\\bm{+}}x$}',
        '\\ifdim\\wd0=\\wd1\\typeout{LINEAE-BM-BINARY}\\fi',
        '\\setbox0=\\hbox{$\\bm{A+\\alpha}$}\\typeout{LINEAE-BM-MIXED: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\bm{A}+\\boldsymbol{\\Gamma}\\bm{\\times}\\bm{\\alpha}$}\\typeout{LINEAE-BM-COMPOUND: \\the\\wd0}',
        '\\setbox0=\\hbox{$x\\bm{A+\\alpha}y$}\\typeout{LINEAE-BM-MIXED-CONTEXT: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\scriptstyle\\bm{A+\\alpha}$}\\typeout{LINEAE-BM-MIXED-SCRIPT: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\bm{dY}$}\\typeout{LINEAE-BM-PAIR-POS: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\bm{dj}$}\\typeout{LINEAE-BM-PAIR-NEG: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\bm{df}$}\\typeout{LINEAE-BM-PAIR-DF: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\bm{\\sum}$}\\typeout{LINEAE-BM-SUM: \\the\\wd0,\\the\\ht0,\\the\\dp0}',
        '\\setbox0=\\hbox{$\\displaystyle\\bm{\\sum}$}\\typeout{LINEAE-BM-SUM-DISPLAY: \\the\\wd0,\\the\\ht0,\\the\\dp0}',
        '\\setbox0=\\hbox{$\\scriptstyle\\bm{\\sum}$}\\typeout{LINEAE-BM-SUM-SCRIPT: \\the\\wd0,\\the\\ht0,\\the\\dp0}',
        '\\setbox0=\\hbox{$\\scriptscriptstyle\\bm{\\sum}$}\\typeout{LINEAE-BM-SUM-SCRIPTSCRIPT: \\the\\wd0,\\the\\ht0,\\the\\dp0}',
        '\\setbox0=\\hbox{$\\bm{\\sum}_{i}^{n}$}\\typeout{LINEAE-BM-SUM-LIMITS: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\bm{\\sum}\\limits_{i}^{n}$}\\typeout{LINEAE-BM-SUM-ABOVE: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\displaystyle\\bm{\\sum}_{i}^{n}$}\\typeout{LINEAE-BM-SUM-DISPLAY-LIMITS: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\displaystyle\\bm{\\sum}\\nolimits_{i}^{n}$}\\typeout{LINEAE-BM-SUM-NOLIMITS: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\bm{\\sum_{i}^{n}}$}\\typeout{LINEAE-BM-SUM-INNER: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\bm{\\int_{2}^{n}}$}\\typeout{LINEAE-BM-INT-INNER: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\displaystyle\\bm{\\sum_{i}^{n}}$}\\typeout{LINEAE-BM-SUM-INNER-DISPLAY: \\the\\wd0}',
      );
    }
    const {status, stdout} = compile(id, makeDocument(preamble, [...specimen, '$' + formula + '$']));
    assert.equal(status, 0, stdout);
    if (id === 'P017') {
      assert.match(stdout, /LINEAE-NESTED: 17\.24924pt/);
      assert.match(stdout, /LINEAE-SUP: 14\.11829pt/);
      assert.match(stdout, /LINEAE-SUB: 14\.11829pt/);
    }
    const boxes = [...stdout.matchAll(/^LINEAE-ALPHABET (\d+): (-?[\d.]+)pt,(-?[\d.]+)pt,(-?[\d.]+)pt/gm)];
    assert.equal(boxes.length, expected.length, id);
    for (const [index, [, number, ...measured]] of boxes.entries()) {
      assert.equal(Number(number), index, id);
      const {key, dimensions} = expected[index];
      if (dimensions) for (const [dimension, actual] of measured.map(Number).entries()) {
        assert.ok(Math.abs(actual - dimensions[dimension]) < .0003,
          id + ' ' + key + ' ' + actual + ' != ' + dimensions[dimension]);
      }
    }
    if (id === 'P046') {
      const actual = [...stdout.matchAll(/^LINEAE-BOLD-STYLED (\d+): ([\d.]+)pt,([\d.]+)pt,([\d.]+)pt/gm)];
      assert.equal(actual.length, styledBoxes.length);
      for (const [, index, ...dimensions] of actual) {
        const {style, command, box} = styledBoxes[Number(index)];
        for (const [dimension, value] of dimensions.map(Number).entries())
          assert.ok(Math.abs(value - box[dimension]) < .0003, style + ' ' + command + ' ' + value + ' != ' + box[dimension]);
      }
      assert.match(stdout, /LINEAE-BM-DECLARATION: 26\.71045pt/);
      assert.match(stdout, /LINEAE-BM-RELATION/);
      assert.match(stdout, /LINEAE-BM-UNBRACED/);
      assert.match(stdout, /LINEAE-BM-CLASS-BIN: 23\.08783pt/);
      assert.match(stdout, /LINEAE-BM-CLASS-ORD: 18\.6435pt/);
      assert.match(stdout, /LINEAE-BM-CLASS-REAL: 19\.28238pt/);
      assert.match(stdout, /LINEAE-BM-MAPSTO: 28\.03223pt/);
      assert.match(stdout, /LINEAE-BM-NEQ: 25\.47668pt/);
      assert.match(stdout, /LINEAE-BM-CONG: 25\.47668pt/);
      assert.match(stdout, /LINEAE-BM-HOOK: 29\.31pt/);
      assert.match(stdout, /LINEAE-BM-LONGMAPSTO: 35\.05997pt/);
      assert.match(stdout, /LINEAE-BM-BINARY/);
      assert.match(stdout, /LINEAE-BM-MIXED: 29\.68958pt/);
      assert.match(stdout, /LINEAE-BM-COMPOUND: 48\.82834pt/);
      assert.match(stdout, /LINEAE-BM-MIXED-CONTEXT: 40\.66644pt/);
      assert.match(stdout, /LINEAE-BM-MIXED-SCRIPT: 19\.89676pt/);
      assert.match(stdout, /LINEAE-BM-PAIR-POS: 16\.0374pt/);
      assert.match(stdout, /LINEAE-BM-PAIR-NEG: 10\.14978pt/);
      assert.match(stdout, /LINEAE-BM-PAIR-DF: 10\.96527pt/);
      assert.match(stdout, /LINEAE-BM-SUM: 10\.99998pt,7\.83336pt,2\.50006pt/);
      assert.match(stdout, /LINEAE-BM-SUM-DISPLAY: 14\.88887pt,10\.83336pt,5\.50006pt/);
      assert.match(stdout, /LINEAE-BM-SUM-SCRIPT: 10\.86665pt,6\.98335pt,3\.25006pt/);
      assert.match(stdout, /LINEAE-BM-SUM-SCRIPTSCRIPT: 10\.77779pt,6\.4167pt,3\.75006pt/);
      assert.match(stdout, /LINEAE-BM-SUM-LIMITS: 16\.44331pt/);
      assert.match(stdout, /LINEAE-BM-SUM-ABOVE: 10\.99998pt/);
      assert.match(stdout, /LINEAE-BM-SUM-DISPLAY-LIMITS: 14\.88887pt/);
      assert.match(stdout, /LINEAE-BM-SUM-NOLIMITS: 20\.3322pt/);
      assert.match(stdout, /LINEAE-BM-SUM-INNER: 17\.26018pt/);
      assert.match(stdout, /LINEAE-BM-INT-INNER: 13\.37126pt/);
      assert.match(stdout, /LINEAE-BM-SUM-INNER-DISPLAY: 14\.88887pt/);
      assert.match(stdout, /LINEAE-BM-STOCK-HEAVY/);
    }
    const pdfFonts = fonts(id);
    assert.equal(pdfFonts.status, 0, pdfFonts.stderr);
    for (const font of expectedFonts) assert.ok(pdfFonts.stdout.includes(font), id + ' ' + font);
  }
  const missing = compile('rsfs-lowercase', makeDocument(['\\usepackage{mathrsfs}', '\\tracinglostchars=3'],
    ['$\\mathscr{a}$']));
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /Missing character: There is no a.*in font rsfs10/);
  for (const [size, options] of [[11, 'a4paper,11pt,twoside'], [12, '12pt,a4paper,10pt,11pt']]) {
    const large = makeDocument(['\\usepackage{mathrsfs}'],
      ['\\setbox0=\\hbox{$\\mathscr{A}$}\\typeout{LINEAE-LARGE-RSFS: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\scriptstyle\\mathscr{A}$}\\typeout{LINEAE-LARGE-SCRIPT: \\the\\wd0}',
        '\\setbox0=\\hbox{$\\scriptscriptstyle\\mathscr{A}$}\\typeout{LINEAE-LARGE-SMALL: \\the\\wd0}'])
      .replace('\\documentclass{article}', '\\documentclass[' + options + ']{article}');
    const measured = compile('rsfs-article-' + size, large);
    assert.equal(measured.status, 0, measured.stdout);
    assert.ok(measured.stdout.includes('LINEAE-LARGE-RSFS: ' + (size === 11 ? '11.29797pt' : '12.38135pt')));
    assert.match(measured.stdout, /LINEAE-LARGE-SCRIPT: 8\.25424pt/);
    assert.match(measured.stdout, /LINEAE-LARGE-SMALL: 7\.77408pt/);
    const largeBold = makeDocument(['\\usepackage{bm}'],
      ['\\setbox0=\\hbox{$\\bm{A+\\alpha}$}\\typeout{LINEAE-LARGE-BOLD: \\the\\wd0}\\copy0',
        '\\setbox0=\\hbox{$\\scriptstyle\\bm{A+\\alpha}$}\\typeout{LINEAE-LARGE-BS: \\the\\wd0}\\copy0',
        '\\setbox0=\\hbox{$\\scriptscriptstyle\\bm{A+\\alpha}$}\\typeout{LINEAE-LARGE-BSS: \\the\\wd0}\\copy0'])
      .replace('\\documentclass{article}', '\\documentclass[' + size + 'pt]{article}');
    const bold = compile('bm-article-' + size, largeBold);
    assert.equal(bold.status, 0, bold.stdout);
    assert.ok(bold.stdout.includes('LINEAE-LARGE-BOLD: ' + (size === 11 ? '32.51009pt' : '35.39426pt')));
    assert.match(bold.stdout, /LINEAE-LARGE-BS: 21\.49924pt/);
    assert.match(bold.stdout, /LINEAE-LARGE-BSS: 18\.29439pt/);
    const boldFonts = fonts('bm-article-' + size).stdout;
    for (const name of ['CMMIB10', 'CMBX' + (size === 11 ? 10 : 12), 'CMMIB8', 'CMMIB6', 'CMBX8', 'CMBX6'])
      assert.ok(boldFonts.includes(name), name);
  }
  for (const [packages, available, formula] of [
    ['mathrsfs', 11, '\\mathscr{A}'],
    ['mathrsfs,calrsfs', 10, '\\mathscr{A}+\\mathcal{A}+\\mathrsfs{A}'],
  ]) for (const count of [available, available + 1]) {
    const reserves = [...'abcdefghijkl'.slice(0, count)].map(letter => '\\newfam\\lineaefamily' + letter);
    const result = compile('rsfs-family-' + available + '-' + count,
      makeDocument([...reserves, '\\usepackage{' + packages + '}'], ['$' + formula + '$']));
    assert.equal(result.status, count === available ? 0 : 1, result.stdout);
    if (count > available) assert.match(result.stdout, /Too many symbol fonts declared/);
  }
}));

test('XeLaTeX applies document replacements to bold letters and compound parts', {
  skip: process.env.LINEAE_XE_ORACLE !== '1',
}, () => withXeLaTeXOracle(({compile}) => {
  const preamble = ['\\usepackage{bm}', '\\renewcommand% declaration comment\n{\\alpha}{Z}',
    '\\let\\rightarrow=\\leftarrow', '\\AtBeginDocument{\\renewcommand{\\cong}{\\sim}}'];
  const body = ['\\tracingoutput=1\\showboxbreadth=99\\showboxdepth=99',
    '\\shipout\\hbox{$\\bm{\\alpha}$}',
    '\\shipout\\hbox{$\\bm{\\mapsto}$}',
    '\\shipout\\hbox{$\\bm{\\cong}$}'];
  const {status, stdout, log} = compile('bold-redefined-symbols', makeDocument(preamble, body));
  assert.equal(status, 0, stdout);
  assert.match(log, /^\.+\\OML\/cmm\/b\/it\/10 Z$/m);
  assert.match(log, /^\.+\\OMS\/cmsy\/b\/n\/10 7\r?\n\.+\\OMS\/cmsy\/b\/n\/10 {2}\r?$/m);
  assert.match(log, /^\.+\\OMS\/cmsy\/b\/n\/10 \^\^X$/m);
}));
