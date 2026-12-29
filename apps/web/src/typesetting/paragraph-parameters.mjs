import {argumentAt,mathLengthAt,engineBranch} from './font-measurement.mjs';
import {sourceStructure,staticCommands} from '../../latex/source-structure.mjs';
import {inlinePackageConfiguration,paragraphPackageConfiguration} from '../../latex/packages.mjs';
import {classDeclaration} from '../../latex/counter-profile.mjs';
import {namedFontSizes} from '../../latex/typeset-layout.mjs';
import {KAI_MING_PUNCT,LONG_PUNCT,MIDDLE_PUNCT} from './cjk-characters.mjs';

export function usesCtex(preamble, commands = [...sourceStructure(preamble)].filter(t => t.topLevel && t.kind === 'command')) {
  return commands.some(t =>
    t.value === '\\documentclass' && /^\s*(?:\[[^\]]*\]\s*)?\{ctex(?:art|book|rep)\}/.test(preamble.slice(t.end))
    || t.value === '\\usepackage' && /^\s*(?:\[[^\]]*\]\s*)?\{[^}]*\bctex\b[^}]*\}/.test(preamble.slice(t.end)));
}

// ctex_update_stretch_auxiii distributes the remaining column width over
// the inter-character gaps, reserving one ideograph for line stretch.
export function ctexIntercharStretch(lineWidth, em) {
  const spaces = Math.trunc(lineWidth / em - 2);
  return spaces > 0 ? (lineWidth - em * (spaces + 1)) / spaces : 0;
}

// TeX dimensions are 72.27 pt/in; CSS pt is 72 pt/in.
export function texDimension(value,em=16){
 const match=String(value).trim().match(/^(-?(?:\d*\.)?\d+)\s*(sp|pt|pc|in|bp|cm|mm|em|ex)$/);
 if(!match)return null;
 return Number(match[1])*({sp:96/72.27/65536,pt:96/72.27,pc:12*96/72.27,in:96,bp:96/72,cm:96/2.54,mm:96/25.4,em,ex:em*.430556}[match[2]]);
}

export function xeMathOptions(preamble) {
 const commands=staticCommands(preamble,{environments:true,branchValue:engineBranch('xelatex'),includeUnknown:true});
 const classOptions=new Set(),amsOptions=new Set();
 let loaded=false, mathIndent=null, amsClass=false;
 for(const token of commands){
  if(token.value==='\\begin{document}'||token.value==='\\endinput')break;
  if(token.value==='\\setlength'){
   const assignment=mathLengthAt(preamble,token.end);
   if(assignment?.name==='\\mathindent')mathIndent=!token.conditional&&/^[+-]?\d*\.?\d+\s*(?:sp|pt|pc|in|bp|cm|mm)$/.test(assignment.value)
     ? texDimension(assignment.value.replace(/^\+/,'')) : null;
  }
  const passing=token.value==='\\PassOptionsToPackage';
  if(!passing&&!/^\\(?:documentclass|usepackage|RequirePackage)$/.test(token.value))continue;
  const opt=argumentAt(preamble,token.end,passing?'{':'[');
  const names=argumentAt(preamble,opt?.end??token.end,'{')?.text;
  if(!names || passing && (!opt || names!=='amsmath'))continue;
  const options=opt?.text??'';
  const classes=token.value==='\\documentclass';
  // amsclass loads amsmath itself; its class options are amsmath options.
  if(classes)amsClass=/^(?:amsart|amsbook|amsproc)$/.test(names.trim());
  if(!classes&&!names.split(',').some(name=>/^(?:amsmath|mathtools)$/.test(name.trim())))continue;
  if(token.conditional)return {};
  if(classes&&loaded)return {};
  if(!classes&&loaded)continue;
  if(!classes&&!passing)loaded=true;
  const target=classes?classOptions:amsOptions;
  for(const key of options.split(','))target.add(key.trim());
 }
 // amsmath uses unstarred \ProcessOptions and sees class options as well.
 const options=loaded||amsClass?new Set([...classOptions,...amsOptions]):new Set();
 const state=(on,off)=>options.has(off)?false:options.has(on)?true:undefined;
 const flushLeft=options.has('fleqn')||classOptions.has('fleqn');
 const left=state('leqno','reqno');
 return {numberOnLeft:left!==undefined?left:amsClass?true:loaded?undefined:classOptions.has('leqno')?true:undefined,
   intLimits:state('intlimits','nointlimits'), ...(flushLeft&&{flushLeft, ...(mathIndent!==null&&{mathIndent})})};
}

