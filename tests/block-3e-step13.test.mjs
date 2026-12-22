import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {
  environmentOwner, literalEnvironmentDiagnostics, literalEnvironmentRecord,
  literalEnvironmentSafety, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {literalPackageConfiguration} from '../apps/web/latex/packages.mjs';
import {
  BLOCK_3E_UNRESOLVED_ENVIRONMENTS, literalCaptureEnvironments,
} from '../apps/web/latex/source-structure.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';

const CORPUS = process.env.LINEAE_CORPUS || 'D:/jeffg/下载/lineae-corpus-535-20261119';
const corpus = (...parts) => join(CORPUS, ...parts);
const have = file => existsSync(file);
const QUESTION = corpus('data', 'paper', 'tex-stackexchange', 'texse-34934', 'question.tex');
const SEMINAR = corpus('data', 'paper', 'ctan', 'ctan-seminar', 'package', 'seminar', 'doc', 'seminar-doc.tex');
const TVZ_USER = corpus('data', 'paper', 'ctan', 'ctan-seminar', 'package', 'seminar', 'doc', 'tvz-user.sty');
const TVZ_HAX = corpus('data', 'paper', 'ctan', 'ctan-seminar', 'package', 'seminar', 'doc', 'tvz-hax.sty');
const PST_PLOT = corpus('data', 'paper', 'ctan', 'ctan-pst-plot', 'package', 'pst-plot', 'doc', 'pst-plot-doc.tex');
const RREF = corpus('data', 'books', 'github', 'beezer-fcla', 'latex', 'sections', 'RREF.tex');
const FCLA = corpus('data', 'books', 'github', 'beezer-fcla', 'latex', 'fcla.tex');

const SEMINAR_PREAMBLE = '\\documentstyle[12pt]{tvz-user}\n';
const PST_PREAMBLE = '\\documentclass[11pt,english]{pst-doc}\n\\usepackage{pst-plot}\n';
const FCLA_PREAMBLE = '\\documentclass{book}\n\\usepackage{styles/fcla-switches}\n';

const extractBlock = (text, name, from = 0) => {
  const start = text.indexOf('\\begin{' + name + '}', from);
  assert.ok(start >= 0, `corpus has \\begin{${name}}`);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const close = new RegExp('^[ \\t]*\\\\end\\{' + escaped + '\\}', 'gm');
  close.lastIndex = start;
  const match = close.exec(text);
  assert.ok(match, `corpus has a line-start \\end{${name}}`);
  return text.slice(start, match.index + match[0].trimEnd().length);
};

const importOne = (source, definitions) => {
  const nodes = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions});
  assert.equal(nodes.length, 1, source);
  return nodes[0];
};

const assertRaw = (source, definitions, {id, code} = {}) => {
  const record = literalEnvironmentRecord(source, {environmentDefinitions: definitions});
  assert.equal(record.safety, 'raw', id);
  assert.equal(record.path, 'Raw', id);
  assert.equal(record.capture === 'literal' || record.capture === 'opaque', true, id);
  assert.equal(record.closed, true, id);
  assert.equal(record.unbounded, false, id);
  assert.equal(record.source, source, id);
  const node = importOne(source, definitions);
  assert.equal(node.type, 'raw', id);
  assert.equal(node.attrs.source, source, id);
  assert.equal(serialize(node), source, id);
  assert.deepEqual(importBlocks(serialize(node), {
    engine: 'xelatex', environmentDefinitions: definitions,
  }), [node], id + ' reimport fixity');
  const diagnostics = literalEnvironmentDiagnostics(source, definitions);
  assert.ok(diagnostics.length > 0, id + ' diagnostics');
  assert.ok(record.diagnostics?.length > 0, id + ' record diagnostics');
  if (code) {
    assert.ok(diagnostics.some(item => item.code === code), `${id} ${code}`);
  }
  if (id) assert.ok(diagnostics.some(item => item.id === id), `${id} target id`);
  return {record, node, diagnostics};
};

test('step 13 audit set names the three unresolved environments without granting a provider', () => {
  assert.deepEqual([...BLOCK_3E_UNRESOLVED_ENVIRONMENTS].sort(),
    ['LVerbatim', 'Xverbatim', 'programlisting']);
  const empty = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const name of BLOCK_3E_UNRESOLVED_ENVIRONMENTS) {
    assert.equal(environmentOwner(name, empty).owner, 'unresolved', name);
    assert.equal(literalEnvironmentSafety(name, empty), 'raw', name);
    assert.equal(literalCaptureEnvironments(empty).has(name), true, name);
  }
});

