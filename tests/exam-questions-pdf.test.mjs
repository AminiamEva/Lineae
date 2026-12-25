import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = readFileSync(join(here, 'fixtures', 'xelatex-3c', 'exam', 'basic.tex'), 'utf8');
const available = (() => {
  try {
    execFileSync('xelatex', ['--version'], {stdio: 'ignore'});
    execFileSync(pdftotextBinary(), ['-v'], {stdio: 'ignore'});
    return true;
  } catch { return false; }
})();

function compile(name, source) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-exam-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source);
    for (let run = 0; run < 2; run++)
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

function compileWords(name, source) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-exam-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source);
    for (let run = 0; run < 2; run++)
      execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', name + '.tex'], {
        cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
      });
    const pdf = join(dir, name + '.pdf');
    const xhtml = join(dir, 'words.xhtml');
    execFileSync(pdftotextBinary(), ['-bbox', pdf, xhtml], {
      cwd: dir, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024,
    });
    return [...readFileSync(xhtml, 'utf8').matchAll(
      /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map(([, xMin, yMin, xMax, yMax, text]) => ({xMin: Number(xMin), yMin: Number(yMin),
        xMax: Number(xMax), yMax: Number(yMax), text}));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
const wordTop = (words, text) => {
  const found = words.find(word => word.text === text);
  assert.ok(found, 'PDF has ' + text);
  return found.yMin;
};

test('XeLaTeX exam questions, parts, points and refs match the rebuilt source', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const start = fixture.indexOf('\\begin{document}') + '\\begin{document}'.length;
  const end = fixture.lastIndexOf('\\end{document}');
  const body = fixture.slice(start, end);
  const definitions = loadEnvironmentDefinitions(fixture.slice(0, start));
  const rebuiltBody = importBlocks(body, {
    engine: 'xelatex', documentClass: 'exam', environmentDefinitions: definitions,
  }).map(node => serialize(node)).join('').trim();
  assert.equal(rebuiltBody, body.trim(), 'source-backed exam body round-trips');
  const rebuilt = fixture.slice(0, start) + '\n' + rebuiltBody + '\n' + fixture.slice(end);
  const originalText = compile('exam-original', fixture);
  const rebuiltText = compile('exam-rebuilt', rebuilt);
  assert.equal(rebuiltText, originalText, 'rebuilt PDF text');
  assert.match(originalText, /1\. \(5 points\) First question/);
  assert.match(originalText, /\(a\) \(2 points\) First part/);
  assert.match(originalText, /i\. \(1\/2 point\) Subpart one/);
  assert.match(originalText, /\(b\) Second part/);
  assert.match(originalText, /2\. \(3 points\) Second question; see 1 and i\./);
});

test('answers/noanswers option changes only print-answer visibility', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const question = '\\begin{questions}\\question[1] Q\\begin{solution}Hidden answer\\end{solution}\\end{questions}';
  const make = options => '\\documentclass[' + options + ']{exam}\\begin{document}\n' +
    question + '\n\\end{document}\n';
  const hidden = compile('exam-noanswers', make('noanswers'));
  const shown = compile('exam-answers', make('answers'));
  assert.doesNotMatch(hidden, /Hidden answer/);
  assert.match(shown, /Hidden answer/);
  assert.match(shown, /1\. \(1 point\) Q/);
});

test('cancelspace drops the optional solution space only while answers are hidden', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const make = options => '\\documentclass[' + options + ']{exam}\\begin{document}\n' +
    '\\begin{questions}\\question Q\\begin{solution}[2in]Hidden\\end{solution}\\end{questions}\nAfter\n\\end{document}\n';
  const spaced = compileWords('exam-space', make(''));
  const cancelled = compileWords('exam-cancelspace', make('cancelspace'));
  const answered = compileWords('exam-space-answers', make('cancelspace,answers'));
  assert.ok(wordTop(spaced, 'After') - wordTop(cancelled, 'After') > 30,
    'cancelspace removes the hidden 2in answer space');
  assert.ok(answered.some(word => word.text === 'Hidden'), 'answers prints the solution');
});

test('solutionbox keeps its mandatory size and changes from an empty box to a filled box', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const make = options => '\\documentclass[' + options + ']{exam}\\begin{document}\n' +
    '\\begin{questions}\\question Q\\begin{solutionbox}{2cm}Boxed answer\\end{solutionbox}\\end{questions}\nAfter\n\\end{document}\n';
  const hiddenWords = compileWords('exam-box-hidden', make('noanswers'));
  const shownWords = compileWords('exam-box-shown', make('answers'));
  const plainWords = compileWords('exam-box-plain',
    '\\documentclass{exam}\\begin{document}\n\\begin{questions}\\question Q\\end{questions}\nAfter\n\\end{document}\n');
  assert.ok(!hiddenWords.some(word => word.text === 'Boxed'), 'hidden solutionbox omits answer text');
  assert.ok(shownWords.some(word => word.text === 'Boxed'), 'shown solutionbox prints answer text');
  assert.ok(wordTop(hiddenWords, 'After') - wordTop(plainWords, 'After') > 50,
    'the empty hidden box still occupies its mandatory size');
});

test('choices/oneparchoices preserve item layout and correct-choice spelling', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const make = (environment, options) => '\\documentclass[' + options + ']{exam}\\begin{document}\n' +
    '\\begin{questions}\\question Q\\begin{' + environment + '}' +
    '\\choice One\\CorrectChoice Two\\choice Three\\end{' + environment + '}' +
    '\\end{questions}\\end{document}\n';
  const choices = compileWords('exam-choices-pdf', make('choices', ''));
  const onePar = compileWords('exam-oneparchoices-pdf', make('oneparchoices', ''));
  assert.ok(wordTop(choices, 'Two') > wordTop(choices, 'One'), 'choices stack vertically');
  assert.ok(Math.abs(wordTop(onePar, 'Two') - wordTop(onePar, 'One')) < 1,
    'oneparchoices keep choices on one line');
  const shown = compile('exam-choices-answers', make('choices', 'answers'));
  assert.match(shown, /A\. One B\. Two C\. Three/);
});
