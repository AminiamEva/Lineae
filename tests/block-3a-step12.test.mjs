import test from 'node:test';
import assert from 'node:assert/strict';
import {
  glossaryVersionCapability, referencePackageConfiguration,
} from '../apps/web/latex/packages.mjs';
import {
  environmentOwner, loadEnvironmentDefinitions,
} from '../apps/web/latex/environment-definitions.mjs';
import {parseDocument} from '../apps/web/latex/document.mjs';
import {createGlossaryContext, finalizeGlossaryLists} from '../apps/web/latex/glossaries.mjs';
import {importBlocks, serialize} from '../apps/web/src/editor/latex-codec.js';
import {sourceProjection, richSourceChanges} from '../apps/web/src/editor/source-sync.js';

function load(source) {
  const parsed = parseDocument(source);
  const definitions = loadEnvironmentDefinitions(parsed.start);
  const documentClass = /\\(?:documentclass|LoadClass)(?:\[[^\]]*\])?\{([^{}]+)\}/.exec(parsed.start)?.[1]?.trim().toLowerCase() ?? null;
  const glossary = createGlossaryContext(source, {preamble: parsed.start, environmentDefinitions: definitions, documentClass});
  const doc = {
    type: 'doc',
    content: parsed.blocks.flatMap(block => importBlocks(block, {
      engine: 'xelatex', environmentDefinitions: definitions, documentClass, glossary,
    })),
  };
  finalizeGlossaryLists(glossary);
  return {parsed, definitions, documentClass, glossary, doc};
}

const displays = node => {
  const out = [];
  const walk = current => {
    if (current.type === 'glossary') out.push(current.attrs);
    for (const child of current.content ?? []) walk(child);
  };
  walk(node);
  return out;
};

test('default glossaries-extra abbreviations retain separate first-use and reset state',()=>{
  const source=['\\documentclass{article}','\\usepackage{glossaries-extra}',
    '\\newabbreviation{api}{API}{application programming interface}',
    '\\begin{document}','\\gls{api}, \\gls{api}. \\glsreset{api}\\gls{api}.','\\end{document}'].join('\n');
  const {doc}=load(source);
  const full='application programming interface (API)';
  assert.deepEqual(displays(doc).map(item=>item.display),[full,'API','',full]);
  assert.equal(serialize(doc.content[0]).trim(),source.split('\n')[4]);
  for(const alternate of [source.replace('glossaries-extra','glossaries'),
    source.replace('\\newabbreviation','\\setabbreviationstyle{short}\\newabbreviation')])
    assert.deepEqual(displays(load(alternate).doc),[]);
});

const glossaryList = doc => doc.content.find(node => node.type === 'glossaryList');

