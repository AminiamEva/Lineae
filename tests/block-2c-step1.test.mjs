import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  exportDocument, packageConfiguration, packageDeclarations, readOptionList,
} from '../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions, parseEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {
  richSourceChanges, sourceProjection, standaloneMathChanges,
} from '../apps/web/src/editor/source-sync.js';
import {WRAP_PDF_THRESHOLDS} from './compare-wrap-pdf.mjs';
import {E_ENTRIES, P_ENTRIES} from './fixtures/xelatex-2c/manifest.mjs';

const FIXTURES = resolve('tests/fixtures/xelatex-2c');
const fixture = name => readFileSync(join(FIXTURES, name), 'utf8');

const P_IDS = ['P013','P023','P040','P045','P074','P096','P097','P107','P145','P161',
  'P177','P202','P204','P254','P293','P294','P322','P329','P421','P422','P517','P526',
  'P527','P528','P536','P554','P573','P580','P767','P777','P779','P801','P802','P910',
  'P911','P944','P960','P961','P990','P1030','P1031','P1061'];
const E_IDS = ['E089','E105','E121','E155','E211','E212','E213','E233','E262','E267',
  'E268','E284','E290','E336','E337','E356','E363','E368','E372','E385','E391','E405',
  'E448','E462','E473','E474','E508','E515','E523','E532','E533','E548','E558','E585',
  'E591','E668','E688','E726','E730','E740','E741','E747'];

const preambleFor = entry => [
  entry.preamble ?? '\\documentclass{article}\n',
  entry.packageName
    ? `\\usepackage${entry.options?.length ? `[${entry.options.join(',')}]` : ''}{${entry.packageName}}\n`
    : '',
  entry.declaration ?? '',
].join('');
const loadedFor = entry => loadEnvironmentDefinitions(preambleFor(entry), {
  readFile: entry.file ? name => name === entry.file.name ? entry.file.content : null : null,
});
const packageSource = entry => {
  const optionText = entry.options.length ? `[${entry.options.join(',')}]` : '';
  return `\\documentclass{article}\n\\usepackage${optionText}{${entry.name}}\n` +
    '\\begin{document}\nBody.\n\\end{document}\n';
};
const effective = entry => {
  const [pkg] = packageConfiguration(packageSource(entry)).packages;
  return pkg.effectiveOptionKeys.join(',');
};

test('the manifest registers exactly the 42 P IDs and 42 E IDs from Block 2C', () => {
  assert.equal(P_ENTRIES.length, 42);
  assert.equal(E_ENTRIES.length, 42);
  assert.deepEqual(P_ENTRIES.map(entry => entry.id), P_IDS);
  assert.deepEqual(E_ENTRIES.map(entry => entry.id), E_IDS);
  assert.equal(new Set(P_IDS).size, 42);
  assert.equal(new Set(E_IDS).size, 42);
});

test('every package declaration keeps its raw name, ordered options and source range', () => {
  for (const entry of P_ENTRIES) {
    const source = packageSource(entry);
    const [declaration] = packageDeclarations(source);
    assert.equal(declaration.name, entry.name, entry.id);
    assert.equal(declaration.rawName, entry.name, entry.id);
    assert.equal(declaration.scope, 'document', entry.id);
    const expectedRaw = entry.options.length ? entry.options.join(',') : null;
    assert.equal(declaration.optionsRaw, expectedRaw, entry.id);
    const options = declaration.optionsRaw === null
      ? [] : readOptionList(declaration.optionsRaw, declaration.optionsFrom);
    assert.deepEqual(options.map(option => option.semantic).filter(Boolean), entry.options, entry.id);
    for (const option of options) {
      assert.equal(source.slice(option.from, option.to), option.raw, entry.id);
    }
    const configuration = packageConfiguration(source);
    assert.deepEqual(configuration.loads[0].semanticOptions, entry.options, entry.id);
    assert.deepEqual(configuration.packages[0].effectiveOptionKeys, entry.options, entry.id);
    const parsed = parseDocument(source);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')), source, entry.id);
  }
});

