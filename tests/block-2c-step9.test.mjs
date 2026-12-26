import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';

import {parseDocument} from '../apps/web/latex/document.mjs';
import {exportDocument} from '../apps/web/latex/packages.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {isColumnBreakSource, parseMulticolumn, planMulticolumn, readMulticolumnConfiguration,writeColumnLength} from '../apps/web/latex/multicols.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');
const ARTICLE = '\\documentclass[11pt]{article}\n\\usepackage{multicol}\n';
const SOURCE = '\\begin{multicols}{3}\nBody text.\n\\end{multicols}';
const importOne = (source, preamble = ARTICLE) => {
  const definitions = loadEnvironmentDefinitions(preamble + source);
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(nodes.length, 1, source.slice(0, 60));
  return nodes[0];
};
const findNodes = (nodes, predicate, found = []) => {
  for (const node of nodes ?? []) {
    if (predicate(node)) found.push(node);
    findNodes(node.content, predicate, found);
  }
  return found;
};
const bodyOf = source => {
  const start = source.indexOf('\\begin{document}') + '\\begin{document}'.length;
  const end = source.lastIndexOf('\\end{document}');
  return source.slice(start, end);
};
const importBody = (text, preamble) => {
  const definitions = loadEnvironmentDefinitions(preamble + text);
  const body = bodyOf(text);
  return parseDocument(body, {fragment: true}).blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
};

// ---------------------------------------------------------------------------
// Environment syntax.

test('multicols reads the complete argument list, star and both optional arguments', () => {
  const parsed = parseMulticolumn([
    '\\begin{multicols*}{4}',
    '[Preface with [nested] brackets and $x+y$.]',
    '[7cm]',
    'Body with \\columnbreak and \\colbreak.',
    '\\end{multicols*}',
  ].join('\n'));
  assert.equal(parsed.count, 4);
  assert.equal(parsed.starred, true);
  assert.equal(parsed.name, 'multicols*');
  assert.equal(parsed.preface, 'Preface with [nested] brackets and $x+y$.');
  assert.equal(parsed.premulticolsOverride, '7cm');
  assert.match(parsed.body, /\\columnbreak/);
  assert.match(parsed.body, /\\colbreak/);
});

test('a non-numeric or missing column count stays Raw', () => {
  const plain = loadEnvironmentDefinitions(ARTICLE);
  for (const source of [
    '\\begin{multicols}{\\columns}\nBody\n\\end{multicols}',
    '\\begin{multicols}{}\nBody\n\\end{multicols}',
    '\\begin{multicols}\nBody\n\\end{multicols}',
  ]) {
    const [node] = importBlocks(source, {engine: 'xelatex', environmentDefinitions: plain});
    assert.equal(node.type, 'raw', source);
    assert.equal(node.attrs.source, source);
  }
});

test('multicols keeps fixed floats editable and isolates unsupported children',()=>{
  const source=String.raw`\begin{multicols}{2}
\section{Optics}

Before.

\begin{figure}[H]
\centering
\small
\includegraphics[width=1.0\linewidth]{curve.png}
\caption{\small Curve}
\end{figure}

\begin{table}[H]
\centering
\small
\setlength{\tabcolsep}{4pt}
\caption{\small Values}
\begin{tabular}{cc}
A & B \\
1 & 2 \\
\end{tabular}
\end{table}

\begin{unmodeled}
% opaque
\keep{ABC}
\end{unmodeled}

After.
\end{multicols}`;
  const node=importOne(source,ARTICLE+'\\usepackage{float,graphicx}\n');
  assert.equal(node.type,'multiColumn');
  assert.deepEqual(node.content.map(n=>n.type),['heading','paragraph','documentImage','table','raw','paragraph']);
  assert.equal(node.content[2].attrs.placement,'H');
  assert.equal(node.content[3].attrs.floatSource.tabcolsep,4*96/72.27);
  assert.equal(serialize(node).trim(),source);
  node.content.at(-1).content[0].text='Edited.';
  assert.equal(serialize(node).trim(),source.replace('After.','Edited.'));
});

test('standalone unsupported content and nested columns remain opaque', () => {
  const plain = loadEnvironmentDefinitions(ARTICLE);
  for (const body of [
    '\\begin{multicols}{2}\nInner\n\\end{multicols}',
    '\\begin{figure}\nFloat\n\\end{figure}',
  ]) {
    const source = '\\begin{multicols}{2}\n' + body + '\n\\end{multicols}';
    const [node] = importBlocks(source, {engine: 'xelatex', environmentDefinitions: plain});
    assert.equal(node.type,'raw',body.slice(0,30));
    assert.equal(node.attrs.source,source);
    assert.equal(serialize(node).trim(),source);
  }
});

