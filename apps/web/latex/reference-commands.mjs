import {staticCommands} from './source-structure.mjs';
import {group,trivia,clean} from './tblr.mjs';

// Lexical parsing only. A command is understood when its argument shape is
// fixed; dynamic keys, unknown commands and unsupported option syntax stay
// outside this table so the caller keeps the exact source in Raw.
// `args` describes required braced groups in order:
//   key   - one cleaned cross-reference key
//   keys  - a comma-separated key list
//   text  - verbatim balanced content (links, names, files)
const COMMANDS = {
  label:{kind:'label',args:['key'],star:false},
  linelabel:{kind:'label',args:['key'],star:false},
  cite:{kind:'cite',args:['keys'],options:2},
  citet:{kind:'cite',args:['keys'],options:2},
  citep:{kind:'cite',args:['keys'],options:2},
  citealt:{kind:'cite',args:['keys'],options:2},
  citealp:{kind:'cite',args:['keys'],options:2},
  Citet:{kind:'cite',args:['keys'],options:2},
  Citep:{kind:'cite',args:['keys'],options:2},
  Citealt:{kind:'cite',args:['keys'],options:2},
  Citealp:{kind:'cite',args:['keys'],options:2},
  citeauthor:{kind:'cite',args:['keys'],options:2},
  Citeauthor:{kind:'cite',args:['keys'],options:2},
  // biblatex citation commands keep their star and up to two optional
  // arguments per cite; plural forms repeat [pre][post]{keys} groups.
  parencite:{kind:'cite',args:['keys'],options:2},
  Parencite:{kind:'cite',args:['keys'],options:2},
  textcite:{kind:'cite',args:['keys'],options:2},
  Textcite:{kind:'cite',args:['keys'],options:2},
  autocite:{kind:'cite',args:['keys'],options:2},
  Autocite:{kind:'cite',args:['keys'],options:2},
  footcite:{kind:'cite',args:['keys'],options:2},
  Footcite:{kind:'cite',args:['keys'],options:2},
  smartcite:{kind:'cite',args:['keys'],options:2},
  Smartcite:{kind:'cite',args:['keys'],options:2},
  supercite:{kind:'cite',args:['keys'],options:2},
  Supercite:{kind:'cite',args:['keys'],options:2},
  fullcite:{kind:'cite',args:['keys'],options:2},
  Fullcite:{kind:'cite',args:['keys'],options:2},
  citetitle:{kind:'cite',args:['keys'],options:2},
  Citetitle:{kind:'cite',args:['keys'],options:2},
  citeurl:{kind:'cite',args:['keys'],options:2},
  Citeurl:{kind:'cite',args:['keys'],options:2},
  citedate:{kind:'cite',args:['keys'],options:2},
  Citedate:{kind:'cite',args:['keys'],options:2},
  cites:{kind:'cite',args:['keys'],options:2,repeat:true,paren:2},
  Cites:{kind:'cite',args:['keys'],options:2,repeat:true,paren:2},
  parencites:{kind:'cite',args:['keys'],options:2,repeat:true},
  Parencites:{kind:'cite',args:['keys'],options:2,repeat:true},
  textcites:{kind:'cite',args:['keys'],options:2,repeat:true},
  Textcites:{kind:'cite',args:['keys'],options:2,repeat:true},
  autocites:{kind:'cite',args:['keys'],options:2,repeat:true},
  Autocites:{kind:'cite',args:['keys'],options:2,repeat:true},
  footcites:{kind:'cite',args:['keys'],options:2,repeat:true},
  Footcites:{kind:'cite',args:['keys'],options:2,repeat:true},
  smartcites:{kind:'cite',args:['keys'],options:2,repeat:true},
  Smartcites:{kind:'cite',args:['keys'],options:2,repeat:true},
  supercites:{kind:'cite',args:['keys'],options:2,repeat:true},
  Supercites:{kind:'cite',args:['keys'],options:2,repeat:true},
  fullcites:{kind:'cite',args:['keys'],options:2,repeat:true},
  Fullcites:{kind:'cite',args:['keys'],options:2,repeat:true},
  citeyear:{kind:'cite',args:['keys'],options:2,star:false},
  citeyearpar:{kind:'cite',args:['keys'],options:2,star:false},
  citenum:{kind:'cite',args:['keys'],options:2,star:false},
  ref:{kind:'ref',args:['key']},
  pageref:{kind:'ref',args:['key']},
  eqref:{kind:'ref',args:['key'],star:false},
  subref:{kind:'ref',args:['key']},
  autoref:{kind:'ref',args:['key']},
  nameref:{kind:'ref',args:['key']},
  Nameref:{kind:'ref',args:['key']},
  vref:{kind:'ref',args:['key']},
  Vref:{kind:'ref',args:['key']},
  vpageref:{kind:'ref',args:['key']},
  Vpageref:{kind:'ref',args:['key']},
  fref:{kind:'ref',args:['key'],options:1},
  Fref:{kind:'ref',args:['key'],options:1},
  upref:{kind:'ref',args:['key']},
  figref:{kind:'ref',args:['key']}, tabref:{kind:'ref',args:['key']},
  secref:{kind:'ref',args:['key']}, chapref:{kind:'ref',args:['key']},
  partref:{kind:'ref',args:['key']}, thmref:{kind:'ref',args:['key']},
  lemref:{kind:'ref',args:['key']}, defref:{kind:'ref',args:['key']},
  corref:{kind:'ref',args:['key']}, propref:{kind:'ref',args:['key']},
  appref:{kind:'ref',args:['key']},
  zlabel:{kind:'label',args:['key'],star:false},
  zref:{kind:'ref',args:['key'],options:1},
  ztitleref:{kind:'ref',args:['key']},
  zcheck:{kind:'ref',args:['key']},
  zvref:{kind:'ref',args:['key']},
  Zvref:{kind:'ref',args:['key']},
  zvpageref:{kind:'ref',args:['key']},
  Zvpageref:{kind:'ref',args:['key']},
  zvrefrange:{kind:'ref',args:['key','key']},
  zvpagerefrange:{kind:'ref',args:['key','key']},
  nameCref:{kind:'ref',args:['key']},
  namecref:{kind:'ref',args:['key']},
  labelcref:{kind:'ref',args:['keys']},
  labelcpageref:{kind:'ref',args:['keys']},
  cref:{kind:'ref',args:['keys']},
  Cref:{kind:'ref',args:['keys']},
  cpageref:{kind:'ref',args:['keys']},
  Cpageref:{kind:'ref',args:['keys']},
  zcref:{kind:'ref',args:['keys'],options:1},
  zcpageref:{kind:'ref',args:['keys'],options:1},
  crefrange:{kind:'ref',args:['key','key']},
  Crefrange:{kind:'ref',args:['key','key']},
  crefname:{kind:'definition',args:['text','text','text']},
  Crefname:{kind:'definition',args:['text','text','text']},
  newref:{kind:'definition',args:['text'],options:3},
  externaldocument:{kind:'external',args:['text'],options:1},
  zexternaldocument:{kind:'external',args:['text'],options:1},
  href:{kind:'link',args:['text','text'],star:false},
  url:{kind:'link',args:['text'],star:false},
  hyperref:{kind:'link',args:['text'],options:1,star:false},
  hyperlink:{kind:'link',args:['text','text'],star:false},
  hypertarget:{kind:'link',args:['text','text'],star:false},
  // makeidx/index/imakeidx write raw makeindex/xindy entry syntax inside the
  // required group; the optional argument names the target index.
  index:{kind:'index',args:['index'],options:1,star:false},
};