test('step 13 corpus P980 keeps programsp unresolved and its document source byte-stable', {skip: !have(QUESTION)}, () => {
  const text = readFileSync(QUESTION, 'utf8');
  const parsed = parseDocument(text);
  assert.ok(parsed);
  const view = literalPackageConfiguration(parsed.start);
  const provider = view.byName.programsp;
  assert.ok(provider, 'P980 provider row');
  assert.equal(provider.support, 'raw');
  assert.equal(provider.capture, 'none');
  assert.equal(provider.executable, false);
  assert.ok(provider.flags.includes('unresolved-provider'));
  assert.deepEqual(provider.environments, []);
  assert.match(provider.reason, /programsp/);
  assert.match(provider.reason, /normalbaroutside/);
  assert.ok(provider.diagnostics.some(item =>
    item.code === 'unresolved-package-provider' && item.package === 'programsp'));
  assert.ok(view.diagnostics.some(item =>
    item.code === 'unresolved-package-provider' && item.package === 'programsp'));

  const definitions = loadEnvironmentDefinitions(parsed.start, {readFile: () => null});
  const body = text.slice(parsed.start.length, text.length - parsed.end.length);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  assert.ok(nodes.every(node => node.type === 'raw'));
  assert.equal(serialize({type: 'doc', content: nodes}), body);
  const command = '\\normalbaroutside\n中文 English mixed $x_1^2 + \\alpha$ % literal';
  const node = importOne(command, definitions);
  assert.equal(node.type, 'raw');
  assert.equal(serialize(node), command);
});

