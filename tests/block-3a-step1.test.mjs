import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  referencePackageConfiguration, packageConfiguration,
} from '../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const matrix = JSON.parse(readFileSync(new URL('./fixtures/xelatex-3a/acceptance.json', import.meta.url), 'utf8'));
const audit = readFileSync(new URL('../docs/xelatex-documentclass-audit/02-work-breakdown.md', import.meta.url), 'utf8');
const block3A = (() => {
  const start = audit.indexOf('### 块 3A：参考文献、索引与术语表');
  const end = audit.indexOf('### 块 3B', start);
  assert.ok(start >= 0 && end > start, 'block 3A section exists');
  return audit.slice(start, end);
})();

test('acceptance matrix lists exactly the 111 P IDs and 12 E IDs with verbatim options', () => {
  const pSection = block3A.slice(block3A.indexOf('#### 宏包（111 项）'), block3A.indexOf('#### 环境（12 项）'));
  const eSection = block3A.slice(block3A.indexOf('#### 环境（12 项）'));
  const pRows = [...pSection.matchAll(/^\| (P\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2], m[3].trim() === '—' ? null : m[3].trim().replace(/^`|`$/g, '')]);
  const eRows = [...eSection.matchAll(/^\| (E\d+) \| `([^`]*)` \| \d+ \| \d+ \|$/gm)]
    .map(m => [m[1], m[2]]);
  assert.equal(pRows.length, 111);
  assert.equal(eRows.length, 12);
  assert.deepEqual(matrix.packages.map(row => [row.id, row.name, row.options]), pRows);
  assert.deepEqual(matrix.environments.map(row => [row.id, row.name]), eRows);
  const all = [...matrix.packages, ...matrix.environments];
  assert.equal(new Set(all.map(row => row.id)).size, 123, 'each audited ID appears once');
  assert.equal(matrix.packages.length, 111);
  assert.equal(matrix.environments.length, 12);
  for (const row of all) {
    assert.ok(Number.isInteger(row.step) && row.step >= 2 && row.step <= 13, `${row.id} has a target step`);
  }
  const ids = rows => rows.map(row => row.id).sort();
  assert.deepEqual(ids(matrix.packages.filter(row => row.flags.includes('placeholder'))), ['P368', 'P947']);
  assert.deepEqual(ids(matrix.packages.filter(row => row.flags.includes('version-sensitive'))), ['P630']);
  assert.deepEqual(ids(matrix.packages.filter(row => row.flags.includes('class-specific'))), ['P782']);
  assert.deepEqual(ids(matrix.environments.filter(row => row.flags.includes('document-custom'))),
    ['E196', 'E236', 'E399', 'E670']);
  for (const row of matrix.packages.filter(row => row.flags.includes('placeholder') || row.flags.includes('version-sensitive') || row.flags.includes('class-specific'))) {
    assert.equal(row.disposition, 'raw-' + row.flags.find(flag => ['placeholder', 'version-sensitive', 'class-specific'].includes(flag)));
  }
  for (const row of matrix.environments.filter(row => row.flags.includes('document-custom'))) {
    assert.equal(row.disposition, 'raw-document-custom');
  }
});

test('every audited package declaration is read verbatim through the provider view', () => {
  for (const row of matrix.packages) {
    const declaration = '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') + '{' + row.name + '}';
    const source = '\\documentclass{article}\n' + declaration + '\n';
    const view = referencePackageConfiguration(source);
    const provider = view.byName[row.name];
    assert.ok(provider, `${row.id} ${row.name} has a provider row`);
    assert.equal(provider.role, row.role, row.id);
    assert.equal(provider.optionsRaw, row.options, `${row.id} keeps its verbatim options`);
    assert.equal(source.slice(provider.from, provider.to), declaration, `${row.id} keeps its source range`);
    assert.ok(view.families[row.role].includes(row.name), `${row.id} reports its provider family`);
    const placeholder = row.flags.includes('placeholder');
    assert.equal(provider.placeholder, placeholder, `${row.id} placeholder classification`);
    assert.equal(provider.executable, !placeholder, `${row.id} executable status`);
    if (placeholder) {
      assert.deepEqual(provider.placeholderOptions, ['...'], row.id);
      assert.equal(provider.backend, null, row.id);
      assert.equal(provider.optionsRaw, '...', row.id);
    }
    if (row.flags.includes('version-sensitive')) {
      assert.ok(provider.flags.includes('version-sensitive'), row.id);
      assert.deepEqual(provider.semanticOptions, ['accsupp'], row.id);
    }
    if (row.flags.includes('class-specific')) {
      assert.ok(provider.flags.includes('class-specific'), row.id);
    }
    assert.equal(provider.options.length, row.options === null ? 0 : row.options.split(',').length, row.id);
  }
});

test('provider view reads the first effective load and keeps conflicts separate', () => {
  const repeated = referencePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[style=authoryear]{biblatex}\n\\usepackage[style=numeric]{biblatex}\n',
  );
  const [provider] = repeated.providers;
  assert.equal(provider.optionsRaw, 'style=authoryear');
  assert.equal(provider.repeatedLoads.length, 1);
  assert.equal(provider.optionClashes.length, 1);
  assert.equal(provider.optionClashes[0].clash, true);

  const ignored = referencePackageConfiguration(
    '\\documentclass{article}\n\\ifdraft\\usepackage{biblatex}\\fi\n{\\usepackage{natbib}}\n',
  );
  assert.deepEqual(ignored.providers, []);
  assert.deepEqual(ignored.ignoredDeclarations.map(load => load.name), ['biblatex', 'natbib']);

  const opaque = referencePackageConfiguration(
    '\\documentclass{article}\n\\usepackage[style=\\csname style\\endcsname]{biblatex}\n',
  );
  const [opaqueProvider] = opaque.providers;
  assert.equal(opaqueProvider.opaque, true);
  assert.equal(opaqueProvider.executable, false);
  assert.equal(opaqueProvider.optionsRaw, 'style=\\csname style\\endcsname');
  assert.equal(opaqueProvider.backend, null);

  const families = referencePackageConfiguration(
    '\\documentclass{article}\n\\usepackage{cite}\n\\usepackage[authoryear]{natbib}\n\\usepackage[backend=bibtex]{biblatex}\n',
  );
  assert.deepEqual(families.families.citation, ['cite', 'natbib']);
  assert.deepEqual(families.families.bibliography, ['biblatex']);
  assert.equal(families.byName['natbib'].backend, 'bibtex');
  assert.equal(families.byName.biblatex.backend, 'bibtex');
  assert.equal(families.byName.biblatex.backendExplicit, true);
  assert.equal(referencePackageConfiguration('\\documentclass{article}\n\\usepackage{biblatex}\n').byName.biblatex.backend, 'biber');
});

test('environment provider priority prefers local definitions, then effective package loads, then kernel', () => {
  const conditional = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\ifdraft\\usepackage[inline]{enumitem}\\fi\n{\\usepackage{setspace}}\n',
  );
  assert.equal(environmentOwner('enumerate*', conditional).owner, 'unresolved');
  assert.equal(environmentOwner('spacing', conditional).owner, 'unresolved');
  assert.equal(environmentOwner('center', conditional).owner, 'kernel');

  const effective = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[inline]{enumitem}\n\\usepackage{setspace}\n',
  );
  assert.deepEqual(environmentOwner('enumerate*', effective),
    {name: 'enumerate*', owner: 'package', package: 'enumitem', option: 'inline'});
  assert.deepEqual(environmentOwner('spacing', effective),
    {name: 'spacing', owner: 'package', package: 'setspace'});

  const local = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{enumerate*}{A}{B}\n\\usepackage[inline]{enumitem}\n',
  );
  assert.equal(environmentOwner('enumerate*', local).owner, 'document');
  assert.equal(environmentOwner('center', loadEnvironmentDefinitions('\\documentclass{article}\n')).owner, 'kernel');
  assert.equal(environmentOwner('center*', loadEnvironmentDefinitions('\\documentclass{article}\n')).owner, 'unresolved');
});

test('block 3A environments without a verified importer stay byte-faithful Raw', () => {
  for (const row of matrix.environments) {
    if (row.disposition === 'supported') continue;
    const source = '\\begin{' + row.name + '}\n\\bibitem{k} Text.\n\\end{' + row.name + '}';
    const definitions = loadEnvironmentDefinitions('\\documentclass{article}\n');
    const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
    assert.equal(nodes.length, 1, row.name);
    assert.equal(nodes[0].type, 'raw', row.name);
    assert.equal(serialize(nodes[0]), source, row.name);
    const again = importBlocks(serialize(nodes[0]), {engine: 'xelatex', environmentDefinitions: definitions});
    assert.deepEqual(again, nodes, row.name + ' re-imports identically');
  }
  const mixed = 'Before.\n\n\\begin{theindex}\n\\item Alpha, 1\n\\end{theindex}\n\nAfter.';
  const nodes = importBlocks(mixed, {engine: 'xelatex'});
  assert.deepEqual(nodes.map(node => node.type), ['paragraph', 'raw', 'paragraph']);
  assert.equal(serialize(nodes[1]), '\\begin{theindex}\n\\item Alpha, 1\n\\end{theindex}\n\n');
});
