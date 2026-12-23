import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
  literalEnvironmentSafety, algorithmEnvironmentDescriptor,
} from '../apps/web/latex/environment-definitions.mjs';
import {floatTypeConfiguration} from '../apps/web/latex/table-floats.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLoaModel} from '../apps/web/latex/toc-model.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const defs = (packages, local = '') => loadEnvironmentDefinitions(
  '\\documentclass{article}\n' + packages + '\n' + local);
const algorithm = defs('\\usepackage{algorithm}');
const importOne = (source, definitions, options = {}) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions, ...options});
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};
const applyChanges = (text, changes) => [...changes].sort((a, b) => b.from - a.from)
  .reduce((value, change) => value.slice(0, change.from) + change.insert + value.slice(change.to), text);
const loadFixture = file => readFileSync(
  new URL('./fixtures/xelatex-3e/' + file, import.meta.url), 'utf8');

function nodeSize(node) {
  if (node.type === 'text') return node.text?.length ?? 1;
  return 2 + (node.content ?? []).reduce((total, child) => total + nodeSize(child), 0);
}
function toDocNode(node) {
  const copy = {...node, attrs: {...(node.attrs ?? {})}, type: {name: node.type}};
  copy.nodeSize = nodeSize(node);
  if (node.content) copy.content = node.content.map(toDocNode);
  copy.forEach = callback => {
    let offset = 0;
    for (const child of copy.content ?? []) { callback(child, offset); offset += child.nodeSize; }
  };
  return copy;
}
function docFromNodes(nodes, preamble) {
  const content = nodes.map(toDocNode);
  return {
    attrs: {layoutPreamble: preamble}, content,
    descendants(callback) {
      const walk = (children, start, parent) => {
        let position = start;
        for (const child of children) {
          callback(child, position, parent);
          walk(child.content ?? [], position + 1, child);
          position += child.nodeSize;
        }
      };
      walk(content, 0, null);
    },
  };
}
function importDocument(source) {
  const parsed = parseDocument(source);
  assert.ok(parsed, 'fixture parses');
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  return {parsed, definitions, nodes, doc: docFromNodes(nodes, parsed.start)};
}

