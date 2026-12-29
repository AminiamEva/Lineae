/**
 * Optional helpers for the `.tex` side of citations.
 *
 * These functions are read-only text analysis: they locate `\cite` family
 * commands, bibliography resources and key tokens so the main program can
 * decide what to do. The engine never edits `.tex` files on its own; it only
 * returns a rename plan (`applyCitationRenames`) with exact offsets replaced.
 *
 * @module bib/tex-citations
 */

import { skipTrivia, sourceStructure } from '../latex/source-structure.mjs';
import { BibError, CODES } from './diagnostics.mjs';
import { isBibDocument, validateKey } from './model.mjs';

/**
 * @typedef {{key:string, start:number, end:number}} CitationKey
 * @typedef {{command:string, start:number, end:number, keys:CitationKey[]}} Citation
 * @typedef {{command:string, path:string, start:number, end:number}} Resource
 */

/**
 * Replace LaTeX comments with spaces while preserving offsets and newlines.
 * A `%` preceded by an odd number of backslashes is escaped and kept.
 *
 * @param {string} source
 * @returns {string}
 */
export function stripTexComments(source) {
  const characters = source.split('');
  let index = 0;
  while (index < characters.length) {
    if (characters[index] === '%' && !isEscaped(source, index)) {
      let cursor = index;
      while (cursor < characters.length && source[cursor] !== '\n' && source[cursor] !== '\r') {
        characters[cursor] = ' ';
        cursor += 1;
      }
      index = cursor;
      continue;
    }
    index += 1;
  }
  return characters.join('');
}

/** @param {string} source @param {number} index */
function isEscaped(source, index) {
  let backslashes = 0;
  let cursor = index - 1;
  while (cursor >= 0 && source[cursor] === '\\') {
    backslashes += 1;
    cursor -= 1;
  }
  return backslashes % 2 === 1;
}

/**
 * Find the matching closing delimiter, skipping backslash-escaped characters.
 *
 * @param {string} source
 * @param {number} openIndex index of the opening delimiter
 * @param {string} open
 * @param {string} close
 * @returns {number} index just after the closing delimiter, or -1
 */
function findBalanced(source, openIndex, open, close) {
  let depth = 0;
  let braces = 0;
  let index = openIndex;
  while (index < source.length) {
    const char = source[index];
    if (char === '\\') {
      index += 2;
      continue;
    }
    if (open !== '{' && char === '{') {
      braces += 1;
      index += 1;
      continue;
    }
    if (open !== '{' && char === '}') {
      braces = Math.max(0, braces - 1);
      index += 1;
      continue;
    }
    if (braces === 0 && char === open) depth += 1;
    else if (braces === 0 && char === close) {
      depth -= 1;
      if (depth === 0) return index + 1;
    }
    index += 1;
  }
  return -1;
}

/**
 * Split a citation group such as `a, b , c` into key tokens with absolute
 * offsets. Commas inside braces do not split.
 *
 * @param {string} source
 * @param {number} contentStart
 * @param {number} contentEnd
 * @returns {CitationKey[]}
 */
function splitKeys(source, contentStart, contentEnd) {
  /** @type {CitationKey[]} */
  const keys = [];
  let segmentStart = contentStart;
  let depth = 0;
  for (let index = contentStart; index <= contentEnd; index += 1) {
    const char = index < contentEnd ? source[index] : ',';
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '{') depth += 1;
    else if (char === '}') depth = Math.max(0, depth - 1);
    else if (char === ',' && depth === 0) {
      const raw = source.slice(segmentStart, index);
      const leading = raw.match(/^\s*/)?.[0].length ?? 0;
      const trailing = raw.match(/\s*$/)?.[0].length ?? 0;
      const key = raw.trim();
      if (key) {
        keys.push({
          key,
          start: segmentStart + leading,
          end: index - trailing,
        });
      }
      segmentStart = index + 1;
    }
  }
  return keys;
}

