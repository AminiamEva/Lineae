#!/usr/bin/env node
/**
 * Block 3A step 13 acceptance: document-custom environments (E196/E236/E399/E670),
 * memoir E636/E637/E670 boundaries, placeholder P368/P947, version-sensitive P630
 * and P191 duplicate declarations. Browser static checks only; no document-private
 * definitions are transplanted into a generic preview and no PDF success is claimed.
 *
 * Usage (from repository root):
 *   node tests/bib/block-3a-step13.mjs [--out=<report.json>]
 */

import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {createToolchain} from './compile/lib/tools.mjs';
import {
  acronymVersionCapability, referencePackageConfiguration,
} from '../../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
} from '../../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../../apps/web/latex/document.mjs';
import {createGlossaryContext} from '../../apps/web/latex/glossaries.mjs';
import {createAcronymContext} from '../../apps/web/latex/acronyms.mjs';
import {importBlocks, serialize} from '../../apps/web/src/editor/latex-codec.js';
import * as refs from '../../apps/web/src/editor/references.js';
import {sourceProjection, richSourceChanges} from '../../apps/web/src/editor/source-sync.js';

const arg = name => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null;
const outArg = arg('out') ? resolve(arg('out')) : null;
const toolchain = createToolchain({engine: 'xelatex', driver: 'latexmk'});
process.on('exit', () => toolchain.cleanup());

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119');
const corpus = (...parts) => join(CORPUS, ...parts);
const have = file => existsSync(file);
const sha256 = value => createHash('sha256').update(value).digest('hex');

function extractEnv(text, env) {
  const token = '\\begin{' + env + '}';
  const start = text.indexOf(token);
  if (start < 0) return null;
  let depth = 0;
  let end = -1;
  const re = new RegExp('\\\\(begin|end)\\{(?:' + env + ')\\}', 'g');
  re.lastIndex = start;
  for (let match; (match = re.exec(text));) {
    depth += match[1] === 'begin' ? 1 : -1;
    if (depth === 0) {
      end = match.index + match[0].length;
      break;
    }
  }
  return end > 0 ? text.slice(start, end) : null;
}

function loadModel(source, {readFile = null} = {}) {
  const parsed = parseDocument(source);
  if (!parsed) return null;
  const definitions = loadEnvironmentDefinitions(parsed.start, {readFile});
  const doc = {
    type: 'doc',
    content: parsed.blocks.flatMap(block => importBlocks(block, {
      engine: 'xelatex', environmentDefinitions: definitions,
    })),
  };
  return {parsed, definitions, doc};
}

function editText(doc, search, replacement) {
  const edited = structuredClone(doc);
  let found = false;
  const walk = node => {
    if (found) return;
    if (node.type === 'text' && typeof node.text === 'string' && node.text.includes(search)) {
      node.text = node.text.replace(search, replacement);
      found = true;
      return;
    }
    for (const child of node.content ?? []) walk(child);
  };
  walk(edited);
  return {edited, found};
}

async function historyCheck(model, search, replacement, keep = []) {
  const {Schema} = await import('@tiptap/pm/model');
  const {EditorState} = await import('@tiptap/pm/state');
  const {history, undo, redo} = await import('@tiptap/pm/history');
  const spec = new Schema({
    nodes: {
      doc: {content: 'block*'},
      paragraph: {group: 'block', content: 'inline*'},
      text: {group: 'inline'},
      raw: {group: 'block', atom: true, attrs: {source: {default: ''}}},
    },
  });
  const doc = spec.nodeFromJSON(model.doc);
  let state = EditorState.create({schema: spec, doc, plugins: [history()]});
  const output = () => serialize(state.doc.toJSON());
  const before = output();
  let position = null;
  state.doc.descendants((node, pos) => {
    if (node.isText && position == null && node.text.includes(search)) position = pos;
  });
  if (position == null) return {history: false, error: 'history text missing'};
  state = state.apply(state.tr.insertText(replacement + ' ', position).setMeta('addToHistory', true));
  const after = output();
  if (!after.includes(replacement)) return {history: false, error: 'history edit missing'};
  for (const bytes of keep) if (!after.includes(bytes)) return {history: false, error: 'history lost bytes'};
  let transaction = null;
  if (!undo(state, next => { transaction = next; })) return {history: false, error: 'undo unavailable'};
  state = state.apply(transaction);
  if (output() !== before) return {history: false, error: 'undo mismatch'};
  transaction = null;
  if (!redo(state, next => { transaction = next; })) return {history: false, error: 'redo unavailable'};
  state = state.apply(transaction);
  if (output() !== after) return {history: false, error: 'redo mismatch'};
  return {history: true};
}

