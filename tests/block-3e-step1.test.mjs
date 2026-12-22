import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  environmentOwner, loadEnvironmentDefinitions, literalEnvironmentRecord,
} from '../apps/web/latex/environment-definitions.mjs';
import {literalPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {literalCaptureEnvironments} from '../apps/web/latex/source-structure.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const matrix = JSON.parse(readFileSync(
  new URL('./fixtures/xelatex-3e/acceptance.json', import.meta.url), 'utf8'));
const edgeCases = JSON.parse(readFileSync(
  new URL('./fixtures/xelatex-3e/edge-cases.json', import.meta.url), 'utf8'));
const audit = readFileSync(new URL('../docs/xelatex-documentclass-audit/02-work-breakdown.md', import.meta.url), 'utf8');
const block3E = (() => {
  const start = audit.indexOf('### 块 3E：');
  const end = audit.indexOf('### 块 3F', start);
  assert.ok(start >= 0 && end > start, 'block 3E section exists');
  return audit.slice(start, end);
})();
const ENVIRONMENT_ROWS = new Map(matrix.environments.map(row => [row.id, row]));
const PACKAGE_ROWS = new Map(matrix.packages.map(row => [row.id, row]));

function normalizeOptions(text) {
  const value = String(text ?? '').trim();
  return value === '—' || value === '-' || value === '' ? null : value.replace(/^`|`$/g, '');
}

function fixturePreamble(row, eol = '\n') {
  const fixture = row.fixture;
  const lines = [`\\documentclass{${fixture.documentClass}}`];
  for (const pkg of fixture.packages ?? []) {
    lines.push('\\usepackage' + (pkg.options == null ? '' : '[' + pkg.options + ']') + '{' + pkg.name + '}');
  }
  const header = lines.join(eol) + eol + (fixture.localPreamble ?? '').replaceAll('\n', eol);
  const providerFiles = fixture.providerFiles ?? {};
  return {header, providerFiles};
}

function loadRow(row) {
  const {header, providerFiles} = fixturePreamble(row);
  const environmentDefinitions = loadEnvironmentDefinitions(header, {
    readFile: name => Object.hasOwn(providerFiles, name) ? providerFiles[name] : null,
  });
  return {header, environmentDefinitions};
}

function environmentSource(row, body, eol) {
  const text = body ? body.replaceAll('\n', eol) + eol : '';
  return row.begin + eol + text + row.end;
}

test('acceptance matrix lists exactly the 17 P IDs and 31 E IDs with verbatim options', () => {
  const pStart = block3E.indexOf('#### 宏包（17 项）');
  const eStart = block3E.indexOf('#### 环境（31 项）');
  assert.ok(pStart >= 0 && eStart > pStart, 'block 3E package/environment headings exist');
  const pRows = [...block3E.slice(pStart, eStart).matchAll(/^\| (P\d+) \| `([^`]*)` \| ([^|]*?) \| \d+ \| \d+ \|$/gm)]
    .map(match => [match[1], match[2], normalizeOptions(match[3])]);
  const eRows = [...block3E.slice(eStart).matchAll(/^\| (E\d+) \| `([^`]*)` \| \d+ \| \d+ \|$/gm)]
    .map(match => [match[1], match[2]]);
  assert.equal(pRows.length, 17);
  assert.equal(eRows.length, 31);
  assert.deepEqual(matrix.packages.map(row => [row.id, row.name, row.options]), pRows);
  assert.deepEqual(matrix.environments.map(row => [row.id, row.name]), eRows);
  const all = [...matrix.packages, ...matrix.environments];
  assert.equal(all.length, 48);
  assert.equal(new Set(all.map(row => row.id)).size, 48, 'each audited ID appears once');
  for (const row of all) {
    assert.ok(Array.isArray(row.sideEffects ?? []), `${row.id} sideEffects`);
    assert.equal(typeof row.path, 'string', `${row.id} path`);
    assert.ok(['structured', 'safe-subset', 'raw'].includes(row.support), `${row.id} support`);
  }
  assert.deepEqual(matrix.packages.filter(row => row.support === 'safe-subset').map(row => row.id),
    ['P031', 'P037', 'P044', 'P048', 'P115', 'P120', 'P349', 'P350', 'P351', 'P352', 'P353', 'P633', 'P1063']);
  assert.deepEqual(matrix.packages.filter(row => row.support === 'structured').map(row => row.id), []);
  assert.deepEqual(matrix.environments.filter(row => row.support === 'structured').map(row => row.id), ['E022', 'E815']);
  assert.deepEqual(matrix.environments.filter(row => row.support === 'safe-subset').map(row => row.id),
    ['E036', 'E044', 'E045', 'E075', 'E167', 'E177', 'E256', 'E265', 'E348', 'E365', 'E423', 'E454', 'E528', 'E530', 'E650']);
  assert.equal(matrix.environments.filter(row => row.support === 'raw').length, 14);
  assert.deepEqual(matrix.packages.filter(row => row.flags.includes('unresolved-provider')).map(row => row.id), ['P980']);
});

