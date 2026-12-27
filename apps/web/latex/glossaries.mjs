import {sourceStructure} from './source-structure.mjs';
import {group, trivia} from './tblr.mjs';
import {isUnicodeLatex,referencePackageConfiguration} from './packages.mjs';
import {environmentOwner} from './environment-definitions.mjs';
import {acronymPlainText,parseTermAssignments,upperFirst} from './acronyms.mjs';

const GLOSSARY_COMMANDS = new Map([
  ['gls', {kind: 'text', plural: false, upper: false, consume: true}],
  ['Gls', {kind: 'text', plural: false, upper: true, consume: true}],
  ['glspl', {kind: 'text', plural: true, upper: false, consume: true}],
  ['Glspl', {kind: 'text', plural: true, upper: true, consume: true}],
  ['glsdesc', {kind: 'description', plural: false, upper: false}],
  ['Glsdesc', {kind: 'description', plural: false, upper: true}],
  ['glsname', {kind: 'name', plural: false, upper: false}],
  ['Glsname', {kind: 'name', plural: false, upper: true}],
  ['glsadd', {kind: 'add'}],
  ['glsreset', {kind: 'reset'}],
  ['glsunset', {kind: 'unset'}],
  ['glsresetall', {kind: 'resetall'}],
  ['glsaddall', {kind: 'addall'}],
  ['acrshort', {kind: 'short', plural: false, upper: false}],
  ['Acrshort', {kind: 'short', plural: false, upper: true}],
  ['acrshortpl', {kind: 'short', plural: true, upper: false}],
  ['Acrshortpl', {kind: 'short', plural: true, upper: true}],
  ['acrlong', {kind: 'long', plural: false, upper: false}],
  ['Acrlong', {kind: 'long', plural: false, upper: true}],
  ['acrlongpl', {kind: 'long', plural: true, upper: false}],
  ['Acrlongpl', {kind: 'long', plural: true, upper: true}],
  ['acrfull', {kind: 'full', plural: false, upper: false}],
  ['Acrfull', {kind: 'full', plural: false, upper: true}],
  ['acrfullpl', {kind: 'full', plural: true, upper: false}],
  ['Acrfullpl', {kind: 'full', plural: true, upper: true}],
]);

export function glossaryCommandSignatures() {
  return [...GLOSSARY_COMMANDS].map(([name, {kind}]) => ({name, kind}));
}

const ENTRY_PROPERTIES = new Set([
  'name', 'description', 'plural', 'sort', 'text', 'first', 'symbol',
]);

const GLOSSARIES_OPTIONS = new Set([
  'sort=use', 'nonumberlist', 'xindy', 'toc', 'section=section',
]);
const GLOSSARIES_EXTRA_OPTIONS = new Set(['postpunc=;', 'postpunc=none']);

const CHAPTERED_CLASSES = /^(book|report|memoir|scrbook|scrreprt|ctexbook|ctexrep|extbook|extreport)$/i;

const plainText = value => value == null ? null : acronymPlainText(value);

function providerSemantics(provider) {
  return provider.options.map(option => String(option.semantic ?? option.raw ?? '').trim());
}

function optionState(semanticOptions) {
  return {
    sortUse: semanticOptions.includes('sort=use'),
    nonumberlist: semanticOptions.includes('nonumberlist'),
    xindy: semanticOptions.includes('xindy'),
    toc: semanticOptions.includes('toc'),
    sectionLevel: semanticOptions.includes('section=section'),
  };
}

function postPunctuation(extraProvider) {
  if (!extraProvider) return '.';
  let punctuation = '';
  for (const option of providerSemantics(extraProvider)) {
    if (option === 'postpunc=;') punctuation = ';';
    else if (option === 'postpunc=none') punctuation = '';
  }
  return punctuation;
}

function parseDocumentBoundary(source) {
  for (const token of sourceStructure(source, {groupMath: false})) {
    if (token.topLevel && token.kind === 'begin' && token.value === '\\begin{document}') return token.index;
  }
  return source.length;
}

