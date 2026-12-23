import assert from 'node:assert/strict';
import test from 'node:test';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {counterProfile} from '../apps/web/latex/counter-profile.mjs';

const source = String.raw`\begin{exercise}[points=2]
Exercise body.
\end{exercise}
\begin{solution}[print=false]
Solution body.
\end{solution}`;
const context = preamble => ({
  engine: 'xelatex', documentClass: 'article',
  environmentDefinitions: loadEnvironmentDefinitions(preamble),
});

test('xsim default pair is source-backed in no-files assignment and keeps options', () => {
  const blocks = importBlocks(source, context('\\usepackage{xsim}'));
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].type, 'blockquote');
  assert.equal(blocks[0].attrs.environmentSource.name, 'exercise');
  assert.equal(blocks[0].attrs.environmentSource.exerciseProvider, 'xsim');
  assert.equal(blocks[0].attrs.environmentSource.exerciseRole, 'exercise');
  assert.deepEqual(blocks[0].attrs.environmentParameters, ['points=2']);
  assert.equal(blocks[1].attrs.environmentSource.name, 'solution');
  assert.equal(blocks[1].attrs.environmentSource.exerciseRole, 'solution');
  assert.deepEqual(blocks[1].attrs.environmentParameters, ['print=false']);
  const edited = structuredClone(blocks[0]);
  edited.content[0].content[0].text = 'Edited exercise.';
  assert.match(serialize(edited), /\\begin\{exercise\}\[points=2\]\nEdited exercise\.\n\\end\{exercise\}/);
});

test('xsim use-files keeps editable text and records external file mode', () => {
  const profile = counterProfile('\\usepackage[use-files]{xsim}');
  assert.equal(profile.xsim.useFiles, true);
  assert.equal(profile.xsim.defaultFiles, false);
  assert.deepEqual(profile.xsim.defaultPrint, {exercise: true, solution: false});
  const blocks = importBlocks(source, context('\\usepackage[use-files]{xsim}'));
  assert.equal(blocks[0].attrs.environmentSource.external, true);
  assert.equal(blocks[0].attrs.environmentSource.capture, 'file-body');
  assert.equal(blocks[0].type, 'blockquote');
});

test('xsim clear-aux and no-files retain their original option spelling', () => {
  const clear = counterProfile('\\usepackage[clear-aux]{xsim}');
  assert.deepEqual(clear.xsim.options, ['clear-aux']);
  assert.equal(clear.xsim.clearAux, true);
  const noFiles = counterProfile('\\usepackage[no-files]{xsim}');
  assert.deepEqual(noFiles.xsim.options, ['no-files']);
  assert.equal(noFiles.xsim.noFiles, true);
  assert.equal(noFiles.xsim.useFiles, false);
});

test('custom xsim exercise types only open when actually declared', () => {
  const preamble = '\\usepackage{xsim}\n\\DeclareExerciseType{question}{exercise-env=question, solution-env=hint}';
  const question = importBlocks('\\begin{question}\nCustom question.\n\\end{question}', context(preamble))[0];
  assert.equal(question.type, 'blockquote');
  assert.equal(question.attrs.environmentSource.name, 'question');
  assert.equal(question.attrs.environmentSource.exerciseProvider, 'xsim');
  const hint = importBlocks('\\begin{hint}\nHint text.\n\\end{hint}', context(preamble))[0];
  assert.equal(hint.type, 'blockquote');
  const undeclared = importBlocks('\\begin{question}\nQ\n\\end{question}', context('\\usepackage{xsim}'))[0];
  assert.equal(undeclared.type, 'raw');
});

test('a theorem or local definition wins over xsim defaults', () => {
  const preamble = '\\usepackage{xsim}\n\\newtheorem{solution}{Solution}\n\\newenvironment{exercise}{X}{Y}';
  const theorem = importBlocks('\\begin{solution}\\label{s} text\\end{solution}', context(preamble))[0];
  assert.equal(theorem.type, 'theoremBlock');
  const local = importBlocks('\\begin{exercise}\\label{s} text\\end{exercise}', context(preamble))[0];
  assert.equal(local.type, 'raw');
});

test('xsimverb primitives stay source preserving and are not ordinary paragraphs', () => {
  const sourceText = '\\XSIMfilewritestart{*}{example-body.tex}\nverbatim text\n\\XSIMfilewritestop';
  const blocks = importBlocks(sourceText, context('\\usepackage{xsimverb}'));
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'raw');
  assert.equal(serialize(blocks[0]), sourceText);
  const profile = counterProfile('\\usepackage{xsimverb}');
  assert.equal(profile.exerciseProviders.packages[0].name, 'xsimverb');
});
