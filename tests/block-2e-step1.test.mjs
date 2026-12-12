import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  exportDocument, graphicsConfiguration, graphicsConfigurations, packageConfiguration,
} from '../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions, parseEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const CORPUS = process.env.LINEAE_CORPUS || 'D:/jeffg/下载/lineae-corpus-535-20261119';
const COMPUTING = join(CORPUS, 'data', 'books', 'gitlab', 'hefferon-toc', 'src', 'computing.cls');
const MEMSTY = join(CORPUS, 'data', 'paper', 'ctan', 'ctan-memoir', 'package', 'memoir', 'doc-src', 'memsty.sty');
const have = file => existsSync(file);
const load = (source, readFile = null) => loadEnvironmentDefinitions(source, {readFile});
const importWith = (source, definitions) => importBlocks(source, {
  engine: 'xelatex', environmentDefinitions: definitions,
});

test('package configuration keeps every ordered option, position and reload', () => {
  const preamble = [
    '\\documentclass{article}',
    '\\usepackage[pdftex, final]{graphicx}',
    '\\usepackage{xcolor,dvipsnames}',
    '\\usepackage[draft, final]{graphicx}',
  ].join('\n');
  const configuration = packageConfiguration(preamble);
  assert.deepEqual(configuration.loads.map(load => [load.name, load.semanticOptions]),
    [['graphicx', ['pdftex', 'final']], ['xcolor', []], ['dvipsnames', []],
      ['graphicx', ['draft', 'final']]]);
  for (const load of configuration.loads) {
    assert.equal(preamble.slice(load.from, load.to).startsWith('\\usepackage'), true);
    assert.equal(preamble.slice(load.optionsFrom, load.optionsFrom + (load.optionsRaw?.length ?? 0)),
      load.optionsRaw ?? '');
  }
  const graphicx = configuration.packages.find(entry => entry.name === 'graphicx');
  assert.equal(graphicx.loads.length, 2);
  assert.deepEqual(graphicx.loads.map(load => load.options.map(option => option.semantic)),
    [['pdftex', 'final'], ['draft', 'final']]);
  assert.equal(configuration.optionClashes.length, 1);
  assert.equal(configuration.optionClashes[0].firstPosition, preamble.indexOf('\\usepackage'));
});

test('identical reloads are harmless and unordered option spellings agree', () => {
  const repeating = packageConfiguration(
    '\\documentclass{article}\n\\usepackage[table,dvipsnames]{xcolor}\n' +
    '\\usepackage[table,dvipsnames]{xcolor}\n');
  assert.equal(repeating.repeatedLoads.length, 1);
  assert.equal(repeating.repeatedLoads[0].clash, false);
  assert.equal(repeating.optionClashes.length, 0);
  const reordered = packageConfiguration(
    '\\documentclass{article}\n\\usepackage[a,b]{demo}\n\\usepackage[b,a]{demo}\n');
  assert.equal(reordered.optionClashes.length, 0);
  assert.deepEqual(reordered.packages[0].loads.map(load => load.options.map(option => option.semantic)),
    [['a', 'b'], ['b', 'a']]);
  const bare = packageConfiguration('\\documentclass{article}\n\\usepackage[a]{demo}\n\\usepackage{demo}\n');
  assert.equal(bare.optionClashes.length, 1);
  assert.deepEqual(bare.optionClashes[0].firstOptions.map(option => option.semantic), ['a']);
});

test('graphicx and graphics default to xetex and keep explicit drivers untouched', () => {
  const graphicx = graphicsConfiguration('\\documentclass{article}\n\\usepackage{graphicx}\n');
  assert.equal(graphicx.interface, 'graphicx');
  assert.equal(graphicx.driver, 'xetex');
  assert.equal(graphicx.explicitDriver, null);
  assert.equal(graphicx.supported, true);
  assert.equal(graphicx.draft, false);
  assert.equal(graphicx.final, true);

  const graphics = graphicsConfiguration('\\documentclass{article}\n\\usepackage{graphics}\n');
  assert.equal(graphics.interface, 'graphics');
  assert.equal(graphics.driver, 'xetex');
  assert.equal(graphics.supported, true);

  const pdftex = graphicsConfiguration('\\documentclass{article}\n\\usepackage[pdftex]{graphicx}\n');
  assert.deepEqual([pdftex.driver, pdftex.explicitDriver, pdftex.supported],
    ['pdftex', 'pdftex', false]);
  assert.match(pdftex.unsupportedReason, /not the xetex driver/);

  const final = graphicsConfiguration('\\documentclass{article}\n\\usepackage[pdftex,final]{graphicx}\n');
  assert.deepEqual([final.driver, final.supported, final.draft, final.finalOption],
    ['pdftex', false, false, true]);

  const dvips = graphicsConfiguration('\\documentclass{article}\n\\usepackage[dvips]{graphics}\n');
  assert.deepEqual([dvips.driver, dvips.explicitDriver, dvips.supported],
    ['dvips', 'dvips', false]);
});

