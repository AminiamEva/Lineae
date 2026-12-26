import {test} from 'node:test';
import assert from 'node:assert/strict';
import {containedMathEdit, minimalChange} from '../apps/web/src/editor/math-align.mjs';

// MathLive canonicalizations (hand-constructed the way the scratch field
// serializes them): scripts get braces, \frac12 -> \frac{1}{2}, smartFence
// wraps groups, mathEditorSource injects \nolimits for inline operators.

test('inline suffix goes after the last authored group, preserving untouched spelling', () => {
  for (const [source,normalized] of [
    ['a^{2} + b^{ 3 }','a^2+b^3'],
    ['\\theta_{1} + \\theta_{2}','\\theta_1+\\theta_2'],
    ['\\text{a  b} +x^{2}','\\text{a b}+x^2'],
  ]) {
    const edit=containedMathEdit(source,normalized,normalized+'+C',{inline:true});
    assert.deepEqual(edit,{latex:source+'+C',from:source.length,to:source.length,insert:'+C'});
  }
});

test('edit inside a formula keeps untouched spellings intact', () => {
  const edit = containedMathEdit('x^2+y_i', 'x^{2}+y_{i}', 'x^{2}+z_{i}');
  assert.ok(edit);
  assert.equal(edit.latex, 'x^2+z_i');
  assert.equal(edit.from, 4);
  assert.equal(edit.insert, 'z');
});

test('editing the start preserves a \frac12 spelling at the end', () => {
  const edit = containedMathEdit('a+\\frac12', 'a+\\frac{1}{2}', 'A+\\frac{1}{2}');
  assert.ok(edit);
  assert.equal(edit.latex, 'A+\\frac12');
});

test('editing a \frac argument keeps the compact spelling of the other', () => {
  const edit = containedMathEdit('\\frac12', '\\frac{1}{2}', '\\frac{1}{3}');
  assert.ok(edit);
  assert.equal(edit.latex, '\\frac13');
});

test('inline \nolimits injections do not leak into the source', () => {
  const edit = containedMathEdit('\\sum_i a_i', '\\sum\\nolimits_{i}a_{i}', '\\sum\\nolimits_{i}b_{i}', {inline: true});
  assert.ok(edit);
  assert.equal(edit.latex, '\\sum_i b_i');
});

test('a caret typed into the formula becomes the document spelling', () => {
  const edit = containedMathEdit('a+b', 'a+b', 'a\\text{ˆ}b');
  assert.ok(edit);
  assert.equal(edit.latex, 'a\\textasciicircum{}b');
});

test('a whole-formula rewrite (smartFence) still maps to the full value', () => {
  const edit = containedMathEdit('x+y', 'x+y', '\\left(x+y\\right)');
  assert.ok(edit);
  assert.equal(edit.latex, '\\left(x+y\\right)');
});

test('no-op and empty diffs return null', () => {
  assert.equal(containedMathEdit('x^2', 'x^{2}', 'x^{2}'), null);
  assert.equal(containedMathEdit('', '', ''), null);
});

test('minimalChange is a valid prefix/suffix replacement', () => {
  for (const [before, after] of [
    ['x^2+y_i', 'x^{2}+z_{i}'],
    ['\\frac12+y', '\\frac{1}{2}+z'],
    ['a+b', 'a\\text{ˆ}b'],
  ]) {
    const [{from, to, insert}] = minimalChange(before, after);
    assert.equal(before.slice(0, from) + insert + before.slice(to), after);
  }
});
