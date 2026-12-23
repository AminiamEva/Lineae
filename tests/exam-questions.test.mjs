import assert from 'node:assert/strict';
import test from 'node:test';
import {Schema} from '@tiptap/pm/model';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {exerciseClassProfile, EXERCISE_D_ROWS} from '../apps/web/latex/exercise-environments.mjs';
import {counterProfile} from '../apps/web/latex/counter-profile.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';

const defs = (source, options) => loadEnvironmentDefinitions(source, options);
const context = (source, extra = {}) => ({
  engine: 'xelatex', documentClass: 'exam', ...extra,
  environmentDefinitions: defs('\\documentclass[12pt,addpoints]{exam}\n' + source),
});
const source = String.raw`\begin{questions}
\question[5] First \label{q:first}
\begin{parts}
\part[2] Part one
\begin{subparts}
\subpart[\half] Sub one \label{sp:one}
\begin{subsubparts}
\subsubpart Sub deep
\end{subsubparts}
\end{subparts}
\part Part two
\end{parts}
\question Second
\end{questions}`;

test('exam question levels are source-backed ordered lists with exact item commands', () => {
  const blocks = importBlocks(source, context(''));
  assert.equal(blocks.length, 1);
  const root = blocks[0];
  assert.equal(root.type, 'orderedList');
  assert.equal(root.attrs.latexEnvironment, 'questions');
  assert.deepEqual(root.attrs.listVariant, {kind: 'exam', level: 0, environment: 'questions',
    itemCommand: '\\question', counter: 'question'});
  assert.equal(root.content[0].attrs.itemCommand, '\\question');
  assert.equal(root.content[0].attrs.itemPoints, '5');
  const parts = root.content[0].content[1];
  assert.equal(parts.type, 'orderedList');
  assert.equal(parts.attrs.listVariant.level, 1);
  assert.equal(parts.content[0].attrs.itemCommand, '\\part');
  assert.equal(parts.content[0].attrs.itemPoints, '2');
  const subparts = parts.content[0].content[1];
  assert.equal(subparts.attrs.listVariant.level, 2);
  assert.equal(subparts.content[0].attrs.itemCommand, '\\subpart');
  assert.equal(subparts.content[0].attrs.itemPoints, '\\half');
  const subsubparts = subparts.content[0].content[1];
  assert.equal(subsubparts.attrs.listVariant.level, 3);
  assert.equal(subsubparts.content[0].attrs.itemCommand, '\\subsubpart');
  assert.equal(serialize(root).trimEnd(), source);
});

test('editing a question or part body preserves commands, points, labels and sibling bytes', () => {
  const node = importBlocks(source, context(''))[0];
  const question = structuredClone(node);
  question.content[0].content[0].content[0].text = 'Edited question ';
  const questionSource = serialize(question);
  assert.match(questionSource, /\\question\[5\] Edited question \\label\{q:first\}/);
  assert.match(questionSource, /\\part\[2\] Part one/);
  assert.match(questionSource, /\\subpart\[\\half\] Sub one \\label\{sp:one\}/);
  assert.match(questionSource, /\\subsubpart Sub deep/);

  const part = structuredClone(node);
  part.content[0].content[1].content[0].content[0].content[0].text = 'Edited part';
  const partSource = serialize(part);
  assert.match(partSource, /\\part\[2\] Edited part/);
  assert.match(partSource, /\\question\[5\] First/);

  const sub = structuredClone(node);
  sub.content[0].content[1].content[0].content[1].content[0].content[0].content[0].text = 'Edited sub ';
  assert.match(serialize(sub), /\\subpart\[\\half\] Edited sub \\label\{sp:one\}/);
  const deep = structuredClone(node);
  deep.content[0].content[1].content[0].content[1].content[0].content[1].content[0].content[0].content[0].text = 'Edited deep';
  assert.match(serialize(deep), /\\subsubpart Edited deep/);
});

test('local redefinitions and non-exam classes keep the construct Raw', () => {
  const redefined = '\\documentclass{exam}\n\\newenvironment{questions}{\\begin{quote}}{\\end{quote}}\n';
  const [raw] = importBlocks(source, {engine: 'xelatex', documentClass: 'exam',
    environmentDefinitions: defs(redefined)});
  assert.equal(raw.type, 'raw');
  assert.equal(serialize(raw), source);
  const article = importBlocks('\\begin{questions}\n\\question Q\n\\end{questions}', {
    engine: 'xelatex', documentClass: 'article',
    environmentDefinitions: defs('\\documentclass{article}\n'),
  })[0];
  assert.equal(article.type, 'raw');
});

