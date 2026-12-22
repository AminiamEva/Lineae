import assert from 'node:assert/strict';
import test from 'node:test';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';

const body='\\begin{questions}\n\\question[5] First\n\\begin{parts}\n\\part[2] Part\n\\end{parts}\n\\end{questions}';
const context=()=>({engine:'xelatex',documentClass:'exam',
  environmentDefinitions:loadEnvironmentDefinitions('\\documentclass{exam}\n\\begin{document}\n'+body+'\n\\end{document}')});

test('exam question containers are source-backed scopes', () => {
  const blocks=importBlocks(body,context());
  assert.equal(blocks.length,1);
  assert.equal(blocks[0].type,'blockquote');
  assert.equal(blocks[0].attrs.environmentSource.name,'questions');
  assert.equal(serialize(blocks[0]),body);
});

test('exam containers require the exam or examjh class', () => {
  assert.equal(importBlocks(body,{engine:'xelatex',documentClass:'article',
    environmentDefinitions:loadEnvironmentDefinitions('\\documentclass{article}')})[0].type,'raw');
});

test('solutionbox keeps its mandatory size outside the editable body', () => {
  const source='\\begin{solutionbox}{2cm}\nAnswer\n\\end{solutionbox}';
  const blocks=importBlocks(source,context());
  assert.equal(blocks[0].type,'blockquote');
  assert.equal(blocks[0].attrs.environmentSource.source,source);
});

test('xsim, exsheets and probsoln containers follow their providers', () => {
  const importWith=(preamble,source)=>importBlocks(source,{engine:'xelatex',documentClass:'article',environmentDefinitions:loadEnvironmentDefinitions(preamble)});
  const xsim=importWith('\\usepackage{xsim}','\\begin{exercise}\nQuestion\n\\end{exercise}')[0];
  assert.equal(xsim.type,'blockquote'); assert.equal(xsim.attrs.environmentSource.name,'exercise');
  const ex=importWith('\\usepackage{exsheets}','\\begin{question}\nQuestion\n\\end{question}')[0];
  assert.equal(ex.type,'blockquote');
  const probsoln=importWith('\\usepackage{probsoln}','\\begin{defproblem}{p1}\nProblem\n\\end{defproblem}')[0];
  assert.equal(probsoln.type,'blockquote');
  assert.equal(importWith('','\\begin{exercise}\nQ\n\\end{exercise}')[0].type,'raw');
});

