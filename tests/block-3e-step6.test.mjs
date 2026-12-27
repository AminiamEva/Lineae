import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {
  environmentOwner, literalEnvironmentRecord,
  literalEnvironmentSafety, mintedEnvironmentDescriptor, mintedRawDiagnostics,
} from '../apps/web/latex/environment-definitions.mjs';
import {
  literalCaptureEnvironments, literalEnvironmentClose, literalEnvironmentOpening,
  sourceStructure,
} from '../apps/web/latex/source-structure.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const defs = (packages, local = '') => loadEnvironmentDefinitions(
  '\\documentclass{article}\n' + packages + '\n' + local);
const loadFixture = file => readFileSync(
  new URL('./fixtures/xelatex-3e/' + file, import.meta.url), 'utf8');
const importOne = (source, definitions, options = {}) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions, ...options});
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};
const importDocument = source => {
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  return {parsed, definitions, nodes};
};
const applyChanges = (text, changes) => changes.reduceRight((value, change) =>
  value.slice(0, change.from) + change.insert + value.slice(change.to), text);

test('P079 and P939 resolve distinct real providers and versions with external typesetting isolated', () => {
  const minted = defs('\\usepackage{minted}');
  const minted2 = defs('\\usepackage{minted2}');
  const unloaded = defs('');
  assert.equal(environmentOwner('minted', minted).package, 'minted');
  assert.equal(environmentOwner('minted', minted2).package, 'minted2');
  assert.equal(environmentOwner('minted', unloaded).owner, 'unresolved');
  assert.equal(environmentOwner('minted2', minted2).owner, 'unresolved');
  assert.equal(literalCaptureEnvironments(minted).has('minted'), true);
  assert.equal(literalCaptureEnvironments(minted2).has('minted'), true);
  assert.equal(literalCaptureEnvironments(minted2).has('minted2'), false);
  assert.equal(literalEnvironmentSafety('minted', minted), 'raw');
  assert.equal(literalEnvironmentSafety('minted', minted2), 'raw');
  assert.equal(literalEnvironmentSafety('minted', unloaded), 'raw');

  const v3 = mintedEnvironmentDescriptor('minted', minted);
  assert.equal(v3.kind, 'minted');
  assert.equal(v3.structured, false);
  assert.equal(v3.safety, 'raw');
  assert.equal(v3.provider.package, 'minted');
  assert.equal(v3.role, 'minted');
  assert.equal(v3.generation, 'v3');
  assert.equal(v3.legacy, false);
  assert.equal(v3.version, '3.6.0');
  assert.equal(v3.versionDate, '2025/03/06');
  assert.equal(v3.executable, 'latexminted');
  assert.equal(v3.minimumExecutableVersion, '0.5.0');
  assert.equal(v3.highlighter, 'Pygments');
  assert.equal(v3.shellEscape, true);
  assert.equal(v3.tempCapture, true);
  assert.equal(v3.cache, true);
  assert.ok(v3.externalTools.includes('latexminted'));
  assert.equal(v3.executablePresent, true);

  const v2 = mintedEnvironmentDescriptor('minted', minted2);
  assert.equal(v2.provider.package, 'minted2');
  assert.equal(v2.role, 'minted2-legacy-v2');
  assert.equal(v2.generation, 'v2-legacy');
  assert.equal(v2.legacy, true);
  assert.equal(v2.version, '2.9');
  assert.equal(v2.versionDate, '2024/05/09');
  assert.equal(v2.executable, 'pygmentize');
  assert.equal(v2.legacyMintedVersion, '2.9');
  assert.equal(v2.compatibilityPackage, 'minted2');
  assert.equal(v2.compatibilityOf, 'minted');
  assert.equal(v2.interpreter, 'python/python3');
  assert.equal(v2.highlighter, 'Pygments');
  assert.equal(v2.shellEscape, true);
  assert.equal(v2.tempCapture, true);
  assert.ok(v2.externalTools.includes('pygmentize'));

  const source = '\\begin{minted}{python}\nx = 1\n\\end{minted}';
  const record3 = literalEnvironmentRecord(source, {environmentDefinitions: minted});
  assert.equal(record3.capture, 'literal');
  assert.equal(record3.safety, 'raw');
  assert.equal(record3.path, 'Raw');
  assert.equal(record3.provider.package, 'minted');
  assert.equal(record3.provider.version, '3.6.0');
  assert.equal(record3.provider.executable, 'latexminted');
  assert.equal(record3.provider.legacy, false);
  assert.equal(record3.minted.provider, 'minted');
  assert.equal(record3.minted.version, '3.6.0');
  assert.deepEqual(record3.diagnostics.map(item => item.code), ['minted-raw-external-tool']);
  assert.equal(record3.diagnostics[0].provider, 'minted');
  assert.equal(record3.diagnostics[0].version, '3.6.0');
  assert.equal(record3.diagnostics[0].providerVersion, '3.6.0');

  const record2 = literalEnvironmentRecord(source, {environmentDefinitions: minted2});
  assert.equal(record2.safety, 'raw');
  assert.equal(record2.provider.package, 'minted2');
  assert.equal(record2.provider.version, '2.9');
  assert.equal(record2.provider.legacy, true);
  assert.equal(record2.provider.compatibilityOf, 'minted');
  assert.equal(record2.minted.provider, 'minted2');
  assert.equal(record2.minted.legacy, true);
  assert.deepEqual(record2.diagnostics.map(item => item.code), ['minted2-raw-legacy-v2']);
  assert.equal(record2.diagnostics[0].provider, 'minted2');
  assert.equal(record2.diagnostics[0].version, '2.9');
  assert.match(record2.diagnostics[0].detail, /minted v2\.9/);
  assert.match(record2.diagnostics[0].detail, /pygmentize/);

  const unresolved = literalEnvironmentRecord(source, {environmentDefinitions: unloaded});
  assert.equal(unresolved.provider.kind, 'unresolved');
  assert.equal(unresolved.minted.version, null);
  assert.ok(unresolved.diagnostics.some(item => item.code === 'minted-unresolved-provider'));

  const local = defs('\\usepackage{minted}', '\\newenvironment{minted}{A}{B}\n');
  assert.equal(environmentOwner('minted', local).owner, 'document');
  assert.equal(literalEnvironmentSafety('minted', local), 'raw');
  const localRecord = literalEnvironmentRecord(source, {environmentDefinitions: local});
  assert.equal(localRecord.provider.kind, 'document');
  assert.ok(localRecord.diagnostics.some(item => item.code === 'minted-local-definition'));

  const both = defs('\\usepackage{minted}\n\\usepackage{minted2}');
  const conflict = mintedEnvironmentDescriptor('minted', both);
  assert.deepEqual(conflict.conflict, ['minted', 'minted2']);
  assert.ok(literalEnvironmentRecord(source, {environmentDefinitions: both})
    .diagnostics.some(item => item.code === 'minted-raw-external-tool' &&
      item.conflict?.includes('minted2')));

  for(const definitions of [unloaded,local,both]) {
    const fallback=importOne(source,definitions);
    assert.equal(fallback.type,'raw');
    assert.equal(serialize(fallback),source);
  }
  const notEnvironment = '\\begin{minted2}{python}\nx\n\\end{minted2}';
  assert.equal(literalCaptureEnvironments(minted2).has('minted2'), false);
  assert.equal(importOne(notEnvironment, minted2).type, 'raw');
  assert.equal(serialize(importOne(notEnvironment, minted2)), notEnvironment);
});

