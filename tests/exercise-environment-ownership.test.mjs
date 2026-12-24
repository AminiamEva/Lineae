import assert from 'node:assert/strict';
import test from 'node:test';
import {
  environmentOwner, loadEnvironmentDefinitions, parseEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {
  EXERCISE_D_ROWS, EXERCISE_E_ROWS, EXERCISE_P_ROWS, EXERCISE_THEOREM_ONLY,
  exerciseClassProfile, exerciseEnvironmentFacts, exerciseEnvironmentOwner,
  exercisePackageProfile, exerciseProviderOptions,
} from '../apps/web/latex/exercise-environments.mjs';
import {counterProfile} from '../apps/web/latex/counter-profile.mjs';
import {exerciseEnvironmentOutcome} from '../apps/web/latex/custom-environments.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';

const loaded = (source, options) => loadEnvironmentDefinitions(source, options);
const owner = (source, name, options) => exerciseEnvironmentOwner(name, loaded(source, options));

test('D/P/E audit rows cover exactly 19 + 18 + 48 unique IDs', () => {
  assert.equal(EXERCISE_D_ROWS.length, 19);
  assert.equal(EXERCISE_P_ROWS.length, 18);
  assert.equal(EXERCISE_E_ROWS.length, 48);
  for (const [rows, label] of [[EXERCISE_D_ROWS, 'D'], [EXERCISE_P_ROWS, 'P'], [EXERCISE_E_ROWS, 'E']]) {
    assert.equal(new Set(rows.map(row => row.id)).size, rows.length, label + ' duplicate ID');
  }
  assert.equal(EXERCISE_D_ROWS.find(row => row.id === 'D007').options, 'answers, nolegalese, 11pt');
  assert.equal(EXERCISE_D_ROWS.find(row => row.id === 'D132').className, '../../jh/examjh');
  assert.equal(EXERCISE_D_ROWS.find(row => row.id === 'D216').options, 'rerun=always');
  assert.equal(EXERCISE_P_ROWS.find(row => row.id === 'P784').options, '<options>');
  assert.equal(EXERCISE_P_ROWS.find(row => row.id === 'P731').options, 'single,write');
});

test('exercise provider names never cross providers', () => {
  const examLoaded = loaded('\\documentclass{exam}\\begin{document}');
  const questions = exerciseEnvironmentOwner('questions', examLoaded);
  assert.equal(questions.owner, 'raw');
  assert.equal(questions.provider, 'exam');
  assert.equal(questions.facts.provider.kind, 'class');
  assert.equal(owner('\\usepackage{xsim}', 'questions').owner, 'unresolved');
  assert.equal(owner('\\usepackage{xsim}', 'exercise').provider, 'xsim');
  assert.equal(owner('\\usepackage{exsheets}', 'exercise').owner, 'unresolved');
  assert.equal(owner('\\usepackage{exsheets}', 'question').provider, 'exsheets');
  assert.equal(owner('\\usepackage{probsoln}', 'question').owner, 'unresolved');
  assert.equal(owner('\\usepackage{probsoln}', 'defproblem').provider, 'probsoln');
  assert.equal(owner('\\usepackage{answers}', 'answer').owner, 'unresolved');
  assert.equal(owner('\\usepackage{answers}', 'sol').owner, 'unresolved');
  assert.equal(owner('\\usepackage{bookans}', 'exercises').owner, 'unresolved');
  assert.equal(owner('\\usepackage{qhas}', 'question').owner, 'unresolved');
});

test('the same solution name resolves to four distinct providers', () => {
  const providers = [
    ['\\documentclass{exam}', 'exam'],
    ['\\documentclass{examjh}', 'examjh'],
    ['\\usepackage{xsim}', 'xsim'],
    ['\\usepackage{exsheets}', 'exsheets'],
    ['\\usepackage{probsoln}', 'probsoln'],
  ];
  for (const [source, expected] of providers) {
    const result = owner(source, 'solution');
    assert.equal(result.owner, 'raw', source);
    assert.equal(result.provider, expected, source);
  }
  assert.equal(owner('\\documentclass{article}', 'solution').owner, 'unresolved');
  // The last loaded package owns the real TeX environment.
  assert.equal(owner('\\usepackage{xsim}\\usepackage{exsheets}', 'solution').provider, 'exsheets');
  assert.equal(owner('\\usepackage{exsheets}\\usepackage{xsim}', 'solution').provider, 'xsim');
});

test('document definitions and theorems win over provider facts', () => {
  const defined = owner('\\documentclass{exam}\n\\newenvironment{questions}{}{}', 'questions');
  assert.equal(defined.owner, 'document');
  const theorem = owner('\\documentclass{article}\n\\newtheorem{question}{Question}', 'question');
  assert.equal(theorem.owner, 'document');
  const custom = owner('\\documentclass{exam}\n\\newenvironment{solution}{}{}', 'solution');
  assert.equal(custom.owner, 'document');
  for (const name of EXERCISE_THEOREM_ONLY) {
    assert.equal(exerciseEnvironmentOwner(name, loaded('\\documentclass{exam}')), null, name);
  }
  const theoremEnv = loaded('\\documentclass{article}\\newtheorem{exer}{Exercise}');
  assert.equal(environmentOwner('exer', theoremEnv).owner, 'document');
  assert.equal(environmentOwner('exer', theoremEnv).theorem.title, 'Exercise');
});

test('custom pairs are granted only by their actual declarations', () => {
  const xsim = loaded('\\usepackage{xsim}\n\\DeclareExerciseType{task}{exercise-env=task, solution-env=tasksol}');
  assert.equal(exerciseEnvironmentOwner('task', xsim).provider, 'xsim');
  assert.equal(exerciseEnvironmentOwner('tasksol', xsim).provider, 'xsim');
  assert.equal(exerciseEnvironmentOwner('question', xsim).owner, 'unresolved');
  assert.equal(exerciseEnvironmentOwner('task', xsim).facts.role, 'exercise');
  assert.equal(exerciseEnvironmentOwner('tasksol', xsim).facts.role, 'solution');
  const exsheets = loaded('\\usepackage{exsheets}\n\\NewQuSolPair{quiz}{quizsolution}');
  assert.equal(exerciseEnvironmentOwner('quiz', exsheets).provider, 'exsheets');
  assert.equal(exerciseEnvironmentOwner('question*', exsheets).owner, 'unresolved');
  const starred = loaded('\\usepackage{exsheets}\n\\NewQuSolPair{question*}{solution*}');
  assert.equal(exerciseEnvironmentOwner('question*', starred).provider, 'exsheets');
  assert.equal(exerciseEnvironmentOwner('solution*', starred).provider, 'exsheets');
  const answers = loaded('\\usepackage{answers}\n\\Newassociation{exercise}{solutions}{ansfile}');
  assert.equal(exerciseEnvironmentOwner('exercise', answers).provider, 'answers');
  assert.equal(exerciseEnvironmentOwner('exercise', answers).facts.external, true);
  assert.equal(exerciseEnvironmentOwner('solutions', answers).facts.role, 'target');
  assert.equal(exerciseEnvironmentOwner('exercise', loaded('\\usepackage{answers}')).owner, 'unresolved');
});

test('genre-example declarations are read from project files, not guessed', () => {
  const qhas = String.raw`\newcounter{GlobalQCounter}
\NewEnviron{question}[1][]{\refstepcounter{GlobalQCounter}\label{q:\theGlobalQCounter}\BODY}{}
\NewEnviron{Mquestion}[1][]{\refstepcounter{GlobalQCounter}\begin{tcolorbox}\BODY\end{tcolorbox}}{}
\newenvironment{answer}{\writeverbatim{theanswers}}{\endwriteverbatim}`;
  const project = loaded('\\usepackage{qhas}\n', {
    readFile: name => name === 'qhas.sty' ? qhas : null,
  });
  const question = exerciseEnvironmentOwner('question', project);
  assert.equal(question.owner, 'document');
  assert.equal(question.localProvider, 'qhas');
  assert.equal(project.definitions.get('question').arity[0], '1');
  assert.equal(project.definitions.get('Mquestion').arity[0], '1');
  assert.equal(exerciseEnvironmentOwner('Mquestion', project).localProvider, 'qhas');
  assert.equal(exerciseEnvironmentOwner('answer', project).localProvider, 'qhas');

  const hefferon = String.raw`\renewenvironment{exparts}{\def\partsitem{\item\relax}\begin{expartslist}}{\end{expartslist}}
\Newassociation{answer}{ans}{answers}`;
  const book = loaded('\\usepackage{answers}\n', {
    readFile: name => name === 'answers.sty' ? hefferon : null,
  });
  // The file name is answers.sty, so the declaration provider stays answers;
  // the source is still not granted as exsheets/exam.
  assert.equal(exerciseEnvironmentOwner('answer', book).provider, 'answers');
  assert.equal(exerciseEnvironmentOwner('exparts', book).owner, 'document');
});

test('slow/bad inputs keep exact Raw bytes', () => {
  const unreadable = loadEnvironmentDefinitions('\\documentclass[jh]{../../jh/examjh}\n', {
    readFile: name => { throw new Error('missing ' + name); },
  });
  assert.equal(exerciseEnvironmentOwner('questions', unreadable).owner, 'unresolved');
  assert.deepEqual(exerciseProviderOptions(unreadable).unresolved.includes('../../jh/examjh'), true);
  const source = '\\begin{questions}\n\\question[5] First\n\\end{questions}';
  const raw = importBlocks(source, {
    engine: 'xelatex', documentClass: 'article',
    environmentDefinitions: loadEnvironmentDefinitions('\\documentclass{article}'),
  });
  assert.equal(raw[0].type, 'raw');
  assert.equal(serialize(raw[0]), source);
  const unclosed = '\\begin{questions}\n\\question First';
  const [closed] = importBlocks(unclosed, {
    engine: 'xelatex', documentClass: 'exam',
    environmentDefinitions: loadEnvironmentDefinitions('\\documentclass{exam}'),
  });
  assert.equal(closed.type, 'raw');
  assert.equal(serialize(closed), unclosed);
});

test('facts keep capture, parameter and external-file boundaries explicit', () => {
  const problem = exerciseEnvironmentFacts('defproblem', loaded('\\usepackage{probsoln}'));
  assert.equal(problem.entries[0].capture, 'database');
  assert.equal(problem.entries[0].optional, 2);
  assert.equal(problem.entries[0].required, 1);
  const answer = exerciseEnvironmentFacts('answer', loaded('\\usepackage{answers}'));
  assert.equal(answer.entries[0].capture, 'verbatim');
  assert.equal(answer.entries[0].external, true);
  const question = exerciseEnvironmentFacts('question', loaded('\\usepackage{exsheets}'));
  assert.equal(question.entries[0].params, '[options]{points}');
  assert.equal(exerciseEnvironmentFacts('unknown-name', loaded('')), null);
});

test('custom environment mapping distinguishes recognized Raw from unresolved', () => {
  assert.equal(exerciseEnvironmentOutcome('questions', loaded('\\documentclass{exam}')).outcome, 'recognized-raw');
  assert.equal(exerciseEnvironmentOutcome('questions', loaded('')).outcome, 'unresolved');
  assert.equal(exerciseEnvironmentOutcome('exer', loaded('\\documentclass{exam}')), null);
  assert.equal(exerciseEnvironmentOutcome('questions',
    loaded('\\documentclass{exam}\\newenvironment{questions}{}{}')).outcome, 'document');
});

test('provider options preserve order, spelling and placeholders', () => {
  const profile = exerciseProviderOptions(loaded(
    '\\documentclass[12pt,addpoints,answers]{exam}\\usepackage[use-files]{xsim}\\usepackage[<options>]{exsheets}'));
  assert.deepEqual(profile.classes[0].options, ['12pt', 'addpoints', 'answers']);
  assert.equal(profile.classes[0].optionsRaw, '12pt,addpoints,answers');
  assert.deepEqual(profile.packages[0].options, ['use-files']);
  assert.deepEqual(profile.packages[1].options, ['<options>']);
  assert.deepEqual(profile.placeholders, ['exsheets']);
  const packages = exercisePackageProfile(loaded('\\usepackage[use-files]{xsim}\\usepackage[usedefaultargs]{probsoln}'));
  assert.deepEqual(packages.map(item => [item.name, item.optionsRaw, item.flags.useFiles]),
    [['xsim', 'use-files', true], ['probsoln', 'usedefaultargs', false]]);
  assert.equal(exercisePackageProfile(loaded('\\usepackage[<options>]{exsheets}'))[0].placeholder, true);
});

test('exam options resolve in source order without normalizing source', () => {
  const text = '\\documentclass[answers,12pt,addpoints]{exam}';
  const a = exerciseClassProfile(loaded(text));
  assert.equal(a.printAnswers, true);
  assert.equal(a.addPoints, true);
  assert.equal(a.size, '12pt');
  assert.equal(a.optionsRaw, 'answers,12pt,addpoints');
  assert.equal(exerciseClassProfile(loaded('\\documentclass[answers,noanswers]{exam}')).printAnswers, false);
  assert.equal(exerciseClassProfile(loaded('\\documentclass[noanswers,answers]{examjh}')).printAnswers, true);
  const relative = exerciseClassProfile(loadEnvironmentDefinitions(
    '\\documentclass[11pt,spaceforname]{../../jh/examjh}\n', {
      readFile: () => { throw new Error('missing'); },
    }));
  assert.equal(relative.className, '../../jh/examjh');
  assert.equal(relative.classFileResolved, false);
  assert.deepEqual(relative.options, ['11pt', 'spaceforname']);
  assert.equal(exerciseClassProfile(loaded('\\documentclass{article}')), null);
});

test('counter profile records provider identity and options without inventing counters', () => {
  const profile = counterProfile('\\documentclass[noanswers, nolegalese, 11pt]{examjh}\\usepackage[use-files]{xsim}\\usepackage[<options>]{exsheets}');
  assert.deepEqual(profile.exerciseProviders.classes[0],
    {name: 'examjh', optionsRaw: 'noanswers, nolegalese, 11pt', options: ['noanswers', 'nolegalese', '11pt']});
  assert.equal(profile.exerciseProviders.packages[0].name, 'xsim');
  assert.equal(profile.exerciseProviders.packages[0].optionsRaw, 'use-files');
  assert.deepEqual(profile.exerciseProviders.placeholders, ['exsheets']);
  assert.equal(typeof profile.exerciseProviders, 'object');
  assert.equal(profile.formats.questions, undefined, 'no play-pretend exam counter format');
});

test('declarations are extracted with their literal source bytes', () => {
  const text = '\\usepackage{xsim}\n\\DeclareExerciseType{task}{exercise-env=task, solution-env=tasksol}\n' +
    '\\usepackage{exsheets}\n\\NewQuSolPair{quiz}{quizsolution}\n' +
    '\\usepackage{answers}\n\\Newassociation{answer}{ans}{answers}';
  const parsed = parseEnvironmentDefinitions(text);
  assert.equal(parsed.exerciseDeclarations.length, 3);
  assert.equal(parsed.exerciseDeclarations[0].exerciseEnv, 'task');
  assert.equal(parsed.exerciseDeclarations[0].solutionEnv, 'tasksol');
  assert.equal(parsed.exerciseDeclarations[1].exerciseEnv, 'quiz');
  assert.equal(parsed.exerciseDeclarations[2].target, 'ans');
  for (const declaration of parsed.exerciseDeclarations)
    assert.ok(text.includes(declaration.source), declaration.kind);
});

test('ambiguous exercise package declarations leave the body in exact source', () => {
  for (const [preamble, name, header, issue] of [
    ['\\usepackage{probsoln}\n\\usepackage[usedefaultargs]{probsoln}', 'defproblem', '{task}', 'conflicting package options'],
    ['\\usepackage[x=\\csname y\\endcsname]{xsim}', 'exercise', '', 'nonliteral options'],
    ['\\usepackage[<options>]{exsheets}', 'question', '{3}', 'placeholder options'],
    ['\\usepackage[mode=...]{xsim}', 'exercise', '', 'placeholder options'],
    ['\\ifdraft\\usepackage{xsim}\\fi', 'exercise', '', 'package load outside document scope'],
    ['{\\usepackage{xsim}}', 'exercise', '', 'package load outside document scope'],
  ]) {
    const body = '\\begin{' + name + '}' + header + '\nA body $x+y$. % keep\n\\end{' + name + '}';
    for (const engine of ['xelatex', 'lualatex']) {
      const definitions = loaded(preamble, {engine});
      const [provider] = exercisePackageProfile(definitions);
      assert.equal(provider.issue, issue, preamble);
      assert.equal(environmentOwner(name, definitions).owner, 'unresolved', preamble);
      const [node] = importBlocks(body, {engine, documentClass: 'article', environmentDefinitions: definitions});
      assert.equal(node.type, 'raw', preamble);
      assert.equal(serialize(node), body);
    }
  }
});

test('a repeat with a subset of options preserves the first load, editability and source', () => {
  const preamble = '\\usepackage [ usedefaultargs ] {probsoln}\n\\usepackage{probsoln}';
  const definitions = loaded(preamble);
  const [provider] = exercisePackageProfile(definitions);
  assert.equal(preamble.slice(provider.from, provider.to), '\\usepackage [ usedefaultargs ] {probsoln}');
  assert.equal(provider.optionsRaw, ' usedefaultargs ');
  assert.equal(provider.repeatedLoads.length, 1);
  assert.equal(provider.latexOptionClashes.length, 0);
  assert.equal(provider.issue, null);
  const body = '\\begin{defproblem}{task}\nA body $x+y$.\n\\end{defproblem}';
  const [node] = importBlocks(body, {engine: 'xelatex', documentClass: 'article', environmentDefinitions: definitions});
  assert.equal(node.type, 'blockquote');
  assert.equal(serialize(node), body);

  const duplicate = '\\usepackage{xsim}\\usepackage{exsheets}\\usepackage{xsim}';
  assert.equal(owner(duplicate, 'solution').provider, 'exsheets');
  const conditional = exercisePackageProfile(loaded('\\ifdraft\\usepackage{xsim}\\fi'))[0];
  assert.equal(conditional.ignoredLoads[0].scope, 'conditional');
  const reference = exercisePackageProfile(loaded('\\usepackage{texosquery,bookjh}'));
  assert.equal(reference[0].role, 'utility');
  assert.equal(reference[1].referenceAvailability, 'unavailable');
});
