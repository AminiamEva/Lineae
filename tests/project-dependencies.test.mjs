import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dependencyMatchesPath,dependencySpelling,scanDependencies,resolveMetadata} from '../apps/web/src/project/dependencies.mjs';
test('literal dependency metadata excludes comments and verbatim and records pending macros',()=>{
 const scan=scanDependencies('% \\input{ignored}\n\\documentclass{article}\n\\input{sections/a}\n\\include{missing}\n\\addbibresource{refs.bib}\n\\includegraphics[width=2cm]{image}\n\\input{\\chapterpath}\n\\begin{verbatim}\n\\input{ignored}\n\\end{verbatim}');
 assert.equal(scan.document,true);assert.equal(scan.dependencies.length,5);
 const files=new Map([['sections/a.tex',{id:'a'}],['refs.bib',{id:'bib'}],['image.png',{id:'image',path:'image.png'}]]);
 const resolved=resolveMetadata(files,new Map([['main',scan]]));
  assert.deepEqual(resolved.map(d=>d.status),['resolved','missing','resolved','resolved','pending']);
});
test('dependency ranges and spellings support safe path rewrites',()=>{
  const source='\\input{./sections/a}\n\\includegraphics{figures/plot}\n\\bibliography{ refs , archive/old }';
  const dependencies=scanDependencies(source).dependencies;
  assert.deepEqual(dependencies.map(item=>source.slice(item.from,item.to)),['./sections/a','figures/plot','refs','archive/old']);
  assert.equal(dependencyMatchesPath('input','./sections/a','sections/a.tex'),true);
  assert.equal(dependencySpelling('input','./sections/a','chapters/intro.tex'),'./chapters/intro');
  assert.equal(dependencyMatchesPath('includegraphics','figures/plot','figures/plot.png'),true);
  assert.equal(dependencySpelling('includegraphics','figures/plot','assets/chart.pdf'),'assets/chart');
  assert.equal(dependencySpelling('bibliography','refs','sources/library.bib'),'sources/library');
});
test('iffalse branches and macro bodies never surface literal includes',()=>{
  const source=[
    '\\documentclass{article}',
    '\\iffalse',
    '\\input{hidden}',
    '\\iffalse \\input{deep} \\fi',
    '\\begin{verbatim}',
    '\\fi',
    '\\end{verbatim}',
    '\\fi',
    '\\def\\helper#1{\\input{defined}}',
    '\\newcommand{\\other}[2][x]{\\include{newcommand-body}}',
    '\\NewDocumentCommand\\third{m}{\\input{doc-command-body}}',
    '\\newenvironment{wrapper}[1]{\\input{env-begin}}{\\input{env-end}}',
    '\\csdef{four}{\\input{csdef-body}}',
    '\\DeclareMathOperator*{\\op}{\\input{op-body}}',
    '\\input{real}',
  ].join('\n');
  const scan=scanDependencies(source);
  assert.equal(scan.document,true);
  assert.deepEqual(scan.dependencies.map(d=>d.path),['real']);
});
test('newif conditionals nest inside skipped iffalses',()=>{
  const source='\\newif\\ifdraft\n\\iffalse\n\\ifdraft \\input{a} \\fi\n\\input{b}\n\\fi';
  assert.deepEqual(scanDependencies(source).dependencies,[]);
});
test('executed include after a macro definition is still seen',()=>{
  const source='\\newcommand{\\helper}{\\input{inner}}\n\\input{outer}';
  assert.deepEqual(scanDependencies(source).dependencies.map(d=>d.path),['outer']);
});
