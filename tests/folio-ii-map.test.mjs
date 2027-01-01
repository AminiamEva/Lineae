import assert from 'node:assert/strict';
import test from 'node:test';
import {Manuscript,caret,fields} from '../apps/web/folio/model.mjs';
import {textChange} from '../apps/web/folio/operations.mjs';
import {xeProbe,xeRanges} from '../apps/web/folio/xe-source.mjs';
import {listMarker} from '../apps/web/folio/lists.mjs';

const tex=String.raw;
const doc=(body,pre='')=>new Manuscript('\\documentclass{article}\n'+pre+'\n\\begin{document}\n'+body+'\n\\end{document}\n',{xe:true});
const content=m=>fields(m.doc).map(f=>m.source.slice(f.bodyFrom,f.bodyTo));
const runs=m=>m.doc.blocks.flatMap(b=>b.runs??[]);
const atoms=m=>xeRanges(m.source,m.doc).filter(r=>r.atom).map(r=>m.source.slice(r.start,r.end));
const grid=body=>doc('\\begin{tabular}{ll}'+body+'\\end{tabular}','\\usepackage{multirow}');
const equations=body=>doc(body,'\\usepackage{amsmath,amsfonts}');
function edit(m,word){
  const before=m.source,from=before.indexOf(word,m.doc.from)+1;
  assert.ok(from>m.doc.from);
  m.selection=caret(from);
  const op=textChange(m,null,'X');
  assert.ok(op&&m.apply(op.edits,op.next));
  const after=before.slice(0,from)+'X'+before.slice(from);
  assert.equal(m.source,after);
  m.history();
  assert.equal(m.source,before);
  assert.deepEqual(m.selection,caret(from));
  m.history(true);
  assert.equal(m.source,after);
}

