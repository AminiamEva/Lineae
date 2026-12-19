import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {Schema} from '@tiptap/pm/model';
import {
  acronymVersionCapability, referencePackageConfiguration,
} from '../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {createGlossaryContext} from '../apps/web/latex/glossaries.mjs';
import {createAcronymContext} from '../apps/web/latex/acronyms.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import * as refs from '../apps/web/src/editor/references.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

const CORPUS = (process.env.LINEAE_CORPUS || 'lineae-corpus-535-20261119');
const corpus = (...parts) => join(CORPUS, ...parts);
const have = file => existsSync(file);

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
  assert.ok(parsed, 'document parses');
  const definitions = loadEnvironmentDefinitions(parsed.start, {readFile});
  const doc = {
    type: 'doc',
    content: parsed.blocks.flatMap(block => importBlocks(block, {
      engine: 'xelatex', environmentDefinitions: definitions,
    })),
  };
  return {parsed, definitions, doc};
}

function assertBodyRoundtrip(source, model, {readFile = null} = {}) {
  const body = source.slice(model.parsed.start.length, source.length - model.parsed.end.length);
  const serialized = serialize(model.doc);
  assert.equal(serialized, body, 'imported model serializes to the exact body bytes');
  const full = model.parsed.start + serialized + model.parsed.end;
  assert.equal(full, source, 'full document bytes are reproduced');
  const again = loadModel(full, {readFile});
  assert.deepEqual(again.doc, model.doc, 're-import yields an equal model');
}

function editModelText(model, search, replacement) {
  const edited = structuredClone(model.doc);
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
  assert.ok(found, `text ${JSON.stringify(search)} exists`);
  return edited;
}

function assertProjectionEdit(source, model, {search, replacement, keep = [], readFile = null} = {}) {
  const projection = sourceProjection(source, model.doc);
  assert.ok(projection, 'source projection exists');
  const edited = editModelText(model, search, replacement);
  const changes = richSourceChanges(projection, edited, {editProse: true});
  assert.ok(Array.isArray(changes) && changes.length, 'prose edit produces source changes');
  const changed = changes.toReversed().reduce((value, change) =>
    value.slice(0, change.from) + change.insert + value.slice(change.to), source);
  assert.equal(changed, source.replace(search, replacement), 'prose edit changes only the edited span');
  for (const bytes of keep) assert.ok(changed.includes(bytes), 'unrelated bytes survive prose edit');
  const reimported = loadModel(changed, {readFile});
  assert.equal(serialize(reimported.doc),
    changed.slice(reimported.parsed.start.length, changed.length - reimported.parsed.end.length));
  return changed;
}

async function assertHistory(model, {search, replacement, keep = []} = {}) {
  const spec = new Schema({
    nodes: {
      doc: {content: 'block*'},
      paragraph: {group: 'block', content: 'inline*'},
      text: {group: 'inline'},
      raw: {group: 'block', atom: true, attrs: {source: {default: ''}}},
    },
  });
  const doc = spec.nodeFromJSON(model.doc);
  const {EditorState} = await import('@tiptap/pm/state');
  const {history, undo, redo} = await import('@tiptap/pm/history');
  let state = EditorState.create({schema: spec, doc, plugins: [history()]});
  const output = () => serialize(state.doc.toJSON());
  const before = output();
  let position = null;
  state.doc.descendants((node, pos) => {
    if (node.isText && position == null && node.text.includes(search)) position = pos;
  });
  assert.notEqual(position, null, `history text ${JSON.stringify(search)} exists`);
  state = state.apply(state.tr.insertText(replacement + ' ', position).setMeta('addToHistory', true));
  const after = output();
  assert.notEqual(after, before, 'history edit changes serialized source');
  assert.ok(after.includes(replacement), 'history edit is present');
  for (const bytes of keep) assert.ok(after.includes(bytes), 'history edit keeps unrelated bytes');
  let transaction = null;
  assert.ok(undo(state, next => { transaction = next; }), 'undo is available');
  state = state.apply(transaction);
  assert.equal(output(), before, 'undo restores exact bytes');
  transaction = null;
  assert.ok(redo(state, next => { transaction = next; }), 'redo is available');
  state = state.apply(transaction);
  assert.equal(output(), after, 'redo restores the edited bytes');
}

