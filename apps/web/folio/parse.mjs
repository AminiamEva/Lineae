import {isCjk,isFullWidthPunctuation} from '../src/typesetting/cjk-characters.mjs';
import {declarations} from './declarations.mjs';
import {groupEnd,inlineListingAt,literalArgumentEnd,literalEnvironmentClose,skipTrivia} from '../latex/source-structure.mjs';
import {mathSpan} from '../latex/math-delimiters.mjs';

// All boundaries are half-open UTF-16 offsets into the original string. No
// token carries a regenerated spelling, even when its visible label differs.
const headings=new Map([['section',1],['subsection',2],['subsubsection',3],['chapter',0]]);
const marks=new Map([['textbf','bold'],['textit','italic'],['emph','italic'],['underline','underline'],
  ['sout','strike'],['textsc','smallcaps'],['textsf','sans'],['texttt','mono']]);
const namedColors=new Set(['black','white','gray','lightgray','darkgray','red','green','blue','cyan','magenta',
  'yellow','brown','lime','olive','orange','pink','purple','teal','violet']);
const literal=new Map(Object.entries({
  '%':'%','#':'#','$':'$','&':'&','_':'_','{':'{','}':'}',' ':' ',space:' ',
  textbackslash:'\\',textasciitilde:'~',textasciicircum:'^',textbar:'|',
  textless:'<',textgreater:'>',ldots:'…',
}));
const raw=(from,to)=>({type:'raw',from,to});
const trivia=t=>t.type==='space'||t.type==='blank'||t.type==='comment';
function argument(s,at,open='{'){
  const i=skipTrivia(s,at);
  if(s[i]!==open)return null;
  const end=groupEnd(s,i);
  return end<0?null:{from:i+1,to:end-1};
}

function command(s,from,end,name,profile){
  if(name==='verb'){
    const i=s[end]==='*'?end+1:end;
    const stop=s.indexOf(s[i],i+1);
    return raw(from,stop>i&&!/[\n\r]/.test(s.slice(i,stop))?stop+1:s.length);
  }
  if(['lstinline','mintinline','mint'].includes(name)){
    const listing=inlineListingAt(s,from);
    if(listing)return raw(from,listing.end);
  }
  if(name==='href'||name==='url'){
    // The target is read literally, including URL-encoded % signs. Never
    // hand its bytes to a text selection or interpret it as executable HTML.
    const targetEnd=literalArgumentEnd(s,end);
    if(targetEnd>0){
      const label=name==='href'&&argument(s,targetEnd);
      if(!label)return raw(from,targetEnd);
      return {type:'mark',mark:'underline',from,to:label.to+1,bodyFrom:label.from,bodyTo:label.to};
    }
  }
  if(literal.has(name)){
    const to=name.length>1&&s.startsWith('{}',end)?end+2:end;
    return {type:'literal',from,to,text:literal.get(name)};
  }
  if(name==='strut'&&s.startsWith('{}',end))return {type:'strut',from,to:end+2};
  if(['par','centering','noindent','item','hline','toprule','bottomrule','midrule','\\','tabularnewline'].includes(name)){
    const option=['item','\\','tabularnewline'].includes(name)?argument(s,end,'['):null;
    return {type:'command',name,from,to:option?option.to+1:end,option};
  }
  const optionAt=s[end]==='*'?end+1:end;
  const options=argument(s,optionAt,'[');
  const at=options?options.to+1:optionAt;
  const body=argument(s,at);
  if(body){
    const range={from,to:body.to+1,bodyFrom:body.from,bodyTo:body.to};
    if(name==='includegraphics'){
      const path=s.slice(body.from,body.to);
      if(!path||/[{}\\%\r\n]/.test(path))return raw(from,range.to);
      const opts=options?s.slice(options.from,options.to):'';
      const width=/(?:^|,)\s*width\s*=\s*([^,]+)/.exec(opts)?.[1].trim();
      return {type:'image',...range,path,width:width??null,optionAt,
        commandFrom:from,commandTo:range.to,optionsFrom:options?.from??null,optionsTo:options?.to??null};
    }
    if(headings.has(name))return {type:'heading',level:headings.get(name),starred:end!==optionAt,...range};
    if(name==='caption'||name==='label'||name==='cline')return {type:'command',name,...range};
    if(!options&&end===optionAt){
      if(name==='textcolor'){
        const color=s.slice(body.from,body.to).trim();
        const label=argument(s,range.to);
        if(label&&namedColors.has(color))
          return {type:'mark',mark:'color:'+color,from,to:label.to+1,bodyFrom:label.from,bodyTo:label.to};
      }
      const style=profile?.styles.get(name)??name;
      if(marks.has(style))return {type:'mark',mark:marks.get(style),...range};
      if(name==='ensuremath')return {type:'math',display:false,...range};
    }
  }
  // An unknown invocation owns its groups. Never promote commands nested in
  // one of these groups to an independently writable block.
  let to=body?body.to+1:at;
  while(true){
    const i=skipTrivia(s,to);
    if(s[i]!=='{'&&s[i]!=='[')break;
    const next=groupEnd(s,i);
    if(next<0)break;
    to=next;
  }
  return raw(from,to);
}

