import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {loadEnvironmentDefinitions, parseEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {
  CUSTOM_ENVIRONMENT_AUDIT, CUSTOM_ENVIRONMENT_BY_NAME, customEnvironmentOutcome,
} from '../apps/web/latex/custom-environments.mjs';
import {documentNumbers} from '../apps/web/latex/document-numbering.mjs';
import {buildLofModel} from '../apps/web/latex/toc-model.mjs';

const CORPUS = process.env.LINEAE_CORPUS || 'D:/jeffg/下载/lineae-corpus-535-20261119';
const path = (...parts) => join(CORPUS, ...parts);
const have = file => existsSync(file);
const read = file => readFileSync(file, 'utf8');
const skip = !have(path('data'));

const CLP3 = path('data/books/github/clp3/latex/textbook/clp_boxes_theorems.sty');
const CLP1 = path('data/books/github/clp1/latex/textbook/clp_boxes_theorems.sty');
const DIFFYQS = path('data/books/github/diffyqs/diffyqssetup.sty');
const COMPUTING = path('data/books/gitlab/hefferon-toc/src/computing.cls');
const CONTENTMACROS = path('data/books/gitlab/hefferon-toc/src/contentmacros.sty');
const GALLERY = path('data/paper/latex-examples/latex-examples-documents--gallery/gallery.tex');
const AMS = path('data/paper/ctan/ctan-amsthm/package/amscls/amsdtx.dtx');
const MEMMAN = path('data/paper/ctan/ctan-memoir/package/memoir/doc-src/memman.tex');
const INLINE = path('data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/80-style-reading.tex');
const OPENLOGIC = path('data/books/github/openlogic/sty/open-logic.sty');
const TCOLOR_INIT = path('data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.initoptions.tex');
const TCOLOR_SKIN = path('data/paper/ctan/ctan-tcolorbox/package/tcolorbox/tcolorbox.doc.skins.tex');
const TUFTE = path('data/paper/ctan/ctan-tufte-latex/package/tufte-latex/tufte-common.def');
const AASTEX = path('data/paper/ctan/ctan-aastex/package/aastex/aastex701-sample.tex');
const PRESENT = path('data/books/gitlab/hefferon-linear-algebra/src/sty/present.sty');
const FLOATROW = path('data/paper/ctan/ctan-floatrow/package/floatrow/fr-sample.tex');
const BEEZER = path('data/books/github/beezer-fcla/latex/sections/TSS.tex');

const packageDefinitions = (packageName, file) => loadEnvironmentDefinitions(
  `\\documentclass{article}\n\\usepackage{${packageName}}\n`,
  {readFile: name => name === file.split(/[\\/]/).pop() ? read(file) : null});
const classDefinitions = (className, file) => loadEnvironmentDefinitions(
  `\\documentclass{${className}}\n`,
  {readFile: name => name === file.split(/[\\/]/).pop() ? read(file) : null});
const sourceDefinitions = (source, file) => {
  const at = source.indexOf(file);
  assert.ok(at >= 0, file);
  return parseEnvironmentDefinitions(`\\documentclass{article}\n${source.slice(at, at + 1200)}\n`);
};
const importNode = (source, definitions) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};

function modelNode(value) {
  const content = (value.content ?? []).map(modelNode);
  return {
    type: {name: value.type}, attrs: value.attrs ?? {}, content,
    nodeSize: 2 + content.reduce((total, child) => total + child.nodeSize, 0),
    forEach(callback) {
      let offset = 0;
      for (const child of content) { callback(child, offset); offset += child.nodeSize; }
    },
  };
}
function documentModel(preamble, nodes) {
  const content = nodes.map(modelNode);
  return {
    attrs: {layoutPreamble: preamble}, content,
    descendants(callback) {
      const walk = (entries, start, parent) => {
        let position = start;
        for (const child of entries) {
          callback(child, position, parent);
          walk(child.content, position + 1, child);
          position += child.nodeSize;
        }
      };
      walk(content, 0, null);
    },
  };
}

const raw = (name, source, definitions) => {
  const node = importNode(source, definitions);
  assert.equal(node.type, 'raw', name);
  assert.equal(serialize(node), source, name + ' keeps every byte');
  return node;
};

