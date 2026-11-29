import {xeMathWidth12} from '../typesetting/font-measurement.mjs';
import {installMathFieldStyle} from './math-field-style.js';

// Caption preview keeps the LaTeX string as the editing/serializing truth and
// only presents inline math for reading. Unknown commands stay literal text;
// nothing is injected as HTML.
function inlineMathClose(source, start, closer) {
  for (let index = start; index < source.length; index++) {
    if (source[index] === '\\') {
      if (source.startsWith(closer, index)) return index;
      index++;
      continue;
    }
    if (closer === '$' && source[index] === '$') return index;
  }
  return -1;
}

export function captionParts(source) {
  const text = String(source ?? '');
  const parts = [];
  let buffer = '';
  const flush = () => { if (buffer) { parts.push({ type: 'text', value: buffer.replace(/\s+/g, ' ') }); buffer = ''; } };
  for (let index = 0; index < text.length;) {
    const char = text[index];
    if (char === '\\') {
      if (text[index + 1] === '$') { buffer += '$'; index += 2; continue; }
      if (text[index + 1] === '(') {
        const close = inlineMathClose(text, index + 2, '\\)');
        if (close > index + 2) {
          flush();
          parts.push({ type: 'math', value: text.slice(index + 2, close) });
          index = close + 2;
          continue;
        }
      }
      if (text[index + 1] === '\\') {
        flush();
        parts.push({ type: 'break' });
        index += 2;
        continue;
      }
      if (text.startsWith('\\newline', index) && !/[A-Za-z]/.test(text[index + 8] ?? '')) {
        flush();
        parts.push({ type: 'break' });
        index += 8;
        continue;
      }
      buffer += char;
      index++;
      continue;
    }
    if (char === '$') {
      if (text[index + 1] === '$') { buffer += '$$'; index += 2; continue; }
      const close = inlineMathClose(text, index + 1, '$');
      if (close > index + 1) {
        flush();
        parts.push({ type: 'math', value: text.slice(index + 1, close) });
        index = close + 1;
        continue;
      }
    }
    buffer += char;
    index++;
  }
  flush();
  return parts;
}

export function focusCaptionSource(span, source) {
  span.textContent = source;
  const selection = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(span);
  range.collapse(false);
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function renderCaptionPreview(container, source) {
  container.replaceChildren(...captionParts(source).map(part => {
    if (part.type === 'text') return document.createTextNode(part.value);
    if (part.type === 'break') return document.createElement('br');
    const field = document.createElement('math-field');
    field.setAttribute('read-only', '');
    field.setAttribute('default-mode', 'inline-math');
    field.setAttribute('contenteditable', 'false');
    field.setAttribute('aria-label', part.value);
    field.addEventListener('mount', () => installMathFieldStyle(field));
    field.textContent = part.value;
    return field;
  }));
}

export function calibrateXeCaptionMath(container, engine) {
  const em = parseFloat(getComputedStyle(container).fontSize);
  for (const field of container.querySelectorAll('math-field')) {
    const width = engine === 'xelatex' ? xeMathWidth12(field.value, em) : null;
    field.style.width = width === null ? '' : width + 'px';
  }
}

// Single/multi layout must follow the rendered line boxes (math fields
// included), not the raw LaTeX source width measured on a canvas.
export function captionMetrics(text) {
  const range = document.createRange();
  range.selectNodeContents(text);
  const rects = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
  const tops = [];
  for (const rect of rects) {
    if (!tops.some(top => Math.abs(top - rect.top) <= 10)) tops.push(rect.top);
  }
  const lines = tops.length;
  const width = lines === 1 && rects.length
    ? Math.max(...rects.map(rect => rect.right)) - Math.min(...rects.map(rect => rect.left))
    : 0;
  return { lines, width };
}