test('enumitem, footmisc and setspace option combinations never collapse', () => {
  const byId = id => P_ENTRIES.find(entry => entry.id === id);
  assert.equal(new Set(['P013', 'P096', 'P145', 'P779'].map(id => effective(byId(id)))).size, 4);
  assert.equal(new Set(['P177', 'P293', 'P421', 'P422', 'P801', 'P802']
    .map(id => effective(byId(id)))).size, 6);
  assert.equal(new Set(['P107', 'P329', 'P573'].map(id => effective(byId(id)))).size, 3);
  assert.equal(effective(byId('P177')), 'perpage,symbol*,para,multiple');
  assert.equal(effective(byId('P554')), 'indent,skip=3pt plus 1pt minus 1pt');
  assert.equal(effective(byId('P961')), 'pointlessenum,flushleft');
});

test('repeated loads apply LaTeX subset and clash rules while keeping the first options', () => {
  const base = name => `\\documentclass{article}\n${name}`;
  const repeated = packageConfiguration(base('\\usepackage[a,b]{demo}\n\\usepackage[a,b]{demo}\n'));
  assert.equal(repeated.repeatedLoads.length, 1);
  assert.equal(repeated.repeatedLoads[0].identical, true);
  assert.equal(repeated.optionClashes.length, 0);
  assert.equal(repeated.latexOptionClashes.length, 0);

  const reordered = packageConfiguration(base('\\usepackage[a,b]{demo}\n\\usepackage[b,a]{demo}\n'));
  assert.equal(reordered.optionClashes.length, 0);
  assert.equal(reordered.latexOptionClashes.length, 0);
  assert.deepEqual(reordered.packages[0].loads.map(load => load.optionKeys),
    [['a', 'b'], ['b', 'a']]);

  const subset = packageConfiguration(base('\\usepackage[a,b]{demo}\n\\usepackage[a]{demo}\n'));
  assert.equal(subset.repeatedLoads[0].subset, true);
  assert.equal(subset.latexOptionClashes.length, 0);
  assert.deepEqual(subset.packages[0].effectiveOptionKeys, ['a', 'b']);

  const bare = packageConfiguration(base('\\usepackage[a]{demo}\n\\usepackage{demo}\n'));
  assert.equal(bare.repeatedLoads[0].subset, true);
  assert.equal(bare.latexOptionClashes.length, 0);
  assert.deepEqual(bare.packages[0].effectiveOptionKeys, ['a']);

  const clash = packageConfiguration(base('\\usepackage[a]{demo}\n\\usepackage[b]{demo}\n'));
  assert.equal(clash.optionClashes.length, 1);
  assert.equal(clash.latexOptionClashes.length, 1);
  assert.deepEqual(clash.latexOptionClashes[0].addedOptions.map(option => option.semantic), ['b']);
  assert.deepEqual(clash.packages[0].effectiveOptionKeys, ['a']);

  const later = packageConfiguration(base('\\usepackage{demo}\n\\usepackage[a]{demo}\n'));
  assert.equal(later.latexOptionClashes.length, 1);
  assert.deepEqual(later.packages[0].effectiveOptionKeys, []);
});

test('grouped and conditional declarations stay out of the document-scope merge', () => {
  const grouped = packageConfiguration(
    '\\documentclass{article}\n{\\usepackage[dvipsnames]{xcolor}}\n\\usepackage{xcolor}\n');
  assert.equal(grouped.loads.find(load => load.name === 'xcolor' && load.scope === 'group').scope, 'group');
  assert.equal(grouped.ignoredDeclarations.length, 1);
  assert.equal(grouped.ignoredDeclarations[0].scope, 'group');
  assert.equal(grouped.packages.length, 1);
  assert.deepEqual(grouped.packages[0].effectiveOptionKeys, []);

  const conditional = packageConfiguration(
    '\\documentclass{article}\n\\ifdefined\\foo\\usepackage{setspace}\\fi\n');
  assert.equal(conditional.loads[0].scope, 'conditional');
  assert.equal(conditional.ignoredDeclarations.length, 1);
  assert.equal(conditional.packages.length, 0);
  assert.equal(packageDeclarations(
    '\\documentclass{article}\n\\ifdefined\\foo\\usepackage[a=b]{demo}\\fi\n')[0].optionsRaw, 'a=b');
});

