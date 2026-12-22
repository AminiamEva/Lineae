import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  specializedPackageConfiguration, packageConfiguration,
} from '../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const matrix = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3b/acceptance.json', import.meta.url), 'utf8'));
const audit = readFileSync(new URL('../docs/xelatex-documentclass-audit/02-work-breakdown.md', import.meta.url), 'utf8');
const block3B = (() => {
  const start = audit.indexOf('### 块 3B：幻灯片、出版商与其他专用文档类');
  const end = audit.indexOf('### 块 3C', start);
  assert.ok(start >= 0 && end > start, 'block 3B section exists');
  return audit.slice(start, end);
})();

test('acceptance matrix lists exactly the 48 D IDs, 11 P IDs and 30 E IDs with verbatim options', () => {
  const dSection = block3B.slice(block3B.indexOf('#### 文档类（48 项）'), block3B.indexOf('#### 宏包（11 项）'));
  const pSection = block3B.slice(block3B.indexOf('#### 宏包（11 项）'), block3B.indexOf('#### 环境（30 项）'));
  const eSection = block3B.slice(block3B.indexOf('#### 环境（30 项）'));
  const parseOptions = cell => cell.trim() === '—' ? null : cell.trim().replace(/^`|`$/g, '');
  const dRows = [...dSection.matchAll(/^\| (D\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2], parseOptions(m[3])]);
  const pRows = [...pSection.matchAll(/^\| (P\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2], parseOptions(m[3])]);
  const eRows = [...eSection.matchAll(/^\| (E\d+) \| `([^`]*)` \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2]]);
  assert.equal(dRows.length, 48);
  assert.equal(pRows.length, 11);
  assert.equal(eRows.length, 30);
  assert.deepEqual(matrix.classes.map(row => [row.id, row.name, row.options]), dRows);
  assert.deepEqual(matrix.packages.map(row => [row.id, row.name, row.options]), pRows);
  assert.deepEqual(matrix.environments.map(row => [row.id, row.name]), eRows);
  const all = [...matrix.classes, ...matrix.packages, ...matrix.environments];
  assert.equal(new Set(all.map(row => row.id)).size, 89, 'each audited ID appears once');
  for (const row of all) {
    assert.ok(Number.isInteger(row.step) && row.step >= 1 && row.step <= 4, `${row.id} has a target step`);
  }
  const ids = rows => rows.map(row => row.id).sort();
  assert.deepEqual(ids(matrix.classes.filter(row => row.flags.includes('unavailable'))), [
    'D106', 'D107', 'D109', 'D112', 'D129', 'D130', 'D197', 'D200',
    'D212', 'D213', 'D214', 'D234', 'D238', 'D280', 'D281', 'D283',
  ]);
  assert.deepEqual(ids(matrix.classes.filter(row => row.flags.includes('placeholder'))), ['D201']);
  assert.deepEqual(ids(matrix.packages.filter(row => row.flags.includes('unavailable'))),
    ['P051', 'P073', 'P1029', 'P899', 'P977']);
  assert.deepEqual(ids(matrix.environments.filter(row => row.disposition === 'supported')),
    ['E025', 'E119', 'E237', 'E285', 'E299', 'E319', 'E395', 'E424']);
  for (const row of matrix.classes) {
    const expected = row.flags.includes('unavailable') ? 'unavailable'
      : row.flags.includes('placeholder') ? 'raw-placeholder' : 'supported';
    assert.equal(row.disposition, expected, row.id);
    if (row.disposition === 'supported') assert.ok(row.probe, `${row.id} names a probe case`);
  }
  for (const row of matrix.packages) {
    assert.equal(row.disposition, row.flags.includes('unavailable') ? 'unavailable' : 'raw-unimplemented', row.id);
  }
  for (const row of matrix.environments) {
    const byDisposition = {
      supported: [], 'raw-document-custom': ['document-custom'],
      'raw-class-specific': ['class-specific'], 'raw-unimplemented': ['unimplemented'],
    };
    assert.deepEqual(row.flags, byDisposition[row.disposition], row.id);
  }
});

test('every audited package declaration is read verbatim through the specialized provider view', () => {
  for (const row of matrix.packages) {
    const declaration = '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') + '{' + row.name + '}';
    const source = '\\documentclass{article}\n' + declaration + '\n';
    const view = specializedPackageConfiguration(source);
    const provider = view.byName[row.name];
    assert.ok(provider, `${row.id} ${row.name} has a provider row`);
    assert.equal(provider.role, row.role, row.id);
    assert.equal(provider.availability, row.disposition === 'unavailable' ? 'unavailable' : 'installed', row.id);
    assert.equal(provider.optionsRaw, row.options, `${row.id} keeps its verbatim options`);
    assert.equal(source.slice(provider.from, provider.to), declaration, `${row.id} keeps its source range`);
    assert.ok(view.families[row.role].includes(row.name), `${row.id} reports its provider family`);
    assert.equal(provider.placeholder, false, row.id);
    assert.equal(provider.executable, true, row.id);
    assert.deepEqual(provider.flags, row.flags, row.id);
    assert.equal(provider.options.length, row.options === null ? 0 : row.options.split(',').length, row.id);
  }
});

test('specialized provider view keeps first load, clashes, ignored declarations and opaque options', () => {
  const repeated = specializedPackageConfiguration(
    '\\documentclass{article}\n\\usepackage[affil-it]{authblk}\n\\usepackage[affil]{authblk}\n',
  );
  const [provider] = repeated.providers;
  assert.equal(provider.optionsRaw, 'affil-it');
  assert.equal(provider.repeatedLoads.length, 1);
  assert.equal(provider.optionClashes.length, 1);
  assert.equal(provider.optionClashes[0].clash, true);

  const ignored = specializedPackageConfiguration(
    '\\documentclass{article}\n\\ifdraft\\usepackage{deslides}\\fi\n{\\usepackage{present}}\n',
  );
  assert.deepEqual(ignored.providers, []);
  assert.deepEqual(ignored.ignoredDeclarations.map(load => load.name), ['deslides', 'present']);

  const opaque = specializedPackageConfiguration(
    '\\documentclass{article}\n\\usepackage[affil=\\csname affil\\endcsname]{authblk}\n',
  );
  const [opaqueProvider] = opaque.providers;
  assert.equal(opaqueProvider.opaque, true);
  assert.equal(opaqueProvider.executable, false);
  assert.equal(opaqueProvider.optionsRaw, 'affil=\\csname affil\\endcsname');
  assert.ok(opaqueProvider.flags.includes('opaque'));

  const unfiltered = packageConfiguration('\\documentclass{article}\n\\usepackage{fancyhdr}\n');
  assert.deepEqual(specializedPackageConfiguration('\\documentclass{article}\n\\usepackage{fancyhdr}\n').providers, []);
  assert.equal(unfiltered.packages[0].name, 'fancyhdr');
});

test('environment provider priority prefers local definitions, then package loads, then class, then kernel', () => {
  const conditional = loadEnvironmentDefinitions('\\documentclass{article}\n\\ifdraft\\usepackage{contract}\\fi\n');
  assert.equal(environmentOwner('contract', conditional).owner, 'unresolved');

  const packageLoaded = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{contract}\n');
  assert.deepEqual(environmentOwner('contract', packageLoaded),
    {name: 'contract', owner: 'package', package: 'contract'});

  const beamer = loadEnvironmentDefinitions('\\documentclass{beamer}\n');
  for (const name of ['frame', 'block', 'alertblock', 'exampleblock', 'columns', 'column', 'beamercolorbox']) {
    assert.deepEqual(environmentOwner(name, beamer), {name, owner: 'class', className: 'beamer'});
  }
  const article = loadEnvironmentDefinitions('\\documentclass{article}\n');
  assert.equal(environmentOwner('frame', article).owner, 'unresolved');
  const europass = loadEnvironmentDefinitions('\\documentclass{europasscv}\n');
  assert.deepEqual(environmentOwner('ecvitemize', europass),
    {name: 'ecvitemize', owner: 'class', className: 'europasscv'});

  const local = loadEnvironmentDefinitions('\\documentclass{beamer}\n\\newenvironment{frame}{A}{B}\n');
  assert.equal(environmentOwner('frame', local).owner, 'document');
  assert.equal(environmentOwner('center', beamer).owner, 'kernel');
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

test('supported beamer and letter environments import as source-backed scopes and round-trip', () => {
  const beamer = loadEnvironmentDefinitions('\\documentclass{beamer}\n');
  const samples = [
    ['frame', '\\begin{frame}<1->[fragile]{Title}{Subtitle}\nHello.\n\\end{frame}'],
    ['frame', '\\begin{frame}\nNo title.\n\\end{frame}'],
    ['frame', '\\begin{frame}{Only title}\nBody.\n\\end{frame}'],
    ['block', '\\begin{block}{Title}\nHello.\n\\end{block}'],
    ['block', '\\begin{block}<2->{Title}\nHello.\n\\end{block}'],
    ['alertblock', '\\begin{alertblock}{Alert}\nHello.\n\\end{alertblock}'],
    ['exampleblock', '\\begin{exampleblock}{Example}\nHello.\n\\end{exampleblock}'],
    ['columns', '\\begin{columns}[T]\nHello.\n\\end{columns}'],
    ['column', '\\begin{column}<1>[c]{0.5\\textwidth}\nHello.\n\\end{column}'],
    ['beamercolorbox', '\\begin{beamercolorbox}[wd=5cm]{block title}\nHello.\n\\end{beamercolorbox}'],
  ];
  for (const [name, source] of samples) {
    const nodes = importBlocks(source, {engine: 'xelatex', documentClass: 'beamer', environmentDefinitions: beamer});
    assert.equal(nodes.length, 1, name);
    assert.equal(nodes[0].type, 'blockquote', name);
    assert.equal(nodes[0].attrs.latexEnvironment, name, name);
    assert.equal(serialize(nodes[0]), source, name + ' keeps exact begin/end bytes');
    const again = importBlocks(serialize(nodes[0]), {engine: 'xelatex', documentClass: 'beamer', environmentDefinitions: beamer});
    assert.deepEqual(again, nodes, name + ' re-imports identically');
    if (source.includes('Hello.')) {
      const edited = replaceText(nodes[0], 'Hello.', 'Edited.');
      assert.equal(serialize(edited), source.replace('Hello.', 'Edited.'), name + ' edits only the body text');
    }
  }

  const nested = '\\begin{frame}{Deck}\nIntro.\n\n\\begin{columns}[T]\n' +
    '\\begin{column}{0.5\\textwidth}\nLeft.\n\\end{column}\n' +
    '\\begin{column}{0.5\\textwidth}\nRight.\n\\end{column}\n\\end{columns}\n\\end{frame}';
  const nestedNodes = importBlocks(nested, {engine: 'xelatex', documentClass: 'beamer', environmentDefinitions: beamer});
  assert.equal(nestedNodes.length, 1);
  assert.equal(nestedNodes[0].type, 'blockquote');
  assert.equal(serialize(nestedNodes[0]), nested);
  const editedNested = replaceText(nestedNodes[0], 'Left.', 'Edited left.');
  assert.equal(serialize(editedNested), nested.replace('Left.', 'Edited left.'));

  const letterSource = '\\begin{letter}{Recipient}\nDear X,\n\\end{letter}';
  const letter = importBlocks(letterSource, {engine: 'xelatex', documentClass: 'letter'});
  assert.equal(letter.length, 1);
  assert.equal(letter[0].type, 'blockquote');
  assert.equal(letter[0].attrs.latexEnvironment, 'letter');
  assert.equal(serialize(letter[0]), letterSource);
  const articleLetter = importBlocks(letterSource, {engine: 'xelatex', documentClass: 'article'});
  assert.equal(articleLetter[0].type, 'raw', 'letter env outside letter/scrlttr2 stays Raw');
});

test('malformed beamer headers fall back to Raw instead of guessing parameters', () => {
  const beamer = loadEnvironmentDefinitions('\\documentclass{beamer}\n');
  for (const source of [
    '\\begin{frame}<1-\\alpha>{Title}\nBody.\n\\end{frame}',
    '\\begin{frame}{Unclosed\nBody.\n\\end{frame}',
    '\\begin{column}{0.5\\textwidth\nBody.\n\\end{column}',
  ]) {
    const nodes = importBlocks(source, {engine: 'xelatex', documentClass: 'beamer', environmentDefinitions: beamer});
    assert.equal(nodes.length, 1);
    assert.equal(nodes[0].type, 'raw', source);
    assert.equal(serialize(nodes[0]), source);
  }
});

test('block 3B environments without a verified importer stay byte-faithful Raw', () => {
  for (const row of matrix.environments) {
    if (row.disposition === 'supported') continue;
    const source = '\\begin{' + row.name + '}\nBody.\n\\end{' + row.name + '}';
    const cls = row.name === 'ecvitemize' || row.name === 'europasscv' ? 'europasscv' : 'article';
    const preamble = '\\documentclass{' + cls + '}\n' + (row.name === 'contract' ? '\\usepackage{contract}\n' : '');
    const definitions = loadEnvironmentDefinitions(preamble);
    const nodes = importBlocks(source, {engine: 'xelatex', documentClass: cls, environmentDefinitions: definitions});
    assert.equal(nodes.length, 1, row.name);
    assert.equal(nodes[0].type, 'raw', row.name);
    assert.equal(serialize(nodes[0]), source, row.name);
    const again = importBlocks(serialize(nodes[0]), {engine: 'xelatex', documentClass: cls, environmentDefinitions: definitions});
    assert.deepEqual(again, nodes, row.name + ' re-imports identically');
  }
  const mixed = 'Before.\n\n\\begin{mybeamer}\nBody.\n\\end{mybeamer}\n\nAfter.';
  const nodes = importBlocks(mixed, {engine: 'xelatex'});
  assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'raw', 'paragraph']);
  assert.equal(serialize(nodes[1]), '\\begin{mybeamer}\nBody.\n\\end{mybeamer}\n\n');
});