export function citationCommandSignatures() {
  return Object.entries(COMMANDS).filter(([, spec]) => spec.kind === 'cite')
    .map(([name, {star, options, repeat, paren}]) => ({
      name, star: star !== false, options: options ?? 0, repeat: Boolean(repeat), paren: repeat ? 2 : paren ?? 0,
    }));
}

const REFERENCE_COMMANDS = new Set(Object.keys(COMMANDS).filter(name => COMMANDS[name].kind === 'ref'));
const LABEL_COMMANDS = new Set(Object.keys(COMMANDS).filter(name => COMMANDS[name].kind === 'label'));
const LINK_COMMANDS = new Set(Object.keys(COMMANDS).filter(name => COMMANDS[name].kind === 'link'));
const CITE_COMMANDS = new Set(Object.keys(COMMANDS).filter(name => COMMANDS[name].kind === 'cite'));
const INDEX_COMMANDS = new Set(Object.keys(COMMANDS).filter(name => COMMANDS[name].kind === 'index'));

// Balanced braced content without comment stripping: link URLs and names may
// legitimately contain `%`. Escaped braces never change the balance.
function rawGroup(source,index) {
  if(source[index] !== '{') return null;
  let depth=1;
  for(let i=index+1;i<source.length;i++) {
    if(source[i] === '\\') { i++; continue; }
    if(source[i] === '{') depth++;
    else if(source[i] === '}' && !--depth) return {value:source.slice(index+1,i),end:i+1};
  }
  return null;
}

