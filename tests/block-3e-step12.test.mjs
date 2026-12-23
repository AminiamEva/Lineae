import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  block3ESideEffectProfile, environmentOwner,
  literalEnvironmentRecord, literalEnvironmentSafety, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {
  BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS, literalCaptureEnvironments, literalEnvironmentOpening,
} from '../apps/web/latex/source-structure.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const matrix = JSON.parse(readFileSync(
  new URL('./fixtures/xelatex-3e/acceptance.json', import.meta.url), 'utf8'));
const fixtureFile = name => readFileSync(
  new URL('./fixtures/xelatex-3e/step12/' + name, import.meta.url), 'utf8');
const providerFiles = {
  'xsim-manual.cls': fixtureFile('xsim-manual.cls'),
  'tcolorbox.doc.s_main.sty': fixtureFile('tcolorbox.doc.s_main.sty'),
};
const STEP12_ENVIRONMENT_IDS = [
  'E364', 'E536', 'E134', 'E381', 'E682', 'E711', 'E725', 'E733', 'E748', 'E754',
];
const P415_NAMES = [
  'Example', 'CenterExample', 'SideBySideExample', 'PCenterExample', 'PSideBySideExample',
];
const ENVIRONMENT_ROWS = new Map(matrix.environments.map(row => [row.id, row]));
const P415 = matrix.packages.find(row => row.id === 'P415');
const EFFECTS = new Map([
  ['E364', ['writes-file']],
  ['E536', ['deferred-verbatim']],
  ['E134', ['writes-file', 'listings-input']],
  ['E381', ['writes-files', 'external-compilation', 'freezes-pdf']],
  ['E682', ['writes-file', 'listings-input']],
  ['E711', ['externalization', 'writes-file']],
  ['E725', ['executable-pdf-javascript']],
  ['E733', ['writes-file', 'counters', 'question-solution-embedding']],
  ['E748', ['external-highlighter', 'pygments']],
  ['E754', ['writes-file']],
]);

function fixtureHeader(row, eol = '\n') {
  const fixture = row.fixture;
  const lines = [`\\documentclass{${fixture.documentClass}}`];
  for (const pkg of fixture.packages ?? []) {
    lines.push('\\usepackage' + (pkg.options == null ? '' : '[' + pkg.options + ']') +
      '{' + pkg.name + '}');
  }
  return lines.join(eol) + eol + (fixture.localPreamble ?? '').replaceAll('\n', eol);
}

function loadRow(row, {overrides = {}, readFile = null} = {}) {
  const files = {...providerFiles, ...(row.fixture.providerFiles ?? {}), ...overrides};
  const header = fixtureHeader(row);
  return {
    header,
    definitions: loadEnvironmentDefinitions(header, {
      readFile: name => Object.hasOwn(files, name) ? files[name] : null,
    }),
  };
}

function p415Row(name) {
  return {
    id: 'P415', name,
    fixture: {documentClass: 'article', packages: [{name: 'fancyvrb-ex', options: null}],
      localPreamble: '', providerFiles: {}},
    begin: '\\begin{' + name + '}',
    body: 'Example body.',
    end: '\\end{' + name + '}',
    parameters: {required: 0, optional: 1},
  };
}

const step12Entries = () => [
  ...STEP12_ENVIRONMENT_IDS.map(id => {
    const row = ENVIRONMENT_ROWS.get(id);
    return {...row, definitions: loadRow(row).definitions};
  }),
  ...P415_NAMES.map(name => {
    const row = p415Row(name);
    return {...row, definitions: loadRow(row).definitions};
  }),
];

const applyChanges = (source, changes) => changes.reduceRight((text, change) =>
  text.slice(0, change.from) + change.insert + text.slice(change.to), source);

