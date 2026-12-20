import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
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
const packageOptions = entry => entry.parameters.flatMap(parameter => parameter.values ?? [parameter]);

test('every 3A acceptance case is present without conflating compilation and browser support', () => {
  const matrix = JSON.parse(readFileSync(new URL('../tests/fixtures/xelatex-3a/acceptance.json', import.meta.url)));
  const checks = supplement.flatMap(entry => (entry.parameters ?? [])
    .flatMap(parameter => parameter.values ?? [parameter])
    .flatMap(parameter => parameter.checks ?? []));
  for (const row of matrix.packages) {
    const item = checks.find(check => check.evidence.includes(row.id));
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
  const [biber] = packageOptions(biblatex).find(item => item.syntax === '[backend=biber]').checks;
  assert.equal(biber.testedEngine, 'xelatex');
  assert.deepEqual(biber.tools, ['Biber']);
  const natbib = exact(String.raw`\usepackage[numbers,sort&compress]{natbib}`);
  const [numeric] = packageOptions(natbib).find(item => item.syntax === '[sort&compress]').checks;
  assert.equal(numeric.status, 'render');
  assert.equal(numeric.profile, 'xelatex');
  assert.equal(numeric.onlyEngine, undefined);
});

test('package options are deduplicated and different values are listed under their key', () => {
  const chicago = exact('biblatex-chicago');
  const options = packageOptions(chicago);
  const forms = options.map(option => option.syntax);
  assert.equal(forms.length, new Set(forms).size);
  assert.ok(forms.every(syntax => !syntax?.includes(',')));
  for (const syntax of ['[authordate-trad]', '[backend=biber]', '[autolang=none]',
    '[booklongxref=false]', '[postnotepunct]', '[compresspages]', '[strict]']) {
    assert.ok(forms.includes(syntax), syntax);
  }
  const authordate = options.find(option => option.syntax === '[authordate-trad]');
  assert.deepEqual(authordate.checks[0].evidence, ['P718', 'P719', 'P720']);

  const biblatex = exact('biblatex');
  const style = biblatex.parameters.find(option => option.syntax === '[style]');
  assert.ok(style.values.some(option => option.label === 'alphabetic' && option.syntax === '[style=alphabetic]'));
  assert.ok(style.values.some(option => option.label === 'authoryear' && option.syntax === '[style=authoryear]'));
  const sorting = packageOptions(biblatex).find(option => option.syntax === '[sorting=nyt]');
  assert.deepEqual(new Set(sorting.checks.flatMap(check => check.tools)), new Set(['BibTeX', 'Biber']));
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
