import test from 'node:test';
import assert from 'node:assert/strict';
import {
  floatDescriptor, floatTypeConfiguration, parseTableFloat,
} from '../apps/web/latex/table-floats.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLofModel, buildLotModel} from '../apps/web/latex/toc-model.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const article = '\\documentclass{article}\n';

function node(type, attrs = {}, content = []) {
  const size = 2 + content.reduce((total, child) => total + child.nodeSize, 0);
  return {
    type: {name: type}, attrs, content, nodeSize: size,
    forEach(callback) {
      let offset = 0;
      for (const child of content) { callback(child, offset); offset += child.nodeSize; }
    },
  };
}
function documentModel(preamble, content) {
  return {
    attrs: {layoutPreamble: preamble},
    content,
    descendants(callback) {
      const walk = (nodes, start, parent) => {
        let position = start;
        for (const child of nodes) {
          callback(child, position, parent);
          walk(child.content, position + 1, child);
          position += child.nodeSize;
        }
      };
      walk(content, 0, null);
    },
  };
}
const custom = (type, caption, label, attrs = {}) => node('table', {
  floatType: type, caption, captionEnabled: true, captionNumbered: true, label, ...attrs,
});
const tableFloat = (type = 'table', placement = '[H]', caption = 'Here') =>
  `\\begin{${type}}${placement}\n\\centering\n` +
  `\\begin{tabular}{ll}\na & b \\\\\n\\end{tabular}\n` +
  `\\caption{${caption}}\\label{tab:${type}}\n\\end{${type}}`;

test('P027 float applies the declaration-time style, placement and restyle order', () => {
  const preamble = article + [
    '\\usepackage{float}',
    '\\floatstyle{ruled}',
    '\\newfloat{example}{htbp}{loe}[section]',
    '\\floatplacement{example}{H}',
  ].join('\n') + '\n';
  const config = floatTypeConfiguration(preamble);
  const example = config.types.get('example');
  assert.deepEqual([example.declaration, example.counter, example.extension,
    example.placement, example.within, example.style, example.captionIntegration],
  ['newfloat', 'example', 'loe', 'H', 'section', 'ruled', 'float']);
  assert.equal(example.opaque, false);

  const ordered = floatTypeConfiguration(article + [
    '\\usepackage{float}',
    '\\floatstyle{plain}', '\\newfloat{first}{htbp}{loa}',
    '\\floatstyle{ruled}', '\\newfloat{second}{htbp}{lob}',
  ].join('\n') + '\n');
  assert.deepEqual([...ordered.types.keys()], ['first', 'second']);
  assert.deepEqual([ordered.types.get('first').style, ordered.types.get('second').style],
    ['plain', 'ruled']);

  const restyled = floatTypeConfiguration(article +
    '\\usepackage{float}\n\\newfloat{example}{htbp}{loe}\n\\floatstyle{boxed}\n' +
    '\\restylefloat{example}\n\\restylefloat*{figure}\n');
  assert.deepEqual([restyled.types.get('example').style,
    restyled.types.get('example').captionIntegration],
  ['boxed', 'float']);
  assert.equal(restyled.types.get('figure').captionIntegration, 'kernel');
});

test('H and h are distinct: H is fixed and never deferred', () => {
  const fixed = floatDescriptor(tableFloat('table', '[H]'));
  assert.deepEqual([fixed.type, fixed.counter, fixed.listExtension, fixed.fixed, fixed.deferred],
    ['table', 'table', 'lot', true, false]);
  const here = floatDescriptor(tableFloat('table', '[h]'));
  assert.deepEqual([here.fixed, here.deferred, here.placement], [false, true, 'h']);
  const absent = floatDescriptor(tableFloat('table', ''));
  assert.deepEqual([absent.placement, absent.fixed, absent.deferred], [null, false, true]);
});

test('the shared descriptor keeps type, caption position and source spans', () => {
  const source = '\\begin{figure}[htbp]\n\\centering\n\\includegraphics{a.png}\n' +
    '\\topcaption[Short]{Long $x$}\n\\label{fig:a}\n\\end{figure}';
  const descriptor = floatDescriptor(source);
  assert.deepEqual([descriptor.type, descriptor.environment, descriptor.starred,
    descriptor.counter, descriptor.listExtension, descriptor.captionPosition],
  ['figure', 'figure', false, 'figure', 'lof', 'above']);
  assert.equal(source.slice(descriptor.bodyRange.from, descriptor.bodyRange.to), descriptor.body);
  assert.equal(source.slice(descriptor.captionRange.from, descriptor.captionRange.to),
    '\\topcaption[Short]{Long $x$}');
  assert.equal(source.slice(descriptor.captionBodyRange.from, descriptor.captionBodyRange.to), 'Long $x$');
  assert.equal(source.slice(descriptor.captionShortRange.from, descriptor.captionShortRange.to), '[Short]');
  assert.equal(source.slice(descriptor.labelRange.from, descriptor.labelRange.to), 'fig:a');

  const starred = floatDescriptor(tableFloat('table*', '[H]'));
  assert.deepEqual([starred.type, starred.environment, starred.starred], ['table', 'table*', true]);
});

