import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const available = (() => {
  try {
    execFileSync('xelatex', ['--version'], {stdio: 'ignore'});
    execFileSync(pdftotextBinary(), ['-v'], {stdio: 'ignore'});
    return true;
  } catch { return false; }
})();

function run(name, source, runs = 1) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-xsim-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source);
    let last = null;
    for (let i = 0; i < runs; i++)
      last = execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', name + '.tex'], {
        cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
      });
    const pdf = join(dir, name + '.pdf');
    assert.ok(existsSync(pdf), 'XeLaTeX produced a PDF');
    const text = execFileSync(pdftotextBinary(), ['-enc', 'UTF-8', pdf, '-'], {
      cwd: dir, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
    }).replace(/\s+/g, ' ').trim();
    const files = Object.fromEntries(readdirSync(dir).map(file =>
      [file, readFileSync(join(dir, file))]));
    return {dir, text, files, log: last};
  } catch (error) {
    rmSync(dir, {recursive: true, force: true});
    throw error;
  }
}

const source = String.raw`\documentclass{article}
\usepackage[use-files]{xsim}
\begin{document}
\begin{exercise}
Body of exercise.
\end{exercise}
\begin{solution}
Body of solution.
\end{solution}
\end{document}
`;

test('xsim use-files writes, reuses and reproduces the exercise/solution bodies', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const first = run('one', source, 2);
  try {
    const exercise = first.files['one-exercise-1-exercise-body.tex'];
    const solution = first.files['one-exercise-1-solution-body.tex'];
    assert.ok(exercise, 'exercise body file exists');
    assert.ok(solution, 'solution body file exists');
    assert.match(exercise.toString('utf8'), /Body of exercise\./);
    assert.match(solution.toString('utf8'), /Body of solution\./);
    assert.match(first.text, /Exercise 1/);
    assert.match(first.text, /Body of exercise\./);
    assert.doesNotMatch(first.text, /Body of solution\./, 'solution is hidden by default');
    assert.match(first.log, /one-exercise-1-exercise-body\.tex/);

    const before = {exercise: exercise.toString('hex'), solution: solution.toString('hex'),
      text: first.text};
    const second = run('one', source, 2);
    try {
      assert.equal(second.files['one-exercise-1-exercise-body.tex'].toString('hex'), before.exercise);
      assert.equal(second.files['one-exercise-1-solution-body.tex'].toString('hex'), before.solution);
      assert.equal(second.text, before.text);
    } finally {
      rmSync(second.dir, {recursive: true, force: true});
    }
  } finally {
    rmSync(first.dir, {recursive: true, force: true});
  }
});

test('xsim no-files does not create body files and still hides the solution', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const noFiles = source.replace('[use-files]', '[no-files]');
  const result = run('no-files', noFiles, 2);
  try {
    assert.equal(Object.keys(result.files).some(file => /-body\.tex$/.test(file)), false);
    assert.match(result.text, /Body of exercise\./);
    assert.doesNotMatch(result.text, /Body of solution\./);
  } finally {
    rmSync(result.dir, {recursive: true, force: true});
  }
});

test('xsim clear-aux converges over repeated runs', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const clear = source.replace('[use-files]', '[use-files,clear-aux]');
  const first = run('clear', clear, 1);
  try {
    const stable = run('clear', clear, 3);
    try {
      assert.equal(stable.text, first.text);
    } finally {
      rmSync(stable.dir, {recursive: true, force: true});
    }
  } finally {
    rmSync(first.dir, {recursive: true, force: true});
  }
});

test('xsimverb writes its captured verbatim bytes', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const write = String.raw`\documentclass{article}
\usepackage{xsimverb}
\NewDocumentEnvironment{mycode}{}
  {\XSIMfilewritestart{demo.tex}}
  {\XSIMfilewritestop}
\begin{document}
\begin{mycode}
verbfileline
\end{mycode}
\input{demo.tex}
\end{document}
`;
  const result = run('verb', write, 1);
  try {
    const file = result.files['demo.tex'];
    assert.ok(file, 'xsimverb wrote demo.tex');
    assert.match(file.toString('utf8'), /verbfileline/);
  } finally {
    rmSync(result.dir, {recursive: true, force: true});
  }
});