async function documentCase(name, source, {readFile = null, rawSource = null, keep = [], edit = null, skipHistory = false} = {}) {
  const errors = [];
  const fail = message => errors.push(message);
  const model = loadModel(source, {readFile});
  if (!model) return {name, status: 'FAIL', errors: ['parseDocument returned null']};
  const body = source.slice(model.parsed.start.length, source.length - model.parsed.end.length);
  const serialized = serialize(model.doc);
  const roundtrip = serialized === body && model.parsed.start + serialized + model.parsed.end === source;
  if (!roundtrip) fail('import/export byte mismatch');
  const again = loadModel(model.parsed.start + serialized + model.parsed.end, {readFile});
  const reimport = Boolean(again) && JSON.stringify(again.doc) === JSON.stringify(model.doc);
  if (!reimport) fail('re-import model mismatch');
  const blockTypes = model.doc.content.map(node => node.type);
  if (rawSource !== null) {
    const raw = model.doc.content.find(node => node.type === 'raw' && node.attrs.source === rawSource);
    if (!raw) fail('expected Raw bytes missing');
    if (raw && serialize(raw) !== rawSource) fail('Raw node serialization mismatch');
  }
  let projection = false;
  if (edit) {
    const change = editText(model.doc, edit.search, edit.replacement);
    if (!change.found) fail('projection edit text missing');
    else {
      const projected = sourceProjection(source, model.doc);
      const changes = projected ? richSourceChanges(projected, change.edited, {editProse: true}) : null;
      const changed = Array.isArray(changes) && changes.length
        ? changes.toReversed().reduce((value, item) =>
          value.slice(0, item.from) + item.insert + value.slice(item.to), source)
        : null;
      projection = changed === source.replace(edit.search, edit.replacement);
      if (!projection) fail('projection edit changed unrelated bytes');
      else {
        for (const bytes of keep) if (!changed.includes(bytes)) fail('projection dropped bytes');
        const reloaded = loadModel(changed, {readFile});
        if (!reloaded || serialize(reloaded.doc) !==
            changed.slice(reloaded.parsed.start.length, changed.length - reloaded.parsed.end.length)) {
          fail('edited source re-import mismatch');
        }
      }
    }
  }
  let history = {history: false, skipped: true};
  if (edit && !skipHistory) {
    history = await historyCheck(model, edit.historySearch ?? edit.search, edit.historyReplacement ?? edit.replacement,
      keep.filter(bytes => !model.parsed.start.includes(bytes) || model.doc.content.some(node =>
        node.type === 'raw' && node.attrs.source.includes(bytes))));
    if (!history.history) fail(history.error ?? 'history mismatch');
  }
  return {
    name, status: errors.length ? 'FAIL' : 'PASS', errors,
    roundtrip, reimport, projection, history: history.history ?? null,
    blockTypes, serializedBytes: Buffer.byteLength(serialized, 'utf8'),
  };
}

