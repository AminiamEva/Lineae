import {isCjk,isFullWidthPunctuation} from '../src/typesetting/cjk-characters.mjs';
import {packageDeclarations,readOptionList} from '../latex/packages.mjs';
import {fontGroup,fragmentSizes,packageText,resetStyle,runStyles} from './package-text.mjs';
import {readLabelDefinition} from './list-formats.mjs';
import {declarations} from './declarations.mjs';
import {documentOpening,groupEnd,inlineListingAt,literalArgumentEnd,literalEnvironmentClose,skipTrivia} from '../latex/source-structure.mjs';
import {mathSpan} from '../latex/math-delimiters.mjs';
import {textCommands} from '../latex/inline.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';

// All boundaries are half-open UTF-16 offsets into the original string. No
// token carries a regenerated spelling, even when its visible label differs.
const headings=new Map([['section',1],['subsection',2],['subsubsection',3],['chapter',0],['paragraph',4]]);
const marks=new Map([['textbf','bold'],['textit','italic'],['emph','italic'],['underline','underline'],
  ['textsuperscript','superscript'],['textsubscript','subscript'],['textrm','roman'],['sout','strike'],['textsc','smallcaps'],['textsf','sans'],['texttt','mono'],['fbox','box'],['textsl','italic']]);
export const namedColors=new Set(['black','white','gray','lightgray','darkgray','red','green','blue','cyan','magenta',
  'yellow','brown','lime','olive','orange','pink','purple','teal','violet']);
const literal=new Map(Object.entries({
  ...textCommands,
  '%':'%','#':'#','$':'$','&':'&','_':'_','{':'{','}':'}',' ':' ',space:' ',
  lbrack:'[',textbackslash:'\\',textasciitilde:'~',textasciicircum:'^',textbar:'|',
  textless:'<',textgreater:'>',ldots:'…',TeX:'TeX',LaTeX:'LaTeX',quad:' ',qquad:' ',newline:'\n',
}));
const directives=new Set(['noindent','indent','smallskip','medskip','bigskip','newpage','clearpage']);
const raw=(from,to)=>({type:'raw',from,to});
// The key, never the number printed by TeX, is the editable argument.
export function referenceAt(source,node){
  if(node?.type!=='raw')return;
  const match=/^\\(ref|eqref|pageref|cite|label)\{([\p{L}\p{N}._:+/-]+)\}$/u.exec(source.slice(node.from,node.to));
  if(match)return {name:match[1],key:match[2],from:node.to-1-match[2].length,to:node.to-1};
}
const trivia=t=>t.type==='space'||t.type==='blank'||t.type==='comment';
function argument(s,at,open='{'){
  const i=skipTrivia(s,at);
  if(s[i]!==open)return null;
  const end=groupEnd(s,i);
  return end<0?null:{from:i+1,to:end-1};
}

