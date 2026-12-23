import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  directWrapperEnvironmentDescriptor, environmentOwner, literalEnvironmentRecord,
  literalEnvironmentSafety, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {codeListing} from '../apps/web/latex/code-listing.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const fixture = name => readFileSync(
  new URL('./fixtures/xelatex-3e/step10/' + name, import.meta.url), 'utf8');
const files = {
  'memsty.sty': fixture('memsty.sty'),
  'bookjhconcrete.sty': fixture('bookjhconcrete.sty'),
  'scrguide.cls': fixture('scrguide.cls'),
};
const definitionsFor = (preamble, overrides = {}) => loadEnvironmentDefinitions(preamble, {
  readFile: name => Object.hasOwn(overrides, name) ? overrides[name] : (files[name] ?? null),
});
const lcodeDefs = (preamble = '\\documentclass{memoir}\n\\usepackage{memsty}\n', overrides) =>
  definitionsFor(preamble, overrides);
const computercodeDefs = (preamble = '\\documentclass{article}\n\\usepackage{bookjhconcrete}\n', overrides) =>
  definitionsFor(preamble, overrides);
const scrguideDefs = (preamble = '\\documentclass{scrguide}\n\\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}\n', overrides) =>
  definitionsFor(preamble, overrides);
const importOne = (source, definitions, options = {}) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions, ...options});
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};
const envSource = (begin, lines, eol = '\n') => begin + eol + lines.join(eol) + eol +
  '\\end{' + /^\\begin\{([^}]+)\}/.exec(begin)[1] + '}';
const rawOf = (source, definitions) => {
  const node = importOne(source, definitions);
  assert.equal(node.type, 'raw', source);
  assert.equal(node.attrs.source, source);
  assert.equal(serialize(node), source);
  return node;
};
const apply = (text, changes) => changes.reduceRight((value, change) =>
  value.slice(0, change.from) + change.insert + value.slice(change.to), text);

