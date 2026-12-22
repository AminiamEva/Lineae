import {groupEnd, literalEnvironmentClose} from './source-structure.mjs';

const languageName = /^[A-Za-z0-9+_.#-]+$/;

// Keep opaque option values intact, including commas inside TeX groups.
function optionFields(source) {
  const fields = [];
  let start = 0;
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '\\') i++;
    else if (char === '{' || char === '[') {
      i = groupEnd(source, i) - 1;
      if (i < 0) return null;
    } else if (char === '%' || char === '}') return null;
    else if (char === ',') {
      fields.push(source.slice(start, i));
      start = i + 1;
    }
  }
  fields.push(source.slice(start));
  return fields;
}

export function codeListing(source) {
  const open = /^\s*\\begin\{(lstlisting|minted|verbatim)\}[ \t]*/.exec(source);
  if (!open) return null;
  const environment = open[1], optionsAt = open[0].length;
  let end = optionsAt, fields = [], language = null, languageIndex = -1;
  if (environment !== 'verbatim' && source[end] === '[') {
    end = groupEnd(source, end);
    if (end < 0) return null;
    fields = optionFields(source.slice(optionsAt + 1, end - 1));
    if (!fields) return null;
    for (const [index, field] of (environment === 'lstlisting' ? fields : []).entries()) {
      if (!/^\s*language\s*(?:=|$)/.test(field)) continue;
      const match = /^\s*language\s*=\s*([A-Za-z0-9+_-]+)\s*$/.exec(field);
      if (!match || languageIndex >= 0) return null;
      language = match[1];
      languageIndex = index;
    }
  }
  let languageFrom;
  if (environment === 'minted') {
    const start = end + (/^[ \t]*/.exec(source.slice(end))[0].length);
    const bound = source[start] === '{' ? groupEnd(source, start) : -1;
    if (bound < 0) return null;
    languageFrom = start + 1;
    language = source.slice(languageFrom, bound - 1);
    if (!languageName.test(language)) return null;
    end = bound;
  }
  const lineEnd = /^[ \t]*(\r\n|\r|\n)/.exec(source.slice(end));
  if (!lineEnd) return null;
  const from = end + lineEnd[0].length;
  const close = literalEnvironmentClose(source, environment, from);
  if (close.unbounded || source.slice(close.end).trim()) return null;
  const compact = close.index === from;
  const to = compact ? from : close.index - (source.slice(close.index-2,close.index)==='\r\n' ? 2 : 1);
  return {environment, language, languageIndex, languageFrom, fields, optionsAt, end, from, to, compact, eol:lineEnd[1]};
}

export function serializeListing(source, listing, language, body) {
  const {optionsAt, end, from, to, compact, eol, languageIndex} = listing;
  let options = source.slice(optionsAt, end);
  if (listing.environment === 'lstlisting' && language !== listing.language && (!language || /^[A-Za-z0-9+_-]+$/.test(language))) {
    const fields = listing.fields.slice();
    if (languageIndex >= 0 && language) {
      fields[languageIndex] = fields[languageIndex].replace(/(=\s*)[A-Za-z0-9+_-]+/, (_, prefix) => prefix + language);
    } else if (languageIndex >= 0) fields.splice(languageIndex, 1);
    else if (language) {
      if (!fields.join('').trim()) fields.length = 0;
      fields.push('language=' + language);
    }
    options = fields.length ? '[' + fields.join(',') + ']' : '';
  } else if (listing.environment === 'minted' && language && language !== listing.language && languageName.test(language)) {
    options = source.slice(optionsAt, listing.languageFrom) + language + '}';
  }
  return source.slice(0, optionsAt) + options + source.slice(end, from) + body +
    (compact && body ? eol : '') + source.slice(to) + eol + eol;
}
