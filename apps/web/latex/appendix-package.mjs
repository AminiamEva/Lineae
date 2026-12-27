// Appendix and endnotes package semantics. The package option flags and the
// names they print are independent: optionless `appendix` only provides the
// scoped `appendices` environment, while `toc`, `page`, `titletoc` and `title`
// each change a different surface (TOC entry, start page, TOC label, body
// label). Nothing here expands the environment into a permanent \appendix.
import {packageDeclarations, readOptionList} from './packages.mjs';
import {staticCommands, groupEnd, skipTrivia} from './source-structure.mjs';
import {headingAt} from './headings.mjs';
import {environmentEnd} from './tblr.mjs';

const APPENDIX_OPTIONS = ['toc', 'page', 'title', 'titletoc', 'header'];
const DOCUMENT_NAMES = new Set(['appendixname', 'appendixtocname', 'appendixpagename', 'notesname']);
const APPENDIX_ENVIRONMENTS = new Set(['appendices']);

function withoutComments(source) {
  return String(source ?? '').replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,
    token => token.startsWith('%') ? '' : token);
}

function group(source, start, open = '{') {
  if (source[start] !== open) return null;
  const end = groupEnd(source,start);
  return end < 0 ? null : {value:source.slice(start+1,end-1),end};
}

// Static, zero-argument names only. Read the declarations in execution order.
export function readDocumentNames(source) {
  const text = String(source ?? '');
  const names = {};
  for (const token of staticCommands(text,{definitions:true})) {
    if (token.value === '\\endinput') break;
    const primitive = /^\\[gex]?def$/.test(token.value);
    if (!primitive && !/^\\(?:renewcommand|newcommand|providecommand|DeclareRobustCommand)$/.test(token.value)) continue;
    let at = skipTrivia(text,token.index+token.value.length);
    if (!primitive && text[at]==='*') at=skipTrivia(text,at+1);
    const target = !primitive && group(text,at);
    const match = /^\\([A-Za-z@]+)/.exec(target ? withoutComments(target.value).trim() : text.slice(at));
    if (!match || !DOCUMENT_NAMES.has(match[1]) ||
        (target && match[0]!==withoutComments(target.value).trim())) continue;
    const name = match[1];
    if (token.value==='\\providecommand' && Object.hasOwn(names,name)) continue;
    at = skipTrivia(text,target ? target.end : at+match[0].length);
    if (!primitive && text[at]==='[') {
      const count = group(text,at,'[');
      if (count?.value.trim()!=='0') continue;
      at = skipTrivia(text,count.end);
    }
    const body = group(text,at);
    if (body) names[name]=withoutComments(body.value);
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
    appendixname: names.appendixname?.trim() ?? ctexAppendixName ?? 'Appendix',
    appendixtocname: names.appendixtocname?.trim() ?? 'Appendices',
    appendixpagename: names.appendixpagename?.trim() ?? 'Appendices',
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
    notesname: names.notesname?.trim() ?? 'Notes',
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
  for (const token of staticCommands(text,{environments:true})) {
    if (token.value==='\\endinput') break;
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
  for (const token of staticCommands(body)) {
    if (token.value==='\\endinput') break;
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
  const text=withoutComments(value).trim();
  if(!/^[+-]?\d+$/.test(text))return null;
  const number=Number(text);
  return Math.abs(number)<=2147483647 ? number : null;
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
    if (command==='\\endinput') break;
    if (/^\\(?:setcounter|addtocounter|stepcounter|refstepcounter)$/.test(command)) {
      const name=bracedGroup(text,token.end);
      if (name?.value.trim()!=='endnote') continue;
      const value=command.endsWith('stepcounter') ? 1 : integer(bracedGroup(text,name.end)?.value);
      if (value!==null) {
        const next=command==='\\setcounter' ? value : state.counter+value;
        if (Math.abs(next)<=2147483647) state.counter=next;
      }
      continue;
    }
    if (!['\\endnote', '\\endnotemark', '\\endnotetext', '\\theendnotes', '\\addtoendnotes'].includes(command)) continue;
    if (command === '\\theendnotes') {
      state.sections.push({index: token.index});
      continue;
    }
    if (command === '\\addtoendnotes') {
      const body = bracedGroup(text, token.end);
      if (body) state.added.push({index: token.index, text: body.value});
      continue;
    }
    const optional = optionalGroup(text, token.end);
    if (!optional && text[skipTrivia(text,token.end)]==='[') continue;
    const explicit = optional ? integer(optional.value) : null;
    if (optional && explicit===null) continue;
    const body = command === '\\endnotemark' ? null : bracedGroup(text, optional?.end ?? token.end);
    if (command !== '\\endnotemark' && !body) continue;
    const steps = optional == null && command !== '\\endnotetext';
    if (steps) state.counter += 1;
    const number = explicit ?? state.counter;
    const record = {kind: command.slice(1), number, index: token.index, text: body?.value ?? null};
    if (command === '\\endnotemark') state.markers.push(record);
    else if (command === '\\endnote' || command === '\\endnotetext') state.notes.push(record);
  }
  return state;
}

// Expand the handful of document-facing name macros this model knows. Unknown
// commands remain in the string for the normal TeX-stripping pass.
export function expandDocumentNames(value, {appendix = null, endnotes = null} = {}) {
  return String(value ?? '').replace(/%[^\r\n]*|\\(?:[A-Za-z]+|[\s\S])/g, token => {
    if (!token.startsWith('\\')) return token;
    const name=token.slice(1);
    const config=name==='notesname'?endnotes:appendix;
    return config?.present && DOCUMENT_NAMES.has(name) ? config[name] ?? token : token;
  });
}
