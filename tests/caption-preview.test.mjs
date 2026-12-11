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

test('long mixed CJK/Latin captions keep their token order and wrap spacing', () => {
  const source = '这是一个很长的中文标题 with English words and $x_{i}+y^{2}$ in the middle '
    + 'that continues across a second logical line.\n第二行 keeps 中文 and English together.';
  assert.deepEqual(captionParts(source), [
    text('这是一个很长的中文标题 with English words and '),
    math('x_{i}+y^{2}'),
    text(' in the middle that continues across a second logical line. 第二行 keeps 中文 and English together.'),
  ]);
});

test('single-line, multi-line and short-title bodies stay separate', () => {
  assert.deepEqual(captionParts('单行标题'), [text('单行标题')]);
  assert.deepEqual(captionParts('第一行\\\\第二行\\\\第三行'),
    [text('第一行'), brk(), text('第二行'), brk(), text('第三行')]);
  // The optional short title is not part of the rendered body; only the body
  // string is passed to this preview layer.
  assert.deepEqual(captionParts('Long body 中文 English'),
    [text('Long body 中文 English')]);
  assert.deepEqual(captionParts('100\\% 中文 \\{braces\\}'),
    [text('100\\% 中文 \\{braces\\}')]);
});

test('mixed math, breaks and escaped dollars preserve every boundary', () => {
  assert.deepEqual(
    captionParts('前 $a$ 中\\\\后 \\(b\\) 尾 \\$5 结束'),
    [text('前 '), math('a'), text(' 中'), brk(), text('后 '), math('b'), text(' 尾 $5 结束')]);
  assert.deepEqual(captionParts('$a{b}$\\\\$c_{d}$'),
    [math('a{b}'), brk(), math('c_{d}')]);
});