function scan(s,start=0,end=s.length,profile){
  const pattern=/\\(begin|end)\{([^{}\r\n]+)\}|\\([A-Za-z@]+|[\s\S])|%[^\r\n]*(?:\r\n?|\n)?[ \t]*|\$\$|\$|[{}&~]|[ \t\r\n]+|[^\\%$\s{}&~]+|./gu;
  const root={tokens:[]},stack=[root];
  let match;
  pattern.lastIndex=start;
  while(pattern.lastIndex<end&&(match=pattern.exec(s))){
    const [value,env,name,cmd]=match;
    const from=match.index,to=pattern.lastIndex;
    const parent=stack.at(-1);
    let token;
    if(env==='begin'){
      const close=literalEnvironmentClose(s,name,to);
      if(close)token={type:'opaque',from,to:close.end};
      else{
        const option=['figure','table','tabular','tabularx','itemize','enumerate'].includes(name)?argument(s,to,'['):null;
        const open={type:'environment',name,from,to:end,bodyFrom:option?option.to+1:to,bodyTo:end,tokens:[]};
        if(name==='document'&&stack.length===1)profile=declarations(s.slice(0,from));
        open.profile=profile;
        parent.tokens.push(open);
        stack.push(open);
        pattern.lastIndex=open.bodyFrom;
        continue;
      }
    }else if(env==='end'&&name===parent.name){
      parent.bodyTo=from;
      parent.to=to;
      parent.closed=true;
      stack.pop();
      if(name==='document'&&stack.length===1)break;
      continue;
    }else if(env==='end')token=raw(from,to);
    else if(value[0]==='%'){
      // The newline terminating a comment is swallowed by TeX. A second
      // physical newline is still an empty paragraph boundary.
      token={type:s[to]==='\r'||s[to]==='\n'?'blank':'comment',from,to};
    }
    else if(value==='{'){
      const close=groupEnd(s,from);
      token=close<0?raw(from,end):{type:'group',from,to:close};
    }else if(value[0]==='$'||cmd==='('||cmd==='['){
      const span=mathSpan(s,from,value);
      token=span?{type:'math',display:value==='$$'||cmd==='[',from,to:span.end,
        bodyFrom:to,bodyTo:span.end-value.length}:raw(from,end);
    }else if(cmd)token=command(s,from,to,cmd,profile);
    else if(value==='&')token={type:'amp',from,to};
    else if(value==='}')token=raw(from,to);
    else if(value==='~')token={type:'literal',from,to,text:'\u00a0'};
    else if(/^[ \t\r\n]/.test(value)){
      const blank=/(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n?|\n)/.test(value);
      token={type:blank?'blank':'space',from,to};
    }else token={type:'plain',from,to};
    if(token.to>end)token=raw(from,end);
    if(token.type==='math')token.macros=profile?.macros;
    if(token.type==='mark'||token.type==='heading'||token.name==='caption')token.profile=profile;
    parent.tokens.push(token);
    pattern.lastIndex=token.to;
  }
  return root.tokens;
}

const cjk=cp=>isCjk(cp)||isFullWidthPunctuation(cp);
// Variation selectors can be supplementary, as can the Han base itself.
// Inspect the source code points without splitting or normalizing the cluster.
function cjkBefore(s,at){
  while(at>0){
    if(/[\uDC00-\uDFFF]/.test(s[--at])&&at>0&&/[\uD800-\uDBFF]/.test(s[at-1]))at--;
    const cp=s.codePointAt(at);
    if(!/\p{Mark}/u.test(String.fromCodePoint(cp)))return cjk(cp);
  }
  return false;
}

export function joinsCjk(left,end,right,start){
  return cjkBefore(left,end)&&cjk(right.codePointAt(start));
}

