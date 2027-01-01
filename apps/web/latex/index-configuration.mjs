import {referencePackageConfiguration,readOptionList} from './packages.mjs';
import {groupEnd,sourceStructure,staticCommands} from './source-structure.mjs';

// Index configuration is static analysis only: it reads the provider package,
// its declared indexes and whether imakeidx was asked to run a tool itself.
// It never runs makeindex/xindy and never claims sorted or paginated output.
const IMAKEIDX_OPTIONS = new Set(['xindy', 'texindy', 'truexindy', 'makeindex',
  'noautomatic', 'nonewpage', 'splitindex', 'original', 'quiet']);

function skipIndexTrivia(source, index) {
  const trivia = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex = index;
  trivia.exec(source);
  return trivia.lastIndex;
}

function indexBraceGroup(source, index) {
  if (source[index] !== '{') return null;
  const end = groupEnd(source, index);
  return end < 0 ? null : {value: source.slice(index + 1, end - 1), end};
}

function unbracedOptionValue(value) {
  const text = String(value ?? '').trim();
  if (text.startsWith('{') && groupEnd(text, 0) === text.length) return text.slice(1, -1).trim();
  return text;
}

function parseIndexDeclarations(preamble) {
  const source = String(preamble ?? '');
  const records = [];
  let malformed = null;
  // Ignore an inactive declaration even if its owning package is loaded.
  const branchValue = name => name==='\\iftrue' ? true : name==='\\iffalse' ? false : undefined;
  const active = source.includes('\\if') ? new Set(Array.from(staticCommands(source,{branchValue}),t=>t.index)) : null;
  for (const token of sourceStructure(source)) {
    if (token.kind === 'invalid') { malformed = 'Invalid index declaration source.'; break; }
    if (token.kind === 'begin' && token.topLevel && token.value === '\\begin{document}') break;
    if (token.kind !== 'command' || !token.topLevel) continue;
    if (token.value !== '\\makeindex' && token.value !== '\\newindex' &&
        token.value !== '\\renewindex') continue;
    if (active && !active.has(token.index)) continue;
    const command = token.value.slice(1);
    let cursor = skipIndexTrivia(source, token.end), raw = source.slice(token.index, token.end);
    let options = null;
    if (command === 'makeindex' && source[cursor] === '[') {
      const end = groupEnd(source, cursor);
      if (end < 0) { malformed = 'Unterminated makeindex options.'; break; }
      options = readOptionList(source.slice(cursor + 1, end - 1));
      raw = source.slice(token.index, end);
      cursor = skipIndexTrivia(source, end);
    }
    const args = [];
    for (let count = 0; count < 4; count += 1) {
      const argument = indexBraceGroup(source, cursor);
      if (!argument) break;
      args.push(argument.value);
      cursor = skipIndexTrivia(source, argument.end);
      raw = source.slice(token.index, argument.end);
    }
    if (command !== 'makeindex' && args.length !== 4) {
      malformed = command + ' needs four literal arguments.';
      break;
    }
    records.push({command, raw, args, options});
  }
  return {records, malformed};
}

export function indexConfiguration(preamble = '') {
  const source = String(preamble ?? '');
  const packageView = referencePackageConfiguration(source, {engine: 'xelatex'});
  const providers = packageView.providers.filter(provider => provider.role === 'index');
  const parsed = parseIndexDeclarations(source);
  const provider = providers.length === 1 ? providers[0] : null;
  const unsupported = reason => ({
    engine: 'xelatex', documentClass: packageView.documentClass,
    provider: provider?.name ?? null, providers: providers.map(item => item.name),
    supported: false, reason,
    automatic: false, declarations: parsed.records,
    indexes: [],
    externalTool: {program: null, executed: false, sorted: false, paginated: false},
  });
  if (providers.length === 0) return unsupported('No index package is loaded.');
  if (providers.length > 1) return unsupported('Multiple index packages are loaded; ownership is ambiguous.');
  if (provider.placeholder || provider.opaque || !provider.executable) {
    return unsupported('The index package declaration is a placeholder or opaque.');
  }
  const packageOptions = (provider.options ?? []).map(option =>
    String(option.semantic ?? option.key ?? '').toLowerCase());
  if (provider.name === 'makeidx' || provider.name === 'index') {
    if (packageOptions.length) return unsupported('The ' + provider.name + ' package takes no options.');
  } else if (provider.name === 'imakeidx') {
    const invalid = (provider.options ?? []).some(option => {
      const key = String(option.key ?? option.semantic ?? '').toLowerCase();
      const semantic = option.semantic == null ? key : String(option.semantic).toLowerCase();
      return option.value != null || !IMAKEIDX_OPTIONS.has(key) || !IMAKEIDX_OPTIONS.has(semantic);
    });
    if (invalid) return unsupported('Unknown imakeidx package option.');
  } else return unsupported('Unsupported index provider.');
  if (parsed.malformed) return unsupported(parsed.malformed);
  if (provider.name === 'makeidx' && parsed.records.some(record =>
    record.command !== 'makeindex' || record.options?.length)) {
    return unsupported('makeidx accepts only plain \\makeindex.');
  }
  const indexes = [];
  for (const record of parsed.records) {
    if (record.command === 'makeindex') {
      if (record.options?.length && provider.name !== 'imakeidx') {
        return unsupported('Only imakeidx accepts makeindex options.');
      }
      const get = key => record.options?.find(option =>
        String(option.key ?? '').toLowerCase() === key)?.value ?? null;
      const name = unbracedOptionValue(get('name')) || 'default';
      const title = unbracedOptionValue(get('title')) || 'Index';
      indexes.push({name, inputExtension: 'idx', outputExtension: 'ind', title,
        declaration: record.raw});
    } else {
      if (provider.name === 'makeidx') return unsupported('makeidx does not define \\newindex.');
      indexes.push({
        name: record.args[0].trim(), inputExtension: record.args[1].trim(),
        outputExtension: record.args[2].trim(), title: record.args[3].trim(),
        declaration: record.raw,
      });
    }
  }
  const automatic = provider.name === 'imakeidx' && !packageOptions.includes('noautomatic');
  const xindy = provider.name === 'imakeidx' &&
    packageOptions.some(option => ['xindy', 'texindy', 'truexindy'].includes(option));
  return {
    engine: 'xelatex', documentClass: packageView.documentClass,
    provider: provider.name, providers: [provider.name], supported: true,
    automatic, declarations: parsed.records, indexes,
    externalTool: {
      program: xindy ? 'xindy' : 'makeindex',
      executed: false, sorted: false, paginated: false,
    },
  };
}

// Declaration parsing only depends on the preamble. Inline index writes and
// print targets share the same provider and named-index checks.
let indexPreamble,indexConfig;
export function indexTarget(preamble,name){
  if(indexPreamble!==preamble){
    indexConfig=indexConfiguration(preamble);
    indexPreamble=preamble;
  }
  if(!indexConfig?.supported)return;
  const matches=indexConfig.indexes.filter(item=>item.name===name);
  if(matches.length===1&&!/[\\{}%#$&^_~]/.test(matches[0].title))
    return {provider:indexConfig.provider,title:matches[0].title};
}
