import assert from 'node:assert/strict';
import test from 'node:test';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {counterProfile} from '../apps/web/latex/counter-profile.mjs';
import {exerciseProviderOptions} from '../apps/web/latex/exercise-environments.mjs';

const context = preamble => ({
  engine: 'xelatex', documentClass: 'article',
  environmentDefinitions: loadEnvironmentDefinitions(preamble),
});

test('exsheets question and solution keep optional options and points', () => {
  const preamble = '\\usepackage{exsheets}';
  for (const [source, parameters] of [
    ['\\begin{question}\nQ\n\\end{question}', []],
    ['\\begin{question}[ID=first]\nQ\n\\end{question}', ['ID=first']],
    ['\\begin{question}{3}\nQ\n\\end{question}', ['3']],
    ['\\begin{question}[ID=first,topic=X]{1+1}\nQ\n\\end{question}', ['ID=first,topic=X', '1+1']],
  ]) {
    const node = importBlocks(source, context(preamble))[0];
    assert.equal(node.type, 'blockquote', source);
    assert.equal(node.attrs.environmentSource.name, 'question');
    assert.equal(node.attrs.environmentSource.exerciseProvider, 'exsheets');
    assert.deepEqual(node.attrs.environmentParameters ?? [], parameters, source);
    assert.equal(serialize(node).trimEnd(), source);
  }
  for (const source of [
    '\\begin{solution}\nS\n\\end{solution}',
    '\\begin{solution}[print]\nS\n\\end{solution}',
    '\\begin{solution}[print,name=Fancy]\nS\n\\end{solution}',
  ]) {
    const node = importBlocks(source, context(preamble))[0];
    assert.equal(node.type, 'blockquote', source);
    assert.equal(node.attrs.environmentSource.name, 'solution');
    assert.equal(serialize(node).trimEnd(), source);
  }
  const edited = structuredClone(importBlocks('\\begin{question}[ID=a]{!3}\nQuestion\n\\end{question}',
    context(preamble))[0]);
  edited.content[0].content[0].text = 'Edited';
  assert.match(serialize(edited), /\\begin\{question\}\[ID=a\]\{!3\}\nEdited\n\\end\{question\}/);
});

test('exsheets custom pairs are declaration-driven and isolated from exam', () => {
  const declared = context('\\usepackage{exsheets}\n\\NewQuSolPair{question*}{solution*}');
  const question = importBlocks('\\begin{question*}[ID=star]{2}\nStar question\n\\end{question*}', declared)[0];
  assert.equal(question.type, 'blockquote');
  assert.equal(question.attrs.environmentSource.name, 'question*');
  assert.equal(question.attrs.environmentSource.exerciseProvider, 'exsheets');
  assert.deepEqual(question.attrs.environmentParameters, ['ID=star', '2']);
  const solution = importBlocks('\\begin{solution*}\nStar solution\n\\end{solution*}', declared)[0];
  assert.equal(solution.type, 'blockquote');
  const undeclared = importBlocks('\\begin{question*}{1}\nQ\n\\end{question*}', context('\\usepackage{exsheets}'))[0];
  assert.equal(undeclared.type, 'raw');
  assert.equal(undeclared.attrs.source, '\\begin{question*}{1}\nQ\n\\end{question*}');
});

test('exsheets placeholder options stay literal and never become executable', () => {
  const source = '\\usepackage[<options>]{exsheets}';
  const profile = exerciseProviderOptions(loadEnvironmentDefinitions(source));
  assert.deepEqual(profile.placeholders, ['exsheets']);
  assert.equal(profile.packages[0].optionsRaw, '<options>');
  const counter = counterProfile(source);
  assert.equal(counter.exsheets.placeholder, true);
  assert.deepEqual(counter.exsheets.options, ['<options>']);
  assert.equal(counter.exsheets.optionsRaw, '<options>');
});

test('exsheets use-ref and listings identities are kept distinct', () => {
  const ref = counterProfile('\\usepackage[use-ref]{exsheets}');
  assert.equal(ref.exsheets.useRef, true);
  assert.equal(ref.exsheets.placeholder, false);
  const listings = counterProfile('\\usepackage{exsheets-listings}');
  assert.equal(listings.exerciseProviders.packages[0].name, 'exsheets-listings');
  const raw = '\\begin{lstquestion}\n\\textbf{code}\n\\end{lstquestion}';
  const node = importBlocks(raw, context('\\usepackage{exsheets-listings}'))[0];
  assert.equal(node.type, 'raw');
  assert.equal(serialize(node), raw);
});

test('exsheets and exam same-named question environments do not share semantics', () => {
  const ex = importBlocks('\\begin{question}{3}\nQ\n\\end{question}', context('\\usepackage{exsheets}'))[0];
  assert.equal(ex.attrs.environmentSource.exerciseProvider, 'exsheets');
  const exam = importBlocks('\\begin{questions}\n\\question[3] Q\n\\end{questions}', {
    engine: 'xelatex', documentClass: 'exam',
    environmentDefinitions: loadEnvironmentDefinitions('\\documentclass{exam}'),
  })[0];
  assert.equal(exam.type, 'orderedList');
  assert.notEqual(exam.attrs.listVariant.kind, 'exsheets');
});
