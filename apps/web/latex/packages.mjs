import { theoremNames } from './theorem.mjs';
import { analyzeCtexSource, LUA_CTEX_FONTSET } from './ctex-source.mjs';
import { sourceStructure, groupEnd } from './source-structure.mjs';

// Each rule describes a feature emitted by the editor or recognized in source.
// Dependencies are added only when that feature appears in the document body.
const dependencies = [
  { name: 'ulem', pattern: /\\(?:sout|uline|uuline|uwave|dashuline|dotuline)\b/ },
  { name: 'amsmath', pattern: /\\(?:begin\{(?:align|alignat|flalign|gather|multline|equation|split|aligned|alignedat|gathered|cases|[pbBvV]?(?:small)?matrix)\*?\}|(?:dfrac|tfrac|text|operatorname|eqref)\b)/, satisfies: ['mathtools'] },
  { name: 'mathtools', pattern: /\\begin\{(?:[dr]cases|drcases|multlined|[pbBvV]smallmatrix)\*?\}/ },
  { name: 'xcolor', pattern: /\\(?:textcolor|colorbox|fcolorbox|definecolor)\b/ },
  { name: 'ragged2e', pattern: /\\justifying\b/ },
  { name: 'booktabs', pattern: /\\(?:toprule|midrule|bottomrule|cmidrule)\b/ },
  { name: 'multirow', pattern: /\\multirow\b/ },
  { name: 'enumitem', pattern: /\\begin\{(?:itemize|enumerate)\}\[/ },
  { name: 'alphalph', pattern: /\\(?:alphalph|AlphAlph)\b/ },
  { name: 'zhnumber', pattern: /\\(?:chinese|zhnum|zhnumber)\b/ },
  { name: 'graphicx', pattern: /\\(?:includegraphics|scalebox|resizebox)\b/ },
  { name: 'subcaption', pattern: /\\(?:begin\{subfigure\}|subref\b|subcaptionbox\b)/ },
  { name: 'tikz', pattern: /\\begin\{tikzpicture\}/, satisfies: ['circuitikz'] },
  { name: 'circuitikz', pattern: /\\(?:begin\{circuitikz\}|(?:node|to)\[[^\]]*(?:ground|rground|sground|nground|vcc|vee|ocirc|diamondpole)\b)/ },
  { name: 'multicol', pattern: /\\begin\{multicols\*?\}/ },
  { name: 'adjustbox', pattern: /\\adjustbox\b/ },
  { name: 'caption', pattern: /\\caption\*/ },
  { name: 'wrapfig', pattern: /\\begin\{wrapfigure\}/ },
  { name: 'float', pattern: /\\begin\{figure\}\[H\]/ },
  { name: 'amsthm', pattern: /\\begin\{proof\}/ },
  { name: 'listings', pattern: /\\begin\{lstlisting\}/ },
  { name: 'lipsum', pattern: /\\lipsum\b/ },
  { name: 'textcomp', pattern: /\\(?:textdegree|textcelsius|textmu|textohm|textcent|textyen|texteuro|textperthousand|textnumero)\b/ },
  { name: 'hyperref', pattern: /\\(?:href|url|hyperref|autoref)\b/, satisfies: ['url'], onlyUrl: /\\(?:href|hyperref|autoref)\b/ },
  { name: 'fix-cm', pattern: /\\fontsize\s*\{[^{}]+\}\s*\{[^{}]+\}\s*\\selectfont\b/,
    satisfies: ['fontspec', 'lmodern'], beforeClass: true },
];

function withoutComments(source) {
  return source.replace(/\\[\\%]|%[^\r\n]*/g, match => match.startsWith('%') ? '' : match);
}

export function usesCtex(preamble) {
  return analyzeCtexSource(preamble || '').enabled;
}

export function hasTitleCommand(source) {
  return /\\maketitle\b/.test(withoutComments(source));
}

function declaredPackages(preamble) {
  const declarations = withoutComments(preamble).matchAll(
    /\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\]\s*)?\{([^{}]+)\}/g,
  );
  return new Set(Array.from(declarations).flatMap(match => match[1].split(',').map(name => name.trim())));
}

