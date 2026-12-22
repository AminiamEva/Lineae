import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {
  environmentOwner, loadEnvironmentDefinitions, parseEnvironmentDefinitions,
  block3DEnvironmentFacts, block3DEnvironmentInfo,
} from '../apps/web/latex/environment-definitions.mjs';
import {block3DPackageConfiguration} from '../apps/web/latex/packages.mjs';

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

test('block 3D: package not loaded and library not loaded grant no environment', () => {
  const empty = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const name of ['shaded', 'shaded*', 'leftbar', 'mdframed', 'tcolorbox',
    'tcbraster', 'tcblisting', 'tcbposter', 'itembox', 'boxedverbatim', 'qframe']) {
    assert.equal(environmentOwner(name, empty).owner, 'unresolved', name);
  }
  const core = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n');
  assert.equal(environmentOwner('tcolorbox', core).package, 'tcolorbox');
  for (const name of ['tcbraster', 'tcbitemize', 'tcboxedraster', 'tcboxeditemize',
    'tcblisting', 'tcboutputlisting', 'tcbclipinterior', 'tcbclipframe',
    'tcbinvclipframe', 'tcbcliptitle', 'boxarraystore', 'tcbexternal',
    'extcolorbox', 'tcbposter', 'posterboxenv', 'tcbposter@coverage']) {
    assert.equal(environmentOwner(name, core).owner, 'unresolved', `core: ${name}`);
  }
  // `many` is not `most`: no listings, external, magazine or poster.
  const many = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[many]{tcolorbox}\n');
  for (const name of ['tcblisting', 'tcbexternal', 'boxarraystore', 'tcbposter']) {
    assert.equal(environmentOwner(name, many).owner, 'unresolved', `many: ${name}`);
  }
  for (const name of ['tcbraster', 'tcbclipframe', 'tcbclipinterior']) {
    assert.equal(environmentOwner(name, many).owner, 'package', `many: ${name}`);
  }
  const most = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[most]{tcolorbox}\n');
  for (const name of ['tcblisting', 'tcbexternal', 'boxarraystore', 'tcbposter']) {
    assert.equal(environmentOwner(name, most).owner, 'package', `most: ${name}`);
  }
  // Explicit library spellings keep their own identity.
  const explicit = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[skins,raster,magazine]{tcolorbox}\n');
  for (const name of ['tcbclipinterior', 'tcbraster', 'boxarraystore']) {
    assert.equal(environmentOwner(name, explicit).owner, 'package', name);
  }
  assert.equal(environmentOwner('tcbposter', explicit).owner, 'unresolved');
  assert.equal(environmentOwner('tcblisting', explicit).owner, 'unresolved');
});

