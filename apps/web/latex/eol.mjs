export const eolOf = source => source.match(/\r\n|\r|\n/)?.[0] ?? '\n';

// EOL of the line containing `index`: its terminating break, falling back to
// the first break in the source, then '\n'. A position inside a \r\n pair
// resolves to that pair, and a lone \r is never split from its line.
export function eolAt(source, index = source.length) {
  const at = Math.max(0, Math.min(index, source.length));
  if (at > 0 && source[at - 1] === '\r' && source[at] === '\n') return '\r\n';
  let start = 0;
  for (const match of source.slice(0, at).matchAll(/\r\n|\r|\n/g)) start = match.index + match[0].length;
  const match = /(?:\r\n|\r|\n)/.exec(source.slice(start));
  return match ? match[0] : eolOf(source);
}