test('the audit registers every cited environment exactly once', () => {
  const expected = [
    'E048:efig', 'E124:nfig', 'E126:myfig', 'E144:fig', 'E150:wfig', 'E215:minimizetable',
    'E261:mywrapfig', 'E271:gallery', 'E296:mywrapfigsimp', 'E341:ctab', 'E345:graphics',
    'E484:sfig', 'E485:sidewaystextbox*', 'E509:ctabular', 'E521:inlinetable',
    'E525:mfig', 'E527:myfigure', 'E539:sidewaystextbox', 'E599:marginfigure',
    'E601:maxwidth', 'E631:tablefigure', 'E655:writefigure', 'E691:deluxetable*',
    'E720:graphicbytext', 'E766:picturebox', 'E795:splitdeluxetable*', 'E798:tablehere',
  ];
  const auditKeys = CUSTOM_ENVIRONMENT_AUDIT.map(entry => entry.id + ':' + entry.name);
  assert.equal(new Set(auditKeys).size, auditKeys.length, 'audit entries are unique');
  for (const key of expected) assert.ok(auditKeys.includes(key), 'audit registers ' + key);
  for (const entry of CUSTOM_ENVIRONMENT_AUDIT) {
    assert.equal(CUSTOM_ENVIRONMENT_BY_NAME.get(entry.name), entry, entry.name);
    assert.ok(['structured', 'opaque', 'raw'].includes(entry.outcome), entry.name);
    assert.ok(entry.ownerFile && entry.needle, entry.name);
  }
});

test('clp3 efig/nfig/wfig/mfig are owner definitions and stay complete Raw', {skip}, () => {
  const definitions = packageDefinitions('clp_boxes_theorems', CLP3);
  assert.equal(definitions.definitions.get('efig').origin, 'clp_boxes_theorems.sty');
  for (const name of ['efig', 'nfig', 'wfig', 'mfig']) {
    const outcome = customEnvironmentOutcome(name, definitions);
    assert.equal(outcome.outcome, 'raw', name);
    assert.equal(outcome.owner.origin, 'clp_boxes_theorems.sty', name);
    const source = String.raw`\begin{${name}}
% comment survives
\begin{minipage}{0.8\textwidth}中文 English \label{fig:${name}}\end{minipage}
\end{${name}}`;
    raw(name, source, definitions);
  }
});

test('clp1 sfig is a boxed-theorem generator with the shared fig counter', {skip}, () => {
  const definitions = packageDefinitions('clp_boxes_theorems', CLP1);
  const outcome = customEnvironmentOutcome('sfig', definitions);
  assert.equal(outcome.outcome, 'raw');
  assert.equal(outcome.owner.origin, 'clp_boxes_theorems.sty');
  assert.equal(outcome.owner.definition.kind, 'boxedtheorem');
  assert.equal(outcome.owner.definition.shared, 'fig');
  raw('sfig', String.raw`\begin{sfig}[Short]
% keep
Boxed figure content \label{fig:sfig}
\end{sfig}`, definitions);
});

test('diffyqs figure wrappers need the tcolorbox and wrapfigure chains', {skip}, () => {
  const definitions = packageDefinitions('diffyqssetup', DIFFYQS);
  for (const name of ['myfig', 'mywrapfig', 'mywrapfigsimp']) {
    const outcome = customEnvironmentOutcome(name, definitions);
    assert.equal(outcome.outcome, 'raw', name);
    assert.equal(outcome.owner.origin, 'diffyqssetup.sty', name);
  }
  raw('myfig', String.raw`\begin{myfig}
% keep
\includegraphics{a.png}\caption{My 中文 English}\label{fig:my}
\end{myfig}`, definitions);
  raw('mywrapfig', String.raw`\begin{mywrapfig}[3]{0.4\textwidth}
\includegraphics{a.png}\caption{Wrap 中文 English}\label{fig:wrap}
\end{mywrapfig}`, definitions);
  raw('mywrapfigsimp', String.raw`\begin{mywrapfigsimp}[3]{0.4\textwidth}{100%}
\includegraphics{a.png}
\end{mywrapfigsimp}`, definitions);
});

