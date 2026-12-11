import {eolAt} from './eol.mjs';

export const PAGE_PAPERS = Object.freeze({
  a4: { width: '210mm', height: '297mm' },
  a5: { width: '148mm', height: '210mm' },
  letter: { width: '8.5in', height: '11in' },
  legal: { width: '8.5in', height: '14in' },
});

export const MARGIN_PRESETS = Object.freeze({
  normal: '2.2cm',
  narrow: '1.27cm',
  wide: '2.54cm',
});

const SIDES = ['top', 'right', 'bottom', 'left'];
const FALLBACK_MARGIN = MARGIN_PRESETS.normal;
const NATIVE_MARGINS = Object.freeze({
  // Standard 10 pt article.cls dimensions, converted from TeX points
  // (72.27 pt/in) to physical millimetres. These are intentionally not the
  // geometry package defaults: XeLaTeX uses the class layout when geometry is
  // absent.
  letter: Object.freeze({ top: '44.027mm', right: '47.456mm', bottom: '42.070mm', left: '47.191mm' }),
  a4: Object.freeze({ top: '44.379mm', right: '44.719mm', bottom: '42.448mm', left: '44.027mm' }),
  a5: Object.freeze({ top: '45.082mm', right: '25.597mm', bottom: '43.313mm', left: '25.400mm' }),
  legal: Object.freeze({ top: '44.379mm', right: '47.456mm', bottom: '42.003mm', left: '47.191mm' }),
});
// amsclass \calclayout: 30pc text block centred on the paper, with the 8pt+14pt
// head space taken out of textheight. Physical values come from the same TeX
// point dimensions as the gate above.
const AMS_NATIVE_MARGINS = Object.freeze({
  letter: Object.freeze({ top: '40.940mm', right: '44.691mm', bottom: '33.208mm', left: '44.691mm' }),
  a4: Object.freeze({ top: '41.305mm', right: '41.737mm', bottom: '33.573mm', left: '41.737mm' }),
});

// pdfLaTeX with Computer Modern (T1 encoding) uses the same article.cls layout
// as XeLaTeX with Latin Modern. The TeX point dimensions are identical; the
// rendering difference is purely in the font metrics (Computer Modern vs Latin
// Modern). We reuse the same native margins but apply a different font stack.
const PDFLATEX_NATIVE_MARGINS = NATIVE_MARGINS;

// geometry.sty defaults: hscale = vscale = 0.7, hratio = 1:1,
// vratio = 2:3 (top:bottom). The resulting body margins are 15% of the
// paper width on each side and 12%/18% of the paper height at top/bottom.
// These are the values XeLaTeX produces for \usepackage{geometry} with no
// margin-related options.
function geometryDefaultMargins(size, orientation) {
  const number = value => parseFloat(value)*({mm:1,cm:10,in:25.4,pt:25.4/72.27}[value.match(/[a-z]+$/)[0]]);
  const width = number(orientation === 'landscape' ? size.height : size.width);
  const height = number(orientation === 'landscape' ? size.width : size.height);
  const side = (width * 0.15).toFixed(3) + 'mm';
  return Object.freeze({
    top: (height * 0.12).toFixed(3) + 'mm',
    right: side,
    bottom: (height * 0.18).toFixed(3) + 'mm',
    left: side,
  });
}
export const DEFAULT_PAGE_SETUP = Object.freeze({
  paper: 'letter',
  orientation: 'portrait',
  margin: 'custom',
  margins: NATIVE_MARGINS.letter,
});

function normalizeMargin(value) {
  const text = String(value ?? '').trim();
  return /^\d+(?:\.\d+)?(?:mm|cm|in|pt)$/.test(text) ? text : FALLBACK_MARGIN;
}

function normalizedMargins(setup) {
  const uniform = setup.margin === undefined ? undefined : normalizeMargin(setup.margin);
  const source = setup.margins ?? {};
  return Object.fromEntries(SIDES.map(side => [side, normalizeMargin(source[side] ?? uniform)]));
}

function commonMargin(margins) {
  return SIDES.every(side => margins[side] === margins.top) ? margins.top : 'custom';
}