function inline(s,tokens,scopes=[]){
  const runs=[],styles=scopes.map(scope=>scope.mark);
  for(const token of tokens){
    const {from,to,type}=token;
    if(type==='comment')continue;
    if(type==='mark'&&scopes.length<32){
      const children=scan(s,token.bodyFrom,token.bodyTo,token.profile);
      for(const run of inline(s,children,[...scopes,token]))runs.push(run);
      continue;
    }
    if(type==='math'||type==='image'){
      runs.push(scopes.length?{...token,marks:styles,scopes}:token);
      continue;
    }
    let text;
    if(type==='literal')text=token.text;
    else if(type==='plain')text=s.slice(from,to);
    else if(type==='space'||type==='blank'){
      if(type==='space'&&/[\r\n]/.test(s.slice(from,to))&&joinsCjk(s,from,s,to))continue;
      text=' ';
    }else if(type==='command'&&token.name==='\\')text='\n';
    else {
      const atom=raw(from,to);
      if(scopes.length)atom.scopes=scopes;
      runs.push(atom);
      continue;
    }
    const run={type:'text',from,to,text,marks:styles};
    if(scopes.length)run.scopes=scopes;
    if(text.length!==to-from)run.offsets=[from,to];
    runs.push(run);
  }
  return runs;
}

function editable(s,tokens,emptyAt){
  const start=tokens.findIndex(t=>!trivia(t));
  if(start<0)return {bodyFrom:emptyAt,bodyTo:emptyAt,runs:[]};
  const end=tokens.findLastIndex(t=>!trivia(t));
  const bodyFrom=tokens[start].from,bodyTo=tokens[end].to;
  if(start===end&&tokens[start].type==='strut')return {bodyFrom,bodyTo:bodyFrom,emptyTo:bodyTo,runs:[]};
  return {bodyFrom,bodyTo,runs:inline(s,tokens.slice(start,end+1))};
}

function list(s,env){
  const {tokens}=env,items=[];
  let first=-1;
  function finish(end){
    const item=tokens[first];
    // For an empty item consume horizontal delimiter space, not the next
    // item's line break or indentation.
    const emptyAt=item.to+(/^[ \t]*/.exec(s.slice(item.to,tokens[end]?.from??env.bodyTo))[0].length);
    const body=editable(s,tokens.slice(first+1,end),emptyAt);
    items.push({from:item.from,to:body.emptyTo??body.bodyTo,...body});
  }
  for(const [i,t] of tokens.entries()){
    if(t.type==='command'&&t.name==='item'){
      if(first>=0)finish(i);
      first=i;
    }else if(first<0&&!trivia(t))return;
  }
  if(first<0)return;
  finish(tokens.length);
  return {type:'list',ordered:env.name==='enumerate',from:env.from,to:env.to,
    bodyFrom:env.bodyFrom,bodyTo:env.bodyTo,items};
}

function table(s,env){
  const {tokens}=env;
  let index=tokens.findIndex(t=>!trivia(t));
  if(env.name==='tabularx'&&tokens[index]?.type==='group'){
    index=tokens.findIndex((t,i)=>i>index&&!trivia(t));
  }
  const spec=tokens[index];
  if(spec?.type!=='group')return;
  const columnFrom=spec.from+1,columnTo=spec.to-1;
  const columns=s.slice(columnFrom,columnTo);
  const align=[],columnRanges=[];
  for(let i=columnFrom;i<columnTo;){
    const name=s[i],from=i++;
    if(/[|\s]/.test(name))continue;
    if('pmb'.includes(name)){
      const width=argument(s,i);
      if(!width||width.to>=columnTo)return;
      i=width.to+1;
    }else if(!'lcrX'.includes(name))return;
    align.push('cr'.includes(name)?name:'l');
    columnRanges.push({from,to:i});
  }
  if(!align.length)return;
  const rows=[],rowRanges=[],rules=[];
  let cells=[],start=index+1,cellFrom=spec.to;
  for(let i=start;i<=tokens.length;i++){
    const token=tokens[i];
    if(!cells.length&&i===start&&token&&
      (trivia(token)||token.type==='command'&&['hline','toprule','midrule','bottomrule','cline'].includes(token.name))){
      if(token.type==='command'&&token.name!=='cline')rules[rows.length]=token.name;
      // Keep indentation on the row. A freshly inserted row may consist
      // solely of spaces before the first ampersand.
      const spaces=trivia(token)?/[ \t]*$/.exec(s.slice(token.from,token.to))[0].length:0;
      cellFrom=token.to-spaces;
      start++;
      continue;
    }
    const amp=token?.type==='amp';
    if(token&&!amp&&!(token.type==='command'&&['\\','tabularnewline'].includes(token.name)))continue;
    if(!token&&i===start&&!cells.length)break;
    const to=token?.from??env.bodyTo;
    const content=editable(s,tokens.slice(start,i),cellFrom);
    cells.push({from:cellFrom,to,...content});
    if(!amp){
      if(cells.length!==align.length)return;
      rows.push(cells);
      rowRanges.push({from:cells[0].from,to:token?.to??to,bodyFrom:cells[0].from,bodyTo:to});
      cells=[];
    }
    start=i+1;
    cellFrom=token?.to;
  }
  if(!rows.length)return;
  return {type:'table',from:env.from,to:env.to,bodyFrom:spec.to,bodyTo:env.bodyTo,
    rows,rowRanges,columns,columnFrom,columnTo,columnRanges,align,rules,stretch:env.name==='tabularx'};
}

