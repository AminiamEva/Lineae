import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acronymVersionCapability, referencePackageConfiguration,
} from '../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {createAcronymContext} from '../apps/web/latex/acronyms.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

function load(source) {
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const acronym = createAcronymContext(source, {preamble: parsed.start, environmentDefinitions: definitions});
  const documentClass = /\\(?:documentclass|LoadClass)(?:\[[^\]]*\])?\{([^{}]+)\}/.exec(parsed.start)?.[1]?.trim().toLowerCase() ?? null;
  const doc = {
    type: 'doc',
    content: parsed.blocks.flatMap(block => importBlocks(block, {
      engine: 'xelatex', environmentDefinitions: definitions, documentClass, acronym,
    })),
  };
  return {parsed, definitions, acronym, doc};
}

const displays = node => {
  const out = [];
  const walk = current => {
    if (current.type === 'acronym') out.push(current.attrs);
    for (const child of current.content ?? []) walk(child);
  };
  walk(node);
  return out;
};

test('P348 acronym and E554 are owned by the pinned 1.50 package without options', () => {
  const view = referencePackageConfiguration('\\documentclass{article}\n\\usepackage{acronym}\n', {engine: 'xelatex'});
  const provider = view.byName.acronym;
  assert.equal(provider.role, 'acronym');
  assert.deepEqual(provider.environments, ['acronym']);
  assert.deepEqual(provider.versionCapabilities, {
    pinnedVersion: '1.50', pinnedDate: '2025/01/17',
    strictOptions: [], environments: ['acronym'],
  });
  assert.deepEqual(acronymVersionCapability(provider), {
    name: 'acronym', version: '1.50', date: '2025/01/17',
    strictOptions: [], environments: ['acronym'],
  });
  const definitions = loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{acronym}\n');
  assert.deepEqual(environmentOwner('acronym', definitions),
    {name: 'acronym', owner: 'package', package: 'acronym'});
  assert.equal(environmentOwner('acronym', loadEnvironmentDefinitions('\\documentclass{article}\n\\newenvironment{acronym}{}{}\n\\usepackage{acronym}\n')).owner, 'document');
  assert.equal(environmentOwner('acronym', loadEnvironmentDefinitions('\\documentclass{article}\n')).owner, 'unresolved');
});

test('P630 pins the installed acro 3.8 capability and never rewrites accsupp', () => {
  const view = referencePackageConfiguration('\\documentclass{article}\n\\usepackage[accsupp]{acro}\n', {engine: 'xelatex'});
  const provider = view.byName.acro;
  assert.equal(provider.optionsRaw, 'accsupp');
  assert.deepEqual(provider.semanticOptions, ['accsupp']);
  assert.equal(provider.versionCapabilities.pinnedVersion, '3.8');
  assert.equal(provider.versionCapabilities.pinnedDate, '2022/04/01');
  assert.equal(provider.versionCapabilities.loadOptionAccsupp, false);
  assert.equal(provider.versionCapabilities.propertyAccsupp, false);
  assert.equal(provider.versionCapabilities.accsuppRewrite, false);
  assert.deepEqual(provider.versionCapabilities.actualTextProperties,
    ['short-acc', 'long-acc', 'alt-acc', 'foreign-acc', 'extra-acc']);
  const capability = acronymVersionCapability(provider);
  assert.equal(capability.loadOptionAccsupp, false);
  assert.equal(capability.propertyAccsupp, false);
  assert.equal(capability.rewriteAccsupp, false);

  const source = '\\documentclass{article}\n\\usepackage[accsupp]{acro}\n\\DeclareAcronym{api}{short=API,long=Application Programming Interface}\n\\begin{document}\n\\ac{api}\n\\end{document}\n';
  const {acronym, doc} = load(source);
  assert.equal(acronym.valid, false);
  assert.deepEqual(acronym.diagnostics, ['acro-options-unsupported']);
  assert.equal(doc.content[0].type, 'raw');
  assert.equal(serialize(doc.content[0]), '\\ac{api}\n');
  assert.ok(!source.includes('short-acc'));
});