test('D132 relative examjh needs a readable class file', () => {
  const sourceText = '\\documentclass[11pt,spaceforname]{../../jh/examjh}\n';
  const unreadable = importBlocks('\\begin{questions}\n\\question Q\n\\end{questions}', {
    engine: 'xelatex', documentClass: 'examjh',
    environmentDefinitions: defs(sourceText, {
      readFile: () => { throw new Error('missing'); },
    }),
  })[0];
  assert.equal(unreadable.type, 'raw');
  const readable = importBlocks('\\begin{questions}\n\\question Q\n\\end{questions}', {
    engine: 'xelatex', documentClass: 'examjh',
    environmentDefinitions: defs(sourceText, {
      readFile: name => name.endsWith('examjh.cls') ? '\\LoadClass{exam}\n' : null,
    }),
  })[0];
  assert.equal(readable.type, 'orderedList');
  assert.equal(readable.attrs.examProvider, 'examjh');
});

test('malformed point brackets stay Raw without repairing source', () => {
  const broken = '\\begin{questions}\n\\question[5 First\n\\end{questions}';
  const [raw] = importBlocks(broken, context(''));
  assert.equal(raw.type, 'raw');
  assert.equal(serialize(raw), broken);
});

const schema = new Schema({nodes: {
  doc: {content: 'block*', attrs: {layoutPreamble: {default: ''}}},
  text: {group: 'inline'},
  paragraph: {group: 'block', content: 'inline*'},
  label: {group: 'inline', inline: true, atom: true, attrs: {key: {default: ''}}},
  math: {group: 'inline', inline: true, atom: true, attrs: {latex: {default: ''}}},
  hardBreak: {group: 'inline', inline: true},
  orderedList: {group: 'block', content: 'listItem+', attrs: {
    latexEnvironment: {default: null}, examProvider: {default: null},
    listVariant: {default: null}, customListSource: {default: null}}},
  listItem: {content: 'paragraph block*', attrs: {
    itemCommand: {default: null}, itemPoints: {default: null}, itemLabel: {default: null},
    choiceCorrect: {default: false}}},
}});
const doc = content => schema.nodeFromJSON({type: 'doc', attrs: {
  layoutPreamble: '\\documentclass[12pt,addpoints]{exam}'}, content});

test('document numbering replays four levels, labels and point totals', () => {
  const blocks = importBlocks(source, context(''));
  const numbering = documentNumbers(doc(blocks));
  const labels = Object.fromEntries(numbering.labels.map(item => [item.key, item]));
  assert.deepEqual([labels['q:first'].number, labels['q:first'].type], ['1', 'question']);
  assert.deepEqual([labels['sp:one'].number, labels['sp:one'].type], ['i', 'subpart']);
  assert.deepEqual(numbering.examPoints.questions.map(item => [item.number, item.points]),
    [['1', 5], ['2', 0]]);
  assert.equal(numbering.examPoints.total, 7.5);
  assert.equal(numbering.examPoints.resolved, true);
});

test('unresolved point text is retained and reported', () => {
  const blocks = importBlocks('\\begin{questions}\n\\question[two] Q\n\\end{questions}', context(''));
  const numbering = documentNumbers(doc(blocks));
  assert.equal(numbering.examPoints.resolved, false);
  assert.equal(numbering.examPoints.total, 0);
  assert.equal(numbering.examPoints.answers[0].pointsRaw, 'two');
  assert.equal(numbering.examPoints.answers[0].points, null);
});

