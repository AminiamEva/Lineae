import { theoremNames } from './theorem.mjs';
import { analyzeCtexSource, LUA_CTEX_FONTSET } from './ctex-source.mjs';
import { sourceStructure, groupEnd } from './source-structure.mjs';
import { hyperrefDriver } from './reference-commands.mjs';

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
  { name: 'float', pattern: /\\begin\{(?:figure|table)\*?\}\[H\]/, satisfies: ['here'] },
  { name: 'amsthm', pattern: /\\begin\{proof\}/ },
  { name: 'listings', pattern: /\\begin\{lstlisting\}/ },
  { name: 'lipsum', pattern: /\\lipsum\b/ },
  { name: 'textcomp', pattern: /\\(?:textdegree|textcelsius|textmu|textohm|textcent|textyen|texteuro|textperthousand|textnumero)\b/ },
  { name: 'hyperref', pattern: /\\(?:href|url|hyperref|autoref|nameref|Nameref|hyperlink|hypertarget)\b/, satisfies: ['url'], onlyUrl: /\\(?:href|hyperref|autoref|nameref|Nameref|hyperlink|hypertarget)\b/ },
  { name: 'cleveref', pattern: /\\(?:cref|Cref|crefrange|Crefrange|cpageref|Cpageref|labelcref|labelcpageref|namecref)\b/ },
  { name: 'varioref', pattern: /\\(?:vref|Vref|vpageref|Vpageref)\b/ },
  { name: 'fancyref', pattern: /\\(?:fref|Fref)\b/ },
  { name: 'upref', pattern: /\\upref\b/ },
  { name: 'refstyle', pattern: /\\newref\b/ },
  { name: 'xr', pattern: /\\externaldocument\b/ },
  { name: 'zref-xr', pattern: /\\zexternaldocument\b/ },
  { name: 'zref-titleref', pattern: /\\ztitleref\b/ },
  { name: 'zref-check', pattern: /\\zcheck\b/ },
  { name: 'zref-vario', pattern: /\\(?:Zv?ref|Zv?pageref|zvrefrange|zvpagerefrange)\b/ },
  { name: 'zref-clever', pattern: /\\(?:zcref|zcpageref)\b/ },
  { name: 'zref', pattern: /\\(?:zref|zlabel)\b/ },
  { name: 'fix-cm', pattern: /\\fontsize\s*\{[^{}]+\}\s*\{[^{}]+\}\s*\\selectfont\b/,
    satisfies: ['fontspec', 'lmodern'], beforeClass: true },
];

function withoutComments(source) {
  return source.replace(/\\[\\%]|%[^\r\n]*/g, match => match.startsWith('%') ? '' : match);
}

// Keep commas inside groups and comments out of the list grammar. Offsets
// always refer to the original spelling, including empty and duplicate slots.
export function readOptionList(source, from = 0) {
  const options = [];
  let start = 0, depth = 0;
  const append = end => {
    const raw = source.slice(start, end);
    const semantic = withoutComments(raw).trim();
    const equal = semantic.indexOf('=');
    options.push({raw, from:from+start, to:from+end, semantic,
      key:equal<0?semantic:semantic.slice(0,equal).trim(),
      value:equal<0?null:semantic.slice(equal+1).trim()});
  };
  const delimiters = /%[^\r\n]*|\\[\s\S]|[{},]/g;
  for(const {0:token,index} of source.matchAll(delimiters)){
    if(token==='{')depth++;
    else if(token==='}')depth--;
    else if(token===','&&!depth){append(index);start=index+1;}
  }
  append(source.length);
  return options;
}

export function usesCtex(preamble) {
  return analyzeCtexSource(preamble || '').enabled;
}

export function hasTitleCommand(source) {
  return /\\maketitle\b/.test(withoutComments(source));
}