test('P037/E167 provider resolution and outer float metadata stay provider-aware', () => {
  assert.equal(environmentOwner('algorithm', algorithm).package, 'algorithm');
  assert.equal(environmentOwner('algorithm', defs('')).owner, 'unresolved');
  assert.equal(environmentOwner('algorithm*', algorithm).package, 'algorithm');
  assert.equal(literalEnvironmentSafety('algorithm', algorithm), 'safe-subset');
  assert.equal(literalEnvironmentSafety('algorithm', defs('')), 'raw');
  const descriptor = algorithmEnvironmentDescriptor('algorithm', algorithm);
  assert.equal(descriptor.kind, 'algorithm');
  assert.equal(descriptor.structured, true);
  assert.equal(descriptor.provider.package, 'algorithm');
  assert.equal(descriptor.counter, 'algorithm');
  assert.equal(descriptor.extension, 'loa');
  assert.equal(descriptor.style, 'ruled');
  assert.equal(descriptor.captionPosition, 'above');
  assert.equal(descriptor.displayName, 'Algorithm');
  assert.equal(descriptor.listName, 'List of Algorithms');

  const local = defs('\\usepackage{algorithm}', '\\newenvironment{algorithm}{A}{B}\n');
  assert.equal(environmentOwner('algorithm', local).owner, 'document');
  assert.equal(algorithmEnvironmentDescriptor('algorithm', local).structured, false);
  const localSource = '\\begin{algorithm}\n\\caption{X}\n\\end{algorithm}';
  assert.equal(importOne(localSource, local).type, 'raw');

  const unloaded = defs('');
  const unloadedNode = importOne(localSource, unloaded);
  assert.equal(unloadedNode.type, 'raw');
  assert.equal(serialize(unloadedNode), localSource);

  const config = floatTypeConfiguration(
    '\\documentclass{article}\n\\usepackage[plain,section]{algorithm}\n\\begin{document}\n');
  const entry = config.types.get('algorithm');
  assert.deepEqual([entry.provider, entry.counter, entry.extension, entry.placement,
    entry.within, entry.style, entry.captionIntegration],
  ['algorithm', 'algorithm', 'loa', 'htbp', 'section', 'plain', 'float']);

  const plainSection = defs('\\usepackage[plain,section]{algorithm}');
  const plainNode = importOne(
    '\\begin{algorithm}\n\\caption{Cap}\nBody.\n\\end{algorithm}', plainSection);
  assert.equal(plainNode.type, 'blockquote');
  assert.equal(plainNode.attrs.floatProvider, 'algorithm');
  assert.equal(plainNode.attrs.algorithmStyle, 'plain');
  assert.equal(plainNode.attrs.caption, 'Cap');
  assert.equal(plainNode.attrs.captionPosition, 'below');
  assert.equal(plainNode.attrs.counter, 'algorithm');
  assert.equal(plainNode.attrs.listExtension, 'loa');
  assert.equal(plainNode.attrs.defaultPlacement, 'htbp');
  assert.equal(plainNode.attrs.deferred, true);

  const twoE = defs('\\usepackage[ruled,linesnumbered,algosection]{algorithm2e}');
  assert.equal(environmentOwner('algorithm', twoE).package, 'algorithm2e');
  const twoEDescriptor = algorithmEnvironmentDescriptor('algorithm', twoE);
  assert.equal(twoEDescriptor.provider.package, 'algorithm2e');
  assert.equal(twoEDescriptor.counter, 'algocf');
  assert.equal(twoEDescriptor.style, 'ruled');
  assert.equal(twoEDescriptor.within, 'section');
  const twoESource = '\\begin{algorithm}[H]\n\\KwData{$x$}\n\\caption{Search $f$}\\label{alg:twoe}\n\\end{algorithm}';
  const twoENode = importOne(twoESource, twoE);
  assert.equal(twoENode.type, 'blockquote');
  assert.equal(twoENode.attrs.floatProvider, 'algorithm2e');
  assert.equal(twoENode.attrs.counter, 'algocf');
  assert.equal(twoENode.attrs.captionPosition, 'above');
  assert.equal(twoENode.attrs.fixed, true);
  assert.equal(twoENode.attrs.label, 'alg:twoe');
  const twoEChild = twoENode.content.find(child => child.attrs?.algorithm2eSource);
  assert.ok(twoEChild);
  assert.equal(twoEChild.attrs.algorithm2eSource.lines.length, 1);
  assert.equal(twoEChild.attrs.algorithm2eSource.lines[0].kind, 'io');
  assert.equal(serialize(twoENode), twoESource);

  const floatLocal = defs('\\usepackage{float}', '\\newfloat{algorithm}{htbp}{loa}\n');
  assert.equal(algorithmEnvironmentDescriptor('algorithm', floatLocal).structured, true);
  const floatNode = importOne('\\begin{algorithm}\n\\caption{Local float}\n\\end{algorithm}', floatLocal);
  assert.equal(floatNode.type, 'blockquote');
  assert.equal(floatNode.attrs.floatProvider, 'float');
  assert.equal(floatNode.attrs.defaultPlacement, 'htbp');

  const star = importOne('\\begin{algorithm*}[hb]\n\\caption{Wide}\n\\end{algorithm*}', algorithm);
  assert.equal(star.type, 'blockquote');
  assert.equal(star.attrs.floatEnvironment, 'algorithm*');
  assert.equal(star.attrs.floatStarred, true);
  assert.equal(star.attrs.placement, 'hb');
  assert.equal(star.attrs.fixed, false);
});

