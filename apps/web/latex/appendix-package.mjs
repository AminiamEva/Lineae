// Appendix and endnotes package semantics. The package option flags and the
// names they print are independent: optionless `appendix` only provides the
// scoped `appendices` environment, while `toc`, `page`, `titletoc` and `title`
// each change a different surface (TOC entry, start page, TOC label, body
// label). Nothing here expands the environment into a permanent \appendix.
import {packageDeclarations, readOptionList} from './packages.mjs';
import {sourceStructure, staticCommands} from './source-structure.mjs';
import {headingAt} from './headings.mjs';
import {environmentEnd} from './tblr.mjs';

const APPENDIX_OPTIONS = ['toc', 'page', 'title', 'titletoc', 'header'];
const DOCUMENT_NAMES = new Set(['appendixname', 'appendixtocname', 'appendixpagename', 'notesname']);
const APPENDIX_ENVIRONMENTS = new Set(['appendices']);

function withoutComments(source) {
  return String(source ?? '').replace(/\\[\\%]|%[^\r\n]*/g, match => match.startsWith('%') ? '' : match);
}

function skipTrivia(source, index) {
  const trivia = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex = index;
  trivia.exec(source);
  return trivia.lastIndex;
}

function group(source, start, open = '{', close = '}') {
  if (source[start] !== open) return null;
  let depth = 1, braces = 0;
  for (let index = start + 1; index < source.length; index++) {
    const char = source[index];
    if (char === '\\') { index++; continue; }
    if (open === '[') {
      if (char === '{') { braces++; continue; }
      if (char === '}') { if (!braces) return null; braces--; continue; }
      if (braces) continue;
    }
    if (char === open) depth++;
    else if (char === close && --depth === 0) return {value: source.slice(start + 1, index), end: index + 1};
  }
  return null;
}

// Read the last literal redefinition of a document-facing name. Macro bodies
// are kept as written; only the outer group is removed.
export function readDocumentNames(source) {
  const text = withoutComments(source);
  const names = {};
  const assign = (name, cursor) => {
    if (!DOCUMENT_NAMES.has(name)) return;
    let at = skipTrivia(text, cursor);
    if (text[at] === '[') {
      const optional = group(text, at, '[', ']');
      if (!optional) return;
      at = skipTrivia(text, optional.end);
    }
    const body = group(text, at);
    if (body) names[name] = body.value;
  };
  for (const match of text.matchAll(/\\(?:(?:re)?newcommand|providecommand|DeclareRobustCommand)\*?\s*(?:\{\s*\\([A-Za-z@]+)\s*\}|\\([A-Za-z@]+))\s*/g)) {
    assign(match[1] ?? match[2], match.index + match[0].length);
  }
  for (const match of text.matchAll(/\\[gex]?def\s*\\([A-Za-z@]+)\s*/g)) {
    assign(match[1], match.index + match[0].length);
  }
  return names;
}

export function appendixConfiguration(preamble = '', {ctexAppendixName = null} = {}) {
  const records = packageDeclarations(preamble).filter(record => record.name === 'appendix');
  const literal = records.find(record => !record.opaque);
  const options = Object.fromEntries(APPENDIX_OPTIONS.map(name => [name, false]));
  if (literal?.optionsRaw != null) {
    for (const option of readOptionList(literal.optionsRaw)) {
      if (Object.hasOwn(options, option.semantic)) options[option.semantic] = true;
    }
  }
  const names = readDocumentNames(preamble);
  return {
    present: records.length > 0,
    supported: Boolean(literal),
    options,
    appendixname: names.appendixname?.trim() || ctexAppendixName || 'Appendix',
    appendixtocname: names.appendixtocname?.trim() || 'Appendices',
    appendixpagename: names.appendixpagename?.trim() || 'Appendices',
    diagnostics: records.filter(record => record.opaque).map(record => ({
      key: 'appendix', value: record.optionsRaw ?? '', reason: record.reason,
    })),
  };
}

export function endnotesConfiguration(preamble = '') {
  const records = packageDeclarations(preamble).filter(record => record.name === 'endnotes');
  const literal = records.find(record => !record.opaque);
  const names = readDocumentNames(preamble);
  return {
    present: records.length > 0,
    supported: Boolean(literal),
    notesname: names.notesname?.trim() || 'Notes',
    diagnostics: records.filter(record => record.opaque).map(record => ({
      key: 'endnotes', value: record.optionsRaw ?? '', reason: record.reason,
    })),
  };
}