test('E036 lcode and E423 computercode resolve only from their exact owner definitions', () => {
  const lcode = lcodeDefs();
  assert.equal(environmentOwner('lcode', lcode).owner, 'document');
  assert.equal(literalEnvironmentSafety('lcode', lcode), 'safe-subset');
  const lcodeDescriptor = directWrapperEnvironmentDescriptor('lcode', lcode);
  assert.equal(lcodeDescriptor.kind, 'verbatim-wrapper');
  assert.equal(lcodeDescriptor.provider.kind, 'style');
  assert.equal(lcodeDescriptor.provider.name, 'memsty');
  assert.equal(lcodeDescriptor.provider.origin, 'memsty.sty');
  assert.equal(lcodeDescriptor.wrapper.fontSize, 'small');
  assert.equal(lcodeDescriptor.wrapper.baselineSkip, '\\onelineskip');
  assert.equal(lcodeDescriptor.wrapper.firstLineIndent, '\\gparindent');
  assert.equal(lcodeDescriptor.wrapper.compactSpacing, true);
  assert.equal(lcodeDescriptor.wrapper.noPageBreak, true);
  assert.deepEqual(lcodeDescriptor.wrapper.beforeSpacing, [{kind: 'vskip', raw: '0.4em plus 0.1em minus 0.2em'}]);
  assert.deepEqual(lcodeDescriptor.wrapper.afterSpacing,
    [{kind: 'vspace', raw: '-\\baselineskip'}, {kind: 'vskip', raw: '0.6em plus 0.1em minus 0.2em'}]);
  assert.equal(lcodeDescriptor.wrapper.baselineAdjust, '-\\baselineskip');
  assert.equal(lcodeDescriptor.wrapper.trailingNoindent, true);
  const lcodeRecord = literalEnvironmentRecord('\\begin{lcode}\n$x$\n\\end{lcode}', {environmentDefinitions: lcode});
  assert.equal(lcodeRecord.provider.kind, 'style');
  assert.equal(lcodeRecord.safety, 'safe-subset');

  const computer = computercodeDefs();
  assert.equal(literalEnvironmentSafety('computercode', computer), 'safe-subset');
  const computerDescriptor = directWrapperEnvironmentDescriptor('computercode', computer);
  assert.equal(computerDescriptor.kind, 'verbatim-wrapper');
  assert.equal(computerDescriptor.provider.kind, 'style');
  assert.equal(computerDescriptor.provider.name, 'bookjhconcrete');
  assert.equal(computerDescriptor.wrapper.fontSize, 'small');
  assert.equal(computerDescriptor.wrapper.pageBreakAfter, 2);
  assert.equal(computerDescriptor.wrapper.grouping, 'begingroup');
  assert.equal(computerDescriptor.wrapper.baselineSkip, null);
  assert.equal(computerDescriptor.wrapper.firstLineIndent, null);

  const lcodeNode = importOne('\\begin{lcode}\n$x$ % \\alpha\t中文 mixed English\n\\end{lcode}', lcode);
  assert.equal(lcodeNode.type, 'codeBlock');
  assert.equal(lcodeNode.attrs.listingProfile.kind, 'verbatim');
  assert.equal(lcodeNode.attrs.listingProfile.wrapper.kind, 'verbatim');
  assert.equal(lcodeNode.attrs.listingProfile.wrapper.environment, 'lcode');
  assert.equal(lcodeNode.attrs.listingProfile.wrapper.fontSize, 'small');
  assert.equal(lcodeNode.attrs.listingProfile.wrapper.firstLineIndent, '\\gparindent');
  assert.equal(lcodeNode.content[0].text, '$x$ % \\alpha\t中文 mixed English');
  assert.equal(serialize(lcodeNode).trimEnd(), '\\begin{lcode}\n$x$ % \\alpha\t中文 mixed English\n\\end{lcode}');

  const computerNode = importOne('\\begin{computercode}\n  q = 1-p; % literal $\n\\end{computercode}', computer);
  assert.equal(computerNode.type, 'codeBlock');
  assert.equal(computerNode.attrs.listingProfile.kind, 'verbatim');
  assert.equal(computerNode.attrs.listingProfile.wrapper.pageBreakAfter, 2);
  assert.equal(computerNode.content[0].text, '  q = 1-p; % literal $');
  assert.equal(serialize(computerNode).trimEnd(), '\\begin{computercode}\n  q = 1-p; % literal $\n\\end{computercode}');
});