test('exam option rows preserve order and print-answer state', () => {
  const rows = EXERCISE_D_ROWS.filter(row => row.className === 'exam' || row.className === 'examjh' ||
    row.className.endsWith('/examjh'));
  assert.equal(rows.length, 17);
  for (const row of rows) {
    const loaded = defs('\\documentclass[' + row.options + ']{' + row.className + '}\n', {
      readFile: row.className.includes('/')
        ? name => name.endsWith('examjh.cls') ? '\\LoadClass{exam}\n' : null
        : null,
    });
    const profile = exerciseClassProfile(loaded);
    assert.equal(profile.className, row.className, row.id);
    assert.equal(profile.optionsRaw, row.options, row.id + ' options');
      assert.deepEqual(profile.options, row.options ? row.options.split(',').map(value => value.trim()) : [],
      row.id + ' order');
    const expectedAnswers = row.options.split(',').map(value => value.trim())
      .filter(value => value === 'answers' || value === 'noanswers').at(-1) === 'answers';
    assert.equal(profile.printAnswers, expectedAnswers, row.id + ' answers');
    assert.equal(profile.addPoints, row.options.includes('addpoints'), row.id + ' addpoints');
  }
  const counter = counterProfile('\\documentclass[noanswers,11pt]{exam}');
  assert.equal(counter.exam.printAnswers, false);
  assert.equal(counter.exam.size, '11pt');
  assert.equal(counter.exam.formats.partno, '\\alph{partno}');
});

test('exam choices preserve each item command and the correct-choice flag', () => {
  for (const environment of ['choices', 'checkboxes', 'oneparchoices', 'oneparcheckboxes']) {
    const text = '\\begin{' + environment + '}\n\\choice One\n\\CorrectChoice Two\n\\correctchoice Three\n\\end{' + environment + '}';
    const node = importBlocks(text, context(''))[0];
    assert.equal(node.type, 'orderedList', environment);
    assert.equal(node.attrs.listVariant.kind, 'exam-choices');
    assert.equal(node.attrs.listVariant.mode, environment);
    assert.deepEqual(node.content.map(item => item.attrs), [
      {itemCommand: '\\choice'},
      {itemCommand: '\\CorrectChoice', choiceCorrect: true},
      {itemCommand: '\\correctchoice', choiceCorrect: true},
    ]);
    assert.equal(serialize(node).trimEnd(), text);
    const numbering = documentNumbers(doc([node]));
    assert.deepEqual(numbering.examChoices.map(item => [item.command, item.correct]), [
      ['\\choice', false], ['\\CorrectChoice', true], ['\\correctchoice', true],
    ]);
    const edited = structuredClone(node);
    edited.content[1].content[0].content[0].text = 'Two edited';
    assert.match(serialize(edited), /\\CorrectChoice Two edited/);
    assert.match(serialize(edited), /\\choice One/);
  }
  const xsim = importBlocks('\\begin{choices}\\choice one\\end{choices}', {
    engine: 'xelatex', documentClass: 'article',
    environmentDefinitions: defs('\\usepackage{xsim}\\newlist{choices}{itemize}{1}\n'),
  })[0];
  assert.notEqual(xsim.attrs?.listVariant?.kind, 'exam-choices');
});

test('exam solution parameter, TheSolution and solutionbox keep separate source scopes', () => {
  const spacing = '\\begin{solution}[2in]\nSolution text\n\\end{solution}';
  const solution = importBlocks(spacing, context(''))[0];
  assert.equal(solution.type, 'blockquote');
  assert.equal(solution.attrs.latexEnvironment, 'solution');
  assert.deepEqual(solution.attrs.environmentParameters, ['2in']);
  assert.equal(serialize(solution).trimEnd(), spacing);

  const theSolution = '\\begin{TheSolution}\nOutput text\n\\end{TheSolution}';
  const output = importBlocks(theSolution, context(''))[0];
  assert.equal(output.type, 'blockquote');
  assert.equal(output.attrs.latexEnvironment, 'TheSolution');
  assert.equal(serialize(output).trimEnd(), theSolution);

  const boxed = '\\begin{solutionbox}{2cm}\nAnswer\n\\end{solutionbox}';
  const box = importBlocks(boxed, context(''))[0];
  assert.equal(box.type, 'blockquote');
  assert.deepEqual(box.attrs.environmentParameters, ['2cm']);
  assert.equal(serialize(box).trimEnd(), boxed);
  const edited = structuredClone(box);
  edited.content[0].content[0].text = 'Edited answer';
  assert.match(serialize(edited), /\\begin\{solutionbox\}\{2cm\}\nEdited answer\n\\end\{solutionbox\}/);
});

test('exam solution body edits keep the optional answer space parameter', () => {
  const text = '\\begin{solution}[2in]\nAnswer text\n\\end{solution}';
  const node = importBlocks(text, context(''))[0];
  const edited = structuredClone(node);
  edited.content[0].content[0].text = 'Edited answer';
  assert.match(serialize(edited), /\\begin\{solution\}\[2in\]\nEdited answer\n\\end\{solution\}/);
});
