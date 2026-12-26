import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {extensionCommands,extensionEnvironments} from '../apps/web/latex/package-extension.mjs';
import {commandCatalogueSupplement} from '../scripts/ci/stage-command-catalogue.mjs';
import {packageCatalog, packageDefinitions} from '../apps/web/latex/document-modules.mjs';
import {packageSwitches, packageSettings} from '../apps/web/latex/package-settings.mjs';
import {packageSignatures} from '../apps/web/latex/package-commands.mjs';
import {citationCommandSignatures} from '../apps/web/latex/reference-commands.mjs';
import {acronymCommandSignatures} from '../apps/web/latex/acronyms.mjs';
import {glossaryCommandSignatures} from '../apps/web/latex/glossaries.mjs';
import {environmentAlternatives, searchSupportedCommands, supportedCommands} from '../apps/web/latex/supported-commands.mjs';

test('a pasted figure opener finds the editable figure and its placement support', () => {
  const results = searchSupportedCommands(String.raw`\begin{figure}[H]`);
  const [{command, match}] = results;
  assert.equal(command.syntax, String.raw`\begin{figure}`);
  assert.equal(command.status, 'editable');
  assert.equal(match, 'exact');
  assert.deepEqual(command.parameters.map(({syntax}) => syntax), ['[h]', '[t]', '[b]', '[p]', '[!htbp]', '[H]']);
  assert.equal(command.parameters.at(-1).status, 'render');
  assert.match(command.parameters.at(-1).en, /float package/);
  assert.ok(results.some(item => item.command.syntax === String.raw`\includegraphics` && item.match === 'similar'));
});

test('matching recognises partial environments, typos and case-sensitive commands', () => {
  assert.equal(searchSupportedCommands(String.raw`\begin{fig`)[0].command.syntax, String.raw`\begin{figure}`);
  assert.equal(searchSupportedCommands('figuer')[0]?.match, 'similar');
  assert.equal(searchSupportedCommands(String.raw`\Gamma`)[0].command.syntax, String.raw`\Gamma`);
  assert.equal(searchSupportedCommands('supported-cmd-missing').length, 0);
});

test('render-only and unverified entries do not imply parameter editing support', () => {
  assert.equal(searchSupportedCommands(String.raw`\tableofcontents`)[0].command.status, 'render');
  assert.equal(searchSupportedCommands(String.raw`\Gamma`)[0].command.parameters, null);
  for (const [name, warning] of environmentAlternatives) {
    const item = supportedCommands.find(({syntax}) => syntax === '\\begin{' + name + '}');
    assert.equal(item.status, 'source');
    assert.equal(item.warning, warning);
  }
});

const supplement = commandCatalogueSupplement();
const exact = query => searchSupportedCommands(query, supplement).find(item => item.match === 'exact')?.command;

test('every 3A acceptance case is present without conflating compilation and browser support', () => {
  const matrix = JSON.parse(readFileSync(new URL('../tests/fixtures/xelatex-3a/acceptance.json', import.meta.url)));
  const parameters = supplement.flatMap(entry => entry.parameters ?? []);
  for (const row of matrix.packages) {
    const item = parameters.find(parameter => parameter.evidence?.includes(row.id));
    assert.ok(item, row.id);
    if (row.disposition === 'supported') {
      assert.ok(['compile', 'render'].includes(item.status), row.id);
      assert.equal(item.testedEngine, 'xelatex');
    } else {
      assert.equal(item.status, row.disposition === 'unverified' ? 'unverified' : 'source');
    }
    assert.equal(item.onlyEngine, undefined, row.id + ' is not compiler-exclusive by inference');
  }
  for (const row of matrix.environments) {
    const env = exact('\\begin{' + row.name + '}');
    assert.ok(env.evidence.includes(row.id));
    if (row.disposition !== 'supported') assert.equal(env.status, 'source');
  }
  const biblatex = exact(String.raw`\usepackage[backend=biber]{biblatex}`);
  const biber = biblatex.parameters.find(item => item.syntax === '[backend=biber]');
  assert.equal(biber.testedEngine, 'xelatex');
  assert.deepEqual(biber.tools, ['Biber']);
  const natbib = exact(String.raw`\usepackage[numbers,sort&compress]{natbib}`);
  const numeric = natbib.parameters.find(item => item.syntax === '[numbers,sort&compress]');
  assert.equal(numeric.status, 'render');
  assert.equal(numeric.profile, 'xelatex');
  assert.equal(numeric.onlyEngine, undefined);
});

