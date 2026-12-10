import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {
  environmentOwner, loadEnvironmentDefinitions, parseEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';

const CORPUS = process.env.LINEAE_CORPUS || 'D:/jeffg/下载/lineae-corpus-535-20261119';
const corpus = (...parts) => join(CORPUS, ...parts);
const LYRYX = corpus('data', 'books', 'github', 'selinger-linear-algebra', 'styles', 'LyryxMathStyle.sty');
const MEMSTY = corpus('data', 'paper', 'ctan', 'ctan-memoir', 'package', 'memoir', 'doc-src', 'memsty.sty');
const TCBOX = corpus('data', 'paper', 'ctan', 'ctan-tcolorbox', 'package', 'tcolorbox', 'tcolorbox.doc.skincatalog.tex');
const TCBOX_CORE = corpus('data', 'paper', 'ctan', 'ctan-tcolorbox', 'package', 'tcolorbox', 'tcolorbox.doc.coreoptions.tex');
const have = file => existsSync(file);

test('plain kernel environments are owned by the kernel', () => {
  const loaded = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{xcolor}\n');
  for (const name of ['enumerate', 'itemize', 'description', 'center', 'quote', 'quotation',
    'verse', 'minipage', 'tabular', 'figure', 'table', 'samepage', 'sloppypar', 'lrbox', 'list', 'trivlist']) {
    assert.equal(environmentOwner(name, loaded).owner, 'kernel', name);
  }
});

test('names that only look like kernel environments stay unresolved', () => {
  const loaded = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{fullpage}\n');
  for (const name of ['minipage*', 'fullpage', 'center*', 'tightcenter', 'doubleline',
    'blue', 'green', 'orange', 'red', 'yellow', 'varwidth', 'altverse']) {
    assert.equal(environmentOwner(name, loaded).owner, 'unresolved', name);
  }
});

test('a preamble redefinition takes ownership from the kernel', () => {
  const text = '\\documentclass{article}\r\n\\renewenvironment{center}{\\begin{trivlist}}{\\end{trivlist}}\r\n';
  const loaded = loadEnvironmentDefinitions(text);
  const center = environmentOwner('center', loaded);
  assert.equal(center.owner, 'document');
  assert.equal(center.definition.begin, '\\begin{trivlist}');
  assert.equal(center.definition.end, '\\end{trivlist}');
  assert.equal(environmentOwner('itemize', loaded).owner, 'kernel');
});

test('comments and CRLF do not create definitions', () => {
  const text = '\\documentclass{article}\r\n% \\newenvironment{center*}{\\centering}{}\r\n' +
    '\\newenvironment{real}{A}{B}\r\n';
  const loaded = loadEnvironmentDefinitions(text);
  assert.equal(environmentOwner('center*', loaded).owner, 'unresolved');
  assert.equal(environmentOwner('real', loaded).owner, 'document');
});

test('tcolorbox names are document definitions, not color environments', () => {
  const text = '\\usepackage{tcolorbox}\r\n' +
    '\\newtcolorbox{doubleline}[1][]{height=1.8\\baselineskip,#1}\r\n' +
    '\\newtcolorbox{blue}{textmarker,colframe=DeepSkyBlue}\r\n';
  const loaded = loadEnvironmentDefinitions(text);
  for (const name of ['doubleline', 'blue']) {
    const owner = environmentOwner(name, loaded);
    assert.equal(owner.owner, 'document', name);
    assert.equal(owner.definition.kind, 'tcolorbox', name);
  }
  assert.equal(environmentOwner('red', loaded).owner, 'unresolved');
});

test('same-name definitions with different meanings stay distinguishable', () => {
  const color = loadEnvironmentDefinitions('\\usepackage{xcolor}\n\\newenvironment{blue}{\\color{blue}}{}\n');
  const box = loadEnvironmentDefinitions('\\usepackage{tcolorbox}\n\\newtcolorbox{blue}{colframe=blue}\n');
  assert.equal(environmentOwner('blue', color).definition.kind, 'environment');
  assert.equal(environmentOwner('blue', box).definition.kind, 'tcolorbox');
});

test('the class and style files a project loads are read without a macro expander', {skip: !have(LYRYX)}, () => {
  const style = readFileSync(LYRYX, 'utf8');
  const loaded = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{LyryxMathStyle}\n', {
    readFile: name => name === 'article.cls' ? null : name === 'LyryxMathStyle.sty' ? style : null,
  });
  const center = environmentOwner('center*', loaded);
  assert.equal(center.owner, 'document');
  assert.equal(center.origin, 'LyryxMathStyle.sty');
  assert.match(center.definition.begin, /\\bgroup\s*\\centering/);
  assert.match(center.definition.end, /\\egroup/);
});

