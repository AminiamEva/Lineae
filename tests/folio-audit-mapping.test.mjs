import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from '../apps/web/folio/parse.mjs';
import {Manuscript,caret,fields,inside} from '../apps/web/folio/model.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';
import {xeRanges,xeProbe,xeEntryProbe,xeBlank} from '../apps/web/folio/xe-source.mjs';

const tex=String.raw;
const file=(body,preamble='')=>'\\documentclass{article}\n'+preamble+'\n\\begin{document}\n'+body+'\n\\end{document}\n';
const manuscript=(body,preamble)=>new Manuscript(file(body,preamble),{xe:true});
const parts=m=>fields(m.doc).map(p=>m.source.slice(p.bodyFrom,p.bodyTo));
const runs=m=>m.doc.blocks.flatMap(b=>b.runs??[]);
const visible=m=>runs(m).map(r=>r.text??'').join('');
const alignment=body=>manuscript('\\begin{align}'+body+'\\end{align}','\\usepackage{amsmath}');
const grid=body=>manuscript('\\begin{tabular}{l}'+body+'\\end{tabular}','\\usepackage{booktabs,multirow}');
function typeInside(m,word){
  const original=m.source,at=original.indexOf(word)+1;
  m.selection=caret(at);
  const op=textChange(m,null,'X');
  assert.ok(op&&m.apply(op.edits,op.next));
  const after=original.slice(0,at)+'X'+original.slice(at);
  assert.equal(m.source,after);
  m.history();
  assert.equal(m.source,original);
  assert.deepEqual(m.selection,caret(at));
  m.history(true);
  assert.equal(m.source,after);
}
test('Starred AMS row breaks keep their spacing outside the next expression',()=>{
  assert.deepEqual(parts(alignment(tex`a&=x\\*[2pt] b&=y`)),['a','=x','b','=y']);
});
test('A spaced alignat pair count preserves the alignment cells',()=>{
  const m=manuscript(tex`\begin{alignat}{ 2 }a&=b&c&=d\end{alignat}`,'\\usepackage{amsmath}');
  assert.deepEqual(parts(m),['a','=b','c','=d']);
});
test('Page break penalties in AMS math stay outside the editable formula',()=>{
  assert.deepEqual(parts(alignment(tex`a&=x\displaybreak[0]\\b&=y`)),['a','=x','b','=y']);
});
test('Replacing math cannot erase a label embedded in an expression',()=>{
  const m=alignment(tex`a&=x\label{eq:x}+z\\b&=y`);
  assert.deepEqual(parts(m),['a','=x','+z','b','=y']);
  const eq=manuscript(tex`\begin{equation}a\label{eq:a}+1\end{equation}`);
  assert.ok(!eq.doc.blocks.some(b=>b.type==='math'&&eq.source.slice(b.bodyFrom,b.bodyTo).includes('label')));
});
test('Intertext ends before the following grouped expression',()=>{
  const m=alignment(tex`a&=x\\\intertext{between}{b}&=y`);
  assert.deepEqual(parts(m),['a','=x','between','{b}','=y']);
  typeInside(m,'between');
});
test('Tabularx placement after the width preserves the actual column declaration',()=>{
  const m=manuscript(tex`\begin{tabularx}{8cm}[t]{lX}A&B\end{tabularx}`,'\\usepackage{tabularx}');
  assert.equal(m.doc.blocks[0].columns,'lX');
  assert.deepEqual(parts(m),['A','B']);
});
test('Booktabs line weights do not become cell text or create an extra row',()=>{
  const m=grid(tex`\toprule[2pt] A\\\bottomrule[2pt]`);
  assert.deepEqual(parts(m),['A']);
  assert.equal(m.doc.blocks[0].rows.length,1);
  const {from,to}=m.doc.blocks[0].dividers[0][0];
  assert.equal(m.source.slice(from,to),'\\toprule[2pt]');
});
test('Trimmed partial rules protect the columns they span',()=>{
  const m=grid(tex`A\\\cmidrule[1pt](lr){1-1} C`);
  assert.ok(m.doc.blocks[0].hasCline);
  assert.deepEqual(parts(m),['A','C']);
});
test('Booktabs vertical row spacing is outside the first cell observation',()=>{
  const m=grid(tex`A\\\addlinespace[2pt] Cell`);
  assert.deepEqual(parts(m),['A','Cell']);
  assert.match(xeProbe(m.source,m.doc),/\\addlinespace\[2pt\] \\special/);
  typeInside(m,'Cell');
});
test('Positioned multirow cells edit only the payload and lock row structure',()=>{
  const m=grid(tex`\multirow[t]{2}[1]{*}[2pt]{Cell}\\ \\`);
  assert.ok(m.doc.blocks[0].fixedGrid);
  assert.equal(parts(m)[0],'Cell');
  assert.ok(grid(tex`A\\\multirow{-2}{*}{Cell}`).doc.blocks[0].fixedGrid);
  typeInside(m,'Cell');
});
test('Two column floats retain the image command and editable caption',()=>{
  const m=manuscript(tex`\begin{figure*}[t]\includegraphics{fig.png}\caption{Caption}\end{figure*}`);
  assert.equal(m.doc.blocks[0].path,'fig.png');
  assert.equal(xeRanges(m.source,m.doc)[0].start,m.source.indexOf('\\includegraphics'));
  typeInside(m,'Caption');
});
test('Whitespace before a section star does not turn its title into raw source',()=>{
  const m=manuscript(tex`\section *{Title}`);
  assert.equal(m.doc.blocks[0].starred,true);
  assert.deepEqual(parts(m),['Title']);
});
test('Spaces before a verb delimiter cannot make a literal dollar consume following text',()=>{
  const m=manuscript(tex`A \verb !a $ b! Tail.`);
  assert.ok(visible(m).endsWith(' Tail.'));
  typeInside(m,'Tail.');
});
test('Link options preserve a percent encoded URL without swallowing the line',()=>{
  const m=manuscript(tex`A \href[page=2]{file%20name.pdf}{Link} Tail.`,'\\usepackage{hyperref}');
  assert.ok(visible(m).endsWith(' Tail.'));
  typeInside(m,'Link');
});
function editBox(m){
  const from=m.source.indexOf('Word'),to=from+4;
  const {part,run}=inside(m.doc,from+1);
  assert.deepEqual([run.from,run.to,run.text],[from,to,'Word']);
  assert.ok(xeRanges(m.source,m.doc).some(r=>r.part===part&&r.start<=from&&r.end>=to&&!r.atom));
  // Neither the control word nor its dimensions are text insertion sites.
  for(let at=m.source.indexOf('\\',m.doc.from)+1;at<from;at++){
    m.selection=caret(at);
    assert.equal(textChange(m,null,'X'),undefined,m.source.slice(at,from));
  }
  typeInside(m,'Word');
}
test('Explicit raisebox height and depth stay separate from its editable text',()=>{
  editBox(manuscript(tex`A \raisebox{1pt}[2pt][3pt]{Word} B`));
});
test('Aligned makebox keeps its position and width when editing the contents',()=>{
  editBox(manuscript(tex`A \makebox[2em][c]{Word} B`));
});
test('Aspect preserving resizebox accepts automatic width and explicit height',()=>{
  editBox(manuscript(tex`A \resizebox{!}{8pt}{Word} B`,'\\usepackage{graphicx}'));
});
test('Emphasis toggles italic off inside italic text',()=>{
  const m=manuscript(tex`\textit{Outer \emph{Inner}}`);
  assert.deepEqual(runs(m).find(r=>r.text==='Inner').marks,[]);
});
test('Text shape resets preserve unrelated outer styles in Xe',()=>{
  const m=manuscript(tex`\textbf{Outer \textup{Inner}}`);
  assert.deepEqual(runs(m).find(r=>r.text==='Inner')?.marks,['bold']);
});
test('Font declarations directly followed by a control word remain editable',()=>{
  const m=manuscript(tex`{\bfseries\textit{Word}}`);
  assert.deepEqual(runs(m).find(r=>r.text==='Word')?.marks,['bold','italic']);
  typeInside(m,'Word');
});
test('Control word separators do not become extra visible spaces',()=>{
  const m=manuscript(tex`\LaTeX word \quad Next.`);
  assert.equal(visible(m),'LaTeXword  Next.');
  assert.equal(visible(manuscript(tex`\LaTeX{} word`)),'LaTeX word');
});
test('An include only document is not blank and must not gain a synthetic line',()=>{
  const m=manuscript('\\input{chapter}');
  assert.equal(xeBlank(m.source,m.doc),m.source);
  assert.equal(xeProbe(m.source,m.doc),null);
});
test('A captured environment cannot expose a discarded body as editable prose',()=>{
  const m=manuscript(tex`\begin{hidden}secret\end{hidden}`,tex`\usepackage{environ}\NewEnviron{hidden}{}`);
  assert.equal(m.doc.blocks[0].type,'raw');
  assert.equal(xeRanges(m.source,m.doc).length,0);
});
test('An overridden section command does not grant heading edits to repeated content',()=>{
  const m=manuscript(tex`\section{Double}`,tex`\renewcommand{\section}[1]{#1#1}`);
  assert.equal(m.doc.blocks[0].type,'raw');
  const n=manuscript(tex`\section{Title}`,tex`\renewcommand{\section}[1]{\textbf{#1}}`);
  assert.equal(n.doc.blocks[0].type,'paragraph');
  assert.deepEqual(runs(n)[0].marks,['bold']);
});
test('A normal path beginning with Lnx does not suppress all Xe observations',()=>{
  const m=manuscript('A folder/LnxFiles and ordinary text.');
  assert.ok(xeProbe(m.source,m.doc));
  assert.ok(xeEntryProbe(m.source));
  assert.equal(xeProbe(file('Conflicting /Lnx0A')),null);
});
test('Xe starts paragraph columns in horizontal mode before obtaining the cell baseline',()=>{
  const m=manuscript(tex`\begin{tabularx}{8cm}{lp{2cm}X}A&B&C\end{tabularx}`,'\\usepackage{tabularx}');
  const probe=xeProbe(m.source,m.doc).replace(/\\special\{pdf:content \/Lnx(\d+[AB])[^}]+\}/g,'<$1>');
  assert.ok(probe.includes('<0A>A<0B>&\\leavevmode<1A>B<1B>&\\leavevmode<2A>C<2B>'));
});
test('A literal escaped hash is not a reference to a numbered macro argument',()=>{
  const m=manuscript(tex`\numbered{Discarded}`,tex`\newcommand{\numbered}[1]{\#1}`);
  assert.equal(m.doc.blocks[0].type,'raw');
  const n=manuscript(tex`\numbered{Printed}`,tex`\newcommand{\numbered}[1]{\#1 #1}`);
  assert.equal(parts(n).at(-1),'Printed');
  typeInside(n,'Printed');
});
test('An xparse default containing the letter b does not capture a normal environment body',()=>{
  const source=file(tex`\begin{note}Visible\end{note}`,tex`\NewDocumentEnvironment{note}{O{blue}}{}{}`);
  const native=parse(source);
  assert.equal(native.blocks[0].prose?.[0]?.runs[0].text,'Visible');
  assert.equal(visible(new Manuscript(source,{xe:true})),'Visible');
});
test('An environment capturing the body cannot inherit a built-in paragraph editor',()=>{
  const m=manuscript(tex`\begin{quote}Discarded\end{quote}`,tex`\RenewDocumentEnvironment{quote}{+b}{}{}`);
  assert.equal(m.doc.blocks[0].type,'raw');
  assert.equal(xeRanges(m.source,m.doc).length,0);
});
test('An inactive document environment cannot replace the active manuscript',()=>{
  const m=manuscript('Real.',tex`\iffalse\begin{document}Suppressed.\end{document}\fi`);
  assert.deepEqual(parts(m),['Real.']);
  assert.equal(m.doc.from,m.source.lastIndexOf('\\begin{document}')+'\\begin{document}'.length);
  typeInside(m,'Real.');
});
