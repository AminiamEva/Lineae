import {sourceStructure,staticCommands} from './source-structure.mjs';
import {group,trivia,environmentEnd} from './tblr.mjs';

export const theoremNames = Object.freeze({theorem:'Theorem',lemma:'Lemma',proposition:'Proposition',corollary:'Corollary',definition:'Definition',remark:'Remark',proof:'Proof'});

function optionalArgument(source,index){
  const at=trivia(source,index);
  if(source[at]!=='[')return null;
  const parsed=group(source,at,'[',']');
  return parsed?{value:parsed.value,end:parsed.end}:null;
}

function bracedArgument(source,index){
  const at=trivia(source,index);
  return source[at]==='{'?group(source,at):null;
}

function withoutComments(text){
  return text.replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,part=>part.startsWith('%')?'':part);
}

// Key-value lists may nest braces (math, \cite[p.~37]{...}); split only at
// top-level commas.
function splitList(value){
  value=withoutComments(value);
  const parts=[];
  let depth=0,start=0;
  for(let index=0;index<value.length;index++){
    const char=value[index];
    if(char==='\\'){index++;continue;}
    if(char==='{')depth++;
    else if(char==='}'&&depth>0)depth--;
    else if(char===','&&!depth){parts.push(value.slice(start,index));start=index+1;}
  }
  parts.push(value.slice(start));
  return parts.map(part=>part.trim()).filter(Boolean);
}

// keyval removes one level of grouping braces from a value; the raw list stays
// in args for lossless round-trips.
function unbrace(value){
  if(value[0]!=='{'||value.at(-1)!=='}')return value;
  const inner=group(value,0);
  return inner&&inner.end===value.length?inner.value:value;
}

function keyPairs(source){
  return splitList(source).map(option=>{
    const equal=option.indexOf('=');
    return equal<0?[option.toLowerCase(),true]:
      [option.slice(0,equal).trim().toLowerCase(),unbrace(option.slice(equal+1).trim())];
  });
}

// ntheorem's nonumber* styles declare unnumbered environments.
const unnumberedStyle=/^nonumber/;
const ntheoremSettings=Object.freeze({theorembodyfont:'bodyfont',theoremheaderfont:'headfont',
  theoremseparator:'separator',theoremsymbol:'symbol',theoremindent:'indent',
  theoremnumbering:'numbering',theoremprework:'prework',theorempostwork:'postwork'});