test('margin notes stay local and starred floats reserve the following page top',()=>{
  const source='\\begin{multicols}{2}\nBefore \\marginpar{Note} after.\n\\end{multicols}';
  const node=importOne(source);
  assert.equal(node.type,'multiColumn');
  assert.equal(serialize(node).trim(),source);
  const plan=planMulticolumn({lines:[{height:40},{height:25,gap:5,fullWidth:true},
    {height:40},{height:40},{height:40}],firstPageCapacity:50,pageCapacity:100,
    pageStride:120,columnWidth:80,columnSep:10});
  assert.equal(plan.placements.length,5);
  assert.equal(plan.placements[1].y,120);
  assert.equal(plan.placements[1].fullWidth,true);
  assert.ok(plan.placements[3].y>=150);
  assert.ok(plan.placements[4].y>=150);
});

test('the multicol package knobs are read in source order', () => {
  const preamble = [
    '\\documentclass{article}',
    '\\usepackage{multicol}',
    '\\setlength{\\columnsep}{2em}',
    '\\columnsep=18pt',
    '\\setlength{\\columnseprule}{.4pt}',
    '\\renewcommand{\\columnseprulecolor}{\\color{red}}',
    '\\setlength{\\multicolsep}{12pt plus 4pt minus 3pt}',
    '\\setlength{\\premulticols}{60pt}',
    '\\setlength{\\postmulticols}{24pt}',
    '\\setcounter{columnbadness}{3000}',
    '\\setcounter{finalcolumnbadness}{7000}',
    '\\multicoltolerance=4000',
    '\\multicolpretolerance=100',
  ].join('\n');
  const config = readMulticolumnConfiguration(preamble, {emPx: 11 * 96 / 72.27});
  assert.equal(config.columnsep, '18pt');
  assert.ok(Math.abs(config.px.columnsep - 18 * 96 / 72.27) < .01);
  assert.equal(config.columnseprule, '.4pt');
  assert.ok(Math.abs(config.px.columnseprule - .4 * 96 / 72.27) < .001);
  assert.equal(config.columnseprulecolor, 'red');
  assert.equal(config.columnbadness, 3000);
  assert.equal(config.finalcolumnbadness, 7000);
  assert.equal(config.multicoltolerance, 4000);
  assert.equal(config.multicolpretolerance, 100);
  assert.ok(Math.abs(config.px.premulticols - 60 * 96 / 72.27) < .01);
  assert.ok(Math.abs(config.px.postmulticols - 24 * 96 / 72.27) < .01);
  assert.ok(Math.abs(config.px.multicolsep - 12 * 96 / 72.27) < .01);
});

// ---------------------------------------------------------------------------
// Output routine.

const line = (height = 10, extra = {}) => ({height, ...extra});

test('a mid-page column start shortens only the first stride, even after hundreds of blocks',()=>{
  const plan=planMulticolumn({lines:Array.from({length:640},()=>line()),columns:3,
    firstColumnTop:300,firstPageCapacity:200,pageCapacity:450,firstPageStride:350,pageStride:600});
  assert.equal(plan.placements.length,640);
  assert.deepEqual(plan.pages.map(page=>plan.placements[page.columns[0].start].y),[300,650,1250,1850,2450,3050]);
});

test('changing section properties keeps the original optional arguments, comments and line endings',()=>{
  const text='\\begin{multicols}% {99}\r\n{ 2 }[Preface][7cm]\r\nBody.\r\n\\end{multicols}';
  const node=importOne(text);
  node.attrs.count=4;
  node.attrs.starred=true;
  assert.equal(serialize(node),text.replaceAll('multicols','multicols*').replace('{ 2 }','{ 4 }'));
  const start='% keep this\r\n\\begin{document}\r\n';
  const changed=writeColumnLength(writeColumnLength(start,'columnsep',10),'columnseprule',.4);
  assert.equal(writeColumnLength(changed,'columnsep',14),
    '% keep this\r\n\\setlength{\\columnsep}{14pt}\r\n\\setlength{\\columnseprule}{0.4pt}\r\n\\begin{document}\r\n');
});

test('multicols* fills the first columns before the next page', () => {
  const lines = Array.from({length: 7}, () => line(10));
  const plan = planMulticolumn({lines, columns: 2, blockTop: 0, firstColumnTop: 20,
    firstPageCapacity: 30, pageCapacity: 30, pageStride: 70,
    columnWidth: 50, columnSep: 10, balance: false});
  assert.deepEqual(plan.pages.map(page => page.columns.map(column => column.lines.length)),
    [[3, 3], [1, 0]]);
  assert.deepEqual(plan.placements.map(entry => [entry.page, entry.column]),
    [[0,0],[0,0],[0,0],[0,1],[0,1],[0,1],[1,0]]);
  assert.ok(Math.abs(plan.rules[0].height - 30) < .01,
    'a starred column separator reaches the available column height');
});