test('block 3D: same-name definitions keep their real provider', () => {
  const framed = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{framed}\n');
  const memoir = loadEnvironmentDefinitions('\\documentclass{memoir}\n');
  assert.equal(environmentOwner('shaded', framed).package, 'framed');
  assert.equal(environmentOwner('shaded', memoir).className, 'memoir');
  assert.equal(environmentOwner('leftbar', framed).package, 'framed');
  assert.equal(environmentOwner('leftbar', memoir).className, 'memoir');
  // memoir does not define shaded*.
  assert.equal(environmentOwner('shaded*', memoir).owner, 'unresolved');
  // framed re-registers the names after memoir's AtBeginPackage relaxation.
  const both = loadEnvironmentDefinitions(
    '\\documentclass{memoir}\n\\usepackage{framed}\n');
  assert.equal(environmentOwner('shaded*', both).package, 'framed');
  // itembox belongs to ascmac, or to the document's own tcolorbox definition.
  const ascmac = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{ascmac}\n');
  assert.equal(environmentOwner('itembox', ascmac).package, 'ascmac');
  const tcolorboxLocal = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n' +
    '\\newtcolorbox{itembox}{colback=white}\n');
  assert.equal(environmentOwner('itembox', tcolorboxLocal).owner, 'document');
  assert.equal(environmentOwner('itembox', tcolorboxLocal).definition.kind, 'tcolorbox');
  assert.equal(environmentOwner('itembox', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n')).owner, 'unresolved');
  // tcolorbox* has no upstream definition.
  assert.equal(environmentOwner('tcolorbox*', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[most]{tcolorbox}\n')).owner, 'unresolved');
  // Spaced thmtools names are literal identities, not trimmed aliases.
  const spaced = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{boxtheorem L}{A}{B}\n');
  assert.equal(environmentOwner('boxtheorem L', spaced).owner, 'document');
  assert.equal(environmentOwner('boxtheorem M', spaced).owner, 'unresolved');
  assert.equal(environmentOwner('boxtheorem', spaced).owner, 'unresolved');
});

test('block 3D: manual-local styles never grant their names without being loaded', () => {
  const empty = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const name of ['boxTcbKey', 'pabox', 'mycbox', 'phbox']) {
    assert.equal(environmentOwner(name, empty).owner, 'unresolved', name);
  }
  const mainOnly = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox.doc.s_main}\n');
  assert.equal(environmentOwner('boxTcbKey', mainOnly).localStyle, true);
  for (const name of ['pabox', 'mycbox', 'phbox']) {
    assert.equal(environmentOwner(name, mainOnly).owner, 'unresolved', name);
  }
  const snippet = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox.doc.s_snippet}\n');
  for (const name of ['pabox', 'mycbox', 'phbox']) {
    assert.equal(environmentOwner(name, snippet).localStyle, true, name);
    assert.ok(block3DEnvironmentInfo(name), `${name} has a fact row`);
  }
  assert.equal(environmentOwner('boxTcbKey', snippet).owner, 'unresolved');
  // A project definition still owns the name; the style identity is not used
  // to rewrite the document's own begin/end.
  const local = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox.doc.s_snippet}\n' +
    '\\renewtcolorbox{pabox}[2][]{title=#2}\n');
  assert.equal(environmentOwner('pabox', local).owner, 'document');
  assert.equal(environmentOwner('pabox', local).definition.kind, 'tcolorbox');
  // An unreadable local style does not turn into a guess; the name stays Raw.
  const unreadable = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox.doc.s_snippet}\n',
    {readFile: () => { throw new Error('missing style'); }});
  const facts = block3DEnvironmentFacts('pabox', unreadable);
  assert.equal(facts.owner.localStyle, true);
  assert.equal(facts.support, 'raw');
});

test('block 3D: macro-valued framemethod keeps its bytes and is resolved only when unique', () => {
  const source = '\\documentclass{article}\n' +
    '\\def\\Loadedframemethod{tikz}\n' +
    '\\usepackage[framemethod=\\Loadedframemethod,roundcorner=5pt]{mdframed}\n';
  const configuration = block3DPackageConfiguration(source);
  assert.equal(configuration.byName.mdframed.optionsRaw,
    'framemethod=\\Loadedframemethod,roundcorner=5pt');
  assert.equal(configuration.byName.mdframed.options[0].raw,
    'framemethod=\\Loadedframemethod');
  assert.equal(configuration.byName.mdframed.method.expression, '\\Loadedframemethod');
  assert.equal(configuration.byName.mdframed.method.resolved, 'tikz');
  assert.ok(source.includes('framemethod=\\Loadedframemethod'));
  const undefined = block3DPackageConfiguration(
    '\\documentclass{article}\n\\usepackage[framemethod=\\Loadedframemethod]{mdframed}\n');
  assert.equal(undefined.byName.mdframed.method.resolved, null);
  assert.equal(undefined.byName.mdframed.optionsRaw, 'framemethod=\\Loadedframemethod');
  const ambiguous = block3DPackageConfiguration(
    '\\documentclass{article}\n\\def\\Loadedframemethod{default}\n' +
    '\\def\\Loadedframemethod{tikz}\n' +
    '\\usepackage[framemethod=\\Loadedframemethod]{mdframed}\n');
  assert.equal(ambiguous.byName.mdframed.method.resolved, null);
  const raw = parseEnvironmentDefinitions(source);
  assert.equal(raw.packages[0].options[0],
    'framemethod=\\Loadedframemethod,roundcorner=5pt');
});