test('P547 DeclareFloatingEnvironment reads options, defaults and declaration order', () => {
  const configured = floatTypeConfiguration(article + '\\usepackage{newfloat}\n' +
    '\\DeclareFloatingEnvironment[fileext=loe,placement=htp,within=section,' +
    'name=Example,listname=Examples]{example}\n');
  const example = configured.types.get('example');
  assert.deepEqual([example.declaration, example.counter, example.extension, example.placement,
    example.within, example.displayName, example.listName, example.captionIntegration],
  ['DeclareFloatingEnvironment', 'example', 'loe', 'htp', 'section',
    'Example', 'Examples', 'newfloat']);

  const defaults = floatTypeConfiguration(article +
    '\\usepackage{newfloat}\n\\DeclareFloatingEnvironment{exercise}\n');
  const exercise = defaults.types.get('exercise');
  assert.deepEqual([exercise.extension, exercise.placement, exercise.within, exercise.displayName],
    ['loexercise', 'tbp', null, 'Exercise']);

  const chaptered = floatTypeConfiguration('\\documentclass{report}\n' +
    '\\usepackage{newfloat}\n\\DeclareFloatingEnvironment{exercise}\n', {chapters: true});
  assert.equal(chaptered.types.get('exercise').within, 'chapter');

  const ordered = floatTypeConfiguration(article + '\\usepackage{newfloat}\n' +
    '\\DeclareFloatingEnvironment[fileext=loa]{alpha}\n' +
    '\\DeclareFloatingEnvironment[fileext=lob]{beta}\n');
  assert.deepEqual([...ordered.types.keys()], ['alpha', 'beta']);
});

