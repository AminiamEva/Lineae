// Step 14: the fourteen custom environments keep the real definition's
// semantics. Paragraphs/lists/theorems/boxes stay editable only where the
// provider and argument boundaries are proven; everything else stays Raw with
// a diagnostic. No environment name is turned into a section by spelling.
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks} from '../apps/web/latex/blocks.mjs';
import {loadEnvironmentDefinitions} from '../apps/web/latex/environment-definitions.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';
import {buildTocModel} from '../apps/web/latex/toc-model.mjs';
import {headingOutline} from '../apps/web/latex/heading-numbering.mjs';
import {sourceDiagnostics} from '../apps/web/src/editor/source-diagnostics.mjs';
import {typesetProfile} from '../apps/web/latex/typeset-layout.mjs';

const CORPUS = process.env.LINEAE_CORPUS || 'D:/jeffg/下载/lineae-corpus-535-20261119';
const fixture = name => readFileSync(new URL('./fixtures/' + name + '.tex', import.meta.url), 'utf8');

function classOf(source) {
  return (/\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/.exec(source)?.[1] ?? 'article').toLowerCase();
}

function imported(source, {readFile = null, documentClass = classOf(source), definitions = null} = {}) {
  const parsed = parseDocument(source);
  assert.ok(parsed, 'fixture parses');
  const environmentDefinitions = definitions ?? loadEnvironmentDefinitions(parsed.start, {readFile});
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine:'xelatex', environmentDefinitions, documentClass}));
  return {parsed, environmentDefinitions, nodes};
}

function flatten(list, out = []) {
  for (const node of list ?? []) {
    out.push(node);
    if (node.content) flatten(node.content, out);
  }
  return out;
}

function fakeDoc(preamble, nodes) {
  return {
    attrs: {layoutPreamble: preamble},
    descendants(callback) {
      const walk = (list, parent) => {
        for (const node of list) {
          const fake = {type:{name:node.type}, attrs:node.attrs ?? {},
            textContent:node.text ?? '', nodeSize:1};
          callback(fake, 1, parent);
          if (node.content) walk(node.content, fake);
        }
      };
      walk(nodes, null);
    },
  };
}

function bodyBlock(source, name) {
  const start = source.indexOf('\\begin{' + name + '}');
  const end = source.indexOf('\\end{' + name + '}', start) + ('\\end{' + name + '}').length;
  return source.slice(start, end);
}

const FCLA_DEV = join(CORPUS,
  'data', 'books', 'github', 'beezer-fcla', 'latex', 'styles', 'fcla-developer.sty');
const MEMSTY = join(CORPUS,
  'data', 'paper', 'ctan', 'ctan-memoir', 'package', 'memoir', 'doc-src', 'memsty.sty');
const have = file => existsSync(file);

test('E015 para is Raw with an unresolved-provider diagnostic and never becomes a paragraph', () => {
  const source = fixture('custom-step14-para');
  const {nodes, environmentDefinitions} = imported(source);
  const raw = nodes.find(node => node.type === 'raw');
  assert.ok(raw);
  assert.equal(raw.attrs.source.trim(), bodyBlock(source, 'para').trim());
  const diagnostics = sourceDiagnostics(source, {environmentDefinitions});
  assert.ok(diagnostics.some(entry => entry.environment === 'para' &&
    entry.code === 'custom-environment-provider'));

  // A local definition still does not license guessing the container meaning.
  const defined = imported('\\documentclass{book}\n\\newenvironment{para}{}{}\n' +
    '\\begin{document}\n\\begin{para}x\\end{para}\n\\end{document}\n');
  assert.equal(defined.nodes[0].type, 'raw');
});

