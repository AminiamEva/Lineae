import {sourceStructure} from './source-structure.mjs';
import {paperDeclarations} from './paper-declarations.mjs';
import {group, trivia} from './tblr.mjs';
import {packageConfiguration, readOptionList} from './packages.mjs';
import {colorContext, texColor, colorHex} from './colors.mjs';

// One shared caption model for figures and table floats. The model keeps the
// authored source range of every caption construct and derives the paragraph
// parameters from the package declarations actually loaded in this document.

function inlineMathClose(source, start, closer) {
  for (let index = start; index < source.length; index++) {
    if (source[index] === '\\') {
      if (source.startsWith(closer, index)) return index;
      index++;
      continue;
    }
    if (closer === '$' && source[index] === '$') return index;
  }
  return -1;
}

function unwrapGroup(value) {
  const text = String(value ?? '').trim();
  if (text.startsWith('{')) {
    const inner = group(text, 0);
    if (inner && trivia(text, inner.end) === text.length) return inner.value;
  }
  return text;
}

function optionEntries(value) {
  return readOptionList(unwrapGroup(value)).filter(entry => entry.semantic);
}

// Source-backed inline caption content. Each part keeps its exact authored
// range; `value` is the preview spelling (TeX spaces collapsed, math without
// delimiters) while `raw` is the bytes that must survive serialization.
export function captionSourceParts(source) {
  const text = String(source ?? '');
  const parts = [];
  let start = null;
  const flush = end => {
    if (start !== null && end > start) {
      const raw = text.slice(start, end);
      parts.push({type: 'text', raw, value: raw.replace(/\\\$/g, '$').replace(/\s+/g, ' '),
        from: start, to: end});
    }
    start = null;
  };
  for (let index = 0; index < text.length;) {
    const char = text[index];
    if (char === '\\') {
      if (text[index + 1] === '$') {
        if (start === null) start = index;
        index += 2;
        continue;
      }
      if (text[index + 1] === '(') {
        const close = inlineMathClose(text, index + 2, '\\)');
        if (close > index + 2) {
          flush(index);
          parts.push({type: 'math', raw: text.slice(index, close + 2),
            value: text.slice(index + 2, close), from: index, to: close + 2});
          index = close + 2;
          continue;
        }
      }
      if (text[index + 1] === '\\') {
        flush(index);
        parts.push({type: 'break', raw: '\\\\', from: index, to: index + 2});
        index += 2;
        continue;
      }
      if (text.startsWith('\\newline', index) && !/[A-Za-z]/.test(text[index + 8] ?? '')) {
        flush(index);
        parts.push({type: 'break', raw: '\\newline', from: index, to: index + 8});
        index += 8;
        continue;
      }
      if (text.startsWith('\\par', index) && !/[A-Za-z]/.test(text[index + 4] ?? '')) {
        flush(index);
        parts.push({type: 'paragraph', raw: '\\par', from: index, to: index + 4});
        index += 4;
        continue;
      }
      if (start === null) start = index;
      index += 2;
      continue;
    }
    if (char === '$') {
      if (text[index + 1] === '$') {
        if (start === null) start = index;
        index += 2;
        continue;
      }
      const close = inlineMathClose(text, index + 1, '$');
      if (close > index + 1) {
        flush(index);
        parts.push({type: 'math', raw: text.slice(index, close + 1),
          value: text.slice(index + 1, close), from: index, to: close + 1});
        index = close + 1;
        continue;
      }
    }
    if (start === null) start = index;
    index++;
  }
  flush(text.length);
  return parts;
}

export function captionCommandAt(text, index = 0) {
  const source = String(text ?? '');
  const head = /^\\(caption|topcaption)(\*)?/.exec(source.slice(index));
  if (!head) return null;
  let cursor = trivia(source, index + head[0].length);
  let short = null, shortRange = null;
  if (source[cursor] === '[') {
    const option = group(source, cursor, '[', ']');
    if (!option) return null;
    short = option.value;
    shortRange = {from: cursor, to: option.end};
    cursor = trivia(source, option.end);
  }
  if (source[cursor] !== '{') return null;
  const argument = group(source, cursor);
  if (!argument) return null;
  const command = head[1];
  const numbered = command === 'topcaption' ? true : head[2] !== '*';
  return {
    command: '\\' + command, topcaption: command === 'topcaption', star: Boolean(head[2]),
    numbered, short, shortRange,
    body: argument.value, bodyRange: {from: cursor + 1, to: argument.end - 1},
    argStart: cursor, from: index, to: argument.end,
    source: source.slice(index, argument.end),
    parts: captionSourceParts(argument.value),
  };
}