// Ordered \newtheorem/\declaretheorem declarations. Records keep the exact
// environment name (case, `*` and `-` included) and raw arguments; numbering
// and display title are derived only from what the source actually declares.
export function theoremDeclarations(preamble=''){
  const text=String(preamble);
  const records=[];
  let style='plain',swap=false,numbered=true;
  let settings={};
  for(const token of staticCommands(text,{environments:true})){
    if(token.kind==='begin'||token.value==='\\endinput')break;
    const command=token.value;
    const next=trivia(text,token.end);
    const star=text[next]==='*';
    const cursor=star?next+1:token.end;
    if(command==='\\theoremstyle'){
      const argument=bracedArgument(text,cursor);
      if(!argument)continue;
      style=argument.value.trim();
      numbered=!unnumberedStyle.test(style);
      records.push({command:'theoremstyle',style,value:argument.value,
        start:token.index,end:argument.end});
      continue;
    }
    if(Object.hasOwn(ntheoremSettings,command.slice(1))){
      const setting=ntheoremSettings[command.slice(1)];
      const argument=bracedArgument(text,cursor);
      if(!argument)continue;
      settings={...settings,[setting]:argument.value};
      records.push({command:command.slice(1),setting,value:argument.value,
        start:token.index,end:argument.end});
      continue;
    }
    if(command==='\\swapnumbers'){
      swap=!swap;
      records.push({command:'swapnumbers',swap,start:token.index,end:cursor});
      continue;
    }
    if(command==='\\newtheoremstyle'){
      const name=bracedArgument(text,cursor);
      if(!name)continue;
      const args=[];
      let end=name.end;
      while(args.length<8){
        const argument=bracedArgument(text,end);
        if(!argument)break;
        args.push(argument.value);
        end=argument.end;
      }
      records.push({command:'newtheoremstyle',style:name.value.trim(),name:name.value.trim(),
        args,complete:args.length===8,start:token.index,end});
      continue;
    }
    if(command==='\\declaretheoremstyle'){
      const keys=optionalArgument(text,cursor);
      if(!keys)continue;
      const name=bracedArgument(text,keys.end);
      if(!name)continue;
      records.push({command:'declaretheoremstyle',style:name.value.trim(),name:name.value.trim(),
        keys:keyPairs(keys.value),args:{keys:keys.value},start:token.index,end:name.end});
      continue;
    }
    if(command==='\\declaretheorem'){
      const keys=optionalArgument(text,cursor);
      const names=bracedArgument(text,keys?.end??cursor);
      if(!names)continue;
      const pairs=keys?keyPairs(keys.value):[];
      for(const name of splitList(names.value)){
        const record={command:'declaretheorem',env:name,title:name.toUpperCase(),style,
          numbered,swap,counter:null,parent:null,qed:null,
          args:{keys:keys?.value??null,name:names.value},start:token.index,end:names.end};
        let parentSet=false,siblingSet=false;
        for(const [key,value] of pairs){
          if(key==='style')record.style=String(value);
          else if(['parent','numberwithin','within'].includes(key)){
            if(!parentSet&&!siblingSet){record.parent=String(value);parentSet=true;}
          }else if(['sibling','numberlike','sharenumber'].includes(key)){
            if(!parentSet&&!siblingSet){record.counter=String(value);siblingSet=true;}
          }else if(['title','name','heading'].includes(key))record.title=String(value);
          else if(['unnumbered','starred'].includes(key))record.numbered=false;
          else if(key==='numbered'){
            record.numbered=value===true||value==='yes'?true:
              value===false||value==='no'?false:String(value);
          }else if(key==='headformat'&&/\bswapnumber\b/.test(String(value)))record.swap=true;
          else if(key==='qed')record.qed=value;
        }
        records.push(record);
      }
      continue;
    }
    if(command==='\\newtheorem'||command==='\\renewtheorem'){
      const env=bracedArgument(text,cursor);
      if(!env)continue;
      let shared=optionalArgument(text,env.end);
      const title=bracedArgument(text,shared?.end??env.end);
      if(!title)continue;
      let parent=shared?null:optionalArgument(text,title.end);
      const end=parent?.end??title.end;
      records.push({command:command.slice(1),env:env.value.trim(),title:title.value,style,
        numbered:!star&&numbered,swap,
        counter:shared?(shared.value.trim()||null):null,
        parent:parent?(parent.value.trim()||null):null,
        ...settings,
        args:{env:env.value,shared:shared?.value??null,title:title.value,parent:parent?.value??null},
        start:token.index,end});
    }
  }
  return records;
}

// Effective declaration per environment; a later \renewtheorem wins.
export function theoremEnvironments(preamble=''){
  const environments=new Map();
  for(const record of theoremDeclarations(preamble))if(record.env)environments.set(record.env,record);
  return environments;
}

// amsthm defines plain/definition/remark; ntheorem redefines those and adds
// break/nonumber variants. Font values stay LaTeX fragments and are only
// translated to CSS tokens at display time.
const AMSTHM_STYLES=Object.freeze({
  plain:{headfont:'\\bfseries',bodyfont:'\\itshape',headpunct:'.',postheadspace:'5pt plus 1pt minus 1pt'},
  definition:{headfont:'\\bfseries',bodyfont:'',headpunct:'.'},
  remark:{headfont:'\\itshape',bodyfont:'',headpunct:'.'},
});
const NTHEOREM_FONTS={headfont:'\\normalfont\\bfseries',bodyfont:'\\itshape',headpunct:'.'};
const NTHEOREM_STYLES=Object.freeze({
  plain:NTHEOREM_FONTS,
  break:NTHEOREM_FONTS,
  change:{...NTHEOREM_FONTS,swap:true},
  changebreak:{...NTHEOREM_FONTS,swap:true},
  margin:{...NTHEOREM_FONTS,swap:true},
  marginbreak:{...NTHEOREM_FONTS,swap:true},
  definition:{headfont:'\\normalfont\\bfseries',bodyfont:'',headpunct:'.'},
  remark:{headfont:'\\itshape',bodyfont:'',headpunct:'.'},
  nonumberplain:{...NTHEOREM_FONTS,unnumbered:true},
  nonumberbreak:{...NTHEOREM_FONTS,unnumbered:true},
  nonumberdefinition:{headfont:'\\normalfont\\bfseries',bodyfont:'',headpunct:'.',unnumbered:true},
  nonumberremark:{headfont:'\\itshape',bodyfont:'',headpunct:'.',unnumbered:true},
  empty:{headfont:'',bodyfont:'\\itshape',headpunct:'.',empty:true},
  emptybreak:{headfont:'',bodyfont:'\\itshape',headpunct:'.',empty:true},
});
const PROOF_STYLE=Object.freeze({headfont:'\\itshape',bodyfont:'',headpunct:'.'});
// An unknown style name is kept neutral: the defining .sty was not read, so
// guessing amsthm's italic body would misrepresent the document.
const NEUTRAL_STYLE=Object.freeze({headfont:'',bodyfont:'',headpunct:'.'});
const STYLE_KEYS=Object.freeze({spaceabove:'above',spacebelow:'below',bodyfont:'bodyfont',
  headfont:'headfont',notefont:'notefont',headpunct:'headpunct',postheadspace:'postheadspace',
  headindent:'indent',headformat:'headformat',notebraces:'notebraces',qed:'qed'});

