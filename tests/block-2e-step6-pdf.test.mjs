import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const have = command => {
  try {
    if (/[\\/]/.test(command) || command.endsWith('.exe')) {
      execFileSync(command, ['-v'], {stdio: 'ignore'});
      return true;
    }
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'});
    return true;
  } catch { return false; }
};
const haveXeLaTeX = have('xelatex');
const haveBbox = have(pdftotextBinary());
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024,
});

function bboxPages(pdf, cwd) {
  run(pdftotextBinary(), ['-bbox', '-enc', 'UTF-8', pdf, pdf.replace(/\.pdf$/, '.xhtml')], cwd);
  const xhtml = readFileSync(join(cwd, pdf.replace(/\.pdf$/, '.xhtml')), 'utf8');
  return [...xhtml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)].map(match => {
    const words = [];
    for (const word of match[2].matchAll(/<word\b([^>]*)>([\s\S]*?)<\/word>/g)) {
      const attrs = Object.fromEntries([...word[1].matchAll(/([A-Za-z]+)="([^"]*)"/g)]
        .map(attribute => [attribute[1], attribute[2]]));
      words.push({text: word[2].replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&'),
      x: Number(attrs.xMin), y: Number(attrs.yMin),
      right: Number(attrs.xMax), bottom: Number(attrs.yMax)});
    }
    return {words};
  });
}
const findWord = (pages, text) => {
  for (const [page, body] of pages.entries()) {
    const word = body.words.find(candidate => candidate.text === text);
    if (word) return {...word, page};
  }
  return null;
};
const interleaved = (before, caption, after) => Boolean(before && caption && after &&
  before.page === caption.page && caption.page === after.page &&
  before.y < caption.y && caption.y < after.y);

function compile(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  return {
    log,
    aux: readFileSync(join(root, `${name}.aux`), 'utf8'),
    lof: (() => { try { return readFileSync(join(root, `${name}.lof`), 'utf8'); }
      catch { return ''; } })(),
  };
}

const preamble = () => String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
`;

test('XeLaTeX distinguishes fixed H from a deferred h and keeps custom counters', {
  skip: haveXeLaTeX && haveBbox ? false : 'xelatex/pdftotext not available',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step6-'));
  try {
    const floatSource = preamble() + String.raw`\usepackage{float}
\usepackage{here}
\floatstyle{plain}
\newfloat{example}{htbp}{loe}[section]
\floatstyle{ruled}
\restylefloat{example}
\floatplacement{example}{H}
\begin{document}
\section{One}
HBefore
\begin{example}[H]
\caption{HCFLOAT}\label{ex:h}
\end{example}
HAfter

DBefore
\begin{example}
\caption{DEFAULTFLOAT}\label{ex:default}
\end{example}
DAfter
\clearpage
hBefore
\par\vspace{0.82\textheight}
\begin{example}[h]
\rule{\linewidth}{0.25\textheight}
\caption{hCFLOAT}\label{ex:h-lower}
\end{example}
hAfter
\end{document}
`;
    const floatResult = compile(root, 'float', floatSource);
    assert.match(floatResult.aux, /\\newlabel\{ex:h\}\{\{1\.1\}\{/);
    assert.match(floatResult.aux, /\\newlabel\{ex:default\}\{\{1\.2\}\{/);
    assert.match(floatResult.aux, /\\newlabel\{ex:h-lower\}\{\{1\.3\}\{/);

    const pages = bboxPages('float.pdf', root);
    assert.ok(interleaved(findWord(pages, 'HBefore'), findWord(pages, 'HCFLOAT'),
      findWord(pages, 'HAfter')), 'explicit [H] stays between adjacent text');
    assert.ok(interleaved(findWord(pages, 'DBefore'), findWord(pages, 'DEFAULTFLOAT'),
      findWord(pages, 'DAfter')), '\\floatplacement H is the default placement');
    assert.equal(interleaved(findWord(pages, 'hBefore'), findWord(pages, 'hCFLOAT'),
      findWord(pages, 'hAfter')), false, '[h] is deferred instead of fixed');

    const newfloatSource = preamble() + String.raw`\usepackage{float}
\usepackage{newfloat}
\DeclareFloatingEnvironment[fileext=lof,placement=H,name=Example]{example}
\DeclareFloatingEnvironment[fileext=lof,placement=H,name=Problem]{problem}
\begin{document}
\listoffigures
\begin{example}[H]
\caption{EXONE}\label{ex:a}
\end{example}
\begin{problem}[H]
\caption{PROONE}\label{pr:a}
\end{problem}
\begin{figure}[H]
\caption{FIGONE}\label{fig:a}
\end{figure}
Refs: \ref{ex:a} \ref{pr:a} \ref{fig:a}
\end{document}
`;
    const newfloatResult = compile(root, 'newfloat', newfloatSource);
    assert.match(newfloatResult.aux, /\\newlabel\{ex:a\}\{\{1\}\{/);
    assert.match(newfloatResult.aux, /\\newlabel\{pr:a\}\{\{1\}\{/);
    assert.match(newfloatResult.aux, /\\newlabel\{fig:a\}\{\{1\}\{/);
    assert.equal((newfloatResult.lof.match(/\\contentsline \{example\}/g) ?? []).length, 1);
    assert.equal((newfloatResult.lof.match(/\\contentsline \{problem\}/g) ?? []).length, 1);
    assert.equal((newfloatResult.lof.match(/\\contentsline \{figure\}/g) ?? []).length, 1);
    const listText = run(pdftotextBinary(), ['newfloat.pdf', '-'], root);
    for (const text of ['EXONE', 'PROONE', 'FIGONE']) {
      assert.ok(listText.includes(text), `${text} is in the shared list of figures`);
    }
    assert.match(listText, /Refs: 1 1 1/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