// Patch one complete command. Keeping the gaps between arguments preserves
// comments, indentation and an explicitly empty list entry ([]).
export function captionSource(raw,{command='\\caption',star=false,short=null,body}){
  const parsed=captionCommandAt(raw);
  const head=command+(star?'*':'');
  const option=short===null?'':'['+short+']';
  if(!parsed)return head+option+'{'+body+'}';
  const from=parsed.command.length+Number(parsed.star);
  const range=parsed.shortRange??{from:parsed.argStart,to:parsed.argStart};
  return head+raw.slice(from,range.from)+option+raw.slice(range.to,parsed.bodyRange.from)+
    body+raw.slice(parsed.bodyRange.to);
}

export function labelSource(raw,value){
  const parsed=labelCommandAt(raw);
  return parsed?raw.slice(0,parsed.argRange.from)+value+raw.slice(parsed.argRange.to):'\\label{'+value+'}';
}

export function labelCommandAt(text, index = 0) {
  const source = String(text ?? '');
  if (!/^\\label(?![A-Za-z])/.test(source.slice(index))) return null;
  let cursor = trivia(source, index + '\\label'.length);
  if (source[cursor] !== '{') return null;
  const argument = group(source, cursor);
  if (!argument) return null;
  return {value: argument.value, argRange: {from: cursor + 1, to: argument.end - 1},
    from: index, to: argument.end, source: source.slice(index, argument.end)};
}

const FONT_SIZES = new Set(['scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large']);
const LABEL_SEPARATORS = new Set(['none', 'colon', 'period', 'space', 'quad', 'newline', 'endash']);
const JUSTIFICATIONS = new Set(['justified', 'centering', 'centerlast', 'centerfirst',
  'raggedright', 'raggedleft']);
const CAPTION_FORMATS = new Set(['plain', 'hang', 'default']);

export const emptyFont = () => ({size: null, weight: null, style: null, family: null,
  color: null, colorResolved: null, colorHex: null, stretch: null, spacing: null,
  normal: false, raw: []});

function bool(value, fallback = true) {
  if (value === null || value === undefined || value === '') return fallback;
  return !/^(?:false|no|off|0)$/i.test(String(value).trim());
}

function applyFontEntries(target, value, diagnostics) {
  for (const entry of optionEntries(value)) {
    const key = String(entry.key ?? '').toLowerCase();
    const inner = entry.value === null ? null : unwrapGroup(entry.value).trim();
    target.raw.push(entry.semantic);
    if (key === 'normal') {
      Object.assign(target, {size: 'normal', weight: 'normal', style: 'normal',
        family: 'normal', color: null, colorResolved: null, colorHex: null, normal: true});
    } else if (key === 'normalcolor') target.color = null;
    else if (key === 'normalfont') {
      target.family = 'normal'; target.style = 'normal'; target.weight = 'normal';
    } else if (key === 'normalsize' || FONT_SIZES.has(key)) target.size = key;
    else if (key === 'up') target.style = 'normal';
    else if (key === 'it') target.style = 'italic';
    else if (key === 'sl') target.style = 'oblique';
    else if (key === 'sc') target.style = 'small-caps';
    else if (key === 'md') target.weight = 'normal';
    else if (key === 'bf') target.weight = 'bold';
    else if (key === 'rm') target.family = 'roman';
    else if (key === 'sf') target.family = 'sans';
    else if (key === 'tt') target.family = 'mono';
    else if (key === 'color' && inner) target.color = inner;
    else if (key === 'stretch' && inner) target.stretch = inner;
    else if (['singlespacing', 'onehalfspacing', 'doublespacing'].includes(key)) target.spacing = key;
    else if (entry.semantic) diagnostics.push('unknown-caption-font-option:' + key);
  }
}