test('draft, demo and final follow declaration order without changing the driver', () => {
  const draft = graphicsConfiguration('\\documentclass{article}\n\\usepackage[draft]{graphicx}\n');
  assert.deepEqual([draft.driver, draft.draft, draft.final, draft.demo], ['xetex', true, false, false]);
  const demo = graphicsConfiguration('\\documentclass{article}\n\\usepackage[demo]{graphicx}\n');
  assert.deepEqual([demo.driver, demo.draft, demo.demo, demo.mode], ['xetex', false, true, 'demo']);
  const final = graphicsConfiguration('\\documentclass{article}\n\\usepackage[draft,final]{graphicx}\n');
  assert.deepEqual([final.draft, final.finalOption, final.mode], [false, true, 'final']);
  const draftLast = graphicsConfiguration('\\documentclass{article}\n\\usepackage[final,draft]{graphicx}\n');
  assert.deepEqual([draftLast.draft, draftLast.finalOption, draftLast.mode], [true, false, 'draft']);
  const both = graphicsConfigurations(
    '\\documentclass{article}\n\\usepackage[dvips]{graphics}\n\\usepackage{graphicx}\n');
  assert.deepEqual(both.map(config => [config.interface, config.driver]),
    [['graphics', 'dvips'], ['graphicx', 'xetex']]);
  assert.equal(graphicsConfiguration(
    '\\documentclass{article}\n\\usepackage[dvips]{graphics}\n\\usepackage{graphicx}\n').interface,
  'graphicx');
});

test('an unknown graphics driver stays source-faithful and unsupported', () => {
  const unknown = graphicsConfiguration('\\documentclass{article}\n\\usepackage[...]{graphicx}\n');
  assert.deepEqual([unknown.driver, unknown.unknown, unknown.supported], ['xetex', true, false]);
  assert.equal(unknown.options.map(option => option.semantic).join(','), '...');
  const dynamic = graphicsConfiguration(
    '\\documentclass{article}\n\\usepackage[\\driveroption]{graphicx}\n');
  assert.deepEqual([dynamic.opaque, dynamic.supported], [true, false]);
  assert.match(dynamic.unsupportedReason, /not literal/);
});

test('package re-export is byte-identical and does not inject a driver', () => {
  for (const eol of ['\n', '\r\n']) {
    const source = [
      '\\documentclass{article}',
      '\\usepackage[pdftex,final]{graphicx}',
      '\\usepackage{graphics}',
      '\\begin{document}',
      'Body with an image.',
      '',
      '\\end{document}',
      '',
    ].join(eol);
    const parsed = parseDocument(source);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')), source);
    const definitions = load(parsed.start);
    const body = parsed.blocks.flatMap(block => importWith(block, definitions)).map(serialize).join('');
    assert.equal(body.replace(/\r\n/g, '\n'), parsed.blocks.join('').replace(/\r\n/g, '\n'));
    const exported = exportDocument(parsed, body);
    assert.ok(exported.startsWith(parsed.start));
    assert.equal(exported.includes('\\usepackage[pdftex,final]{graphicx}'), true);
    assert.equal(exported.includes('\\usepackage{graphics}'), true);
    assert.equal(/\\usepackage\[xetex\]/.test(exported), false);
    if (eol === '\n') assert.equal(exported, source);
  }
});

test('loaded document state carries the source-backed package configuration', () => {
  const loaded = load('\\documentclass{article}\n\\usepackage[pdftex,final]{graphicx}\n' +
    '\\usepackage[draft]{graphicx}\n');
  const configuration = loaded.packageConfiguration;
  assert.equal(configuration.optionClashes.length, 1);
  assert.equal(configuration.loads[0].name, 'graphicx');
  assert.deepEqual(loaded.graphics.map(config => [config.interface, config.driver, config.supported]),
    [['graphicx', 'pdftex', false]]);
  const graphics = graphicsConfiguration(
    '\\documentclass{article}\n\\usepackage[pdftex,final]{graphicx}\n');
  assert.equal(graphics.driver, 'pdftex');
  assert.equal(graphics.supported, false);
});

