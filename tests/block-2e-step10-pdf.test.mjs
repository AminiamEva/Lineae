import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {rotationBoxGeometry} from '../apps/web/latex/rotation.mjs';

const have = command => {
  try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [command], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const skip = !have('xelatex') ? 'xelatex not available' : !havePyMuPDF() ? 'PyMuPDF not available' : false;
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000, maxBuffer: 32 * 1024 * 1024,
  env: {...process.env, PYTHONIOENCODING: 'utf-8'},
});

const probe = String.raw`
import json, os, sys
import pymupdf
root=sys.argv[1]; name=sys.argv[2]
doc=pymupdf.open(os.path.join(root,name+'.pdf'))
pages=[]
for page in doc:
    lines=[]
    for block in page.get_text('dict')['blocks']:
        if block.get('type')!=0: continue
        for line in block.get('lines',[]):
            text=''.join(span.get('text','') for span in line.get('spans',[]))
            if not text.strip(): continue
            lines.append({'text':text,'bbox':line['bbox'],'dir':line['dir'],
                'baseline':line['spans'][0].get('origin',[0,0])[1]})
    pages.append({'width':page.rect.width,'height':page.rect.height,
        'mediaWidth':page.mediabox.width,'mediaHeight':page.mediabox.height,
        'rotation':page.rotation,'lines':lines})
doc.close()
print(json.dumps({'pages':pages},ensure_ascii=False))
`;

function compile(root, name, source) {
  writeFileSync(join(root, `${name}.tex`), source);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  const log = readFileSync(join(root, `${name}.log`), 'utf8');
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), probe);
  const result = JSON.parse(run('python', ['probe.py', root, name], root));
  return {
    log,
    aux: readFileSync(join(root, `${name}.aux`), 'utf8'),
    lof: (() => { try { return readFileSync(join(root, `${name}.lof`), 'utf8'); } catch { return ''; } })(),
    lot: (() => { try { return readFileSync(join(root, `${name}.lot`), 'utf8'); } catch { return ''; } })(),
    pages: result.pages,
  };
}
const pxPerPt = 96 / 72.27;
const near = (actual, expected, tolerance = 0.03) => Math.abs(actual - expected) <= tolerance;
const close = (actual, expected, label, tolerance = 0.03) =>
  assert.ok(near(actual, expected, tolerance), `${label}: expected ${expected}, got ${actual}`);
const lineWith = (page, needle) => page.lines.find(line => line.text.includes(needle));
function directionAngle(line) {
  return Math.atan2(-line.dir[1], line.dir[0]) * 180 / Math.PI;
}
const labelPage = (aux, key) => {
  const match = new RegExp('\\\\newlabel\\{' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
    '\\}\\{\\{[^}]*\\}\\{(\\d+)\\}').exec(aux);
  return match ? Number(match[1]) : null;
};
const listPage = (list, caption) => {
  for (const line of list.split(/\r?\n/)) {
    if (!line.includes(caption)) continue;
    const match = /\{(\d+)\}/.exec(line.slice(line.indexOf(caption) + caption.length));
    if (match) return Number(match[1]);
  }
  return null;
};