test('minted argument line and strict end boundary keep fake end markers out of truncation', () => {
  const minted = defs('\\usepackage{minted}');
  const multilineOptions = [
    '\\begin{minted}[linenos,breaklines,escapeinside=||,',
    '  label={',
    '\\end{minted}',
    '  }] % argument line comment',
    '{python}',
    '正文 English mixed 123\tindented',
    '  \\end{minted}',
    'prefix\\end{minted}',
    '\\end{minted} trailing',
    '\\end{minted}% comment',
    '  {unused}',
    '\\end{minted}',
  ].join('\r\n');
  const record = literalEnvironmentRecord(multilineOptions, {environmentDefinitions: minted});
  assert.equal(record.closed, true);
  assert.equal(record.unbounded, false);
  assert.equal(record.safety, 'raw');
  assert.equal(record.newline, 'crlf');
  assert.equal(record.endMarker, '\\end{minted}');
  assert.equal(record.source, multilineOptions);
  assert.equal(record.arguments.length, 2);
  assert.equal(record.arguments[0].kind, 'optional');
  assert.equal(record.arguments[1].kind, 'required');
  assert.equal(record.arguments[1].value, 'python');
  assert.equal(record.minted.language, 'python');
  assert.equal(record.minted.languageRaw, '{python}');
  assert.equal(record.minted.missingLanguage, false);
  assert.deepEqual(record.minted.optionFields.map(field => field.key),
    ['linenos', 'breaklines', 'escapeinside', 'label']);
  assert.equal(record.minted.optionFields.find(field => field.key === 'escapeinside').valueRaw, '||');
  assert.ok(record.body.includes('  \\end{minted}'));
  assert.ok(record.body.includes('prefix\\end{minted}'));
  assert.ok(record.body.includes('\\end{minted} trailing'));
  assert.ok(record.body.includes('\\end{minted}% comment'));
  assert.ok(record.body.includes('正文 English mixed 123\tindented'));
  assert.equal(record.body.split(/\r\n|\r|\n/).filter(line => line === '\\end{minted}').length, 0,
    'no fake standalone end marker remains inside the body');
  assert.equal(record.suffix, '');

  const code=importOne(multilineOptions,minted);
  assert.equal(code.type,'codeBlock');
  assert.equal(serialize(code).trimEnd(),multilineOptions);
  const sourceTokens = [...sourceStructure(multilineOptions, {literalEnvironments: literalCaptureEnvironments(minted)})];
  assert.deepEqual(sourceTokens.map(token => token.kind), ['begin']);
  const opening = literalEnvironmentOpening(multilineOptions, 0, 'minted');
  assert.ok(opening.bodyStart > 0);
  assert.equal(literalEnvironmentClose(multilineOptions, 'minted', opening.bodyStart).index,
    multilineOptions.lastIndexOf('\\end{minted}'));

  for (const eol of ['\n', '\r\n']) {
    for (const [packageName, version] of [['minted', '3.6.0'], ['minted2', '2.9']]) {
      const environment = 'minted';
      const definitions = defs('\\usepackage{' + packageName + '}');
      const lines = [
        '  \\end{' + environment + '}',
        'prefix\\end{' + environment + '}',
        '\\end{' + environment + '} trailing',
        '\\end{' + environment + '}% comment',
        '中文 English mixed 123\t$x$ % comment \\alpha \\begin{fake}',
      ];
      const source = '\\begin{' + environment + '}[breaklines,linenos]{python}' + eol +
        lines.join(eol) + eol + '\\end{' + environment + '}';
      const parsed = literalEnvironmentRecord(source, {environmentDefinitions: definitions});
      assert.equal(parsed.closed, true, source);
      assert.equal(parsed.endMarker, '\\end{' + environment + '}', source);
      assert.equal(parsed.body, lines.join(eol) + eol, source);
      assert.equal(parsed.source, source, source);
      assert.equal(parsed.newline, eol === '\r\n' ? 'crlf' : 'lf', source);
      const node = importOne(source, definitions);
      assert.equal(node.type, 'codeBlock', source);
      assert.equal(node.attrs.listingSource, source, source);
      assert.equal(node.attrs.listingProfile.provider.package, packageName, source);
      assert.equal(node.attrs.listingProfile.provider.version, version, source);
      assert.ok(parsed.diagnostics.length > 0, source);
      assert.equal(node.attrs.listingProfile.minted.language, 'python', source);
      assert.deepEqual(node.attrs.listingProfile.minted.optionFields.map(field => field.key),
        ['breaklines', 'linenos'], source);
      assert.equal(serialize(node), source + eol + eol, 'code block separators follow the wrapper EOL');
    }
  }

  const noRealEnd = '\\begin{minted}{python}\n  \\end{minted}\nstill body\n';
  const unclosed = literalEnvironmentRecord(noRealEnd, {environmentDefinitions: minted});
  assert.equal(unclosed.closed, false);
  assert.equal(unclosed.unbounded, true);
  assert.equal(unclosed.body, '  \\end{minted}\nstill body\n');
  assert.equal(unclosed.end, '');
  const unclosedNode = importOne(noRealEnd, minted);
  assert.equal(unclosedNode.type, 'raw');
  assert.equal(serialize(unclosedNode), noRealEnd);

  const noLanguage = '\\begin{minted}\nline\n\\end{minted}';
  const missing = literalEnvironmentRecord(noLanguage, {environmentDefinitions: minted});
  assert.equal(missing.closed, true);
  assert.equal(missing.minted.missingLanguage, true);
  assert.ok(missing.diagnostics.some(item => item.code === 'minted-missing-language'));
  assert.equal(importOne(noLanguage, minted).type, 'raw');
});

