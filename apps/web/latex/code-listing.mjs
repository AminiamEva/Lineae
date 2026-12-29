import {groupEnd, literalEnvironmentClose, skipTrivia, staticCommands} from './source-structure.mjs';
import {
  parseListingField, parseListingOptionFields, parseLanguageText, resolveListingProfile,
} from './listings.mjs';
import {fancyvrbEnvironmentDescriptor, directWrapperEnvironmentDescriptor} from './environment-definitions.mjs';
import {FANCYVRB_ENVIRONMENTS, resolveFancyvrbProfile} from './fancyvrb.mjs';

const languageName = /^[A-Za-z0-9+_.#-]+$/;

function legacyLanguageFields(fields) {
  let index = -1, language = null;
  for (const [fieldIndex, field] of fields.entries()) {
    if (!/^\s*language\s*(?:=|$)/.test(field.raw)) continue;
    const match = /^\s*language\s*=\s*([A-Za-z0-9+_-]+)\s*$/.exec(field.raw);
    if (!match || index >= 0) return {index: -1, language: null, valid: false};
    language = match[1];
    index = fieldIndex;
  }
  return {index, language, valid: true};
}

function directLanguage(fields) {
  let language = null, dialect = null, index = -1;
  for (const [fieldIndex, field] of fields.entries()) {
    if (field.key !== 'language' || !field.hasValue) continue;
    const parsed = parseLanguageText(field.valueRaw);
    if (!parsed) continue;
    language = parsed.name;
    dialect = parsed.dialect;
    index = fieldIndex;
  }
  return {language, dialect, index};
}

export {listingsConfiguration} from './listings.mjs';
export {fancyvrbConfiguration, layoutFancyvrbLineBoxes} from './fancyvrb.mjs';

// Only project literal presentation keys. Keep all source lines visible while
// editing, even if a native filter, TeX escape or lexer changes the final PDF.
export function mintedLayout(preamble, minted) {
  const global = [], scoped = [];
  if (preamble.includes('\\setminted')) {
    for (const token of staticCommands(preamble)) {
      if (token.value !== '\\setminted') continue;
      let at = skipTrivia(preamble, token.end);
      let target = global;
      if (preamble[at] === '[') {
        const end = groupEnd(preamble, at);
        if (end < 0 || preamble.slice(at + 1, end - 1).trim() !== minted.language) continue;
        target = scoped;
        at = skipTrivia(preamble, end);
      }
      if (preamble[at] !== '{') continue;
      const end = groupEnd(preamble, at);
      if (end > 0) target.push(...(parseListingOptionFields(preamble, at + 1, end - 1) ?? []));
    }
  }
  const layout = {numbers:'none', firstnumber:1, stepnumber:1, tabsize:8, breaklines:false, frame:'none'};
  for (const {key,valueRaw} of [...global,...scoped,...minted.optionFields]) {
    const v = valueRaw?.trim().replace(/^\{([^{}]*)\}$/,'$1') ?? 'true';
    if (key === 'numbers' && /^(left|right|none)$/.test(v)) layout.numbers = v;
    if (key === 'linenos') layout.numbers = v === 'true' ? 'left' : 'none';
    if (key === 'breaklines') layout.breaklines = v === 'true';
    if (key === 'frame' && /^(none|single|lines|topline|bottomline|leftline)$/.test(v)) layout.frame = v;
    if (['tabsize','firstnumber','stepnumber'].includes(key) && /^\d{1,9}$/.test(v) &&
        (Number(v)>0 || key==='firstnumber') && (key!=='tabsize'||Number(v)<=32)) layout[key] = Number(v);
  }
  return layout;
}

export function codeListing(source, options = {}) {
  const open = /^\s*\\begin\{([^{}\r\n]+)\}[ \t]*/.exec(source);
  if (!open) return null;
  const environment = open[1], optionsAt = open[0].length;
  const suppliedProfile = options.profile ?? null;
  const wrapper = options.environmentDefinitions
    ? directWrapperEnvironmentDescriptor(environment, options.environmentDefinitions)
    : suppliedProfile?.wrapper ? {
        kind: suppliedProfile.kind === 'verbatim' ? 'verbatim-wrapper' : 'listings-wrapper',
        environment,
        provider: suppliedProfile.provider ?? suppliedProfile.wrapper.provider,
        parameters: suppliedProfile.parameters ?? suppliedProfile.wrapper.parameters,
        wrapper: suppliedProfile.wrapper,
        defaultFields: suppliedProfile.wrapperDefaults ?? [
          'style=' + suppliedProfile.wrapper.styleName, 'basicstyle=\\ttfamily\\small'],
      } : null;
  if (wrapper && wrapper.kind !== 'verbatim-wrapper' && wrapper.kind !== 'listings-wrapper') return null;
  const wrapperVerbatim = wrapper?.kind === 'verbatim-wrapper';
  const wrapperListings = wrapper?.kind === 'listings-wrapper';
  const minted = environment === 'minted';
  const standard = environment === 'lstlisting' || environment === 'minted' ||
    environment === 'verbatim' || environment === 'verbatim*' ||
    wrapperVerbatim || wrapperListings;
  const builtinFancy = FANCYVRB_ENVIRONMENTS.has(environment);
  const descriptor = options.environmentDefinitions
    ? fancyvrbEnvironmentDescriptor(environment, options.environmentDefinitions) : null;
  const fancy = builtinFancy || descriptor?.kind === 'fancyvrb';
  if (!standard && !fancy) return null;
  const verbatim = environment === 'verbatim' || environment === 'verbatim*';
  const star = environment === 'verbatim*';
  let end = minted ? skipTrivia(source, optionsAt) : optionsAt, optionFields = [], fields = [];
  let language = null, dialect = null, languageIndex = -1, legacy = {index: -1, language: null, valid: true};
  if ((environment === 'lstlisting' || minted || fancy || wrapperListings) && source[end] === '[') {
    const optionStart = end;
    end = groupEnd(source, end);
    if (end < 0) return null;
    optionFields = parseListingOptionFields(source, optionStart + 1, end - 1);
    if (!optionFields) return null;
    fields = optionFields.map(field => field.raw);
    if (environment === 'lstlisting') {
      legacy = legacyLanguageFields(optionFields);
      const direct = directLanguage(optionFields);
      language = direct.language;
      dialect = direct.dialect;
      languageIndex = direct.index;
    }
  }
  let languageFrom;
  if (minted) {
    const start = skipTrivia(source, end);
    const bound = source[start] === '{' ? groupEnd(source, start) : -1;
    if (bound < 0) return null;
    languageFrom = start + 1;
    language = source.slice(languageFrom, bound - 1);
    if (!languageName.test(language)) return null;
    end = bound;
  }
  const lineEnd = (minted ? /^[ \t]*(?:%[^\r\n]*)?(\r\n|\r|\n)/ : /^[ \t]*(\r\n|\r|\n)/).exec(source.slice(end));
  if (!lineEnd) return null;
  const from = end + lineEnd[0].length;
  const literalTable = options.environmentDefinitions?.literalEnvironments;
  const close = literalEnvironmentClose(source, environment, from, false, literalTable) ??
    literalEnvironmentClose(source, environment, from);
  if (!close || close.unbounded || source.slice(close.end).trim()) return null;
  const compact = close.index === from;
  const to = compact ? from : close.index - (source.slice(close.index - 2, close.index) === '\r\n' ? 2 : 1);
  const listing = {environment, language, dialect, languageIndex, languageFrom, fields, optionFields,
    optionsAt, end, from, to, compact, eol:lineEnd[1],
    legacyLanguage: legacy.language, legacyValid: legacy.valid,
    ...(wrapper && {wrapper: wrapper.wrapper}),
    ...(wrapperListings && {wrapperFields: wrapper.defaultFields}),
    profile: verbatim ? {kind:'verbatim', star, visibleSpaces:star} : null};
  if (wrapperVerbatim) {
    listing.profile = suppliedProfile ?? {
      kind: 'verbatim', star: false, visibleSpaces: false,
      environment, wrapper: wrapper.wrapper, provider: wrapper.provider,
      parameters: wrapper.parameters,
    };
    listing.structured = true;
    listing.caption = null;
    listing.shortCaption = null;
    listing.label = null;
    listing.language = null;
    listing.dialect = null;
    listing.unsupported = [];
    listing.diagnostics = [];
  } else if (fancy) {
    const preamble = options.preamble ?? options.environmentDefinitions?.preamble ?? '';
    const synthetic = builtinFancy && !descriptor &&
      /\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^}]*\bfancyvrb\b/.test(preamble)
      ? {kind: 'fancyvrb', baseType: environment.replace(/\*$/, ''),
        star: environment.endsWith('*'), defaultsRaw: '',
        provider: {kind: 'package', package: 'fancyvrb'}}
      : descriptor;
    listing.profile = resolveFancyvrbProfile({...listing, source}, {
      preamble,
      environmentDefinitions: options.environmentDefinitions,
      colors: options.colors,
      configuration: options.fancyvrbConfiguration ?? options.configuration,
      descriptor: synthetic,
    });
    listing.structured = listing.profile.structured;
    listing.caption = null;
    listing.shortCaption = null;
    listing.label = null;
    listing.language = null;
    listing.dialect = null;
    listing.unsupported = listing.profile.unsupported;
    listing.diagnostics = listing.profile.diagnostics ?? [];
  } else if (!verbatim && !minted) {
    listing.profile = suppliedProfile?.kind === 'lstlisting' ? suppliedProfile
      : resolveListingProfile({...listing, source}, {
        preamble: options.preamble ?? options.environmentDefinitions?.preamble ?? '',
        environmentDefinitions: options.environmentDefinitions,
        colors: options.colors,
        fontSizes: options.fontSizes,
        upquote: options.upquote,
        configuration: options.configuration,
      });
    listing.structured = listing.profile.structured;
    listing.caption = listing.profile.caption;
    listing.shortCaption = listing.profile.shortCaption;
    listing.label = listing.profile.label;
    listing.dialect = listing.profile.dialect ?? listing.dialect;
    if (listing.profile.language) listing.language = listing.profile.language;
    listing.unsupported = listing.profile.unsupported;
    listing.diagnostics = listing.profile.diagnostics ?? [];
  } else {
    listing.structured = true;
    listing.caption = null;
    listing.shortCaption = null;
    listing.label = null;
    listing.unsupported = [];
    listing.diagnostics = [];
  }
  return listing;
}