test('P462/P463/P464 providers pin distinct versions and keep glossaries-extra defaults explicit', () => {
  const base = referencePackageConfiguration('\\documentclass{article}\n\\usepackage{glossaries}\n', {engine: 'xelatex'});
  const baseProvider = base.byName.glossaries;
  assert.equal(baseProvider.role, 'glossary');
  assert.deepEqual(baseProvider.environments, ['theglossary']);
  assert.deepEqual(baseProvider.versionCapabilities, {
    pinnedVersion: '4.56', pinnedDate: '2025/03/03',
    strictOptions: ['sort=use', 'nonumberlist', 'xindy', 'toc', 'section=section'],
    environments: ['theglossary'], loadsGlossaries: false, changesDefaults: false,
  });
  assert.deepEqual(glossaryVersionCapability(baseProvider), {
    name: 'glossaries', version: '4.56', date: '2025/03/03',
    strictOptions: ['sort=use', 'nonumberlist', 'xindy', 'toc', 'section=section'],
    environments: ['theglossary'], loadsGlossaries: false, changesDefaults: false,
  });

  const extra = referencePackageConfiguration('\\documentclass{article}\n\\usepackage[postpunc=;]{glossaries-extra}\n', {engine: 'xelatex'});
  const extraProvider = extra.byName['glossaries-extra'];
  assert.equal(extraProvider.role, 'glossary');
  assert.equal(extraProvider.versionCapabilities.pinnedVersion, '1.57');
  assert.equal(extraProvider.versionCapabilities.pinnedDate, '2025/03/04');
  assert.equal(extraProvider.versionCapabilities.loadsGlossaries, true);
  assert.equal(extraProvider.versionCapabilities.changesDefaults, true);
  assert.equal(extraProvider.versionCapabilities.postpuncLiteral, ';');
  assert.equal(extraProvider.versionCapabilities.nopostdotFalse, true);
  assert.deepEqual(glossaryVersionCapability(extraProvider), {
    name: 'glossaries-extra', version: '1.57', date: '2025/03/04',
    strictOptions: ['postpunc=;', 'postpunc=none'],
    environments: ['theglossary'], loadsGlossaries: true, changesDefaults: true,
    postpuncLiteral: ';', nopostdotFalse: true,
  });
  assert.equal(base.byName['glossaries-extra'], undefined);
  assert.equal(extra.byName.glossaries, undefined);

  const both = referencePackageConfiguration('\\documentclass{article}\n\\usepackage[sort=use]{glossaries}\n\\usepackage[postpunc=;]{glossaries-extra}\n', {engine: 'xelatex'});
  assert.deepEqual(both.families.glossary, ['glossaries', 'glossaries-extra']);
  assert.equal(both.byName.glossaries.optionsRaw, 'sort=use');
  assert.equal(both.byName['glossaries-extra'].optionsRaw, 'postpunc=;');
  assert.deepEqual(both.conflicts, []);
});

