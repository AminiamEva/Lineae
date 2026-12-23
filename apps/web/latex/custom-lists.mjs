// Step 14: Hefferon outline.tex wraps enumitem's enumerate in three custom
// environments. Their real definitions only add list options; the names must
// never become chapter/section/subsection commands or TOC entries. The list
// parser reuses these names when the project defines the wrapper around
// \begin{enumerate}...\end{enumerate}.
export const CUSTOM_LIST_ENVIRONMENTS = new Map([
  ['chapters', {labelPrefix: 'Chapter', counter: 'ctext'}],
  ['sections', {labelPrefix: 'Section', counter: 'arabic'}],
  ['subsections', {labelPrefix: '', counter: 'nested-arabic'}],
]);

export function customListDefinitionVerified(name, definitions) {
  const definition = definitions?.get(name);
  if (!definition) return false;
  const canonical = code => String(code ?? '').replace(/%[^\r\n]*|\s+/g, '');
  return canonical(definition.begin).startsWith('\\begin{enumerate}') &&
    canonical(definition.end).endsWith('\\end{enumerate}');
}

function itemBody(item, serialize) {
  const command = item.attrs?.itemCommand ?? '\\item';
  const optional = item.attrs?.itemPoints != null ? item.attrs.itemPoints : item.attrs?.itemLabel;
  const prefix = command + (optional == null ? '' : '[' + optional + ']') + ' ';
  const text = serialize(item);
  return text.startsWith(prefix) ? text.slice(prefix.length) : text;
}

// Keep the wrapper and every untouched \item byte when the list is unchanged;
// splice only the edited item body. A nested custom list returns its own saved
// source, so an inner edit still rewrites the smallest range.
export function serializeCustomList(node, serialize) {
  const saved = node.attrs?.customListSource;
  if (!saved || !Array.isArray(saved.items)) return null;
  if ((node.content ?? []).length !== saved.count) return null;
  const edits = [];
  for (const part of saved.items) {
    const item = node.content[part.index];
    if (!item) return null;
    const current = serialize(item).trim();
    const original = (part.nodes ?? []).map(serialize).join('').trim();
    if (current === original) continue;
    const before = saved.source.slice(part.from, part.to);
    const prefix = part.prefix ?? '';
    const suffix = part.suffix ?? '';
    const after = (prefix + itemBody(item, serialize).trim() + suffix).trim();
    if (before.trim() === after) continue;
    if ((item.content ?? []).some(child => child.type === 'raw')) return null;
    // Only a non-\item wrapper needs proof that the saved range starts with the
    // recorded prefix; an ordinary \item list keeps its original splice path.
    if (prefix || suffix) {
      const canonical = part.nodes?.[0]
        ? (prefix + itemBody(part.nodes[0], serialize).trim() + suffix).trim() : null;
      if (canonical === null || before.trim() !== canonical) return null;
    }
    const leading = before.match(/^\s*/)[0];
    const trailing = before.slice(leading.length).match(/\s*$/)[0];
    edits.push({from: part.from, to: part.to, value: leading + after + trailing});
  }
  return edits.reverse().reduce((source, edit) =>
    source.slice(0, edit.from) + edit.value + source.slice(edit.to), saved.source);
}

