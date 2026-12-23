import assert from 'node:assert/strict';
import test from 'node:test';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {counterProfile} from '../apps/web/latex/counter-profile.mjs';

const context = preamble => ({
  engine: 'xelatex', documentClass: 'article',
  environmentDefinitions: loadEnvironmentDefinitions(preamble),
});

test('defproblem keeps [n][default args]{label}[option] and edits only the body', () => {
  const source = String.raw`\begin{defproblem}[2][default]{p1}[fragile]
Problem body.
\end{defproblem}`;
  const node = importBlocks(source, context('\\usepackage{probsoln}'))[0];
  assert.equal(node.type, 'blockquote');
  assert.equal(node.attrs.environmentSource.name, 'defproblem');
  assert.equal(node.attrs.environmentSource.exerciseProvider, 'probsoln');
  assert.deepEqual(node.attrs.environmentParameters, ['2', 'default', 'p1', 'fragile']);
  assert.equal(serialize(node).trimEnd(), source);
  const edited = structuredClone(node);
  edited.content[0].content[0].text = 'Edited problem.';
  assert.match(serialize(edited), /\\begin\{defproblem\}\[2\]\[default\]\{p1\}\[fragile\]\nEdited problem\.\n\\end\{defproblem\}/);
  assert.doesNotMatch(serialize(edited), /Problem body\./);
});

test('onlyproblem and onlysolution are conditional source scopes', () => {
  const preamble = '\\usepackage{probsoln}';
  for (const [name, source] of [
    ['onlyproblem', '\\begin{onlyproblem}[pq]\nProblem only\n\\end{onlyproblem}'],
    ['onlysolution', '\\begin{onlysolution}[sq]\nSolution only\n\\end{onlysolution}'],
    ['solution', '\\begin{solution}\nSolution format\n\\end{solution}'],
  ]) {
    const node = importBlocks(source, context(preamble))[0];
    assert.equal(node.type, 'blockquote', name);
    assert.equal(node.attrs.environmentSource.name, name);
    assert.equal(serialize(node).trimEnd(), source);
  }
});

test('probsoln showanswers/usedefaultargs follow source order and default false', () => {
  const plain = counterProfile('\\usepackage{probsoln}');
  assert.equal(plain.probsoln.showanswers, false);
  assert.equal(plain.probsoln.usedefaultargs, false);
  const order = counterProfile('\\usepackage[usedefaultargs]{probsoln}\\showanswers\\hideanswers');
  assert.equal(order.probsoln.usedefaultargs, true);
  assert.equal(order.probsoln.showanswers, false);
  assert.deepEqual(order.probsoln.options, ['usedefaultargs']);
  const shown = counterProfile('\\usepackage{probsoln}\\hideanswers\\showanswers');
  assert.equal(shown.probsoln.showanswers, true);
});

test('probsoln and exam solution scopes do not share answer state', () => {
  const probsoln = importBlocks('\\begin{solution}\nP\n\\end{solution}', context('\\usepackage{probsoln}'))[0];
  assert.equal(probsoln.attrs.environmentSource.exerciseProvider, 'probsoln');
  const exam = importBlocks('\\begin{solution}\nE\n\\end{solution}', {
    engine: 'xelatex', documentClass: 'exam',
    environmentDefinitions: loadEnvironmentDefinitions('\\documentclass[answers]{exam}'),
  })[0];
  assert.equal(exam.attrs.environmentSource.exerciseProvider, 'exam');
  const xsim = importBlocks('\\begin{solution}\nX\n\\end{solution}', context('\\usepackage{xsim}'))[0];
  assert.equal(xsim.attrs.environmentSource.exerciseProvider, 'xsim');
});
