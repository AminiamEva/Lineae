import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions, literalEnvironmentSafety,
  algorithmEnvironmentDescriptor, literalEnvironmentRecord,
} from '../apps/web/latex/environment-definitions.mjs';
import {literalPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {algorithm2eOptionProfile} from '../apps/web/latex/algorithm2e-profile.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLoaModel} from '../apps/web/latex/toc-model.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const defs = (packages, local = '') => loadEnvironmentDefinitions(
  '\\documentclass{article}\n' + packages + '\n' + local);
const importOne = (source, definitions, options = {}) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions, ...options});
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};
const applyChanges = (text, changes) => [...changes].sort((a, b) => b.from - a.from)
  .reduce((value, change) => value.slice(0, change.from) + change.insert + value.slice(change.to), text);
const clone = value => JSON.parse(JSON.stringify(value));
const fixture = id => readFileSync(
  new URL(`./fixtures/xelatex-3e/algorithm2e-${id}.tex`, import.meta.url), 'utf8');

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
function imported(id) {
  const source = fixture(id);
  const parsed = parseDocument(source);
  assert.ok(parsed, id + ' parses');
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const doc = docFromNodes(nodes, parsed.start);
  return {source, parsed, definitions, nodes, doc};
}
function algorithmParts(nodes) {
  const outer = nodes.find(node => node.attrs?.environmentSource);
  assert.ok(outer, 'algorithm outer');
  const child = outer.content.find(node => node.attrs?.algorithm2eSource);
  assert.ok(child, 'algorithm2e line tree');
  return {outer, child, source: child.attrs.algorithm2eSource};
}

test('P349-P353 preserve exact algorithm2e options and provider profiles', () => {
  const expected = {
    P349: ['linesnumbered,ruled', 'lined', 'shortend', true, null],
    P350: ['ruled,lined,linesnumbered', 'lined', 'shortend', true, null],
    P351: ['ruled,linesnumbered', 'lined', 'shortend', true, null],
    P352: ['ruled,noend,linesnumbered,algosection', 'lined', 'noend', true, 'section'],
    P353: ['ruled,vlined', 'vlined', 'shortend', false, null],
  };
  const acceptance = JSON.parse(readFileSync(
    new URL('./fixtures/xelatex-3e/acceptance.json', import.meta.url), 'utf8'));
  for (const [id, [optionsRaw, blockStyle, endStyle, linesnumbered, within]] of Object.entries(expected)) {
    const row = acceptance.packages.find(entry => entry.id === id);
    assert.equal(row.options, optionsRaw);
    assert.equal(row.support, 'safe-subset');
    assert.equal(row.path, 'package -> algorithm2e line/block tree (safe subset) or Raw');
    const definitions = defs(`\\usepackage[${optionsRaw}]{algorithm2e}`);
    const descriptor = algorithmEnvironmentDescriptor('algorithm', definitions);
    assert.equal(descriptor.structured, true, id);
    assert.equal(descriptor.provider.package, 'algorithm2e', id);
    assert.deepEqual(descriptor.options, optionsRaw.split(','), id + ' option order/case');
    assert.equal(descriptor.style, 'ruled', id);
    assert.equal(descriptor.counter, 'algocf', id);
    assert.equal(descriptor.extension, 'loa', id);
    assert.equal(descriptor.captionPosition, 'above', id);
    assert.equal(descriptor.within, within, id);
    assert.equal(descriptor.algorithm2e.blockStyle, blockStyle, id);
    assert.equal(descriptor.algorithm2e.endStyle, endStyle, id);
    assert.equal(descriptor.algorithm2e.linesnumbered, linesnumbered, id);
    assert.equal(literalEnvironmentSafety('algorithm', definitions), 'safe-subset', id);

    const view = literalPackageConfiguration(
      '\\documentclass{article}\n\\usepackage[' + optionsRaw + ']{algorithm2e}\n');
    const provider = view.byName.algorithm2e;
    assert.equal(provider.support, 'safe-subset', id);
    assert.equal(provider.path, row.path, id);
    assert.equal(provider.optionsRaw, optionsRaw, id);
    assert.deepEqual(provider.semanticOptions, optionsRaw.split(','), id);

    const record = literalEnvironmentRecord(
      '\\begin{algorithm}\n\\KwIn{x}\n\\end{algorithm}', {environmentDefinitions: definitions});
    assert.equal(record.provider.package, 'algorithm2e', id);
    assert.equal(record.safety, 'safe-subset', id);
    assert.equal(record.algorithm2e.options.join(','), optionsRaw, id);
    assert.equal(record.algorithm2e.blockStyle, blockStyle, id);
    assert.equal(record.algorithm2e.endStyle, endStyle, id);
    assert.equal(record.algorithm2e.linesnumbered, linesnumbered, id);
    assert.equal(record.algorithm2e.within, within, id);
  }

  const ordered = algorithm2eOptionProfile(['ruled', 'vlined', 'ruled', 'linesnumbered']);
  assert.deepEqual(ordered.options, ['ruled', 'vlined', 'ruled', 'linesnumbered']);
  assert.equal(ordered.blockStyle, 'vlined');
  assert.equal(ordered.linesnumbered, true);

  const upper = defs('\\usepackage[Ruled,linesnumbered]{algorithm2e}');
  const upperDescriptor = algorithmEnvironmentDescriptor('algorithm', upper);
  assert.equal(upperDescriptor.structured, false);
  assert.equal(upperDescriptor.safety, 'raw');
  const rawSource = '\\begin{algorithm}\n\\KwIn{x}\n\\end{algorithm}';
  assert.deepEqual(importOne(rawSource, upper), {type: 'raw', attrs: {source: rawSource}});

  const unsupported = defs('\\usepackage[commentsnumbered,ruled]{algorithm2e}');
  assert.equal(algorithmEnvironmentDescriptor('algorithm', unsupported).structured, false);
  assert.deepEqual(importOne(rawSource, unsupported), {type: 'raw', attrs: {source: rawSource}});
});