export function applyCaptionOption(config, option) {
  const key = String(option.key ?? '').toLowerCase().replace(/\+$/, '');
  const value = option.value;
  const inner = value === null ? null : unwrapGroup(value).trim();
  if (key === 'font') applyFontEntries(config.font, value, config.diagnostics);
  else if (key === 'labelfont') applyFontEntries(config.labelfont, value, config.diagnostics);
  else if (key === 'textfont') applyFontEntries(config.textfont, value, config.diagnostics);
  else if (key === 'labelsep' && inner) {
    const name = inner.toLowerCase();
    if (LABEL_SEPARATORS.has(name)) config.labelsep = name;
    else config.diagnostics.push('unknown-caption-labelsep:' + inner);
  } else if (key === 'justification' && inner) {
    const name = inner.toLowerCase();
    if (JUSTIFICATIONS.has(name)) config.justification = name;
    else config.diagnostics.push('unknown-caption-justification:' + inner);
  } else if (key === 'singlelinecheck') config.singlelinecheck = bool(value);
  else if (key === 'format' && inner) {
    const name = inner.toLowerCase();
    if (CAPTION_FORMATS.has(name)) config.format = name;
    else config.diagnostics.push('unknown-caption-format:' + inner);
  } else if (key === 'width') { config.width = inner; config.margin = null; }
  else if (key === 'margin') { config.margin = inner; config.width = null; }
  else if (key === 'indention') config.indention = inner;
  else if (key === 'hangindent') config.hangindent = inner;
  else if (key === 'parindent') config.parindent = inner;
  else if (key === 'position') config.position = inner;
  else if (key === 'figureposition') config.figurePosition = inner;
  else if (key === 'tableposition') config.tablePosition = inner;
  else if (key === 'aboveskip') config.aboveskip = inner;
  else if (key === 'belowskip') config.belowskip = inner;
  else if (key === 'skip') config.skip = inner;
  else if (key === 'name') config.name = inner;
  else if (key === 'labelformat') config.labelformat = inner;
  else if (key === 'textformat') config.textformat = inner;
  else if (key === 'listformat') config.listformat = inner;
  else if (key === 'labelsep*') config.diagnostics.push('caption-labelsep-star:' + (inner ?? ''));
  else if (inner !== null || key) config.opaqueOptions.push(option.raw);
}

// caption2 package options affect the obsolete package directly instead of
// using caption's key=value interface. Mapping is from caption2.dtx.
function applyCaption2Option(config, option) {
  const key = String(option.key ?? '').toLowerCase();
  const value = option.value === null ? null : unwrapGroup(option.value).trim();
  config.font.raw.push(option.semantic);
  if (key === 'scriptsize' || key === 'footnotesize' || key === 'small' ||
      key === 'normalsize' || key === 'large' || key === 'Large') {
    config.font.size = key;
  } else if (['up', 'it', 'sl', 'sc', 'md', 'bf', 'rm', 'sf', 'tt'].includes(key)) {
    config.labelfont.raw.push(option.semantic);
    if (key === 'up') config.labelfont.style = 'normal';
    else if (key === 'it') config.labelfont.style = 'italic';
    else if (key === 'sl') config.labelfont.style = 'oblique';
    else if (key === 'sc') config.labelfont.style = 'small-caps';
    else if (key === 'md') config.labelfont.weight = 'normal';
    else if (key === 'bf') config.labelfont.weight = 'bold';
    else if (key === 'rm') config.labelfont.family = 'roman';
    else if (key === 'sf') config.labelfont.family = 'sans';
    else if (key === 'tt') config.labelfont.family = 'mono';
  } else if (key === 'oneline') config.singlelinecheck = true;
  else if (key === 'nooneline') config.singlelinecheck = false;
  else if (key === 'normal') { config.format = 'plain'; config.justification = 'justified'; }
  else if (key === 'center') config.justification = 'centering';
  else if (key === 'centerlast' || key === 'anne') config.justification = 'centerlast';
  else if (key === 'flushleft') config.justification = 'raggedright';
  else if (key === 'flushright') config.justification = 'raggedleft';
  else if (key === 'hang' || key === 'isu' || key === 'indent') config.format = 'hang';
  else if (key === 'hang+center') { config.format = 'hang'; config.justification = 'centering'; }
  else if (key === 'hang+centerlast') { config.format = 'hang'; config.justification = 'centerlast'; }
  else if (key === 'hang+flushleft') { config.format = 'hang'; config.justification = 'raggedright'; }
  else if (key === 'float' || key === 'longtable' || key === 'subfigure' ||
    key === 'none' || key === 'all') {
    // Interaction flags do not change the paragraph model.
  } else if (value === null) config.opaqueOptions.push(option.raw);
}

function resolveFontColor(target, context, diagnostics) {
  if (!target.color) return;
  const color = context ? texColor(target.color, context) : null;
  target.colorResolved = Boolean(color);
  target.colorHex = color ? colorHex(color) : null;
  if (!color) diagnostics.push('undefined-color:' + target.color);
}

