import assert from 'node:assert/strict';
import test from 'node:test';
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