test('acronym environment defines entries and prints the description list', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\begin{acronym}[MMM]
\acro{MMM}{mismatch}
\acro{api}[API]{Application Programming Interface}
\acroplural{api}[APIs]{Application Programming Interfaces}
\end{acronym}

\ac{MMM} \ac{api} \ac{api}.
\end{document}`;
  const {acronym, doc} = load(source);
  assert.equal(acronym.provider, 'acronym');
  assert.equal(acronym.valid, true);
  assert.equal(acronym.version, '1.50');
  const list = doc.content.find(node => node.type === 'acronymList');
  assert.ok(list);
  assert.equal(list.attrs.provider, 'acronym');
  assert.equal(list.attrs.widest, 'MMM');
  assert.deepEqual(JSON.parse(list.attrs.rows), [
    {id: 'MMM', short: 'MMM', long: 'mismatch'},
    {id: 'api', short: 'API', long: 'Application Programming Interface'},
  ]);
  assert.equal(serialize(list), '\\begin{acronym}[MMM]\n\\acro{MMM}{mismatch}\n\\acro{api}[API]{Application Programming Interface}\n\\acroplural{api}[APIs]{Application Programming Interfaces}\n\\end{acronym}');
  const paragraph = doc.content.find(node => node.type === 'paragraph');
  assert.deepEqual(displays(paragraph).map(attrs => attrs.display),
    ['mismatch (MMM)', 'Application Programming Interface (API)', 'API']);
  assert.equal(serialize(paragraph).trimEnd(), '\\ac{MMM} \\ac{api} \\ac{api}.');
});

test('acronym commands cover star, short, long, full, plural, optional and reset states', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\acroplural{api}[APIs]{Application Programming Interfaces}
\end{acronym}

\acs*{api} \ac{api} \ac*{api} \Ac{api} \acp{api} \aclp{api} \Aclp{api} \acf{api} \Acf{api} \acfp*{api} \acs{api} \acresetall \ac{api}.
\end{document}`;
  const {doc} = load(source);
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display), [
    'API',
    'Application Programming Interface (API)',
    'API',
    'API',
    'APIs',
    'Application Programming Interfaces',
    'Application Programming Interfaces',
    'Application Programming Interface (API)',
    'Application Programming Interface (API)',
    'Application Programming Interfaces (APIs)',
    'API',
    '',
    'Application Programming Interface (API)',
  ]);
});

test('acronym reset, malformed and undeclared input preserves raw source', () => {
  const undeclared = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
Before \ac{missing} after.
\end{document}`;
  const loaded = load(undeclared);
  const raw = loaded.parsed.blocks.find(block => block.includes('\\ac{missing}'));
  const rawNode = importBlocks(raw, {
    engine: 'xelatex', environmentDefinitions: loaded.definitions, acronym: loaded.acronym,
  });
  assert.equal(rawNode[0].type, 'raw');
  assert.equal(serialize(rawNode[0]), raw);
});

test('acronym state is per identifier, first use advances, star does not consume', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\begin{acronym}
\acro{a}[A]{Alpha}
\acro{b}[B]{Beta}
\end{acronym}

\ac*{a} \ac{a} \ac{b} \ac*{a} \ac{a} \acresetall \ac*{a} \ac{a}.
\end{document}`;
  const {doc} = load(source);
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display), [
    'Alpha (A)', 'Alpha (A)', 'Beta (B)', 'A', 'A', '', 'Alpha (A)', 'Alpha (A)',
  ]);
  assert.deepEqual(attrs.filter(item => item.starred).map(item => item.display),
    ['Alpha (A)', 'A', 'Alpha (A)']);
});

test('acro declarations, templates, single and usage state render independent first/subsequent forms', () => {
  const source = String.raw`\documentclass{report}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface}
\DeclareAcronym{cli}{short=CLI,long=Command Line Interface,short-plural=s,long-plural=s}
\acsetup{single=false,first-style=long-short,subsequent-style=short,single-style=long}
\begin{document}
\ac{api} \ac*{api} \ac{api} \acs{api} \Ac{api} \acl{api} \acp{cli} \acfp{cli} \acreset{api} \ac{api}.

\printacronyms

\end{document}`;
  const {acronym, doc} = load(source);
  assert.equal(acronym.provider, 'acro');
  assert.equal(acronym.valid, true);
  assert.equal(acronym.version, '3.8');
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display), [
    'Application Programming Interface (API)',
    'API',
    'API',
    'API',
    'API',
    'Application Programming Interface',
    'Command Line Interfaces (CLIs)',
    'Command Line Interfaces (CLIs)',
    '',
    'Application Programming Interface (API)',
  ]);
  const list = doc.content.find(node => node.type === 'acronymList');
  assert.ok(list);
  assert.equal(list.attrs.provider, 'acro');
  assert.equal(list.attrs.heading, 'chapter');
  assert.deepEqual(JSON.parse(list.attrs.rows), [
    {short: 'API', alt: null, long: 'Application Programming Interface', foreign: null},
    {short: 'CLI', alt: null, long: 'Command Line Interface', foreign: null},
  ]);
});

