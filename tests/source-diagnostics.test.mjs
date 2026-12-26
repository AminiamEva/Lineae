import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sourceDiagnostics,collectSourceDiagnostics} from '../apps/web/src/editor/source-diagnostics.mjs';
import {projectDiagnostics} from '../apps/web/src/editor/project-diagnostics.mjs';
import {exportPreamble} from '../apps/web/latex/packages.mjs';

test('slashed needs an explicit provider even with unicode-math',()=>{
  const start='\\documentclass{article}\n\\usepackage{unicode-math}\n\\begin{document}\n';
  const body='% \\slashed{a}\n$\\slashed{p}+\\mathbb{R}$\n',end='\\end{document}';
  const source=start+body+end;
  const warnings=sourceDiagnostics(source).filter(d=>d.packageName==='slashed');
  assert.deepEqual(warnings.map(d=>d.from),[source.lastIndexOf('\\slashed')]);
  const exported=exportPreamble({start,eol:'\n'},body);
  assert.equal(exported,start.replace('\\begin','\\usepackage{slashed}\n\\begin'));
  assert.equal(exportPreamble({start:exported,eol:'\n'},body),exported);
  assert.equal(exportPreamble({start,eol:'\n'},'\\def\\slashed#1{#1}\n'+body),start);
});

test('math alphabet warnings point at actual uses and agree with exported providers',()=>{
  const start='\\documentclass{article}\r\n\\begin{document}\r\n';
  const body='% \\mathbb{A}\r\n\\verb|\\mathscr{B}| $\\mathbb{R}$ \\[\\mathscr{F}\\]\r\n';
  const end='\\end{document}';
  const source=start+body+end;
  assert.deepEqual(sourceDiagnostics(source).map(d=>source.slice(d.from,d.to)),['\\mathbb','\\mathscr']);
  const exported=exportPreamble({start,eol:'\r\n'},body);
  assert.equal(exported,start.replace('\\begin','\\usepackage{amsfonts}\r\n\\usepackage{mathrsfs}\r\n\\begin'));
  assert.deepEqual(sourceDiagnostics(exported+body+end),[]);
  for(const provider of ['\\usepackage{amssymb,mathrsfs}','\\usepackage{unicode-math}',
    '\\usepackage[bb=ams,scr=rsfs]{mathalpha}','\\newcommand{\\mathbb}[1]{#1}\\newcommand{\\mathscr}[1]{#1}']){
    const preamble=start.replace('\\begin',provider+'\r\n\\begin');
    assert.equal(exportPreamble({start:preamble,eol:'\r\n'},body),preamble);
  }
  assert.deepEqual(sourceDiagnostics(start+'% \\mathbb{A}\n\\verb|\\mathscr{B}|'+end),[]);
});

test('opaque math environments report warnings at their opener in both LF and CRLF',()=>{
  const fixture=readFileSync(new URL('./native-math/fixtures/xelatex-source-fallback.tex',import.meta.url),'utf8');
  for(const separator of ['\n','\r\n']){
    const source=fixture.replace(/\r?\n/g,separator);
    const diagnostics=sourceDiagnostics(source);
    assert.deepEqual(diagnostics.map(({environment})=>environment),['psmallmatrix','subarray','CD','mymatrix']);
    for(const entry of diagnostics){
      assert.equal(entry.severity,'warning');
      assert.equal(source.slice(entry.from,entry.to),'\\begin{'+entry.environment+'}');
    }
    assert.match(diagnostics[2].detail,/\\rightarrow/);
  }
});

test('diagnostics skip comments, literal source, definitions, and supported environments',()=>{
  const source=[
    '\\newenvironment{example}{\\begin{CD}}{\\end{CD}}',
    '\\begin{document}', '% \\begin{CD}', '\\verb|\\begin{mymatrix}|',
    '\\begin{verbatim}', '\\begin{psmallmatrix}', '\\end{verbatim}',
    '\\[\\begin{pmatrix}a\\end{pmatrix}\\]',
    '\\end{document}', '\\begin{CD}',
  ].join('\n');
  assert.deepEqual(sourceDiagnostics(source),[]);
});