test('A complete delimited verb has both observation endpoints',()=>{
  const m=doc(tex`A \verb|a $| Tail.`);
  assert.deepEqual(atoms(m),['\\verb|a $|']);
  edit(m,'Tail');
});
test('A percent encoded nolinkurl keeps its following prose',()=>{
  const m=doc(tex`A \nolinkurl{url%20here} Tail.`,'\\usepackage{hyperref}');
  assert.deepEqual(atoms(m),['\\nolinkurl{url%20here}']);
  edit(m,'Tail');
});
test('An explicit footnote marker owns its optional number but no succeeding group',()=>{
  const m=doc(tex`A \footnotemark[2]{\bfseries Tail}`);
  assert.deepEqual(atoms(m),['\\footnotemark[2]']);
  edit(m,'Tail');
});
test('A hyperref link label is editable without replacing the internal target',()=>{
  const m=doc(tex`A \hyperref[sec:x]{Link} Tail.`,'\\usepackage{hyperref}');
  assert.ok(runs(m).some(r=>r.text==='Link'&&r.scopes.some(s=>s.internalLink)));
  edit(m,'Link');
  const dynamic=doc(tex`A \hyperref[\target]{Link} B.`,'\\usepackage{hyperref}');
  assert.ok(!runs(dynamic).some(r=>r.scopes?.some(s=>s.internalLink)));
});
test('The math environment stays inline with both neighbouring words',()=>{
  const m=doc(tex`A \begin{math}a+b\end{math} Tail.`);
  assert.equal(m.doc.blocks.length,1);
  const math=runs(m).find(r=>r.type==='math');
  assert.equal(m.source.slice(math.bodyFrom,math.bodyTo),'a+b');
  assert.equal(math.display,false);
  edit(m,'Tail');
  const unclosed=doc(tex`A \begin{math}a+b`);
  assert.ok(!runs(unclosed).some(r=>r.type==='math'));
});
test('Escaped percent and ampersand do not make a text macro unsafe',()=>{
  const m=doc(tex`A \badge{Word} End.`,tex`\newcommand{\badge}[1]{#1\% \&}`);
  assert.equal(content(m).at(-1),'Word');
  edit(m,'Word');
  const unsafe=doc(tex`\badge{Word}`,tex`\newcommand{\badge}[1]{$#1$}`);
  assert.ok(!fields(unsafe.doc).some(f=>f.argument));
});
test('A robust command exposes the single printed argument without its prefix',()=>{
  const m=doc(tex`\badge{Word}`,tex`\DeclareRobustCommand{\badge}[1]{Hello #1}`);
  assert.equal(content(m).at(-1),'Word');
  edit(m,'Word');
  const twice=doc(tex`\badge{Word}`,tex`\DeclareRobustCommand{\badge}[1]{#1#1}`);
  assert.ok(!fields(twice.doc).some(f=>f.argument));
});
test('Xparse switches and paired options stay outside the mandatory text slot',()=>{
  const m=doc(tex`A \badge*(Zone){Word} End.`,tex`\NewDocumentCommand{\badge}{s d() m}{Hello #3}`);
  assert.deepEqual(atoms(m),['\\badge*(Zone){Word}']);
  assert.equal(content(m).at(-1),'Word');
  edit(m,'Word');
  const other=doc(tex`\badge{Word}`,tex`\NewDocumentCommand{\badge}{s d() m}{Hello #3}`);
  assert.equal(content(other).at(-1),'Word');
  for(const [spec,suffix] of [['s','*'],['o','[Zone]'],['d()','(Zone)'],['r<>','<Zone>']]){
    const command='\\badge{Word}'+suffix;
    const tail=doc('A '+command+' B.','\\NewDocumentCommand{\\badge}{m '+spec+'}{Hi #1}');
    assert.deepEqual(atoms(tail),[command]);
    assert.equal(content(tail).at(-1),'Word');
    edit(tail,'Word');
  }
});
test('A later let assignment invalidates stale text and math shortcuts',()=>{
  const m=doc(tex`A \badge{Word} $x$.`,tex`\newcommand{\badge}[1]{\textbf{#1}}\let\badge\emph
\newcommand{\mymath}[1]{\mathbf{#1}}\let\mymath\mathit`);
  assert.ok(!runs(m).some(r=>r.marks?.includes('bold')));
  assert.ok(!runs(m).find(r=>r.type==='math').macros.mymath);
  const active=doc(tex`\badge{Word}`,tex`\let\badge\emph\renewcommand{\badge}[1]{\textbf{#1}}`);
  assert.deepEqual(runs(active)[0].marks,['bold']);
});
test('An ignored providecommand cannot clear an existing reversible style',()=>{
  const m=doc(tex`\badge{Word}`,tex`\newcommand{\badge}[1]{\textbf{#1}}\providecommand{\badge}[1]{\textit{#1}}`);
  assert.deepEqual(runs(m)[0].marks,['bold']);
  edit(m,'Word');
});
test('An unbraced formatting operand cannot consume an argument marker',()=>{
  const m=doc(tex`A \firstbold{Word} Tail.`,tex`\newcommand{\firstbold}[1]{\textbf#1}`);
  assert.deepEqual(fields(m.doc).filter(f=>f.argument),[]);
  assert.ok(xeProbe(m.source,m.doc).includes('\\firstbold{Word}'));
  edit(m,'Tail');
  const pending=doc(tex`A \firstbold Word`,tex`\newcommand{\firstbold}{\textbf}`);
  assert.deepEqual(atoms(pending),[]);
});
test('A zero argument text macro owns its swallowed line ending',()=>{
  const m=doc('A \\badge\r\n  Word Tail.',tex`\newcommand{\badge}{Badge}`);
  assert.deepEqual(atoms(m),['\\badge\r\n  ']);
  edit(m,'Word');
  const next=doc('A \\badge\n\nWord',tex`\newcommand{\badge}{Badge}`);
  assert.equal(next.doc.blocks.length,2);
});
test('A mid paragraph font switch does not gain a printed separator in the probe',()=>{
  const m=doc(tex`A \normalfont Word Tail.`);
  assert.deepEqual(atoms(m),['\\normalfont ']);
  assert.ok(!runs(m).some(r=>r.text===' '&&m.source[r.from-1]==='t'));
  edit(m,'Word');
});
test('Spaces before environment names preserve the paired wrapper',()=>{
  const m=doc(tex`\begin {quote}Word\end {quote}`);
  assert.equal(m.doc.blocks[0].wrapper,'quote');
  assert.deepEqual(content(m),['Word']);
  edit(m,'Word');
});
test('Equation arrays retain the relation column and exclude row metadata',()=>{
  const m=equations(tex`\begin{eqnarray}a&=&x\nonumber\\ b&=&y\end{eqnarray}`);
  assert.deepEqual(content(m),['a','=','x','b','=','y']);
  assert.ok(m.doc.blocks.every(b=>b.aligned));
});
test('A split equation owns cells inside the parent label and delimiters',()=>{
  const m=equations(tex`\begin{equation}\label{eq:one}\begin{split}a&=x\\b&=y\end{split}\end{equation}`);
  assert.deepEqual(content(m),['a','=x','b','=y']);
  assert.ok(m.doc.blocks.every(b=>b.aligned&&b.container.parent.name==='equation'));
  assert.equal(equations(tex`\begin{split}a&=x\end{split}`).doc.blocks[0].type,'raw');
});
test('An extended alignat omits its pair count from the math fields',()=>{
  const m=equations(tex`\begin{xalignat}{2}u&=w&v&=w\end{xalignat}`);
  assert.deepEqual(content(m),['u','=w','v','=w']);
  assert.equal(equations(tex`\begin{xalignat}{n}a&=x\end{xalignat}`).doc.blocks[0].type,'raw');
});
test('A thin spaced operator retains its limit placement in MathLive',()=>{
  const m=doc(tex`$\argminimum_x f(x)$`,tex`\usepackage{amsmath}\DeclareMathOperator*{\argminimum}{arg\,min}`);
  assert.equal(runs(m)[0].macros.argminimum?.def,'\\operatorname*{arg\\,min}');
  const unsupported=doc(tex`$\mystery_x$`,tex`\DeclareMathOperator{\mystery}{\unknown}`);
  assert.equal(runs(unsupported)[0].macros.mystery,undefined);
});
test('A single letter math alphabet constant accepts TeX token syntax',()=>{
  const m=doc(tex`$\RR$`,tex`\usepackage{amsfonts}\newcommand{\RR}{\mathbb R}`);
  assert.equal(runs(m)[0].macros.RR?.def,'\\mathbb{R}');
  assert.ok(m.source.includes('\\mathbb R'));
  const n=doc(tex`$\RR$`,tex`\newcommand{\RR}{\mathbb RR}`);
  assert.equal(runs(n)[0].macros.RR,undefined);
});
test('A fixed width tabular star separates table width from column text',()=>{
  const m=doc(tex`\begin{tabular*}{8cm}[t]{ll}Cell&B\end{tabular*}`);
  assert.equal(m.doc.blocks[0].columns,'ll');
  assert.deepEqual(content(m),['Cell','B']);
  edit(m,'Cell');
});
test('A commented column preamble retains the following column offset',()=>{
  const m=doc(tex`\begin{tabular}{l% between
l}A&Cell\end{tabular}`);
  assert.deepEqual(content(m),['A','Cell']);
  assert.equal(m.doc.blocks[0].columnRanges[1].from,m.source.indexOf('l}A&'));
  assert.ok(m.doc.blocks[0].fixedGrid);
  edit(m,'Cell');
});
test('A merged row inside a merged column edits only the inner payload',()=>{
  const m=grid(tex`\multicolumn{2}{c}{\multirow{2}{*}{Merged}}\\ &`);
  assert.equal(content(m)[0],'Merged');
  assert.ok(m.doc.blocks[0].fixedGrid);
  edit(m,'Merged');
});
test('A primitive alignment break ends the current table row',()=>{
  const m=grid(tex`A&B\cr Cell&D`);
  assert.deepEqual(content(m),['A','B','Cell','D']);
  assert.ok(m.doc.blocks[0].fixedGrid);
  edit(m,'Cell');
});
test('A noalign group precedes the next cell observation',()=>{
  const m=grid(tex`A&B\\\noalign{\smallskip} Cell&D`);
  assert.deepEqual(content(m),['A','B','Cell','D']);
  assert.ok(xeProbe(m.source,m.doc).includes('\\noalign{\\smallskip} \\special'));
  edit(m,'Cell');
  assert.ok(m.doc.blocks[0].fixedGrid);
});
test('Ragged rows retain authored cells without creating writable padding',()=>{
  const m=grid(tex`A&B\\Cell`);
  assert.deepEqual(content(m),['A','B','Cell']);
  assert.ok(m.doc.blocks[0].fixedGrid);
  edit(m,'Cell');
  assert.equal(grid('A&B&C').doc.blocks[0].type,'raw');
});
test('A font size prefix in a float does not obscure its enclosed table',()=>{
  const m=doc(tex`\begin{table}\small \begin{tabular}{l}Cell\end{tabular}\caption{Caption}\end{table}`);
  assert.equal(m.doc.blocks[0].type,'table');
  assert.ok(m.doc.blocks[0].caption);
  edit(m,'Cell');
});
test('A nested enumerate counter belongs to the matching numbered level',()=>{
  const m=doc(tex`\begin{enumerate}\item Alpha\begin{enumerate}\setcounter {enumii}{ 2 }\item Beta\end{enumerate}\end{enumerate}`);
  assert.deepEqual(content(m),['Alpha','Beta']);
  assert.equal(listMarker(m.doc.blocks[0].items[1]),'(c)');
  edit(m,'Beta');
  const wrong=doc(tex`\begin{enumerate}\setcounter{enumii}{2}\item Word\end{enumerate}`);
  assert.equal(wrong.doc.blocks[0].type,'raw');
});
test('Local list spacing stays outside the first item',()=>{
  const m=doc(tex`\begin{itemize}\setlength{\itemsep}{0pt}\item Alpha\end{itemize}`);
  assert.deepEqual(content(m),['Alpha']);
  assert.ok(m.doc.blocks[0].items[0].group.options);
  edit(m,'Alpha');
  const unknown=doc(tex`\begin{itemize}\custom{X}\item Alpha\end{itemize}`);
  assert.equal(unknown.doc.blocks[0].type,'raw');
});
test('Description nesting does not increment the itemize bullet counter',()=>{
  const m=doc(tex`\begin{description}\item[Word] Alpha\begin{itemize}\item Beta\end{itemize}\end{description}`);
  const sub=m.doc.blocks[0].items[1];
  assert.equal(sub.depth,1);
  assert.equal(listMarker(sub),'•');
  edit(m,'Beta');
});
