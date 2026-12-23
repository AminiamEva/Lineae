import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions, literalEnvironmentSafety,
  algorithmicEnvironmentDescriptor, literalEnvironmentRecord,
} from '../apps/web/latex/environment-definitions.mjs';
import {literalPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLoaModel} from '../apps/web/latex/toc-model.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const defs = (packages, local = '') => loadEnvironmentDefinitions(
  '\\documentclass{article}\n' + packages + '\n' + local);
const p633 = defs('\\usepackage{algorithmicx}');
const p048 = defs('\\usepackage{algpseudocode}');
const p120 = loadEnvironmentDefinitions(
  '\\documentclass{article}\n\\usepackage[noend]{algpseudocode}\n');
const e177Bundle = defs('\\usepackage{algorithmic}');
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
function algorithmNode(source, definitions) {
  const outer = importOne(source, definitions);
  assert.equal(outer.type, 'blockquote');
  const algorithmic = outer.content.find(node => node.attrs?.algorithmicSource);
  assert.ok(algorithmic, 'nested structured algorithmic child');
  return {outer, algorithmic};
}
function inlineNodes(node) {
  const result = [];
  const walk = value => {
    for (const child of value?.content ?? []) {
      if (child.type === 'text' || child.type === 'math' || child.type === 'ref' ||
          child.type === 'label') result.push(child);
      else walk(child);
    }
  };
  walk(node);
  return result;
}
function plainText(nodes) {
  return (nodes ?? []).map(node => node.text ?? (node.type === 'math' ? '$' + node.attrs.latex + '$' : '')).join('');
}

test('P633/P048/P120 register provider-aware algorithmicx families and E177 distinguishes the algorithms bundle', () => {
  assert.deepEqual(environmentOwner('algorithmic', p633), {
    name: 'algorithmic', owner: 'package', package: 'algorithmicx',
  });
  assert.equal(environmentOwner('algorithmic', p048).package, 'algpseudocode');
  assert.equal(environmentOwner('algorithmic', p120).package, 'algpseudocode');
  assert.equal(environmentOwner('algorithmic', e177Bundle).package, 'algorithmic');
  assert.equal(environmentOwner('algorithmic', defs('')).owner, 'unresolved');
  assert.equal(environmentOwner('algorithmic', defs('\\usepackage{algorithm}')).owner, 'unresolved');
  const both = defs('\\usepackage{algorithmicx}\n\\usepackage{algorithmic}');
  const conflict = environmentOwner('algorithmic', both);
  assert.equal(conflict.owner, 'unresolved');
  assert.deepEqual(conflict.conflict, ['algorithmicx', 'algorithmic']);
  const local = defs('\\usepackage{algpseudocode}', '\\newenvironment{algorithmic}{A}{B}\n');
  assert.equal(environmentOwner('algorithmic', local).owner, 'document');

  const coreDescriptor = algorithmicEnvironmentDescriptor('algorithmic', p633);
  assert.equal(coreDescriptor.kind, 'algorithmic');
  assert.equal(coreDescriptor.family, 'algorithmicx');
  assert.equal(coreDescriptor.structured, true);
  assert.equal(coreDescriptor.safety, 'safe-subset');
  assert.equal(coreDescriptor.provider.package, 'algorithmicx');
  assert.equal(coreDescriptor.keywords, false);
  assert.equal(coreDescriptor.noend, false);
  assert.deepEqual(coreDescriptor.options, []);

  const keywordDescriptor = algorithmicEnvironmentDescriptor('algorithmic', p048);
  assert.equal(keywordDescriptor.family, 'algorithmicx');
  assert.equal(keywordDescriptor.provider.package, 'algpseudocode');
  assert.equal(keywordDescriptor.keywords, true);
  assert.equal(keywordDescriptor.keywordsProvider, 'algpseudocode');
  assert.equal(keywordDescriptor.noend, false);
  const noendDescriptor = algorithmicEnvironmentDescriptor('algorithmic', p120);
  assert.equal(noendDescriptor.noend, true);
  assert.deepEqual(noendDescriptor.options, ['noend']);
  assert.deepEqual(noendDescriptor.provider, {kind: 'package', package: 'algpseudocode', name: 'algpseudocode'});

  const bundleDescriptor = algorithmicEnvironmentDescriptor('algorithmic', e177Bundle);
  assert.equal(bundleDescriptor.family, 'algorithms-bundle');
  assert.equal(bundleDescriptor.structured, false);
  assert.equal(bundleDescriptor.safety, 'raw');
  assert.equal(bundleDescriptor.provider.package, 'algorithmic');
  assert.equal(algorithmicEnvironmentDescriptor('algorithmic', both).structured, false);
  assert.equal(algorithmicEnvironmentDescriptor('algorithmic', local).structured, false);

  assert.equal(literalEnvironmentSafety('algorithmic', p633), 'safe-subset');
  assert.equal(literalEnvironmentSafety('algorithmic', p048), 'safe-subset');
  assert.equal(literalEnvironmentSafety('algorithmic', p120), 'safe-subset');
  assert.equal(literalEnvironmentSafety('algorithmic', e177Bundle), 'raw');
  assert.equal(literalEnvironmentSafety('algorithmic', local), 'raw');

  const packages = literalPackageConfiguration(
    '\\documentclass{article}\n\\usepackage{algpseudocode}\n\\usepackage{algorithmicx}\n');
  assert.deepEqual([packages.byName.algpseudocode.role, packages.byName.algpseudocode.support,
    packages.byName.algpseudocode.path], ['pseudocode-keywords', 'safe-subset',
    'package -> algorithmicx line tree (algpseudocode keywords, noend) or Raw']);
  assert.deepEqual([packages.byName.algorithmicx.role, packages.byName.algorithmicx.support,
    packages.byName.algorithmicx.path], ['algorithmicx-core', 'safe-subset',
    'package -> algorithmicx line tree (core lines, algnewcommand subset) or Raw']);
  const noendView = literalPackageConfiguration(
    '\\documentclass{article}\n\\usepackage[noend]{algpseudocode}\n');
  assert.equal(noendView.byName.algpseudocode.optionsRaw, 'noend');
  assert.deepEqual(noendView.byName.algpseudocode.semanticOptions, ['noend']);

  const record = literalEnvironmentRecord('\\begin{algorithmic}[1]\n\\State $x$\n\\end{algorithmic}', {
    environmentDefinitions: p120,
  });
  assert.equal(record.provider.package, 'algpseudocode');
  assert.equal(record.algorithmic.family, 'algorithmicx');
  assert.equal(record.algorithmic.keywords, true);
  assert.equal(record.algorithmic.noend, true);
  assert.deepEqual(record.packageOptions, {raw: 'noend', semantic: ['noend']});
  const bundleRecord = literalEnvironmentRecord('\\begin{algorithmic}[1]\n\\STATE $x$\n\\end{algorithmic}', {
    environmentDefinitions: e177Bundle,
  });
  assert.equal(bundleRecord.provider.package, 'algorithmic');
  assert.equal(bundleRecord.safety, 'raw');
  assert.equal(bundleRecord.algorithmic.family, 'algorithms-bundle');
  assert.equal(bundleRecord.algorithmic.structured, false);
});

