import {readOptionList} from './packages.mjs';
import {xeLengthSp} from './geometry.mjs';
import {listGeometryFor,typesetProfile} from './typeset-layout.mjs';
import {texColor,colorHex} from './colors.mjs';
import {resolveMdframedMethod} from './packages.mjs';

const SP = 65536;
const ALLOWED_KEYS = new Set([
  'roundcorner', 'skipabove', 'skipbelow', 'linewidth',
  'innerleftmargin', 'innerrightmargin', 'innertopmargin', 'innerbottommargin',
  'leftmargin', 'rightmargin', 'backgroundcolor', 'linecolor',
  'topline', 'leftline', 'bottomline', 'rightline', 'hidealllines',
]);
const PACKAGE_ONLY_KEYS = new Set(['framemethod', 'xcolor']);

const literalLength = value => {
  const text = String(value ?? '').trim();
  return text && xeLengthSp(text) !== null ? xeLengthSp(text) : null;
};

function optionsMap(optionsRaw) {
  if (optionsRaw == null) return new Map();
  const map = new Map();
  for (const option of readOptionList(String(optionsRaw))) {
    const key = String(option.key ?? '').trim().toLowerCase();
    if (key) map.set(key, option.value == null ? null : String(option.value).trim());
  }
  return map;
}

function baselineSp(preamble) {
  const profile = typesetProfile(preamble);
  const line = Number.parseFloat(profile.lineHeight);
  // \baselineskip is the class baseline, not the line height after any
  // setspace factor: listGeometryFor's baselinePx is the unsplit class value.
  const geometry = listGeometryFor(preamble, 'xelatex');
  const px = geometry?.baselinePx;
  return Number.isFinite(px) ? Math.round(px * 72.27 / 96 * SP) : Math.round(line * SP);
}

function packageMdframedOptions(definitions) {
  const entry = definitions?.packageConfiguration?.packages?.find(item => item.name === 'mdframed');
  return entry?.loads?.[0]?.options ?? entry?.options ?? [];
}

export function mdframedPackageMethod(preamble, definitions) {
  return resolveMdframedMethod(preamble, packageMdframedOptions(definitions));
}

// Body constructs mdframed's own manual cannot represent in the browser's
// single text flow.
const HAZARD = /\\begin\{(?:figure|figure\*|table|table\*|wrapfigure|wraptable)\}|\\footnote\b|\\footnotemark\b|\\footnotetext\b|\\marginpar\b|\\marginnote\b|\\begin\{multicols\}|\\columnbreak\b/;
export function mdframedBodySupported(source, from, to) {
  return !HAZARD.test(String(source ?? '').slice(from, to));
}