test('\\newcommand definitions containing environments raise an interactive-editing warning',()=>{
  const definition=String.raw`\newcommand{\pairfig}[5]{%
\begin{figure}[H]
\centering
\caption{#2}
\label{#1}
\end{figure}}`;
  const source=['\\documentclass{article}',definition,'\\begin{document}','\\pairfig{a}{b}{c}{d}{e}','\\end{document}'].join('\n');
  const diagnostics=sourceDiagnostics(source);
  assert.equal(diagnostics.length,1);
  const [warning]=diagnostics;
  assert.equal(warning.severity,'warning');
  assert.equal(warning.code,'macro-defined-environment');
  assert.equal(warning.macro,'pairfig');
  assert.equal(source.slice(warning.from,warning.to),definition);
  assert.match(warning.message,/defines an environment/);
  assert.match(warning.detail,/interactive editing/);
  assert.match(warning.detailZh,/交互式编辑/);
  assert.deepEqual(sourceDiagnostics('\\newcommand{\\plain}[1]{#1}\n'),[]);
});

test('paragraph spacing is a dismissible suggestion in the same diagnostics stream as warnings',()=>{
  const spacer='\\vspace{2\\baselineskip}';
  const source=['\\begin{document}', '% '+spacer, 'A', '', spacer, '', 'B',
    '\\[\\begin{CD}A\\end{CD}\\]', '\\end{document}'].join('\r\n');
  const diagnostics=sourceDiagnostics(source);
  assert.deepEqual(diagnostics.map(entry=>entry.severity),['suggestion','warning']);
  assert.equal(source.slice(diagnostics[0].from,diagnostics[0].to),spacer);
  assert.deepEqual(sourceDiagnostics(source,{suggestions:false}),[diagnostics[1]]);
});

test('project diagnostics stay silent without a project and report missing files when the project is known',()=>{
  const source='\\input{chapters/intro}\nSee \\ref{sec:missing}.\n';
  assert.deepEqual(projectDiagnostics(source),[]);
  assert.equal(collectSourceDiagnostics(source).some(entry=>entry.code==='missing-resource'),false);
  const files=new Map([['main.tex',{path:'main.tex',kind:'tex',draft:source}]]);
  const entries=projectDiagnostics(source,{path:'main.tex',files});
  assert.deepEqual(entries.map(entry=>entry.code),['missing-resource','undefined-reference']);
  assert.equal(source.slice(entries[0].from,entries[0].to),'chapters/intro');
});

test('package, engine, and circular include diagnostics stay high confidence',()=>{
  const duplicate='\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{amsmath}\n\\begin{document}\nX\n\\end{document}\n';
  assert.equal(sourceDiagnostics(duplicate).some(entry=>entry.code==='duplicate-package'),true);
  const clash='\\documentclass{article}\n\\usepackage[draft]{graphicx}\n\\usepackage[final]{graphicx}\n\\begin{document}\nX\n\\end{document}\n';
  assert.equal(sourceDiagnostics(clash).some(entry=>entry.code==='package-option-clash'),true);
  const unicode='\\documentclass{article}\n\\usepackage{fontspec}\n\\begin{document}\nX\n\\end{document}\n';
  assert.equal(sourceDiagnostics(unicode,{engine:'pdflatex'}).some(entry=>entry.code==='engine-package'),true);
  assert.equal(sourceDiagnostics(unicode,{engine:'xelatex'}).some(entry=>entry.code==='engine-package'),false);
  const cycleMain='\\documentclass{article}\n\\begin{document}\n\\input{child}\n\\end{document}\n';
  const cycleChild='\\input{main}\n';
  const files=new Map([
    ['main.tex',{path:'main.tex',kind:'tex',draft:cycleMain}],
    ['child.tex',{path:'child.tex',kind:'tex',draft:cycleChild}],
  ]);
  assert.equal(projectDiagnostics(cycleMain,{path:'main.tex',files}).some(entry=>entry.code==='circular-include'),true);
});