test('class and local style definitions are owned by the declaring file', () => {
  const style = [
    '\\newenvironment{projectbox}[2][red]{box:#1}{endbox}',
    '\\NewDocumentEnvironment{projectfigure}{O{} m}{figure:#1}{endfigure}',
    '\\newfloat{tablehere}{H}{lof}[section]',
    '\\DeclareFloatingEnvironment[fileext=loe,placement=htp]{exercise}',
    '\\newenvironment{mystery}{A}{B}',
  ].join('\n');
  const source = '\\documentclass{article}\n\\usepackage{projectstyle}\n';
  const loaded = load(source, name => name === 'projectstyle.sty' ? style : null);
  for (const name of ['projectbox', 'projectfigure', 'tablehere', 'exercise', 'mystery']) {
    const owner = environmentOwner(name, loaded);
    assert.equal(owner.owner, 'document', name);
    assert.equal(owner.origin, 'projectstyle.sty', name);
  }
  const table = environmentOwner('tablehere', loaded).definition;
  assert.deepEqual([table.kind, table.placement, table.extension, table.within],
    ['float', 'H', 'lof', 'section']);
  const exercise = environmentOwner('exercise', loaded).definition;
  assert.deepEqual([exercise.kind, exercise.declaration], ['float', 'DeclareFloatingEnvironment']);
  assert.deepEqual(loaded.floats.get('tablehere'), table);
});

test('the corpus computing class registers its newfloat tablehere in owner scope', {
  skip: !have(COMPUTING),
}, () => {
  const style = readFileSync(COMPUTING, 'utf8');
  const loaded = load('\\documentclass{computing}\n', name => name === 'computing.cls' ? style : null);
  const owner = environmentOwner('tablehere', loaded);
  assert.equal(owner.owner, 'document');
  assert.equal(owner.origin, 'computing.cls');
  assert.deepEqual([owner.definition.kind, owner.definition.placement, owner.definition.extension],
    ['float', 'H', 'lof']);
});

test('the memoir newfloat signature keeps its leading within counter', {
  skip: !have(MEMSTY),
}, () => {
  const style = readFileSync(MEMSTY, 'utf8');
  const loaded = load('\\documentclass{memoir}\n\\usepackage{memsty}\n',
    name => name === 'memsty.sty' ? style : null);
  const owner = environmentOwner('tegresult', loaded);
  assert.equal(owner.owner, 'document');
  assert.equal(owner.origin, 'memsty.sty');
  assert.deepEqual([owner.definition.signature, owner.definition.within,
    owner.definition.extension, owner.definition.placement],
  ['memoir', 'chapter', 'loe', null]);
  assert.match(owner.definition.captionTitle, /\\captegresult/);
});

test('a locally redefined figure stays Raw instead of using the kernel parser', () => {
  const block = '\\begin{figure}[H]\n\\centering\n\\includegraphics{plot.png}\n' +
    '\\caption{Plot}\n\\end{figure}';
  const plain = load('\\documentclass{article}\n\\usepackage{graphicx}\n');
  const [structured] = importWith(block, plain);
  assert.equal(structured.type, 'documentImage');
  const redefined = load('\\documentclass{article}\n\\usepackage{graphicx}\n' +
    '\\renewenvironment{figure}[1][H]{\\begin{center}}{\\end{center}}\n');
  const [raw] = importWith(block, redefined);
  assert.equal(raw.type, 'raw');
  assert.equal(serialize(raw), block);
});

test('unknown and not-yet-modelled environments remain byte-exact Raw', () => {
  const unknown = '\\begin{unknownbox}\nText\n\\end{unknownbox}';
  const plain = load('\\documentclass{article}\n');
  const [unknownNode] = importWith(unknown, plain);
  assert.equal(unknownNode.type, 'raw');
  assert.equal(serialize(unknownNode), unknown);

  const declared = load('\\documentclass{article}\n\\usepackage{float}\n' +
    '\\newfloat{tablehere}{H}{lof}\n');
  const tablehere = '\\begin{tablehere}\n\\caption{Here}\n\\end{tablehere}';
  const [floatNode] = importWith(tablehere, declared);
  assert.equal(floatNode.type, 'raw');
  assert.equal(serialize(floatNode), tablehere);
});

test('environment definition parsing rejects a dynamic float name', () => {
  const {definitions, floats} = parseEnvironmentDefinitions(
    '\\documentclass{article}\n\\newfloat{\\floatname}{H}{lof}\n');
  assert.equal(definitions.has('\\floatname'), false);
  assert.equal(floats.size, 0);
});
