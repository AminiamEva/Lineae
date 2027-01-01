import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@tiptap/pm/model';
import {importBlocks} from '../apps/web/src/editor/latex-codec.js';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {assignFootnoteMarks} from '../apps/web/latex/footnotes.mjs';

const attrs = (...keys) => Object.fromEntries(keys.map(key => [key,{default:null}]));
const schema = new Schema({nodes:{
  doc:{content:'block*',attrs:attrs('layoutPreamble')},
  text:{group:'inline'},
  heading:{group:'block',content:'inline*',attrs:attrs('level','command','numbered','label')},
  counterDirective:{group:'block',atom:true,attrs:attrs('latex')},
  mathBlock:{group:'block',atom:true,attrs:attrs('latex','delimiter','label')},
  theoremBlock:{group:'block',content:'block*',attrs:attrs('kind')},
  paragraph:{group:'block',content:'inline*'},
  footnote:{group:'inline',inline:true,atom:true,attrs:attrs('number','text')},
  label:{group:'inline',inline:true,atom:true,attrs:attrs('key')},
  orderedList:{group:'block',content:'block*',attrs:attrs('start','enumitem','listVariant')},
  bulletList:{group:'block',content:'block*'},
  listItem:{group:'block',content:'block*',attrs:attrs('itemLabel')},
}});
const tex = String.raw;
function numbers(preamble, body, cls='article'){
  const layoutPreamble = '\\documentclass{'+cls+'}\n'+preamble;
  const doc = schema.nodeFromJSON({type:'doc',attrs:{layoutPreamble},content:importBlocks(body)});
  return documentNumbers(doc).labels.map(label => label.number);
}
const equations = tex`\section{A}
\begin{equation}a\label{a}\end{equation}
\section{B}
\begin{equation}b\label{b}\end{equation}`;

test('counterwithout detaches a default heading reset',()=>{
  assert.deepEqual(numbers(tex`\counterwithout{subsection}{section}`,tex`\section{A}\subsection{B}\section{C}\subsection{D}\label{d}`),['2']);
});
test('depth changes replay relative to the last assignment',()=>{
  assert.deepEqual(numbers(tex`\setcounter{secnumdepth}{1}\addtocounter{secnumdepth}{1}`,tex`\section{A}\subsection{B}\label{b}`),['1.1']);
});
test('stepping resets descendants but arithmetic does not',()=>{
  for(const [command,number] of [[tex`\stepcounter{section}`,'2.1'],[tex`\refstepcounter{section}`,'2.1'],[tex`\addtocounter{section}{1}`,'2.2']]){
    assert.deepEqual(numbers(tex`\counterwithin{equation}{section}`,equations.replace(tex`\section{B}`,command)),['1.1',number]);
  }
  assert.deepEqual(numbers(tex`\setcounter{section}{3}\setcounter{subsection}{3}\stepcounter{section}`,tex`\subsection{A}\label{a}`),['4.1']);
});
test('ordinary enumerate references include outer ordinals and skip explicit labels',()=>{
  assert.deepEqual(numbers('',tex`\section{A}
\begin{enumerate}\item a\item[X] x\item b\label{b}\begin{enumerate}\item c\label{c}\item d\label{d}\end{enumerate}\label{outer}\end{enumerate}
\label{a} text`),['2','2a','2b','2','1']);
});
test('counter declarations inside definitions are inert',()=>{
  assert.deepEqual(numbers(tex`\newcommand{\later}{\setcounter{section}{6}\renewcommand{\thesection}{\Roman{section}}}`,tex`\section{A}\label{a}`),['1']);
});
test('only refstepcounter changes the current label',()=>{
  assert.deepEqual(numbers(tex`\newcounter{foo}`,tex`\section{A}\section{B}
\refstepcounter{foo}
\label{b} text
\stepcounter{foo}
\label{c} text`),['1','1']);
});
test('counterwithout removes only the named relation',()=>{
  assert.deepEqual(numbers(tex`\counterwithin{equation}{section}\counterwithout*{equation}{subsection}`,equations),['1.1','2.1']);
});
test('a starred heading retains the previous reference number',()=>{
  assert.deepEqual(numbers('',tex`\section{A}\section*{B}\label{b}`),['1']);
});
test('theorem labels do not leak out of the environment',()=>{
  assert.deepEqual(numbers(tex`\newtheorem{theorem}{Theorem}[section]`,tex`\section{A}
\begin{theorem}\label{t}x\end{theorem}
\label{s} text`),['1.1','1']);
});
test('empty heading formats still step the parent counter',()=>{
  assert.deepEqual(numbers(tex`\counterwithin{equation}{section}\renewcommand{\thesection}{}`,equations),['.1','.1']);
});
test('article and book have different thresholds for part numbers',()=>{
  const setup=tex`\setcounter{secnumdepth}{-1}`, body=tex`\part{A}\label{a}`;
  assert.deepEqual(numbers(setup,body),[null]);
  assert.deepEqual(numbers(setup,body,'book'),['I']);
});

function marks(layoutPreamble,body,config={}){
  const doc=schema.nodeFromJSON({type:'doc',attrs:{layoutPreamble},content:importBlocks(body)});
  const notes=documentNumbers(doc).footnotes;
  const entries=[];
  doc.descendants((node,pos)=>{
    if(node.type.name==='footnote')entries.push({...notes?.get(pos),explicit:node.attrs.number});
  });
  return assignFootnoteMarks(entries,config).map(note=>note.mark);
}
test('footnote counters honor chapter steps and explicit assignments',()=>{
  assert.deepEqual(marks(tex`\documentclass{report}`,tex`\chapter{A}A\footnote{One}\chapter*{B}B\footnote{Two}\chapter{C}C\footnote{Three}`),['1','2','1']);
  assert.deepEqual(marks(tex`\documentclass{article}\setcounter{footnote}{4}`,tex`A\footnote{One}
\setcounter{footnote}{8}
B\footnote{Two}`),['5','9']);
});
test('explicit footnotes use the same format without consuming a number',()=>{
  assert.deepEqual(marks('',tex`A\footnote[+3]{One}B\footnote[-2]{Two}C\footnote{Three}`),['3','-2','1']);
  assert.deepEqual(marks('',tex`A\footnote[3]{One}B\footnote{Two}`,{symbol:true}),['‡','*']);
  assert.deepEqual(marks(tex`\renewcommand{\thefootnote}{\roman{footnote}}`,tex`A\footnote{One}B\footnote[4]{Two}C\footnote{Three}`),['i','iv','ii']);
});

test('footnote comments disappear before math detection without changing escaped percent',async()=>{
  const {layoutFootnoteMath}=await import('../apps/web/src/editor/footnote-math.js');
  const entries=[{text:'Keep 50\\% % hidden $x$\r\n  continuation'}];
  assert.equal(layoutFootnoteMath(entries),null);
  assert.equal(entries[0].text,'Keep 50% continuation');
});
