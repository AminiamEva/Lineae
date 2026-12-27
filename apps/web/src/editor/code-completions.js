import {codeLanguage,inCodeLiteral,codeStructure} from './code-highlight.js';
import {indentUnit} from './code-editing.js';
import {commandSnippets} from './latex-snippets.js';

const flow='if else for while do break continue return switch case default';
const types='int double float char void long short static const unsigned signed struct enum typedef sizeof';
const js=flow+' function async await class extends constructor new this super import from export const let var try catch finally throw typeof instanceof in of true false null undefined yield console document window Math JSON Array Object Promise String Number Date Map Set Error fetch(url, options) parseInt(value, radix) setTimeout(callback, delay) setInterval(callback, delay) require(module)';
const css='display position color background background-color margin padding border border-radius flex grid gap align-items justify-content width height max-width min-height font-size font-family font-weight line-height transform transition opacity overflow relative absolute block none center auto';
const tags='html head body title meta link script style main section article header footer nav div span p a img h1 h2 button input label form ul ol li table tr th td class id href src type';
const data={
  python:'print(*objects, sep, end) range(start, stop, step) len(obj) enumerate(iterable, start) zip(*iterables) input(prompt) open(file, mode) sorted(iterable, key, reverse) sum(iterable, start) min(iterable) max(iterable) abs(x) round(number, ndigits) type(obj) isinstance(obj, classinfo) map(function, iterable) filter(function, iterable) list(iterable) dict(mapping) set(iterable) tuple(iterable) str(object) int(x) float(x) bool(x) super() any(iterable) all(iterable) reversed(sequence) iter(object) next(iterator) getattr(object, name) hasattr(object, name) Exception ValueError TypeError self __init__ def class return if elif else for in while with as from import try except finally raise assert async await lambda yield break continue pass global nonlocal del is not and or True False None match case',
  javascript:js,typescript:js+' interface type implements private protected public readonly enum abstract declare namespace string number boolean unknown any never void keyof as satisfies',
  c:flow+' '+types+' include define printf(format, ...) scanf(format, ...) puts(str) malloc(size) free(ptr) memcpy(dest, src, count) strlen(str) NULL',
  cpp:flow+' '+types+' include define auto bool class explicit constexpr using namespace std template typename public private protected virtual override inline nullptr true false new delete try catch throw vector string cout cin endl size_t printf(format, ...) sort(first, last) make_pair(a, b)',
  java:flow+' public private protected static final class interface extends implements package import new this super throw throws try catch finally void int double boolean true false null String System Math ArrayList HashMap List Map Set',
  csharp:flow+' using namespace class public private protected static async await void var int string bool true false null new this get set try catch finally throw Console List Dictionary Task',
  go:'package import func return type struct interface map string int bool error nil true false var const range defer go chan select case if else for switch break continue fmt len(v) make(type, size) append(slice, values) cap(v) panic(v) recover()',
  rust:'fn let mut pub struct enum impl use mod match if else for in loop while break continue return move self Self trait where async await true false Some None Ok Err Option Result Vec String println!() vec!()',
  sql:'SELECT FROM WHERE ORDER BY GROUP HAVING INSERT INTO VALUES UPDATE SET DELETE JOIN INNER LEFT RIGHT OUTER ON AS LIMIT OFFSET AND OR NOT NULL IS IN DISTINCT UNION ALL CREATE TABLE DROP ALTER PRIMARY KEY WITH CASE WHEN THEN ELSE END DESC ASC COUNT(expression) SUM(expression) AVG(expression) MAX(expression) MIN(expression) COALESCE(value, fallback)',
  shellscript:'echo printf read export local source function return exit if then elif else fi for while do done in case esac break continue set unset cd pwd ls grep find sed awk mkdir cat chmod',
  lua:'local function return if then else elseif end while do for in repeat until break not and or true false nil print(...) pairs(t) ipairs(t) require(name) tostring(value) string table math',
  ruby:'def class module end if else elsif unless while do begin rescue ensure return yield require include puts print true false nil self attr_reader attr_accessor',
  swift:'let var func class struct enum protocol import extension private public static guard if else for in while switch case return self async await throws try catch nil true false String Int Double Bool print(items)',
  kotlin:'fun val var class object interface data package import private public override suspend when if else for in while return null true false String Int Boolean println(message) listOf(elements)',
  php:'function class public private protected static echo foreach as if else return new namespace use require include true false null array count(value) strlen(string) print_r(value)',
  dart:'void main class extends implements import final const var String int double bool true false null async await return if else for in while print(object)',
  scala:'def val var class object trait extends override case match import if else for yield return true false None Some List Map println(value)',
  zig:'const var pub fn return struct enum union comptime try catch defer errdefer if else for while switch true false null undefined',
  r:'function return if else for in while TRUE FALSE NA NULL library(package) print(x) length(x) mean(x) sum(x) plot(x, y) data.frame(...) c(...) seq(from, to) read.csv(file)',
  haskell:'module where import qualified as let in case of data type class instance deriving if then else do return map filter foldl foldr print putStrLn True False',
  elixir:'defmodule def defp do end fn case when if else unless with import alias require use true false nil Enum IO',
  erlang:'module export import fun case of when receive after try catch end if true false ok error',
  perl:'my our use strict warnings sub return if else elsif unless for foreach while print say undef die',
  json:'true false null',jsonc:'true false null',yaml:'true false null',toml:'true false',ini:'true false',
  dockerfile:'FROM RUN COPY ADD CMD ENTRYPOINT ENV ARG EXPOSE WORKDIR USER VOLUME LABEL HEALTHCHECK AS',
  makefile:'include define endef ifeq ifneq ifdef ifndef else endif export override shell wildcard patsubst',
  html:tags,xml:'xml version encoding xmlns',vue:tags+' template setup ref(value) computed(getter) defineProps() defineEmits()',
  css,scss:css,less:css,sass:css,latex:Object.keys(commandSnippets).join(' '),
};

