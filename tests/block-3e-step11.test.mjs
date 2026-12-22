import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  definitionEnvironmentDescriptor, environmentDefinitionType, environmentOwner,
  literalEnvironmentSafety, loadEnvironmentDefinitions, parseEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const matrix = JSON.parse(readFileSync(
  new URL('./fixtures/xelatex-3e/acceptance.json', import.meta.url), 'utf8'));
const fixture = name => readFileSync(
  new URL('./fixtures/xelatex-3e/step11/' + name, import.meta.url), 'utf8');
const stringsStyle = fixture('linalgjh-strings.sty');
const frameFixture = fixture('step11-sourcecodeframe.tex');
const sourceFrameDefinition = frameFixture.slice(
  frameFixture.indexOf('\\newenvironment{SourceCodeFrame}'),
  frameFixture.indexOf('\\begin{document}')).trim() + '\n';

const stringsDefinitions = () => loadEnvironmentDefinitions(
  '\\documentclass{article}\n\\usepackage{linalgjh-strings}\n', {
    readFile: name => name === 'linalgjh-strings.sty' ? stringsStyle : null,
  });
const fixtureDefinitions = source => {
  const parsed = parseDocument(source);
  return loadEnvironmentDefinitions(parsed.start, {
    readFile: name => name === 'linalgjh-strings.sty' ? stringsStyle : null,
  });
};
const importDocument = source => {
  const parsed = parseDocument(source);
  const definitions = fixtureDefinitions(source);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  return {parsed, definitions, nodes, doc: {type: 'doc', content: nodes}};
};
const applyChanges = (source, changes) => changes.reduceRight((text, change) =>
  text.slice(0, change.from) + change.insert + text.slice(change.to), source);
const descendants = node => [node, ...(node.content ?? []).flatMap(descendants)];
const findText = (node, needle) => descendants(node)
  .find(item => item.type === 'text' && item.text.includes(needle));
const rowFixture = row => {
  const spec = row.fixture;
  const header = ['\\documentclass{' + spec.documentClass + '}',
    ...(spec.packages ?? []).map(pkg => '\\usepackage' +
      (pkg.options == null ? '' : '[' + pkg.options + ']') + '{' + pkg.name + '}')].join('\n') +
    '\n' + (spec.localPreamble ?? '');
  const definitions = loadEnvironmentDefinitions(header, {
    readFile: name => Object.hasOwn(spec.providerFiles ?? {}, name) ? spec.providerFiles[name] : null,
  });
  return {header, definitions};
};

