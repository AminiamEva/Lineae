import test from 'node:test';
import assert from 'node:assert/strict';
import {fontspecDeclarations,mathFontDeclaration,mathArrayRegisters} from '../apps/web/src/typesetting/font-measurement.mjs';
import {xeMathOptions,texDimension} from '../apps/web/src/typesetting/paragraph-parameters.mjs';
import {numberedMathRows,subequationsParts,mathDocumentSource,mathEditorSource} from '../apps/web/latex/math-environments.mjs';
const t=String.raw;
const lengths=t`\setlength{\arraycolsep}{16pt}\setlength{\jot}{12pt}\setlength{\mathindent}{46pt}`;
const base=t`\documentclass{article}\usepackage[fleqn,leqno]{amsmath}`;
const registers={arraycolsep:{dimension:16,unit:'pt'},jot:{dimension:12,unit:'pt'}};
const options={numberOnLeft:true,intLimits:undefined,flushLeft:true,mathIndent:texDimension('46pt')};
test('conditional operands and macro predicates do not hide active font and array settings',()=>{
  for(const prefix of [t`\newif\ifdraft`,t`\ifdefined\iffoo\fi`,t`\ifx\iffoo\ifbar\fi`,t`\let\test\iftrue`,t`\ifstrequal{A}{B}{}{}`]){
    const source=prefix+t`\ifXeTeX\ifdraft\setmainfont{Hidden}\else\setmainfont{Unknown}\fi\setmainfont{Xe}${lengths}\else\setmainfont{Lua}\fi`;
    assert.deepEqual(fontspecDeclarations(source,'xelatex').map(f=>f.name),['Xe']);
    assert.deepEqual(fontspecDeclarations(source,'lualatex').map(f=>f.name),['Lua']);
    assert.deepEqual(mathArrayRegisters(source,'xelatex'),registers);
    assert.deepEqual(mathArrayRegisters(source,'lualatex'),{});
  }
});
test('font names, array lengths and math indentation accept TeX argument comments',()=>{
  const commented=lengths.replaceAll('setlength','setlength% comment }\r\n').replaceAll('}{','}% {\n{');
  assert.deepEqual(mathArrayRegisters(commented,'xelatex'),registers);
  assert.deepEqual(xeMathOptions(base+commented),options);
  assert.equal(mathFontDeclaration('\\setmathfont% }\n{Latin Modern Math}','xelatex')[0].name,'Latin Modern Math');
  assert.equal(fontspecDeclarations('\\newfontfamily% x\n\\demo% y\n{Example}','xelatex')[0].family,'demo');
});
test('unused macro bodies cannot clear mathindent',()=>{
  assert.deepEqual(xeMathOptions(base+lengths+t`\def\unused{\setlength{\mathindent}{1pt}}`),options);
});
test('unused macro bodies cannot clear numbering or alignment',()=>{
  assert.deepEqual(xeMathOptions(base+lengths+t`\def\unused{\usepackage[reqno]{amsmath}}`),options);
});
test('class and package options allow comments before arguments',()=>{
  assert.deepEqual(xeMathOptions(base.replace('usepackage','usepackage% [\n').replace(']{',']%\n{')+lengths),options);
  assert.deepEqual(xeMathOptions('\\documentclass[fleqn,leqno]%\n{article}\\usepackage{amsmath}'+lengths),options);
});
test('local length changes end with begingroup',()=>{
  assert.deepEqual(mathArrayRegisters(lengths+t`\begingroup\setlength{\jot}{0pt}\endgroup`,'xelatex'),registers);
});
test('unbraced register control words are single arguments',()=>{
  const unbraced=lengths.replaceAll(/{(\\\w+)}/g,'$1');
  assert.deepEqual(mathArrayRegisters(unbraced,'xelatex'),registers);
  assert.deepEqual(xeMathOptions(base+unbraced),options);
});
const rows=body=>numberedMathRows({latex:t`\begin{align}${body}\end{align}`});
test('tag and label comments are hidden without changing their source',()=>{
  const body=t`x&=y\tag{A% hide
B}\label{a% hide
b}`;
  assert.deepEqual(rows(body),[{index:0,tag:'AB',label:'ab'}]);
  const latex=t`\begin{align}${body}\end{align}`;
  assert.equal(mathDocumentSource(mathEditorSource(latex).replace('x','z'),latex),latex.replace('x','z'));
});
test('literal tags display escaped punctuation and brace groups',()=>{
  assert.equal(rows(t`a&=b\tag{A\% \& {B}}`)[0].tag,'A% & B');
  assert.equal(rows(t`a&=b\tag{\unknown{T}}`)[0].tag,t`\unknown{T}`);
});
test('equation star with an explicit tag owns its label',()=>{
  assert.deepEqual(numberedMathRows({latex:t`a=b\tag{AA}\label{x}`,delimiter:'equation*'}),[{index:0,tag:'AA',label:'x'}]);
});
test('subequation boundary comments preserve the wrapper and parent label',()=>{
  const latex=t`\begin{subequations}\label{x}% group
\begin{align}a&=b\label{y}\end{align}
\end{subequations}`;
  assert.equal(subequationsParts(latex)?.label,'x');
  assert.equal(mathDocumentSource(mathEditorSource(latex).replace('=b','=c'),latex),latex.replace('=b','=c'));
});
test('Xe AMS options select active engine branches and ignore local or inactive changes',()=>{
  const pre=t`\documentclass{article}\ifLuaTeX\usepackage{amsmath}\else\usepackage[fleqn,leqno]{amsmath}\fi`;
  assert.deepEqual(xeMathOptions(pre+t`\ifXeTeX ${lengths}\else\setlength{\mathindent}{1pt}\fi`),options);
  assert.deepEqual(xeMathOptions(base+lengths+t`\iffalse\usepackage[reqno]{amsmath}\fi\begingroup\setlength{\mathindent}{1pt}\endgroup`),options);
  assert.deepEqual(xeMathOptions(base+lengths+t`\ifx\a\b\usepackage[reqno]{amsmath}\fi`),{});
});
test('literal lengths and AMS options join text across TeX comments',()=>{
  const source=base.replace('leqno','leq% hidden\r\n no')+lengths.replaceAll('pt}','pt% }\n}');
  assert.deepEqual(xeMathOptions(source),options);
  assert.deepEqual(mathArrayRegisters(source,'xelatex'),registers);
});
