import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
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

function compile(name, source) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-probsoln-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source);
    for (let i = 0; i < 2; i++)
      execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', name + '.tex'], {
        cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
      });
    const pdf = join(dir, name + '.pdf');
    assert.ok(existsSync(pdf), 'XeLaTeX produced a PDF');
    return execFileSync(pdftotextBinary(), ['-enc', 'UTF-8', pdf, '-'], {
      cwd: dir, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
    }).replace(/\s+/g, ' ').trim();
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

const body = String.raw`\documentclass{article}
\usepackage{probsoln}
\begin{defproblem}{p1}
Problem text.
\begin{onlysolution}
Solution text.
\end{onlysolution}
\end{defproblem}
\begin{document}
\useproblem{p1}
\end{document}
`;

test('probsoln onlyproblem/onlysolution follow showanswers state', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const hidden = compile('prob-hidden', body);
  assert.match(hidden, /Problem text/);
  assert.doesNotMatch(hidden, /Solution text/);
  const shown = compile('prob-shown', body.replace('\\begin{document}', '\\showanswers\n\\begin{document}'));
  assert.match(shown, /Problem text/);
  assert.match(shown, /Solution text/);
});

test('probsoln useproblem reuses a document definition deterministically', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const reused = String.raw`\documentclass{article}
\usepackage{probsoln}
\begin{defproblem}{sum}
What is $1+2$?
\begin{onlysolution}
It is $3$.
\end{onlysolution}
\end{defproblem}
\begin{document}
\showanswers
\useproblem{sum}
\end{document}
`;
  const result = compile('prob-reuse', reused);
  assert.match(result, /What is/);
  assert.match(result, /It is/);
});