test('E045 lstcode and E348 lstoutput derive styles, params and instances but never alias by name', () => {
  const definitions = scrguideDefs();
  assert.equal(literalEnvironmentSafety('lstcode', definitions), 'safe-subset');
  assert.equal(literalEnvironmentSafety('lstoutput', definitions), 'safe-subset');
  const codeDescriptor = directWrapperEnvironmentDescriptor('lstcode', definitions);
  assert.equal(codeDescriptor.kind, 'listings-wrapper');
  assert.equal(codeDescriptor.provider.kind, 'class');
  assert.equal(codeDescriptor.provider.name, 'scrguide');
  assert.equal(codeDescriptor.styleName, 'KOMA');
  assert.equal(codeDescriptor.basicStyleRaw, '\\ttfamily\\codesize');
  assert.equal(codeDescriptor.wrapper.codesize.replacement, '\\small');
  assert.deepEqual(codeDescriptor.parameters, {required: 0, optional: 1, arity: ['1', '']});
  const outputDescriptor = directWrapperEnvironmentDescriptor('lstoutput', definitions);
  assert.equal(outputDescriptor.styleName, 'output');

  const body = '$x$ % \\alpha\t中文 mixed English';
  const codeSource = envSource('\\begin{lstcode}', [body]);
  const codeNode = importOne(codeSource, definitions);
  assert.equal(codeNode.type, 'codeBlock');
  const codeProfile = codeNode.attrs.listingProfile;
  assert.equal(codeProfile.kind, 'lstlisting');
  assert.equal(codeProfile.structured, true);
  assert.equal(codeProfile.language, 'TeX');
  assert.equal(codeProfile.dialect, 'LaTeX');
  assert.equal(codeProfile.styles.basic.family, 'mono');
  assert.equal(codeProfile.styles.basic.sizePt, 10);
  assert.equal(codeProfile.styles.basic.baselinePt, 12);
  assert.equal(codeProfile.wrapper.styleName, 'KOMA');
  assert.equal(codeProfile.wrapper.environment, 'lstcode');
  assert.equal(codeProfile.wrapper.provider.origin, 'scrguide.cls');
  assert.equal(codeProfile.escapes.length, 0);
  assert.ok(codeProfile.tokens.some(token => token.type === 'comment' &&
    token.commentType === 'l' && token.delimiter === '%'), 'listings TeX comment token');
  assert.ok(codeProfile.displayLines[0].segments.some(segment => segment.text === '$'), 'dollar stays literal');
  assert.ok(codeProfile.displayLines[0].segments.some(segment => segment.text === '\\'), 'backslash stays literal');
  assert.ok(codeProfile.displayLines.flatMap(line => line.segments).some(segment => segment.text === '\t' ||
    segment.kind === 'tab' || segment.kind === 'tab-spaces'), 'tab is consumed by listings columns');
  assert.equal(serialize(codeNode).trimEnd(), codeSource);

  const escapeSource = envSource('\\begin{lstcode}[escapeinside={(*@}{@*)}]',
    ['plain $x$ \\% (*@$\\alpha + x$@*) text']);
  const escapeProfile = importOne(escapeSource, definitions).attrs.listingProfile;
  assert.equal(escapeProfile.structured, true);
  assert.equal(escapeProfile.escapes.length, 1);
  assert.equal(escapeProfile.escapes[0].kind, 'escapeinside');
  assert.equal(escapeProfile.escapes[0].raw, '$\\alpha + x$');
  assert.ok(escapeProfile.escapes[0].nodes.some(node => node.math === '\\alpha + x'));
  assert.equal(escapeProfile.styles.basic.sizePt, 10);

  const overrideSource = envSource(
    '\\begin{lstcode}[numbers=left,firstnumber=7,stepnumber=2,basicstyle=\\ttfamily\\large,moretexcs={instanceword}]',
    ['\\instanceword $x$ % comment']);
  const overrideNode = importOne(overrideSource, definitions);
  const override = overrideNode.attrs.listingProfile;
  assert.equal(override.structured, true);
  assert.equal(override.layout.numbers, 'left');
  assert.equal(override.layout.firstnumber, 7);
  assert.equal(override.layout.stepnumber, 2);
  assert.equal(override.styles.basic.sizePt, 12);
  assert.ok(override.tokens.some(token => token.type === 'texcs' && token.text === 'instanceword'));
  assert.equal(overrideSource.includes('[numbers=left,firstnumber=7,stepnumber=2,basicstyle=\\ttfamily\\large,moretexcs={instanceword}]'), true);

  const outputSource = envSource('\\begin{lstoutput}[breakatwhitespace=false]',
    ['$x$ % \\alpha\t中文 mixed English', 'a long output line that should use the output style breaklines setting']);
  const outputProfile = importOne(outputSource, definitions).attrs.listingProfile;
  assert.equal(outputProfile.structured, true);
  assert.equal(outputProfile.wrapper.styleName, 'output');
  assert.equal(outputProfile.layout.breaklines, true);
  assert.equal(outputProfile.layout.breakatwhitespace, false);
  assert.equal(outputProfile.styles.basic.family, 'mono');
  assert.equal(outputProfile.styles.basic.sizePt, 10);
  assert.match(outputProfile.layout.prebreak, /hookleftarrow/);
  assert.equal(serialize(importOne(outputSource, definitions)).trimEnd(), outputSource);

  const other = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{lcode}{\\small\\verbatim}{\\endverbatim}\n' +
    '\\newenvironment{lstcode}{\\verbatim}{\\endverbatim}\n' +
    '\\newenvironment{lstoutput}{\\verbatim}{\\endverbatim}\n');
  assert.equal(literalEnvironmentSafety('lcode', other), 'raw');
  assert.equal(literalEnvironmentSafety('lstcode', other), 'raw');
  assert.equal(literalEnvironmentSafety('lstoutput', other), 'raw');
  rawOf(envSource('\\begin{lcode}', ['x']), other);
  rawOf(envSource('\\begin{lstcode}', ['x']), other);
  rawOf(envSource('\\begin{lstoutput}', ['x']), other);

  const renamed = definitionsFor('\\documentclass{memoir}\n\\usepackage{other}\n',
    {'other.sty': files['memsty.sty']});
  assert.equal(literalEnvironmentSafety('lcode', renamed), 'raw');
  rawOf(envSource('\\begin{lcode}', ['x']), renamed);

  const noDefinition = definitionsFor('\\documentclass{memoir}\n');
  assert.equal(literalEnvironmentSafety('lcode', noDefinition), 'raw');
  rawOf(envSource('\\begin{lcode}', ['x']), noDefinition);
  const noClass = definitionsFor('\\documentclass{scrguide}\n', {'scrguide.cls': null});
  assert.equal(literalEnvironmentSafety('lstcode', noClass), 'raw');
  rawOf(envSource('\\begin{lstcode}', ['x']), noClass);
});

