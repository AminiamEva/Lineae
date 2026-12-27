import {sourceStructure, staticCommands, groupEnd} from './source-structure.mjs';
import {group, trivia, environmentEnd} from './tblr.mjs';
import {isUnicodeLatex,referencePackageConfiguration} from './packages.mjs';
import {environmentOwner} from './environment-definitions.mjs';

const ACRONYM_COMMANDS = new Map([
  ['ac', {template: 'first', plural: false, upper: false, optional: true, star: true}],
  ['Ac', {template: 'first', plural: false, upper: true, optional: true, star: true}],
  ['acp', {template: 'first', plural: true, upper: false, optional: true, star: true}],
  ['Acp', {template: 'first', plural: true, upper: true, optional: true, star: true}],
  ['acs', {template: 'short', plural: false, upper: false, star: true}],
  ['acsp', {template: 'short', plural: true, upper: false, star: true}],
  ['acl', {template: 'long', plural: false, upper: false, star: true}],
  ['Acl', {template: 'long', plural: false, upper: true, star: true}],
  ['aclp', {template: 'long', plural: true, upper: false, star: true}],
  ['Aclp', {template: 'long', plural: true, upper: true, star: true}],
  ['acf', {template: 'full', plural: false, upper: false, optional: true, star: true}],
  ['Acf', {template: 'full', plural: false, upper: true, optional: true, star: true}],
  ['acfp', {template: 'full', plural: true, upper: false, optional: true, star: true}],
  ['Acfp', {template: 'full', plural: true, upper: true, optional: true, star: true}],
]);

const ACRO_TEMPLATES = new Set(['long-short', 'short-long', 'long', 'short', 'single', 'alt']);
const ACRO_COMMANDS = new Map([
  ['ac', {template: 'first', plural: false, upper: false, forced: false}],
  ['Ac', {template: 'first', plural: false, upper: true, forced: false}],
  ['acp', {template: 'first', plural: true, upper: false, forced: false}],
  ['Acp', {template: 'first', plural: true, upper: true, forced: false}],
  ['acs', {template: 'short', plural: false, upper: false, forced: false}],
  ['Acs', {template: 'short', plural: false, upper: true, forced: false}],
  ['acsp', {template: 'short', plural: true, upper: false, forced: false}],
  ['Acsp', {template: 'short', plural: true, upper: true, forced: false}],
  ['acl', {template: 'long', plural: false, upper: false, forced: false}],
  ['Acl', {template: 'long', plural: false, upper: true, forced: false}],
  ['aclp', {template: 'long', plural: true, upper: false, forced: false}],
  ['Aclp', {template: 'long', plural: true, upper: true, forced: false}],
  ['aca', {template: 'alt', plural: false, upper: false, forced: false}],
  ['Aca', {template: 'alt', plural: false, upper: true, forced: false}],
  ['acap', {template: 'alt', plural: true, upper: false, forced: false}],
  ['Acap', {template: 'alt', plural: true, upper: true, forced: false}],
  ['acf', {template: 'first', plural: false, upper: false, forced: true}],
  ['Acf', {template: 'first', plural: false, upper: true, forced: true}],
  ['acfp', {template: 'first', plural: true, upper: false, forced: true}],
  ['Acfp', {template: 'first', plural: true, upper: true, forced: true}],
]);

export function acronymCommandSignatures() {
  const uses = [['acronym', ACRONYM_COMMANDS], ['acro', ACRO_COMMANDS]];
  return uses.flatMap(([provider, commands]) => [...commands].map(([name, spec]) => ({
    provider, name, star: spec.star === true || provider === 'acro', option: Boolean(spec.optional),
  })));
}

const ACRO_ENTRY_KEYS = new Set([
  'short', 'long', 'alt', 'foreign', 'single', 'first-style', 'subsequent-style',
  'single-style', 'short-plural', 'short-plural-form', 'long-plural',
  'long-plural-form', 'plural-form',
  'short-acc', 'long-acc', 'alt-acc', 'foreign-acc', 'extra-acc',
]);
const ACRO_SETUP_KEYS = new Set([
  'single', 'minimal-usage', 'single-style', 'first-style', 'subsequent-style',
]);