test('E798 tablehere keeps the declared H/lof metadata and round-trips', {skip}, () => {
  const definitions = classDefinitions('computing', COMPUTING);
  const outcome = customEnvironmentOutcome('tablehere', definitions);
  assert.equal(outcome.outcome, 'structured');
  assert.equal(outcome.owner.origin, 'computing.cls');

  const source = String.raw`\begin{tablehere}
% keep this comment
\centering
\begin{tabular}{l}
A \\
\end{tabular}
\caption{Caption 中文 English}\label{tab:here}
\end{tablehere}`;
  const node = importNode(source, definitions);
  assert.equal(node.type, 'table');
  assert.equal(node.attrs.floatType, 'tablehere');
  assert.equal(node.attrs.floatEnvironment, 'tablehere');
  assert.equal(node.attrs.counter, 'tablehere');
  assert.equal(node.attrs.listExtension, 'lof');
  assert.equal(node.attrs.defaultPlacement, 'H');
  assert.equal(node.attrs.fixed, true);
  assert.equal(node.attrs.deferred, false);
  assert.equal(node.attrs.placement, null);
  assert.equal(node.attrs.caption, 'Caption 中文 English');
  assert.equal(node.attrs.label, 'tab:here');
  assert.equal(serialize(node), source);
  assert.equal(serialize(node).includes('[H]'), false, 'an omitted H is never injected');

  const doc = documentModel(
    '\\documentclass{article}\n\\usepackage{float}\n\\newfloat{tablehere}{H}{lof}\n', [node]);
  assert.deepEqual(documentNumbers(doc).labels.map(label => [label.key, label.number]),
    [['tab:here', '1']]);
  assert.deepEqual(buildLofModel(doc).entries.map(entry => entry.text), ['Caption 中文 English']);
});

test('computing tablefigure/fig and contentmacros minimizetable remain Raw', {skip}, () => {
  const computing = classDefinitions('computing', COMPUTING);
  for (const name of ['tablefigure', 'fig']) {
    const outcome = customEnvironmentOutcome(name, computing);
    assert.equal(outcome.outcome, 'raw', name);
    assert.equal(outcome.owner.origin, 'computing.cls', name);
  }
  raw('tablefigure', String.raw`\begin{tablefigure}{Caption}
% keep
\begin{tabular}{l}A\\
\end{tabular}
\end{tablefigure}`, computing);
  raw('fig', String.raw`\begin{fig}[fig:x]{Caption 中文}
\includegraphics{a.png}
\end{fig}`, computing);

  const definitions = packageDefinitions('contentmacros', CONTENTMACROS);
  const outcome = customEnvironmentOutcome('minimizetable', definitions);
  assert.equal(outcome.outcome, 'raw');
  assert.equal(outcome.owner.origin, 'contentmacros.sty');
  raw('minimizetable', String.raw`\begin{minimizetable}{3}
% keep
A & B & C \\
\end{minimizetable}`, definitions);
});