function readArg(source,index,type) {
  const parsed=type==='text' || type==='index' ? rawGroup(source,index) : groupAt(source,index);
  if(!parsed) return null;
  if(type==='key') {
    const key=clean(parsed.value);
    if(!key || /[\\{}]/.test(key)) return null;
    return {value:key,key,from:index+1,to:parsed.end-1,end:parsed.end};
  }
  if(type==='keys') {
    const value=clean(parsed.value);
    const keys=value.split(',').map(key=>key.trim());
    if(!value || /[\\{}]/.test(value) || keys.some(key=>!key)) return null;
    return {value,keys,from:index+1,to:parsed.end-1,end:parsed.end};
  }
  const value=parsed.value;
  if(type==='index' && !value.trim()) return null;
  return {value,from:index+1,to:parsed.end-1,end:parsed.end};
}

function groupAt(source,index) {
  return group(source,index);
}

// fancyref chooses the noun from the key prefix, not the target's type.
// The plain format has no page-relative suffix.
const fancyNames={
  chap:['Chapter','Kapitel'],sec:['Section','Abschnitt'],fig:['Figure','Abbildung'],
  tab:['Table','Tabelle'],eq:['Equation','Gleichung'],enum:['Item','Punkt'],fn:['Footnote','Fußnote'],
};

export function plainFancyref(command,key,number,options){
  const prefix=key.split(':',1)[0];
  if(!key.includes(':')||!Object.hasOwn(fancyNames,prefix))return null;
  const german=options.includes('german');
  const noun=fancyNames[prefix][german?1:0];
  const name=german||command==='Fref'?noun:noun.toLowerCase();
  const label=name+(options.includes('tight')?'\u2009':'\u00a0')+(prefix==='eq'?'('+number+')':number);
  return options.includes('paren')?'('+label+')':label;
}

export function referenceAt(source,index=0,ranges=null) {
  const match=/^\\([A-Za-z]+)(?![A-Za-z])/.exec(source.slice(index));
  if(!match) return null;
  const command=match[1],spec=COMMANDS[command];
  if(!Object.hasOwn(COMMANDS,command)) return null;
  let cursor=trivia(source,index+match[0].length);
  const starred=source[cursor]==='*';
  if(starred) {
    if(spec.star===false) return null;
    cursor++;
  }
  cursor=trivia(source,cursor);
  const options=[],args=[],groups=[],parenOptions=[];
  const optionCount=spec.options ?? 0;
  if(spec.repeat) {
    for(let n=0;n<2;n++) {
      cursor=trivia(source,cursor);
      if(source[cursor]!=='(') break;
      const option=group(source,cursor,'(',')');
      if(!option) return null;
      ranges?.parens?.push({from:cursor+1,to:option.end-1});
      parenOptions.push(option.value);
      cursor=trivia(source,option.end);
    }
  }
  const readGroup=()=>{
    const groupOptions=[];
    for(let n=0;n<optionCount;n++) {
      if(source[cursor]!=='[') break;
      const option=group(source,cursor,'[',']');
      if(!option) return null;
      ranges?.options?.push({from:cursor+1,to:option.end-1});
      options.push(option.value);
      groupOptions.push(option.value);
      cursor=trivia(source,option.end);
    }
    const groupArgs=[];
    for(const type of spec.args) {
      const arg=readArg(source,cursor,type);
      if(!arg) return null;
      ranges?.args?.push({from:arg.from,to:arg.to});
      if(type==='key'||type==='keys')ranges?.keys?.push({from:arg.from,to:arg.to,list:type==='keys'});
      args.push(arg);
      groupArgs.push(arg);
      cursor=trivia(source,arg.end);
    }
    if(spec.repeat) groups.push({options:groupOptions,args:groupArgs.map(arg=>arg.value)});
    return groupArgs[0];
  };
  if(!readGroup()) return null;
  if(spec.repeat) while(source[cursor]==='['||source[cursor]==='{') {
    if(!readGroup()) return null;
  }
  const firstArg=args[0];
  const key=spec.args[0]==='keys' ? firstArg.value : firstArg.key ?? firstArg.value;
  if((command==='fref'||command==='Fref')&&options.length&&
     (starred||options[0]!=='plain'||!key.includes(':')||!Object.hasOwn(fancyNames,key.split(':',1)[0])))return null;
  const keys=spec.args[0]==='keys' ? firstArg.value : undefined;
  return {
    kind:spec.kind,command,key,keys,args:args.map(arg=>arg.value),options,starred,
    ...(parenOptions.length&&{parenOptions}),
    ...(spec.repeat&&{groups}),
    end:args.at(-1).end,keyFrom:firstArg.from,keyTo:firstArg.to,
    sourceCommand:source.slice(index,args.at(-1).end),
  };
}