const displayDimensions=['linewidth','abovedisplayskip','belowdisplayskip','abovedisplayshortskip','belowdisplayshortskip'];
export function xeDisplayParameters(size, declarations='') {
 const lengths={linewidth:null,abovedisplayskip:null,belowdisplayskip:null,abovedisplayshortskip:null,belowdisplayshortskip:null};
 if([10,11,12].includes(size)){
  lengths.abovedisplayskip=texDimension(size+'pt');
  lengths.belowdisplayskip=lengths.abovedisplayskip;
  lengths.abovedisplayshortskip=0;
  lengths.belowdisplayshortskip=texDimension(size===10?'6pt':'6.5pt');
 }
 for(const token of sourceStructure(declarations)){
  if(!token.topLevel||token.kind!=='command')continue;
  if(/^\\if[A-Za-z]*$/.test(token.value))return Object.fromEntries(displayDimensions.map(name=>[name,null]));
  const rest=declarations.slice(token.end);
  const wrapped=token.value==='\\setlength'||token.value==='\\addtolength';
  const name=wrapped?/^\s*\{\\([a-z]+)\}/.exec(rest)?.[1]:token.value.slice(1);
  if(!displayDimensions.includes(name))continue;
  const value=(wrapped?/^\s*\{\\[a-z]+\}\s*\{([^{}]*)\}/.exec(rest)?.[1]
   : /^[ \t]*=?[ \t]*([^\r\n%\\{}]*)/.exec(rest)?.[1])?.trim();
  lengths[name]=!value||token.value==='\\addtolength'||/\b(?:em|ex)\b/.test(value)?null:texDimension(value.replace(/^\+/,''));
 }
 return lengths;
}
function stripComments(source){
 return String(source??'').replace(/(?<!\\)%[^\r\n]*/g,'');
}
function readGroup(text,start){
 if(text[start]!=='{')return null;
 let depth=0;
 for(let index=start;index<text.length;index++){
  if(text[index]==='\\'){index++;continue;}
  if(text[index]==='{')depth++;
  else if(text[index]==='}'&&--depth===0)return {value:text.slice(start+1,index),end:index+1};
 }
 return null;
}
function splitTopLevel(text){
 const parts=[];let depth=0,start=0;
 for(let index=0;index<text.length;index++){
  const char=text[index];
  if(char==='\\'){index++;continue;}
  if(char==='{')depth++;
  else if(char==='}')depth=Math.max(0,depth-1);
  else if(char===','&&depth===0){parts.push(text.slice(start,index));start=index+1;}
 }
 parts.push(text.slice(start));
 return parts.map(part=>part.trim()).filter(Boolean);
}
function stripBraces(value){
 const text=String(value??'').trim();
 return text.startsWith('{')&&text.endsWith('}')?text.slice(1,-1).trim():text;
}
// A dimension expression may reference the ctex/TeX macros that set CJK glue.
const DIMENSION='(?:-?(?:\\d*\\.)?\\d+\\s*)?(?:sp|pt|pc|in|bp|cm|mm|em|ex|\\\\baselineskip|\\\\ccwd|\\\\ziju)';
export function parseCjkGlue(value){
 const text=stripBraces(String(value??'').trim());
 if(!text)return {width:'0pt',stretch:'0pt',shrink:'0pt',tie:false};
 if(text==='~'||text==='\\nobreakspace{}')return {width:'~',stretch:'0pt',shrink:'0pt',tie:true};
 const match=new RegExp('^('+DIMENSION+')(?:\\s+plus\\s+('+DIMENSION+'))?(?:\\s+minus\\s+('+DIMENSION+'))?$').exec(text.replace(/\s+/g,' '));
 if(!match)return null;
 return {width:match[1].trim(),stretch:match[2]?.trim()??'0pt',shrink:match[3]?.trim()??'0pt',tie:false};
}
function boolean(value,fallback){
 if(value===undefined||value===null||value==='')return fallback;
 if(typeof value==='boolean')return value;
 return !/^(?:false|no|0|off)$/i.test(stripBraces(value));
}
const PUNCT_ALIASES={halfwidth:'banjiao',fullwidth:'quanjiao',mixedwidth:'kaiming',marginkerning:'hangmobanjiao'};
const PUNCT_STYLES=new Set(['quanjiao','banjiao','kaiming','hangmobanjiao','plain','CCT']);
export function normalizePunctStyle(value){
 const raw=stripBraces(String(value??'').trim());
 const lower=raw.toLowerCase();
 return PUNCT_ALIASES[lower]??(PUNCT_STYLES.has(raw)?raw:(PUNCT_STYLES.has(lower)?lower:null));
}
function codePoints(value){
 return new Set([...stripBraces(String(value??''))].map(character=>character.codePointAt(0)).filter(codePoint=>Number.isInteger(codePoint)));
}