test('every audited package declaration and option list is read verbatim through the 3E provider view', () => {
  for (const row of matrix.packages) {
    const declaration = '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') +
      '{' + row.name + '}';
    const source = '\\documentclass{article}\n' + declaration + '\n';
    const view = literalPackageConfiguration(source);
    const provider = view.byName[row.name];
    assert.ok(provider, `${row.id} ${row.name} has a provider row`);
    assert.equal(provider.role, row.role, row.id);
    assert.equal(provider.optionsRaw, row.options, `${row.id} keeps verbatim options`);
    assert.equal(source.slice(provider.from, provider.to), declaration, `${row.id} keeps its source range`);
    assert.deepEqual(provider.environments, row.environments, `${row.id} environments`);
    assert.equal(provider.capture, row.capture, `${row.id} capture`);
    assert.equal(provider.support, row.support, `${row.id} support`);
    assert.equal(provider.path, row.path, `${row.id} path`);
    assert.deepEqual(provider.sideEffects, row.sideEffects, `${row.id} side effects`);
    assert.deepEqual(provider.flags ?? [], row.flags, `${row.id} flags`);
    assert.deepEqual(provider.requires ?? [], row.requires ?? [], `${row.id} requires`);
    assert.deepEqual(provider.affects ?? [], row.affects ?? [], `${row.id} affects`);
    assert.equal(provider.placeholder, false, row.id);
    assert.equal(provider.executable, !row.flags.includes('unresolved-provider'), row.id);
    const expectedSemantics = row.options === null ? [] : row.options.split(',').map(option => option.trim());
    assert.deepEqual(provider.semanticOptions, expectedSemantics, `${row.id} semantic options`);
    assert.equal(provider.options.length, expectedSemantics.length, row.id);
    assert.equal(view.declarations.length, 1, row.id);
    assert.equal(view.declarations[0].optionsRaw, row.options, row.id);

    const loaded = loadEnvironmentDefinitions(source);
    const unloaded = loadEnvironmentDefinitions('\\documentclass{article}\n');
    for (const environment of row.environments) {
      const owner = environmentOwner(environment, loaded);
      assert.equal(owner.owner, 'package', `${row.id} owns ${environment} when loaded`);
      assert.equal(owner.package, row.name, `${row.id} package owner`);
      if (row.name === 'verbatim' && (environment === 'verbatim' || environment === 'verbatim*')) {
        assert.equal(environmentOwner(environment, unloaded).owner, 'kernel',
          `${environment} falls back to kernel when verbatim package is not loaded`);
      } else {
        assert.equal(environmentOwner(environment, unloaded).owner, 'unresolved',
          `${row.id} does not grant ${environment} before loading`);
      }
    }
    if (row.requires?.length) {
      assert.deepEqual(provider.missingRequires, row.requires, row.id);
      const withCore = literalPackageConfiguration('\\documentclass{article}\n\\usepackage{algorithmicx}\n' +
        declaration + '\n');
      assert.deepEqual(withCore.byName[row.name].missingRequires, [], row.id);
    }
  }
  const conditional = literalPackageConfiguration(
    '\\documentclass{article}\n\\ifdraft\\usepackage{listings}\\fi\n{\\usepackage{fancyvrb}}\n');
  assert.deepEqual(conditional.providers, []);
  assert.deepEqual(conditional.ignoredDeclarations.map(load => load.name), ['listings', 'fancyvrb']);
  const noend = literalPackageConfiguration('\\documentclass{article}\n\\usepackage[noend]{algpseudocode}\n');
  assert.equal(noend.byName.algpseudocode.optionsRaw, 'noend');
  assert.deepEqual(noend.byName.algpseudocode.semanticOptions, ['noend']);
});

