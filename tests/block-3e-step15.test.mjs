import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  environmentOwner,
  literalEnvironmentRecord,
  literalEnvironmentSafety,
  loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {exportDocument, literalPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {
  BLOCK_3E_BLOCK_ENVIRONMENTS,
  BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS,
  BLOCK_3E_UNRESOLVED_ENVIRONMENTS,
} from '../apps/web/latex/source-structure.mjs';

const fixtureRoot = new URL('./fixtures/xelatex-3e/', import.meta.url);
const fixtureFile = rel => fileURLToPath(new URL(rel, fixtureRoot));
const matrix = JSON.parse(readFileSync(fixtureFile('acceptance.json'), 'utf8'));
const ALL_ROWS = [...matrix.packages, ...matrix.environments];
const PACKAGE_ROWS = new Map(matrix.packages.map(row => [row.id, row]));
const ENVIRONMENT_ROWS = new Map(matrix.environments.map(row => [row.id, row]));

const FOCUSED = {
  P031: ['step15/p031-verbatim.tex'],
  P037: ['algorithm-step7.tex'],
  P044: ['listings-zh.tex'],
  P048: ['algorithmic-p048.tex'],
  P079: ['minted-step6.tex'],
  P115: ['fancyvrb-step5-verbatim.tex', 'fancyvrb-step5-box.tex', 'fancyvrb-step5-myverbatim.tex'],
  P120: ['algorithmic-p120-noend.tex'],
  P349: ['algorithm2e-p349.tex'],
  P350: ['algorithm2e-p350.tex'],
  P351: ['algorithm2e-p351.tex'],
  P352: ['algorithm2e-p352.tex'],
  P353: ['algorithm2e-p353.tex'],
  P415: ['step15/p415-fancyvrb-ex.tex'],
  P633: ['algorithmic-p633.tex'],
  P939: ['minted2-step6.tex'],
  P980: ['step15/p980-programsp.tex'],
  P1063: ['step15/p1063-upquote.tex'],
  E022: ['step15/e022-verbatim.tex'],
  E036: ['step10/step10-lcode.tex'],
  E044: ['listings-zh.tex'],
  E045: ['step10/step10-lstcode-lstoutput.tex'],
  E075: ['fancyvrb-step5-verbatim.tex'],
  E134: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E163: ['step15/e163-lverbatim-unresolved.tex'],
  E167: ['algorithm-step7.tex'],
  E177: ['algorithmic-p048.tex', 'algorithmic-e177-algorithmic.tex'],
  E256: ['step11/step11-strings.tex'],
  E265: ['step11/step11-source-result.tex'],
  E348: ['step10/step10-lstcode-lstoutput.tex'],
  E364: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E365: ['step15/e365-alltt.tex'],
  E381: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E423: ['step10/step10-computercode.tex'],
  E454: ['fancyvrb-step5-box.tex'],
  E528: ['fancyvrb-step5-myverbatim.tex'],
  E530: ['step11/step11-noverb.tex'],
  E536: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E650: ['fancyvrb-step5-verbatim.tex'],
  E658: ['step15/e658-xverbatim.tex'],
  E682: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E711: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E725: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E733: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E748: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E754: ['step15/raw-matrix.tex', 'step12/step12-raw.tex'],
  E773: ['step15/e773-programlisting.tex'],
  E793: ['step15/e793-sourcecodeframe.tex', 'step11/step11-sourcecodeframe-example.tex'],
  E815: ['step15/e815-verbatim-star.tex'],
};

const TARGET_ENVIRONMENT = {
  P031: 'verbatim',
  P037: 'algorithm',
  P044: 'lstlisting',
  P048: 'algorithmic',
  P079: 'minted',
  P115: 'Verbatim',
  P120: 'algorithmic',
  P349: 'algorithm',
  P350: 'algorithm',
  P351: 'algorithm',
  P352: 'algorithm',
  P353: 'algorithm',
  P415: 'Example',
  P633: 'algorithmic',
  P939: 'minted',
  P980: null,
  P1063: 'verbatim',
  E022: 'verbatim',
  E036: 'lcode',
  E044: 'lstlisting',
  E045: 'lstcode',
  E075: 'Verbatim',
  E134: 'sourcecode',
  E163: 'LVerbatim',
  E167: 'algorithm',
  E177: 'algorithmic',
  E256: 'strings',
  E265: 'source',
  E348: 'lstoutput',
  E364: 'VerbatimOut',
  E365: 'alltt',
  E381: 'fulldocumentlisting',
  E423: 'computercode',
  E454: 'BVerbatim',
  E528: 'MyVerbatim',
  E530: 'noverb',
  E536: 'SaveVerbatim',
  E650: 'Verbatim*',
  E658: 'Xverbatim',
  E682: 'code',
  E711: 'exmyownlisting',
  E725: 'insDLJS',
  E733: 'lstquestion',
  E748: 'myjava',
  E754: 'myverbatim',
  E773: 'programlisting',
  E793: 'SourceCodeFrame',
  E815: 'verbatim*',
};

const readFixture = rel => readFileSync(fixtureFile(rel), 'utf8');

function fixturePreamble(row, eol = '\n') {
  const fixture = row.fixture;
  const lines = [`\\documentclass{${fixture.documentClass}}`];
  for (const pkg of fixture.packages ?? []) {
    lines.push('\\usepackage' + (pkg.options == null ? '' : '[' + pkg.options + ']') +
      '{' + pkg.name + '}');
  }
  return {
    header: lines.join(eol) + eol + (fixture.localPreamble ?? '').replaceAll('\n', eol),
    providerFiles: fixture.providerFiles ?? {},
  };
}

function rowDefinitions(row) {
  if (!row.fixture) {
    const declaration = '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') +
      '{' + row.name + '}';
    return loadEnvironmentDefinitions('\\documentclass{article}\n' + declaration + '\n');
  }
  const {header, providerFiles} = fixturePreamble(row);
  return loadEnvironmentDefinitions(header, {
    readFile: name => Object.hasOwn(providerFiles, name) ? providerFiles[name] : null,
  });
}