const CJK_DEFAULTS={
 punctStyle:'quanjiao',
 cjkGlue:{width:'0pt',stretch:'0.08\\baselineskip',shrink:'0pt',tie:false},
 cjkGlueTouched:false,
 cjkEcGlue:{width:'~',stretch:'0pt',shrink:'0pt',tie:true},
 cjkEcGlueTouched:false,
 xCJKecGlue:false,
 cjkSpace:false,
 cjkMath:false,
 rubberPunctSkip:true,
 checkSingle:false,
 checkFullRight:false,
 allowBreakBetweenPuncts:false,
 linestretch:'1\\ccwd',
 ccwd:'1em',
 ziju:'0pt',
 linespread:1,
};

// Resolves xeCJK/ctex CJK parameters to evaluable expressions. Later
// declarations win; unknown keys are reported but never skip TeX layout.
// With `base` (a resolved preamble result) the source is a paragraph-level
// overlay: its declarations win over the base, diagnostics accumulate and the
// base stays untouched. A value that cannot be evaluated keeps the base value
// and is reported instead of being guessed.
export function resolveCjkOptions(source,layoutProfile={},base=null){
 const text=stripComments(source);
 const options=base?{
  ...base,
  cjkGlue:{...base.cjkGlue},
  cjkEcGlue:{...base.cjkEcGlue},
  punctOverrides:{
   ...base.punctOverrides,
   kaiMingPunct:new Set(base.punctOverrides?.kaiMingPunct??KAI_MING_PUNCT),
   longPunct:new Set(base.punctOverrides?.longPunct??LONG_PUNCT),
   middlePunct:new Set(base.punctOverrides?.middlePunct??MIDDLE_PUNCT),
  },
  diagnostics:[...(base.diagnostics??[])],
 }:{
  ...CJK_DEFAULTS,
  cjkGlue:{...CJK_DEFAULTS.cjkGlue},
  cjkEcGlue:{...CJK_DEFAULTS.cjkEcGlue},
  punctOverrides:{kaiMingPunct:new Set(KAI_MING_PUNCT),longPunct:new Set(LONG_PUNCT),middlePunct:new Set(MIDDLE_PUNCT)},
  enabled:Boolean(layoutProfile?.enabled||layoutProfile?.hasOtherCjkProvider),
  ctex:Boolean(layoutProfile?.enabled),
  scheme:layoutProfile?.scheme??'plain',
  diagnostics:[],
 };
 if(!base){
  if(layoutProfile?.linestretch!==undefined&&layoutProfile?.linestretch!==null)options.linestretch=`${layoutProfile.linestretch}\\ccwd`;
  if(layoutProfile?.linespread!==undefined&&layoutProfile?.linespread!==null)options.linespread=layoutProfile.linespread;
  if(layoutProfile?.space==='true')options.cjkSpace=true;
  if(layoutProfile?.punct){const style=normalizePunctStyle(layoutProfile.punct);if(style)options.punctStyle=style;}
 }

 const applyKey=(key,value)=>{
  const name=String(key??'').trim();
  const lower=name.toLowerCase();
  if(lower==='punctstyle'||lower==='punct'){
   const style=normalizePunctStyle(value);
   if(style)options.punctStyle=style;
   else options.diagnostics.push({key:name,value,reason:'unknown punctuation style'});
   return;
  }
  if(lower==='cjkglue'){const glue=parseCjkGlue(value);if(glue){options.cjkGlue=glue;options.cjkGlueTouched=true;}else options.diagnostics.push({key:name,value,reason:'invalid glue'});return;}
  if(lower==='cjkecglue'){const glue=parseCjkGlue(value);if(glue){options.cjkEcGlue=glue;options.cjkEcGlueTouched=true;}else options.diagnostics.push({key:name,value,reason:'invalid glue'});return;}
  if(lower==='xcjkecglue'){options.xCJKecGlue=boolean(value,options.xCJKecGlue);return;}
  if(lower==='cjkspace'){options.cjkSpace=boolean(value,options.cjkSpace);return;}
  if(lower==='cjkmath'){options.cjkMath=boolean(value,options.cjkMath);return;}
  if(lower==='rubberpunctskip'){options.rubberPunctSkip=boolean(value,options.rubberPunctSkip);return;}
  if(lower==='checksingle'){options.checkSingle=boolean(value,options.checkSingle);return;}
  if(lower==='checkfullright'){options.checkFullRight=boolean(value,options.checkFullRight);return;}
  if(lower==='allowbreakbetweenpuncts'){options.allowBreakBetweenPuncts=boolean(value,options.allowBreakBetweenPuncts);return;}
  if(lower==='linestretch'){options.linestretch=stripBraces(value);return;}
  if(lower==='ccwd'){options.ccwd=stripBraces(value);return;}
  if(lower==='ziju'){options.ziju=stripBraces(value);return;}
  if(lower==='kaimingpunct'){options.punctOverrides.kaiMingPunct=codePoints(value);return;}
  if(lower==='longpunct'){options.punctOverrides.longPunct=codePoints(value);return;}
  if(lower==='middlepunct'){options.punctOverrides.middlePunct=codePoints(value);return;}
  if(lower==='kaimingpunct+'||lower==='longpunct+'||lower==='middlepunct+'){
   const set=options.punctOverrides[lower.slice(0,-1)==='kaimingpunct'?'kaiMingPunct':lower.slice(0,-1)==='longpunct'?'longPunct':'middlePunct'];
   for(const codePoint of codePoints(value))set.add(codePoint);
   return;
  }
  if(lower==='punctwidth'||lower==='punctboundwidth'){options.punctOverrides[lower]=stripBraces(value);return;}
  options.diagnostics.push({key:name,value,reason:'unsupported xeCJK key'});
 };

 // Single pass in source order so later declarations override earlier ones.
 for(const {index,value:token} of staticCommands(text,{definitions:true})){
  const command=token.slice(1);
  if(!/^(?:xeCJKsetup|punctstyle|CJKsetecglue|CJKsetglue|ziju|setlength|(?:re)?newcommand|def)$/.test(command))continue;
  const start=index+token.length;
  const cursor=start+/^\s*/.exec(text.slice(start))[0].length;
  if(command==='xeCJKsetup'){
   const group=readGroup(text,cursor);
   if(!group)continue;
   for(const part of splitTopLevel(group.value)){
    const equal=part.indexOf('=');
    if(equal<0)applyKey(part.trim(),true);
    else applyKey(part.slice(0,equal).trim(),part.slice(equal+1).trim());
   }
   continue;
  }
  if(['setlength','newcommand','renewcommand','def'].includes(command)){
   const name=/^\*?\s*(?:\{\s*\\([A-Za-z]+)\s*\}|\\([A-Za-z]+))\s*/.exec(text.slice(cursor));
   if(!name)continue;
   const key=name[1]??name[2];
   if(!/^(?:CJKglue|CJKecglue|linestretch|ccwd|ziju)$/.test(key))continue;
   const value=readGroup(text,cursor+name[0].length);
   if(value)applyKey(key,value.value);
   continue;
  }
  const value=readGroup(text,cursor);
  if(!value)continue;
  if(command==='punctstyle')applyKey('PunctStyle',value.value);
  else if(command==='CJKsetecglue'||command==='CJKsetglue')applyKey('CJKecglue',value.value);
  else if(command==='ziju')applyKey('ziju',value.value);
 }
 return options;
}

