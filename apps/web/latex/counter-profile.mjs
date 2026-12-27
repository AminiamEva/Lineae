// Read only declarative counter formats. Unknown macros stay outside this model.
import { chineseNumber } from './chinese-numbering.mjs';
import { counterDeclarationAt, applyCounterDeclaration } from './counter-declarations.mjs';
import { theoremEnvironments, theoremStyles, proofSymbol } from './theorem.mjs';
import { isSpecializedClass, specializedOptionSupported } from './specialized-classes.mjs';
import { exerciseProviderOptions, exerciseClassProfile } from './exercise-environments.mjs';
// The one chapter capability for import, serialization, style cards, heading
// base and local layout. ctex classes map to their base class before use.
// memoir keeps \chapter with its article option (memoir.cls:2989), scrguide
// inherits scrbook (scrguide.cls:154 \LoadClassWithOptions{scrbook}), mwrep is
// the mwcls report variant; tufte-handout is article-like and the thesis class
// is unidentified, so both stay chapterless instead of guessing book/report.
const CHAPTERED_CLASSES = /^(?:book|report|ctexbook|ctexrep|extbook|scrbook|scrreprt|scrguide|memoir|tufte-book|mwrep|amsbook)$/;
// amsclass.dtx ships amsart/amsbook/amsproc from one source: amsbook is the
// only chaptered class, and all three number sections and equations flat.
const AMS_CLASSES = new Set(['amsart', 'amsbook', 'amsproc']);
// Options declared by the three classes (amsbook adds openright/openany).
// intlimits/nointlimits are amsmath options: the class passes its option list
// down, amsmath's unstarred \ProcessOptions picks them up.
// Unknown options are reported, never rewritten: XeLaTeX only warns about them.
const AMS_OPTIONS = new Set(['8pt', '9pt', '10pt', '11pt', '12pt', 'a4paper',
  'letterpaper', 'landscape', 'portrait', 'oneside', 'twoside', 'draft', 'final',
  'e-only', 'titlepage', 'notitlepage', 'onecolumn', 'twocolumn', 'nomath',
  'noamsfonts', 'psamsfonts', 'leqno', 'reqno', 'centertags', 'tbtags', 'fleqn',
  'intlimits', 'nointlimits', 'makeidx']);
