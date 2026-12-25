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

const fixture = readFileSync(new URL('./fixtures/xelatex-3d/framed/framed.tex', import.meta.url), 'utf8');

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
  const dir = mkdtempSync(join(tmpdir(), 'lineae-3d-framed-pdf-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source, 'utf8');
    execFileSync('xelatex', ['-no-shell-escape', '-interaction=nonstopmode',
      '-halt-on-error', name + '.tex'], {
      cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    });
    const pdf = join(dir, name + '.pdf');
    assert.ok(existsSync(pdf), pdf);
    execFileSync(tool('pdftotext'), ['-bbox', pdf, join(dir, name + '.xhtml')], {encoding: 'utf8'});
    execFileSync(tool('pdftocairo'), ['-svg', pdf, join(dir, name + '.svg')], {encoding: 'utf8'});
    execFileSync(tool('pdftotext'), ['-layout', pdf, join(dir, name + '.txt')], {encoding: 'utf8'});
    const xhtml = readFileSync(join(dir, name + '.xhtml'), 'utf8');
    const words = [...xhtml.matchAll(
      /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map(([, xMin, yMin, xMax, yMax, text]) => ({
        xMin: Number(xMin), yMin: Number(yMin), xMax: Number(xMax), yMax: Number(yMax), text,
      }));
    const svg = readFileSync(join(dir, name + '.svg'), 'utf8');
    const fills = [...svg.matchAll(/<path\b([^>]*)\/?>/g)].map(match => {
      const attrs = Object.fromEntries([...match[1].matchAll(/([^\s=]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
      const paint = /fill:rgb\(([\d.]+)%,\s*([\d.]+)%,\s*([\d.]+)%\)/.exec(attrs.style ?? '')
        || /rgb\(([\d.]+)%,\s*([\d.]+)%,\s*([\d.]+)%\)/.exec(attrs.fill ?? '');
      if (!paint || !attrs.d || attrs.fill === 'none') return null;
      const coords = [...attrs.d.matchAll(/(-?[\d.]+)\s+(-?[\d.]+)/g)]
        .map(([, x, y]) => [Number(x), Number(y)]);
      if (!coords.length) return null;
      return {
        r: Number(paint[1]) / 100, g: Number(paint[2]) / 100, b: Number(paint[3]) / 100,
        xMin: Math.min(...coords.map(([x]) => x)), xMax: Math.max(...coords.map(([x]) => x)),
        yMin: Math.min(...coords.map(([, y]) => y)), yMax: Math.max(...coords.map(([, y]) => y)),
      };
    }).filter(Boolean);
    const text = readFileSync(join(dir, name + '.txt'), 'utf8');
    return {words, fills, svg, text, pages: text.split('\f').length - 1};
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}

const near = (value, target, tolerance = 0.6) => Math.abs(value - target) <= tolerance;
const shadeFills = fills => fills.filter(fill =>
  near(fill.r, 0.9, 0.01) && near(fill.g, 0.9, 0.01) && near(fill.b, 0.9, 0.01));
const word = (words, text) => {
  const found = words.find(item => item.text === text);
  assert.ok(found, `PDF has ${text}`);
  return found;
};

test('XeLaTeX PDF: shaded bleeds by FrameSep, shaded* insets, and leftbar keeps its 3pt+10pt rule', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const output = compile('framed', fixture);
  const fills = shadeFills(output.fills);
  assert.equal(fills.length, 2, 'one background rectangle for shaded and one for shaded*');
  // FrameSep is 7pt in the fixture. The two background rectangles differ by the
  // full 2*FrameSep: shaded reaches into both margins, shaded* stops at them.
  const sorted = fills.sort((a, b) => a.yMin - b.yMin);
  const shaded = sorted[0], star = sorted[1];
  assert.ok(near(star.xMin - shaded.xMin, 7), `left edge inset (${star.xMin - shaded.xMin})`);
  assert.ok(near(shaded.xMax - star.xMax, 7), `right edge bleed (${shaded.xMax - star.xMax})`);
  assert.ok(near((shaded.xMax - shaded.xMin) - (star.xMax - star.xMin), 14),
    'background width differs by 2*FrameSep');
  const noIndent = word(output.words, 'PlainNoIndent.');
  assert.ok(near(shaded.xMin, noIndent.xMin - 7), 'shaded background starts FrameSep left of text');
  assert.ok(near(star.xMin, noIndent.xMin), 'shaded* background starts at the text edge');
  const leftbar = word(output.words, 'LeftbarText');
  assert.ok(near(leftbar.xMin, noIndent.xMin + 13), 'leftbar text is 3pt+10pt from the margin');
  assert.ok(output.words.some(item => item.text.includes('中文')), 'Chinese glyphs are typeset');
  for (const text of ['English', 'ShadedText', 'ShadedStarText', 'LeftbarText', 'PlainAfter.']) {
    assert.ok(output.words.some(item => item.text === text || item.text.startsWith(text)), text);
  }
  // A vertical rule is painted by the leftbar FrameCommand. pdftocairo emits it
  // as a stroked path with the 3pt line width (no other 3pt rule exists in the
  // fixture).
  assert.match(output.svg, /stroke-width(?::|=")2\.9\d*/,
    'leftbar 3pt vertical rule is visible');
});

test('XeLaTeX PDF: rebuilt and edited boxes keep their original coordinates', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const parsed = parseDocument(fixture);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}));
  const shaded = nodes.find(node => node.attrs?.latexEnvironment === 'shaded');
  const saved = shaded.attrs.environmentSource.source;
  const at = fixture.indexOf(saved);
  const rebuilt = fixture.slice(0, at) + serialize(shaded) + fixture.slice(at + saved.length);
  assert.equal(rebuilt, fixture);
  const original = compile('framed-original', fixture);
  const copy = compile('framed-rebuilt', rebuilt);
  assert.deepEqual(copy.words, original.words);
  const edited = compile('framed-edited', fixture.replace('English text', 'Changed text'));
  const originalBaseline = word(original.words, 'inline').yMin;
  const editedBaseline = word(edited.words, 'inline').yMin;
  assert.ok(near(originalBaseline, editedBaseline), 'the edited line keeps its baseline');
  for (const text of ['PlainBefore.', 'ShadedText', 'ShadedStarText', 'LeftbarText', 'PlainAfter.']) {
    const a = original.words.filter(item => item.text === text);
    const b = edited.words.filter(item => item.text === text);
    assert.deepEqual(b, a, `${text} is unaffected by the edit`);
  }
});

test('XeLaTeX PDF: a long shaded box splits across pages and paints each segment', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const body = Array.from({length: 120}, (_, index) =>
    `Long shaded line ${index + 1} with English and 中文 text for a page split.`).join('\n\n');
  const source = fixture.replace(/\\begin\{shaded\}[\s\S]*?\\end\{shaded\}/,
    '\\begin{shaded}\n' + body + '\n\\end{shaded}');
  const output = compile('framed-long', source);
  assert.ok(output.pages >= 2, `long box splits pages (${output.pages})`);
  const fills = shadeFills(output.fills).filter(fill => fill.yMax - fill.yMin > 20);
  assert.ok(fills.length >= 2, `each split segment has a background (${fills.length})`);
  assert.equal((output.text.match(/Long shaded line 1 /g) ?? []).length, 1);
  assert.equal((output.text.match(/Long shaded line 120 /g) ?? []).length, 1);
  const firstPage = output.words.filter(item => item.text === 'Long');
  assert.ok(new Set(firstPage.map(item => item.yMin)).size > 1);
});