test('dynamic float declarations stay opaque and their environments stay Raw', () => {
  const config = floatTypeConfiguration(article + '\\usepackage{float}\n' +
    '\\newfloat{mytype}{\\placement}{lof}\n');
  assert.equal(config.types.get('mytype').opaque, true);
  assert.equal(floatDescriptor(tableFloat('mytype'), {types: config.types}), null);

  const definitions = loadEnvironmentDefinitions(article + '\\usepackage{float}\n' +
    '\\newfloat{mytype}{\\placement}{lof}\n');
  const [raw] = importBlocks(tableFloat('mytype'),
    {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(raw.type, 'raw');
  assert.equal(serialize(raw), tableFloat('mytype'));
});

test('custom float types reuse the table parser and keep their declared metadata', () => {
  const preamble = article + '\\usepackage{float}\n\\newfloat{tablehere}{H}{lof}\n';
  const source = tableFloat('tablehere');
  const config = floatTypeConfiguration(preamble);
  const parsed = parseTableFloat(source, {types: config.types});
  assert.deepEqual([parsed.environment, parsed.floatType, parsed.counter,
    parsed.listExtension, parsed.fixed, parsed.deferred, parsed.placement],
  ['tablehere', 'tablehere', 'tablehere', 'lof', true, false, 'H']);

  const definitions = loadEnvironmentDefinitions(preamble);
  const [imported] = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(imported.type, 'table');
  assert.deepEqual([imported.attrs.floatType, imported.attrs.floatEnvironment,
    imported.attrs.counter, imported.attrs.listExtension, imported.attrs.fixed,
    imported.attrs.deferred], ['tablehere', 'tablehere', 'tablehere', 'lof', true, false]);
  assert.equal(serialize(imported), source);
});

test('custom float types reuse the tabularx and tblr importers', () => {
  const definitions = loadEnvironmentDefinitions(article +
    '\\usepackage{float}\n\\usepackage{tabularx}\n\\usepackage{tabularray}\n' +
    '\\newfloat{herefloat}{H}{lof}\n\\newfloat{rayfloat}{H}{lof}\n');
  const sources = [
    ['herefloat', '\\begin{herefloat}[H]\n\\centering\n' +
      '\\begin{tabularx}{\\linewidth}{lX}\na & b \\\\\n\\end{tabularx}\n' +
      '\\caption{X}\\label{tab:x}\n\\end{herefloat}'],
    ['rayfloat', '\\begin{rayfloat}[H]\n\\begin{tblr}{ll}\na & b \\\\\n' +
      '\\end{tblr}\n\\caption{Y}\\label{tab:y}\n\\end{rayfloat}'],
  ];
  for (const [type, source] of sources) {
    const [imported] = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
    assert.equal(imported.type, 'table', type);
    assert.equal(imported.attrs.floatType, type);
    assert.equal(serialize(imported), source);
  }
});

test('custom figure types use the shared figure importer without flattening', () => {
  const preamble = article + '\\usepackage{graphicx}\n\\usepackage{float}\n' +
    '\\newfloat{myfig}{htbp}{lof}\n';
  const source = '\\begin{myfig}[htbp]\n\\centering\n' +
    '\\includegraphics[width=3cm]{a.png}\n\\caption{Fig}\\label{fig:my}\n\\end{myfig}';
  const definitions = loadEnvironmentDefinitions(preamble);
  const [imported] = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(imported.type, 'documentImage');
  assert.equal(imported.attrs.floatType, 'myfig');
  assert.equal(imported.attrs.figure, true);
  assert.equal(serialize(imported), source);
});

test('unknown custom environments remain byte-exact Raw', () => {
  const preamble = article + '\\usepackage{float}\n\\newfloat{known}{H}{lof}\n';
  const definitions = loadEnvironmentDefinitions(preamble);
  const source = '\\begin{unknownfloat}\n\\caption{No}\\end{unknownfloat}';
  const [imported] = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(imported.type, 'raw');
  assert.equal(serialize(imported), source);
});

test('custom counters are independent while a shared list extension stays shared', () => {
  const preamble = article + '\\usepackage{float}\n' +
    '\\newfloat{example}{htbp}{lof}\n\\newfloat{problem}{htbp}{lof}\n';
  const doc = documentModel(preamble, [
    custom('example', 'Example one', 'example:a'),
    custom('problem', 'Problem one', 'problem:a'),
    node('documentImage', {
      caption: 'Figure one', captionEnabled: true, captionNumbered: true, label: 'fig:a',
    }),
  ]);
  const numbers = documentNumbers(doc);
  assert.deepEqual(numbers.labels.map(label => [label.key, label.number]),
    [['example:a', '1'], ['problem:a', '1'], ['fig:a', '1']]);
  const lof = buildLofModel(doc);
  assert.deepEqual(lof.entries.map(entry => [entry.kind, entry.number, entry.text]),
    [['example', '1', 'Example one'], ['problem', '1', 'Problem one'],
      ['figure', '1', 'Figure one']]);
  assert.deepEqual(buildLotModel(doc).entries, []);
});

test('here is preserved on export instead of being rewritten to float', () => {
  const source = article + '\\usepackage{graphicx}\n\\usepackage{here}\n\\begin{document}\n' +
    '\\begin{figure}[H]\n\\centering\n\\includegraphics[width=3cm]{a.png}\n' +
    '\\caption{Plot}\\label{fig:a}\n\\end{figure}\n\\end{document}\n';
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const body = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}))
    .map(serialize).join('');
  const exported = exportDocument(parsed, body);
  assert.ok(exported.includes('\\usepackage{here}'));
  assert.equal(/\\usepackage\{float\}/.test(exported), false);
  assert.equal(exported.startsWith(parsed.start), true);
});

test('custom float import-export-import keeps the declaration and float type', () => {
  const source = article + '\\usepackage{graphicx}\n\\usepackage{float}\n' +
    '\\floatstyle{ruled}\n\\newfloat{tablehere}{H}{lof}\n\\begin{document}\n' +
    tableFloat('tablehere') + '\n\\end{document}\n';
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const imported = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  assert.equal(imported[0].attrs.floatType, 'tablehere');
  assert.equal(imported.map(serialize).join('').trimEnd(), parsed.blocks.join('').trimEnd());
  const exported = exportDocument(parsed, imported.map(serialize).join(''));
  assert.ok(exported.startsWith(parsed.start));
  assert.ok(exported.includes('\\newfloat{tablehere}{H}{lof}'));
  const reparsed = parseDocument(exported);
  const again = reparsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions:
      loadEnvironmentDefinitions(reparsed.start)}));
  assert.equal(again[0].attrs.floatType, 'tablehere');
  assert.equal(serialize(again[0]), serialize(imported[0]));
});