test('algorithm and algorithm2e conflicts follow load ownership while algorithmicx stays independent', () => {
  for (const order of [
    '\\usepackage{algorithm}\n\\usepackage[ruled,linesnumbered]{algorithm2e}',
    '\\usepackage[ruled,linesnumbered]{algorithm2e}\n\\usepackage{algorithm}',
  ]) {
    const definitions = defs(order);
    const owner = environmentOwner('algorithm', definitions);
    assert.equal(owner.owner, 'unresolved', order);
    assert.deepEqual(owner.conflict, ['algorithm', 'algorithm2e']);
    assert.equal(algorithmEnvironmentDescriptor('algorithm', definitions).structured, false);
    const source = '\\begin{algorithm}\n\\KwIn{x}\n\\end{algorithm}';
    assert.deepEqual(importOne(source, definitions), {type: 'raw', attrs: {source}});
  }
  for (const order of [
    '\\usepackage[ruled,linesnumbered]{algorithm2e}\n\\usepackage{algorithmicx}',
    '\\usepackage{algpseudocode}\n\\usepackage[linesnumbered,ruled]{algorithm2e}',
  ]) {
    const definitions = defs(order);
    assert.equal(environmentOwner('algorithm', definitions).package, 'algorithm2e');
    assert.equal(environmentOwner('algorithmic', definitions).owner, 'package');
    assert.equal(algorithmEnvironmentDescriptor('algorithm', definitions).structured, true);
    assert.equal(literalEnvironmentSafety('algorithmic', definitions), 'safe-subset');
    const source = '\\begin{algorithm}[H]\n\\KwIn{x}\n\\If{x}{\n$y \\gets 1$\\;\n}\n\\end{algorithm}';
    const node = importOne(source, definitions);
    assert.equal(node.type, 'blockquote');
    assert.ok(node.content.some(child => child.attrs?.algorithm2eSource));
    assert.equal(serialize(node), source);
  }
  const local = defs('\\usepackage[linesnumbered,ruled]{algorithm2e}',
    '\\newenvironment{algorithm}{A}{B}\n');
  assert.equal(environmentOwner('algorithm', local).owner, 'document');
  assert.equal(algorithmEnvironmentDescriptor('algorithm', local).structured, false);
  const localSource = '\\begin{algorithm}\n\\KwIn{x}\n\\end{algorithm}';
  assert.deepEqual(importOne(localSource, local), {type: 'raw', attrs: {source: localSource}});
  const star = defs('\\usepackage[linesnumbered,ruled]{algorithm2e}');
  assert.equal(environmentOwner('algorithm*', star).package, 'algorithm2e');
});

