import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectInputSource, stripProjectInputSource} from '../apps/web/src/project/input-support.mjs';
import {exportDocument, resolvePackages} from '../apps/web/latex/packages.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

function fixture(files) {
  const map = new Map(Object.entries(files).map(([path, draft], i) =>
    [path, {id: String(i), path, draft, kind: 'tex'}]));
  return {files: map, file: id => [...map.values()].find(f => f.id === id)};
}
const root = '\\documentclass{article}\n\\begin{document}\n\\input{child}\n\\end{document}\n';
const fullChild = '\\documentclass{article}\n\\begin{document}\nChild body.\n\\end{document}\n';
const fragmentChild = '\\section{Child}\nChild body.\n';

test('docmute injection is marked, idempotent and reversible', () => {
  const project = fixture({'main.tex': root, 'child.tex': fullChild});
  const injected = projectInputSource(project, '0', root);
  assert.match(injected, /\\usepackage\{docmute\}% lineae-docmute\n\\begin\{document\}/);
  const again = projectInputSource(project, '0', injected);
  assert.equal(again, injected);
  project.files.get('child.tex').draft = fragmentChild;
  assert.equal(projectInputSource(project, '0', injected), root);
});

test('manual docmute declarations are never injected over or removed', () => {
  const manual = root.replace('\\begin{document}', '\\usepackage{docmute}\n\\begin{document}');
  const project = fixture({'main.tex': manual, 'child.tex': fullChild});
  assert.equal(projectInputSource(project, '0', manual), manual);
  project.files.get('child.tex').draft = fragmentChild;
  assert.equal(projectInputSource(project, '0', manual), manual);
  assert.equal(stripProjectInputSource(manual), manual);
});

test('docmute injection uses the local EOL at the preamble junction', () => {
  const crlf = root.replaceAll('\n', '\r\n');
  const project = fixture({'main.tex': crlf, 'child.tex': fullChild.replaceAll('\n', '\r\n')});
  const injected = projectInputSource(project, '0', crlf);
  assert.ok(injected.includes('\\usepackage{docmute}% lineae-docmute\r\n'));
  assert.ok(!injected.includes('\n') || injected.includes('\r\n'));
});

test('non-documents and docmute-free trees pass through unchanged', () => {
  const project = fixture({'main.tex': root, 'child.tex': fragmentChild});
  assert.equal(projectInputSource(project, '0', root), root);
  assert.equal(stripProjectInputSource(root), root);
});

test('exportDocument preamble injections are idempotent and respect declarations', () => {
  const start = '\\documentclass{article}\n\\begin{document}\n';
  const body = '\\textcolor{red}{x}\n\\begin{align}a&=b\\end{align}\n\\begin{proof}p\\end{proof}\n';
  const end = '\\end{document}\n';
  const first = exportDocument({start, end, eol: '\n'}, body, {});
  const reparsed = parseDocument(first);
  assert.ok(reparsed);
  const repeated = exportDocument(
    {start: reparsed.start, end: reparsed.end, eol: reparsed.eol},
    reparsed.blocks.join(''), {});
  assert.equal(repeated, first);
  assert.equal((repeated.match(/\\usepackage\{xcolor\}/g) ?? []).length, 1);
  assert.equal((repeated.match(/\\usepackage\{amsmath\}/g) ?? []).length, 1);
  assert.equal((repeated.match(/\\usepackage\{amsthm\}/g) ?? []).length, 1);
});

test('resolvePackages skips RequirePackage, multi-name and commented declarations', () => {
  const body = '\\textcolor{red}{x}\n\\sout{gone}\n\\begin{wrapfigure}{r}{0.4\\textwidth}\\end{wrapfigure}\n';
  const declared = '\\RequirePackage{xcolor}\n\\usepackage{amsmath, wrapfig}\n% \\usepackage{ulem}\n';
  const required = resolvePackages(declared, body).map(rule => rule.name);
  assert.ok(!required.includes('xcolor'));
  assert.ok(!required.includes('wrapfig'));
  assert.ok(required.includes('ulem')); // commented declarations do not count
  const injected = exportDocument({start: '\\documentclass{article}\n' + declared + '\\begin{document}\n', end: '\\end{document}\n', eol: '\n'}, body, {});
  const active = injected.replace(/%[^\n]*/g, '');
  assert.equal((active.match(/\\usepackage\{ulem\}/g) ?? []).length, 1);
  assert.equal((injected.match(/\\usepackage\{xcolor\}/g) ?? []).length, 0);
});

test('fix-cm and theorem and lineaeStem injections are single-copy', () => {
  const start = '\\documentclass{article}\n\\begin{document}\n';
  const body = '{\\fontsize{12}{14}\\selectfont x}\n\\begin{theorem}t\\end{theorem}\n\\lineaeStem{1}\n';
  const first = exportDocument({start, end: '\\end{document}\n', eol: '\n'}, body, {});
  assert.equal((first.match(/\\RequirePackage\{fix-cm\}/g) ?? []).length, 1);
  const reparsed = parseDocument(first);
  assert.ok(reparsed);
  assert.equal(exportDocument(
    {start: reparsed.start, end: reparsed.end, eol: reparsed.eol},
    reparsed.blocks.join(''), {}), first);
});

test('wrapfigure attribute edits patch an editable block and refuse an opaque one', () => {
  const source = '\\begin{wrapfigure}{r}{0.4\\textwidth}\n\\includegraphics{a.png}\n\\end{wrapfigure}\n';
  const nodes = importBlocks(source);
  assert.equal(nodes.length, 1);
  assert.equal(nodes[0].type, 'documentImage');
  assert.equal(nodes[0].attrs.wrap, true);
  const text = '\\begin{document}\n' + source + '\\end{document}\n';
  const parsed = parseDocument(text);
  const initial = {content: parsed.blocks.flatMap(importBlocks)};
  const projection = sourceProjection(text, initial);
  assert.ok(projection);
  const block = projection.blocks.find(b => b.raw.includes('wrapfigure'));
  assert.ok(block, 'wrapfigure block projects');
  const next = structuredClone(initial);
  next.content[0].attrs.wrapWidth = '0.6\\textwidth';
  const changes = richSourceChanges(projection, next);
  if (block.editable) {
    assert.ok(changes);
    const draft = [...changes].sort((a, b) => b.from - a.from)
      .reduce((value, change) => value.slice(0, change.from) + change.insert + value.slice(change.to), text);
    assert.ok(draft.includes('0.6\\textwidth'));
    assert.ok(!draft.includes('0.4\\textwidth'));
  } else {
    // Opaque blocks must refuse rather than regenerate the whole document.
    assert.equal(changes, null);
  }
});

test('figure attribute edits stay minimal and keep untouched bytes', () => {
  const source = '\\begin{figure}[h]\n\\centering\n\\includegraphics[width=0.5\\textwidth]{a.png}\n\\caption{Cap}\n\\end{figure}';
  const text = '\\begin{document}\n' + source + '\n\\end{document}\n';
  const initial = {content: parseDocument(text).blocks.flatMap(importBlocks)};
  const projection = sourceProjection(text, initial);
  assert.ok(projection);
  const next = structuredClone(initial);
  next.content[0].attrs.width = '0.8\\textwidth';
  const changes = richSourceChanges(projection, next);
  assert.ok(changes);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].insert, '8');
  const draft = text.slice(0, changes[0].from) + changes[0].insert + text.slice(changes[0].to);
  assert.equal(draft, text.replace('0.5\\textwidth', '0.8\\textwidth'));
});
