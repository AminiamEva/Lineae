import {sourceStructure} from './source-structure.mjs';
import {group, trivia} from './tblr.mjs';

let lastSource,lastResult;
// Recognize literal declarations only. Never expand macros or execute TeX.
export function paperDeclarations(source=''){
  if(source===lastSource)return lastResult;
  const headings={},labels={};
  let urlBreaks=null,urlStretch=null,atLetter=false;
  for(const token of sourceStructure(source)){
    if(!token.topLevel)continue;
    if(token.value==='\\makeatletter')atLetter=true;
    if(token.value==='\\makeatother')atLetter=false;
    if(token.value==='\\Urlmuskip'){
      const skip=/^\s*=?\s*0mu\s+plus\s+(\d+(?:\.\d+)?)mu\s*\\relax\b/.exec(source.slice(token.end));
      urlStretch=skip?Number(skip[1])/18:null;
    }
    if(token.value==='\\renewcommand'&&atLetter){
      const raw=source.slice(token.index,token.end);
      const label=/^\\renewcommand\s*\{\\fnum@(figure|table)\}\s*\{\\fontsize\{([\d.]+)pt\}\{([\d.]+)pt\}\\selectfont\s+([^\\{}%]+)\\the\1\}$/.exec(raw);
      if(label&&+label[2]>0&&+label[3]>0)
        labels[label[1]]={size:+label[2],baseline:+label[3],name:label[4]};
    }
    if(token.value!=='\\def')continue;
    const name=/^\s*\\(section|subsection|subsubsection|UrlBreaks)(?![A-Za-z@])/.exec(source.slice(token.end));
    if(!name)continue;
    const body=group(source,trivia(source,token.end+name[0].length));
    if(!body)continue;
    if(name[1]==='UrlBreaks'){
      const chars=[...body.value.matchAll(/\\do\s*\\?([^A-Za-z\s{}\\])/g)];
      urlBreaks=chars.map(m=>m[0]).join('')===body.value?chars.map(m=>m[1]).join(''):null;
      continue;
    }
    if(!atLetter)continue;
    const command=name[1];
    delete headings[command];
    const start=/^\\@startsection\b/.exec(body.value);
    if(!start)continue;
    let offset=start[0].length;
    const args=[];
    for(let i=0;i<6;i++){
      const part=group(body.value,trivia(body.value,offset));
      if(!part)break;
      args.push(part.value.trim());
      offset=part.end;
    }
    if(args.length!==6||body.value.slice(offset).trim()||args[0]!==command||
       +args[1]!==['','section','subsection','subsubsection'].indexOf(command)||
       !/^(?:\\z@|0pt)$/.test(args[2]))continue;
    const length=/^(?:\\dimexpr\s*)?(-?\d+(?:\.\d+)?)(em|ex|pt)(?:\\relax)?$/;
    const before=length.exec(args[3]),after=length.exec(args[4]);
    const format=/^\\normalfont\s*(\\bfseries)?\s*(\\kaishu)?\s*\\fontsize\{([\d.]+)pt\}\{([\d.]+)pt\}\\selectfont$/.exec(args[5]);
    if(!before||!after||+after[1]<=0||!format||!(+format[3]>0&&+format[4]>0))continue;
    headings[command]={size:+format[3],baseline:+format[4],weight:format[1]?700:400,
      face:format[2]?'kai':null,before:Math.abs(+before[1])+before[2],after:after[1]+after[2],
      afterIndent:+before[1]>=0};
  }
  lastSource=source;
  return lastResult={headings,labels,urlBreaks,urlStretch};
}
