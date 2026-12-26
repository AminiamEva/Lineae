import {mathDocumentSource} from '../../latex/math-environments.mjs';

// MathLive serializes an edited formula in canonical form. When only part of a
// formula was edited, the untouched parts still carry the author's original
// spelling, so the source patch must be confined to the edited span. Because
// canonicalization also changes untouched bytes (x^2 -> x^{2}, \frac12 ->
// \frac{1}{2}, smartFence), the two sides cannot be diffed directly. Instead
// the previous value is normalized through the same MathLive pipeline and the
// edit is located inside the normalized pair, then mapped back onto the
// original source spelling with a token alignment. The caller verifies the
// result by re-normalizing it (scratch MathLive field); any mismatch falls
// back to the full canonical value, so this can only ever shrink the patch.

const mathToken = /\\[a-zA-Z]+|\\[\s\S]|%[^\r\n]*(?:\r\n|\r|\n|$)|\s+|[{}^_&+\-*/=<>|:!(),[\]]|[\s\S]/g;

function tokenize(latex) {
  const tokens = [];
  let match;
  mathToken.lastIndex = 0;
  while ((match = mathToken.exec(latex))) {
    if(match[0].startsWith('%'))continue;
    tokens.push({text: match[0], from: match.index, to: match.index + match[0].length});
  }
  return tokens;
}

function alignTokens(source, normalized) {
  const map = new Array(normalized.length).fill(null);
  const trivia = token => token === '{' || token === '}' || /^\s+$/.test(token);
  let si = 0;
  for (let ni = 0; ni < normalized.length && si < source.length;) {
    if (normalized[ni].text === source[si].text) { map[ni] = si++; ni++; continue; }
    if (trivia(normalized[ni].text)) { ni++; continue; }
    if (trivia(source[si].text)) { si++; continue; }
    // Canonicalization may insert a few non-trivia tokens at once; resume at
    // the next source token if it appears shortly after.
    let found = -1;
    for (let k = 1; k <= 6 && ni + k < normalized.length; k++) {
      if (normalized[ni + k].text === source[si].text) { found = k; break; }
    }
    if (found > 0) { ni += found; continue; }
    si++;
  }
  return map;
}

function mappedOffset(source, normalized, map, offset, prefer, beforeAnnotations = false) {
  // An align row's hidden label/notag is between its last glyph and the next
  // visible separator. A boundary edit belongs to that glyph, not past the
  // annotation (which would turn \\notag + g into the command \\notagg).
  if (beforeAnnotations) {
    for (let i = normalized.length - 1; i >= 0; i--) {
      if (map[i] !== null && normalized[i].to === offset) return source[map[i]].to;
    }
  }
  // Exact: the offset falls inside a mapped token; mapped tokens have
  // identical text on both sides, so inner offsets transfer linearly.
  for (let i = 0; i < normalized.length; i++) {
    if (map[i] === null || normalized[i].from > offset || offset >= normalized[i].to) continue;
    const token = source[map[i]];
    return token.from + Math.min(token.to - token.from, offset - normalized[i].from);
  }
  // Boundary: the replaced span starts after the last intact token and ends
  // before the next one. Prefer the side the caller is mapping.
  const endings = normalized.map((token, i) => map[i] !== null && token.to === offset ? source[map[i]].to : null);
  const starts = normalized.map((token, i) => map[i] !== null && token.from === offset ? source[map[i]].from : null);
  for (const candidate of prefer === 'start' ? [...starts, ...endings] : [...endings, ...starts]) {
    if (candidate !== null) return candidate;
  }
  // Fallback: nearest mapped token before or after the offset.
  let left = null, right = null;
  for (let i = 0; i < normalized.length; i++) {
    if (map[i] === null) continue;
    if (normalized[i].to <= offset) left = source[map[i]].to;
    else { right = source[map[i]].from; break; }
  }
  return left ?? right;
}

export function minimalChange(original, next) {
  let a = 0, b = original.length, c = next.length;
  while (a < b && a < c && original[a] === next[a]) a++;
  while (b > a && c > a && original[b - 1] === next[c - 1]) { b--; c--; }
  return [{from: a, to: b, insert: next.slice(a, c)}];
}

export function mathSourceComments(source) {
  return [...source.matchAll(/\\[\s\S]|%[^\r\n]*(?:\r\n|\r|\n|$)/g)]
    .filter(match=>match[0].startsWith('%')).map(match=>match[0]).join('');
}

export function containedMathEdit(source, normalizedOld, normalizedNew, {inline = false} = {}) {
  if (!source || !normalizedOld || normalizedOld === normalizedNew) return null;
  if(normalizedNew==='') {
    const comments=mathSourceComments(source);
    return {latex:comments,from:0,to:source.length,insert:comments};
  }
  const [{from, to, insert}] = minimalChange(normalizedOld, normalizedNew);
  if (!insert && from === to) return null;
  // A trailing brace may disappear from MathLive’s spelling (x^{2} → x^2).
  // Append outside the authored group. Display rows may have hidden labels.
  if (inline && from === normalizedOld.length && source.trimEnd().endsWith('}')) {
    const at = source.trimEnd().length;
    const spelled = mathDocumentSource(insert, '', {inline});
    return {latex:source.slice(0,at)+spelled+source.slice(at),from:at,to:at,insert:spelled};
  }
  const normalizedTokens = tokenize(normalizedOld);
  const sourceTokens = tokenize(source);
  const map = alignTokens(sourceTokens, normalizedTokens);
  const numberedAlign = !inline && /^\s*\\begin\{align\}/.test(source);
  const start = mappedOffset(sourceTokens, normalizedTokens, map, from, 'end', numberedAlign);
  const end = mappedOffset(sourceTokens, normalizedTokens, map, to, 'start', numberedAlign);
  if (start === null || end === null || start > end) return null;
  const spelled = mathDocumentSource(insert, '', {inline});
  return {latex: source.slice(0, start) + spelled + source.slice(end), from: start, to: end, insert: spelled};
}