const PARAGRAPH_DEFAULTS={pretolerance:100,tolerance:200,linePenalty:10,hyphenPenalty:50,exHyphenPenalty:50,adjDemerits:10000,doubleHyphenDemerits:10000,finalHyphenDemerits:5000,leftHyphenMin:2,rightHyphenMin:3,spaceSkip:null,emergency:undefined,frenchSpacing:false};
// Assignments found in `source` win, `base` (a resolved preamble result) fills
// what the source leaves out, defaults fill the rest. With base=null the source
// is the whole preamble and the last assignment wins, as before. staticOnly
// keeps assignments in \def bodies, conditionals and package options out.
export function paragraphParameters(source,base=null,staticOnly=false){
 const text=stripComments(source);
 const commands=staticOnly||/\\(?:documentclass|sloppy|fussy|usepackage|RequirePackage)\b/.test(text)?[...staticCommands(text)]:[];
 const starts=new Set(commands.map(token=>token.index));
 const matches=(pattern,after=null)=>[...text.matchAll(pattern)].filter(match=>
  (after===null||match.index>after)&&((!staticOnly&&after===null)||starts.has(match.index)));
 const read=(name,after=null)=>{
  const match=matches(new RegExp('\\\\'+name+'\\s*(?:=\\s*)?(-?\\d+)\\b','g'),after).at(-1);
  return match?Number(match[1]):undefined;
 };
 const dimension='-?(?:\\d*\\.)?\\d+\\s*(?:sp|pt|pc|in|bp|cm|mm|em|ex)';
 const glue=(name,after=null)=>{
  const assignment=new RegExp('\\\\'+name+'\\s*(?:=\\s*)?('+dimension+')(?:\\s+plus\\s+('+dimension+'))?(?:\\s+minus\\s+('+dimension+'))?','g');
  const match=matches(assignment,after).at(-1);
  const wrapped=new RegExp('\\\\setlength\\s*\\{\\s*\\\\'+name+'\\s*\\}\\s*\\{\\s*('+dimension+')(?:\\s+plus\\s+('+dimension+'|1fil))?(?:\\s+minus\\s+('+dimension+'))?\\s*\\}','g');
  const explicit=matches(wrapped,after).at(-1);
  if(explicit&&(!match||explicit.index>match.index))
   return {width:explicit[1],stretch:explicit[2]??'0pt',shrink:explicit[3]??'0pt'};
  return match?{width:match[1],stretch:match[2]??'0pt',shrink:match[3]??'0pt'}:undefined;
 };
 // The stock classes run \sloppy while processing the twocolumn class option.
 const classToken=commands.find(token=>token.value==='\\documentclass');
 const declared=classToken&&classDeclaration(text.slice(classToken.index));
 const twoColumnDefault=declared?.options.includes('twocolumn')&&/^(?:article|report|book)$/.test(declared.rawClassName);
 const mode=commands.findLast(token=>token.value==='\\sloppy'||token.value==='\\fussy'||(twoColumnDefault&&token===classToken));
 const fussy=mode?.value==='\\fussy',afterMode=mode?.index??null;
 const exceptions=new Map(base?.exceptions??[]);for(const match of matches(/\\hyphenation\s*\{([^}]*)\}/g))for(const entry of match[1].trim().split(/\s+/))exceptions.set(entry.replaceAll('-','').toLowerCase(),entry.split('-'));
 const spacing=matches(/\\(nonfrenchspacing|frenchspacing)\b/g).at(-1)?.[1];
 const value=(key,found)=>found!==undefined?found:base?.[key]!==undefined?base[key]:PARAGRAPH_DEFAULTS[key];
 let modeEmergency=fussy?'0pt':'3em';
 if(mode&&mode===classToken){
  // The class evaluates this dimension once in its initial normal-size font.
  const declaration='\\documentclass['+declared.classOptionsRaw+']{'+declared.rawClassName+'}';
  modeEmergency=(3*namedFontSizes(declaration).normalsize).toFixed(5)+'pt';
 }
 // parskip rewrites \parfillskip before the first paragraph. A later explicit
 // \parfillskip assignment wins; otherwise the package leaves 0pt plus 1fil
 // (no parfill), 30pt plus 1fil (bare parfill) or the given width.
 const packageSpacing=paragraphPackageConfiguration(text);
 let parfillskip=glue('parfillskip',packageSpacing.parskip.from??null);
 if(!parfillskip&&packageSpacing.parskip.loaded){
  const parfill=packageSpacing.parskip.parfill;
  parfillskip={width:parfill.present?(parfill.value==null?'30pt':parfill.value):'0pt',
   stretch:'1fil',shrink:'0pt'};
 }
  parfillskip??=base?.parfillskip??{width:'0pt',stretch:'1fil',shrink:'0pt'};
  // The inline packages change paragraph defaults globally. Reuse the package
  // scan paragraphPackageConfiguration already performed; a paragraph-level
  // overlay source has no declarations, so keep the resolved base.
  const resolvedInline=packageSpacing.inline??inlinePackageConfiguration(text);
  const inlineLoaded=resolvedInline.ragged2e.loaded||resolvedInline.hyphenat.loaded||
    resolvedInline.ulem.loaded||resolvedInline.soul.loaded||resolvedInline.embrac.loaded||
    resolvedInline.lettrine.loaded;
  const inlinePackages=inlineLoaded||!base?.inlinePackages?resolvedInline:base.inlinePackages;
  const result={...(base??{})};
 for(const [key,name] of Object.entries({pretolerance:'pretolerance',linePenalty:'linepenalty',hyphenPenalty:'hyphenpenalty',exHyphenPenalty:'exhyphenpenalty',adjDemerits:'adjdemerits',doubleHyphenDemerits:'doublehyphendemerits',finalHyphenDemerits:'finalhyphendemerits',leftHyphenMin:'lefthyphenmin',rightHyphenMin:'righthyphenmin'}))result[key]=value(key,read(name));
 result.tolerance=read('tolerance',afterMode)??(mode?(fussy?PARAGRAPH_DEFAULTS.tolerance:9999):value('tolerance'));
 result.frenchSpacing=spacing===undefined?value('frenchSpacing',undefined):spacing==='frenchspacing';
 result.spaceSkip=value('spaceSkip',glue('spaceskip'));
 const emergencyPattern=new RegExp('\\\\(?:emergencystretch\\s*(?:=\\s*)?('+dimension+')|'+
  'setlength\\s*\\{\\s*\\\\emergencystretch\\s*\\}\\s*\\{\\s*('+dimension+')\\s*\\})','g');
 const emergency=matches(emergencyPattern,afterMode).at(-1);
 result.emergency=emergency?.[1]??emergency?.[2]??(mode?modeEmergency:value('emergency'));
  result.parfillskip=parfillskip;
  result.exceptions=exceptions;
  result.inlinePackages=inlinePackages;
  // ragged2e[document] installs \RaggedRight at \begin{document}; paragraphs
  // without an explicit alignment use that document default. An explicit
  // paragraph \justifying still wins at the call site.
  result.defaultAlign=inlinePackages.ragged2e.defaultAlign;
  // hyphenat[ none ] sets \hyphenpenalty and \exhyphenpenalty to 10000 for the
  // whole document. Explicit discretionary breaks (\hyp, \-) are unaffected.
  result.hyphenationDisabled=inlinePackages.hyphenat.none;
  return result;
}
// babel/polyglossia names that select the same pattern set. All English
// variants map to the one hyphenation dictionary the browser layout has; every
// other language is named only so its paragraphs switch hyphenation off
// instead of quietly applying English patterns.
const LANGUAGE_ALIASES=new Map([
 ['english','english'],['american','english'],['usenglish','english'],['ukenglish','english'],['british','english'],['canadian','english'],['australian','english'],['newzealand','english'],
 ['german','german'],['ngerman','ngerman'],
 ['french','french'],['francais','french'],
 ['spanish','spanish'],['italian','italian'],['portuguese','portuguese'],['portuges','portuguese'],['brazilian','brazilian'],['catalan','catalan'],['polish','polish'],['russian','russian'],['greek','greek'],['latin','latin'],
]);
const NON_LANGUAGE_OPTIONS=new Set(['nil','activeacute','es-tabla']);
export function canonicalLanguage(value){
 return LANGUAGE_ALIASES.get(stripBraces(String(value??'')).trim().toLowerCase())??null;
}

