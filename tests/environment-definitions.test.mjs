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

test('custom command edits preserve comments, optional defaults and the authored document body',async()=>{
  const {updateCustomCommand}=await import('../apps/web/latex/custom-commands.mjs');
  const source=[
    '\\documentclass{article}',
    '% \\newcommand{\\examplecomment}{Ignore me}',
    '\\newcommand{\\sample} % [ preceding comment',
    '    [2][X]{#1:#2}',
    '\\DeclareMathOperator*{\\image}{im}',
    '\\renewcommand{\\proofname}{proof}',
    '\\begin{document}',
    '$\\image\\sample{Y}$ % keep',
    '\\end{document}',
  ].join('\r\n')+'\r\n';
  const records=parseEnvironmentDefinitions(source).commandDeclarations;
  assert.deepEqual(records.map(record=>[record.name,record.arity,record.declaration,record.starred]),[
    ['sample',['2','X'],'newcommand',false],['image',[],'DeclareMathOperator',true],
    ['proofname',[],'renewcommand',false],
  ]);
  const apply=({from,to,insert})=>source.slice(0,from)+insert+source.slice(to);
  assert.equal(apply(updateCustomCommand(source,{record:records[0],args:3,body:'#2:#3'})),
    source.replace('[2][X]{#1:#2}','[3][X]{#2:#3}'));
  assert.equal(apply(updateCustomCommand(source,{record:records[1],body:'Im'})),
    source.replace('{im}','{Im}'));
  assert.throws(()=>updateCustomCommand(source,{record:records[0],args:1,body:'#2'}),/replacement/);
  assert.throws(()=>updateCustomCommand(source,{name:'sample',body:'duplicate'}),/name/);
  assert.equal(apply(updateCustomCommand(source,{name:'vect',args:1,body:'\\boldsymbol{#1}'})),
    source.replace('\\begin{document}','\\newcommand{\\vect}[1]{\\boldsymbol{#1}}\r\n\\begin{document}'));
});

test('step 4 biblatex owns refsection and refsegment only when executable', () => {
  const loaded = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[backend=biber,style=alphabetic,doi=true]{biblatex}\n');
  for (const name of ['refsection', 'refsegment']) {
    const owner = environmentOwner(name, loaded);
    assert.equal(owner.owner, 'package', name);
    assert.equal(owner.package, 'biblatex', name);
  }
  const placeholder = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[...]{biblatex}\n');
  assert.equal(environmentOwner('refsection', placeholder).owner, 'unresolved');
  assert.equal(environmentOwner('refsegment', placeholder).owner, 'unresolved');
  const local = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[backend=biber]{biblatex}\n' +
    '\\newenvironment{refsection}[1][]{A}{B}\n');
  assert.equal(environmentOwner('refsection', local).owner, 'document');
  assert.equal(environmentOwner('refsegment', local).owner, 'package');
  const unloaded = loadEnvironmentDefinitions('\\documentclass{article}\n');
  assert.equal(environmentOwner('refsection', unloaded).owner, 'unresolved');
});

test('step 8 amsrefs owns bibdiv and biblist only when executable', () => {
  const loaded = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[alphabetic,abbrev,lite]{amsrefs}\n');
  for (const name of ['bibdiv', 'biblist']) {
    const owner = environmentOwner(name, loaded);
    assert.equal(owner.owner, 'package', name);
    assert.equal(owner.package, 'amsrefs', name);
  }
  const placeholder = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[...]{amsrefs}\n');
  assert.equal(environmentOwner('bibdiv', placeholder).owner, 'unresolved');
  assert.equal(environmentOwner('biblist', placeholder).owner, 'unresolved');
  const unknown = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[unknown-option]{amsrefs}\n');
  assert.equal(environmentOwner('bibdiv', unknown).owner, 'unresolved');
  assert.equal(environmentOwner('biblist', unknown).owner, 'unresolved');
  const local = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[alphabetic]{amsrefs}\n' +
    '\\newenvironment{biblist}{A}{B}\n');
  assert.equal(environmentOwner('biblist', local).owner, 'document');
  assert.equal(environmentOwner('bibdiv', local).owner, 'package');
  const unloaded = loadEnvironmentDefinitions('\\documentclass{article}\n');
  assert.equal(environmentOwner('bibdiv', unloaded).owner, 'unresolved');
  assert.equal(environmentOwner('biblist', unloaded).owner, 'unresolved');
});

test('step 9 europasscv environments stay scoped to the europasscv class', () => {
  const loaded = loadEnvironmentDefinitions(
    '\\documentclass[english,a4paper]{europasscv}\n\\usepackage{europasscv-bibliography}\n');
  for (const name of ['europasscv', 'ecvitemize', 'ecvenumerate']) {
    assert.deepEqual(environmentOwner(name, loaded), {name, owner: 'class', className: 'europasscv'});
  }
  for (const source of [
    '\\documentclass{article}\n\\usepackage{europasscv-bibliography}\n',
    '\\documentclass{article}\n',
  ]) {
    const definitions = loadEnvironmentDefinitions(source);
    for (const name of ['europasscv', 'ecvitemize', 'ecvenumerate']) {
      assert.equal(environmentOwner(name, definitions).owner, 'unresolved', name);
    }
  }
  const local = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{europasscv}{A}{B}\n');
  assert.equal(environmentOwner('europasscv', local).owner, 'document');
  const classLocal = loadEnvironmentDefinitions(
    '\\documentclass{europasscv}\n\\newenvironment{ecvitemize}{A}{B}\n');
  assert.equal(environmentOwner('ecvitemize', classLocal).owner, 'document');
  assert.equal(environmentOwner('europasscv', classLocal).owner, 'class');
  const jurabib = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{jurabib}\n');
  assert.equal(environmentOwner('bibexample', jurabib).owner, 'unresolved');
  const localBibexample = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{jurabib}\n\\newenvironment{bibexample}{A}{B}\n');
  assert.equal(environmentOwner('bibexample', localBibexample).owner, 'document');
});