test('step 12 IDs record exact owner, side effects and Raw safety from corpus fixtures', () => {
  assert.deepEqual([...BLOCK_3E_SIDE_EFFECT_ENVIRONMENTS].sort(),
    [...STEP12_ENVIRONMENT_IDS.map(id => ENVIRONMENT_ROWS.get(id).name), ...P415_NAMES].sort());
  for (const id of STEP12_ENVIRONMENT_IDS) {
    const row = ENVIRONMENT_ROWS.get(id);
    const {definitions} = loadRow(row);
    const profile = block3ESideEffectProfile(row.name, definitions);
    assert.ok(profile, id);
    assert.equal(profile.kind !== null, true, id);
    assert.equal(profile.structured, false, id);
    assert.equal(profile.safety, 'raw', id);
    assert.equal(profile.capture, 'literal', id);
    assert.equal(profile.verified, true, id + ' corpus provider/definition verified');
    assert.deepEqual(profile.sideEffects, EFFECTS.get(id), id);
    assert.equal(literalEnvironmentSafety(row.name, definitions), 'raw', id);
    assert.equal(literalCaptureEnvironments(definitions).has(row.name), true, id);
    const record = literalEnvironmentRecord(
      row.begin + '\n' + row.body + '\n' + row.end, {environmentDefinitions: definitions});
    assert.equal(record.safety, 'raw', id);
    assert.equal(record.path, 'Raw', id);
    assert.equal(record.capture, 'literal', id);
    assert.equal(record.sideEffect.verified, true, id);
    assert.deepEqual(record.sideEffects, EFFECTS.get(id), id);
    assert.equal(record.sideEffect.provider.kind, row.provider.kind, id);
    if (row.provider.kind === 'package') {
      assert.equal(record.sideEffect.provider.package, row.provider.package, id);
    } else if (row.provider.kind !== 'unresolved') {
      assert.equal(record.sideEffect.provider.name, row.provider.name, id);
    }
  }

  for (const name of P415_NAMES) {
    const row = p415Row(name);
    const {definitions} = loadRow(row);
    const profile = block3ESideEffectProfile(name, definitions);
    assert.equal(profile.verified, true, name);
    assert.equal(profile.provider.kind, 'package', name);
    assert.equal(profile.provider.package, 'fancyvrb-ex', name);
    assert.deepEqual(profile.sideEffects, ['example-capture-and-typeset'], name);
    assert.equal(profile.safety, 'raw', name);
    assert.equal(literalEnvironmentSafety(name, definitions), 'raw', name);
    assert.equal(literalCaptureEnvironments(definitions).has(name), true, name);
    const unresolved = block3ESideEffectProfile(
      name, loadEnvironmentDefinitions('\\documentclass{article}\n'));
    assert.equal(unresolved.verified, false, name + ' unloaded provider');
    assert.equal(unresolved.provider.kind, 'unresolved', name);
    assert.equal(unresolved.safety, 'raw', name);
  }

  const unloaded = loadEnvironmentDefinitions('\\documentclass{article}\n');
  for (const [id, packageName] of [
    ['E364', 'fancyvrb'], ['E536', 'fancyvrb'], ['E725', 'insdljs'], ['E733', 'exsheets-listings'],
  ]) {
    const row = ENVIRONMENT_ROWS.get(id);
    assert.equal(environmentOwner(row.name, unloaded).owner, 'unresolved', id);
    assert.equal(block3ESideEffectProfile(row.name, unloaded).verified, false, id);
    const source = row.begin + '\n' + row.body + '\n' + row.end;
    assert.equal(importBlocks(source, {engine: 'xelatex', environmentDefinitions: unloaded})[0].type,
      'raw', id);
    const loaded = loadEnvironmentDefinitions(
      '\\documentclass{article}\n\\usepackage{' + packageName + '}\n');
    assert.equal(environmentOwner(row.name, loaded).package, packageName, id);
  }
});