// Keep the broad lexical scan for callers inspecting custom commands,
// but only rewrite arguments whose role is known.
const keyCommand = /^(?:nocite|(?:[aA]uto|[pP]aren|[tT]ext|[fF]oot|[sS]mart|[sS]uper|[fF]ull|[fF]ootfull|[aApPfFtTsS]?[vV]ol)?[cC]ites?|[cC]ite(?:t|p|alt|alp|author|title|url|date|year|yearpar|num|talias|palias|field|list|name))$/;
const volumeCommand = /^[aApPfFtTsS]?[vV]olcites?$/;

export function canRenameCitation(citation, key) {
  return key !== '*' && keyCommand.test(citation.command.replace(/\*$/, ''));
}

function citationSource(source) {
  const parts = [];
  let cursor = 0, quoted = -1, limit = source.length;
  function mask(from, to) {
    if (from < cursor) return;
    parts.push(source.slice(cursor, from), source.slice(from, to).replace(/[^\r\n]/g, ' '));
    cursor = to;
  }
  for (const token of sourceStructure(source, {groupMath:false, onLiteral:mask})) {
    const {value, index, end} = token;
    if (index >= limit) break;
    if (quoted === index && value.startsWith('\\')) {
      mask(index, end);
      continue;
    }
    if (value === '\\string') quoted = skipTrivia(source, end);
    else if (value === '\\endinput') {
      // TeX finishes the current input line before closing this file.
      const newline = source.slice(end, limit).search(/[\r\n]/);
      if (newline >= 0) limit = end + newline;
    } else if (value === '\\end{document}' ||
        (value === '\\end' && source.startsWith('{document}', skipTrivia(source, end)))) {
      limit = index;
      break;
    } else if (token.kind === 'opaque' || token.listing || value === '\\\\') mask(index, end);
  }
  if (limit < source.length) mask(Math.max(limit, cursor), source.length);
  return stripTexComments(parts.join('') + source.slice(cursor));
}

const CITATION_COMMAND = /\\([A-Za-z]*[Cc]ite[A-Za-z]*)(\*?)(?![A-Za-z])/g;
const BIBLIOGRAPHY_COMMAND = /\\bibliography\s*\{([^{}]*)\}/g;
// Styles with citation punctuation and author/year behaviour known to the editor.
export const BIBTEX_STYLES = {
  plain:{mode:'numeric',open:'[',close:']',separator:', ',aysep:'',yrsep:', '},
  alpha:{mode:'numeric',open:'[',close:']',separator:', ',aysep:'',yrsep:', '},
  abbrv:{mode:'numeric',open:'[',close:']',separator:', ',aysep:'',yrsep:', '},
  unsrt:{mode:'numeric',open:'[',close:']',separator:', ',aysep:'',yrsep:', '},
  plainnat:{mode:'authoryear',open:'[',close:']',separator:', ',aysep:', ',yrsep:', '},
  abbrvnat:{mode:'authoryear',open:'[',close:']',separator:', ',aysep:', ',yrsep:', '},
  unsrtnat:{mode:'authoryear',open:'[',close:']',separator:', ',aysep:', ',yrsep:', '},
};

const STYLE_COMMAND = /\\bibliographystyle\s*\{([^{}]*)\}/g;
const RESOURCE_COMMAND = /\\(addbibresource|addglobalbib|addsectionbib)(?![A-Za-z])/g;
const PRINT_COMMAND = /\\(printbibliography|printbibheading|bibbysection|bibbysegment|bibbycategory)(?![A-Za-z])/g;
const SCOPE_COMMAND = /\\(begin|end)\s*\{(refsection|refsegment)\}/g;
const RESOURCE_OWNERSHIP = { addbibresource: 'local', addglobalbib: 'global', addsectionbib: 'section' };