test('step 13 E196/E236/E399/E670 document-custom environments stay whole-block Raw', async () => {
  const cases = [
    {
      name: 'E196 bibexample',
      preamble: String.raw`\documentclass{article}
\usepackage{jurabib}
\newenvironment{bibexample}{\begin{list}{}{\setlength{\leftmargin}{2em}}}{\end{list}}
`,
      env: 'bibexample',
      body: String.raw`\begin{bibexample}
\item \textbf{Brinkmann, Franz~Josef:} Der Zugang der Willenserklärungen, 中文引用.
\end{bibexample}`,
    },
    {
      name: 'E236 bibsample',
      preamble: String.raw`\documentclass{article}
\usepackage[style=authoryear]{biblatex}
\newenvironment{bibsample}{\begin{list}{}{}}{\end{list}}
`,
      env: 'bibsample',
      body: String.raw`\begin{bibsample}
\item Doe 2000
\item Doe 2017
\end{bibsample}`,
    },
    {
      name: 'E399 citations',
      preamble: String.raw`\documentclass{ltnews}
\newenvironment{citations}{\begin{itemize}}{\end{itemize}}
`,
      env: 'citations',
      body: String.raw`\begin{citations}
\item[\LaTeX: A Document Preparation System] 中文说明。
\end{citations}`,
    },
    {
      name: 'E670 bibitemlist',
      preamble: String.raw`\documentclass{memoir}
\newenvironment{bibitemlist}{\begin{list}{}{}}{\end{list}}
`,
      env: 'bibitemlist',
      body: String.raw`\begin{bibitemlist}
\item[Knuth] The TeXbook, 1984.
\end{bibitemlist}`,
    },
  ];
  for (const item of cases) {
    const preamble = item.preamble + '\\begin{document}\n';
    const source = preamble + 'Before prose 中文.\n\n' + item.body + '\n\nAfter prose.\n\n\\end{document}\n';
    const model = loadModel(source);
    const owner = environmentOwner(item.env, model.definitions);
    assert.equal(owner.owner, 'document', item.name);
    assert.equal(owner.origin, 'document', item.name);
    assert.deepEqual(model.doc.content.map(node => node.type), ['paragraph', 'raw', 'paragraph'], item.name);
    const raw = model.doc.content[1];
    assert.equal(raw.attrs.source, item.body, item.name);
    assertBodyRoundtrip(source, model);
    assertProjectionEdit(source, model, {
      search: 'Before prose 中文.', replacement: 'Edited prose 中文.', keep: [item.body],
    });
    await assertHistory(model, {
      search: 'Before prose', replacement: 'Edited prose', keep: [item.body],
    });
  }
});

