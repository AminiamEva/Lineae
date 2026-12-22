import test from 'node:test';
import assert from 'node:assert/strict';
import { plainTabularCss } from '../apps/web/src/editor/plain-tabular-rules.js';

const base = {
  selector: '.s',
  boundaries: [{ rules: 1 }, { rules: 1 }],
  rowRules: [[], []],
  trailingRules: [],
  ruleWidth: 1,
  doubleSep: 2,
};

test('rejects incomplete or unsupported layouts', () => {
  assert.equal(plainTabularCss({ ...base, boundaries: [{ rules: 1 }] }), null);
  assert.equal(plainTabularCss({ ...base, rowRules: [['\\midrule']] }), null);
  assert.equal(plainTabularCss({ ...base, rowRules: null }), null);
  assert.equal(plainTabularCss({ ...base, boundaries: [{ rules: 1 }, { rules: 1, at: true }] }), null);
  assert.equal(plainTabularCss({ ...base, boundaries: [{ rules: 1 }, { rules: 0, tabcolsep: false }] }), null);
  assert.equal(plainTabularCss({ ...base, ruleWidth: 0 }), null);
  assert.equal(plainTabularCss({ ...base, doubleSep: -1 }), null);
});

test('paints single rules centered on the boundary and adds no cell width', () => {
  const css = plainTabularCss(base).join('\n');
  assert.match(css, /\{border:0\}/);
  assert.match(css, /:nth-child\(1\)::before\{[^}]*left:-0\.5px;width:1px/);
  assert.match(css, /:nth-child\(1\)::after\{[^}]*left:calc\(100% - 0\.5px\);width:1px/);
  assert.doesNotMatch(css, /padding-(left|right):calc/);
  assert.doesNotMatch(css, /background-image/);
});

test('double rules widen cells by doublerulesep and stripe the paint', () => {
  const css = plainTabularCss({
    ...base,
    boundaries: [{ rules: 2 }, { rules: 0 }, { rules: 3 }],
    rowRules: [['\\hline'], []],
    trailingRules: ['\\hline'],
  }).join('\n');
  assert.match(css, /:nth-child\(1\)\{padding-left:calc\(var\(--tabcolsep\) \+ 2px\)\}/);
  assert.match(css, /:nth-child\(1\)::before\{[^}]*width:3px;background:repeating-linear-gradient\(to right,currentColor 0 1px,transparent 1px 2px\)/);
  assert.match(css, /:nth-child\(2\)\{padding-right:calc\(var\(--tabcolsep\) \+ 4px\)\}/);
  assert.match(css, /:nth-child\(2\)::after\{[^}]*width:5px;background:repeating-linear-gradient/);
  assert.doesNotMatch(css, /:nth-child\(2\)::before/);
  assert.match(css, /tr:nth-child\(1\) > :is\(td,th\)\{padding-top:1px;[^}]*background-size:100% 1px/);
  assert.match(css, /tr:nth-child\(2\) > :is\(td,th\)\{padding-bottom:1px;[^}]*background-position:0 100%/);
});

test('collapses paint when doublerulesep is not wider than the rule', () => {
  const css = plainTabularCss({
    ...base,
    boundaries: [{ rules: 2 }, { rules: 2 }],
    ruleWidth: 1,
    doubleSep: 0.5,
  }).join('\n');
  assert.match(css, /::before\{[^}]*width:1\.5px;background:currentColor/);
});
