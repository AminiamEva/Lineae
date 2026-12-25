import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const fixtureDir = join(root, 'tests', 'fixtures', 'environments');
const fixture = join(fixtureDir, 'step1-definitions.texfrag');
const build = join(fixtureDir, 'build', 'step1-definitions');

const texBin = (() => {
  try {
    return execFileSync('kpsewhich', ['--var-value', 'SELFAUTOLOC'], {encoding: 'utf8'}).trim() || null;
  } catch { return null; }
})();
const tool = name => {
  if (name === 'pdftotext' || name === 'pdffonts' || name === 'pdfinfo') return popplerBinary(name);
  const candidate = texBin ? join(texBin, process.platform === 'win32' ? name + '.exe' : name) : null;
  return candidate && existsSync(candidate) ? candidate : name;
};
const has = (command, args) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; }
  catch (error) { return error.code !== 'ENOENT' && error.code !== 'EACCES'; }
};
const available = has('xelatex', ['--version']) && has(tool('pdftotext'), ['-v']) &&
  has(tool('pdftocairo'), ['-v']);

function compile() {
  rmSync(build, {recursive: true, force: true});
  mkdirSync(build, {recursive: true});
  copyFileSync(fixture, join(build, 'step1-definitions.tex'));
  execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', 'step1-definitions.tex'], {
    cwd: build, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
  });
  const pdf = join(build, 'step1-definitions.pdf');
  assert.ok(existsSync(pdf), 'XeLaTeX produced a PDF');
  execFileSync(tool('pdftotext'), ['-bbox', pdf, join(build, 'words.xhtml')], {encoding: 'utf8'});
  execFileSync(tool('pdftocairo'), ['-svg', pdf, join(build, 'page.svg')], {encoding: 'utf8'});
  return {
    words: [...readFileSync(join(build, 'words.xhtml'), 'utf8').matchAll(
      /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)],
    svg: readFileSync(join(build, 'page.svg'), 'utf8'),
  };
}
function compileSource(name, source) {
  const dir = join(fixtureDir, 'build', name);
  rmSync(dir, {recursive: true, force: true});
  mkdirSync(dir, {recursive: true});
  writeFileSync(join(dir, name + '.tex'), source);
  execFileSync('xelatex', ['-interaction=nonstopmode', '-halt-on-error', name + '.tex'], {
    cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
  });
  const pdf = join(dir, name + '.pdf');
  execFileSync(tool('pdftotext'), ['-bbox', pdf, join(dir, 'words.xhtml')], {encoding: 'utf8'});
  return [...readFileSync(join(dir, 'words.xhtml'), 'utf8').matchAll(
    /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
    .map(([, xMin, yMin, xMax, yMax, text]) =>
      ({xMin:Number(xMin), yMin:Number(yMin), xMax:Number(xMax), yMax:Number(yMax), text}));
}

const line = (words, label) => {
  const word = words.find(([, , , , , text]) =>
    text === label || text.startsWith(label) && !/[A-Za-z]/.test(text[label.length]));
  assert.ok(word, `PDF has ${label}`);
  return Number(word[2]);
};

test('XeLaTeX reference: center* has no center list glue, tightcenter uses a quarter-line topsep', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const {words} = compile();
  const plain = line(words, 'PlainCenter') - line(words, 'PlainBefore');
  const plainAfter = line(words, 'PlainAfter') - line(words, 'PlainCenter');
  const star = line(words, 'StarCenter') - line(words, 'StarBefore');
  const starAfter = line(words, 'StarAfter') - line(words, 'StarCenter');
  const center = line(words, 'CenterList') - line(words, 'CenterBefore');
  const centerAfter = line(words, 'CenterAfter') - line(words, 'CenterList');
  const tight = line(words, 'Tight') - line(words, 'TightBefore');
  const tightAfter = line(words, 'TightAfter') - line(words, 'Tight');

  assert.ok(Math.abs(star - plain) < 0.6, `center* adds no trivlist glue (${star} vs ${plain})`);
  assert.ok(Math.abs(starAfter - plainAfter) < 0.6, 'center* adds no closing glue');
  assert.ok(center - plain > 4, `center adds list glue (${center} vs ${plain})`);
  assert.ok(centerAfter - plainAfter > 4, 'center adds closing glue');
  assert.ok(tight - plain > 0.5, 'tightcenter still adds its topsep');
  assert.ok(tight < center - 2, `tightcenter topsep is smaller than center (${tight} vs ${center})`);
  assert.ok((tight - plain) / plain > 0.15 && (tight - plain) / plain < 0.45,
    'tightcenter topsep is about a quarter of one line');
  assert.ok(tightAfter < centerAfter - 2, 'tightcenter closing glue is smaller');
});

const fills = svg => [...svg.matchAll(/\bfill(?:\s*:\s*|=")rgb\(([\d.]+)%,\s*([\d.]+)%,\s*([\d.]+)%\)/g)]
  .map(([, r, g, b]) => [Number(r) / 100, Number(g) / 100, Number(b) / 100]);
const near = (value, target, tolerance = 0.03) => Math.abs(value - target) <= tolerance;

test('XeLaTeX reference: doubleline and the five color-named boxes draw their own frames', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const {words, svg} = compile();
  for (const label of ['Yellow', 'Orange', 'Red', 'Blue', 'Green', 'DoubleLine']) {
    assert.ok(words.some(([, , , , , text]) => text.startsWith(label)), `${label} text is typeset`);
  }
  const colors = fills(svg);
  const hasFill = predicate => colors.some(([r, g, b]) => predicate(r, g, b));
  assert.ok(hasFill((r, g, b) => near(r, 1) && near(g, 0.949, 0.02) && b <= 0.02), 'yellow frame');
  assert.ok(hasFill((r, g, b) => near(r, 1) && near(g, 0.663, 0.02) && b <= 0.02), 'orange frame');
  assert.ok(hasFill((r, g, b) => near(r, 1) && g <= 0.02 && b <= 0.02), 'red frame');
  assert.ok(hasFill((r, g, b) => r <= 0.02 && near(g, 0.75, 0.02) && near(b, 1)), 'blue frame');
  assert.ok(hasFill((r, g, b) => near(r, 0.498, 0.02) && near(g, 1) && b <= 0.02), 'green frame');
  assert.ok(hasFill((r, g, b) => near(r, 0.8, 0.02) && near(g, 0.8, 0.02) && near(b, 1)), 'doubleline frame');
});

test('unresolved and backend-unsupported environments keep their exact source', () => {
  const samples = [
    '\\begin{center*}x\\end{center*}',
    '\\begin{tightcenter}x\\end{tightcenter}',
    '\\begin{doubleline}x\\end{doubleline}',
    '\\begin{yellow}x\\end{yellow}',
    '\\begin{green}x\\end{green}',
    '\\begin{fullpage}x\\end{fullpage}',
    '\\begin{minipage*}{2cm}x\\end{minipage*}',
  ];
  for (const source of samples) {
    const nodes = importBlocks(source);
    assert.equal(nodes.length, 1, source);
    assert.equal(nodes[0].type, 'raw', source);
    assert.equal(serialize(nodes[0]), source, source);
    assert.equal(serialize(importBlocks(serialize(nodes[0]))[0]), source, source);
  }
});

test('the source-backed container round-trips the center/quote/math fixture without moving PDF lines', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const source = readFileSync(join(fixtureDir, 'step2-container.tex'), 'utf8');
  const parsed = parseDocument(source);
  const nodes = parsed.blocks.flatMap(block => importBlocks(block));
  const center = nodes.find(node => node.attrs?.latexEnvironment === 'center');
  const sourceOf = node => node.attrs.environmentSource.source;
  assert.equal(serialize(center), sourceOf(center));
  const rebuilt = source.replace(sourceOf(center), serialize(center));
  assert.equal(rebuilt, source);
  assert.deepEqual(compileSource('step2-original', source), compileSource('step2-rebuilt', rebuilt));
});

test('XeLaTeX reference: enumerate, custom and redefined labels, and description labels align with their text', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const source = readFileSync(join(fixtureDir, 'step3-lists.texfrag'), 'utf8');
  const words = compileSource('step3-lists', source);
  const word = text => {
    const found = words.find(item => item.text === text);
    assert.ok(found, `PDF has ${text}`);
    return found;
  };
  for (const label of ['1.', '2.', '3.', '甲、', '(a)', '(b)']) {
    assert.ok(words.some(item => item.text === label), `PDF has ${label}`);
  }
  assert.ok(words.some(item => item.text.includes('中文')), 'PDF has Chinese list prose');
  assert.ok(word('English').xMin > word('1.').xMin, 'default marker precedes first-line text');
  assert.ok(word('中文标签').xMin > word('甲、').xMin, 'custom Chinese marker precedes its text');
  assert.ok(word('Alpha').xMin > word('(a)').xMin, 'redefined marker precedes its text');
  assert.ok(word('Body').xMin > word('Term').xMin, 'description term precedes body');
  assert.ok(word('长标签').xMin > word('Long').xMin, 'wide description label keeps its own box');
});

test('XeLaTeX reference: center/flush/ragged paragraphs follow their real left/right edges and glue', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const words = compileSource('step5-alignment', readFileSync(join(fixtureDir, 'step5-alignment.tex'), 'utf8'));
  const word = text => {
    const found = words.find(item => item.text === text);
    assert.ok(found, `PDF has ${text}`);
    return found;
  };
  const plain = word('PlainLine');
  const centering = word('CenteringLine.');
  const flushLeft = word('FlushLeftLine');
  const flushRight = word('FlushRightLine');
  const raggedRight = word('RaggedRightLine.');
  const raggedLeft = word('RaggedLeftLine.');
  const center = word('CenterLine');
  const leftEdge = flushLeft.xMin;
  assert.ok(centering.xMin > leftEdge + 50, 'centering is not flush left');
  assert.ok(Math.abs(flushLeft.xMin - leftEdge) < 0.5, 'flushleft keeps the left edge');
  assert.ok(Math.abs(raggedRight.xMin - leftEdge) < 0.5, 'raggedright keeps the left edge');
  assert.ok(flushRight.xMin > leftEdge + 50, 'flushright moves away from the left edge');
  assert.ok(raggedLeft.xMin > leftEdge + 50, 'raggedleft moves away from the left edge');
  assert.ok(center.xMin > leftEdge + 50, 'center is not flush left');
  const gap = (from, to) => to.yMin - from.yMin;
  assert.ok(gap(plain, centering) < gap(centering, flushLeft) - 2,
    'declaration groups add no trivlist glue that flushleft has');
  assert.ok(gap(centering, flushLeft) > 0);
});