test('E636 theglossary ownership distinguishes package, local and class boundaries', () => {
  assert.deepEqual(
    environmentOwner('theglossary', loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage{glossaries}\n')),
    {name: 'theglossary', owner: 'package', package: 'glossaries'});
  assert.deepEqual(
    environmentOwner('theglossary', loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[postpunc=;]{glossaries-extra}\n')),
    {name: 'theglossary', owner: 'package', package: 'glossaries-extra'});
  assert.equal(
    environmentOwner('theglossary', loadEnvironmentDefinitions('\\documentclass{article}\n')).owner,
    'unresolved');
  assert.equal(
    environmentOwner('theglossary', loadEnvironmentDefinitions('\\documentclass{memoir}\n')).owner,
    'unresolved');
  assert.equal(
    environmentOwner('theglossary', loadEnvironmentDefinitions('\\documentclass{article}\n\\newenvironment{theglossary}{}{}\n\\usepackage{glossaries}\n')).owner,
    'document');
  assert.equal(
    environmentOwner('theglossary', loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[style=long]{glossaries}\n')).owner,
    'unresolved');
  assert.equal(
    environmentOwner('theglossary', loadEnvironmentDefinitions('\\documentclass{article}\n\\usepackage[postpunc=;]{glossaries}\n')).owner,
    'unresolved');

  const authored = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\begin{document}
\begin{theglossary}
\glossentry{api}{\glossaryentrynumbers{}}
\end{theglossary}
\end{document}`;
  const rawModel = load(authored);
  const rawBlock = rawModel.doc.content.find(node => node.type === 'raw');
  assert.ok(rawBlock);
  assert.equal(rawBlock.attrs.source, '\\begin{theglossary}\n\\glossentry{api}{\\glossaryentrynumbers{}}\n\\end{theglossary}\n');
  assert.ok(rawModel.parsed.blocks.includes(rawBlock.attrs.source));

  const memoir = String.raw`\documentclass{memoir}
\usepackage{glossaries}
\makeglossaries
\begin{document}
\begin{theglossary}
\glossentry{api}{}
\end{theglossary}
\end{document}`;
  assert.ok(load(memoir).doc.content.some(node => node.type === 'raw'));

  const localOverride = String.raw`\documentclass{article}
\renewenvironment{theglossary}{}{}
\usepackage{glossaries}
\makeglossaries
\begin{document}
\gls{api}

\printglossaries
\end{document}`;
  const localModel = load(localOverride);
  assert.equal(localModel.glossary.valid, false);
  assert.deepEqual(localModel.glossary.diagnostics, ['glossary-owner-unresolved']);
  assert.ok(localModel.doc.content.some(node => node.type === 'raw'));
});

test('P462 default glossaries models definitions, first/subsequent forms, plurals and helpers', () => {
  const source = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{apple}{name={Apple},description={fruit}}
\newglossaryentry{beta}{name={beta},description={second letter}}
\newacronym{api}{API}{Application Programming Interface}
\newacronym{cli}{CLI}{Command Line Interface}
\newacronym{gpu}{GPU}{Graphics Processing Unit}
\begin{document}
\gls{api} \gls{api} \glspl{cli} \glspl{cli} \acrshort{api} \acrlong{api} \acrfull{api} \acrshortpl{api} \acrlongpl{api} \acrfullpl{api} \glsdesc{api} \glsname{api} \Glsdesc{api} \Glsname{api} \gls{apple} \glspl{apple} \Gls{beta} \Glspl{apple} \glsunset{gpu} \gls{gpu} \glsreset{gpu} \gls{gpu} \glsresetall \gls{api} \glsadd{apple} \gls{apple}.

\printglossaries
\end{document}`;
  const {glossary, doc} = load(source);
  assert.equal(glossary.provider, 'glossaries');
  assert.equal(glossary.version, '4.56');
  assert.equal(glossary.valid, true);
  assert.equal(glossary.indexing, 'makeindex');
  assert.equal(glossary.postPunctuation, '.');
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display), [
    'Application Programming Interface (API)',
    'API',
    'Command Line Interfaces (CLIs)',
    'CLIs',
    'API',
    'Application Programming Interface',
    'Application Programming Interface (API)',
    'APIs',
    'Application Programming Interfaces',
    'Application Programming Interfaces (APIs)',
    'Application Programming Interface',
    'API',
    'Application Programming Interface',
    'API',
    'Apple',
    'Apples',
    'Beta',
    'Apples',
    '',
    'GPU',
    '',
    'Graphics Processing Unit (GPU)',
    '',
    'Application Programming Interface (API)',
    '',
    'Apple',
  ]);
  assert.deepEqual(attrs.filter(item => item.zeroWidth).map(item => item.command),
    ['\\glsunset', '\\glsreset', '\\glsresetall', '\\glsadd']);
  const list = glossaryList(doc);
  assert.ok(list);
  assert.equal(list.attrs.source, '\\printglossaries');
  assert.equal(list.attrs.postPunctuation, '.');
  assert.equal(list.attrs.numberList, true);
  assert.equal(list.attrs.heading, 'section');
  assert.equal(list.attrs.title, 'Glossary');
  assert.equal(list.attrs.indexing, 'makeindex');
  assert.equal(list.attrs.toc, false);
  assert.equal(list.attrs.environment, 'theglossary');
  assert.equal(list.attrs.externalToolExecuted, false);
  assert.deepEqual(JSON.parse(list.attrs.rows).map(row => row.id),
    ['api', 'apple', 'beta', 'cli', 'gpu']);
  assert.equal(serialize(list), '\\printglossaries');
});

test('index routes list only indexed entries and glsaddall includes every definition', () => {
  const partial = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{zebra}{name={Zebra},description={striped}}
\newglossaryentry{apple}{name={Apple},description={fruit}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api} \glsadd{apple}.

\printglossaries
\end{document}`;
  const partialModel = load(partial);
  assert.deepEqual(JSON.parse(glossaryList(partialModel.doc).attrs.rows).map(row => row.id),
    ['api', 'apple']);

  const all = partial.replace('\\gls{api} \\glsadd{apple}.', '\\glsaddall');
  const allModel = load(all);
  assert.deepEqual(JSON.parse(glossaryList(allModel.doc).attrs.rows).map(row => row.id),
    ['api', 'apple', 'zebra']);
});

test('P463 sort=use orders rows by first use while default sorts by sort key', () => {
  const base = String.raw`\documentclass{article}
\usepackage%OPTIONS%{glossaries}
\makeglossaries
\newglossaryentry{zebra}{name={Zebra},description={striped}}
\newglossaryentry{apple}{name={Apple},description={fruit}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{zebra} \gls{api} \gls{apple}.

\printglossaries
\end{document}`;
  const standard = load(base.replace('%OPTIONS%', ''));
  assert.deepEqual(JSON.parse(glossaryList(standard.doc).attrs.rows).map(row => row.id),
    ['api', 'apple', 'zebra']);
  const useOrder = load(base.replace('%OPTIONS%', '[sort=use]'));
  assert.equal(useOrder.glossary.sortUse, true);
  assert.deepEqual(JSON.parse(glossaryList(useOrder.doc).attrs.rows).map(row => row.id),
    ['zebra', 'api', 'apple']);
  assert.equal(glossaryList(useOrder.doc).attrs.source, '\\printglossaries');
});

test('P855 nonumberlist suppresses location list without changing punctuation or text', () => {
  const defaultSource = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api}.

\printglossaries
\end{document}`;
  const numbered = load(defaultSource);
  assert.equal(glossaryList(numbered.doc).attrs.numberList, true);
  const unnumbered = load(defaultSource.replace('\\usepackage{glossaries}', '\\usepackage[nonumberlist]{glossaries}'));
  assert.equal(unnumbered.glossary.nonumberlist, true);
  const list = glossaryList(unnumbered.doc);
  assert.equal(list.attrs.numberList, false);
  assert.equal(list.attrs.postPunctuation, '.');
  assert.deepEqual(JSON.parse(list.attrs.rows), [{
    id: 'api', name: 'API', description: 'Application Programming Interface', sortKey: 'api',
  }]);
  assert.equal(serialize(list), '\\printglossaries');
});

test('P856 xindy,toc,section=section models route, TOC entry and section heading', () => {
  const report = String.raw`\documentclass{report}
\usepackage%OPTIONS%{glossaries}
\makeglossaries
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api}.

\printglossaries
\end{document}`;
  const defaultReport = load(report.replace('%OPTIONS%', ''));
  assert.equal(glossaryList(defaultReport.doc).attrs.heading, 'chapter');

  const configured = load(report.replace('%OPTIONS%', '[xindy,toc,section=section]'));
  assert.equal(configured.glossary.indexing, 'xindy');
  assert.equal(configured.glossary.toc, true);
  assert.equal(configured.glossary.sectionLevel, true);
  const list = glossaryList(configured.doc);
  assert.equal(list.attrs.indexing, 'xindy');
  assert.equal(list.attrs.toc, true);
  assert.equal(list.attrs.heading, 'section');
  assert.equal(list.attrs.heading, 'section');
  assert.equal(list.attrs.provider, 'glossaries');
  assert.equal(list.attrs.version, '4.56');
  assert.equal(serialize(list), '\\printglossaries');

  const article = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api}.

\printglossaries
\end{document}`;
  assert.equal(glossaryList(load(article).doc).attrs.heading, 'section');
});

test('P464 glossaries-extra postpunc=; and none change punctuation without merging providers', () => {
  const template = options => String.raw`\documentclass{article}
\usepackage${options}{glossaries-extra}
\makeglossaries
\newglossaryentry{apple}{name={Apple},description={fruit}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api} \gls{apple}.

\printglossaries
\end{document}`;
  const semicolon = load(template('[postpunc=;]'));
  assert.equal(semicolon.glossary.provider, 'glossaries-extra');
  assert.equal(semicolon.glossary.version, '1.57');
  assert.equal(semicolon.glossary.postPunctuation, ';');
  assert.equal(glossaryList(semicolon.doc).attrs.provider, 'glossaries-extra');
  assert.equal(glossaryList(semicolon.doc).attrs.postPunctuation, ';');

  const none = load(template('[postpunc=none]'));
  assert.equal(none.glossary.postPunctuation, '');
  assert.equal(glossaryList(none.doc).attrs.postPunctuation, '');

  const defaults = load(template(''));
  assert.equal(defaults.glossary.provider, 'glossaries-extra');
  assert.equal(defaults.glossary.postPunctuation, '');
  assert.equal(glossaryList(defaults.doc).attrs.postPunctuation, '');

  const combined = String.raw`\documentclass{article}
\usepackage[sort=use]{glossaries}
\usepackage[postpunc=;]{glossaries-extra}
\makeglossaries
\newglossaryentry{zebra}{name={Zebra},description={striped}}
\newglossaryentry{apple}{name={Apple},description={fruit}}
\begin{document}
\gls{zebra} \gls{apple}.

\printglossary[title= List of Notations]
\end{document}`;
  const both = load(combined);
  assert.equal(both.glossary.provider, 'glossaries-extra');
  assert.equal(both.glossary.sortUse, true);
  assert.equal(both.glossary.postPunctuation, ';');
  const list = glossaryList(both.doc);
  assert.equal(list.attrs.version, '1.57');
  assert.equal(list.attrs.postPunctuation, ';');
  assert.equal(list.attrs.title, 'List of Notations');
  assert.equal(list.attrs.source, '\\printglossary[title= List of Notations]');
  assert.deepEqual(JSON.parse(list.attrs.rows).map(row => row.id), ['zebra', 'apple']);
});

test('print commands require declarations, supported options and resolved definitions', () => {
  const missingDeclaration = String.raw`\documentclass{article}
\usepackage{glossaries}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api}.

\printglossaries
\end{document}`;
  const missing = load(missingDeclaration);
  assert.equal(missing.glossary.valid, true);
  assert.equal(missing.glossary.declared, false);
  assert.equal(displays(missing.doc)[0].display, 'Application Programming Interface (API)');
  const rawPrint = missing.doc.content.find(node => node.type === 'raw');
  assert.ok(rawPrint);
  assert.equal(serialize(rawPrint).trim(), '\\printglossaries');

  const unsupportedPrint = missingDeclaration.replace('\\usepackage{glossaries}', '\\usepackage{glossaries}\n\\makeglossaries')
    .replace('\\printglossaries', '\\printglossary[style=long]');
  const unsupported = load(unsupportedPrint);
  const rawUnsupported = unsupported.doc.content.find(node => node.type === 'raw');
  assert.ok(rawUnsupported);
  assert.equal(serialize(rawUnsupported).trim(), '\\printglossary[style=long]');

  const external = String.raw`\documentclass{article}
\usepackage{glossaries}
\loadglsentries{glossary}
\makeglossaries
\begin{document}
\gls{api}.

\printglossaries
\end{document}`;
  const externalModel = load(external);
  assert.equal(externalModel.glossary.valid, false);
  assert.deepEqual(externalModel.glossary.diagnostics, ['external-definitions-unresolved']);
  assert.ok(externalModel.doc.content.some(node => node.type === 'raw'));

  const inputBody = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api}.
\input{extra}

\printglossaries
\end{document}`;
  const inputModel = load(inputBody);
  assert.equal(inputModel.glossary.externalContent, true);
  assert.ok(inputModel.doc.content.some(node => node.type === 'raw' && serialize(node).trim() === '\\printglossaries'));

  const noidx = missingDeclaration.replace('\\usepackage{glossaries}', '\\usepackage[style=long]{glossaries}');
  const style = load(noidx);
  assert.equal(style.glossary.valid, false);
  assert.deepEqual(style.glossary.diagnostics, ['glossaries-options-unsupported']);
  assert.ok(style.doc.content.some(node => node.type === 'raw'));

  const routes = missingDeclaration.replace('\\usepackage{glossaries}', '\\usepackage{glossaries}\n\\makenoidxglossaries')
    .replace('\\makeglossaries', '');
  const noidxRoute = load(routes);
  assert.equal(noidxRoute.glossary.valid, false);
  assert.ok(noidxRoute.glossary.diagnostics.includes('unsupported-glossary-route'));

  const bib2gls = missingDeclaration.replace('\\usepackage{glossaries}', '\\usepackage{glossaries}\n\\GlsXtrLoadResources[src={x}]');
  const bib2glsModel = load(bib2gls);
  assert.equal(bib2glsModel.glossary.valid, false);
  assert.ok(bib2glsModel.glossary.diagnostics.includes('unsupported-glossary-route'));
});