const headers={
  c:'stdio.h stdlib.h string.h math.h assert.h stdint.h stdbool.h limits.h time.h ctype.h',
  cpp:'iostream vector algorithm string array map unordered_map set unordered_set utility memory cmath iomanip sstream queue stack deque numeric functional limits cstdio cstdlib cstring chrono tuple cstdint',
};
const arrayMethods='map(callback) filter(callback) reduce(callback, initialValue) forEach(callback) push(item) pop() find(predicate) includes(value) indexOf(value) join(separator) slice(start, end) sort(compareFn) length';
const jsMembers={
  console:'log(...data) error(...data) warn(...data) info(...data) debug(...data) table(data) time(label) timeEnd(label) assert(condition, message)',
  Math:'max(...values) min(...values) floor(x) ceil(x) round(x) random() abs(x) sqrt(x) pow(x, y) PI',
  JSON:'parse(text) stringify(value, replacer, space)',Object:'keys(obj) values(obj) entries(obj) assign(target, source) freeze(obj)',
  Array:'from(iterable) isArray(value) of(...items)',Promise:'all(iterable) resolve(value) reject(reason) race(iterable)',
  document:'querySelector(selectors) querySelectorAll(selectors) getElementById(id) createElement(tagName) addEventListener(type, listener) body documentElement',
  window:'addEventListener(type, listener) location innerWidth innerHeight setTimeout(callback, delay)',
  list:arrayMethods,string:'split(separator) trim() replace(pattern, replacement) toLowerCase() toUpperCase() startsWith(search) endsWith(search) slice(start, end) includes(value) length',
};
const members={
  python:{
    list:'append(object) extend(iterable) insert(index, object) pop(index) remove(value) sort(key, reverse) reverse() count(value) index(value) clear() copy()',
    dict:'get(key, default) items() keys() values() update(other) pop(key) setdefault(key, default) clear() copy()',
    string:'split(sep, maxsplit) strip() join(iterable) replace(old, new) startswith(prefix) endswith(suffix) lower() upper() format(*args) find(sub)',
    math:'sqrt(x) sin(x) cos(x) pi log(x, base) exp(x) floor(x) ceil(x) pow(x, y)',
    os:'path listdir(path) getcwd() environ getenv(key) makedirs(name)',sys:'argv path exit(status) stdin stdout stderr version',
    np:'array(object) arange(start, stop, step) linspace(start, stop, num) zeros(shape) ones(shape) mean(a) sum(a) reshape(a, shape) concatenate(arrays) random',
    pd:'DataFrame(data) Series(data) read_csv(filepath) concat(objs) merge(left, right)',
  },
  javascript:jsMembers,typescript:jsMembers,vue:jsMembers,
  cpp:{list:'push_back(value) emplace_back(args) pop_back() size() empty() begin() end() front() back() clear() resize(count) reserve(count) at(index) insert(pos, value) erase(pos)',std:'cout cin cerr endl string vector map unordered_map set pair array queue stack unique_ptr shared_ptr make_unique(args) sort(first, last) find(first, last, value) max(a, b) min(a, b) move(value)'},
  java:{System:'out err in currentTimeMillis()',out:'println(value) print(value) printf(format, args)',Math:jsMembers.Math},
  csharp:{Console:'WriteLine(value) Write(value) ReadLine() ReadKey()'},go:{fmt:'Println(a) Printf(format, a) Sprintf(format, a) Errorf(format, a) Scan(a)'},
  rust:{Vec:'new() with_capacity(capacity)',String:'new() from(value)'},lua:{table:'insert(list, value) remove(list, pos) sort(list) concat(list, sep)'},
};

