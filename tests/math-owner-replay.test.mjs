import test from 'node:test';
import assert from 'node:assert/strict';
import {counterProfile,formatCounter} from '../apps/web/latex/counter-profile.mjs';
import {numberedMathRows,mathEditorSource,mathDocumentSource,alignmentEditorValue,integralLimits,formulaLabelOffsets} from '../apps/web/latex/math-environments.mjs';
const t=String.raw;
test('bracket displays only own explicit equation tags',()=>{
  const bracket=latex=>numberedMathRows({latex,delimiter:'\\['});
  assert.deepEqual(bracket('x'),[]);
  assert.deepEqual(bracket(t`x\tag*{A}\label{key}`),[{index:0,label:'key',tag:'A',tagStar:true}]);
  assert.deepEqual(numberedMathRows({latex:t`x\tag{A}`,delimiter:'$$'}),[]);
});
test('inner arrays deliver labels to the outer row without exposing controls',()=>{
  for(const name of ['split','aligned','gathered']){
    const inner='\\begin{'+name+'}a=b\\label{x}\\\\c=d\\end{'+name+'}';
    const latex='\\begin{align}'+inner+'\\\\e&=f\\label{y}\\end{align}';
    assert.deepEqual(numberedMathRows({latex}).map(r=>r.label),['x','y']);
    assert.deepEqual(formulaLabelOffsets(inner),[inner.indexOf('\\label')]);
    const projected=mathEditorSource(latex);
    assert.ok(!projected.includes('\\label'));
    assert.equal(mathDocumentSource(projected.replace('b\\\\','bg\\\\'),latex),latex.replace('b\\label','bg\\label'));
  }
  assert.deepEqual(formulaLabelOffsets(t`\text{\label{ignore}}% \label{comment}`),[]);
});
test('alias counters inherit the parent format and respect overrides',()=>{
  const source=t`\documentclass{article}\newtheorem{thm}{Theorem}[section]\newaliascnt{lem}{thm}`;
  for(const [tail,result] of [['','3.2'],[t`\renewcommand{\thelem}{L\arabic{lem}}`,'L2'],[t`\renewcommand{\thethm}{X}`,'3.2']])
    assert.equal(formatCounter('lem',{section:3,thm:2},counterProfile(source+tail)),result);
});
test('only static grouping is removed after counter formatting',()=>{
  for(const [body,result] of [[t`{\thesection}{}.\Roman{equation}`,'3.II'],[t`\{\arabic{equation}\}`,'{2}'],[t`\unknown{abc}`,t`\unknown{abc}`]]){
    const profile=counterProfile('\\documentclass{article}\\renewcommand{\\theequation}{'+body+'}');
    assert.equal(formatCounter('equation',{section:3,equation:2},profile),result);
  }
});
test('owned starred alignments keep edits made just outside the array',()=>{
  for(const name of ['align*','alignat*','flalign*']){
    const latex='\\begin{'+name+'}'+(name==='alignat*'?'{1}':'')+'a&=b\\tag{A}\\\\c&=d\\end{'+name+'}';
    const text=mathEditorSource(latex);
    const changed=alignmentEditorValue('h'+text+'g',latex,{ownedField:true});
    assert.equal(mathDocumentSource(changed,latex),latex.replace('a&','ha&').replace('=d','=dg'));
    assert.equal(alignmentEditorValue(text+text,latex,{ownedField:true}),text+text);
  }
});
test('projected integral limits distinguish user-authored modifiers',()=>{
  const latex=t`\int\displaylimits_0^1x+\int_2^3f+\int\nolimits_a^b g`;
  const projected=integralLimits(latex);
  assert.equal(projected,latex.replace('\\int_','\\int\\displaylimits_'));
  assert.equal(integralLimits(projected+'q',latex),latex+'q');
  assert.equal(integralLimits(t`\int% here
\limits x`),t`\int% here
\limits x`);
});