test('algorithm outer float keeps placement, caption, short caption, label order and unknown body bytes', () => {
  const empty = '\\begin{algorithm}\\end{algorithm}';
  const emptyNode = importOne(empty, algorithm);
  assert.equal(emptyNode.type, 'blockquote');
  assert.equal(emptyNode.attrs.placement, null);
  assert.equal(emptyNode.attrs.defaultPlacement, 'htbp');
  assert.equal(emptyNode.attrs.fixed, false);
  assert.equal(emptyNode.attrs.deferred, true);
  assert.equal(emptyNode.attrs.caption, null);
  assert.equal(emptyNode.attrs.captionPosition, 'above');
  assert.equal(serialize(emptyNode), empty);
  assert.deepEqual(importOne(serialize(emptyNode), algorithm), emptyNode);

  const fixed = importOne('\\begin{algorithm} [H]\n\\caption{Here}\n\\end{algorithm}', algorithm);
  assert.equal(fixed.attrs.placement, 'H');
  assert.equal(fixed.attrs.fixed, true);
  assert.equal(fixed.attrs.deferred, false);
  assert.equal(serialize(fixed), '\\begin{algorithm} [H]\n\\caption{Here}\n\\end{algorithm}');

  const before = '\\begin{algorithm}[htbp]\n\\caption[Short 中文]{Long 中文 $y = x^n$}\n\\label{alg:a}\nBody $a+b$.\n\\end{algorithm}';
  const beforeNode = importOne(before, algorithm);
  assert.equal(beforeNode.attrs.caption, 'Long 中文 $y = x^n$');
  assert.equal(beforeNode.attrs.shortCaption, 'Short 中文');
  assert.equal(beforeNode.attrs.label, 'alg:a');
  assert.equal(beforeNode.attrs.labelBeforeCaption, false);
  assert.equal(beforeNode.attrs.captionStarred, false);
  assert.equal(beforeNode.attrs.captionCommand, '\\caption');
  assert.equal(beforeNode.attrs.captionPosition, 'above');
  const captionParagraph = beforeNode.content.find(node => node.attrs?.algorithmCaption);
  assert.ok(captionParagraph);
  assert.equal(captionParagraph.type, 'paragraph');
  assert.ok(captionParagraph.content.some(child => child.type === 'math' && child.attrs.latex === 'y = x^n'));
  assert.ok(captionParagraph.content.some(child => child.type === 'text' && child.text.includes('中文')));
  assert.equal(serialize(beforeNode), before);
  assert.deepEqual(importOne(serialize(beforeNode), algorithm), beforeNode);

  const after = '\\begin{algorithm}\n\\label{alg:first}\nBody first.\n\\caption{After body}\n\\label{alg:second}\n\\end{algorithm}';
  const afterNode = importOne(after, algorithm);
  assert.equal(afterNode.attrs.caption, 'After body');
  assert.equal(afterNode.attrs.label, 'alg:first');
  assert.equal(afterNode.attrs.labelBeforeCaption, true);
  assert.deepEqual(afterNode.attrs.labels, [
    {key: 'alg:first', beforeCaption: true},
    {key: 'alg:second', beforeCaption: false},
  ]);
  assert.equal(afterNode.attrs.captionPosition, 'above');
  assert.ok(afterNode.content.findIndex(node => node.attrs?.algorithmCaption) >
    afterNode.content.findIndex(node => node.type === 'paragraph' && !node.attrs?.algorithmCaption));
  assert.equal(serialize(afterNode), after);

  const crlf = before.replaceAll('\n', '\r\n');
  const crlfNode = importOne(crlf, algorithm);
  assert.equal(crlfNode.attrs.caption, 'Long 中文 $y = x^n$');
  assert.equal(serialize(crlfNode), crlf);

  const unknown = '\\begin{algorithm}\n\\caption{Known}\n\\begin{algorithmic}[1]\n\\State $x \\gets 1$\n\\end{algorithmic}\n\\unknownmacro{保留} text\n\\end{algorithm}';
  const unknownNode = importOne(unknown, algorithm);
  assert.equal(unknownNode.type, 'blockquote');
  assert.equal(unknownNode.attrs.label, null);
  assert.ok(unknownNode.content.some(node => node.type === 'raw' && node.attrs.source.includes('algorithmic')));
  assert.equal(serialize(unknownNode), unknown);
  assert.deepEqual(importOne(serialize(unknownNode), algorithm), unknownNode);

  const continued = '\\begin{algorithm}\n\\ContinuedFloat\n\\caption{Continued}\n\\label{alg:cont}\n\\end{algorithm}';
  const continuedNode = importOne(continued, algorithm);
  assert.equal(continuedNode.attrs.continuedFloat, true);
  assert.equal(continuedNode.attrs.caption, 'Continued');
  assert.equal(serialize(continuedNode), continued);

  const unclosed = '\\begin{algorithm}\n\\caption{Open}\nBody';
  assert.equal(importOne(unclosed, algorithm).type, 'raw');
  assert.equal(serialize(importOne(unclosed, algorithm)), unclosed);
});