test('non-star multicols balances only the last page', () => {
  const lines = Array.from({length: 8}, () => line(10));
  const balanced = planMulticolumn({lines, columns: 2, blockTop: 0, firstColumnTop: 20,
    firstPageCapacity: 100, pageCapacity: 100, pageStride: 80,
    columnWidth: 50, columnSep: 10, balance: true});
  assert.deepEqual(balanced.pages[0].columns.map(column => column.lines.length), [4, 4]);
  assert.ok(Math.abs(balanced.pages[0].height - 40) < .01);

  const full = Array.from({length: 25}, () => line(10));
  const multi = planMulticolumn({lines: full, columns: 2, blockTop: 0, firstColumnTop: 20,
    firstPageCapacity: 100, pageCapacity: 100, pageStride: 80,
    columnWidth: 50, columnSep: 10, balance: true});
  assert.equal(multi.pages.length, 2);
  assert.deepEqual(multi.pages[0].columns.map(column => column.lines.length), [10, 10]);
  assert.deepEqual(multi.pages[1].columns.map(column => column.lines.length), [3, 2]);
  assert.ok(Math.abs(multi.pages[1].height - 30) < .01);
});

test('a column break starts the next column and is preserved by the planner', () => {
  const lines = [line(10), line(10, {breakBefore: true}), line(10), line(10)];
  const plan = planMulticolumn({lines, columns: 2, blockTop: 0, firstColumnTop: 0,
    firstPageCapacity: 100, pageCapacity: 100, pageStride: 80,
    columnWidth: 50, columnSep: 10, balance: true});
  assert.deepEqual(plan.pages[0].columns.map(column => column.lines), [[0], [1, 2, 3]]);
  assert.equal(plan.placements[1].x, 60);
});

test('3 and 4 columns keep the calculated width and separator positions', () => {
  for (const count of [3, 4]) {
    const plan = planMulticolumn({lines: Array.from({length: count}, () => line(10)),
      columns: count, blockTop: 0, firstColumnTop: 0, firstPageCapacity: 10,
      pageCapacity: 10, pageStride: 80, columnWidth: 100, columnSep: 10,
      balance: false});
    assert.equal(plan.columns, count);
    assert.equal(plan.placements.at(-1).x, (count - 1) * 110);
    assert.deepEqual(plan.rules.map(rule => rule.x), Array.from({length: count - 1},
      (_, index) => index * 110 + 100));
  }
});

// ---------------------------------------------------------------------------
// Source-backed editing.

test('unedited multicol environments are byte fixed points', () => {
  for (const [name, preamble] of [
    ['multicol-en.tex', '\\documentclass[11pt]{article}\n\\usepackage{multicol}\n'],
    ['multicol-zh.tex', '\\documentclass[11pt]{ctexart}\n\\usepackage{multicol}\n'],
    ['multicol-mixed.tex', '\\documentclass[11pt]{ctexart}\n\\usepackage{multicol}\n'],
  ]) {
    const text = fixture(name);
    const nodes = importBody(text, preamble);
    const columns = findNodes(nodes, node => node.type === 'multiColumn');
    assert.ok(columns.length >= 1, name);
    for (const node of columns) {
      const source = node.attrs.multicolumnSource.source;
      assert.equal(serialize(node).trimEnd(), source.trimEnd(), name);
    }
    const parsed = parseDocument(text);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')).trimEnd(), text.trimEnd(), name);
  }
});

test('a local edit changes only the edited column text and restores exactly', () => {
  const text = '\\begin{multicols*}{2}[Preface words.]\nFirst body paragraph.\n\n\\columnbreak\n\nSecond body paragraph.\n\\end{multicols*}';
  const node = importOne(text);
  assert.equal(node.type, 'multiColumn');
  const original = serialize(node);
  const prose = findNodes(node.content, child => child.type === 'text' &&
    child.text.includes('Second body paragraph.'))[0];
  assert.ok(prose);
  prose.text = prose.text.replace('Second body paragraph.', 'Changed body paragraph.');
  const edited = serialize(node);
  assert.equal(edited, text.replace('Second body paragraph.', 'Changed body paragraph.'));
  prose.text = prose.text.replace('Changed body paragraph.', 'Second body paragraph.');
  assert.equal(serialize(node), original);
});

