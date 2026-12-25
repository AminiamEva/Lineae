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
const haveFonts = have(popplerBinary('pdffonts'));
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
    return {words, height: Number(/height="([\d.]+)"/.exec(match[1])?.[1] ?? 842)};
  });
}

function rows(page) {
  const list = [];
  for (const word of [...page.words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = list.find(candidate => Math.abs(candidate.top - word.y) <= 3);
    if (row) {
      row.words.push(word); row.top = Math.min(row.top, word.y);
      row.bottom = Math.max(row.bottom, word.bottom);
      row.left = Math.min(row.left, word.x); row.right = Math.max(row.right, word.x);
    } else list.push({top: word.y, bottom: word.bottom, left: word.x, right: word.right, words: [word]});
  }
  return list.map(row => ({...row, text: row.words.map(word => word.text).join('')}));
}

const preamble = (packages = '') => String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
${packages}
\begin{document}
`;

const subcaptionSource = () => preamble(String.raw`\usepackage{subcaption}`) + String.raw`
\begin{figure}[htbp]\centering
\begin{subfigure}{.45\textwidth}\rule{2cm}{1cm}\caption[中文短标题]{Long child 中文 English}\label{fig:a}\end{subfigure}\hfill
\begin{subfigure}{.45\textwidth}\rule{2cm}{1cm}\caption{Second}\label{fig:b}\end{subfigure}
\caption{Main group}\label{fig:g}
\end{figure}
Refs: a=\ref{fig:a} sub=\subref{fig:a} page=\pageref{fig:a} main=\ref{fig:g}
\end{document}
`;

const legacySource = options => preamble(String.raw`\usepackage[${options}]{subfigure}
\setcounter{lofdepth}{2}`) + String.raw`
\listoffigures
\begin{figure}[htbp]\centering
\subfigure[中文短标题 legacy caption text that is deliberately long enough to wrap onto several lines in the narrow subfigure box]{\rule{7cm}{1cm}\label{fig:a}}\hfill
\subfigure[Second]{\rule{2cm}{1cm}\label{fig:b}}
\caption{Legacy main}\label{fig:g}
\end{figure}
Sub=\subref{fig:a} Ref=\ref{fig:a} Page=\pageref{fig:a}
\end{document}
`;

const subfigSource = (options, {lists = false, continued = false} = {}) => preamble(String.raw`\usepackage[${options}]{subfig}`) +
  '\\listoffigures\n' + (lists ? '\\listoftables\n' : '') + String.raw`
\begin{figure}[htbp]\centering
\subfloat[中文短标题][subfig caption text that is deliberately long enough to wrap]{\rule{4cm}{1cm}\label{fig:a}}\hfill
\subfloat[Second]{OBJ\label{fig:b}}
\caption{Subfig main}\label{fig:g}
\end{figure}
` + (continued ? String.raw`
\begin{figure}[htbp]\ContinuedFloat\centering
\subfloat[Third]{OBJ\label{fig:c}}\hfill
\subfloat[Fourth]{OBJ\label{fig:d}}
\caption{Subfig main (cont.)}\label{fig:g2}
\end{figure}
` : '') + String.raw`
Sub=\subref{fig:a} Substar=\subref*{fig:a} Ref=\ref{fig:a} Page=\pageref{fig:a} Main=\ref{fig:g}
\end{document}
`;

const topSource = () => preamble(String.raw`\usepackage[position=top]{subfig}`) + String.raw`
\begin{figure}[htbp]\centering
\subfloat[TOP]{OBJ\label{fig:a}}\hfill
\subfloat[Second]{OBJ\label{fig:b}}
\caption{Top main}\label{fig:g}
\end{figure}
\end{document}
`;

const gapSource = options => preamble(String.raw`\usepackage[${options}]{subfig}`) + String.raw`
\begin{figure}[htbp]\centering
\subfloat[Short]{OBJ\label{fig:a}}\hfill
\subfloat[Second]{OBJ\label{fig:b}}
\caption{Gap main}\label{fig:g}
\end{figure}
\end{document}
`;

function compile(root, name, source, {twice = true} = {}) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  if (twice) run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  const aux = readFileSync(join(root, `${name}.aux`), 'utf8');
  return {log, aux};
}

test('XeLaTeX subcaption/subfig/subfigure counters, subrefs, lists and continued floats agree', {
  skip: haveXeLaTeX && haveBbox ? false : 'xelatex/pdftotext not available',
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step5-'));
  try {
    const caption = compile(root, 'subcaption', subcaptionSource());
    assert.match(caption.aux, /\\newlabel\{fig:a\}\{\{1a\}\{1\}/);
    assert.match(caption.aux, /\\newlabel\{sub@fig:a\}\{\{a\}\{1\}/);
    assert.match(caption.aux, /\\newlabel\{fig:g\}\{\{1\}\{1\}/);
    const captionText = run(pdftotextBinary(), ['subcaption.pdf', '-'], root);
    assert.match(captionText, /a=1a sub=a page=1 main=1/);

    const legacy = compile(root, 'legacy', legacySource('hang'));
    assert.match(legacy.aux, /\\newlabel\{fig:a\}\{\{1\(a\)\}\{1\}/);
    assert.match(legacy.aux, /\\newlabel\{sub@fig:a\}\{\{\(a\)\}\{1\}/);
    const legacyLof = readFileSync(join(root, 'legacy.lof'), 'utf8');
    assert.match(legacyLof, /\\contentsline \{subfigure\}\{\\numberline \{\(a\)\}\{.*中文短标题/);
    const legacyText = run(pdftotextBinary(), ['legacy.pdf', '-'], root);
    assert.match(legacyText, /Sub=\(a\) Ref=1\(a\) Page=1/);
    assert.match(legacyText, /\(a\)\s+中文短标题/);
    const legacyRows = bboxPages('legacy.pdf', root).flatMap(rows);
    const legacyCaptionRows = legacyRows.filter(row => /中文短标题|wrap|lines/.test(row.text));
    assert.ok(legacyCaptionRows.length >= 2, 'legacy hang caption wraps');
    assert.ok(legacyCaptionRows[1].left > legacyCaptionRows[0].left + 4,
      `legacy hang continuation ${legacyCaptionRows[0].left} -> ${legacyCaptionRows[1].left}`);

    const subfig = compile(root, 'subfig', subfigSource('', { lists: true }));
    assert.match(subfig.aux, /\\newlabel\{fig:a\}\{\{1a\}\{1\}/);
    assert.match(subfig.aux, /\\newlabel\{sub@fig:a\}\{\{\(a\)\}\{a\}/);
    assert.match(subfig.aux, /\\newlabel\{fig:b\}\{\{1b\}\{1\}/);
    const subfigText = run(pdftotextBinary(), ['subfig.pdf', '-'], root);
    assert.match(subfigText, /Sub=\(a\) Substar=a Ref=1a Page=1 Main=1/);
    const defaultLof = readFileSync(join(root, 'subfig.lof'), 'utf8');
    assert.match(defaultLof, /\\contentsline \{subfigure\}\{\\numberline \{\(a\)\}\{.*中文短标题/);
    assert.doesNotMatch(subfigText, /中文短标题/, 'lofdepth=1 hides the subfigure entry');

    const hidden = compile(root, 'captionfalse', subfigSource('caption=false'));
    assert.match(hidden.aux, /\\newlabel\{sub@fig:a\}\{\{\(a\)\}\{a\}/);
    assert.match(run(pdftotextBinary(), ['captionfalse.pdf', '-'], root), /Sub=\(a\)/);

    const altsf = compile(root, 'altsf', subfigSource('config=altsf'));
    assert.match(altsf.aux, /\\newlabel\{sub@fig:a\}\{\{\(a\)\}\{a\}/);
    assert.match(run(pdftotextBinary(), ['altsf.pdf', '-'], root), /Sub=\(a\)/);

    const continued = compile(root, 'continued', subfigSource('lofdepth,lotdepth', { lists: true, continued: true }));
    assert.match(continued.aux, /\\newlabel\{fig:c\}\{\{1c\}\{1\}/);
    assert.match(continued.aux, /\\newlabel\{fig:d\}\{\{1d\}\{1\}/);
    assert.match(continued.aux, /\\newlabel\{fig:g2\}\{\{1\}\{1\}/);
    const continuedLof = readFileSync(join(root, 'continued.lof'), 'utf8');
    assert.equal((continuedLof.match(/\\contentsline \{subfigure\}/g) ?? []).length, 4);
    assert.equal((continuedLof.match(/\\contentsline \{figure\}/g) ?? []).length, 2);
    const continuedText = run(pdftotextBinary(), ['continued.pdf', '-'], root);
    assert.equal((continuedText.match(/\(a\)/g) ?? []).length >= 1, true);

    const options = [
      ['P1020', 'format=default,justification=centerlast,labelfont=up,captionskip=5pt'],
      ['P1021', 'format=hang'],
      ['P1022', 'justification=centerlast'],
      ['P1023', 'justification=centerlast,captionskip=7pt,farskip=0pt'],
      ['P1024', 'justification=justified,font=rm'],
      ['P1025', 'justification=raggedright,singlelinecheck=no,captionskip=7pt'],
      ['P1026', 'labelfont=bf,textfont={sl,bf},lofdepth,lotdepth'],
      ['P1027', 'position=top,nearskip=10pt,lofdepth,lotdepth'],
    ];
    for (const [id, option] of options) {
      const result = compile(root, id, subfigSource(option, { lists: id === 'P1026' || id === 'P1027' }));
      assert.match(result.aux, /\\newlabel\{sub@fig:a\}\{\{\(a\)\}\{a\}/, `${id} subref label`);
      const text = run(pdftotextBinary(), [`${id}.pdf`, '-'], root);
      assert.match(text, /Sub=\(a\)/, `${id} subref`);
      if (id === 'P1026' || id === 'P1027') {
        const lof = readFileSync(join(root, `${id}.lof`), 'utf8');
        assert.match(lof, /\\contentsline \{subfigure\}/, `${id} level-2 list entry`);
        assert.match(text, /中文短标题/, `${id} level-2 list renders in the PDF`);
      }
    }

    if (haveFonts) {
      const p1026Fonts = run(popplerBinary('pdffonts'), ['P1026.pdf'], root);
      assert.match(p1026Fonts, /(?:Bold|Medi|Black)/i, 'P1026 bold sub-label/text');
      assert.match(p1026Fonts, /(?:Italic|Oblique|Slant)/i, 'P1026 italic sub-caption text');
    }

    const top = compile(root, 'top', topSource());
    assert.match(top.aux, /\\newlabel\{sub@fig:a\}\{\{\(a\)\}\{a\}/);
    const topRows = bboxPages('top.pdf', root).flatMap(rows);
    const topCaption = topRows.find(row => /TOP/.test(row.text));
    const topObject = topRows.find(row => /OBJ/.test(row.text));
    assert.ok(topCaption && topObject, 'P1027 caption and object rows');
    assert.ok(topCaption.top < topObject.top, 'P1027 position=top places the subcaption above the object');

    const gap2 = compile(root, 'gap2', gapSource('justification=centerlast'));
    const gap3 = compile(root, 'gap3', gapSource('justification=centerlast,captionskip=7pt,farskip=0pt'));
    const gapOf = name => {
      const pageRows = bboxPages(`${name}.pdf`, root).flatMap(rows);
      const caption = pageRows.find(row => /Short/.test(row.text) && !/OBJ/.test(row.text));
      const object = pageRows.find(row => /OBJ/.test(row.text));
      return caption.top - object.bottom;
    };
    assert.ok(gapOf('gap3') > gapOf('gap2') + 1,
      `captionskip 7pt gap ${gapOf('gap3').toFixed(2)} vs 4pt ${gapOf('gap2').toFixed(2)}`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