test('unsafe extra macros, undefined styles, missing aliases and wrong parameters stay Raw', () => {
  const lcode = lcodeDefs();
  const unsafeLcode = lcodeDefs('\\documentclass{memoir}\n\\usepackage{memsty}\n', {
    'memsty.sty': files['memsty.sty'].replace('\\nopagebreak', '\\input{evil}\n  \\nopagebreak'),
  });
  assert.equal(literalEnvironmentSafety('lcode', unsafeLcode), 'raw');
  rawOf(envSource('\\begin{lcode}', ['x']), unsafeLcode);

  const tamperedZeroseps = lcodeDefs('\\documentclass{memoir}\n\\usepackage{memsty}\n', {
    'memsty.sty': files['memsty.sty'].replace('\\setlength{\\parskip}{\\z@}', '\\input{evil}'),
  });
  assert.equal(literalEnvironmentSafety('lcode', tamperedZeroseps), 'raw');
  rawOf(envSource('\\begin{lcode}', ['x']), tamperedZeroseps);

  const parameterLcode = lcodeDefs('\\documentclass{memoir}\n\\usepackage{memsty}\n', {
    'memsty.sty': '\\newenvironment{lcode}[1]{\\small\\verbatim}{\\endverbatim}\n',
  });
  assert.equal(literalEnvironmentSafety('lcode', parameterLcode), 'raw');
  rawOf(envSource('\\begin{lcode}', ['x']), parameterLcode);

  const unsafeComputer = computercodeDefs('\\documentclass{article}\n\\usepackage{bookjhconcrete}\n', {
    'bookjhconcrete.sty': files['bookjhconcrete.sty'].replace('\\pagebreak[2]', '\\write18{evil}\\pagebreak[2]'),
  });
  assert.equal(literalEnvironmentSafety('computercode', unsafeComputer), 'raw');
  rawOf(envSource('\\begin{computercode}', ['x']), unsafeComputer);

  const undefinedStyle = scrguideDefs('\\documentclass{scrguide}\n', {
    'scrguide.cls': files['scrguide.cls'].replace(/\\lstdefinestyle\{KOMA\}[\s\S]*?(?=\\lstnewenvironment)/, ''),
  });
  assert.equal(literalEnvironmentSafety('lstcode', undefinedStyle), 'raw');
  rawOf(envSource('\\begin{lstcode}', ['x']), undefinedStyle);

  const missingCodesize = scrguideDefs('\\documentclass{scrguide}\n', {
    'scrguide.cls': files['scrguide.cls'].replace('\\newcommand*{\\codesize}{\\small}', ''),
  });
  assert.equal(literalEnvironmentSafety('lstcode', missingCodesize), 'raw');
  rawOf(envSource('\\begin{lstcode}', ['x']), missingCodesize);

  const wrongCodesize = scrguideDefs('\\documentclass{scrguide}\n', {
    'scrguide.cls': files['scrguide.cls'].replace('\\newcommand*{\\codesize}{\\small}', '\\newcommand*{\\codesize}{\\large}'),
  });
  assert.equal(literalEnvironmentSafety('lstcode', wrongCodesize), 'raw');

  const wrongArity = scrguideDefs('\\documentclass{scrguide}\n', {
    'scrguide.cls': files['scrguide.cls'].replace('\\lstnewenvironment{lstcode}[1][]', '\\lstnewenvironment{lstcode}[2][]'),
  });
  assert.equal(literalEnvironmentSafety('lstcode', wrongArity), 'raw');

  const localCodesize = scrguideDefs('\\documentclass{scrguide}\n\\renewcommand*{\\codesize}{\\large}\n');
  assert.equal(literalEnvironmentSafety('lstcode', localCodesize), 'raw');
  rawOf(envSource('\\begin{lstcode}', ['x']), localCodesize);

  const extraWrapperMacro = scrguideDefs('\\documentclass{scrguide}\n', {
    'scrguide.cls': files['scrguide.cls'].replace(
      '\\lstset{style=KOMA,basicstyle=\\ttfamily\\codesize,#1}',
      '\\input{evil}\\lstset{style=KOMA,basicstyle=\\ttfamily\\codesize,#1}'),
  });
  assert.equal(literalEnvironmentSafety('lstcode', extraWrapperMacro), 'raw');

  const extraOption = scrguideDefs('\\documentclass{scrguide}\n', {
    'scrguide.cls': files['scrguide.cls'].replace(
      '\\lstset{style=KOMA,basicstyle=\\ttfamily\\codesize,#1}',
      '\\lstset{style=KOMA,basicstyle=\\ttfamily\\codesize,numbers=left,#1}'),
  });
  assert.equal(literalEnvironmentSafety('lstcode', extraOption), 'raw');
});