// titlepages only supplies handcrafted example layout commands (e.g.
// \titleJT); it never installs a generic \maketitle. Recognising the provider
// must therefore not make the exporter invent one. titling keeps the standard
// \maketitle command and adds \thetitle/\theauthor/\thedate instead.
export function titlePageProviders(preamble = '') {
  const packages = declaredPackages(preamble);
  return { titlepages: packages.has('titlepages'), titling: packages.has('titling') };
}

// Read the hyperref option string exactly as written so the driver boundary
// is visible instead of being silently treated as a working XeLaTeX setting.
export function hyperrefConfiguration(preamble) {
  const source = withoutComments(preamble);
  const options = [];
  for (const match of source.matchAll(/\\usepackage\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/g)) {
    if (!match[2].split(',').map(name => name.trim()).includes('hyperref')) continue;
    if (match[1]) options.push(...splitOptions(match[1]));
  }
  return {...hyperrefDriver(options), options: options.map(option => option.trim())};
}

const XCOLOR = {
  red:'#ff0000', green:'#00ff00', blue:'#0000ff', black:'#000000', white:'#ffffff',
  cyan:'#00ffff', magenta:'#ff00ff', yellow:'#ffff00', teal:'#008080', purple:'#800080',
  gray:'#808080', grey:'#808080', orange:'#ffa500', maroon:'#800000',
  forestgreen:'#228b22', midnightblue:'#191970', darkslateblue:'#483d8b', darkslategrey:'#2f4f4f',
};
const hex = value => value.replace('#','').toLowerCase();
function mixColor(base,weight,other){
  const a=hex(base),b=hex(other);
  const channel=offset=>Math.round(
    Number.parseInt(a.slice(offset,offset+2),16)*weight/100+
    Number.parseInt(b.slice(offset,offset+2),16)*(100-weight)/100);
  return '#'+[0,2,4].map(offset=>channel(offset).toString(16).padStart(2,'0')).join('');
}
// Evaluate one xcolor expression. Unknown names and impossible mixings are
// diagnostics, never a silently substituted black.
export function evaluateColor(expression){
  const text=String(expression??'').trim();
  if(!text) return {value:null,diagnostic:'empty-color'};
  if(text.startsWith('-')) return {value:null,diagnostic:'negative-color'};
  if(/^#[0-9a-f]{6}$/i.test(text)) return {value:text.toLowerCase(),diagnostic:null};
  const parts=text.split('!');
  const name=parts[0].trim().toLowerCase();
  const base=XCOLOR[name];
  if(!base) return {value:null,diagnostic:'unknown-color:'+name};
  if(parts.length===1) return {value:base,diagnostic:null};
  const weight=Number(parts[1]);
  if(!Number.isFinite(weight)) return {value:null,diagnostic:'invalid-mix'};
  const otherName=parts[2]?.trim().toLowerCase();
  if(parts.length>2&&!XCOLOR[otherName]) return {value:null,diagnostic:'unknown-color:'+otherName};
  return {value:mixColor(base,weight,XCOLOR[otherName]??'#ffffff'),diagnostic:null};
}

function splitOptions(option){
  const parts=[];let depth=0,start=0;
  for(let index=0;index<option.length;index++){
    const char=option[index];
    if(char==='{')depth++;
    else if(char==='}')depth=Math.max(0,depth-1);
    else if(char===','&&!depth){parts.push(option.slice(start,index));start=index+1;}
  }
  parts.push(option.slice(start));
  return parts;
}
function optionPairs(options){
  return options.flatMap(splitOptions).map(option=>option.trim()).filter(Boolean)
    .map(option=>{
      const equal=option.indexOf('=');
      return equal<0?[option.toLowerCase(),true]:[option.slice(0,equal).trim().toLowerCase(),option.slice(equal+1).trim()];
    });
}

// Hyperref appearance flags shared by link rendering and PDF export. Later
// options override earlier ones, and hidelinks wins over colorlinks.
export function hyperrefAppearance(options=[]){
  const config={colorlinks:false,hidelinks:false,linktocpage:false,pagebackref:false,
    pdfpagelabels:false,plainpages:false,hypertexnames:true,border:null,colors:{},diagnostics:[],
    bookmarks:false,bookmarksnumbered:false,bookmarksopen:false,bookmarksopenlevel:null,
    bookmarksdepth:null,hyperindex:false,backref:null};
  for(const [key,value] of optionPairs(options)){
    if(key==='colorlinks') config.colorlinks=value===true||value==='true';
    else if(key==='hidelinks') config.hidelinks=value===true||value==='true';
    else if(key==='linktocpage') config.linktocpage=value===true||value==='true';
    else if(key==='pagebackref') config.pagebackref=value===true||value==='true';
    else if(key==='pdfpagelabels') config.pdfpagelabels=value===true||value==='true';
    else if(key==='plainpages') config.plainpages=value!=='false';
    else if(key==='hypertexnames') config.hypertexnames=value!=='false';
    else if(key==='bookmarks') config.bookmarks=value!=='false';
    else if(key==='bookmarksnumbered') config.bookmarksnumbered=value!=='false';
    else if(key==='bookmarksopen') config.bookmarksopen=value!=='false';
    else if(key==='bookmarksopenlevel') config.bookmarksopenlevel=value;
    else if(key==='bookmarksdepth') config.bookmarksdepth=value;
    else if(key==='hyperindex') config.hyperindex=value!=='false';
    else if(key==='backref') config.backref=value;
    else if(key==='pdfborder') config.border=String(value).replace(/^\{|\}$/g,'').trim();
    else if(['linkcolor','citecolor','urlcolor','filecolor','anchorcolor','allcolors'].includes(key)){
      const {value:color,diagnostic}=evaluateColor(value);
      if(diagnostic) config.diagnostics.push(diagnostic);
      const names=key==='allcolors'?['link','cite','url','file','anchor']:[key.replace('color','')];
      for(const name of names) config.colors[name]=color;
    }
  }
  if(config.hidelinks){config.colorlinks=false;config.border='0 0 0';}
  return config;
}

// Unicode/PDF metadata and the initial viewer state. Values keep their source
// spelling; `plainMetadata` only removes TeX grouping for comparison.
export function hyperrefMetadata(options=[]){
  const metadata={unicode:false,encoding:null,title:null,author:null,subject:null,keywords:null,
    creator:null,useTitle:false,startView:null,view:null,startPage:null,raiseLinks:false};
  for(const [key,value] of optionPairs(options)){
    if(key==='unicode') metadata.unicode=value!=='false';
    else if(key==='pdfencoding') metadata.encoding=value;
    else if(key==='pdfusetitle') metadata.useTitle=value!=='false';
    else if(key==='pdfstartview') metadata.startView=value;
    else if(key==='pdfview') metadata.view=value;
    else if(key==='pdfstartpage') metadata.startPage=value;
    else if(key==='raiselinks') metadata.raiseLinks=value!=='false';
    else if(['pdfauthor','pdftitle','pdfsubject','pdfkeywords','pdfcreator'].includes(key)){
      const name=key.slice(3);
      metadata[name]=value;
    }
  }
  return metadata;
}
export function plainMetadata(value){
  return String(value??'').replace(/\\[A-Za-z]+\s*/g,'').replace(/[{}]/g,'').trim();
}

// URL break points: the url package allows breaks after its punctuation set;
// xurl widens that to most characters, and `hyphens` adds the hyphen.
const URL_BREAKS=new Set(['/','.',':',';',',','?','&','=','_','#','~','%','}','{']);
export function urlBreakPoints(url,{hyphens=false,xurl=false}={}){
  const points=[];
  for(let index=1;index<url.length-1;index++){
    const char=url[index];
    if(URL_BREAKS.has(char)||xurl) points.push(index);
    else if(hyphens&&char==='-') points.push(index);
  }
  return points;
}

export function declaredPackages(preamble) {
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
  const pattern = /\\(?:usepackage|RequirePackage)(?![A-Za-z])/g;
  for (let match; (match = pattern.exec(source));) {
    if (visible[match.index] !== '\\') continue;
    let cursor = skipTrivia(source, pattern.lastIndex);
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
  const push = (name, optionsRaw, optionsFrom, from, to, opaque, reason) =>
    records.push({name, optionsRaw, optionsFrom, from, to, opaque, reason});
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
    let cursor = skipTrivia(masked, end), optionsRaw = null, optionsFrom = null, optionsOpaque = false;
    if (masked[cursor] === '[') {
      const optionEnd = groupEnd(masked, cursor);
      if (optionEnd < 0) continue;
      optionsRaw = text.slice(cursor + 1, optionEnd - 1);
      optionsFrom = cursor + 1;
      optionsOpaque = /[\\#]/.test(withoutComments(optionsRaw));
      cursor = skipTrivia(masked, optionEnd);
    }
    if (masked[cursor] !== '{') continue;
    const listEnd = groupEnd(masked, cursor);
    if (listEnd < 0) continue;
    const list = withoutComments(text.slice(cursor + 1, listEnd - 1));
    if (/[\\#{}]/.test(list)) {
      push(list.trim(), optionsRaw, optionsFrom, index, listEnd, true, 'Package list is not literal; not interpreted by the frontend.');
      continue;
    }
    const reason = condition ? 'Declared under a conditional; not interpreted by the frontend.'
      : optionsOpaque ? 'Options are not literal; not interpreted by the frontend.' : null;
    for (const part of list.split(',')) {
      const name = part.trim();
      if (name) push(name, optionsRaw, optionsFrom, index, listEnd, Boolean(reason), reason);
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

// LaTeX loads a package at most once. A later \usepackage with the same
// options is a harmless repeat; a different option set is an option clash and
// the first load remains in force. Every record keeps its ordered options and
// exact source range so a patch can target one declaration without rewriting
// the preamble.
export function packageConfiguration(preamble = '', { engine = 'xelatex' } = {}) {
  const loads = [], packages = new Map(), repeatedLoads = [], optionClashes = [];
  const optionKey = options => [...new Set(options.map(option =>
    option && typeof option === 'object' ? option.semantic : option).filter(Boolean))]
    .sort().join('\u0000');
  for (const [index, record] of packageDeclarations(preamble).entries()) {
    const options = record.optionsRaw === null
      ? [] : readOptionList(record.optionsRaw, record.optionsFrom);
    const load = {...record, index, position: record.from, options,
      semanticOptions: options.map(option => option.semantic).filter(Boolean)};
    loads.push(load);
    const previous = packages.get(record.name);
    if (!previous) {
      packages.set(record.name, {name: record.name, loads: [load], opaque: record.opaque,
        options, optionsRaw: record.optionsRaw, from: record.from, to: record.to});
      continue;
    }
    const identical = optionKey(previous.loads[0].semanticOptions) === optionKey(load.semanticOptions);
    const repeat = {name: record.name, position: record.from, digest: record.index,
      firstPosition: previous.from, identical, clash: !identical,
      options, firstOptions: previous.loads[0].options};
    load.repeated = true;
    load.identical = identical;
    load.clash = !identical;
    previous.loads.push(load);
    repeatedLoads.push(repeat);
    if (!identical) optionClashes.push(repeat);
  }
  return {engine, loads, packages: [...packages.values()], repeatedLoads, optionClashes};
}

const GRAPHICS_PACKAGES = new Set(['graphicx', 'graphics']);
const GRAPHICS_DRIVERS = new Set(['xetex', 'pdftex', 'dvips', 'dvipdfm', 'dvipdfmx',
  'luatex', 'vtex', 'textures', 'dvipsone', 'dviwin', 'pctexps', 'pctexwin',
  'pctex32', 'oztex', 'tcidvi', 'truetex']);
const ENGINE_DRIVERS = {xelatex: 'xetex', lualatex: 'luatex', pdflatex: 'pdftex'};

function graphicsDriverOption(options) {
  for (const option of options) {
    const key = String(option.key ?? '').toLowerCase();
    const value = option.value === null ? null : String(option.value).trim().toLowerCase();
    if (key === 'driver' && value) return value;
    if (option.value === null && GRAPHICS_DRIVERS.has(key)) return key;
    if (key === '...') return '...';
  }
  return null;
}

function graphicsPackageConfiguration(entry, engine) {
  const first = entry.loads[0], options = first.options;
  const fallback = ENGINE_DRIVERS[engine] ?? 'xetex';
  const explicitDriver = graphicsDriverOption(options);
  const unknown = explicitDriver === '...';
  const driver = unknown ? fallback : explicitDriver ?? fallback;
  const opaque = entry.loads.some(load => load.opaque);
  let draft = false, demo = false, finalOption = false, modeOption = null;
  for (const option of options) {
    const key = String(option.key ?? '').toLowerCase();
    if (key === 'draft') {draft = true; finalOption = false; modeOption = 'draft';}
    else if (key === 'final') {draft = false; finalOption = true; modeOption = 'final';}
    else if (key === 'demo') {demo = option.value === null || option.value === 'true'; modeOption = 'demo';}
  }
  const supported = !opaque && !unknown && driver === fallback;
  return {
    interface: entry.name, package: entry.name, engine,
    driver, explicitDriver, fallbackDriver: fallback, supported, unknown,
    ...(supported ? {} : {unsupportedReason: opaque
      ? 'Options are not literal; the source is preserved unchanged.'
      : unknown
        ? 'Unknown graphics driver option; the source is preserved unchanged.'
        : 'Explicit '+driver+' driver is not the '+fallback+' driver selected by '+engine+'.'}),
    draft, final: !draft, finalOption, demo, mode: demo ? 'demo' : draft ? 'draft' : 'final',
    options, optionsRaw: entry.optionsRaw, from: entry.from, to: entry.to,
    loads: entry.loads, clash: entry.loads.some(load => load.clash),
    opaque,
  };
}

// graphicx and graphics are distinct interfaces (keyval vs classic), so both
// declarations are reported in source order. A document that loads both keeps
// two configurations; no option is rewritten to the engine's default.
export function graphicsConfigurations(preamble = '', options = {}) {
  const configuration = packageConfiguration(preamble, options);
  return configuration.packages
    .filter(entry => GRAPHICS_PACKAGES.has(entry.name))
    .map(entry => graphicsPackageConfiguration(entry, configuration.engine));
}

// The document-scoped graphics configuration is graphicx when present, else
// the classic graphics interface. Callers that need both use the plural form.
export function graphicsConfiguration(preamble = '', options = {}) {
  const configurations = graphicsConfigurations(preamble, options);
  return configurations.find(config => config.interface === 'graphicx') ?? configurations[0] ?? null;
}

// Ordered options of every load of one package, preserving empty slots.
export function packageOptions(preamble, name, options = {}) {
  const entry = packageConfiguration(preamble, options).packages.find(pkg => pkg.name === name);
  return entry ? entry.loads.flatMap(load => load.options) : [];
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
  // titlepages is a collection of example title-page commands, not a
  // \maketitle provider. Its presence must not turn a \\title declaration into
  // an invented standard title page in the exported source.
  if (/\\title\s*\{/.test(metadata) && !hasTitleCommand(body) && !titlePageProviders(start).titlepages) {
    body = '\\maketitle' + eol + eol + body;
  }
  const separator = body && !body.endsWith('\n') ? eol : '';
  return preamble + body + separator + end;
}
