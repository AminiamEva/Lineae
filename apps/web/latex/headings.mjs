import {referenceAt} from './reference-commands.mjs';
import {packageDeclarations,readOptionList} from './packages.mjs';
import {staticCommands} from './source-structure.mjs';
// Scan arguments without expanding TeX. Escaped braces and comments do not
// affect balance; brackets inside a braced optional argument are literal.
function argument(source, start, open='{', close='}') {
  if (source[start] !== open) return null;
  let depth=1, braces=0;
  for(let index=start+1; index<source.length; index++) {
    const char=source[index];
    if(char==='\\') { index++; continue; }
    if(char==='%') {
      while(index<source.length && source[index]!=='\n' && source[index]!=='\r') index++;
      continue;
    }
    if(open==='[') {
      if(char==='{') { braces++; continue; }
      if(char==='}') { if(!braces)return null; braces--; continue; }
      if(braces)continue;
    }
    if(char===open)depth++;
    else if(char===close && --depth===0)return {value:source.slice(start+1,index),end:index+1};
  }
  return null;
}

function skipTrivia(source,index) {
  const trivia=/(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex=index;trivia.exec(source);return trivia.lastIndex;
}

// A short title is written inside a TeX optional argument. Keep explicit
// math and escapes; quote text specials and protect brackets with a group.
export function shortTitleInput(text){
  let math=false;
  const value=text.replace(/\\[\s\S]|[$%#&_]/g,token=>{
    if(token==='$'||token==='\\('||token==='\\)')math=!math;
    return !math&&/^[%#&_]$/.test(token)?'\\'+token:token;
  });
  return /[\[\]]/.test(value)&&argument(value,0)?.end!==value.length ? '{'+value+'}' : value;
}

// memoir defines \book on top of \chapter (memoir.cls:2795); no other class in
// the profile has it, so the caller must name the class.
export function headingAt(source,index=0,base=null,documentClass=null) {
  const command=/\\([A-Za-z]+)(\*?)/y;
  command.lastIndex=index;
  const match=command.exec(source);
  const names=['part','chapter','section','subsection','subsubsection',base];
  if(String(documentClass??'').trim().toLowerCase()==='memoir')names.push('book');
  if(!match || !names.includes(match[1]))return null;
  let cursor=skipTrivia(source,command.lastIndex),short;
  let star=match[2],beforeStar='',beforeShort='';
  let start=command.lastIndex;
  if(!star && source[cursor]==='*'){
    beforeStar=source.slice(start,cursor);
    star='*';start=cursor+1;cursor=skipTrivia(source,start);
  }
  if(source[cursor]==='[') {
    const optional=argument(source,cursor,'[',']');
    if(!optional)return null;
    beforeShort=source.slice(start,cursor);start=optional.end;
    short=optional.value;cursor=skipTrivia(source,optional.end);
  }
  const title=argument(source,cursor);
  if(!title)return null;
  let end=title.end,label,labelSource;
  const next=skipTrivia(source,end);
  const gap=source.slice(end,next).replace(/%[^\r\n]*(?:\r\n?|\n)/g,'');
  const labelled=/(?:\r\n|\r(?!\n)|\n)[ \t]*[\r\n]/.test(gap)?null:referenceAt(source,next);
  if(labelled?.kind==='label'){
    label=labelled.key;labelSource=source.slice(end,labelled.end);end=labelled.end;
    if(labelSource==='\\label{'+label+'}')labelSource=undefined;
  }
  const beforeTitle=source.slice(start,cursor);
  const trivia=beforeStar||beforeShort||beforeTitle ? {beforeStar,beforeShort,beforeTitle} : null;
  return {name:match[1],star,trivia,short,title:title.value,titleFrom:cursor+1,label,labelSource,end};
}

export function xeHeadingStyles(source, headings, metrics) {
  const declarations=packageDeclarations(source).filter(record=>!record.opaque);
  const providers=declarations.filter(record=>['titlesec','sectsty','titleps'].includes(record.name));
  if(!providers.length)return null;
  const styles={}, diagnostics=[];
  const namedSizes={normalsize:'normal',large:'large',Large:'Large',LARGE:'LARGE',huge:'huge',Huge:'Huge',small:'small',tiny:'tiny',scriptsize:'scriptsize',footnotesize:'footnotesize'};
  const format=(style,code)=>{
    for(const token of staticCommands(code)){
      const command=token.value.slice(1);
      if(Object.hasOwn(namedSizes,command)){
        const name=namedSizes[command];
        style.size=metrics[name];
        style.baseline=metrics[name==='normal'?'baseline':name+'Baseline']??metrics.baseline;
      }else if(['rmfamily','sffamily','ttfamily'].includes(command))style.family=command;
      else if(['bfseries','mdseries'].includes(command))style.series=command==='bfseries'?'bold':'normal';
      else if(['itshape','slshape','upshape','scshape'].includes(command)){
        style.shapeFont=command==='itshape'?'italic':command==='slshape'?'oblique':'normal';
        style.variant=command==='scshape'?'small-caps':'normal';
      }else if(['centering','raggedleft','raggedright','filcenter','filleft','filright'].includes(command)){
        style.align=['centering','filcenter'].includes(command)?'center':['raggedleft','filleft'].includes(command)?'right':'left';
        style.resetSkips=!command.startsWith('fil');
      }
      else if(command==='normalfont')Object.assign(style,{family:'rmfamily',series:'normal',shapeFont:'normal',variant:'normal'});
      else diagnostics.push('Unresolved heading format command \\'+command);
    }
  };
  const titlesec=providers.find(record=>record.name==='titlesec');
  const sectsty=providers.find(record=>record.name==='sectsty');
  const titleps=providers.find(record=>record.name==='titleps');
  const fancy=declarations.find(record=>record.name==='fancyhdr');
  const options=readOptionList(titlesec?.optionsRaw??'').map(option=>option.semantic).filter(Boolean);
  const earlier=(first,second)=>first&&second&&declarations.indexOf(first)<declarations.indexOf(second);
  if(options.includes('pagestyles')&&(earlier(fancy,titlesec)||earlier(titleps,titlesec)))
    diagnostics.push('titlesec pagestyles conflicts with an earlier titleps or fancyhdr declaration');
  else if(earlier(fancy,titleps)&&!options.includes('pagestyles'))
    diagnostics.push('titleps conflicts with the headrule already defined by fancyhdr');
  const optionFormats={rm:'rmfamily',sf:'sffamily',tt:'ttfamily',bf:'bfseries',md:'mdseries',
    it:'itshape',sl:'slshape',sc:'scshape',up:'upshape',raggedright:'filright',raggedleft:'filleft',center:'filcenter'};
  const defaultFormat=options.some(option=>Object.hasOwn(optionFormats,option)||['big','medium','small'].includes(option));
  const hasFont=options.some(option=>Object.hasOwn(optionFormats,option)&&!['raggedright','raggedleft','center'].includes(option));
  for(const [name,defaults] of Object.entries(headings)){
    const style={...defaults};
    if(defaultFormat&&name!=='part')style.series=hasFont?'normal':'bold';
    for(const option of options){
      if(name==='part')continue;
      if(Object.hasOwn(optionFormats,option))format(style,'\\'+optionFormats[option]);
      else if(option==='medium'&&name==='chapter'){
        format(style,'\\huge');
        style.labelSize=metrics.LARGE;
        style.labelBaseline=metrics.LARGEBaseline;
      }
      else if(option==='compact'){
        if(name==='chapter'&&defaultFormat)style.after='30pt';
        else if(name!=='chapter'){style.before='1ex';style.after='1ex';}
      }
    }
    if(name==='chapter'&&defaultFormat){
      style.shape='display';
      style.labelSep=(.8*style.labelBaseline)+'pt';
    }
    styles[name]=style;
  }
  const read=(at,open='{',close='}')=>argument(source,skipTrivia(source,at),open,close);
  const text=group=>group?.value.replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,
    token=>token.startsWith('%')?'':token).trim()??'';
  // shortcut: nominal title glue only, carry stretch and shrink when page glue is resolved.
  const spacing=group=>text(group).replace(/^\*\s*([+-]?(?:\d+\.?\d*|\.\d+))$/,'$1ex');
  const labels=['section','subsection','subsubsection'];
  for(const token of staticCommands(source)){
    const command=token.value.slice(1);
    if(command==='endinput')break;
    if(sectsty&&token.index>=sectsty.to&&(command==='allsectionsfont'||command.endsWith('font')&&Object.hasOwn(styles,command.slice(0,-4)))){
      const names=command==='allsectionsfont'?Object.keys(styles):[command.slice(0,-4)];
      const code=text(read(token.end));
      for(const name of names)format(styles[name],code);
    }
    if(titlesec&&token.index>=titlesec.to&&command==='titlelabel'){
      const label=read(token.end);
      if(!label)continue;
      for(const name of labels){
        if(!styles[name]||styles[name].customLabel)continue;
        styles[name].label=text(label).replace(/\\thetitle\b/g,'\\the'+name);
      }
    }
    if(!titlesec||token.index<titlesec.to||!['titleformat','titlespacing'].includes(command))continue;
    const at=skipTrivia(source,token.end);
    const star=source[at]==='*',target=read(at+Number(star));
    const name=/^\\([A-Za-z]+)$/.exec(text(target))?.[1];
    if(!Object.hasOwn(styles,name)){
      diagnostics.push('Unresolved heading selector '+text(target));
      continue;
    }
    const style=styles[name];
    if(command==='titlespacing'){
      const left=read(target.end),before=left&&read(left.end),after=before&&read(before.end);
      if(!after){diagnostics.push('Incomplete titlespacing for '+name);continue;}
      Object.assign(style,{left:text(left),before:spacing(before),after:spacing(after),afterIndent:!star,
        right:text(read(after.end,'[',']')), explicitSpacing:true});
    }else if(star){
      const settings=read(target.end);
      if(!settings){diagnostics.push('Incomplete titleformat for '+name);continue;}
      format(style,text(settings));
    }else{
      const shape=read(target.end,'[',']');
      const settings=read(shape?.end??target.end), label=settings&&read(settings.end);
      const separation=label&&read(label.end), before=separation&&read(separation.end);
      if(!before){diagnostics.push('Incomplete titleformat for '+name);continue;}
      const formatShape=text(shape)||'hang';
      Object.assign(style,{series:'normal',family:'rmfamily',shapeFont:'normal',variant:'normal',
        size:metrics.normal,baseline:metrics.baseline,align:undefined,resetSkips:false});
      if(name==='chapter'&&options.includes('compact')&&!style.explicitSpacing)style.after='30pt';
      format(style,text(settings));
      if(['hang','block','display','runin'].includes(formatShape))style.shape=formatShape;
      else diagnostics.push('Unresolved title shape '+formatShape);
      style.label=text(label);
      style.customLabel=true;
      style.labelSep=text(separation);
      if(name==='chapter'){
        style.labelSize=style.size;
        style.labelBaseline=style.baseline;
      }
      style.beforeCode=text(before);
      style.afterCode=text(read(before.end,'[',']'));
      const groupedAfter=argument(style.afterCode,0);
      const after=groupedAfter?.end===style.afterCode.length?text(groupedAfter):style.afterCode;
      // shortcut: literal rules, expand when general title-line material is modeled.
      const ruledShape=['display','hang','block'].includes(formatShape);
      const measured=ruledShape&&options.includes('calcwidth')&&
        /^\\titleline\*\s*\[([lcr])\]\s*\{\s*\\titlerule(?:\s*\[(\d*\.?\d+\s*pt)\])?\s*\}$/.exec(after);
      const full=ruledShape&&/^\\titlerule(?:\s*\[(\d*\.?\d+\s*pt)\])?$/.exec(after);
      style.afterRule=measured||full?{align:measured?.[1]??null,
        height:Number.parseFloat(measured?.[2]??full?.[1]??'.4')}:null;
      if((options.includes('explicit')?style.beforeCode!=='#1':Boolean(style.beforeCode))||style.afterCode&&!style.afterRule)
        diagnostics.push('Unresolved title code for '+name);
    }
  }
  return {styles,diagnostics,titlesec:Boolean(titlesec),explicit:options.includes('explicit'),calcwidth:options.includes('calcwidth'),
    topmarks:options.includes('topmarks'),pagestyles:options.includes('pagestyles')||Boolean(titleps),
    bottomTitleSpace:options.some(option=>/^nobottomtitles\*?$/.test(option)) ? .2 : 0};
}