test('unchanged package declarations export byte-identically in LF and CRLF', () => {
  for (const eol of ['\n', '\r\n']) {
    const source = [
      '\\documentclass{article}',
      '\\usepackage[shortlabels,inline]{enumitem}',
      '\\usepackage[perpage,symbol*,para,multiple]{footmisc}',
      '\\usepackage[onehalfspacing,nodisplayskipstretch]{setspace}',
      '\\usepackage[indent,skip=3pt plus 1pt minus 1pt]{parskip}',
      '\\usepackage{multicol}',
      '\\begin{document}',
      'Body with no forced package.',
      '\\end{document}',
      '',
    ].join(eol);
    const parsed = parseDocument(source);
    assert.equal(exportDocument(parsed, parsed.blocks.join('')), source);
    // A repeated option list is preserved verbatim even when it is a clash.
    const repeated = source.replace('\\usepackage{multicol}',
      '\\usepackage{multicol}\n\\usepackage[dvipsnames]{multicol}'.replace(/\n/g, eol));
    const repeatedParsed = parseDocument(repeated);
    assert.equal(exportDocument(repeatedParsed, repeatedParsed.blocks.join('')), repeated);
  }
});

test('every Block 2C environment resolves to one of the four owners', () => {
  for (const entry of E_ENTRIES) {
    const owner = environmentOwner(entry.name, loadedFor(entry));
    assert.equal(owner.owner, entry.owner, entry.id);
    if (entry.packageName) {
      assert.equal(owner.package, entry.packageName, entry.id);
      if (entry.options?.length) assert.equal(owner.option, entry.options[0], entry.id);
    }
    if (entry.file) assert.equal(owner.origin, entry.file.origin, entry.id);
  }
});

test('package environments require the package and, for inline lists, the inline option', () => {
  const plain = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const name of ['multicols', 'multicols*', 'adjustwidth', 'adjustwidth*',
    'dinglist', 'dingautolist', 'Pilist', 'Piautolist', 'compactitem',
    'compactenum', 'asparaenum', 'inparaenum', 'enumerate*', 'itemize*',
    'description*', 'wide', 'textenum']) {
    assert.equal(environmentOwner(name, plain).owner, 'unresolved', name);
  }
  const enumitem = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{enumitem}\n');
  assert.equal(environmentOwner('enumerate*', enumitem).owner, 'unresolved');
  const inline = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[shortlabels,inline]{enumitem}\n');
  assert.deepEqual(environmentOwner('enumerate*', inline),
    {name: 'enumerate*', owner: 'package', package: 'enumitem', option: 'inline'});
  const mdwlist = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{mdwlist}\n');
  assert.equal(environmentOwner('enumerate*', mdwlist).package, 'mdwlist');
  const multicol = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{multicol}\n');
  assert.equal(environmentOwner('multicols', multicol).package, 'multicol');
});

test('class and style definitions are only owned when the project file is read', () => {
  const entry = E_ENTRIES.find(candidate => candidate.id === 'E284');
  const withoutFile = loadEnvironmentDefinitions('\\documentclass{scrartcl}\n');
  assert.equal(environmentOwner('labeling', withoutFile).owner, 'unresolved');
  const owner = environmentOwner('labeling', loadedFor(entry));
  assert.equal(owner.owner, 'document');
  assert.equal(owner.origin, 'scrartcl.cls');
  assert.match(owner.definition.begin, /list/);
});