test('step 13 corpus E163/E658/E773 occurrences stay whole-block Raw and byte-stable', {skip: !have(SEMINAR)}, () => {
  const seminarText = readFileSync(SEMINAR, 'utf8');
  const seminarParsed = parseDocument(seminarText);
  assert.ok(seminarParsed);
  const styles = new Map([
    ['tvz-user.sty', readFileSync(TVZ_USER, 'latin1')],
    ['tvz-hax.sty', readFileSync(TVZ_HAX, 'latin1')],
  ]);
  const seminarDefinitions = loadEnvironmentDefinitions(seminarParsed.start, {
    readFile: name => styles.get(name) ?? null,
  });
  assert.ok(seminarDefinitions.files.includes('tvz-user.sty'));
  assert.ok(seminarDefinitions.files.includes('tvz-hax.sty'));
  const fancyboxFailure = seminarDefinitions.loadFailures.find(item => item.name === 'fancybox.sty');
  assert.ok(fancyboxFailure, 'fancybox.sty read failure is recorded');
  assert.equal(fancyboxFailure.kind, 'input');
  assert.equal(fancyboxFailure.origin, 'tvz-hax.sty');
  assert.deepEqual(fancyboxFailure.candidates, ['fancybox.sty']);
  assert.equal(typeof fancyboxFailure.reason, 'string');
  const seminarOwner = environmentOwner('LVerbatim', seminarDefinitions);
  assert.equal(seminarOwner.owner, 'unresolved');
  assert.notEqual(seminarOwner.owner, 'package');
  assert.equal(seminarOwner.id, 'E163');
  assert.match(seminarOwner.reason, /fancyvrb/);
  assert.ok(seminarOwner.dependencyFailures.some(item => item.name === 'fancybox.sty'));
  const lverbatim = extractBlock(seminarText, 'LVerbatim');
  const seminarResult = assertRaw(lverbatim, seminarDefinitions, {
    id: 'E163', code: 'unresolved-environment-provider',
  });
  assert.equal(seminarResult.record.provider.kind, 'unresolved');
  assert.equal(seminarResult.record.provider.id, 'E163');
  assert.ok(seminarResult.record.provider.dependencyFailures.some(item => item.name === 'fancybox.sty'));
  assert.match(seminarResult.node.attrs.reason, /LVerbatim/);
  assert.ok(seminarResult.node.attrs.diagnostics.some(item => item.id === 'E163'));

  const pstText = readFileSync(PST_PLOT, 'utf8');
  const pstParsed = parseDocument(pstText);
  assert.ok(pstParsed);
  const pstDefinitions = loadEnvironmentDefinitions(pstParsed.start, {
    readFile: name => {
      if (name === 'pst-doc.cls' || name === 'pst-doc.sty') {
        throw new Error('pst-doc dependency read denied');
      }
      return null;
    },
  });
  const pstFailure = pstDefinitions.loadFailures.find(item => item.name === 'pst-doc');
  assert.ok(pstFailure, 'pst-doc class read failure is recorded');
  assert.equal(pstFailure.kind, 'class');
  assert.deepEqual(pstFailure.candidates, ['pst-doc.cls', 'pst-doc.sty']);
  assert.equal(pstFailure.readError, true);
  assert.equal(pstFailure.reason, 'pst-doc dependency read denied');
  const pstOwner = environmentOwner('Xverbatim', pstDefinitions);
  assert.equal(pstOwner.owner, 'unresolved');
  assert.equal(pstOwner.id, 'E658');
  assert.match(pstOwner.reason, /pst-doc/);
  assert.ok(pstOwner.dependencyFailures.some(item => item.name === 'pst-doc'));
  const xverbatim = extractBlock(pstText, 'Xverbatim');
  assert.match(xverbatim, /^\\begin\{Xverbatim\}\{\}/);
  const pstResult = assertRaw(xverbatim, pstDefinitions, {
    id: 'E658', code: 'unresolved-environment-provider',
  });
  assert.equal(pstResult.record.argumentCounts.required, 1);
  assert.ok(pstResult.record.dependencyFailures.some(item => item.name === 'pst-doc'));
  assert.match(pstResult.diagnostics[0].detail, /pst-doc/);

  const rrefText = readFileSync(RREF, 'utf8');
  const programlisting = extractBlock(rrefText, 'programlisting');
  assert.match(programlisting, /input m, n and A/);
  assert.match(programlisting, /output r and A/);
  const fragmentDefinitions = loadEnvironmentDefinitions('', {readFile: () => null});
  const fragmentOwner = environmentOwner('programlisting', fragmentDefinitions);
  assert.equal(fragmentOwner.owner, 'unresolved');
  assert.equal(fragmentOwner.id, 'E773');
  assert.match(fragmentOwner.reason, /FCLA/);
  const fragmentResult = assertRaw(programlisting, fragmentDefinitions, {
    id: 'E773', code: 'unresolved-environment-provider',
  });
  assert.equal(fragmentResult.record.capture, 'literal');

  const fclaText = readFileSync(FCLA, 'utf8');
  const fclaParsed = parseDocument(fclaText);
  assert.ok(fclaParsed);
  const fclaDefinitions = loadEnvironmentDefinitions(fclaParsed.start, {
    readFile: name => {
      if (name === 'styles/fcla-switches.sty') throw new Error('FCLA styles read failure');
      return null;
    },
  });
  const fclaFailure = fclaDefinitions.loadFailures.find(item => item.name === 'styles/fcla-switches');
  assert.ok(fclaFailure, 'FCLA style read failure is recorded');
  assert.equal(fclaFailure.reason, 'FCLA styles read failure');
  assert.equal(fclaFailure.readError, true);
  const fclaOwner = environmentOwner('programlisting', fclaDefinitions);
  assert.equal(fclaOwner.owner, 'unresolved');
  assert.equal(fclaOwner.id, 'E773');
  assert.ok(fclaOwner.dependencyFailures.some(item => item.name === 'styles/fcla-switches'));
  const fclaResult = assertRaw(programlisting, fclaDefinitions, {
    id: 'E773', code: 'unresolved-environment-provider',
  });
  assert.ok(fclaResult.record.dependencyFailures.some(item => item.name === 'styles/fcla-switches'));
  assert.match(fclaResult.record.diagnostics[0].detail, /FCLA styles read failure/);
});

