import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {WRAP_PDF_THRESHOLDS} from './compare-wrap-pdf.mjs';

const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skip = !have('xelatex') ? 'xelatex not available'
  : !havePyMuPDF() ? 'PyMuPDF not available' : false;
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024, env: {...process.env, PYTHONIOENCODING: 'utf-8'},
});

const probe = String.raw`
import json, os, sys
import pymupdf
root = sys.argv[1]; name = sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    lines = []
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0: continue
        for line in block.get('lines', []):
            text = ''.join(span.get('text', '') for span in line.get('spans', []))
            if not text.strip(): continue
            origin = line['spans'][0].get('origin', [0, 0])
            spans = [{'text': span.get('text', ''), 'bbox': list(span['bbox']),
                'origin': span.get('origin', [0, 0]), 'font': span.get('font', '')}
                for span in line.get('spans', []) if span.get('text', '').strip()]
            lines.append({'text': text, 'bbox': list(line['bbox']), 'baseline': origin[1],
                'spans': spans})
    images = [{'bbox': list(info['bbox'])} for info in page.get_image_info()]
    drawings = []
    for drawing in page.get_drawings():
        rect = drawing.get('rect')
        if rect is not None: drawings.append([rect.x0, rect.y0, rect.x1, rect.y1])
    pages.append({'width': page.rect.width, 'height': page.rect.height,
        'rotation': page.rotation, 'lines': lines, 'images': images, 'drawings': drawings})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;

function compile(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), probe);
  const result = JSON.parse(run('python', ['probe.py', root, name], root));
  const readOptional = extension => {
    try { return readFileSync(join(root, `${name}.${extension}`), 'utf8'); } catch { return ''; }
  };
  return {
    log, aux: readFileSync(join(root, `${name}.aux`), 'utf8'),
    lof: readOptional('lof'), lot: readOptional('lot'), pages: result.pages,
  };
}

const exportedSource = source => {
  const parsed = parseDocument(source);
  const body = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex'})).map(serialize).join('');
  return exportDocument(parsed, body);
};
const labelPage = (aux, key) => {
  const match = new RegExp('\\\\newlabel\\{' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
    '\\}\\{\\{[^}]*\\}\\{(\\d+)\\}').exec(aux);
  return match ? Number(match[1]) : null;
};
const listPage = (list, needle) => {
  for (const line of list.split(/\r?\n/)) {
    if (!line.includes(needle)) continue;
    const match = /\{(\d+)\}/.exec(line.slice(line.indexOf(needle) + needle.length));
    if (match) return Number(match[1]);
  }
  return null;
};
const allLines = result => result.pages.flatMap((page, index) =>
  page.lines.map(line => ({...line, page: index + 1})));
const linesWith = (result, needle) =>
  allLines(result).filter(line => line.text.includes(needle));
const lineWith = (result, needle) => linesWith(result, needle)[0] ?? null;
const imagesOn = result => result.pages.flatMap((page, index) =>
  page.images.map(image => ({...image, page: index + 1})));
const cmToPt = cm => cm * 72.27 / 2.54;

// The authored and round-tripped sources must produce the same visible page:
// text, break points, page numbers, baselines, image boxes and page rotation.
// Thresholds are the shared compare-wrap-pdf values, not relaxed ones.
function compareGeometry(original, reexported, label) {
  assert.equal(reexported.pages.length, original.pages.length, label + ': page count');
  for (let index = 0; index < original.pages.length; index++) {
    const left = original.pages[index], right = reexported.pages[index];
    assert.ok(Math.abs(left.width - right.width) < 0.5, `${label}: page ${index + 1} width`);
    assert.ok(Math.abs(left.height - right.height) < 0.5, `${label}: page ${index + 1} height`);
    assert.equal(right.rotation, left.rotation, `${label}: page ${index + 1} rotation`);
    assert.equal(right.lines.length, left.lines.length,
      `${label}: page ${index + 1} line count (wrap points)`);
    const leftFirst = left.lines[0]?.baseline ?? 0;
    const rightFirst = right.lines[0]?.baseline ?? 0;
    for (let line = 0; line < left.lines.length; line++) {
      const a = left.lines[line], b = right.lines[line];
      assert.equal(b.text, a.text, `${label}: page ${index + 1} line ${line + 1} text`);
      assert.ok(Math.abs((b.bbox[2] - b.bbox[0]) - (a.bbox[2] - a.bbox[0])) <
        WRAP_PDF_THRESHOLDS.width, `${label}: line ${line + 1} width`);
      assert.ok(Math.abs(b.bbox[0] - a.bbox[0]) < WRAP_PDF_THRESHOLDS.left,
        `${label}: line ${line + 1} left edge`);
      assert.ok(Math.abs((b.baseline - rightFirst) - (a.baseline - leftFirst)) <
        WRAP_PDF_THRESHOLDS.relativeBaseline, `${label}: line ${line + 1} relative baseline`);
      assert.equal(b.spans.length, a.spans.length, `${label}: line ${line + 1} glyph run count`);
      for (let span = 0; span < a.spans.length; span++) {
        assert.equal(b.spans[span].text, a.spans[span].text,
          `${label}: line ${line + 1} span ${span + 1} text`);
        assert.equal(b.spans[span].font, a.spans[span].font,
          `${label}: line ${line + 1} span ${span + 1} font`);
        for (let component = 0; component < 4; component++) {
          assert.ok(Math.abs(b.spans[span].bbox[component] - a.spans[span].bbox[component]) <
            WRAP_PDF_THRESHOLDS.floatBounds, `${label}: glyph bbox line ${line + 1} span ${span + 1}`);
        }
        assert.ok(Math.abs(b.spans[span].origin[1] - a.spans[span].origin[1]) <
          WRAP_PDF_THRESHOLDS.relativeBaseline, `${label}: glyph baseline line ${line + 1}`);
      }
    }
    assert.equal(right.images.length, left.images.length,
      `${label}: page ${index + 1} image count`);
    for (let image = 0; image < left.images.length; image++) {
      for (let component = 0; component < 4; component++) {
        assert.ok(Math.abs(right.images[image].bbox[component] -
          left.images[image].bbox[component]) < WRAP_PDF_THRESHOLDS.floatBounds,
        `${label}: page ${index + 1} image ${image + 1} bounds`);
      }
    }
  }
}

const preamble = (options = '', packages = '') => String.raw`\documentclass${options}{article}
\usepackage[margin=2.5cm,marginparwidth=3cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{graphicx}
${packages}
`;

const longChinese = '多行标题用于测试换行与标点禁则。'.repeat(24);
const articleFigures = preamble('', String.raw`\usepackage{float}
\usepackage{subcaption}
`) + String.raw`\begin{document}
\listoffigures

\section{Figures}

See Figure~\ref{fig:en}, Figure~\ref{fig:long} and Figure~\ref{fig:sub}.

\begin{figure}[H]
\centering
\includegraphics[width=3cm]{unit.png}
\caption{Short English caption.}
\label{fig:en}
\end{figure}

\begin{figure}[H]
\centering
\includegraphics[width=3cm]{unit.png}
\caption[Short Chinese]{LONGCAP ` + longChinese + String.raw`}\label{fig:long}
\end{figure}

\begin{figure}[H]
\centering
\begin{subfigure}[b]{0.4\textwidth}
\centering
\includegraphics[width=\linewidth]{unit.png}
\caption{左图 中文}\label{sub:left}
\end{subfigure}\hfill
\begin{subfigure}{0.4\textwidth}
\centering
\includegraphics[width=\linewidth]{unit.png}
\caption{Right English mixed 中文}\label{sub:right}
\end{subfigure}
\caption{子图组合 mixed subcaptions}\label{fig:sub}
\end{figure}

\begin{figure}[H]
\centering
\includegraphics[width=3cm]{imgtext}
\caption{A PDF image whose text is part of the page content.}\label{fig:imgtext}
\end{figure}

After the figures.
\end{document}
`;

const placement = String.raw`\documentclass[twocolumn]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{graphicx}
\begin{document}
\listoffigures
Text before the top float and a reference to Figure~\ref{fig:top}.

\begin{figure}[t]
\centering
\includegraphics[width=0.6\columnwidth]{unit.png}
\caption{TOPPLACE 中文}\label{fig:top}
\end{figure}

\begin{figure}[b]
\centering
\includegraphics[width=0.6\columnwidth]{unit.png}
\caption{BOTTOMPLACE English}\label{fig:bottom}
\end{figure}

\begin{figure}[p]
\centering
\includegraphics[width=8cm]{unit.png}
\caption{PAGEPLACE 中文 English}\label{fig:page}
\end{figure}

\begin{figure*}[t]
\centering
\includegraphics[width=0.8\textwidth]{unit.png}
\caption{STARPLACE 中文 English}\label{fig:star}
\end{figure*}

Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.
Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.
Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.
Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.
Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.
Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.

See the float page on page \pageref{fig:page} and the star on page \pageref{fig:star}.
\end{document}
`;

const sidecap = preamble('', String.raw`\usepackage{sidecap}
`) + String.raw`\begin{document}
\listoffigures
\begin{SCfigure}[1.2][tbp]
\includegraphics[width=3cm]{unit.png}
\caption[Short side]{SIDECAP 侧标题 side caption 中文 English}\label{fig:sc}
\end{SCfigure}

After the side caption.
\end{document}
`;

const wrapParagraph = 'Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega. ';
const wrap = preamble('', String.raw`\usepackage{wrapfig}
`) + String.raw`\begin{document}
\begin{wrapfigure}[10]{r}[0pt]{3cm}
\centering
\includegraphics[width=3cm,height=3cm]{unit.png}
\caption{WRAPCAP 中文 English}\label{fig:wrap}
\end{wrapfigure}
` + wrapParagraph.repeat(24) + String.raw`
\end{document}
`;

const rotating = preamble('', String.raw`\usepackage{rotating}
\usepackage{pdflscape}
`) + String.raw`\begin{document}
\begin{sidewaysfigure}
\centering
\includegraphics[width=8cm]{unit.png}
\caption{ROTCAP 中文 English}\label{fig:rot}
\end{sidewaysfigure}

\begin{landscape}
Landscape body text 中文 English.
\end{landscape}

After landscape.
\end{document}
`;

const floatrow = preamble('', String.raw`\usepackage{floatrow}
`) + String.raw`\begin{document}
\begin{figure}[h]
\begin{floatrow}[2]
\ffigbox[0.45\textwidth]{\caption{FRLEFT 中文 English}\label{fr:left}}{\includegraphics[width=3cm]{unit.png}}
\ffigbox[0.45\textwidth]{\caption{FRRIGHT English}\label{fr:right}}{\includegraphics[width=3cm]{unit.png}}
\end{floatrow}
\end{figure}
\end{document}
`;

const tables = String.raw`\documentclass[twocolumn]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{booktabs}
\begin{document}
\listoftables
Table~\ref{tab:top}.
\begin{table}[t]
\centering
\caption{TABTOP 中文}\label{tab:top}
\begin{tabular}{ll}
\toprule
A & B \\
\midrule
1 & 2 \\
\bottomrule
\end{tabular}
\end{table}

\begin{table}[b]
\centering
\caption{TABBOTTOM English}\label{tab:bottom}
\begin{tabular}{ll}
A & B \\
\end{tabular}
\end{table}

\begin{table}[p]
\centering
\caption{TABPAGE 中文 English}\label{tab:page}
\begin{tabular}{ll}
A & B \\
C & D \\
\end{tabular}
\end{table}

\begin{table*}[t]
\centering
\caption{TABSTAR 中文 English}\label{tab:star}
\begin{tabular}{llll}
A & B & C & D \\
1 & 2 & 3 & 4 \\
\end{tabular}
\end{table*}
Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.
Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.
Filler alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau.
See page \pageref{tab:page} and \pageref{tab:star}.
\end{document}
`;

function prepare(root) {
  copyFileSync(join('tests', 'dual-engine', 'plot.png'), join(root, 'unit.png'));
  writeFileSync(join(root, 'imgtext.tex'),
    '\\documentclass{article}\n\\begin{document}\nIMGTEXT 中文 English\n\\end{document}\n');
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'imgtext.tex'], root);
}

test('real XeLaTeX: captions, subcaptions, in-image text and LOF geometry', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step14-figures-'));
  try {
    prepare(root);
    const exported = exportedSource(articleFigures);
    assert.notEqual(exported, articleFigures, 'the fixture round-trips through the importer');
    const original = compile(root, 'figorig', articleFigures);
    const reexported = compile(root, 'figexp', exported);
    compareGeometry(original, reexported, 'article figures');
    const english = lineWith(original, 'Short English caption');
    const chinese = linesWith(original, '多行标题');
    assert.ok(english, 'the English caption renders');
    assert.ok(chinese.length >= 2, 'the long Chinese caption wraps over multiple lines');
    assert.ok(lineWith(original, '左图'), 'the first Chinese subcaption renders');
    assert.ok(lineWith(original, 'Right English mixed'), 'the mixed subcaption renders');
    assert.ok(lineWith(original, 'IMGTEXT'), 'text inside the included PDF is on the page');
    assert.equal(listPage(original.lof, 'Short English caption'), labelPage(original.aux, 'fig:en'));
    assert.equal(listPage(original.lof, '子图组合'), labelPage(original.aux, 'fig:sub'));
    assert.equal(listPage(original.lof, 'A PDF image'), labelPage(original.aux, 'fig:imgtext'));
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('real XeLaTeX: top/bottom/p/star placement, deferred flush and list pages', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step14-place-'));
  try {
    prepare(root);
    const original = compile(root, 'placeorig', placement);
    const reexported = compile(root, 'placeexp', exportedSource(placement));
    compareGeometry(original, reexported, 'placement');
    const images = imagesOn(original);
    assert.ok(images.length >= 4, 'all placement floats are on a page');
    const top = images.find(image => Math.abs((image.bbox[2] - image.bbox[0]) - 0.6 * cmToPt(6.2)) < 4)
      ?? images[0];
    const pageOne = images.filter(image => image.page === 1);
    assert.ok(pageOne.length >= 2, 'top and bottom floats share the first page');
    const sorted = [...pageOne].sort((a, b) => a.bbox[1] - b.bbox[1]);
    assert.ok(sorted[0].bbox[1] < sorted.at(-1).bbox[1], 'top float sits above the bottom float');
    const star = images.find(image => image.page === labelPage(original.aux, 'fig:star')) ?? images.at(-1);
    assert.ok(star.bbox[2] - star.bbox[0] > original.pages[0].width * 0.5,
      'the starred float spans across the columns');
    assert.ok(labelPage(original.aux, 'fig:star') > labelPage(original.aux, 'fig:top'),
      'the deferred starred float flushes to a later page');
    assert.equal(listPage(original.lof, 'TOPPLACE'), labelPage(original.aux, 'fig:top'));
    assert.equal(listPage(original.lof, 'STARPLACE'), labelPage(original.aux, 'fig:star'));
    assert.equal(listPage(original.lof, 'PAGEPLACE'), labelPage(original.aux, 'fig:page'));
    assert.ok(top);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('real XeLaTeX: side caption and float-row row geometry', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step14-side-'));
  try {
    prepare(root);
    const sideOriginal = compile(root, 'sideorig', sidecap);
    const sideExported = compile(root, 'sideexp', exportedSource(sidecap));
    compareGeometry(sideOriginal, sideExported, 'sidecap');
    assert.ok(lineWith(sideOriginal, 'SIDECAP'), 'the side caption renders');
    assert.equal(listPage(sideOriginal.lof, 'Short side'), labelPage(sideOriginal.aux, 'fig:sc'));

    const rowOriginal = compile(root, 'roworig', floatrow);
    const rowExported = compile(root, 'rowexp', exportedSource(floatrow));
    compareGeometry(rowOriginal, rowExported, 'floatrow');
    assert.equal(imagesOn(rowOriginal).length, 2, 'both row objects are present');
    assert.ok(lineWith(rowOriginal, 'FRLEFT'), 'the left row caption renders');
    assert.ok(lineWith(rowOriginal, 'FRRIGHT'), 'the right row caption renders');
    assert.equal(labelPage(rowOriginal.aux, 'fr:left'), labelPage(rowOriginal.aux, 'fr:right'));
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('real XeLaTeX: wrap line boxes and rotated/landscape pages', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step14-wrap-'));
  try {
    prepare(root);
    const wrapOriginal = compile(root, 'wraporig', wrap);
    const wrapExported = compile(root, 'wrapexp', exportedSource(wrap));
    compareGeometry(wrapOriginal, wrapExported, 'wrapfig');
    const image = imagesOn(wrapOriginal)[0];
    assert.ok(image, 'the wrap image exists');
    assert.ok(Math.abs((image.bbox[2] - image.bbox[0]) - cmToPt(3)) < 1, 'wrap image stays 3cm wide');
    const alpha = linesWith(wrapOriginal, 'Alpha');
    const shortened = alpha.filter(line => line.bbox[2] < image.bbox[0] + 1);
    assert.ok(shortened.length > 0, 'lines beside the wrap are shortened');
    assert.ok(alpha.some(line => line.bbox[2] > image.bbox[0]), 'a later line returns to full measure');

    const rotOriginal = compile(root, 'rotorig', rotating);
    const rotExported = compile(root, 'rotexp', exportedSource(rotating));
    compareGeometry(rotOriginal, rotExported, 'rotating');
    assert.equal(rotOriginal.pages.length, 3, 'sideways figure and landscape occupy their pages');
    assert.ok(rotOriginal.pages.some(page => page.rotation === 90),
      'the pdflscape page carries a /Rotate attribute');
    assert.equal(rotOriginal.pages.filter(page => page.rotation === 90).length,
      rotExported.pages.filter(page => page.rotation === 90).length);
    assert.ok(lineWith(rotOriginal, 'ROTCAP'), 'the rotated caption renders');
    assert.ok(lineWith(rotOriginal, 'Landscape body'), 'the landscape body renders');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('real XeLaTeX: table placements, star page and LOT pages', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step14-tables-'));
  try {
    prepare(root);
    const original = compile(root, 'tableorig', tables);
    const reexported = compile(root, 'tableexp', exportedSource(tables));
    compareGeometry(original, reexported, 'tables');
    for (const marker of ['TABTOP', 'TABBOTTOM', 'TABPAGE', 'TABSTAR']) {
      assert.ok(lineWith(original, marker), marker + ' renders');
    }
    assert.equal(listPage(original.lot, 'TABTOP'), labelPage(original.aux, 'tab:top'));
    assert.equal(listPage(original.lot, 'TABBOTTOM'), labelPage(original.aux, 'tab:bottom'));
    assert.equal(listPage(original.lot, 'TABPAGE'), labelPage(original.aux, 'tab:page'));
    assert.equal(listPage(original.lot, 'TABSTAR'), labelPage(original.aux, 'tab:star'));
  } finally { rmSync(root, {recursive: true, force: true}); }
});
