import test from 'node:test';
import assert from 'node:assert/strict';
import {codeListing, serializeListing} from '../apps/web/latex/code-listing.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {
  environmentOwner, literalEnvironmentSafety, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const defs = (preamble) => loadEnvironmentDefinitions(
  '\\documentclass{article}\n' + preamble + '\n');
const importOne = (source, definitions, options = {}) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions, ...options});
  assert.equal(nodes.length, 1);
  return nodes[0];
};
const findTexts = (node, predicate, out = []) => {
  if (node.type === 'text' && predicate(node)) out.push(node);
  for (const child of node.content ?? []) findTexts(child, predicate, out);
  return out;
};

test('P031 star profile keeps verbatim and verbatim* wrappers and edits only body bytes', () => {
  const plain = '\\begin{verbatim}\r\n  $x$ % \\alpha\t\'q\' `g`  \r\n\r\n中文 English mixed\r\n\\end{verbatim}';
  const plainListing = codeListing(plain);
  assert.equal(plainListing.environment, 'verbatim');
  assert.deepEqual(plainListing.profile, {kind: 'verbatim', star: false, visibleSpaces: false});
  assert.equal(serializeListing(plain, plainListing, null, plain.slice(plainListing.from, plainListing.to)).trimEnd(), plain.trimEnd());
  const plainEdited = serializeListing(plain, plainListing, null, 'changed  text').trimEnd();
  assert.equal(plainEdited, '\\begin{verbatim}\r\nchanged  text\r\n\\end{verbatim}');
  assert.ok(plainEdited.startsWith('\\begin{verbatim}\r\n'));
  assert.ok(plainEdited.endsWith('\r\n\\end{verbatim}'));

  const star = '\\begin{verbatim*}\r\n  a  b\tc  \r\n\\end{verbatim*}';
  const starListing = codeListing(star);
  assert.equal(starListing.environment, 'verbatim*');
  assert.deepEqual(starListing.profile, {kind: 'verbatim', star: true, visibleSpaces: true});
  const starEdited = serializeListing(star, starListing, null, 'x  y').trimEnd();
  assert.equal(starEdited, '\\begin{verbatim*}\r\nx  y\r\n\\end{verbatim*}');

  const kernel = defs('');
  const importedStar = importOne(star, kernel);
  assert.equal(importedStar.type, 'codeBlock');
  assert.equal(importedStar.content[0].text, '  a  b\tc  ');
  assert.equal(serialize(importedStar).trimEnd(), star.trimEnd());
  const changed = {...importedStar, content: [{type: 'text', text: '  a  b\tC  '}]};
  assert.equal(serialize(changed).trimEnd(), star.replace('\tc  ', '\tC  ').trimEnd());

  const packageDefs = defs('\\usepackage{verbatim}');
  assert.equal(environmentOwner('verbatim*', packageDefs).package, 'verbatim');
  assert.equal(literalEnvironmentSafety('verbatim*', packageDefs), 'structured');
  assert.equal(importOne(star, packageDefs).type, 'codeBlock');

  const localStar = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\renewenvironment{verbatim*}{A}{B}\n');
  assert.equal(literalEnvironmentSafety('verbatim*', localStar), 'raw');
  assert.equal(importOne(star, localStar).type, 'raw');
});

test('P1063 upquote selects straight ASCII quote/grave glyphs from package state without source changes', () => {
  const tu = typesetProfile('\\documentclass{article}');
  assert.deepEqual(tu.literal.quoteGlyphs, {"'": "'", '`': '`'});
  assert.equal(tu.literal.upquote, false);
  const t1 = typesetProfile('\\documentclass{article}\n\\usepackage[T1]{fontenc}\n\\usepackage{lmodern}');
  assert.equal(t1.literal.fontEncoding, 'T1');
  assert.equal(t1.literal.upquote, false);
  assert.deepEqual(t1.literal.quoteGlyphs, {"'": '\u2019', '`': '\u2018'});
  const t1up = typesetProfile('\\documentclass{article}\n\\usepackage[T1]{fontenc}\n\\usepackage{lmodern}\n\\usepackage{upquote}');
  assert.equal(t1up.literal.upquote, true);
  assert.deepEqual(t1up.literal.quoteGlyphs, {"'": "'", '`': '`'});
  const conditional = typesetProfile('\\documentclass{article}\n\\ifdraft\\usepackage{upquote}\\fi');
  assert.equal(conditional.literal.upquote, false);

  const source = '\\begin{verbatim}\r\n\'single\' `grave` "double"\r\n\\end{verbatim}';
  const definitions = defs('\\usepackage[T1]{fontenc}\\usepackage{lmodern}\\usepackage{upquote}');
  const node = importOne(source, definitions);
  assert.equal(node.type, 'codeBlock');
  assert.equal(node.content[0].text, "'single' `grave` \"double\"");
  assert.equal(serialize(node).trimEnd(), source.trimEnd());
  const unchanged = serialize({...node, content: [{type: 'text', text: "'single' `grave` \"DOUBLE\""}]});
  assert.equal(unchanged.trimEnd(), source.replace('"double"', '"DOUBLE"').trimEnd());
  assert.equal(node.content[0].text.includes('\u2019'), false);
});