test('algorithm counters, section resets, label order and list of algorithms entries stay aligned', () => {
  const preamble = '\\documentclass{article}\n\\usepackage[section]{algorithm}\n\\begin{document}\n';
  const source = preamble + [
    '\\section{Alpha}',
    '',
    '\\begin{algorithm}',
    '\\caption[短 Short]{中文 First $x$}',
    '\\label{alg:first}',
    '\\end{algorithm}',
    '',
    '\\section{Beta}',
    '',
    '\\begin{algorithm}[H]',
    '\\label{alg:before}',
    '\\caption{算法 2：Mixed Latin 方法}',
    'Body $y$.',
    '\\end{algorithm}',
    '',
    '\\begin{algorithm}',
    '\\caption{Third English}',
    '\\label{alg:third}',
    '\\end{algorithm}',
    '',
    '\\end{document}',
  ].join('\n');
  const {doc} = importDocument(source);
  const numbers = documentNumbers(doc);
  const byKey = new Map(numbers.labels.map(label => [label.key, label]));
  assert.equal(byKey.get('alg:first').number, '1.1');
  assert.equal(byKey.get('alg:third').number, '2.2');
  assert.ok(byKey.has('alg:before'));
  assert.notEqual(byKey.get('alg:before').number, '2.1',
    'a label before the caption resolves the previous counter, not this algorithm');
  const objects = [...numbers.objects.values()].filter(item => item.kind === 'algorithm');
  assert.deepEqual(objects.map(item => item.number), ['1.1', '2.1', '2.2']);
  assert.deepEqual(objects.map(item => item.anchor), ['algorithm.1.1', 'algorithm.2.1', 'algorithm.2.2']);

  const loa = buildLoaModel(doc);
  assert.equal(loa.kind, 'loa');
  assert.equal(loa.loadepth, 1);
  assert.deepEqual(loa.entries.map(entry => entry.number), ['1.1', '2.1', '2.2']);
  assert.deepEqual(loa.entries.map(entry => entry.tocText), [
    '短 Short', '算法 2：Mixed Latin 方法', 'Third English',
  ]);
  assert.deepEqual(loa.entries.map(entry => entry.anchor), ['algorithm.1.1', 'algorithm.2.1', 'algorithm.2.2']);
  assert.deepEqual(loa.entries.map(entry => entry.label), ['alg:first', 'alg:before', 'alg:third']);
  assert.equal(loa.entries[0].shortTitle, '短 Short');
  assert.equal(loa.entries[1].captionText, '算法 2：Mixed Latin 方法');

  const list = importBlocks('\\listofalgorithms', {engine: 'xelatex', environmentDefinitions: algorithm});
  assert.deepEqual(list, [{type: 'listOfAlgorithms'}]);
  assert.equal(serialize(list[0]), '\\listofalgorithms\n\n');
  assert.deepEqual(importBlocks(serialize(list[0]), {engine: 'xelatex', environmentDefinitions: algorithm}), list);

  const sequential = importDocument('\\documentclass{article}\n\\usepackage{algorithm}\n\\begin{document}\n' +
    '\\begin{algorithm}\n\\caption{One}\n\\end{algorithm}\n\n' +
    '\\begin{algorithm}\n\\caption{Two}\n\\label{a:two}\n\\end{algorithm}\n' +
    '\\end{document}\n');
  const sequentialLoa = buildLoaModel(sequential.doc);
  assert.deepEqual(sequentialLoa.entries.map(entry => entry.number), ['1', '2']);
  assert.equal(sequentialLoa.entries[1].label, 'a:two');

  const fixture = loadFixture('algorithm-step7.tex');
  const fixtureDoc = importDocument(fixture);
  const fixtureLoa = buildLoaModel(fixtureDoc.doc);
  assert.deepEqual(fixtureLoa.entries.map(entry => entry.number), ['1', '2', '3', '4']);
  assert.equal(fixtureLoa.entries[0].tocText, '短题注 Short');
  assert.ok(fixtureLoa.entries[1].tocText.includes('Mixed 中文'));
  assert.ok(fixtureLoa.entries[3].tocText.includes('Float page algorithm'));
});

