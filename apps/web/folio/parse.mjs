import {environmentEnd,group,trivia as skipSpace} from '../latex/tblr.mjs';
import {tikzDrawingRanges,imageWidthPattern,wrapEnvironmentParts,parseGraphicsOptions} from '../latex/images.mjs';
import {isCjk,isFullWidthPunctuation} from '../src/typesetting/cjk-characters.mjs';
import {declarations} from './declarations.mjs';
import {groupEnd,inlineListingAt,literalArgumentEnd,literalEnvironmentClose,skipTrivia} from '../latex/source-structure.mjs';
import {mathSpan} from '../latex/math-delimiters.mjs';
import {textCommands} from '../latex/inline.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';
import {columnModel,firstRowFormats} from '../latex/table-spans.mjs';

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
  textbackslash:'\\',textasciitilde:'~',textasciicircum:'^',textbar:'|',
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

function command(s,from,end,name,profile){
  // Recognise only the exact wrappers produced by the shared image writer.
  // The inner command keeps its own coordinates for replacement and sizing.
  if(name==='reflectbox'||name==='scalebox'){
    let at=from;
    const flips=[];
    for(let i=0;i<2;i++){
      const horizontal=s.startsWith('\\reflectbox{',at);
      const key=horizontal?'flipH':'flipV';
      const prefix=horizontal?'\\reflectbox{':'\\scalebox{1}[-1]{';
      if(!s.startsWith(prefix,at)||flips.some(f=>f.key===key))break;
      flips.push({key,from:at,bodyFrom:at+prefix.length});
      at+=prefix.length;
    }
    const literal='\\includegraphics';
    if(flips.length&&s.startsWith(literal,at)){
      const image=command(s,at,at+literal.length,'includegraphics',profile);
      if(image?.type==='image'&&s.startsWith('}'.repeat(flips.length),image.to)){
        const to=image.to+flips.length;
        for(const [i,flip] of flips.entries())flip.to=to-i;
        return {...image,from,to,flips};
      }
    }
  }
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
  if(name==='tableofcontents')return {type:'opaque',from,to:end};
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
      const width=/(?:^|,)\s*width\s*=\s*([^,]+)/.exec(opts)?.[1].trim();
      const attrs=opts.includes('clip')&&parseGraphicsOptions(opts);
      const trim=attrs?.clip&&attrs.trim?.length===4?attrs.trim.map(v=>texDimension(v)):null;
      const clip=trim?.every(v=>v!=null&&v>=0)&&!attrs.viewport&&!attrs.bb?trim:null;
      return {type:'image',...range,path,width:width??null,optionAt,...(clip?{clip}:{}),
        commandFrom:from,commandTo:range.to,optionsFrom:options?.from??null,optionsTo:options?.to??null};
    }
    if(headings.has(name))return {type:'heading',level:headings.get(name),starred:end!==optionAt,...range};
    if(name==='caption'||name==='label'||name==='cline')return {type:'command',name,...range};
    if(end===optionAt&&(name==='textcolor'||name==='colorbox')){
      const color=s.slice(body.from,body.to).trim(),label=argument(s,range.to);
      const named=!options&&namedColors.has(color);
      const html=name==='textcolor'&&options&&s.slice(options.from,options.to).trim()==='HTML'&&/^[\dA-Fa-f]{6}$/.test(color);
      if(label&&(named||html))return {type:'mark',from,to:label.to+1,bodyFrom:label.from,bodyTo:label.to,
        mark:(name==='textcolor'?'color:':'background:')+(html?'#'+color.toUpperCase():color)};
    }
    if(!options&&end===optionAt){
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

// Keep vector source opaque. Only an entire, verified picture or a
// width-only resizebox can participate in the ordinary image gesture.
function vectorImage(s,from,after,name){
  let to,width;
  if(name)to=environmentEnd(s,from,name)?.end;
  else{
    const w=group(s,skipSpace(s,after));
    const h=w&&group(s,skipSpace(s,w.end));
    if(!h||h.value.trim()!=='!'||!imageWidthPattern.test(w.value.trim()))return;
    width=w.value.trim();
    to=group(s,skipSpace(s,h.end))?.end;
  }
  if(!to)return;
  const tikzSource=s.slice(from,to);
  const [span]=tikzDrawingRanges(tikzSource);
  if(!span||span.from!==0||span.to!==tikzSource.length)return;
  return {type:'image',from,to,commandFrom:from,commandTo:to,tikzSource,path:'',width};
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
    const spacing=cmd==='renewcommand'&&parent.name==='table'&&
      /^\s*\{\s*\\arraystretch\s*\}\s*\{\s*(?:\d+(?:\.\d*)?|\.\d+)\s*\}/.exec(s.slice(to,end));
    const padding=cmd==='setlength'&&parent.name==='table'&&
      /^\s*\{\s*\\tabcolsep\s*\}\s*\{\s*((?:\d+(?:\.\d*)?|\.\d+)(?:pt|bp|mm|cm|in|em|ex))\s*\}/.exec(s.slice(to,end));
    if(env==='begin'&&['tikzpicture','circuitikz'].includes(name)||cmd==='resizebox')
      token=vectorImage(s,from,to,name);
    if(token){
      parent.tokens.push(token);
      pattern.lastIndex=token.to;
      continue;
    }
    if(['figure','figure*','wrapfigure'].includes(parent.name)&&['raggedleft','raggedright'].includes(cmd))
      token={type:'command',name:cmd,from,to};
    else if(padding)token={type:'command',name:'tabcolsep',length:padding[1],from,to:to+padding[0].length};
    else if(spacing)token={type:'command',name:'arraystretch',from,to:to+spacing[0].length};
    else if(env==='begin'){
      const close=literalEnvironmentClose(s,name,to);
      if(close)token={type:'opaque',from,to:close.end};
      else{
        const option=['figure','figure*','table','tabular','tabularx','itemize','enumerate'].includes(name)?argument(s,to,'['):null;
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
      const size=close>0&&/^\{\\fontsize\{(\d+(?:\.\d+)?)pt\}\{\d+(?:\.\d+)?pt\}\\selectfont /.exec(s.slice(from,close));
      if(size&&+size[1]>=5&&+size[1]<=100)token={type:'mark',mark:'size:'+size[1],
        from,to:close,bodyFrom:from+size[0].length,bodyTo:close-1};
      const source=s.slice(from,close);
      const named=close>0&&/^\{\\sethlcolor\{([^{}]+)\}\\hl\{/.exec(source);
      const custom=close>0&&/^\{\\definecolor\{([A-Za-z@]+)\}\{HTML\}\{([\dA-Fa-f]{6})\}\\sethlcolor\{\1\}\\hl\{/.exec(source);
      const open=custom?.[0]??(named&&namedColors.has(named[1])?named[0]:null);
      if(open&&groupEnd(s,from+open.length-1)===close-1)token={type:'mark',mark:'highlight:'+(custom?'#'+custom[2].toUpperCase():named[1]),
        from,to:close,bodyFrom:from+open.length,bodyTo:close-2};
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
  return {bodyFrom,bodyTo,runs:inline(s,tokens.slice(start,end+1))};
}

function list(s,env,depth=0){
  if(!env.closed||depth>3)return;
  const {tokens,from,to,bodyFrom,bodyTo,name}=env,items=[];
  const ordered=name==='enumerate';
  const group={from,to,bodyFrom,bodyTo,name,options:s[from+8+name.length]==='['};
  let first=-1,ordinal=0;
  function finish(end){
    const item=tokens[first],nested=[];
    const content=tokens.slice(first+1,end);
    while(content.length){
      const tail=content.at(-1);
      if(trivia(tail)){content.pop();continue;}
      if(tail.type!=='environment'||!['enumerate','itemize'].includes(tail.name))break;
      const child=list(s,tail,depth+1);
      if(!child)break;
      nested.unshift(child);content.pop();
    }
    const emptyAt=item.to+(/^[ \t]*/.exec(s.slice(item.to,tokens[end]?.from??bodyTo))[0].length);
    const body=editable(s,content,emptyAt),last=body.emptyTo??body.bodyTo;
    const label=item.option?s.slice(item.option.from,item.option.to):undefined;
    items.push({from:item.from,to:last,...body,group,depth,ordered,label,custom:label!=null,
      treeTo:nested.at(-1)?.to??last,ordinal:++ordinal});
    for(const sub of nested)items.push(...sub.items);
  }
  for(const [i,t] of tokens.entries()){
    if(t.type==='command'&&t.name==='item'){
      if(first>=0)finish(i);
      first=i;
    }else if(first<0&&!trivia(t)){
      const format=ordered&&depth===0&&/^\\renewcommand\{\\labelenumi\}\{(\(\\arabic\{enumi\}\)|\\arabic\{enumi\}[)、])\}$/.exec(s.slice(t.from,t.to));
      if(format){group.format=format[1];continue;}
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
  let prefixFrom,prefixAlign;
  // Repeated columns share source offsets. Keep no individual writable
  // ranges until a structural command explicitly expands the specification.
  let repeated;
  if(/\*\s*\{/.test(columns)){
    if(!/^[\slcr|*{}\d]+$/.test(columns))return;
    const model=columnModel(columns);
    if(!model?.formats||model.formats.length>256)return;
    repeated=model.boundaries.map((b,i)=>'|'.repeat(b.rules)+(model.formats[i]??'')).join('');
    align.push(...model.formats);
  }
  for(let i=columnFrom;!repeated&&i<columnTo;){
    const name=s[i],from=i++;
    if(/[|\s]/.test(name))continue;
    // Empty intercolumn material removes padding but contributes no
    // glyph or cell. Keep it outside column ranges for source edits.
    if(name==='@'&&s.startsWith('{}',i)&&i+2<=columnTo){i+=2;continue;}
    if(name==='>'){
      const group=argument(s,i),raw=group&&s.slice(from,group.to+1);
      prefixAlign=raw==='>{\\centering\\arraybackslash}'?'c':raw==='>{\\raggedleft\\arraybackslash}'?'r':undefined;
      if(!prefixAlign)return;
      prefixFrom=from;i=group.to+1;continue;
    }
    if('pmb'.includes(name)){
      const width=argument(s,i);
      if(!width||width.to>=columnTo)return;
      i=width.to+1;
    }else{
      if(prefixFrom!=null||!'lcrX'.includes(name))return;
    }
    align.push(prefixAlign??('cr'.includes(name)?name:'l'));
    columnRanges.push({from,to:i,...(prefixFrom!=null&&{prefixFrom})});
    prefixFrom=prefixAlign=undefined;
  }
  if(prefixFrom!=null||!align.length)return;
  const rows=[],rowRanges=[],rules=[],dividers=[];
  let cells=[],start=index+1,cellFrom=spec.to,wordEnd,spanned=false,column=0;
  for(let i=start;i<=tokens.length;i++){
    const token=tokens[i];
    if(!cells.length&&i===start&&token&&
      (trivia(token)||token.type==='command'&&['hline','toprule','midrule','bottomrule','cline'].includes(token.name))){
      if(token.type==='command'&&token.name!=='cline'){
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
    // A zero-width strut changes row height, never the cell text.
    const strut=/^\s*\\rule\{0(?:pt|mm|cm)\}\{\d+(?:\.\d+)?(?:ex|em|pt|mm|cm)\}/.exec(s.slice(cellFrom,to));
    const body=strut?cellFrom+strut[0].length:cellFrom;
    const content=editable(s,strut?scan(s,body,to,env.profile):tokens.slice(start,i),body);
    const span=/^\\multicolumn\{([1-9]\d*)\}\{(\|?[lcr]\|?)\}\{/.exec(s.slice(content.bodyFrom,content.bodyTo));
    let wrapper;
    const formats=firstRowFormats(columns),format=rows.length===0?formats?.[cells.length]:null;
    if(format&&content.runs.length===1&&content.runs[0].type==='raw'){
      const prefix='\\multicolumn{1}{'+format+'}{',open=content.bodyFrom+prefix.length-1;
      if(s.startsWith(prefix,content.bodyFrom)&&groupEnd(s,open)===content.bodyTo)
        wrapper={firstRowFormat:format,wrapperFrom:content.bodyFrom,wrapperTo:content.bodyTo,
          wrapperBodyFrom:open+1,wrapperBodyTo:content.bodyTo-1};
    }
    if(!wrapper&&span&&groupEnd(s,content.bodyFrom+span[0].length-1)===content.bodyTo){
      spanned=true;
      wrapper={colspan:Number(span[1]),cellAlign:span[2].replaceAll('|',''),
        wrapperFrom:content.bodyFrom,wrapperTo:content.bodyTo,
        wrapperBodyFrom:content.bodyFrom+span[0].length,wrapperBodyTo:content.bodyTo-1};
    }
    if(wrapper){
      const inner=editable(s,scan(s,wrapper.wrapperBodyFrom,wrapper.wrapperBodyTo,env.profile),wrapper.wrapperBodyFrom);
      Object.assign(content,inner);
    }
    const cell={from:cellFrom,to,...(stackCell(s,content,env.profile)??content),...wrapper};
    // The preceding control word is outside the cell's editable runs.
    if(cellFrom===wordEnd)cell.afterControl=true;
    cells.push(cell);
    column+=cell.colspan??1;
    if(!amp){
      if(column!==align.length)return;
      column=0;
      rows.push(cells);
      rowRanges.push({from:cells[0].from,to:token?.to??to,bodyFrom:cells[0].from,bodyTo:to});
      if(token?.name==='tabularnewline'&&!token.option)wordEnd=token.to;
      cells=[];
    }
    start=i+1;
    cellFrom=token?.to;
  }
  if(!rows.length)return;
  const overrides=rows[0].filter(cell=>cell.firstRowFormat).length;
  const verticalFirstRow=firstRowFormats(columns)?overrides===0?true:overrides===rows[0].length?false:null:null;
  return {type:'table',from:env.from,to:env.to,bodyFrom:spec.to,bodyTo:env.bodyTo,
    rows,rowRanges,columns,columnFrom,columnTo,columnRanges,align,rules,dividers,...(repeated?{repeated}:{}),...(spanned?{spanned}:{}),stretch:env.name==='tabularx',verticalFirstRow};
}

function environment(s,env,depth=0){
  if(!env.closed||depth>4)return;
  if(['flushleft','flushright','quote','center'].includes(env.name)&&
      env.tokens.every(t=>['mark','plain','strut','math','space','literal','comment'].includes(t.type)||
          t.type==='command'&&t.name==='\\')){
    return {type:'paragraph',wrapper:env.name,from:env.from,to:env.to,...editable(s,env.tokens,env.bodyFrom)};
  }
  switch(env.name){
    case 'itemize':case 'enumerate':return list(s,env);
    case 'tabular':case 'tabularx':return table(s,env);
    case 'align':case 'align*':case 'gather':case 'multline':
      return {type:'math',display:true,macros:env.profile?.macros,from:env.from,to:env.to,bodyFrom:env.from,bodyTo:env.to};
    case 'displaymath':case 'equation':case 'equation*':{
      // Only the editable expression belongs to MathLive. Preserve edge
      // labels and their whitespace verbatim in the manuscript.
      const body=s.slice(env.bodyFrom,env.bodyTo);
      const prefix=/^(?:\s*\\label\s*\{[^{}%\\\r\n]+\}\s*)+/.exec(body)?.[0]??'';
      const suffix=/(\s*\\label\s*\{[^{}%\\\r\n]+\}\s*)+$/.exec(body.slice(prefix.length))?.[0]??'';
      return {type:'math',display:true,macros:env.profile?.macros,from:env.from,to:env.to,
        bodyFrom:env.bodyFrom+prefix.length,bodyTo:env.bodyTo-suffix.length};
    }
    case 'wrapfigure':case 'figure*':case 'figure':case 'table':case 'center':{
      let tokens=env.tokens,fixedWrap=false,noteAfter=false;
      if(env.name==='wrapfigure'){
        const wrap=wrapEnvironmentParts(s.slice(env.from,env.to));
        if(!wrap)return;
        fixedWrap=/^[rlio]$/.test(wrap.position);
        const start=env.from+wrap.bodyFrom;
        tokens=tokens.filter(t=>t.to>start);
        if(tokens[0]?.from<start)return;
      }
      // A trailing small-print note is separate ink. Do not interpret its
      // content as a grid cell or combine it with the table caption.
      const grid=tokens.find(t=>env.name==='table'&&t.type==='environment'&&t.name==='tabular');
      const note=grid&&/^\s*\\smallskip\s*\{\\small\b/.exec(s.slice(grid.to,env.bodyTo));
      if(note){
        const open=grid.to+note[0].indexOf('{');
        const close=groupEnd(s,open);
        if(close>open&&close<=env.bodyTo&&!s.slice(close,env.bodyTo).trim()){
          noteAfter=true;tokens=tokens.filter(t=>t.to<=grid.to);
        }
      }
      let object,caption,tabcolsep,arraystretch,stretchRange,alignment;
      const labels=tokens.filter(t=>t.type==='command'&&t.name==='label');
      for(const token of tokens){
        if(token.type==='command'&&['centering','raggedright','raggedleft'].includes(token.name)){
          if(alignment)return;
          alignment=token;
          continue;
        }
        if(!object&&token.type==='command'&&token.name==='tabcolsep'){tabcolsep=token.length;continue;}
        if(!object&&token.type==='command'&&token.name==='arraystretch'){
          const match=s.slice(token.from,token.to).match(/[\d.]+/);
          arraystretch=Number(match[0]);
          const from=token.from+match.index;
          stretchRange={from,to:from+match[0].length};
          continue;
        }
        if(trivia(token)||token.type==='command'&&['label','centering','arraystretch','tabcolsep'].includes(token.name))continue;
        if(token.type==='command'&&token.name==='caption'&&!caption){
          const children=scan(s,token.bodyFrom,token.bodyTo,token.profile);
          caption={type:'caption',from:token.from,to:token.to,argumentFrom:token.bodyFrom,argumentTo:token.bodyTo,...editable(s,children,token.bodyFrom)};
          continue;
        }
        if(object)return;
        object=token.type==='environment'?environment(s,token,depth+1):token;
        if(!object||!['image','table'].includes(object.type))return;
      }
      if(!object)return;
      if(env.name!=='center'&&object.type!==(env.name==='table'?'table':'image'))return;
      const centered=env.name==='center'||tokens.some(t=>t.type==='command'&&t.name==='centering');
      const figure=['figure','figure*'].includes(env.name);
      const float=figure||env.name==='wrapfigure'||env.name==='table';
      const graphic=object.type==='image'?{imageFrom:object.from,imageTo:object.to,container:env.name,
        ...(alignment?{alignment}:{}),align:({centering:'center',raggedleft:'right',raggedright:'left'})[alignment?.name]??(centered?'center':'')}:null;
      return {...object,...graphic,from:env.from,to:env.to,caption,...(tabcolsep?{tabcolsep}:{}),...(arraystretch!=null?{arraystretch,stretchRange}:{}),...(env.name==='table'?{gridFrom:object.from}:{}),...(noteAfter?{noteAfter}:{}),...(centered?{centered:true}:{}),
        ...(float?{float:env.name,labels,placement:figure?argument(s,env.from+8+env.name.length,'['):null}:{}),
        ...(fixedWrap?{fixedWrap}: {})};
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
    runs=inline(source,scan(source,block.from,to));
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

// Only expose the bodies of known prose environments. Keep optional
// titles, leading labels and the actual delimiters outside text ranges.
function proseBody(source,env){
  if(!env.closed||!env.profile?.theorems?.has(env.name)&&!['abstract','quotation','quote','proof','theorem','lemma','definition',
      'example','exercise','remark','proposition','corollary'].includes(env.name))return;
  const labelled=!['abstract','quotation','quote'].includes(env.name);
  const title=labelled&&argument(source,env.bodyFrom,'[');
  let start=title?title.to+1:env.bodyFrom;
  for(const t of env.tokens){
    if(t.to<=start)continue;
    if(!trivia(t)&&!(t.type==='command'&&t.name==='label')&&
        !(t.type==='raw'&&/^\\(?:small|footnotesize|normalsize)$/.test(source.slice(t.from,t.to))))break;
    start=t.to;
  }
  if(start>=env.bodyTo)return;
  const tokens=env.tokens.filter(t=>t.to>start);
  if(tokens[0]?.from<start)return;
  const parts=bodyBlocks(source,tokens,false);
  if(!parts.some(b=>b.type==='paragraph'))return;
  for(const part of parts){
    part.proseEnvironment=env.name;
    if(part.type==='paragraph')part.wrapper=env.name;
  }
  if(labelled&&parts[0].type==='paragraph')parts[0].generatedLabel=true;
  return parts;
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
  const blocks=bodyBlocks(source,body,true);
  if(!blocks.length)blocks.push({type:'paragraph',from:to,to,bodyFrom:to,bodyTo:to,runs:[]});
  return {from,to,blocks};
}

function bodyBlocks(source,body,expand){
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
      if(t.type==='environment'){
        const single=environment(source,t);
        const parts=!single&&expand&&proseBody(source,t);
        if(parts)blocks.push(...parts);
        else blocks.push(single??raw(t.from,t.to));
      }
      else if(t.type==='opaque')blocks.push(raw(t.from,t.to));
      else if(t.type==='heading'){
        const items=scan(source,t.bodyFrom,t.bodyTo,t.profile);
        blocks.push({...t,...editable(source,items,t.bodyFrom)});
      }else if(t.type==='math')blocks.push(t);
      start=i+1;
    }
  }
  flush(body.length);
  return blocks;
}