test('center* is unresolved without the current document definition', () => {
  const loaded = loadEnvironmentDefinitions('\\documentclass{article}\n');
  assert.equal(environmentOwner('center*', loaded).owner, 'unresolved');
});

test('memoir tightcenter is read from its \\newcommand + \\def\\end pair', {skip: !have(MEMSTY)}, () => {
  const style = readFileSync(MEMSTY, 'utf8');
  const loaded = loadEnvironmentDefinitions('\\documentclass{memoir}\n\\usepackage{memsty}\n', {
    readFile: name => name === 'memsty.sty' ? style : null,
  });
  const tight = environmentOwner('tightcenter', loaded);
  assert.equal(tight.owner, 'document');
  assert.match(tight.definition.begin, /\\topsep=0\.25\\onelineskip/);
  assert.match(tight.definition.begin, /\\trivlist/);
  assert.match(tight.definition.end, /\\endtrivlist/);
});

test('the corpus doubleline is a local tcolorbox', {skip: !have(TCBOX_CORE)}, () => {
  const loaded = loadEnvironmentDefinitions(readFileSync(TCBOX_CORE, 'utf8'), {
    origin: 'tcolorbox.doc.coreoptions.tex',
  });
  const owner = environmentOwner('doubleline', loaded);
  assert.equal(owner.owner, 'document');
  assert.equal(owner.definition.kind, 'tcolorbox');
  assert.match(owner.definition.begin, /height=1\.8\\baselineskip/);
});

test('tcolorbox corpus definitions and the five color-named boxes are local boxes', {skip: !have(TCBOX)}, () => {
  const file = readFileSync(TCBOX, 'utf8');
  for (const name of ['blue', 'green', 'orange', 'red', 'yellow']) {
    const loaded = loadEnvironmentDefinitions(file, {origin: 'tcolorbox.doc.skincatalog.tex'});
    const owner = environmentOwner(name, loaded);
    assert.equal(owner.owner, 'document', name);
    assert.equal(owner.definition.kind, 'tcolorbox', name);
    assert.equal(owner.origin, 'tcolorbox.doc.skincatalog.tex', name);
  }
});

test('package environments are attributed to the loaded package only', () => {
  const loaded = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{setspace,verse}\n');
  assert.deepEqual(environmentOwner('spacing', loaded), {name: 'spacing', owner: 'package', package: 'setspace'});
  assert.equal(environmentOwner('altverse', loaded).package, 'verse');
  assert.equal(environmentOwner('patverse', loaded).package, 'verse');
  assert.equal(environmentOwner('varwidth', loaded).owner, 'unresolved');
});

test('definitions are recorded in source order with their original bytes', () => {
  const text = '\\documentclass{article}\n\\newenvironment{a}{A}{B}\n\\renewenvironment{a}{C}{D}\n';
  const {definitions} = parseEnvironmentDefinitions(text);
  assert.equal(definitions.get('a').declaration, 'renewenvironment');
  assert.equal(definitions.get('a').begin, 'C');
  assert.match(text, new RegExp(definitions.get('a').source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('newtheorem declarations record the shared counter and printed title', () => {
  const text = '\\documentclass{article}\n\\usepackage{amsthm}\n' +
    '\\newtheorem{parag}[subsubsection]{}\n' +
    '\\newtheorem{shared}[equation]{Shared}\n' +
    '\\newtheorem{within}{Within}[section]\n' +
    '\\newtheorem*{plain}{Plain}\n';
  const {theorems} = parseEnvironmentDefinitions(text);
  assert.equal(theorems.get('parag').shared, 'subsubsection');
  assert.equal(theorems.get('parag').title, '');
  assert.equal(theorems.get('shared').shared, 'equation');
  assert.equal(theorems.get('shared').title, 'Shared');
  assert.equal(theorems.get('within').within, 'section');
  assert.equal(theorems.get('plain').starred, true);
  const loaded = loadEnvironmentDefinitions(text);
  assert.equal(environmentOwner('parag', loaded).owner, 'document');
  assert.equal(environmentOwner('parag', loaded).theorem.shared, 'subsubsection');
  // \newcommand arguments are exposed so E103 subsect can prove its two args.
  const command = loadEnvironmentDefinitions('\\newcommand{\\subsect}[2]{x}');
  assert.deepEqual(command.commands.get('subsect').arity, ['2']);
});