// Each guillemet-delimited field is a Tab stop, in reading order.
const cBlocks={if:'if («condition») {\n\t«»\n}',for:'for (int i = 0; i < «n»; ++i) {\n\t«»\n}',while:'while («condition») {\n\t«»\n}'};
const jsBlocks={...cBlocks,for:'for (const «item» of «items») {\n\t«»\n}',function:'function «name»(«args») {\n\t«»\n}',log:'console.log(«»)'};
const snippets={
  python:{def:'def «name»(«args»):\n\t«pass»',for:'for «item» in «items»:\n\t«pass»',if:'if «condition»:\n\t«pass»',while:'while «condition»:\n\t«pass»',class:'class «Name»:\n\t«pass»',try:'try:\n\t«pass»\nexcept «Exception» as exc:\n\t«pass»',main:'if __name__ == "__main__":\n\t«main()»'},
  javascript:jsBlocks,typescript:jsBlocks,vue:jsBlocks,c:cBlocks,cpp:{...cBlocks,main:'int main() {\n\t«»\n\treturn 0;\n}'},
  java:{...cBlocks,sout:'System.out.println(«»)',main:'public static void main(String[] args) {\n\t«»\n}'},csharp:cBlocks,
  go:{func:'func «name»(«») {\n\t«»\n}',for:'for «i», «value» := range «items» {\n\t«»\n}'},
  rust:{fn:'fn «name»(«») {\n\t«»\n}',for:'for «item» in «items» {\n\t«»\n}'},
  sql:{select:'SELECT «columns»\nFROM «table»\nWHERE «condition»;'},
  shellscript:{if:'if «condition»; then\n\t«»\nfi',for:'for «item» in «items»; do\n\t«»\ndone'},
  latex:{frac:'frac{«»}{«»}',section:'section{«»}',sqrt:'sqrt{«»}'},
};