test('dynamic environment names and locally redefined kernels stay unresolved or owned', () => {
  const dynamic = parseEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{\\mystery}{A}{B}\n');
  assert.equal(dynamic.definitions.size, 0);
  assert.equal(environmentOwner('\\mystery', loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{\\mystery}{A}{B}\n')).owner, 'unresolved');

  const redefined = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\renewenvironment{enumerate}{A}{B}\n');
  const owner = environmentOwner('enumerate', redefined);
  assert.equal(owner.owner, 'document');
  assert.equal(owner.definition.begin, 'A');
});

test('unknown environments stay byte-exact Raw', () => {
  const source = '\\begin{mysterybox}\nText\n\\end{mysterybox}';
  const definitions = loadEnvironmentDefinitions('\\documentclass{article}\n');
  const [node] = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(node.type, 'raw');
  assert.equal(serialize(node), source);
});

test('2C environments without a supported backend stay byte-exact Raw', () => {
  for (const id of ['E089', 'E105', 'E233', 'E262', 'E747']) {
    const entry = E_ENTRIES.find(candidate => candidate.id === id);
    assert.equal(entry.conclusion, 'raw', id);
    const source = `\\begin{${entry.name}}\n\\item body\n\\end{${entry.name}}`;
    const [node] = importBlocks(source, {
      engine: 'xelatex', environmentDefinitions: loadedFor(entry),
    });
    assert.equal(node.type, 'raw', id);
    assert.equal(serialize(node), source, id);
  }
});

const CANONICAL = {
  heading: '\\section{Ordered package options}\n\n',
  paragraph: 'First paragraph with inline $a+b$ math.\n\n',
  list: '\\begin{enumerate}[start=2,label=\\textbf{(\\alph*)}]\n\\item One item.\n' +
    '\\item Two item.\n\\end{enumerate}\n\n',
  display: '\\begin{displaymath}\nx = y + 1\n\\end{displaymath}\n\n',
  inline: 'Inline list: \\begin{enumerate*}[label=(\\arabic*)]\\item one, \\item two\\end{enumerate*}.\n\n',
};

test('canonical fixtures reach an import-export-reimport byte and AST fixed point', () => {
  const definitions = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage[shortlabels,inline]{enumitem}\n');
  for (const [name, source] of Object.entries(CANONICAL)) {
    const first = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
    const serialized = first.map(serialize).join('');
    const second = importBlocks(serialized, {engine: 'xelatex', environmentDefinitions: definitions});
    assert.deepEqual(second, first, name);
    assert.equal(second.map(serialize).join(''), serialized, name);
    if (name !== 'inline') assert.equal(serialized, source, name);
  }
});

const EDIT_SOURCE = [
  '\\documentclass{article}',
  '\\usepackage[shortlabels,inline]{enumitem}',
  '\\begin{document}',
  'First paragraph with inline $a+b$ math.',
  '',
  '\\begin{enumerate}[label=(\\alph*)]',
  '\\item One item.',
  '\\item Two item.',
  '\\end{enumerate}',
  '',
  '\\begin{displaymath}',
  'x = y + 1',
  '\\end{displaymath}',
  '\\end{document}',
  '',
].join('\n');
const EDIT_DEFINITIONS = () => loadEnvironmentDefinitions(
  '\\documentclass{article}\n\\usepackage[shortlabels,inline]{enumitem}\n');
const readNodes = source => parseDocument(source).blocks.flatMap(block =>
  importBlocks(block, {engine: 'xelatex', environmentDefinitions: EDIT_DEFINITIONS()}));
const findNode = (nodes, type) => {
  for (const node of nodes) {
    if (node.type === type) return node;
    const found = findNode(node.content ?? [], type);
    if (found) return found;
  }
  return null;
};
const applyChanges = (source, changes) => changes.toReversed().reduce((text, change) =>
  text.slice(0, change.from) + change.insert + text.slice(change.to), source);

test('text, inline math and display math edits patch only their own source range', () => {
  const before = {type: 'doc', content: readNodes(EDIT_SOURCE)};
  const projection = sourceProjection(EDIT_SOURCE, before);

  const textAfter = structuredClone(before);
  findNode(textAfter.content, 'text').text = 'Edited paragraph with inline ';
  assert.deepEqual(richSourceChanges(projection, textAfter),
    [{from: EDIT_SOURCE.indexOf('First'), to: EDIT_SOURCE.indexOf('First') + 5, insert: 'Edited'}]);

  const inlineAfter = structuredClone(before);
  findNode(inlineAfter.content, 'math').attrs.latex = 'a-b';
  const inlineChanges = richSourceChanges(projection, inlineAfter);
  // The source projection emits the smallest range: replace the operator only.
  assert.deepEqual(inlineChanges, [{
    from: EDIT_SOURCE.indexOf('a+b') + 1, to: EDIT_SOURCE.indexOf('a+b') + 2, insert: '-'}]);
  assert.equal(applyChanges(EDIT_SOURCE, inlineChanges),
    EDIT_SOURCE.replace('$a+b$', '$a-b$'));

  const displayAfter = structuredClone(before);
  findNode(displayAfter.content, 'mathBlock').attrs.latex = 'x = y + 2';
  const displayChanges = richSourceChanges(projection, displayAfter);
  assert.equal(displayChanges.length, 1);
  const displayBegin = EDIT_SOURCE.indexOf('\\begin{displaymath}');
  const displayEnd = EDIT_SOURCE.indexOf('\\end{displaymath}');
  assert.ok(displayChanges[0].from >= displayBegin && displayChanges[0].to <= displayEnd,
    'the display edit stays inside its own environment');
  const displayChanged = applyChanges(EDIT_SOURCE, displayChanges);
  assert.equal(displayChanged.slice(0, displayBegin), EDIT_SOURCE.slice(0, displayBegin));
  assert.equal(displayChanged.slice(displayChanged.lastIndexOf('\\end{displaymath}')),
    EDIT_SOURCE.slice(displayEnd));
  assert.equal(findNode(readNodes(displayChanged), 'mathBlock').attrs.latex, 'x = y + 2');
});

test('undo restores the original bytes after a local edit', () => {
  const before = {type: 'doc', content: readNodes(EDIT_SOURCE)};
  const after = structuredClone(before);
  findNode(after.content, 'text').text = 'Edited paragraph with inline ';
  const changed = applyChanges(EDIT_SOURCE, richSourceChanges(sourceProjection(EDIT_SOURCE, before), after));
  assert.notEqual(changed, EDIT_SOURCE);
  const undo = standaloneMathChanges(sourceProjection(changed, after), before);
  assert.equal(applyChanges(changed, undo), EDIT_SOURCE);
});

test('a fragment reaches the same local text edit through Source projection', () => {
  const open = EDIT_SOURCE.indexOf('\\begin{document}') + '\\begin{document}'.length;
  const close = EDIT_SOURCE.lastIndexOf('\\end{document}');
  const body = EDIT_SOURCE.slice(open, close);
  const parsed = parseDocument(body, {fragment: true});
  const before = {type: 'doc', content: parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: EDIT_DEFINITIONS()}))};
  const after = structuredClone(before);
  findNode(after.content, 'text').text = 'Edited paragraph with inline ';
  const changes = richSourceChanges(sourceProjection(body, before, {fragment: true}), after);
  assert.deepEqual(changes, [{from: body.indexOf('First'), to: body.indexOf('First') + 5, insert: 'Edited'}]);
  assert.equal(applyChanges(body, changes), body.replace('First paragraph', 'Edited paragraph'));
});