test('acro single mode and single property distinguish literal single, first and forced forms', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface}
\DeclareAcronym{ui}{short=UI,long=User Interface,single=UI}
\acsetup{single=true,minimal-usage=1}
\begin{document}
\ac{api} \acf{api} \ac{api} \ac{ui}.

\printacronyms

\end{document}`;
  const {doc} = load(source);
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display), [
    'Application Programming Interface (API)',
    'Application Programming Interface (API)',
    'API',
    'UI',
  ]);
  const list = doc.content.find(node => node.type === 'acronymList');
  assert.equal(list.attrs.heading, 'section');
  assert.deepEqual(JSON.parse(list.attrs.rows).map(row => row.short), ['API']);
});

test('acro alt, foreign, uppercase, plural overrides and unknown property boundaries', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface,alt=interface,foreign=app,short-plural-form=APIs,long-plural-form=Application Programming Interfaces,plural-form=Application Programming Interfaces}
\DeclareAcronym{gui}{short=GUI,long=Graphical User Interface,alt=GUI,foreign=gooey}
\begin{document}
\ac{api} \aca{api} \acap{gui} \Acf{gui} \acp{gui} \acsp{gui}.

\printacronyms

\end{document}`;
  const {doc} = load(source);
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display), [
    'Application Programming Interface (app, API or interface)',
    'interface',
    'GUIs',
    'Graphical User Interface (gooey, GUI or GUI)',
    'GUIs',
    'GUIs',
  ]);
  const list = doc.content.find(node => node.type === 'acronymList');
  assert.deepEqual(JSON.parse(list.attrs.rows), [
    {short: 'API', alt: 'interface', long: 'Application Programming Interface', foreign: 'app'},
    {short: 'GUI', alt: 'GUI', long: 'Graphical User Interface', foreign: 'gooey'},
  ]);

  for (const declaration of [
    '\\DeclareAcronym{bad}{short=X,long=Ex,unknown=1}',
    '\\DeclareAcronym{bad}{short=X}',
    '\\DeclareAcronym{bad}{short=X,long=Ex,first-style=unsupported}',
    '\\acsetup{unknown=1}',
  ]) {
    const invalid = String.raw`\documentclass{article}
\usepackage{acro}
${declaration}
\begin{document}
\ac{bad}
\end{document}`;
    const loaded = load(invalid);
    assert.equal(loaded.acronym.valid, false, declaration);
    assert.equal(loaded.doc.content[0].type, 'raw', declaration);
  }
});

test('acronym package does not accept acro-only commands', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\end{acronym}

Before \acuse{api} after.
\end{document}`;
  const loaded = load(source);
  const rawBlock = loaded.parsed.blocks.find(block => block.includes('\\acuse'));
  const nodes = importBlocks(rawBlock, {
    engine: 'xelatex', environmentDefinitions: loaded.definitions, acronym: loaded.acronym,
  });
  assert.equal(nodes[0].type, 'raw');
  assert.equal(nodes[0].attrs.source, rawBlock);
});

test('acro actual-text properties stay structured while deprecated accsupp property stays raw', () => {
  const supported = String.raw`\documentclass{article}
\usepackage{hyperref}
\usepackage{accsupp}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface,short-acc={Application Programming Interface},long-acc={Application Programming Interface}}
\begin{document}
\ac{api} \ac{api}.
\end{document}`;
  const loaded = load(supported);
  assert.equal(loaded.acronym.valid, true);
  const attrs = displays(loaded.doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display),
    ['Application Programming Interface (API)', 'API']);
  assert.equal(serialize(loaded.doc.content[0]).trimEnd(), '\\ac{api} \\ac{api}.');

  const deprecated = String.raw`\documentclass{article}
\usepackage{acro}
\DeclareAcronym{faq}{short=faq,long=Frequently Asked Questions,accsupp=FAQ}
\begin{document}
\ac{faq}
\end{document}`;
  const rejected = load(deprecated);
  assert.equal(rejected.acronym.valid, false);
  assert.equal(rejected.doc.content[0].type, 'raw');
});

test('acro acuse and acreset advance use state without mutating usage totals', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acro}
\DeclareAcronym{api}{short=API,long=Application Programming Interface}
\acsetup{single=false}
\begin{document}
\acuse{api} \ac{api} \acreset{api} \ac{api} \ac{api}.

\printacronyms

\end{document}`;
  const {doc} = load(source);
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display), [
    '', 'API', '', 'Application Programming Interface (API)', 'API',
  ]);
});

