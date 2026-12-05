// The LaTeX kernel visits the letters of the word. The first visit installs
// the separator for subsequent visits. Opposite finite glues cancel inside
// a line and leave stretch on the outgoing line at a break. The word itself
// stays contiguous and searchable in the saved source.
const prefix = String.raw`{\def\:{\def\:{\hskip0pt plus 1em\penalty0\hskip0pt plus -1em\relax}}\csname tl_map_tokens:nn\endcsname{`;
const suffix = String.raw`}{\:}}`;
const segments = new Intl.Segmenter(undefined, {granularity:'grapheme'});
const letter = /^[\p{Script=Latin}\p{Nd}]\p{M}*$/u;
const groups = /(?:[\p{Script=Latin}\p{Nd}]|\{[\p{Script=Latin}\p{Nd}]\p{M}+\})+/uy;
export const latinWords = /[\p{Script=Latin}\p{M}\p{Nd}]+/gu;

export function breakableWordSource(word) {
  if (!word) return null;
  // The common path also covers pasting very long identifiers.
  if (/^[A-Za-z0-9]+$/.test(word)) return prefix + word + suffix;
  const text = [];
  for (const {segment} of segments.segment(word)) {
    if (!letter.test(segment)) return null;
    text.push(/\p{M}/u.test(segment) ? '{' + segment + '}' : segment);
  }
  return prefix + text.join('') + suffix;
}

export function readBreakableWord(source) {
  if (!source.startsWith(prefix)) return null;
  groups.lastIndex = prefix.length;
  const match = groups.exec(source);
  const end = groups.lastIndex;
  if (!match || !source.startsWith(suffix, end)) return null;
  return {text:match[0].replace(/[{}]/g, ''), end:end + suffix.length};
}