test('every environment occurrence records provider, parameters, options, bytes, newline and support', () => {
  for (const row of matrix.environments) {
    const {environmentDefinitions, header} = loadRow(row);
    const eol = row.newline === 'crlf' ? '\r\n' : '\n';
    const source = environmentSource(row, row.body, eol);
    const record = literalEnvironmentRecord(source, {environmentDefinitions});
    assert.ok(record, row.id);
    assert.equal(record.name, row.name, row.id);
    assert.equal(record.closed, true, row.id);
    assert.equal(record.unbounded, false, row.id);
    assert.equal(record.newline, row.newline, row.id);
    assert.deepEqual(record.parameters, row.parameters, row.id);
    assert.equal(record.argumentCounts.required, row.parameters.required, row.id);
    assert.ok(record.argumentCounts.optional <= row.parameters.optional, row.id);
    assert.deepEqual(record.packageOptions, row.packageOptions, row.id);
    assert.equal(record.capture, row.capture, row.id);
    assert.equal(record.safety, row.support, row.id);
    assert.equal(record.capture === 'literal' || record.capture === 'opaque', true, row.id);
    assert.equal(record.beginLine, row.begin, row.id);
    assert.equal(record.begin, row.begin + eol, row.id);
    assert.equal(record.body, row.body ? row.body.replaceAll('\n', eol) + eol : '', row.id);
    assert.equal(record.end, row.end, row.id);
    assert.equal(record.endMarker, row.end, row.id);
    assert.equal(record.source, source, row.id);
    assert.equal(record.provider.kind, row.provider.kind, row.id);
    if (row.provider.kind === 'package') {
      assert.equal(record.provider.package, row.provider.package ?? row.provider.name, row.id);
    } else if (row.provider.kind !== 'unresolved') {
      assert.equal(record.provider.name, row.provider.name, row.id);
    }
    if (row.provider.origin) assert.equal(record.provider.origin, row.provider.origin, row.id);
    if (row.provider.base) assert.equal(record.provider.base, row.provider.base, row.id);
    assert.equal(record.localDefinitions.length > 0, row.localDefinitionActive, row.id);
    assert.equal(record.localDefinition != null, row.localDefinitionActive, row.id);
    assert.ok(row.localRedefinitions.length > 0, row.id);

    const empty = loadEnvironmentDefinitions('\\documentclass{article}\n');
    const emptyOwner = environmentOwner(row.name, empty);
    assert.equal(emptyOwner.owner, row.provider.kind === 'kernel' ? 'kernel' : 'unresolved',
      `${row.id} ${row.name} provider requires actual load/definition`);

    const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions});
    assert.equal(nodes.length, 1, row.id);
    const expectedType = {E022: 'codeBlock', E036: 'codeBlock', E044: 'codeBlock',
      E045: 'codeBlock', E075: 'codeBlock',
      E167: 'blockquote', E177: 'blockquote', E256: 'mathBlock', E265: 'blockquote',
      E348: 'codeBlock', E423: 'codeBlock', E454: 'codeBlock', E528: 'codeBlock',
      E530: 'blockquote', E650: 'codeBlock', E815: 'codeBlock'}[row.id] ?? 'raw';
    assert.equal(nodes[0].type, expectedType, row.id);
    if (expectedType !== 'raw') {
      assert.equal(serialize(nodes[0]).trimEnd(), source.trimEnd(), row.id);
    } else {
      assert.equal(serialize(nodes[0]), source, row.id);
    }
    const twice = importBlocks(serialize(nodes[0]), {engine: 'xelatex', environmentDefinitions});
    assert.deepEqual(twice, nodes, row.id + ' reimport fixity');

    const full = header + '\\begin{document}' + eol + source + eol + '\\end{document}' + eol;
    const parsed = parseDocument(full);
    assert.ok(parsed, row.id + ' full document parses');
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, full, row.id + ' full bytes');
    const documentNodes = parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions}));
    const exported = serialize({type: 'doc', content: documentNodes});
    assert.equal(exported.trimEnd(), (source + eol).trimEnd(), row.id + ' no-op export');
    const reparsed = parseDocument(parsed.start + exported + parsed.end);
    assert.ok(reparsed, row.id + ' exported document parses');
    const reexported = serialize({type: 'doc', content: reparsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions}))});
    assert.equal(reexported, exported, row.id + ' full-document reimport fixity');
  }
});