test('E365 alltt safe text, font groups and math import as a controlled container', () => {
  const definitions = defs('\\usepackage{alltt}');
  const source = [
    '\\begin{alltt}',
    '  lead  two\ttrail  ',
    'line2',
    '',
    '  {\\textbf{bold  bold}} {\\large big} {\\itshape it} \\textrm{rm} \\texttt{tt}',
    '\\(x^2\\) and \\[y=1\\]',
    '$dollar$ 50% \\{brace\\} 中文 mixed Latin 123',
    '\\end{alltt}',
  ].join('\r\n');
  const derived = defs('\\usepackage{alltt}');
  assert.equal(literalEnvironmentSafety('alltt', derived), 'safe-subset');
  assert.equal(importOne('\\begin{alltt}\n\\input{x}\n\\end{alltt}', derived).type, 'raw');

  // The audited raw fixture body contains unknown commands and must stay Raw.
  const unknown = '\\begin{alltt}\n\\cs{usepackage}[sf,sl,\\meta{more options}]\\{titlesec\\}\n$y$ % dollar is ordinary\n\\end{alltt}';
  assert.equal(importOne(unknown, derived).type, 'raw');

  const node = importOne(source, definitions);
  assert.equal(node.type, 'blockquote');
  assert.equal(node.attrs.latexEnvironment, 'alltt');
  assert.equal(node.attrs.allttSource.source, source);
  assert.equal(node.content.length, 7);
  assert.equal(serialize(node).trimEnd(), source.trimEnd());

  const strong = findTexts(node, n => n.marks?.some(m => m.type === 'bold'));
  assert.equal(strong.some(n => n.text === 'bold  bold'), true);
  assert.equal(strong.some(n => n.text.includes('trailing')), false);
  const large = findTexts(node, n => n.marks?.some(m => m.type === 'textStyle' && m.attrs.fontSize === '12pt'));
  assert.equal(large.some(n => n.text === 'big'), true);
  const italic = findTexts(node, n => n.marks?.some(m => m.type === 'italic'));
  assert.equal(italic.some(n => n.text === 'it'), true);
  const roman = findTexts(node, n => n.marks?.some(m => m.type === 'textStyle' && m.attrs.fontFamily === 'Latin Modern Roman'));
  assert.equal(roman.some(n => n.text === 'rm'), true);
  const scoped = findTexts(node, n => n.marks?.some(m => m.type === 'bold'));
  assert.equal(scoped.some(n => n.text.includes('bold  bold')) && scoped.every(n => !n.text.includes('big')), true);
  assert.equal(findTexts(node, n => n.marks?.some(m => m.type === 'bold' && n.text === 'big')).length, 0);

  const inlineMath = findTexts(node, () => false);
  let math = [], mathBlocks = [];
  const visit = n => {
    if (n.type === 'math') math.push(n);
    if (n.type === 'mathBlock') mathBlocks.push(n);
    for (const child of n.content ?? []) visit(child);
  };
  visit(node);
  assert.deepEqual(math.map(n => [n.attrs.latex, n.attrs.delimiter]), [['x^2', '\\(']]);
  assert.deepEqual(mathBlocks.map(n => [n.attrs.latex, n.attrs.delimiter]), [['y=1', '\\[']]);
  const literal = findTexts(node, n => n.text.includes('$dollar$'));
  assert.ok(literal.length === 1 && literal[0].text.includes('50%') && literal[0].text.includes('中文 mixed Latin 123'));
  assert.ok(node.content[0].content[0].text.startsWith('  lead  two\ttrail  '));
  assert.equal(node.content[2].content, undefined, 'blank line remains an empty line paragraph');
  assert.ok(findTexts(node, n => n.text.includes('中文 mixed Latin 123')).length === 1);
  assert.equal(inlineMath.length, 0);
  const displayEdited = structuredClone(node);
  const displayNode = (() => {
    let found;
    const walk = n => { if (n.type === 'mathBlock') found = n; for (const child of n.content ?? []) walk(child); };
    walk(displayEdited);
    return found;
  })();
  displayNode.attrs.latex = 'y=2';
  assert.equal(serialize(displayEdited).trimEnd(), source.replace('\\[y=1\\]', '\\[y=2\\]').trimEnd());
});