function rowSource(row) {
  const eol = row.newline === 'crlf' ? '\r\n' : '\n';
  const body = row.body ? row.body.replaceAll('\n', eol) + eol : '';
  return row.begin + eol + body + row.end;
}

function localDefinitions(rel) {
  const text = readFixture(rel);
  const parsed = parseDocument(text);
  const directory = dirname(fixtureFile(rel));
  const definitions = loadEnvironmentDefinitions(parsed.start, {
    readFile: name => {
      const candidate = join(directory, name);
      return existsSync(candidate) ? readFileSync(candidate, 'latin1') : null;
    },
  });
  return {text, parsed, definitions, directory};
}

function importDocumentSource(source, definitions, options = {}) {
  const full = parseDocument(source);
  const fragment = !full;
  const parsed = full ?? parseDocument(source, {fragment: true});
  assert.ok(parsed, 'document parses');
  assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source, 'source tiles exactly');
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, ...options}));
  return {parsed, fragment, nodes, doc: {type: 'doc', content: nodes}};
}

function importFixture(rel) {
  const {text, definitions} = localDefinitions(rel);
  return {source: text, definitions, ...importDocumentSource(text, definitions)};
}

function walkNodes(nodes, visit, path = []) {
  for (const [index, node] of (nodes ?? []).entries()) {
    const nextPath = [...path, index];
    if (visit(node, nextPath) === false) return true;
    if (Array.isArray(node.content) && walkNodes(node.content, visit, nextPath)) return true;
  }
  return false;
}

function nodeAtPath(doc, path) {
  let node = doc;
  for (const index of path) node = node.content[index];
  return node;
}

function nodeMatchesEnvironment(node, environment) {
  if (!node || !environment) return false;
  const attrs = node.attrs ?? {};
  if (attrs.latexEnvironment === environment) return true;
  if (attrs.mathWrapperRoot === environment) return true;
  if (Array.isArray(attrs.mathWrappers) &&
      attrs.mathWrappers.some(wrapper => wrapper?.name === environment)) return true;
  if (attrs.floatEnvironment === environment && node.type === 'blockquote') return true;
  if (attrs.listingProfile?.environment === environment) return true;
  for (const source of [
    attrs.listingSource,
    attrs.environmentSource?.source,
    attrs.algorithmicSource?.source,
    attrs.algorithm2eSource?.source,
    attrs.allttSource?.source,
    attrs.source,
  ]) {
    if (typeof source === 'string') {
      const trimmed = source.trimStart();
      if (trimmed.startsWith('\\begin{' + environment + '}')) return true;
    }
  }
  return false;
}

function findTargetPath(nodes, environment) {
  let found = null;
  walkNodes(nodes, (node, path) => {
    if (nodeMatchesEnvironment(node, environment)) {
      found = path;
      return false;
    }
    return true;
  });
  return found;
}

function toggleLetter(value) {
  return value === value.toUpperCase() ? value.toLowerCase() : value.toUpperCase();
}