export function isChapteredClass(className) {
  return CHAPTERED_CLASSES.test(String(className ?? '').trim().toLowerCase());
}
// Defaults measured on the real classes with a XeLaTeX 2026 \typeout probe of
// \if@twoside, \if@openright and the depth counters. Classes not listed keep
// the standard chaptered 2 / article 3 depths; depths here override that.
const CLASS_DEFAULTS = {
  scrbook: {openRight: true, twoside: true},
  // scrguide.cls selects oneside/openany for the free version.
  scrguide: {openRight: false, twoside: false},
  memoir: {openRight: true, twoside: true, secnumdepth: 1, tocdepth: 1},
  'tufte-book': {openRight: true, twoside: true, secnumdepth: -1, tocdepth: 0},
  'tufte-handout': {openRight: true, twoside: true, secnumdepth: -1},
};
export function texDeclarations(source='') {
  return source.replace(/\\[%{}]|%[^\r\n]*/g, token=>token[0]==='%'?'':token);
}
function group(text,start){
  if(text[start]!=='{')return null;
  let depth=1;
  for(let i=start+1;i<text.length;i++){
    if(text[i]==='\\'){i++;continue;}
    if(text[i]==='{')depth++;else if(text[i]==='}'&&!--depth)return {value:text.slice(start+1,i),end:i+1};
  }
  return null;
}
function splitTopLevel(text){
  const parts=[];let depth=0,start=0;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='\\'){i++;continue;}
    if(c==='{')depth++;else if(c==='}')depth=Math.max(0,depth-1);
    else if(c===','&&depth===0){parts.push(text.slice(start,i));start=i+1;}
  }
  parts.push(text.slice(start));
  return parts.map(part=>part.trim()).filter(Boolean);
}
function stripBraces(value){
  const text=String(value??'').trim();
  return text.startsWith('{')&&text.endsWith('}')?text.slice(1,-1).trim():text;
}
// Options whose parameters the local XeLaTeX profile consumes. Everything else
// (openbib, language names, macro tokens, ...) stays Source and is
// only reported, never mapped to a different spelling.
const STANDARD_SIZES=new Set(['10pt','11pt','12pt']);
const EXTENDED_SIZES=new Set(['8pt','9pt','10pt','11pt','12pt','14pt','17pt','20pt']);
const PAPER_OPTIONS=new Set(['a4paper','a5paper','letterpaper','legalpaper']);
const LAYOUT_OPTIONS=new Set(['landscape','portrait','onecolumn','twocolumn','oneside','twoside','titlepage','notitlepage','draft','final','leqno','fleqn']);
const BOOK_OPTIONS=new Set(['openany','openright']);
const KOMA_CLASSES=new Set(['scrartcl','scrbook','scrreprt','scrlttr2','scrguide']);
// scrlttr2 is a letter class: its standard sizes are 10/11/12pt and its class
// options either steer typearea, name an LCO file, or set letter keys. Only the
// first two groups plus version= are consumed by this profile.
const LETTER_SIZES=new Set(['10pt','11pt','12pt']);
// LCO files shipped with KOMA-Script; DIN is also the class default.
const LETTER_LCO_OPTIONS=new Set(['DIN','KOMAold','visualize']);
const LANGUAGE_OPTIONS=new Set(['english','ngerman','german','british','american','ukenglish','usenglish']);
const MEMOIR_LAYOUT_OPTIONS=new Set(['oneside','twoside','onecolumn','twocolumn','openright','openany','openleft','draft','final','leqno','fleqn','ms','showtrims','landscape','portrait','fullptlayout']);
const MEMOIR_PAPER_OPTIONS=new Set(['a3paper','b5paper','a6paper','executivepaper']);
const CTEX_OPTION_KEYS=new Set(['scheme','zihao','heading','linespread','autoindent','punct','space','fontset','linestretch']);
const CTEX_CLASSES={ctexart:'article',ctexrep:'report',ctexbook:'book'};
// artikel3.cls declares these options itself; `uctitle` is advertised in its
// ExecuteOptions but never declared, and openbib stays Source.
const ARTIKEL3_OPTIONS=new Set(['10pt','11pt','12pt','a4paper','a5paper','b5paper','letterpaper','legalpaper','executivepaper','landscape','oneside','twoside','draft','final','titlepage','notitlepage','voorwerk','geenvoorwerk','oldtoc','titlecentered','onecolumn','twocolumn','leqno','fleqn']);
// mwrep.cls implements only 10/11/12pt (10dd is not a size it accepts); its
// paper, column, title and heading options are all declared.
const MWREP_OPTIONS=new Set(['10pt','11pt','12pt','a4paper','a5paper','a6paper','b4paper','b5paper','b6paper','letterpaper','legalpaper','executivepaper','landscape','wide','withmarginpar','withoutmarginpar','oneside','twoside','draft','final','titlepage','notitlepage','openright','openany','onecolumn','twocolumn','leqno','fleqn','rmheadings','sfheadings','floatssmall','floatsnormalsize','authortitle','titleauthor','indentfirst','noindentfirst']);
// tufte-latex declares exactly these; a size or other paper token is a warned
// no-op in tufte-common.def, so it stays diagnosed instead of consumed.
const TUFTE_OPTIONS=new Set(['letterpaper','a4paper','b5paper','symmetric','twoside','titlepage','notitlepage']);
// The typearea keys the local page model interprets (step 3); every other
// KOMA key (parskip=, headings=, titlepage, ...) stays diagnosed until its step.
const KOMA_TYPEAREA_OPTIONS=new RegExp('^(?:'+
  'fontsize\\s*=\\s*(?:9|10|11|12)pt|'+
  'DIV(?:=\\d+|=(?:calc|classic|default))|DIV(?:calc|classic|\\d+)|'+
  'BCOR(?:=[+-]?[\\d.]+(?:mm|cm|in|pt|pc|bp|dd|cc|sp))?|BCOR[+-]?[\\d.]+(?:mm|cm|in|pt|pc|bp|dd|cc|sp)|'+
  'paper=(?:[a-d]\\d{1,2}|letter|legal|executive|landscape|portrait|seascape|[\\d.]+(?:mm|cm|in|pt):[\\d.]+(?:mm|cm|in|pt))|'+
  '(?:b5|executive)paper|seascape|twoside\\s*=\\s*semi|'+
  '(?:head|foot)lines=[\\d.]+|'+
  '(?:head|foot)height=[+-]?[\\d.]+(?:mm|cm|in|pt|pc|bp|dd|cc|sp)|'+
  '(?:headinclude|footinclude|mpinclude|areasetadvanced)(?:=(?:true|false))?|'+
  'pagesize(?:=(?:auto|pdftex|dvips|dvipdfmx|xetex|vtex|luatex))?'+
 ')$','i');