test('E365 alltt accepts font commands, group scope and math; rejects unsafe constructs as Raw', () => {
  const definitions = defs('\\usepackage{alltt}');
  const safe = [
    ['\\textbf{bold}', 'bold'],
    ['\\textit{it}', 'italic'],
    ['\\emph{em}', 'italic'],
    ['\\texttt{tt}', null],
    ['\\textrm{rm}', 'textStyle'],
  ];
  for (const [command, mark] of safe) {
    const source = '\\begin{alltt}\n' + command + '\n\\end{alltt}';
    const node = importOne(source, definitions);
    assert.equal(node.type, 'blockquote', command);
    assert.equal(serialize(node).trimEnd(), source.trimEnd(), command);
    if (mark) assert.ok(findTexts(node, n => n.marks?.some(m => m.type === mark)).length > 0, command);
  }
  const scoped = importOne('\\begin{alltt}\n{\\bfseries bold} normal\n\\end{alltt}', definitions);
  assert.ok(findTexts(scoped, n => n.text === 'bold').every(n => n.marks?.some(m => m.type === 'bold')));
  assert.ok(findTexts(scoped, n => n.text.includes('normal')).every(n => !n.marks?.some(m => m.type === 'bold')));

  const unsupported = [
    '\\input{other}',
    '\\alpha',
    '\\begin{itemize}\\item x\\end{itemize}',
    '\\unknown{x}',
    '{unclosed',
    'stray }',
    '\\(unclosed',
    '\\[unclosed',
    '\\def\\x{1}',
    '\\hspace{1em}',
  ];
  for (const body of unsupported) {
    const source = '\\begin{alltt}\n' + body + '\n\\end{alltt}';
    const node = importOne(source, definitions);
    assert.equal(node.type, 'raw', body);
    assert.equal(serialize(node), source, body);
  }
  const local = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{alltt}{A}{B}\n');
  assert.equal(importOne('\\begin{alltt}\nx\n\\end{alltt}', local).type, 'raw');
  assert.equal(importOne('\\begin{alltt}\nx\n\\end{alltt}', defs('')).type, 'raw');
});

test('E365 alltt local text/formula edits patch only body bytes and preserve environment/CRLF', () => {
  const definitions = defs('\\usepackage{alltt}');
  const source = '\\begin{alltt}\r\n  alpha \\(x^2\\) end\r\n\\textbf{bold}\r\n$dollar$ 50%\r\n\\end{alltt}';
  const node = importOne(source, definitions);
  assert.equal(serialize(node).trimEnd(), source.trimEnd());

  const textEdited = structuredClone(node);
  const text = findTexts(textEdited, n => n.text.includes('alpha'))[0];
  text.text = text.text.replace('alpha', 'alphA');
  assert.equal(serialize(textEdited).trimEnd(),
    source.replace('alpha', 'alphA').trimEnd());

  const mathEdited = structuredClone(node);
  let editedMath;
  const visit = n => {
    if (n.type === 'math') editedMath = n;
    for (const child of n.content ?? []) visit(child);
  };
  visit(mathEdited);
  editedMath.attrs.latex = 'x^2+1';
  assert.equal(serialize(mathEdited).trimEnd(),
    source.replace('\\(x^2\\)', '\\(x^2+1\\)').trimEnd());

  const full = '\\documentclass{article}\n\\usepackage{alltt}\n\\begin{document}\n' + source + '\n\\end{document}\n';
  const parsed = parseDocument(full);
  const nodes = parsed.blocks.flatMap(block => importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const doc = {type: 'doc', content: nodes};
  const projection = sourceProjection(full, doc, {fragment: false});
  assert.ok(projection);
  const after = structuredClone(doc);
  const afterText = findTexts(after.content[0], n => n.text.includes('alpha'))[0];
  afterText.text = afterText.text.replace('alpha', 'omega');
  const changes = richSourceChanges(projection, after);
  assert.ok(changes?.length);
  const draft = changes.reduceRight((value, change) =>
    value.slice(0, change.from) + change.insert + value.slice(change.to), full);
  assert.equal(draft, full.replace('alpha', 'omega'));
  assert.ok(draft.includes('\\begin{alltt}\r\n'));
  assert.ok(draft.includes('\r\n\\end{alltt}'));
});