function mutateMathLatex(latex) {
  const textGroup = /\\(?:text|textrm|textbf|mbox)\{([^{}]*)\}/.exec(latex);
  if (textGroup && /[A-Za-z]/.test(textGroup[1])) {
    const match = /[A-Za-z]/.exec(textGroup[1]);
    const absolute = textGroup.index + textGroup[0].indexOf('{') + 1 + match.index;
    return latex.slice(0, absolute) + toggleLetter(latex[absolute]) + latex.slice(absolute + 1);
  }
  const digit = /\d/.exec(latex);
  if (digit) {
    const replacement = String((Number(digit[0]) + 1) % 10);
    return latex.slice(0, digit.index) + replacement + latex.slice(digit.index + 1);
  }
  for (let index = 0; index < latex.length; index++) {
    const char = latex[index];
    if (!/[A-Za-z]/.test(char)) continue;
    if (index && latex[index - 1] === '\\') continue;
    let start = index;
    while (start > 0 && /[A-Za-z]/.test(latex[start - 1])) start--;
    if (start > 0 && latex[start - 1] === '\\') continue;
    return latex.slice(0, index) + toggleLetter(char) + latex.slice(index + 1);
  }
  return latex + '0';
}

function mutateNode(node) {
  if (node.type === 'math' || node.type === 'mathBlock') {
    if (typeof node.attrs?.latex === 'string') {
      node.attrs.latex = mutateMathLatex(node.attrs.latex);
      return true;
    }
  }
  let mutated = false;
  walkNodes([node], current => {
    if (current.type === 'text' && typeof current.text === 'string' && /[A-Za-z]/.test(current.text)) {
      const match = /[A-Za-z]/.exec(current.text);
      current.text = current.text.slice(0, match.index) +
        toggleLetter(current.text[match.index]) + current.text.slice(match.index + 1);
      mutated = true;
      return false;
    }
    return true;
  });
  if (mutated) return true;
  walkNodes([node], current => {
    if ((current.type === 'math' || current.type === 'mathBlock') &&
        typeof current.attrs?.latex === 'string') {
      current.attrs.latex = mutateMathLatex(current.attrs.latex);
      mutated = true;
      return false;
    }
    return true;
  });
  return mutated;
}

function applyChanges(source, changes) {
  return changes.reduceRight((value, change) =>
    value.slice(0, change.from) + change.insert + value.slice(change.to), source);
}

function singleCharacterDifference(before, after) {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix &&
         before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
  return {
    before: before.slice(prefix, before.length - suffix),
    after: after.slice(prefix, after.length - suffix),
  };
}

function walkTexFixtures(directory) {
  const files = [];
  for (const name of readdirSync(directory).sort()) {
    const full = join(directory, name);
    if (statSync(full).isDirectory()) files.push(...walkTexFixtures(full));
    else if (name.endsWith('.tex')) files.push(full);
  }
  return files;
}

test('step 15 matrix covers all 17 P IDs and 31 E IDs with provider, options and focused fixtures', () => {
  assert.equal(matrix.packages.length, 17);
  assert.equal(matrix.environments.length, 31);
  assert.equal(ALL_ROWS.length, 48);
  assert.equal(new Set(ALL_ROWS.map(row => row.id)).size, 48);
  for (const row of ALL_ROWS) {
    assert.ok(Array.isArray(FOCUSED[row.id]) && FOCUSED[row.id].length > 0, row.id + ' focused fixture');
    for (const rel of FOCUSED[row.id]) assert.ok(existsSync(fixtureFile(rel)), row.id + ' ' + rel);
    assert.ok(row.support === 'raw' || row.support === 'safe-subset' || row.support === 'structured', row.id);
    assert.ok(Object.hasOwn(TARGET_ENVIRONMENT, row.id), row.id + ' target environment');
  }
  const report = JSON.parse(readFixture('step15/acceptance-report.json'));
  assert.equal(report.block, '3E');
  assert.equal(report.ids.length, 48);
  assert.equal(new Set(report.ids.map(entry => entry.id)).size, 48);
  for (const row of ALL_ROWS) {
    const entry = report.ids.find(item => item.id === row.id);
    assert.ok(entry, row.id + ' report entry');
    assert.equal(entry.status, 'pass', row.id);
    assert.equal(entry.support, row.support, row.id);
    assert.deepEqual(entry.fixture, FOCUSED[row.id], row.id);
    for (const check of ['provider', 'paramsOptions', 'supportLevel', 'focusedFixture', 'roundtrip', 'undoRedo'])
      assert.equal(entry.checks[check], true, row.id + ' ' + check);
    if (row.support === 'raw') {
      assert.ok(entry.rawReason, row.id + ' Raw reason');
      assert.match(entry.alignment, /unimplemented/, row.id + ' Raw alignment status');
      assert.equal(entry.checks.rawSideEffects, 'zero-process-write-network-js-verified', row.id);
      assert.equal(entry.checks.pdf, null, row.id);
    } else {
      assert.equal(entry.checks.pdf, 'real-xelatex-per-glyph-fonts-page-objects', row.id);
      assert.equal(entry.checks.rawSideEffects, null, row.id);
    }
  }
});

