// Extract command and environment names from a local TeX tree.
// Only names are kept; package source is not copied.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function kpsewhich(args) {
  try { return execFileSync('kpsewhich', args, {encoding: 'utf8'}).trim(); }
  catch { return ''; }
}

function texRootFromLatexLtx(path) {
  const normalized = path.replace(/\\/g, '/');
  const marker = '/latex/base/latex.ltx';
  const index = normalized.toLowerCase().lastIndexOf(marker);
  return index < 0 ? '' : path.slice(0, index);
}

function resolveTexRoot() {
  if (process.env.LINEAE_TEX_ROOT) return process.env.LINEAE_TEX_ROOT;
  const fromFile = texRootFromLatexLtx(kpsewhich(['latex.ltx']));
  if (fromFile && existsSync(join(fromFile, 'latex/base/latex.ltx'))) return fromFile;
  const dist = kpsewhich(['--var-value', 'TEXMFDIST']);
  if (dist) {
    const nested = join(dist, 'tex');
    if (existsSync(join(nested, 'latex/base/latex.ltx'))) return nested;
    if (existsSync(join(dist, 'latex/base/latex.ltx'))) return dist;
  }
  throw new Error('Set LINEAE_TEX_ROOT to the TeX tree that contains latex/base/latex.ltx');
}

const texRoot = resolveTexRoot();

const files = {
  kernel: [
    'latex/base/latex.ltx',
    'latex/base/fontmath.ltx',
    'latex/base/fonttext.ltx',
    'latex/base/preload.ltx',
    'latex/base/article.cls',
    'latex/base/report.cls',
    'latex/base/book.cls',
    'latex/base/letter.cls',
    'latex/base/proc.cls',
    'latex/base/minimal.cls',
    'latex/base/slides.cls',
    'latex/base/size10.clo',
    'latex/base/size11.clo',
    'latex/base/size12.clo',
    'latex/base/bk10.clo',
    'latex/base/bk11.clo',
    'latex/base/bk12.clo',
  ],
  classes: {
    article: ['latex/base/article.cls', 'latex/base/size10.clo', 'latex/base/size11.clo', 'latex/base/size12.clo'],
    report: ['latex/base/report.cls', 'latex/base/size10.clo', 'latex/base/size11.clo', 'latex/base/size12.clo'],
    book: ['latex/base/book.cls', 'latex/base/bk10.clo', 'latex/base/bk11.clo', 'latex/base/bk12.clo'],
    letter: ['latex/base/letter.cls', 'latex/base/size10.clo'],
    proc: ['latex/base/proc.cls', 'latex/base/article.cls', 'latex/base/size10.clo'],
    minimal: ['latex/base/minimal.cls'],
    slides: ['latex/base/slides.cls', 'latex/base/slides.def', 'latex/base/sfonts.def'],
    ctexart: ['latex/ctex/ctexart.cls', 'latex/ctex/ctex.sty', 'latex/ctex/ctexhook.sty', 'latex/base/article.cls'],
    ctexrep: ['latex/ctex/ctexrep.cls', 'latex/ctex/ctex.sty', 'latex/ctex/ctexhook.sty', 'latex/base/report.cls'],
    ctexbook: ['latex/ctex/ctexbook.cls', 'latex/ctex/ctex.sty', 'latex/ctex/ctexhook.sty', 'latex/base/book.cls'],
  },
  packages: {
    amsmath: ['latex/amsmath/amsmath.sty', 'latex/amsmath/amstext.sty', 'latex/amsmath/amsbsy.sty', 'latex/amsmath/amsopn.sty'],
    amstext: ['latex/amsmath/amstext.sty'],
    amsbsy: ['latex/amsmath/amsbsy.sty'],
    amsopn: ['latex/amsmath/amsopn.sty'],
    amsfonts: ['latex/amsfonts/amsfonts.sty', 'latex/amsfonts/amssymb.sty', 'latex/amsfonts/ueuf.fd', 'latex/amsfonts/umsa.fd', 'latex/amsfonts/umsb.fd'],
    amssymb: ['latex/amsfonts/amssymb.sty', 'latex/amsfonts/amsfonts.sty'],
    mathrsfs: ['latex/jknappen/mathrsfs.sty'],
    slashed: ['latex/carlisle/slashed.sty'],
    eucal: ['latex/amsfonts/eucal.sty'],
    eufrak: ['latex/amsfonts/eufrak.sty'],
    amsthm: ['latex/amscls/amsthm.sty'],
    mathtools: ['latex/mathtools/mathtools.sty', 'latex/mathtools/mhsetup.sty'],
    graphicx: ['latex/graphics/graphicx.sty', 'latex/graphics/graphics.sty', 'latex/graphics/keyval.sty'],
    graphics: ['latex/graphics/graphics.sty', 'latex/graphics/keyval.sty'],
    xcolor: ['latex/xcolor/xcolor.sty'],
    color: ['latex/graphics/color.sty'],
    hyperref: ['latex/hyperref/hyperref.sty', 'latex/hyperref/nameref.sty', 'latex/hyperref/pd1enc.def'],
    url: ['latex/url/url.sty'],
    geometry: ['latex/geometry/geometry.sty'],
    booktabs: ['latex/booktabs/booktabs.sty'],
    array: ['latex/tools/array.sty'],
    longtable: ['latex/tools/longtable.sty'],
    tabularx: ['latex/tools/tabularx.sty'],
    multirow: ['latex/multirow/multirow.sty'],
    bm: ['latex/tools/bm.sty'],
    enumitem: ['latex/enumitem/enumitem.sty'],
    setspace: ['latex/setspace/setspace.sty'],
    fancyhdr: ['latex/fancyhdr/fancyhdr.sty'],
    caption: ['latex/caption/caption.sty', 'latex/caption/caption3.sty'],
    subcaption: ['latex/caption/subcaption.sty', 'latex/caption/caption.sty'],
    float: ['latex/float/float.sty'],
    wrapfig: ['latex/wrapfig/wrapfig.sty'],
    natbib: ['latex/natbib/natbib.sty'],
    microtype: ['latex/microtype/microtype.sty'],
    fontenc: ['latex/base/fontenc.sty'],
    inputenc: ['latex/base/inputenc.sty'],
    fontspec: ['latex/fontspec/fontspec.sty', 'latex/fontspec/fontspec-xetex.sty'],
    'unicode-math': ['latex/unicode-math/unicode-math.sty', 'latex/unicode-math/unicode-math-xetex.sty'],
    siunitx: ['latex/siunitx/siunitx.sty'],
    csquotes: ['latex/csquotes/csquotes.sty'],
    etoolbox: ['latex/etoolbox/etoolbox.sty'],
    calc: ['latex/tools/calc.sty'],
    ifthen: ['latex/base/ifthen.sty'],
    xcolor: ['latex/xcolor/xcolor.sty'],
    booktabs: ['latex/booktabs/booktabs.sty'],
    ctex: ['latex/ctex/ctex.sty', 'latex/ctex/ctexhook.sty', 'latex/ctex/ctexpatch.sty'],
    xeCJK: ['xelatex/xecjk/xeCJK.sty'],
    xecjk: ['xelatex/xecjk/xeCJK.sty'],
    amsmath: ['latex/amsmath/amsmath.sty', 'latex/amsmath/amstext.sty', 'latex/amsmath/amsbsy.sty', 'latex/amsmath/amsopn.sty'],
  },
};

