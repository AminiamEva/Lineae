import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dependencyMatchesPath,dependencySpelling,scanDependencies,resolveMetadata} from '../apps/web/src/project/dependencies.mjs';
import {attachedPackagePaths,packageReferences} from '../apps/web/src/project/reference-paths.mjs';
import {sourceDiagnostics} from '../apps/web/src/editor/source-diagnostics.mjs';

test('1D attached package lookup preserves case and uses only literal, selected styles',()=>{
 const source=[
  '\\RequirePackage[long, opt={x]}]{PaperStyle, ./styles/mine, ../shared}',
  '\\usepackage{root, paperstyle, ../../escape}',
  '\\ifdefined\\ifxetex\\usepackage{conditional}\\fi',
  '\\newcommand{\\fake}{\\usepackage{defined}}',
  '% \\usepackage{commented}',
 ].join('\r\n');
 const files=new Map(['chapter/PaperStyle.sty','PaperStyle.sty','chapter/styles/mine.sty','shared.sty',
  'root.sty','escape.sty','conditional.sty','defined.sty','commented.sty'].map(path=>[path,null]));
 assert.deepEqual([...attachedPackagePaths(source,'chapter/main.tex',files)],
  ['chapter/PaperStyle.sty','chapter/styles/mine.sty','shared.sty','root.sty']);
 assert.deepEqual([...packageReferences(source,true)].map(({from,to})=>source.slice(from,to)),
  ['PaperStyle','./styles/mine','../shared','root','paperstyle','../../escape']);
});

test('1D unsupported resources surface source ranges without generating attachment paths',()=>{
 const examples=[
  ['P519','import','','unsupported-import'],
  ['P614','...','','placeholder-resource'],
  ['P623','/home/moose/Downloads/LaTeX-examples/presentations/Bachelor-Final-Presentation/templates/myStyle','','external-absolute'],
  ['P624','/home/moose/GitHub/LaTeX-examples/presentations/Gute-Frage-Schluesselqualifikation/templates/myStyle','','external-absolute'],
  ['P625','\\lablstpackages','','dynamic-resource'],['P626','#1','','dynamic-resource'],
  ['P627','#2','[#1]','dynamic-resource'],['P628','<<nameref>>','','template-resource'],
 ];
 for(const [id,path,options,code] of examples){
  for(const eol of ['\n','\r\n']){
   const source=['\\documentclass{article}','\\usepackage'+options+'{'+path+'}% keep','\\begin{document}','Body.','\\end{document}'].join(eol);
   const [diagnostic]=sourceDiagnostics(source);
   assert.equal(diagnostic.code,code,id);
   assert.equal(source.slice(diagnostic.from,diagnostic.to),path,id);
   assert.deepEqual([...attachedPackagePaths(source,'main.tex',new Map())],[],id);
  }
 }
});
test('missing Lyryx style is a source error for an active package declaration',()=>{
 const source=[
  '\\documentclass{book}',
  '% \\usepackage{LyryxMathStyle}',
  '\\iffalse\\RequirePackage{LyryxMathStyle}\\fi',
  '\\usepackage{geometry,LyryxMathStyle}',
  '\\begin{document}Body.\\end{document}',
 ].join('\r\n');
 assert.deepEqual(sourceDiagnostics(source),[]);
 const entries=sourceDiagnostics(source,{missingLyryxStyle:true});
 assert.equal(entries.length,1);
 assert.equal(entries[0].severity,'error');
 assert.equal(entries[0].from,source.lastIndexOf('LyryxMathStyle'));
 assert.equal(source.slice(entries[0].from,entries[0].to),'LyryxMathStyle');
});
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
test('project and export scans agree on protected environment boundaries', async () => {
 const {projectDependencies}=await import('../apps/web/src/editor/project-zip.mjs');
 const names=['comment','filecontents','filecontents*','preamble','latexonly','htmlonly','thisone',
  'countedcomment','notthisone','conditional','redcomment','allversions*'];
 for(const name of names) {
  const extra=name.startsWith('filecontents')?'{out.tex}':'';
  const opening='\\begin{'+name+'}'+extra+'\r\n';
  const source=opening+'\\input{hidden}\r\n'+(extra?'prefix ':'')+'\\end{'+name+'}'+
    (extra?' \\input{discarded-suffix}':'')+'\n\\input{visible}';
  assert.deepEqual(scanDependencies(source).dependencies.map(dep=>dep.path),['visible'],name);
  assert.deepEqual(projectDependencies(source),['visible.tex'],name);
 }
 const unbounded='\\input{before}\n\\begin{comment}\n% \\end{comment}\r\n\\input{hidden}';
 assert.deepEqual(scanDependencies(unbounded).dependencies.map(dep=>dep.path),['before']);
 assert.deepEqual(projectDependencies(unbounded),['before.tex']);
 const mismatched='\\begin{preamble}\\end{different}\n\\input{hidden}';
 assert.deepEqual(scanDependencies(mismatched).dependencies,[]);
 assert.deepEqual(projectDependencies(mismatched),[]);
});

test('resource discovery ignores static false branches and unused macro definitions', async () => {
  const {projectDependencies}=await import('../apps/web/src/editor/project-zip.mjs');
  const source=[
    '\\newif\\ifdraft',
    '\\NewDocumentCommand{\\example}{}{\\VerbatimInput{unused.txt}}',
    '\\iffalse',
    '\\ifdraft\\input{nested}\\fi',
    '\\tcbinputlisting{listing file={unreachable.txt}}',
    '\\includegraphics{unreachable}',
    '\\else',
    '\\VerbatimInput{visible.txt}',
    '\\input{visible}',
    '\\fi',
  ].join('\r\n');
  assert.deepEqual(projectDependencies(source),['visible.txt','visible.tex']);
  assert.deepEqual(scanDependencies(source).dependencies.map(({path})=>path),['visible']);
});

test('dotted TeX inputs agree between the project model and selected compiler assets',async()=>{
 const {documentResourceReferences}=await import('../apps/web/src/project/resource-references.mjs');
 const source='\\input{intro.v1} \\include{method.rev2} \\input{as-is.dat} \\input{already.tex}';
 const filenames=['intro.v1','intro.v1.tex','method.rev2.tex','as-is.dat','already.tex','already.tex.tex'];
 const files=new Map(filenames.map(path=>[path,{id:path,path}]));
 const scanned=scanDependencies(source),selected=['intro.v1.tex','method.rev2.tex','as-is.dat','already.tex'];
 assert.deepEqual(resolveMetadata(files,new Map([['main.tex',scanned]])).map(ref=>ref.targetId),selected);
 assert.deepEqual(Array.from(documentResourceReferences(source,files),ref=>ref.path),selected);
 assert.equal(dependencySpelling('input','intro.v1','texts/intro.v2.tex'),'texts/intro.v2');
 assert.equal(dependencySpelling('input','already.tex','texts/intro.v2.tex'),'texts/intro.v2.tex');
});