test('every P ID resolves its exact declaration, options, support and focused fixture', () => {
  for (const row of matrix.packages) {
    const declaration = '\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') +
      '{' + row.name + '}';
    const source = '\\documentclass{article}\n' + declaration + '\n';
    const view = literalPackageConfiguration(source);
    const provider = view.byName[row.name];
    assert.ok(provider, row.id);
    assert.equal(provider.role, row.role, row.id);
    assert.equal(provider.optionsRaw, row.options, row.id);
    assert.deepEqual(provider.semanticOptions,
      row.options === null ? [] : row.options.split(',').map(option => option.trim()), row.id);
    assert.equal(provider.support, row.support, row.id);
    assert.equal(provider.capture, row.capture, row.id);
    assert.equal(provider.path, row.path, row.id);
    assert.deepEqual(provider.environments, row.environments, row.id);
    assert.deepEqual(provider.sideEffects, row.sideEffects, row.id);
    assert.deepEqual(provider.flags ?? [], row.flags, row.id);
    assert.deepEqual(provider.requires ?? [], row.requires ?? [], row.id);
    assert.deepEqual(provider.affects ?? [], row.affects ?? [], row.id);
    const loaded = loadEnvironmentDefinitions(source);
    for (const environment of row.environments) {
      const owner = environmentOwner(environment, loaded);
      assert.equal(owner.owner, 'package', row.id + ' ' + environment);
      assert.equal(owner.package, row.name, row.id + ' ' + environment);
    }
    const focused = FOCUSED[row.id].map(readFixture);
    assert.ok(focused.some(text => text.includes(declaration)), row.id + ' exact declaration in fixture');
    if (row.support === 'raw') {
      assert.equal(provider.executable, !row.flags.includes('unresolved-provider'), row.id);
      assert.ok(row.sideEffects.length > 0 || row.flags.includes('unresolved-provider'), row.id + ' Raw reason');
    }
  }
  assert.equal(PACKAGE_ROWS.get('P415').environments.length, 5);
  assert.equal(PACKAGE_ROWS.get('P120').options, 'noend');
  assert.equal(PACKAGE_ROWS.get('P980').flags[0], 'unresolved-provider');
});

test('every E ID resolves exact provider, parameters, options, support and focused fixture', () => {
  for (const row of matrix.environments) {
    const definitions = rowDefinitions(row);
    const source = rowSource(row);
    const record = literalEnvironmentRecord(source, {environmentDefinitions: definitions});
    assert.ok(record, row.id);
    assert.equal(record.name, row.name, row.id);
    assert.equal(record.closed, true, row.id);
    assert.equal(record.unbounded, false, row.id);
    assert.equal(record.newline, row.newline, row.id);
    assert.deepEqual(record.parameters, row.parameters, row.id);
    assert.equal(record.argumentCounts.required, row.parameters.required, row.id);
    assert.deepEqual(record.packageOptions, row.packageOptions, row.id);
    assert.equal(record.capture, row.capture, row.id);
    assert.equal(record.safety, row.support, row.id);
    assert.equal(record.provider.kind, row.provider.kind, row.id);
    if (row.provider.kind === 'package') {
      assert.equal(record.provider.package, row.provider.package ?? row.provider.name, row.id);
    } else if (row.provider.kind !== 'unresolved') {
      assert.equal(record.provider.name, row.provider.name, row.id);
    }
    if (row.provider.origin) assert.equal(record.provider.origin, row.provider.origin, row.id);
    if (row.provider.base) assert.equal(record.provider.base, row.provider.base, row.id);
    assert.equal(record.localDefinitions.length > 0, row.localDefinitionActive, row.id);
    assert.equal(record.source, source, row.id);
    assert.equal(record.begin, row.begin + (row.newline === 'crlf' ? '\r\n' : '\n'), row.id);
    assert.equal(record.end, row.end, row.id);
    const focused = FOCUSED[row.id].map(readFixture);
    const beginMarker = '\\begin{' + row.name + '}';
    const endMarker = '\\end{' + row.name + '}';
    assert.ok(focused.some(text => text.includes(beginMarker) && text.includes(endMarker)),
      row.id + ' exact environment in focused fixture');
    if (row.support === 'raw') {
      assert.equal(literalEnvironmentSafety(row.name, definitions), 'raw', row.id);
      assert.ok(BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS.has(row.name) ||
        BLOCK_3E_UNRESOLVED_ENVIRONMENTS.has(row.name) ||
        row.provider.kind === 'unresolved', row.id + ' Raw category');
      const profile = record.sideEffect;
      if (profile) assert.equal(profile.safety, 'raw', row.id);
    }
  }
});