test('E103 subsect keeps its two real arguments, body, TOC entry and no zero-arg subsection', () => {
  const source = fixture('custom-step14-subsect');
  const {parsed, nodes} = imported(source);
  const container = nodes.find(node => node.attrs?.latexEnvironment === 'subsect');
  assert.ok(container, 'subsect container');
  assert.deepEqual(container.attrs.environmentParameters, ['EM', 'Elementary Matrices']);
  assert.deepEqual(container.attrs.environmentOutline,
    {command:'subsection', numbered:false, title:'EM Elementary Matrices', acronym:'EM'});
  const block = bodyBlock(source, 'subsect');
  assert.equal(serialize(container).trim(), block);
  assert.doesNotMatch(serialize(container), /\\subsection\*/);

  // Local body edit splices only the edited text; both arguments and the
  // environment close survive.
  container.content[0].content[0].text = 'Edited body with math ';
  const edited = serialize(container);
  assert.match(edited, /^\\begin\{subsect\}\{EM\}\{Elementary Matrices\}/);
  assert.match(edited, /Edited body with math \$A B = C\$\./);
  assert.match(edited.trim(), /\\end\{subsect\}$/);
  assert.match(edited, /A second paragraph\./);

  const toc = buildTocModel(fakeDoc(parsed.start, nodes));
  assert.ok(toc.entries.some(entry => entry.command === 'subsection' &&
    entry.tocText === 'EM Elementary Matrices' && entry.numbered === false));
  const outline = headingOutline(fakeDoc(parsed.start, nodes));
  assert.ok(outline.some(item => item.outlineEnvironment === 'subsect' && item.synthetic));
  assert.ok(outline.some(item => item.outlineEnvironment === 'subsect' && item.number === ''));

  // Without the real command the construct is Raw with a diagnostic.
  const noProvider = imported('\\documentclass{article}\n\\begin{document}\n' + block + '\n\\end{document}\n');
  assert.equal(noProvider.nodes[0].type, 'raw');
  assert.ok(sourceDiagnostics('\\documentclass{article}\n\\begin{document}\n' + block + '\n\\end{document}\n',
    {environmentDefinitions:noProvider.environmentDefinitions})
    .some(entry => entry.environment === 'subsect'));
});

test('E136 subsec is an equation-counter environment, not a subsection', () => {
  const source = fixture('custom-step14-subsec');
  const {nodes} = imported(source);
  const container = nodes.find(node => node.attrs?.latexEnvironment === 'subsec');
  assert.ok(container);
  assert.deepEqual(container.attrs.environmentParameters, ['A title']);
  assert.equal(serialize(container).trim(), bodyBlock(source, 'subsec'));
  assert.doesNotMatch(serialize(container), /\\subsection/);
  // The label stays inside the body and keeps its equation reference form.
  assert.match(serialize(container), /\\label\{eq:one\}/);
  container.content[0].content[0].text = 'Edited body with ';
  const edited = serialize(container);
  assert.match(edited, /Edited body with \$y = mx \+ b\$\./);
  assert.match(edited, /\\label\{eq:one\}/);
});

test('E142 parag is a shared-counter theorem with no generated heading or TOC entry', () => {
  const source = fixture('custom-step14-parag');
  const {parsed, nodes} = imported(source);
  const theorem = nodes.find(node => node.type === 'theoremBlock');
  assert.ok(theorem);
  assert.equal(theorem.attrs.kind, 'parag');
  assert.match(serialize(theorem), /^\\begin\{parag\}/);
  assert.match(serialize(theorem), /\\label\{intro1\}/);
  const toc = buildTocModel(fakeDoc(parsed.start, nodes));
  assert.equal(toc.entries.filter(entry => entry.command === 'parag').length, 0);
  const outline = headingOutline(fakeDoc(parsed.start, nodes));
  assert.equal(outline.filter(item => item.command === 'parag').length, 0);
  theorem.content[0].content.find(node => node.type === 'text').text = 'Edited theorem body.';
  assert.match(serialize(theorem), /Edited theorem body\./);

  const noProvider = imported('\\documentclass{article}\n\\begin{document}\n' +
    '\\begin{parag}x\\end{parag}\n\\end{document}\n');
  assert.equal(noProvider.nodes[0].type, 'raw');
});