test('unknown \\SetKw definitions and custom macros keep the whole algorithm Raw', () => {
  const raw = '\\begin{algorithm}[H]\n\\KwIn{x}\n\\If{x}{\n$y \\gets 1$\\;\n}\n\\end{algorithm}';
  const preambleFor = local => defs('\\usepackage[linesnumbered,ruled]{algorithm2e}', local);
  for (const local of [
    '\\SetKwFor{MyFor}{myfor}{do}{endmyfor}\n',
    '\\SetKwData{MyData}{data}\n',
    '\\renewcommand{\\KwIn}[1]{X#1}\n',
  ]) {
    const definitions = preambleFor(local);
    assert.deepEqual(importOne(raw, definitions), {type: 'raw', attrs: {source: raw}}, local);
  }
  for (const body of [
    '\\SetKwFor{MyFor}{myfor}{do}{endmyfor}\n\\KwIn{x}',
    '\\KwIn{x}\n\\MyCustom{保留}',
  ]) {
    const source = '\\begin{algorithm}[H]\n' + body + '\n\\end{algorithm}';
    const definitions = defs('\\usepackage[linesnumbered,ruled]{algorithm2e}');
    assert.deepEqual(importOne(source, definitions), {type: 'raw', attrs: {source}}, body);
  }
  const local = preambleFor(
    '\\SetKwInput{KwInput}{输入}\n\\SetKwComment{MyC}{// }{}\n\\SetKwFunction{Call}{Call}\n' +
    '\\SetKwProg{Fn}{Function}{ is}{end}\n');
  const source = '\\begin{algorithm}[H]\n\\KwInput{输入 $x$}\n\\tcc{comment}\n' +
    '\\Fn{Calc($x$)}{$y \\gets \\Call{foo}$\\;}\n\\end{algorithm}';
  const node = importOne(source, local);
  assert.equal(node.type, 'blockquote');
  assert.ok(node.content.some(child => child.attrs?.algorithm2eSource));
  assert.equal(serialize(node), source);
});