export function imageWidth(options){
  return readOptionList(options).findLast(o=>o.key==='width'&&o.value!=null);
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
      return {type:'mark',mark:'underline',link:true,from,to:label.to+1,bodyFrom:label.from,bodyTo:label.to};
    }
  }
  if(literal.has(name)){
    const to=/^[A-Za-z]/.test(name)&&s.startsWith('{}',end)?end+2:end;
    const token={type:'literal',from,to,text:literal.get(name)};
    if(name==='quad'||name==='qquad')token.glue=name==='quad'?'1em':'2em';
    return token;
  }
  if(name==='strut'&&s.startsWith('{}',end))return {type:'strut',from,to:end+2};
  if(directives.has(name))return {type:'prefix',name,from,to:s.startsWith('{}',end)?end+2:end};
  if(['par','hrule','centering','item','hline','toprule','bottomrule','midrule','\\','tabularnewline'].includes(name)){
    const option=['item','\\','tabularnewline'].includes(name)?argument(s,end,'['):null;
    return {type:'command',name,from,to:option?option.to+1:end,option};
  }
  const label=profile?.labels?.get(name);
  if(label){
    const token=packageText(s,from,label);
    if(token)return token;
  }
  const optionAt=s[end]==='*'?end+1:end;
  const options=argument(s,optionAt,'[');
  const at=options?options.to+1:optionAt;
  const body=argument(s,at);
  if(body){
    const range={from,to:body.to+1,bodyFrom:body.from,bodyTo:body.to};
    if(!options&&(name==='hspace'||name==='vspace')){
      const amount=s.slice(body.from,body.to).trim();
      if(texDimension(amount)!=null)return name==='hspace'
        ?{type:'literal',from,to:range.to,text:' ',glue:amount}
        :{type:'prefix',name,from,to:range.to};
    }
    if(name==='makebox'&&options&&optionAt===end){
      const width=s.slice(options.from,options.to).trim();
      if(texDimension(width)!=null)return {type:'mark',mark:'width:'+width,...range};
    }
    if(!options&&optionAt===end&&(name==='raisebox'||name==='resizebox')){
      const width=s.slice(body.from,body.to).trim(),arg=argument(s,range.to);
      if(texDimension(width)!=null&&arg){
        if(name==='raisebox')return {type:'mark',mark:'raise:'+width,from,to:arg.to+1,bodyFrom:arg.from,bodyTo:arg.to};
        const height=s.slice(arg.from,arg.to).trim(),content=argument(s,arg.to+1);
        if(content&&(height==='!'||texDimension(height)!=null))
          return {type:'mark',mark:'resize:'+width+':'+height,from,to:content.to+1,bodyFrom:content.from,bodyTo:content.to};
      }
    }
    if(name==='includegraphics'){
      const path=s.slice(body.from,body.to);
      if(!path||/[{}\\%\r\n]/.test(path))return raw(from,range.to);
      const opts=options?s.slice(options.from,options.to):'';
      const width=imageWidth(opts)?.value;
      return {type:'image',...range,path,width:width??null,optionAt,
        commandFrom:from,commandTo:range.to,optionsFrom:options?.from??null,optionsTo:options?.to??null};
    }
    if(headings.has(name))return {type:'heading',level:headings.get(name),starred:end!==optionAt,...range};
    if(name==='caption'||name==='label'||name==='cline')return {type:'command',name,...range};
    if(!options&&end===optionAt){
      if(name==='textcolor'||name==='colorbox'){
        const color=s.slice(body.from,body.to).trim();
        const label=argument(s,range.to);
        if(label&&namedColors.has(color))
          return {type:'mark',mark:(name==='textcolor'?'color:':'background:')+color,from,to:label.to+1,bodyFrom:label.from,bodyTo:label.to};
      }
      const alias=profile?.styles.get(name);
      const style=alias??name;
      const wrapper=profile?.labels?.get(style);
      if(alias&&wrapper)return {type:'mark',mark:'package',styles:wrapper.style?[wrapper.style]:[],...range};
      const styles=resetStyle(style);
      if(styles&&(alias||!profile?.shadowed?.has(name)))return {type:'mark',mark:'font',styles,...range};
      if(marks.has(style)&&(alias||!profile?.shadowed?.has(name)))return {type:'mark',mark:marks.get(style),...range};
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
      if(close>0)token=fontGroup(s,from,close,profile)??token;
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
  const runs=[],styles=runStyles(scopes);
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
    if(token.glue)run.glue=token.glue;
    if(type==='literal'&&text.length>1){
      run.atomic=true;
      run.offsets=[...Array(text.length).fill(from),to];
    }else if(text.length!==to-from)run.offsets=[from,to];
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
  const content=tokens.slice(start,end+1);
  // A leading strut makes the first hard break legal in vertical mode.
  // Keep both source tokens in the one visible break's editing range.
  if(content[0].type==='strut'&&content[1]?.name==='\\'&&content[0].to===content[1].from)
    content.splice(0,2,{...content[1],from:bodyFrom});
  return {bodyFrom,bodyTo,runs:inline(s,content)};
}

function list(s,env,depth=0,enumerates=0){
  if(!env.closed||depth>3)return;
  const {tokens,from,to,bodyFrom,bodyTo,name}=env,items=[];
  const ordered=name==='enumerate';
  const group={from,to,bodyFrom,bodyTo,name,options:bodyFrom>from+8+name.length};
  let first=-1,ordinal=0;
  function finish(end){
    const item=tokens[first],nested=[];
    const content=tokens.slice(first+1,end);
    while(content.length){
      const tail=content.at(-1);
      if(trivia(tail)){content.pop();continue;}
      if(tail.type!=='environment'||!['enumerate','itemize'].includes(tail.name))break;
      const child=list(s,tail,depth+1,enumerates+Number(ordered));
      if(!child)break;
      nested.unshift(child);content.pop();
    }
    const emptyAt=item.to+(/^[ \t]*/.exec(s.slice(item.to,tokens[end]?.from??bodyTo))[0].length);
    const body=editable(s,content,emptyAt),last=body.emptyTo??body.bodyTo;
    const label=item.option?s.slice(item.option.from,item.option.to):name==='description'?'':undefined;
    items.push({from:item.from,to:last,...body,group,depth,markerDepth:ordered?enumerates:depth-enumerates,ordered,label,custom:label!=null,
      treeTo:nested.at(-1)?.to??last,ordinal:label==null?++ordinal:ordinal});
    for(const sub of nested)items.push(...sub.items);
  }
  for(const [i,t] of tokens.entries()){
    if(t.type==='command'&&t.name==='item'){
      if(first>=0)finish(i);
      first=i;
    }else if(first<0&&!trivia(t)){
      const format=ordered&&depth===0&&readLabelDefinition(s.slice(t.from,t.to));
      if(format&&!group.format){group.format=format;group.formatFrom=t.from;continue;}
      const start=ordered&&depth===0&&/^\\setcounter\{enumi\}\{(\d+)\}$/.exec(s.slice(t.from,t.to));
      if(!start)return;
      ordinal=Number(start[1]);group.options=true;
    }
  }
  if(first<0)return;
  finish(tokens.length);
  return {type:'list',ordered,from,to,bodyFrom,bodyTo,items};
}

// Recognise exactly the editable cell spelling emitted by Lineae. Each
// separator owns both the TeX row break and the next row's invisible strut.
// The scanner keeps nested argument and formula delimiters opaque.
function stackCell(s,content,profile){
  const prefix='\\shortstack{\\strut{}';
  if(content.runs.length!==1||content.runs[0].type!=='raw'||!s.startsWith(prefix,content.bodyFrom)||
    groupEnd(s,content.bodyFrom+'\\shortstack'.length)!==content.bodyTo)return;
  const bodyFrom=content.bodyFrom+prefix.length,bodyTo=content.bodyTo-1;
  const tokens=scan(s,bodyFrom,bodyTo,profile),plain=[];
  let breaks=0;
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i];
    if(token.type==='command'&&token.name==='\\'){
      const strut=tokens[++i];
      if(token.option||strut?.type!=='strut')return;
      plain.push({...token,to:strut.to});
      breaks++;
    }else plain.push(token);
  }
  if(!breaks)return;
  const runs=inline(s,plain);
  if(runs.some(r=>r.type!=='text'&&r.type!=='math'||r.display||
    r.text==='\n'&&(r.scopes||!s.startsWith('\\\\\\strut{}',r.from))))return;
  return {stacked:true,stackFrom:content.bodyFrom,stackTo:content.bodyTo,bodyFrom,bodyTo,runs};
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
    if(/[|\s]/.test(s[i])){i++;continue;}
    // Empty intercolumn material removes padding, without adding any ink.
    if(s.startsWith('@{}',i)){i+=3;continue;}
    const from=i;
    let alignment;
    if(s[i]==='>'){
      const modifier=argument(s,i+1);
      if(!modifier||modifier.to>=columnTo)return;
      const value=s.slice(modifier.from,modifier.to);
      if(!/^\s*(?:\\(?:bfseries|itshape|sffamily|ttfamily|small|footnotesize|raggedright|raggedleft|centering|arraybackslash)\s*)+$/.test(value))return;
      const direction=value.match(/\\(?:raggedright|raggedleft|centering)\b/g)?.at(-1);
      if(direction){
        if(!/\\arraybackslash\s*$/.test(value))return;
        alignment=direction==='\\centering'?'c':direction==='\\raggedleft'?'r':'l';
      }
      i=modifier.to+1;
      while(i<columnTo&&/\s/.test(s[i]))i++;
    }
    const name=s[i++];
    if('pmb'.includes(name)){
      const width=argument(s,i);
      if(!width||width.to>=columnTo)return;
      i=width.to+1;
    }else if(!'lcrX'.includes(name))return;
    align.push('lcr'.includes(name)?name:alignment??'l');
    columnRanges.push({from,to:i});
  }
  if(!align.length)return;
  const rows=[],rowRanges=[],rules=[],dividers=[];
  let cells=[],start=index+1,cellFrom=spec.to,wordEnd,hasCline=false;
  for(let i=start;i<=tokens.length;i++){
    const token=tokens[i];
    if(!cells.length&&i===start&&token&&
      (trivia(token)||token.type==='command'&&['hline','toprule','midrule','bottomrule','cline'].includes(token.name))){
      if(token.name==='cline')hasCline=true;
      else if(token.type==='command'){
        rules[rows.length]=token.name;
        (dividers[rows.length]??=[]).push({from:token.from,to:token.to});
        wordEnd=token.to;
      }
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
    const cell={from:cellFrom,to,...(stackCell(s,content,env.profile)??content)};
    // The preceding control word is outside the cell's editable runs.
    if(cellFrom===wordEnd)cell.afterControl=true;
    cells.push(cell);
    if(!amp){
      if(cells.length!==align.length)return;
      rows.push(cells);
      rowRanges.push({from:cells[0].from,to:token?.to??to,bodyFrom:cells[0].from,bodyTo:to});
      if(token?.name==='tabularnewline'&&!token.option)wordEnd=token.to;
      cells=[];
    }
    start=i+1;
    cellFrom=token?.to;
  }
  if(!rows.length)return;
  return {type:'table',from:env.from,to:env.to,bodyFrom:spec.to,bodyTo:env.bodyTo,
    rows,rowRanges,hasCline,columns,columnFrom,columnTo,columnRanges,align,rules,dividers,stretch:env.name==='tabularx'};
}