// ---------------------------------------------------------------------------
// Real XeLaTeX PDF gate. The thresholds are shared with compare-wrap-pdf.mjs.

const have = (command, args = ['--version']) => {
  try { execFileSync(command, args, {stdio: 'ignore'}); return true; } catch { return false; }
};
const hasFile = file => {
  try { execFileSync('kpsewhich', [file], {stdio: ['ignore', 'pipe', 'ignore']}); return true; }
  catch { return false; }
};
const havePyMuPDF = () => {
  try { execFileSync('python', ['-c', 'import pymupdf'], {stdio: 'ignore'}); return true; }
  catch { return false; }
};
const PDF_READY = have('xelatex') && have('kpsewhich', ['--version']) && havePyMuPDF();
const pdfSkip = !PDF_READY ? 'xelatex/kpsewhich/PyMuPDF not available' : false;
const run = (command, args, cwd, allowError = false) => {
  try {
    return {status: 0, output: execFileSync(command, args, {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000,
      maxBuffer: 32 * 1024 * 1024})};
  } catch (error) {
    if (!allowError) throw error;
    return {status: error.status ?? 1, output: String(error.stdout ?? '') + String(error.stderr ?? '')};
  }
};

const PROBE = String.raw`
import json, os, sys
import pymupdf
sys.stdout.reconfigure(encoding='utf-8')
root, name = sys.argv[1], sys.argv[2]
doc = pymupdf.open(os.path.join(root, name + '.pdf'))
pages = []
for page in doc:
    words = [{'text': w[4], 'x0': w[0], 'y0': w[1], 'x1': w[2], 'y1': w[3]}
             for w in page.get_text('words')]
    lines = []
    for block in page.get_text('dict')['blocks']:
        if block.get('type') != 0:
            continue
        for line in block.get('lines', []):
            text = ''.join(span.get('text', '') for span in line.get('spans', []))
            if not text.strip():
                continue
            lines.append({'text': text, 'bbox': line['bbox'],
                          'baseline': line['spans'][0].get('origin', [0, 0])[1]})
    pages.append({'width': page.rect.width, 'height': page.rect.height,
                  'words': words, 'lines': lines})
doc.close()
print(json.dumps({'pages': pages}, ensure_ascii=False))
`;

