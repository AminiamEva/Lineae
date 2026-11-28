import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captionParts } from '../apps/web/src/editor/caption-preview.js';

const text = value => ({ type: 'text', value });
const math = value => ({ type: 'math', value });
const brk = () => ({ type: 'break' });

test('plain, empty and multiple inline formulas keep their order', () => {
  assert.deepEqual(captionParts(''), []);
  assert.deepEqual(captionParts('纯文本'), [text('纯文本')]);
  assert.deepEqual(captionParts('$R_1$ 与 $C_2=0.8\\,\\mu\\mathrm{F}$'), [math('R_1'), text(' 与 '), math('C_2=0.8\\,\\mu\\mathrm{F}')]);
  assert.deepEqual(captionParts('$\\mathcal{PT}$对称。'), [math('\\mathcal{PT}'), text('对称。')]);
});

test('parenthesized math and escaped dollars are separated safely', () => {
  assert.deepEqual(captionParts('\\(y^2\\)。'), [math('y^2'), text('。')]);
  assert.deepEqual(captionParts('价格 \\$5 与行内 \\(y^2\\)。'), [text('价格 $5 与行内 '), math('y^2'), text('。')]);
  assert.deepEqual(captionParts('$a{b}$ 后'), [math('a{b}'), text(' 后')]);
});

test('unknown or unclosed syntax stays literal text', () => {
  assert.deepEqual(captionParts('$unclosed'), [text('$unclosed')]);
  assert.deepEqual(captionParts('$unclosed {'), [text('$unclosed {')]);
  assert.deepEqual(captionParts('\\textbf{bold}'), [text('\\textbf{bold}')]);
  assert.deepEqual(captionParts('$$display$$'), [text('$$display$$')]);
});

test('explicit line breaks are tokens, source newlines collapse like TeX spaces', () => {
  assert.deepEqual(captionParts('第一行\\\\第二行'), [text('第一行'), brk(), text('第二行')]);
  assert.deepEqual(captionParts('第一行\\newline第二行'), [text('第一行'), brk(), text('第二行')]);
  assert.deepEqual(captionParts('软\n换行'), [text('软 换行')]);
  assert.deepEqual(captionParts(' 前\r\n\t后  '), [text(' 前 后 ')]);
});