import {isUnicodeLatex} from '../../latex/packages.mjs';
import {xeMathWidth12} from '../typesetting/font-measurement.mjs';
import {installMathFieldStyle} from './math-field-style.js';
import {
  captionConfiguration, captionMergedFonts, captionSourceParts, captionFontScale,
} from '../../latex/caption-model.mjs';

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

let documentCaptionConfiguration = captionConfiguration('');

// The document-scoped configuration is rebuilt whenever the preamble changes.
// Caption views read this shared model instead of maintaining package-local
// option copies.
export function setDocumentCaptionConfiguration(value) {
  documentCaptionConfiguration = typeof value === 'string'
    ? captionConfiguration(value) : (value ?? captionConfiguration(''));
  return documentCaptionConfiguration;
}

export function currentCaptionConfiguration() {
  return documentCaptionConfiguration;
}

const FAMILY = Object.freeze({
  roman: 'var(--tex-font-family,"Latin Modern Roman",serif)',
  sans: 'var(--tex-sans-font-family,"Latin Modern Sans",sans-serif)',
  mono: 'var(--tex-mono-font-family,"Latin Modern Mono",monospace)',
});

function labelSeparator(config) {
  switch (config?.labelsep) {
    case 'none': return {delimiter: '', margin: '0px', newline: false};
    case 'period': return {delimiter: '.', margin: '.5em', newline: false};
    case 'space': return {delimiter: '', margin: '.25em', newline: false};
    case 'quad': return {delimiter: '', margin: '1em', newline: false};
    case 'newline': return {delimiter: '', margin: '0px', newline: true};
    case 'endash': return {delimiter: ' \u2013', margin: '.25em', newline: false};
    default: return {delimiter: ':', margin: '.5em', newline: false};
  }
}

function applyFont(target, font, inherited = {}) {
  if (!target) return;
  const size = captionFontScale(font.size);
  target.style.fontSize = size ? size + 'em' : '';
  target.style.fontWeight = font.weight === 'bold' ? '700'
    : font.weight === 'normal' ? '400' : '';
  target.style.fontStyle = font.style === 'italic' ? 'italic'
    : font.style === 'oblique' ? 'oblique' : font.style === 'normal' ? 'normal' : '';
  target.style.fontVariant = font.style === 'small-caps' ? 'small-caps' : '';
  target.style.fontFamily = FAMILY[font.family] ?? '';
  const color = font.colorHex ?? inherited.colorHex;
  target.style.color = color ?? '';
}

// Applies the computed caption paragraph model to the hosting caption element.
// The DOM keeps one stable caption node; only style/data attributes change.
export function applyCaptionConfiguration(caption, config = documentCaptionConfiguration, {
  kind = 'figure',
} = {}) {
  if (!caption) return config;
  const page = caption.closest?.('.document-page');
  if (page?.dataset?.engine && !isUnicodeLatex(page.dataset.engine)) return config;
  const label = caption.querySelector(':scope > .document-caption-label,:scope > .table-caption-label');
  const text = caption.querySelector(':scope > .document-caption-text,:scope > .table-caption-text');
  const fonts = captionMergedFonts(config);
  const separator = labelSeparator(config);
  caption.dataset.captionLabelsep = config.labelsep;
  caption.dataset.captionJustification = config.justification;
  caption.dataset.captionSinglelinecheck = String(config.singlelinecheck);
  caption.dataset.captionFormat = config.format;
  caption.style.setProperty('--caption-label-delim', separator.delimiter);
  caption.style.setProperty('--caption-label-sep', separator.margin);
  caption.style.width = config.widthCss ?? '';
  caption.style.marginInline = config.widthCss ? 'auto' : '';
  caption.style.color = fonts.font.colorHex ?? '';
  if (config.font.color && !config.font.colorResolved)
    caption.dataset.captionColorUndefined = config.font.color;
  else delete caption.dataset.captionColorUndefined;
  applyFont(caption, fonts.font);
  if (label) {
    applyFont(label, fonts.label.size === fonts.font.size ? {...fonts.label, size: null} : fonts.label);
    const custom=config.labels?.[kind];
    label.style.lineHeight=custom?custom.baseline*96/72.27+'px':'';
    if(custom){
      label.dataset.captionName=custom.name;
      label.style.fontSize=custom.size*96/72.27+'px';
    }
    label.dataset.captionLabelDelim = separator.delimiter;
    label.style.display = separator.newline ? 'block' : '';
    label.style.marginRight = separator.newline ? '0px' : separator.margin;
    if (fonts.label.color && !fonts.label.colorResolved)
      label.dataset.captionColorUndefined = fonts.label.color;
    else delete label.dataset.captionColorUndefined;
  }
  if (text) {
    applyFont(text, fonts.text.size === fonts.font.size ? {...fonts.text, size: null} : fonts.text);
    if (fonts.text.color && !fonts.text.colorResolved)
      text.dataset.captionColorUndefined = fonts.text.color;
    else delete text.dataset.captionColorUndefined;
  }
  return config;
}