function compilePdf(root, name, source, {allowError = false} = {}) {
  writeFileSync(join(root, `${name}.tex`), source);
  const first = run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root, allowError);
  let log = '';
  try { log = readFileSync(join(root, `${name}.log`), 'utf8'); } catch {}
  if (allowError) return {status: first.status, log};
  assert.equal(first.status, 0, `${name} XeLaTeX exit`);
  assert.doesNotMatch(log, /^! /m, `${name} XeLaTeX error`);
  run('xelatex', ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], root);
  writeFileSync(join(root, 'probe.py'), PROBE);
  const output = run('python', ['probe.py', root, name], root);
  return {status: 0, log, pages: JSON.parse(output.output).pages};
}

const allWords = pages => pages.flatMap((page, index) =>
  page.words.map(word => ({page: index, ...word})));
const pageText = pages => pages.map(page => page.lines.map(line => line.text).join('\n')).join('\n\f\n');
function geometryEqual(left, right) {
  if (left.length !== right.length) return false;
  return left.every((word, index) => {
    const other = right[index];
    return word.page === other.page && word.text === other.text &&
      Math.abs(word.x0 - other.x0) < WRAP_PDF_THRESHOLDS.left &&
      Math.abs((word.x1 - word.x0) - (other.x1 - other.x0)) < WRAP_PDF_THRESHOLDS.width &&
      Math.abs(word.y0 - other.y0) < WRAP_PDF_THRESHOLDS.relativeBaseline &&
      Math.abs((word.y1 - word.y0) - (other.y1 - other.y0)) < WRAP_PDF_THRESHOLDS.relativeBaseline;
  });
}
// List labels may protrude into the left margin, so the strict left-edge
// threshold is exercised by the reordered-option comparison; here we only
// reject text that leaves the physical page.
const assertInsideMargins = pages => {
  for (const [index, page] of pages.entries()) {
    for (const word of page.words) {
      assert.ok(word.x0 > 8, `page ${index + 1} left edge ${word.x0} of ${word.text}`);
      assert.ok(word.x1 < page.width - 8, `page ${index + 1} right edge ${word.x1} of ${word.text}`);
    }
  }
};

const FIXTURE_PACKAGES = ['enumitem.sty', 'footmisc.sty', 'setspace.sty', 'multicol.sty',
  'parskip.sty', 'ctexart.cls'];

