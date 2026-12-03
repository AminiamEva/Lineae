// Byte-preserving reads and edits of the class onecolumn/twocolumn options.
// The class processes its options in source order, so the last one wins and
// every other option keeps its original text, order and whitespace.
function classMatch(preamble) {
  return /\\documentclass(\s*)(?:\[([^\]]*)\])?(\s*)\{([^{}]+)\}/.exec(preamble);
}
function optionSpans(raw) {
  const spans = [];
  let depth = 0, start = 0;
  for (let i = 0; i <= raw.length; i++) {
    const c = raw[i];
    if (c === '\\') { i++; continue; }
    if (c === '{') depth++;
    else if (c === '}') depth = Math.max(0, depth - 1);
    if (i === raw.length || (c === ',' && depth === 0)) {
      let from = start, to = i;
      while (from < to && /\s/.test(raw[from])) from++;
      while (to > from && /\s/.test(raw[to - 1])) to--;
      if (to > from) spans.push({ start, end: i, from, to, text: raw.slice(from, to) });
      start = i + 1;
    }
  }
  return spans;
}
function layoutSpans(raw) {
  return optionSpans(raw).filter(span => span.text === 'twocolumn' || span.text === 'onecolumn');
}
export function readGlobalColumns(preamble = '') {
  const raw = classMatch(preamble)?.[2] ?? '';
  return layoutSpans(raw).at(-1)?.text === 'twocolumn' ? 2 : 1;
}
export function writeGlobalColumns(preamble = '', count = 1) {
  const source = String(preamble ?? '');
  const columns = Number(count) === 2 ? 2 : 1;
  if (readGlobalColumns(source) === columns) return source;
  const match = classMatch(source);
  if (!match) return source;
  const [whole, before, raw, after, className] = match;
  const rebuilt = options => '\\documentclass' + before + (options.trim() ? '[' + options + ']' : '') + after + '{' + className + '}';
  if (columns === 2) {
    if (raw === undefined) {
      const brace = whole.lastIndexOf('{');
      return source.replace(whole, () => whole.slice(0, brace) + '[twocolumn]' + whole.slice(brace));
    }
    const last = layoutSpans(raw).at(-1);
    const next = last
      ? raw.slice(0, last.from) + 'twocolumn' + raw.slice(last.to)
      : raw + (/^\s*$/.test(raw) || /,\s*$/.test(raw) ? 'twocolumn' : ', twocolumn');
    return source.replace(whole, () => rebuilt(next));
  }
  let options = raw ?? '';
  for (const span of layoutSpans(options).reverse()) {
    if (span.end < options.length) options = options.slice(0, span.start) + options.slice(span.end + 1);
    else if (span.start > 0) options = options.slice(0, span.start - 1) + options.slice(span.end);
    else options = options.slice(span.end);
  }
  return source.replace(whole, () => rebuilt(options));
}