test('algorithmicx core does not imply algpseudocode keywords and original algorithmic stays whole Raw', () => {
  const core = importOne([
    '\\begin{algorithmic}[1]',
    '\\State $x \\gets 1$\\label{core:state}\\Comment{core comment $c$}',
    '\\Statex unnumbered note',
    '\\end{algorithmic}',
  ].join('\n'), p633);
  assert.equal(core.type, 'blockquote');
  const coreLines = core.attrs.algorithmicSource.lines;
  assert.deepEqual(coreLines.map(line => line.kind), ['state', 'statex']);
  assert.deepEqual(coreLines.map(line => line.number), [1, null]);
  assert.deepEqual(coreLines.map(line => line.lineNumber), [1, 1]);
  assert.equal(core.attrs.algorithmicSource.keywords, false);
  assert.equal(core.attrs.algorithmicSource.provider.package, 'algorithmicx');
  assert.ok(plainText(inlineNodes(core.content[0])).includes('core comment'));

  const keywordBody = [
    '\\begin{algorithmic}[1]',
    '\\Procedure{Euclid}{$a,b$}\\Comment{The g.c.d. of a and b}',
    '   \\State $r\\gets a\\bmod b$',
    '   \\While{$r\\not=0$}',
    '      \\State $a\\gets b$',
    '   \\EndWhile\\label{euclidendwhile}',
    '\\EndProcedure',
    '\\end{algorithmic}',
  ].join('\n');
  const coreWithKeywords = importOne(keywordBody, p633);
  assert.equal(coreWithKeywords.type, 'raw');
  assert.equal(serialize(coreWithKeywords), keywordBody);

  const original = importOne([
    '\\begin{algorithmic}[1]',
    '\\STATE $x \\gets 1$',
    '\\IF{$x < 0$}',
    '\\STATE $x \\gets 0$',
    '\\ENDIF',
    '\\end{algorithmic}',
  ].join('\n'), e177Bundle);
  assert.equal(original.type, 'raw');
  assert.equal(serialize(original), [
    '\\begin{algorithmic}[1]',
    '\\STATE $x \\gets 1$',
    '\\IF{$x < 0$}',
    '\\STATE $x \\gets 0$',
    '\\ENDIF',
    '\\end{algorithmic}',
  ].join('\n'));
  const pseudoWithUpper = importOne([
    '\\begin{algorithmic}[1]',
    '\\STATE $x$',
    '\\end{algorithmic}',
  ].join('\n'), p048);
  assert.equal(pseudoWithUpper.type, 'raw');
  const conflict = importOne('\\begin{algorithmic}[1]\n\\State $x$\n\\end{algorithmic}',
    defs('\\usepackage{algpseudocode}\n\\usepackage{algorithmic}\n'));
  assert.equal(conflict.type, 'raw');
  const local = importOne('\\begin{algorithmic}[1]\n\\State $x$\n\\end{algorithmic}',
    defs('\\usepackage{algpseudocode}', '\\newenvironment{algorithmic}{A}{B}\n'));
  assert.equal(local.type, 'raw');

  for (const body of [
    '\\begin{algorithmic}[1]\n\\State \\unknown{保留}\n\\end{algorithmic}',
    '\\begin{algorithmic}[x]\n\\State $x$\n\\end{algorithmic}',
    '\\begin{algorithmic}[1]\n\\While{$x$}\n\\State $x$\n\\end{algorithmic}',
    '\\begin{algorithmic}[1]\n\\While{$x$}\n\\EndIf\n\\end{algorithmic}',
    '\\begin{algorithmic}[1]\n\\State $x$\n',
  ]) {
    const node = importOne(body, p048);
    assert.equal(node.type, 'raw', body);
    assert.equal(serialize(node), body);
  }
});