function parseKeyValueOptions(texSource, masked, openIndex, closeAfter) {
  const contentStart = openIndex + 1;
  const contentEnd = closeAfter - 1;
  const segments = [];
  let segmentStart = contentStart;
  let braces = 0;
  let brackets = 0;
  for (let index = contentStart; index <= contentEnd; index += 1) {
    const char = index < contentEnd ? masked[index] : ',';
    if (char === '\\') {
      index += 1;
      continue;
    }
    if (char === '{') braces += 1;
    else if (char === '}') braces = Math.max(0, braces - 1);
    else if (!braces && char === '[') brackets += 1;
    else if (!braces && char === ']') brackets = Math.max(0, brackets - 1);
    else if (char === ',' && braces === 0 && brackets === 0) {
      segments.push([segmentStart, index]);
      segmentStart = index + 1;
    }
  }
  const options = [];
  for (const [from, to] of segments) {
    const rawSegment = masked.slice(from, to);
    const leading = rawSegment.match(/^\s*/)?.[0].length ?? 0;
    const trailing = rawSegment.match(/\s*$/)?.[0].length ?? 0;
    const start = from + leading;
    const end = to - trailing;
    if (end <= start) continue;
    const raw = texSource.slice(start, end);
    let equals = -1;
    let segmentBraces = 0;
    for (let index = start; index < end; index += 1) {
      const char = masked[index];
      if (char === '\\') { index += 1; continue; }
      if (char === '{') segmentBraces += 1;
      else if (char === '}') segmentBraces = Math.max(0, segmentBraces - 1);
      else if (char === '=' && segmentBraces === 0) { equals = index; break; }
    }
    const key = masked.slice(start, equals >= 0 ? equals : end).trim();
    const value = equals >= 0 ? masked.slice(equals + 1, end).trim() : null;
    if (!key) continue;
    options.push({ key, value, raw, start, end });
  }
  return options;
}

function scanScopes(texSource, masked) {
  const scopes = [];
  const stack = [];
  let match;
  SCOPE_COMMAND.lastIndex = 0;
  while ((match = SCOPE_COMMAND.exec(masked))) {
    const kind = match[2];
    if (match[1] === 'begin') {
      const start = match.index;
      let cursor = skipSpaces(masked, match.index + match[0].length);
      let optionRaw = null;
      if (masked[cursor] === '[') {
        const after = findBalanced(masked, cursor, '[', ']');
        if (after >= 0) {
          optionRaw = texSource.slice(cursor + 1, after - 1);
          cursor = after;
        }
      }
      const scope = {
        id: `${kind}-${scopes.length + 1}`,
        kind,
        start,
        end: null,
        depth: stack.length,
        parentId: stack.at(-1)?.id ?? null,
        localBibliography: kind === 'refsection',
        citationLabels: kind === 'refsection' ? 'local' : 'global',
        optionRaw,
        resources: kind === 'refsection' && optionRaw !== null
          ? splitKeys(stripTexComments(optionRaw), 0, optionRaw.length).map(item => item.key)
          : [],
      };
      scopes.push(scope);
      stack.push(scope);
      continue;
    }
    const open = stack.at(-1);
    if (open && open.kind === kind) {
      open.end = match.index + match[0].length;
      stack.pop();
    }
  }
  return scopes;
}

function scopeAt(scopes, position) {
  let found = null;
  for (const scope of scopes) {
    if (scope.end === null || position < scope.start || position >= scope.end) continue;
    if (!found || scope.depth > found.depth ||
        (scope.depth === found.depth && scope.start > found.start)) found = scope;
  }
  return found;
}

/**
 * Scan a `.tex` source for citation commands and bibliography declarations.
 *
 * Supported citation commands: any `\...cite...` command (for example `\cite`,
 * `\citep`, `\citet`, `\parencite`, `\textcite`, `\autocite`, `\footcite`,
 * `\nocite`), including starred variants, capitalized `\Cite...` forms,
 * plural `\cites` forms with several brace groups and leading `(pre)(post)`
 * group notes. Optional `[...]` arguments are skipped.
 *
 * @param {string} texSource
 * @returns {{citations: Citation[], bibliography: Resource[],
 *   bibliographyStyle: {style:string, start:number, end:number}|null,
 *   resources: Resource[], printBibliography: Array<{start:number,end:number}>,
 *   nociteAll: boolean, maskedSource: string}}
 */