const primitives = [
  'relax','begingroup','endgroup','expandafter','csname','endcsname','the','number','romannumeral',
  'string','meaning','jobname','kern','hskip','vskip','penalty','unskip','unkern','unpenalty',
  'noindent','leavevmode','protect','relax','null','empty','space','indent','par','hfill','vfill',
  'hfil','vfil','hss','vss','smallskip','medskip','bigskip','quad','qquad','enspace','enskip',
  'thinspace','negthinspace','enskip','enskip','dots','ldots','cdots','vdots','ddots',
  'left','right','bigl','bigr','Bigl','Bigr','biggl','biggr','Biggl','Biggr','big','Big','bigg','Bigg',
  'overline','underline','widehat','widetilde','overrightarrow','overleftarrow','overbrace','underbrace',
  'frac','sqrt','root','over','atop','choose','above','brace','brack',
  'displaystyle','textstyle','scriptstyle','scriptscriptstyle','limits','nolimits','displaylimits',
  'mathord','mathop','mathbin','mathrel','mathopen','mathclose','mathpunct','mathinner',
  'phantom','hphantom','vphantom','smash','llap','rlap','clap','makebox','mbox','hbox','vbox',
  'raisebox','scalebox','resizebox','rotatebox','parbox','minipage','rule','strut','vrule','hrule',
  'hspace','vspace','addvspace','bigskip','medskip','smallskip','newpage','clearpage','cleardoublepage',
  'pagebreak','nopagebreak','linebreak','nolinebreak','newline','linebreak','-',
  'textbf','textit','textrm','textsf','texttt','textsc','textsl','emph','underline','textnormal',
  'tiny','scriptsize','footnotesize','small','normalsize','large','Large','LARGE','huge','Huge',
  'bfseries','mdseries','itshape','slshape','scshape','upshape','rmfamily','sffamily','ttfamily',
  'bf','it','rm','sf','tt','sc','sl','em','cal','mit',
  'section','subsection','subsubsection','paragraph','subparagraph','chapter','part',
  'title','author','date','maketitle','thanks','and','today',
  'begin','end','documentclass','usepackage','RequirePackage','LoadClass','documentstyle',
  'newcommand','renewcommand','providecommand','newenvironment','renewenvironment',
  'DeclareRobustCommand','DeclareMathOperator','newlength','setlength','addtolength','settowidth',
  'settoheight','settodepth','setcounter','addtocounter','stepcounter','refstepcounter','value','arabic',
  'roman','Roman','alph','Alph','fnsymbol','newcounter','newtheorem','newif',
  'input','include','includeonly','includegraphics','bibliography','bibliographystyle','cite','nocite',
  'label','ref','pageref','index','glossary','footnote','footnotetext','footnotemark','marginpar',
  'caption','captionof','listoffigures','listoftables','tableofcontents','appendix',
  'item','bibitem','hline','cline','multicolumn','vline','newline',
  'verb','verb*','url','href',
  'hyphenation','patterns','samepage','sloppy','fussy','flushbottom','raggedbottom',
  'pagestyle','thispagestyle','pagenumbering','markboth','markright','twocolumn','onecolumn',
  'enlargethispage','reversemarginpar','normalmarginpar',
  'makeatletter','makeatother','@ifundefined','@ifstar','@ifnextchar','@namedef','@nameuse',
  'typeout','typein','message','errmessage','show','showthe',
  'openin','closein','openout','closeout','write','read','immediate','special','shipout',
  'global','long','outer','def','gdef','edef','xdef','let','futurelet','chardef','mathchardef',
  'countdef','dimendef','skipdef','toksdef','muskipdef',
  'if','ifx','ifnum','ifdim','ifodd','ifvmode','ifhmode','ifmmode','ifinner','ifvoid','ifhbox','ifvbox',
  'iftrue','iffalse','ifcase','fi','else','or','loop','repeat',
  'catcode','lccode','uccode','sfcode','mathcode','delcode',
  'advance','multiply','divide','relax',
  'TeX','LaTeX','LaTeXe',
];