test('step 12 rejects lookalike definitions that lack audited side-effect markers', () => {
  const source = '\\begin{sourcecode}\n\\usepackage{xsim}\n\\end{sourcecode}';
  const tamperedClass = loadEnvironmentDefinitions('\\documentclass{xsim-manual}\n', {
    readFile: name => name === 'xsim-manual.cls'
      ? '\\RenewDocumentEnvironment{sourcecode}{}{A}{B}\n' : null,
  });
  const classProfile = block3ESideEffectProfile('sourcecode', tamperedClass);
  assert.equal(classProfile.provider.kind, 'class');
  assert.equal(classProfile.verified, false);
  assert.equal(literalEnvironmentSafety('sourcecode', tamperedClass), 'raw');
  assert.equal(importBlocks(source, {engine: 'xelatex', environmentDefinitions: tamperedClass})[0].type,
    'raw');

  const tamperedStyle = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox,tcolorbox.doc.s_main}\n', {
      readFile: name => name === 'tcolorbox.doc.s_main.sty'
        ? '\\newtcblisting{fulldocumentlisting}[1]{listing only,#1}\n' : null,
    });
  const styleProfile = block3ESideEffectProfile('fulldocumentlisting', tamperedStyle);
  assert.equal(styleProfile.provider.kind, 'style');
  assert.equal(styleProfile.provider.name, 'tcolorbox.doc.s_main');
  assert.equal(styleProfile.verified, false);
  const listingSource = '\\begin{fulldocumentlisting}{run pdflatex}\nHello.\n\\end{fulldocumentlisting}';
  assert.equal(importBlocks(listingSource, {
    engine: 'xelatex', environmentDefinitions: tamperedStyle,
  })[0].type, 'raw');

  const tamperedCode = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{code}{A}{B}\n');
  const codeProfile = block3ESideEffectProfile('code', tamperedCode);
  assert.equal(codeProfile.provider.kind, 'document');
  assert.equal(codeProfile.verified, false);
  const codeSource = '\\begin{code}\nblubber \\LaTeX\n\\end{code}';
  assert.equal(importBlocks(codeSource, {
    engine: 'xelatex', environmentDefinitions: tamperedCode,
  })[0].type, 'raw');

  const activeMyJava = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{tcolorbox}\n' +
    '\\newtcblisting{myjava}{listing engine=minted,minted language=java}\n');
  const myJavaProfile = block3ESideEffectProfile('myjava', activeMyJava);
  assert.equal(myJavaProfile.provider.kind, 'document');
  assert.equal(myJavaProfile.verified, true);
  const myJavaSource = '\\begin{myjava}\nclass A {}\n\\end{myjava}';
  assert.equal(importBlocks(myJavaSource, {
    engine: 'xelatex', environmentDefinitions: activeMyJava,
  })[0].type, 'raw');

  const trampoline = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\newenvironment{code}{\\tcbverbatimwrite{x}}{\\endtcbverbatimwrite}\n');
  const trampolineProfile = block3ESideEffectProfile('code', trampoline);
  assert.equal(trampolineProfile.verified, false);
  assert.equal(literalCaptureEnvironments(trampoline).has('code'), true,
    'side-effect name keeps an opaque capture even for non-corpus definitions');
});

const adversarialBody = (name, extra = []) => [
  '中文 English mixed 123\t*{braces}*',
  ...extra,
  'prefix\\end{' + name + '}',
  '\\end{' + name + '} trailing',
  '\\end{' + name + '}% comment',
  '$ % \\alpha \\begin{fake}',
].join('\n');

const BODY_EXTRAS = new Map([
  ['E364', ['line one', 'line two']],
  ['E536', ['    First', '    Second']],
  ['E134', ['\\usepackage[use-files]{xsim}']],
  ['E381', ['\\documentclass{article}', '\\begin{document}', 'Hello.', '\\end{document}']],
  ['E682', ['  blubber \\LaTeX']],
  ['E711', ['This is my \\LaTeX\\ box.']],
  ['E725', ['var x = 1; // % $ \\begin{fake}', "function sprintf() { return '*'; }"]],
  ['E733', ['sample code line']],
  ['E748', ['public class HelloWorld {', '}']],
  ['E754', ['  This is the text which is saved by my own environment.']],
]);