export function theoremStyles(preamble=''){
  const source=String(preamble);
  let family='amsthm';
  for(const token of staticCommands(source)){
    if(token.value==='\\endinput')break;
    if(token.value!=='\\usepackage'&&token.value!=='\\RequirePackage')continue;
    const options=optionalArgument(source,token.end);
    const names=bracedArgument(source,options?.end??token.end);
    if(names&&splitList(names.value).includes('ntheorem')){family='ntheorem';break;}
  }
  const styles=new Map(Object.entries(family==='ntheorem'?NTHEOREM_STYLES:AMSTHM_STYLES)
    .map(([name,value])=>[name,{...value}]));
  for(const record of theoremDeclarations(source)){
    if(record.command==='newtheoremstyle'&&record.complete){
      const [above,below,bodyfont,indent,headfont,headpunct,postheadspace]=record.args;
      styles.set(record.name,{above,below,bodyfont,indent,headfont,headpunct,postheadspace});
    }else if(record.command==='declaretheoremstyle'){
      const style={...(styles.get('plain')??NEUTRAL_STYLE)};
      for(const [key,value] of record.keys){
        const field=STYLE_KEYS[key];
        if(field&&value!==true)style[field]=String(value);
      }
      styles.set(record.name,style);
    }
  }
  return {family,styles};
}

// Resolve a declaration's effective style: its named style, overridden by the
// ntheorem toks in force at declaration time (bodyfont, headfont, separator,
// symbol) and by thmtools per-environment qed.
export function theoremStyle(declaration,styles,kind){
  const base=declaration
    ?(styles?.get(String(declaration.style??'plain'))??NEUTRAL_STYLE)
    :kind==='proof'?PROOF_STYLE:(styles?.get('plain')??NEUTRAL_STYLE);
  const style={...base};
  for(const [field,recordKey] of [['bodyfont','bodyfont'],['headfont','headfont'],
    ['headpunct','separator'],['indent','indent'],['qed','symbol']])
    if(declaration?.[recordKey]!==undefined&&declaration[recordKey]!==true)style[field]=declaration[recordKey];
  if(typeof declaration?.qed==='string'&&declaration.qed)style.qed=declaration.qed;
  if(declaration?.numbered===false||declaration?.numbered==='unless unique')style.unnumbered=true;
  if(/\bswapnumber\b/.test(String(style.headformat??'')))style.swap=true;
  if(declaration?.swap)style.swap=true;
  return style;
}

// Map amsthm's font macros to the two CSS properties the head and body can
// carry. Order matters: \normalfont resets both, \upshape only the shape.
function fontTokens(source){
  let bold=false,italic=false;
  for(const match of withoutComments(String(source??'')).matchAll(/\\([A-Za-z]+)/g))switch(match[1]){
    case 'bfseries':bold=true;break;
    case 'mdseries':bold=false;break;
    case 'normalfont':bold=false;italic=false;break;
    case 'itshape':case 'slshape':italic=true;break;
    case 'upshape':italic=false;break;
    default:break;
  }
  return [bold?'bold':'',italic?'italic':''].filter(Boolean).join(' ');
}

function cssLength(value){
  const match=/^\s*(-?\d*\.?\d+)\s*(pt|em|ex|cm|mm|in|pc)\s*$/i.exec(String(value??''));
  return match?match[1]+match[2]:null;
}

function noteBraces(value){
  const text=String(value??'').trim();
  const first=text.startsWith('{')?group(text,0):null;
  const second=first?group(text,first.end):null;
  return first&&second?[first.value,second.value]:['(',')'];
}

const QED_GLYPHS=Object.freeze({'\\square':'\u25a1','\\Box':'\u25a1','\\openbox':'\u25a1',
  '\\blacksquare':'\u25a0','\\qedsymbol':'\u25a1'});