test('gallery, graphics, ctab, ctabular and inlinetable stay Raw', {skip}, () => {
  const gallerySource = read(GALLERY);
  const galleryPreamble = gallerySource.slice(0, gallerySource.indexOf('\\begin{document}'));
  const gallery = parseEnvironmentDefinitions(galleryPreamble);
  const galleryOutcome = customEnvironmentOutcome('gallery', {definitions: gallery.definitions,
    theorems: gallery.theorems, floats: gallery.floats, packages: gallery.packages});
  assert.equal(galleryOutcome.outcome, 'raw');
  assert.equal(galleryOutcome.owner.origin, 'document');
  raw('gallery', String.raw`\begin{gallery}
    \galleryimage{dot-product-1}
    \galleryimage{dot-product-2}
\end{gallery}`, {definitions: gallery.definitions, theorems: gallery.theorems,
    floats: gallery.floats, packages: gallery.packages});

  const plain = parseEnvironmentDefinitions('\\documentclass{article}\n');
  assert.equal(customEnvironmentOutcome('graphics', plain).outcome, 'raw');
  raw('graphics', String.raw`\begin{graphics}{DTSLS}{Decision Tree}
% keep
\begin{tikzpicture}\node {中文 English};\end{tikzpicture}
\end{graphics}`, plain);

  const ctab = sourceDefinitions(read(AMS), '\\newenvironment{ctab}');
  const ctabOutcome = customEnvironmentOutcome('ctab', ctab);
  assert.equal(ctabOutcome.outcome, 'raw');
  assert.equal(ctabOutcome.owner.definition.kind, 'environment');
  raw('ctab', String.raw`\begin{ctab}{lll}
\pkg{amsbsy}& \pkg{amsopn}& \pkg{amsxtra}\\
\end{ctab}`, ctab);

  assert.equal(customEnvironmentOutcome('ctabular', plain).outcome, 'raw');
  raw('ctabular', String.raw`\begin{ctabular}[c]{lcr}  \toprule
LEFT & CENTER & RIGHT \\  \midrule
l & c & r \\  \bottomrule
\end{ctabular}`, plain);

  const inlineText = read(INLINE);
  assert.match(inlineText, /\\newenvironment\*\{inlinetable\}/);
  assert.equal(customEnvironmentOutcome('inlinetable', plain).outcome, 'raw');
  raw('inlinetable', String.raw`\begin{inlinetable}
% list spacing and inner tabularx stay untouched
\begin{tabularx}{\linewidth}{@{}CX@{}}
a1 & Author A \\
\end{tabularx}
\end{inlinetable}`, plain);
});

test('E601 maxwidth is a recognizable center/adjustbox outer with an opaque body', {skip}, () => {
  const definitions = packageDefinitions('open-logic', OPENLOGIC);
  const outcome = customEnvironmentOutcome('maxwidth', definitions);
  assert.equal(outcome.outcome, 'opaque');
  assert.equal(outcome.owner.origin, 'open-logic.sty');

  const source = String.raw`\begin{maxwidth}
\begin{tableau}{}
[\sFmla{\True}{\formula{A}}]
\end{tableau}
\end{maxwidth}`;
  const node = importNode(source, definitions);
  assert.equal(node.type, 'blockquote');
  assert.equal(node.attrs.latexEnvironment, 'maxwidth');
  assert.equal(node.attrs.environmentSource.name, 'maxwidth');
  assert.equal(node.attrs.environmentSource.source, source);
  assert.equal(node.content.length, 1);
  assert.equal(node.content[0].type, 'raw');
  assert.equal(serialize(node), source);
});

test('tcolorbox myfigure and picturebox are Raw until the full skin/blend chain exists', {skip}, () => {
  const myfigure = sourceDefinitions(read(TCOLOR_INIT), '\\newtcolorbox[blend into=figures]{myfigure}');
  assert.equal(customEnvironmentOutcome('myfigure', myfigure).outcome, 'raw');
  assert.equal(customEnvironmentOutcome('myfigure', myfigure).owner.definition.kind, 'tcolorbox');
  raw('myfigure', String.raw`\begin{myfigure}{A title}
% keep
\includegraphics{lichtspiel.jpg}
\end{myfigure}`, myfigure);

  const picturebox = sourceDefinitions(read(TCOLOR_SKIN), '\\newtcolorbox{picturebox}[2][]');
  assert.equal(customEnvironmentOutcome('picturebox', picturebox).outcome, 'raw');
  raw('picturebox', String.raw`\begin{picturebox}[title=My Picture Box]{lichtspiel.jpg}
Body 中文 English
\end{picturebox}`, picturebox);
});