test('each step 12 ID keeps full begin arguments, body and end lossless for LF/CRLF and fake ends', () => {
  for (const entry of step12Entries()) {
    const {name, definitions, begin, end} = entry;
    const parserInfo = literalEnvironmentOpening(begin, 0, name);
    assert.ok(parserInfo, name + ' opening');
    for (const eol of ['\n', '\r\n']) {
      const extras = BODY_EXTRAS.get(entry.id) ?? ['Example body {*} 中文'];
      const body = adversarialBody(name, extras);
      const source = begin + eol + body.replaceAll('\n', eol) + eol + end;
      const record = literalEnvironmentRecord(source, {environmentDefinitions: definitions});
      assert.equal(record.closed, true, `${entry.id} ${name} closed`);
      assert.equal(record.unbounded, false, `${entry.id} ${name} bounded`);
      assert.equal(record.source, source, `${entry.id} ${name} source`);
      assert.equal(record.begin, begin + eol, `${entry.id} ${name} begin`);
      assert.equal(record.beginLine, begin, `${entry.id} ${name} begin line`);
      assert.equal(record.body, body.replaceAll('\n', eol) + eol, `${entry.id} ${name} body`);
      assert.equal(record.end, end, `${entry.id} ${name} end`);
      assert.equal(record.endMarker, end, `${entry.id} ${name} end marker`);
      assert.equal(record.newline, eol === '\r\n' ? 'crlf' : 'lf', `${entry.id} ${name} newline`);
      assert.equal(record.argumentCounts.required,
        entry.parameters?.required ?? parserInfo.arguments.filter(arg => arg.kind === 'required').length,
        `${entry.id} ${name} required arguments`);
      assert.equal(record.arguments.length, parserInfo.arguments.length,
        `${entry.id} ${name} argument count`);
      assert.equal(record.safety, 'raw', `${entry.id} ${name} raw safety`);
      assert.ok(record.sideEffect?.sideEffects.length > 0, `${entry.id} ${name} side effects`);

      const node = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions})[0];
      assert.equal(node.type, 'raw', `${entry.id} ${name} Raw node`);
      assert.equal(node.attrs.source, source, `${entry.id} ${name} Raw source`);
      assert.equal(serialize(node), source, `${entry.id} ${name} Raw serialize`);
      assert.deepEqual(importBlocks(serialize(node), {
        engine: 'xelatex', environmentDefinitions: definitions,
      }), [node], `${entry.id} ${name} Raw reimport`);

      const header = entry.fixture ? fixtureHeader(entry) : fixtureHeader(p415Row(name));
      const full = header + '\\begin{document}' + eol + source + eol + '\\end{document}' + eol;
      const parsed = parseDocument(full);
      assert.ok(parsed, `${entry.id} ${name} full document`);
      assert.equal(parsed.start + parsed.blocks.join('') + parsed.end, full,
        `${entry.id} ${name} full bytes`);
      const documentDefinitions = loadEnvironmentDefinitions(parsed.start, {
        readFile: fileName => Object.hasOwn({
          ...providerFiles, ...(entry.fixture?.providerFiles ?? {}),
        }, fileName) ? ({...providerFiles, ...(entry.fixture?.providerFiles ?? {})})[fileName] : null,
      });
      const nodes = parsed.blocks.flatMap(block => importBlocks(block, {
        engine: 'xelatex', environmentDefinitions: documentDefinitions,
      }));
      assert.equal(nodes.some(item => item.type === 'codeBlock'), false,
        `${entry.id} ${name} never a codeBlock`);
      const exported = serialize({type: 'doc', content: nodes});
      assert.equal(exported.trimEnd(), (source + eol).trimEnd(),
        `${entry.id} ${name} full-document no-op export`);
      const reparsed = parseDocument(parsed.start + exported + parsed.end);
      assert.ok(reparsed, `${entry.id} ${name} reparse`);
      const reexported = serialize({type: 'doc', content: reparsed.blocks.flatMap(block =>
        importBlocks(block, {engine: 'xelatex', environmentDefinitions: documentDefinitions}))});
      assert.equal(reexported, exported, `${entry.id} ${name} reimport fixity`);
    }
  }
});

test('step 12 preserves filenames, braces, stars and nested option arguments verbatim', () => {
  const cases = [
    ['E364', '\\begin{VerbatimOut}[numbers=none,label={a, b}]{dir_{v2}/timeline_*.txt}', 'line'],
    ['E536', '\\begin{SaveVerbatim}[gobble=5,commandchars=\\\\\\{\\}]{Verb_{Env}*}', '    First'],
    ['E134', '\\begin{sourcecode}', '\\usepackage[use-files]{xsim}'],
    ['E381', '\\begin{fulldocumentlisting}{run pdflatex}', '\\documentclass{article}'],
    ['E682', '\\begin{code}[opt]', '  blubber \\LaTeX'],
    ['E711', '\\begin{exmyownlisting}[opt={x,y}]{example_{mylisting}}{My {externalized} example * box}', 'This is my \\LaTeX\\ box.'],
    ['E725', '\\begin{insDLJS}[processAnnotatedPlot]{plot_*.js}{Plot {Code} 中文}', "var x = '中文';"],
    ['E733', '\\begin{lstquestion}[pre={Explain \\TeX},listings={style={cnltx}}]', 'sample code line'],
    ['E748', '\\begin{myjava}', 'public class HelloWorld {}'],
    ['E754', '\\begin{myverbatim}', '  saved'],
  ];
  for (const [id, begin, body] of cases) {
    const row = ENVIRONMENT_ROWS.get(id);
    const {definitions} = loadRow(row);
    const name = row.name;
    const end = '\\end{' + name + '}';
    const source = begin + '\r\n\t' + body + '\r\n' + end;
    const record = literalEnvironmentRecord(source, {environmentDefinitions: definitions});
    assert.equal(record.closed, true, id);
    assert.equal(record.beginLine, begin, id);
    assert.equal(record.source, source, id);
    assert.equal(record.endMarker, end, id);
    const opening = literalEnvironmentOpening(source, 0, name);
    assert.equal(opening.arguments.map(argument => argument.raw).join(''),
      begin.slice(begin.indexOf('\\begin{' + name + '}') + ('\\begin{' + name + '}').length), id);
    const node = importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions})[0];
    assert.equal(node.type, 'raw', id);
    assert.equal(serialize(node), source, id);
  }
  for (const name of P415_NAMES) {
    const row = p415Row(name);
    const {definitions} = loadRow(row);
    const begin = '\\begin{' + name + '}[firstline=1,label={中文 *}]';
    const end = '\\end{' + name + '}';
    const source = begin + '\r\n  body {*}\r\n' + end;
    const record = literalEnvironmentRecord(source, {environmentDefinitions: definitions});
    assert.equal(record.closed, true, name);
    assert.equal(record.beginLine, begin, name);
    assert.equal(record.source, source, name);
    assert.equal(importBlocks(source, {engine: 'xelatex', environmentDefinitions: definitions})[0].type,
      'raw', name);
  }
});