function environment(s,env,depth=0){
  if(!env.closed||depth>4)return;
  switch(env.name){
    case 'itemize':case 'enumerate':return list(s,env);
    case 'tabular':case 'tabularx':return table(s,env);
    case 'displaymath':case 'equation':case 'equation*':
      return {type:'math',display:true,macros:env.profile?.macros,from:env.from,to:env.to,bodyFrom:env.bodyFrom,bodyTo:env.bodyTo};
    case 'figure':case 'table':case 'center':{
      let object,caption;
      for(const token of env.tokens){
        if(trivia(token)||token.type==='command'&&['label','centering'].includes(token.name))continue;
        if(token.type==='command'&&token.name==='caption'&&!caption){
          const children=scan(s,token.bodyFrom,token.bodyTo,token.profile);
          caption={type:'caption',from:token.from,to:token.to,...editable(s,children,token.bodyFrom)};
          continue;
        }
        if(object)return;
        object=token.type==='environment'?environment(s,token,depth+1):token;
        if(!object||!['image','table'].includes(object.type))return;
      }
      if(!object||env.name==='figure'&&object.type!=='image'||env.name==='table'&&object.type!=='table')return;
      return {...object,from:env.from,to:env.to,caption};
    }
  }
}

export function parse(source){
  const tokens=scan(source);
  const document=tokens.find(t=>t.type==='environment'&&t.name==='document');
  const from=document?.bodyFrom??0;
  let to=document?.bodyTo??source.length,body=document?.tokens??tokens;
  // While a source edit leaves a formula or environment open, keep a
  // standalone document terminator outside its writable range.
  if(document&&!document.closed){
    const closer=/^[ \t]*\\end\{document\}[ \t]*(?:%[^\r\n]*)?$/gm;
    closer.lastIndex=from;
    const marker=closer.exec(source);
    if(marker){
      to=source.indexOf('\\end',marker.index);
      body=scan(source,from,to,document.profile);
    }
  }
  const blocks=[];
  let start=0;
  function flush(end){
    while(start<end&&(trivia(body[start])||body[start].type==='command'&&body[start].name==='noindent'))start++;
    while(end>start&&trivia(body[end-1]))end--;
    if(start===end)return;
    const first=body[start],last=body[end-1];
    if(first===last&&['image','raw'].includes(first.type))blocks.push(first);
    else blocks.push({type:'paragraph',from:first.from,to:last.to,...editable(source,body.slice(start,end),first.from)});
  }
  for(const [i,t] of body.entries()){
    if(t.type==='environment'||t.type==='opaque'||t.type==='heading'||t.type==='math'&&t.display||
       t.type==='blank'||t.type==='command'&&t.name==='par'){
      flush(i);
      if(t.type==='environment')blocks.push(environment(source,t)??raw(t.from,t.to));
      else if(t.type==='opaque')blocks.push(raw(t.from,t.to));
      else if(t.type==='heading'){
        const items=scan(source,t.bodyFrom,t.bodyTo,t.profile);
        blocks.push({...t,...editable(source,items,t.bodyFrom)});
      }else if(t.type==='math')blocks.push(t);
      start=i+1;
    }
  }
  flush(body.length);
  if(!blocks.length)blocks.push({type:'paragraph',from:to,to,bodyFrom:to,bodyTo:to,runs:[]});
  return {from,to,blocks};
}