test('XeLaTeX reference: quote/quotation indents and verse hanging differ as the class defines them', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const words = compileSource('step6-quote-verse', readFileSync(join(fixtureDir, 'step6-quote-verse.tex'), 'utf8'));
  const all = text => words.filter(item => item.text === text).sort((a, b) => a.yMin - b.yMin);
  const plain = all('Plain')[0];
  assert.ok(plain);
  const quoteFirst = all('Quote')[0], quoteSecond = all('Quote')[1];
  const quotationFirst = all('Quotation')[0], quotationSecond = all('Quotation')[1];
  assert.ok(quoteFirst.xMin > plain.xMin - 2, 'quote keeps the text block left margin');
  assert.ok(quotationFirst.xMin > quoteFirst.xMin + 10, 'quotation indents its paragraph');
  assert.ok(Math.abs(quoteSecond.xMin - quoteFirst.xMin) < 1, 'quote paragraph two is not indented');
  assert.ok(Math.abs(quotationSecond.xMin - quotationFirst.xMin) < 1, 'quotation paragraph two keeps the indent');
  const rows = [...new Set(words.map(item => item.yMin))].sort((a, b) => a - b);
  const verseTop = words.find(item => item.text === 'Alpha');
  assert.ok(verseTop);
  const verseRows = rows.filter(y => y >= verseTop.yMin).slice(0, 2);
  assert.equal(verseRows.length, 2);
  const rowLeft = y => Math.min(...words.filter(item => item.yMin === y).map(item => item.xMin));
  assert.ok(rowLeft(verseRows[0]) < rowLeft(verseRows[1]) - 10,
    'wrapped verse continuation is indented under the hanging margin');
});