test('local caption and math edits patch only their token and undo/redo restores source, counters and LOA', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage{algorithm}',
    '\\begin{document}',
    'Before.',
    '',
    '\\begin{algorithm}[H]',
    '\\caption[短题注 Short]{中文 Caption $y=x^2$}',
    '\\label{alg:one}',
    'Body text $a+b$.',
    '\\[ q = 1 \\]',
    '\\begin{algorithmic}[1]',
    '\\State $x \\gets 1$',
    '\\end{algorithmic}',
    '\\end{algorithm}',
    '',
    'After.',
    '\\end{document}',
    '',
  ].join('\n');
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const doc = {type: 'doc', content: nodes};
  const projection = sourceProjection(source, doc);
  assert.ok(projection);
  assert.deepEqual(richSourceChanges(projection, doc), []);

  const editCaption = structuredClone(doc);
  const captionEdit = editCaption.content.find(node => node.type === 'blockquote')
    .content.find(node => node.attrs?.algorithmCaption);
  captionEdit.content.find(child => child.type === 'text').text =
    captionEdit.content.find(child => child.type === 'text').text.replace('Caption', 'Caption Edited');
  const captionChanges = richSourceChanges(projection, editCaption);
  assert.equal(captionChanges.length, 1);
  const captionDraft = applyChanges(source, captionChanges);
  assert.equal(captionDraft, source.replace('中文 Caption $y=x^2$', '中文 Caption Edited $y=x^2$'));
  assert.equal(captionDraft.includes('\\caption[短题注 Short]{'), true);
  assert.equal(captionDraft.includes('\\label{alg:one}'), true);
  assert.equal(captionDraft.includes('Body text $a+b$.'), true);
  assert.equal(captionDraft.includes('\\begin{algorithmic}[1]'), true);

  const captionUndoProjection = sourceProjection(captionDraft, editCaption);
  const captionUndo = richSourceChanges(captionUndoProjection, doc);
  assert.equal(applyChanges(captionDraft, captionUndo), source);
  const captionRedo = richSourceChanges(captionUndoProjection, editCaption);
  assert.equal(applyChanges(captionDraft, captionRedo), captionDraft);

  const editMath = structuredClone(doc);
  const mathCaption = editMath.content.find(node => node.type === 'blockquote')
    .content.find(node => node.attrs?.algorithmCaption);
  mathCaption.content.find(child => child.type === 'math').attrs.latex = 'y=x^3';
  const mathChanges = richSourceChanges(projection, editMath);
  assert.deepEqual(mathChanges, [{
    from: source.indexOf('y=x^2') + 4, to: source.indexOf('y=x^2') + 5, insert: '3',
  }]);
  const mathDraft = applyChanges(source, mathChanges);
  assert.equal(mathDraft, source.replace('y=x^2', 'y=x^3'));
  const mathUndo = richSourceChanges(sourceProjection(mathDraft, editMath), doc);
  assert.equal(applyChanges(mathDraft, mathUndo), source);

  const editBody = structuredClone(doc);
  const bodyEdit = editBody.content.find(node => node.type === 'blockquote')
    .content.find(node => node.type === 'paragraph' && !node.attrs?.algorithmCaption);
  bodyEdit.content[0].text = bodyEdit.content[0].text.replace('Body', 'Changed');
  const bodyChanges = richSourceChanges(projection, editBody);
  const bodyDraft = applyChanges(source, bodyChanges);
  assert.equal(bodyDraft, source.replace('Body text', 'Changed text'));
  assert.equal(bodyDraft.includes('\\caption[短题注 Short]{中文 Caption $y=x^2$}'), true);
  assert.equal(bodyDraft.includes('\\begin{algorithmic}[1]'), true);
  assert.equal(applyChanges(bodyDraft,
    richSourceChanges(sourceProjection(bodyDraft, editBody), doc)), source);

  const editDisplay = structuredClone(doc);
  const display = editDisplay.content.find(node => node.type === 'blockquote')
    .content.find(node => node.type === 'mathBlock');
  assert.ok(display);
  display.attrs.latex = display.attrs.latex.replace('q = 1', 'q = 2');
  const displayChanges = richSourceChanges(projection, editDisplay);
  const displayDraft = applyChanges(source, displayChanges);
  assert.equal(displayDraft, source.replace('q = 1', 'q = 2'));
  assert.equal(displayDraft.includes('\\caption[短题注 Short]{中文 Caption $y=x^2$}'), true);
  assert.equal(displayDraft.includes('\\label{alg:one}'), true);
  assert.equal(applyChanges(displayDraft,
    richSourceChanges(sourceProjection(displayDraft, editDisplay), doc)), source);

  const editedDoc = importDocument(captionDraft);
  const editedLoa = buildLoaModel(editedDoc.doc);
  assert.equal(editedLoa.entries.length, 1);
  assert.equal(editedLoa.entries[0].number, '1');
  assert.equal(editedLoa.entries[0].shortTitle, '短题注 Short');
  const originalLoa = buildLoaModel(importDocument(source).doc);
  assert.equal(originalLoa.entries[0].shortTitle, '短题注 Short');
});
