import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {packageCatalog} from '../apps/web/latex/document-modules.mjs';
import {extensionCommands,extensionEnvironments} from '../apps/web/latex/package-extension.mjs';
import {commandCatalogueSupplement} from '../scripts/ci/stage-command-catalogue.mjs';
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
  for(const key of ['lstinline','Verb','dv','derivative','enquote'])
    assert.equal(exact('\\'+key).status,'render',key);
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
