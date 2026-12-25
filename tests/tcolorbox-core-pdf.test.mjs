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
  new URL(`./fixtures/xelatex-3d/tcolorbox/${name}`, import.meta.url), 'utf8');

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
  const dir = mkdtempSync(join(tmpdir(), 'lineae-3d-tcb-pdf-'));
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
    execFileSync(tool('pdftocairo'), ['-svg', pdf, join(dir, name + '.svg')], {encoding: 'utf8'});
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
    return {log, words, svg, fills};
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
const fillNear = (fills, r, g, b) => fills.find(fill =>
  near(fill.r, r, 0.01) && near(fill.g, g, 0.01) && near(fill.b, b, 0.01));

test('XeLaTeX PDF: core tcolorbox draws its frame/background and the upper/lower parts', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const output = compile('tcb-core', fixture('core.tex'));
  const noIndent = word(output.words, 'PlainNoIndent.');
  const upper = word(output.words, 'CoreTcb');
  const lower = word(output.words, 'LowerTcb');
  // 1pt rule + 1mm boxsep + 4mm left = 15.225pt.
  assert.ok(near(upper.xMin - noIndent.xMin, 15.225, 0.3),
    `left padding (${upper.xMin - noIndent.xMin})`);
  assert.ok(lower.yMin > upper.yMin, 'lower part follows the upper part');
  assert.ok(output.words.some(item => item.text.includes('中文')), 'Chinese glyphs are typeset');
  assert.ok(output.words.some(item => item.text === 'x'), 'display math is typeset');
  const frame = fillNear(output.fills, 0, 0, 0.75);
  const back = fillNear(output.fills, 1, 0.95, 0.95);
  assert.ok(frame, 'blue!75!black frame fill');
  assert.ok(back, 'red!5!white background fill');
  assert.ok(frame.xMax - frame.xMin > back.xMax - back.xMin, 'frame encloses the background');
  assert.equal((output.log.match(/Package: xcolor /g) ?? []).length, 1, 'xcolor loads once');
  assert.ok(!output.log.includes('tcbbreakable.code.tex'), 'core box is not breakable');
});

test('XeLaTeX PDF: a declared zero-argument box uses the same verified geometry', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const output = compile('tcb-declared', fixture('declared.tex'));
  const noIndent = word(output.words, 'PlainNoIndent.');
  const inside = word(output.words, 'DeclaredTcb');
  assert.ok(near(inside.xMin - noIndent.xMin, 15.65, 0.3));
  // 0.5mm boxrule + 1mm boxsep + 4mm left.
  assert.ok(fillNear(output.fills, 0, 0.5, 0), 'green!50!black frame fill');
  assert.ok(fillNear(output.fills, 1, 1, 0.9), 'yellow!10!white background fill');
  assert.ok(output.words.some(item => item.text.includes('中文')));
});

test('XeLaTeX PDF: rebuild and a local upper edit keep unaffected coordinates', {
  skip: !available && 'xelatex + poppler required',
}, () => {
  const source = fixture('core.tex');
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}));
  const node = nodes.find(item => item.attrs?.latexEnvironment === 'tcolorbox');
  const saved = node.attrs.environmentSource.source;
  const at = source.indexOf(saved);
  const rebuilt = source.slice(0, at) + serialize(node) + source.slice(at + saved.length);
  assert.equal(rebuilt, source);
  const original = compile('tcb-original', source);
  const copy = compile('tcb-rebuilt', rebuilt);
  assert.deepEqual(copy.words, original.words);
  const edited = compile('tcb-edited', source.replace('CoreTcb', 'ChangedTcb'));
  for (const label of ['PlainNoIndent.', 'PlainBefore.', 'LowerTcb', 'PlainAfter.']) {
    assert.deepEqual(edited.words.filter(item => item.text === label),
      original.words.filter(item => item.text === label), label);
  }
});
