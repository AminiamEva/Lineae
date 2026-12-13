import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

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
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024, env: {...process.env, PYTHONIOENCODING: 'utf-8'},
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
            lines.append({'text':text,'bbox':line['bbox'],
                'baseline':line['spans'][0].get('origin',[0,0])[1]})
    pages.append({'width':page.rect.width,'height':page.rect.height,'lines':lines})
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
    pages: result.pages,
  };
}

const bodyOf = source => {
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const body = parsed.blocks.flatMap(block => importBlocks(block,
    {engine: 'xelatex', environmentDefinitions: definitions})).map(serialize).join('');
  return {parsed, definitions, exported: exportDocument(parsed, body)};
};
const lineWith = (result, needle) => result.pages
  .flatMap((page, index) => page.lines.map(line => ({...line, page: index + 1})))
  .find(line => line.text.includes(needle)) ?? null;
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

const tablehere = String.raw`\documentclass{article}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{float}
\newfloat{tablehere}{H}{lof}
\begin{document}
\listoffigures
Before the table.
\begin{tablehere}
\centering
\begin{tabular}{ll}
A & B \\
中文 & English \\
\end{tabular}
\caption{THCAP 中文 English}\label{tab:th}
\end{tablehere}
After the table.
\end{document}
`;

const maxwidth = String.raw`\documentclass{article}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\usepackage{adjustbox}
\newenvironment{maxwidth}{\begin{center}\begin{adjustbox}{max width=\textwidth}}{\end{adjustbox}\end{center}}
\begin{document}
Before.
\begin{maxwidth}
{\Large MWMARK 中文 English}
\end{maxwidth}
After.
\end{document}
`;

const rawDocument = String.raw`\documentclass{article}
\usepackage[UTF8,fontset=fandol,scheme=plain]{ctex}
\newenvironment{efig}{\begin{center}\begin{minipage}{0.8\textwidth}}{\end{minipage}\end{center}}
\newenvironment{gallery}{\center}{\par\endcenter}
\newenvironment{minimizetable}[1]{\begingroup\small
  \setlength{\tabcolsep}{0.25em}\renewcommand{\arraystretch}{0.85}%
  \begin{tabular}{|*{#1}{c}@{}}}{\end{tabular}\endgroup}
\newenvironment{tablefigure}[1]{\begin{center}\textbf{Table: #1}\par}{\end{center}}
\newenvironment{fig}[2][]{\begin{center}\textbf{Figure: #2}\par}{\end{center}}
\begin{document}
Before the raw constructs.
\begin{efig}
RAWEFIG 中文 English
\end{efig}
\begin{minimizetable}{2}
A & B \\
C & D \\
\end{minimizetable}
\begin{tablefigure}{Raw table}
TABFIG 中文
\end{tablefigure}
\begin{fig}[lbl]{Raw figure}
FIGMARK English
\end{fig}
\begin{gallery}
GALMARK 中文
\end{gallery}
After the raw constructs.
\end{document}
`;

test('E798 tablehere compiles as a real H float with its LOF entry', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step13-tablehere-'));
  try {
    const {definitions, exported} = bodyOf(tablehere);
    const table = definitions.floats.get('tablehere');
    assert.deepEqual([table.placement, table.extension], ['H', 'lof']);
    assert.ok(exported.includes('\\begin{tablehere}'));
    assert.ok(exported.includes('\\end{tablehere}'));
    assert.ok(exported.includes('\\caption{THCAP 中文 English}'));
    assert.ok(exported.includes('\\label{tab:th}'));
    assert.equal(exported.includes('\\begin{tablehere}[H]'), false,
      'the default H is not injected as an authored option');

    const result = compile(root, 'tablehere', exported);
    const caption = lineWith(result, 'THCAP');
    const after = lineWith(result, 'After the table');
    assert.ok(caption && after, 'the table caption and following text render');
    const page = labelPage(result.aux, 'tab:th');
    assert.equal(caption.page, page);
    assert.equal(after.page, page);
    assert.ok(caption.bbox[3] <= after.bbox[1] + 2, 'H keeps the table before the following text');
    assert.equal(listPage(result.lof, 'THCAP'), page, 'tablehere shares the LOF file');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('E601 maxwidth keeps the recognizable outer scope and compiles', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step13-maxwidth-'));
  try {
    const {parsed, definitions, exported} = bodyOf(maxwidth);
    const block = parsed.blocks.find(entry => entry.includes('\\begin{maxwidth}'));
    const nodes = importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions});
    const node = nodes.find(candidate => candidate.type === 'blockquote');
    assert.equal(node.type, 'blockquote');
    assert.equal(node.attrs.latexEnvironment, 'maxwidth');
    assert.ok(exported.includes('\\begin{maxwidth}'));
    assert.ok(exported.includes('\\end{maxwidth}'));
    assert.ok(exported.includes('MWMARK 中文 English'));

    const result = compile(root, 'maxwidth', exported);
    const marker = lineWith(result, 'MWMARK');
    assert.ok(marker, 'the opaque maxwidth body still renders');
    assert.equal(marker.page, 1);
    assert.ok(marker.bbox[2] - marker.bbox[0] < result.pages[0].width,
      'the adjustbox maximum width is applied');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('Raw custom environments survive import/export and still compile in XeLaTeX', {skip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2e-step13-raw-'));
  try {
    const {parsed, definitions, exported} = bodyOf(rawDocument);
    const nodes = parsed.blocks.flatMap(block => importBlocks(block,
      {engine: 'xelatex', environmentDefinitions: definitions}));
    for (const name of ['efig', 'minimizetable', 'tablefigure', 'fig', 'gallery']) {
      assert.ok(nodes.some(node => node.type === 'raw' && node.attrs.source.includes('\\begin{' + name + '}')),
        name + ' stays complete Raw');
    }
    for (const marker of ['RAWEFIG 中文 English', 'TABFIG 中文', 'FIGMARK English', 'GALMARK 中文']) {
      assert.ok(exported.includes(marker), marker + ' is not lost');
    }

    const result = compile(root, 'raw', exported);
    for (const marker of ['RAWEFIG', 'TABFIG', 'FIGMARK', 'GALMARK']) {
      assert.ok(lineWith(result, marker), marker + ' compiles');
    }
  } finally { rmSync(root, {recursive: true, force: true}); }
});