export function scanTexCitations(texSource) {
  if (typeof texSource !== 'string') {
    throw new BibError(CODES.INVALID_ARGUMENT, 'TeX source must be a string.');
  }
  const masked = citationSource(texSource);
  const scopes = scanScopes(texSource, masked);
  /** @type {Citation[]} */
  const citations = [];

  CITATION_COMMAND.lastIndex = 0;
  let match;
  while ((match = CITATION_COMMAND.exec(masked))) {
    let cursor = skipSpaces(masked, match.index + match[1].length + 1);
    const command = match[1] + (masked[cursor] === '*' ? masked[cursor++] : '');
    if (command.replace(/\*$/, '').toLowerCase() === 'citestyle') continue;
    const plural = /cites$/i.test(match[1]);
    const commandStart = match.index;
    cursor = skipSpaces(masked, cursor);
    let commandEnd = cursor;
    /** @type {Array<{value:string, start:number, end:number}>} */
    const options = [];
    /** @type {Array<{value:string, start:number, end:number}>} */
    const parenOptions = [];
    /** @type {CitationKey[]} */
    const keys = [];
    const groups = [];
    if (plural && masked[cursor] === '(') {
      for (let count = 0; count < 2; count += 1) {
        cursor = skipSpaces(masked, cursor);
        if (masked[cursor] !== '(') break;
        const after = findBalanced(masked, cursor, '(', ')');
        if (after < 0) break;
        parenOptions.push({
          value: texSource.slice(cursor + 1, after - 1),
          start: cursor + 1,
          end: after - 1,
        });
        cursor = after;
        commandEnd = cursor;
      }
    }
    while (true) {
      cursor = skipSpaces(masked, cursor);
      const groupOptions = [];
      while (masked[cursor] === '[') {
        const after = findBalanced(masked, cursor, '[', ']');
        if (after < 0) break;
        const option = {
          value: texSource.slice(cursor + 1, after - 1),
          start: cursor + 1,
          end: after - 1,
        };
        options.push(option);
        groupOptions.push(option);
        cursor = after;
        commandEnd = cursor;
        cursor = skipSpaces(masked, cursor);
      }
      if (volumeCommand.test(match[1]) && masked[cursor] === '{') {
        const volume = findBalanced(masked, cursor, '{', '}');
        if (volume < 0) break;
        cursor = skipSpaces(masked, volume);
        if (masked[cursor] === '[') {
          const post = findBalanced(masked, cursor, '[', ']');
          if (post < 0) break;
          cursor = skipSpaces(masked, post);
        }
      }
      if (masked[cursor] === '{') {
        const after = findBalanced(masked, cursor, '{', '}');
        if (after < 0) break;
        const groupKeys = splitKeys(masked, cursor + 1, after - 1);
        keys.push(...groupKeys);
        groups.push({ options: groupOptions, keys: groupKeys });
        cursor = after;
        commandEnd = cursor;
        // Plural commands accept further groups; singular commands stop.
        if (!plural || command === 'nocite') break;
        continue;
      }
      break;
    }
    if (keys.length || commandEnd > commandStart) {
      const citation = {
        command,
        starred: command.endsWith('*'),
        start: commandStart,
        end: commandEnd,
        options,
        parenOptions,
        keys,
        groups,
        scopeId: scopeAt(scopes, commandStart)?.id ?? null,
      };
      citations.push(citation);
    }
  }

  /** @type {Resource[]} */
  const bibliography = [];
  BIBLIOGRAPHY_COMMAND.lastIndex = 0;
  while ((match = BIBLIOGRAPHY_COMMAND.exec(masked))) {
    const contentStart = match.index + match[0].indexOf('{') + 1;
    let searchFrom = 0;
    for (const name of match[1].split(',')) {
      const trimmed = name.trim();
      if (trimmed) {
        const rawIndex = match[1].indexOf(name, searchFrom);
        bibliography.push({
          command: 'bibliography',
          path: trimmed,
          start: contentStart + rawIndex + (name.length - name.trimStart().length),
          end: contentStart + rawIndex + (name.length - name.trimStart().length) + trimmed.length,
        });
      }
      searchFrom += name.length + 1;
    }
  }

  let bibliographyStyle = null;
  STYLE_COMMAND.lastIndex = 0;
  const styleMatch = STYLE_COMMAND.exec(masked);
  if (styleMatch) {
    const brace = styleMatch[0].indexOf('{');
    const start = styleMatch.index + brace + 1 + styleMatch[1].search(/\S|$/);
    const style = styleMatch[1].trim();
    bibliographyStyle = { style, start, end: start + style.length };
  }

  /** @type {Resource[]} */
  const resources = [];
  RESOURCE_COMMAND.lastIndex = 0;
  while ((match = RESOURCE_COMMAND.exec(masked))) {
    const command = match[1];
    let cursor = skipSpaces(masked, match.index + match[0].length);
    let options = [];
    if (masked[cursor] === '[') {
      const after = findBalanced(masked, cursor, '[', ']');
      if (after < 0) continue;
      options = parseKeyValueOptions(texSource, masked, cursor, after);
      cursor = skipSpaces(masked, after);
    }
    if (masked[cursor] !== '{') continue;
    const afterBrace = findBalanced(masked, cursor, '{', '}');
    if (afterBrace < 0) continue;
    const contentStart = cursor + 1;
    const contentEnd = afterBrace - 1;
    const rawPath = masked.slice(contentStart, contentEnd);
    const leading = rawPath.match(/^\s*/)?.[0].length ?? 0;
    const trailing = rawPath.match(/\s*$/)?.[0].length ?? 0;
    const path = rawPath.trim();
    const start = contentStart + leading;
    const end = Math.max(start, contentEnd - trailing);
    const location = options.find(option => option.key.toLowerCase() === 'location');
    resources.push({
      command,
      path,
      start,
      end,
      ownership: RESOURCE_OWNERSHIP[command],
      location: location?.value ?? null,
      options,
      scopeId: scopeAt(scopes, match.index)?.id ?? null,
    });
  }

  /** @type {Array<{command:string,start:number,end:number,options:Array<{key:string,value:string|null,raw:string,start:number,end:number}>,scopeId:string|null}>} */
  const printBibliography = [];
  PRINT_COMMAND.lastIndex = 0;
  while ((match = PRINT_COMMAND.exec(masked))) {
    const command = match[1];
    const start = match.index;
    const commandEnd = match.index + match[0].length;
    let cursor = skipSpaces(masked, commandEnd);
    let options = [];
    let end = commandEnd;
    if (masked[cursor] === '[') {
      const after = findBalanced(masked, cursor, '[', ']');
      if (after >= 0) {
        options = parseKeyValueOptions(texSource, masked, cursor, after);
        end = after;
        cursor = skipSpaces(masked, after);
      }
    }
    printBibliography.push({
      command,
      start,
      end,
      options,
      scopeId: scopeAt(scopes, start)?.id ?? null,
    });
  }

  const nociteAll = citations.some(citation => citation.command === 'nocite' && citation.keys.some(key => key.key === '*'));
  const bibtex = bibliography.length > 0 || Boolean(bibliographyStyle);
  const biblatex = resources.length > 0 || printBibliography.length > 0;
  const mode = bibtex && biblatex ? 'mixed' : biblatex ? 'biblatex' : bibtex ? 'bibtex' : 'unknown';
  return {
    citations,
    bibliography,
    bibliographyStyle,
    resources,
    printBibliography,
    scopes,
    nociteAll,
    mode,
    maskedSource: masked,
  };
}