test('step 13 seminar chain read failures retain explicit names and reasons', () => {
  const chain = new Map([
    ['tvz-user.sty', '\\input tvz-hax.sty\n'],
    ['tvz-hax.sty', '\\input fancybox.sty\n'],
  ]);
  const definitions = loadEnvironmentDefinitions(SEMINAR_PREAMBLE, {
    readFile: name => {
      if (chain.has(name)) return chain.get(name);
      if (name === 'fancybox.sty') throw new Error('fancybox.sty cannot be read');
      return null;
    },
  });
  assert.deepEqual(definitions.files, ['tvz-user.sty', 'tvz-hax.sty']);
  const fancybox = definitions.loadFailures.find(item => item.name === 'fancybox.sty');
  assert.ok(fancybox);
  assert.equal(fancybox.kind, 'input');
  assert.equal(fancybox.declaration, 'input');
  assert.equal(fancybox.origin, 'tvz-hax.sty');
  assert.equal(fancybox.readError, true);
  assert.equal(fancybox.reason, 'fancybox.sty cannot be read');
  assert.equal(environmentOwner('LVerbatim', definitions).owner, 'unresolved');
  const source = '\\begin{LVerbatim}\nLR 中文 English $x$ %\n\\end{LVerbatim}';
  const {record, diagnostics} = assertRaw(source, definitions, {
    id: 'E163', code: 'unresolved-environment-provider',
  });
  assert.ok(record.dependencyFailures.some(item =>
    item.name === 'fancybox.sty' && item.reason === 'fancybox.sty cannot be read'));
  assert.match(diagnostics[0].detail, /fancybox\.sty cannot be read/);

  const unreadable = loadEnvironmentDefinitions(SEMINAR_PREAMBLE, {
    readFile: () => { throw new Error('seminar class chain unreadable'); },
  });
  const classFailure = unreadable.loadFailures.find(item => item.name === 'tvz-user');
  assert.ok(classFailure);
  assert.equal(classFailure.kind, 'class');
  assert.equal(classFailure.reason, 'seminar class chain unreadable');
  assert.equal(environmentOwner('LVerbatim', unreadable).owner, 'unresolved');
  assertRaw(source, unreadable, {id: 'E163', code: 'unresolved-environment-provider'});
});

test('step 13 same-name definitions in other documents do not grant ownership or editing', () => {
  const source = '\\begin{LVerbatim}\nLR 中文\n\\end{LVerbatim}';
  const fancy = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{fancyvrb}\n');
  assert.equal(environmentOwner('LVerbatim', fancy).owner, 'package');
  assert.equal(environmentOwner('LVerbatim', fancy).package, 'fancyvrb');
  assert.equal(importOne(source, fancy).type, 'codeBlock');

  const seminar = loadEnvironmentDefinitions(SEMINAR_PREAMBLE, {readFile: () => null});
  assert.equal(environmentOwner('LVerbatim', seminar).owner, 'unresolved');
  assert.equal(literalEnvironmentSafety('LVerbatim', seminar), 'raw');
  assertRaw(source, seminar, {id: 'E163', code: 'unresolved-environment-provider'});
  assert.equal(environmentOwner('LVerbatim', seminar).owner, 'unresolved',
    'loading another document does not mutate this document owner');

  const localLVerbatim = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{fancyvrb}\n\\newenvironment{LVerbatim}{A}{B}\n');
  assert.equal(environmentOwner('LVerbatim', localLVerbatim).owner, 'document');
  assert.equal(literalEnvironmentSafety('LVerbatim', localLVerbatim), 'raw');
  assert.equal(literalCaptureEnvironments(localLVerbatim).has('LVerbatim'), true);
  const localL = assertRaw(source, localLVerbatim, {
    id: 'E163', code: 'same-name-environment-conflict',
  });
  assert.equal(localL.record.provider.kind, 'document');
  assert.ok(localL.diagnostics[0].sameNameProviders.some(item =>
    item.kind === 'package' && item.package === 'fancyvrb'));

  const xverbatim = '\\begin{Xverbatim}{}\n$\\alpha$ 中文\n\\end{Xverbatim}';
  const localX = loadEnvironmentDefinitions('\\documentclass{article}\n\\newenvironment{Xverbatim}{A}{B}\n');
  assert.equal(environmentOwner('Xverbatim', localX).owner, 'document');
  assert.equal(literalEnvironmentSafety('Xverbatim', localX), 'raw');
  assertRaw(xverbatim, localX, {id: 'E658', code: 'local-environment-definition-raw'});

  const programlisting = '\\begin{programlisting}\nfor j := 1 to n\n\\end{programlisting}';
  const localProgram = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{programlisting}{A}{B}\n');
  assert.equal(environmentOwner('programlisting', localProgram).owner, 'document');
  assert.equal(literalEnvironmentSafety('programlisting', localProgram), 'raw');
  assertRaw(programlisting, localProgram, {
    id: 'E773', code: 'local-environment-definition-raw',
  });
  const disguisedProgram = loadEnvironmentDefinitions(
    '\\documentclass{article}\n' +
    '\\newenvironment{programlisting}{\\begin{minipage}{\\linewidth}}{\\end{minipage}}\n');
  assert.equal(literalEnvironmentSafety('programlisting', disguisedProgram), 'raw');
  assertRaw(programlisting, disguisedProgram, {
    id: 'E773', code: 'local-environment-definition-raw',
  });

  const otherDoc = loadEnvironmentDefinitions(
    '\\documentclass{article}\n' +
    '\\newenvironment{programlisting}{\\begin{minipage}{\\linewidth}}{\\end{minipage}}\n');
  const cleanDoc = loadEnvironmentDefinitions('\\documentclass{article}\n');
  assert.equal(environmentOwner('programlisting', cleanDoc).owner, 'unresolved');
  assert.equal(environmentOwner('programlisting', otherDoc).owner, 'document');
  assertRaw(programlisting, cleanDoc, {id: 'E773', code: 'unresolved-environment-provider'});
});

