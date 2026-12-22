import assert from 'node:assert/strict';
import test from 'node:test';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {scientificPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {scientificSourceCommands} from '../apps/web/latex/scientific-symbols.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';

const commandsFor = source => scientificSourceCommands(scientificPackageConfiguration(source));

const cases = [
  ['stmaryrd', '\\llbracket x \\rrbracket'],
  ['mathabx', '\\bigast'],
  ['MnSymbol', '\\medsquare'],
  ['yhmath', '\\widering{x}'],
  ['cmll', '\\oc'],
  ['esint', '\\oiint'],
  ['latexsym', '\\mho'],
  ['wasysym', '\\phone'],
  ['braket', '\\braket{x|y}'],
  ['colonequals', '\\colonequals'],
  ['mleftright', '\\mleft(x\\mright)'],
  ['extarrows', '\\xlongequal{a}'],
  ['cancel', '\\cancel{x}'],
  ['old-arrows', '\\to'],
  ['upgreek', '\\upalpha'],
  ['relsize', '\\relsize{2}x'],
  ['mathdots', '\\iddots'],
  ['tensor', '\\tensor{T}{^a_b}'],
  ['scalerel', '\\scaleobj{2}{x}'],
  ['nicefrac', '\\nicefrac{1}{2}'],
  ['units', '\\unit{1}{m}'],
  ['faktor', '\\faktor{a}{b}'],
  ['steinmetz', '\\phase{30}'],
  ['skull', '\\skull'],
];

test('scientific source commands cover each package public surface', () => {
  for (const [pkg, formula] of cases) {
    const command = /^\\([A-Za-z]+)/.exec(formula)?.[1];
    assert.ok(commandsFor('\\usepackage{' + pkg + '}').has(command), pkg + ' ' + command);
  }
  assert.ok(commandsFor('\\usepackage{braket}').has('set'));
  assert.ok(commandsFor('\\usepackage{colonequals}').has('equalscoloncolon'));
  assert.ok(commandsFor('\\usepackage{mleftright}').has('mleftrightrestore'));
  assert.ok(commandsFor('\\usepackage{phaistos}').has('PHpedestrian'));
  assert.ok(commandsFor('\\usepackage{ifsym}').has('Telephone'));
  assert.ok(commandsFor('\\usepackage{gensymb}').has('degree'));
  assert.ok(commandsFor('\\usepackage{eurosym}').has('euro'));
});

test('stmaryrd only exposes the selected option closure', () => {
  const all = commandsFor('\\usepackage{stmaryrd}');
  assert.equal(all.size, 114);
  for (const command of ['llbracket', 'Yup', 'mapsfrom', 'lightning', 'bigbox'])
    assert.ok(all.has(command), command);
  const only = commandsFor('\\usepackage[only,mapsfrom,heavycircles,lightning,bigbox]{stmaryrd}');
  assert.equal(only.size, 14);
  for (const command of ['mapsfrom', 'mapsfromchar', 'lightning', 'bigbox', 'varotimes', 'varbigcirc'])
    assert.ok(only.has(command), command);
  for (const command of ['llbracket', 'Yup', 'shortrightarrow']) assert.equal(only.has(command), false);
  const unresolved = commandsFor('\\usepackage[only,bogus]{stmaryrd}');
  assert.equal(unresolved.has('bogus'), false);
});

test('unverified scientific symbols stay Raw and preserve every byte', () => {
  for (const [pkg, formula] of cases) {
    const environmentDefinitions = loadEnvironmentDefinitions('\\usepackage{' + pkg + '}');
    const body = '涓枃 English $' + formula + '$ and $y$.';
    const [paragraph] = importBlocks(body, {engine: 'xelatex', environmentDefinitions});
    assert.deepEqual(paragraph.content.filter(node => node.type === 'rawInline')
      .map(node => node.attrs.source), ['$' + formula + '$'], pkg);
    assert.deepEqual(paragraph.content.filter(node => node.type === 'math')
      .map(node => node.attrs.latex), ['y'], pkg);
    assert.equal(serialize(paragraph).trimEnd(), body, pkg);
  }
});

test('scientific display environments stay Raw without a verified definition', () => {
  for (const [pkg, environment] of [['mathenv', 'spliteqn'], ['autobreak', 'autobreak']]) {
    const environmentDefinitions = loadEnvironmentDefinitions('\\usepackage{' + pkg + '}');
    const body = '\\begin{' + environment + '}\nx &= 1 \\\\\n\\end{' + environment + '}';
    const [block] = importBlocks(body, {engine: 'xelatex', environmentDefinitions});
    assert.equal(block.type, 'raw', pkg + ' ' + environment);
    assert.equal(serialize(block), body);
  }
});

test('mathtext, mathe and pbsifont keep executable semantics source-faithful', () => {
  const diagnostics = {
    mathtext: 'unverified-package-semantics',
    mathe: 'project-owned-executable-style',
    pbsifont: 'project-owned-external-toggle',
  };
  for (const [name, code] of Object.entries(diagnostics)) {
    const configuration = scientificPackageConfiguration('\\usepackage{' + name + '}');
    assert.equal(configuration.providers[0].capability, 'diagnostic', name);
    assert.equal(configuration.providers[0].diagnostics[0].code, code, name);
  }
  for (const [preamble, formula] of [
    ['\\usepackage{mathtext}', '$\\text{Кириллица}$'],
    ['\\usepackage{mathe}', '$\\foo{x}$'],
    ['\\usepackage{pbsifont}', '$\\bsifamily$'],
  ]) {
    const environmentDefinitions = loadEnvironmentDefinitions(preamble);
    const body = 'English ' + formula + ' and $y$.';
    const [paragraph] = importBlocks(body, {engine: 'xelatex', environmentDefinitions});
    assert.deepEqual(paragraph.content.filter(node => node.type === 'rawInline')
      .map(node => node.attrs.source), [formula], preamble);
    assert.deepEqual(paragraph.content.filter(node => node.type === 'math')
      .map(node => node.attrs.latex), ['y'], preamble);
    assert.equal(serialize(paragraph).trimEnd(), body, preamble);
  }
});

test('physics option states and siunitx/mhchem/hpstatement/rsphrase stay source-faithful', () => {
  const physics = commandsFor('\\usepackage{physics}');
  for (const command of ['qty', 'quantity', 'pdv', 'dv', 'bra', 'ket', 'abs', 'comm'])
    assert.ok(physics.has(command), command);
  assert.ok(physics.has('sin'));
  const noTrig = commandsFor('\\usepackage[notrig]{physics}');
  assert.equal(noTrig.has('sin'), false);
  assert.equal(noTrig.has('cos'), false);
  assert.ok(noTrig.has('qty'));
  for (const option of ['arrowdel', 'italicdiff']) {
    const state = scientificPackageConfiguration('\\usepackage[' + option + ']{physics}')
      .providers.find(provider => provider.name === 'physics');
    assert.deepEqual(state.effectiveOptions.map(item => item.key), [option]);
    assert.ok(commandsFor('\\usepackage[' + option + ']{physics}').has('qty'));
  }

  const rows = [
    ['\\usepackage{siunitx}', '$\\qty{1}{m}$', 'siunitx'],
    ['\\usepackage{siunitx}', '$\\SI{1}{m}$', 'siunitx'],
    ['\\usepackage{siunitx}', '$\\numproduct{1 x 2}$', 'siunitx'],
    ['\\usepackage{mhchem}', '$\\ce{H2O}$', 'mhchem'],
    ['\\usepackage[version=4]{mhchem}', '$\\pu{1 mol}$', 'mhchem'],
    ['\\usepackage{hpstatement}', '$\\hpstatement{HP1}$', 'hpstatement'],
    ['\\usepackage[date=2021-01-01]{hpstatement}', '$\\hpnumber{HP1}$', 'hpstatement'],
    ['\\usepackage{rsphrase}', '$\\rsphrase{R1}$', 'rsphrase'],
    ['\\usepackage[adapted]{rsphrase}', '$\\rsnumber{R1}$', 'rsphrase'],
  ];
  for (const [preamble, formula] of rows) {
    const environmentDefinitions = loadEnvironmentDefinitions(preamble);
    const body = 'English ' + formula + ' and $y$.';
    const [paragraph] = importBlocks(body, {engine: 'xelatex', environmentDefinitions});
    assert.deepEqual(paragraph.content.filter(node => node.type === 'rawInline')
      .map(node => node.attrs.source), [formula], preamble + ' ' + formula);
    assert.deepEqual(paragraph.content.filter(node => node.type === 'math')
      .map(node => node.attrs.latex), ['y'], preamble + ' ' + formula);
    assert.equal(serialize(paragraph).trimEnd(), body, preamble + ' ' + formula);
  }

  const removed = scientificPackageConfiguration('\\usepackage[binary-units]{siunitx}')
    .providers.find(provider => provider.name === 'siunitx');
  assert.equal(removed.diagnostics[0].code, 'siunitx-removed-option');
  const obsolete = scientificPackageConfiguration('\\usepackage[locale=DE,per=slash]{siunitx}')
    .providers.find(provider => provider.name === 'siunitx');
  assert.equal(obsolete.diagnostics[0].code, 'siunitx-unknown-option');
  const v2 = scientificPackageConfiguration('\\usepackage[binary-units]{siunitx}[=v2]')
    .providers.find(provider => provider.name === 'siunitx');
  assert.equal(v2.referenceVersion, '2.8e');
  assert.equal(v2.capability, 'raw');
});

test('cross-package conflicts and load order stay diagnosed and Raw', () => {
  const conflict = scientificPackageConfiguration('\\usepackage{physics,siunitx}')
    .providers.find(provider => provider.name === 'siunitx');
  assert.equal(conflict.diagnostics[0].code, 'siunitx-physics-conflict');
  assert.equal(conflict.diagnostics[0].severity, 'warning');
  const early = scientificPackageConfiguration('\\usepackage{old-arrows}\\usepackage{amsmath}')
    .providers.find(provider => provider.name === 'old-arrows');
  assert.equal(early.diagnostics[0].code, 'old-arrows-load-order');
  const ordered = scientificPackageConfiguration('\\usepackage{amsmath}\\usepackage{old-arrows}')
    .providers.find(provider => provider.name === 'old-arrows');
  assert.equal(ordered.diagnostics.some(item => item.code === 'old-arrows-load-order'), false);
  const mathtext = scientificPackageConfiguration('\\usepackage{fontenc}\\usepackage{mathtext}')
    .providers.find(provider => provider.name === 'mathtext');
  assert.equal(mathtext.diagnostics[0].code, 'mathtext-after-fontenc');

  const environmentDefinitions = loadEnvironmentDefinitions(
    '\\usepackage{physics,siunitx,stmaryrd,old-arrows}\\usepackage{amsmath}');
  const body = 'English $\\qty{1}{m}$ $\\llbracket x\\rrbracket$ $\\to$ and $y$.';
  const [paragraph] = importBlocks(body, {engine: 'xelatex', environmentDefinitions});
  assert.deepEqual(paragraph.content.filter(node => node.type === 'rawInline')
    .map(node => node.attrs.source), ['$\\qty{1}{m}$', '$\\llbracket x\\rrbracket$', '$\\to$']);
  assert.deepEqual(paragraph.content.filter(node => node.type === 'math')
    .map(node => node.attrs.latex), ['y']);
  assert.equal(serialize(paragraph).trimEnd(), body);
});

test('the 3F environmental acceptance matrix stays Raw without owner definitions', async () => {
  const {readFileSync} = await import('node:fs');
  const matrix = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3f/acceptance.json', import.meta.url)));
  assert.equal(matrix.packages.length, 70);
  assert.equal(matrix.environments.length, 13);
  assert.equal(new Set(matrix.packages.map(row => row.id)).size, 70);
  assert.equal(new Set(matrix.environments.map(row => row.id)).size, 13);
  for (const {id, name} of matrix.environments) {
    const body = '\\begin{' + name + '}\r\nEnglish 中文 $x_2+1$.\r\n\\end{' + name + '}';
    const block = importBlocks(body)[0];
    assert.equal(block.type, 'raw', id);
    assert.equal(serialize(block), body, id);
  }
});