test('algpseudocode line tree models nesting, numbering steps, comments, labels/refs, Chinese/English/mixed and blank lines', () => {
  const fixture = loadFixture('algorithmic-corpus-texse-29429.tex');
  const imported = importDocument(fixture);
  const outer = imported.nodes.find(node => node.attrs?.environmentSource);
  assert.ok(outer);
  const algorithmic = outer.content.find(node => node.attrs?.algorithmicSource);
  assert.ok(algorithmic);
  const lines = algorithmic.attrs.algorithmicSource.lines;
  assert.deepEqual(lines.map(line => line.kind), [
    'procedure', 'state', 'while', 'state', 'state', 'state',
    'endwhile', 'state', 'endprocedure',
  ]);
  assert.deepEqual(lines.map(line => line.depth), [0, 1, 1, 2, 2, 2, 1, 1, 0]);
  assert.deepEqual(lines.map(line => line.lineNumber), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(lines.map(line => line.number), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(lines[6].labels, ['euclidendwhile']);
  const content = algorithmic.content;
  assert.equal(content[0].attrs.algorithmLine.prefix, 'procedure ');
  assert.deepEqual(content[0].attrs.algorithmLine.inserts.map(item => item.text), ['(', ')']);
  assert.equal(content[2].attrs.algorithmLine.prefix, 'while ');
  assert.deepEqual(content[2].attrs.algorithmLine.inserts.map(item => item.text), [' do']);
  assert.ok(content[0].attrs.algorithmLine.commentIndexes.length > 0);
  assert.ok(inlineNodes(content[1]).some(node => node.type === 'math' && node.attrs.latex.includes('\\gets')));
  assert.ok(inlineNodes(content[7]).some(node => node.type === 'text' && node.text.includes('return')));
  assert.ok(plainText(inlineNodes(content[0])).includes('The g.c.d. of a and b'));
  assert.equal(serialize(algorithmic), algorithmic.attrs.algorithmicSource.source);
  assert.deepEqual(importOne(serialize(algorithmic), p048), algorithmic);

  const numbers = documentNumbers(imported.doc);
  const byKey = new Map(numbers.labels.map(label => [label.key, label]));
  assert.equal(byKey.get('euclid').number, '1');
  assert.equal(byKey.get('euclidendwhile').number, '7');
  assert.equal(byKey.get('euclidendwhile').algorithmLine, true);
  assert.equal(byKey.get('euclidendwhile').kind, 'line');
  assert.equal(buildLoaModel(imported.doc).entries.length, 1);

  const p048Fixture = loadFixture('algorithmic-p048.tex');
  const p048Doc = importDocument(p048Fixture);
  const p048Outer = p048Doc.nodes.find(node => node.attrs?.environmentSource);
  const p048Alg = p048Outer.content.find(node => node.attrs?.algorithmicSource);
  const p048Lines = p048Alg.attrs.algorithmicSource.lines;
  assert.deepEqual(p048Lines.map(line => line.kind), [
    'require', 'ensure', 'procedure', 'state', 'while', 'state', 'state', 'state',
    'state', 'endwhile', 'if', 'state', 'elsif', 'state', 'else', 'state', 'endif',
    'for', 'state', 'endfor', 'loop', 'state', 'endloop', 'repeat', 'state', 'until',
    'statex', 'state', 'state', 'state', 'state', 'endprocedure',
  ]);
  assert.deepEqual(p048Lines.slice(0, 2).map(line => [line.lineNumber, line.number, line.showNumber]),
    [[0, null, false], [0, null, false]]);
  assert.equal(p048Lines[3].labels.length, 0);
  assert.equal(p048Lines[4].labels[0], 'p048:while');
  assert.equal(p048Lines[9].labels[0], 'p048:wend');
  assert.equal(p048Lines[26].number, null);
  assert.equal(p048Lines[26].showNumber, false);
  assert.equal(p048Lines[27].kind, 'state');
  assert.equal(p048Lines[27].number, 25, 'custom LineComment is a numbered State line');
  assert.ok(p048Lines[27].custom);
  assert.equal(p048Lines[28].number, 26);
  assert.ok(p048Lines[8].parts.some(part => part.kind === 'editable' && part.raw.includes('\n')));
  const longState = p048Alg.content[8];
  assert.ok(plainText(inlineNodes(longState)).includes('这是一个非常长的中文语句'));
  assert.ok(plainText(inlineNodes(longState)).includes('mixed English statement'));
  assert.ok(inlineNodes(longState).some(node => node.type === 'math'));
  const stateWithComment = p048Alg.content[3];
  assert.ok(plainText(inlineNodes(stateWithComment)).includes('中文 comment'));
  assert.ok(inlineNodes(stateWithComment).some(node => node.type === 'math' && node.attrs.latex === 'c'));
  const customComment = p048Alg.content[27];
  assert.ok(plainText(inlineNodes(customComment)).includes('自定义 comment 中文'));
  const trueLine = p048Alg.content[28];
  assert.ok(inlineNodes(trueLine).some(node => node.type === 'text' && node.text === 'true' &&
    node.marks?.some(mark => mark.type === 'bold')));
  const callLine = p048Alg.content[29];
  assert.ok(plainText(inlineNodes(callLine)).includes('Compute'));
  assert.ok(plainText(inlineNodes(callLine)).includes('(x, $k$)'));
  const returnLine = p048Alg.content[30];
  assert.ok(plainText(inlineNodes(returnLine)).includes('return'));
  assert.equal(serialize(p048Alg), p048Alg.attrs.algorithmicSource.source);
  assert.deepEqual(importOne(serialize(p048Alg), p048Doc.definitions), p048Alg);

  const noendFixture = loadFixture('algorithmic-p120-noend.tex');
  const noendDoc = importDocument(noendFixture);
  const noendOuter = noendDoc.nodes.find(node => node.attrs?.environmentSource);
  const noendAlg = noendOuter.content.find(node => node.attrs?.algorithmicSource);
  const noendLines = noendAlg.attrs.algorithmicSource.lines;
  assert.equal(noendAlg.attrs.algorithmicSource.noend, true);
  assert.deepEqual(noendAlg.attrs.algorithmicSource.numbering,
    {raw: '2', token: '2', step: 2, display: true});
  assert.deepEqual(noendLines.filter(line => line.suppressed).map(line => line.kind),
    ['endwhile', 'endif', 'endprocedure']);
  assert.ok(noendLines.filter(line => line.suppressed).every(line => line.number === null));
  assert.deepEqual(noendLines.filter(line => line.number != null).map(line => line.number), [2, 4, 6, 8]);
  assert.deepEqual(noendLines.map(line => line.depth), [0, 1, 1, 2, 1, 1, 2, 1, 2, 1, 0]);
  assert.deepEqual(noendLines.map(line => line.kind), [
    'procedure', 'state', 'while', 'state', 'endwhile', 'if', 'state',
    'else', 'state', 'endif', 'endprocedure',
  ]);
  const noendNumbers = documentNumbers(noendDoc.doc);
  const noendLabels = new Map(noendNumbers.labels.map(label => [label.key, label]));
  assert.equal(noendLabels.get('alg:noend').number, '1');
  assert.equal(noendLabels.get('noend:state').number, '2');
  assert.equal(noendLabels.get('noend:wend').number, '4');
  assert.equal(serialize(noendAlg), noendAlg.attrs.algorithmicSource.source);
  assert.deepEqual(importOne(serialize(noendAlg), noendDoc.definitions), noendAlg);

  const numbering = (option, count = 4) => {
    const source = [`\\begin{algorithmic}${option == null ? '' : `[${option}]`}`, ...Array.from(
      {length: count}, (_, index) => `\\State s${index + 1}`), '\\end{algorithmic}'].join('\n');
    const node = importOne(source, p048);
    return node.attrs.algorithmicSource.lines.map(line => [line.lineNumber, line.number]);
  };
  assert.deepEqual(numbering(null), [[1, null], [2, null], [3, null], [4, null]]);
  assert.deepEqual(numbering('0'), [[1, null], [2, null], [3, null], [4, null]]);
  assert.deepEqual(numbering('1'), [[1, 1], [2, 2], [3, 3], [4, 4]]);
  assert.deepEqual(numbering('2'), [[1, null], [2, 2], [3, null], [4, 4]]);
  assert.deepEqual(numbering('3'), [[1, null], [2, null], [3, 3], [4, null]]);

  const forAll = importOne([
    '\\begin{algorithmic}[1]',
    '\\ForAll{$x \\in S$}',
    '\\State $y \\gets x$',
    '\\EndFor',
    '\\end{algorithmic}',
  ].join('\n'), p048);
  assert.deepEqual(forAll.attrs.algorithmicSource.lines.map(line => line.kind),
    ['forall', 'state', 'endfor']);
  assert.deepEqual(forAll.attrs.algorithmicSource.lines.map(line => line.depth), [0, 1, 0]);

  const blank = [
    '\\begin{algorithmic}[1]',
    '\\State one',
    '',
    '',
    '% source comment line',
    '\\State two',
    '   \\State three',
    '\\end{algorithmic}',
  ].join('\n');
  const blankNode = importOne(blank, p048);
  assert.deepEqual(blankNode.attrs.algorithmicSource.lines.map(line => line.number), [1, 2, 3]);
  assert.equal(serialize(blankNode), blank);
  assert.deepEqual(importOne(serialize(blankNode), p048), blankNode);

  const wrapped = [
    '\\begin{algorithmic}[1]',
    '\\State $x \\gets 1$\n   $y \\gets 2$',
    '\\While{$x < y$}',
    '\\State $x \\gets x + 1$',
    '\\EndWhile',
    '\\end{algorithmic}',
  ].join('\n');
  const wrappedNode = importOne(wrapped, p048);
  assert.equal(wrappedNode.attrs.algorithmicSource.lines.length, 4);
  assert.equal(wrappedNode.attrs.algorithmicSource.lines[0].kind, 'state');
  assert.equal(wrappedNode.attrs.algorithmicSource.lines[0].number, 1);
  assert.equal(wrappedNode.attrs.algorithmicSource.lines[3].kind, 'endwhile');
  assert.equal(serialize(wrappedNode), wrapped);
  const crlf = blank.replaceAll('\n', '\r\n');
  const crlfNode = importOne(crlf, p048);
  assert.deepEqual(crlfNode.attrs.algorithmicSource.lines.map(line => line.number), [1, 2, 3]);
  assert.equal(serialize(crlfNode), crlf);
  assert.deepEqual(importOne(serialize(crlfNode), p048), crlfNode);

  const refs = [
    '\\begin{algorithmic}[1]',
    '\\State one\\label{line:one}',
    '\\State two see \\ref{line:one}',
    '\\end{algorithmic}',
  ].join('\n');
  const refsNode = importOne(refs, p048);
  const refNode = inlineNodes(refsNode.content[1]).find(node => node.type === 'ref');
  assert.ok(refNode);
  assert.equal(refNode.attrs.key, 'line:one');
  assert.ok(inlineNodes(refsNode.content[0]).some(node => node.type === 'label' && node.attrs.key === 'line:one'));
  const refsDoc = {attrs: {layoutPreamble: ''}, content: [refsNode]};
  const refNumbers = documentNumbers(docFromNodes([refsNode], ''));
  assert.equal(refNumbers.labels.find(label => label.key === 'line:one').number, '1');
  assert.ok(refsDoc.content.length === 1);
});

test('algnewcommand subset proves safe inline and State line templates and keeps unsafe definitions Raw', () => {
  const preamble = '[UTF8,fontset=fandol,scheme=plain]{ctex}\n\\usepackage{amsmath,amssymb}\n' +
    '\\usepackage{algpseudocode}\n' +
    '\\algnewcommand\\True{\\textbf{true}\\space}\n' +
    '\\algnewcommand{\\LineComment}[1]{\\State \\(\\triangleright\\) #1}\n';
  const definitions = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage' + preamble);
  assert.equal(definitions.algorithmCommands.get('True').arity, '0');
  assert.equal(definitions.algorithmCommands.get('LineComment').arity, '1');

  const source = [
    '\\begin{algorithmic}[1]',
    '\\State $ok \\gets$ \\True',
    '\\LineComment{unit clause 中文 $u$}',
    '\\end{algorithmic}',
  ].join('\n');
  const node = importOne(source, definitions);
  assert.equal(node.type, 'blockquote');
  assert.deepEqual(node.attrs.algorithmicSource.lines.map(line => [line.kind, line.number, line.custom]),
    [['state', 1, false], ['state', 2, true]]);
  assert.ok(plainText(inlineNodes(node.content[0])).includes('true'));
  assert.ok(inlineNodes(node.content[0]).some(child => child.type === 'text' && child.text === 'true' &&
    child.marks?.some(mark => mark.type === 'bold')));
  assert.ok(plainText(inlineNodes(node.content[1])).includes('unit clause 中文'));
  assert.ok(inlineNodes(node.content[1]).some(child => child.type === 'math' &&
    child.attrs.latex.includes('\\triangleright')));
  assert.equal(serialize(node), source);
  assert.deepEqual(importOne(serialize(node), definitions), node);

  for (const local of [
    '\\algnewcommand\\Bad{\\input{evil}}\n',
    '\\algnewcommand\\Bad[2]{\\State #1 #3}\n',
    '\\algnewcommand\\Bad[1]{\\State \\unknown{#1}}\n',
    '\\algrenewcommand\\State{\\item}\n',
    '\\algnewcommand\\State{\\item}\n',
    '\\algnewcommand\\algorithmicwhile{while}\n',
    '\\algnewcommand\\Again{\\LineComment}\n\\algnewcommand\\Again{\\State x}\n',
  ]) {
    const defsLocal = loadEnvironmentDefinitions(
      '\\documentclass{article}\n\\usepackage{algpseudocode}\n' + local);
    const body = local.includes('Again')
      ? '\\begin{algorithmic}[1]\n\\Again\n\\end{algorithmic}'
      : local.includes('State{')
        ? '\\begin{algorithmic}[1]\n\\State $x$\n\\end{algorithmic}'
        : local.includes('algorithmicwhile')
          ? '\\begin{algorithmic}[1]\n\\While{$x$}\n\\State $x$\n\\EndWhile\n\\end{algorithmic}'
          : '\\begin{algorithmic}[1]\n\\State \\Bad{保留}\n\\end{algorithmic}';
    const fallback = importOne(body, defsLocal);
    assert.equal(fallback.type, 'raw', local);
    assert.equal(serialize(fallback), body, local);
  }
});

test('local algorithm-line text, math and comment edits patch minimal bytes and undo/redo restores the line tree', () => {
  const source = [
    '\\documentclass{article}',
    '\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}',
    '\\usepackage{amsmath,amssymb}',
    '\\usepackage{algorithm}',
    '\\usepackage{algpseudocode}',
    '\\begin{document}',
    'Before.',
    '',
    '\\begin{algorithm}[H]',
    '\\caption{Euclid 中文}\\label{alg:edit}',
    '\\label{alg:edit-before}',
    '\\begin{algorithmic}[1]',
    '\\Procedure{Euclid}{$a,b$}\\Comment{The g.c.d.}',
    '\\State $r \\gets a \\bmod b$\\label{line:r}\\Comment{中文 comment $c$}',
    '\\While{$r \\not= 0$}',
    '\\State 长语句 mixed English',
    '       continuation line 中文 $q$',
    '\\State $a \\gets b$',
    '\\EndWhile\\label{line:wend}',
    '\\State \\Return $b$ see \\ref{line:r}',
    '\\EndProcedure',
    '\\end{algorithmic}',
    '\\end{algorithm}',
    '',
    'After \\ref{line:r} and \\ref{line:wend}.',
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
  const clone = value => JSON.parse(JSON.stringify(value));
  const getAlg = document => document.content
    .find(node => node.type === 'blockquote' && node.attrs?.environmentSource)
    .content.find(node => node.type === 'blockquote' && node.attrs?.algorithmicSource);

  const verifyRoundtrip = (edit, expectedDraft, label) => {
    const changes = richSourceChanges(projection, edit);
    assert.ok(changes?.length, label);
    const draft = applyChanges(source, changes);
    assert.equal(draft, expectedDraft, label);
    const undoProjection = sourceProjection(draft, edit);
    const undo = richSourceChanges(undoProjection, doc);
    assert.ok(undo?.length, label + ' undo');
    assert.equal(applyChanges(draft, undo), source, label + ' undo bytes');
    const redo = richSourceChanges(sourceProjection(source, doc), edit);
    assert.ok(redo?.length, label + ' redo');
    assert.equal(applyChanges(source, redo), draft, label + ' redo bytes');
    return {changes, draft};
  };

  const commentEdit = clone(doc);
  const commentLine = getAlg(commentEdit).content[1];
  const commentText = commentLine.content.find(node => node.type === 'text' && node.text.includes('comment'));
  commentText.text = commentText.text.replace('comment', 'modified');
  const commentResult = verifyRoundtrip(commentEdit,
    source.replace('中文 comment $c$', '中文 modified $c$'), 'comment text');
  assert.equal(commentResult.changes.length, 1);
  assert.equal(commentResult.changes[0].from, source.indexOf('comment $c$'));
  assert.equal(commentResult.changes[0].to, source.indexOf('comment $c$') + 'comment'.length);
  assert.equal(commentResult.changes[0].insert, 'modified');
  assert.ok(commentResult.draft.includes('\\label{line:r}'));
  assert.ok(commentResult.draft.includes('\\Comment{中文 modified $c$}'));
  assert.ok(commentResult.draft.includes('\\EndProcedure'));

  const mathEdit = clone(doc);
  const mathLine = getAlg(mathEdit).content[1];
  const stateMath = mathLine.content.find(node => node.type === 'math');
  stateMath.attrs.latex = 'r \\gets a + b';
  const mathResult = verifyRoundtrip(mathEdit,
    source.replace('$r \\gets a \\bmod b$', '$r \\gets a + b$'), 'state math');
  assert.equal(mathResult.changes.length, 1);
  assert.equal(mathResult.changes[0].from, source.indexOf('\\bmod'));
  assert.equal(mathResult.changes[0].to, source.indexOf('\\bmod') + '\\bmod'.length);
  assert.equal(mathResult.changes[0].insert, '+');

  const conditionEdit = clone(doc);
  const whileLine = getAlg(conditionEdit).content[2];
  const conditionMath = whileLine.content.find(node => node.type === 'math');
  conditionMath.attrs.latex = 'r > 0';
  verifyRoundtrip(conditionEdit,
    source.replace('$r \\not= 0$', '$r > 0$'), 'condition math');

  const wrappedEdit = clone(doc);
  const wrappedLine = getAlg(wrappedEdit).content[3];
  const wrappedText = wrappedLine.content.find(node => node.type === 'text' && node.text.includes('English'));
  wrappedText.text = wrappedText.text.replace('English', 'Edited');
  const wrappedResult = verifyRoundtrip(wrappedEdit,
    source.replace('mixed English', 'mixed Edited'), 'wrapped text');
  assert.equal(wrappedResult.changes.length, 1);
  assert.ok(wrappedResult.draft.includes('\\State 长语句 mixed Edited\n       continuation line 中文 $q$'));
  assert.ok(wrappedResult.draft.includes('\\Comment{The g.c.d.}'));

  const longMathEdit = clone(doc);
  const wrappedMathLine = getAlg(longMathEdit).content[3];
  const wrappedMath = wrappedMathLine.content.find(node => node.type === 'math' && node.attrs.latex === 'q');
  wrappedMath.attrs.latex = 'q + 1';
  const longMathResult = verifyRoundtrip(longMathEdit,
    source.replace('continuation line 中文 $q$', 'continuation line 中文 $q + 1$'), 'wrapped math');
  assert.equal(longMathResult.changes.length, 1);
  assert.ok(longMathResult.draft.includes('\n       continuation line 中文 $q + 1$'));

  const serializeEdit = clone(doc);
  const serializeMath = getAlg(serializeEdit).content[1].content.find(node => node.type === 'math');
  serializeMath.attrs.latex = 'r \\gets a + b';
  const editedOuter = serializeEdit.content.find(node => node.type === 'blockquote' && node.attrs?.environmentSource);
  const serialized = serialize(editedOuter);
  assert.ok(serialized.includes('\\State $r \\gets a + b$\\label{line:r}\\Comment{中文 comment $c$}'));
  assert.ok(serialized.includes('\\Procedure{Euclid}{$a,b$}\\Comment{The g.c.d.}'));
  assert.ok(serialized.includes('\\EndProcedure'));

  const noendSource = loadFixture('algorithmic-p120-noend.tex');
  const noendParsed = parseDocument(noendSource);
  const noendDefs = loadEnvironmentDefinitions(noendParsed.start);
  const noendNodes = noendParsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: noendDefs}));
  const noendDoc = {type: 'doc', content: noendNodes};
  const noendProjection = sourceProjection(noendSource, noendDoc);
  const noendEdit = clone(noendDoc);
  const noendAlg = getAlg(noendEdit);
  const stateLine = noendAlg.content.find(paragraph => paragraph.attrs?.algorithmLine?.kind === 'state');
  const stateLineMath = stateLine.content.find(node => node.type === 'math');
  stateLineMath.attrs.latex = 'i \\gets 2';
  const noendChanges = richSourceChanges(noendProjection, noendEdit);
  assert.ok(noendChanges?.length === 1);
  const noendDraft = applyChanges(noendSource, noendChanges);
  assert.equal(noendDraft, noendSource.replace('$i \\gets 1$', '$i \\gets 2$'));
  assert.ok(noendDraft.includes('\\EndWhile\\label{noend:wend}'));
  assert.ok(noendDraft.includes('\\EndProcedure'));
  const reimportedNodes = parseDocument(noendDraft).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: noendDefs}));
  const reimportedOuter = reimportedNodes.find(node => node.attrs?.environmentSource);
  const reimportedAlg = reimportedOuter.content.find(node => node.attrs?.algorithmicSource);
  assert.equal(reimportedAlg.attrs.algorithmicSource.noend, true);
  assert.deepEqual(reimportedAlg.attrs.algorithmicSource.lines
    .filter(line => line.suppressed).map(line => line.kind), ['endwhile', 'endif', 'endprocedure']);
  const noendUndo = richSourceChanges(sourceProjection(noendDraft, noendEdit), noendDoc);
  assert.equal(applyChanges(noendDraft, noendUndo), noendSource);
  const noendRedo = richSourceChanges(sourceProjection(noendSource, noendDoc), noendEdit);
  assert.equal(applyChanges(noendSource, noendRedo), noendDraft);

  const standalone = [
    '\\documentclass{article}',
    '\\usepackage{algpseudocode}',
    '\\begin{document}',
    '\\begin{algorithmic}[1]',
    '\\State $x \\gets 1$\\label{line:x}\\Comment{standalone 中文}',
    '\\end{algorithmic}',
    '\\end{document}',
    '',
  ].join('\n');
  const standaloneParsed = parseDocument(standalone);
  const standaloneDefs = loadEnvironmentDefinitions(standaloneParsed.start);
  const standaloneNodes = standaloneParsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: standaloneDefs}));
  const standaloneDoc = {type: 'doc', content: standaloneNodes};
  const standaloneProjection = sourceProjection(standalone, standaloneDoc);
  const standaloneEdit = clone(standaloneDoc);
  const standaloneAlg = standaloneEdit.content
    .find(node => node.type === 'blockquote' && node.attrs?.algorithmicSource);
  standaloneAlg.content[0].content.find(node => node.type === 'math').attrs.latex = 'x \\gets 2';
  const standaloneChanges = richSourceChanges(standaloneProjection, standaloneEdit);
  assert.ok(standaloneChanges?.length === 1);
  const standaloneDraft = applyChanges(standalone, standaloneChanges);
  assert.equal(standaloneDraft, standalone.replace('$x \\gets 1$', '$x \\gets 2$'));
  assert.equal(applyChanges(standaloneDraft,
    richSourceChanges(sourceProjection(standaloneDraft, standaloneEdit), standaloneDoc)), standalone);
  assert.equal(applyChanges(standalone,
    richSourceChanges(sourceProjection(standalone, standaloneDoc), standaloneEdit)), standaloneDraft);
});

