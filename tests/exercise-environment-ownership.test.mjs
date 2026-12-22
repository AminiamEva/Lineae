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

test('custom pairs are granted only by their actual declarations', () => {
  const xsim = loaded('\\usepackage{xsim}\n\\DeclareExerciseType{task}{exercise-env=task, solution-env=tasksol}');
  assert.equal(exerciseEnvironmentOwner('task', xsim).owner, 'raw');
  assert.equal(exerciseEnvironmentOwner('tasksol', xsim).owner, 'raw');
  assert.equal(exerciseEnvironmentOwner('question', xsim).owner, 'unresolved');
  const exsheets = loaded('\\usepackage{exsheets}\n\\NewQuSolPair{quiz}{quizsolution}');
  assert.equal(exerciseEnvironmentOwner('quiz', exsheets).owner, 'raw');
  assert.equal(exerciseEnvironmentOwner('question*', exsheets).owner, 'unresolved');
  const answers = loaded('\\usepackage{answers}\n\\Newassociation{exercise}{solutions}{ansfile}');
  assert.equal(exerciseEnvironmentOwner('exercise', answers).owner, 'raw');
  assert.equal(exerciseEnvironmentOwner('exercise', loaded('\\usepackage{answers}')).owner, 'unresolved');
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


import {exerciseProviderOptions} from '../apps/web/latex/exercise-environments.mjs';
test('provider options preserve order and placeholders', () => {
  const profile=exerciseProviderOptions(loaded('\\documentclass[12pt,addpoints,answers]{exam}\\usepackage[use-files]{xsim}\\usepackage[<options>]{exsheets}'));
  assert.deepEqual(profile.classes[0].options,['12pt','addpoints','answers']);
  assert.deepEqual(profile.packages[0].options,['use-files']);
  assert.deepEqual(profile.placeholders,['exsheets']);
});


import {exerciseClassProfile} from '../apps/web/latex/exercise-environments.mjs';
test('exam options resolve in source order', () => {
  const a=exerciseClassProfile(loaded('\\\\documentclass[answers,12pt,addpoints]{exam}'));
  assert.equal(a.printAnswers,true); assert.equal(a.addPoints,true); assert.equal(a.size,'12pt');
  const b=exerciseClassProfile(loaded('\\\\documentclass[answers,noanswers]{exam}'));
  assert.equal(b.printAnswers,false);
  const c=exerciseClassProfile(loaded('\\\\documentclass[noanswers,answers]{examjh}'));
  assert.equal(c.printAnswers,true);
});

