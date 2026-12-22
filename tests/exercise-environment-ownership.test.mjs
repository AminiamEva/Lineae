import assert from 'node:assert/strict';
import test from 'node:test';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {exerciseEnvironmentFacts, exerciseEnvironmentOwner} from '../apps/web/latex/exercise-environments.mjs';

const loaded = source => loadEnvironmentDefinitions(source);
const owner = (source, name) => exerciseEnvironmentOwner(name, loaded(source));

test('exercise provider names never cross providers', () => {
  assert.equal(owner('\\documentclass{exam}\\begin{document}', 'questions').owner, 'raw');
  assert.equal(owner('\\documentclass{exam}\\begin{document}', 'questions').facts.providers[0].kind, 'class');
  assert.equal(owner('\\usepackage{xsim}', 'questions').owner, 'unresolved');
  assert.equal(owner('\\usepackage{xsim}', 'exercise').owner, 'raw');
  assert.equal(owner('\\usepackage{exsheets}', 'exercise').owner, 'unresolved');
  assert.equal(owner('\\usepackage{exsheets}', 'question').owner, 'raw');
  assert.equal(owner('\\usepackage{probsoln}', 'question').owner, 'unresolved');
  assert.equal(owner('\\usepackage{probsoln}', 'defproblem').owner, 'raw');
  assert.equal(owner('\\usepackage{answers}', 'answer').owner, 'raw');
  assert.equal(owner('\\usepackage{answers}', 'sol').owner, 'unresolved');
});

test('custom exercise pairs require an actual declaration', () => {
  assert.equal(owner('\\usepackage{exsheets}', 'question*').owner, 'unresolved');
  assert.equal(owner('\\usepackage{exsheets}', 'solution*').owner, 'unresolved');
  assert.equal(owner('\\usepackage{exsheets-listings}', 'lstquestion').owner, 'raw');
});

test('document definitions and theorems win over provider facts', () => {
  const defined = owner('\\documentclass{exam}\n\\newenvironment{questions}{}{}', 'questions');
  assert.equal(defined.owner, 'document');
  const theorem = owner('\\documentclass{article}\n\\newtheorem{question}{Question}', 'question');
  assert.equal(theorem.owner, 'document');
  assert.equal(exerciseEnvironmentOwner('exer', loaded('\\documentclass{exam}')), null);
});

test('facts keep capture and external-file boundaries explicit', () => {
  const problem = exerciseEnvironmentFacts('defproblem', loaded('\\usepackage{probsoln}'));
  assert.equal(problem.entries[0].capture, 'database');
  const answer = exerciseEnvironmentFacts('answer', loaded('\\usepackage{answers}'));
  assert.equal(answer.entries[0].capture, 'verbatim');
  assert.equal(answer.entries[0].external, true);
  assert.equal(exerciseEnvironmentFacts('unknown-name', loaded('')), null);
});

import {exerciseEnvironmentOutcome} from '../apps/web/latex/custom-environments.mjs';
test('custom environment mapping distinguishes recognized Raw from unresolved', () => {
  assert.equal(exerciseEnvironmentOutcome('questions', loaded('\\documentclass{exam}\\begin{document}')).outcome, 'recognized-raw');
  assert.equal(exerciseEnvironmentOutcome('questions', loaded('')).outcome, 'unresolved');
  assert.equal(exerciseEnvironmentOutcome('exer', loaded('\\documentclass{exam}')), null);
});