test('step 13 E163/E658/E773 preserve literal bytes for LF/CRLF, fake ends and mixed text', () => {
  const cases = [
    {
      id: 'E163', name: 'LVerbatim',
      preamble: SEMINAR_PREAMBLE,
      begin: '\\begin{LVerbatim}', end: '\\end{LVerbatim}',
      readFile: () => null,
    },
    {
      id: 'E658', name: 'Xverbatim',
      preamble: PST_PREAMBLE,
      begin: '\\begin{Xverbatim}{}', end: '\\end{Xverbatim}',
      readFile: () => null,
    },
    {
      id: 'E773', name: 'programlisting',
      preamble: FCLA_PREAMBLE,
      begin: '\\begin{programlisting}', end: '\\end{programlisting}',
      readFile: () => null,
    },
  ];
  for (const entry of cases) {
    const definitions = loadEnvironmentDefinitions(entry.preamble, {readFile: entry.readFile});
    for (const eol of ['\n', '\r\n']) {
      const body = [
        '中文 English mixed 123\t*{braces}*',
        '$x_1^2 + \\alpha % & # _ { } [ ]',
        'prefix' + entry.end,
        entry.end + ' trailing',
        entry.end + '% comment',
        '末尾 mixed Latin.',
      ].join(eol);
      const source = entry.begin + eol + body + eol + entry.end;
      const record = literalEnvironmentRecord(source, {environmentDefinitions: definitions});
      assert.equal(record.closed, true, `${entry.id} closed`);
      assert.equal(record.unbounded, false, `${entry.id} bounded`);
      assert.equal(record.beginLine, entry.begin, `${entry.id} begin`);
      assert.equal(record.body, body + eol, `${entry.id} body bytes`);
      assert.equal(record.endMarker, entry.end, `${entry.id} real end marker`);
      assert.equal(record.newline, eol === '\r\n' ? 'crlf' : 'lf', `${entry.id} newline`);
      const {node, diagnostics} = assertRaw(source, definitions, {
        id: entry.id, code: 'unresolved-environment-provider',
      });
      assert.equal(node.attrs.source, source, `${entry.id} node raw bytes`);
      assert.ok(diagnostics[0].detail.includes(entry.id === 'E163' ? 'LVerbatim' : entry.name));

      const header = entry.preamble.replaceAll('\n', eol);
      const full = header + '\\begin{document}' + eol + source + eol +
        '\\end{document}' + eol;
      const parsed = parseDocument(full);
      assert.ok(parsed, `${entry.id} full parse`);
      const documentDefinitions = loadEnvironmentDefinitions(parsed.start, {
        readFile: entry.readFile,
      });
      const nodes = parsed.blocks.flatMap(block =>
        importBlocks(block, {engine: 'xelatex', environmentDefinitions: documentDefinitions}));
      assert.ok(nodes.every(item => item.type === 'raw'), `${entry.id} full Raw`);
      const exported = serialize({type: 'doc', content: nodes});
      assert.equal(exported.trimEnd(), (source + eol).trimEnd(), `${entry.id} no-op export`);
      const reparsed = parseDocument(parsed.start + exported + parsed.end);
      assert.ok(reparsed, `${entry.id} reparse`);
      const reexported = serialize({type: 'doc', content: reparsed.blocks.flatMap(block =>
        importBlocks(block, {engine: 'xelatex', environmentDefinitions: documentDefinitions}))});
      assert.equal(reexported, exported, `${entry.id} reimport fixity`);
    }
  }
});
