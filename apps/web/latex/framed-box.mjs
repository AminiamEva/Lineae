import {staticCommands, groupEnd} from './source-structure.mjs';
import {xeLengthSp} from './geometry.mjs';
import {listGeometryFor} from './typeset-layout.mjs';
import {texColor,colorHex} from './colors.mjs';

const SP = 65536;
const DEFAULT_FRAME_RULE = '0.4pt';
const DEFAULT_FRAME_SEP = '9pt';
const DEFAULT_OUTER_FRAME_SEP = '10pt';

function skipTrivia(source, index) {
  const trivia = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex = index;
  trivia.exec(source);
  return trivia.lastIndex;
}

function group(source, index) {
  index = skipTrivia(source, index);
  if (source[index] !== '{') return null;
  const end = groupEnd(source, index);
  return end < 0 ? null : {value: source.slice(index + 1, end - 1), end};
}

function controlWord(source, index) {
  const match = /^\\([A-Za-z@]+)/.exec(String(source ?? '').slice(index));
  return match ? {name: match[1], end: index + match[0].length} : null;
}

// Reads only the literal length assignments framed uses. A macro or
// expression is left unresolved; callers then keep the box Raw.
function definedDimens(preamble) {
  const values = {};
  const source = String(preamble ?? '');
  const names = new Set(['FrameRule', 'FrameSep', 'OuterFrameSep']);
  for (const token of staticCommands(source)) {
    if (token.value === '\\setlength') {
      const target = group(source, token.index + token.value.length);
      const value = target && group(source, target.end);
      const name = target?.value.trim().replace(/^\\/, '');
      if (!value || !names.has(name)) continue;
      const literal = String(value.value).trim();
      if (/[\\{}#]/.test(literal)) values[name] = null;
      else if (xeLengthSp(literal) !== null) values[name] = literal;
      else values[name] = null;
    }
    if (token.value === '\\def' || token.value === '\\gdef') {
      const target = controlWord(source, skipTrivia(source, token.index + token.value.length));
      if (!target || !names.has(target.name)) continue;
      const body = group(source, target.end);
      if (!body) continue;
      const literal = String(body.value).trim();
      values[target.name] = /[\\{}#]/.test(literal) || xeLengthSp(literal) === null ? null : literal;
    }
  }
  return values;
}

// Any local framing command makes the split output unmodelled. These names are
// the public framing hooks from framed.sty; a document redefining one cannot
// be represented by the verified shaded/leftbar subset.
const FRAME_COMMAND_NAMES = new Set([
  'FrameCommand', 'FirstFrameCommand', 'MidFrameCommand', 'LastFrameCommand',
]);
function redefinedFrameCommand(preamble, definitions) {
  for (const name of FRAME_COMMAND_NAMES) {
    if (definitions?.definitions?.get(name) || definitions?.commands?.get(name)) return name;
  }
  const source = String(preamble ?? '');
  for (const token of staticCommands(source)) {
    if (!['\\def', '\\gdef', '\\edef', '\\xdef', '\\newcommand', '\\renewcommand',
      '\\providecommand', '\\DeclareRobustCommand', '\\let'].includes(token.value)) continue;
    let cursor = skipTrivia(source, token.index + token.value.length);
    let target = null;
    if (source[cursor] === '{') {
      const braced = group(source, cursor);
      target = braced ? (/^\s*\\([A-Za-z@]+)\s*$/.exec(braced.value)?.[1] ?? null) : null;
    } else {
      target = controlWord(source, cursor)?.name ?? null;
    }
    if (target && FRAME_COMMAND_NAMES.has(target)) return target;
  }
  return null;
}

// Body constructs framed documents explicitly exclude from its own manual:
// floats, footnotes, margin notes and multicolumn interaction lose or reorder
// content when the browser approximates them. Unknown nested environments are
// already protected Raw children; these are rejected for the whole box.
const HAZARD = /\\begin\{(?:figure|figure\*|table|table\*|wrapfigure|wraptable|floatrow|subfloatrow)\}|\\footnote\b|\\footnotemark\b|\\footnotetext\b|\\marginpar\b|\\marginnote\b|\\begin\{multicols\}|\\columnbreak\b|\\setlength\s*\{\s*\\(?:FrameRule|FrameSep|OuterFrameSep)\s*\}|\\def\s*\\(?:FrameCommand|FirstFrameCommand|MidFrameCommand|LastFrameCommand)\b/;
export function framedBodySupported(source, from, to) {
  return !HAZARD.test(String(source ?? '').slice(from, to));
}

function lengthSp(value) {
  return value == null ? null : xeLengthSp(value);
}

// Verified geometry for framed's shaded, shaded* and leftbar. All values come
// from the documented lengths and the rendered class's \topsep; no CSS guess
// substitutes for a missing dimension.
export function framedBoxConfiguration(preamble, {name, colors, definitions = null} = {}) {
  if (!['shaded', 'shaded*', 'leftbar'].includes(name)) return null;
  const command = redefinedFrameCommand(preamble, definitions);
  if (command) return {supported: false, reason: `local \\${command}`};
  const dimens = definedDimens(preamble);
  const frameRuleRaw = dimens.FrameRule ?? DEFAULT_FRAME_RULE;
  const frameSepRaw = dimens.FrameSep ?? DEFAULT_FRAME_SEP;
  const outerRaw = dimens.OuterFrameSep ??
    listGeometryFor(preamble, 'xelatex')?.topsep ?? DEFAULT_OUTER_FRAME_SEP;
  const frameRuleSp = lengthSp(frameRuleRaw);
  const frameSepSp = lengthSp(frameSepRaw);
  const outerSp = lengthSp(outerRaw);
  if (frameRuleSp === null || frameSepSp === null || outerSp === null) {
    return {supported: false, reason: 'non-literal frame length'};
  }
  let background = null;
  if (name !== 'leftbar') {
    background = colors ? texColor('shadecolor', colors) : null;
    if (!background) return {supported: false, reason: 'unresolved shadecolor'};
    background = colorHex(background);
    if (!background) return {supported: false, reason: 'unresolved shadecolor'};
  }
  const leftRuleSp = name === 'leftbar' ? lengthSp('3pt') : 0;
  const leftGapSp = name === 'leftbar' ? lengthSp('10pt') : 0;
  const geometry = {
    verified: true,
    kind: 'framed',
    provider: 'framed',
    environment: name,
    splittable: true,
    segments: 'same',
    frameRuleSp,
    frameSepSp,
    outerAboveSp: outerSp,
    outerBelowSp: outerSp,
    horizontal: name === 'shaded' ? 'bleed'
      : name === 'shaded*' ? 'inset' : 'leftbar',
    background,
    leftRuleSp,
    leftGapSp,
    ...(name === 'shaded' && {overhangSp: frameSepSp}),
    ...(name === 'shaded*' && {insetSp: frameSepSp}),
  };
  return {
    supported: true,
    kind: 'framed',
    provider: 'framed',
    environment: name,
    geometry,
    lengths: {
      frameRule: frameRuleRaw,
      frameSep: frameSepRaw,
      outerFrameSep: outerRaw,
    },
  };
}

export const FRAMED_ENVIRONMENTS = new Set(['shaded', 'shaded*', 'leftbar']);