function readBraceGroup(text, start) {
  if (text[start] !== '{') return null;
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === '{') depth++;
    else if (text[index] === '}' && --depth === 0) return { value: text.slice(start + 1, index), start: start + 1, end: index + 1 };
  }
  return null;
}

// geometry.sty also accepts a runtime \geometry{...} command, which overrides
// package options. Return the last one in the preamble.
function geometryCommand(preamble) {
  let found = null;
  for (const match of preamble.matchAll(/\\geometry(?![A-Za-z])\s*/g)) {
    const group = readBraceGroup(preamble, match.index + match[0].length);
    if (group) found = { ...group, commandStart: match.index };
  }
  return found;
}

export function readPageSetup(preamble = '', engine) {
  const match = /\\usepackage(?:\[([^\]]*)\])?\{geometry\}/.exec(preamble);
  const command = geometryCommand(preamble);
  const parseOptions = value => splitGeometryOptions(String(value ?? '')).map(option => option.trim()).filter(Boolean);
  const classDeclaration = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/.exec(preamble);
  const classOptions = parseOptions(classDeclaration?.[1]);
  const geometryOptions = [...parseOptions(match?.[1]), ...parseOptions(command?.value)];
  const geometryPresent = Boolean(match || command);
  const options = geometryPresent ? geometryOptions : classOptions;
  const layoutOptions = [...classOptions, ...geometryOptions];
  const standard = engine==='xelatex' && !geometryPresent && /^(?:article|report|book|extarticle|extbook|amsart|amsbook|amsproc)$/.test(classDeclaration?.[2]);
  const ams = standard && /^ams(?:art|book|proc)$/.test(classDeclaration?.[2]);
  const paperOption = ams
    ? (classOptions.includes('letterpaper') || !classOptions.includes('a4paper') ? 'letterpaper' : 'a4paper')
    : standard ? standardClassPaper(classOptions)
    : layoutOptions.findLast(option => /^(?:a4|a5|letter|legal)paper$/.test(option));
  const paper = paperOption?.replace('paper', '') ?? 'letter';
  const orientation = (standard ? classOptions.find(option=>option==='landscape')
    : layoutOptions.findLast(option => /^(?:landscape|portrait)$/.test(option))) ?? 'portrait';
  const native = ams ? AMS_NATIVE_MARGINS[paper] : NATIVE_MARGINS[paper];
  if (!geometryPresent && orientation === 'portrait' && native) {
    const margins = { ...native };
    return { paper, orientation, margin: 'custom', margins };
  }
  const size={...PAGE_PAPERS[paper]};
  const customSize={};
  for (const option of geometryOptions) {
    const dimension=/^paper(width|height)\s*=\s*(\d+(?:\.\d+)?(?:mm|cm|in|pt))$/.exec(option);
    if(dimension && parseFloat(dimension[2])>0)customSize[dimension[1]]=dimension[2];
  }
  const defaults = geometryPresent ? geometryDefaultMargins({...size,...customSize}, orientation) : Object.fromEntries(
    SIDES.map(side => [side, FALLBACK_MARGIN]));
  // Package options are applied first and \geometry{...} last; use the final
  // declaration for each key.
  const optionValue = name => {
    const pattern = new RegExp('^' + name + '\\s*=\\s*');
    for (let index = options.length - 1; index >= 0; index--) {
      if (pattern.test(options[index])) return options[index].replace(pattern, '');
    }
    return undefined;
  };
  const uniform = optionValue('margin');
  const hmargin = optionValue('hmargin');
  const vmargin = optionValue('vmargin');
  const margins = Object.fromEntries(SIDES.map(side => {
    const horizontal = side === 'left' || side === 'right';
    return [side, optionValue(side)
      ?? (horizontal ? hmargin : vmargin)
      ?? uniform
      ?? defaults[side]];
  }));
  const normalized = Object.fromEntries(SIDES.map(side => [side, normalizeMargin(margins[side])]));
  return { paper, orientation, margin: commonMargin(normalized), margins: normalized, ...(Object.keys(customSize).length && {customSize}) };
}

export function standardClassPaper(options) {
  return ['a4paper','a5paper','letterpaper','legalpaper'].findLast(option=>options.includes(option));
}