export function captionMergedFonts(config) {
  const base = emptyFont();
  const merge = (target, source) => {
    for (const key of ['size', 'weight', 'style', 'family', 'color', 'colorResolved',
      'colorHex', 'stretch', 'spacing', 'normal'])
      if (source[key] !== null && source[key] !== undefined) target[key] = source[key];
  };
  merge(base, config.font);
  const label = emptyFont();
  const text = emptyFont();
  merge(label, base);
  merge(text, base);
  merge(label, config.labelfont);
  merge(text, config.textfont);
  return {font: base, label, text};
}

const FONT_SIZE_SCALE = Object.freeze({
  scriptsize: 0.7, footnotesize: 0.8, small: 0.9, normalsize: 1,
  large: 1.2, Large: 1.44, normal: 1,
});

export function captionFontScale(size) {
  return FONT_SIZE_SCALE[size] ?? null;
}

export function captionWidthCss(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const relative = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\\(?:textwidth|linewidth|columnwidth|hsize)$/.exec(text);
  if (relative) return Number(relative[1]) * 100 + '%';
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:pt|bp|pc|in|cm|mm|em|ex)$/.test(text)) return text.replace(/\s+/g, '');
  return null;
}

// A setup inside a macro body or a group is not a global declaration.
export function readCaptionSetups(preamble) {
  const text = String(preamble ?? '');
  const setups = [];
  for (const token of sourceStructure(text)) {
    if (token.topLevel && token.value === '\\begin' && text.startsWith('{document}', token.end)) break;
    if (!token.topLevel || token.kind !== 'command' || token.value !== '\\captionsetup') continue;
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

// Retain package loads in order, using the first caption implementation.
export function captionConfiguration(preamble = '', {engine = 'xelatex'} = {}) {
  const configuration = packageConfiguration(preamble, {engine});
  const config = {
    labels:paperDeclarations(preamble).labels,
    engine, source: null, topcapt: false, loads: [], rawDeclarations: [],
    font: emptyFont(), labelfont: emptyFont(), textfont: emptyFont(),
    labelsep: 'colon', justification: 'justified', singlelinecheck: true,
    format: 'plain', width: null, margin: null, indention: null, hangindent: null,
    parindent: null, position: 'below', figurePosition: null, tablePosition: null,
    aboveskip: '10pt', belowskip: '0pt', skip: null, name: null,
    labelformat: 'default', textformat: 'simple', listformat: null,
    opaqueOptions: [], diagnostics: [], className: null,
  };
  const classMatch = /^\s*\\documentclass(?:\[[^\]]*\])?\{([^}]+)\}/.exec(preamble);
  config.className = classMatch?.[1] ?? null;

  const implementations = configuration.packages
    .filter(pkg => pkg.name === 'caption' || pkg.name === 'caption2')
    .sort((a, b) => a.from - b.from);
  const chosen = implementations[0] ?? null;
  config.source = chosen?.name ?? null;
  if (implementations.length > 1)
    config.diagnostics.push('caption-and-caption2-loaded');

  for (const pkg of configuration.packages) {
    if (!['caption', 'caption2', 'topcapt'].includes(pkg.name)) continue;
    for (const load of pkg.loads) {
      config.rawDeclarations.push({name: pkg.name, raw: String(preamble).slice(load.from, load.to)});
      config.loads.push({name: pkg.name, optionsRaw: load.optionsRaw,
        options: load.options.map(option => option.semantic)});
    }
  }
  if (configuration.packages.some(pkg => pkg.name === 'topcapt')) config.topcapt = true;

  if (chosen) {
    for (const load of chosen.loads) {
      for (const option of load.options) {
        if (chosen.name === 'caption2') applyCaption2Option(config, option);
        else applyCaptionOption(config, option);
      }
    }
  }

  if (chosen?.name === 'caption' || configuration.packages.some(pkg => pkg.name === 'subcaption')) {
    for (const setup of readCaptionSetups(preamble) ?? []) {
      if (setup.scope === null)
        for (const option of readOptionList(setup.raw)) applyCaptionOption(config, option);
    }
  }

  const colorPackages = configuration.packages.map(pkg => ({
    name: pkg.name, options: pkg.options.map(option => option.semantic),
  }));
  const colors = colorContext(String(preamble), colorPackages);
  for (const target of [config.font, config.labelfont, config.textfont])
    resolveFontColor(target, colors, config.diagnostics);

  config.fonts = captionMergedFonts(config);
  config.widthCss = captionWidthCss(config.width);
  config.opaque = config.opaqueOptions.length > 0;
  return config;
}
