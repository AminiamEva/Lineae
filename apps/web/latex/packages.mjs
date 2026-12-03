import { theoremNames } from './theorem.mjs';
import { analyzeCtexSource, LUA_CTEX_FONTSET } from './ctex-source.mjs';

// Each rule describes a feature emitted by the editor or recognized in source.
// Dependencies are added only when that feature appears in the document body.
const dependencies = [
  { name: 'ulem', pattern: /\\(?:sout|uline|uuline|uwave|dashuline|dotuline)\b/ },
  { name: 'amsmath', pattern: /\\(?:begin\{(?:align|alignat|flalign|gather|multline|equation|split|aligned|alignedat|gathered|cases|[pbBvV]?(?:small)?matrix)\*?\}|(?:dfrac|tfrac|text|operatorname|eqref)\b)/, satisfies: ['mathtools'] },
  { name: 'mathtools', pattern: /\\begin\{(?:[dr]cases|drcases|multlined|[pbBvV]smallmatrix)\*?\}/ },
  { name: 'xcolor', pattern: /\\(?:textcolor|colorbox|fcolorbox|definecolor|colorlet)\b/, satisfies:['xxcolor','tikz','pgf','tcolorbox'] },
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

export function resolvePackages(preamble, body, { chineseTypesetting=false } = {}) {
  const existing = declaredPackages(preamble);
  const source = withoutComments(body);
  const required=dependencies.filter(rule => {
    if (existing.has(rule.name) || !rule.pattern.test(source)) return false;
    if(rule.name==='xcolor'&&existing.has('color')&&
        !/\\(?:colorlet\b|(?:textcolor|colorbox|fcolorbox)\s*\[HTML\]|definecolor\s*\{[^{}]*\}\s*\{HTML\})/i.test(source))return false;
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