function literalValue(raw) {
  const text = String(raw ?? '').trim();
  if (text.startsWith('{')) {
    const end = groupEnd(text, 0);
    if (end === text.length) return text.slice(1, -1).trim();
  }
  return text;
}

// A comment consumes the line ending and indentation. Escaped % is text.
function joinTermLines(value){
  return value.replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,token=>token.startsWith('%')?'':token);
}

export function parseTermAssignments(raw) {
  raw=joinTermLines(raw);
  const parts = [];
  let start = 0, depth = 0;
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === '\\') { index += 1; continue; }
    if (char === '{') depth += 1;
    else if (char === '}') depth -= 1;
    else if (char === ',' && depth === 0) {
      parts.push(raw.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(raw.slice(start));
  const entries = [];
  for (const part of parts) {
    const clean = part.trim();
    if (!clean) continue;
    const equal = clean.indexOf('=');
    if (equal < 0) return null;
    const key = clean.slice(0, equal).trim().toLowerCase();
    if (!key) return null;
    entries.push({key, value: literalValue(clean.slice(equal + 1))});
  }
  return entries;
}

// A small visible-text projection for acronym values rendered in the editor.
// Unknown macros stay visible as source text so nothing silently vanishes.
export function acronymPlainText(raw) {
  const source = joinTermLines(String(raw ?? '')).replace(/\r\n?|\n/g,' ');
  let out = '';
  for (let index = 0; index < source.length;) {
    const char = source[index];
    if (char === '\\') {
      const next = source[index + 1];
      if (next && '%&_#${}'.includes(next)) { out += next; index += 2; continue; }
      if (next === '\\') { out += ' '; index += 2; continue; }
      if (next === ' ' || next === ',' || next === ';' || next === ':') { out += ' '; index += 2; continue; }
      const word = /^\\([A-Za-z]+)(?:\{\}|[ \t]+)?/.exec(source.slice(index));
      if (word) {
        const known = {
          LaTeX: 'LaTeX', TeX: 'TeX', textbackslash: '\\', textasciitilde: '~',
          textasciicircum: '^', ldots: '…', dots: '…', textendash: '–',
          textemdash: '—', textdegree: '°', copyright: '©',
          textsc: '', textbf: '', textit: '', emph: '', textrm: '', textsf: '',
          texttt: '', mbox: '', hbox: '', textup: '', textnormal: '',
        };
        if (Object.hasOwn(known, word[1])) out += known[word[1]];
        else {
          const start=index+word[0].length;
          const end=source[start]==='{'?groupEnd(source,start):-1;
          if(end>0){out+=source.slice(index,end);index=end;continue;}
          out+=word[0].trimEnd();
        }
        index += word[0].length;
        continue;
      }
      out += char + (next ?? '');
      index += 2;
      continue;
    }
    if (char === '{' || char === '}') { index += 1; continue; }
    if (char === '~') { out += '\u00a0'; index += 1; continue; }
    if (char === '$') {
      const close = source.indexOf('$', index + 1);
      if (close > index) {
        out += source.slice(index + 1, close);
        index = close + 1;
        continue;
      }
    }
    out += char;
    index += 1;
  }
  return out.replace(/[ \t]+/g, ' ').trim();
}

export function upperFirst(text) {
  if(!text)return text;
  const initial=String.fromCodePoint(text.codePointAt(0));
  return initial.toUpperCase()+text.slice(initial.length);
}

function parsePreambleBoundary(source) {
  for (const token of sourceStructure(source)) {
    if (token.topLevel && token.kind === 'begin' && token.value === '\\begin{document}') return token.index;
  }
  return source.length;
}

function parseAcronymEnvironmentAt(source, start) {
  const openMatch = /^\\begin\{acronym\}/.exec(source.slice(start));
  if (!openMatch) return null;
  const close = environmentEnd(source, start, 'acronym');
  if (!close) return null;
  let cursor = trivia(source, start + openMatch[0].length);
  let widest = null;
  if (source[cursor] === '[') {
    const option = group(source, cursor, '[', ']');
    if (!option) return null;
    widest = option.value;
    cursor = option.end;
  }
  if (cursor > close.start) return null;
  const bodyStart = cursor;
  const body = source.slice(bodyStart, close.start);
  const declarations = [];
  const rows = [];
  let position = trivia(body, 0);
  while (position < body.length) {
    const command = /^\\(acroplural|acro)(?![A-Za-z])/.exec(body.slice(position));
    if (!command) return null;
    const from = position;
    let p = trivia(body, position + command[0].length);
    if (body[p] !== '{') return null;
    const idGroup = group(body, p);
    if (!idGroup) return null;
    const id = idGroup.value.trim();
    if (!id || /[\\{}%]/.test(id)) return null;
    p = trivia(body, idGroup.end);
    let optional = null;
    if (body[p] === '[') {
      const option = group(body, p, '[', ']');
      if (!option) return null;
      optional = option.value;
      p = trivia(body, option.end);
    }
    if (body[p] !== '{') return null;
    const valueGroup = group(body, p);
    if (!valueGroup || !valueGroup.value.trim()) return null;
    declarations.push({command: command[1], id, optional, value: valueGroup.value,
      from: bodyStart + from, to: bodyStart + valueGroup.end});
    if (command[1] === 'acro') {
      rows.push({id, short: acronymPlainText(optional ?? id),
        long: acronymPlainText(valueGroup.value)});
    }
    position = trivia(body, valueGroup.end);
  }
  return {source: source.slice(start, close.end), start, end: close.end, widest, declarations, rows};
}

function parseAcronymContext(source, state) {
  const entries = new Map();
  const environments = [];
  for (const token of sourceStructure(source)) {
    if (token.kind === 'invalid') { state.valid = false; state.diagnostics.push('invalid-source'); return null; }
    if (token.kind !== 'begin' || token.value !== '\\begin{acronym}') continue;
    const parsed = parseAcronymEnvironmentAt(source, token.index);
    if (!parsed) { state.valid = false; state.diagnostics.push('unparseable-acronym-environment'); return null; }
    for (const declaration of parsed.declarations) {
      if (declaration.command === 'acro') {
        const existing = entries.get(declaration.id);
        entries.set(declaration.id, {
          id: declaration.id, short: declaration.optional ?? declaration.id,
          long: declaration.value,
          shortPlural: existing?.shortPlural ?? null,
          longPlural: existing?.longPlural ?? null,
        });
      } else {
        const entry = entries.get(declaration.id);
        if (!entry) { state.valid = false; state.diagnostics.push('acroplural-without-entry:' + declaration.id); return null; }
        if (declaration.optional !== null) entry.shortPlural = declaration.optional;
        entry.longPlural = declaration.value;
      }
    }
    environments.push(parsed);
  }
  return {entries, environments};
}

function parseAcroContext(source, state, declarationSource) {
  const preamble = declarationSource;
  const entries = new Map();
  const config = {minimal: 0, singleStyle: 'long', firstStyle: 'long-short', subsequentStyle: 'short'};
  for (const token of staticCommands(preamble)) {
    const value=token.value;
    if(value==='\\endinput')break;
    if(value!=='\\acsetup'&&!value.startsWith('\\DeclareAcro'))continue;
    if (value === '\\DeclareAcronym') {
      let cursor = trivia(preamble, token.end);
      if (preamble[cursor] !== '{') { state.valid = false; state.diagnostics.push('malformed-declare-acronym'); return null; }
      const idGroup = group(preamble, cursor);
      if (!idGroup) { state.valid = false; state.diagnostics.push('malformed-declare-acronym'); return null; }
      const id = idGroup.value.trim();
      if (!id || /[\\{}%]/.test(id)) { state.valid = false; state.diagnostics.push('invalid-acronym-id'); return null; }
      cursor = trivia(preamble, idGroup.end);
      if (preamble[cursor] !== '{') { state.valid = false; state.diagnostics.push('malformed-declare-acronym'); return null; }
      const bodyGroup = group(preamble, cursor);
      if (!bodyGroup) { state.valid = false; state.diagnostics.push('malformed-declare-acronym'); return null; }
      const properties = parseTermAssignments(bodyGroup.value);
      if (!properties) { state.valid = false; state.diagnostics.push('malformed-acronym-properties'); return null; }
      const entry = {id, short: null, long: null, alt: null, foreign: null, single: null,
        firstStyle: null, subsequentStyle: null, singleStyle: null,
        shortPlural: null, longPlural: null, shortPluralForm: null, longPluralForm: null,
        actualText: {}};
      for (const {key, value: propertyValue} of properties) {
        if (!ACRO_ENTRY_KEYS.has(key)) {
          state.valid = false; state.diagnostics.push('unsupported-acronym-property:' + key); return null;
        }
        if (key === 'short') entry.short = propertyValue;
        else if (key === 'long') entry.long = propertyValue;
        else if (key === 'alt') entry.alt = propertyValue;
        else if (key === 'foreign') entry.foreign = propertyValue;
        else if (key === 'single') entry.single = propertyValue;
        else if (key === 'first-style' || key === 'subsequent-style' || key === 'single-style') {
          if (!ACRO_TEMPLATES.has(propertyValue)) {
            state.valid = false; state.diagnostics.push('unsupported-template:' + propertyValue); return null;
          }
          if (key === 'first-style') entry.firstStyle = propertyValue;
          else if (key === 'subsequent-style') entry.subsequentStyle = propertyValue;
          else entry.singleStyle = propertyValue;
        } else if (key === 'short-plural') entry.shortPlural = propertyValue;
        else if (key === 'long-plural') entry.longPlural = propertyValue;
        else if (key === 'short-plural-form') entry.shortPluralForm = propertyValue;
        else if (key === 'long-plural-form' || key === 'plural-form') entry.longPluralForm = propertyValue;
        else if (key.endsWith('-acc')) entry.actualText[key] = propertyValue;
      }
      if (entry.short === null || entry.long === null) {
        state.valid = false; state.diagnostics.push('missing-short-or-long:' + id); return null;
      }
      if(entries.has(id)){state.diagnostics.push('duplicate-acronym:'+id);return null;}
      entries.set(id, entry);
    } else if (value === '\\acsetup') {
      let cursor = trivia(preamble, token.end);
      if (preamble[cursor] !== '{') { state.valid = false; state.diagnostics.push('malformed-acsetup'); return null; }
      const setupGroup = group(preamble, cursor);
      if (!setupGroup) { state.valid = false; state.diagnostics.push('malformed-acsetup'); return null; }
      const properties = parseTermAssignments(setupGroup.value);
      if (!properties) { state.valid = false; state.diagnostics.push('malformed-acsetup-properties'); return null; }
      for (const {key, value: propertyValue} of properties) {
        if (!ACRO_SETUP_KEYS.has(key)) {
          state.valid = false; state.diagnostics.push('unsupported-acsetup-key:' + key); return null;
        }
        if (key === 'single' || key === 'minimal-usage') {
          if (propertyValue === 'true' || propertyValue === '') config.minimal = 1;
          else if (propertyValue === 'false') config.minimal = 0;
          else if (/^\d+$/.test(propertyValue)) config.minimal = Number(propertyValue);
          else { state.valid = false; state.diagnostics.push('unsupported-single-value:' + propertyValue); return null; }
        } else {
          if (!ACRO_TEMPLATES.has(propertyValue)) {
            state.valid = false; state.diagnostics.push('unsupported-template:' + propertyValue); return null;
          }
          if (key === 'single-style') config.singleStyle = propertyValue;
          else if (key === 'first-style') config.firstStyle = propertyValue;
          else if (key === 'subsequent-style') config.subsequentStyle = propertyValue;
        }
      }
    } else {
      state.valid = false; state.diagnostics.push('unsupported-acro-declaration:' + value); return null;
    }
  }
  const usage = new Map();
  for (const entry of entries.values()) usage.set(entry.id, 0);
  const boundary=parsePreambleBoundary(source);
  const bodyStart=boundary===source.length?0:boundary;
  for (const token of sourceStructure(source)) {
    if(token.index<bodyStart)continue;
    if(token.kind==='end'&&token.value==='\\end{document}'||token.value==='\\endinput')break;
    if (token.kind !== 'command') continue;
    const name = token.value.slice(1);
    const isUse = name === 'acuse';
    if (!isUse && !ACRO_COMMANDS.has(name)) continue;
    if (source[token.end] === '*') continue;
    let cursor = trivia(source, token.end);
    if (source[cursor] !== '{') continue;
    const arg = group(source, cursor);
    if (!arg) continue;
    const id = arg.value.trim();
    if (!entries.has(id)) continue;
    usage.set(id, (usage.get(id) ?? 0) + 1);
  }
  return {entries, config, usage};
}

export function createAcronymContext(source, {preamble = null, environmentDefinitions = null} = {}) {
  const text = String(source ?? '');
  const pre = preamble === null ? text : String(preamble ?? '');
  const state = {valid: true, diagnostics: []};
  const configuration = referencePackageConfiguration(pre, {engine: environmentDefinitions?.packageConfiguration?.engine});
  const acronymProvider = configuration.byName.acronym ?? null;
  const acroProvider = configuration.byName.acro ?? null;
  const usable = provider => Boolean(provider && !provider.placeholder && !provider.opaque &&
    provider.options.length === 0 &&
    !provider.repeatedLoads.some(repeat => repeat.clash) &&
    !provider.loads.some(load => load.clash));
  const acronymValid = usable(acronymProvider);
  const acroValid = usable(acroProvider);
  if (acronymProvider && acroProvider) {
    return {provider: null, valid: false, diagnostics: ['acronym-and-acro-conflict'], entries: new Map()};
  }
  if (acronymProvider && !acronymValid) {
    return {provider: null, valid: false, diagnostics: ['acronym-options-unsupported'], entries: new Map()};
  }
  if (acroProvider && !acroValid) {
    return {provider: null, valid: false, diagnostics: ['acro-options-unsupported'], entries: new Map()};
  }
  if (!acronymValid && !acroValid) {
    return {provider: null, valid: true, diagnostics: [], entries: new Map()};
  }
  if (acronymValid) {
    if (environmentDefinitions) {
      const owner = environmentOwner('acronym', environmentDefinitions);
      if (owner.owner !== 'package' || owner.package !== 'acronym') {
        return {provider: null, valid: false, diagnostics: ['acronym-owner-unresolved'], entries: new Map()};
      }
    }
    const parsed = parseAcronymContext(text, state);
    if (!parsed) {
      return {provider: 'acronym', valid: false, diagnostics: [...state.diagnostics], entries: new Map()};
    }
    const context = {
      provider: 'acronym', version: '1.50', valid: true, diagnostics: [],
      entries: parsed.entries, environments: parsed.environments, used: new Set(),
      snapshot: () => new Set(context.used),
      restore(snapshot) { if (snapshot instanceof Set) context.used = new Set(snapshot); },
    };
    return context;
  }
  const ownBoundary = parsePreambleBoundary(text);
  const declarationSource = ownBoundary<text.length ? text.slice(0,ownBoundary)
    : preamble===null ? text : pre+'\n'+text;
  const parsed = parseAcroContext(text, state, declarationSource);
  if (!parsed) {
    return {provider: 'acro', valid: false, diagnostics: [...state.diagnostics], entries: new Map()};
  }
  const context = {
    provider: 'acro', version: '3.8', valid: true, diagnostics: [], entries: parsed.entries,
    config: parsed.config, usage: parsed.usage, used: new Set(), environments: [],
    snapshot: () => ({used: new Set(context.used)}),
    restore(snapshot) { if (snapshot?.used instanceof Set) context.used = new Set(snapshot.used); },
  };
  return context;
}

function acronymPackageDisplay(context, entry, spec) {
  const short = acronymPlainText(entry.short);
  const long = acronymPlainText(entry.long);
  const shortPlural = acronymPlainText(entry.shortPlural ?? entry.short + 's');
  const longPlural = acronymPlainText(entry.longPlural ?? entry.long + 's');
  const forms = spec.plural ? {short: shortPlural, long: longPlural} : {short, long};
  const full = `${forms.long} (${forms.short})`;
  if (spec.template === 'full') return spec.upper ? upperFirst(forms.long) + ` (${forms.short})` : full;
  if (spec.template === 'short') return spec.upper ? upperFirst(forms.short) : forms.short;
  if (spec.template === 'long') return spec.upper ? upperFirst(forms.long) : forms.long;
  if (context.used.has(entry.id)) return forms.short;
  return spec.upper ? upperFirst(forms.long) + ` (${forms.short})` : full;
}

function acroProperty(entry, key, plural) {
  const plain = value => value == null ? null : acronymPlainText(value);
  if (key === 'short') {
    if (!plural) return plain(entry.short);
    return entry.shortPluralForm != null ? plain(entry.shortPluralForm)
      : plain(entry.short) + plain(entry.shortPlural ?? 's');
  }
  if (key === 'long' || key === 'list') {
    if (!plural) return plain(entry.long);
    return entry.longPluralForm != null ? plain(entry.longPluralForm)
      : plain(entry.long) + plain(entry.longPlural ?? 's');
  }
  if (key === 'alt') {
    if (entry.alt == null) return null;
    return plain(entry.alt) + (plural ? (entry.longPlural ?? 's') : '');
  }
  if (key === 'foreign') return plain(entry.foreign);
  if (key === 'single') return plain(entry.single);
  return null;
}

function renderAcroTemplate(template, entry, {plural = false, first = false, upper = false} = {}) {
  let upperNext = upper;
  const write = key => {
    if (key === 'alt' && entry.alt == null) return '';
    let value = key === 'alt' ? (acroProperty(entry, 'alt', plural) ?? acroProperty(entry, 'short', plural) ?? '') : (acroProperty(entry, key, plural) ?? '');
    if (upperNext) {
      // acro skips `short` for uppercase unless uppercase/short is set, and
      // still consumes the pending uppercase flag.
      if (key !== 'short' && value) value = upperFirst(value);
      upperNext = false;
    }
    return value;
  };
  const hasAlt = entry.alt != null;
  const hasForeign = entry.foreign != null;
  if (template === 'single') return write('single');
  if (template === 'short') return write('short');
  if (template === 'long') return write('long');
  if (template === 'alt') return write('alt');
  if (template === 'long-short') {
    if (!first) return write('short');
    const long = write('long');
    let tail = '';
    if (hasForeign) tail += write('foreign') + ', ';
    tail += write('short');
    if (hasAlt) tail += ' or ' + write('alt');
    return `${long} (${tail})`;
  }
  if (template === 'short-long') {
    const short = write('short');
    if (!first) return short;
    let tail = '';
    if (hasAlt) tail += write('alt') + ', ';
    if (hasForeign) tail += write('foreign') + ', ';
    tail += write('long');
    return `${short} (${tail})`;
  }
  return write('short');
}

function renderAcro(context, entry, spec) {
  const minimal = context.config.minimal;
  const isSingle = (context.usage.get(entry.id) ?? 0) <= minimal;
  const first = spec.forced || !context.used.has(entry.id);
  let style = spec.template;
  let singleLiteral = false;
  if (style === 'first') {
    if (!spec.forced && isSingle) {
      if (entry.single != null) singleLiteral = true;
      else style = entry.singleStyle ?? context.config.singleStyle;
    } else if (first) {
      style = entry.firstStyle ?? context.config.firstStyle;
    } else {
      style = entry.subsequentStyle ?? context.config.subsequentStyle;
    }
  }
  if (singleLiteral) {
    let value = acronymPlainText(entry.single);
    if (spec.upper && value) value = upperFirst(value);
    return value;
  }
  return renderAcroTemplate(style, entry, {plural: spec.plural, first, upper: spec.upper});
}

function parseAcronymCommand(source, context) {
  const match = /^\\([A-Za-z]+)(?![A-Za-z])/.exec(source);
  if (!match) return null;
  const name = match[1];
  const acronymSpec = ACRONYM_COMMANDS.get(name);
  const acroSpec = ACRO_COMMANDS.get(name);
  const resetAll = name === 'acresetall';
  const resetOne = name === 'acreset';
  const useOne = name === 'acuse';
  if (!acronymSpec && !acroSpec && !resetAll && !resetOne && !useOne) return null;
  if (context.provider === 'acronym') {
    if (!acronymSpec && !resetAll) return null;
  } else if (context.provider === 'acro') {
    if (!acroSpec && !resetAll && !resetOne && !useOne) return null;
  } else return null;
  const spec = context.provider === 'acronym' ? acronymSpec : acroSpec;
  let cursor = trivia(source,match[0].length);
  let starred = false;
  if (source[cursor] === '*') {
    if (!spec) return null;
    starred = true;
    cursor += 1;
  }
  let option = null;
  if (spec?.optional) {
    const at = trivia(source, cursor);
    if (source[at] === '[') {
      const parsedOption = group(source, at, '[', ']');
      if (!parsedOption) return null;
      option = parsedOption.value;
      cursor = trivia(source,parsedOption.end);
    } else cursor = at;
  } else cursor = trivia(source, cursor);
  if (resetAll) {
    const end = match.index + match[0].length;
    context.used = new Set();
    return {end, attrs: {key: '', command: '\\' + name, sourceCommand: source.slice(0, end),
      starred: false, options: null, display: '', provider: context.provider, zeroWidth: true}};
  }
  if (source[cursor] !== '{') return null;
  const arg = group(source, cursor);
  if (!arg) return null;
  const id = arg.value.trim();
  if (!id || /[\\{}%]/.test(id)) return null;
  const end = arg.end;
  if (resetOne || useOne) {
    if (starred || !context.entries.has(id)) return null;
    if (resetOne) context.used.delete(id);
    else context.used.add(id);
    return {end, attrs: {key: id, command: '\\' + name, sourceCommand: source.slice(0, end),
      starred: false, options: null, display: '', provider: context.provider, zeroWidth: true}};
  }
  const entry = context.entries.get(id);
  if (!entry) return null;
  const display = context.provider === 'acronym'
    ? acronymPackageDisplay(context, entry, spec)
    : renderAcro(context, entry, spec);
  if (!starred) context.used.add(id);
  return {end, attrs: {
    key: id, command: '\\' + name, sourceCommand: source.slice(0, end), starred,
    ...(option !== null && {options: [option]}),
    display, provider: context.provider,
    ...(spec?.plural && {plural: true}),
  }};
}

export function acronymAt(source, context) {
  if (!context?.valid || !context.provider) return null;
  return parseAcronymCommand(source, context);
}

export function acronymListPrefix(source, options) {
  const trimmed = String(source ?? '');
  const start = trimmed.length - trimmed.trimStart().length;
  if (!/^\\begin\{acronym\}/.test(trimmed.slice(start))) return null;
  const context = options?.acronym;
  if (!context?.valid || context.provider !== 'acronym' ||
      (options.engine && !isUnicodeLatex(options.engine))) return null;
  if (!options.environmentDefinitions) return null;
  const owner = environmentOwner('acronym', options.environmentDefinitions);
  if (owner.owner !== 'package' || owner.package !== 'acronym') return null;
  const parsed = parseAcronymEnvironmentAt(trimmed, start);
  if (!parsed) return null;
  const node = {type: 'acronymList', attrs: {
    source: parsed.source, provider: 'acronym', widest: parsed.widest,
    rows: JSON.stringify(parsed.rows), heading: null,
  }};
  return {node, start, end: parsed.end};
}

export function isAcronymEnvironmentSource(source, options) {
  const list = acronymListPrefix(source, options);
  return list && !source.slice(list.end).trim() ? list.node : null;
}

export function isAcroPrintSource(source, options) {
  const text = String(source ?? '').trim();
  if (text !== '\\printacronyms') return null;
  const context = options?.acronym;
  if (!context?.valid || context.provider !== 'acro' ||
      (options.engine && !isUnicodeLatex(options.engine))) return null;
  const minimal = context.config.minimal;
  const rows = [...context.entries.values()]
    .filter(entry => (context.usage.get(entry.id) ?? 0) > minimal)
    .map(entry => ({
      short: acronymPlainText(entry.short),
      alt: entry.alt == null ? null : acronymPlainText(entry.alt),
      long: acronymPlainText(entry.long),
      foreign: entry.foreign == null ? null : acronymPlainText(entry.foreign),
      sortKey: acronymPlainText(entry.short).toLowerCase(),
    }))
    .sort((left, right) => left.sortKey < right.sortKey ? -1 : left.sortKey > right.sortKey ? 1 : 0)
    .map(({sortKey, ...row}) => row);
  const chaptered = Boolean(options.documentClass && /^(book|report|memoir|scrbook|scrreprt|ctexbook|ctexrep|extbook|extreport)$/i.test(options.documentClass));
  return {type: 'acronymList', attrs: {
    source: text, provider: 'acro', widest: null, rows: JSON.stringify(rows),
    heading: chaptered ? 'chapter' : 'section',
  }};
}

export function acronymContextSummary(context) {
  if (!context) return null;
  return {
    provider: context.provider ?? null, valid: Boolean(context.valid),
    version: context.version ?? null, diagnostics: [...(context.diagnostics ?? [])],
    entries: context.entries ? [...context.entries.keys()] : [],
  };
}