test('algorithm outer keeps caption/LOA/pagination containers while reusing inline math and references for the line tree', () => {
  const fixture = loadFixture('algorithmic-p048.tex');
  const imported = importDocument(fixture);
  const outer = imported.nodes.find(node => node.attrs?.environmentSource);
  assert.equal(outer.type, 'blockquote');
  assert.equal(outer.attrs.latexEnvironment, 'algorithm');
  const algorithmic = outer.content.find(node => node.attrs?.algorithmicSource);
  assert.equal(algorithmic.type, 'blockquote');
  assert.equal(algorithmic.attrs.latexEnvironment, 'algorithmic');
  assert.ok(algorithmic.content.every(paragraph => paragraph.type === 'paragraph' &&
    paragraph.attrs?.algorithmLine));
  const inlineTypes = new Set(algorithmic.content.flatMap(paragraph =>
    inlineNodes(paragraph).map(node => node.type)));
  assert.ok(inlineTypes.has('math'));
  assert.ok(inlineTypes.has('text'));
  assert.ok(!algorithmic.content.some(paragraph =>
    inlineNodes(paragraph).some(node => node.type === 'raw')));
  const numbers = documentNumbers(imported.doc);
  const labels = new Map(numbers.labels.map(label => [label.key, label]));
  assert.equal(labels.get('alg:p048').number, '1');
  assert.equal(labels.get('p048:while').number, '3');
  assert.equal(labels.get('p048:wend').number, '8');
  assert.equal(numbers.objects.size >= 1, true);
  const loa = buildLoaModel(imported.doc);
  assert.equal(loa.kind, 'loa');
  assert.equal(loa.entries.length, 1);
  assert.equal(loa.entries[0].number, '1');
  assert.equal(outer.attrs.caption, 'Pseudocode 中文 mixed Latin $f(x)$');
  const projection = sourceProjection(fixture, {type: 'doc', content: imported.nodes});
  assert.ok(projection);
  assert.deepEqual(richSourceChanges(projection, {type: 'doc', content: imported.nodes}), []);
});