test('step 10 theindex is owned by standard classes or executable index packages', () => {
  const makeidx = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{makeidx}\n\\makeindex\n');
  assert.deepEqual(environmentOwner('theindex', makeidx),
    {name: 'theindex', owner: 'class', className: 'article'});
  const plain = loadEnvironmentDefinitions('\\documentclass{report}\n');
  assert.deepEqual(environmentOwner('theindex', plain),
    {name: 'theindex', owner: 'class', className: 'report'});
  const index = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{index}\n\\newindex{default}{idx}{ind}{Subject Index}\n');
  assert.deepEqual(environmentOwner('theindex', index),
    {name: 'theindex', owner: 'package', package: 'index'});
  const imakeidx = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[xindy,noautomatic]{imakeidx}\n');
  assert.deepEqual(environmentOwner('theindex', imakeidx),
    {name: 'theindex', owner: 'package', package: 'imakeidx'});
  const original = loadEnvironmentDefinitions(
    '\\documentclass{book}\n\\usepackage[original]{imakeidx}\n');
  assert.deepEqual(environmentOwner('theindex', original),
    {name: 'theindex', owner: 'class', className: 'book'});
});

test('step 10 theindex stays unresolved for placeholders, bad options, and custom classes', () => {
  for (const source of [
    '\\documentclass{article}\n\\usepackage[...]{index}\n',
    '\\documentclass{article}\n\\usepackage[unknown]{imakeidx}\n',
    '\\documentclass{article}\n\\usepackage[...]{makeidx}\n',
    '\\documentclass{memoir}\n\\usepackage{makeidx}\n\\makeindex\n',
    '\\documentclass{article}\n\\ifdraft\\usepackage{imakeidx}\\fi\n',
  ]) {
    const definitions = loadEnvironmentDefinitions(source);
    assert.equal(environmentOwner('theindex', definitions).owner, 'unresolved', source);
  }
  const local = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{makeidx}\n\\renewenvironment{theindex}{A}{B}\n');
  assert.equal(environmentOwner('theindex', local).owner, 'document');
  const imakeidxLocal = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{imakeidx}\n' +
    '\\makeatletter\\def\\indexname{Index of Key Terms}\\renewenvironment{theindex}{A}{B}\\makeatother\n');
  assert.equal(environmentOwner('theindex', imakeidxLocal).owner, 'document');
});

test('step 13 document definitions override loaded class/style definitions and files beat package defaults', () => {
  const files = {
    'report.cls': String.raw`\ProvidesClass{report}
\newenvironment{theindex}{\begin{theindexfile}}{\end{theindexfile}}
\newenvironment{theglossary}{G}{G}
\newenvironment{bibitemlist}{B}{B}
\newenvironment{bibexample}{C}{D}
`,
    'jurabib.sty': String.raw`\ProvidesPackage{jurabib}
\newenvironment{bibexample}{S}{S}
`,
  };
  const readFile = name => files[name] ?? null;

  const loaded = loadEnvironmentDefinitions(String.raw`\documentclass{report}
\usepackage{makeidx,glossaries}
`, {readFile});
  for (const name of ['theindex', 'theglossary', 'bibitemlist', 'bibexample']) {
    const owner = environmentOwner(name, loaded);
    assert.equal(owner.owner, 'document', name);
    assert.equal(owner.origin, 'report.cls', name);
  }
  assert.equal(environmentOwner('theindex', loaded).definition.begin, String.raw`\begin{theindexfile}`);
  assert.equal(environmentOwner('theglossary', loaded).definition.begin, 'G');

  const style = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage{jurabib}
`, {readFile});
  assert.equal(environmentOwner('bibexample', style).owner, 'document');
  assert.equal(environmentOwner('bibexample', style).origin, 'jurabib.sty');

  const local = loadEnvironmentDefinitions(String.raw`\documentclass{report}
\usepackage{makeidx,glossaries,jurabib}
\newenvironment{theindex}{LOCAL I}{LOCAL E}
\renewenvironment{bibexample}{LOCAL B}{LOCAL E}
`, {readFile});
  const localIndex = environmentOwner('theindex', local);
  assert.equal(localIndex.owner, 'document');
  assert.equal(localIndex.origin, 'document');
  assert.equal(localIndex.definition.begin, 'LOCAL I');
  const localExample = environmentOwner('bibexample', local);
  assert.equal(localExample.owner, 'document');
  assert.equal(localExample.origin, 'document');
  assert.equal(localExample.definition.begin, 'LOCAL B');
  assert.equal(environmentOwner('bibitemlist', local).origin, 'report.cls');

  const fresh = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage{jurabib}
`);
  for (const name of ['bibexample', 'bibsample', 'citations', 'bibitemlist']) {
    assert.equal(environmentOwner(name, fresh).owner, 'unresolved', name);
  }
});