export function writePageSetup(preamble, setup = {}) {
  const paper = PAGE_PAPERS[setup.paper] ? setup.paper : 'a4';
  const orientation = setup.orientation === 'landscape' ? 'landscape' : 'portrait';
  const margins = normalizedMargins(setup);
  const match = /\\usepackage(?:\[([^\]]*)\])?\{geometry\}/.exec(preamble);
  const command = geometryCommand(preamble);
  const uniform = commonMargin(margins);
  if (!command && !match) {
    const marginOptions = uniform === 'custom' ? SIDES.map(side => side + '=' + margins[side]) : ['margin=' + uniform];
    const options = [paper + 'paper', orientation === 'landscape' ? 'landscape' : '', ...marginOptions]
      .filter(Boolean).join(',');
    return preamble.replace(/^[ \t]*\\begin\{document\}/m, (opener, offset) =>
      '\\usepackage[' + options + ']{geometry}' + eolAt(preamble, offset) + opener);
  }
  const value = command?.value ?? match?.[1] ?? '';
  const parts = splitGeometryOptions(value);
  const optionsStart = command?.start ?? (match[1] === undefined
    ? match.index + match[0].indexOf('{') : match.index + match[0].indexOf('[') + 1);
  const render = () => {
    const options = parts.join(',');
    const replacement = !command && match[1] === undefined ? '[' + options + ']' : options;
    return preamble.slice(0, optionsStart) + replacement + preamble.slice(optionsStart + value.length);
  };
  const setOption = (pattern, replacement) => {
    const index = parts.findLastIndex(part => pattern.test(part.trim()));
    if (index < 0) parts.push(replacement);
    else parts[index] = parts[index].replace(/\S(?:[\s\S]*\S)?/, () => replacement);
  };
  const setMargin = (key, amount) => {
    const prefix = new RegExp('^' + key + '\\s*=\\s*');
    const authored = parts.findLast(part => prefix.test(part.trim()))?.trim().match(prefix)?.[0];
    setOption(prefix, (authored ?? key + '=') + amount);
  };

  const original = readPageSetup(preamble);
  if (original.paper !== paper) setOption(/^(?:a4|a5|letter|legal)paper$/, paper + 'paper');
  if (original.orientation !== orientation) setOption(/^(?:landscape|portrait)$/, orientation);
  let current = readPageSetup(parts.join(',') === value ? preamble : render()).margins;
  const changes = SIDES.filter(side => current[side] !== margins[side]);
  const originalOptions = [...splitGeometryOptions(match?.[1] ?? ''), ...splitGeometryOptions(command?.value ?? '')];
  const hasSideMargins = originalOptions.some(option => /^(?:top|right|bottom|left|inner|outer|hmargin|vmargin)\s*=/.test(option.trim()));
  if (changes.length === SIDES.length && uniform !== 'custom' && !hasSideMargins) {
    setMargin('margin', uniform);
    current = readPageSetup(render()).margins;
  }
  for (const side of changes) {
    if (current[side] !== margins[side]) setMargin(side, margins[side]);
  }
  return parts.join(',') === value ? preamble : render();
}

function splitGeometryOptions(value) {
  if (!value) return [];
  const options = [];
  let start = 0, depth = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '\\') i++;
    else if (value[i] === '{') depth++;
    else if (value[i] === '}') depth--;
    else if (value[i] === ',' && depth === 0) {
      options.push(value.slice(start, i));
      start = i + 1;
    }
  }
  options.push(value.slice(start));
  return options;
}

export function pageMetrics(setup = DEFAULT_PAGE_SETUP) {
  const paper = PAGE_PAPERS[setup.paper] ? setup.paper : 'a4';
  const orientation = setup.orientation === 'landscape' ? 'landscape' : 'portrait';
  const margins = normalizedMargins(setup);
  const size = {...PAGE_PAPERS[paper],...setup.customSize};
  return orientation === 'landscape'
    ? { width: size.height, height: size.width, margin: commonMargin(margins), margins }
    : { width: size.width, height: size.height, margin: commonMargin(margins), margins };
}