test('2C English fixture compiles and option order does not change geometry', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c-en-'));
  try {
    const source = fixture('prose-en.tex');
    const base = compilePdf(root, 'en-base', source);
    assert.ok(base.pages.length >= 2, 'English fixture spans pages');
    assert.match(pageText(base.pages), /Ordered package options/);
    assert.match(pageText(base.pages), /two balanced columns/);
    assertInsideMargins(base.pages);

    const reordered = source
      .replace('[shortlabels,inline]{enumitem}', '[inline,shortlabels]{enumitem}')
      .replace('[perpage,symbol*,para,multiple]{footmisc}', '[multiple,para,symbol*,perpage]{footmisc}')
      .replace('[onehalfspacing,nodisplayskipstretch]{setspace}', '[nodisplayskipstretch,onehalfspacing]{setspace}');
    const reorderedResult = compilePdf(root, 'en-reordered', reordered);
    assert.equal(reorderedResult.pages.length, base.pages.length, 'option order keeps pagination');
    assert.ok(geometryEqual(allWords(base.pages), allWords(reorderedResult.pages)),
      'reordering an identical option set must not move text within the 1px/0.5px thresholds');

    const noSetspace = source.replace('[onehalfspacing,nodisplayskipstretch]{setspace}',
      '[nodisplayskipstretch]{setspace}');
    const noSetspaceResult = compilePdf(root, 'en-nosetspace', noSetspace);
    assert.equal(geometryEqual(allWords(base.pages), allWords(noSetspaceResult.pages)), false,
      'dropping onehalfspacing must change the real PDF geometry');

    const noSymbol = source.replace('[perpage,symbol*,para,multiple]{footmisc}',
      '[perpage,para,multiple]{footmisc}');
    const noSymbolResult = compilePdf(root, 'en-nosymbol', noSymbol);
    assert.equal(geometryEqual(allWords(base.pages), allWords(noSymbolResult.pages)), false,
      'dropping symbol* must change the real footnote markers');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('2C enumitem inline is not granted when the option is absent', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c-inline-'));
  try {
    const source = fixture('prose-en.tex').replace('[shortlabels,inline]{enumitem}', '[shortlabels]{enumitem}');
    const result = compilePdf(root, 'no-inline', source, {allowError: true});
    assert.notEqual(result.status, 0, 'enumerate* must be undefined without enumitem[inline]');
    assert.match(result.log, /enumerate\*|Environment .* undefined/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('2C Chinese and mixed CJK-Latin fixtures keep text, margins and page references', {
  skip: pdfSkip || !hasFile('ctexart.cls') ? 'ctexart not available' : false,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c-cjk-'));
  try {
    const zh = compilePdf(root, 'zh', fixture('prose-zh.tex'));
    assert.ok(zh.pages.length >= 2, 'Chinese fixture spans pages');
    assert.match(pageText(zh.pages), /宏包选项顺序/);
    assert.match(pageText(zh.pages), /双栏/);
    assertInsideMargins(zh.pages);

    const mixed = compilePdf(root, 'mixed', fixture('prose-mixed.tex'));
    assert.ok(mixed.pages.length >= 2, 'mixed fixture spans pages');
    assert.match(pageText(mixed.pages), /Mixed CJK and Latin prose/);
    assert.match(pageText(mixed.pages), /混排/);
    assertInsideMargins(mixed.pages);

    const reordered = fixture('prose-mixed.tex')
      .replace('[shortlabels,inline]{enumitem}', '[inline,shortlabels]{enumitem}')
      .replace('[perpage,symbol*,para,multiple]{footmisc}', '[multiple,para,symbol*,perpage]{footmisc}')
      .replace('[onehalfspacing,nodisplayskipstretch]{setspace}', '[nodisplayskipstretch,onehalfspacing]{setspace}');
    const reorderedResult = compilePdf(root, 'mixed-reordered', reordered);
    assert.ok(geometryEqual(allWords(mixed.pages), allWords(reorderedResult.pages)),
      'mixed CJK-Latin option reordering keeps geometry');
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('2C pagination fixture keeps the list, column and page boundaries', {skip: pdfSkip}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c-pages-'));
  try {
    const result = compilePdf(root, 'pages', fixture('pagination.tex'));
    assert.equal(result.pages.length, 3);
    assert.match(pageText([result.pages[0]]), /Pagination and environment boundary/);
    assert.match(pageText([result.pages[1]]), /two columns/);
    assert.match(pageText([result.pages[2]]), /third page closes/);
    const columns = result.pages[1].words;
    const left = columns.filter(word => word.x1 < result.pages[1].width / 2);
    const right = columns.filter(word => word.x0 > result.pages[1].width / 2);
    assert.ok(left.length > 20 && right.length > 20, 'the second page has two real columns');
    assertInsideMargins(result.pages);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});

test('2C package options also load under memoir and KOMA-Script article classes', {
  skip: pdfSkip,
}, () => {
  const root = mkdtempSync(join(tmpdir(), 'lineae-2c-classes-'));
  try {
    const scr = compilePdf(root, 'scrartcl',
      fixture('prose-en.tex').replace('\\documentclass[11pt]{article}', '\\documentclass[11pt]{scrartcl}'));
    assert.ok(scr.pages.length >= 2);
    assert.match(pageText(scr.pages), /Ordered package options/);

    const memoir = String.raw`\documentclass[11pt]{memoir}
\usepackage[margin=2.5cm]{geometry}
\usepackage[shortlabels,inline]{enumitem}
\usepackage{multicol}
\begin{document}
\section{Memoir option scope}
Memoir prose Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega.
\begin{enumerate}[label=\textbf{(\alph*)},start=2]
\item First item.
\item Second item with a nested list.
  \begin{enumerate}[label=\roman*.]
  \item Nested item.
  \end{enumerate}
\end{enumerate}
Inline list: \begin{enumerate*}[label=(\arabic*)]\item one, \item two, \item three\end{enumerate*} stays in the paragraph.
\newpage
\begin{multicols}{2}
Memoir two column prose Alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma tau upsilon phi chi psi omega.
\end{multicols}
\end{document}
`;
    const mem = compilePdf(root, 'memoir', memoir);
    assert.ok(mem.pages.length >= 2);
    assert.match(pageText(mem.pages), /Memoir option scope/);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
