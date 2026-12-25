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

function compile(name, source, runs = 2) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-exsheets-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source);
    for (let i = 0; i < runs; i++)
      execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', name + '.tex'], {
        cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
      });
    const pdf = join(dir, name + '.pdf');
    assert.ok(existsSync(pdf), 'XeLaTeX produced a PDF');
    const text = execFileSync(pdftotextBinary(), ['-enc', 'UTF-8', pdf, '-'], {
      cwd: dir, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
    }).replace(/\s+/g, ' ').trim();
    const files = Object.fromEntries(readdirSync(dir).map(file =>
      [file, readFileSync(join(dir, file), 'utf8')]));
    return {text, files};
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

const base = String.raw`\documentclass{article}
\usepackage{exsheets}
\begin{document}
\begin{question}{5}
First question.
\end{question}
\begin{solution}
First solution.
\end{solution}
\begin{question}[print=false]{2}
Hidden question.
\end{question}
\begin{question*}{1}
Star question.
\end{question*}
\end{document}
`;
// question* needs a declaration; keep the default-pair fixture separate.
const defaultPair = String.raw`\documentclass{article}
\usepackage{exsheets}
\begin{document}
\begin{question}{5}
First question.
\end{question}
\begin{solution}
First solution.
\end{solution}
\begin{question}[print=false]{2}
Hidden question.
\end{question}
\printsolutions
\end{document}
`;

test('exsheets default question/solution save and print solutions per exsheets rules', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const hidden = compile('ex-hidden', defaultPair.replace('\\printsolutions', ''));
  assert.match(hidden.text, /First question/);
  assert.doesNotMatch(hidden.text, /Hidden question/);
  assert.doesNotMatch(hidden.text, /First solution/);
  const printed = compile('ex-printed', defaultPair);
  assert.match(printed.text, /First question/);
  assert.match(printed.text, /First solution/);
  assert.doesNotMatch(printed.text, /Hidden question/);
});

test('exsheets custom NewQuSolPair works without changing global defaults', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const custom = String.raw`\documentclass{article}
\usepackage{exsheets}
\NewQuSolPair{question*}{solution*}
\begin{document}
\begin{question*}{1}
Star question.
\end{question*}
\begin{solution*}
Star solution.
\end{solution*}
\printsolutions
\end{document}
`;
  const result = compile('ex-custom', custom);
  assert.match(result.text, /Star question/);
  assert.match(result.text, /Star solution/);
});

test('exsheets-listings writes and reuses its .lst files', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const listing = String.raw`\documentclass{article}
\usepackage{exsheets-listings}
\begin{document}
\begin{lstquestion}
listing line
\end{lstquestion}
\printsolutions
\end{document}
`;
  const result = compile('ex-lst', listing);
  const lst = Object.entries(result.files).filter(([name]) => /-ex\d+\.lst$/.test(name));
  assert.equal(lst.length, 1, 'one question .lst file');
  assert.match(lst[0][1], /listing line/);
  assert.match(result.text, /listing line/);
});
