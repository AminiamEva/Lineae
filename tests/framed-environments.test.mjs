import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {
  FRAMED_ENVIRONMENTS, framedBodySupported, framedBoxConfiguration,
} from '../apps/web/latex/framed-box.mjs';
import {BOX_ENVIRONMENTS} from '../apps/web/latex/text-environments.mjs';

const fixture = readFileSync(new URL('./fixtures/xelatex-3d/framed/framed.tex', import.meta.url), 'utf8');

function load(source = fixture) {
  const parsed = parseDocument(source);
  assert.ok(parsed);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}));
  return {parsed, definitions, colors, nodes, document: {type: 'doc', content: nodes}};
}
const box = (nodes, name) => nodes.find(node => node.type === 'blockquote' &&
  node.attrs?.latexEnvironment === name);
const textOf = (node, out = []) => {
  if (node.type === 'text') out.push(node.text);
  for (const child of node.content ?? []) textOf(child, out);
  return out.join('');
};
const applyEdits = (source, edits) => edits.toReversed().reduce((text, edit) =>
  text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);

test('framed owns exactly shaded, shaded* and leftbar when actually loaded', () => {
  assert.deepEqual([...FRAMED_ENVIRONMENTS].sort(), ['leftbar', 'shaded', 'shaded*']);
  for (const name of FRAMED_ENVIRONMENTS) assert.ok(BOX_ENVIRONMENTS.get(name), name);
  const loaded = load();
  for (const name of ['shaded', 'shaded*', 'leftbar']) {
    const node = box(loaded.nodes, name);
    assert.ok(node, name);
    assert.equal(node.attrs.boxKind, 'framed', name);
    assert.equal(node.attrs.boxProvider, 'framed', name);
    assert.equal(node.attrs.boxGeometry.verified, true, name);
    assert.equal(serialize(node), node.attrs.environmentSource.source, name);
  }
  // memoir's class-owned names are not framed semantics; only an actually
  // loaded framed package may open them.
  const memoir = loadEnvironmentDefinitions('\\documentclass{memoir}\n\\usepackage{xcolor}\n');
  const colors = colorContext('\\documentclass{memoir}\n\\usepackage{xcolor}\n', memoir.packages);
  assert.notEqual(framedBoxConfiguration(memoir.preamble,
    {name: 'shaded', colors, definitions: memoir}).supported, true);
  const memoirFramed = load('\\documentclass{memoir}\n\\usepackage{xcolor,framed}\n' +
    '\\definecolor{shadecolor}{gray}{0.9}\n\\begin{document}\n\\begin{shaded}x\\end{shaded}\n\\end{document}\n');
  assert.equal(box(memoirFramed.nodes, 'shaded').attrs.boxProvider, 'framed');
});

test('the frame lengths and shadecolor come from the document, not from CSS defaults', () => {
  const {nodes} = load();
  const shaded = box(nodes, 'shaded').attrs.boxGeometry;
  const star = box(nodes, 'shaded*').attrs.boxGeometry;
  const leftbar = box(nodes, 'leftbar').attrs.boxGeometry;
  // 7pt = 458752sp, 0.8pt = 52429sp, 12pt = 786432sp.
  assert.equal(shaded.frameSepSp, 458752);
  assert.equal(shaded.frameRuleSp, 52429);
  assert.equal(shaded.outerAboveSp, 786432);
  assert.equal(shaded.outerBelowSp, 786432);
  assert.equal(shaded.background, '#e6e6e6');
  assert.equal(shaded.horizontal, 'bleed');
  assert.equal(star.horizontal, 'inset');
  assert.equal(star.background, shaded.background);
  assert.equal(leftbar.horizontal, 'leftbar');
  assert.equal(leftbar.leftRuleSp, 196608);
  assert.equal(leftbar.leftGapSp, 655360);
  assert.equal(leftbar.background, null);
  const config = framedBoxConfiguration(load().parsed.start, {
    name: 'shaded', colors: load().colors, definitions: load().definitions,
  });
  assert.deepEqual(config.lengths, {frameRule: '0.8pt', frameSep: '7pt', outerFrameSep: '12pt'});
});

