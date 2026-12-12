// Read only declarative counter formats. Unknown macros stay outside this model.
import { chineseNumber } from './chinese-numbering.mjs';
import { counterDeclarationAt, applyCounterDeclaration } from './counter-declarations.mjs';
import { theoremEnvironments, theoremStyles, proofSymbol } from './theorem.mjs';
// The one chapter capability for import, serialization, style cards, heading
// base and local layout. ctex classes map to their base class before use.
const CHAPTERED_CLASSES = /^(?:book|report|ctexbook|ctexrep|extbook|amsbook)$/;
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
const CTEX_OPTION_KEYS=new Set(['scheme','zihao','heading','linespread','autoindent','punct','space','fontset','linestretch']);
const CTEX_CLASSES={ctexart:'article',ctexrep:'report',ctexbook:'book'};
function supportedOption(option,className){
  const base=CTEX_CLASSES[className]??className;
  if(base==='minimal')return false;
  if(AMS_CLASSES.has(base))return AMS_OPTIONS.has(option)||(base==='amsbook'&&(option==='openright'||option==='openany'));
  if(CTEX_CLASSES[className]&&CTEX_OPTION_KEYS.has(option.split('=')[0].trim()))return true;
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
export function counterProfile(preamble='',engine){
  const source=texDeclarations(preamble);
  const declaration=classDeclaration(preamble);
  const className=declaration.rawClassName??'article',chapters=isChapteredClass(className),ams=AMS_CLASSES.has(String(className).toLowerCase());
  const options=declaration.options;
  const packages=[...source.matchAll(/\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/g)].flatMap(match=>match[1].split(',').map(name=>name.trim())).filter(Boolean);
  const language=/\b(?:ngerman|germanb?)\b/.test(source)?'german':'english';
  const formats={part:'\\Roman{part}'},names={chapter:'Chapter',appendix:'Appendix',part:'Part'},resets={equation:chapters?'chapter':null,figure:chapters?'chapter':null,table:chapters?'chapter':null};
  // amsclass numbers sections and equations flat, even in chaptered amsbook.
  if(ams){
    formats.section='\\arabic{section}';
    formats.subsection='\\thesection.\\arabic{subsection}';
    formats.subsubsection='\\thesubsection.\\arabic{subsubsection}';
    if(chapters)formats.chapter='\\arabic{chapter}';
    resets.equation=resets.figure=resets.table=null;
  }
  const stockXe=engine==='xelatex'&&/^(?:report|book|extbook)$/.test(className);
  const openRight=ams ? chapters&&!options.includes('openany')
    : stockXe ? !options.includes('openany')&&(options.includes('openright')||/book$/.test(className))
    : options.includes('openright')||(/book$/.test(className)&&!options.includes('openany'));
  const profile={className,chapters,openRight,formats,names,resets,aliases:{},packages,language,initialCounters:{},secnumdepth:ams?3:chapters?2:3,tocdepth:ams?2:chapters?2:3,lofdepth:1,lotdepth:1,classPresent:declaration.present,classOptionsRaw:declaration.classOptionsRaw,unsupportedClassOptions:declaration.unsupportedClassOptions};
  // Theorem declarations own their counters: a private counter follows its
  // parent, a shared one inherits the declaration that created the counter.
  profile.theorems=theoremEnvironments(source);
  for(const record of profile.theorems.values())
    if(!record.counter&&record.parent)profile.resets[record.env]=record.parent;
  const styleMap=theoremStyles(source);
  profile.theoremFamily=styleMap.family;
  profile.theoremStyles=styleMap.styles;
  profile.proofQed=proofSymbol(source,styleMap.family);
  for(const command of source.matchAll(/\\(?:re)?newcommand\*?\s*(?:\{\\([A-Za-z]+)\}|\\([A-Za-z]+))\s*/g)){
    const name=command[1]??command[2],value=group(source,command.index+command[0].length)?.value;
    if(value===undefined)continue;
    if(name.startsWith('the'))formats[name.slice(3)]=value;
    if(name==='appendixname')names.appendix=value;
    if(name==='chaptername')names.chapter=value;
    if(name==='partname')names.part=value;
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
  const depth=[...source.matchAll(/\\setcounter\s*\{secnumdepth\}\s*\{(-?\d+)\}/g)].at(-1);
  const tocDepth=[...source.matchAll(/\\setcounter\s*\{tocdepth\}\s*\{(-?\d+)\}/g)].at(-1);
  const lofDepth=[...source.matchAll(/\\setcounter\s*\{lofdepth\}\s*\{(-?\d+)\}/g)].at(-1);
  const lotDepth=[...source.matchAll(/\\setcounter\s*\{lotdepth\}\s*\{(-?\d+)\}/g)].at(-1);
  if(depth)profile.secnumdepth=Number(depth[1]);
  if(tocDepth)profile.tocdepth=Number(tocDepth[1]);
  if(lofDepth){profile.lofdepth=Number(lofDepth[1]);profile.lofdepthExplicit=true;}
  if(lotDepth){profile.lotdepth=Number(lotDepth[1]);profile.lotdepthExplicit=true;}
  return profile;
}
function roman(number){
  let out='';for(const [value,glyph] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])while(number>=value){out+=glyph;number-=value;}return out;
}
function alphaSequence(number,upper=false){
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
function numberWord(number,language='english'){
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
function ordinalWord(number,language='english'){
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
  if(appendix&&name===primary&&format===undefined)format='\\Alph{'+name+'}';
  if(format===undefined){
    if(name==='chapter'||name==='section'&&!profile.chapters)format='\\arabic{'+name+'}';
    else if(['section','subsection','subsubsection'].includes(name))format='\\the'+({section:'chapter',subsection:'section',subsubsection:'subsection'}[name])+'.\\arabic{'+name+'}';
    else if(profile.resets[name])format=(name==='equation'&&profile.resets[name]==='chapter'&&!counters.chapter?'':'\\the'+profile.resets[name]+'.')+'\\arabic{'+name+'}';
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