export function qedGlyph(source){
  const text=String(source??'').trim();
  if(!text)return null;
  if(Object.hasOwn(QED_GLYPHS,text))return QED_GLYPHS[text];
  return /^[^{}\\]*$/.test(text)?text:null;
}

// The end-of-proof mark in force at the end of the preamble. amsthm defaults
// to \openbox; ntheorem's \theoremsymbol starts empty. Unrecognized macros
// yield null so the browser draws no box it cannot justify.
export function proofSymbol(preamble='',family='amsthm'){
  const source=String(preamble);
  let glyph=family==='ntheorem'?null:QED_GLYPHS['\\openbox'];
  for(const token of staticCommands(source,{definitions:true,environments:true})){
    if(token.kind==='begin'||token.value==='\\endinput')break;
    let start=token.end;
    if(token.value!=='\\theoremsymbol'){
      if(!['\\def','\\newcommand','\\renewcommand'].includes(token.value))continue;
      start=trivia(source,token.index+token.value.length);
      if(source[start]==='*')start=trivia(source,start+1);
      const target=group(source,start);
      if(target?.value.trim()==='\\qedsymbol')start=target.end;
      else if(source.startsWith('\\qedsymbol',start))start+='\\qedsymbol'.length;
      else continue;
    }
    const parsed=bracedArgument(source,start);
    if(parsed)glyph=qedGlyph(withoutComments(parsed.value));
  }
  return glyph;
}