function localMacros(source) {
  const macros = new Set();
  for (const token of sourceStructure(source, {groupMath: false})) {
    if (!token.topLevel || !['command','definition'].includes(token.kind)) continue;
    const value = token.value;
    let match = null;
    if (value === '\\def') {
      match = /^\s*\\([A-Za-z]+)/.exec(source.slice(token.end));
    } else if (['\\newcommand', '\\renewcommand', '\\providecommand', '\\DeclareRobustCommand'].includes(value)) {
      let rest = source.slice(token.index+value.length);
      if (rest.startsWith('*')) rest = rest.slice(1);
      match = /^\s*(?:\{\s*)?\\([A-Za-z]+)/.exec(rest);
    } else if (value === '\\DeclareMathOperator') {
      let rest = source.slice(token.end);
      if (rest.startsWith('*')) rest = rest.slice(1);
      match = /^\s*\{\s*\\([A-Za-z]+)/.exec(rest);
    }
    if (match) macros.add(match[1]);
  }
  return macros;
}

function textOutsideMath(raw) {
  const text = String(raw ?? '');
  let out = '';
  for (let index = 0; index < text.length;) {
    if (text[index] === '$') {
      let close = index + 1;
      while (close < text.length && text[close] !== '$') {
        if (text[close] === '\\') close += 1;
        close += 1;
      }
      index = close < text.length ? close + 1 : text.length;
      continue;
    }
    if (text.startsWith('\\(', index)) {
      const close = text.indexOf('\\)', index + 2);
      index = close < 0 ? text.length : close + 2;
      continue;
    }
    if (text.startsWith('\\[', index)) {
      const close = text.indexOf('\\]', index + 2);
      index = close < 0 ? text.length : close + 2;
      continue;
    }
    if (text.startsWith('\\ensuremath', index)) {
      let cursor = index + '\\ensuremath'.length;
      while (/\s/.test(text[cursor] ?? '')) cursor += 1;
      if (text[cursor] === '{') {
        const end = groupEnd(text, cursor);
        index = end > cursor ? end : cursor + 1;
        continue;
      }
    }
    if (text[index] === '\\') {
      const word = /^\\([A-Za-z]+)/.exec(text.slice(index));
      if (word) {
        out += text.slice(index, index + word[0].length);
        index += word[0].length;
        continue;
      }
    }
    out += text[index];
    index += 1;
  }
  return out;
}

function resolveFieldMacros(entry, local, state) {
  const fields = ['nameRaw', 'descriptionRaw', 'pluralRaw', 'sortRaw', 'textRaw', 'firstRaw', 'symbolRaw', 'shortRaw', 'longRaw'];
  for (const field of fields) {
    if (entry[field] == null) continue;
    for (const match of textOutsideMath(entry[field]).matchAll(/\\([A-Za-z]+)/g)) {
      if (!local.has(match[1])) continue;
      state.valid = false;
      state.diagnostics.push('unresolved-glossary-macro:' + match[1]);
      return false;
    }
  }
  return true;
}
function parseDeclarations(source, context, state) {
  let conditional = 0, conditionalName=-1;
  let indexedPrint=false,noIndexPrint=false;
  const bodyStart = parseDocumentBoundary(source);
  const local = localMacros(source);
  for (const token of sourceStructure(source, {groupMath: false})) {
    if (token.kind === 'invalid') {
      state.valid = false;
      state.diagnostics.push('invalid-source');
      return false;
    }
    if(token.kind==='command'&&token.index>=bodyStart){
      if(token.value==='\\printglossaries'||token.value==='\\printglossary')indexedPrint=true;
      if(token.value==='\\printnoidxglossaries'||token.value==='\\printnoidxglossary')noIndexPrint=true;
    }
    if (token.kind === 'command' && token.index >= bodyStart && (token.value === '\\input' || token.value === '\\include')) {
      context.externalContent = true;
      continue;
    }
    if (!token.topLevel || token.kind !== 'command') continue;
    const value = token.value;
    if(value==='\\endinput')break;
    if(value==='\\newif'){conditionalName=trivia(source,token.end);continue;}
    if(token.index===conditionalName)continue;
    if (value.startsWith('\\if')&&!/^\\if(?:thenelse|boolexpr|strequal|blank|toggle|bool)$/.test(value)) { conditional += 1; continue; }
    if (value === '\\fi') { conditional = Math.max(0, conditional - 1); continue; }
    const glossaryCommand = [
      '\\makeglossaries', '\\makeglossary', '\\makenoidxglossaries',
      '\\newglossaryentry', '\\newacronym', '\\newabbreviation', '\\loadglsentries',
      '\\glsaddall', '\\printglossaries', '\\printglossary', '\\GlsXtrLoadResources',
    ].includes(value) || GLOSSARY_COMMANDS.has(value.slice(1));
    if (glossaryCommand && conditional > 0) {
      state.valid = false;
      state.diagnostics.push('conditional-glossary-declaration');
      return false;
    }
    if(value==='\\makenoidxglossaries'&&!context.declared&&state.allowNoIndex){
      context.indexing='noidx';
      context.declared=true;
      continue;
    }
    if (value === '\\makenoidxglossaries' || value === '\\GlsXtrLoadResources' ||
        context.indexing==='noidx'&&(value==='\\makeglossary'||value==='\\makeglossaries')) {
      state.valid = false;
      state.diagnostics.push('unsupported-glossary-route');
      return false;
    }
    if (value === '\\makeglossaries' || value === '\\makeglossary') {
      if (source[trivia(source, token.end)] === '*') continue;
      context.declared = true;
      continue;
    }
    if (value === '\\loadglsentries') {
      state.valid = false;
      state.diagnostics.push('external-definitions-unresolved');
      return false;
    }
    if (value === '\\newglossaryentry') {
      let cursor = trivia(source, token.end);
      if (source[cursor] === '*' || source[cursor] === '[' || source[cursor] !== '{') {
        state.valid = false;
        state.diagnostics.push('malformed-newglossaryentry');
        return false;
      }
      const idGroup = group(source, cursor);
      if (!idGroup) {
        state.valid = false;
        state.diagnostics.push('malformed-newglossaryentry');
        return false;
      }
      const id = idGroup.value.trim();
      if (!id || /[\\{}%\s]/.test(id)) {
        state.valid = false;
        state.diagnostics.push('invalid-glossary-id');
        return false;
      }
      cursor = trivia(source, idGroup.end);
      if (source[cursor] !== '{') {
        state.valid = false;
        state.diagnostics.push('malformed-newglossaryentry');
        return false;
      }
      const propertiesGroup = group(source, cursor);
      if (!propertiesGroup) {
        state.valid = false;
        state.diagnostics.push('malformed-newglossaryentry');
        return false;
      }
      const properties = parseTermAssignments(propertiesGroup.value);
      if (!properties) {
        state.valid = false;
        state.diagnostics.push('malformed-glossary-properties');
        return false;
      }
      const entry = {
        id, kind: 'entry', nameRaw: null, descriptionRaw: null,
        pluralRaw: null, sortRaw: null, textRaw: null, firstRaw: null, symbolRaw: null,
        shortRaw: null, longRaw: null,
      };
      for (const {key, value: propertyValue} of properties) {
        if (!ENTRY_PROPERTIES.has(key)) {
          state.valid = false;
          state.diagnostics.push('unsupported-glossary-property:' + key);
          return false;
        }
        if (key === 'name') entry.nameRaw = propertyValue;
        else if (key === 'description') entry.descriptionRaw = propertyValue;
        else if (key === 'plural') entry.pluralRaw = propertyValue;
        else if (key === 'sort') entry.sortRaw = propertyValue;
        else if (key === 'text') entry.textRaw = propertyValue;
        else if (key === 'first') entry.firstRaw = propertyValue;
        else if (key === 'symbol') entry.symbolRaw = propertyValue;
      }
      if (!entry.nameRaw || entry.descriptionRaw === null) {
        state.valid = false;
        state.diagnostics.push('missing-glossary-name-or-description:' + id);
        return false;
      }
      if (context.entries.has(id)) {
        state.valid = false;
        state.diagnostics.push('duplicate-glossary-entry:' + id);
        return false;
      }
      if (!resolveFieldMacros(entry, local, state)) return false;
      context.entries.set(id, entry);
      continue;
    }
    if (value === '\\newacronym' || value === '\\newabbreviation') {
      // With the default glossaries-extra style an abbreviation uses
      // "long (short)" on first use, then "short". Reuse the same usage
      // state and reset semantics, but never assume a custom style.
      if(value==='\\newabbreviation'&&!context.defaultAbbreviations)continue;
      let cursor = trivia(source, token.end);
      if (source[cursor] === '*' || source[cursor] === '[' || source[cursor] !== '{') {
        state.valid = false;
        state.diagnostics.push('malformed-newacronym');
        return false;
      }
      const idGroup = group(source, cursor);
      if (!idGroup) {
        state.valid = false;
        state.diagnostics.push('malformed-newacronym');
        return false;
      }
      const id = idGroup.value.trim();
      if (!id || /[\\{}%\s]/.test(id)) {
        state.valid = false;
        state.diagnostics.push('invalid-glossary-id');
        return false;
      }
      cursor = trivia(source, idGroup.end);
      const readArgument = () => {
        if (source[cursor] !== '{') return null;
        const arg = group(source, cursor);
        if (!arg) return null;
        cursor = trivia(source, arg.end);
        return arg.value.trim();
      };
      const shortRaw = readArgument();
      const longRaw = readArgument();
      if (!shortRaw || !longRaw) {
        state.valid = false;
        state.diagnostics.push('malformed-newacronym');
        return false;
      }
      if (context.entries.has(id)) {
        state.valid = false;
        state.diagnostics.push('duplicate-glossary-entry:' + id);
        return false;
      }
      const entry = {
        id, kind: 'acronym', nameRaw: shortRaw, descriptionRaw: longRaw,
        pluralRaw: null, sortRaw: null, textRaw: null, firstRaw: null, symbolRaw: null,
        shortRaw, longRaw,
      };
      if (!resolveFieldMacros(entry, local, state)) return false;
      context.entries.set(id, entry);
    }
  }
  if(context.indexing==='noidx'&&(!noIndexPrint||indexedPrint)){
    state.diagnostics.push('unsupported-glossary-route');
    return false;
  }
  return true;
}

export function createGlossaryContext(source, {preamble = null, environmentDefinitions = null, documentClass = null} = {}) {
  const text = String(source ?? '');
  const pre = preamble === null ? text : String(preamble ?? '');
  const configuration = referencePackageConfiguration(pre, {engine: environmentDefinitions?.packageConfiguration?.engine});
  const base = configuration.byName.glossaries ?? null;
  const extra = configuration.byName['glossaries-extra'] ?? null;
  const usable = provider => Boolean(provider && !provider.placeholder && !provider.opaque &&
    !provider.repeatedLoads.some(repeat => repeat.clash) &&
    !provider.loads.some(load => load.clash));
  if (!base && !extra) {
    return {provider: null, valid: true, diagnostics: [], entries: new Map(), declared: false};
  }
  if (base && !usable(base)) {
    return {provider: null, valid: false, diagnostics: ['glossaries-options-unsupported'], entries: new Map()};
  }
  if (extra && !usable(extra)) {
    return {provider: null, valid: false, diagnostics: ['glossaries-extra-options-unsupported'], entries: new Map()};
  }
  const baseOptions = base ? providerSemantics(base) : [];
  const extraOptions = extra ? providerSemantics(extra) : [];
  if (baseOptions.some(option => !GLOSSARIES_OPTIONS.has(option))) {
    return {provider: null, valid: false, diagnostics: ['glossaries-options-unsupported'], entries: new Map()};
  }
  if (extraOptions.some(option => !GLOSSARIES_EXTRA_OPTIONS.has(option))) {
    return {provider: null, valid: false, diagnostics: ['glossaries-extra-options-unsupported'], entries: new Map()};
  }
  if (environmentDefinitions) {
    const owner = environmentOwner('theglossary', environmentDefinitions);
    if (owner.owner !== 'package' || !['glossaries', 'glossaries-extra'].includes(owner.package)) {
      return {provider: null, valid: false, diagnostics: ['glossary-owner-unresolved'], entries: new Map()};
    }
  }
  const provider = extra ? 'glossaries-extra' : 'glossaries';
  const state = {valid: true, diagnostics: []};
  state.allowNoIndex=provider==='glossaries'&&!baseOptions.length&&
    !environmentDefinitions?.files?.includes('glossaries.sty')&&
    ['makenoidxglossaries','printnoidxglossary','printnoidxglossaries'].every(name=>
      !environmentDefinitions?.commands?.has(name)&&!environmentDefinitions?.aliases?.has(name));
  const options = optionState(baseOptions);
  const context = {
    provider,
    version: extra ? '1.57' : '4.56',
    defaultAbbreviations: Boolean(extra&&!extraOptions.length&&
      !environmentDefinitions?.files?.includes('glossaries-extra.sty')&&
      !environmentDefinitions?.commands?.has('newabbreviation')&&
      !environmentDefinitions?.aliases?.has('newabbreviation')&&
      !/\\(?:setabbreviationstyle|glssetcategoryattribute|glsdefpostlink|glsxtrsetabbreviationstyle|renewcommand|let)\b/.test(pre)),
    valid: true,
    diagnostics: [],
    entries: new Map(),
    declared: false,
    externalContent: false,
    ...options,
    postPunctuation: postPunctuation(extra),
    indexing: options.xindy ? 'xindy' : 'makeindex',
    heading: options.sectionLevel ? 'section'
      : (documentClass && CHAPTERED_CLASSES.test(documentClass) ? 'chapter' : 'section'),
    toc: options.toc,
    seen: new Set(),
    indexedOrder: new Map(),
    nextOrder: 0,
    listNodes: [],
  };
  const declarations=preamble!==null&&parseDocumentBoundary(text)===text.length
    ? pre+'\n'+text : text;
  if (!parseDeclarations(declarations, context, state)) {
    return {provider: null, valid: false, diagnostics: [...state.diagnostics], entries: new Map()};
  }
  context.snapshot = () => ({
    seen: new Set(context.seen),
    indexedOrder: new Map(context.indexedOrder),
    nextOrder: context.nextOrder,
  });
  context.restore = snapshot => {
    if (!snapshot) return;
    if (snapshot.seen instanceof Set) context.seen = new Set(snapshot.seen);
    if (snapshot.indexedOrder instanceof Map) context.indexedOrder = new Map(snapshot.indexedOrder);
    if (typeof snapshot.nextOrder === 'number') context.nextOrder = snapshot.nextOrder;
  };
  return context;
}

function markIndexed(context, id) {
  if (context.indexedOrder.has(id)) return;
  context.indexedOrder.set(id, context.nextOrder);
  context.nextOrder += 1;
}

function entryForms(entry) {
  const name = plainText(entry.nameRaw);
  const description = plainText(entry.descriptionRaw);
  if (entry.kind === 'acronym') {
    const short = plainText(entry.shortRaw);
    const long = plainText(entry.longRaw);
    const shortPlural = short + 's';
    const longPlural = long + 's';
    return {
      name: short, description: long,
      text: short, textPlural: shortPlural,
      first: `${long} (${short})`, firstPlural: `${longPlural} (${shortPlural})`,
      short, long, shortPlural, longPlural,
    };
  }
  const text = entry.textRaw != null ? plainText(entry.textRaw) : name;
  const plural = entry.pluralRaw != null ? plainText(entry.pluralRaw) : text + 's';
  return {
    name, description,
    text, textPlural: plural,
    first: entry.firstRaw != null ? plainText(entry.firstRaw) : text,
    firstPlural: entry.firstRaw != null ? plainText(entry.firstRaw)+'s' : plural,
  };
}

function entrySortKey(entry) {
  const raw = entry.sortRaw ?? entry.nameRaw;
  return acronymPlainText(raw).toLowerCase();
}

function renderGlossary(context, entry, spec) {
  const forms = entryForms(entry);
  let display;
  if (spec.kind === 'text') {
    if (spec.plural) display = context.seen.has(entry.id) ? forms.textPlural : forms.firstPlural;
    else display = context.seen.has(entry.id) ? forms.text : forms.first;
  } else if (spec.kind === 'description') {
    display = forms.description;
  } else if (spec.kind === 'name') {
    display = forms.name;
  } else if (spec.kind === 'short') {
    if (entry.kind !== 'acronym') return null;
    display = spec.plural ? forms.shortPlural : forms.short;
  } else if (spec.kind === 'long') {
    if (entry.kind !== 'acronym') return null;
    display = spec.plural ? forms.longPlural : forms.long;
  } else if (spec.kind === 'full') {
    if (entry.kind !== 'acronym') return null;
    display = spec.plural
      ? `${forms.longPlural} (${forms.shortPlural})`
      : `${forms.long} (${forms.short})`;
  } else return '';
  if (spec.upper) display = upperFirst(display);
  return display;
}

function parseGlossaryCommand(source, context) {
  const match = /^\\([A-Za-z]+)(?![A-Za-z])/.exec(source);
  if (!match) return null;
  const name = match[1];
  const spec = GLOSSARY_COMMANDS.get(name);
  if (!spec) return null;
  let cursor = match.index + match[0].length;
  if (source[cursor] === '*') return null;
  if (spec.kind === 'resetall' || spec.kind === 'addall') {
    if(source[trivia(source,cursor)]==='[')return null;
    const end = cursor;
    if (spec.kind === 'resetall') context.seen = new Set();
    else for (const id of context.entries.keys()) markIndexed(context, id);
    return {end, attrs: {
      key: '', command: '\\' + name, sourceCommand: source.slice(0, end),
      starred: false, options: null, display: '', provider: context.provider, zeroWidth: true,
    }};
  }
  cursor = trivia(source, cursor);
  if (source[cursor] !== '{') return null;
  const arg = group(source, cursor);
  if (!arg) return null;
  const id = arg.value.trim();
  if (!id || /[\\{}%]/.test(id)) return null;
  let end = arg.end;
  const entry = context.entries.get(id);
  if (!entry) return null;
  if (spec.kind === 'reset') {
    context.seen.delete(id);
    return {end, attrs: {
      key: id, command: '\\' + name, sourceCommand: source.slice(0, end),
      starred: false, options: null, display: '', provider: context.provider, zeroWidth: true,
    }};
  }
  if (spec.kind === 'unset') {
    context.seen.add(id);
    return {end, attrs: {
      key: id, command: '\\' + name, sourceCommand: source.slice(0, end),
      starred: false, options: null, display: '', provider: context.provider, zeroWidth: true,
    }};
  }
  if (spec.kind === 'add') {
    markIndexed(context, id);
    return {end, attrs: {
      key: id, command: '\\' + name, sourceCommand: source.slice(0, end),
      starred: false, options: null, display: '', provider: context.provider, zeroWidth: true,
    }};
  }
  let display = renderGlossary(context, entry, spec);
  if (display === null) return null;
  const at=trivia(source,end);
  if(source[at]==='['){
    const insert=group(source,at,'[',']');
    if(!insert)return null;
    const suffix=plainText(insert.value);
    if(entry.kind==='acronym'&&spec.kind==='text'&&!context.seen.has(id))
      display=display.replace(/ \(/,()=>suffix+' (');
    else display+=suffix;
    end=insert.end;
  }
  markIndexed(context, id);
  if (spec.consume) context.seen.add(id);
  return {end, attrs: {
    key: id, command: '\\' + name, sourceCommand: source.slice(0, end),
    starred: false, ...(spec.plural && {plural: true}),
    display, provider: context.provider,
  }};
}

export function glossaryAt(source, context) {
  if (!context?.valid || !context.provider) return null;
  return parseGlossaryCommand(source, context);
}

function parsePrintCommand(source,noIndex) {
  const trimmed = source.trim();
  const start = source.length - source.trimStart().length;
  const text = source.slice(start);
  const name=/^\\print(noidx)?glossar(ies|y)(?![a-zA-Z@])/.exec(text);
  if(!name||Boolean(name[1])!==noIndex)return null;
  if(name[2]==='ies'){
    const rest=text.slice(name[0].length);
    if(!/^[ \t]*(?:%[^\r\n]*)?[\r\n]*$/.test(rest))return null;
    return {command:name[0], title:'Glossary', source:text.replace(/[\r\n]+$/,''), text:trimmed};
  }
  let cursor = name[0].length;
  if (text[cursor] === '*') return null;
  const spaced = trivia(text, cursor);
  let title = 'Glossary';
  let optionEnd = cursor;
  if (text[spaced] === '[') {
    const optionGroup = group(text, spaced, '[', ']');
    if (!optionGroup) return null;
    const assignments = parseTermAssignments(optionGroup.value);
    if (!assignments) return null;
    for (const {key, value} of assignments) {
      if (key !== 'title' || !value.trim()) return null;
      title = value.trim();
    }
    optionEnd = optionGroup.end;
  }
  const rest = text.slice(optionEnd);
  const tail = /^([ \t]*(?:%[^\r\n]*)?)[\r\n]*$/.exec(rest);
  if (!tail) return null;
  const end = optionEnd + (tail[1]?.length ?? 0);
  return {command: text.slice(0, optionEnd).trimEnd(), title, source: text.slice(0, end), text: trimmed};
}

function glossaryRows(context) {
  return [...context.indexedOrder.entries()]
    .filter(([id]) => context.entries.has(id))
    .sort((left, right) => context.sortUse
      ? left[1] - right[1]
      : (entrySortKey(context.entries.get(left[0])) < entrySortKey(context.entries.get(right[0])) ? -1
        : entrySortKey(context.entries.get(left[0])) > entrySortKey(context.entries.get(right[0])) ? 1 : 0))
    .map(([id]) => {
      const entry = context.entries.get(id);
      const forms = entryForms(entry);
      return {
        id, name: forms.name, description: forms.description,
        sortKey: entrySortKey(entry),
      };
    });
}

export function finalizeGlossaryLists(context) {
  if (!context?.valid || !context.provider) return;
  const rows = JSON.stringify(glossaryRows(context));
  for (const node of context.listNodes ?? []) node.attrs.rows = rows;
}

export function isGlossaryPrintSource(source, options) {
  const context = options?.glossary;
  if (!context?.valid || !context.provider || !context.declared) return null;
  if (context.externalContent) return null;
  if (options.engine && !isUnicodeLatex(options.engine)) return null;
  const parsed=parsePrintCommand(String(source??''),context.indexing==='noidx');
  if(!parsed)return null;
  return {type: 'glossaryList', attrs: {
    source: parsed.source, provider: context.provider, version: context.version,
    rows: JSON.stringify(glossaryRows(context)), heading: context.heading, title: parsed.title,
    numberList: !context.nonumberlist, postPunctuation: context.postPunctuation,
    indexing: context.indexing, toc: context.toc, environment: 'theglossary',
    externalToolExecuted: false,
  }};
}

export function glossaryContextSummary(context) {
  if (!context) return null;
  return {
    provider: context.provider ?? null, valid: Boolean(context.valid),
    version: context.version ?? null, diagnostics: [...(context.diagnostics ?? [])],
    entries: context.entries ? [...context.entries.keys()] : [],
    ...(context.provider ? {
      route: context.indexing, declared: context.declared,
      options: {
        sortUse: context.sortUse, nonumberlist: context.nonumberlist,
        xindy: context.xindy, toc: context.toc, section: context.sectionLevel,
      },
      postPunctuation: context.postPunctuation,
    } : {}),
  };
}
