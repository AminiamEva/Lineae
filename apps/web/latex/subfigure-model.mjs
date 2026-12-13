import {packageConfiguration, readOptionList} from './packages.mjs';
import {group, trivia} from './tblr.mjs';
import {sourceStructure} from './source-structure.mjs';
import {emptyFont, applyCaptionOption, captionMergedFonts} from './caption-model.mjs';

// Sub-figure declarations come from three mutually distinct packages. Their
// captions look similar but their counters, list entries and reference formats
// differ, so the implementation (not the environment spelling) owns the model.
const SUB_PACKAGES = new Set(['subcaption', 'subfig', 'subfigure']);

function unwrap(value) {
  const text = String(value ?? '').trim();
  if (text.startsWith('{') && text.endsWith('}')) {
    const inner = group(text, 0);
    if (inner && trivia(text, inner.end) === text.length) return inner.value.trim();
  }
  return text;
}

function bool(value, fallback = true) {
  if (value === null || value === undefined || value === '') return fallback;
  return !/^(?:false|no|off|0)$/i.test(String(value).trim());
}

function number(value) {
  const parsed = Number.parseInt(String(value ?? '').trim(), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

const SIZE_FONT = new Set(['scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large']);
const FONT_KEY = new Set(['up', 'it', 'sl', 'sc', 'md', 'bf', 'rm', 'sf', 'tt']);

function applyFontKey(target, key) {
  if (key === 'up') target.style = 'normal';
  else if (key === 'it') target.style = 'italic';
  else if (key === 'sl') target.style = 'oblique';
  else if (key === 'sc') target.style = 'small-caps';
  else if (key === 'md') target.weight = 'normal';
  else if (key === 'bf') target.weight = 'bold';
  else if (key === 'rm') target.family = 'roman';
  else if (key === 'sf') target.family = 'sans';
  else if (key === 'tt') target.family = 'mono';
}

function emptySubfigureConfig(implementation) {
  return {
    implementation, source: implementation, loads: [], rawDeclarations: [],
    captionIntegration: implementation !== 'subfigure',
    captionPackageLoaded: false, configName: null, configResolved: true,
    captionThreeOnly: false, subrefAliasStar: false,
    format: 'plain', justification: 'justified', singlelinecheck: true,
    labelsep: 'space', labelformat: 'parens',
    subrefformat: implementation === 'subfig' ? 'subsimple' : 'simple',
    listofformat: implementation === 'subfigure' ? 'subparens' : (implementation === 'subfig' ? 'subparens' : 'subparens'),
    listofindent: '3.8em', listofnumwidth: '2.5em',
    captionskip: implementation === 'subfigure' ? '10pt' : (implementation === 'subfig' ? '4pt' : '6pt'),
    farskip: implementation === 'subfigure' ? '10pt' : (implementation === 'subfig' ? '10pt' : null),
    nearskip: implementation === 'subfigure' ? '10pt' : (implementation === 'subfig' ? '0pt' : null),
    topadjust: '0pt', margin: implementation === 'subfigure' ? '10pt' : null,
    position: 'below', figurePosition: null, tablePosition: null,
    lofdepth: implementation === 'subfig' || implementation === 'subfigure' ? 1 : null,
    lotdepth: implementation === 'subfig' || implementation === 'subfigure' ? 1 : null,
    width: null, widthCss: null,
    font: emptyFont(), labelfont: emptyFont(), textfont: emptyFont(),
    opaqueOptions: [], diagnostics: [],
  };
}

function applyPackageDefaults(config) {
  const kind = config.implementation;
  if (kind === 'subcaption') {
    config.font.size = 'small';
    config.labelformat = 'parens';
    config.labelsep = 'space';
    config.captionskip = '6pt';
  } else if (kind === 'subfig') {
    config.font.size = 'footnotesize';
    config.labelformat = 'parens';
    config.labelsep = 'space';
    config.listofformat = 'subparens';
    config.subrefformat = 'subsimple';
  } else if (kind === 'subfigure') {
    config.font.size = 'footnotesize';
    config.format = 'plain';
    config.labelsep = 'space';
    config.listofformat = 'subparens';
    config.subrefformat = 'simple';
  }
  return config;
}

// altsf.cfg is shipped with subfig and is referenced by the corpus. Only its
// literal DeclareCaptionOption/ captionsetup declarations are modelled; an
// unknown config file stays unresolved instead of being guessed.
function applyAltsf(config) {
  config.configName = 'altsf';
  config.configResolved = true;
  // altsf.cfg only *defines* the legacy caption options; its executable
  // declaration is `\captionsetup[subfloat]{loose}` plus the \Subref alias.
  // Applying every option definition here would invent a last-option-wins
  // style that the file never selects.
  applyCaptionSetup(config, 'loose', 'subfloat');
  config.subrefAliasStar = true;
  return config;
}

function applySubfigureOption(config, option) {
  const key = String(option.key ?? '').toLowerCase();
  const value = option.value === null ? null : unwrap(option.value);
  const bare = option.value === null;
  if (bare && (key === 'normal' || key === 'default')) {
    config.format = key === 'normal' ? 'default' : 'default';
  } else if (bare && (key === 'isu' || key === 'hang')) config.format = 'hang';
  else if (bare && key === 'center') config.justification = 'centering';
  else if (bare && (key === 'anne' || key === 'centerlast')) config.justification = 'centerlast';
  else if (bare && key === 'centerfirst') config.justification = 'centerfirst';
  else if (bare && (key === 'justified' || key === 'normal')) config.justification = 'justified';
  else if (bare && key === 'centering') config.justification = 'centering';
  else if (bare && (key === 'raggedright' || key === 'flushleft')) config.justification = 'raggedright';
  else if (bare && (key === 'raggedleft' || key === 'flushright')) config.justification = 'raggedleft';
  else if (bare && key === 'nooneline') config.singlelinecheck = false;
  else if (bare && key === 'oneline') config.singlelinecheck = true;
  else if (SIZE_FONT.has(key) && bare) config.font.size = key;
  else if (FONT_KEY.has(key) && bare) applyFontKey(config.labelfont, key);
  else if (FONT_KEY.has(key.toLowerCase()) && key === key.toUpperCase() && bare)
    applyFontKey(config.textfont, key.toLowerCase());
  else if (bare && (key === 'figtopcap' || key === 'figtopcap')) config.figurePosition = 'above';
  else if (bare && key === 'figbotcap') config.figurePosition = 'below';
  else if (bare && key === 'tabtopcap') config.tablePosition = 'above';
  else if (bare && key === 'tabbotcap') config.tablePosition = 'below';
  else if (bare && (key === 'figtopcapsub' || key === 'figtopcapsub')) config.figurePosition = 'above';
  else if (bare && (key === 'loose' || key === 'tight')) {
    if (key === 'loose') {
      config.farskip = '10pt'; config.nearskip = '10pt'; config.topadjust = '0pt';
      config.captionskip = '10pt'; config.margin = '10pt';
    } else {
      config.farskip = '5pt'; config.nearskip = '5pt'; config.topadjust = '0pt';
      config.captionskip = '3pt'; config.margin = '0pt';
    }
  } else if (key === 'captionskip' || key === 'capskip') {
    config.captionskip = value ?? '4pt';
  } else if (key === 'farskip') config.farskip = value ?? '10pt';
  else if (key === 'nearskip') config.nearskip = value ?? '0pt';
  else if (key === 'topadjust') config.topadjust = value ?? '0pt';
  else if (key === 'margin') config.margin = value ?? '0pt';
  else if (key === 'lofdepth') config.lofdepth = value === null ? 2 : number(value);
  else if (key === 'lotdepth') config.lotdepth = value === null ? 2 : number(value);
  else if (key === 'listofformat') config.listofformat = value ?? 'subparens';
  else if (key === 'subrefformat') config.subrefformat = value ?? 'simple';
  else if (key === 'listofindent') config.listofindent = value ?? '3.8em';
  else if (key === 'listofnumwidth') config.listofnumwidth = value ?? '2.5em';
  else if (key === 'position') {
    config.position = value === 'top' ? 'above' : value === 'bottom' ? 'below' : value;
    if (config.kind === 'table') config.tablePosition = config.position;
    else config.figurePosition = config.position;
  } else if (key === 'figureposition') config.figurePosition = value === 'top' ? 'above' : value;
  else if (key === 'tableposition') config.tablePosition = value === 'top' ? 'above' : value;
  else if (key === 'list') { /* list inclusion is source-preserved, not a layout value */ }
  else applyCaptionOption(config, option);
  return config;
}

function applyOldSubfigureOption(config, option) {
  const key = String(option.key ?? '').toLowerCase();
  const value = option.value === null ? null : unwrap(option.value);
  if (key === 'hang' || key === 'isu') config.format = 'hang';
  else if (key === 'center') config.justification = 'centering';
  else if (key === 'centerlast' || key === 'anne') config.justification = 'centerlast';
  else if (key === 'nooneline') config.singlelinecheck = false;
  else if (key === 'raggedright') config.justification = 'raggedright';
  else if (key === 'normal') {
    config.format = 'plain'; config.justification = 'justified';
    config.singlelinecheck = true;
  } else if (SIZE_FONT.has(key)) config.font.size = key;
  else if (FONT_KEY.has(key)) applyFontKey(config.labelfont, key);
  else if (FONT_KEY.has(key.toLowerCase()) && key === key.toUpperCase()) applyFontKey(config.textfont, key.toLowerCase());
  else if (key === 'figtopcap' || key === 'figtopcap'.toUpperCase()) config.figurePosition = 'above';
  else if (key === 'figbotcap' || key === 'figbotcap'.toUpperCase()) config.figurePosition = 'below';
  else if (key === 'tabtopcap' || key === 'tabtopcap'.toUpperCase()) config.tablePosition = 'above';
  else if (key === 'tabbotcap' || key === 'tabbotcap'.toUpperCase()) config.tablePosition = 'below';
  else if (key === 'loose') {
    config.captionskip = '10pt'; config.farskip = '10pt'; config.nearskip = '10pt';
    config.margin = '10pt';
  } else if (key === 'tight') {
    config.captionskip = '0pt'; config.farskip = '5pt'; config.nearskip = '5pt';
    config.margin = '0pt';
  } else if (key === 'rm' || key === 'sf' || key === 'tt') {
    applyFontKey(config.labelfont, key);
  } else if (value === null && key) config.opaqueOptions.push(option.raw);
  return config;
}

// Read literal `\captionsetup[sub...]{...}` declarations in the preamble. A
// declaration whose setup argument cannot be balanced stays Raw/unresolved.
function readCaptionSetups(preamble) {
  const text = String(preamble ?? '');
  const setups = [];
  for (const token of sourceStructure(text)) {
    if (token.kind !== 'command' || token.value !== '\\captionsetup') continue;
    let cursor = trivia(text, token.end);
    let scope = null;
    if (text[cursor] === '[') {
      const option = group(text, cursor, '[', ']');
      if (!option) return null;
      scope = option.value.trim();
      cursor = trivia(text, option.end);
    }
    if (text[cursor] !== '{') continue;
    const body = group(text, cursor);
    if (!body) return null;
    setups.push({scope, raw: body.value, from: token.index, to: body.end});
  }
  return setups;
}

function applyCaptionSetup(config, raw, scope) {
  const names = scope === null ? ['sub', 'subfloat', 'subfigure', 'subtable'] : [scope];
  if (!names.some(name => name === 'sub' || name === 'subfloat' || name === 'subfigure' || name === 'subtable')) return;
  for (const option of readOptionList(raw)) {
    if (!option.semantic) continue;
    if (config.implementation === 'subfigure') applyOldSubfigureOption(config, option);
    else applySubfigureOption(config, option);
  }
}

const DEFAULTS = {
  subcaption: () => applyPackageDefaults(emptySubfigureConfig('subcaption')),
  subfig: () => applyPackageDefaults(emptySubfigureConfig('subfig')),
  subfigure: () => applyPackageDefaults(emptySubfigureConfig('subfigure')),
};

export function subfigureConfiguration(preamble = '') {
  const configuration = packageConfiguration(preamble, {engine: 'xelatex'});
  const loads = configuration.packages
    .filter(entry => SUB_PACKAGES.has(entry.name))
    .sort((a, b) => a.from - b.from);
  const chosen = loads[0] ?? null;
  const config = chosen ? DEFAULTS[chosen.name]() : emptySubfigureConfig(null);
  config.captionPackageLoaded = configuration.packages.some(entry => entry.name === 'caption');
  config.loads = loads.map(entry => ({
    name: entry.name, optionsRaw: entry.optionsRaw,
    options: entry.options.map(option => option.semantic),
  }));
  config.rawDeclarations = loads.map(entry =>
    String(preamble).slice(entry.from, entry.to));

  const setups = readCaptionSetups(preamble);
  if (setups === null) config.configResolved = false;
  if (chosen) {
    for (const load of chosen.loads) {
      for (const option of load.options) {
        if (!option.semantic) continue;
        const key = String(option.key ?? '').toLowerCase();
        const value = option.value === null ? null : unwrap(option.value);
        if (key === 'caption') {
          config.captionIntegration = bool(value, true);
          config.captionThreeOnly = !config.captionIntegration;
        } else if (key === 'config' && chosen.name === 'subfig') {
          const name = (value || 'subfig').trim();
          if (name === 'altsf') applyAltsf(config);
          else if (name === 'subfig') { /* the installed default configuration */ }
          else { config.configName = name; config.configResolved = false; config.opaqueOptions.push(option.raw); }
        } else if (chosen.name === 'subfigure') applyOldSubfigureOption(config, option);
        else applySubfigureOption(config, option);
      }
    }
  }
  if (setups) for (const setup of setups) applyCaptionSetup(config, setup.raw, setup.scope);
  config.fonts = captionMergedFonts(config);
  config.opaque = config.opaqueOptions.length > 0 || !config.configResolved;
  return config;
}

// The displayed sub-label: subcaption/subfig use \alph, the legacy subfigure
// package's \thesubfigure already contains the parentheses.
export function subfigureLabel(config, letter, {list = false} = {}) {
  const format = String(list ? config?.listofformat : config?.labelformat ?? 'parens').toLowerCase();
  const text = String(letter ?? '');
  if (format === 'parens' || format === 'subparens' || (config?.implementation === 'subfigure' && !list)) {
    if (text.startsWith('(')) return text;
    return '(' + text + ')';
  }
  if (format === 'subsimple' || format === 'simple' || format === 'empty') return format === 'empty' ? '' : text;
  return text;
}

// \subref output. subfig's unstarred \subref reads the label's list format
// (default subparens), while subcaption's \subref reads the plain sub number;
// legacy subfigure stores the parenthesised label directly.
export function subfigureSubref(config, letter) {
  const text = String(letter ?? '');
  if (config?.implementation === 'subfigure') return text.startsWith('(') ? text : '(' + text + ')';
  if (config?.implementation === 'subfig') {
    return subfigureLabel(config, text, {list: true});
  }
  return text;
}

export function subfigureCaptionConfig(config, kind = 'figure') {
  const position = String(kind).toLowerCase() === 'table'
    ? config.tablePosition ?? config.position : config.figurePosition ?? config.position;
  return {...config, position: position === 'top' ? 'above' : position};
}

// Balanced parser for the three declaration spellings. This is used by the
// importer for subfigure environments and by the tests for the command forms;
// no global regular expression crosses an environment boundary.
export function parseSubfigureDeclarations(source, {implementation = 'subcaption'} = {}) {
  const text = String(source ?? '');
  const tokens = [...sourceStructure(text)];
  if (tokens.some(token => token.kind === 'invalid')) return null;
  const entries = [];
  const readOptional = (source, index) => {
    if (source[index] !== '[') return null;
    const parsed = group(source, index, '[', ']');
    return parsed ? {value: parsed.value, from: index, to: parsed.end} : null;
  };
  // \caption[short]{long} and \label{key}: one optional list/title then one
  // required argument. \subfloat[list][caption]{body} has the opposite shape;
  // keep the two grammars separate so the short title never becomes the body.
  const readCommand = (source, index, command, shape = 'two-option') => {
    if (!source.startsWith(command, index)) return null;
    let cursor = trivia(source, index + command.length);
    const first = readOptional(source, cursor);
    let second = null;
    if (first) { cursor = trivia(source, first.to); second = readOptional(source, cursor); }
    if (second) cursor = trivia(source, second.to);
    if (source[cursor] !== '{') return null;
    const body = group(source, cursor);
    if (!body) return null;
    const listEntry = first?.value ?? null;
    if (shape === 'caption') {
      return {
        caption: body.value, listEntry, body: body.value, from: index, to: body.end,
        bodyRange: {from: cursor + 1, to: body.end - 1},
        captionRange: {from: first?.from ?? index, to: body.end},
        listRange: first ? {from: first.from, to: first.to} : null,
      };
    }
    return {
      caption: second ? second.value : listEntry, listEntry, body: body.value,
      from: index, to: body.end,
      bodyRange: {from: cursor + 1, to: body.end - 1},
      captionRange: second ? {from: second.from, to: cursor} : first ? {from: first.from, to: first.to} : null,
      listRange: first ? {from: first.from, to: first.to} : null,
    };
  };
  for (const token of tokens) {
    if (token.index < (entries.at(-1)?.to ?? -1)) continue;
    if (token.topLevel && token.kind === 'begin') {
      const match = /^\\begin\{(subfigure|subtable)\}$/.exec(token.value);
      if (match) {
        let cursor = trivia(text, token.end);
        const pos = readOptional(text, cursor);
        if (pos) cursor = trivia(text, pos.to);
        if (text[cursor] !== '{') continue;
        const width = group(text, cursor);
        if (!width) continue;
        const openEnd = width.end;
        const close = /\\end\{(?:subfigure|subtable)\}/g;
        let depth = 1, end = null;
        for (const inner of tokens) {
          if (inner.index < openEnd) continue;
          if (inner.kind === 'begin' && /^\\begin\{(?:subfigure|subtable)\}$/.test(inner.value)) depth++;
          else if (inner.kind === 'end' && /^\\end\{(?:subfigure|subtable)\}$/.test(inner.value) && --depth === 0) { end = inner; break; }
        }
        if (!end) continue;
        const body = text.slice(openEnd, end.index);
        const bodyToken = [...sourceStructure(body)].find(item => item.topLevel && (item.value === '\\caption' || item.value === '\\subcaption'));
        let caption = null, listEntry = null, label = null, captionFrom = null;
        if (bodyToken) {
          const parsed = readCommand(body, bodyToken.index, bodyToken.value, 'caption');
          if (parsed) {
            caption = parsed.caption; listEntry = parsed.listEntry;
            captionFrom = bodyToken.index;
          }
        }
        const labelToken = [...sourceStructure(body)].find(item => item.topLevel && item.value === '\\label');
        if (labelToken) {
          const parsed = readCommand(body, labelToken.index, '\\label', 'caption');
          if (parsed) label = parsed.body;
        }
        entries.push({kind: match[1], pos: pos?.value ?? null, width: width.value,
          body, from: token.index, to: end.end, caption, listEntry, label,
          captionFrom, captionPosition: captionFrom !== null && captionFrom < 0 ? 'above' : 'below'});
        continue;
      }
    }
    if (token.topLevel && token.kind === 'command') {
      if (implementation === 'subfig' && token.value === '\\subfloat') {
        const parsed = readCommand(text, token.index, '\\subfloat');
        if (parsed) entries.push({kind: 'subfloat', ...parsed, body: parsed.body,
          caption: parsed.caption, listEntry: parsed.listEntry});
      } else if (implementation === 'subfigure' && token.value === '\\subfigure') {
        const parsed = readCommand(text, token.index, '\\subfigure');
        if (parsed) entries.push({kind: 'subfigure', ...parsed});
      } else if ((implementation === 'subfig' || implementation === 'subfigure') && token.value === '\\subtable') {
        const parsed = readCommand(text, token.index, '\\subtable');
        if (parsed) entries.push({kind: 'subtable', ...parsed});
      }
    }
  }
  return entries;
}
