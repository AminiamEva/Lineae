import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  exercisePackageConfiguration, packageConfiguration,
} from '../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const matrix = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3c/acceptance.json', import.meta.url), 'utf8'));
const audit = readFileSync(new URL('../docs/xelatex-documentclass-audit/02-work-breakdown.md', import.meta.url), 'utf8');
const block3C = (() => {
  const start = audit.indexOf('### 块 3C：练习、考试、题目与解答');
  const end = audit.indexOf('### 块 3D', start);
  assert.ok(start >= 0 && end > start, 'block 3C section exists');
  return audit.slice(start, end);
})();

test('acceptance matrix lists exactly the 19 D IDs, 18 P IDs and 48 E IDs with verbatim options', () => {
  const dSection = block3C.slice(block3C.indexOf('#### 文档类（19 项）'), block3C.indexOf('#### 宏包（18 项）'));
  const pSection = block3C.slice(block3C.indexOf('#### 宏包（18 项）'), block3C.indexOf('#### 环境（48 项）'));
  const eSection = block3C.slice(block3C.indexOf('#### 环境（48 项）'));
  const parseOptions = cell => cell.trim() === '—' ? null : cell.trim().replace(/^`|`$/g, '');
  const dRows = [...dSection.matchAll(/^\| (D\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2], parseOptions(m[3])]);
  const pRows = [...pSection.matchAll(/^\| (P\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2], parseOptions(m[3])]);
  const eRows = [...eSection.matchAll(/^\| (E\d+) \| `([^`]*)` \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2]]);
  assert.equal(dRows.length, 19);
  assert.equal(pRows.length, 18);
  assert.equal(eRows.length, 48);
  assert.deepEqual(matrix.classes.map(row => [row.id, row.name, row.options]), dRows);
  assert.deepEqual(matrix.packages.map(row => [row.id, row.name, row.options]), pRows);
  assert.deepEqual(matrix.environments.map(row => [row.id, row.name]), eRows);
  const all = [...matrix.classes, ...matrix.packages, ...matrix.environments];
  assert.equal(new Set(all.map(row => row.id)).size, 85, 'each audited ID appears once');
  for (const row of all) {
    assert.ok(Number.isInteger(row.step) && row.step >= 1 && row.step <= 4, `${row.id} has a target step`);
  }
  const ids = rows => rows.map(row => row.id).sort();
  assert.deepEqual(ids(matrix.classes.filter(row => row.disposition === 'supported')),
    ['D044', 'D056', 'D103', 'D204', 'D205', 'D206', 'D207', 'D208', 'D209']);
  assert.deepEqual(ids(matrix.classes.filter(row => row.disposition === 'unavailable')), [
    'D007', 'D028', 'D030', 'D036', 'D045', 'D104', 'D105', 'D132', 'D149', 'D216',
  ]);
  assert.deepEqual(ids(matrix.packages.filter(row => row.disposition === 'unavailable')),
    ['P1064', 'P249', 'P642', 'P731', 'P732']);
  assert.deepEqual(ids(matrix.packages.filter(row => row.disposition === 'raw-placeholder')), ['P784']);
  assert.deepEqual(ids(matrix.environments.filter(row => row.disposition === 'supported')), [
    'E010', 'E016', 'E018', 'E062', 'E083', 'E248', 'E250', 'E251', 'E355',
    'E404', 'E433', 'E441', 'E544', 'E630', 'E678', 'E780', 'E790', 'E791',
  ]);
  assert.deepEqual(ids(matrix.environments.filter(row => row.disposition === 'raw-unimplemented')), ['E085']);
  assert.equal(matrix.environments.filter(row => row.disposition === 'raw-document-custom').length, 29);
  for (const row of all) assert.equal(row.step, row.id[0] === 'D' ? 2 : 3, row.id);
  for (const row of matrix.classes) {
    assert.equal(row.disposition, row.flags.includes('unavailable') ? 'unavailable' : 'supported', row.id);
    if (row.disposition === 'supported') assert.ok(row.probe, `${row.id} names a probe case`);
  }
  for (const row of matrix.packages) {
    const expected = row.flags.includes('placeholder') ? 'raw-placeholder'
      : row.flags.includes('unavailable') ? 'unavailable' : 'raw-unimplemented';
    assert.equal(row.disposition, expected, row.id);
    assert.equal(row.flags.includes('unimplemented'), row.disposition !== 'unavailable', row.id);
  }
  for (const row of matrix.environments) {
    const byDisposition = {
      supported: [], 'raw-document-custom': ['document-custom'], 'raw-unimplemented': ['unimplemented'],
    };
    assert.deepEqual(row.flags, byDisposition[row.disposition], row.id);
  }
});

test('every audited package declaration is read verbatim through the exercise provider view', () => {
  for (const row of matrix.packages) {
    const declaration = '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') + '{' + row.name + '}';
    const source = '\\documentclass{article}\n' + declaration + '\n';
    const view = exercisePackageConfiguration(source);
    const provider = view.byName[row.name];
    assert.ok(provider, `${row.id} ${row.name} has a provider row`);
    assert.equal(provider.role, row.role, row.id);
    assert.equal(provider.availability, row.disposition === 'unavailable' ? 'unavailable' : 'installed', row.id);
    assert.equal(provider.optionsRaw, row.options, `${row.id} keeps its verbatim options`);
    assert.equal(source.slice(provider.from, provider.to), declaration, `${row.id} keeps its source range`);
    assert.ok(view.families[provider.role].includes(row.name), `${row.id} reports its provider family`);
    assert.equal(provider.placeholder, row.options === '<options>', row.id);
    assert.equal(provider.executable, row.options !== '<options>', row.id);
    assert.deepEqual(provider.flags, row.flags, row.id);
    assert.equal(provider.options.length, row.options === null ? 0 : row.options.split(',').length, row.id);
  }
});

test('exercise provider view keeps first load, clashes, ignored declarations and opaque options', () => {
  const repeated = exercisePackageConfiguration(
    '\\documentclass{exam}\n\\usepackage[use-ref]{exsheets}\n\\usepackage{exsheets}\n',
  );
  const [provider] = repeated.providers;
  assert.equal(provider.optionsRaw, 'use-ref');
  assert.equal(provider.repeatedLoads.length, 1);
  assert.equal(provider.optionClashes.length, 1);
  assert.equal(provider.optionClashes[0].clash, true);

  const ignored = exercisePackageConfiguration(
    '\\documentclass{article}\n\\ifdraft\\usepackage{xsim}\\fi\n{\\usepackage{probsoln}}\n',
  );
  assert.deepEqual(ignored.providers, []);
  assert.deepEqual(ignored.ignoredDeclarations.map(load => load.name), ['xsim', 'probsoln']);

  const opaque = exercisePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[x=\\csname y\\endcsname]{xsim}\n',
  );
  const [opaqueProvider] = opaque.providers;
  assert.equal(opaqueProvider.opaque, true);
  assert.equal(opaqueProvider.executable, false);
  assert.equal(opaqueProvider.optionsRaw, 'x=\\csname y\\endcsname');
  assert.ok(opaqueProvider.flags.includes('opaque'));

  const unfiltered = packageConfiguration('\\documentclass{article}\n\\usepackage{fancyhdr}\n');
  assert.deepEqual(exercisePackageConfiguration('\\documentclass{article}\n\\usepackage{fancyhdr}\n').providers, []);
  assert.equal(unfiltered.packages[0].name, 'fancyhdr');

  const placeholder = exercisePackageConfiguration('\\documentclass{article}\n\\usepackage[<options>]{exsheets}\n');
  assert.deepEqual(placeholder.placeholders,
    [{name: 'exsheets', optionsRaw: '<options>'}]);
});

test('environment provider priority prefers local definitions, then package loads, then class, then kernel', () => {
  const owner = (preamble, name) => environmentOwner(name, loadEnvironmentDefinitions(preamble));
  const exam = loadEnvironmentDefinitions('\\documentclass{exam}\n');
  for (const name of ['questions', 'parts', 'subparts', 'subsubparts', 'choices',
    'oneparchoices', 'checkboxes', 'oneparcheckboxes', 'solution', 'TheSolution', 'solutionbox']) {
    assert.deepEqual(environmentOwner(name, exam), {name, owner: 'class', className: 'exam'}, name);
  }
  const article = loadEnvironmentDefinitions('\\documentclass{article}\n');
  assert.equal(environmentOwner('parts', article).owner, 'unresolved');

  assert.deepEqual(owner('\\documentclass{exam}\n\\usepackage{exsheets}\n', 'question'),
    {name: 'question', owner: 'package', package: 'exsheets'});
  assert.deepEqual(owner('\\documentclass{exam}\n\\usepackage{exsheets}\n', 'solution'),
    {name: 'solution', owner: 'package', package: 'exsheets'});
  assert.equal(owner('\\documentclass{exam}\n\\usepackage{xsim}\n', 'exercise').package, 'xsim');
  assert.equal(owner('\\documentclass{article}\n\\usepackage{xsim}\n', 'solution').package, 'xsim');
  assert.equal(owner('\\documentclass{article}\n\\usepackage{probsoln}\n', 'defproblem').package, 'probsoln');
  assert.equal(owner('\\documentclass{article}\n\\usepackage{probsoln}\n', 'solution').owner, 'unresolved');
  assert.equal(owner('\\documentclass{article}\n\\usepackage{tasks}\n', 'tasks').package, 'tasks');

  assert.equal(owner('\\documentclass{article}\n\\ifdraft\\usepackage{xsim}\\fi\n', 'exercise').owner, 'unresolved');
  assert.equal(owner('\\documentclass{exam}\n\\usepackage[<options>]{exsheets}\n', 'question').owner, 'unresolved');
  assert.equal(owner('\\documentclass{exam}\n\\usepackage[<options>]{exsheets}\n', 'solution').owner, 'class');
  assert.equal(owner('\\documentclass{article}\n\\usepackage[use-ref]{exsheets}\n\\usepackage{exsheets}\n', 'question').owner,
    'unresolved');

  const local = loadEnvironmentDefinitions('\\documentclass{exam}\n\\newenvironment{parts}{A}{B}\n');
  assert.equal(environmentOwner('parts', local).owner, 'document');
  assert.equal(environmentOwner('center', exam).owner, 'kernel');
});

function replaceText(node, search, replacement) {
  const edited = structuredClone(node);
  let found = false;
  const walk = value => {
    if (found) return;
    if (value.type === 'text' && typeof value.text === 'string' && value.text.includes(search)) {
      value.text = value.text.replace(search, replacement);
      found = true;
      return;
    }
    for (const child of value.content ?? []) walk(child);
  };
  walk(edited);
  assert.ok(found, `text ${JSON.stringify(search)} exists`);
  return edited;
}

test('18 supported exam, xsim, exsheets and probsoln environments import as source-backed scopes', () => {
  const examDefs = loadEnvironmentDefinitions('\\documentclass{exam}\n');
  const examSheets = loadEnvironmentDefinitions('\\documentclass{exam}\n\\usepackage{exsheets}\n');
  const xsimDefs = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{xsim}\n');
  const probDefs = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{probsoln}\n');
  const samples = [
    ...['questions', 'parts', 'subparts', 'subsubparts', 'choices', 'oneparchoices',
      'checkboxes', 'oneparcheckboxes', 'TheSolution'].map(name =>
      [name, `\\begin{${name}}\nHello.\n\\end{${name}}`, examDefs, 'exam']),
    ['solutionbox', '\\begin{solutionbox}{5cm}\nHello.\n\\end{solutionbox}', examDefs, 'exam'],
    ['solution', '\\begin{solution}[0pt]\nHello.\n\\end{solution}', examDefs, 'exam'],
    ['exercise', '\\begin{exercise}[points=2]\nHello.\n\\end{exercise}', xsimDefs, 'article'],
    ['question', '\\begin{question}[name=x]{5}\nHello.\n\\end{question}', examSheets, 'exam'],
    ['question', '\\begin{question}\nHello.\n\\end{question}', examSheets, 'exam'],
    ['question*', '\\begin{question*}{5}\nHello.\n\\end{question*}', examSheets, 'exam'],
    ['solution', '\\begin{solution}[print]\nHello.\n\\end{solution}', examSheets, 'exam'],
    ['solution*', '\\begin{solution*}[print]\nHello.\n\\end{solution*}', examSheets, 'exam'],
    ['defproblem', '\\begin{defproblem}[1][{6}]{diff:sin}[fragile]\nHello.\n\\end{defproblem}', probDefs, 'article'],
    ['onlyproblem', '\\begin{onlyproblem}[fragile]\nHello.\n\\end{onlyproblem}', probDefs, 'article'],
    ['onlysolution', '\\begin{onlysolution}\nHello.\n\\end{onlysolution}', probDefs, 'article'],
  ];
  assert.deepEqual([...new Set(samples.map(sample => sample[0]))].sort(),
    matrix.environments.filter(row => row.disposition === 'supported').map(row => row.name).sort());
  for (const [name, source, environmentDefinitions, documentClass] of samples) {
    const options = {engine: 'xelatex', documentClass, environmentDefinitions};
    const nodes = importBlocks(source + '\n', options);
    assert.equal(nodes.length, 1, name);
    assert.equal(nodes[0].type, 'blockquote', name);
    assert.equal(nodes[0].attrs.latexEnvironment, name, name);
    assert.equal(serialize(nodes[0]), source + '\n', name + ' keeps exact begin/end bytes');
    const again = importBlocks(serialize(nodes[0]), options);
    assert.deepEqual(again, nodes, name + ' re-imports identically');
    const edited = replaceText(nodes[0], 'Hello.', 'Edited.');
    assert.equal(serialize(edited), source.replace('Hello.', 'Edited.') + '\n', name + ' edits only the body text');
  }

  const nested = '\\begin{questions}\nIntro.\n\n\\begin{parts}\n' +
    '\\begin{choices}\n\\choice A\n\\choice B\n\\end{choices}\n\\end{parts}\n\\end{questions}\n';
  const options = {engine: 'xelatex', documentClass: 'exam', environmentDefinitions: examDefs};
  const nestedNodes = importBlocks(nested, options);
  assert.equal(nestedNodes.length, 1);
  assert.equal(nestedNodes[0].type, 'blockquote');
  assert.equal(serialize(nestedNodes[0]), nested);
  const editedNested = replaceText(nestedNodes[0], 'Intro.', 'Welcome.');
  assert.equal(serialize(editedNested), nested.replace('Intro.', 'Welcome.'));
});

test('malformed headers, local definitions and placeholder loads stay Raw', () => {
  const examDefs = loadEnvironmentDefinitions('\\documentclass{exam}\n');
  const examSheets = loadEnvironmentDefinitions('\\documentclass{exam}\n\\usepackage{exsheets}\n');
  const probDefs = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{probsoln}\n');
  const importRaw = (source, environmentDefinitions, documentClass) => {
    const nodes = importBlocks(source, {engine: 'xelatex', documentClass, environmentDefinitions});
    assert.equal(nodes.length, 1, source);
    assert.equal(nodes[0].type, 'raw', source);
    assert.equal(serialize(nodes[0]), source, source);
    return nodes;
  };
  importRaw('\\begin{solutionbox}\nBody.\n\\end{solutionbox}\n', examDefs, 'exam');
  importRaw('\\begin{solutionbox}{5cm\nBody.\n\\end{solutionbox}\n', examDefs, 'exam');
  importRaw('\\begin{defproblem}[1]\nBody.\n\\end{defproblem}\n', probDefs, 'article');
  importRaw('\\begin{question}[name=x\nBody.\n\\end{question}\n', examSheets, 'exam');
  importRaw('\\begin{parts}\nBody.\n\\end{parts}\n', examDefs, 'article');
  importRaw('\\begin{parts}\nBody.\n\\end{parts}\n',
    loadEnvironmentDefinitions('\\documentclass{exam}\n\\newenvironment{parts}{A}{B}\n'), 'exam');
  importRaw('\\begin{solution}\nBody.\n\\end{solution}\n',
    loadEnvironmentDefinitions('\\documentclass{exam}\n\\newenvironment{solution}{A}{B}\n'), 'exam');

  const placeholderDefs = loadEnvironmentDefinitions('\\documentclass{exam}\n\\usepackage[<options>]{exsheets}\n');
  importRaw('\\begin{question}\nBody.\n\\end{question}\n', placeholderDefs, 'exam');
  const solution = importBlocks('\\begin{solution}\nBody.\n\\end{solution}\n',
    {engine: 'xelatex', documentClass: 'exam', environmentDefinitions: placeholderDefs});
  assert.equal(solution[0].type, 'blockquote', 'exam class still owns solution under placeholder exsheets');
});

test('block 3C environments without a verified importer stay byte-faithful Raw', () => {
  for (const row of matrix.environments) {
    if (row.disposition === 'supported') continue;
    const source = '\\begin{' + row.name + '}\nBody.\n\\end{' + row.name + '}';
    const preamble = row.name === 'tasks'
      ? '\\documentclass{article}\n\\usepackage{tasks}\n'
      : '\\documentclass{article}\n';
    const definitions = loadEnvironmentDefinitions(preamble);
    const options = {engine: 'xelatex', documentClass: 'article', environmentDefinitions: definitions};
    const nodes = importBlocks(source, options);
    assert.equal(nodes.length, 1, row.name);
    assert.equal(nodes[0].type, 'raw', row.name);
    assert.equal(serialize(nodes[0]), source, row.name);
    const again = importBlocks(serialize(nodes[0]), options);
    assert.deepEqual(again, nodes, row.name + ' re-imports identically');
  }
});
