// Read only declarative counter formats. Unknown macros stay outside this model.
import { chineseNumber } from './chinese-numbering.mjs';
// The one chapter capability for import, serialization, style cards, heading
// base and local layout. ctex classes map to their base class before use.
const CHAPTERED_CLASSES = /^(?:book|report|ctexbook|ctexrep|extbook)$/;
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
// (openbib, legalpaper, language names, macro tokens, ...) stays Source and is
// only reported, never mapped to a different spelling.
const STANDARD_SIZES=new Set(['10pt','11pt','12pt']);
const EXTENDED_SIZES=new Set(['8pt','9pt','10pt','11pt','12pt','14pt','17pt','20pt']);
const PAPER_OPTIONS=new Set(['a4paper','a5paper','letterpaper']);
const LAYOUT_OPTIONS=new Set(['landscape','portrait','onecolumn','twocolumn','oneside','twoside','titlepage','notitlepage','draft','final','leqno','fleqn']);
const BOOK_OPTIONS=new Set(['openany','openright']);
const CTEX_OPTION_KEYS=new Set(['scheme','zihao','heading','linespread','autoindent','punct','space','fontset','linestretch']);
const CTEX_CLASSES={ctexart:'article',ctexrep:'report',ctexbook:'book'};
function supportedOption(option,className){
  const base=CTEX_CLASSES[className]??className;
  if(base==='minimal')return false;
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
export function counterProfile(preamble=''){
  const source=texDeclarations(preamble);
  const declaration=classDeclaration(preamble);
  const className=declaration.rawClassName??'article',chapters=isChapteredClass(className);
  const options=declaration.options;
  const formats={part:'\\Roman{part}'},names={chapter:'Chapter',appendix:'Appendix',part:'Part'},resets={equation:chapters?'chapter':null,figure:chapters?'chapter':null,table:chapters?'chapter':null};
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
  for(const command of source.matchAll(/\\(?:numberwithin|counterwithin)\s*\{(equation|figure|table)\}\s*\{(chapter|section|subsection)\}/g)){
    resets[command[1]]=command[2];formats[command[1]]='\\the'+command[2]+'.\\arabic{'+command[1]+'}';
  }
  for(const command of source.matchAll(/\\counterwithout\s*\{(equation|figure|table)\}\s*\{(?:chapter|section|subsection)\}/g)){
    resets[command[1]]=null;formats[command[1]]='\\arabic{'+command[1]+'}';
  }
  const depth=[...source.matchAll(/\\setcounter\s*\{secnumdepth\}\s*\{(-?\d+)\}/g)].at(-1);
  const tocDepth=[...source.matchAll(/\\setcounter\s*\{tocdepth\}\s*\{(-?\d+)\}/g)].at(-1);
  return {className,chapters,openRight:options.includes('openright')||(/book$/.test(className)&&!options.includes('openany')),formats,names,resets,secnumdepth:depth?Number(depth[1]):chapters?2:3,tocdepth:tocDepth?Number(tocDepth[1]):chapters?2:3,classPresent:declaration.present,classOptionsRaw:declaration.classOptionsRaw,unsupportedClassOptions:declaration.unsupportedClassOptions};
}
function roman(number){
  let out='';for(const [value,glyph] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']])while(number>=value){out+=glyph;number-=value;}return out;
}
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
  return format.replace(/\\(arabic|Alph|alph|Roman|roman|chinese|zhnum|zhnumber)\s*\{([^}]+)\}|\\the([A-Za-z]+)/g,(_,style,counter,parent)=>{
    if(parent)return formatCounter(parent,counters,profile,appendix,seen);
    const n=counters[counter]??0;
    if(style==='chinese'||style==='zhnum'||style==='zhnumber')return chineseNumber(n);
    if(style==='arabic')return String(n);
    if(style==='Alph'||style==='alph')return n>0&&n<=26?String.fromCharCode((style==='Alph'?64:96)+n):'';
    return style==='roman'?roman(n).toLowerCase():roman(n);
  });
}