test('unknown commands are reported only when the class and packages are fully known',()=>{
  const known='\\documentclass{article}\n\\begin{document}\n\\section{A}\n\\end{document}\n';
  assert.equal(collectSourceDiagnostics(known).some(entry=>entry.code==='unknown-command'),false);
  const unknown='\\documentclass{article}\n\\begin{document}\n\\sectoin{A}\n\\end{document}\n';
  const hit=collectSourceDiagnostics(unknown).find(entry=>entry.code==='unknown-command');
  assert.equal(unknown.slice(hit.from,hit.to),'\\sectoin');
  const custom='\\documentclass{article}\n\\newcommand{\\hello}{Hi}\n\\begin{document}\n\\hello\n\\end{document}\n';
  assert.equal(collectSourceDiagnostics(custom).some(entry=>entry.code==='unknown-command'),false);
  const packaged='\\documentclass{article}\n\\usepackage{tikz}\n\\begin{document}\n\\tikzfoo\n\\end{document}\n';
  assert.equal(collectSourceDiagnostics(packaged).some(entry=>entry.code==='unknown-command'),false);
  const ams='\\documentclass{article}\n\\usepackage{amssymb}\n\\begin{document}\n$\\mathbb{R}$\n\\end{document}\n';
  assert.equal(collectSourceDiagnostics(ams).some(entry=>entry.code==='unknown-command'),false);
  const defined='\\documentclass{article}\n\\newcommand{\\foo}{\\notacommand}\n\\begin{document}\nHi\n\\end{document}\n';
  assert.equal(collectSourceDiagnostics(defined).some(entry=>entry.code==='unknown-command'),false);
  const booktabs='\\documentclass{article}\n\\begin{document}\n\\toprule\n\\end{document}\n';
  assert.equal(collectSourceDiagnostics(booktabs).some(entry=>entry.code==='unknown-command'),true);
  const ruled='\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\n\\toprule\n\\end{document}\n';
  assert.equal(collectSourceDiagnostics(ruled).some(entry=>entry.code==='unknown-command'),false);
  const expl='\\documentclass{article}\n\\begin{document}\n\\ExplSyntaxOn\n\\foo:n\n\\ExplSyntaxOff\n\\end{document}\n';
  assert.equal(collectSourceDiagnostics(expl).some(entry=>entry.code==='unknown-command'),false);
});

test('list length registers and newlength definitions are known commands',()=>{
  const list=String.raw`\documentclass{article}
\newlength{\mygap}
\begin{document}
\begin{enumerate}
\setlength{\itemsep}{0.9em}
\addtolength{\parsep}{1pt}
\setlength{\topsep}{\mygap}
\setlength{\leftmargin}{2em}
\setlength{\rightmargin}{1em}
\setlength{\listparindent}{1em}
\setlength{\labelwidth}{2em}
\setlength{\labelsep}{0.5em}
\setlength{\itemindent}{1em}
\setlength{\partopsep}{2pt}
\setlength{\parskip}{3pt}
\item A
\end{enumerate}
\end{document}
`;
  assert.equal(collectSourceDiagnostics(list).some(entry=>entry.code==='unknown-command'),false);
  const missing=String.raw`\documentclass{article}
\begin{document}
\setlength{\notaregister}{1em}
\end{document}
`;
  assert.equal(collectSourceDiagnostics(missing).some(entry=>entry.code==='unknown-command'),true);
});

test('table and matrix column counts flag only reliable mismatches',()=>{
  const extra='\\begin{tabular}{ll}\nA & B & C\\\\\n\\end{tabular}\n';
  assert.equal(collectSourceDiagnostics(extra).some(entry=>entry.code==='extra-alignment-tab'),true);
  const ok='\\begin{tabular}{ll}\nA & B\\\\\nC & D\\\\\n\\end{tabular}\n';
  assert.equal(collectSourceDiagnostics(ok).some(entry=>entry.code==='extra-alignment-tab'),false);
  const multi='\\begin{tabular}{ll}\n\\multicolumn{2}{c}{A}\\\\\n\\end{tabular}\n';
  assert.equal(collectSourceDiagnostics(multi).some(entry=>entry.code==='extra-alignment-tab'),false);
  const matrix='\\begin{pmatrix}\na & b\\\\\nc\n\\end{pmatrix}\n';
  assert.equal(collectSourceDiagnostics(matrix).some(entry=>entry.code==='matrix-column-mismatch'),true);
  const custom='\\newcolumntype{L}{l}\n\\begin{tabular}{LL}\nA & B & C\\\\\n\\end{tabular}\n';
  assert.equal(collectSourceDiagnostics(custom).some(entry=>entry.code==='extra-alignment-tab'),false);
});