function environment(s,env,depth=0){
  if(!env.closed||depth>4)return;
  if(['flushleft','flushright','quote','center'].includes(env.name)&&
      env.tokens.every(t=>['mark','plain','strut','math','space','literal','comment'].includes(t.type)||
          t.type==='command'&&t.name==='\\')){
    return {type:'paragraph',wrapper:env.name,from:env.from,to:env.to,...editable(s,env.tokens,env.bodyFrom)};
  }
  switch(env.name){
    case 'itemize':case 'enumerate':case 'description':return list(s,env);
    case 'tabular':case 'tabularx':return table(s,env);
    case 'displaymath':case 'equation':case 'equation*':{
      const node={type:'math',display:true,macros:env.profile?.macros,from:env.from,to:env.to,bodyFrom:env.bodyFrom,bodyTo:env.bodyTo};
      // Keep a simple edge label outside the MathLive replacement range.
      if(env.name==='equation'){
        const first=env.tokens.find(t=>!trivia(t));
        const label=first?.name==='label'?first:env.tokens.findLast(t=>!trivia(t));
        if(label?.name==='label'){
          const ref=referenceAt(s,{...label,type:'raw'});
          if(ref){
            node.equationLabel={from:label.from,to:label.to,key:ref.key};
            if(first===label)node.bodyFrom=label.to;
            else node.bodyTo=label.from;
          }
        }
      }
      return node;
    }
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

// Old frames still own their nodes. Translate absolute source addresses in
// the new tree, retaining scope and list-group identity within each block.
function translate(node,delta,seen){
  if(!node||typeof node!=='object')return node;
  if(Array.isArray(node))return node.map(child=>translate(child,delta,seen));
  if(seen.has(node))return seen.get(node);
  const copy={...node};
  seen.set(node,copy);
  for(const key of Object.keys(node)){
    if(typeof node[key]==='number'&&/^(?:from|to|optionAt|.*From|.*To)$/.test(key))copy[key]+=delta;
    else if(key==='offsets')copy.offsets=node.offsets.map(n=>n+delta);
    else if(!['marks','profile','macros','align','rules'].includes(key)&&typeof node[key]==='object')
      copy[key]=translate(node[key],delta,seen);
  }
  return copy;
}

// Re-tokenise an isolated prose paragraph, including adjacent word spaces.
// Never infer a new boundary across control sequences, comments or groups.
export function editParagraph(doc,before,source,block,edits){
  if(block?.type!=='paragraph'||block.wrapper||block.from===block.to||
     edits.some(e=>e.from<block.from||e.to>block.to)||
     block.from&&!/[\s}]/.test(before[block.from-1]))return;
  const delta=source.length-before.length,to=block.to+delta;
  const plain=s=>s&&!/^\s|\s$|[\\%{}$&~\[\]\r\n]/u.test(s.replaceAll('\\space{}','x'));
  let runs;
  if(plain(before.slice(block.from,block.to))&&plain(source.slice(block.from,to))){
    runs=inline(source,scan(source,block.from,to,doc.inherited));
  }else{
    // In a mixed paragraph a literal edit that stays inside an ordinary
    // token cannot affect a neighbouring formula or rebind a control word.
    const first=edits[0].from,last=edits.at(-1).to;
    const i=block.runs.findIndex(r=>r.type==='text'&&!r.scopes&&!r.offsets&&
      r.from<=first&&last<=r.to&&r.text===before.slice(r.from,r.to));
    const run=block.runs[i];
    if(!run||!plain(run.text)||!plain(source.slice(run.from,run.to+delta))||
       /[\s\\]/.test(source.slice(run.from,run.to+delta))||
       /[\r\n]/.test(before.slice(block.from,block.to))||
       (first===run.from&&/[\\A-Za-z@]/.test(before[first-1]??''))||
       block.runs.some(r=>r.scopes))return;
    runs=block.runs.slice();
    runs[i]={...run,to:run.to+delta,text:source.slice(run.from,run.to+delta)};
    if(delta)for(let j=i+1;j<runs.length;j++)runs[j]=translate(runs[j],delta,new Map());
  }
  const blocks=doc.blocks.slice(),index=blocks.indexOf(block);
  blocks[index]={...block,to,bodyTo:to,runs};
  if(delta)for(let i=index+1;i<blocks.length;i++){
    const b=blocks[i];
    if(b.type==='paragraph'&&!b.wrapper&&!b.indentation&&!b.emptyTo&&
       b.runs.every(r=>r.type==='text'&&!r.scopes&&!r.offsets)){
      blocks[i]={...b,from:b.from+delta,to:b.to+delta,bodyFrom:b.bodyFrom+delta,bodyTo:b.bodyTo+delta,
        runs:b.runs.map(r=>({...r,from:r.from+delta,to:r.to+delta}))};
    }else blocks[i]=translate(b,delta,new Map());
  }
  return {...doc,to:doc.to+delta,blocks};
}

// A wrapper we cannot lay out is still a single protected source object.
// Keep literal paragraph candidates separate from its arguments and markup.
// Only a matching TeX placement can supply the hit targets for these runs.
function protectedEnvironment(source,env){
  const block=raw(env.from,env.to),prose=[];
  function visit(group,depth){
    if(group.profile?.captured?.has(group.name))return false;
    if(!group.closed||depth>12||/^(?:align(?:at)?|array|cases|displaymath|eqnarray|equation|gather|math|multline|split|[bBpvV]?matrix|tabularx?|longtable|tikzpicture|picture|verbatim|lstlisting|minted|filecontents|comment)\*?$/.test(group.name))return false;
    let paragraph=[],leading=true,skipTo=group.bodyFrom;
    function flush(){
      if(!paragraph.length)return;
      const content=editable(source,paragraph,paragraph[0].from);
      if(content.runs.length||content.emptyTo!=null)prose.push({type:'paragraph',
        from:content.bodyFrom,to:content.emptyTo??content.bodyTo,...content});
      paragraph=[];
    }
    for(let t of group.tokens){
      if(t.to<=skipTo)continue;
      if(t.from<skipTo){
        if(t.type!=='plain')return false;
        t={...t,from:skipTo};
      }
      // A braced argument can already be classified as a font mark.
      // Its syntax, not the styling inside it, decides the boundary.
      if(leading&&(trivia(t)||source[t.from]==='{'))continue;
      if(leading&&t.type==='plain'&&source[t.from]==='['){
        // Adjacent options may share a single plain token with the body.
        skipTo=t.from;
        do{
          const option=argument(source,skipTo,'[');
          if(!option||option.to>=group.bodyTo)return false;
          skipTo=option.to+1;
        }while(skipTo<t.to&&source[skipTo]==='[');
        if(skipTo>=t.to)continue;
        t={...t,from:skipTo};
      }
      leading=false;
      if(t.type==='environment'){
        flush();
        if(!visit(t,depth+1))return false;
      }else if(t.type==='math'&&t.display){
        flush();
        prose.push(t);
      }else if(t.type==='blank'||t.type==='command'&&t.name==='par')flush();
      else if(!paragraph.length&&(trivia(t)||t.type==='prefix'||t.type==='command'&&t.name==='label'))continue;
      else if(t.type==='opaque'||t.type==='amp'||t.type==='group')return false;
      else paragraph.push(t);
    }
    flush();
    return true;
  }
  if(visit(env,0)&&prose.some(p=>p.type==='paragraph')){
    block.prose=prose;
    if(env.name==='minipage')block.boxed=true;
  }
  return block;
}

// Share only declarations, never the entry's source or its offsets. A
// document opening in the child still selects its own preamble in scan().
export function projectProfile(entrySource){
  const end=documentOpening(entrySource);
  if(end<0)return;
  const preamble=entrySource.slice(0,end);
  const loaded=new Set(packageDeclarations(preamble).filter(p=>p.scope==='document').map(p=>p.name));
  return {...declarations(preamble),loaded};
}

export function parse(source,profile){
  const tokens=scan(source,0,source.length,profile);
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
    let indentation;
    while(start<end&&(trivia(body[start])||body[start].type==='prefix')){
      const token=body[start++];
      if(token.name==='indent'||token.name==='noindent')indentation=token;
    }
    while(end>start&&trivia(body[end-1]))end--;
    if(start===end)return;
    const first=body[start],last=body[end-1];
    if(first===last&&(first.type==='image'||first.type==='raw'&&!referenceAt(source,first)))blocks.push(first);
    else{
      const block={type:'paragraph',from:first.from,to:last.to,...editable(source,body.slice(start,end),first.from)};
      if(indentation)block.indentation=indentation;
      blocks.push(block);
    }
  }
  for(const [i,t] of body.entries()){
    if(t.type==='environment'||t.type==='opaque'||t.type==='heading'||t.type==='math'&&t.display||
       t.type==='blank'||t.type==='command'&&['par','hrule'].includes(t.name)){
      flush(i);
      if(t.type==='environment')blocks.push(environment(source,t)??protectedEnvironment(source,t));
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
  const sizes=(document?document.profile:profile)?.sizes??fragmentSizes;
  return {from,to,blocks,sizes,...(profile&&{inherited:profile})};
}
