import test from 'node:test';
import assert from 'node:assert/strict';
import {
  styledMath,completeSelection,packageEdit,matrixName,matrixNames
} from '../apps/web/folio/math-tools.mjs';

const tex=String.raw;

test('complete formula selection excludes a partial control word, incomplete branches and authored labels',()=>{
  for(const body of [tex`\frac{x}`,tex`\left(x+1`,tex`\begin{matrix}a&b`,tex`x\label{eq:one}`,' '])
    assert.equal(completeSelection(body,0,body.length),false,body);
  assert.equal(completeSelection(tex`\alpha`,0,3),false);
  for(const body of [tex`\frac{x}{y}`,tex`\left(x+1\right)`,tex`\textcolor[HTML]{FF0000}{x}`])
    assert.equal(completeSelection(body,0,body.length),true,body);
});

test('whole formulas replace the outer font, retain accents when clearing and preserve spacing',()=>{
  assert.equal(styledMath('  \\mathbf{X} ','mathbb'),'  \\mathbb{X} ');
  assert.equal(styledMath(tex`\hat{\mathbb{X}}`,'clear'),tex`\hat{X}`);
  assert.equal(styledMath(tex`\textcolor{green}{X}`,'textcolor','#feca08'),tex`\textcolor[HTML]{FECA08}{X}`);
  assert.equal(styledMath(tex`\textcolor[HTML]{FECA08}{X}`,'textcolor','blue'),tex`\textcolor{blue}{X}`);
  assert.equal(styledMath(tex`\underline{A}`,'underline'),'A');
  assert.equal(styledMath('X','size','textstyle'),tex`\textstyle X`);
  assert.equal(styledMath('X','textcolor','green}{\\input{x}'),undefined);
});

test('matrix environment changes touch only a uniquely paired begin/end, never a sibling or nested matrix',()=>{
  const body=tex`\begin{pmatrix}a & b\\ c & d\end{pmatrix}`;
  for(const env of matrixNames)assert.equal(styledMath(body,'matrix',env),body.replaceAll('pmatrix',env));
  for(const bad of [body+'+'+body,body.replace('a ',body),body.replace('end{pmatrix}','end{matrix}'),'%'+body])
    assert.equal(matrixName(bad),undefined);
});

test('a style uses already supplied packages and shifts the formula and selection together',()=>{
  const source='\\documentclass{article}\r\n\\usepackage{amssymb}\r\n\\begin{document}';
  const m={source,doc:{from:source.length},eol:'\r\n'};
  const op={next:{anchor:100,head:140},splitDisplay:{from:100,to:140},edits:[{from:101,to:139,insert:'x'}]};
  const body=tex`\textcolor{red}{\mathbb{R}}`;
  const next=packageEdit(m,['mathbb','textcolor','boxed'],body,op);
  const insert='\\usepackage{xcolor}\r\n';
  assert.equal(next.edits[0].insert,insert);
  assert.deepEqual(next.next,{anchor:100+insert.length,head:140+insert.length});
  assert.deepEqual(next.splitDisplay,{from:100+insert.length,to:140+insert.length});
  const inherited={...m,doc:{from:0,inherited:{loaded:new Set(['amssymb'])}}};
  assert.equal(packageEdit(inherited,['mathbb'],body,op),op);
  assert.equal(packageEdit(inherited,['textcolor'],body,op),undefined);
  const matrix='\\begin{pmatrix}x+y\\end{pmatrix}';
  assert.equal(packageEdit(inherited,['pmatrix'],matrix,op),undefined);
  assert.equal(packageEdit(m,['pmatrix'],matrix,op).edits[0].insert,'\\usepackage{amsmath}\r\n');
  assert.equal(packageEdit(m,['pmatrix'],body,op),op); // insertion was undone
  inherited.doc.inherited.loaded.add('mathtools');
  assert.equal(packageEdit(inherited,['pmatrix'],matrix,op),op);
});

test('custom matrix fences keep cells and neighbouring control words intact',()=>{
  for(const bad of [tex`\right)x\left[`,tex`\left(x`,tex`\left[a+\rightfoo)`])
    assert.equal(completeSelection(bad,0,bad.length),false);
  const m=tex`\begin{bmatrix}a & b\\ c & d\end{bmatrix}`;
  const bare=m.replaceAll('bmatrix','matrix');
  assert.equal(styledMath('A+'+m+'x','matrix',['(','|']),'A+\\left( '+bare+' \\right\\vert x');
  const custom=styledMath(m,'matrix',['[',')']);
  assert.equal(styledMath(custom,'matrix',['{','.']),styledMath(m,'matrix',['{','.']));
  assert.equal(styledMath(custom,'matrix','pmatrix'),m.replaceAll('bmatrix','pmatrix'));
  assert.equal(styledMath('p+\\left( a+'+m+' \\right)','matrix','matrix'),'p+\\left( a+'+bare+' \\right)');
  for(const invalid of [['\\input','}'],['['],['{','\\alpha']])
    assert.equal(styledMath(m,'matrix',invalid),undefined);
  for(const input of [m+m,m.replace('a ',m),'%'+m])
    assert.equal(styledMath(input,'matrix',['.','}']),undefined);
});