test('algorithmic fixtures serialize and reimport without source drift', () => {
  for (const file of [
    'algorithmic-p633.tex', 'algorithmic-p048.tex', 'algorithmic-p120-noend.tex',
    'algorithmic-e177-algorithmic.tex', 'algorithmic-corpus-texse-29429.tex',
  ]) {
    const source = loadFixture(file);
    const parsed = parseDocument(source);
    const definitions = loadEnvironmentDefinitions(parsed.start);
    const nodes = parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
    const exported = serialize({type: 'doc', content: nodes});
    assert.equal(exported.trimEnd(), parsed.blocks.join('').trimEnd(),
      file + ' fixture export');
    const reparsed = parseDocument(parsed.start + exported + parsed.end);
    assert.ok(reparsed, file + ' reparses');
    const reexported = serialize({type: 'doc', content: reparsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}))});
    assert.equal(reexported, exported, file + ' fixpoint');
    if (file === 'algorithmic-e177-algorithmic.tex') {
      const outer = nodes.find(node => node.attrs?.environmentSource);
      assert.ok(outer.content.some(node => node.type === 'raw' && node.attrs.source.includes('\\STATE')));
    } else {
      const outer = nodes.find(node => node.attrs?.environmentSource);
      assert.ok(outer.content.some(node => node.type === 'blockquote' && node.attrs?.algorithmicSource));
    }
  }
});
