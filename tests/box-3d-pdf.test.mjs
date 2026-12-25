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
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {pdftotextBinary, popplerBinary} from './poppler-bin.mjs';

const fixture = readFileSync(
  new URL('./fixtures/xelatex-3d/acceptance/all-supported.tex', import.meta.url), 'utf8');
const has = (command, args) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; }
  catch (error) { return error.code !== 'ENOENT' && error.code !== 'EACCES'; }
};
const available = has('xelatex', ['--version']) && has(pdftotextBinary(), ['-v']);
function compile(name, source) {
  const dir = mkdtempSync(join(tmpdir(), 'lineae-3d-accept-'));
  try {
    writeFileSync(join(dir, name + '.tex'), source, 'utf8');
    execFileSync('xelatex', ['-no-shell-escape', '-interaction=nonstopmode',
      '-halt-on-error', name + '.tex'], {
      cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    });
    const pdf = join(dir, name + '.pdf');
    assert.ok(existsSync(pdf), name + '.pdf');
    execFileSync(pdftotextBinary(), ['-bbox', pdf, join(dir, name + '.xhtml')], {encoding: 'utf8'});
    const xhtml = readFileSync(join(dir, name + '.xhtml'), 'utf8');
    return [...xhtml.matchAll(
      /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
      .map(([, xMin, yMin, xMax, yMax, text]) => ({
        xMin: Number(xMin), yMin: Number(yMin), xMax: Number(xMax), yMax: Number(yMax), text,
      }));
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
const allText = (node, out = []) => {
  if (node.type === 'text') out.push(node);
  for (const child of node.content ?? []) allText(child, out);
  return out;
};
const applyEdits = (source, edits) => edits.toReversed().reduce((text, edit) =>
  text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);

test('all supported box families coexist in one ctexart document and fixed-point round-trip', () => {
  const parsed = parseDocument(fixture);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}));
  const boxes = nodes.filter(node => node.attrs?.boxContainer);
  assert.equal(boxes.filter(node => node.attrs.boxKind === 'framed').length, 1);
  assert.equal(boxes.filter(node => node.attrs.boxKind === 'mdframed').length, 1);
  assert.equal(boxes.filter(node => node.attrs.boxKind === 'tcolorbox').length, 1);
  assert.equal(boxes.filter(node => node.attrs.boxKind === 'raster').length, 1);
  let rebuilt = fixture;
  for (const box of boxes) {
    const source = box.attrs.environmentSource.source;
    assert.ok(rebuilt.includes(source));
    rebuilt = rebuilt.replace(source, serialize(box));
  }
  assert.equal(rebuilt, fixture, 'untouched rebuild is byte-identical');
  assert.ok(fixture.startsWith('\\documentclass{ctexart}'));
  assert.ok(fixture.includes('\\usepackage[raster]{tcolorbox}'));
});

test('XeLaTeX PDF: all supported boxes keep their coordinates through rebuild and one edit', {
  skip: !available && 'xelatex + pdftotext required',
}, () => {
  const original = compile('accept-original', fixture);
  const parsed = parseDocument(fixture);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}));
  let rebuilt = fixture;
  for (const box of nodes.filter(node => node.attrs?.boxContainer)) {
    rebuilt = rebuilt.replace(box.attrs.environmentSource.source, serialize(box));
  }
  assert.deepEqual(compile('accept-rebuilt', rebuilt), original);
  const document = {type: 'doc', content: nodes};
  const projection = sourceProjection(fixture, document);
  const framed = nodes.find(node => node.attrs?.boxKind === 'framed');
  const framedText = allText(framed).find(node => node.text.includes('FramedEnglish'));
  framedText.text = framedText.text.replace('FramedEnglish', 'ChangedFramed');
  const changed = applyEdits(fixture, richSourceChanges(projection, document));
  assert.equal(changed, fixture.replace('FramedEnglish', 'ChangedFramed'));
  const edited = compile('accept-edited', changed);
  for (const label of ['MdfEnglish', 'TcbEnglish', 'TcbLower', 'RasterA', 'RasterB', 'PlainAfter.']) {
    assert.deepEqual(edited.filter(item => item.text === label),
      original.filter(item => item.text === label), label);
  }
  assert.ok(original.some(item => item.text.includes('中文')));
  assert.ok(original.some(item => item.text === 'x+y=z' || item.text === 'z'));
});