test('unsupported properties, custom text macros and malformed input stay Raw', () => {
  const unknownProperty = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{api}{name={API},description={interface},type={main}}
\begin{document}
\gls{api}.
\end{document}`;
  const propertyModel = load(unknownProperty);
  assert.equal(propertyModel.glossary.valid, false);
  assert.deepEqual(propertyModel.glossary.diagnostics, ['unsupported-glossary-property:type']);
  assert.ok(propertyModel.doc.content.some(node => node.type === 'raw' && serialize(node).includes('\\gls{api}')));

  const customMacro = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\def \acUSA {\BeginAccSupp{method=plain,ActualText=USA}\textsc{usa}\EndAccSupp{}}
\newacronym{USA}{\acUSA}{United States of America}
\begin{document}
In the \gls{USA} of 1980s\ldots
\end{document}`;
  const customModel = load(customMacro);
  assert.equal(customModel.glossary.valid, false);
  assert.deepEqual(customModel.glossary.diagnostics, ['unresolved-glossary-macro:acUSA']);
  assert.ok(customModel.doc.content.some(node => node.type === 'raw'));

  const malformed = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newacronym{api}{API}
\begin{document}
\gls{api}.
\end{document}`;
  assert.equal(load(malformed).glossary.valid, false);
  assert.ok(load(malformed).glossary.diagnostics.includes('malformed-newacronym'));

  const undeclared = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\begin{document}
Before \gls{missing} after.
\end{document}`;
  const undeclaredModel = load(undeclared);
  const raw = undeclaredModel.parsed.blocks.find(block => block.includes('\\gls{missing}'));
  const nodes = importBlocks(raw, {
    engine: 'xelatex', environmentDefinitions: undeclaredModel.definitions, glossary: undeclaredModel.glossary,
  });
  assert.equal(nodes[0].type, 'raw');
  assert.equal(serialize(nodes[0]), raw);
});