export function referenceCommand(attrs,kind='ref') {
  if(kind==='label') return LABEL_COMMANDS.has(attrs.command) ? attrs.command : 'label';
  if(kind==='cite') return CITE_COMMANDS.has(attrs.command) ? attrs.command : 'cite';
  if(kind==='index') return INDEX_COMMANDS.has(attrs.command) ? attrs.command : 'index';
  if(kind!=='ref') return kind;
  return REFERENCE_COMMANDS.has(attrs.command)||LINK_COMMANDS.has(attrs.command) ? attrs.command : attrs.equation?'eqref':'ref';
}

function commandSource(command,starred,options,args,parenOptions=[]) {
  let out=(command?'\\'+command:'')+(starred?'*':'');
  for(const option of parenOptions??[]) out+='('+option+')';
  for(const option of options??[]) out+='['+option+']';
  for(const arg of args??[]) out+='{'+arg+'}';
  return out;
}

// Retain all separators, including comments between options and arguments.
// The same key can occur several times, so edit by argument index, not search.
function keySpelling(raw,value,list) {
  // Mask comment contents (including commas) without changing offsets.
  const masked=raw.replace(/%[^\r\n]*/g,c=>' '.repeat(c.length));
  const parts=list?masked.split(','):[masked],keys=list?value.split(','):[value];
  let at=0;
  return parts.map((part,index)=>{
    const source=raw.slice(at,at+part.length);
    at+=part.length+1;
    const left=part.length-part.trimStart().length,right=part.trimEnd().length;
    const key=index===parts.length-1?keys.slice(index).join(',').trim():keys[index]?.trim()??'';
    const separator=index&&index<keys.length?',':'';
    if(part.trim()===key)return separator+source;
    // Shrinking a list removes separators and key text only. Even a comment
    // in the middle of a replaced key still owns its original line ending.
    const comments=source.slice(left,right).match(/%[^\r\n]*(?:\r\n|\r|\n|$)/g)??[];
    return separator+source.slice(0,left)+key+comments.join('')+source.slice(right);
  }).join('');
}