test('XeLaTeX reference: minipage wraps at its width, varwidth shrinks, lrbox stays hidden', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const words = compileSource('step7-boxes', readFileSync(join(fixtureDir, 'step7-boxes.tex'), 'utf8'));
  assert.ok(!words.some(item => item.text.includes('HiddenBoxText')), 'lrbox declaration is not typeset');
  const mini = words.find(item => item.text === 'Minipage');
  const after = words.find(item => item.text === 'After.');
  assert.ok(mini && after);
  const inside = words.filter(item => item.yMin >= mini.yMin && item.yMin < after.yMin);
  const cm = 28.4527;
  const right = Math.max(...inside.map(item => item.xMax));
  assert.ok(right - mini.xMin <= 3 * cm + 2, 'minipage content stays inside 3cm');
  assert.ok(new Set(inside.map(item => item.yMin)).size >= 2, 'long minipage content wraps');
  const vari = words.find(item => item.text === 'VarwidthText.');
  assert.ok(vari);
  assert.ok(vari.xMax - vari.xMin < 6 * cm - 10, 'varwidth shrinks to its natural content width');
});

test('english, chinese and mixed prose with inline/display math stay editable in article, memoir and ctexart', () => {
  for (const documentClass of ['article', 'memoir', 'ctexart']) {
    const source = `\\documentclass{${documentClass}}\n\\begin{document}\nBefore 中文 \\(x\\).\n\n$$\ny\n$$\n\nAfter.\n\\end{document}\n`;
    const parsed = parseDocument(source);
    assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, source, documentClass);
    const document = {type: 'doc', content: parsed.blocks.flatMap(block => importBlocks(block))};
    assert.ok(!document.content.some(node => node.type === 'raw'), documentClass);
    assert.ok(document.content.some(node => node.type === 'paragraph'), documentClass);
    assert.ok(document.content.some(node => node.type === 'mathBlock'), documentClass);
    const projection = sourceProjection(source, document);
    const paragraph = document.content.find(node => node.type === 'paragraph');
    paragraph.content[0].text = 'Changed ';
    const edits = richSourceChanges(projection, document);
    const applied = edits.toReversed().reduce((text, edit) =>
      text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
    assert.equal(applied, source.replace('Before 中文', 'Changed'), documentClass);
  }
});