test('step 11 records definition types from the real begin/end code and rejects mismatches', () => {
  const strings = stringsDefinitions();
  assert.equal(strings.definitions.get('strings').definitionType, 'math-array');
  const stringsDescriptor = definitionEnvironmentDescriptor('strings', strings);
  assert.equal(stringsDescriptor.kind, 'math-array');
  assert.equal(stringsDescriptor.mathArray.position, 't');
  assert.equal(stringsDescriptor.mathArray.arraycolsep, '.222em');
  assert.equal(stringsDescriptor.provider.kind, 'style');
  assert.equal(stringsDescriptor.provider.name, 'linalgjh-strings');
  assert.equal(stringsDescriptor.provider.origin, 'linalgjh-strings.sty');
  assert.equal(literalEnvironmentSafety('strings', strings), 'safe-subset');

  const sourceResult = fixtureDefinitions(fixture('step11-source-result.tex'));
  assert.equal(sourceResult.definitions.get('source').definitionType, 'minipage');
  assert.equal(sourceResult.definitions.get('result').definitionType, 'minipage');
  const sourceDescriptor = definitionEnvironmentDescriptor('source', sourceResult);
  assert.equal(sourceDescriptor.kind, 'minipage');
  assert.equal(sourceDescriptor.minipage.position, 't');
  assert.equal(sourceDescriptor.minipage.width, '0.61\\linewidth');
  assert.equal(sourceDescriptor.provider.kind, 'document');
  const resultDescriptor = definitionEnvironmentDescriptor('result', sourceResult);
  assert.equal(resultDescriptor.minipage.width, '0.37\\linewidth');

  const noverbDefinitions = fixtureDefinitions(fixture('step11-noverb.tex'));
  assert.equal(noverbDefinitions.definitions.get('noverb').definitionType, 'paragraph');
  const noverb = definitionEnvironmentDescriptor('noverb', noverbDefinitions);
  assert.equal(noverb.kind, 'paragraph');
  assert.equal(noverb.paragraph.flushleft, true);
  assert.equal(noverb.paragraph.localParSkip, '0pt');
  assert.deepEqual(noverb.paragraph.beforeSpacing, [{kind: 'vskip', raw: '\\parskip'}]);

  const frameDefinitions = fixtureDefinitions(fixture('step11-sourcecodeframe.tex'));
  assert.equal(frameDefinitions.definitions.get('SourceCodeFrame').definitionType, 'box');
  const frame = definitionEnvironmentDescriptor('SourceCodeFrame', frameDefinitions);
  assert.equal(frame.kind, 'box');
  assert.equal(frame.wrapper, 'addmargin*');
  assert.equal(frame.box.addmargin, true);
  assert.equal(frame.box.minipage, true);
  assert.equal(frame.box.rules, 2);
  assert.equal(literalEnvironmentSafety('SourceCodeFrame', frameDefinitions), 'safe-subset');

  const frameClass = loadEnvironmentDefinitions('\\documentclass{framecls}\n', {
    readFile: name => name === 'framecls.cls'
      ? '\\ProvidesClass{framecls}\n' + sourceFrameDefinition : null,
  });
  const fromClass = definitionEnvironmentDescriptor('SourceCodeFrame', frameClass);
  assert.equal(fromClass.kind, 'box');
  assert.equal(fromClass.provider.kind, 'class');
  assert.equal(fromClass.provider.name, 'framecls');
  assert.equal(fromClass.provider.origin, 'framecls.cls');

  const tampered = [
    ['\\newenvironment{strings}{\\arraycolsep=.5em \\begin{array}[t]}{\\end{array}}\n',
      '\\begin{strings}{ccccc}\na & b\n\\end{strings}', 'strings'],
    ['\\newenvironment{strings}[1]{\\arraycolsep=.222em \\begin{array}[t]}{\\end{array}}\n',
      '\\begin{strings}{ccccc}\na & b\n\\end{strings}', 'strings'],
    ['\\newenvironment{source}{\\input{evil}\\minipage[t]{0.61\\linewidth}}{\\endminipage}\n',
      '\\begin{source}\nText.\n\\end{source}', 'source'],
    ['\\newenvironment*{noverb}{\\flushleft\\input{evil}\\endflushleft}{}\n',
      '\\begin{noverb}\nText.\n\\end{noverb}', 'noverb'],
    ['\\newenvironment{SourceCodeFrame}{\\unknownbox{x}\\begin{minipage}{\\linewidth}}{\\end{minipage}}\n',
      '\\begin{SourceCodeFrame}\nText.\n\\end{SourceCodeFrame}', 'SourceCodeFrame'],
  ];
  for (const [definition, source, name] of tampered) {
    const loaded = loadEnvironmentDefinitions('\\documentclass{article}\n' + definition);
    assert.equal(loaded.definitions.get(name)?.definitionType, undefined, name);
    assert.equal(definitionEnvironmentDescriptor(name, loaded), null, name);
    const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: loaded});
    assert.equal(nodes.length, 1, name);
    assert.equal(nodes[0].type, 'raw', name);
    assert.equal(serialize(nodes[0]), source, name);
  }
});