export function serializeReference(attrs,kind='ref') {
  const command=referenceCommand(attrs,kind),saved=attrs.sourceCommand;
  const ranges={args:[],options:[],parens:[]};
  const parsed=typeof saved==='string'?referenceAt(saved,0,ranges):null;
  if(parsed && parsed.end===saved.length && (parsed.kind===kind||(parsed.kind==='link'&&kind==='ref')) &&
      parsed.command===command && parsed.starred===Boolean(attrs.starred)) {
    const args=parsed.args.slice(),options=[...(attrs.options??parsed.options)];
    const parsedParen=parsed.parenOptions??[];
    const parenOptions=attrs.parenOptions??parsedParen;
    if(attrs.args&&JSON.stringify(attrs.args)!==JSON.stringify(parsed.args))args.splice(0,args.length,...attrs.args);
    else if(attrs.keys!=null && attrs.keys!==parsed.key)args[0]=attrs.keys;
    else if(attrs.key!=null)args[0]=attrs.key;
    if(parsed.kind==='link'){
      if(attrs.display!=null&&attrs.display!==parsed.args.at(-1))args[args.length-1]=attrs.display;
      if(command==='hyperref'&&attrs.target!=null&&attrs.target!==(parsed.options[0]??''))options[0]=attrs.target;
      if(command!=='hyperref'&&attrs.target!=null&&attrs.target!==parsed.key)args[0]=attrs.target;
    }
    if(args.length!==parsed.args.length||parenOptions.length!==parsedParen.length)
      return commandSource(command,parsed.starred,options,args,parenOptions);
    const edits=[];
    args.forEach((value,index)=>{
      if(value===parsed.args[index])return;
      const {from,to}=ranges.args[index];
      edits.push({from,to,value:parsed.kind==='link'||parsed.kind==='index'?value:keySpelling(saved.slice(from,to),value,COMMANDS[command].args[0]==='keys')});
    });
    ranges.options.forEach(({from,to},index)=>{
      if(index>=options.length)edits.push({from:from-1,to:to+1,value:''});
      else if(options[index]!==parsed.options[index])edits.push({from,to,value:options[index]});
    });
    ranges.parens.forEach(({from,to},index)=>{
      if(parenOptions[index]!==parsedParen[index])edits.push({from,to,value:parenOptions[index]});
    });
    if(options.length>parsed.options.length){
      const at=parsed.keyFrom-1;
      edits.push({from:at,to:at,value:options.slice(parsed.options.length).map(value=>'['+value+']').join('')});
    }
    return edits.sort((a,b)=>b.from-a.from).reduce((s,e)=>s.slice(0,e.from)+e.value+s.slice(e.to),saved);
  }
  if(COMMANDS[command]?.repeat&&attrs.groups?.length===attrs.args?.length&&attrs.groups?.length){
    const head=commandSource(command,attrs.starred,[],[],attrs.parenOptions);
    return head+attrs.groups.map((group,i)=>commandSource('',false,group.options,[attrs.args[i]])).join('');
  }
  return commandSource(command,attrs.starred,attrs.options,attrs.args??[attrs.keys??attrs.key],attrs.parenOptions);
}

export function serializeHeadingLabel(attrs) {
  if(!attrs.label)return '';
  const saved=attrs.labelSource,start=typeof saved==='string'?trivia(saved,0):0;
  const parsed=typeof saved==='string'?referenceAt(saved,start):null;
  return parsed?.kind==='label'
    ? saved.slice(0,start)+serializeReference({key:attrs.label,command:parsed.command,sourceCommand:saved.slice(start,parsed.end)},'label')+saved.slice(parsed.end)
    : '\\label{'+attrs.label+'}';
}

const CLEVEREF_ENGLISH = {
  chapter:['chapter','chapters'], section:['section','sections'], subsection:['subsection','subsections'],
  subsubsection:['subsubsection','subsubsections'], part:['part','parts'], paragraph:['paragraph','paragraphs'],
  equation:['equation','equations'], figure:['figure','figures'], table:['table','tables'],
  page:['page','pages'], theorem:['theorem','theorems'], lemma:['lemma','lemmas'],
  proposition:['proposition','propositions'], corollary:['corollary','corollaries'],
  definition:['definition','definitions'], remark:['remark','remarks'], example:['example','examples'],
  label:['item','items'],
};
const CLEVEREF_GERMAN = {
  chapter:['Kapitel','Kapitel'], section:['Abschnitt','Abschnitte'], subsection:['Unterabschnitt','Unterabschnitte'],
  subsubsection:['Unterunterabschnitt','Unterunterabschnitte'], part:['Teil','Teile'], paragraph:['Absatz','Abs\u00e4tze'],
  equation:['Gleichung','Gleichungen'], figure:['Abbildung','Abbildungen'], table:['Tabelle','Tabellen'],
  page:['Seite','Seiten'], theorem:['Satz','S\u00e4tze'], lemma:['Lemma','Lemmata'],
  proposition:['Proposition','Propositionen'], corollary:['Korollar','Korollare'],
  definition:['Definition','Definitionen'], remark:['Bemerkung','Bemerkungen'], example:['Beispiel','Beispiele'],
  label:['Element','Elemente'],
};

const capitalize = value => value ? value[0].toUpperCase()+value.slice(1) : value;

// Cleveref options are a package option list plus \crefname/\Crefname
// declarations. Nested braces inside a declared name are read literally; a
// macro-heavy name is kept as-is rather than expanded.
// A TeX comment consumes the line ending and indentation of the next line.
// Decode static values only; source spans continue to use the original text.
function uncomment(value) {
  return value.replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,part=>part[0]==='%'?'':part);
}