test('P349-P353 fixtures expose line, block, vline, hook and caption objects with exact numbering', () => {
  const expectations = {
    p349: {
      printed: Array.from({length: 15}, (_, index) => index + 1),
      kinds: ['io', 'io', 'statement', 'comment', 'if', 'statement', 'for', 'while',
        'function', 'statement', 'end', 'end', 'if', 'end', 'end', 'end', 'if', 'statement', 'io'],
      vlines: 5, hooks: 1,
      overrides: ['\\DontPrintSemicolon', '\\SetAlgoVlined'],
      blockStyles: ['lined', 'lined', 'lined', 'lined', 'lined', 'vlined'],
      endPrefixes: {10: 'end', 11: 'end', 13: 'end', 14: 'end', 15: 'end'},
      lobe: ['1'],
    },
    p350: {
      printed: Array.from({length: 19}, (_, index) => index + 1),
      kinds: ['io', 'io', 'statement', 'comment', 'if', 'statement', 'else', 'statement', 'end',
        'while', 'for', 'function', 'statement', 'end', 'end', 'if', 'end', 'end', 'if',
        'statement', 'end', 'statement'],
      vlines: 5, hooks: 0,
      overrides: ['\\DontPrintSemicolon', '\\SetAlgoNoLine', '\\PrintSemicolon'],
      blockStyles: ['lined', 'lined', 'lined', 'lined', 'lined', 'noline'],
      endPrefixes: {8: 'end', 13: 'end', 14: 'end', 16: 'end', 17: 'end', 20: 'end'},
      lobe: ['1'],
    },
    p351: {
      printed: Array.from({length: 17}, (_, index) => index + 1),
      kinds: ['io', 'io', 'statement', 'comment', 'if', 'statement', 'while', 'for',
        'function', 'statement', 'end', 'end', 'if', 'end', 'end', 'end', 'if', 'statement',
        'end', 'return'],
      vlines: 5, hooks: 0,
      overrides: ['\\SetAlgoLongEnd'],
      blockStyles: ['lined', 'lined', 'lined', 'lined', 'lined', 'lined'],
      endPrefixes: {10: 'end', 11: 'end', 13: 'end', 14: 'end', 15: 'end', 18: 'end if'},
      lobe: ['1'],
    },
    p352: {
      printed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], secondPrinted: [1, 2, 3],
      kinds: ['io', 'io', 'statement', 'comment', 'if', 'statement', 'for', 'while',
        'function', 'statement', 'if', 'if', 'statement', 'end'],
      vlines: 5, secondVlines: 1, hooks: 0,
      overrides: ['\\DontPrintSemicolon', '\\SetAlgoShortEnd'],
      blockStyles: ['lined', 'lined', 'lined', 'lined', 'lined', 'lined'],
      endPrefixes: {13: 'end'},
      lobe: ['1.1', '2.1'],
      labels: {
        'alg:p352a': '1.1', 'p352a:in': '1.1', 'p352a:init': '1', 'p352a:while': '7',
        'alg:p352b': '2.1', 'p352b:in': '2.1', 'p352b:step': '1',
      },
    },
    p353: {
      printed: [],
      kinds: ['io', 'io', 'statement', 'comment', 'if', 'statement', 'for', 'while',
        'function', 'statement', 'if', 'statement', 'if', 'statement', 'end', 'statement'],
      vlines: 6, hooks: 5,
      overrides: ['\\SetAlgoLined', '\\DontPrintSemicolon'],
      blockStyles: ['vlined', 'vlined', 'vlined', 'vlined', 'vlined', 'lined'],
      endPrefixes: {14: 'end'},
      lobe: ['1'],
      labels: {'alg:p353': '1', 'p353:in': '1', 'p353:loop': '1'},
    },
  };
  for (const [id, expected] of Object.entries(expectations)) {
    const importedResult = imported(id);
    const {source: parsedSource, nodes, doc} = importedResult;
    const outers = nodes.filter(node => node.attrs?.environmentSource);
    assert.equal(outers.length, id === 'p352' ? 2 : 1, id);
    const algorithms = outers.map(outer => {
      const {child, source} = algorithmParts([outer]);
      return {outer, child, source};
    });
    const first = algorithms[0];
    const lines = first.source.lines;
    assert.deepEqual(lines.map(line => line.kind), expected.kinds, id + ' line kinds');
    assert.deepEqual(lines.filter(line => line.showNumber).map(line => line.number),
      expected.printed, id + ' printed line numbers');
    assert.equal(first.source.vlines.length, expected.vlines, id + ' vlines');
    assert.equal(first.source.hooks.length, expected.hooks, id + ' hooks');
    assert.deepEqual(first.source.localOverrides.map(entry => entry.command),
      expected.overrides, id + ' local overrides');
    assert.deepEqual(first.source.blocks.map(block => block.style), expected.blockStyles,
      id + ' block styles captured at block start');
    for (const [index, prefix] of Object.entries(expected.endPrefixes)) {
      assert.equal(lines[Number(index)].rendered.prefix, prefix,
        `${id} end prefix line ${index}`);
    }
    const caption = first.source.caption;
    assert.equal(caption.position, 'above', id);
    assert.equal(caption.topRule, true, id);
    assert.equal(caption.captionRule, true, id);
    assert.equal(caption.bottomRule, true, id);
    assert.deepEqual(caption.rules.map(rule => rule.kind),
      ['top', 'caption-separator', 'bottom'], id);
    assert.equal(first.outer.attrs.algorithmStyle, 'ruled', id);
    assert.equal(first.outer.attrs.captionPosition, 'above', id);
    assert.equal(first.outer.attrs.floatProvider, 'algorithm2e', id);
    assert.equal(first.outer.attrs.counter, 'algocf', id);
    assert.deepEqual(first.source.profile.options, expected.options ??
      scenarios.get(id), id + ' option order');
    assert.equal(first.source.lines.length, first.child.content.length, id);
    first.child.content.forEach((paragraph, index) => {
      assert.equal(paragraph.type, 'paragraph', id);
      assert.equal(paragraph.attrs.algorithmLine.kind, lines[index].kind, id);
    });
    const comment = lines.find(line => line.kind === 'comment');
    assert.ok(comment, id + ' comment');
    assert.equal(comment.number, null, id + ' comment unnumbered');
    assert.equal(comment.rendered.prefix, '/* ', id);
    assert.equal(comment.rendered.suffix, ' */', id);
    const io = lines.find(line => line.kind === 'io');
    assert.ok(io, id + ' io');
    assert.equal(io.number, null, id + ' io unnumbered');
    assert.match(io.rendered.prefix, /^(Input|Output|Data|Result): $/, id);
    const semicolonLine = lines.find(line => line.semicolon?.source === '\\;');
    assert.ok(semicolonLine, id + ' semicolon line');
    const lastSemicolon = [...lines].reverse().find(line => line.semicolon);
    assert.equal(lastSemicolon.semicolon.printed, ['p350', 'p351'].includes(id),
      id + ' local semicolon override');
    const numbers = documentNumbers(doc);
    const labels = new Map(numbers.labels.map(label => [label.key, label]));
    if (expected.labels) {
      for (const [key, value] of Object.entries(expected.labels)) {
        assert.equal(labels.get(key)?.number, value, `${id} label ${key}`);
      }
    } else if (id === 'p349') {
      assert.equal(labels.get('alg:p349').number, '1');
      assert.equal(labels.get('p349:in').number, '1');
      assert.equal(labels.get('p349:init').number, '1');
      assert.equal(labels.get('p349:while').number, '7');
    } else if (id === 'p350') {
      assert.equal(labels.get('p350:data').number, '1');
      assert.equal(labels.get('p350:start').number, '1');
      assert.equal(labels.get('p350:while').number, '10');
    } else if (id === 'p351') {
      assert.equal(labels.get('p351:in').number, '1');
      assert.equal(labels.get('p351:init').number, '1');
      assert.equal(labels.get('p351:while').number, '7');
    }
    assert.deepEqual(buildLoaModel(doc).entries.map(entry => entry.number),
      expected.lobe, id + ' LOA numbers');
    if (id === 'p352') {
      const second = algorithms[1];
      assert.equal(second.outer.attrs.algorithm2e.within, 'section');
      assert.deepEqual(second.source.lines.filter(line => line.showNumber).map(line => line.number),
        expected.secondPrinted);
      assert.equal(second.source.vlines.length, expected.secondVlines);
      assert.equal(second.source.localOverrides.length, 0);
      assert.equal(second.source.blocks.every(block => block.endStyle === 'noend'), true);
      const secondComment = second.source.lines.find(line => line.kind === 'comment');
      assert.equal(secondComment, undefined);
    }
    assert.equal(serialize({type: 'doc', content: nodes}), parsedSource.slice(
      importedResult.parsed.start.length,
      parsedSource.length - importedResult.parsed.end.length), id + ' no-op source');
    const exported = serialize({type: 'doc', content: nodes});
    const reparsed = parseDocument(importedResult.parsed.start + exported + importedResult.parsed.end);
    assert.ok(reparsed, id + ' reparses');
    const reexported = serialize({type: 'doc', content: reparsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: importedResult.definitions}))});
    assert.equal(reexported, exported, id + ' fixpoint');
  }
});