// Step 5 keys of the sectioned KOMA classes, with only the values the local
// profile interprets. Values whose behavior is not modeled (caption above,
// relative parskip, appendix prefix) stay diagnosed instead of half-working.
const KOMA_SECTION_CLASSES=new Set(['scrartcl','scrbook','scrreprt','scrguide']);
const KOMA_TEXT_OPTIONS=new RegExp('^(?:'+
  'parskip(?:=(?:never|false|off|no|full[+-]?|full\\*|half[+-]?|half\\*|true|on|yes))?|'+
  'headings=(?:big|normal|small|standardclasses|twolinechapter|onelinechapter|optiontohead|optiontotoc|optiontotocandhead|optiontoheadandtoc)|'+
  'captions=(?:(?:top|bottom|centered|middle|right|left|inner|outer)beside|beside(?:top|bottom|centered|middle|right|left|inner|outer))|'+
  'numbers=(?:autoendperiod|autoenddot|auto|endperiod|withendperiod|periodatend|enddot|withenddot|dotatend|noendperiod|noperiodatend|noenddot|nodotatend)|'+
  'titlepage(?:=(?:true|false|firstiscover))?|'+
  'chapterprefix(?:=(?:true|false))?'+
 ')$','i');
// Measured on scrbook/scrreprt/scrartcl 3.49.2 with a XeLaTeX 2026 probe:
// the default headings mode is big; optiontohead takes the optional argument
// for the running head only, optiontotoc for the TOC only, and both/tocandhead
// for both. parskip defaults to off; chaptered classes default to titlepage.
export function komaTextProfile(options=[],className=''){
  const base=String(className??'').trim().toLowerCase();
  if(!KOMA_SECTION_CLASSES.has(base))return null;
  const chaptered=/^(?:scrbook|scrreprt|scrguide)$/.test(base);
  const koma={
    // scrguide.cls passes headings=small,optiontoheadandtoc,captions=tableabove.
    headings:{size:base==='scrguide'?'small':'big',chapterPrefix:false,optionToToc:true,optionToHead:true},
    parskip:'off',
    titlepage:chaptered,
    numbers:{endPeriod:false},
    captions:{position:'right',valign:'bottom',oneline:true},
  };
  const setParSkip=value=>{const token=String(value??'true').toLowerCase();
    koma.parskip=/^(?:half[+-]?|half\*)$/.test(token)?'half':/^(?:full[+-]?|full\*|true|on|yes)$/.test(token)?'full':'off';};
  for(const option of options){
    const text=String(option).trim();
    let match;
    if((match=/^headings\s*=\s*(\w+)$/i.exec(text))){
      const value=match[1].toLowerCase();
      if(['big','normal','small','standardclasses'].includes(value)){
        koma.headings.size=value;
        if(value==='standardclasses')koma.headings.chapterPrefix=true;
      }else if(value==='twolinechapter')koma.headings.chapterPrefix=true;
      else if(value==='onelinechapter')koma.headings.chapterPrefix=false;
      else if(value==='optiontohead'){koma.headings.optionToToc=false;koma.headings.optionToHead=true;}
      else if(value==='optiontotoc'){koma.headings.optionToToc=true;koma.headings.optionToHead=false;}
      else if(/^(?:optiontotocandhead|optiontoheadandtoc)$/.test(value)){
        koma.headings.optionToToc=true;koma.headings.optionToHead=true;
      }
    }else if((match=/^parskip(?:=(.+))?$/i.exec(text)))setParSkip(match[1]);
    else if(/^titlepage$/i.test(text))koma.titlepage=true;
    else if(/^notitlepage$/i.test(text))koma.titlepage=false;
    else if((match=/^titlepage\s*=\s*(true|false|firstiscover)$/i.exec(text)))koma.titlepage=match[1].toLowerCase()!=='false';
    else if((match=/^chapterprefix\s*=\s*(true|false)$/i.exec(text)))koma.headings.chapterPrefix=match[1].toLowerCase()==='true';
    else if((match=/^numbers\s*=\s*(\w+)$/i.exec(text)))
      koma.numbers.endPeriod=/^(?:endperiod|withendperiod|periodatend|enddot|withenddot|dotatend)$/i.test(match[1]);
    else if((match=/^captions\s*=\s*(\w+)$/i.exec(text))){
      // <side>beside and beside<side> name the same key: horizontal values set
      // \scap@pos, vertical ones \scap@valign (scrbook.cls:1549-1593).
      const side=match[1].toLowerCase().replace('beside','');
      if(/^(?:right|left|inner|outer)$/.test(side))koma.captions.position=side;
      else koma.captions.valign=side==='top'?'top':side==='bottom'?'bottom':'center';
    }
  }
  return koma;
}
function supportedOption(option,className){
  const base=CTEX_CLASSES[className]??className;
  if(base==='minimal')return false;
  if(AMS_CLASSES.has(base))return AMS_OPTIONS.has(option)||(base==='amsbook'&&(option==='openright'||option==='openany'));
  if(CTEX_CLASSES[className]&&CTEX_OPTION_KEYS.has(option.split('=')[0].trim()))return true;
  // The letter class ignores the sectioned KOMA text keys and the book
  // openany/openright pair; a bare token it does not know is an LCO test in
  // the class (scrkernel-letterclassoptions), so only the distributed layouts
  // are reclaimed. `sections` is exactly such an unused global option.
  if(base==='scrlttr2')return LETTER_SIZES.has(option)||PAPER_OPTIONS.has(option)||LAYOUT_OPTIONS.has(option)||KOMA_TYPEAREA_OPTIONS.test(option)||LETTER_LCO_OPTIONS.has(option)||/^version\s*=\s*(?:last|first|\d+(?:\.\d+)*)$/i.test(option);
  if(KOMA_CLASSES.has(base))return EXTENDED_SIZES.has(option)||PAPER_OPTIONS.has(option)||LAYOUT_OPTIONS.has(option)||BOOK_OPTIONS.has(option)||KOMA_TYPEAREA_OPTIONS.test(option)||(base==='scrguide'&&LANGUAGE_OPTIONS.has(option))||
    (KOMA_SECTION_CLASSES.has(base)&&KOMA_TEXT_OPTIONS.test(option))||/^version\s*=\s*(?:last|first|\d+(?:\.\d+)*)$/i.test(option);
  if(base==='memoir')return EXTENDED_SIZES.has(option)||PAPER_OPTIONS.has(option)||MEMOIR_PAPER_OPTIONS.has(option)||MEMOIR_LAYOUT_OPTIONS.has(option)||option==='article'||option==='extrafontsizes';
  if(base==='tufte-book'||base==='tufte-handout')return TUFTE_OPTIONS.has(option);
  if(base==='artikel3')return ARTIKEL3_OPTIONS.has(option);
  if(base==='mwrep')return MWREP_OPTIONS.has(option);
  if(isSpecializedClass(base))return specializedOptionSupported(base, option);
  if(!['article','report','book','extarticle','extbook'].includes(base))return false;
  if((base.startsWith('ext')?EXTENDED_SIZES:STANDARD_SIZES).has(option))return true;
  if(PAPER_OPTIONS.has(option)||LAYOUT_OPTIONS.has(option))return true;
  return (base==='report'||base==='book'||base==='extbook')&&BOOK_OPTIONS.has(option);
}
// Lossless view of the class declaration: raw option slice, parsed options in
// source order, and the options the local profile cannot interpret.
export function classDeclaration(preamble=''){
  const match=/\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]+)\}/.exec(texDeclarations(preamble));
  const rawClassName=match?match[2].trim():null;
  const optionsRaw=match?match[1]??null:null;
  const options=optionsRaw===null?[]:splitTopLevel(optionsRaw);
  const className=rawClassName?.toLowerCase()??null;
  const unsupportedClassOptions=className===null?[]:options.filter(option=>!supportedOption(option,className));
  return {present:Boolean(match),className,rawClassName,classOptionsRaw:optionsRaw,options,unsupportedClassOptions};
}
// memman syntax examples such as [...] / [...*pt...] / [twocolumn...] are
// document fragments: keep the bytes and say so; never parse a size or a
// column count out of the dots.
export function fragmentClassOptions(preamble=''){
  return classDeclaration(preamble).options
    .filter(option=>/^\.\.\.|\.\.\.$/.test(option))
    .map(option=>({option,reason:'Document fragment, not a compilable document.'}));
}
export function counterProfile(preamble='',engine){
  const source=texDeclarations(preamble);
  const declaration=classDeclaration(preamble);
  const className=declaration.rawClassName??'article',chapters=isChapteredClass(className),ams=AMS_CLASSES.has(String(className).toLowerCase());
  const classDefaults=CLASS_DEFAULTS[String(className).trim().toLowerCase()]??{};
  const options=declaration.options;
  const packages=[...source.matchAll(/\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g)].flatMap(match=>match[1].split(',').map(name=>name.trim())).filter(Boolean);
  const language=/\b(?:ngerman|germanb?)\b/.test(source)?'german':'english';
  const formats={part:'\\Roman{part}'},names={book:'Book',chapter:'Chapter',appendix:'Appendix',part:'Part'},resets={equation:chapters?'chapter':null,figure:chapters?'chapter':null,table:chapters?'chapter':null};
  // amsclass numbers sections and equations flat, even in chaptered amsbook.
  if(ams){
    formats.section='\\arabic{section}';
    formats.subsection='\\thesection.\\arabic{subsection}';
    formats.subsubsection='\\thesubsection.\\arabic{subsubsection}';
    if(chapters)formats.chapter='\\arabic{chapter}';
    resets.equation=resets.figure=resets.table=null;
  }
  const stockClass=(engine==='xelatex'||engine==='lualatex')&&/^(?:report|book|extbook)$/.test(className);
  const openRight=ams ? chapters&&!options.includes('openany')
    : stockClass ? !options.includes('openany')&&(options.includes('openright')||/book$/.test(className))
    : options.includes('openright')||((Boolean(classDefaults.openRight)||/book$/.test(className))&&!options.includes('openany'));
  // Standard report/book default to twoside; article stays oneside. The probe
  // shows scrbook, memoir and both tufte classes are twoside by default.
  const twoside=options.includes('twoside')||(!options.includes('oneside')&&(Boolean(classDefaults.twoside)||/^(?:report|book|extbook)$/.test(className)));
  const profile={className,chapters,openRight,twoside,formats,names,resets,aliases:{},packages,language,initialCounters:{},secnumdepth:classDefaults.secnumdepth??(ams?3:chapters?2:3),maxsecnumdepth:classDefaults.secnumdepth??(chapters?2:3),tocdepth:classDefaults.tocdepth??(ams?2:chapters?2:3),lofdepth:1,lotdepth:1,classPresent:declaration.present,classOptionsRaw:declaration.classOptionsRaw,unsupportedClassOptions:declaration.unsupportedClassOptions};
  // Theorem declarations own their counters: a private counter follows its
  // parent, a shared one inherits the declaration that created the counter.
  profile.theorems=theoremEnvironments(source);
  for(const record of profile.theorems.values())
    if(!record.counter&&record.parent)profile.resets[record.env]=record.parent;
  const styleMap=theoremStyles(source);
  profile.theoremFamily=styleMap.family;
  profile.theoremStyles=styleMap.styles;
  profile.proofQed=proofSymbol(source,styleMap.family);
  const koma=komaTextProfile(options,className);
  if(koma)profile.koma=koma;
  // Memoir owns \book, the matter commands, the stock/trim distinction and the
  // article branch (memoir.cls:2723-2785, 8862-8871, 12305-12312). The article
  // option drops the chapter prefix from figure/table/equation by class end.
  if(String(className).trim().toLowerCase()==='memoir'){
    const memoir={article:options.includes('article'),showtrims:options.includes('showtrims'),extrafontsizes:options.includes('extrafontsizes')};
    profile.memoir=memoir;
    profile.formats.book='\\Roman{book}';
    if(memoir.article)profile.resets.equation=profile.resets.figure=profile.resets.table=null;
  }
  // The letter class carries no sectioning; its class options either reach
  // typearea, load an LCO (scrkernel-letterclassoptions) or set a letter key.
  // The profile records the LCO/version facts and leaves the keys to Source.
  if(String(className).trim().toLowerCase()==='scrlttr2'){
    const version=options.map(option=>/^version\s*=\s*(.+)$/i.exec(option)).find(Boolean)?.[1]?.trim()??null;
    profile.letter={lco:options.filter(option=>LETTER_LCO_OPTIONS.has(option)),visualize:options.includes('visualize'),version};
  }
  // mwrep formats \thechapter. etc. and its \@makechapterhead prints the
  // number inline with no "Chapter" word (mwrep.cls section formatting).
  if(String(className).trim().toLowerCase()==='mwrep'){
    profile.numberEndPeriod=true;
    profile.chapterHeadLabel=false;
  }
  // tufte-latex heads and TOC entries print the bare number; the titlesec
  // label is \itshape\huge\thechapter (tufte-common.def:1613-1619, 1682-1688).
  if(String(className).trim().toLowerCase().startsWith('tufte-'))profile.chapterLabelNumber=true;
  for(const command of source.matchAll(/\\(?:re)?newcommand\*?\s*(?:\{\\([A-Za-z]+)\}|\\([A-Za-z]+))\s*/g)){
    const name=command[1]??command[2],value=group(source,command.index+command[0].length)?.value;
    if(value===undefined)continue;
    if(name.startsWith('the'))formats[name.slice(3)]=value;
    if(name==='appendixname')names.appendix=value;
    if(name==='chaptername')names.chapter=value;
    if(name==='partname')names.part=value;
    if(name==='bookname')names.book=value;
  }
  for(const command of source.matchAll(/\\ctexset\s*/g)){
    const body=group(source,command.index+command[0].length);
    if(!body)continue;
    for(const entry of splitTopLevel(body.value)){
      const equal=entry.indexOf('=');
      if(equal<0)continue;
      const key=entry.slice(0,equal).trim(),value=entry.slice(equal+1).trim();
      const numberLevel=/^(part|chapter|section|subsection|subsubsection)\/number$/.exec(key);
      if(numberLevel)formats[numberLevel[1]]=stripBraces(value);
    }
  }
  for(const match of source.matchAll(/\\(?:renewcommand|newcommand|newcounter|newaliascnt|setcounter|addtocounter|stepcounter|refstepcounter|numberwithin|counterwithin|counterwithout)\b/g)){
    const item=counterDeclarationAt(source,match.index);
    if(item)applyCounterDeclaration(profile,profile.initialCounters,item);
  }
  // memoir's division names count from \book=-2 (memoir.cls:7585-7760).
  // \maxsecnumdepth and a preamble \setsecnumdepth pin maxsecnumdepth, which
  // \mainmatter restores; \setcounter alone leaves it untouched.
  const MEMOIR_DEPTH_NAMES={none:-10,book:-2,part:-1,chapter:0,section:1,subsection:2,subsubsection:3,paragraph:4,subparagraph:5,all:50};
  for(const match of source.matchAll(/\\(?:setcounter\s*\{(secnumdepth|tocdepth|lofdepth|lotdepth)\}\s*\{(-?\d+)\}|(maxsecnumdepth|setsecnumdepth|maxtocdepth|settocdepth)\s*\{([A-Za-z]+)\})/g)){
    const direct=match[1]!==undefined;
    const name=direct?match[1]:/^(?:maxtocdepth|settocdepth)$/.test(match[3])?'tocdepth':'secnumdepth';
    const value=direct?Number(match[2]):MEMOIR_DEPTH_NAMES[match[4].toLowerCase()];
    if(value===undefined)continue;
    profile[name]=value;
    if(direct&&/^(?:lofdepth|lotdepth)$/.test(name))profile[name+'Explicit']=true;
    if(!direct&&/^(?:maxsecnumdepth|setsecnumdepth)$/.test(match[3]))profile.maxsecnumdepth=value;
  }
  // Block 3C step 1: identity and original options only. Exam/xsim/exsheets/
  // probsoln counters and points are added by the owning semantic steps.
  const exerciseProviderFacts = exerciseProviderOptions({preamble});
  const exerciseClasses = exerciseProviderFacts.classes.filter(entry => {
    const base = entry.name.replace(/\\/g, '/').split('/').pop();
    return base === 'exam' || base === 'examjh' || base === 'answers' || base === 'lab';
  });
  const exercisePackages = exerciseProviderFacts.packages.filter(entry =>
    ['xsim', 'xsimverb', 'exsheets', 'exsheets-listings', 'probsoln', 'answers',
      'bookans', 'answerjh', 'qhas', 'tasks', 'texosquery', 'usualjh'].includes(entry.name));
  if (exerciseClasses.length || exercisePackages.length) {
    profile.exerciseProviders = {
      classes: exerciseClasses.map(entry => ({name: entry.name, optionsRaw: entry.optionsRaw,
        options: [...entry.options]})),
      packages: exercisePackages.map(entry => ({name: entry.name, optionsRaw: entry.optionsRaw,
        options: [...entry.options]})),
      placeholders: [...exerciseProviderFacts.placeholders],
    };
  }
  const exam = exerciseClassProfile({preamble});
  if (exam) {
    profile.exam = {
      className: exam.className, baseClassName: exam.baseClassName,
      classFileResolved: exam.classFileResolved, classFileRead: exam.classFileRead,
      optionsRaw: exam.optionsRaw, options: [...exam.options],
      printAnswers: exam.printAnswers, addPoints: exam.addPoints,
      cancelSpace: exam.cancelSpace, size: exam.size,
      counters: ['question', 'partno', 'subpart', 'subsubpart'],
      formats: {question: '\\arabic{question}', partno: '\\alph{partno}',
        subpart: '\\roman{subpart}', subsubpart: '\\greeknum{subsubpart}'},
    };
    profile.formats.question = profile.exam.formats.question;
    profile.formats.partno = profile.exam.formats.partno;
    profile.formats.subpart = profile.exam.formats.subpart;
    profile.formats.subsubpart = profile.exam.formats.subsubpart;
  }
  const packageByName = name => exerciseProviderFacts.packages.find(item => item.name === name);
  const xsim = packageByName('xsim');
  if (xsim) {
    const options = [...xsim.options];
    profile.xsim = {optionsRaw: xsim.optionsRaw, options,
      useFiles: options.includes('use-files'), noFiles: options.includes('no-files'),
      clearAux: options.includes('clear-aux'),
      defaultPrint: {exercise: true, solution: false},
      defaultFiles: !options.includes('use-files')};
  }
  const exsheets = packageByName('exsheets');
  if (exsheets) {
    const options = [...exsheets.options];
    profile.exsheets = {optionsRaw: exsheets.optionsRaw, options,
      placeholder: options.some(option => option.includes('<options>')),
      useRef: options.includes('use-ref'),
      defaultPrint: {question: true, solution: false},
      use: true};
  }
  const probsoln = packageByName('probsoln');
  if (probsoln) {
    const options = [...probsoln.options];
    let showanswers = false;
    for (const match of source.matchAll(/\\(showanswers|hideanswers)(?![A-Za-z@])/g))
      showanswers = match[1] === 'showanswers';
    profile.probsoln = {optionsRaw: probsoln.optionsRaw, options,
      showanswers, usedefaultargs: options.includes('usedefaultargs')};
  }
  return profile;
}
function roman(number){
  let out='';for(const [value,glyph] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])while(number>=value){out+=glyph;number-=value;}return out;
}
export function alphaSequence(number,upper=false){
  if(!(number>0))return '';
  let out='';
  while(number>0){number--;out=String.fromCharCode((upper?65:97)+number%26)+out;number=Math.floor(number/26);}
  return out;
}
const FNSYMBOL=['*','†','‡','§','¶','‖','**','††','‡‡'];
const NUMBER_WORDS={
  english:['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'],
  german:['null','eins','zwei','drei','vier','fünf','sechs','sieben','acht','neun','zehn','elf','zwölf','dreizehn','vierzehn','fünfzehn','sechzehn','siebzehn','achtzehn','neunzehn'],
};
const TENS={
  english:['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'],
  german:['','','zwanzig','dreißig','vierzig','fünfzig','sechzig','siebzig','achtzig','neunzig'],
};
export function numberWord(number,language='english'){
  const lang=language==='german'?'german':'english';
  if(!Number.isInteger(number)||number<0)return String(number);
  if(number<20)return NUMBER_WORDS[lang][number];
  if(number<100){const tens=Math.floor(number/10),ones=number%10;return lang==='german'&&ones?`${NUMBER_WORDS.german[ones]==='eins'?'ein':NUMBER_WORDS.german[ones]}und${TENS.german[tens]}`:TENS[lang][tens]+(ones?'-'+NUMBER_WORDS[lang][ones]:'');}
  if(number<1000){const rest=number%100;return NUMBER_WORDS[lang][Math.floor(number/100)]+' hundred'+(rest?' and '+numberWord(rest,lang):'');}
  return String(number);
}
function capitalized(text,mode){
  if(mode==='upper')return text.toUpperCase();
  return text?text[0].toUpperCase()+text.slice(1):text;
}
function ordinalSuffix(number,language='english'){
  if(language==='german')return '.';
  const mod100=number%100;
  if(mod100>=11&&mod100<=13)return 'th';
  return {1:'st',2:'nd',3:'rd'}[number%10]??'th';
}
export function ordinalWord(number,language='english'){
  const lang=language==='german'?'german':'english';
  if(lang==='german')return numberWord(number,'german')+(number===1?'te':'te');
  if(number<20)return ['zeroth','first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth','eleventh','twelfth','thirteenth','fourteenth','fifteenth','sixteenth','seventeenth','eighteenth','nineteenth'][number];
  if(number<100){const tens=Math.floor(number/10),ones=number%10;return ones?numberWord(number-ones,'english')+'-'+ordinalWord(ones,'english'):numberWord(number,'english').slice(0,-1)+'ieth';}
  if(number<1000){const rest=number%100;return numberWord(Math.floor(number/100),'english')+' hundred'+(rest?' and '+ordinalWord(rest,'english'):'th');}
  return number+ordinalSuffix(number,'english');
}
function ordinalNumber(number,language='english'){return String(number)+ordinalSuffix(number,language);}
export function formatCounter(name,counters,profile,appendix=false,seen=new Set()){
  if(seen.has(name))return '';
  seen=new Set(seen).add(name);
  const primary=profile.chapters?'chapter':'section';
  let format=profile.formats[name];
  const parent=profile.implicitParents?.has(name)?profile.implicitParents.get(name):profile.resets?.[name];
  if(appendix&&name===primary&&format===undefined)format='\\Alph{'+name+'}';
  if(format===undefined){
    if(name==='chapter'||name==='section'&&!profile.chapters)format='\\arabic{'+name+'}';
    else if(['section','subsection','subsubsection'].includes(name))format='\\the'+({section:'chapter',subsection:'section',subsubsection:'subsection'}[name])+'.\\arabic{'+name+'}';
    else if(parent)format=(name==='equation'&&parent==='chapter'&&!counters.chapter?'':'\\the'+parent+'.')+'\\arabic{'+name+'}';
    else format='\\arabic{'+name+'}';
  }
  const valueOf=counter=>{let key=counter,guard=0;while(profile.aliases?.[key]&&guard++<10)key=profile.aliases[key];return counters[key]??0;};
  return format.replace(/\\(arabic|Alph|alph|Roman|roman|chinese|zhnum|zhnumber|fnsymbol|alphalph|AlphAlph|value|numberstring|Numberstring|NUMBERstring|ordinalstring|Ordinalstring|ORDINALstring|ordinalnum)\s*\{([^}]+)\}|\\the([A-Za-z]+)/g,(_,style,counter,parent)=>{
    if(parent)return formatCounter(parent,counters,profile,appendix,seen);
    const n=valueOf(counter);
    if(style==='chinese'||style==='zhnum'||style==='zhnumber')return chineseNumber(n);
    if(style==='arabic')return String(n);
    if(style==='Alph'||style==='alph')return n>0&&n<=26?String.fromCharCode((style==='Alph'?64:96)+n):'';
    if(style==='fnsymbol')return FNSYMBOL[n-1]??String(n);
    if(style==='alphalph')return alphaSequence(n);
    if(style==='AlphAlph')return alphaSequence(n,true);
    if(style==='value')return String(n);
    if(style==='numberstring')return numberWord(n,profile.language);
    if(style==='Numberstring')return capitalized(numberWord(n,profile.language));
    if(style==='NUMBERstring')return capitalized(numberWord(n,profile.language),'upper');
    if(style==='ordinalstring')return ordinalWord(n,profile.language);
    if(style==='Ordinalstring')return capitalized(ordinalWord(n,profile.language));
    if(style==='ORDINALstring')return capitalized(ordinalWord(n,profile.language),'upper');
    if(style==='ordinalnum')return ordinalNumber(n,profile.language);
    return style==='roman'?roman(n).toLowerCase():roman(n);
  });
}