const SIDECAP_TEXT_ALIGN = Object.freeze({
  centering: ['center', 'center'],
  raggedright: ['left', 'left'],
  raggedleft: ['right', 'right'],
});

// sidecap is a two-minipage float box: the object and caption are laid out by
// the shared caption model, not by a standalone CSS margin. This function is
// the only presentation owner of that geometry; it is called by the figure and
// table caption hosts and re-run when pagination publishes the final parity.
export function applySideCaptionLayout(host, caption, layout, {
  body = null, mode = 'figure', reset = false,
} = {}) {
  if (!host || !caption) return;
  const clear = () => {
    for (const element of [host, caption, body].filter(Boolean)) {
      element.style.removeProperty('display');
      element.style.removeProperty('order');
      element.style.removeProperty('flex');
      element.style.removeProperty('flex-basis');
      element.style.removeProperty('max-width');
      element.style.removeProperty('width');
      element.style.removeProperty('margin');
      element.style.removeProperty('margin-inline');
      element.style.removeProperty('margin-inline-start');
      element.style.removeProperty('margin-inline-end');
      element.style.removeProperty('column-gap');
      element.style.removeProperty('float');
      element.style.removeProperty('overflow');
      element.style.removeProperty('text-align');
      element.style.removeProperty('text-align-last');
      element.style.removeProperty('align-items');
      element.style.removeProperty('justify-content');
      element.style.removeProperty('vertical-align');
    }
    delete host.dataset.sidecap;
    delete host.dataset.sidecapSide;
    delete host.dataset.sidecapCaptionWidth;
    delete host.dataset.sidecapBodyWidth;
    delete host.dataset.sidecapMargin;
  };
  if (reset || !layout) { clear(); return; }
  const justify = SIDECAP_TEXT_ALIGN[layout.captionJustification] ?? null;
  if (mode === 'figure') {
    host.style.display = 'flex';
    host.style.flexWrap = 'nowrap';
    host.style.alignItems = host.dataset.sidecapVpos === 'b' ? 'flex-end' : 'flex-start';
    host.style.justifyContent = layout.outerAlign === 'left' ? 'flex-start'
      : layout.outerAlign === 'right' ? 'flex-end' : 'center';
    host.style.columnGap = layout.separation + 'px';
    caption.style.order = String(layout.captionOrder);
    caption.style.flex = `0 0 ${layout.captionWidth}px`;
    caption.style.width = layout.captionWidth + 'px';
    caption.style.maxWidth = layout.captionWidth + 'px';
    caption.style.margin = '0';
    if (body) {
      body.style.order = String(layout.captionOrder === 0 ? 1 : 0);
      body.style.flex = '0 0 auto';
      body.style.width = layout.bodyWidth + 'px';
      body.style.maxWidth = layout.bodyWidth + 'px';
      body.style.margin = '0';
      body.style.overflow = layout.margin ? 'hidden' : '';
    }
  } else {
    // The table caption is a block sibling of the table wrapper. A float lets
    // the two blocks share one visual float box; the wrapper gets the remaining
    // width below.
    caption.style.cssFloat = layout.captionSide;
    caption.style.width = layout.captionWidth + 'px';
    caption.style.marginBlock = '0';
    caption.style.verticalAlign = 'top';
  }
  if (justify) {
    caption.style.textAlign = justify[0];
    caption.style.textAlignLast = justify[1];
  } else {
    caption.style.removeProperty('text-align');
    caption.style.removeProperty('text-align-last');
  }
  host.dataset.sidecap = 'true';
  host.dataset.sidecapSide = layout.captionSide;
  host.dataset.sidecapCaptionWidth = String(layout.captionWidth);
  host.dataset.sidecapBodyWidth = String(layout.bodyWidth);
  host.dataset.sidecapMargin = String(Boolean(layout.margin));
}

export function renderCaptionPreview(container, source, options = {}) {
  const config = options.config ?? documentCaptionConfiguration;
  container.replaceChildren(...captionSourceParts(source).map(part => {
    if (part.type === 'text') return document.createTextNode(part.value);
    if (part.type === 'break' || part.type === 'paragraph') return document.createElement('br');
    const field = document.createElement('math-field');
    field.setAttribute('read-only', '');
    field.setAttribute('default-mode', 'inline-math');
    field.setAttribute('contenteditable', 'false');
    field.setAttribute('aria-label', part.value);
    field.addEventListener('mount', () => installMathFieldStyle(field));
    field.textContent = part.value;
    return field;
  }));
  const caption = container.closest('figcaption,.table-caption-widget,.document-subfigures-caption');
  if (caption) applyCaptionConfiguration(caption, config, {kind: options.kind});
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