test('every supported focused fixture has Chinese, English and mixed text with structured import', () => {
  for (const row of ALL_ROWS.filter(entry => entry.support !== 'raw')) {
    for (const rel of FOCUSED[row.id]) {
      const text = readFixture(rel);
      assert.match(text, /[\u4e00-\u9fff]/, row.id + ' Chinese in ' + rel);
      assert.match(text, /[A-Za-z]{3}/, row.id + ' English in ' + rel);
    }
    const primary = FOCUSED[row.id][0];
    const {source, definitions, nodes} = importFixture(primary);
    const environment = TARGET_ENVIRONMENT[row.id];
    const path = findTargetPath(nodes, environment);
    assert.ok(path, `${row.id} target ${environment} imported from ${primary}`);
    const node = nodeAtPath({content: nodes}, path);
    assert.notEqual(node.type, 'raw', `${row.id} ${environment} is structured`);
    const serialized = serialize(node);
    const reimported = importBlocks(serialized, {engine: 'xelatex', environmentDefinitions: definitions});
    assert.equal(reimported.length, 1, row.id + ' node reimport');
    assert.equal(reimported[0].type, node.type, row.id + ' node reimport type');
    assert.equal(serialize(reimported[0]).trimEnd(), serialized.trimEnd(), row.id + ' node roundtrip');
    assert.ok(source.includes(serialized.trim().slice(0, 20)), row.id + ' serialized node in source');
  }
  for (const row of ALL_ROWS.filter(entry => entry.support === 'raw')) {
    const rel = FOCUSED[row.id][0];
    const imported = importFixture(rel);
    const type = TARGET_ENVIRONMENT[row.id] === 'minted' ? 'codeBlock' : 'raw';
    assert.ok(imported.nodes.some(node => node.type === type), row.id + ' import from ' + rel);
    if (TARGET_ENVIRONMENT[row.id]) {
      const path = findTargetPath(imported.nodes, TARGET_ENVIRONMENT[row.id]);
      assert.ok(path, row.id + ' focused Raw env ' + TARGET_ENVIRONMENT[row.id]);
      assert.equal(nodeAtPath({content: imported.nodes}, path).type, type, row.id + ' focused type');
    }
    const text = readFixture(rel);
    assert.match(text, /[\u4e00-\u9fff]/, row.id + ' Chinese fixture');
  }
  const algorithmic = localDefinitions('algorithmic-e177-algorithmic.tex');
  assert.equal(environmentOwner('algorithmic', algorithmic.definitions).package, 'algorithmic');
  const original = importDocumentSource(algorithmic.text, algorithmic.definitions);
  const outer = original.nodes.find(node => node.attrs?.environmentSource);
  const rawChild = outer?.content?.find(node => node.type === 'raw');
  assert.ok(rawChild && rawChild.attrs.source.includes('\\STATE') && rawChild.attrs.source.includes('\\WHILE'));
});