test('the catalogue covers the actual reference package command signatures', () => {
  for (const {name, repeat, paren, star} of citationCommandSignatures()) {
    const citation = exact(name);
    assert.ok(citation, name);
    assert.equal(citation.parameters.some(arg => arg.syntax === '*'), star);
    if (repeat) assert.ok(citation.parameters.some(arg => arg.syntax.endsWith(' ...')));
    if (paren) assert.ok(citation.parameters.some(arg => arg.syntax.startsWith('(')));
  }
  for (const {name, provider} of acronymCommandSignatures()) {
    assert.ok(exact(name).parameters.some(arg => arg.packages?.includes(provider)), name + ' ' + provider);
  }
  for (const {name} of glossaryCommandSignatures()) assert.ok(exact(name), name);
  const glossary = exact('printglossary');
  assert.equal(glossary.parameters.find(arg => arg.syntax === '[title=…]').status, 'render');
  assert.equal(glossary.parameters.find(arg => arg.syntax === '[type=…]').status, 'source');
  assert.equal(exact('refsegment').parameters.length, 0);
});

test('package and command inventories track the editing registries without whole-package claims', () => {
  const docs = readFileSync(new URL('../docs/supported-commands.md', import.meta.url), 'utf8');
  const packages = supplement.filter(item => item.syntax.startsWith('\\usepackage{'));
  assert.equal(new Set(packages.map(item => item.syntax)).size, packages.length);
  for (const item of packages) {
    assert.ok(['partial', 'unverified'].includes(item.status), item.syntax);
    assert.ok(docs.includes('\x60' + item.syntax.slice(12, -1) + '\x60'), item.syntax);
  }
  for (const {name} of packageCatalog) {
    assert.equal(exact('\\usepackage{' + name + '}').status, 'partial', name);
  }
  for (const {command} of [...Object.values(packageSettings), ...packageDefinitions]) {
    assert.equal(exact('\\' + command).provider.startsWith('Modules › Packages'), true, command);
  }
  for (const [name, signatures] of Object.entries(packageSignatures)) {
    for (const command of Object.keys(signatures)) {
      assert.ok(exact('\\' + command).packages.includes(name), command);
    }
  }
  for (const env of ['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim', 'Verbatim*', 'BVerbatim', 'LVerbatim', 'SaveVerbatim', 'VerbatimOut',
    'Example', 'CenterExample', 'SideBySideExample', 'PCenterExample', 'PSideBySideExample']) {
    const row = exact('\\begin{' + env + '}');
    assert.equal(row.provider, 'Modules › Objects › Code');
    assert.equal(row.status, 'module');
  }
  const unit = exact('\\unit');
  assert.deepEqual(unit.packages, ['siunitx', 'units']);
  assert.deepEqual(unit.parameters.filter(arg => arg.syntax === '[…]').map(arg => arg.en), ['Options', 'Number']);
  assert.equal(exact('\\pu'), undefined, 'MathJax-only compatibility input is not a native mhchem command');
  assert.equal(exact('\\newtheorem').provider, 'Modules › Definitions');
  assert.equal(exact('\\setmainfont').provider, 'Modules › Document Setup');
  assert.equal(exact('\\newabbreviation').provider, 'Modules › Definitions › Terms');
  assert.ok(searchSupportedCommands('\\Arrownot', supplement).some(
    ({command}) => command.syntax === '\\usepackage{stmaryrd}'));
  assert.ok(exact('\\usepackage{siunitx}').parameters.some(
    p => p.syntax === '[locale=DE]' && p.status === 'unverified' && !p.testedEngine));
});