test('local definitions win and definitions inside literal/example bodies never leak outward', () => {
  const listingOverride = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{listings}\n\\newenvironment{lstlisting}{A}{B}\n');
  const listingRow = ENVIRONMENT_ROWS.get('E044');
  const eol = '\n';
  const listingSource = environmentSource(listingRow, listingRow.body, eol);
  const listingRecord = literalEnvironmentRecord(listingSource, {environmentDefinitions: listingOverride});
  assert.equal(listingRecord.provider.kind, 'document');
  assert.equal(listingRecord.safety, 'raw');
  assert.deepEqual(importBlocks(listingSource, {engine: 'xelatex', environmentDefinitions: listingOverride}),
    [{type: 'raw', attrs: {source: listingSource}}]);

  const verbatimOverride = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\renewenvironment{verbatim}{A}{B}\n');
  const verbatimSource = environmentSource(ENVIRONMENT_ROWS.get('E022'), 'code', eol);
  assert.equal(literalEnvironmentRecord(verbatimSource, {environmentDefinitions: verbatimOverride}).safety, 'raw');
  assert.deepEqual(importBlocks(verbatimSource, {engine: 'xelatex', environmentDefinitions: verbatimOverride}),
    [{type: 'raw', attrs: {source: verbatimSource}}]);

  const customLiteral = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{myexample}{\\verbatim}{\\endverbatim}\n' +
    '\\begin{myexample}\n\\newenvironment{Leak}{A}{B}\n\\end{myexample}\n');
  assert.equal(environmentOwner('myexample', customLiteral).owner, 'document');
  assert.equal(customLiteral.definitions.get('myexample').literal, true);
  assert.equal(literalCaptureEnvironments(customLiteral).has('myexample'), true);
  assert.equal(environmentOwner('Leak', customLiteral).owner, 'unresolved');

  const fancyExample = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{fancyvrb,fancyvrb-ex}\n' +
    '\\begin{SideBySideExample}\n\\DefineVerbatimEnvironment{Leak}{Verbatim}{}\n\\end{SideBySideExample}\n' +
    '\\DefineVerbatimEnvironment{Outer}{Verbatim}{gobble=2}\n');
  assert.equal(environmentOwner('Leak', fancyExample).owner, 'unresolved');
  assert.equal(environmentOwner('Outer', fancyExample).owner, 'document');
  assert.equal(fancyExample.definitions.get('Outer').literal, true);
  assert.equal(fancyExample.definitions.get('Outer').base, 'Verbatim');
  const outerRecord = literalEnvironmentRecord('\\begin{Outer}\n x\n\\end{Outer}', {
    environmentDefinitions: fancyExample,
  });
  assert.equal(outerRecord.provider.kind, 'document');
  assert.equal(outerRecord.provider.base, 'fancyvrb');
  assert.equal(outerRecord.safety, 'safe-subset');

  for (const row of matrix.environments.filter(row =>
    ['E711', 'E748', 'E754', 'E793'].includes(row.id))) {
    const {environmentDefinitions} = loadRow(row);
    assert.equal(environmentDefinitions.definitions.has(row.name), false,
      `${row.id} definition inside a literal/example body must not become outer`);
    const source = environmentSource(row, row.body, '\n');
    const record = literalEnvironmentRecord(source, {environmentDefinitions});
    assert.equal(record.provider.kind, 'unresolved', row.id);
    assert.equal(record.localDefinitions.length, 0, row.id);
    assert.deepEqual(importBlocks(source, {engine: 'xelatex', environmentDefinitions}),
      [{type: 'raw', attrs: {source}}], row.id);
  }

  const usrguide = loadEnvironmentDefinitions(
    '\\documentclass{article}\n' +
    '\\begin{verbatim}\n\\NewDocumentEnvironment{MyVerbatim}{!O{\\ttfamily} c}{A}{B}\n\\end{verbatim}\n' +
    '\\NewDocumentEnvironment{MyVerbatim}{!O{\\ttfamily} c}{\\begin{center}#1#2\\end{center}}{}\n');
  assert.equal(environmentOwner('MyVerbatim', usrguide).owner, 'document');
  assert.match(usrguide.definitions.get('MyVerbatim').spec, /\bc\b|c/);
  assert.equal(usrguide.definitions.get('MyVerbatim').literal, true);
  assert.equal(usrguide.definitionHistory.filter(entry => entry.name === 'MyVerbatim').length, 1);
  const xparseRecord = literalEnvironmentRecord('\\begin{MyVerbatim}[\\ttfamily\\itshape]\n$x$\n\\end{MyVerbatim}', {
    environmentDefinitions: usrguide,
  });
  assert.equal(xparseRecord.provider.kind, 'document');
  assert.equal(xparseRecord.safety, 'raw');
  assert.equal(xparseRecord.localDefinition.spec, '!O{\\ttfamily} c');
  assert.notEqual(xparseRecord.provider.base, 'fancyvrb');
});