test('step 13 corpus E196/E236/E399 document-defined snippets stay Raw and byte-faithful', async t => {
  const cases = [
    ['jbendoc', 'data/paper/ctan/ctan-jurabib/package/jurabib/docs/english/jbendoc.tex', 'bibexample', 'utf8', null, 'document', null],
    ['jbgerdoc', 'data/paper/ctan/ctan-jurabib/package/jurabib/docs/german/jbgerdoc.tex', 'bibexample', 'latin1', null, 'document', null],
    ['a50', 'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/50-style-authoryear.tex', 'bibsample', 'utf8', null, 'document', null],
    ['a51', 'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/51-style-authoryear-ibid.tex', 'bibsample', 'utf8', null, 'document', null],
    ['a52', 'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/52-style-authoryear-comp.tex', 'bibsample', 'utf8', null, 'document', null],
    ['a53', 'data/paper/ctan/ctan-biblatex/package/biblatex/doc/examples/53-style-authoryear-icomp.tex', 'bibsample', 'utf8', null, 'document', null],
    ['ltx3info', 'data/paper/ctan/ctan-fontenc/package/base/ltx3info.tex', 'citations', 'utf8', null, 'document', null],
    ['ltnews01', 'data/paper/ctan/ctan-fontenc/package/base/ltnews01.tex', 'citations', 'utf8', 'data/paper/ctan/ctan-fontenc/package/base/ltnews.cls', 'ltnews.cls', 'ltnews.cls'],
  ];
  for (const [name, relative, env, encoding, classRelative, expectedOrigin, fileName] of cases) {
    const file = corpus(...relative.split('/'));
    await t.test(`step 13 corpus ${name} ${env}`, {skip: !have(file)}, async () => {
      const text = readFileSync(file, encoding);
      const readFile = classRelative
        ? candidate => candidate === fileName ? readFileSync(corpus(...classRelative.split('/')), encoding) : null
        : null;
      const parsed = parseDocument(text);
      assert.ok(parsed, `${name} parses`);
      const definitions = loadEnvironmentDefinitions(parsed.start, {readFile});
      const owner = environmentOwner(env, definitions);
      assert.equal(owner.owner, 'document', name);
      assert.equal(owner.origin, expectedOrigin, name);
      const snippet = extractEnv(text, env);
      assert.ok(snippet, `${name} contains ${env}`);
      const source = parsed.start + 'Before prose 中文.\n\n' + snippet + '\n\nAfter prose.\n\n\\end{document}\n';
      const model = loadModel(source, {readFile});
      assert.deepEqual(model.doc.content.map(node => node.type), ['paragraph', 'raw', 'paragraph'], name);
      assert.equal(model.doc.content[1].attrs.source, snippet, name);
      assertBodyRoundtrip(source, model, {readFile});
      assertProjectionEdit(source, model, {
        search: 'Before prose 中文.', replacement: 'Edited prose 中文.', keep: [snippet], readFile,
      });
      await assertHistory(model, {
        search: 'Before prose', replacement: 'Edited prose', keep: [snippet],
      });
    });
  }
});

test('step 13 E636/E637/E670 memoir boundaries keep class or package ownership explicit', async () => {
  const memoirClass = String.raw`\ProvidesClass{memoir}
\newenvironment{theindex}{\begin{theindexfile}}{\end{theindexfile}}
\newenvironment{theglossary}{G}{G}
\newenvironment{bibitemlist}{B}{B}
`;
  const readFile = name => name === 'memoir.cls' ? memoirClass : null;
  const classSource = String.raw`\documentclass{memoir}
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
  const classModel = loadModel(classSource, {readFile});
  for (const env of ['theindex', 'theglossary', 'bibitemlist']) {
    const owner = environmentOwner(env, classModel.definitions);
    assert.equal(owner.owner, 'document', env);
    assert.equal(owner.origin, 'memoir.cls', env);
    const snippet = extractEnv(classSource, env);
    const raw = classModel.doc.content.find(node => node.type === 'raw' && node.attrs.source === snippet);
    assert.ok(raw, `${env} whole block stays Raw`);
  }
  assertBodyRoundtrip(classSource, classModel, {readFile});
  assertProjectionEdit(classSource, classModel, {
    search: 'Before prose 中文.', replacement: 'Edited prose 中文.',
    keep: [extractEnv(classSource, 'theindex'), extractEnv(classSource, 'theglossary'), extractEnv(classSource, 'bibitemlist')],
    readFile,
  });
  await assertHistory(classModel, {
    search: 'Before prose', replacement: 'Edited prose',
    keep: [extractEnv(classSource, 'theindex'), extractEnv(classSource, 'theglossary')],
  });
  const classPreamble = classSource.slice(0, classSource.indexOf('\\begin{document}'));
  const glossaryContext = createGlossaryContext(classSource, {
    preamble: classPreamble, environmentDefinitions: classModel.definitions, documentClass: 'memoir',
  });
  assert.equal(glossaryContext.valid, false);
  assert.ok(glossaryContext.diagnostics.includes('glossary-owner-unresolved'));

  const noFileSource = String.raw`\documentclass{memoir}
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
  const noFileModel = loadModel(noFileSource);
  assert.equal(environmentOwner('theindex', noFileModel.definitions).owner, 'unresolved');
  assert.equal(environmentOwner('theglossary', noFileModel.definitions).owner, 'package');
  assert.equal(environmentOwner('bibitemlist', noFileModel.definitions).owner, 'unresolved');
  for (const env of ['theindex', 'theglossary', 'bibitemlist']) {
    const snippet = extractEnv(noFileSource, env);
    assert.ok(noFileModel.doc.content.some(node => node.type === 'raw' && node.attrs.source === snippet), env);
  }
  assertBodyRoundtrip(noFileSource, noFileModel);
});