// Main language of the document from babel (main=<lang>, else the last
// language; the first load wins) or polyglossia (\setmainlanguage /
// \setdefaultlanguage). Options that are not languages are reported, never
// guessed; a declared non-English language turns hyphenation off because only
// the English dictionary exists. No language package keeps the TeX default
// English patterns.
export function resolveLanguageOptions(source){
 const text=stripComments(source);
 const diagnostics=[];
 const tokens=[...sourceStructure(text)].filter(token=>token.topLevel&&token.kind==='command');
 const loads=[];
 for(const token of tokens){
  if(token.value!=='\\usepackage'&&token.value!=='\\RequirePackage')continue;
  const declaration=/^\s*(?:\[([^\]]*)\]\s*)?\{([^{}]*)\}/.exec(text.slice(token.end));
  if(!declaration)continue;
  const names=declaration[2].split(',').map(name=>name.trim());
  for(const name of ['babel','polyglossia'])if(names.includes(name))loads.push({name,options:declaration[1]??''});
 }
 const load=loads[0];
 if(!load)return {language:null,hyphenation:'english',diagnostics};
 if(loads.length>1)diagnostics.push({key:load.name,value:loads[1].options,reason:'additional language package load ignored'});
 let language=null,unsupported=false;
 if(load.name==='babel'){
  let main,last;
  for(const option of splitTopLevel(load.options)){
   const equal=option.indexOf('=');
   if(equal>=0){
    const key=option.slice(0,equal).trim().toLowerCase(),raw=option.slice(equal+1);
    if(key==='main'){
     const canonical=canonicalLanguage(raw);
     if(canonical)main=canonical;
     else{unsupported=true;diagnostics.push({key:'babel',value:option,reason:'unknown main language'});}
    }else diagnostics.push({key:'babel',value:option,reason:'option not read as a language'});
    continue;
   }
   const canonical=canonicalLanguage(option);
   if(canonical)last=canonical;
   else if(NON_LANGUAGE_OPTIONS.has(option.trim().toLowerCase()))diagnostics.push({key:'babel',value:option,reason:'not a language'});
   else{unsupported=true;diagnostics.push({key:'babel',value:option,reason:'unknown language; English hyphenation not applied'});}
  }
  language=main??last??null;
  if(!language&&!unsupported)diagnostics.push({key:'babel',value:load.options,reason:'no main language declared; TeX default patterns'});
 }else{
  for(const token of tokens){
   if(token.value!=='\\setmainlanguage'&&token.value!=='\\setdefaultlanguage')continue;
   const argument=/^\s*(?:\[[^\]]*\]\s*)?\{([^{}]*)\}/.exec(text.slice(token.end));
   if(!argument)continue;
   const canonical=canonicalLanguage(argument[1]);
   if(canonical)language=canonical;
   else{unsupported=true;diagnostics.push({key:token.value.slice(1),value:argument[1],reason:'unknown language'});}
  }
  if(!language&&!unsupported)diagnostics.push({key:'polyglossia',value:'',reason:'no main language declared'});
 }
 if(language&&language!=='english')diagnostics.push({key:'language',value:language,reason:'no hyphenation patterns for this language; English patterns not applied'});
 return {language,hyphenation:language?(language==='english'?'english':'none'):unsupported?'none':'english',diagnostics};
}