async function main() {
  const report = {
    step: 13,
    date: '2026-12-16',
    scope: 'static browser checks and corpus evidence; document-private definitions are never transplanted into a generic preview',
    tools: Object.fromEntries(Object.entries(toolchain.commands ?? {}).map(([name, command]) => [name, {command}])),
    versions: toolchain.versions?.().versions ?? {},
    externalToolsExecuted: false,
    pdf: {
      status: 'not-applicable',
      reason: 'Step 13 targets remain feature-gated Raw or non-executable placeholder/version-sensitive declarations; no supported visible output exists to compare, and corpus snippets are evidence rather than standalone compile cases. No PDF success is fabricated.',
    },
    corpus: {root: CORPUS, files: []},
    cases: [],
    browser: {status: 'PASS', errors: [], checks: {}},
    history: {status: 'PASS', errors: []},
    unverified: [
      'No new XeLaTeX/PDF run is used as evidence for E196/E236/E399/E670/E636/E637 snippets: these are document-private or corpus code-example contexts kept byte-faithful Raw, not supported visible output; compiled-PDF behavior remains with the original document classes.',
      'P630 accro accsupp is pinned to the installed acro 3.8 (2022/04/01); historical TeX Live/acro behavior for accsupp is not verified or claimed.',
      'P191 corpus active preamble declares no biblatex-chicago load; inline examples are preserved byte-faithfully. Duplicate active declaration behavior is verified with synthetic documents using the first effective configuration.',
      'memman.tex contains theindex/theglossary/bibitemlist in lcode/prose contexts only and memoir.cls is not present in the corpus; memoir class-file ownership is verified with a synthetic class reader boundary.',
      'Full CRLF documents retain exact Raw environment bytes, but the existing canonical paragraph serializer emits LF separators for edited paragraphs; only Raw node bytes and fragment round-tripping are claimed for CRLF.',
    ],
    failures: 0,
  };
  const caseErrors = [];
  const addCase = record => {
    report.cases.push(record);
    if (record.status !== 'PASS') {
      report.failures += 1;
      caseErrors.push(record.name);
    }
    console.log(`${record.status}: ${record.name}${record.errors?.length ? ' - ' + record.errors.join('; ') : ''}`);
  };
  const recordCase = async (name, source, options, extra = {}) => {
    const record = await documentCase(name, source, options);
    addCase({...record, ...extra});
    return record;
  };

  // 1. Synthetic document-custom environments E196/E236/E399/E670.
  const customCases = [
    {
      name: 'E196-bibexample-local',
      env: 'bibexample',
      preamble: String.raw`\documentclass{article}
\usepackage{jurabib}
\newenvironment{bibexample}{\begin{list}{}{\setlength{\leftmargin}{2em}}}{\end{list}}
\begin{document}
`,
      body: String.raw`\begin{bibexample}
\item \textbf{Brinkmann, Franz~Josef:} Der Zugang der Willenserklärungen, 中文引用.
\end{bibexample}`,
    },
    {
      name: 'E236-bibsample-local',
      env: 'bibsample',
      preamble: String.raw`\documentclass{article}
\usepackage[style=authoryear]{biblatex}
\newenvironment{bibsample}{\begin{list}{}{}}{\end{list}}
\begin{document}
`,
      body: String.raw`\begin{bibsample}
\item Doe 2000
\item Doe 2017
\end{bibsample}`,
    },
    {
      name: 'E399-citations-local',
      env: 'citations',
      preamble: String.raw`\documentclass{ltnews}
\newenvironment{citations}{\begin{itemize}}{\end{itemize}}
\begin{document}
`,
      body: String.raw`\begin{citations}
\item[\LaTeX: A Document Preparation System] 中文说明。
\end{citations}`,
    },
    {
      name: 'E670-bibitemlist-local',
      env: 'bibitemlist',
      preamble: String.raw`\documentclass{memoir}
\newenvironment{bibitemlist}{\begin{list}{}{}}{\end{list}}
\begin{document}
`,
      body: String.raw`\begin{bibitemlist}
\item[Knuth] The TeXbook, 1984.
\end{bibitemlist}`,
    },
  ];
  for (const item of customCases) {
    const source = item.preamble + 'Before prose 中文.\n\n' + item.body + '\n\nAfter prose.\n\n\\end{document}\n';
    const model = loadModel(source);
    const owner = model ? environmentOwner(item.env, model.definitions) : null;
    if (!owner || owner.owner !== 'document' || owner.origin !== 'document') {
      addCase({name: item.name, status: 'FAIL', errors: [`owner ${JSON.stringify(owner)}`]});
      continue;
    }
    await recordCase(item.name, source, {
      rawSource: item.body,
      keep: [item.body],
      edit: {search: 'Before prose 中文.', replacement: 'Edited prose 中文.'},
    }, {selectors: [item.env], owner});
  }

  // 2. Corpus evidence for E196/E236/E399.
  const corpusCases = [
    ['E196-jbendoc', 'data/paper/ctan/ctan-jurabib/package/jurabib/docs/english/jbendoc.tex', 'bibexample', 'utf8', null, 'document', null],
    ['E196-jbgerdoc', 'data/paper/ctan/ctan-jurabib/package/jurabib/docs/german/jbgerdoc.tex', 'bibexample', 'latin1', null, 'document', null],
    ['E236-a50', 'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/50-style-authoryear.tex', 'bibsample', 'utf8', null, 'document', null],
    ['E236-a51', 'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/51-style-authoryear-ibid.tex', 'bibsample', 'utf8', null, 'document', null],
    ['E236-a52', 'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/52-style-authoryear-comp.tex', 'bibsample', 'utf8', null, 'document', null],
    ['E236-a53', 'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/53-style-authoryear-icomp.tex', 'bibsample', 'utf8', null, 'document', null],
    ['E399-ltx3info', 'data/paper/ctan/ctan-fontenc/package/base/ltx3info.tex', 'citations', 'utf8', null, 'document', null],
    ['E399-ltnews01', 'data/paper/ctan/ctan-fontenc/package/base/ltnews01.tex', 'citations', 'utf8', 'data/paper/ctan/ctan-fontenc/package/base/ltnews.cls', 'ltnews.cls', 'ltnews.cls'],
  ];
  for (const [name, relative, env, encoding, classRelative, expectedOrigin, fileName] of corpusCases) {
    const file = corpus(...relative.split('/'));
    if (!have(file)) {
      addCase({name, status: 'SKIP', errors: ['corpus file missing'], corpus: {path: file, exists: false}});
      continue;
    }
    const buffer = readFileSync(file);
    const text = buffer.toString(encoding);
    const readFile = classRelative
      ? candidate => candidate === fileName ? readFileSync(corpus(...classRelative.split('/')), encoding) : null
      : null;
    const parsed = parseDocument(text);
    if (!parsed) {
      addCase({name, status: 'FAIL', errors: ['corpus parseDocument null'], corpus: {path: file, exists: true}});
      continue;
    }
    const definitions = loadEnvironmentDefinitions(parsed.start, {readFile});
    const owner = environmentOwner(env, definitions);
    const snippet = extractEnv(text, env);
    const occurrences = (text.match(new RegExp('\\\\begin\\{' + env + '\\}', 'g')) ?? []).length;
    const source = parsed.start + 'Before prose 中文.\n\n' + snippet + '\n\nAfter prose.\n\n\\end{document}\n';
    const record = await documentCase(name, source, {
      readFile,
      rawSource: snippet,
      keep: [snippet],
      edit: {search: 'Before prose 中文.', replacement: 'Edited prose 中文.'},
    });
    if (owner.owner !== 'document' || owner.origin !== expectedOrigin) {
      record.status = 'FAIL';
      record.errors.push(`owner ${JSON.stringify(owner)} expected document/${expectedOrigin}`);
    }
    report.corpus.files.push({
      path: file, exists: true, encoding, sha256: sha256(buffer), bytes: buffer.length,
      env, occurrences, snippetLength: snippet.length, snippetSha256: sha256(snippet),
    });
    addCase({...record, selectors: [env], owner, corpus: {path: file, occurrences}});
  }

  // 3. Memoir E636/E637/E670 boundaries and memman lcode evidence.
  const memoirClass = String.raw`\ProvidesClass{memoir}
\newenvironment{theindex}{\begin{theindexfile}}{\end{theindexfile}}
\newenvironment{theglossary}{G}{G}
\newenvironment{bibitemlist}{B}{B}
`;
  const readMemoir = name => name === 'memoir.cls' ? memoirClass : null;
  const memoirSource = String.raw`\documentclass{memoir}
\usepackage{makeidx}
\makeindex
\usepackage{glossaries}
\begin{document}
Before prose 中文.

\begin{theindex}
\item Alpha, 1
\end{theindex}

\begin{theglossary}
\glossentry{api}{}
\end{theglossary}

\begin{bibitemlist}
\item[Knuth] The TeXbook.
\end{bibitemlist}

After prose.

\end{document}
`;
  const memoirModel = loadModel(memoirSource, {readFile: readMemoir});
  const memoirOwners = Object.fromEntries(['theindex', 'theglossary', 'bibitemlist'].map(env =>
    [env, environmentOwner(env, memoirModel.definitions)]));
  const memoirRecord = await documentCase('E636-E637-E670-memoir-class-file', memoirSource, {
    readFile: readMemoir,
    keep: [extractEnv(memoirSource, 'theindex'), extractEnv(memoirSource, 'theglossary'), extractEnv(memoirSource, 'bibitemlist')],
    edit: {search: 'Before prose 中文.', replacement: 'Edited prose 中文.'},
  });
  if (!Object.values(memoirOwners).every(owner => owner.owner === 'document' && owner.origin === 'memoir.cls')) {
    memoirRecord.status = 'FAIL';
    memoirRecord.errors.push('memoir class-file owner mismatch');
  }
  const classPreamble = memoirSource.slice(0, memoirSource.indexOf('\\begin{document}'));
  const glossaryContext = createGlossaryContext(memoirSource, {
    preamble: classPreamble, environmentDefinitions: memoirModel.definitions, documentClass: 'memoir',
  });
  if (glossaryContext.valid !== false || !glossaryContext.diagnostics.includes('glossary-owner-unresolved')) {
    memoirRecord.status = 'FAIL';
    memoirRecord.errors.push(`glossary diagnostics ${glossaryContext.diagnostics}`);
  }
  addCase({...memoirRecord, selectors: ['E636', 'E637', 'E670'], owners: memoirOwners,
    glossaryDiagnostics: glossaryContext.diagnostics});

  const memoirNoFile = String.raw`\documentclass{memoir}
\usepackage{makeidx}
\makeindex
\usepackage{glossaries}
\begin{document}
Before prose.

\begin{theindex}
\item Alpha, 1
\end{theindex}

\begin{theglossary}
\glossentry{api}{}
\end{theglossary}

\begin{bibitemlist}
\item[Knuth] The TeXbook.
\end{bibitemlist}

After prose.

\end{document}
`;
  const noFileModel = loadModel(memoirNoFile);
  const noFileOwners = Object.fromEntries(['theindex', 'theglossary', 'bibitemlist'].map(env =>
    [env, environmentOwner(env, noFileModel.definitions)]));
  const noFileRecord = await documentCase('E636-E637-E670-memoir-no-class-file', memoirNoFile, {
    keep: [extractEnv(memoirNoFile, 'theindex'), extractEnv(memoirNoFile, 'theglossary'), extractEnv(memoirNoFile, 'bibitemlist')],
    edit: {search: 'Before prose.', replacement: 'Edited prose.'},
  });
  if (noFileOwners.theindex.owner !== 'unresolved' || noFileOwners.theglossary.owner !== 'package' ||
      noFileOwners.bibitemlist.owner !== 'unresolved') {
    noFileRecord.status = 'FAIL';
    noFileRecord.errors.push('memoir no-file owner mismatch');
  }
  addCase({...noFileRecord, selectors: ['E636', 'E637', 'E670'], owners: noFileOwners});

  const memmanFile = corpus('data', 'paper', 'ctan', 'ctan-memoir', 'package', 'memoir', 'doc-src', 'memman.tex');
  if (have(memmanFile)) {
    const memman = readFileSync(memmanFile, 'utf8');
    const memDefinitions = loadEnvironmentDefinitions('\\documentclass{memoir}\n');
    const snippets = {};
    const errors = [];
    for (const token of ['\\begin{theindex}', '\\begin{theglossary}', '\\begin{bibitemlist}']) {
      const at = memman.indexOf(token);
      if (at < 0) { errors.push(`${token} missing`); continue; }
      const start = memman.lastIndexOf('\\begin{lcode}', at);
      const end = memman.indexOf('\\end{lcode}', start) + '\\end{lcode}'.length;
      const snippet = memman.slice(start, end);
      const nodes = importBlocks(snippet, {engine: 'xelatex', environmentDefinitions: memDefinitions});
      if (nodes.length !== 1 || nodes[0].type !== 'raw' || serialize(nodes[0]) !== snippet.trimEnd()) {
        errors.push(`${token} lcode Raw mismatch`);
      }
      snippets[token] = {length: snippet.length, sha256: sha256(snippet), blockType: nodes[0]?.type};
    }
    for (const env of ['theindex', 'theglossary', 'bibitemlist']) {
      if (environmentOwner(env, memDefinitions).owner !== 'unresolved') errors.push(`${env} owner resolved unexpectedly`);
    }
    report.corpus.files.push({path: memmanFile, exists: true, encoding: 'utf8', sha256: sha256(memman), bytes: Buffer.byteLength(memman, 'utf8')});
    addCase({name: 'E636-E637-E670-memman-lcode', status: errors.length ? 'FAIL' : 'PASS', errors,
      selectors: ['E636', 'E637', 'E670'], snippets});
  }

  // 4. P368/P947 placeholder declarations.
  for (const [name, packageName, command, options] of [
    ['P368-biblatex-placeholder', 'biblatex', 'parencite', String.raw`\usepackage[...]{biblatex}`],
    ['P947-natbib-placeholder', 'natbib', 'citep', String.raw`\usepackage[...]{natbib}`],
  ]) {
    const errors = [];
    const declaration = options;
    const source = `\\documentclass{article}\n${declaration}\n\\begin{document}\nLiteral ... text and 中文.\n\n\\end{document}\n`;
    const view = referencePackageConfiguration(source, {engine: 'xelatex'});
    const provider = view.byName[packageName];
    if (!provider) errors.push('provider missing');
    else {
      if (provider.optionsRaw !== '...') errors.push(`optionsRaw ${provider.optionsRaw}`);
      if (JSON.stringify(provider.placeholderOptions) !== JSON.stringify(['...'])) errors.push('placeholderOptions mismatch');
      if (provider.placeholder !== true || provider.executable !== false || provider.backend !== null) errors.push('provider flags mismatch');
      if (source.slice(provider.from, provider.to) !== declaration) errors.push('declaration slice mismatch');
    }
    const configuration = refs.citationConfiguration(source);
    if (!configuration || configuration.supported !== false || configuration.executable !== false ||
        configuration.placeholder !== true || !/placeholder/i.test(configuration.reason)) {
      errors.push('citation configuration not placeholder-gated');
    }
    if (refs.formatCitation({command, key: 'one'}, {preamble: source}) !== null) errors.push('formatCitation not null');
    const model = loadModel(source);
    const record = await documentCase(name, source, {
      keep: [declaration],
      edit: {search: 'Literal ... text and 中文.', replacement: 'Edited ... text and 中文.'},
    });
    if (packageName === 'biblatex' &&
        environmentOwner('refsection', loadEnvironmentDefinitions(source)).owner !== 'unresolved') {
      errors.push('refsection resolved for placeholder');
    }
    addCase({...record, status: record.status === 'FAIL' || errors.length ? 'FAIL' : 'PASS',
      errors: [...record.errors, ...errors], selectors: [name.slice(0, 4)],
      provider: provider ? {
        optionsRaw: provider.optionsRaw, placeholder: provider.placeholder, executable: provider.executable,
        backend: provider.backend, placeholderOptions: provider.placeholderOptions,
      } : null,
      configuration: configuration ? {
        family: configuration.family, supported: configuration.supported, executable: configuration.executable,
        placeholder: configuration.placeholder, backend: configuration.backend ?? null, reason: configuration.reason,
      } : null});
  }

  // 5. P630 version-sensitive acro accsupp.
  {
    const errors = [];
    const source = String.raw`\documentclass{article}
\usepackage[accsupp]{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface,accsupp={spoken}}
\begin{document}
Before prose 中文.

After prose.

\end{document}
`;
    const preamble = source.slice(0, source.indexOf('\\begin{document}'));
    const view = referencePackageConfiguration(source, {engine: 'xelatex'});
    const provider = view.byName.acro;
    if (!provider) errors.push('acro provider missing');
    else {
      if (provider.optionsRaw !== 'accsupp') errors.push('optionsRaw mismatch');
      if (JSON.stringify(provider.semanticOptions) !== JSON.stringify(['accsupp'])) errors.push('semanticOptions mismatch');
      if (provider.versionCapabilities?.pinnedVersion !== '3.8' ||
          provider.versionCapabilities?.pinnedDate !== '2022/04/01') errors.push('version pin mismatch');
      if (provider.versionCapabilities?.loadOptionAccsupp !== false ||
          provider.versionCapabilities?.propertyAccsupp !== false ||
          provider.versionCapabilities?.accsuppRewrite !== false) errors.push('accsupp capability flags mismatch');
      if (acronymVersionCapability(provider)?.version !== '3.8') errors.push('capability version mismatch');
    }
    const acronym = createAcronymContext(source, {
      preamble, environmentDefinitions: loadEnvironmentDefinitions(preamble),
    });
    if (acronym.valid !== false || JSON.stringify(acronym.diagnostics) !== JSON.stringify(['acro-options-unsupported'])) {
      errors.push(`acronym diagnostics ${acronym.diagnostics}`);
    }
    const record = await documentCase('P630-acro-accsupp-version-sensitive', source, {
      keep: ['\\usepackage[accsupp]{acro}', 'accsupp={spoken}'],
      edit: {search: 'Before prose 中文.', replacement: 'Edited prose 中文.'},
    });
    let corpusRecord = null;
    const exsheetsFile = corpus('data', 'paper', 'ctan', 'ctan-exsheets', 'package', 'exsheets', 'exsheets_en.tex');
    if (have(exsheetsFile)) {
      const exsheets = readFileSync(exsheetsFile, 'utf8');
      const exView = referencePackageConfiguration(exsheets, {engine: 'xelatex'});
      const exProvider = exView.byName.acro;
      if (!exProvider || exProvider.optionsRaw !== 'accsupp' ||
          exsheets.slice(exProvider.from, exProvider.to) !== '\\usepackage[accsupp]{acro}' ||
          exProvider.versionCapabilities?.pinnedVersion !== '3.8' ||
          exProvider.versionCapabilities?.accsuppRewrite !== false) {
        errors.push('exsheets acro provider mismatch');
      }
      if (!/accsupp\s*=\s*FAQ/.test(exsheets)) errors.push('exsheets accsupp property missing');
      report.corpus.files.push({
        path: exsheetsFile, exists: true, encoding: 'utf8', sha256: sha256(exsheets),
        bytes: Buffer.byteLength(exsheets, 'utf8'),
      });
      corpusRecord = {path: exsheetsFile, optionsRaw: exProvider?.optionsRaw,
        slice: exProvider ? exsheets.slice(exProvider.from, exProvider.to) : null,
        versionCapabilities: exProvider?.versionCapabilities};
    }
    addCase({...record, status: record.status === 'FAIL' || errors.length ? 'FAIL' : 'PASS',
      errors: [...record.errors, ...errors], selectors: ['P630'], provider: provider ? {
        optionsRaw: provider.optionsRaw, semanticOptions: provider.semanticOptions,
        versionCapabilities: provider.versionCapabilities,
      } : null, acronymDiagnostics: acronym.diagnostics, corpus: corpusRecord});
  }

  // 6. P191 duplicate declarations and corpus examples.
  {
    const errors = [];
    const source = String.raw`\documentclass{article}
\usepackage{biblatex-chicago}
\usepackage[authordate,backend=biber]{biblatex-chicago}
\begin{document}
Inline \verb|\usepackage[notes,short,backend=biber]{biblatex-chicago}| and 中文 prose.

\begin{verbatim}
\usepackage[authordate-trad,backend=biber]{biblatex-chicago}
\end{verbatim}

Final prose with $x^2$.

\end{document}
`;
    const preamble = source.slice(0, source.indexOf('\\begin{document}'));
    const view = referencePackageConfiguration(preamble, {engine: 'xelatex'});
    const provider = view.providers.find(entry => entry.name === 'biblatex-chicago');
    if (!provider || provider.loads.length !== 2 || provider.repeatedLoads.length !== 1 ||
        provider.optionClashes.length !== 1) errors.push('duplicate provider tracking mismatch');
    const configuration = refs.citationConfiguration(preamble);
    if (!configuration || configuration.style !== 'chicago-notes' || configuration.styleMode !== 'notes' ||
        configuration.styleSource !== 'default' || configuration.optionValues?.authordate !== undefined ||
        configuration.executable !== false || configuration.backend !== null || configuration.supported !== false) {
      errors.push('duplicate configuration first-effective mismatch');
    }
    const record = await documentCase('P191-biblatex-chicago-duplicate', source, {
      keep: ['\\usepackage{biblatex-chicago}', '\\usepackage[authordate,backend=biber]{biblatex-chicago}'],
      edit: {search: 'Final prose with', replacement: 'Edited prose with'},
      skipHistory: true,
    });
    const plainSource = preamble + '\\begin{document}\nBefore prose 中文.\n\n\\end{document}\n';
    const plainModel = loadModel(plainSource);
    const plainHistory = plainModel
      ? await historyCheck(plainModel, 'Before prose', 'Edited prose', ['Before prose 中文.'])
      : {history: false, error: 'plain model missing'};
    record.history = plainHistory.history;
    if (!plainHistory.history) errors.push(plainHistory.error ?? 'P191 prose history mismatch');
    const model = loadModel(source);
    const serialized = model ? serialize(model.doc) : '';
    if (!serialized.includes('\\verb|\\usepackage[notes,short,backend=biber]{biblatex-chicago}|') ||
        !serialized.includes('\\usepackage[authordate-trad,backend=biber]{biblatex-chicago}')) {
      errors.push('inline examples missing');
    }
    if (model && (!model.parsed.start.includes('\\usepackage{biblatex-chicago}') ||
        !model.parsed.start.includes('\\usepackage[authordate,backend=biber]{biblatex-chicago}'))) {
      errors.push('declarations missing from preamble');
    }
    let corpusRecord = null;
    const p191File = corpus('data', 'paper', 'ctan', 'ctan-biblatex-chicago', 'package', 'biblatex-chicago', 'doc', 'biblatex-chicago.tex');
    if (have(p191File)) {
      const textBuffer = readFileSync(p191File);
      const text = textBuffer.toString('latin1');
      const corpusView = referencePackageConfiguration(text, {engine: 'xelatex'});
      const parsed = parseDocument(text);
      if (corpusView.providers.length !== 0) errors.push('corpus inline examples misread as active loads');
      if (!parsed) errors.push('corpus parseDocument null');
      else {
        const definitions = loadEnvironmentDefinitions(parsed.start);
        const nodes = parsed.blocks.flatMap(block => importBlocks(block, {
          engine: 'xelatex', environmentDefinitions: definitions,
        }));
        const output = serialize({type: 'doc', content: nodes});
        if (!output.includes('\\usepackage[notes,short,backend=biber]{biblatex-chicago}') ||
            !output.includes('\\usepackage[authordate,backend=biber]{biblatex-chicago}')) {
          errors.push('corpus examples missing after import/export');
        }
        corpusRecord = {
          path: p191File, exists: true, sha256: sha256(textBuffer), bytes: textBuffer.length,
          preambleStartLength: parsed.start.length, activeProviders: corpusView.providers.map(entry => entry.name),
          importedBlocks: nodes.length, serializedBytes: Buffer.byteLength(output, 'utf8'),
          examplesPreserved: true,
        };
      }
      report.corpus.files.push({path: p191File, exists: true, encoding: 'latin1', sha256: sha256(textBuffer), bytes: textBuffer.length});
    }
    addCase({...record, status: record.status === 'FAIL' || errors.length ? 'FAIL' : 'PASS',
      errors: [...record.errors, ...errors], selectors: ['P191'], provider: provider ? {
        loads: provider.loads.map(load => ({source: load.source ?? null})),
        repeatedLoads: provider.repeatedLoads.length, optionClashes: provider.optionClashes.length,
      } : null, configuration: configuration ? {
        style: configuration.style, styleMode: configuration.styleMode, styleSource: configuration.styleSource,
        executable: configuration.executable, backend: configuration.backend, supported: configuration.supported,
      } : null, corpus: corpusRecord});
  }

  // 7. Browser priority/malformed counterexamples and E636 owner checks.
  {
    const errors = [];
    const files = {
      'report.cls': String.raw`\ProvidesClass{report}
\newenvironment{theindex}{\begin{theindexfile}}{\end{theindexfile}}
\newenvironment{theglossary}{G}{G}
\newenvironment{bibitemlist}{B}{B}
`,
      'jurabib.sty': String.raw`\ProvidesPackage{jurabib}
\newenvironment{bibexample}{S}{S}
`,
    };
    const readFile = name => files[name] ?? null;
    const local = loadEnvironmentDefinitions(String.raw`\documentclass{report}
\usepackage{makeidx,glossaries,jurabib}
\newenvironment{theindex}{LOCAL I}{LOCAL E}
\renewenvironment{bibexample}{LOCAL B}{LOCAL E}
`, {readFile});
    if (environmentOwner('theindex', local).origin !== 'document') errors.push('local theindex lost priority');
    if (environmentOwner('bibexample', local).origin !== 'document') errors.push('local bibexample lost priority');
    if (environmentOwner('bibitemlist', local).origin !== 'report.cls') errors.push('class file bibitemlist owner mismatch');
    const fresh = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage{jurabib}
`);
    for (const env of ['bibexample', 'bibsample', 'citations', 'bibitemlist']) {
      if (environmentOwner(env, fresh).owner !== 'unresolved') errors.push(`${env} resolved without definition`);
    }
    const definitions = loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage{jurabib}
\newenvironment{bibexample}{A}{B}
\newenvironment{bibsample}[1]{A}{B}
\newenvironment{citations}{A}{B}
\newenvironment{bibitemlist}[1]{A}{B}
`);
    const counterexamples = [
      ['unclosed', String.raw`\begin{bibitemlist}
\item orphan {brace`],
      ['illegal-parameters', String.raw`\begin{bibsample}[ok]{extra}
\item Doe 2000
\end{bibsample}`],
      ['unknown-macro', String.raw`\begin{bibexample}
\item \unknownmacro{x}
\end{bibexample}`],
      ['comment', String.raw`\begin{citations}
% keep comment
\item[LaTeX] Text.
\end{citations}`],
    ];
    const malformed = {};
    for (const [name, counterSource] of counterexamples) {
      const nodes = importBlocks(counterSource, {engine: 'xelatex', environmentDefinitions: definitions});
      const ok = nodes.length === 1 && nodes[0].type === 'raw' && nodes[0].attrs.source === counterSource &&
        serialize(nodes[0]) === counterSource;
      malformed[name] = ok;
      if (!ok) errors.push(`${name} not byte-faithful Raw`);
    }
    const crlf = String.raw`\begin{bibexample}` + '\r\n' + String.raw`\item Doe, 2000.` + '\r\n' + String.raw`\end{bibexample}`;
    const crlfNodes = importBlocks(crlf, {engine: 'xelatex', environmentDefinitions: definitions});
    const crlfOk = crlfNodes.length === 1 && crlfNodes[0].type === 'raw' &&
      crlfNodes[0].attrs.source === crlf && serialize(crlfNodes[0]) === crlf;
    if (!crlfOk) errors.push('CRLF Raw bytes mismatch');
    const depthSource = String.raw`\begin{quote}
Nested.
\end{quote}`;
    const depthNodes = importBlocks(depthSource, {
      engine: 'xelatex', environmentDefinitions: definitions, environmentDepth: 33,
    });
    const depthOk = depthNodes.length === 1 && depthNodes[0].type === 'raw' && depthNodes[0].attrs.source === depthSource;
    if (!depthOk) errors.push('depth limit not Raw');
    const e636Owners = {
      package: environmentOwner('theglossary', loadEnvironmentDefinitions(String.raw`\documentclass{article}
\usepackage{glossaries}
`)),
      memoirNoFile: environmentOwner('theglossary', loadEnvironmentDefinitions(String.raw`\documentclass{memoir}
`)),
      local: environmentOwner('theglossary', loadEnvironmentDefinitions(String.raw`\documentclass{article}
\renewenvironment{theglossary}{}{}
\usepackage{glossaries}
`)),
    };
    if (e636Owners.package.owner !== 'package' || e636Owners.memoirNoFile.owner !== 'unresolved' ||
        e636Owners.local.owner !== 'document') errors.push('E636 owner boundary mismatch');
    report.browser.errors = errors;
    report.browser.status = errors.length ? 'FAIL' : 'PASS';
    report.browser.checks = {
      priority: {localTheindex: environmentOwner('theindex', local).origin,
        localBibexample: environmentOwner('bibexample', local).origin,
        classBibitemlist: environmentOwner('bibitemlist', local).owner + ':' + environmentOwner('bibitemlist', local).origin},
      malformed, crlfRawBytes: crlfOk, depthLimitRaw: depthOk, e636Owners,
    };
    if (errors.length) {
      report.failures += 1;
      caseErrors.push('browser');
    }
    console.log(`${report.browser.status}: browser priority/malformed/E636 checks${errors.length ? ' - ' + errors.join('; ') : ''}`);
  }

  report.history.status = report.cases.every(entry => entry.history !== false) ? 'PASS' : 'FAIL';
  report.history.errors = report.cases.filter(entry => entry.history === false).map(entry => entry.name);
  if (report.history.status !== 'PASS') {
    report.failures += 1;
    caseErrors.push('history');
  }

  if (outArg) {
    mkdirSync(resolve(outArg, '..'), {recursive: true});
    writeFileSync(outArg, JSON.stringify(report, null, 2));
    console.log(`Report written to ${outArg}`);
  }
  console.log(`${report.failures ? 'FAIL' : 'PASS'}: step 13 acceptance (${report.cases.length} cases, ${report.failures} failures)`);
  process.exitCode = report.failures ? 1 : 0;
}

main().catch(error => {
  console.error(error);
  process.exitCode = 2;
});