test('step 13 memoir corpus lcode snippets preserve literal theindex/theglossary/bibitemlist', {skip: !have(corpus('data', 'paper', 'ctan', 'ctan-memoir', 'package', 'memoir', 'doc-src', 'memman.tex'))}, () => {
  const memman = readFileSync(corpus('data', 'paper', 'ctan', 'ctan-memoir', 'package', 'memoir', 'doc-src', 'memman.tex'), 'utf8');
  const definitions = loadEnvironmentDefinitions('\\documentclass{memoir}\n');
  for (const token of ['\\begin{theindex}', '\\begin{theglossary}', '\\begin{bibitemlist}']) {
    const at = memman.indexOf(token);
    assert.ok(at >= 0, token);
    const start = memman.lastIndexOf('\\begin{lcode}', at);
    assert.ok(start >= 0, `${token} appears inside lcode`);
    const end = memman.indexOf('\\end{lcode}', start) + '\\end{lcode}'.length;
    assert.ok(end > '\\end{lcode}'.length, token);
    const snippet = memman.slice(start, end);
    const nodes = importBlocks(snippet, {engine: 'xelatex', environmentDefinitions: definitions});
    assert.equal(nodes.length, 1, token);
    assert.equal(nodes[0].type, 'raw', token);
    assert.equal(serialize(nodes[0]), snippet.trimEnd(), token);
  }
  for (const env of ['theindex', 'theglossary', 'bibitemlist']) {
    assert.equal(environmentOwner(env, definitions).owner, 'unresolved', env);
  }
});