test('E256 sends strings to the math array and preserves wrapper args, CRLF, edits and undo', () => {
  const definitions = stringsDefinitions();
  const standalone = '\\begin{strings}{ccccc}\r\n a & b \\\\\r\n c_{1}^{2} & \\text{中文}\r\n\\end{strings}';
  const standaloneNode = importBlocks(standalone, {engine: 'xelatex', environmentDefinitions: definitions})[0];
  assert.equal(standaloneNode.type, 'mathBlock');
  assert.equal(standaloneNode.attrs.delimiter, null);
  assert.equal(standaloneNode.attrs.mathWrapperRoot, 'strings');
  assert.match(standaloneNode.attrs.latex, /^\\begin\{array\}\[t\]\{ccccc\}/);
  assert.equal(standaloneNode.attrs.mathWrappers[0].sourceBegin, '\\begin{strings}{ccccc}');
  assert.equal(standaloneNode.attrs.mathWrappers[0].sourceEnd, '\\end{strings}');
  assert.equal(standaloneNode.attrs.mathWrappers[0].arraycolsep, '.222em');
  assert.equal(serialize(standaloneNode).trimEnd(), standalone);
  const editedStandalone = structuredClone(standaloneNode);
  editedStandalone.attrs.latex = editedStandalone.attrs.latex.replace('a & b', 'a & c');
  const standaloneText = serialize(editedStandalone);
  assert.match(standaloneText, /^\\begin\{strings\}\{ccccc\}\r\n a & c \\\\/);
  assert.ok(standaloneText.includes('\r\n\\end{strings}'));
  assert.equal(importBlocks(standaloneText, {engine: 'xelatex', environmentDefinitions: definitions})[0].type,
    'mathBlock');

  const multiple = '\\begin{equation*}\n\\begin{strings}{ccc}\na & b \\\\\nc & d\n\\end{strings}\n' +
    '\\qquad\\text{and}\\qquad\n\\begin{strings}{cc}\ne & f\n\\end{strings}\n\\end{equation*}';
  const multipleNode = importBlocks(multiple, {engine: 'xelatex', environmentDefinitions: definitions})[0];
  assert.equal(multipleNode.type, 'mathBlock');
  assert.equal(multipleNode.attrs.mathWrappers.length, 2);
  assert.equal(multipleNode.attrs.mathWrappers[1].sourceBegin, '\\begin{strings}{cc}');
  assert.equal(serialize(multipleNode).trimEnd(), multiple);

  const full = fixture('step11-strings.tex');
  const {definitions: loaded, nodes, doc} = importDocument(full);
  const math = nodes.find(node => node.type === 'mathBlock');
  assert.ok(math);
  assert.equal(math.attrs.mathWrappers.length, 1);
  assert.equal(serialize(math).trimEnd(), full.match(/\\begin\{equation\*\}[\s\S]*?\\end\{equation\*\}/)[0].trimEnd());
  const projection = sourceProjection(full, doc, {environmentDefinitions: loaded});
  assert.ok(projection);
  assert.deepEqual(richSourceChanges(projection, doc), []);
  const edited = structuredClone(doc);
  const editedMath = edited.content.find(node => node.type === 'mathBlock');
  editedMath.attrs.latex = editedMath.attrs.latex.replace('b^{3}', 'b^{4}');
  const changes = richSourceChanges(projection, edited);
  assert.ok(changes?.length);
  const draft = applyChanges(full, changes);
  assert.equal(draft, full.replace('b^{3}', 'b^{4}'));
  assert.ok(draft.includes('\\begin{strings}{ccccc}') && draft.includes('\\end{strings}'));
  const reimported = parseDocument(draft).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: loaded}));
  assert.equal(reimported.find(node => node.type === 'mathBlock')?.type, 'mathBlock');
  assert.equal(reimported.some(node => node.type === 'codeBlock'), false);
  const undoProjection = sourceProjection(draft, edited, {environmentDefinitions: loaded});
  assert.equal(applyChanges(draft, richSourceChanges(undoProjection, doc)), full);
  assert.equal(applyChanges(draft, richSourceChanges(undoProjection, edited)), draft);

  const withoutDefinition = loadEnvironmentDefinitions('\\documentclass{article}\n');
  assert.equal(importBlocks(standalone, {engine: 'xelatex', environmentDefinitions: withoutDefinition})[0].type,
    'raw');
});