function keyOf(field) {
  return parseListingField(field, 0).key;
}
function fieldValuePatch(field, nextValue, forceBraces = false) {
  const parsed = parseListingField(field, 0);
  const valueRaw = parsed.valueRaw ?? '';
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(valueRaw);
  const leading = match?.[1] ?? '';
  const core = match?.[2] ?? valueRaw;
  const trailing = match?.[3] ?? '';
  const wrapped = core.startsWith('{') && groupEnd(core, 0) === core.length;
  if(parsed.key==='caption'){
    // Only the long title belongs to this edit. Leave optional short titles,
    // nested wrappers and their original whitespace in place.
    let start=0,end=core.length,short=false;
    while(start<end){
      if(core[start]==='{'&&groupEnd(core,start)===end){
        start=skipTrivia(core,start+1);
        end=core.slice(0,end-1).trimEnd().length;
      }else if(!short&&core[start]==='['&&groupEnd(core,start)>0){
        start=skipTrivia(core,groupEnd(core,start));
        short=true;
      }else break;
    }
    if(short&&start<end)return field.slice(0,field.length-valueRaw.length)+leading+
      core.slice(0,start)+nextValue+core.slice(end)+trailing;
  }
  const needsBraces = forceBraces || /[,[\]={}]/.test(nextValue) || /^\s|\s$/.test(nextValue);
  const nextCore = wrapped || needsBraces ? '{' + nextValue + '}' : nextValue;
  const prefix = field.slice(0, field.length - valueRaw.length);
  return prefix + leading + nextCore + trailing;
}
function replaceLanguageField(field, language, dialect = null, forceDialectBraces = false) {
  const parsed = parseListingField(field, 0);
  const valueRaw = parsed.valueRaw ?? '';
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(valueRaw);
  const leading = match?.[1] ?? '';
  const core = match?.[2] ?? valueRaw;
  const trailing = match?.[3] ?? '';
  const wrapped = core.startsWith('{') && groupEnd(core, 0) === core.length;
  const inner = dialect ? '[' + dialect + ']' + language : language;
  const nextCore = wrapped || (dialect && forceDialectBraces) ? '{' + inner + '}' : inner;
  const prefix = field.slice(0, field.length - valueRaw.length);
  return prefix + leading + nextCore + trailing;
}
export function serializeListing(source, listing, language, body, attributes = null) {
  const {optionsAt, end, from, to, compact, eol, languageIndex} = listing;
  let options = source.slice(optionsAt, end);
  const fields = (listing.fields ?? []).slice();
  let changed = false;
  const cleanEmpty = () => {
    if (!fields.join('').trim()) fields.length = 0;
  };
  const originalLanguage = attributes && Object.hasOwn(attributes, 'originalLanguage')
    ? attributes.originalLanguage : listing.language;
  const originalDialect = attributes && Object.hasOwn(attributes, 'originalDialect')
    ? attributes.originalDialect : listing.dialect;
  const requestedDialect = attributes && Object.hasOwn(attributes, 'dialect')
    ? attributes.dialect : undefined;
  const dialectChanged = requestedDialect !== undefined &&
    String(requestedDialect ?? '') !== String(originalDialect ?? '');
  const languageChanged = language !== originalLanguage;
  const languageEditable = listing.environment === 'lstlisting' ||
    listing.wrapper?.kind === 'listings';
  if (languageEditable && (languageChanged || dialectChanged) &&
      (!language || /^[A-Za-z0-9+_-]+$/.test(language))) {
    const languageFields = fields.flatMap((field, index) => keyOf(field) === 'language' ? [index] : []);
    const targetLanguage = languageChanged ? language : (language ?? originalLanguage);
    if (targetLanguage == null) {
      if (languageFields.length) {
        for (const index of languageFields.reverse()) fields.splice(index, 1);
        changed = true;
      }
    } else if (/^[A-Za-z0-9+_-]+$/.test(targetLanguage)) {
      const targetDialect = dialectChanged
        ? (requestedDialect || null)
        : (languageChanged && language !== originalLanguage ? null : originalDialect);
      if (languageFields.length) {
        const target = languageFields.at(-1);
        fields[target] = replaceLanguageField(fields[target], targetLanguage, targetDialect || null,
          dialectChanged);
      } else {
        cleanEmpty();
        fields.push('language=' + (targetDialect
          ? '{[' + targetDialect + ']' + targetLanguage + '}'
          : targetLanguage));
      }
      changed = true;
    }
  }
  const mintedLanguage = listing.environment === 'minted' && language &&
    language !== originalLanguage && languageName.test(language) ? language : null;
  if (attributes) {
    const originalCaption = Object.hasOwn(attributes, 'originalCaption')
      ? attributes.originalCaption : listing.caption;
    const originalLabel = Object.hasOwn(attributes, 'originalLabel')
      ? attributes.originalLabel : listing.label;
    const patchKey = (key, original, next) => {
      if (next === undefined || next === original) return;
      const indices = fields.flatMap((field, index) => keyOf(field) === key ? [index] : []);
      if (next == null) {
        if (!indices.length) return;
        for (const index of indices.reverse()) fields.splice(index, 1);
      } else if (indices.length) {
        fields[indices.at(-1)] = fieldValuePatch(fields[indices.at(-1)], String(next), key === 'caption' || key === 'label');
      } else {
        cleanEmpty();
        fields.push(key + '={' + String(next) + '}');
      }
      changed = true;
    };
    patchKey('caption', originalCaption, attributes.caption);
    patchKey('label', originalLabel, attributes.label);
  }
  if (mintedLanguage) options = source.slice(optionsAt, listing.languageFrom) + mintedLanguage + '}';
  else if (changed) options = fields.length ? '[' + fields.join(',') + ']' : '';
  return source.slice(0, optionsAt) + options + source.slice(end, from) + body +
    (compact && body ? eol : '') + source.slice(to) + eol + eol;
}
