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

export function readPageSetup(preamble = '') {
  const match = /\\usepackage(?:\[([^\]]*)\])?\{geometry\}/.exec(preamble);
  const command = geometryCommand(preamble);
  const parseOptions = value => String(value ?? '').split(',').map(option => option.trim()).filter(Boolean);
  const classOptions = parseOptions(/\\documentclass(?:\[([^\]]*)\])?\{[^{}]+\}/.exec(preamble)?.[1]);
  const geometryOptions = [...parseOptions(match?.[1]), ...parseOptions(command?.value)];
  const geometryPresent = Boolean(match || command);
  const options = geometryPresent ? geometryOptions : classOptions;
  const layoutOptions = [...classOptions, ...geometryOptions];
  const paperOption = layoutOptions.filter(option => /^(?:a4|a5|letter|legal)paper$/.test(option)).at(-1);
  const paper = paperOption?.replace('paper', '') ?? 'letter';
  const orientation = layoutOptions.filter(option => /^(?:landscape|portrait)$/.test(option)).at(-1) ?? 'portrait';
  if (!geometryPresent && orientation === 'portrait' && NATIVE_MARGINS[paper]) {
    const margins = { ...NATIVE_MARGINS[paper] };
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
    const pattern = new RegExp('^' + name + '=');
    for (let index = options.length - 1; index >= 0; index--) {
      if (pattern.test(options[index])) return options[index].slice(name.length + 1);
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

export function writePageSetup(preamble, setup = {}) {
  const paper = PAGE_PAPERS[setup.paper] ? setup.paper : 'a4';
  const orientation = setup.orientation === 'landscape' ? 'landscape' : 'portrait';
  const margins = normalizedMargins(setup);
  const match = /\\usepackage(?:\[([^\]]*)\])?\{geometry\}/.exec(preamble);
  const command = geometryCommand(preamble);
  const splitOptions = value => String(value ?? '').split(',').map(option => option.trim()).filter(Boolean);
  const kept = splitOptions(command ? command.value : match?.[1])
    .filter(option => !/^(?:a4paper|a5paper|letterpaper|legalpaper|landscape|portrait|margin=|top=|bottom=|left=|right=|inner=|outer=|hmargin=|vmargin=)/.test(option));
  const marginOptions = commonMargin(margins) === 'custom'
    ? SIDES.map(side => side + '=' + margins[side])
    : ['margin=' + margins.top];
  const options = [...kept, paper + 'paper', orientation === 'landscape' ? 'landscape' : '', ...marginOptions]
    .filter(Boolean)
    .join(',');
  if (command) {
    // Keep the runtime command form; its options override the package options.
    return preamble.slice(0, command.start) + options + preamble.slice(command.end - 1);
  }
  const line = '\\usepackage[' + options + ']{geometry}';
  if (match) return preamble.slice(0, match.index) + line + preamble.slice(match.index + match[0].length);
  return preamble.replace(/^(\s*\\begin\{document\})/m, line + '\n$1');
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