test('a local preface edit is spliced inside the optional argument', () => {
  const text = '\\begin{multicols}{2}[Original preface words.]\nBody text.\n\\end{multicols}';
  const node = importOne(text);
  const original = serialize(node);
  const preface = findNodes(node.content, child => child.type === 'text' &&
    child.text.includes('Original preface'))[0];
  assert.ok(preface);
  preface.text = preface.text.replace('Original preface', 'Changed preface');
  assert.equal(serialize(node), text.replace('Original preface', 'Changed preface'));
  preface.text = preface.text.replace('Changed preface', 'Original preface');
  assert.equal(serialize(node), original);
});

test('the original environment survives article, memoir and ctexart import', () => {
  const source = '\\begin{multicols}{2}[A preface.]\nAlpha body with $x$.\n\n\\columnbreak\n\nBeta body.\n\\end{multicols}';
  for (const [className, preamble] of [
    ['article', '\\documentclass{article}\n\\usepackage{multicol}\n'],
    ['memoir', '\\documentclass{memoir}\n\\usepackage{multicol}\n'],
    ['ctexart', '\\documentclass{ctexart}\n\\usepackage{multicol}\n'],
  ]) {
    const definitions = loadEnvironmentDefinitions(preamble + source);
    const nodes = importBlocks(source, {engine: 'xelatex', documentClass: className,
      environmentDefinitions: definitions});
    assert.equal(nodes.length, 1, className);
    assert.equal(nodes[0].type, 'multiColumn', className);
    assert.equal(nodes[0].attrs.count, 2, className);
    assert.equal(nodes[0].attrs.starred, false, className);
    assert.equal(serialize(nodes[0]).trimEnd(), source, className);
    const math = findNodes(nodes[0].content, child => child.type === 'math')[0];
    assert.ok(math, className);
  }
});

test('a raw child that is neither a column break nor supported keeps the environment Raw', () => {
  const definitions = loadEnvironmentDefinitions(ARTICLE);
  const source = '\\begin{multicols}{2}\n\\begin{unknownenv}\nBody\n\\end{unknownenv}\n\\end{multicols}';
  const [node] = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(node.type, 'raw');
  assert.equal(node.attrs.source, source);
  assert.equal(isColumnBreakSource('\\columnbreak'), true);
  assert.equal(isColumnBreakSource('\\colbreak[3]'), true);
});

// ---------------------------------------------------------------------------
// Real XeLaTeX output.