test('E254/E288/E334 box angles, references and outer sizes match XeLaTeX glyph matrices', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step10-box-'));
  try {
    const source = String.raw`\documentclass[12pt]{article}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{rotating}
\begin{document}
\setbox0=\hbox{\fbox{English Box}}\typeout{INNER wd=\the\wd0 ht=\the\ht0 dp=\the\dp0}
\setbox0=\hbox{\begin{sideways}\fbox{English Box}\end{sideways}}\typeout{SIDEWAYS wd=\the\wd0 ht=\the\ht0 dp=\the\dp0}
\setbox0=\hbox{\begin{turn}{30}\fbox{English Box}\end{turn}}\typeout{TURN wd=\the\wd0 ht=\the\ht0 dp=\the\dp0}
\setbox0=\hbox{\begin{rotate}{45}\fbox{English Box}\end{rotate}}\typeout{ROTATE wd=\the\wd0 ht=\the\ht0 dp=\the\dp0}
\par
\begin{sideways}\fbox{SIDEWAYSONLY 中文 English}\end{sideways}\par
\begin{turn}{30}\fbox{TURNONLY}\end{turn}\par
\begin{rotate}{45}\fbox{ROTONLY 中文}\end{rotate}\par
\end{document}
`;
    const result = compile(root, 'boxes', source);
    const dimensions = label => {
      const match = new RegExp(label + ' wd=([\\d.]+)pt\\s*ht=([\\d.]+)pt\\s*dp=([\\d.]+)pt').exec(result.log);
      assert.ok(match, `${label} TeX probe`);
      return [Number(match[1]) * pxPerPt, Number(match[2]) * pxPerPt, Number(match[3]) * pxPerPt];
    };
    const [width, height, depth] = dimensions('INNER');
    const expected = {
      SIDEWAYS: rotationBoxGeometry(width, height, depth, 90, null),
      TURN: rotationBoxGeometry(width, height, depth, 30, null),
      ROTATE: rotationBoxGeometry(width, height, depth, 45, null, {noSpace: true}),
    };
    for (const [label, geometry] of Object.entries(expected)) {
      const [wd, ht, dp] = dimensions(label);
      close(geometry.width / pxPerPt, wd / pxPerPt, `${label} width`);
      close(geometry.height / pxPerPt, ht / pxPerPt, `${label} height`);
      close(geometry.depth / pxPerPt, dp / pxPerPt, `${label} depth`);
    }
    assert.equal(expected.ROTATE.width, 0, '\\rotate leaves no outer width');
    assert.equal(expected.ROTATE.height, 0, '\\rotate leaves no outer height');
    assert.equal(expected.ROTATE.depth, 0, '\\rotate leaves no outer depth');

    const page = result.pages[0];
    const sideways = lineWith(page, 'SIDEWAYSONLY');
    const turn = lineWith(page, 'TURNONLY');
    const rotate = lineWith(page, 'ROTONLY');
    assert.ok(sideways && turn && rotate, 'all rotated lines are extractable');
    close(directionAngle(sideways), 90, 'sideways glyph matrix', 0.5);
    close(directionAngle(turn), 30, 'turn glyph matrix', 0.5);
    close(directionAngle(rotate), 45, 'rotate glyph matrix', 0.5);
    assert.match(sideways.text, /中文/, 'Chinese text survives a rotated box');
    assert.match(sideways.text, /English/, 'mixed text survives a rotated box');
    assert.match(rotate.text, /中文/, 'Chinese text rotates without a paper change');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('E304/E409 and stars keep float counters, LOF/LOT and figuresright orientation', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step10-floats-'));
  try {
    const document = options => String.raw`\documentclass[twoside]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage${options}{rotating}
\begin{document}
\listoffigures
\listoftables
First page.\clearpage
\begin{sidewaysfigure}[p]
\centering\rule{0.6\textheight}{0.4\textheight}
\caption{EVENFIG}\label{fig:even}
\end{sidewaysfigure}
\clearpage
\begin{sidewaystable}[p]
\centering
\begin{tabular}{ll}一&二\\三&四\\\end{tabular}
\caption{EVENTAB}\label{tab:even}
\end{sidewaystable}
\end{document}
`;
    const defaultResult = compile(root, 'default', document(''));
    const rightResult = compile(root, 'right', document('[figuresright]'));

    const defaultFigure = lineWith(defaultResult.pages[1], 'EVENFIG');
    const rightFigure = lineWith(rightResult.pages[1], 'EVENFIG');
    assert.ok(defaultFigure && rightFigure, 'even-page sideways figure captions exist');
    close(directionAngle(defaultFigure), -90, 'default twoside even figure', 0.6);
    close(directionAngle(rightFigure), 90, 'figuresright pins the even figure', 0.6);

    const defaultTable = lineWith(defaultResult.pages[2], 'EVENTAB');
    assert.ok(defaultTable, 'sideways table caption exists');
    close(directionAngle(defaultTable), 90, 'odd-page sideways table', 0.6);

    assert.equal(labelPage(defaultResult.aux, 'fig:even'), 2);
    assert.equal(labelPage(defaultResult.aux, 'tab:even'), 3);
    assert.equal(listPage(defaultResult.lof, 'EVENFIG'), 2);
    assert.equal(listPage(defaultResult.lot, 'EVENTAB'), 3);

    const starred = String.raw`\documentclass[twocolumn]{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage{graphicx}
\usepackage{rotating}
\begin{document}
\listoffigures
\listoftables
\clearpage
\begin{sidewaysfigure*}[t]
\centering\rule{0.8\textwidth}{0.1\textheight}
\caption{WIDEFIG}\label{fig:wide}
\end{sidewaysfigure*}
\begin{sidewaystable*}[b]
\centering
\begin{tabular}{ll}一&二\\\end{tabular}
\caption{WIDETAB}\label{tab:wide}
\end{sidewaystable*}
\end{document}
`;
    const star = compile(root, 'star', starred);
    const findCaption = pattern => {
      for (const [page, body] of star.pages.entries()) {
        const line = body.lines.find(candidate => pattern.test(candidate.text));
        if (line) return {...line, page: page + 1};
      }
      return null;
    };
    const starFigure = findCaption(/Figure 1: WIDEFIG/);
    const starTable = findCaption(/Table 1: WIDETAB/);
    assert.ok(starFigure && starTable, 'both spanning sideways floats are rendered');
    close(directionAngle(starFigure), 90, 'spanning sideways figure direction', 0.6);
    close(directionAngle(starTable), 90, 'spanning sideways table direction', 0.6);
    assert.equal(labelPage(star.aux, 'fig:wide'), starFigure.page);
    assert.equal(labelPage(star.aux, 'tab:wide'), starTable.page);
    assert.equal(listPage(star.lof, 'WIDEFIG'), starFigure.page);
    assert.equal(listPage(star.lot, 'WIDETAB'), starTable.page);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('P199/P323 lscape and pdflscape share the glyph matrix but not the page /Rotate', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step10-landscape-'));
  try {
    const source = packageName => String.raw`\documentclass{article}
\usepackage[margin=2.5cm]{geometry}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{${packageName}}
\begin{document}
Before the landscape page.
\clearpage
\begin{landscape}
Landscape 中文 English mixed.
\end{landscape}
After the landscape page.
\end{document}
`;
    const lscape = compile(root, 'lscape', source('lscape'));
    const pdflscape = compile(root, 'pdflscape', source('pdflscape'));

    const lscapePage = lscape.pages[1];
    const pdfPage = pdflscape.pages[1];
    const lscapeLine = lineWith(lscapePage, 'Landscape');
    const pdfLine = lineWith(pdfPage, 'Landscape');
    assert.ok(lscapeLine && pdfLine, 'landscape content is extractable');
    assert.match(lscapeLine.text, /中文/, 'Chinese content survives the landscape environment');
    assert.match(lscapeLine.text, /English/, 'English content survives the landscape environment');

    close(directionAngle(lscapeLine), 90, 'lscape glyph matrix', 0.6);
    close(directionAngle(pdfLine), 90, 'pdflscape glyph matrix', 0.6);
    assert.equal(lscapePage.rotation, 0, 'lscape leaves the page portrait');
    assert.equal(pdfPage.rotation, 90, 'pdflscape sets the PDF page /Rotate');
    assert.ok(near(lscapePage.width, lscapePage.mediaWidth, 0.01) &&
      near(lscapePage.height, lscapePage.mediaHeight, 0.01), 'lscape keeps the portrait media box');
    assert.ok(pdfPage.mediaWidth < pdfPage.mediaHeight, 'pdflscape stores a portrait media box');
    assert.ok(pdfPage.width > pdfPage.height, 'pdflscape presents a landscape rotated page');
    assert.equal(lscape.pages[0].rotation, 0, 'the preceding page is not rotated');
    assert.equal(pdflscape.pages[0].rotation, 0, 'the preceding page is not rotated');
  } finally { rmSync(root, {recursive: true, force: true}); }
});