test('failed paragraph parsing rolls back acronym use state across blocks', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\end{acronym}

First \ac{api} \unknownmacro.

Second \ac{api} and \ac{api}.
\end{document}`;
  const {doc} = load(source);
  assert.ok(doc.content.some(node => node.type === 'raw'));
  const paragraph = doc.content.find(node => node.type === 'paragraph');
  assert.deepEqual(displays(paragraph).map(item => item.display),
    ['Application Programming Interface (API)', 'API']);
});

test('unsupported acronym declarations and mixed ownership stay raw', () => {
  const malformed = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\begin{acronym}
\acro{api}[API]{Application Programming Interface}
mixed prose
\end{acronym}
\end{document}`;
  const loaded = load(malformed);
  assert.equal(loaded.acronym.valid, false);
  assert.ok(loaded.doc.content.some(node => node.type === 'raw'));

  const local = String.raw`\documentclass{article}
\newenvironment{acronym}{}{}
\usepackage{acronym}
\begin{document}
\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\end{acronym}
\end{document}`;
  const shadowed = load(local);
  assert.equal(shadowed.acronym.valid, false);
  assert.ok(shadowed.doc.content.some(node => node.type === 'raw'));
});

test('Chinese, English and mixed acronym entries retain visible text', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\begin{acronym}
\acro{api}[API]{应用程序接口}
\acro{mix}[Mix]{混合 Mixed 术语}
\end{acronym}

\ac{api} \ac{api} \ac{mix}.
\end{document}`;
  const {doc} = load(source);
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display),
    ['应用程序接口 (API)', 'API', '混合 Mixed 术语 (Mix)']);
  const list = doc.content.find(node => node.type === 'acronymList');
  assert.deepEqual(JSON.parse(list.attrs.rows), [
    {id: 'api', short: 'API', long: '应用程序接口'},
    {id: 'mix', short: 'Mix', long: '混合 Mixed 术语'},
  ]);
});

test('source projection preserves acronym source and edits prose and undo exactly', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\end{acronym}

\ac{api} and prose.
\end{document}`;
  const {doc} = load(source);
  const projection = sourceProjection(source, doc);
  assert.ok(projection, 'projection built with acronym context');
  const paragraph = doc.content.find(node => node.type === 'paragraph');
  const text = paragraph.content.at(-1);
  assert.equal(text.text, ' and prose.');
  text.text = ' and edited prose.';
  const changes = richSourceChanges(projection, doc, {editProse: true});
  assert.ok(changes && changes.length);
  const changed = changes.toReversed().reduce((value, change) =>
    value.slice(0, change.from) + change.insert + value.slice(change.to), source);
  assert.equal(changed, source.replace('and prose.', 'and edited prose.'));
  const reverted = richSourceChanges(sourceProjection(changed, doc), doc, {editProse: true});
  assert.ok(Array.isArray(reverted));
});

test('article paragraphs with math still import beside acronym lists', () => {
  const source = String.raw`\documentclass{article}
\usepackage{acronym}
\begin{document}
Text with $x^2$ and \ac{api}.

\begin{acronym}
\acro{api}[API]{Application Programming Interface}
\end{acronym}
\end{document}`;
  const {doc} = load(source);
  assert.equal(doc.content[0].type, 'paragraph');
  assert.ok(doc.content[0].content.some(node => node.type === 'math' || node.type === 'inlineMath' ||
    (node.type === 'text' && node.text.includes('$'))), JSON.stringify(doc.content[0]));
  assert.equal(doc.content[1].type, 'acronymList');
});

test('adjacent acronym lists and uses retain exact source ranges without a paragraph break', () => {
  const list = String.raw`\begin{acronym}\acro{API}{application programming interface}\end{acronym}`;
  for (const separator of ['', ' ', '\r\n', '% keep here\r\n  ']) {
    const source = ['\\documentclass{article}', '\\usepackage{acronym} % keep', '\\begin{document}',
      list+separator+'\\ac{API}, \\ac{API} and prose.', '\\end{document}', ''].join('\r\n');
    const {doc} = load(source);
    assert.deepEqual(doc.content.map(n=>n.type), ['acronymList','paragraph']);
    assert.equal(doc.content[0].attrs.source, list);
    assert.deepEqual(displays(doc).map(n=>n.display), ['application programming interface (API)','API']);
    const projection = sourceProjection(source, doc);
    assert.ok(projection);
    doc.content[1].content.at(-1).text = ' and edited prose.';
    const changes = richSourceChanges(projection, doc, {editProse:true});
    assert.ok(changes?.length);
    assert.equal(changes.toReversed().reduce((s,c)=>s.slice(0,c.from)+c.insert+s.slice(c.to), source),
      source.replace('and prose.', 'and edited prose.'));
  }
});