export function cleverefConfig(preamble='') {
  const options=[],names={};
  for(const token of staticCommands(preamble)){
    if(token.value==='\\endinput')break;
    if(token.value==='\\usepackage'||token.value==='\\RequirePackage'){
      const start=trivia(preamble,token.end);
      if(preamble[start]!=='[')continue;
      const option=group(preamble,start,'[',']');
      const list=option&&group(preamble,trivia(preamble,option.end));
      if(list&&uncomment(list.value).split(',').some(name=>name.trim()==='cleveref'))options.push(...uncomment(option.value).split(','));
      continue;
    }
    if(token.value!=='\\crefname'&&token.value!=='\\Crefname')continue;
    const ref=referenceAt(preamble,token.index);
    if(!ref)continue;
    const [type,singular,plural]=ref.args.map(a=>a.trim());
    if(!type)continue;
    const entry=Object.hasOwn(names,type)?names[type]:{};
    if(ref.command==='Crefname')Object.assign(entry,{Singular:singular,Plural:plural});
    else Object.assign(entry,{singular,plural});
    Object.defineProperty(names,type,{value:entry,enumerable:true,configurable:true});
  }
  const set=new Set(options.map(option=>option.trim().toLowerCase()).filter(Boolean));
  const mode=['nosort','sort&compress','compress','sort'].find(name=>set.has(name));
  return {capitalise:set.has('capitalise')||set.has('capitalize'),noabbrev:set.has('noabbrev'),
    nameinlink:set.has('nameinlink'),nosort:mode==='nosort'||mode==='compress',
    compress:mode!=='sort'&&mode!=='nosort',language:set.has('german')||set.has('ngerman')?'german':'english',names};
}

export function cleverefName(type,plural,config,capital=false) {
  const override=config.names?.[type];
  const explicit=override?.[plural?'Plural':'Singular'];
  if(capital&&explicit!==undefined)return explicit;
  const table=config.language==='german'?CLEVEREF_GERMAN:CLEVEREF_ENGLISH;
  const pair=Object.hasOwn(table,type)?table[type]:[type,type+'s'];
  const name=override?.[plural?'plural':'singular']??pair[plural?1:0];
  return capital?capitalize(name):name;
}

const numeric = value => {
  const match=/^(-?\d+(?:\.\d+)*)/.exec(String(value??''));
  return match?match[1]:null;
};

function ordered(entries,config) {
  if(config.nosort) return entries.slice();
  return entries.slice().sort((a,b)=>{
    const na=numeric(a.number),nb=numeric(b.number);
    if(na===null||nb===null) return 0;
    if(na.startsWith('-')!==nb.startsWith('-'))return na.startsWith('-')?-1:1;
    return (na.startsWith('-')?-1:1)*na.localeCompare(nb,undefined,{numeric:true});
  });
}

function runList(entries,config) {
  const runs=[];
  for(const entry of entries) {
    const last=runs.at(-1);
    if(config.compress!==false&&last?.type===entry.type){
      const previous=/^((?:\d+\.)*)(\d+)$/.exec(last.to);
      const next=/^((?:\d+\.)*)(\d+)$/.exec(entry.number);
      if(previous&&next&&previous[1]===next[1]&&Number(next[2])===Number(previous[2])+1){
        last.to=entry.number;
        last.values.push(entry.number);
        continue;
      }
    }
    runs.push({type:entry.type,from:entry.number,to:entry.number,values:[entry.number]});
  }
  return runs;
}
// Two consecutive numbers read as "1 and 2"; three or more as a 1-3 range.
function runNumbers(run) {
  return run.values.length<=2?run.values:[run.from+'\u2013'+run.to];
}

function joinNumbers(values,language='english') {
  if(values.length<=1) return values[0]??'';
  return values.slice(0,-1).join(', ')+(language==='german'?' und ':' and ')+values.at(-1);
}