test('Chinese, English and mixed glossary entries preserve visible text and list rows', () => {
  const source = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newglossaryentry{mix}{name={混合 Mixed 术语},description={中英混排描述}}
\newglossaryentry{cn}{name={中文},description={中文描述}}
\newacronym{api}{API}{应用程序接口}
\newglossaryentry{apple}{name={Apple},description={苹果}}
\begin{document}
\gls{api} \gls{api} \gls{cn} \gls{mix} \gls{apple} \glspl{api}.

\printglossaries
\end{document}`;
  const {glossary, doc} = load(source);
  assert.equal(glossary.valid, true);
  const attrs = displays(doc.content.find(node => node.type === 'paragraph'));
  assert.deepEqual(attrs.map(item => item.display), [
    '应用程序接口 (API)', 'API', '中文', '混合 Mixed 术语', 'Apple', 'APIs',
  ]);
  const rows = JSON.parse(glossaryList(doc).attrs.rows);
  assert.deepEqual(rows.map(row => row.id), ['api', 'apple', 'cn', 'mix']);
  assert.equal(rows.find(row => row.id === 'api').description, '应用程序接口');
  assert.equal(rows.find(row => row.id === 'mix').name, '混合 Mixed 术语');
  assert.equal(rows.find(row => row.id === 'apple').description, '苹果');
});

test('glossary source projection preserves commands, prose edits, math and undo', () => {
  const source = String.raw`\documentclass{article}
\usepackage[sort=use]{glossaries}
\usepackage[postpunc=;]{glossaries-extra}
\makeglossaries
\newglossaryentry{beta}{name={beta},description={second letter}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
Prose \gls{api} and $x^2 + \alpha$ text with \gls{beta}.
$$\frac{a}{b}$$

\printglossary[title= List of Notations]
\end{document}`;
  const model = load(source);
  const projection = sourceProjection(source, model.doc);
  assert.ok(projection);
  assert.ok(model.doc.content.some(node => node.type === 'glossaryList'));
  const paragraph = model.doc.content.find(node => node.type === 'paragraph');
  const text = paragraph.content.find(node => node.type === 'text' && node.text.includes('text with'));
  assert.ok(text);
  assert.ok(paragraph.content.some(node => node.type === 'glossary'));
  assert.ok(paragraph.content.some(node => node.type === 'math' || node.marks));
  const inlineMath = paragraph.content.find(node => node.type === 'math');
  assert.ok(inlineMath);
  assert.equal(inlineMath.attrs.latex, 'x^2 + \\alpha');
  text.text = text.text.replace('text with', 'edited text with');
  const changes = richSourceChanges(projection, model.doc, {editProse: true});
  assert.ok(changes?.length);
  const changed = changes.toReversed().reduce((value, change) =>
    value.slice(0, change.from) + change.insert + value.slice(change.to), source);
  assert.equal(changed, source.replace('text with', 'edited text with'));
  assert.ok(changed.includes('\\gls{api}'));
  assert.ok(changed.includes('\\gls{beta}'));
  assert.ok(changed.includes('\\printglossary[title= List of Notations]'));
  assert.ok(changed.includes('$$\\frac{a}{b}$$'));
  const reverted = richSourceChanges(sourceProjection(changed, model.doc), model.doc, {editProse: true});
  assert.ok(Array.isArray(reverted));
});

test('adjacent inline math does not poison glossary declarations or other blocks', () => {
  const source = String.raw`\documentclass{article}
\usepackage{glossaries}
\makeglossaries
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\gls{api} before.

Assume $\rm{char}$$(k)\neq 2$ near \gls{api} here.

\printglossaries
\end{document}`;
  const {glossary, doc} = load(source);
  assert.equal(glossary.valid, true);
  assert.equal(glossary.entries.size, 1);
  assert.equal(doc.content[0].type, 'paragraph');
  assert.ok(doc.content.some(node => node.type === 'raw' && serialize(node).includes('$\\rm{char}$$(k)')));
  assert.ok(doc.content.some(node => node.type === 'raw' && serialize(node).includes('\\printglossaries')));
});

test('generated glossary rows include references that follow the print command', () => {
  const source = String.raw`\documentclass{article}
\usepackage[sort=use]{glossaries}
\makeglossaries
\newglossaryentry{zebra}{name={Zebra},description={striped}}
\newacronym{api}{API}{Application Programming Interface}
\begin{document}
\printglossary[title= List of Notations]

Earlier prose.

First use: \gls{api} and \gls{zebra}.
\end{document}`;
  const {glossary, doc} = load(source);
  assert.equal(glossary.valid, true);
  const list = glossaryList(doc);
  assert.ok(list);
  assert.deepEqual(JSON.parse(list.attrs.rows).map(row => row.id), ['api', 'zebra']);
  const usage = doc.content.find(node => node.type === 'paragraph' &&
    node.content?.some(child => child.type === 'text' && child.text.includes('First use')));
  assert.equal(displays(usage)[0].display, 'Application Programming Interface (API)');
  assert.equal(serialize(list), '\\printglossary[title= List of Notations]');
});
