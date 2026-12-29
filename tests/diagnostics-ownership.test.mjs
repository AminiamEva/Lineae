import test from 'node:test';
import assert from 'node:assert/strict';
import {projectDiagnostics} from '../apps/web/src/editor/project-diagnostics.mjs';
import {sourceDiagnostics,collectSourceDiagnostics} from '../apps/web/src/editor/source-diagnostics.mjs';
import {compileDiagnostics} from '../apps/web/src/editor/compile-diagnostics.mjs';
import {scanDependencies} from '../apps/web/src/project/dependencies.mjs';
import {projectResourceReferences} from '../apps/web/src/project/resource-references.mjs';

const raw=String.raw;
function project(source){
  const files=new Map([['main.tex',{id:'m',path:'main.tex',kind:'tex',draft:source}]]);
  return projectDiagnostics(source,{files}).map(d=>[d.code,source.slice(d.from,d.to),d.message]);
}

test('quoted commands and scratch text are absent in dependencies and export',()=>{
  const source=raw`\string\input{a}\noexpand % comment
    \input{b}\string!\input{real}\end % comment
    {document}\input{scratch}`;
  assert.deepEqual(scanDependencies(source).dependencies.map(d=>d.path),['real']);
  assert.deepEqual([...projectResourceReferences(source)].map(d=>d.path),['real.tex']);
  assert.deepEqual(project(source).map(d=>d[1]),['real']);
});

test('unexecuted definition bodies cannot supply labels or report references',()=>{
  const source=raw`\def\unused{\label{x}}\newenvironment{unused}{\ref{bad}}{}\ref{x}`;
  assert.deepEqual(project(source).map(d=>d[1]),['x']);
});

test('joined label and citation keys keep original spans, including CRLF and commas inside comments',()=>{
  const source='\\label{ab}\\ref{a% ignored, x\r\n  b}\\nocite{c% note, x\r\n d,e}';
  assert.deepEqual(project(source),[
    ['undefined-citation','c% note, x\r\n d','Undefined citation cd'],
    ['undefined-citation','e','Undefined citation e'],
  ]);
});

test('macro and environment diagnostics ignore comments, inactive arms and scratch text',()=>{
  const source=raw`\newcommand{\harmless}{A% \begin{foo}
  B}
  \iftrue X\else\begin{CD}\end{CD}\fi
  \end{document}\begin{mysection}X\end{mysection}`;
  assert.deepEqual(sourceDiagnostics(source),[]);
});

test('rtex reference keys cannot impersonate file locations, line ranges or build failures',()=>{
  const items=['fig.tex:99:abc','sec.1:22:Title','foo.bib:2026:abc','at lines 99--100','permission denied'].map((key,i)=>({
    severity:'warning',file:null,line:null,context:null,
    message:(i===2?'Citation':'Reference')+" `"+key+"' on page 1 undefined on input line "+(i+3)+'.',
  }));
  const results=compileDiagnostics([...items,{severity:'warning',message:'There were undefined references.'}]);
  assert.deepEqual(results.map(d=>[d.severity,d.file,d.line,d.endLine,d.message]),
    items.map((d,i)=>['warning','main.tex',i+3,undefined,d.message]));
});

test('hard-wrapped TeX transcript warnings retain the key, line and original transcript',()=>{
  const keys=['a-very-long-name-here-now-please-split','anothername-'+'1234567890'.repeat(6)];
  const messages=keys.map((key,i)=>"LaTeX Warning: Reference `"+key+"' on page 1 undefined on input line "+(i+3)+'.');
  const parts=messages.map(message=>message.slice(0,79)+'\r\n'+message.slice(79));
  const entries=compileDiagnostics([parts.join('\r\n\r\n')],{tool:'XeLaTeX'});
  assert.deepEqual(entries.map(d=>[d.message,d.line]),messages.map((s,i)=>[s,i+3]));
  assert.equal(entries[0].detail.trim(),parts[0].replace('\r\n','\n'));
});

test('deep project cycles terminate and distinguish a back edge from a dead end',()=>{
  const size=5000,files=new Map();
  for(let i=0;i<size;i++){
    const path=i+'.tex';
    files.set(path,{id:'f'+i,path,kind:'tex',draft:'\\input{'+((i+1)%size)+'}'});
  }
  const check=()=>projectDiagnostics(files.get('0.tex').draft,{files,path:'0.tex'}).map(d=>d.code);
  assert.deepEqual(check(),['circular-include']);
  files.get((size-1)+'.tex').draft='';
  assert.deepEqual(check(),[]);
});

test('only active undefined commands and environments appear alongside the trailing-text information',()=>{
  const source=raw`\documentclass{article}
\newcommand{\example}{\zomg}
\begin{document}
\iffalse\begin{never}\end{never}\zomg\else\badone\fi
\iftrue\bad@one\else\badother\fi
\string\zomg \noexpand\zomg \verb|\zomg|
\begin {activeunknown}X\end {activeunknown}
\end{document}\begin{never}\end{never}\zomg`;
  assert.deepEqual(collectSourceDiagnostics(source).map(d=>[d.code,source.slice(d.from,d.to)]),[
    ['unknown-command','\\badone'],['unknown-command','\\bad@one'],
    ['unknown-environment','\\begin {activeunknown}'],['unknown-environment','\\end {activeunknown}'],
    ['after-document','\\begin{never}\\end{never}\\zomg'],
  ]);
});

test('the complete source checker handles circular inputs and still resolves ordinary dependencies',()=>{
  const files=new Map([['main.tex',{id:'a',kind:'tex',path:'main.tex',draft:'\\input{main}'}]]);
  const check=()=>collectSourceDiagnostics(files.get('main.tex').draft,{project:{files,path:'main.tex'}}).map(d=>d.code);
  assert.deepEqual(check(),['circular-include']);
  files.get('main.tex').draft='\\input{part}\n\\custom';
  files.set('part.tex',{id:'b',kind:'tex',path:'part.tex',draft:'\\input{main}\n\\newcommand{\\custom}{abc}'});
  assert.deepEqual(check(),['circular-include']);
  files.get('part.tex').draft='\\newcommand{\\custom}{abc}';
  assert.deepEqual(check(),[]);
  files.get('part.tex').draft='\\usepackage{unknownpkg}';
  assert.deepEqual(check(),[]);
});

test('only the active document and its transitive inputs supply labels',()=>{
  const sources={
    'main.tex':'\\documentclass{article}\\input{one}\\label{same}\\ref{foreign}\\ref{shared}',
    'one.tex':'\\input two.tex\n\\ref{same}\\ref{foreign}',
    'two.tex':'\\label{shared}',
    'other.tex':'\\documentclass{article}\\label{same}\\label{foreign}',
  };
  const files=new Map(Object.entries(sources).map(([path,draft])=>[path,{path,draft,kind:'tex'}]));
  for(const path of ['main.tex','one.tex']){
    const source=sources[path];
    assert.deepEqual(projectDiagnostics(source,{path,files,mainPath:'main.tex'}).map(d=>
      [d.code,source.slice(d.from,d.to)]),[['undefined-reference','foreign']]);
  }
  assert.deepEqual(projectDiagnostics(sources['other.tex'],{path:'other.tex',files,mainPath:'main.tex'}),[]);
});