test('project examples link to their styles and preserve unverified inputs', () => {
  for (const [name, key] of Object.entries({
    deslides:'innprod', present:'nearbyexample', presentation:'codeinline', syllabus:'header', mathe:'folgtnach',
  })) {
    const style = exact('\\usepackage{' + name + '}');
    assert.equal(style.status, 'partial');
    assert.ok(style.related.includes(key));
    assert.deepEqual(exact('\\' + key).packages, [name]);
  }
  const brush = exact('\\usepackage{pbsifont}');
  assert.deepEqual(brush.parameters.filter(p=>p.status==='module').map(p=>p.syntax), ['[yes]', '[no]']);
  for (const name of ['ibltext','programsp']) assert.equal(exact('\\usepackage{' + name + '}').status, 'unverified');
});

test('both minted providers link to body, inline code, settings and file controls', () => {
  for (const name of ['minted', 'minted2']) {
    const owner = exact('\\usepackage{' + name + '}');
    assert.equal(owner.status, 'partial');
    for (const key of ['begin{minted}', 'mintinline', 'mint', 'setminted', 'inputminted']) {
      assert.ok(owner.related.includes(key), name + ' ' + key);
      assert.ok(exact('\\' + key).packages.includes(name));
    }
  }
  const block = exact('\\begin{minted}');
  assert.deepEqual(block.parameters.map(arg => arg.status), ['module', 'module', 'editable']);
  assert.deepEqual(exact('\\lstinline').packages, ['listings']);
});

test('grouped package searches return each load once and link the relevant definition editors', () => {
  const records = searchSupportedCommands('\\RequirePackage{mathtools, xparse, mathtools}', supplement);
  assert.deepEqual(records.filter(item => item.match === 'exact').map(({command}) => command.syntax),
    ['\\usepackage{mathtools}', '\\usepackage{xparse}']);
  for (const syntax of ['\\DeclarePairedDelimiterXPP', '\\NewDocumentCommand', '\\DeclareMathOperator'])
    assert.ok(records.some(({command}) => command.syntax === syntax), syntax);
  assert.equal(exact('newcommand').provider, 'Modules › Definitions › Commands');
  assert.equal(exact('DeclareMathOperator').parameters[0].syntax, '*');
});

test('pasted loads resolve exact providers, including environments and built-in editing tools', () => {
  const all = [...supportedCommands, ...supplement];
  const lookup = names => searchSupportedCommands('\\usepackage{' + names + '}', all).map(({command}) => command.syntax);
  const quick = searchSupportedCommands('\\begin{figure}[H]', all).slice(0,6);
  assert.ok(quick.some(item => item.match === 'similar' && item.command.syntax === '\\includegraphics'));
  const combined = lookup('geometry, fancyhdr, algorithm2e, listings, longtable, etoolbox, amssymb');
  for (const key of ['geometry', 'fancyhead', 'begin{algorithm}', 'begin{lstlisting}', 'begin{longtable}', 'newtoggle', 'varnothing'])
    assert.ok(combined.includes('\\' + key), key);
  for (const [pkg, unrelated] of [['bm', 'bbm'], ['longtable', 'fr-longtable'], ['minted', 'minted2'], ['caption', 'subcaption']])
    assert.ok(!lookup(pkg).includes('\\usepackage{' + unrelated + '}'), pkg);
  assert.ok(lookup('fancyvrb-ex').includes('\\begin{Example}'));
  assert.ok(!lookup('fancyvrb').includes('\\begin{Example}'));
  assert.ok(!lookup('fancyhdr').includes('\\pagestyle'));
  assert.equal(exact('\\begin{multicols*}').parameters[0].status, 'editable');
  assert.equal(exact('\\columnbreak').parameters[0].status, 'source');
});

test('mutually exclusive package flags stay local to one load across repeat builds', () => {
  const next=commandCatalogueSupplement();
  for(const [name,groups] of Object.entries(packageSwitches)){
    const syntax='\\usepackage{'+name+'}';
    const flags=groups.flatMap(([,choices])=>choices.map(([key])=>'['+key+']'));
    for(const entries of [supplement,next]){
      const declared=entries.find(item=>item.syntax===syntax).parameters;
      assert.deepEqual(declared.filter(item=>item.status==='module').map(item=>item.syntax),flags,name);
    }
  }
  assert.ok(!exact('\\usepackage{hyperref}').parameters.some(item=>item.syntax==='[draft]'));
});

