// Source projection: bidirectional map between the paragraph model and the
// .tex source. Paragraph ids come from rtex spans (Body units); preamble
// and trailer pass through untouched.
//
// All source offsets (spans ranges, edit offsets) are UTF-8 BYTE offsets —
// rtex rejects edits that fall inside a multi-byte character ("offsets must
// fall on UTF-8 character boundaries"). The model and its text are JS
// strings (code-unit indexed), so every boundary crossing converts.
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const byteLen = s => encoder.encode(s).length;

export function sliceBytes(source, start, end) {
  return decoder.decode(encoder.encode(source).slice(start, end));
}

export function spliceBytes(source, start, end, text) {
  const bytes = encoder.encode(source);
  const ins = encoder.encode(text);
  const out = new Uint8Array(bytes.length - (end - start) + ins.length);
  out.set(bytes.subarray(0, start), 0);
  out.set(ins, start);
  out.set(bytes.subarray(end), start + ins.length);
  return decoder.decode(out);
}

const ESCAPES = new Map([
  ['#', '\\#'], ['$', '\\$'], ['%', '\\%'], ['&', '\\&'], ['_', '\\_'],
  ['{', '\\{'], ['}', '\\}'],
]);
// Unescape order: backslash first (longest, most specific), then singles.
const UNESCAPE_PATTERNS = [
  [/\\textbackslash\{\}/g, '\\'],
  [/\\#/g, '#'], [/\\\$/g, '$'], [/\\%/g, '%'], [/\\&/g, '&'], [/\\_/g, '_'],
  [/\\\{/g, '{'], [/\\\}/g, '}'],
];

export function escapeText(text) {
  let out = '';
  for (const ch of text) {
    if (ch === '\\') out += '\\textbackslash{}';
    else out += ESCAPES.get(ch) ?? ch;
  }
  return out;
}

export function unescapeText(source) {
  let out = source;
  for (const [re, replacement] of UNESCAPE_PATTERNS) out = out.replace(re, replacement);
  return out;
}

// Span kind for body paragraphs. rtex labels them "Body".
export function bodySpans(spans) {
  return spans.filter(s => s.kind === 'Body');
}

export function spanForParagraph(spans, parId) {
  const bodies = bodySpans(spans);
  return bodies.find(s => s.id === parId) ?? null;
}
