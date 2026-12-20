import { theoremNames, theoremEnvironments } from './theorem.mjs';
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
  { name: 'enumitem', pattern: /\\begin\{(?:itemize|enumerate)\}\[/, satisfies: ['enumerate'] },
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
  const pattern = /\\(?:usepackage|RequirePackage|PassOptionsToPackage)(?![A-Za-z])/g;
  for (let match; (match = pattern.exec(source));) {
    if (visible[match.index] !== '\\') continue;
    let cursor = skipTrivia(source, pattern.lastIndex);
    const pass = match[0] === '\\PassOptionsToPackage';
    if (source[cursor] === (pass ? '{' : '[')) {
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
// `scope` separates a document preamble load from the invalid grouped/body or
// conditional forms, so a local declaration is never merged into the effective
// document-scoped options.
export function packageDeclarations(preamble = '', {includeLoadInputs = false} = {}) {
  const text = String(preamble || '');
  const masked = maskedForScan(text);
  const records = [];
  let condition = 0, skipOperand = false;
  const push = (name, optionsRaw, optionsFrom, from, to, opaque, reason, scope, metadata) =>
    records.push({name, rawName: name, optionsRaw, optionsFrom, from, to, opaque, reason, scope, ...metadata});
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
    const pass = value === '\\PassOptionsToPackage';
    if (!packageCommands.has(value) && !(pass && includeLoadInputs)) continue;
    const scope = condition ? 'conditional' : token.topLevel ? 'document' : 'group';
    let cursor = skipTrivia(masked, end), optionsRaw = null, optionsFrom = null, optionsOpaque = false;
    if (masked[cursor] === (pass ? '{' : '[')) {
      const optionEnd = groupEnd(masked, cursor);
      if (optionEnd < 0) continue;
      optionsRaw = text.slice(cursor + 1, optionEnd - 1);
      optionsFrom = cursor + 1;
      optionsOpaque = /[\\#]/.test(withoutComments(optionsRaw));
      cursor = skipTrivia(masked, optionEnd);
    }
    if (pass && optionsRaw === null) continue;
    if (masked[cursor] !== '{') continue;
    const listEnd = groupEnd(masked, cursor);
    if (listEnd < 0) continue;
    const list = withoutComments(text.slice(cursor + 1, listEnd - 1));
    const releaseAt = includeLoadInputs && !pass ? skipTrivia(text, listEnd) : -1;
    const releaseEnd = text[releaseAt] === '[' ? groupEnd(text, releaseAt) : -1;
    const metadata = pass ? {passOptions: true} : releaseEnd > 0
      ? {releaseRaw: text.slice(releaseAt + 1, releaseEnd - 1), releaseFrom: releaseAt + 1}
      : undefined;
    const declarationEnd = releaseEnd > 0 ? releaseEnd : listEnd;
    if (/[\\#{}]/.test(list)) {
      push(list.trim(), optionsRaw, optionsFrom, index, declarationEnd, true,
        'Package list is not literal; not interpreted by the frontend.', scope, metadata);
      continue;
    }
    const reason = condition ? 'Declared under a conditional; not interpreted by the frontend.'
      : optionsOpaque ? 'Options are not literal; not interpreted by the frontend.' : null;
    for (const part of pass ? [list] : list.split(',')) {
      const name = part.trim();
      if (name) push(name, optionsRaw, optionsFrom, index, declarationEnd, Boolean(reason), reason, scope, metadata);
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

// LaTeX loads a package at most once. A later \usepackage with options that
// are already in force (an identical or reordered list, or a subset) is a
// harmless repeat. A repeat that asks for a new option is an option clash and
// the first load's options remain in force, so `effectiveOptions` never takes
// the clashing list. Only document-scoped declarations are effective; grouped,
// body or conditional declarations are reported but never merged. Every record
// keeps its ordered options and exact source range so a patch can target one
// declaration without rewriting the preamble.
export function packageConfiguration(preamble = '', {engine = 'xelatex', includeLoadInputs = false} = {}) {
  const loads = [], packages = new Map(), repeatedLoads = [], optionClashes = [],
    latexOptionClashes = [], ignoredDeclarations = [], passedOptions = [];
  const optionKey = options => [...new Set(options.map(option =>
    option && typeof option === 'object' ? option.semantic : option).filter(Boolean))]
    .sort().join('\u0000');
  for (const [index, record] of packageDeclarations(preamble, {includeLoadInputs}).entries()) {
    const options = record.optionsRaw === null
      ? [] : readOptionList(record.optionsRaw, record.optionsFrom);
    const semanticOptions = options.map(option => option.semantic).filter(Boolean);
    const load = {...record, index, position: record.from, rawName: record.name,
      scope: record.scope ?? 'document', options, semanticOptions, optionKeys: semanticOptions};
    if (record.passOptions) {
      passedOptions.push(load);
      continue;
    }
    loads.push(load);
    if (load.scope !== 'document') {
      ignoredDeclarations.push(load);
      continue;
    }
    const previous = packages.get(record.name);
    if (!previous) {
      packages.set(record.name, {name: record.name, rawName: record.name, loads: [load],
        opaque: record.opaque, options, optionsRaw: record.optionsRaw, from: record.from,
        to: record.to, order: index, effectiveOptions: options,
        effectiveOptionKeys: semanticOptions});
      continue;
    }
    const identical = optionKey(previous.effectiveOptionKeys) === optionKey(load.semanticOptions);
    const effectiveKeys = new Set(previous.effectiveOptionKeys);
    const addedOptions = load.options.filter(option =>
      option.semantic && !effectiveKeys.has(option.semantic));
    const repeat = {name: record.name, position: record.from, digest: record.index,
      firstPosition: previous.from, identical, clash: !identical,
      subset: addedOptions.length === 0, latexClash: addedOptions.length > 0,
      addedOptions, options, firstOptions: previous.loads[0].options,
      effectiveOptions: previous.effectiveOptions};
    load.repeated = true;
    load.identical = identical;
    load.clash = !identical;
    load.addedOptions = addedOptions;
    previous.loads.push(load);
    repeatedLoads.push(repeat);
    if (!identical) optionClashes.push(repeat);
    if (addedOptions.length) latexOptionClashes.push(repeat);
  }
  return {engine, loads, packages: [...packages.values()], repeatedLoads, optionClashes,
    latexOptionClashes, ignoredDeclarations, ...(includeLoadInputs && {passedOptions})};
}

const SCIENTIFIC_PACKAGES = new Set([
  'mathrsfs', 'braket', 'bm', 'stmaryrd', 'bbm', 'latexsym', 'siunitx', 'gensymb',
  'mathabx', 'nicefrac', 'dsfont', 'relsize', 'wasysym', 'mathdots', 'MnSymbol',
  'extarrows', 'yhmath', 'cancel', 'colonequals', 'mathbbol', 'mathtext',
  'mleftright', 'units', 'upgreek', 'eurosym', 'mathalfa', 'mathe', 'polynom',
  'sansmath', 'tensor', 'autobreak', 'bbold', 'calrsfs', 'dutchcal', 'faktor',
  'hieroglf', 'hpstatement', 'mathalpha', 'mathenv', 'old-arrows', 'physics',
  'scalerel', 'cmll', 'dingbat', 'esint', 'ifsym', 'mhchem', 'pbsi', 'pbsifont',
  'phaistos', 'rsphrase', 'skull', 'steinmetz',
]);

// Oracle versions describe the local comparison target, not the version a
// project will load. A project can shadow any .sty with its own file.
const SCIENTIFIC_REFERENCE_VERSIONS = new Map([
  ['mathalpha', '1.145'], ['mathrsfs', '1.0'], ['siunitx', '3.4.6'],
  ['nicefrac', '0.9b'], ['units', '0.9b'],
]);

function scientificReferenceVersion(name, release) {
  const requested = withoutComments(release ?? '').trim();
  if (requested.startsWith('=')) {
    const releaseId = requested.slice(1).trim();
    if (name === 'siunitx') {
      if (releaseId === '2' || releaseId === 'v2') return '2.8e';
      const date = releaseId.replaceAll('/', '-');
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= '2010-05-23') {
        return date < '2021-05-17' ? '2.8e' : SCIENTIFIC_REFERENCE_VERSIONS.get(name);
      }
    }
    return null;
  }
  return SCIENTIFIC_REFERENCE_VERSIONS.get(name) ?? null;
}

function kernelOptionKey(option) {
  // Spaces around an equals sign do not distinguish LaTeX package options.
  // Keep the original key/value tokens and source spans on the declaration.
  return option.value === null ? option.key : option.key + '=' + option.value;
}

export function scientificPackageConfiguration(preamble = '') {
  const {loads, packages, ignoredDeclarations, passedOptions} = packageConfiguration(preamble, {includeLoadInputs: true});
  const declarations = loads.filter(load => SCIENTIFIC_PACKAGES.has(load.name));
  const passes = passedOptions.filter(load => SCIENTIFIC_PACKAGES.has(load.name));
  const records = [...declarations, ...passes].sort((a, b) => a.index - b.index);
  const states = new Map();
  const optionClashes = [];
  const stateFor = name => {
    if (!states.has(name)) states.set(name, {registered: [], effectiveOptions: null});
    return states.get(name);
  };
  for (const load of records) {
    const state = stateFor(load.name);
    if (load.scope !== 'document' || load.opaque) {
      state.uncertain = true;
      if (!state.owner) state.unresolvedOwner = true;
      const required = load.name === 'mathalfa' ? 'mathalpha' : load.name === 'units' ? 'nicefrac' : null;
      if (required && !load.passOptions) {
        const target = stateFor(required);
        target.uncertain = true;
        if (!target.owner) target.unresolvedOwner = true;
      }
      continue;
    }
    if (load.passOptions) {
      state.registered = [...state.registered, ...load.options];
      continue;
    }
    if (state.owner) {
      if (state.uncertain) continue;
      const keys = new Set(state.registered.map(kernelOptionKey));
      const addedOptions = load.options.filter(option => option.key && !keys.has(kernelOptionKey(option)));
      if (addedOptions.length) optionClashes.push({name: load.name, position: load.from,
        firstPosition: state.owner.from, addedOptions, effectiveOptions: state.effectiveOptions});
      continue;
    }
    state.owner = load;
    state.registered = [...state.registered, ...load.options];
    state.effectiveOptions = state.unresolvedOwner ? null : state.registered;
    if (load.name === 'mathalfa') {
      // RequirePackageWithOptions replaces the registered option list even
      // when mathalpha is already loaded. Its executed options stay fixed.
      const target = stateFor('mathalpha');
      target.uncertain ||= state.uncertain;
      target.registered = state.registered;
      if (!target.owner) {
        target.owner = load;
        target.effectiveOptions = target.unresolvedOwner || target.uncertain ? null : state.effectiveOptions;
      }
    }
    if (load.name === 'units') {
      // units processes tight/loose itself and passes the remaining options
      // to nicefrac before requiring it.
      const target = stateFor('nicefrac');
      target.uncertain ||= state.uncertain;
      const passed = state.registered.filter(option => option.key && !['tight', 'loose'].includes(kernelOptionKey(option)));
      target.registered = [...target.registered, ...passed];
      if (!target.owner) {
        target.owner = load;
        target.effectiveOptions = target.unresolvedOwner || target.uncertain ? null : target.registered;
      }
    }
  }
  const alpha = states.get('mathalpha');
  const providers = packages.filter(entry => SCIENTIFIC_PACKAGES.has(entry.name)).map(entry => {
    const state = states.get(entry.name);
    const owner = state.owner ?? entry.loads[0];
    const release = owner.releaseRaw ?? null;
    const referenceVersion = scientificReferenceVersion(entry.name, release);
    const projectOwned = entry.name === 'mathe' || entry.name === 'pbsifont';
    const diagnostics = [];
    if (state.uncertain) diagnostics.push({code: 'unresolved-package-options'});
    if (optionClashes.some(clash => clash.name === entry.name)) diagnostics.push({code: 'package-option-clash'});
    if (release?.trim().startsWith('=') && referenceVersion === null) {
      diagnostics.push({code: 'unverified-package-release'});
    }
    if (entry.name === 'siunitx' && referenceVersion === '3.4.6') {
      for (const option of state.effectiveOptions ?? []) {
        if (option.key === 'per') diagnostics.push({code: 'siunitx-unknown-option', option});
        if (option.key === 'binary-units') {
          diagnostics.push({code: 'siunitx-removed-option', severity: 'warning', option});
        }
      }
    }
    return {...entry, owner, effectiveOptions: state.effectiveOptions,
      effectiveOptionKeys: state.effectiveOptions?.map(kernelOptionKey) ?? null,
      release, referenceVersion, projectOwned, diagnostics,
      capability: diagnostics.some(diagnostic => diagnostic.severity !== 'warning') ? 'diagnostic' : 'raw'};
  });
  return {
    declarations, providers, passedOptions: passes,
    dependencies: Array.from(states, ([name, state]) => ({name, owner: state.owner,
      effectiveOptions: state.effectiveOptions, referenceVersion: scientificReferenceVersion(name, null)}))
      .filter(({name, owner}) => owner && owner.name !== name),
    ignoredDeclarations: ignoredDeclarations.filter(load => SCIENTIFIC_PACKAGES.has(load.name)),
    mathalpha: alpha?.owner ? {owner: alpha.owner, effectiveOptions: alpha.effectiveOptions,
      referenceVersion: scientificReferenceVersion('mathalpha', alpha.owner.releaseRaw)} : null,
    optionClashes,
  };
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

// Block 3A: the packages that participate in citations, bibliographies,
// indexes and glossaries. The view below is read-only: it reports the first
// document-scoped load from packageConfiguration(), its verbatim option
// spellings, placeholders and opaque declarations. It never interprets or
// rewrites the declaration and never runs XeLaTeX/Biber/BibTeX/makeindex/xindy.
const REFERENCE_PACKAGE_PROVIDERS = new Map([
  ['makeidx', {role: 'index'}],
  ['imakeidx', {role: 'index'}],
  ['index', {role: 'index'}],
  ['biblatex', {role: 'bibliography', backend: 'biber', environments: ['refsection', 'refsegment']}],
  ['biblatex-chicago', {role: 'bibliography', backend: 'biber'}],
  ['cite', {role: 'citation', backend: 'bibtex'}],
  ['natbib', {role: 'citation', backend: 'bibtex'}],
  ['acronym', {role: 'acronym', environments: ['acronym'],
    versionCapabilities: {pinnedVersion: '1.50', pinnedDate: '2025/01/17',
      strictOptions: [], environments: ['acronym']}}],
  ['acro', {role: 'acronym', versionSensitiveOptions: ['accsupp'],
    versionCapabilities: {pinnedVersion: '3.8', pinnedDate: '2022/04/01',
      strictOptions: [], loadOptionAccsupp: false, propertyAccsupp: false,
      actualTextProperties: ['short-acc', 'long-acc', 'alt-acc', 'foreign-acc', 'extra-acc'],
      accsuppRewrite: false}}],
  ['glossaries', {role: 'glossary', environments: ['theglossary'],
    versionCapabilities: {pinnedVersion: '4.56', pinnedDate: '2025/03/03',
      strictOptions: ['sort=use', 'nonumberlist', 'xindy', 'toc', 'section=section'],
      environments: ['theglossary'], loadsGlossaries: false, changesDefaults: false}}],
  ['glossaries-extra', {role: 'glossary', environments: ['theglossary'],
    versionCapabilities: {pinnedVersion: '1.57', pinnedDate: '2025/03/04',
      strictOptions: ['postpunc=;', 'postpunc=none'],
      environments: ['theglossary'], loadsGlossaries: true, changesDefaults: true,
      postpuncLiteral: ';', nopostdotFalse: true}}],
  ['amsrefs', {role: 'bibliography', environments: ['bibdiv', 'biblist']}],
  ['jurabib', {role: 'bibliography', backend: 'bibtex', citationModel: 'jurabib-legal',
    capabilities: ['historical-legal-citations'], conflicts: ['biblatex', 'biblatex-chicago', 'hicite']}],
  ['europasscv-bibliography', {role: 'bibliography', classSpecific: true,
    citationModel: 'biblatex', requiredClass: 'europasscv', requires: ['biblatex'],
    capabilities: ['class-scoped-bibliography', 'tabular-bibliography']}],
  ['hicite', {role: 'citation', citationModel: 'hicite-legal',
    capabilities: ['legal-citations'], conflicts: ['cite', 'natbib', 'biblatex-chicago', 'jurabib']}],
]);

function declaredDocumentClass(preamble = '') {
  const text = String(preamble ?? '');
  const masked = maskedForScan(text);
  for (const token of sourceStructure(masked)) {
    if (!token.topLevel || token.kind !== 'command' || token.value !== '\\documentclass') continue;
    let cursor = skipTrivia(masked, token.end);
    if (masked[cursor] === '[') {
      const end = groupEnd(masked, cursor);
      if (end < 0) return null;
      cursor = skipTrivia(masked, end);
    }
    if (masked[cursor] !== '{') return null;
    const end = groupEnd(masked, cursor);
    if (end < 0) return null;
    const name = text.slice(cursor + 1, end - 1).trim().toLowerCase();
    return /^[a-z0-9_-]+$/.test(name) ? name : null;
  }
  return null;
}

function referenceProviderEntry(entry, descriptor, configuration, documentClass) {
  const load = entry.loads[0];
  const options = load.options ?? [];
  const semanticOptions = load.semanticOptions ?? [];
  const placeholderOptions = options
    .filter(option => option.key === '...' || option.semantic === '...' ||
      /^\.\.\.$/.test(String(option.value ?? '').trim()))
    .map(option => option.raw.trim());
  const placeholder = placeholderOptions.length > 0 ||
    semanticOptions.some(option => option === '...');
  const opaque = Boolean(load.opaque || entry.opaque);
  let backend = null, backendExplicit = false, unsupportedBackend = null;
  if (descriptor.backend) {
    backend = descriptor.backend;
    for (const option of options) {
      if (String(option.key ?? '').toLowerCase() !== 'backend') continue;
      const value = String(option.value ?? '').trim().toLowerCase();
      backendExplicit = true;
      if (value === 'biber' || value === 'bibtex') backend = value;
      else {backend = null; unsupportedBackend = option.semantic;}
    }
  }
  const versionSensitiveOptions = (descriptor.versionSensitiveOptions ?? [])
    .filter(key => options.some(option => String(option.key ?? '').toLowerCase() === key));
  const flags = [
    ...(placeholder ? ['placeholder'] : []),
    ...(opaque ? ['opaque'] : []),
    ...(descriptor.classSpecific ? ['class-specific'] : []),
    ...(versionSensitiveOptions.length ? ['version-sensitive'] : []),
  ];
  const requires = descriptor.requires ?? [];
  const missingRequirements = requires
    .filter(name => !configuration.packages.some(pkg => pkg.name === name));
  const requiredClass = descriptor.requiredClass ?? null;
  const classMatched = requiredClass ? documentClass === requiredClass : null;
  const conflicts = (descriptor.conflicts ?? [])
    .filter(name => configuration.packages.some(pkg => pkg.name === name));
  return {
    name: entry.name, role: descriptor.role, order: entry.order,
    optionsRaw: load.optionsRaw, from: load.from, to: load.to,
    options, semanticOptions, placeholder, placeholderOptions, opaque,
    executable: !placeholder && !opaque,
    backend: placeholder || opaque ? null : backend,
    backendExplicit, ...(unsupportedBackend ? {unsupportedBackend} : {}),
    environments: descriptor.environments ?? [], flags,
    citationModel: descriptor.citationModel ?? null,
    capabilities: descriptor.capabilities ?? [],
    requires: [...requires], missingRequirements,
    requiredClass, classMatched,
    requiresSatisfied: missingRequirements.length === 0 &&
      (requiredClass === null || classMatched),
    conflicts,
    ...(descriptor.versionCapabilities ? {versionCapabilities: {...descriptor.versionCapabilities}} : {}),
    loads: entry.loads,
    repeatedLoads: configuration.repeatedLoads.filter(repeat => repeat.name === entry.name),
    optionClashes: configuration.optionClashes.filter(repeat => repeat.name === entry.name),
  };
}

// Static provider/capability boundary for block 3A. Provider families are
// reported separately rather than merged: biblatex, natbib/cite and jurabib
// own the same citation facilities and must not be combined silently.
export function referencePackageConfiguration(preamble = '', options = {}) {
  const configuration = packageConfiguration(preamble, options);
  const documentClass = declaredDocumentClass(preamble);
  const providers = configuration.packages
    .map((entry, index) => ({entry, descriptor: REFERENCE_PACKAGE_PROVIDERS.get(entry.name), index}))
    .filter(({descriptor}) => descriptor)
    .map(({entry, descriptor}) =>
      referenceProviderEntry(entry, descriptor, configuration, documentClass));
  const byName = {};
  const families = {bibliography: [], citation: [], index: [], glossary: [], acronym: []};
  for (const provider of providers) {
    byName[provider.name] = provider;
    if (families[provider.role]) families[provider.role].push(provider.name);
  }
  const conflicts = providers.flatMap(provider => provider.conflicts.map(name => ({
    provider: provider.name, conflictsWith: name,
  })));
  return {
    engine: configuration.engine, documentClass,
    providers, byName, families, conflicts,
    placeholders: providers.filter(provider => provider.placeholder)
      .map(provider => ({name: provider.name, optionsRaw: provider.optionsRaw})),
    ignoredDeclarations: configuration.ignoredDeclarations
      .filter(load => REFERENCE_PACKAGE_PROVIDERS.has(load.name)),
  };
}

// Version-sensitive provider capability. This view is static and pinned to
// the TeX Live 2025 packages verified by the Step 11 evidence; it never probes
// a TeX installation from the browser and never rewrites a source option.
export function acronymVersionCapability(provider) {
  if (!provider || provider.role !== 'acronym' || !provider.versionCapabilities) return null;
  const capability = provider.versionCapabilities;
  if (provider.name === 'acro') {
    return {
      name: 'acro', version: capability.pinnedVersion, date: capability.pinnedDate,
      loadOptionAccsupp: capability.loadOptionAccsupp,
      propertyAccsupp: capability.propertyAccsupp,
      actualTextProperties: [...capability.actualTextProperties],
      rewriteAccsupp: capability.accsuppRewrite,
    };
  }
  return {
    name: provider.name, version: capability.pinnedVersion, date: capability.pinnedDate,
    strictOptions: [...capability.strictOptions],
    environments: [...capability.environments],
  };
}

// Pinned static capability for the installed glossaries / glossaries-extra
// pair. glossaries-extra loads glossaries internally but keeps a separate
// interface, version and default punctuation semantics.
export function glossaryVersionCapability(provider) {
  if (!provider || provider.role !== 'glossary' || !provider.versionCapabilities) return null;
  const capability = provider.versionCapabilities;
  return {
    name: provider.name, version: capability.pinnedVersion, date: capability.pinnedDate,
    strictOptions: [...capability.strictOptions],
    environments: [...capability.environments],
    loadsGlossaries: capability.loadsGlossaries,
    changesDefaults: capability.changesDefaults,
    ...(provider.name === 'glossaries-extra' ? {
      postpuncLiteral: capability.postpuncLiteral,
      nopostdotFalse: capability.nopostdotFalse,
    } : {}),
  };
}

const SETSPACE_SPACING_OPTIONS = ['singlespacing', 'onehalfspacing', 'doublespacing'];

// The four packages that change the paragraph frame (parskip, indentfirst,
// setspace and leading) keep their real option spellings. parskip's
// DeclareStringOption keys distinguish "absent" from a bare key: plain
// `parskip` uses 0pt plus 1fil for \parfillskip, while `parskip[parfill]`
// uses 30pt plus 1fil, and `indent` with no value keeps the current
// \parindent. The effective options are the first load's list, as in LaTeX.
export function paragraphPackageConfiguration(preamble = '') {
  const configuration = packageConfiguration(preamble, {engine: 'xelatex'});
  const entry = name => configuration.packages.find(pkg => pkg.name === name) ?? null;
  const firstOptions = name => entry(name)?.loads[0]?.options ?? [];
  const optionState = (options, key) => {
    let found = {present: false, value: null};
    for (const option of options) {
      if (String(option.key ?? '').toLowerCase() !== key) continue;
      found = {present: true, value: option.value === null ? null : option.value};
    }
    return found;
  };
  const parskipEntry = entry('parskip');
  const parskipOptions = firstOptions('parskip');
  const setspaceOptions = firstOptions('setspace')
    .map(option => option.semantic ?? option.key).filter(Boolean);
  const setspaceSpacing = setspaceOptions
    .filter(option => SETSPACE_SPACING_OPTIONS.includes(option)).at(-1) ?? null;
  return {
    parskip: {
      loaded: Boolean(parskipEntry),
      options: parskipEntry?.loads[0]?.semanticOptions ?? [],
      indent: optionState(parskipOptions, 'indent'),
      parfill: optionState(parskipOptions, 'parfill'),
      skip: optionState(parskipOptions, 'skip'),
      tocskip: optionState(parskipOptions, 'tocskip'),
    },
    setspace: {
      loaded: Boolean(entry('setspace')),
      options: entry('setspace')?.loads[0]?.semanticOptions ?? [],
      spacing: setspaceSpacing,
      nodisplayskipstretch: setspaceOptions.includes('nodisplayskipstretch'),
    },
    indentfirst: Boolean(entry('indentfirst')),
    leading: Boolean(entry('leading')),
    inline: inlinePackageConfiguration(preamble, configuration),
  };
}

// Inline spacing/decoration packages. Their option spellings change real
// paragraph behaviour (ragged2e's document default, hyphenat[ none ], ulem's
// \emph redefinition), so they are resolved separately from the general
// package loader rather than being collapsed to a name.
const RAGGED2E_OPTIONS = new Set(['document', 'originalcommands', 'newcommands',
  'originalparameters', 'newparameters', 'raggedrightboxes', 'footnotes']);
const HYPHENAT_OPTIONS = new Set(['none', 'htt']);
const ULEM_OPTIONS = new Set(['normalem', 'ULforem', 'UWforbf', 'normalbf']);
const LETTRINE_LENGTH_KEYS = new Set(['findent', 'nindent', 'slope', 'novskip']);
const LETTRINE_FRACTION_KEYS = new Set(['lhang', 'loversize', 'lraise']);
const LETTRINE_COUNT_KEYS = new Set(['lines', 'depth']);

// Smallest literal evaluation of the lettrine keys: lengths stay as written so
// the layout can convert them against the local em, while fractions and counts
// are numeric. Unknown keys are reported, never guessed.
function lettrineOptionValue(key, value) {
  const text = String(value ?? '').trim();
  if (LETTRINE_COUNT_KEYS.has(key)) {
    return /^[+-]?\d+$/.test(text) ? Number(text) : null;
  }
  if (LETTRINE_FRACTION_KEYS.has(key)) {
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ? Number(text) : null;
  }
  if (LETTRINE_LENGTH_KEYS.has(key)) {
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:sp|pt|bp|pc|in|cm|mm|em|ex)$/.test(text)
      ? text : null;
  }
  return text || null;
}

// ragged2e's documented defaults: originalcommands and newparameters. The
// `document` option installs \RaggedRight at \begin{document}, so it changes
// the document-wide default justification rather than a per-paragraph
// text-align. `normalem` is the only ulem option that keeps \emph italic; the
// bare package (P1061) leaves \ULforem in force.
export function inlinePackageConfiguration(preamble = '', configuration = null) {
  const resolved = configuration ?? packageConfiguration(preamble, {engine: 'xelatex'});
  const entry = name => resolved.packages.find(pkg => pkg.name === name) ?? null;
  const first = name => entry(name)?.loads[0] ?? null;
  const options = record => (record?.options ?? []).map(option => option.semantic)
    .filter(Boolean);
  const keys = list => list.map(option => String(option).split('=')[0].trim().toLowerCase());
  const lastKey = (list, names) => {
    for (let index = list.length - 1; index >= 0; index--) {
      if (names.includes(keys([list[index]])[0])) return list[index];
    }
    return null;
  };

  const raggedLoad = first('ragged2e');
  const raggedOptions = options(raggedLoad);
  const raggedKeys = keys(raggedOptions);
  const unknownRagged = raggedKeys.filter(key => !RAGGED2E_OPTIONS.has(key));
  const raggedCommandMode = lastKey(raggedOptions, ['originalcommands', 'newcommands']);
  const ragged = {
    loaded: Boolean(raggedLoad), options: raggedOptions,
    document: raggedKeys.includes('document'),
    originalcommands: !raggedCommandMode || keys([raggedCommandMode])[0] === 'originalcommands',
    newparameters: !raggedKeys.includes('originalparameters'),
    raggedrightboxes: raggedKeys.includes('raggedrightboxes'),
    footnotes: raggedKeys.includes('footnotes'),
    defaultAlign: raggedKeys.includes('document') ? 'left' : null,
    unknownOptions: [...new Set(unknownRagged)],
  };

  const hyphenatLoad = first('hyphenat');
  const hyphenatOptions = options(hyphenatLoad);
  const hyphenatKeys = keys(hyphenatOptions);
  const hyphenat = {
    loaded: Boolean(hyphenatLoad), options: hyphenatOptions,
    none: hyphenatKeys.includes('none'), htt: hyphenatKeys.includes('htt'),
    unknownOptions: [...new Set(hyphenatKeys.filter(key => !HYPHENAT_OPTIONS.has(key)))],
  };

  const ulemLoad = first('ulem');
  const ulemOptions = options(ulemLoad);
  const ulemKeys = keys(ulemOptions);
  const normalemOption = lastKey(ulemOptions, ['normalem', 'ulforem']);
  const normalem = ulemKeys.includes('normalem') &&
    !(normalemOption && keys([normalemOption])[0] === 'ulforem');
  const ulem = {
    loaded: Boolean(ulemLoad), options: ulemOptions,
    normalem, ulForEm: Boolean(ulemLoad) && !normalem,
    unknownOptions: [...new Set(ulemKeys.filter(key => !ULEM_OPTIONS.has(key)))],
  };

  const embracLoad = first('embrac');
  const embracOptions = options(embracLoad);
  let biblatex = false;
  for (const option of embracOptions) {
    const [key, value] = String(option).split('=').map(part => part.trim());
    if (key.toLowerCase() !== 'biblatex') continue;
    biblatex = !/^(?:false|off|none)$/i.test(value ?? '') ;
  }
  const embrac = {
    loaded: Boolean(embracLoad), options: embracOptions, biblatex,
    // embrac defaults: [ +.04em/-.12em, ( -.04em/) -.15em outer.
    brackets: {
      '[': {inner: 0.04, outer: 0},
      ']': {inner: -0.12, outer: 0},
      '(': {inner: -0.04, outer: 0},
      ')': {inner: 0, outer: -0.15},
    },
  };

  const lettrineLoad = first('lettrine');
  const lettrineOptions = options(lettrineLoad);
  const lettrineDefaults = {
    lines: 2, depth: 0, lhang: 0, loversize: 0, lraise: 0,
    findent: '0pt', nindent: '0.5em', slope: '0pt', novskip: '1pt',
  };
  const lettrineUnknown = [];
  for (const option of lettrineOptions) {
    const equal = String(option).indexOf('=');
    const key = (equal < 0 ? String(option) : String(option).slice(0, equal)).trim().toLowerCase();
    if (![...LETTRINE_COUNT_KEYS, ...LETTRINE_FRACTION_KEYS, ...LETTRINE_LENGTH_KEYS].includes(key)) {
      lettrineUnknown.push(key); continue;
    }
    const value = equal < 0 ? '' : String(option).slice(equal + 1);
    const parsed = lettrineOptionValue(key, value);
    if (parsed !== null) lettrineDefaults[key] = parsed;
  }
  const lettrine = {
    loaded: Boolean(lettrineLoad), options: lettrineOptions,
    defaults: lettrineDefaults, unknownOptions: [...new Set(lettrineUnknown)],
  };

  return {
    ragged2e: ragged, hyphenat, ulem,
    soul: {loaded: Boolean(entry('soul'))},
    embrac, lettrine,
    defaults: {
      align: ragged.defaultAlign,
      hyphenation: hyphenat.none ? 'none' : null,
    },
  };
}

// listpen.sty (floatrow) owns three paragraph penalties. Its optional level is
// a signed \ifcase selector, not a length: 0|1|2|3|4 selects \z@, -51, -151,
// -301 or -10000, and a leading '-' flips the sign (+51 … +10000). A level
// outside 0..4 matches no arm and the register stays unchanged; the documented
// default form calls \LP@setlistbreaks[{-1}], which also matches no case, so a
// bare \allowprelistbreaks is a no-op. Occurrences inside a definition body run
// only when that environment is used and therefore do not change the state
// here.
const LISTPEN_LEVEL_PENALTIES = [0, 51, 151, 301, 10000];
const LISTPEN_COMMANDS = new Map([
  ['\\allowprelistbreaks', 'prelist'],
  ['\\allowpostlistbreaks', 'postlist'],
  ['\\allowitembreaks', 'itembreak'],
]);
const LISTPEN_UNSUPPORTED = new Set(['\\newseparatedlabel', '\\newseparatedref',
  '\\makelabelseparator']);

export function listPenConfiguration(preamble = '') {
  const text = String(preamble ?? '');
  const configuration = {loaded: declaredPackages(text).has('listpen'),
    penalties: {prelist: null, postlist: null, itembreak: null},
    spaces: 'restore', commands: [], unsupportedCommands: [], diagnostics: []};
  if (!configuration.loaded) return configuration;
  const masked = maskedForScan(text);
  // \begin{document} ends the preamble region; the body is scanned as its own
  // top-level text so a command that precedes a list counts like one in the
  // preamble (both set the register for the rest of the document).
  let bodyStart = null, bodyEnd = masked.length;
  for (const token of sourceStructure(masked)) {
    if (bodyStart === null) {
      if (token.kind === 'begin' && token.value === '\\begin{document}') bodyStart = token.end;
    } else if (token.kind === 'end' && token.value === '\\end{document}') { bodyEnd = token.index; break; }
  }
  const scan = (region, offset) => {
    let definitionTarget = false;
    for (const token of sourceStructure(region)) {
      if (token.kind !== 'command' || !token.topLevel) continue;
      if (definitionTarget) { definitionTarget = false; continue; }
      if (/^\\(?:[gex]?def|let|newcommand|renewcommand|providecommand)$/.test(token.value)) {
        definitionTarget = true;
        continue;
      }
      const key = LISTPEN_COMMANDS.get(token.value);
      const index = offset + token.index, end = offset + token.end;
      if (key) {
        let level = null, source = text.slice(index, end);
        const cursor = offset + skipTrivia(region, token.end);
        if (masked[cursor] === '[') {
          const close = groupEnd(masked, cursor);
          if (close > 0) {
            level = text.slice(cursor + 1, close - 1).trim();
            source = text.slice(index, close);
          }
        }
        let penalty = null;
        if (level) {
          const negative = level.startsWith('-');
          const body = negative ? level.slice(1) : level;
          // The negative branch passes the whole remainder to \ifcase; the
          // positive branch reads only its first token.
          const selected = negative ? (/^\d+$/.test(body) ? Number(body) : null)
            : (/^\d/.test(body) ? Number(body[0]) : null);
          if (selected !== null && selected < LISTPEN_LEVEL_PENALTIES.length)
            penalty = 0 + (negative ? 1 : -1) * LISTPEN_LEVEL_PENALTIES[selected];
          if (penalty === null) configuration.diagnostics.push({command: token.value, level,
            reason: 'Level is outside listpen\'s 0..4 cases; the penalty is unchanged.'});
        }
        if (penalty !== null) configuration.penalties[key] = penalty;
        configuration.commands.push({command: token.value, level, penalty, source});
      } else if (LISTPEN_UNSUPPORTED.has(token.value)) {
        configuration.unsupportedCommands.push({command: token.value, source: text.slice(index, end)});
      } else if (token.value === '\\RestoreSpaces') configuration.spaces = 'restore';
      else if (token.value === '\\RemoveSpaces') configuration.spaces = 'remove';
    }
  };
  scan(masked.slice(0, bodyStart ?? masked.length), 0);
  if (bodyStart !== null) scan(masked.slice(bodyStart, bodyEnd), bodyStart);
  return configuration;
}

// Package names whose behaviour comes from a document-local definition file,
// never from a same-named CTAN package or a class feature of the same spelling.
// `files` is loadEnvironmentDefinitions()'s merged project file list, so a
// resolution here is the same source the document actually loads.
const DOCUMENT_PACKAGE_FEATURES = {
  bringhurst: {detail: 'The memoir bringhurst chapter style and head style are a class feature, not this package.'},
  memlays: {detail: 'memlays is the memoir manual\'s layout-diagram package.'},
  memsty: {detail: 'memsty is the memoir manual\'s documentation style.'},
  multivol: {detail: 'multivol is the corpus book project\'s local volume package; CTAN has no equivalent.'},
};

export function documentPackageOwnership(preamble = '', { files = [] } = {}) {
  const declared = declaredPackages(preamble);
  const present = new Set(files ?? []);
  const packages = {}, diagnostics = [];
  for (const [name, features] of Object.entries(DOCUMENT_PACKAGE_FEATURES)) {
    const localDefinition = present.has(name + '.sty') ? name + '.sty'
      : present.has(name + '.cls') ? name + '.cls' : null;
    const isDeclared = declared.has(name);
    packages[name] = {declared: isDeclared, localDefinition,
      resolved: Boolean(localDefinition), ...features};
    if (isDeclared && !localDefinition) diagnostics.push({package: name,
      severity: 'warning',
      message: 'No local definition for package ' + name + '; its commands stay in Source.',
      detail: features.detail});
  }
  return {packages, diagnostics};
}

// The corpus multivol.sty is only meaningful when the project supplies that
// same definition. Every reported feature is pattern-checked against the file
// so a different same-named package is never reported as the corpus model.
export function multivolConfiguration(preamble = '', { definition = null } = {}) {
  if (!declaredPackages(preamble).has('multivol')) return null;
  if (typeof definition !== 'string') return {loaded: true, resolved: false,
    sourceAvailable: false,
    diagnostics: ['No local multivol definition; \\makevolume and the volume structure stay in Source.']};
  const volumeCounter = /\\newcounter\{volume\}/.test(definition) &&
    /\\renewcommand\s*\\thevolume\s*\{\\@Roman\s*\\c@volume\}/.test(definition);
  const makevolume = /\\def\\makevolume\b/.test(definition) &&
    /\\refstepcounter\{volume\}/.test(definition) &&
    /\\addtocontents\{toc\}\{\\protect\\l@volume/.test(definition) &&
    /\\maketitle/.test(definition) && /\\frontmatter/.test(definition);
  const savedPage = /\\c@multivol@page\s*=\s*\\c@page/.test(definition) &&
    /\\c@page\s*=\\c@multivol@page/.test(definition);
  const tocEntry = /\\def\\l@volume#1\b/.test(definition) &&
    /\\Large\s*\\textsc\{Volume #1\}/.test(definition) &&
    /\\addpenalty\{-\\@highpenalty\}/.test(definition) &&
    /\\addvspace\{2\.25em\s*\\@plus\s*\\p@\}/.test(definition);
  const titleVolume = /Volume\s*\\thevolume/.test(definition);
  const model = {loaded: true, sourceAvailable: true,
    resolved: volumeCounter && makevolume, volumeCounter: volumeCounter ? 'roman-upper' : null,
    makevolume: makevolume ? {frontmatter: true, refstepcounter: true,
      tocEntry: true, maketitle: true} : null,
    savedPage, tocEntry, titlepage: {volumeLine: titleVolume},
    diagnostics: []};
  if (!model.resolved || !savedPage)
    model.diagnostics.push('The local multivol definition does not match the corpus package; its commands stay in Source.');
  return model;
}

// enumitem's package options. Only these names were declared by the package;
// any other name (the corpus' `checklist`) is an XeLaTeX error, not a feature.
const ENUMITEM_PACKAGE_OPTIONS = new Set([
  'ignoredisplayed', 'includedisplayed', 'loadonly', 'shortlabels', 'inline',
  'sizes', 'series=override',
]);

// paralist's package options change list semantics but are not enumitem keys.
const PARALIST_PACKAGE_OPTIONS = new Set([
  'newitem', 'olditem', 'newenum', 'oldenum', 'alwaysadjust', 'neveradjust',
  'neverdecrease', 'increaseonly', 'defblank', 'pointedenum', 'pointlessenum',
  'cfg', 'nocfg', 'flushright', 'flushleft',
]);

function lastOption(options, names) {
  for (let index = options.length - 1; index >= 0; index--) {
    if (names.includes(options[index])) return options[index];
  }
  return null;
}

function optionStrings(options) {
  return (options ?? []).flatMap(option => {
    if (option && typeof option === 'object') {
      const value = option.effectiveOptionKeys ?? option.semantic ?? option.value ?? option.raw;
      return Array.isArray(value) ? value : value == null ? [] : [String(value)];
    }
    return readOptionList(String(option)).map(entry => entry.semantic).filter(Boolean);
  }).map(option => option.trim()).filter(Boolean);
}

// Resolve the two packages that redefine `enumerate`'s optional argument.
// Accepts either a preamble string, `packageConfiguration()`'s packages, or
// `loadEnvironmentDefinitions()`'s merged package list (which includes class and
// style files). LaTeX loads a package once, so the first load owns the options;
// an environment redefinition takes effect at that first load, so the later of
// enumitem/enumerate is the grammar actually in force. The inline environments
// and short-label converter are separate switches: enumitem[inline] defines
// enumerate*/itemize*/description* even when the enumerate package later
// reclaims the plain `enumerate` environment.
export function listPackageConfiguration(input = []) {
  const records = typeof input === 'string'
    ? packageConfiguration(input).packages.map(entry => ({
      name: entry.name, options: entry.effectiveOptionKeys ?? entry.options,
    }))
    : Array.isArray(input) ? input
    : Array.isArray(input?.packages) ? input.packages
    : Array.isArray(input?.packageConfiguration?.packages) ? input.packageConfiguration.packages
    : [];
  const normalized = records.map(record => ({
    name: String(record?.name ?? ''),
    options: optionStrings(record?.effectiveOptionKeys ?? record?.options),
  }));
  const indexOf = name => normalized.findIndex(record => record.name === name);
  const first = name => normalized.find(record => record.name === name) ?? null;
  const enumitemIndex = indexOf('enumitem'), enumerateIndex = indexOf('enumerate');
  const enumitem = first('enumitem'), enumerate = first('enumerate');
  const enumitemLoaded = Boolean(enumitem), enumerateLoaded = Boolean(enumerate);
  const enumitemOptions = enumitem?.options ?? [];
  const paralistIndex = indexOf('paralist'), mdwlistIndex = indexOf('mdwlist');
  const paralist = first('paralist'), mdwlist = first('mdwlist');
  const pifont = first('pifont');
  const paralistOptions = paralist?.options ?? [];
  const mdwlistOptions = mdwlist?.options ?? [];
  const paralistFlush = lastOption(paralistOptions, ['flushleft', 'flushright']);
  const paralistEnumStyle = lastOption(paralistOptions, ['pointlessenum', 'pointedenum']);
  const paralistNewEnum = lastOption(paralistOptions, ['newenum', 'oldenum']);
  const paralistNewItem = lastOption(paralistOptions, ['newitem', 'olditem']);
  const paralistConfiguration = {
    loaded: Boolean(paralist), options: paralistOptions, order: paralistIndex,
    unknownOptions: paralistOptions.filter(option => !PARALIST_PACKAGE_OPTIONS.has(option)),
    alwaysadjust: paralistOptions.includes('alwaysadjust'),
    neveradjust: !paralistOptions.includes('alwaysadjust') &&
      paralistOptions.includes('neveradjust'),
    neverdecrease: paralistOptions.includes('neverdecrease') ||
      paralistOptions.includes('increaseonly'),
    flushleft: paralistFlush === 'flushleft',
    pointlessenum: paralistEnumStyle === 'pointlessenum',
    pointedenum: paralistEnumStyle === 'pointedenum',
    newenum: paralistNewEnum !== 'oldenum',
    newitem: paralistNewItem !== 'olditem',
    defblank: paralistOptions.includes('defblank'),
  };
  const mdwlistConfiguration = {
    loaded: Boolean(mdwlist), options: mdwlistOptions, order: mdwlistIndex,
    unknownOptions: mdwlistOptions,
  };
  // pifont supplies dinglist/dingautolist/Pilist/Piautolist. Its mandatory
  // arguments carry the font family and character code; the package has no
  // options of its own, so the declaration is only a load marker.
  const pifontConfiguration = {
    loaded: Boolean(pifont), options: pifont?.options ?? [], order: indexOf('pifont'),
  };
  // loadonly keeps enumitem's declarations but leaves the basic list
  // environments untouched, so it never reclaims enumerate.
  const enumitemRedefines = enumitemLoaded && !enumitemOptions.includes('loadonly');
  const enumitemEffective = enumitemRedefines && (!enumerateLoaded || enumitemIndex > enumerateIndex);
  const enumerateEffective = enumerateLoaded && (!enumitemRedefines || enumerateIndex > enumitemIndex);
  const paralistRedefinesEnum = Boolean(paralist) && paralistConfiguration.newenum;
  const paralistRedefinesItem = Boolean(paralist) && paralistConfiguration.newitem;
  const itemGrammarOwner = [
    ...(enumitemRedefines ? [{name: 'enumitem', index: enumitemIndex}] : []),
    ...(paralistRedefinesItem ? [{name: 'paralist', index: paralistIndex}] : []),
  ].sort((left, right) => left.index - right.index).at(-1);
  const enumerateGrammarOwners = [
    ...(enumerateLoaded ? [{name: 'enumerate', index: enumerateIndex}] : []),
    ...(enumitemRedefines ? [{name: 'enumitem', index: enumitemIndex}] : []),
    ...(paralistRedefinesEnum ? [{name: 'paralist', index: paralistIndex}] : []),
  ].sort((left, right) => left.index - right.index);
  const grammar = enumerateGrammarOwners.at(-1)?.name ?? 'enumitem';
  const inline = enumitemLoaded && enumitemOptions.includes('inline');
  const shortlabels = enumitemLoaded && enumitemEffective && enumitemOptions.includes('shortlabels');
  const unknownOptions = enumitemOptions.filter(option => !ENUMITEM_PACKAGE_OPTIONS.has(option));
  const diagnostics = unknownOptions.map(option => ({
    package: 'enumitem', option, severity: 'error',
    reason: 'Unknown option `' + option + '` for package `enumitem`.',
  }));
  return {
    enumitem: {loaded: enumitemLoaded, effective: enumitemEffective, options: enumitemOptions,
      order: enumitemIndex, inline, shortlabels, unknownOptions},
    enumerate: {loaded: enumerateLoaded, effective: enumerateEffective,
      options: enumerate?.options ?? [], order: enumerateIndex},
    paralist: paralistConfiguration,
    mdwlist: mdwlistConfiguration,
    pifont: pifontConfiguration,
    // Package load order decides which definition owns a colliding environment
    // such as itemize*/enumerate*/description* (enumitem[inline] vs mdwlist).
    order: normalized.map(record => record.name),
    // The optional argument of enumerate belongs to the last package that
    // redefined the environment: enumerate, enumitem, or paralist.
    grammar,
    itemGrammar: itemGrammarOwner?.name === 'paralist' ? 'paralist' : 'kernel',
    inline, shortlabels, diagnostics,
  };
}
// amsart/amsbook/amsproc already contain amsthm; adding it again is redundant.
const AMS_CLASS=/\\(?:documentclass|LoadClass)\s*(?:\[[^\]]*\])?\s*\{(?:amsart|amsbook|amsproc)\}/;

export function resolvePackages(preamble, body, { chineseTypesetting=false } = {}) {
  const existing = declaredPackages(preamble);
  const source = withoutComments(body);
  const amsClass=AMS_CLASS.test(withoutComments(preamble));
  const required=dependencies.filter(rule => {
    if (existing.has(rule.name) || !rule.pattern.test(source)) return false;
    if (rule.name==='amsthm' && amsClass) return false;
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

// A declaration we already emitted sits inside \ifcsname...\fi, so the
// parser must not double as the containment guard.
function declaresEnvironment(source,kind){
  const name=kind.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  return new RegExp('\\\\(?:newtheorem|renewtheorem|declaretheorem)\\*?\\s*'+
    '(?:\\[[^\\]]*\\]\\s*)*\\{'+name+'\\}').test(source);
}

export function resolveTheoremDeclarations(preamble,body){
  const declarations=[],source=withoutComments(preamble);
  const declared=theoremEnvironments(source);
  for(const [kind,title] of Object.entries(theoremNames)){
    if(kind==='proof'||declared.has(kind)||declaresEnvironment(source,kind)||
      !body.includes('\\begin{'+kind+'}'))continue;
    declarations.push('\\ifcsname '+kind+'\\endcsname\\else\\newtheorem{'+kind+'}{'+title+'}\\fi');
  }
  return declarations;
}

export function exportPreamble({ start, eol }, body, options) {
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
  return preamble;
}

export function exportDocument({ start, end, eol }, body, options) {
  const preamble=exportPreamble({start,eol},body,options);
  const metadata = withoutComments(start);
  // titlepages is a collection of example title-page commands, not a
  // \maketitle provider. Its presence must not turn a \\title declaration into
  // an invented standard title page in the exported source. multivol's
  // \makevolume calls \maketitle itself, so it owns the title page too.
  const volumeTitle = declaredPackages(start).has('multivol') &&
    /\\makevolume\b/.test(withoutComments(body));
  if (/\\title\s*\{/.test(metadata) && !hasTitleCommand(body) &&
      !titlePageProviders(start).titlepages && !volumeTitle) {
    body = '\\maketitle' + eol + eol + body;
  }
  const separator = body && !body.endsWith('\n') ? eol : '';
  return preamble + body + separator + end;
}