/** @param {string} source @param {number} index */
function skipSpaces(source, index) {
  let cursor = index;
  while (cursor < source.length && (source[cursor] === ' ' || source[cursor] === '\t' || source[cursor] === '\n' || source[cursor] === '\r')) {
    cursor += 1;
  }
  return cursor;
}

/**
 * Compare the citation keys used in a `.tex` file with a parsed bibliography.
 *
 * @param {string} texSource
 * @param {import('./model.mjs').BibDocument|{entries:Array<{key:string}>}} bib
 * @returns {{cited:string[], missing:Array<{key:string, command:string, start:number}>,
 *   uncited:string[], nociteAll:boolean, citationCount:number}}
 */
export function checkTexCitations(texSource, bib) {
  const scan = scanTexCitations(texSource);
  /** @type {Set<string>} */
  const available = new Set();
  if (isBibDocument(bib) || (bib && Array.isArray(/** @type {any} */ (bib).entries))) {
    for (const entry of /** @type {any} */ (bib).entries) available.add(entry.key);
  } else {
    throw new BibError(CODES.INVALID_ARGUMENT, 'checkTexCitations expects a BibDocument.');
  }
  const citedSet = new Set();
  const missing = [];
  let citationCount = 0;
  for (const citation of scan.citations) {
    for (const key of citation.keys) {
      citationCount += 1;
      if (key.key === '*') continue;
      citedSet.add(key.key);
      if (!available.has(key.key)) {
        missing.push({ key: key.key, command: citation.command, start: key.start });
      }
    }
  }
  const cited = [...citedSet];
  const uncited = [...available].filter(key => !citedSet.has(key));
  return { cited, missing, uncited, nociteAll: scan.nociteAll, citationCount };
}