function entries(source=''){
  return Array.from(source.matchAll(/([\w!-]+)(\([^)]*\))?/g),([,label,args])=>
    ({label,kind:args?'function':'keyword',args}));
}
function memberList(language,owner,text){
  const table=members[language];
  const result=entries(table&&Object.hasOwn(table,owner)?table[owner]:undefined);
  for(const item of result)if(!item.args)item.kind='property';
  const observed=[];
  for(const match of text.matchAll(/([\w$]+)\s*(?:\.|::|->)\s*([\w$]+)(\()?/g)){
    if(match[1]===owner)observed.push({label:match[2],kind:match[3]?'function':'property',args:match[3]?'(…)':null});
  }
  // Members of an object literal defined in this block outrank generic methods.
  if(['javascript','typescript','vue'].includes(language)){
    for(const match of text.matchAll(/([\w$]+)\s*=\s*\{([^{}]*)\}/g)){
      if(match[1]!==owner)continue;
      for(const prop of match[2].matchAll(/(?:^|,)\s*([\w$]+)\s*(:|\([^)]*\)|(?=,|$))/g)){
        const args=prop[2].startsWith('(')?prop[2]:null;
        result.push({label:prop[1],kind:args?'function':'property',args});
      }
    }
  }
  if(table&&!Object.hasOwn(table,owner)){
    const assignment=Array.from(text.matchAll(/([\w$]+)\s*=\s*([{"'\[])/g)).reverse().find(m=>m[1]===owner);
    const type=language==='cpp'?'list':assignment&&({'[':'list','{':'dict','"':'string',"'":'string'})[assignment[2]];
    const methods=type?table[type]:[table.list,table.dict,table.string].filter(Boolean).join(' ');
    for(const item of entries(methods))result.push({...item,kind:item.args?'function':'property'});
  }
  return result.concat(observed);
}

function* declarations(text,language){
  for(const [,label,args] of text.matchAll(/\b(?:def|function|fn|func)\s+([\w$]+)\s*(\([^()\n]*\))/g))
    yield {label,kind:'function',args};
  if(['javascript','typescript','vue'].includes(language)){
    for(const [,label,args] of text.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?:async\s+)?(\([^()\n]*\)|[\w$]+)\s*=>/g))
      yield {label,kind:'function',args:args.startsWith('(')?args:'('+args+')'};
  }
  if(['c','cpp','java','csharp'].includes(language)){
    for(const [,label,args] of text.matchAll(/\b(?:void|int|float|double|char|auto|bool|boolean|long|String|(?:std::)?string)\s+(\w+)\s*(\([^()\n]*\))\s*(?:\{|;)/g))
      yield {label,kind:'function',args};
  }
}

export function codeSuggestions(text,pos,label,manual=false){
  const language=codeLanguage(label);
  if(!language)return null;
  const before=text.slice(Math.max(0,pos-512),pos);
  const header=headers[language]&&/(?:^|\n)[ \t]*#\s*include\s*<([\w.]*)$/.exec(before);
  if(header){
    const options=headers[language].split(' ').filter(name=>name.startsWith(header[1]))
      .map(label=>({label,kind:'header'}));
    return options.length?{from:pos-header[1].length,to:pos,options}:null;
  }
  const word=(['css','scss','sass','less'].includes(language)?/[\w-]+$/:/[\p{L}\p{N}_$]+$/u).exec(before)?.[0]??'';
  const from=pos-word.length,context=before.slice(0,before.length-word.length);
  const owner=/([\w$]+)(?:\.|::|->)$/.exec(context)?.[1];
  if(!manual&&!owner&&(word.length<2||/^\d/.test(word)))return null;
  if(inCodeLiteral(text,pos,language))return null;
  const lower=word.toLowerCase(),items=new Map();
  function add(item){
    if(typeof item.label!=='string'||!item.label.toLowerCase().startsWith(lower))return;
    if(!items.has(item.label))items.set(item.label,item);
  }
  // Only look in this block. Keep the cost bounded for large pasted listings.
  const nearby=text.slice(Math.max(0,from-24000),from)+'\n'+text.slice(pos,pos+8000);
  if(owner){
    for(const item of memberList(language,owner,nearby))add(item);
  }else{
    for(const item of declarations(nearby,language))add(item);
    for(const item of entries(data[language]))add(item);
    for(const m of nearby.matchAll(/[\p{L}_$][\p{L}\p{N}_$]+/gu))add({label:m[0],kind:'variable'});
    if(/(?:^|\n)[ \t]*$/.test(context)||language==='latex'&&context.endsWith('\\')){
      for(const [name,template] of Object.entries(snippets[language]??{})){
        if(name.startsWith(lower))items.set(name,{label:name,kind:'snippet',template});
      }
    }
  }
  if(!manual&&items.has(word)&&items.get(word).kind!=='snippet')return null;
  const options=[...items.values()].sort((a,b)=>rank(b)-rank(a)).slice(0,48);
  function rank(item){
    return 8*Number(item.label===word)+4*Number(item.label.startsWith(word))+
      (item.kind==='variable'?2:item.kind==='snippet'?1:0);
  }
  return options.length?{from,to:pos,options}:null;
}

export function completionEdit(text,language,{from,to},item){
  const fields=[];
  let insert=item.label;
  if(!item.template && item.kind!=='header'){
    const suffix=/^[\p{L}\p{N}_$]+/u.exec(text.slice(to))?.[0];
    if(suffix&&item.label===text.slice(from,to)+suffix)to+=suffix.length;
  }
  if(item.kind==='header'){
    if(text[to]!=='>')insert+='>';
    const end=from+insert.length+Number(text[to]==='>');
    return {from,to,insert,fields,anchor:end,head:end};
  }
  if(item.template){
    const indent=/^[ \t]*/.exec(text.slice(from===0?0:text.lastIndexOf('\n',from-1)+1,from))[0];
    const unit=indentUnit(codeLanguage(language),language,text);
    const eol=text.includes('\r\n')?'\r\n':'\n';
    const expanded=item.template.replaceAll('\t',unit).replaceAll('\n',eol+indent);
    insert='';
    let end=0;
    for(const match of expanded.matchAll(/«([^»]*)»/g)){
      insert+=expanded.slice(end,match.index);
      const anchor=from+insert.length;
      insert+=match[1];
      fields.push({anchor,head:from+insert.length});
      end=match.index+match[0].length;
    }
    insert+=expanded.slice(end);
  }else if(item.args&&!/^[ \t]*\(/.test(text.slice(to))){
    insert+='()';
    if(item.args!=='()')fields.push({anchor:from+insert.length-1,head:from+insert.length-1});
  }
  const end=from+insert.length;
  return {from,to,insert,fields,...(fields[0]??{anchor:end,head:end})};
}

export function callHint(text,pos,label){
  const language=codeLanguage(label);
  if(!language)return null;
  const line=text.slice(Math.max(0,pos-512),pos);
  const code=codeStructure(line,language).code;
  let depth=0,active=0,at=code.length-1;
  for(;at>=0;at--){
    const ch=code[at];
    if(')]}'.includes(ch))depth++;
    else if('([{'.includes(ch)){
      if(depth)depth--;
      else if(ch==='(')break;
      else active=0;
    }else if(ch===','&&!depth)active++;
  }
  if(at<0)return null;
  const match=/(?:([\w$]+)(?:\.|::|->))?([\w$]+)$/.exec(code.slice(0,at));
  if(!match||/\b(?:def|function|func|fn)\s+$/.test(line.slice(0,match.index)))return null;
  const [,owner,name]=match;
  const local=text.slice(Math.max(0,pos-24000),pos);
  const source=owner?memberList(language,owner,local):entries(data[language]);
  const item=source.find(entry=>entry.label===name&&entry.args&&entry.args!=='(…)');
  const args=item?.args??[...declarations(local,language)].find(entry=>entry.label===name)?.args;
  if(!args||args==='()'||inCodeLiteral(text,pos-line.length+at,language))return null;
  return {name,args:args.slice(1,-1).split(/,\s*/),active};
}