test('every structured ID edits one character with narrow diff, undo/redo and reimport', () => {
  for (const row of ALL_ROWS.filter(entry => entry.support !== 'raw')) {
    const primary = FOCUSED[row.id][0];
    const {source, definitions, doc, nodes} = importFixture(primary);
    const environment = TARGET_ENVIRONMENT[row.id];
    const path = findTargetPath(nodes, environment);
    assert.ok(path, row.id + ' target path');
    const after = structuredClone(doc);
    const target = nodeAtPath(after, path);
    assert.equal(mutateNode(target), true, row.id + ' mutation applied');
    const projection = sourceProjection(source, doc, {environmentDefinitions: definitions});
    assert.ok(projection, row.id + ' projection');
    assert.equal(projection.text, source, row.id + ' projection text');
    const changes = richSourceChanges(projection, after);
    assert.ok(changes?.length, row.id + ' changes');
    const draft = applyChanges(source, changes);
    assert.notEqual(draft, source, row.id + ' edited');
    const diff = singleCharacterDifference(source, draft);
    assert.equal(diff.before.length, 1, row.id + ' narrow source diff before: ' + JSON.stringify(diff));
    assert.equal(diff.after.length, 1, row.id + ' narrow source diff after: ' + JSON.stringify(diff));
    assert.notEqual(diff.before, diff.after, row.id + ' character changed');
    const undoProjection = sourceProjection(draft, after, {environmentDefinitions: definitions});
    assert.ok(undoProjection, row.id + ' undo projection');
    const undo = richSourceChanges(undoProjection, doc);
    assert.ok(undo?.length, row.id + ' undo changes');
    const restored = applyChanges(draft, undo);
    assert.equal(restored, source, row.id + ' undo restores source');
    const redoProjection = sourceProjection(restored, doc, {environmentDefinitions: definitions});
    assert.ok(redoProjection, row.id + ' redo projection');
    const redo = richSourceChanges(redoProjection, after);
    assert.ok(redo?.length, row.id + ' redo changes');
    assert.equal(applyChanges(restored, redo), draft, row.id + ' redo restores edit');
    const reparsed = parseDocument(draft);
    if (reparsed) {
      const reimported = reparsed.blocks.flatMap(block =>
        importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
      assert.equal(serialize({type: 'doc', content: reimported}).length > 0, true, row.id + ' reimport');
    }
  }
});

test('every external or Raw ID keeps exact source and preserves neighbor edits through undo/redo', () => {
  for (const row of ALL_ROWS.filter(entry => entry.support === 'raw')) {
    const definitions = rowDefinitions(row);
    const rel = FOCUSED[row.id][0];
    const fixture = importFixture(rel);
    const environment = TARGET_ENVIRONMENT[row.id];
    const minted = environment === 'minted';
    const type = minted ? 'codeBlock' : 'raw';
    let rawNode = null;
    walkNodes(fixture.nodes, node => {
      if (node.type !== type) return true;
      if (environment ? nodeMatchesEnvironment(node, environment) :
          (node.attrs?.source ?? '').includes('\\normalbaroutside')) {
        rawNode = node;
        return false;
      }
      return true;
    });
    assert.ok(rawNode, row.id + ' raw node in ' + rel);
    const rawSource = minted ? rawNode.attrs.listingSource : rawNode.attrs.source;
    const bytes = node => minted ? serialize(node).trimEnd() : serialize(node);
    assert.equal(bytes(rawNode), rawSource, row.id + ' exact environment');
    let inserted;
    if (environment) {
      const endMarker = '\\end{' + environment + '}';
      const at = rawSource.lastIndexOf(endMarker);
      assert.ok(at > 0, row.id + ' raw end marker');
      inserted = minted ? rawSource.replace(/(\r?\n)(\\end\{minted\})$/, 'X$1$2') : rawSource.slice(0, at) + 'X\n' + rawSource.slice(at);
    } else {
      inserted = rawSource.replace('\\normalbaroutside', '\\normalbaroutsideX');
    }
    const editedNode = minted ? {...rawNode,content:[{type:'text',text:rawNode.content[0].text+'X'}]} : {...rawNode, attrs: {...rawNode.attrs, source: inserted}};
    assert.equal(bytes(editedNode), inserted, row.id + ' raw edit serialize');
    const editedReimport = importBlocks(inserted, {engine: 'xelatex', environmentDefinitions: definitions});
    assert.equal(editedReimport.length, 1, row.id + ' raw edit reimport');
    assert.equal(editedReimport[0].type, type, row.id + ' editor unchanged');
    assert.equal(bytes(editedReimport[0]), inserted, row.id + ' raw edit bytes');
    assert.equal(bytes(rawNode), rawSource, row.id + ' raw undo bytes');

    const header = row.fixture ? fixturePreamble(row).header :
      '\\documentclass{article}\n\\usepackage' + (row.options === null ? '' : '[' + row.options + ']') +
      '{' + row.name + '}\n';
    const full = header + '\\begin{document}\nBefore.\n\n' + rawSource +
      '\n\nAfter.\n\\end{document}\n';
    const fullParsed = parseDocument(full);
    assert.ok(fullParsed, row.id + ' full wrapper parses');
    const fullNodes = fullParsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
    const doc = {type: 'doc', content: fullNodes};
    const projection = sourceProjection(full, doc, {environmentDefinitions: definitions});
    assert.ok(projection, row.id + ' full projection');
    const after = structuredClone(doc);
    const beforeParagraph = after.content.find(node => node.type === 'paragraph' &&
      node.content?.some(child => child.text === 'Before.'));
    assert.ok(beforeParagraph, row.id + ' neighbor paragraph');
    beforeParagraph.content[0].text = 'Before!';
    const changes = richSourceChanges(projection, after);
    assert.ok(changes?.length, row.id + ' neighbor changes');
    const draft = applyChanges(full, changes);
    assert.equal(draft, full.replace('Before.', 'Before!'), row.id + ' neighbor narrow diff');
    assert.ok(draft.includes(rawSource), row.id + ' raw bytes preserved');
    const undoProjection = sourceProjection(draft, after, {environmentDefinitions: definitions});
    const undo = richSourceChanges(undoProjection, doc);
    assert.equal(applyChanges(draft, undo ?? []), full, row.id + ' neighbor undo');
    const redoProjection = sourceProjection(full, doc, {environmentDefinitions: definitions});
    const redo = richSourceChanges(redoProjection, after);
    assert.equal(applyChanges(full, redo ?? []), draft, row.id + ' neighbor redo');
  }
  assert.equal(BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS.size + 2, 17);
  assert.equal(BLOCK_3E_UNRESOLVED_ENVIRONMENTS.size, 3);
});

test('all 3E fixtures import/export/reimport as a fixpoint and never promote unknown Raw', () => {
  const files = walkTexFixtures(fileURLToPath(fixtureRoot));
  assert.ok(files.length >= 48, '3E fixture count: ' + files.length);
  for (const file of files) {
    const rel = relative(fileURLToPath(fixtureRoot), file).replaceAll('\\', '/');
    const source = readFileSync(file, 'utf8');
    const parsed = parseDocument(source) ?? parseDocument(source, {fragment: true});
    assert.ok(parsed, rel + ' parses');
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source, rel + ' source tiling');
    const directory = dirname(file);
    const definitions = loadEnvironmentDefinitions(parsed.start, {
      readFile: name => {
        const candidate = join(directory, name);
        return existsSync(candidate) ? readFileSync(candidate, 'latin1') : null;
      },
    });
    const nodes = parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
    const canonical = exportDocument(parsed, serialize({type: 'doc', content: nodes}));
    const reparsed = parseDocument(canonical) ?? parseDocument(canonical, {fragment: true});
    assert.ok(reparsed, rel + ' canonical parses');
    const redefinitions = loadEnvironmentDefinitions(reparsed.start, {
      readFile: name => {
        const candidate = join(directory, name);
        return existsSync(candidate) ? readFileSync(candidate, 'latin1') : null;
      },
    });
    const again = reparsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: redefinitions}));
    const recanonical = exportDocument(reparsed, serialize({type: 'doc', content: again}));
    assert.equal(recanonical, canonical, rel + ' canonical fixpoint');
    const rawSources = [];
    const rawNames = [];
    walkNodes(nodes, node => {
      if (node.type !== 'raw') return;
      const raw = node.attrs?.source;
      if (typeof raw === 'string') {
        rawSources.push(raw);
        const name = /^\s*\\begin\{([^{}\r\n]+)\}/.exec(raw)?.[1];
        if (name && BLOCK_3E_BLOCK_ENVIRONMENTS.has(name)) rawNames.push(name);
      }
    });
    for (const raw of rawSources) {
      const needle = raw.trim();
      if (needle) assert.ok(canonical.includes(needle), rel + ' Raw source preserved');
    }
    const againNames = [];
    const againRawSources = [];
    walkNodes(again, node => {
      if (node.type !== 'raw') return;
      const raw = node.attrs?.source;
      if (typeof raw === 'string') {
        againRawSources.push(raw.trim());
        const name = /^\s*\\begin\{([^{}\r\n]+)\}/.exec(raw)?.[1];
        if (name) againNames.push(name);
      }
    });
    for (const name of rawNames) assert.ok(againNames.includes(name), rel + ' Raw env stays Raw: ' + name);
    for (const raw of rawSources) {
      if (raw.trim()) assert.ok(againRawSources.includes(raw.trim()), rel + ' Raw source survives reimport');
    }
    const projection = sourceProjection(source, {type: 'doc', content: nodes}, {
      environmentDefinitions: definitions,
      ...(parseDocument(source) ? {} : {fragment: true}),
    });
    assert.ok(projection, rel + ' untouched projection');
    assert.equal(projection.text, source, rel + ' untouched projection text');
    for (const block of projection.blocks) {
      assert.equal(source.slice(block.from, block.to), block.raw, rel + ' projection block slice');
    }
  }
});