const lengthRegisterPrimitives = [
  'parindent','parskip','baselineskip','lineskip','lineskiplimit','hsize','vsize','topskip','maxdepth',
  'delimitershortfall','nulldelimiterspace','scriptspace','emergencystretch','abovedisplayskip',
  'belowdisplayskip','abovedisplayshortskip','belowdisplayshortskip','hfuzz','vfuzz','mathsurround','tabskip',
];
const registerPattern = /\\(?:newskip|newdimen|newmuskip|newlength)\s*\{?\\([A-Za-z@]+)\}?/g;

const commandPatterns = [
  /\\(?:def|gdef|edef|xdef|let|futurelet)\s*\\([A-Za-z@]+)/g,
  /\\(?:newcommand|renewcommand|providecommand|DeclareRobustCommand|DeclareMathOperator|DeclareTextCommand|DeclareTextSymbol|DeclareMathSymbol|DeclareMathDelimiter|DeclareMathAccent|DeclareMathRadical|DeclareOldFontCommand|DeclareFixedFont|DeclareTextFontCommand|DeclareTextAccent|DeclareTextCompositeCommand|DeclareMathAlphabet|DeclareSymbolFontAlphabet|SetMathAlphabet)\*?\s*\{?\\([A-Za-z@]+)/g,
  /\\(?:NewDocumentCommand|RenewDocumentCommand|ProvideDocumentCommand|DeclareDocumentCommand)\s*\{?\\([A-Za-z@]+)/g,
  /\\(?:cs_new|cs_new_protected|cs_gset|cs_set|cs_set_protected)(?::[A-Za-z]+)?\s*\\([A-Za-z@]+)/g,
  /\\(?:csdef|csgdef|csedef|csxdef|cslet)\s*\{([A-Za-z@]+)\}/g,
  /\\@namedef\s*\{([A-Za-z@]+)\}/g,
  /\\DeclareMathOperator\*?\{\\([A-Za-z@]+)\}/g,
];
const environmentPatterns = [
  /\\(?:newenvironment|renewenvironment)\*?\s*\{([^{}]+)\}/g,
  /\\(?:NewDocumentEnvironment|RenewDocumentEnvironment|ProvideDocumentEnvironment|DeclareDocumentEnvironment)\s*\{([^{}]+)\}/g,
  /\\newtheorem\*?\{([^{}]+)\}/g,
];

function extract(text) {
  const commands = new Set();
  const environments = new Set();
  for (const pattern of commandPatterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) commands.add(match[1]);
  }
  for (const pattern of environmentPatterns) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) environments.add(match[1]);
  }
  return {commands, environments};
}