test('all 31 environments preserve LF/CRLF, UTF-8, tabs, empty and adversarial literal bodies', () => {
  for (const row of matrix.environments) {
    const {environmentDefinitions} = loadRow(row);
    for (const variant of edgeCases.variants) {
      const name = variant.name;
      const eol = variant.newline === 'crlf' ? '\r\n' : '\n';
      const fakeBody = variant.body.replaceAll('{END}', row.end);
      const source = environmentSource(row, fakeBody, eol);
      const record = literalEnvironmentRecord(source, {environmentDefinitions});
      assert.equal(record.name, row.name, `${row.id} ${name}`);
      assert.equal(record.closed, true, `${row.id} ${name}`);
      assert.equal(record.newline, name === 'crlf' || name === 'fake-end' ? 'crlf' : 'lf',
        `${row.id} ${name}`);
      assert.equal(record.body, fakeBody ? fakeBody.replaceAll('\n', eol) + eol : '',
        `${row.id} ${name} body bytes`);
      assert.equal(record.endMarker, row.end, `${row.id} ${name} real end not fake`);
      assert.equal(record.source, source, `${row.id} ${name}`);
      const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions});
      assert.equal(nodes.length, 1, `${row.id} ${name}`);
      const structuredType = {E022: 'codeBlock', E036: 'codeBlock', E044: 'codeBlock',
        E045: 'codeBlock', E075: 'codeBlock',
        E167: 'blockquote', E177: ['raw', 'blockquote'], E256: ['mathBlock', 'raw'],
        E265: ['blockquote', 'raw'], E348: 'codeBlock', E423: 'codeBlock',
        E454: 'codeBlock', E528: 'codeBlock', E530: ['blockquote', 'raw'],
        E650: 'codeBlock', E815: 'codeBlock', E365: ['raw', 'blockquote']}[row.id];
      if (Array.isArray(structuredType)) {
        assert.ok(structuredType.includes(nodes[0].type), `${row.id} ${name}`);
      } else {
        assert.equal(nodes[0].type, structuredType ?? 'raw', `${row.id} ${name}`);
      }
      if (nodes[0].type === 'raw') {
        assert.equal(serialize(nodes[0]), source, `${row.id} ${name}`);
      } else {
        assert.equal(serialize(nodes[0]).trimEnd(), source.trimEnd(), `${row.id} ${name}`);
      }
      assert.deepEqual(importBlocks(serialize(nodes[0]), {
        engine: 'xelatex', environmentDefinitions,
      }), nodes, `${row.id} ${name} reimport`);
    }

    const unclosedBody = edgeCases.unclosedBody;
    const unclosedEol = row.newline === 'crlf' ? '\r\n' : '\n';
    const unclosed = row.begin + unclosedEol +
      unclosedBody.replaceAll('\n', unclosedEol) + unclosedEol;
    const record = literalEnvironmentRecord(unclosed, {environmentDefinitions});
    assert.equal(record.closed, false, row.id + ' unclosed');
    assert.equal(record.unbounded, true, row.id + ' unclosed');
    assert.equal(record.body, unclosedBody.replaceAll('\n', unclosedEol) + unclosedEol, row.id + ' unclosed body');
    assert.equal(record.end, '', row.id + ' unclosed end');
    const nodes = importBlocks(unclosed, {engine: 'xelatex', environmentDefinitions});
    assert.equal(nodes.length, 1, row.id + ' unclosed nodes');
    assert.equal(nodes[0].type, 'raw', row.id + ' unclosed Raw');
    assert.equal(serialize(nodes[0]), unclosed, row.id + ' unclosed bytes');
    assert.deepEqual(importBlocks(serialize(nodes[0]), {
      engine: 'xelatex', environmentDefinitions,
    }), nodes, row.id + ' unclosed reimport');
  }
});