test('definition-driven capture keeps hidden definitions inside side-effect bodies out of the document', () => {
  const hidden = loadEnvironmentDefinitions(
    '\\documentclass{article}\n\\usepackage{fancyvrb-ex}\n' +
    '\\begin{SideBySideExample}\n\\DefineVerbatimEnvironment{Leak}{Verbatim}{}\n' +
    '\\newtcblisting{LeakBox}{listing engine=minted,minted language=java}\n' +
    '\\end{SideBySideExample}\n' +
    '\\newenvironment{secretwrite}{\\begingroup\\tcbverbatimwrite{\\jobname_secret.tex}}' +
    '{\\endtcbverbatimwrite\\endgroup}\n');
  assert.equal(environmentOwner('Leak', hidden).owner, 'unresolved');
  assert.equal(environmentOwner('LeakBox', hidden).owner, 'unresolved');
  assert.equal(environmentOwner('secretwrite', hidden).owner, 'document');
  assert.equal(hidden.definitions.get('secretwrite').literal, true);
  assert.equal(literalCaptureEnvironments(hidden).has('secretwrite'), true);
  const captured = loadEnvironmentDefinitions(
    '\\documentclass{article}\n' +
    '\\newenvironment{secretwrite}{\\begingroup\\tcbverbatimwrite{x}}{\\endtcbverbatimwrite\\endgroup}\n' +
    '\\begin{secretwrite}\n\\newenvironment{InnerLeak}{A}{B}\n\\end{secretwrite}\n');
  assert.equal(environmentOwner('InnerLeak', captured).owner, 'unresolved');
  const sideEffectNames = literalCaptureEnvironments(
    loadEnvironmentDefinitions('\\documentclass{article}\n'));
  for (const entry of step12Entries()) {
    assert.equal(sideEffectNames.has(entry.name), true,
      entry.name + ' is captured as an opaque side-effect boundary without a provider');
  }
});

test('Raw source projection keeps untouched bytes through neighbor edits and undo/redo', () => {
  const source = fixtureFile('step12-raw.tex');
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const nodes = parsed.blocks.flatMap(block =>
    importBlocks(block, {engine: 'xelatex', environmentDefinitions: definitions}));
  const doc = {type: 'doc', content: nodes};
  const rawNodes = nodes.filter(node => node.type === 'raw');
  assert.equal(rawNodes.length, 15);
  assert.equal(nodes.some(node => node.type === 'codeBlock'), false);
  const rawSources = rawNodes.map(node => node.attrs.source);
  const projection = sourceProjection(source, doc, {environmentDefinitions: definitions});
  assert.ok(projection);
  assert.deepEqual(richSourceChanges(projection, doc), []);
  const edited = structuredClone(doc);
  edited.content.find(node => node.type === 'paragraph').content[0].text = 'Before edited.';
  const changes = richSourceChanges(projection, edited);
  assert.ok(changes?.length);
  const draft = applyChanges(source, changes);
  assert.equal(draft, source.replace('Before.', 'Before edited.'));
  const rawSource = draft.slice(draft.indexOf('\\begin{VerbatimOut}'),
    draft.indexOf('\\end{VerbatimOut}') + '\\end{VerbatimOut}'.length);
  assert.equal(rawSource, rawSources[0]);
  for (const raw of rawSources) assert.ok(draft.includes(raw), 'neighbor edit preserves Raw bytes');
  const undoProjection = sourceProjection(draft, edited, {environmentDefinitions: definitions});
  assert.equal(applyChanges(draft, richSourceChanges(undoProjection, doc)), source);
  assert.equal(applyChanges(draft, richSourceChanges(undoProjection, edited)), draft);
});