const have = (command, args = ['--version']) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; } catch { return false; }
};
const hasFile = file => {
  try { execFileSync('kpsewhich', [file], {stdio: ['ignore', 'pipe', 'ignore']}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const PDF_READY = have('xelatex') && have('kpsewhich') && havePyMuPDF();
const pdfSkip = !PDF_READY ? 'xelatex/kpsewhich/PyMuPDF not available' : false;
const run = (command, args, cwd) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
  maxBuffer: 32 * 1024 * 1024});

const PROBE = String.raw`
import json, os, sys
import pymupdf
sys.stdout.reconfigure(encoding='utf-8')
root, name = sys.argv[1], sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    rows = {}
    for word in page.get_text('words'):
        key = round(word[3], 0)
        rows.setdefault(key, []).append(word)
    lines = []
    for key in sorted(rows):
        words = sorted(rows[key], key=lambda item: item[0])
        lines.append({'text': ' '.join(item[4] for item in words),
                      'x0': words[0][0], 'x1': words[-1][2], 'y0': words[0][1],
                      'y1': words[0][3], 'words': [{'text': item[4], 'x0': item[0],
                        'x1': item[2], 'y0': item[1], 'y1': item[3]} for item in words]})
    rules = []
    for drawing in page.get_drawings():
        rect = drawing['rect']
        if rect.width < 2 and rect.height > 10:
            rules.append({'x': rect.x0, 'y0': rect.y0, 'y1': rect.y1,
                          'width': rect.width})
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'lines': lines, 'rules': rules})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;

function compilePdf(root, name, text) {
  writeFileSync(join(root, `${name}.tex`), text);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  let log = '';
  try { log = readFileSync(join(root, `${name}.log`), 'utf8'); } catch {}
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  writeFileSync(join(root, 'probe.py'), PROBE);
  return JSON.parse(run('python', ['probe.py', root, name], root)).pages;
}

test('XeLaTeX multicols PDF: columns, rules, balance and starred difference', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c9-en-'));
  try {
    const pages = compilePdf(root, 'columns', fixture('multicol-en.tex'));
    assert.equal(pages.length, 4);

    // Page 1: three columns. Text starts at the text block edge and the rules
    // sit in the middle of each 10pt gap.
    const first = pages[0];
    const textLeft = 70.866;
    const textWidth = 612 - 2 * textLeft;
    const expectedStarts = Array.from({length: 3},
      (_, index) => textLeft + index * ((textWidth - 20) / 3 + 10));
    const firstWords = first.lines.flatMap(line => line.words)
      .filter(word => word.y0 < 730);
    for (const x of expectedStarts) {
      assert.ok(firstWords.some(word => word.x0 >= x - 1 && word.x0 < x + 20),
        `column starting at ${x}`);
    }
    assert.ok(first.rules.length >= 2, 'two separator rules');
    for (const [index, rule] of first.rules.slice(0, 2).entries()) {
      const expected = textLeft + (index + 1) * ((textWidth - 20) / 3) +
        index * 10 + 5;
      assert.ok(Math.abs(rule.x - expected) < .6, `rule ${index} at ${rule.x}`);
      assert.ok(Math.abs(rule.y1 - rule.y0) > 50, 'rule spans the column height');
    }

    const columnLineCounts = (page, count) => {
      const width = (page.width - 2 * textLeft - (count - 1) * 10) / count;
      const counts = Array(count).fill(0);
      for (const textLine of page.lines) {
        const columns = new Set();
        for (const word of textLine.words) {
          if (word.y0 >= 730) continue;
          const column = Math.max(0, Math.min(count - 1,
            Math.floor((word.x0 - textLeft) / (width + 10))));
          columns.add(column);
        }
        for (const column of columns) counts[column]++;
      }
      return counts;
    };

    // Page 2 (multicols) balances its lines into both columns; page 3
    // (multicols*) keeps them in the first column and draws a full-height rule.
    const balanced = pages[1];
    const starred = pages[2];
    const balancedCounts = columnLineCounts(balanced, 2);
    assert.ok(balancedCounts[0] > 0 && balancedCounts[1] > 0,
      `balanced columns ${balancedCounts}`);
    assert.ok(Math.abs(balancedCounts[0] - balancedCounts[1]) <= 1,
      `balanced columns ${balancedCounts}`);
    assert.equal(balanced.rules.length, 1);
    assert.ok(balanced.rules[0].y1 - balanced.rules[0].y0 < 80,
      'balanced rule follows the balanced height');
    const starredCounts = columnLineCounts(starred, 2);
    assert.ok(starredCounts[0] > 0, 'starred first column');
    assert.equal(starredCounts[1], 0, `starred second column ${starredCounts}`);
    assert.equal(starred.rules.length, 1);
    assert.ok(starred.rules[0].y1 - starred.rules[0].y0 > 500,
      'starred rule reaches the available column height');

    // Page 4: four columns, three rules, 10pt gaps.
    const four = pages[3];
    assert.equal(four.rules.length, 3);
    for (const [index, rule] of four.rules.entries()) {
      const expected = textLeft + (index + 1) * ((textWidth - 30) / 4) + index * 10 + 5;
      assert.ok(Math.abs(rule.x - expected) < .6, `four-column rule ${index}`);
    }
    const fourCounts = columnLineCounts(four, 4);
    assert.ok(fourCounts.every(count => count > 0), `four columns ${fourCounts}`);

    // The preface is on the full measure: its rows extend across more than one
    // column width before the first column line begins.
    const prefaceRows = first.lines.filter(line => line.text.includes('Preface across'));
    assert.ok(prefaceRows.length >= 1, 'preface row');
    const prefaceRight = Math.max(...prefaceRows.flatMap(line => line.words.map(word => word.x1)));
    assert.ok(prefaceRight > textLeft + 2 * ((textWidth - 20) / 3),
      `preface spans the text width (${prefaceRight})`);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('XeLaTeX Chinese and mixed multicols keep the same column geometry', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c9-cjk-'));
  try {
    for (const name of ['multicol-zh.tex', 'multicol-mixed.tex']) {
      const pages = compilePdf(root, name.replace(/\W/g, ''), fixture(name));
      assert.ok(pages.length >= 1, name);
      for (const [pageIndex, page] of pages.entries()) {
        assert.ok(page.rules.length >= 1, `${name} page ${pageIndex + 1} rules`);
        const textLeft = 70.866;
        const textWidth = page.width - 2 * textLeft;
        const count = name === 'multicol-mixed.tex' ? 3 : 2;
        for (const [index, rule] of page.rules.entries()) {
          const expected = textLeft + (index + 1) * ((textWidth - (count - 1) * 10) / count) +
            index * 10 + 5;
          assert.ok(Math.abs(rule.x - expected) < .8, `${name} rule ${index}`);
        }
      }
    }
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