test('E361/E483/E677 chapters, sections and subsections are nested lists only', () => {
  const source = fixture('custom-step14-outline');
  const {parsed, nodes} = imported(source);
  const chapters = nodes.find(node => node.attrs?.latexEnvironment === 'chapters');
  assert.ok(chapters);
  assert.equal(chapters.type, 'orderedList');
  const all = flatten(nodes).filter(node => node.type === 'orderedList');
  assert.deepEqual(all.map(node => node.attrs.latexEnvironment), ['chapters','sections','subsections','sections']);
  const block = bodyBlock(source, 'chapters');
  assert.equal(serialize(chapters).trim(), block.trim());
  const toc = buildTocModel(fakeDoc(parsed.start, nodes));
  assert.deepEqual(toc.entries, []);
  assert.deepEqual(headingOutline(fakeDoc(parsed.start, nodes)), []);
  chapters.content[0].content[0].content[0].text = 'Prologue edited';
  assert.match(serialize(chapters), /\\item Prologue edited\n/);
  assert.match(serialize(chapters), /\\begin\{sections\}/);
  assert.doesNotMatch(serialize(chapters), /\\chapter|\\section|\\subsection|\\addcontentsline/);
});

test('E408 showtitle keeps the memoir box and edits inner text without \\maketitle', () => {
  const source = fixture('custom-step14-showtitle');
  const {nodes} = imported(source, {documentClass:'memoir'});
  const container = flatten(nodes).find(node => node.attrs?.latexEnvironment === 'showtitle');
  assert.ok(container);
  const block = bodyBlock(source, 'showtitle');
  assert.equal(serialize(container).trim(), block);
  assert.doesNotMatch(serialize(container), /\\maketitle/);
  container.content[0].content[0].text = 'Edited showtitle line.';
  assert.match(serialize(container).trim(), /^\\begin\{showtitle\}/);
  assert.match(serialize(container).trim(), /\\end\{showtitle\}$/);

  if (have(MEMSTY)) {
    const memsty = readFileSync(MEMSTY, 'utf8');
    const real = imported('\\documentclass{memoir}\n\\usepackage{memsty}\n\\begin{document}\n' +
      block + '\n\\end{document}\n', {documentClass:'memoir',
      readFile:name => name === 'memsty.sty' ? memsty : null});
    assert.equal(real.nodes[0].attrs.latexEnvironment, 'showtitle');
  }
});

test('E543 textblock reuses step 11 parameters for the titlepage context', () => {
  const source = fixture('custom-step14-textblock');
  const {nodes} = imported(source);
  const block = nodes.find(node => node.attrs?.latexEnvironment === 'textblock');
  assert.ok(block);
  assert.deepEqual(block.attrs.environmentParameters, ['10', '0,0', '4,2.5', '']);
  assert.equal(serialize(block).trim(), bodyBlock(source, 'textblock'));
});

test('E722 heading is centered text, never a heading/TOC entry', () => {
  const source = fixture('custom-step14-heading');
  const {parsed, nodes} = imported(source);
  const container = nodes.find(node => node.attrs?.latexEnvironment === 'heading');
  assert.ok(container);
  assert.equal(serialize(container).trim(), bodyBlock(source, 'heading'));
  container.content[0].content[0].text = 'Edited heading marker';
  assert.match(serialize(container), /Edited heading marker/);
  const toc = buildTocModel(fakeDoc(parsed.start, nodes));
  assert.ok(!toc.entries.some(entry => entry.tocText.includes('HEADING MARKER')));
  const outline = headingOutline(fakeDoc(parsed.start, nodes));
  assert.ok(!outline.some(item => item.text.includes('HEADING MARKER')));

  const wrong = imported('\\documentclass{article}\n\\newenvironment{heading}{X}{Y}\n' +
    '\\begin{document}\n\\begin{heading}Text\\end{heading}\n\\end{document}\n');
  assert.equal(wrong.nodes[0].type, 'raw');
});