const scenarios = new Map([
  ['p349', ['linesnumbered', 'ruled']],
  ['p350', ['ruled', 'lined', 'linesnumbered']],
  ['p351', ['ruled', 'linesnumbered']],
  ['p352', ['ruled', 'noend', 'linesnumbered', 'algosection']],
  ['p353', ['ruled', 'vlined']],
]);

test('local SetAlgo and DontPrintSemicolon overrides scope over subsequent blocks', () => {
  const definitions = defs('\\usepackage[linesnumbered,ruled]{algorithm2e}');
  const source = [
    '\\begin{algorithm}[H]',
    '\\caption{Overrides}\\label{alg:overrides}',
    '\\KwIn{x}',
    '$a \\gets 0$\\;',
    '\\SetAlgoNoEnd',
    '\\If{$a$}{$b \\gets 1$\\;}',
    '\\SetAlgoLongEnd',
    '\\If{$b$}{$c \\gets 2$\\;}',
    '\\DontPrintSemicolon',
    '\\LinesNotNumbered',
    '$d \\gets 3$\\;',
    '\\PrintSemicolon',
    '\\LinesNumbered',
    '\\SetAlgoNoLine',
    '$e \\gets 4$\\;',
    '\\end{algorithm}',
  ].join('\n');
  const node = importOne(source, definitions);
  assert.equal(node.type, 'blockquote');
  assert.equal(serialize(node), source);
  const child = node.content.find(entry => entry.attrs?.algorithm2eSource);
  const lines = child.attrs.algorithm2eSource.lines;
  assert.deepEqual(lines.map(line => line.kind),
    ['io', 'statement', 'if', 'statement', 'if', 'statement', 'end',
      'statement', 'statement']);
  assert.deepEqual(lines.filter(line => line.showNumber).map(line => line.number),
    [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(lines[2].rendered.prefix, 'if ');
  assert.equal(lines[4].rendered.prefix, 'if ');
  assert.equal(lines[6].rendered.prefix, 'end if');
  const dLine = lines.find(line => line.parts.some(part => part.raw.includes('$d \\gets 3$')));
  assert.equal(dLine.number, null);
  assert.equal(dLine.semicolon.printed, false);
  const eLine = lines.find(line => line.parts.some(part => part.raw.includes('$e \\gets 4$')));
  assert.equal(eLine.number, 7);
  assert.equal(eLine.semicolon.printed, true);
  const blocks = child.attrs.algorithm2eSource.blocks;
  assert.deepEqual(blocks.map(block => block.style), ['lined', 'lined']);
  assert.deepEqual(blocks.map(block => block.endStyle), ['noend', 'longend']);
});

test('each P349-P353 fixture supports minimal text/math edits, reimport and undo/redo', () => {
  for (const id of ['p349', 'p350', 'p351', 'p352', 'p353']) {
    const importedResult = imported(id);
    const {source, parsed, definitions, nodes} = importedResult;
    const doc = {attrs: {layoutPreamble: parsed.start}, content: nodes};
    const projection = sourceProjection(source, doc);
    assert.ok(projection, id + ' projection');
    assert.deepEqual(richSourceChanges(projection, doc), [], id + ' no-op edit');

    const clamp = (text, change) => text.slice(change.from, change.to);
    const optionLine = source.split('\n').find(line => line.includes('\\usepackage[') &&
      line.includes(']{algorithm2e}'));
    const captionLine = source.split('\n').find(line => line.includes('\\caption{'));

    const mathEdit = clone(doc);
    const firstOuter = mathEdit.content.find(node => node.attrs?.environmentSource);
    const firstChild = firstOuter.content.find(node => node.attrs?.algorithm2eSource);
    const statement = firstChild.content.find(paragraph =>
      paragraph.attrs?.algorithmLine?.kind === 'statement' &&
      paragraph.content?.some(node => node.type === 'math'));
    assert.ok(statement, id + ' statement math');
    statement.content.find(node => node.type === 'math').attrs.latex = 'q \\gets 9';
    const mathChanges = richSourceChanges(projection, mathEdit);
    assert.equal(mathChanges.length, 1, id + ' math edit single range');
    assert.equal(mathChanges[0].from > source.indexOf('\\begin{algorithm}'), true, id);
    assert.equal(mathChanges[0].to < source.lastIndexOf('\\end{algorithm}'), true, id);
    const mathDraft = applyChanges(source, mathChanges);
    assert.ok(mathDraft.includes('$q \\gets 9$'), id + ' math draft');
    assert.ok(mathDraft.includes(optionLine), id + ' option bytes preserved');
    assert.ok(mathDraft.includes(captionLine), id + ' caption bytes preserved');
    for (const label of source.matchAll(/\\nllabel\{([^}]+)\}/g))
      assert.ok(mathDraft.includes('\\nllabel{' + label[1] + '}'), id + ' nllabel ' + label[1]);
    assert.ok(!clamp(source, mathChanges[0]).includes('\\usepackage'), id);
    const mathUndo = applyChanges(mathDraft,
      richSourceChanges(sourceProjection(mathDraft, mathEdit), doc));
    assert.equal(mathUndo, source, id + ' math undo');
    const mathRedo = applyChanges(source,
      richSourceChanges(projection, mathEdit));
    assert.equal(mathRedo, mathDraft, id + ' math redo');
    const mathReparsed = parseDocument(mathDraft);
    const mathDefs = loadEnvironmentDefinitions(mathReparsed.start);
    const mathNodes = mathReparsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: mathDefs}));
    const mathAlgorithm = algorithmParts(mathNodes);
    assert.equal(mathAlgorithm.source.profile.options.join(','), scenarios.get(id).join(','), id);
    assert.equal(mathAlgorithm.source.lines.length,
      firstChild.attrs.algorithm2eSource.lines.length, id + ' reimport lines');
    const mathParagraph = mathAlgorithm.child.content.find(paragraph =>
      paragraph.attrs?.algorithmLine?.kind === 'statement' &&
      paragraph.content?.some(node => node.type === 'math' && node.attrs.latex === 'q \\gets 9'));
    assert.ok(mathParagraph, id + ' reimport math edit');

    const commentEdit = clone(doc);
    const commentOuter = commentEdit.content.find(node => node.attrs?.environmentSource);
    const commentChild = commentOuter.content.find(node => node.attrs?.algorithm2eSource);
    const commentParagraph = commentChild.content.find(paragraph =>
      paragraph.attrs?.algorithmLine?.kind === 'comment');
    const textNode = commentParagraph.content?.find(node =>
      node.type === 'text' && node.text.includes('Long'));
    assert.ok(textNode, id + ' comment text');
    textNode.text = textNode.text.replace('Long', 'Edited');
    const textChanges = richSourceChanges(projection, commentEdit);
    assert.equal(textChanges.length, 1, id + ' comment edit single range');
    const textDraft = applyChanges(source, textChanges);
    assert.equal(textDraft, source.replace('Long', 'Edited'), id + ' comment draft');
    assert.ok(textDraft.includes(optionLine), id + ' comment option bytes');
    const textUndo = applyChanges(textDraft,
      richSourceChanges(sourceProjection(textDraft, commentEdit), doc));
    assert.equal(textUndo, source, id + ' comment undo');
    const textRedo = applyChanges(source, richSourceChanges(projection, commentEdit));
    assert.equal(textRedo, textDraft, id + ' comment redo');
    const commentReparsed = parseDocument(textDraft);
    const commentDefs = loadEnvironmentDefinitions(commentReparsed.start);
    const commentNodes = commentReparsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: commentDefs}));
    const commentAlgorithm = algorithmParts(commentNodes);
    const editedComment = commentAlgorithm.child.content.find(paragraph =>
      paragraph.attrs?.algorithmLine?.kind === 'comment');
    assert.ok(editedComment.content.some(node => node.type === 'text' &&
      node.text.includes('Edited')), id + ' reimport comment edit');
    assert.equal(editedComment.attrs.algorithmLine.number, null, id);
  }
});

