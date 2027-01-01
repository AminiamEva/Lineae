import {unwrapParagraphWrappers,wrapParagraph} from '../latex/paragraph-wrappers.mjs';
import {parseTblr} from '../latex/tblr.mjs';
import {niceTable} from '../latex/nicematrix.mjs';
import {parseImageBlock,rasterDrawingRanges} from '../latex/images.mjs';
import {referenceAt as readReference} from '../latex/reference-commands.mjs';
import {indexTarget} from '../latex/index-configuration.mjs';
import {indexTerm} from '../latex/package-print.mjs';
import {packageDeclarations,readOptionList} from '../latex/packages.mjs';
import {colorText,fontGroup,fragmentSizes,namedColors,packageText,resetStyle,runStyles} from './package-text.mjs';
import {isCjk,isFullWidthPunctuation} from '../src/typesetting/cjk-characters.mjs';
import {declarations} from './declarations.mjs';
import {proseStart,textArguments,candidateProse} from './prose-signatures.mjs';
import {readLabelDefinition} from './list-formats.mjs';
import {tableStyleParts} from '../latex/table-styles.mjs';
import {staticCommands,sourceStructure,groupEnd,inlineListingAt,literalArgumentEnd,literalEnvironmentClose,skipTrivia} from '../latex/source-structure.mjs';
import {mathSpan} from '../latex/math-delimiters.mjs';
import {alignmentExpression} from './math-alignment.mjs';
import {textCommands} from '../latex/inline.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';

// All boundaries are half-open UTF-16 offsets into the original string. No
// token carries a regenerated spelling, even when its visible label differs.
const headings=new Map([['section',1],['subsection',2],['subsubsection',3],['chapter',0],['paragraph',4]]);
const marks=new Map([['textbf','bold'],['textit','italic'],['underline','underline'],
  ['textsuperscript','superscript'],['textsubscript','subscript'],['textrm','roman'],['sout','strike'],['textsc','smallcaps'],['textsf','sans'],['texttt','mono'],['fbox','box'],['textsl','italic']]);
export {namedColors};
const literal=new Map(Object.entries({
  ...textCommands,
  '%':'%','#':'#','$':'$','&':'&','_':'_','{':'{','}':'}',' ':' ',space:' ',
  lbrack:'[',rbrack:']',textbackslash:'\\',textasciitilde:'~',textasciicircum:'^',textbar:'|',
  textless:'<',textgreater:'>',ldots:'…',TeX:'TeX',LaTeX:'LaTeX',quad:' ',qquad:' ',newline:'\n',
}));
const directives=new Set(['noindent','indent','smallskip','medskip','bigskip','newpage','clearpage']);
const switches=new Map(Object.entries({bfseries:'bold',itshape:'italic',slshape:'italic',em:'italic',
  rmfamily:'roman',sffamily:'sans',ttfamily:'mono',scshape:'smallcaps'}));
const sizes=new Set(['tiny','scriptsize','footnotesize','small','normalsize','large','Large','LARGE','huge','Huge']);
const textWrappers=new Set(['mbox','hbox','framebox','centerline',
  'enquote','textquote','uline','uwave','uuline','dashuline','dotuline','footnote','footnotetext','marginpar']);
const breaks=new Set(['columnbreak','pagebreak','tcblower','clearpage','newpage','par','hrule',
  'maketitle','tableofcontents','listoffigures','listoftables','appendix','frontmatter','mainmatter','backmatter','printindex','printbibliography']);