/**
 * Build a `.tex` source with citation keys renamed. Only the exact key token
 * ranges found by the scanner are replaced; everything else is untouched.
 *
 * @param {string} texSource
 * @param {Record<string,string>|Map<string,string>} renames old key -> new key
 * @returns {{text:string, replaced:Array<{oldKey:string,newKey:string,start:number,end:number}>,
 *   unresolved:string[], count:number}}
 */
export function applyCitationRenames(texSource, renames) {
  if (typeof texSource !== 'string') {
    throw new BibError(CODES.INVALID_ARGUMENT, 'TeX source must be a string.');
  }
  const mapping = renames instanceof Map ? renames : new Map(Object.entries(renames ?? {}));
  for (const [oldKey, newKey] of mapping) {
    if (typeof newKey !== 'string' || !newKey) {
      throw new BibError(CODES.INVALID_ARGUMENT, `Invalid replacement key for "${oldKey}".`, {
        oldKey,
        newKey,
      });
    }
    const check = validateKey(newKey);
    if (!check.ok) {
      throw new BibError(CODES.INVALID_ARGUMENT, `Replacement key "${newKey}" for "${oldKey}" is not a valid citation key.`, {
        oldKey,
        newKey,
        reason: check.reason,
        match: check.match,
      });
    }
  }
  const scan = scanTexCitations(texSource);
  const replacements = [];
  const used = new Set();
  for (const citation of scan.citations) {
    for (const key of citation.keys) {
      if (!canRenameCitation(citation, key.key) || !mapping.has(key.key)) continue;
      if (mapping.get(key.key) === key.key) { used.add(key.key); continue; }
      const newKey = mapping.get(key.key);
      if (typeof newKey !== 'string' || !newKey) {
        throw new BibError(CODES.INVALID_ARGUMENT, `Invalid replacement key for "${key.key}".`);
      }
      replacements.push({ oldKey: key.key, newKey, start: key.start, end: key.end });
      used.add(key.key);
    }
  }
  replacements.sort((left, right) => right.start - left.start);
  let text = texSource;
  for (const replacement of replacements) {
    text = text.slice(0, replacement.start) + replacement.newKey + text.slice(replacement.end);
  }
  const unresolved = [...mapping.keys()].filter(key => !used.has(key));
  return {
    text,
    replaced: replacements.reverse(),
    unresolved,
    count: replacements.length,
  };
}