test('P349 caption math edit patches only the caption while preserving algorithm2e option order and labels', () => {
  const importedResult = imported('p349');
  const {source, parsed, nodes} = importedResult;
  const doc = {attrs: {layoutPreamble: parsed.start}, content: nodes};
  const projection = sourceProjection(source, doc);
  const edited = clone(doc);
  const outer = edited.content.find(node => node.attrs?.environmentSource);
  const caption = outer.content.find(node => node.attrs?.algorithmCaption);
  const math = caption.content.find(node => node.type === 'math');
  assert.equal(math.attrs.latex, 'f(x)=x^2');
  math.attrs.latex = 'f(x)=x^3';
  const changes = richSourceChanges(projection, edited);
  assert.equal(changes.length, 1);
  const draft = applyChanges(source, changes);
  assert.equal(draft, source.replace('x^2', 'x^3'));
  assert.ok(draft.includes('\\usepackage[linesnumbered,ruled]{algorithm2e}'));
  assert.ok(draft.includes('\\label{alg:p349}'));
  assert.ok(draft.includes('\\nllabel{p349:while}'));
  const undo = applyChanges(draft, richSourceChanges(sourceProjection(draft, edited), doc));
  assert.equal(undo, source);
  const redo = applyChanges(source, richSourceChanges(projection, edited));
  assert.equal(redo, draft);
  const reparsed = parseDocument(draft);
  const defsAfter = loadEnvironmentDefinitions(reparsed.start);
  const nodesAfter = reparsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: defsAfter}));
  const loa = buildLoaModel(docFromNodes(nodesAfter, reparsed.start));
  assert.equal(loa.entries.length, 1);
  assert.equal(loa.entries[0].number, '1');
  assert.ok(loa.entries[0].tocText.includes('x^3'));
});