test('E727 KeepFromToc is a local list/TOC switch, not a heading scope', () => {
  const source = fixture('custom-step14-keepfromtoc');
  const {parsed, nodes} = imported(source, {documentClass:'memoir'});
  const container = nodes.find(node => node.attrs?.latexEnvironment === 'KeepFromToc');
  assert.ok(container);
  assert.equal(container.attrs.listTocSuppressor, true);
  assert.equal(serialize(container).trim(), bodyBlock(source, 'KeepFromToc'));
  const toc = buildTocModel(fakeDoc(parsed.start, nodes));
  assert.ok(!toc.entries.some(entry => /List of Figures/.test(entry.tocText)));

  // The control (no KeepFromToc) does add the list title in memoir.
  const control = source.replace(/\\begin\{KeepFromToc\}/,'').replace(/\\end\{KeepFromToc\}/,'');
  const controlImported = imported(control, {documentClass:'memoir'});
  const controlToc = buildTocModel(fakeDoc(controlImported.parsed.start, controlImported.nodes));
  assert.ok(controlToc.entries.some(entry => entry.tocText === 'List of Figures'));

  const outside = imported('\\documentclass{article}\n\\begin{document}\n' + bodyBlock(source, 'KeepFromToc') + '\n\\end{document}\n');
  assert.equal(outside.nodes[0].type, 'raw');
});