// Verified geometry for the ordinary mdframed default/TikZ subset. Only the
// documented keys above are interpreted; any other key or a PSTricks/unknown
// method keeps the whole environment Raw.
export function mdframedBoxConfiguration(preamble, {
  name = 'mdframed', optionsRaw = null, colors = null, definitions = null,
} = {}) {
  if (name !== 'mdframed') return null;
  const packageOptions = optionsMap((packageMdframedOptions(definitions)
    .map(option => option.raw ?? option.semantic ?? '').join(',')));
  for (const [key, value] of packageOptions) {
    if (!ALLOWED_KEYS.has(key) && !PACKAGE_ONLY_KEYS.has(key)) {
      return {supported: false, reason: `unsupported package key ${key}`};
    }
    if (PACKAGE_ONLY_KEYS.has(key) && key !== 'framemethod' && key !== 'xcolor') {
      return {supported: false, reason: `unsupported package key ${key}`};
    }
  }
  const envOptions = optionsMap(optionsRaw);
  for (const key of envOptions.keys()) {
    if (!ALLOWED_KEYS.has(key)) return {supported: false, reason: `unsupported key ${key}`};
  }
  const method = resolveMdframedMethod(preamble, packageMdframedOptions(definitions));
  if (method.resolved !== 'default' && method.resolved !== 'tikz') {
    return {supported: false, reason: method.resolved == null ? 'unresolved frame method' : method.resolved};
  }
  if (envOptions.has('framemethod')) {
    const local = resolveMdframedMethod(preamble, [{
      key: 'framemethod', value: envOptions.get('framemethod') ?? '',
    }]);
    if (local.resolved === null || local.resolved !== method.resolved) {
      return {supported: false, reason: 'environment frame method differs'};
    }
  }
  const values = new Map([...packageOptions, ...envOptions]);
  const topsep = listGeometryFor(preamble, 'xelatex')?.topsep;
  const defaultSkip = xeLengthSp(topsep ?? '') ?? Math.round(7.9701 * SP);
  const baseline = baselineSp(preamble);
  const fallback = {
    skipabove: defaultSkip, skipbelow: defaultSkip,
    innerleftmargin: 10 * SP, innerrightmargin: 10 * SP,
    innertopmargin: Math.round(0.4 * baseline), innerbottommargin: Math.round(0.4 * baseline),
    linewidth: Math.round(0.4 * SP), roundcorner: 0,
    leftmargin: 0, rightmargin: 0,
  };
  const sp = {};
  for (const [key, fallbackValue] of Object.entries(fallback)) {
    if (!values.has(key)) { sp[key] = fallbackValue; continue; }
    const value = values.get(key);
    if (value == null) { sp[key] = fallbackValue; continue; }
    const length = literalLength(value);
    if (length === null) return {supported: false, reason: `non-literal ${key}`};
    sp[key] = length;
  }
  const bool = key => {
    if (!values.has(key)) return true;
    const value = String(values.get(key) ?? '').trim().toLowerCase();
    if (value === 'true' || value === '') return true;
    if (value === 'false') return false;
    return null;
  };
  let lines = {
    top: bool('topline'), left: bool('leftline'),
    bottom: bool('bottomline'), right: bool('rightline'),
  };
  if (Object.values(lines).some(value => value === null)) {
    return {supported: false, reason: 'non-literal line switch'};
  }
  if (values.get('hidealllines') === '' || /^(?:true)$/i.test(values.get('hidealllines') ?? '')) {
    lines = {top: false, left: false, bottom: false, right: false};
  } else if (values.has('hidealllines') && !/^(?:false)$/i.test(values.get('hidealllines'))) {
    return {supported: false, reason: 'non-literal hidealllines'};
  }
  const resolveColor = (value, fallback) => {
    if (value == null) return fallback;
    const color = colors ? texColor(value, colors) : null;
    return color ? colorHex(color) : null;
  };
  const lineColor = resolveColor(values.get('linecolor'), '#000000');
  const backgroundColor = resolveColor(values.get('backgroundcolor'), '#ffffff');
  if (!lineColor || !backgroundColor) return {supported: false, reason: 'unresolved color'};
  return {
    supported: true,
    kind: 'mdframed',
    provider: 'mdframed',
    environment: 'mdframed',
    method: method.resolved,
    methodExpression: method.expression,
    geometry: {
      verified: true,
      kind: 'mdframed',
      provider: 'mdframed',
      environment: 'mdframed',
      method: method.resolved,
      splittable: true,
      segments: {first: {bottom: false}, middle: {top: false, bottom: false},
        last: {top: false}},
      skipAboveSp: sp.skipabove, skipBelowSp: sp.skipbelow,
      innerLeftSp: sp.innerleftmargin, innerRightSp: sp.innerrightmargin,
      innerTopSp: sp.innertopmargin, innerBottomSp: sp.innerbottommargin,
      outerLeftSp: sp.leftmargin, outerRightSp: sp.rightmargin,
      lineWidthSp: sp.linewidth, roundCornerSp: sp.roundcorner,
      roundCornerAppliedSp: method.resolved === 'tikz' ? sp.roundcorner : 0,
      lineColor, backgroundColor, lines,
    },
    optionsRaw,
  };
}

export const MDFRAMED_ENVIRONMENTS = new Set(['mdframed']);