// microtype is parameters only: expansion/spacing/kerning and the full
// protrusion/tracking algorithms have no calibrated browser metric, so every
// option string is preserved verbatim and reported, with no layout effect.
export function microtypeParameters(source){
 const text=stripComments(source);
 const options=[];
 for(const token of sourceStructure(text)){
  if(!token.topLevel||token.kind!=='command')continue;
  if(token.value!=='\\usepackage'&&token.value!=='\\RequirePackage')continue;
  const declaration=/^\s*(?:\[([^\]]*)\]\s*)?\{([^{}]*)\}/.exec(text.slice(token.end));
  if(!declaration)continue;
  if(!declaration[2].split(',').some(name=>name.trim()==='microtype'))continue;
  options.push(declaration[1]??'');
 }
 const diagnostics=options.slice(1).map(raw=>({key:'microtype',value:raw,reason:'additional load ignored'}));
 if(options.length)diagnostics.push({key:'microtype',value:options[0],reason:'protrusion/tracking/expansion need a calibrated metric; parameters preserved, no browser effect'});
 return {declared:options.length>0,options,effect:'none',diagnostics};
}
// space is the current face's normal interword advance. For the calibrated
// Latin Modern face its extra-space dimension is one third of that advance.
export function interwordGlue({space, em, skip, factor, extra, profile}) {
  const custom = skip && texDimension(skip.width, em) !== 0;
  const sentenceSpace = extra && (!custom || profile.engine === 'lualatex') ? space / 3 : 0;
  return {
    width: (custom ? texDimension(skip.width, em) : space) + sentenceSpace,
    stretch: (custom ? texDimension(skip.stretch, em) : space / 2) * factor,
    shrink: (custom ? texDimension(skip.shrink, em) : space / 3) / factor,
  };
}