const packageCommands = new Set(['\\usepackage', '\\RequirePackage']);

function skipTrivia(source, index) {
  const trivia = /(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex = index;
  trivia.exec(source);
  return trivia.lastIndex;
}

// Declaration arguments are opaque data: blank them out for the structural
// scan so \verb, \if... or braces inside them cannot derail later declarations.
function maskedForScan(source) {
  // Same-length view with comments blanked, so commented-out declarations
  // never trigger masking of real source.
  const visible = source.replace(/\\[\\%]|%[^\r\n]*/g, match => match.startsWith('%') ? ' '.repeat(match.length) : match);
  let masked = source;
  const pattern = /\\(?:usepackage|RequirePackage)\s*\[?/g;
  for (let match; (match = pattern.exec(source));) {
    if (visible[match.index] !== '\\') continue;
    let cursor = match.index + match[0].length - (match[0].endsWith('[') ? 1 : 0);
    if (source[cursor] === '[') {
      const close = groupEnd(source, cursor);
      if (close < 0) return masked;
      masked = masked.slice(0, cursor + 1) + masked.slice(cursor + 1, close - 1).replace(/[^\r\n]/g, ' ') + masked.slice(close - 1);
      pattern.lastIndex = close;
      cursor = skipTrivia(source, close);
    }
    if (source[cursor] !== '{') continue;
    const close = groupEnd(source, cursor);
    if (close < 0) return masked;
    masked = masked.slice(0, cursor + 1) + masked.slice(cursor + 1, close - 1).replace(/[^\r\n]/g, ' ') + masked.slice(close - 1);
    pattern.lastIndex = close;
  }
  return masked;
}

// Lexical package declarations for analysis and diagnostics. Records keep the
// exact option spelling and source range; nothing here is expanded or executed.
export function packageDeclarations(preamble = '') {
  const text = String(preamble || '');
  const masked = maskedForScan(text);
  const records = [];
  let condition = 0, skipOperand = false;
  const push = (name, optionsRaw, from, to, opaque, reason) => records.push({ name, optionsRaw, from, to, opaque, reason });
  for (const token of sourceStructure(masked)) {
    if (token.kind === 'invalid') break;
    if (token.kind === 'begin' && token.topLevel && token.value === '\\begin{document}') break;
    if (token.kind !== 'command') continue;
    const { value, index, end } = token;
    if (skipOperand) { skipOperand = false; continue; }
    if (value === '\\endinput') break;
    if (value === '\\newif') { skipOperand = true; continue; }
    // An \if... named command opens a conditional unless its argument is a
    // braced etoolbox-style test, which never takes a \fi.
    if (/^\\if/.test(value)) {
      if (masked[skipTrivia(masked, end)] !== '{') condition++;
      continue;
    }
    if (value === '\\fi') { condition = Math.max(0, condition - 1); continue; }
    if (!packageCommands.has(value) || !token.topLevel) continue;
    let cursor = skipTrivia(masked, end), optionsRaw = null, optionsOpaque = false;
    if (masked[cursor] === '[') {
      const optionEnd = groupEnd(masked, cursor);
      if (optionEnd < 0) continue;
      optionsRaw = text.slice(cursor + 1, optionEnd - 1);
      optionsOpaque = /[\\#]/.test(optionsRaw);
      cursor = skipTrivia(masked, optionEnd);
    }
    if (masked[cursor] !== '{') continue;
    const listEnd = groupEnd(masked, cursor);
    if (listEnd < 0) continue;
    const list = text.slice(cursor + 1, listEnd - 1);
    if (/[\\#{}]/.test(list)) {
      push(list.trim(), optionsRaw, index, listEnd, true, 'Package list is not literal; not interpreted by the frontend.');
      continue;
    }
    const reason = condition ? 'Declared under a conditional; not interpreted by the frontend.'
      : optionsOpaque ? 'Options are not literal; not interpreted by the frontend.' : null;
    for (const part of list.split(',')) {
      const name = part.trim();
      if (name) push(name, optionsRaw, index, listEnd, Boolean(reason), reason);
    }
  }
  return records;
}

export function packageDiagnostics(preamble = '') {
  const seen = new Set();
  return packageDeclarations(preamble).flatMap(record => {
    if (!record.opaque) return [];
    const key = record.name + '\u0000' + (record.optionsRaw ?? '');
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ key: record.name, value: record.optionsRaw ?? '', reason: record.reason }];
  });
}

export function resolvePackages(preamble, body, { chineseTypesetting=false } = {}) {
  const existing = declaredPackages(preamble);
  const source = withoutComments(body);
  const required=dependencies.filter(rule => {
    if (existing.has(rule.name) || !rule.pattern.test(source)) return false;
    const alternative = rule.satisfies?.some(name => existing.has(name));
    return !alternative || Boolean(rule.onlyUrl?.test(source));
  });
  const cleanPreamble=withoutComments(preamble);
  const ctexAnalysis=analyzeCtexSource(preamble || '');
  if (chineseTypesetting && !ctexAnalysis.enabled && !ctexAnalysis.hasOtherCjkProvider &&
      /\p{Script=Han}|\\(?:lineaeStem|zhnum|zhnumber)\b/u.test(cleanPreamble + source)) required.push({name:'ctex'});
  return required;
}

export function resolveTheoremDeclarations(preamble,body){
  const declarations=[],source=withoutComments(preamble);
  for(const [kind,title] of Object.entries(theoremNames)){
    if(kind==='proof'||!body.includes('\\begin{'+kind+'}')||new RegExp('\\\\newtheorem\\*?\\s*\\{'+kind+'\\}').test(source))continue;
    declarations.push('\\ifcsname '+kind+'\\endcsname\\else\\newtheorem{'+kind+'}{'+title+'}\\fi');
  }
  return declarations;
}

export function exportDocument({ start, end, eol }, body, options) {
  let preamble = start;
  for (const { name, beforeClass } of resolvePackages(start, body, options)) {
    if (beforeClass) {
      preamble = preamble.replace(/^([ \t]*\\documentclass)/m, '\\RequirePackage{' + name + '}' + eol + '$1');
    } else {
      // A minimal Windows installation lacks several fonts in ctex's automatic
      // Windows set. Use TeX's Fandol family for editor-generated Lua documents.
      const luaFonts=name==='ctex'&&!/\bfontset\s*=/.test(withoutComments(start))
        ? LUA_CTEX_FONTSET+eol : '';
      preamble = preamble.replace(/^\\begin\{document\}/m, ()=>luaFonts+'\\usepackage{' + name + '}' + eol + '\\begin{document}');
    }
  }
  for(const declaration of resolveTheoremDeclarations(start,body)){
    preamble=preamble.replace(/^\\begin\{document\}/m,()=>declaration+eol+'\\begin{document}');
  }
  if (/\\lineaeStem\b/.test(withoutComments(body)) && !/\\lineaeStem\b/.test(withoutComments(start))) {
    const declaration='\\DeclareRobustCommand{\\lineaeStem}[1]{\\ifcase#1\\or 甲\\or 乙\\or 丙\\or 丁\\or 戊\\or 己\\or 庚\\or 辛\\or 壬\\or 癸\\else#1\\fi}';
    preamble=preamble.replace(/^\\begin\{document\}/m,()=>declaration+eol+'\\begin{document}');
  }
  const metadata = withoutComments(start);
  if (/\\title\s*\{/.test(metadata) && !hasTitleCommand(body)) {
    body = '\\maketitle' + eol + eol + body;
  }
  const separator = body && !body.endsWith('\n') ? eol : '';
  return preamble + body + separator + end;
}