function plainName(value){
  const text=String(value??'').trim();
  return text&&!/[\\{}$%&#_]/.test(text)?text:null;
}
function punctuated(text,punct){
  const trailing=/[.!?:;,]$/.test(text);
  return trailing||!punct?text:text+punct;
}
// Head text for one theorem instance: name/number order (swapnumbers), optional
// note in the declared braces, and the head punctuation. proof's optional
// argument replaces its whole head, as amsthm's proof environment does.
export function theoremHeading(profile,kind,number,note){
  const declaration=profile?.theorems?.get?.(kind)??null;
  const style=theoremStyle(declaration,profile?.theoremStyles??new Map(),kind);
  const fallback=kind==='proof'?(profile?.proofName??theoremNames.proof):(theoremNames[kind]??kind);
  // An explicitly empty declared name is a display choice (AMS varthm): the
  // note becomes the whole head, and the environment name must not leak in.
  const declared=declaration?String(declaration.title??''):null;
  const name=declaration?(plainName(declared)??(/^\s*$/.test(declared)?'':fallback)):fallback;
  const qed=style.qed===undefined?null:qedGlyph(style.qed);
  const punct=style.headpunct===undefined?'.':String(style.headpunct);
  if(kind==='proof'&&!number)return {heading:punctuated(note||name,punct),
    head:fontTokens(style.headfont),body:'',qed:style.qed===undefined?profile?.proofQed??null:qed,
    swap:false,above:cssLength(style.above),below:cssLength(style.below)};
  const [left,right]=noteBraces(style.notebraces);
  const noteText=note?left+note+right:'';
  if(style.empty)return {heading:note??'',head:fontTokens(style.headfont),
    body:fontTokens(style.bodyfont),qed,swap:false,
    above:cssLength(style.above),below:cssLength(style.below)};
  const base=(number?(style.swap?[number,name]:[name,number]):[name]).filter(Boolean).join(' ');
  return {heading:punctuated([base,noteText].filter(Boolean).join(' '),punct),
    head:fontTokens(style.headfont),body:fontTokens(style.bodyfont),qed,
    swap:Boolean(style.swap),above:cssLength(style.above),below:cssLength(style.below)};
}


// Editor imports call this once per document preamble; blocks.mjs then reads
// declarations instead of the fixed seven-name table. A null map keeps the
// legacy behaviour for callers with no preamble context.
let currentEnvironments=null;
// thmtools restatable: the wrapper stores the theorem body and the third
// argument replays it. The index is filled from the whole document because
// replays may sit far from (and after) their definition.
let restatableMacros=new Map();
export function setTheoremSource(preamble=''){
  currentEnvironments=theoremEnvironments(String(preamble||''));
  restatableMacros=new Map();
  return currentEnvironments;
}

// Loaded class/style files may declare kinds the preamble text does not show;
// merge those names into the same registry instead of replacing it.
export function registerTheoremKinds(theorems){
  const merged=new Map(currentEnvironments??[]);
  for(const [name,entry] of theorems??[])
    if(!merged.has(name))merged.set(name,{env:name,title:entry?.title??''});
  currentEnvironments=merged;
}
export function theoremKindTitle(kind){
  return currentEnvironments?.get(kind)?.title??(Object.hasOwn(theoremNames,kind)?theoremNames[kind]:'');
}
export function isTheoremKind(kind){
  return Object.hasOwn(theoremNames,kind)||Boolean(currentEnvironments?.has(kind));
}

export function setRestatableSource(source=''){
  restatableMacros=new Map();
  const text=String(source??'');
  for(const token of sourceStructure(text)){
    if(token.kind!=='begin')continue;
    const open=/^\\begin\{(restatable\*?)\}$/.exec(token.value);
    if(!open)continue;
    const note=optionalArgument(text,token.end);
    const env=bracedArgument(text,note?.end??token.end);
    const macro=env?bracedArgument(text,env.end):null;
    if(!macro||!environmentEnd(text,token.index,open[1]))continue;
    restatableMacros.set(macro.value.trim(),{kind:env.value.trim(),star:open[1]==='restatable*'});
  }
  return restatableMacros;
}

// A paragraph that is exactly \macro or \macro*. Only names declared by a
// restatable wrapper in this document qualify; other lone macros keep their
// existing import path.
export function replayParts(source){
  const match=/^\\([A-Za-z]+)(\*)?$/.exec(String(source).trim());
  if(!match)return null;
  const record=restatableMacros.get(match[1]);
  return record?{macro:match[1],star:Boolean(match[2]),kind:record.kind}:null;
}

function knownKind(kind,declared){
  // With no theorem declaration at all keep the editor's base palette working;
  // once the preamble declares anything, only those names (and proof) count.
  return declared
    ? kind==='proof'||declared.has(kind)||(declared.size===0&&Object.hasOwn(theoremNames,kind))
    : Object.hasOwn(theoremNames,kind);
}

const opaqueTitle=/[\\$[\]{}%&#^_\r\n]/;
export function theoremParts(source,declared=currentEnvironments) {
  // 2F callers pass {kinds}; keep 2A's preamble-parsed names too.
  if(declared&&!declared.has&&declared.kinds)
    declared=new Set([...declared.kinds,...(currentEnvironments?.keys()??[])]);
  const trimmed=String(source).trim();
  const start=String(source).indexOf(trimmed);
  if(start<0)return null;
  const open=/^\\begin\{([^{}\r\n]+)\}/.exec(trimmed);
  if(!open)return null;
  let kind=open[1],from=open[0].length,note=null,wrapper=null;
  if(kind==='restatable'||kind==='restatable*'){
    // restatable[note]{env}{macro}: the note belongs to the theorem, the
    // wrapper's own bytes (both mandatory arguments included) stay in `begin`.
    note=optionalArgument(trimmed,from);
    const env=bracedArgument(trimmed,note?.end??from);
    const macro=env?bracedArgument(trimmed,env.end):null;
    if(!env||!macro)return null;
    wrapper={environment:kind,macro:macro.value.trim(),star:kind==='restatable*'};
    kind=env.value.trim();
    from=macro.end;
  }else{
    // The begin tag may carry a note; nested braces keep it opaque to a regex.
    note=optionalArgument(trimmed,from);
    if(note)from=note.end;
  }
  if(!knownKind(kind,declared))return null;
  const closing='\\end{'+(wrapper?wrapper.environment:kind)+'}';
  if(!trimmed.endsWith(closing)||environmentEnd(trimmed,0,open[1])?.end!==trimmed.length)return null;
  const body=trimmed.slice(from,trimmed.length-closing.length);
  // Complex notes stay in `begin` byte-for-byte and are not offered as an
  // editable title; a plain note is also safe inside an HTML attribute.
  const title=note&&!opaqueTitle.test(note.value)?note.value:null;
  return {kind,title,body,bodyFrom:start+from,begin:trimmed.slice(0,from),end:closing,
    ...(wrapper&&{restatable:wrapper.macro,restatableStar:wrapper.star})};
}

// Only plain titles are exposed by theoremParts. Never replace an opaque
// optional note (e.g. a citation) or the arguments of a restatable wrapper.
export function theoremOpening({begin,title}) {
  if(!begin)return null;
  const open=/^\\begin\{[^{}\r\n]+\}/.exec(begin);
  if(!open)return null;
  const at=trivia(begin,open[0].length),note=optionalArgument(begin,open[0].length);
  if(note&&opaqueTitle.test(note.value))return title==null?begin:null;
  if(title!=null&&opaqueTitle.test(title))return null;
  if((note?.value??null)===(title??null))return begin;
  const value=title==null?'':'['+title+']';
  return begin.slice(0,at)+value+begin.slice(note?.end??at);
}
