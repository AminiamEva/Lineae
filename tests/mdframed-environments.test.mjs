import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions, parseEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {colorContext} from '../apps/web/latex/colors.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {richSourceChanges, sourceProjection} from '../apps/web/src/editor/source-sync.js';
import {mdframedBoxConfiguration, mdframedBodySupported} from '../apps/web/latex/mdframed-box.mjs';
import {customEnvironmentOutcome} from '../apps/web/latex/custom-environments.mjs';
import {BOX_ENVIRONMENTS} from '../apps/web/latex/text-environments.mjs';

const fixture = name => readFileSync(
  new URL(`./fixtures/xelatex-3d/mdframed/${name}`, import.meta.url), 'utf8');
const CORPUS = process.env.LINEAE_CORPUS || 'D:/jeffg/下载/lineae-corpus-535-20261119';

function load(source) {
  const parsed = parseDocument(source);
  assert.ok(parsed);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const colors = colorContext(parsed.start, definitions.packages);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions, colors}));
  return {parsed, definitions, colors, nodes, document: {type: 'doc', content: nodes}};
}
const box = nodes => nodes.find(node => node.attrs?.latexEnvironment === 'mdframed');
const applyEdits = (source, edits) => edits.toReversed().reduce((text, edit) =>
  text.slice(0, edit.from) + edit.insert + text.slice(edit.to), source);