const raw=(from,to)=>({type:'raw',from,to});
// Reuse the document parser's signatures. A reference owns only a complete
// call with static keys, never the digits TeX printed or a macro argument.
export function validKeys(value,list){
  if(typeof value!=='string')return false;
  const keys=value.split(',');
  return (list||keys.length===1)&&keys.every(k=>/^[\p{L}\p{N}._:+/-]+$/u.test(k.trim()));
}
export function referenceAt(source,node){
  if(node?.type!=='raw'||node.arguments||node.shadowed)return;
  const keys=[];
  const ref=readReference(source,node.from,{keys});
  if(node.writeMark&&ref?.kind==='index'&&ref.end===node.to&&indexTerm(ref.key))
    return {...ref,fields:[{from:ref.keyFrom,to:ref.keyTo}]};
  if(!ref||ref.end!==node.to||!['cite','ref','label'].includes(ref.kind)||
    !keys.length||keys.length!==ref.args.length||keys.some(({list},i)=>!validKeys(ref.args[i],list)))return;
  return {...ref,fields:keys};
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

// A graphic inside a known one-child wrapper keeps its original command
// and path offsets. Never unwrap a group that contains additional prose.
const picturePrefix=/^(?:\\reflectbox\{|\\scalebox\{1\}\[-1\]\{|\\fbox\{|\\fcolorbox\[HTML\]\{[\da-fA-F]{6}\}\{[\da-fA-F]{6}\}\{|\\colorbox\[HTML\]\{[\da-fA-F]{6}\}\{|\{\\setlength\{\\fboxrule\}\{\d+(?:\.\d+)?pt\})/;
function wrappedPicture(s,from,profile){
  let at=from,depth=0;
  while(depth<8){
    const prefix=picturePrefix.exec(s.slice(at,at+84));
    if(!prefix)break;
    if(profile?.shadowed?.has(prefix[0].match(/\\(\w+)/)[1]))return;
    at+=prefix[0].length;depth++;
  }
  if(!depth||!s.startsWith('\\includegraphics',at))return;
  const picture=command(s,at,at+'\\includegraphics'.length,'includegraphics',profile);
  if(picture.type!=='image'||!s.startsWith('}'.repeat(depth),picture.to))return;
  return {...picture,from,to:picture.to+depth,canCrop:false};
}

function styleToken(name,range,profile,wrapper){
  if(wrapper)return {type:'mark',mark:'package',styles:wrapper.style?[wrapper.style]:[],...range};
  const styles=resetStyle(name);
  if(styles)return {type:'mark',mark:'font',styles,...range};
  if(name==='emph')return profile?.ulForEm?{type:'mark',mark:'underline',...range}:
    {type:'mark',mark:'italic',styles:['emphasis'],...range};
  if(marks.has(name))return {type:'mark',mark:marks.get(name),...range};
}

// A control word consumes its separator. Keep the separator in the
// source span so a following glyph never becomes part of that word.
function wordEnd(s,end){
  if(s.startsWith('{}',end))return end+2;
  let i=end;
  while(s[i]===' '||s[i]==='\t')i++;
  if(s[i]==='\n'||s[i]==='\r'){
    i+=s.startsWith('\r\n',i)?2:1;
    while(s[i]===' '||s[i]==='\t')i++;
    if(s[i]==='\n'||s[i]==='\r')return end;
  }
  return s[i]==null||s.startsWith('\\end',i)?end:i;
}

function command(s,from,end,name,profile){
  // A declaration owns the entire invocation, even for a known builtin.
  if(profile?.shadowed?.has(name)){
    const alias=profile.styles.get(name);
    if(alias){
      const body=argument(s,end);
      if(body)return styleToken(alias,{from,to:body.to+1,bodyFrom:body.from,bodyTo:body.to},profile,profile.labels.get(alias));
    }
    const call=profile.xe&&textArguments(s,from,name,profile);
    if(call){
      if(call.nullary)call.to=wordEnd(s,call.to);
      return {type:'raw',from,...call,profile};
    }
    return opaqueCall(s,from,s[end]==='*'?end+1:end);
  }
  if(name==='index'&&!profile?.xe&&profile?.declarationPreamble){
    const ref=readReference(s,from);
    if(ref?.kind==='index'&&indexTerm(ref.key)){
      const target=indexTarget(profile.declarationPreamble,ref.options[0]??'default');
      if(target&&(!ref.options.length||target.provider!=='makeidx'))
        return {type:'raw',from,to:ref.end,writeMark:true};
    }
  }
  if(profile?.xe){
    if(!profile.parsed?.commands.has(name)){
      if(switches.has(name)||sizes.has(name)||['raggedright','raggedleft','normalfont','mdseries','upshape'].includes(name))
        return {type:'prefix',from,to:wordEnd(s,end),name};
      if(['hfill','enspace','thinspace','hfil'].includes(name))
        return {type:'literal',from,to:wordEnd(s,end),text:' '};
    }
    if(breaks.has(name)){
      const option=['columnbreak','pagebreak'].includes(name)&&argument(s,end,'[');
      return {type:'command',name,from,to:option?option.to+1:end};
    }
    if(['today','thepage','pounds','copyright','dag','ddag','strut'].includes(name)&&s[end]!=='{')
      return {type:'raw',from,to:wordEnd(s,end),nullary:true};
    if(name==='footnotemark'){
      const number=argument(s,end,'[');
      return {type:'raw',from,to:number?number.to+1:wordEnd(s,end),nullary:true};
    }
    if(name==='cr')return {type:'command',name,from,to:end};
    if(['displaybreak','notag','nonumber'].includes(name)){
      const option=name==='displaybreak'&&argument(s,end,'[');
      return raw(from,option?option.to+1:end);
    }
  }
  if(name==='verb'){
    while(s[end]===' '||s[end]==='\t')end++;
    const i=s[end]==='*'?end+1:end;
    let stop=i;
    while(stop<s.length&&!/[\r\n]/.test(s[stop])){
      if(stop>i&&s[stop]===s[i])return {type:'raw',from,to:stop+1,nullary:true};
      stop++;
    }
    return raw(from,stop);
  }
  if(['lstinline','mintinline','mint'].includes(name)){
    const listing=inlineListingAt(s,from);
    if(listing)return {type:'raw',from,to:listing.end,nullary:true};
  }
  if(name==='href'||name==='url'||name==='nolinkurl'){
    // The target is read literally, including URL-encoded % signs. Never
    // hand its bytes to a text selection or interpret it as executable HTML.
    const option=name==='href'&&argument(s,end,'[');
    const targetEnd=literalArgumentEnd(s,option?option.to+1:end);
    if(targetEnd>0){
      const label=name==='href'&&argument(s,targetEnd);
      if(!label)return raw(from,targetEnd);
      if(option)return profile?.xe?{type:'raw',from,to:label.to+1,args:[label],profile}:raw(from,label.to+1);
      return {type:'mark',mark:'underline',link:true,from,to:label.to+1,bodyFrom:label.from,bodyTo:label.to};
    }
  }
  if(literal.has(name)){
    const to=/^[A-Za-z]/.test(name)?wordEnd(s,end):end;
    const token={type:'literal',from,to,text:literal.get(name)};
    if(name==='quad'||name==='qquad')token.glue=name==='quad'?'1em':'2em';
    return token;
  }
  if(name==='strut'&&s.startsWith('{}',end))return {type:'strut',from,to:end+2};
  if(directives.has(name))return {type:'prefix',name,from,to:s.startsWith('{}',end)?end+2:end};
  if(['par','hrule','centering','item','hline','toprule','bottomrule','midrule','addlinespace','\\','tabularnewline'].includes(name)){
    const star=name==='\\'&&skipTrivia(s,end);
    if(star&&s[star]==='*')end=star+1;
    const option=['par','hrule','centering','hline'].includes(name)?null:argument(s,end,'[');
    return {type:'command',name,from,to:option?option.to+1:end,option};
  }
  const label=profile?.labels?.get(name);
  if(label){
    const token=packageText(s,from,label,profile?.xe);
    if(token)return token;
  }
  const starAt=headings.has(name)||name==='part'||name==='subparagraph'?skipTrivia(s,end):end;
  const optionAt=s[starAt]==='*'?starAt+1:end;
  const options=argument(s,optionAt,'[');
  let at=options?options.to+1:optionAt;
  if(optionAt===end&&options&&(name==='makebox'||name==='framebox')){
    const width=s.slice(options.from,options.to).trim();
    const position=argument(s,at,'[');
    const text=argument(s,position?position.to+1:at);
    const align=position?s.slice(position.from,position.to).trim():'c';
    if(text&&texDimension(width)!=null&&/^[lcrs]$/.test(align)){
      const mark='width:'+width;
      return {type:'mark',mark,align,from,to:text.to+1,bodyFrom:text.from,bodyTo:text.to,
        ...(name==='framebox'?{styles:[mark,'box']}:{})};
    }
  }
  if(name==='cmidrule'){
    const trim=skipTrivia(s,at);
    if(s[trim]==='('){
      const edge=/^\((?:[lr](?:\{[^{}]*\})?)*\)/.exec(s.slice(trim));
      if(edge)at=trim+edge[0].length;
    }
    const span=argument(s,at);
    if(span)return {type:'command',name:'cline',from,to:span.to+1};
  }
  if(profile?.xe&&options&&['makebox','framebox','parbox'].includes(name)){
    const second=argument(s,at,'[');
    if(second){
      const third=name==='parbox'&&argument(s,second.to+1,'[');
      const body=argument(s,(third||second).to+1);
      const text=name==='parbox'&&body?argument(s,body.to+1):body;
      if(text)return {type:'raw',from,to:text.to+1,args:[text],profile};
    }
  }
  const body=argument(s,at);
  if(body){
    if(profile?.xe&&!profile.parsed?.commands.has(name)&&
      ['thispagestyle','pagestyle','pagenumbering','bibliography','bibliographystyle','input','include','includeonly','vspace','markright'].includes(name)&&
      !/[^\t ]/.test(s.slice(s.lastIndexOf('\n',from-1)+1,from))&&/^[ \t]*(?:\r?\n|$)/.test(s.slice(body.to+1)))
      return {type:'command',name:'par',from,to:body.to+1};
    const range={from,to:body.to+1,bodyFrom:body.from,bodyTo:body.to};
    if(profile?.xe&&['tag','intertext','shortintertext'].includes(name))return raw(from,range.to);
    if(profile?.xe&&name==='noalign')return {type:'command',name,...range};
    if(profile?.xe&&name==='hyperref'&&options&&validKeys(s.slice(options.from,options.to),false))
      return {type:'mark',mark:'underline',internalLink:true,...range};
    if(!options&&(name==='hspace'||name==='vspace')){
      const amount=s.slice(body.from,body.to).trim();
      if(texDimension(amount)!=null)return name==='hspace'
        ?{type:'literal',from,to:range.to,text:' ',glue:amount}
        :{type:'prefix',name,from,to:range.to};
    }
    if(name==='raisebox'&&!options&&optionAt===end){
      const shift=s.slice(body.from,body.to).trim();
      const height=argument(s,range.to,'['),depth=height&&argument(s,height.to+1,'[');
      const content=argument(s,(depth??height??body).to+1);
      if(content&&texDimension(shift)!=null&&[height,depth].every(d=>!d||texDimension(s.slice(d.from,d.to))!=null))
        return {type:'mark',mark:'raise:'+shift,from,to:content.to+1,bodyFrom:content.from,bodyTo:content.to,
          height:height&&s.slice(height.from,height.to),depth:depth&&s.slice(depth.from,depth.to)};
      if(profile?.xe&&height&&content)return {type:'raw',from,to:content.to+1,args:[content],profile};
    }
    if(name==='resizebox'&&!options){
      const width=s.slice(body.from,body.to).trim(),arg=argument(s,range.to);
      if(arg){
        const height=s.slice(arg.from,arg.to).trim(),content=argument(s,arg.to+1);
        if(content&&!(width==='!'&&height==='!')&&[width,height].every(d=>d==='!'||texDimension(d)!=null))
          return {type:'mark',mark:'resize:'+width+':'+height,starred:optionAt!==end,
            from,to:content.to+1,bodyFrom:content.from,bodyTo:content.to};
      }
    }
    if(profile?.colors&&optionAt===end&&['textcolor','colorbox','fcolorbox'].includes(name)&&
       (options||name==='fcolorbox'||!namedColors.has(s.slice(body.from,body.to).trim()))){
      const token=colorText(s,from,profile.colors);
      if(token)return token;
    }
    if(name==='includegraphics'){
      const path=s.slice(body.from,body.to);
      if(!path||/[{}\\%\r\n]/.test(path))return raw(from,range.to);
      const opts=options?s.slice(options.from,options.to):'';
      const width=imageWidth(opts)?.value;
      const keys=readOptionList(opts);
      const trim=keys.find(o=>o.key==='trim')?.value;
      const clipped=trim&&keys.filter(o=>o.key==='trim').length===1&&
        keys.filter(o=>o.key==='clip').length===1&&keys.some(o=>o.key==='clip'&&(o.value==null||o.value==='true'));
      const canCrop=!profile?.xe&&keys.every(o=>['width','height','totalheight','keepaspectratio','scale','trim','clip'].includes(o.key))&&
        (clipped||keys.every(o=>o.key!=='trim'&&o.key!=='clip'));
      return {type:'image',...range,path,width:width??null,optionAt,
        canCrop,...(clipped&&{trim:trim.trim().split(/\s+/)}),
        commandFrom:from,commandTo:range.to,optionsFrom:options?.from??null,optionsTo:options?.to??null};
    }
    if(headings.has(name)||profile?.xe&&(name==='part'||name==='subparagraph'))
      return {type:'heading',level:headings.get(name)??(name==='part'?-1:5),starred:end!==optionAt,...range};
    if(profile?.xe&&!profile.parsed?.commands.has(name)){
      if(textWrappers.has(name))
        return {type:'raw',from,to:range.to,args:[body],profile};
      if(name==='fcolorbox'){
        const fill=argument(s,range.to),text=fill&&argument(s,fill.to+1);
        if(text)return {type:'raw',from,to:text.to+1,args:[text],profile};
      }
      if(['textcolor','colorbox','foreignlanguage','hyperlink','hypertarget','texorpdfstring','parbox'].includes(name)){
        const next=argument(s,range.to);
        if(next&&(options||!['textcolor','colorbox'].includes(name)||!namedColors.has(s.slice(body.from,body.to).trim())))
          return {type:'raw',from,to:next.to+1,args:[name==='texorpdfstring'?body:next],profile};
      }
    }
    if(name==='caption'||name==='label'||name==='cline')return {type:'command',name,...range};
    if(!options&&end===optionAt){
      if(name==='textcolor'||name==='colorbox'){
        const color=s.slice(body.from,body.to).trim();
        const label=argument(s,range.to);
        if(label&&namedColors.has(color))
          return {type:'mark',mark:(name==='textcolor'?'color:':'background:')+color,from,to:label.to+1,bodyFrom:label.from,bodyTo:label.to};
      }
      const styled=styleToken(name,range,profile);
      if(styled)return styled;
      if(name==='ensuremath')return {type:'math',display:false,...range};
    }
  }
  // An unknown invocation owns its groups. Never promote commands nested in
  // one of these groups to an independently writable block.
  const to=body?body.to+1:at;
  // Known citations can have repeated groups or parenthesized notes.
  // A bracket after their last argument belongs to the following prose.
  const following=s[skipTrivia(s,to)];
  if(following==='['||following==='('){
    const ref=readReference(s,from);
    if((ref?.kind==='ref'||ref?.kind==='cite')&&ref.end>=to&&s[skipTrivia(s,ref.end)]!=='{')
      return raw(from,ref.end);
  }
  return opaqueCall(s,from,to);
}

function opaqueCall(s,from,to){
  while(true){
    const i=skipTrivia(s,to);
    if(s[i]!=='{'&&s[i]!=='[')break;
    const next=groupEnd(s,i);
    if(next<0)break;
    to=next;
  }
  return raw(from,to);
}

// The shared lexer gives a compact \begin{document} a single token. In
// \begin % comment followed by {document}, TeX still reads the same argument,
// but the lexer reports the control word separately. Keep both offsets.
function documentArgument(s,at){
  const start=skipTrivia(s,at);
  if(s.startsWith('{document}',start))return start+'{document}'.length;
}
function preambleEnd(source){
  if(!source.includes('{document}'))return -1;
  for(const token of staticCommands(source,{environments:true})){
    if(token.value==='\\begin{document}'||token.value==='\\begin'&&documentArgument(source,token.end))return token.index;
    if(token.value==='\\endinput')return -1;
  }
  // A literal reader sees \href or \url before the command iterator can
  // skip \let's operands. Retry discovery with just those names hidden.
  if(source.includes('\\let')){
    const masked=source.replace(/\\let\b\s*\\[A-Za-z@]+\s*=?\s*\\[A-Za-z@]+/g,
      pair=>pair.replace(/\\(?:href|url)\b/g,name=>'\\'+'x'.repeat(name.length-1)));
    if(masked!==source)return preambleEnd(masked);
  }
  return -1;
}

// Package and definition readers stop at the first literal document. Before
// the verified opener, only a sample exposed by enabling \iffalse is known
// to be inactive. Blank its balanced range in the reader's view, preserving
// all offsets for package insertions. Never resolve arbitrary conditions.
function declarationPreamble(source){
  if(!source.includes('\\iffalse')||!source.includes('\\begin{document}'))return source;
  const branchValue=name=>name==='\\iffalse'?true:undefined;
  let result=source;
  for(const token of staticCommands(source,{environments:true,branchValue})){
    if(token.value!=='\\begin{document}')continue;
    let depth=0;
    for(const t of sourceStructure(source.slice(token.index))){
      if(t.kind==='begin')depth++;
      if(t.kind!=='end'||--depth!==0)continue;
      const end=token.index+t.end;
      result=result.slice(0,token.index)+source.slice(token.index,end).replace(/[^\r\n]/g,' ')+source.slice(end);
      break;
    }
  }
  return result;
}


export function gridStyle(source,profile){
  const parts=tableStyleParts(source);
  if(parts&&profile?.shadowed?.size){
    for(const token of source.slice(0,parts.from).matchAll(/\\([A-Za-z@]+)/g))
      if(profile.shadowed.has(token[1]))return;
  }
  return parts;
}

// A styled grid still has a single editable tabular. Resolve only complete,
// known JS table wrappers, preserving absolute offsets into the original file.
export const continuationScope='{\\def\\LTcaptype{}\\stepcounter{LT@tables}';
function styledGrid(s,from,to,profile){
  if(s.startsWith(continuationScope+'\\begin{longtable}',from)&&s.endsWith('\\end{longtable}}',to)){
    const [env,other]=scan(s,from+continuationScope.length,to-1,profile,false);
    if(!other&&env?.name==='longtable'&&env.closed&&env.to===to-1)
      return {...env,from,to,scoped:true};
  }
  const parts=gridStyle(s.slice(from,to),profile);
  if(!parts?.layers.size)return;
  const [env,other]=scan(s,from+parts.from,from+parts.to,profile,false);
  if(!other&&env?.type==='environment'&&env.name==='tabular'&&env.closed&&env.to===from+parts.to)
    return {...env,from,to,tableAttrs:parts.attrs};
}

function scan(s,start=0,end=s.length,profile,allowTableStyles=true){
  const pattern=/\\(begin|end)[ \t]*\{([^{}\r\n]+)\}|\\([A-Za-z@]+|[\s\S])|%[^\r\n]*(?:\r\n?|\n)?[ \t]*|\$\$|\$|[{}&~]|[ \t\r\n]+|[^\\%$\s{}&~]+|./gu;
  const root={tokens:[]},stack=[root];
  let match;
  pattern.lastIndex=start;
  while(pattern.lastIndex<end&&(match=pattern.exec(s))){
    let [value,env,name,cmd]=match;
    const from=match.index;
    let to=pattern.lastIndex;
    const parent=stack.at(-1);
    if(cmd==='begin'&&parent===root||cmd==='end'&&parent.name==='document'){
      const close=documentArgument(s,to);
      if(close&&close<=end){
        env=cmd;name='document';to=pattern.lastIndex=close;
      }
    }
    let token;
    const spacing=cmd==='renewcommand'&&['table','table*'].includes(parent.name)&&!profile?.shadowed?.has(cmd)&&
      /^\s*\{\s*\\arraystretch\s*\}\s*\{\s*(?:\d+(?:\.\d*)?|\.\d+)\s*\}/.exec(s.slice(to,end));
    if(spacing)token={type:'command',name:'arraystretch',from,to:to+spacing[0].length};
    else if(cmd==='tableofcontents'&&!profile?.shadowed?.has(cmd))token={type:'opaque',from,to};
    else if(env==='begin'){
      const custom=!profile?.xe&&profile?.literalNames?.has(name);
      const close=literalEnvironmentClose(s,name,to,false,custom?profile.literalNames:undefined);
      if(close)token={type:'opaque',from,to:close.end};
      else{
        const option=['figure','figure*','table','table*','tabular','tabularx','itemize','enumerate'].includes(name)||profile?.xe&&name==='description'?argument(s,to,'['):null;
        const open={type:'environment',name,from,to:end,bodyFrom:option?option.to+1:to,bodyTo:end,tokens:[]};
        if(name==='document'&&stack.length===1){
          open.declarationPreamble=declarationPreamble(s.slice(0,from));
          profile=declarations(open.declarationPreamble,profile?.xe);
          if(!profile.xe&&/\\(?:make|new|renew)index\b/.test(open.declarationPreamble))
            profile={...profile,declarationPreamble:open.declarationPreamble};
        }else if(profile?.xe){
          const first=proseStart(s,to,name,profile);
          if(first!=null&&first<=end){open.bodyFrom=first;open.prose=true;}
        }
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
      if(profile?.xe&&name==='math'&&!profile.parsed?.definitions.has(name)){
        parent.type='math';
        parent.display=false;
        parent.macros=profile.macros;
      }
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
      if(s.startsWith('{\\setlength{\\fboxrule}',from))token=wrappedPicture(s,from,profile);
      token??=close<0?raw(from,end):{type:'group',from,to:close};
      if(close===from+3&&s[from+1]==='*')token={type:'literal',from,to:close,text:'*'};
      else if(close>0){
        if(profile?.xe&&allowTableStyles&&close<=end)
          token=styledGrid(s,from,close,profile)??token;
        if(token.type==='group'){
          if(!profile?.xe&&/^\{\\(?:fbox|colorbox|vspace\*?|linespread|raggedright|raggedleft|centering|justifying)\b/.test(s.slice(from,from+20)))
            token.profile=profile;
          else token=fontGroup(s,from,close,profile)??token;
        }
      }
      if(profile?.xe&&close>0&&token.type==='group'&&s[from+1]==='\\'){
        const inner=unwrapParagraphWrappers(s.slice(from,close));
        if(inner.text&&Object.keys(inner.attrs).length){
          token.paragraph={...inner,profile};
        }
      }
      if(profile?.xe&&close>0&&token.type==='group'&&!token.paragraph){
        const change=/^\{\\([a-zA-Z]+)(?:[ \t\r\n]+|\{\})/.exec(s.slice(from,close));
        const command=change?.[1];
        const mark=switches.get(command)??(sizes.has(command)?'size-command:'+command:null);
        if(mark&&!profile.shadowed?.has(command))
          token={type:'mark',mark,from,to:close,bodyFrom:from+change[0].length,bodyTo:close-1};
      }
    }else if(value[0]==='$'||cmd==='('||cmd==='['){
      const span=mathSpan(s,from,value);
      token=span?{type:'math',display:value==='$$'||cmd==='[',from,to:span.end,
        bodyFrom:to,bodyTo:span.end-value.length}:raw(from,end);
    }else if(cmd==='endhead'&&parent.name==='longtable'&&profile?.xe&&!profile.shadowed?.has(cmd)){
      token={type:'command',name:cmd,from,to};
    }else if(cmd==='scalebox'&&profile?.xe&&allowTableStyles){
      const scale=argument(s,to),body=scale&&argument(s,scale.to+1);
      if(body&&body.to<end)token=styledGrid(s,from,body.to+1,profile);
      token??=command(s,from,to,cmd,profile);
    }else if(cmd){
      if(!profile?.xe&&['reflectbox','scalebox','fbox','colorbox','fcolorbox'].includes(cmd))
        token=wrappedPicture(s,from,profile);
      token??=command(s,from,to,cmd,profile);
    }
    else if(value==='&')token={type:'amp',from,to};
    else if(value==='}')token=raw(from,to);
    else if(value==='~')token={type:'literal',from,to,text:'\u00a0'};
    else if(/^[ \t\r\n]/.test(value)){
      const blank=/(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n?|\n)/.test(value);
      // Keep the source boundary before trailing CRLF. The space
      // terminating a control word contributes no printed glyph.
      const previous=parent.tokens.at(-1);
      if(!blank&&previous?.type==='literal'&&/[A-Za-z]/.test(s[from-1]))continue;
      token={type:blank?'blank':'space',from,to};
    }else token={type:'plain',from,to};
    if(!profile?.xe&&(value==='{'||cmd==='scalebox')&&token.to<=end&&
        (!parent.name||['document','table','table*','center'].includes(parent.name))){
      // The desktop serializer scopes table styles in ordinary TeX groups.
      // Reuse its validated wrapper boundaries, keeping every cell offset
      // tied to the original manuscript and the outer float intact.
      const spelling=s.slice(from,token.to);
      const parts=tableStyleParts(spelling);
      if(parts?.layers.size){
        const [grid]=scan(s,from+parts.from,from+parts.to,profile);
        if(grid?.name==='tabular'&&grid.closed&&grid.to===from+parts.to)
          token={...grid,gridFrom:grid.from,gridTo:grid.to,from,to:token.to,tableStyle:parts.attrs};
      }
    }
    if(token.to>end)token=raw(from,end);
    if(profile?.xe&&token.type==='command'&&token.name==='label')token.type='comment';
    if(token.type==='raw'&&cmd&&profile?.shadowed?.has(cmd))token.shadowed=true;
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
      if(token.writeMark||type==='command'&&token.name==='label'&&referenceAt(s,atom)?.kind==='label')
        atom.writeMark=true;
      if(token.shadowed)atom.shadowed=true;
      if(token.nullary||type==='prefix'||type==='command'&&token.name==='centering')atom.nullary=true;
      if(token.args&&(token.profile.nesting??0)<12){
        const profile={...token.profile,nesting:(token.profile.nesting??0)+1};
        atom.arguments=token.args.map(({from,to})=>{
          const children=scan(s,from,to,profile);
          return {from,to,argument:true,...editable(s,children,from)};
        });
      }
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

function list(s,env,depth=0,enumerates=0,itemizes=0){
  if(!env.closed||depth>3)return;
  const {tokens,from,to,bodyFrom,bodyTo,name}=env,items=[];
  const ordered=name==='enumerate';
  const group={from,to,bodyFrom,bodyTo,name,options:name==='description'||bodyFrom>from+8+name.length};
  let first=-1,ordinal=0;
  function finish(end){
    const item=tokens[first],nested=[];
    const content=tokens.slice(first+1,end);
    while(content.length){
      const tail=content.at(-1);
      if(trivia(tail)){content.pop();continue;}
      if(tail.type!=='environment'||!['enumerate','itemize'].includes(tail.name)&&!(tail.profile?.xe&&tail.name==='description'))break;
      const child=list(s,tail,depth+1,enumerates+Number(ordered),itemizes+Number(name==='itemize'));
      if(!child)break;
      nested.unshift(child);content.pop();
    }
    const emptyAt=item.to+(/^[ \t]*/.exec(s.slice(item.to,tokens[end]?.from??bodyTo))[0].length);
    const body=editable(s,content,emptyAt),last=body.emptyTo??body.bodyTo;
    const label=item.option?s.slice(item.option.from,item.option.to):name==='description'?'':undefined;
    items.push({from:item.from,to:last,...body,group,depth,markerDepth:ordered?enumerates:itemizes,ordered,label,custom:label!=null,
      treeTo:nested.at(-1)?.to??last,ordinal:label==null?++ordinal:ordinal});
    for(const sub of nested)items.push(...sub.items);
  }
  for(const [i,t] of tokens.entries()){
    if(t.type==='command'&&t.name==='item'){
      if(first>=0)finish(i);
      first=i;
    }else if(first<0&&!trivia(t)){
      const format=name!=='description'&&!t.shadowed&&readLabelDefinition(s.slice(t.from,t.to),ordered,ordered?enumerates:itemizes);
      if(format&&!group.format){group.format=format;group.formatFrom=t.from;continue;}
      const source=s.slice(t.from,t.to);
      if(env.profile?.xe&&!t.shadowed&&/^\\(?:setlength|addtolength)\s*\{\\(?:itemsep|parsep|topsep|partopsep)\}\s*\{[^{}]+\}$/.test(source)){
        group.options=true;
        continue;
      }
      const start=ordered&&!t.shadowed&&/^\\setcounter\s*\{(enum\w+)\}\s*\{\s*(\d+)\s*\}$/.exec(source);
      if(!start||start[1]!==['enumi','enumii','enumiii','enumiv'][enumerates])return;
      ordinal=Number(start[2]);group.options=true;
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

// Spanning cells must start with TeX's alignment primitive. The
// observation belongs in the text argument, never before \multicolumn.
function spanCell(s,content,profile){
  if(content.runs.length!==1||content.runs[0].type!=='raw'||content.runs[0].shadowed)return;
  const match=/^\\(multicolumn|multirow)/.exec(s.slice(content.bodyFrom,content.bodyTo));
  if(!match||profile?.shadowed?.has(match[1]))return;
  const mandatory=at=>{
    const option=match[1]==='multirow'&&argument(s,at,'[');
    return argument(s,option?option.to+1:at);
  };
  const n=mandatory(content.bodyFrom+match[0].length);
  const align=n&&mandatory(n.to+1);
  const text=align&&mandatory(align.to+1);
  if(!text||text.to+1!==content.bodyTo)return;
  const count=s.slice(n.from,n.to).trim(),multi=match[1]==='multicolumn';
  if(!(multi?/^[1-9]\d*$/:/^-?\d+(?:\.\d+)?$/).test(count)||!Number(count))return;
  const columns=multi?Number(count):1;
  if(!profile?.xe&&!multi&&(!/^[1-9]\d*$/.test(count)||s.slice(align.from,align.to)!=='*'))return;
  const body=editable(s,scan(s,text.from,text.to,profile),text.from);
  const span=multi?{columns,stackable:/^\s*\|?\s*[lcr]\s*\|?\s*$/.test(s.slice(align.from,align.to))}:
    {columns,rowspan:Number(count)};
  // A legal rectangular span puts \multirow inside \multicolumn.
  // Preserve both declarations while exposing only the innermost payload.
  if(multi&&s.startsWith('\\multirow',body.bodyFrom)){
    const inner=spanCell(s,body,profile);
    if(inner)return {...inner,...span};
  }
  return {...(stackCell(s,body,profile)??body),...span};
}

function table(s,env){
  // These arguments belong to the alignment, not to the first editable
  // cell. A delimiter and the following text can share one plain token.
  const tokens=[];
  let consumed=0;
  for(let token of env.tokens){
    if(token.to<=consumed)continue;
    if(token.from<consumed){
      if(token.type!=='plain')return;
      token={...token,from:consumed};
    }
    if(token.type==='command'&&!token.option){
      const rule=['toprule','midrule','bottomrule'].includes(token.name);
      const rowEnd=token.name==='\\'||token.name==='tabularnewline';
      const star=rowEnd&&s[token.to-1]!=='*'?skipTrivia(s,token.to):-1;
      if(rule||s[star]==='*'){
        const end=rule?token.to:star+1;
        const option=argument(s,end,'[');
        consumed=option?option.to+1:end;
        if(consumed>env.bodyTo)return;
        token={...token,to:consumed,option,starred:!rule};
      }
    }else if(token.type==='group'&&s.slice(token.from,token.to)==='{*}'){
      token={...token,type:'literal',text:'*'};
    }
    tokens.push(token);
  }
  let index=tokens.findIndex(t=>!trivia(t));
  if((env.name==='tabularx'||env.name==='tabular*')&&tokens[index]?.type==='group'){
    index=tokens.findIndex((t,i)=>i>index&&!trivia(t));
    const position=tokens[index];
    if(position?.type==='plain'&&/^\[[tbc]\]$/.test(s.slice(position.from,position.to)))
      index=tokens.findIndex((t,i)=>i>index&&!trivia(t));
  }
  const spec=tokens[index];
  if(spec?.type!=='group')return;
  const columnFrom=spec.from+1,columnTo=spec.to-1;
  const columns=s.slice(columnFrom,columnTo);
  const align=[],columnRanges=[],paragraphColumns=[];
  // Only rectangular grids with simple separators permit structural edits.
  let fixedGrid=false,singleSpans=false,headerOverride=false;
  for(let i=columnFrom;i<columnTo;){
    if(env.profile?.xe&&s[i]==='%'){
      i=skipTrivia(s,i);
      fixedGrid=true;
      continue;
    }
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
    paragraphColumns.push((env.profile?.xe?'pmbX':'pX').includes(name));
  }
  if(!align.length)return;
  const gridBars=columnRanges.every(({from},j)=>
    s.slice(columnRanges[j-1]?.to??columnFrom,from).trim()==='|')&&
    s.slice(columnRanges.at(-1).to,columnTo).trim()==='|';
  const rows=[],rowRanges=[],rules=[],dividers=[];
  let cells=[],column=0,start=index+1,cellFrom=spec.to,wordEnd,hasCline=false,head;
  for(let i=start;i<=tokens.length;i++){
    const token=tokens[i];
    if(token?.name==='endhead'){
      if(head||cells.length||i!==start||rows.length!==1)return;
      head={from:token.from,to:token.to};
      cellFrom=wordEnd=token.to;
      start++;
      continue;
    }
    if(!cells.length&&i===start&&token&&
      (trivia(token)||token.type==='command'&&['hline','toprule','midrule','bottomrule','cline','addlinespace','noalign'].includes(token.name))){
      if(token.name==='cline')hasCline=true;
      else if(token.name==='noalign')fixedGrid=true;
      else if(token.type==='command'){
        if(token.name!=='addlinespace'){
          rules[rows.length]=token.name;
          (dividers[rows.length]??=[]).push({from:token.from,to:token.to});
        }
        if(!token.option)wordEnd=token.to;
      }
      // Keep indentation on the row. A freshly inserted row may consist
      // solely of spaces before the first ampersand.
      const spaces=trivia(token)?/[ \t]*$/.exec(s.slice(token.from,token.to))[0].length:0;
      cellFrom=token.to-spaces;
      start++;
      continue;
    }
    const amp=token?.type==='amp';
    if(token&&!amp&&!(token.type==='command'&&['\\','tabularnewline','cr'].includes(token.name)))continue;
    if(!token&&i===start&&!cells.length)break;
    const to=token?.from??env.bodyTo;
    const content=editable(s,tokens.slice(start,i),cellFrom);
    const cell={from:cellFrom,to,...(spanCell(s,content,env.profile)??stackCell(s,content,env.profile)??content)};
    // This is the logical column, including all preceding spans. A
    // multicolumn owns a private template instead of the outer one.
    const spec=columnRanges[column];
    cell.stackable??=!!spec&&spec.to===spec.from+1&&'lcr'.includes(s[spec.from]);
    // The preceding control word is outside the cell's editable runs.
    if(cellFrom===wordEnd)cell.afterControl=true;
    if(paragraphColumns[column]&&!cell.columns&&cell.runs.length)cell.paragraphColumn=true;
    // Lua preserves \noalign as an opaque prefix rather than a divider.
    if(!column&&cell.runs[0]?.type==='raw'&&/^\\noalign(?![A-Za-z@])/.test(s.slice(cell.bodyFrom,cell.bodyTo)))fixedGrid=true;
    cells.push(cell);
    // A split keeps the first cell's original one-column alignment.
    // The row count and payloads remain editable, but column edits still
    // cannot rewrite that separate alignment declaration.
    if(cell.columns===1&&!rows.length&&env.profile?.xe)headerOverride=true;
    else if(cell.columns===1&&!cell.rowspan&&!env.profile?.xe)singleSpans=true;
    else if(cell.columns)fixedGrid=true;
    column+=cell.columns??1;
    if(!amp){
      if(column>align.length||column!==align.length&&!env.profile?.xe)return;
      if(column<align.length||token?.name==='cr')fixedGrid=true;
      column=0;
      rows.push(cells);
      const end=token?.to??to;
      // Insert subsequent rows after any comment on this row's closing line.
      const comment=token&&/^[ \t]*%[^\r\n]*/.exec(s.slice(end,env.bodyTo));
      rowRanges.push({from:cells[0].from,to:end,commentTo:end+(comment?.[0].length??0),bodyFrom:cells[0].from,bodyTo:to});
      if((token?.name==='tabularnewline'||token?.name==='cr')&&!token.option&&!token.starred)wordEnd=token.to;
      cells=[];
    }
    start=i+1;
    cellFrom=token?.to;
  }
  if(!rows.length||env.name==='longtable'&&(!head||rows.length<2||fixedGrid||headerOverride))return;
  if(!env.profile?.xe&&fixedGrid){
    // Only an empty slot at the same physical column belongs to a vertical
    // span. A malformed or conflicting span must not hide another cell.
    for(const [i,row] of rows.entries()){
      let column=0;
      for(const cell of row){
        if(cell.rowspan>1){
          if(i+cell.rowspan>rows.length)return;
          for(let k=i+1;k<i+cell.rowspan;k++){
            const slot=rows[k][column];
            if(rows[k].length!==align.length||slot.columns||slot.covered||slot.runs.length)return;
            slot.covered=true;
          }
        }
        column+=cell.columns??1;
      }
    }
  }
  return {type:'table',from:env.from,to:env.to,bodyFrom:spec.to,bodyTo:env.bodyTo,
    gridFrom:env.gridFrom??env.from,gridTo:env.gridTo??env.to,
    styleFrom:env.from,styleTo:env.to,tableStyle:env.tableStyle,
    rows,rowRanges,hasCline,gridBars,columns,columnFrom,columnTo,columnRanges,align,rules,dividers,
    ...(env.profile?.xe&&env.name==='tabular'?{tableRange:{from:env.from,to:env.to},tableAttrs:env.tableAttrs}:{}),
    ...(head?{fixedGrid:true,continuation:{head,scoped:!!env.scoped}}:fixedGrid?{fixedGrid:true}:headerOverride?{fixedGrid:true,headerOverride:true}:singleSpans?{fixedGrid:true,regularSpans:true}:{}),stretch:env.name==='tabularx'};
}

function captionPart(s,token){
  const children=scan(s,token.bodyFrom,token.bodyTo,token.profile);
  return {type:'caption',from:token.from,to:token.to,...editable(s,children,token.bodyFrom)};
}

// Keep the native image and its caption individually addressable, without
// mapping the wrapping arguments or a generated figure number as prose.
function pictureParts(source,env){
  if(!env.closed||env.profile?.captured?.has(env.name)||env.profile?.shadowed?.has('includegraphics'))return;
  const wrap=env.name==='wrapfigure';
  if(!wrap&&!(env.name==='figure'||env.name==='figure*'))return;
  const children=env.tokens.filter(t=>t.type==='environment'&&t.name==='subfigure');
  if(!wrap&&!children.length)return;
  const raw=source.slice(env.from,env.to);
  const image=parseImageBlock(raw);
  if(wrap?!image?.attrs.wrap:image?.type!=='subfigures'||image.content.length!==children.length)return;
  const ranges=rasterDrawingRanges(raw,image);
  if(ranges.length!==(wrap?1:children.length))return;
  const parts=[];
  for(const [i,range] of ranges.entries()){
    const group=wrap?env:children[i];
    if(!group.closed||group.profile?.captured?.has(group.name))return;
    const token=group.tokens.find(t=>t.type==='image'&&t.from===env.from+range.from&&t.to===env.from+range.to);
    if(!token)return;
    const cap=group.tokens.find(t=>t.type==='command'&&t.name==='caption');
    const caption=cap&&captionPart(source,cap);
    if(wrap)return [{...token,from:env.from,to:env.to,wrap:true,caption}];
    parts.push({...token,subfigure:{from:group.from,to:group.to,groupFrom:env.from,groupTo:env.to,index:i,count:children.length}});
    if(caption)parts.push(caption);
  }
  const caption=env.tokens.find(t=>t.type==='command'&&t.name==='caption');
  if(caption)parts.push(captionPart(source,caption));
  return parts.sort((a,b)=>a.from-b.from);
}

// These adapters own their delimiters, spans and option syntax. Import
// only exact cell intervals. Native ink still decides which are writable.
function packageGrid(s,env){
  const {name,from,to,profile}=env;
  const tblr=name==='tblr',owner=tblr?'tabularray':'nicematrix';
  const defs=profile?.parsed;
  if(!profile?.xe||defs?.definitions?.has(name)||!defs?.packages.some(p=>p.name===owner))return;
  const src=s.slice(from,to),grid=tblr?parseTblr(src):niceTable(src,defs);
  if(!grid?.rows?.length||grid.unsupported?.length||!grid.columns)return;
  const rows=[];
  let last=from;
  for(const row of grid.rows){
    if(!row.length)return;
    const cells=[];
    for(const cell of row){
      const start=from+cell.from,end=from+cell.to;
      if(start<last||end<start||end>to||cell.text!==s.slice(start,end)||cell.nested||cell.math)return;
      const body=editable(s,scan(s,start,end,profile),start);
      if(body.bodyTo>end)return;
      cells.push({from:start,to:end,...body,...(cell.attrs.colspan>1||cell.attrs.rowspan>1?
        {columns:cell.attrs.colspan,rowspan:cell.attrs.rowspan}:{})});
      last=end;
    }
    rows.push(cells);
  }
  return {type:'table',from,to,bodyFrom:rows[0][0].from,bodyTo:last,
    family:name,gridFrom:from,gridTo:to,rows,columns:grid.columns,align:[...grid.columns],rules:[],fixedGrid:true};

}


// The figure owns its separators and optional main caption. Only individual
// child boxes get selection targets, never editable text in the gaps.
function subfigures(s,env,depth){
  const pictures=[];
  let canSplit=env.name==='figure'&&s.slice(env.from,env.bodyFrom)==='\\begin{figure}';
  for(const part of env.tokens){
    if(part.type==='comment'||part.name==='caption'||part.name==='label'){
      canSplit=false;continue;
    }
    if(trivia(part)||part.name==='centering'||/^\\(?:hfill|quad|qquad)\s*$/.test(s.slice(part.from,part.to)))continue;
    if(part.type!=='environment'||part.name!=='subfigure'||!part.closed||part.profile?.captured?.has(part.name))return;
    const pos=argument(s,part.bodyFrom,'[');
    if(pos&&!/^[ctb]$/.test(s.slice(pos.from,pos.to)))return;
    const width=argument(s,pos?pos.to+1:part.bodyFrom);
    if(!width||!/^(?:(?:\d+(?:\.\d+)?|\.\d+)?\\(?:textwidth|linewidth|columnwidth)|(?:\d+(?:\.\d+)?|\.\d+)(?:cm|mm|pt|in))$/.test(s.slice(width.from,width.to)))return;
    const tokens=part.tokens.filter(t=>t.to>width.to+1);
    const node=environment(s,{...part,name:'figure',bodyFrom:width.to+1,tokens},depth+1);
    if(node?.type!=='image')return;
    const labels=tokens.filter(t=>t.name==='label');
    if(labels.length>1)return;
    pictures.push({...node,groupFrom:env.from,groupTo:env.to,subWidthFrom:width.from,subWidthTo:width.to,
      width:s.slice(width.from,width.to),subPosition:pos,subLabel:labels[0],subEnd:part.bodyTo});
  }
  if(pictures.length)return {type:'subfigures',from:env.from,to:env.to,pictures,canSplit};
}

function environment(s,env,depth=0){
  if(!env.closed||depth>4||env.profile?.captured?.has(env.name))return;
  if(!env.profile?.xe&&(env.name==='figure'||env.name==='figure*')&&env.tokens.some(t=>t.name==='subfigure'))
    return subfigures(s,env,depth);
  if(['flushleft','flushright','quote','center'].includes(env.name)&&
      env.tokens.every(t=>['mark','plain','strut','math','space','literal','comment'].includes(t.type)||
          t.type==='command'&&t.name==='\\')){
    return {type:'paragraph',wrapper:env.name,from:env.from,to:env.to,...editable(s,env.tokens,env.bodyFrom)};
  }
  switch(env.name){
    case 'itemize':case 'enumerate':case 'description':return list(s,env);
    case 'longtable':
      if(!env.profile?.xe||env.profile.parsed?.definitions.has('longtable')||
        env.tokens.some(t=>!trivia(t)&&/^\\(?:endfirsthead|endfoot|endlastfoot|caption|kill)\b/.test(s.slice(t.from,t.to))))return;
      return table(s,env);
    case 'tblr':case 'NiceTabular':case 'NiceTabularX':return packageGrid(s,env);
    case 'tabular':case 'tabularx':return table(s,env);
    case 'tabular*':return env.profile?.xe?table(s,env):undefined;
    case 'displaymath':case 'equation':case 'equation*':{
      const node={type:'math',display:true,macros:env.profile?.macros,from:env.from,to:env.to,bodyFrom:env.bodyFrom,bodyTo:env.bodyTo};
      // Keep a simple edge label outside the MathLive replacement range.
      if(env.name==='equation'){
        const edge=t=>t.name==='label'||!trivia(t);
        const first=env.tokens.find(edge);
        const label=first?.name==='label'?first:env.tokens.findLast(edge);
        if(label?.name==='label'){
          const ref=referenceAt(s,{...label,type:'raw'});
          if(ref){
            node.equationLabel={from:label.from,to:label.to,key:ref.args[0]};
            if(first===label)node.bodyFrom=label.to+s.slice(label.to,node.bodyTo).match(/^\s*/)[0].length;
            else node.bodyTo=node.bodyFrom+s.slice(node.bodyFrom,label.from).trimEnd().length;
          }
        }
      }
      if(env.profile?.xe){
        const metadata=t=>t.name==='label'||t.type==='raw'&&/^\\(?:tag|notag|nonumber)(?![a-zA-Z])/.test(s.slice(t.from,t.to));
        const body=env.tokens.filter(t=>!trivia(t)&&!metadata(t));
        // A single MathLive edit cannot safely replace a disjoint expression.
        if(env.tokens.some(t=>metadata(t)&&(!body.length||t.from>body[0].from&&t.to<body.at(-1).to)))return;
        if(body.length){
          node.bodyFrom=body[0].from;
          node.bodyTo=body.at(-1).to;
        }
      }
      return node;
    }
    case 'figure':case 'figure*':case 'wrapfigure':case 'table':case 'table*':case 'center':case 'flushleft':case 'flushright':{
      let object,caption,wrapSide,wrapWidth;
      let start=env.bodyFrom;
      if(env.name==='wrapfigure'){
        const lines=argument(s,start,'[');
        const side=argument(s,lines?lines.to+1:start);
        if(!side||!/^[rlioRLIO]$/.test(s.slice(side.from,side.to)))return;
        wrapSide=s[side.from].toLowerCase();
        const overhang=argument(s,side.to+1,'[');
        wrapWidth=argument(s,(overhang??side).to+1);
        if(!wrapWidth)return;
        start=wrapWidth.to+1;
      }
      for(const token of env.tokens){
        if(token.to<=start)continue;
        if(token.from<start)return;
        if(trivia(token)||token.type==='command'&&['label','centering'].includes(token.name))continue;
        if(!env.name.startsWith('table')&&/^\\ragged(?:left|right)\s*$/.test(s.slice(token.from,token.to)))continue;
        if(env.profile?.xe&&token.type==='prefix'&&(sizes.has(token.name)||['raggedright','raggedleft'].includes(token.name)))continue;
        if(env.name.startsWith('table')&&!object&&token.name==='arraystretch')continue;
        if(token.type==='command'&&token.name==='caption'&&!caption){
          caption=captionPart(s,token);
          continue;
        }
        if(object)return;
        object=token.type==='environment'?environment(s,token,depth+1):token;
        if(!object||!['image','table'].includes(object.type))return;
      }
      if(!object||env.name!=='center'&&object.type!==(env.name.startsWith('table')?'table':'image'))return;
      return {...object,from:env.from,to:env.to,caption,...(wrapSide&&{wrapSide,wrapWidth})};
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
  if(block?.type!=='paragraph'||block.paragraphAttrs||block.wrapper||block.container||block.argument||block.from===block.to||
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
    if(b.container)return;
    if(b.type==='paragraph'&&!b.paragraphAttrs&&!b.wrapper&&!b.indentation&&!b.emptyTo&&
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
export function projectProfile(entrySource,xe=false){
  const end=preambleEnd(entrySource);
  if(end<0)return;
  const preamble=entrySource.slice(0,end);
  const view=declarationPreamble(preamble);
  const loaded=new Set(packageDeclarations(view).filter(p=>p.scope==='document').map(p=>p.name));
  return {...declarations(view,xe),loaded,preamble,declarationPreamble:view};
}

export function parse(source,{xe=false,inherited}={}){
  // An inactive preamble can contain a complete sample. Package edits
  // must use the very same verified opening as body and chapter edits.
  const start=preambleEnd(source);
  const tokens=scan(source,Math.max(0,start),source.length,inherited??(xe?{xe:true}:undefined));
  const document=tokens.find(t=>t.type==='environment'&&t.name==='document'&&t.from===start);
  const from=document?.bodyFrom??0;
  let to=document?.bodyTo??source.length,body=document?.tokens??tokens;
  // While a source edit leaves a formula or environment open, keep a
  // standalone document terminator outside its writable range.
  if(document&&!document.closed){
    const closer=/^[ \t]*\\end\b/gm;
    closer.lastIndex=from;
    for(let marker;marker=closer.exec(source);){
      const close=documentArgument(source,closer.lastIndex);
      if(!close||!/^[ \t]*(?:%[^\r\n]*)?(?:[\r\n]|$)/.test(source.slice(close)))continue;
      to=source.indexOf('\\end',marker.index);
      body=scan(source,from,to,document.profile);
      break;
    }
  }
  const blocks=paragraphs(source,body,xe,document?.profile??inherited);
  // A dynamic or incomplete opener can leave the class and some apparent
  // prose in one paragraph. A frame around it would capture the preamble.
  if(!document&&source.includes('\\documentclass')){
    for(const t of staticCommands(source)){
      if(t.value!=='\\documentclass')continue;
      const i=blocks.findIndex(b=>b.from<=t.index&&t.index<b.to);
      if(i>=0)blocks[i]=raw(blocks[i].from,blocks[i].to);
      break;
    }
  }
  if(!blocks.length)blocks.push({type:'paragraph',from:to,to,bodyFrom:to,bodyTo:to,runs:[]});
  const sizes=(document?document.profile:inherited)?.sizes??fragmentSizes;
  return {from,to,blocks,sizes,...(document?{declarationPreamble:document.declarationPreamble}:inherited?{inherited}:{})};
}

// AMS alignments own their separators, tags, labels and row spacing.
// A field owns only its original expression. Groups, nested matrices
// and command arguments were already delimited by the source scanner.
function equationFields(s,env,parent){
  if(!env.closed||env.profile?.captured?.has(env.name))return;
  const lua=!env.profile?.xe;
  if(lua&&(!env.profile||!/^(?:align|alignat|flalign|gather|multline)\*?$/.test(env.name)||
      env.profile.declaredEnvironments?.has(env.name)||env.profile.shadowed?.has(env.name)))return;
  const container={name:env.name,from:env.from,to:env.to,parent};
  if(/^equation\*?$/.test(env.name)){
    const body=env.tokens.filter(t=>!trivia(t));
    if(body.length===1&&body[0].type==='environment'&&body[0].name==='split')
      return equationFields(s,body[0],container);
    return;
  }
  if(!/^(?:align|flalign|x{0,2}alignat|gather|multline|eqnarray)\*?$/.test(env.name)&&
     !(env.name==='split'&&/^equation\*?$/.test(parent?.name)))return;
  const cells=[];
  let start,end,arity=env.name.includes('alignat'),row=0,column=0,amsGuard;
  const flush=()=>{
    if(start!=null)cells.push({type:'math',display:true,aligned:true,container,macros:env.profile.macros,
      from:start,bodyFrom:start,to:end,bodyTo:end,...(lua?{amsRow:row,amsColumn:column,amsGuard}:{})});
    start=end=undefined;
  };
  for(const t of env.tokens){
    if(t.name==='label'){flush();amsGuard=undefined;continue;}
    if(trivia(t))continue;
    if(arity){
      if(t.type!=='group'||!/^\{\s*\d+\s*\}$/.test(s.slice(t.from,t.to)))return;
      arity=false;continue;
    }
    if(t.type==='amp'||t.type==='command'&&t.name==='\\'){
      flush();
      if(t.type==='amp'){column++;amsGuard=undefined;}
      else{
        row++;column=0;
        amsGuard=t.option?undefined:s[t.to-1]==='*'?'bracket':'break';
      }
      continue;
    }
    if(t.type==='raw'){
      const name=/^\\([A-Za-z]+)/.exec(s.slice(t.from,t.to))?.[1];
      if(['notag','nonumber','tag','displaybreak'].includes(name)){
        // Opaque text commands may have consumed additional groups. Never
        // count those as metadata without proving the exact argument end.
        if(lua){
          if(t.shadowed)return;
          const after=t.from+name.length+1;
          const arg=name==='tag'?argument(s,after+(s[after]==='*'?1:0)):
            name==='displaybreak'?argument(s,after,'['):null;
          if(name==='tag'&&!arg||t.to!==(arg?arg.to+1:after))return;
        }
        flush();
        amsGuard=name==='displaybreak'&&s[t.to-1]!==']'?'bracket':undefined;
        continue;
      }
      if(name==='intertext'||name==='shortintertext'){
        if(lua)return;
        flush();
        const body=argument(s,t.from+1+name.length);
        if(!body||body.to+1!==t.to)return;
        cells.push({type:'paragraph',from:t.from,to:t.to,container,argument:true,
          ...editable(s,scan(s,body.from,body.to,env.profile),body.from)});
        continue;
      }
    }
    start??=t.from;end=t.to;
  }
  flush();
  if(lua){
    // Keep a single native placement for the environment. A label in
    // the middle of an expression would give one cell two source ranges.
    if(!cells.length||cells.some((c,i)=>i&&c.amsRow===cells[i-1].amsRow&&c.amsColumn===cells[i-1].amsColumn||
        !alignmentExpression(s.slice(c.from,c.to))))return;
    return [{...raw(env.from,env.to),aligned:true,prose:cells}];
  }
  if(cells.length)return cells;
}

// Only recognize complete, reversibly spelled paragraph controls. An
// arbitrary group, user-defined wrapper or nested environment stays opaque.
function formattedParagraph(s,token){
  const {from,to,profile}=token;
  const source=s.slice(from,to);
  const {text,attrs,from:offset}=unwrapParagraphWrappers(source);
  if(!offset||wrapParagraph(text,attrs)!==source)return;
  const outer=source.slice(0,offset)+source.slice(offset+text.length);
  if(profile?.shadowed?.size&&[...outer.matchAll(/\\([a-zA-Z]+)/g)].some(m=>profile.shadowed.has(m[1])))return;
  const start=from+offset;
  const tokens=scan(s,start,start+text.length,profile);
  if(tokens.some(t=>['environment','blank','opaque','group','heading'].includes(t.type)||t.display))return;
  // The first editable glyph may follow comments. Only the TeX outside
  // these boundaries belongs to the formatting, including when splitting.
  return {type:'paragraph',from,to,paragraphAttrs:attrs,frameFrom:start,frameTo:start+text.length,
    ...editable(s,tokens,start)};
}

function decoratedPicture(source,from,to,profile){
  const text=source.slice(from,to);
  if(!/^(?:\\(?:reflectbox|scalebox|colorbox|fcolorbox|fbox)\b|\{\\setlength\{\\fboxrule\})/.test(text)||
      !text.includes('\\includegraphics')||[...text.matchAll(/\\([A-Za-z]+)/g)].some(([,name])=>profile?.shadowed?.has(name)))return;
  const picture=parseImageBlock(text);
  if(!picture||picture.attrs.imageSource!==text)return;
  const ranges=rasterDrawingRanges(text,picture);
  if(ranges.length!==1)return;
  const start=from+ranges[0].from,stop=from+ranges[0].to;
  const [token]=scan(source,start,stop,profile);
  if(token?.type==='image'&&token.to===stop)return {...token,from,to,decorated:true};
}

function paragraphs(source,body,xe,profile,container,depth=0){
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
    const picture=xe&&decoratedPicture(source,first.from,last.to,profile);
    const formatted=!xe&&first===last&&first.type==='group'&&formattedParagraph(source,first);
    if(formatted){
      if(indentation)formatted.indentation=indentation;
      blocks.push(formatted);
    }
    else if(picture)blocks.push(picture);
    else if(first===last&&first.paragraph){
      const {text,from,attrs,profile}=first.paragraph;
      const at=first.from+from,items=scan(source,at,at+text.length,profile);
      blocks.push({type:'paragraph',from:first.from,to:first.to,paragraphAttrs:attrs,
        frameFrom:at,frameTo:at+text.length,...editable(source,items,at)});
    }else if(first===last&&!first.args&&['image','raw'].includes(first.type)&&!referenceAt(source,first))blocks.push(first);
    else{
      const block={type:'paragraph',from:first.from,to:last.to,...editable(source,body.slice(start,end),first.from)};
      if(indentation)block.indentation=indentation;
      blocks.push(block);
    }
  }
  for(const [i,t] of body.entries()){
    if(t.type==='environment'||t.type==='opaque'||t.type==='heading'||t.type==='math'&&t.display||
       t.type==='blank'||t.type==='command'&&(xe?breaks.has(t.name):['par','hrule'].includes(t.name))){
      flush(i);
      if(t.type==='environment'){
        const cells=equationFields(source,t,container);
        const pictures=xe&&pictureParts(source,t);
        const object=!pictures&&environment(source,t);
        if(pictures)blocks.push(...pictures);
        else if(cells)blocks.push(...cells);
        else if(object)blocks.push(object);
        else if(xe&&t.closed&&depth<24&&(t.prose||candidateProse(source,t))){
          const owner={name:t.name,from:t.from,to:t.to,parent:container};
          const children=paragraphs(source,t.tokens,xe,t.profile,owner,depth+1);
          for(const block of children)blocks.push(block);
        }else blocks.push(xe?raw(t.from,t.to):protectedEnvironment(source,t));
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
  if(container)for(const block of blocks)block.container??=container;
  return blocks;
}