test('E265, E530 and E793 import as text/minipage/box containers and edit with undo/redo', () => {
  const sourceResult = importDocument(fixture('step11-source-result.tex'));
  const source = sourceResult.nodes.find(node => node.attrs?.latexEnvironment === 'source');
  const result = sourceResult.nodes.find(node => node.attrs?.latexEnvironment === 'result');
  assert.equal(source.type, 'blockquote');
  assert.equal(source.attrs.atomicBox, true);
  assert.equal(source.attrs.boxKind, 'minipage');
  assert.deepEqual(source.attrs.environmentParameters, ['t', '0.61\\linewidth']);
  assert.equal(result.type, 'blockquote');
  assert.deepEqual(result.attrs.environmentParameters, ['t', '0.37\\linewidth']);
  assert.equal(sourceResult.nodes.some(node => node.type === 'codeBlock'), false);
  assert.equal(serialize(source), source.attrs.environmentSource.source);
  assert.equal(serialize(result), result.attrs.environmentSource.source);
  assert.deepEqual(importBlocks(serialize(source), {
    engine: 'xelatex', environmentDefinitions: sourceResult.definitions,
  }), [source]);

  const noverbSource = fixture('step11-noverb.tex');
  const noverb = importDocument(noverbSource);
  const noverbNode = noverb.nodes.find(node => node.attrs?.latexEnvironment === 'noverb');
  assert.equal(noverbNode.type, 'blockquote');
  assert.ok(noverbNode.content.filter(node => node.type === 'paragraph').length >= 2);
  assert.equal(noverb.nodes.some(node => node.type === 'codeBlock'), false);
  assert.match(JSON.stringify(noverbNode), /中文/);
  assert.match(JSON.stringify(noverbNode), /English/);
  assert.equal(serialize(noverbNode), noverbNode.attrs.environmentSource.source);

  const frameSource = fixture('step11-sourcecodeframe.tex');
  const frame = importDocument(frameSource);
  const frameNode = frame.nodes.find(node => node.attrs?.latexEnvironment === 'SourceCodeFrame');
  assert.equal(frameNode.type, 'blockquote');
  assert.equal(frameNode.attrs.boxKind, 'definition');
  assert.equal(frameNode.attrs.boxWrapper, 'addmargin*');
  assert.equal(frameNode.attrs.atomicBox, true);
  assert.equal(frame.nodes.some(node => node.type === 'codeBlock'), false);
  assert.equal(serialize(frameNode), frameNode.attrs.environmentSource.source);

  const exerciseText = ({source: text, definitions, document, environment, needle, replacement}) => {
    const parsed = parseDocument(text);
    const nodes = parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
    const doc = {type: 'doc', content: nodes};
    const projection = sourceProjection(text, doc, {environmentDefinitions: definitions});
    assert.ok(projection, environment + ' projection');
    assert.deepEqual(richSourceChanges(projection, doc), []);
    const edited = structuredClone(doc);
    const container = edited.content.find(node => node.attrs?.latexEnvironment === environment);
    const textNode = findText(container, needle);
    assert.ok(textNode, environment + ' text node');
    textNode.text = textNode.text.replace(needle, replacement);
    const changes = richSourceChanges(projection, edited);
    assert.ok(changes?.length, environment + ' changes');
    const draft = applyChanges(text, changes);
    assert.equal(draft, text.replace(needle, replacement), environment + ' narrow text diff');
    const reimported = parseDocument(draft).blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
    const next = reimported.find(node => node.attrs?.latexEnvironment === environment);
    assert.equal(next?.type, 'blockquote', environment + ' keeps category');
    assert.equal(next?.attrs.latexEnvironment, environment);
    const undoProjection = sourceProjection(draft, edited, {environmentDefinitions: definitions});
    assert.equal(applyChanges(draft, richSourceChanges(undoProjection, doc)), text, environment + ' undo');
    assert.equal(applyChanges(draft, richSourceChanges(undoProjection, edited)), draft, environment + ' redo');
  };

  exerciseText({source: fixture('step11-source-result.tex'), definitions: sourceResult.definitions,
    environment: 'source', needle: 'English', replacement: 'ENGLISH'});
  exerciseText({source: fixture('step11-noverb.tex'), definitions: noverb.definitions,
    environment: 'noverb', needle: 'environment.', replacement: 'ENVIRONMENT.'});
  exerciseText({source: fixture('step11-sourcecodeframe.tex'), definitions: frame.definitions,
    environment: 'SourceCodeFrame', needle: 'Frame text', replacement: 'FRAME text'});

  const exerciseFormula = ({source: text, definitions, environment, before, after}) => {
    const parsed = parseDocument(text);
    const nodes = parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
    const doc = {type: 'doc', content: nodes};
    const projection = sourceProjection(text, doc, {environmentDefinitions: definitions});
    assert.ok(projection, environment + ' projection');
    assert.deepEqual(richSourceChanges(projection, doc), []);
    const edited = structuredClone(doc);
    const container = edited.content.find(node => node.attrs?.latexEnvironment === environment);
    const math = descendants(container).find(node => node.type === 'math');
    assert.ok(math, environment + ' inline math');
    math.attrs.latex = math.attrs.latex.replace(before, after);
    const changes = richSourceChanges(projection, edited);
    assert.equal(changes?.length, 1, environment + ' single formula edit');
    const draft = applyChanges(text, changes);
    assert.equal(draft, text.replace('$' + before, '$' + after), environment + ' formula diff');
    const undoProjection = sourceProjection(draft, edited, {environmentDefinitions: definitions});
    assert.equal(applyChanges(draft, richSourceChanges(undoProjection, doc)), text, environment + ' formula undo');
    assert.equal(applyChanges(draft, richSourceChanges(undoProjection, edited)), draft, environment + ' formula redo');
  };
  exerciseFormula({source: fixture('step11-source-result.tex'), definitions: sourceResult.definitions,
    environment: 'source', before: 'x^2', after: 'y^2'});
  exerciseFormula({source: fixture('step11-sourcecodeframe.tex'), definitions: frame.definitions,
    environment: 'SourceCodeFrame', before: 'a^2', after: 'd^2'});
  const noverbMath = '\\documentclass{article}\n\\newenvironment*{noverb}{\\flushleft\\vskip\\parskip\\parskip=0pt\\relax}{\\endflushleft}\n' +
    '\\begin{document}\n\n\\begin{noverb}\nText $x^2$.\n\\end{noverb}\n\n\\end{document}\n';
  const noverbMathDefs = loadEnvironmentDefinitions(noverbMath.split('\\begin{document}')[0]);
  exerciseFormula({source: noverbMath, definitions: noverbMathDefs,
    environment: 'noverb', before: 'x^2', after: 'y^2'});
});