test('engine-specific drivers are labelled on individual options', () => {
  const drivers = exact(String.raw`\usepackage[xetex]{hyperref}`).parameters;
  assert.deepEqual(drivers.map(({onlyEngine}) => onlyEngine), ['xelatex', 'lualatex', 'pdflatex']);
  assert.equal(exact('XeTeXlinebreakskip').onlyEngine, 'xelatex');
  assert.equal(exact('begin{acronym}').profile, 'xelatex');
  assert.equal(exact('begin{acronym}').onlyEngine, undefined);
});

test('package loads, isolated fields and engine evidence remain separate', () => {
  assert.deepEqual(commandCatalogueSupplement(), supplement);
  assert.equal(new Set(supplement.map(row => row.syntax)).size, supplement.length);
  for (const {name} of packageCatalog) {
    const row = exact('\\usepackage{' + name + '}');
    assert.equal(row?.status, 'partial', name);
    assert.equal(row.testedEngine, undefined);
    for (const [forms, env] of [[extensionCommands, false], [extensionEnvironments, true]]) {
      for (const [key, [signature, ...labels]] of Object.entries(forms[name] ?? {})) {
        const item = exact(env ? '\\begin{' + key + '}' : '\\' + key);
        assert.ok(row.related.includes(key), name + ' ' + key);
        assert.ok(item.packages.includes(name), key);
        assert.equal(item.status, 'fields');
        assert.equal(item.testedEngine, undefined);
        assert.deepEqual(item.parameters.map(arg => arg.syntax),
          signature.split(' ').map(k => ({s: '*', o: '[…]', m: '{…}', 'd()': '(…)'})[k]), key);
        assert.deepEqual(item.parameters.map(arg => [arg.zh, arg.en]), labels);
      }
    }
  }
  assert.deepEqual(exact('makesavenoteenv').packages, ['footnote','footnotehyper']);
  assert.deepEqual(exact('\\StrLen{Blue}').parameters.map(p => p.syntax), ['{…}', '[…]']);
  assert.deepEqual(exact('\\begin{tasks}[label=Item](2)').parameters.map(p=>p.syntax), ['[…]','(…)']);
  assert.equal(exact('\\usepackage[DIV=10]{typearea}').parameters[0].syntax, '[DIV=10]');
  assert.equal(exact('\\lstinline').status,'module');
  assert.equal(exact('\\Verb').status,'render');
  for(const key of ['dv','derivative','enquote']){
    const item=exact('\\'+key);
    assert.equal(item.status,'editable',key);
    assert.equal(item.provider,'Modules › Objects › Arguments');
    assert.ok(item.en.includes(key==='enquote'?'quotation':'MathLive'),key);
  }
  for(const key of ['foreignlanguage','textenglish','ifboolexpr','ifoptionfinal','FPadd','DTMfetchyear','SQUAREROOT','pgfmathtruncatemacro'])
    assert.equal(exact('\\'+key).status,'fields',key);
  assert.equal(exact('\\lstinline!a+b!').syntax,'\\lstinline');
  assert.equal(exact('\\Verb|a+b|').syntax,'\\Verb');
  assert.equal(exact('\\Verb|a+b!'),undefined);
  assert.equal(exact('\\subcaptionbox').provider,'Modules › Objects › Captions');
  assert.deepEqual(exact('\\StrSubstitute').parameters.map(p=>p.syntax),['[…]','{…}','{…}','{…}','[…]']);
  const rows = searchSupportedCommands('\\RequirePackage{xstring, import}', supplement);
  assert.deepEqual(rows.filter(r => r.match === 'exact').map(r => r.command.syntax),
    ['\\usepackage{xstring}', '\\usepackage{import}']);
  assert.ok(rows.some(r => r.command.syntax === '\\StrLeft' && r.match === 'similar'));
  assert.equal(exact('\\import{dir/}{file}').status, 'fields');
});

test('direct relationships survive the quick search limit with the full catalogue', () => {
  const results = searchSupportedCommands('\\begin{figure}[H]', [...supportedCommands, ...supplement]);
  assert.equal(results[0].match, 'exact');
  assert.ok(results.slice(0, 6).some(item => item.match === 'similar' && item.command.syntax === '\\includegraphics'));
  assert.equal(results.filter(item => item.command.syntax === '\\caption').length, 1);
  assert.ok(results.some(item => item.command.syntax === '\\subfigure' && item.match === 'match'));
});
