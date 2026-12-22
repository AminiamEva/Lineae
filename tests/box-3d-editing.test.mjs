import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';

const fixture = (...parts) => readFileSync(
  new URL('./fixtures/xelatex-3d/' + parts.join('/'), import.meta.url), 'utf8');
const load = source => {
  const parsed = parseDocument(source);
  assert.ok(parsed);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}));
  return {parsed, definitions, colors, nodes, document: {type: 'doc', content: nodes}};
};
const applyEdits = (source, edits) => edits.toReversed().reduce((text, edit) =>
  text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);
const allText = (node, out = []) => {
  if (node.type === 'text') out.push(node);
  for (const child of node.content ?? []) allText(child, out);
  return out;
};
function editWord(source, from, to, name) {
  const {nodes, document} = load(source);
  const target = name ? nodes.find(item => item.attrs?.latexEnvironment === name) : nodes;
  const text = allText(Array.isArray(target) ? {content: target} : target)
    .find(item => item.text.includes(from));
  assert.ok(text, from);
  const original = text.text;
  const projection = sourceProjection(source, document);
  text.text = original.replace(from, to);
  const changed = applyEdits(source, richSourceChanges(projection, document));
  assert.equal(changed, source.replace(from, to), `${from} edit is local`);
  const again = load(changed);
  const projection2 = sourceProjection(changed, again.document);
  const target2 = name ? again.nodes.find(item => item.attrs?.latexEnvironment === name) : again.nodes;
  allText(Array.isArray(target2) ? {content: target2} : target2)
    .find(item => item.text.includes(to)).text = original;
  const undone = applyEdits(changed, richSourceChanges(projection2, again.document));
  assert.equal(undone, source, `${from} undo restores source`);
  return {changed, again};
}

test('framed, mdframed, tcolorbox and tcbraster edit text and invoke undo through one patch format', () => {
  editWord(fixture('framed', 'framed.tex'), 'ShadedText', 'ChangedText', 'shaded');
  editWord(fixture('mdframed', 'default.tex'), 'DefaultMdf', 'ChangedMdf', 'mdframed');
  editWord(fixture('tcolorbox', 'core.tex'), 'CoreTcb', 'ChangedTcb', 'tcolorbox');
  editWord(fixture('raster', 'raster.tex'), 'RasterA', 'ChangedA', 'tcbraster');
});

test('display math edits stay inside the supported boxes', () => {
  for (const [parts, name, from, to] of [
    [['framed', 'framed.tex'], 'shaded', 'x+y=z', 'x+y=w'],
    [['mdframed', 'default.tex'], 'mdframed', 'x+y=z', 'x+y=w'],
    [['tcolorbox', 'core.tex'], 'tcolorbox', 'x+y=z', 'x+y=w'],
  ]) {
    const source = fixture(...parts);
    const {nodes, document} = load(source);
    const node = nodes.find(item => item.attrs?.latexEnvironment === name);
    const math = node.content.find(item => item.type === 'mathBlock');
    assert.ok(math, name);
    const projection = sourceProjection(source, document);
    math.attrs.latex = math.attrs.latex.replace(from, to);
    const changed = applyEdits(source, richSourceChanges(projection, document));
    assert.equal(changed, source.replace(from, to), name);
    assert.equal(load(changed).nodes.find(item => item.attrs?.latexEnvironment === name)
      .content.find(item => item.type === 'mathBlock').attrs.latex.includes(to), true, name);
  }
});

test('Raw families keep exact bytes while the surrounding article text stays editable', () => {
  const raw = '\\begin{tcbposter}[poster={columns=1,rows=1}]\n' +
    '\\posterbox{name=A,column=1,row=1}{PosterRaw 中文}\n\\end{tcbposter}';
  const source = '\\documentclass{article}\n\\usepackage[poster]{tcolorbox}\n\\begin{document}\n' +
    'Before text.\n\n' + raw + '\n\nAfter text.\n\\end{document}\n';
  const {nodes, document} = load(source);
  assert.equal(nodes[0].type, 'paragraph');
  assert.equal(nodes[1].type, 'raw');
  assert.equal(nodes[1].attrs.source.trim(), raw.trim());
  assert.equal(nodes[2].type, 'paragraph');
  const projection = sourceProjection(source, document);
  const text = allText(nodes[0]).find(item => item.text.includes('Before'));
  text.text = 'Changed text.';
  const changed = applyEdits(source, richSourceChanges(projection, document));
  assert.equal(changed, source.replace('Before text.', 'Changed text.'));
  assert.ok(changed.includes(raw), 'Raw poster bytes are untouched');
  const afterAgain = load(changed);
  assert.equal(afterAgain.nodes[1].type, 'raw');
  assert.equal(afterAgain.nodes[1].attrs.source.trim(), raw.trim());
});

test('the same containers work in article, memoir and ctexart', () => {
  for (const documentClass of ['article', 'memoir', 'ctexart']) {
    const source = `\\documentclass{${documentClass}}\n\\usepackage{xcolor,framed}\n` +
      '\\definecolor{shadecolor}{gray}{0.9}\n\\begin{document}\n' +
      'Before.\n\n\\begin{shaded}\nBox 中文 English \\(x\\).\n\\end{shaded}\n\nAfter.\n' +
      '\\end{document}\n';
    const {nodes} = load(source);
    const box = nodes.find(item => item.attrs?.latexEnvironment === 'shaded');
    assert.ok(box, documentClass);
    assert.equal(serialize(box), box.attrs.environmentSource.source, documentClass);
    assert.ok(allText(box).some(item => item.text.includes('中文')), documentClass);
    assert.ok(allText(box).some(item => item.text.includes('English')), documentClass);
  }
});
