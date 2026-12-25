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
      x: Number(attrs.xMin), y: Number(attrs.yMin)});
    }
    return {words};
  });
}
const findWord = (pages, text) => {
  for (const [page, body] of pages.entries()) {
    if (body.words.some(candidate => candidate.text === text)) return page;
  }
  return null;
};
const findWordLast = (pages, text) => {
  for (let page = pages.length - 1; page >= 0; page--) {
    if (pages[page].words.some(candidate => candidate.text === text)) return page;
  }
  return null;
};
const labelPage = (aux, key) => {
  const match = new RegExp('\\\\newlabel\\{' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\}\\{\\{[^}]*\\}\\{(\\d+)\\}').exec(aux);
  return match ? Number(match[1]) : null;
};
const listPages = (list, caption) => {
  for (const line of list.split(/\r?\n/)) {
    if (!line.includes('{figure}') || !line.includes(caption)) continue;
    const after = line.slice(line.indexOf(caption) + caption.length);
    const match = /\{(\d+)\}/.exec(after);
    if (match) return Number(match[1]);
  }
  return null;
};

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
\usepackage{graphicx}
\usepackage{float}
\usepackage{floatpagestyle}
`;

test('XeLaTeX float pages, empty floatpagestyle, clearpage and list pages agree', {
  skip: haveXeLaTeX && haveBbox ? false : 'xelatex/pdftotext not available',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step7-'));
  try {
    const source = preamble() + String.raw`\begin{document}
\listoffigures
Page one text.
\begin{figure}[p]
\centering
\emptyfloatpage
\rule{0.75\linewidth}{0.72\textheight}
\caption{BIGONE}\label{fig:one}
\end{figure}
Between floats \pageref{fig:one}.
\begin{figure}[p]
\centering
\emptyfloatpage
\rule{0.75\linewidth}{0.72\textheight}
\caption{BIGTWO}\label{fig:two}
\end{figure}
\clearpage
After refs: \ref{fig:one} on \pageref{fig:one}; \ref{fig:two} on \pageref{fig:two}.
\end{document}
`;
    const result = compile(root, 'floatpages', source);
    const one = labelPage(result.aux, 'fig:one');
    const two = labelPage(result.aux, 'fig:two');
    assert.equal(one, 2);
    assert.equal(two, 3);
    assert.equal(listPages(result.lof, 'BIGONE'), one);
    assert.equal(listPages(result.lof, 'BIGTWO'), two);

    const pages = bboxPages('floatpages.pdf', root);
    assert.equal(findWordLast(pages, 'BIGONE') + 1, one);
    assert.equal(findWordLast(pages, 'BIGTWO') + 1, two);
    assert.equal(pages[one - 1].words.some(word => word.text === String(one)), false,
      'float page uses the empty float page style');
    assert.equal(pages[two - 1].words.some(word => word.text === String(two)), false,
      'second float page uses the empty float page style');
    assert.equal(pages[two].words.some(word => word.text === String(two + 1)), true,
      'the text page after the floats still shows its number');
    const text = run(pdftotextBinary(), ['floatpages.pdf', '-'], root).replace(/\s+/g, ' ');
    assert.match(text, new RegExp('After refs: 1 on ' + one + '; 2 on ' + two));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX top/bottom counters, fraction rejection and ! placement match the output routine', {
  skip: haveXeLaTeX && haveBbox ? false : 'xelatex/pdftotext not available',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step7-counts-'));
  try {
    const countSource = preamble() + String.raw`\setcounter{topnumber}{1}
\renewcommand{\topfraction}{.9}
\begin{document}
Alpha
\begin{figure}[t]
\centering\rule{0.5\linewidth}{0.15\textheight}
\caption{TOPONE}\label{fig:top1}
\end{figure}
Bravo
\begin{figure}[t]
\centering\rule{0.5\linewidth}{0.15\textheight}
\caption{TOPTWO}\label{fig:top2}
\end{figure}
Charlie
\end{document}
`;
    const counts = compile(root, 'counts', countSource);
    assert.equal(labelPage(counts.aux, 'fig:top1'), 1);
    assert.equal(labelPage(counts.aux, 'fig:top2'), 2);
    const countPages = bboxPages('counts.pdf', root);
    assert.equal(findWord(countPages, 'TOPONE') + 1, 1);
    assert.equal(findWord(countPages, 'TOPTWO') + 1, 2);

    const bangSource = preamble() + String.raw`\setcounter{topnumber}{1}
\setcounter{bottomnumber}{0}
\renewcommand{\topfraction}{.1}
\begin{document}
Alpha
\begin{figure}[!t]
\centering\rule{0.5\linewidth}{0.15\textheight}
\caption{BANGTOP}\label{fig:bang}
\end{figure}
Bravo
\begin{figure}[!b]
\centering\rule{0.5\linewidth}{0.10\textheight}
\caption{BANGBOT}\label{fig:bangb}
\end{figure}
Charlie
\begin{figure}[t]
\centering\rule{0.5\linewidth}{0.15\textheight}
\caption{REJECT}\label{fig:reject}
\end{figure}
End
\end{document}
`;
    const bang = compile(root, 'bang', bangSource);
    assert.equal(labelPage(bang.aux, 'fig:bang'), 1);
    assert.equal(labelPage(bang.aux, 'fig:bangb'), 1);
    assert.equal(labelPage(bang.aux, 'fig:reject'), 2);
    const bangPages = bboxPages('bang.pdf', root);
    assert.equal(findWord(bangPages, 'BANGTOP') + 1, 1);
    assert.equal(findWord(bangPages, 'BANGBOT') + 1, 1);
    assert.equal(findWord(bangPages, 'REJECT') + 1, 2);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