test('unresolved color, redefined frame commands and body hazards keep the whole box Raw', () => {
  const source = preamble => '\\documentclass{article}\n\\usepackage{xcolor,framed}\n' +
    preamble + '\\begin{document}\n\\begin{shaded}x\\end{shaded}\n\\end{document}\n';
  const noColor = load(source(''));
  assert.equal(noColor.nodes[0].type, 'raw', 'missing shadecolor');
  const macroColor = load(source('\\def\\shadecolor{gray}\n'));
  assert.equal(macroColor.nodes[0].type, 'raw', 'macro shadecolor is not guessed');
  const custom = load(source('\\definecolor{shadecolor}{gray}{0.8}\n' +
    '\\renewcommand{\\FrameCommand}{\\fbox}\n'));
  assert.equal(custom.nodes[0].type, 'raw', 'local FrameCommand');
  const customFirst = load(source('\\definecolor{shadecolor}{gray}{0.8}\n' +
    '\\newcommand{\\FirstFrameCommand}{\\fbox}\n'));
  assert.equal(customFirst.nodes[0].type, 'raw', 'local FirstFrameCommand');
  for (const hazard of ['\\footnote{x}', '\\marginpar{x}', '\\begin{figure}x\\end{figure}',
    '\\begin{multicols}{2}x\\end{multicols}']) {
    const loaded = load(source('\\definecolor{shadecolor}{gray}{0.8}\n')
      .replace('\\begin{shaded}x\\end{shaded}', '\\begin{shaded}x ' + hazard + ' y\\end{shaded}'));
    assert.equal(loaded.nodes[0].type, 'raw', hazard);
  }
  const badBoundary = load('\\documentclass{article}\n\\usepackage{xcolor,framed}\n' +
    '\\definecolor{shadecolor}{gray}{0.8}\n\\begin{document}\n\\begin{shaded}x\n\\end{document}\n');
  assert.equal(badBoundary.nodes[0].type, 'raw');
  assert.equal(framedBodySupported('text \\footnote{x}', 0, 20), false);
});

test('text and math edits stay inside the box body and fixed point/undo hold', () => {
  const {nodes, document} = load();
  const shaded = box(nodes, 'shaded');
  const projection = sourceProjection(fixture, document);
  const text = shaded.content.flatMap(node => {
    const found = [];
    const walk = n => { if (n.type === 'text') found.push(n); for (const child of n.content ?? []) walk(child); };
    walk(node);
    return found;
  }).find(node => node.text.includes('English'));
  assert.ok(text);
  const original = text.text;
  text.text = original.replace('English', 'Changed');
  const edits = richSourceChanges(projection, document);
  assert.equal(edits.length, 1);
  const changed = applyEdits(fixture, edits);
  assert.equal(changed, fixture.replace('English text and 中文 with inline \\(a^2+b^2=c^2\\).',
    'Changed text and 中文 with inline \\(a^2+b^2=c^2\\).'));
  const again = load(changed);
  const changedBox = box(again.nodes, 'shaded');
  assert.equal(textOf(changedBox).includes('Changed'), true);
  assert.equal(serialize(changedBox), changedBox.attrs.environmentSource.source);
  const math = changedBox.content.find(node => node.type === 'mathBlock');
  assert.ok(math);
  const editProjection = sourceProjection(changed, again.document);
  math.attrs.latex = math.attrs.latex.replace('x+y=z', 'x+y=w');
  const mathEdits = richSourceChanges(editProjection, again.document);
  assert.equal(mathEdits.length, 1);
  const mathChanged = applyEdits(changed, mathEdits);
  assert.equal(mathChanged, changed.replace('x+y=z', 'x+y=w'));
  // Undo the text edit through a fresh projection of the changed source.
  const undoState = load(changed);
  const undoProjection = sourceProjection(changed, undoState.document);
  box(undoState.nodes, 'shaded').content[0].content[0].text = original;
  const undo = applyEdits(changed, richSourceChanges(undoProjection, undoState.document));
  assert.equal(undo, fixture);
  text.text = original;
  assert.equal(serialize(shaded), shaded.attrs.environmentSource.source);
});

test('shaded and shaded* keep distinct names and never share one structure', () => {
  const {nodes} = load();
  const shaded = box(nodes, 'shaded');
  const star = box(nodes, 'shaded*');
  assert.notEqual(shaded.attrs.environmentSource.source, star.attrs.environmentSource.source);
  assert.equal(shaded.attrs.latexEnvironment, 'shaded');
  assert.equal(star.attrs.latexEnvironment, 'shaded*');
  assert.notEqual(star.attrs.boxGeometry.horizontal, shaded.attrs.boxGeometry.horizontal);
  // A local redefinition of shaded* to a quote is a definition box, never
  // silently the framed environment.
  const local = load('\\documentclass{article}\n\\newenvironment{shaded*}{\\begin{quote}}{\\end{quote}}\n' +
    '\\begin{document}\n\\begin{shaded*}x\\end{shaded*}\n\\end{document}\n');
  assert.equal(local.nodes[0].attrs.boxKind, 'definition');
  assert.equal(local.nodes[0].attrs.boxProvider, 'document');
});