test('provider resolution keeps package/class/local distinctions and does not invent providers', () => {
  const seminar = loadRow(ENVIRONMENT_ROWS.get('E163'));
  assert.equal(environmentOwner('LVerbatim', seminar.environmentDefinitions).owner, 'unresolved');
  assert.equal(literalCaptureEnvironments(seminar.environmentDefinitions).has('LVerbatim'), true,
    'unresolved audited literal boundary remains opaque Raw');
  const fancy = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{fancyvrb}\n');
  assert.equal(environmentOwner('LVerbatim', fancy).owner, 'package');
  assert.equal(environmentOwner('LVerbatim', fancy).package, 'fancyvrb');

  const localAlgorithm = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{algorithm}[2]{A}{B}\n');
  assert.equal(environmentOwner('algorithm', localAlgorithm).owner, 'document');
  assert.equal(environmentOwner('algorithmic', localAlgorithm).owner, 'unresolved');
  const withAlgorithm = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{algorithm}\n');
  assert.equal(environmentOwner('algorithm', withAlgorithm).owner, 'package');
  assert.equal(environmentOwner('algorithmic', withAlgorithm).owner, 'unresolved');
  const noend = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[noend]{algpseudocode}\n');
  assert.equal(environmentOwner('algorithmic', noend).owner, 'package');
  assert.equal(environmentOwner('algorithmic', noend).package, 'algpseudocode');
  const core = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{algorithmicx}\n');
  assert.equal(environmentOwner('algorithmic', core).package, 'algorithmicx');
  const algorithmicRecord = literalEnvironmentRecord(
    '\\begin{algorithmic}[1]\n\\State $x$\n\\end{algorithmic}', {environmentDefinitions: noend});
  assert.equal(algorithmicRecord.provider.package, 'algpseudocode');
  assert.deepEqual(algorithmicRecord.packageOptions, {raw: 'noend', semantic: ['noend']});
  const algorithm2e = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[ruled,vlined]{algorithm2e}\n');
  const algorithmRecord = literalEnvironmentRecord(
    '\\begin{algorithm}\nbody\n\\end{algorithm}', {environmentDefinitions: algorithm2e});
  assert.equal(algorithmRecord.provider.package, 'algorithm2e');
  assert.deepEqual(algorithmRecord.packageOptions, {raw: 'ruled,vlined', semantic: ['ruled', 'vlined']});

  const redefined = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{lcode}{\\verbatim}{\\endverbatim}\n' +
    '\\renewenvironment{lcode}{\\small\\verbatim}{\\endverbatim}\n');
  const redefinedRecord = literalEnvironmentRecord('\\begin{lcode}\nbody\n\\end{lcode}', {
    environmentDefinitions: redefined,
  });
  assert.equal(redefinedRecord.localDefinitions.length, 2);
  assert.equal(redefinedRecord.localDefinition.redefinition.declaration, 'newenvironment');
  assert.equal(redefinedRecord.provider.kind, 'document');

  const scrguide = loadEnvironmentDefinitions(
    '\\documentclass{scrguide}\n\\usepackage{listings}\n', {readFile: () => null});
  assert.equal(environmentOwner('lstcode', scrguide).owner, 'class');
  assert.equal(environmentOwner('lstcode', scrguide).className, 'scrguide');
  assert.equal(environmentOwner('lstoutput', scrguide).owner, 'class');
  assert.equal(environmentOwner('sourcecode', scrguide).owner, 'unresolved');
  const xsim = loadEnvironmentDefinitions('\\documentclass{xsim-manual}\n', {readFile: () => null});
  assert.equal(environmentOwner('sourcecode', xsim).owner, 'class');
  assert.equal(environmentOwner('sourcecode', xsim).className, 'xsim-manual');
});
