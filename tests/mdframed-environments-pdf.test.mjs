import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const fixture = name => readFileSync(
  new URL(`./fixtures/xelatex-3d/mdframed/${name}`, import.meta.url), 'utf8');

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

function compile(name, source) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-3d-mdf-pdf-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source, 'utf8');
    execFileSync('xelatex', ['-no-shell-escape', '-interaction=nonstopmode',
      '-halt-on-error', name + '.tex'], {
      cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    });
    const pdf = join(dir, name + '.pdf');
    assert.ok(existsSync(pdf), pdf);
    const log = readFileSync(join(dir, name + '.log'), 'utf8');
    execFileSync(tool('pdftotext'), ['-bbox', pdf, join(dir, name + '.xhtml')], {encoding: 'utf8'});
    execFileSync(tool('pdftotext'), ['-layout', pdf, join(dir, name + '.txt')], {encoding: 'utf8'});
    const xhtml = readFileSync(join(dir, name + '.xhtml'), 'utf8');
    const words = [...xhtml.matchAll(
      /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map(([, xMin, yMin, xMax, yMax, text]) => ({
        xMin: Number(xMin), yMin: Number(yMin), xMax: Number(xMax), yMax: Number(yMax), text,
      }));
    const text = readFileSync(join(dir, name + '.txt'), 'utf8');
    const pages = text.split('\f').length - 1;
    const svgs = [];
    for (let page = 1; page <= Math.max(1, pages); page++) {
      const file = join(dir, `${name}-p${page}.svg`);
      execFileSync(tool('pdftocairo'), ['-svg', '-f', String(page), '-l', String(page), pdf, file],
        {encoding: 'utf8'});
      svgs.push(readFileSync(file, 'utf8'));
    }
    return {log, words, text, pages, svgs};
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

const word = (words, text) => {
  const found = words.find(item => item.text === text);
  assert.ok(found, `PDF has ${text}`);
  return found;
};
const near = (value, target, tolerance = 0.5) => Math.abs(value - target) <= tolerance;
const strokePaths = svg => [...svg.matchAll(/<path\b([^>]*)\/?>/g)].flatMap(match => {
  const attrs = Object.fromEntries([...match[1].matchAll(/([^\s=]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
  const fillNone = attrs.fill === 'none' || /fill:none/.test(attrs.style ?? '');
  if (!fillNone || !attrs.d) return [];
  const width = Number(attrs['stroke-width'] ?? /stroke-width:([\d.]+)/.exec(attrs.style ?? '')?.[1] ?? 0);
  return [{width, d: attrs.d}];
});
const horizontalStrokes = svg => strokePaths(svg).filter(path => {
  const coords = [...path.d.matchAll(/(-?[\d.]+)\s+(-?[\d.]+)/g)];
  if (coords.length < 2) return false;
  const y1 = Number(coords[0][2]), y2 = Number(coords[coords.length - 1][2]);
  return near(y1, y2, 0.01);
});

test('XeLaTeX PDF: default mdframed draws one 0.4pt line with 10pt inner margins', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const output = compile('mdf-default', fixture('default.tex'));
  const noIndent = word(output.words, 'PlainNoIndent.');
  const inside = word(output.words, 'DefaultMdf');
  assert.ok(near(inside.xMin - noIndent.xMin, 10.4, 0.2),
    `inner left margin (${inside.xMin - noIndent.xMin})`);
  const strokes = strokePaths(output.svgs[0]);
  assert.ok(strokes.some(path => near(path.width, 0.3985, 0.01)), '0.4pt border');
  assert.equal(horizontalStrokes(output.svgs[0]).length, 2, 'top and bottom rules');
  assert.equal((output.log.match(/Package: color /g) ?? []).length, 1);
  assert.equal((output.log.match(/Package: xcolor /g) ?? []).length, 0,
    'mdframed alone loads legacy color only');
});

test('XeLaTeX PDF: roundcorner is only applied by the TikZ method; default stays straight', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const options = compile('mdf-options', fixture('options.tex'));
  const straight = strokePaths(options.svgs[0]).filter(path => near(path.width, 0.797, 0.01));
  assert.ok(straight.length >= 4, '0.8pt default borders');
  assert.ok(straight.every(path => !/[CQ]\s*-?\d/.test(path.d)),
    'default method ignores roundcorner and draws straight lines');
  assert.equal((options.log.match(/Package: xcolor /g) ?? []).length, 1);
  const tikz = compile('mdf-tikz', fixture('tikz.tex'));
  const rounded = strokePaths(tikz.svgs[0]).filter(path => near(path.width, 0.3985, 0.01));
  assert.ok(rounded.some(path => /C\s*-?\d/.test(path.d)), 'TikZ method draws rounded corners');
  const tikzInside = word(tikz.words, 'TikzMdf');
  const tikzNoIndent = word(tikz.words, 'PlainNoIndent.');
  assert.ok(near(tikzInside.xMin - tikzNoIndent.xMin, 10.4, 0.2));
});

test('XeLaTeX PDF: the macro framemethod resolves to TikZ and xcolor loads once', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const output = compile('mdf-macro', fixture('macro.tex'));
  assert.equal((output.log.match(/Package: xcolor /g) ?? []).length, 1);
  assert.match(output.log, /md-frame-1\.mdf/);
  assert.ok(output.words.some(item => item.text === 'MacroMdf'));
});

test('XeLaTeX PDF: split mdframed keeps first/middle/last border segments', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const body = Array.from({length: 90}, (_, index) =>
    `Long mdf line ${index + 1} English 中文 text for a page split.`).join('\n\n');
  const source = '\\documentclass{ctexart}\n\\usepackage{mdframed}\n\\begin{document}\n' +
    '\\begin{mdframed}\n' + body + '\n\\end{mdframed}\n\\end{document}\n';
  const output = compile('mdf-long', source);
  assert.ok(output.pages >= 3, `long mdframed splits pages (${output.pages})`);
  const horizontals = output.svgs.map(svg => horizontalStrokes(svg).length);
  assert.equal(horizontals[0], 1, 'first segment has a top rule only');
  for (const middle of horizontals.slice(1, -1)) {
    assert.equal(middle, 0, 'middle segments have no horizontal rule');
  }
  assert.equal(horizontals.at(-1), 1, 'last segment has a bottom rule only');
  assert.ok(output.text.includes('Long mdf line 1 '));
  assert.ok(output.text.includes('Long mdf line 90 '));
});

test('XeLaTeX PDF: rebuild and one-word edit keep unrelated coordinates', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const source = fixture('default.tex');
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}));
  const node = nodes.find(item => item.attrs?.latexEnvironment === 'mdframed');
  const saved = node.attrs.environmentSource.source;
  const at = source.indexOf(saved);
  const rebuilt = source.slice(0, at) + serialize(node) + source.slice(at + saved.length);
  assert.equal(rebuilt, source);
  const original = compile('mdf-original', source);
  const copy = compile('mdf-rebuilt', rebuilt);
  assert.deepEqual(copy.words, original.words);
  const edited = compile('mdf-edited', source.replace('DefaultMdf', 'ChangedMdf'));
  for (const label of ['PlainNoIndent.', 'PlainBefore.', 'PlainAfter.']) {
    assert.deepEqual(edited.words.filter(item => item.text === label),
      original.words.filter(item => item.text === label), label);
  }
});