export function isAppendixEnvironmentNode(node) {
  return node?.type?.name === 'blockquote' && APPENDIX_ENVIRONMENTS.has(node.attrs?.latexEnvironment);
}

// Read-only fallback for a raw `\begin{appendices}` block. This never rewrites
// the node; it only supplies the headings the environment contains so the
// outline/TOC model does not fabricate entries.
export function appendixEnvironmentsInSource(source) {
  const text = String(source ?? '');
  const environments = [];
  let cursor = 0;
  for (const token of sourceStructure(text)) {
    if (token.index < cursor) continue;
    if (token.kind !== 'begin') continue;
    const name = /^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1];
    if (!APPENDIX_ENVIRONMENTS.has(name)) continue;
    const close = environmentEnd(text, token.index, name);
    if (!close) continue;
    const body = text.slice(token.end, close.start);
    environments.push({name, from: token.index, to: close.end, body, headings: headingsInSource(body)});
    cursor = close.end;
  }
  return environments;
}

function headingsInSource(body) {
  const headings = [];
  let skip = 0;
  for (const token of sourceStructure(body)) {
    if (token.index < skip || token.kind !== 'command') continue;
    const heading = headingAt(body, token.index);
    if (!heading) continue;
    headings.push(heading);
    skip = heading.end;
  }
  return headings;
}

function optionalGroup(source, index) {
  const at = skipTrivia(source, index);
  return source[at] === '[' ? group(source, at, '[', ']') : null;
}

function bracedGroup(source, index) {
  return group(source, skipTrivia(source, index));
}

function integer(value) {
  const number = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(number) ? number : null;
}

export function createEndnoteState() {
  return {counter: 0, notes: [], markers: [], sections: [], added: []};
}

// Scan endnote commands with the endnotes package's actual counter rules:
// `\endnote` and bare `\endnotemark` step the counter, an optional [n] uses n
// without stepping it, and `\endnotetext` prints the current number.
export function scanEndnotes(source, state = createEndnoteState()) {
  const text = String(source ?? '');
  for (const token of staticCommands(text)) {
    const command = token.value;
    if (!['\\endnote', '\\endnotemark', '\\endnotetext', '\\theendnotes', '\\addtoendnotes', '\\setcounter'].includes(command)) continue;
    if (command === '\\theendnotes') {
      state.sections.push({index: token.index});
      continue;
    }
    if (command === '\\addtoendnotes') {
      const body = bracedGroup(text, token.end);
      if (body) state.added.push({index: token.index, text: body.value});
      continue;
    }
    if (command === '\\setcounter') {
      const name = bracedGroup(text, token.end);
      if (name?.value.trim() !== 'endnote') continue;
      const value = group(text, skipTrivia(text, name.end));
      const number = integer(value?.value);
      if (number != null) state.counter = number;
      continue;
    }
    const optional = optionalGroup(text, token.end);
    const explicit = optional ? integer(optional.value) : null;
    const steps = optional == null && command !== '\\endnotetext';
    if (steps) state.counter += 1;
    const number = explicit ?? state.counter;
    const body = command === '\\endnotetext' || command === '\\endnote'
      ? bracedGroup(text, optional?.end ?? token.end) : null;
    const record = {kind: command.slice(1), number, index: token.index, text: body?.value ?? null};
    if (command === '\\endnotemark') state.markers.push(record);
    else if (command === '\\endnote' || command === '\\endnotetext') state.notes.push(record);
  }
  return state;
}

// Expand the handful of document-facing name macros this model knows. Unknown
// commands remain in the string for the normal TeX-stripping pass.
export function expandDocumentNames(value, {appendix = null, endnotes = null} = {}) {
  let text = String(value ?? '');
  if (endnotes?.present) text = text.replace(/\\notesname\b/g, endnotes.notesname);
  if (appendix?.present) {
    text = text.replace(/\\appendixtocname\b/g, appendix.appendixtocname)
      .replace(/\\appendixpagename\b/g, appendix.appendixpagename)
      .replace(/\\appendixname\b/g, appendix.appendixname);
  }
  return text;
}