test('step 13 P368/P947 literal ellipsis placeholders stay non-executable and byte-faithful', async () => {
  const biblatexSource = '\\documentclass{article}\n\\usepackage[...]{biblatex}\n\\begin{document}\nLiteral ... text and 中文.\n\n\\end{document}\n';
  const natbibSource = '\\documentclass{article}\n\\usepackage[...]{natbib}\n\\begin{document}\nLiteral ... text and 中文.\n\n\\end{document}\n';
  for (const [source, name, expectedFamily] of [[biblatexSource, 'biblatex', 'biblatex'], [natbibSource, 'natbib', 'natbib']]) {
    const declaration = source.slice(source.indexOf('\\usepackage'), source.indexOf('\n', source.indexOf('\\usepackage')));
    const view = referencePackageConfiguration(source, {engine: 'xelatex'});
    const provider = view.byName[name];
    assert.ok(provider, name);
    assert.equal(provider.optionsRaw, '...', name);
    assert.deepEqual(provider.placeholderOptions, ['...'], name);
    assert.equal(provider.placeholder, true, name);
    assert.equal(provider.executable, false, name);
    assert.equal(provider.backend, null, name);
    assert.equal(provider.options.length, 1, name);
    assert.equal(source.slice(provider.from, provider.to), declaration, name);
    const configuration = refs.citationConfiguration(source);
    assert.equal(configuration.family, expectedFamily, name);
    assert.equal(configuration.supported, false, name);
    assert.equal(configuration.executable, false, name);
    assert.equal(configuration.placeholder, true, name);
    if (name === 'biblatex') assert.equal(configuration.backend, null, name);
    assert.match(configuration.reason, /placeholder/i, name);
    if (name === 'natbib') {
      assert.equal(refs.formatCitation({command: 'citep', key: 'one'}, {preamble: source}), null);
    } else {
      assert.equal(refs.formatCitation({command: 'parencite', key: 'one'}, {preamble: source}), null);
    }
    const model = loadModel(source);
    assertBodyRoundtrip(source, model);
    assert.ok(serialize(model.doc).includes('Literal ... text and 中文.'), name);
    assert.ok(model.parsed.start.includes(declaration), name);
    assertProjectionEdit(source, model, {
      search: 'Literal ... text and 中文.', replacement: 'Edited ... text and 中文.',
      keep: [declaration],
    });
    await assertHistory(model, {search: 'Literal ... text', replacement: 'Edited ... text', keep: ['Literal ... text and 中文.']});
    const cite = importBlocks('\\citep{one} or \\parencite{one}', {
      engine: 'xelatex', environmentDefinitions: model.definitions,
    });
    assert.equal(serialize(cite[0]).trimEnd(), '\\citep{one} or \\parencite{one}', name);
    const unknownCite = importBlocks('\\unknowncite{one}', {
      engine: 'xelatex', environmentDefinitions: model.definitions,
    });
    assert.equal(unknownCite[0].type, 'raw', name);
    assert.equal(unknownCite[0].attrs.source, '\\unknowncite{one}', name);
  }
  assert.equal(environmentOwner('refsection', loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[...]{biblatex}\n')).owner, 'unresolved');
});

test('step 13 P630 version-sensitive acro accsupp is not rewritten and stays Raw', async () => {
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
  assert.equal(provider.optionsRaw, 'accsupp');
  assert.deepEqual(provider.semanticOptions, ['accsupp']);
  assert.equal(provider.versionCapabilities.pinnedVersion, '3.8');
  assert.equal(provider.versionCapabilities.pinnedDate, '2022/04/01');
  assert.equal(provider.versionCapabilities.loadOptionAccsupp, false);
  assert.equal(provider.versionCapabilities.propertyAccsupp, false);
  assert.equal(provider.versionCapabilities.accsuppRewrite, false);
  assert.equal(acronymVersionCapability(provider).version, '3.8');
  const acronym = createAcronymContext(source, {
    preamble, environmentDefinitions: loadEnvironmentDefinitions(preamble),
  });
  assert.equal(acronym.valid, false);
  assert.deepEqual(acronym.diagnostics, ['acro-options-unsupported']);
  const model = loadModel(source);
  assertBodyRoundtrip(source, model);
  assert.ok(model.parsed.start.includes('\\usepackage[accsupp]{acro}'), 'load option preserved');
  assert.ok(model.parsed.start.includes('accsupp={spoken}'), 'declaration property preserved');
  assertProjectionEdit(source, model, {
    search: 'Before prose 中文.', replacement: 'Edited prose 中文.',
    keep: ['\\usepackage[accsupp]{acro}', 'accsupp={spoken}'],
  });
  await assertHistory(model, {
    search: 'Before prose', replacement: 'Edited prose', keep: ['After prose.'],
  });
  const exsheetsFile = corpus('data', 'paper', 'ctan', 'ctan-exsheets', 'package', 'exsheets', 'exsheets_en.tex');
  if (have(exsheetsFile)) {
    const exsheets = readFileSync(exsheetsFile, 'utf8');
    const exView = referencePackageConfiguration(exsheets, {engine: 'xelatex'});
    const exProvider = exView.byName.acro;
    assert.equal(exProvider.optionsRaw, 'accsupp');
    assert.deepEqual(exProvider.semanticOptions, ['accsupp']);
    assert.equal(exProvider.versionCapabilities.pinnedVersion, '3.8');
    assert.equal(exProvider.versionCapabilities.accsuppRewrite, false);
    assert.equal(exsheets.slice(exProvider.from, exProvider.to), '\\usepackage[accsupp]{acro}');
    assert.ok(/accsupp\s*=\s*FAQ/.test(exsheets));
    assert.ok(exView.providers.some(entry => entry.name === 'acro'));
  }
});

test('step 13 P191 duplicate biblatex-chicago declarations keep first effective config and all source', async () => {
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
  assert.ok(provider);
  assert.equal(provider.loads.length, 2);
  assert.equal(provider.repeatedLoads.length, 1);
  assert.equal(provider.optionClashes.length, 1);
  const configuration = refs.citationConfiguration(preamble);
  assert.equal(configuration.style, 'chicago-notes');
  assert.equal(configuration.styleMode, 'notes');
  assert.equal(configuration.styleSource, 'default');
  assert.equal(configuration.optionValues.authordate, undefined);
  assert.equal(configuration.executable, false);
  assert.equal(configuration.backend, null);
  assert.equal(configuration.supported, false);
  const model = loadModel(source);
  assertBodyRoundtrip(source, model);
  const serialized = serialize(model.doc);
  assert.ok(serialized.includes('\\verb|\\usepackage[notes,short,backend=biber]{biblatex-chicago}|'));
  assert.ok(serialized.includes('\\usepackage[authordate-trad,backend=biber]{biblatex-chicago}'));
  assert.ok(model.parsed.start.includes('\\usepackage{biblatex-chicago}'));
  assert.ok(model.parsed.start.includes('\\usepackage[authordate,backend=biber]{biblatex-chicago}'));
  assertProjectionEdit(source, model, {
    search: 'Final prose with', replacement: 'Edited prose with',
    keep: ['\\usepackage{biblatex-chicago}', '\\usepackage[authordate,backend=biber]{biblatex-chicago}'],
  });
  const plainHistorySource = preamble + '\\begin{document}\nBefore prose 中文.\n\n\\end{document}\n';
  const plainModel = loadModel(plainHistorySource);
  assertBodyRoundtrip(plainHistorySource, plainModel);
  await assertHistory(plainModel, {
    search: 'Before prose', replacement: 'Edited prose', keep: ['Before prose 中文.'],
  });
  const corpusFile = corpus('data', 'paper', 'ctan', 'ctan-biblatex-chicago', 'package', 'biblatex-chicago', 'doc', 'biblatex-chicago.tex');
  if (have(corpusFile)) {
    const corpusText = readFileSync(corpusFile, 'latin1');
    const corpusView = referencePackageConfiguration(corpusText, {engine: 'xelatex'});
    assert.deepEqual(corpusView.providers.map(entry => entry.name), []);
    assert.ok(corpusText.includes('\\usepackage[notes,short,backend=biber]{biblatex-chicago}'));
    const corpusParsed = parseDocument(corpusText);
    assert.ok(corpusParsed);
    const corpusDefinitions = loadEnvironmentDefinitions(corpusParsed.start);
    const corpusNodes = corpusParsed.blocks.flatMap(block => importBlocks(block, {
      engine: 'xelatex', environmentDefinitions: corpusDefinitions,
    }));
    const corpusSerialized = serialize({type: 'doc', content: corpusNodes});
    assert.ok(corpusSerialized.includes('\\usepackage[notes,short,backend=biber]{biblatex-chicago}'));
    assert.ok(corpusSerialized.includes('\\usepackage[authordate,backend=biber]{biblatex-chicago}'));
  }
});