test('E793 display examples stay literal and never become active definitions', () => {
  const row = matrix.environments.find(entry => entry.id === 'E793');
  const {definitions} = rowFixture(row);
  assert.equal(definitions.definitions.has('SourceCodeFrame'), false);
  assert.equal(definitionEnvironmentDescriptor('SourceCodeFrame', definitions), null);
  const source = row.begin + '\n' + row.body + '\n' + row.end;
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(nodes[0].type, 'raw');
  assert.equal(serialize(nodes[0]), source);

  const example = fixture('step11-sourcecodeframe-example.tex');
  const exampleDoc = importDocument(example);
  assert.equal(exampleDoc.definitions.definitions.has('SourceCodeFrame'), false);
  const literal = exampleDoc.nodes.find(node => node.type === 'codeBlock' || node.type === 'raw');
  assert.ok(literal, 'verbatim display node exists');
  assert.equal(exampleDoc.nodes.some(node => node.attrs?.latexEnvironment === 'SourceCodeFrame'), false);
  assert.match(JSON.stringify(literal), /newenvironment\{SourceCodeFrame\}/);
  assert.equal(serialize(literal).trimEnd(), (literal.attrs.listingSource ?? literal.attrs.source).trimEnd());

  const parsed = parseEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{listings}\n' +
    '\\begin{lstlisting}\n' + sourceFrameDefinition + '\n\\end{lstlisting}\n');
  assert.equal(parsed.definitions.has('SourceCodeFrame'), false);
  assert.equal(environmentOwner('SourceCodeFrame',
    loadEnvironmentDefinitions('\\documentclass{article}\n')).owner, 'unresolved');
  assert.equal(environmentDefinitionType({kind: 'environment', begin: 'A', end: 'B', arity: []}), null);
  assert.equal(definitionEnvironmentDescriptor('SourceCodeFrame',
    loadEnvironmentDefinitions('\\documentclass{article}\n')), null);
});