// Format a resolved cleveref family reference. `entries` retain source order
// unless sorting is allowed; `range` marks a two-key \crefrange pair.
export function cleverefText(command,entries,config,range=false) {
  const capital=/^C|^nameC/.test(command)||config.capitalise;
  const named=!/^label/.test(command);
  const page=/pageref$|^Cpageref$/.test(command);
  const entriesInOrder=ordered(page?entries.map(e=>({...e,type:'page',number:e.page})):entries,config);
  if(command==='namecref'||command==='nameCref') {
    if(!entriesInOrder.length) return '??';
    return cleverefName(entriesInOrder[0].type,false,config,capital);
  }
  if(range&&entries.length>=2) {
    const first=entries[0],last=entries.at(-1);
    if(first.type===last.type&&first.number!=null&&last.number!=null)
      return [named?cleverefName(first.type,true,config,capital):'',first.number+'\u2013'+last.number].filter(Boolean).join(' ');
  }
  if(!entriesInOrder.some(entry=>entry.number!=null))return '??';
  if(entriesInOrder.some(entry=>entry.number==null))
    return joinNumbers(entriesInOrder.map(e=>e.number??'??'),config.language);
  const valid=page?Array.from(new Map(entriesInOrder.map(e=>[e.number,e])).values()):entriesInOrder;
  const joiner=config.language==='german'?' und ':' and ';
  if(!named) return joinNumbers(runList(valid,config).flatMap(runNumbers),config.language);
  const groups=[];
  if(config.nosort) {
    for(const entry of valid) {
      const last=groups.at(-1);
      if(last&&last[0].type===entry.type) last.push(entry);
      else groups.push([entry]);
    }
  } else {
    for(const entry of valid) {
      let group=groups.find(item=>item[0].type===entry.type);
      if(!group) { group=[]; groups.push(group); }
      group.push(entry);
    }
  }
  const rendered=groups.map(group=>{
    const runs=runList(group,config);
    const numbers=joinNumbers(runs.flatMap(runNumbers),config.language);
    const plural=runs.length>1||runs[0].values.length>1;
    const name=cleverefName(group[0].type,plural,config,capital);
    return name?name+' '+numbers:numbers;
  });
  const joined=rendered.length<=1?rendered[0]??'??':rendered.slice(0,-1).join(', ')+joiner+rendered.at(-1);
  return joined;
}

// Hyperref link commands keep their arguments in source order. `\hyperref`
// takes its destination from the optional argument, the others from a group.
export function linkTarget(command,args,options=[]) {
  switch(command) {
    case 'href': return {href:args[0]??'',text:args[1]??args[0]??''};
    case 'url': return {href:args[0]??'',text:args[0]??''};
    case 'hyperref': return {label:options[0]??'',text:args[0]??''};
    case 'hyperlink': return {anchor:args[0]??'',text:args[1]??''};
    case 'hypertarget': return {anchor:args[0]??'',text:args[1]??''};
    default: return null;
  }
}

// XeLaTeX selects the xetex driver automatically. pdftex/dvips/luatex are
// rejected by its hyperref, while tex4ht selects its real htex4ht driver. The
// corpus `...` placeholder is unknown, not a working setting.
export function hyperrefDriver(options=[]) {
  const list=options.flatMap(option=>String(option).split(',')).map(option=>option.trim().toLowerCase()).filter(Boolean);
  const driver=list.find(option=>/^(?:pdftex|dvips|tex4ht|xetex|luatex)$/.test(option))??null;
  return {driver,conflict:Boolean(driver&&driver!=='xetex'&&driver!=='tex4ht'),unknown:list.includes('...')};
}

const VARIOREF_TEXT={
  english:{same:'on the same page',next:'on the next page',previous:'on the previous page',page:page=>'on page '+page},
  german:{same:'auf der gleichen Seite',next:'auf der n\u00e4chsten Seite',previous:'auf der vorherigen Seite',page:page=>'auf Seite '+page},
  chinese:{same:'\u540c\u9875',next:'\u4e0b\u4e00\u9875',previous:'\u4e0a\u4e00\u9875',page:page=>'\u7b2c '+page+' \u9875'},
};
// zref-vario/varioref wording from the distance between two page slots.
export function variorefText(name,number,target,current,language='english') {
  const words=VARIOREF_TEXT[language]??VARIOREF_TEXT.english;
  const base=[name,number].filter(value=>value!=null&&value!=='').join(' ');
  if(!target||current==null||target.value==null) return base;
  const distance=target.value-current;
  const suffix=distance===0?words.same:distance===1?words.next:distance===-1?words.previous:words.page(target.text??target.value);
  return base?base+' '+suffix:suffix;
}