test('article text/formula and lstlisting/verbatim editing stays intact across document classes', () => {
  const classes = [
    ['article', '\\documentclass{article}'],
    ['report', '\\documentclass{report}'],
    ['book', '\\documentclass{book}'],
    ['memoir', '\\documentclass{memoir}'],
    ['scrartcl', '\\documentclass{scrartcl}'],
    ['ctexart', '\\documentclass[UTF8,fontset=fandol,scheme=plain]{ctexart}'],
  ];
  for (const [name, declaration] of classes) {
    const source = [
      declaration,
      '\\usepackage{listings}',
      '\\begin{document}',
      'Text 中文 English formula $x^2+1$.',
      '',
      '\\begin{lstlisting}[language=Python]',
      'def f(x):',
      '    return x + 1',
      '\\end{lstlisting}',
      '',
      '\\begin{verbatim}',
      'verbatim $y$ % literal 中文 mixed',
      '\\end{verbatim}',
      '',
      '\\end{document}',
      '',
    ].join('\n');
    const imported = importFixtureFromSource(source, name);
    const codeBlocks = imported.nodes.filter(node => node.type === 'codeBlock');
    assert.equal(codeBlocks.length, 2, name + ' listing/verbatim stay codeBlock');
    assert.ok(codeBlocks.some(node => node.attrs.listingProfile?.kind === 'lstlisting' ||
      /\\begin\{lstlisting\}/.test(node.attrs.listingSource ?? '')), name + ' lstlisting');
    assert.ok(codeBlocks.some(node => /\\begin\{verbatim\}/.test(node.attrs.listingSource ?? '')),
      name + ' verbatim');
    const paragraph = imported.nodes.find(node => node.type === 'paragraph' &&
      node.content?.some(child => child.text?.includes('Text')));
    assert.ok(paragraph, name + ' editable text paragraph');
    let mathNode = null;
    walkNodes(imported.nodes, node => {
      if (node.type === 'math' || node.type === 'mathBlock') mathNode = node;
    });
    assert.ok(mathNode, name + ' formula node');
    const projection = sourceProjection(source, imported.doc, {environmentDefinitions: imported.definitions});
    assert.ok(projection, name + ' projection');
    const edited = structuredClone(imported.doc);
    const paragraphAfter = edited.content.find(node => node.type === 'paragraph' &&
      node.content?.some(child => child.text?.includes('Text')));
    const textChild = paragraphAfter.content.find(child => child.type === 'text' && child.text.includes('Text'));
    textChild.text = textChild.text.replace('Text', 'tekst');
    let changes = richSourceChanges(projection, edited);
    assert.ok(changes?.length, name + ' text changes');
    let draft = applyChanges(source, changes);
    assert.equal(draft, source.replace('Text', 'tekst'), name + ' text narrow diff');
    let undoProjection = sourceProjection(draft, edited, {environmentDefinitions: imported.definitions});
    const undo = richSourceChanges(undoProjection, imported.doc);
    assert.equal(applyChanges(draft, undo ?? []), source, name + ' text undo');

    const formulaEdited = structuredClone(imported.doc);
    let formulaTarget = null;
    walkNodes(formulaEdited.content, node => {
      if ((node.type === 'math' || node.type === 'mathBlock') && node.attrs?.latex?.includes('x^2+1')) {
        formulaTarget = node;
      }
    });
    assert.ok(formulaTarget, name + ' formula target');
    formulaTarget.attrs.latex = formulaTarget.attrs.latex.replace('x^2+1', 'x^2+2');
    changes = richSourceChanges(projection, formulaEdited);
    assert.ok(changes?.length, name + ' formula changes');
    draft = applyChanges(source, changes);
    assert.equal(draft, source.replace('x^2+1', 'x^2+2'), name + ' formula narrow diff');
    undoProjection = sourceProjection(draft, formulaEdited, {environmentDefinitions: imported.definitions});
    assert.equal(applyChanges(draft, richSourceChanges(undoProjection, imported.doc) ?? []), source,
      name + ' formula undo');

    const listingEdited = structuredClone(imported.doc);
    const listingTarget = listingEdited.content.find(node => node.type === 'codeBlock' &&
      /\\begin\{lstlisting\}/.test(node.attrs.listingSource ?? ''));
    listingTarget.content[0].text = listingTarget.content[0].text.replace('return x + 1', 'return x + 2');
    changes = richSourceChanges(projection, listingEdited);
    assert.equal(applyChanges(source, changes ?? []), source.replace('return x + 1', 'return x + 2'),
      name + ' listing narrow diff');
    undoProjection = sourceProjection(
      source.replace('return x + 1', 'return x + 2'), listingEdited,
      {environmentDefinitions: imported.definitions});
    assert.equal(applyChanges(source.replace('return x + 1', 'return x + 2'),
      richSourceChanges(undoProjection, imported.doc) ?? []), source, name + ' listing undo');
  }
});

function importFixtureFromSource(source, label) {
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  assert.ok(parsed.start + parsed.blocks.join('') + parsed.end === source, label + ' tiling');
  return {definitions, nodes, doc: {type: 'doc', content: nodes}};
}
