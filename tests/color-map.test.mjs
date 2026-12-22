import assert from 'node:assert/strict';
import test from 'node:test';
import {xcolorMaps} from '../apps/web/latex/color-map.mjs';

test('math color map resolves xcolor names, mixes and local definitions', () => {
  const maps = xcolorMaps('\\usepackage{xcolor}\\definecolor{myred}{HTML}{123456}');
  assert.equal(maps.resolve('red'), '#ff0000');
  assert.equal(maps.resolve('orange'), '#ff8000');
  assert.equal(maps.resolve('green'), '#00ff00');
  assert.equal(maps.resolve('myred'), '#123456');
  assert.match(maps.resolve('red!50!white'), /^#[0-9a-f]{6}$/);
  assert.equal(maps.resolve('unknown-color'), null);
  assert.equal(maps.resolve('#ff8000'), null);
});

test('math color map follows xcolor only when the preamble loads it', () => {
  assert.equal(xcolorMaps('').resolve('orange'), '#ff8000');
  assert.equal(xcolorMaps('\\usepackage{color}').resolve('orange'), '#ff8000');
  assert.equal(xcolorMaps('\\usepackage{xcolor}').resolve('orange'), '#ff8000');
});