test('writefigure, marginfigure, AASTeX, beamer and floatrow composites stay Raw', {skip}, () => {
  const writefigure = sourceDefinitions(read(MEMMAN), '\\newenvironment{writefigure}');
  assert.equal(customEnvironmentOutcome('writefigure', writefigure).outcome, 'raw');
  raw('writefigure', String.raw`\begin{writefigure}
% external stream body
图 English
\end{writefigure}`, writefigure);

  const tufte = parseEnvironmentDefinitions(read(TUFTE));
  assert.ok(tufte.definitions.has('marginfigure'));
  assert.equal(customEnvironmentOutcome('marginfigure', tufte).outcome, 'raw');
  raw('marginfigure', String.raw`\begin{marginfigure}[1ex]
\includegraphics{helix}
\caption{Margin 中文}\label{fig:margin}
\end{marginfigure}`, tufte);

  const aastex = read(AASTEX);
  assert.match(aastex, /\\begin\{deluxetable\*\}/);
  assert.match(aastex, /\\begin\{splitdeluxetable\*\}/);
  const plain = parseEnvironmentDefinitions('\\documentclass{article}\n');
  raw('deluxetable*', String.raw`\begin{deluxetable*}{rlll}
\digitalasset
\tablewidth{0pt}
\tablecaption{Descriptive \label{tab:deluxe}}
\tablehead{\colhead{Number} & \colhead{Units}}
\startdata
1 & --- \\
\enddata
\end{deluxetable*}`, plain);
  raw('splitdeluxetable*', String.raw`\begin{splitdeluxetable*}{lccccBcccccBcccc}
\tablecaption{Split \label{tab:split}}
\startdata
A & B & C & D & E & F & G & H & I & J & K & L & M & N \\
\enddata
\end{splitdeluxetable*}`, plain);

  const present = packageDefinitions('present', PRESENT);
  assert.equal(customEnvironmentOutcome('graphicbytext', present).outcome, 'raw');
  raw('graphicbytext', String.raw`\begin{graphicbytext}[0ex]{0.4}{a.png}
Body 中文 English
\end{graphicbytext}`, present);

  const floatrow = read(FLOATROW);
  assert.match(floatrow, /\\begin\{sidewaystextbox\}/);
  assert.match(floatrow, /\\begin\{sidewaystextbox\*\}/);
  raw('sidewaystextbox', String.raw`\begin{sidewaystextbox}
\emptyfloatpage
{\parbox{3cm}{中文 English}}
{\caption{Beside caption}\label{rot:side}}
\end{sidewaystextbox}`, plain);
  raw('sidewaystextbox*', String.raw`\begin{sidewaystextbox*}
\wideemptyfloatpage
{\parbox{3cm}{中文 English}}
{\caption{Wide beside caption}\label{rot:side:wide}}
\end{sidewaystextbox*}`, plain);
});

test('a name alone never grants structure or an alias', {skip}, () => {
  const plain = parseEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{graphicx}\n');
  for (const name of ['efig', 'nfig', 'wfig', 'mfig', 'sfig', 'myfig', 'mywrapfig',
    'mywrapfigsimp', 'tablehere', 'tablefigure', 'fig', 'minimizetable', 'gallery',
    'graphics', 'ctab', 'ctabular', 'inlinetable', 'maxwidth', 'myfigure', 'picturebox',
    'writefigure', 'marginfigure', 'deluxetable*', 'splitdeluxetable*', 'graphicbytext',
    'sidewaystextbox', 'sidewaystextbox*']) {
    const outcome = customEnvironmentOutcome(name, plain);
    assert.equal(outcome.outcome, 'raw', name);
    assert.notEqual(outcome.owner.owner, 'document', name);
  }

  const redefined = parseEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{float}\n\\newenvironment{tablehere}{}{}\n');
  assert.equal(customEnvironmentOutcome('tablehere', redefined).outcome, 'raw');
  raw('redefined tablehere', String.raw`\begin{tablehere}
\begin{tabular}{l}A\\
\end{tabular}
\end{tablehere}`, redefined);

  assert.equal(importNode(String.raw`\begin{maxwidth}中文 English\end{maxwidth}`,
    plain).type, 'raw');
  assert.equal(importNode(String.raw`\begin{gallery}\galleryimage{a}\end{gallery}`,
    plain).type, 'raw');
});

test('the audit owner files really contain the cited definitions', {skip}, () => {
  for (const entry of CUSTOM_ENVIRONMENT_AUDIT) {
    const file = path(entry.ownerFile);
    if (!have(file)) continue;
    const text = read(file);
    assert.ok(text.includes(entry.needle),
      `${entry.id} ${entry.name}: ${entry.needle} in ${entry.ownerFile}`);
  }
});