// zref reads an explicit property list rather than inferring from the key.
export function zrefProperty(options) {
  const list=(options??[]).flatMap(option=>String(option).split(',')).map(option=>option.trim().toLowerCase());
  if(list.includes('page')) return 'page';
  if(list.includes('title')||list.includes('titleref')) return 'title';
  return 'number';
}

// External documents are declared in the preamble. The optional argument is a
// key prefix (and, for xr-hyper, an optional URL in a second bracket pair);
// the mandatory argument is a file name whose .aux is read only.
export function externalDocuments(preamble='') {
  const found=[];
  for(const token of staticCommands(preamble)){
    if(token.value==='\\endinput')break;
    if(!/^\\z?externaldocument$/.test(token.value))continue;
    let cursor=trivia(preamble,token.end);
    const options=[];
    for(let n=0;n<2&&preamble[cursor]==='[';n++) {
      const option=group(preamble,cursor,'[',']');
      if(!option) break;
      options.push(uncomment(option.value));
      cursor=trivia(preamble,option.end);
    }
    const file=group(preamble,cursor);
    if(!file) continue;
    const path=uncomment(file.value).trim();
    if(!path||/[\\{}#]/.test(path))continue;
    cursor=trivia(preamble,file.end);
    const trailing=preamble[cursor]==='['?group(preamble,cursor,'[',']'):null;
    const end=trailing?.end??file.end;
    found.push({kind:'external',command:token.value.slice(1),prefix:options[0]??'',
      url:trailing?uncomment(trailing.value):(options[1]==='nocite'?null:options[1]??null),
      file:path,options,end,source:preamble.slice(token.index,end)});
    }
  return found;
}

function zrefProperties(value) {
  const properties={};
  for(let cursor=0;cursor<value.length;) {
    const match=/^\\([A-Za-z@]+)\s*\{/.exec(value.slice(cursor));
    if(!match){cursor++;continue;}
    const field=rawGroup(value,cursor+match[0].length-1);
    if(!field) break;
    properties[match[1]]=field.value;
    cursor=field.end;
  }
  return properties;
}

// Parse the text labels written by hyperref/xr and zref-xr into a .aux file.
// Only \newlabel and \zref@newlabel are imported; other auxiliary records stay
// with the real compiler.
export function externalAuxLabels(aux,prefix='') {
  aux=uncomment(aux);
  const labels=new Map();
  const active=new Set();
  for(const token of staticCommands(aux)){
    if(token.value==='\\endinput')break;
    if(token.value==='\\newlabel'||token.value==='\\zref')active.add(token.index);
  }
  for(const match of aux.matchAll(/\\newlabel\s*\{([^{}\r\n]+)\}\s*\{/g)) {
    if(!active.has(match.index))continue;
    const start=match.index+match[0].length-1;
    const outer=rawGroup(aux,start);
    if(!outer) continue;
    const fields=[];
    let cursor=0;
    while(cursor<outer.value.length&&fields.length<5) {
      cursor=trivia(outer.value,cursor);
      const field=rawGroup(outer.value,cursor);
      if(!field) break;
      fields.push(field.value);
      cursor=field.end;
    }
    if(!fields.length)continue;
    const key=prefix+match[1];
    const anchor=fields[3]??null;
    const type=anchor?anchor.split('.')[0]:null;
    labels.set(key,{key,number:fields[0]??null,page:fields[1]??null,title:fields[2]??'',
      anchor,type:type??'label',kind:'external',external:true});
  }
  for(const match of aux.matchAll(/\\zref@newlabel\s*\{([^{}\r\n]+)\}\s*\{/g)) {
    if(!active.has(match.index))continue;
    const outer=rawGroup(aux,match.index+match[0].length-1);
    if(!outer) continue;
    const key=prefix+match[1],properties=zrefProperties(outer.value);
    const label=labels.get(key)??{key,number:null,page:null,title:'',anchor:null,
      type:'label',kind:'external',external:true};
    labels.set(key,{...label,properties,
      ...(properties.default!==undefined?{number:properties.default}:{}),
      ...(properties.page!==undefined?{page:properties.page}:{}),
      ...(properties.title!==undefined?{title:properties.title}:{})});
  }
  return [...labels.values()];
}
