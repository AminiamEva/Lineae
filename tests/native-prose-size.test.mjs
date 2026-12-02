import test from 'node:test';
import assert from 'node:assert/strict';
import {markedRuns} from '../apps/web/src/editor/native-text/prose-runs.mjs';
import {serialize} from '../apps/web/src/editor/latex-codec.js';

test('native projection reads decimal \\fontsize runs', () => {
  const text = '{\\fontsize{10.54}{13}\\selectfont 中}文';
  const runs = markedRuns(text);
  assert.deepEqual(runs[0].marks, ['textStyle']);
  assert.equal(runs[0].text, '中');
  assert.equal(runs.at(-1).text, '文');
});

test('a default-size choice clears the size attribute instead of writing \\fontsize', () => {
  const node = {type:'text', text:'中', attrs:{}, marks:[{type:'textStyle', attrs:{fontSize:null}}]};
  assert.equal(serialize(node), '中');
  const marked = {type:'text', text:'中', attrs:{}, marks:[{type:'textStyle', attrs:{fontSize:'18pt'}}]};
  assert.equal(serialize(marked), '{\\fontsize{18}{22}\\selectfont 中}');
});