test('P079 and P939 fixtures round-trip source, diagnostics, projection and reimport', () => {
  for (const [file, packageName, version, code] of [
    ['minted-step6.tex', 'minted', '3.6.0', 'minted-raw-external-tool'],
    ['minted2-step6.tex', 'minted2', '2.9', 'minted2-raw-legacy-v2'],
  ]) {
    const source = loadFixture(file);
    const {parsed, definitions, nodes} = importDocument(source);
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source, file);
    const listings = nodes.filter(node => node.type === 'codeBlock');
    assert.equal(listings.length, 1, file);
    const node = listings[0];
    const rawBlock = parsed.blocks.find(block => block.trimStart().startsWith('\\begin{minted}'));
    assert.ok(rawBlock, file);
    assert.equal(node.attrs.listingSource, rawBlock, file);
    assert.equal(node.attrs.listingProfile.provider.package, packageName, file);
    assert.equal(node.attrs.listingProfile.provider.version, version, file);
    assert.equal(node.attrs.listingProfile.provider.legacy, packageName === 'minted2', file);
    assert.ok(literalEnvironmentRecord(rawBlock,{environmentDefinitions:definitions}).diagnostics.some(item => item.code === code), file);
    assert.equal(node.attrs.listingProfile.minted.language, 'python', file);
    assert.equal(node.attrs.listingProfile.minted.missingLanguage, false, file);
    assert.deepEqual(node.attrs.listingProfile.minted.optionFields.map(field => field.key),
      ['linenos', 'breaklines', 'escapeinside', 'tabsize'], file);
    assert.ok(node.attrs.listingSource.includes('中文 English mixed 123'), file);
    assert.ok(node.attrs.listingSource.includes('中文 mixed Latin 123'), file);
    assert.ok(node.attrs.listingSource.includes('\t'), file);
    assert.ok(node.attrs.listingSource.includes('|\\textbf{中文 escape}|'), file);
    assert.equal(serialize(node).trimEnd(), rawBlock, file);
    assert.equal(definitions.documentClasses[0].name, 'article', file);

    const exported = serialize({type: 'doc', content: nodes});
    const separator = /[\r\n]$/.test(exported) ? '' : '\r\n';
    const fullExport = parsed.start + exported + separator + parsed.end;
    const reparsed = parseDocument(fullExport);
    assert.equal(reparsed.start + reparsed.blocks.join('') + reparsed.end,
      fullExport, file + ' full export parses losslessly');
    const reimported = reparsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex',
        environmentDefinitions: loadEnvironmentDefinitions(reparsed.start)}));
    const reimportedExport = serialize({type: 'doc', content: reimported});
    assert.equal(reimportedExport.trimEnd(), exported.trimEnd(), file + ' byte fixity');
    const reloaded = reimported.find(item => item.type === 'codeBlock');
    assert.equal(reloaded.attrs.listingSource.trimEnd(), rawBlock, file + ' environment bytes unchanged');
    assert.equal(reloaded.attrs.listingProfile.provider.package, packageName, file);
    assert.equal(reloaded.attrs.listingProfile.provider.version, version, file);
    assert.ok(reloaded.attrs.listingProfile.minted.version === version, file);

    const wrapped = '\\documentclass{article}\n\\usepackage{' + packageName + '}\n' +
      '\\begin{document}\nBefore 中文.\n\n' + node.attrs.listingSource +
      '\n\nAfter 中文.\n\\end{document}\n';
    const doc = {type: 'doc', content: [
      {type: 'paragraph', content: [{type: 'text', text: 'Before 中文.'}]},
      structuredClone(node),
      {type: 'paragraph', content: [{type: 'text', text: 'After 中文.'}]},
    ]};
    const projection = sourceProjection(wrapped, doc);
    assert.ok(projection, file + ' projection');
    const projectedRaw = projection.blocks.find(block => block.raw.includes('\\begin{minted}'));
    assert.equal(projectedRaw.editable, true, file + ' body is editable');
    assert.deepEqual(richSourceChanges(projection, doc), [], file + ' no-op keeps bytes');
    const edited = structuredClone(doc);
    edited.content[2].content[0].text = 'After 中文 edited.';
    const draft = applyChanges(wrapped, richSourceChanges(projection, edited));
    assert.equal(draft, wrapped.replace('After 中文.', 'After 中文 edited.'), file);
    assert.ok(draft.includes(node.attrs.listingSource), file + ' neighbor edit keeps listing bytes');
    const undoProjection = sourceProjection(draft, edited);
    const undo = richSourceChanges(undoProjection, doc);
    assert.equal(applyChanges(draft, undo), wrapped, file + ' undo restores source');
    const redo = richSourceChanges(undoProjection, edited);
    assert.equal(applyChanges(draft, redo), draft, file + ' redo reapplies edit');
  }

  const definitions = defs('\\usepackage{minted}');
  const fixture = loadFixture('minted-step6.tex');
  const {parsed: fixtureParsed} = importDocument(fixture);
  const mintedBlock = fixtureParsed.blocks.find(block => block.trimStart().startsWith('\\begin{minted}'));
  const fixtureRecord = literalEnvironmentRecord(mintedBlock, {
    environmentDefinitions: definitions,
  });
  assert.equal(fixtureRecord.safety, 'raw');
  assert.equal(fixtureRecord.minted.language, 'python');
  assert.deepEqual(mintedRawDiagnostics(fixtureRecord).map(item => item.code),
    ['minted-raw-external-tool']);
});