function extractRegisters(text) {
  const registers = new Set();
  registerPattern.lastIndex = 0;
  for (const match of text.matchAll(registerPattern)) {
    if (!match[1].includes('@')) registers.add(match[1]);
  }
  return registers;
}

function readAll(paths) {
  const commands = new Set();
  const environments = new Set();
  const missing = [];
  for (const relative of paths) {
    const path = join(texRoot, relative);
    if (!existsSync(path)) { missing.push(relative); continue; }
    const extracted = extract(readFileSync(path, 'utf8'));
    for (const name of extracted.commands) commands.add(name);
    for (const name of extracted.environments) environments.add(name);
  }
  return {commands, environments, missing};
}

function sorted(set) {
  return [...set].sort((a, b) => a.localeCompare(b));
}

const kernel = readAll(files.kernel);
for (const name of primitives) kernel.commands.add(name);
const kernelRegisters = new Set(lengthRegisterPrimitives);
for (const relative of files.kernel) {
  const path = join(texRoot, relative);
  if (!existsSync(path)) continue;
  for (const name of extractRegisters(readFileSync(path, 'utf8'))) kernelRegisters.add(name);
}

const classEntries = {};
for (const [name, paths] of Object.entries(files.classes)) {
  const extracted = readAll(paths);
  classEntries[name] = {
    complete: extracted.missing.length === 0,
    commands: sorted(extracted.commands),
    environments: sorted(extracted.environments),
    missing: extracted.missing,
  };
}

const packageEntries = {};
for (const [name, paths] of Object.entries(files.packages)) {
  const extracted = readAll(paths);
  packageEntries[name] = {
    complete: extracted.missing.length === 0 && extracted.commands.size > 0,
    commands: sorted(extracted.commands),
    environments: sorted(extracted.environments),
    missing: extracted.missing,
  };
}

const output = `// Command and environment names transcribed from a local TeX tree.
// Only names are kept; package source is not copied.
// Kernel and class files are LPPL; this module stores language facts only.

export const KERNEL_COMMANDS = ${JSON.stringify(sorted(kernel.commands))};
export const KERNEL_LENGTH_REGISTERS = ${JSON.stringify(sorted(kernelRegisters))};
export const KERNEL_ENVIRONMENTS_FROM_TEX = ${JSON.stringify(sorted(kernel.environments))};
export const CLASS_COMMANDS = ${JSON.stringify(Object.fromEntries(Object.entries(classEntries).map(([name, entry]) => [name, {complete: entry.complete, commands: entry.commands, environments: entry.environments}])))};
export const PACKAGE_COMMANDS = ${JSON.stringify(Object.fromEntries(Object.entries(packageEntries).map(([name, entry]) => [name, {complete: entry.complete, commands: entry.commands, environments: entry.environments}])))};
`;

writeFileSync(join(root, 'apps/web/latex/known-command-catalog.mjs'), output);
const incomplete = [
  ...Object.entries(classEntries).filter(([, entry]) => !entry.complete).map(([name, entry]) => 'class '+name+': '+entry.missing.join(',')),
  ...Object.entries(packageEntries).filter(([, entry]) => !entry.complete).map(([name, entry]) => 'package '+name+': '+(entry.missing.join(',') || 'no commands')),
];
console.log('kernel commands', kernel.commands.size, 'environments', kernel.environments.size);
console.log('incomplete', incomplete.length ? incomplete.join('\n') : 'none');
for (const [name, entry] of Object.entries(packageEntries)) {
  console.log(name, entry.complete ? 'complete' : 'incomplete', entry.commands.length, 'commands');
}