test('mdframed owns its environment only when the package is loaded and the owner is real', () => {
  assert.ok(BOX_ENVIRONMENTS.get('mdframed'));
  assert.equal(environmentOwner('mdframed', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{mdframed}\n')).package, 'mdframed');
  assert.equal(environmentOwner('mdframed', loadEnvironmentDefinitions(
    '\\documentclass{article}\n')).owner, 'unresolved');
  const local = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{mdframed}\n\\renewenvironment{mdframed}{A}{B}\n');
  assert.equal(environmentOwner('mdframed', local).owner, 'document');
  const loaded = load(fixture('default.tex'));
  const node = box(loaded.nodes);
  assert.ok(node);
  assert.equal(node.attrs.boxKind, 'mdframed');
  assert.equal(node.attrs.boxProvider, 'mdframed');
  assert.equal(node.attrs.boxGeometry.method, 'default');
  assert.equal(serialize(node), node.attrs.environmentSource.source);
});

test('the four allocated package-option shapes resolve their method without rewriting bytes', () => {
  for (const [option, method] of [
    ['', 'default'],
    ['framemethod=tikz', 'tikz'],
    ['framemethod=tikz,xcolor=true', 'tikz'],
    ['framemethod=\\Loadedframemethod', null],
  ]) {
    const source = '\\documentclass{article}\n' +
      (option.includes('Loadedframemethod') ? '\\def\\Loadedframemethod{default}\n' : '') +
      `\\usepackage${option ? '[' + option + ']' : ''}{mdframed}\n` +
      '\\begin{document}\n\\begin{mdframed}x\\end{mdframed}\n\\end{document}\n';
    const loaded = load(source);
    assert.equal(loaded.parsed.start.includes(`{mdframed}`), true);
    const node = box(loaded.nodes);
    assert.ok(node, option);
    assert.equal(node.attrs.boxGeometry.method, method ?? 'default', option);
    const mdframedOption = option.includes('Loadedframemethod') ? 'framemethod=\\Loadedframemethod' : option;
    if (mdframedOption) {
      assert.ok(loaded.parsed.start.includes('[' + mdframedOption + ']'), 'option bytes kept');
    }
  }
  for (const value of ['pstricks', 'ps', 'PSTricks', 'nonsense']) {
    const loaded = load('\\documentclass{article}\n\\usepackage[framemethod=' + value + ']{mdframed}\n' +
      '\\begin{document}\n\\begin{mdframed}x\\end{mdframed}\n\\end{document}\n');
    assert.equal(box(loaded.nodes)?.type ?? 'raw', 'raw', value);
  }
  const undefinedMacro = load('\\documentclass{article}\n' +
    '\\usepackage[framemethod=\\Loadedframemethod]{mdframed}\n' +
    '\\begin{document}\n\\begin{mdframed}x\\end{mdframed}\n\\end{document}\n');
  assert.equal(box(undefinedMacro.nodes)?.type ?? 'raw', 'raw');
  const ambiguous = load('\\documentclass{article}\n' +
    '\\def\\Loadedframemethod{default}\n\\def\\Loadedframemethod{tikz}\n' +
    '\\usepackage[framemethod=\\Loadedframemethod]{mdframed}\n' +
    '\\begin{document}\n\\begin{mdframed}x\\end{mdframed}\n\\end{document}\n');
  assert.equal(box(ambiguous.nodes)?.type ?? 'raw', 'raw');
});

test('the P535 roundcorner/skip options become verified geometry, not CSS guesses', () => {
  const loaded = load(fixture('options.tex'));
  const node = box(loaded.nodes);
  assert.ok(node);
  const geometry = node.attrs.boxGeometry;
  assert.equal(geometry.verified, true);
  assert.equal(geometry.roundCornerSp, 327680); // 5pt requested
  assert.equal(geometry.roundCornerAppliedSp, 0, 'the default method draws straight lines');
  assert.equal(geometry.skipAboveSp, 655360); // 10pt
  assert.equal(geometry.skipBelowSp, 655360);
  assert.equal(geometry.lineWidthSp, 52429); // 0.8pt
  assert.equal(geometry.lineColor, '#0000ff');
  assert.equal(geometry.backgroundColor, '#f2f2f2');
  const source = '\\documentclass{article}\n\\usepackage[framemethod=tikz,xcolor=true]{mdframed}\n' +
    '\\begin{document}\n\\begin{mdframed}[roundcorner=5pt,skipabove=10pt,skipbelow=10pt]x\\end{mdframed}\n' +
    '\\end{document}\n';
  const tikz = load(source);
  assert.equal(box(tikz.nodes).attrs.boxGeometry.method, 'tikz');
  assert.equal(box(tikz.nodes).attrs.boxGeometry.roundCornerSp, 327680);
  assert.equal(box(tikz.nodes).attrs.boxGeometry.roundCornerAppliedSp, 327680);
});

test('unsupported keys, PSTricks and body hazards keep the complete environment Raw', () => {
  for (const option of ['shadow=true', 'style=exampledefault', 'frametitle={T}',
    'middlelinewidth=2pt', 'startcode=\\bfseries', 'roundcorner=0.4\\baselineskip']) {
    const loaded = load('\\documentclass{article}\n\\usepackage{mdframed}\n\\begin{document}\n' +
      `\\begin{mdframed}[${option}]x\\end{mdframed}\n\\end{document}\n`);
    assert.equal(box(loaded.nodes)?.type ?? 'raw', 'raw', option);
  }
  for (const hazard of ['\\footnote{x}', '\\marginpar{x}', '\\begin{figure}x\\end{figure}',
    '\\begin{multicols}{2}x\\end{multicols}']) {
    const loaded = load('\\documentclass{article}\n\\usepackage{mdframed}\n\\begin{document}\n' +
      `\\begin{mdframed}x ${hazard} y\\end{mdframed}\n\\end{document}\n`);
    assert.equal(box(loaded.nodes)?.type ?? 'raw', 'raw', hazard);
  }
  assert.equal(mdframedBodySupported('ok', 0, 2), true);
  assert.equal(mdframedBodySupported('\\begin{figure}x\\end{figure}', 0, 30), false);
  // A local definition of an audited name is never package semantics.
  const local = load('\\documentclass{article}\n\\usepackage{mdframed}\n' +
    '\\renewenvironment{mdframed}{\\begin{quote}}{\\end{quote}}\n' +
    '\\begin{document}\n\\begin{mdframed}x\\end{mdframed}\n\\end{document}\n');
  assert.equal(local.nodes[0].attrs.boxKind, 'definition');
});

test('mdframed text and display math round-trip through the single container patch', () => {
  const source = fixture('default.tex');
  const {nodes, document} = load(source);
  const node = box(nodes);
  const text = node.content[0].content.find(child => child.type === 'text');
  const original = text.text;
  const projection = sourceProjection(source, document);
  text.text = original.replace('DefaultMdf', 'ChangedMdf');
  const edits = richSourceChanges(projection, document);
  assert.equal(edits.length, 1);
  const changed = applyEdits(source, edits);
  assert.equal(changed, source.replace('DefaultMdf', 'ChangedMdf'));
  const again = load(changed);
  assert.equal(serialize(box(again.nodes)), box(again.nodes).attrs.environmentSource.source);
  const math = box(again.nodes).content.find(child => child.type === 'mathBlock');
  assert.ok(math);
  const mathProjection = sourceProjection(changed, again.document);
  math.attrs.latex = math.attrs.latex.replace('x+y=z', 'x+y=w');
  const mathEdits = richSourceChanges(mathProjection, again.document);
  assert.equal(mathEdits.length, 1);
  assert.equal(applyEdits(changed, mathEdits), changed.replace('x+y=z', 'x+y=w'));
  text.text = original;
  assert.equal(serialize(node), node.attrs.environmentSource.source);
});

test('PSTricks myshadowbox is registered as an actual local mdenv and stays Raw', (t) => {
  const owner = 'data/paper/ctan/ctan-mdframed/package/mdframed/mdframed-example-pstricks.tex';
  const corpusFile = join(CORPUS, ...owner.split('/'));
  const source = '\\newmdenv[shadow=true,shadowsize=11pt,linewidth=8pt,' +
    'frametitlerule=true,roundcorner=10pt]{myshadowbox}\n';
  const parsed = parseEnvironmentDefinitions(source);
  const definitions = {
    definitions: parsed.definitions,
    commands: parsed.commands,
    theorems: parsed.theorems,
    floats: parsed.floats,
    documentClasses: [{name: 'article'}],
    packages: [{name: 'mdframed', options: []}],
    packageConfiguration: {packages: []},
  };
  assert.equal(environmentOwner('myshadowbox', definitions).owner, 'document');
  const outcome = customEnvironmentOutcome('myshadowbox', definitions);
  assert.equal(outcome.id, 'E752');
  assert.equal(outcome.outcome, 'raw');
  assert.match(outcome.reason, /PSTricks|shadow/i);
  if (existsSync(corpusFile)) {
    t.diagnostic(`corpus owner file present: ${owner}`);
    const corpus = readFileSync(corpusFile, 'utf8');
    assert.ok(corpus.includes('\\newmdenv[shadow=true'));
    assert.ok(corpus.includes(']{myshadowbox}'));
  } else {
    t.diagnostic(`corpus owner file missing: ${owner}`);
  }
});