test('custom minted wrappers and local definitions stay Raw with complete bytes', () => {
  const minted = defs('\\usepackage{minted}',
    '\\newenvironment{mycode}{\\VerbatimEnvironment\\begin{minted}{python}}{\\end{minted}}\n');
  assert.equal(environmentOwner('mycode', minted).owner, 'document');
  assert.equal(minted.definitions.get('mycode').literal, true);
  assert.equal(literalCaptureEnvironments(minted).has('mycode'), true);
  const source = '\\begin{mycode}\r\n' +
    '中文 English mixed\r\n' +
    '  \\end{minted}\r\n' +
    'prefix\\end{minted}\r\n' +
    '\\end{mycode}';
  const record = literalEnvironmentRecord(source, {environmentDefinitions: minted});
  assert.equal(record.provider.kind, 'document');
  assert.equal(record.safety, 'raw');
  assert.equal(record.closed, true);
  assert.equal(record.endMarker, '\\end{mycode}');
  assert.equal(record.source, source);
  const node = importOne(source, minted);
  assert.equal(node.type, 'raw');
  assert.equal(node.attrs.source, source);
  assert.equal(serialize(node), source);
  assert.deepEqual(importOne(serialize(node), minted), node);

  const tcolorboxContext = defs('\\usepackage{tcolorbox}\n\\usepackage{minted}',
    '\\newenvironment{dispExample}{\\verbatim}{\\end{verbatim}}\n' +
    '\\begin{dispExample}\n' +
    '\\newtcblisting{myjava}{listing engine=minted,minted style=colorful,minted language=java}\n' +
    '\\end{dispExample}\n');
  assert.equal(environmentOwner('myjava', tcolorboxContext).owner, 'unresolved');
  const myjava = '\\begin{myjava}\npublic class HelloWorld {\n  // % $ \\begin{fake}\n}\n\\end{myjava}';
  const javaNode = importOne(myjava, tcolorboxContext);
  assert.equal(javaNode.type, 'raw');
  assert.equal(serialize(javaNode), myjava);
});