test('wrappers preserve CRLF, wrapper bytes, definitions, edits, undo and redo', () => {
  const cases = [
    {
      name: 'lcode', definitions: lcodeDefs(),
      source: '\\begin{lcode}\r\n  first $x$ % \\\\alpha\t中文 mixed\r\nsecond line\r\n\\end{lcode}',
      editText: text => text.replace('mixed', 'MIXED'),
      editSource: source => source.replace('mixed', 'MIXED'),
    },
    {
      name: 'computercode', definitions: computercodeDefs(),
      source: '\\begin{computercode}\r\n  function f(x)\r\n  return x; % $\r\n\\end{computercode}',
      editText: text => text.replace('function', 'FUNCTION'),
      editSource: source => source.replace('function', 'FUNCTION'),
    },
    {
      name: 'lstcode', definitions: scrguideDefs(),
      source: '\\begin{lstcode}[numbers=left]\r\n\\section{中文} % \\alpha $x$\r\nsecond line\r\n\\end{lstcode}',
      editText: text => text.replace('second', 'SECOND'),
      editSource: source => source.replace('second', 'SECOND'),
    },
    {
      name: 'lstoutput', definitions: scrguideDefs(),
      source: '\\begin{lstoutput}[breakatwhitespace]\r\nfirst output line\r\n\\textbf{literal} $x$ % \\alpha\r\n\\end{lstoutput}',
      editText: text => text.replace('first', 'FIRST'),
      editSource: source => source.replace('first', 'FIRST'),
    },
  ];
  for (const item of cases) {
    const node = importOne(item.source, item.definitions);
    assert.equal(node.type, 'codeBlock', item.name);
    assert.equal(serialize(node).trimEnd(), item.source.trimEnd(), item.name);
    assert.equal(node.content[0].text.includes('\r\n'), true, item.name + ' keeps CRLF body bytes');
    const edited = structuredClone(node);
    edited.content[0].text = item.editText(edited.content[0].text);
    const exported = serialize(edited);
    assert.equal(exported.trimEnd(), item.editSource(item.source).trimEnd(), item.name + ' body-only edit');
    const reparsed = parseDocument(exported, {fragment: true});
    assert.equal(reparsed.blocks.join(''), exported, item.name + ' fragment parse');
    const reimported = importBlocks(exported, {engine: 'xelatex', environmentDefinitions: item.definitions});
    assert.equal(reimported.length, 1, item.name);
    assert.equal(reimported[0].type, 'codeBlock', item.name);
    assert.equal(serialize(reimported[0]).trimEnd(), exported.trimEnd(), item.name + ' reimport');

    const wrapperPreamble = item.name === 'lcode'
      ? '\\documentclass{memoir}\r\n\\usepackage{memsty}\r\n'
      : item.name === 'computercode'
        ? '\\documentclass{article}\r\n\\usepackage{bookjhconcrete}\r\n'
        : '\\documentclass{scrguide}\r\n';
    const source = wrapperPreamble + '\\begin{document}\r\n' + item.source +
      '\r\n\\end{document}\r\n';
    const parsed = parseDocument(source);
    const doc = {type: 'doc', content: parsed.blocks.flatMap(block =>
      importBlocks(block, {engine: 'xelatex', environmentDefinitions: item.definitions}))};
    const after = structuredClone(doc);
    after.content[0].content[0].text = item.editText(after.content[0].content[0].text);
    const projection = sourceProjection(source, doc, {environmentDefinitions: item.definitions});
    assert.equal(projection?.blocks?.[0]?.editable, true, item.name + ' projection editable');
    const changes = richSourceChanges(projection, after);
    assert.ok(changes?.length, item.name + ' changes');
    const draft = apply(source, changes);
    assert.equal(draft, source.replace(item.source, item.editSource(item.source)), item.name + ' narrow diff');
    const undoProjection = sourceProjection(draft, after, {environmentDefinitions: item.definitions});
    const undo = richSourceChanges(undoProjection, doc);
    assert.equal(apply(draft, undo ?? []), source, item.name + ' undo');
    const redo = richSourceChanges(undoProjection, after);
    assert.equal(apply(draft, redo ?? []), draft, item.name + ' redo');
  }

  const languages = scrguideDefs();
  const source = '\\documentclass{scrguide}\n\\begin{document}\n' +
    '\\begin{lstcode}[numbers=left]\nhello $x$\n\\end{lstcode}\n\\end{document}\n';
  const parsed = parseDocument(source);
  const doc = {type: 'doc', content: parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: languages}))};
  const after = structuredClone(doc);
  after.content[0].attrs.language = 'Python';
  const projection = sourceProjection(source, doc, {environmentDefinitions: languages});
  const changes = richSourceChanges(projection, after);
  assert.ok(changes?.length);
  const draft = apply(source, changes);
  assert.equal(draft, source.replace('[numbers=left]', '[numbers=left,language=Python]'));
  assert.ok(draft.includes('\\begin{lstcode}[numbers=left,language=Python]\n'));
  assert.ok(draft.includes('\\end{lstcode}'));
  assert.equal(importOne('\\begin{lstcode}[numbers=left,language=Python]\nhello $x$\n\\end{lstcode}', languages)
    .attrs.listingProfile.language, 'Python');
});