test('E751 mysection stays Raw with its \\section and misspelled \\end{multocols}', () => {
  const source = fixture('custom-step14-mysection');
  const {parsed, nodes} = imported(source, {documentClass:'memoir'});
  const raw = nodes.find(node => node.type === 'raw' &&
    /\\begin\{mysection\}/.test(node.attrs.source));
  assert.ok(raw);
  // The manual's example definition lives in the preamble and keeps the
  // misspelling; the body stays byte-exact and no heading node is generated.
  assert.match(source, /\\section\{#1\}/);
  assert.match(source, /\\end\{multocols\}/);
  assert.doesNotMatch(source, /\\end\{multicols\}/);
  assert.equal(serialize(raw).trim(), bodyBlock(source, 'mysection'));
  assert.ok(!flatten(nodes).some(node => node.type === 'heading'));
  const toc = buildTocModel(fakeDoc(parsed.start, nodes));
  assert.ok(!toc.entries.some(entry => /Columns/.test(entry.tocText)));
});

test('E761 overlay stays Raw as a seminar example and is not a textpos overlay', () => {
  const source = fixture('custom-step14-overlay');
  const {nodes} = imported(source);
  const raw = nodes.find(node => node.type === 'raw');
  assert.ok(raw);
  assert.match(raw.attrs.source, /\\begin\{overlay\}\{1\}/);
  assert.ok(!nodes.some(node => node.attrs?.latexEnvironment?.startsWith('textblock')));
});

test('E770 prepareformargin stays Raw and never changes global geometry', () => {
  const source = fixture('custom-step14-prepareformargin');
  const {parsed, environmentDefinitions, nodes} = imported(source);
  const raw = nodes.find(node => node.type === 'raw');
  assert.ok(raw);
  assert.match(raw.attrs.source, /\\begin\{prepareformargin\}/);
  const diagnostics = sourceDiagnostics(source, {environmentDefinitions});
  assert.ok(diagnostics.some(entry => entry.environment === 'prepareformargin'));
  const before = typesetProfile('\\documentclass{scrartcl}\n\\usepackage{typearea}\n');
  const after = typesetProfile(parsed.start);
  assert.equal(after.geometry?.paperWidth, before.geometry?.paperWidth);
  assert.equal(after.geometry?.textWidth, before.geometry?.textWidth);
});

test('all fourteen environments survive import -> export -> reimport', () => {
  const files = ['custom-step14-para','custom-step14-subsect','custom-step14-subsec',
    'custom-step14-parag','custom-step14-outline','custom-step14-showtitle',
    'custom-step14-textblock','custom-step14-heading','custom-step14-keepfromtoc',
    'custom-step14-mysection','custom-step14-overlay','custom-step14-prepareformargin'];
  for (const file of files) {
    const source = fixture(file);
    const documentClass = classOf(source);
    const first = imported(source, {documentClass});
    const exported = serialize({type:'doc',content:first.nodes});
    assert.ok(exported.trim().length > 0, file);
    const round = `${first.parsed.start}${exported}${first.parsed.end}`;
    const second = imported(round, {documentClass});
    assert.equal(serialize({type:'doc',content:second.nodes}), exported, file);
  }
});

test('the real corpus providers resolve the same environments', {skip:!have(FCLA_DEV)}, () => {
  const fcla = readFileSync(FCLA_DEV, 'utf8');
  const fclaDefs = loadEnvironmentDefinitions(
    '\\documentclass{book}\n\\usepackage{styles/fcla-developer}\n',
    {readFile:name => name === 'styles/fcla-developer.sty' ? fcla : null});
  assert.ok(fclaDefs.commands.has('subsect'));
  assert.deepEqual(fclaDefs.commands.get('subsect').arity, ['2']);
  const subsectSource = '\\documentclass{book}\n\\begin{document}\n' +
    '\\begin{subsect}{EM}{Elementary Matrices}\nText.\n\\end{subsect}\n\\end{document}\n';
  const subsectParsed = parseDocument(subsectSource);
  const subsectNodes = subsectParsed.blocks.flatMap(block =>
    importBlocks(block,{engine:'xelatex',environmentDefinitions:fclaDefs,documentClass:'book'}));
  assert.equal(subsectNodes[0].attrs.latexEnvironment,'subsect');
  assert.deepEqual(subsectNodes[0].attrs.environmentParameters,['EM','Elementary Matrices']);

  const outlineFile = join(CORPUS, 'data', 'books', 'gitlab', 'hefferon-toc', 'src', 'outline.tex');
  if (have(outlineFile)) {
    const outline = readFileSync(outlineFile, 'utf8');
    const outlineParsed = parseDocument(outline);
    const outlineDefs = loadEnvironmentDefinitions(outlineParsed.start);
    const start = outline.indexOf('\\begin{chapters}');
    const end = outline.indexOf('\\end{chapters}', start) + '\\end{chapters}'.length;
    const block = outline.slice(start, end);
    const outlineNodes = importBlocks(block,{engine:'xelatex',environmentDefinitions:outlineDefs,documentClass:'article'});
    assert.equal(outlineNodes[0].type,'orderedList');
    assert.equal(outlineNodes[0].attrs.latexEnvironment,'chapters');
    assert.equal(serialize(outlineNodes[0]).trim(), block.trim());
  }

  const paragFile = join(CORPUS, 'data', 'paper', 'arxiv', 'arxiv-2611.20395', 'source',
    'Indexed_local_Cartier_transform_modulo_p_n.tex');
  if (have(paragFile)) {
    const paragSource = readFileSync(paragFile, 'utf8');
    const paragDefs = loadEnvironmentDefinitions(parseDocument(paragSource).start);
    assert.ok(paragDefs.theorems.has('parag'));
    assert.equal(paragDefs.theorems.get('parag').shared, 'subsubsection');
  }

  const subsecFile = join(CORPUS, 'data', 'paper', 'arxiv', 'arxiv-2611.24675', 'source', 'DualGTSums.tex');
  if (have(subsecFile)) {
    const subsecSource = readFileSync(subsecFile, 'utf8');
    const subsecDefs = loadEnvironmentDefinitions(parseDocument(subsecSource).start);
    assert.ok(subsecDefs.definitions.has('subsec'));
  }

  if (have(MEMSTY)) {
    const memsty = readFileSync(MEMSTY, 'utf8');
    const showDefs = loadEnvironmentDefinitions(
      '\\documentclass{memoir}\n\\usepackage{memsty}\n',
      {readFile:name => name === 'memsty.sty' ? memsty : null});
    const showSource = '\\documentclass{memoir}\n\\usepackage{memsty}\n\\begin{document}\n' +
      '\\begin{showtitle}\nTitle.\n\\end{showtitle}\n\\end{document}\n';
    const showParsed = parseDocument(showSource);
    const showNodes = showParsed.blocks.flatMap(block =>
      importBlocks(block,{engine:'xelatex',environmentDefinitions:showDefs,documentClass:'memoir'}));
    assert.equal(showNodes[0].attrs.latexEnvironment,'showtitle');
  }
});
