import {parseColumnTable} from './tabularx.mjs';
import {clean,environmentEnd,group,importSourceTable,trivia} from './tblr.mjs';
import {xeLengthSp} from './geometry.mjs';

function fingerprint(text){
  let hash=2166136261;
  for(const token of clean(text).replace(/\s/g,''))hash=Math.imul(hash^token.codePointAt(0),16777619);
  return (hash>>>0).toString(16);
}

function verifiedDefinition(definitions){
  const environment=definitions?.definitions?.get('desctabular');
  const worker=definitions?.commands?.get('start@desctab');
  // Normalized token spelling of the environment and worker in scrguide.cls.
  // Recheck the upstream definitions before extending this list.
  return environment?.arity.join(',')==='1,c'&&worker?.arity.join(',')==='1'&&
    fingerprint(environment.begin)==='97cb6a6a'&&fingerprint(environment.end)==='2b073598'&&
    fingerprint(worker.body)==='6e9b8184';
}

function entryAt(source,at,definitions){
  const command=/^\\(nentry|entry|pventry|mentry|oentry)(?![A-Za-z@])/.exec(source.slice(at));
  if(!command)return null;
  const firstAt=trivia(source,at+command[0].length),first=group(source,firstAt);
  if(!first)return null;
  const secondAt=trivia(source,first.end),second=group(source,secondAt);
  if(!second)return null;
  let title=first.value,protectedTitle=false;
  switch(command[1]){
    case 'pventry':{
      const value=definitions.commands.get('PValue');
      if(!value||fingerprint(value.body)!=='ee8d1a4')return null;
      title='\\texttt{'+title+'}';protectedTitle=true;
      break;
    }
    case 'mentry':
    case 'oentry':{
      const name=command[1]==='mentry'?'Macro':'Option';
      if(!definitions.files.includes('scrguide.cls')||definitions.commands.has(name)||!/^[-\w]+$/.test(clean(title)))return null;
      title='\\texttt{'+(name==='Macro'?'\\textbackslash{}':'')+title+'}';
      protectedTitle=true;
    }
  }
  return {title:{value:title,from:firstAt+1,protected:protectedTitle},
    description:{value:second.value,from:secondAt+1},end:second.end};
}

function parseDescription(source,definitions,colors){
  const open=/^\s*(?:(\\noindent)(?![A-Za-z@])\s*)?\\begin\{desctabular\}/.exec(source);
  if(!open)return null;
  const close=environmentEnd(source,open[0].indexOf('\\begin'),'desctabular');
  if(!close||trivia(source,close.end)!==source.length)return null;
  let at=trivia(source,open[0].length);
  const position=group(source,at,'[',']'),pos=clean(position?.value??'c');
  if(!/^[tbc]$/.test(pos))return null;
  if(position)at=trivia(source,position.end);
  let draft='\\begin{tabular}['+pos+']{lp{0pt}}\n\\toprule\n';
  const ranges=[];
  const append=part=>{
    const start=draft.length;draft+=part.value;
    ranges.push({...part,start,end:draft.length});
  };
  while(at<close.start){
    const entry=entryAt(source,at,definitions);
    if(!entry||entry.end>close.start)return null;
    draft+='\\multicolumn{2}{p{0pt}}{';
    append(entry.title);
    draft+='}\\\\*\n & ';
    append(entry.description);
    draft+='\\\\\n';
    at=trivia(source,entry.end);
  }
  if(!ranges.length)return null;
  const table=parseColumnTable(draft+'\\bottomrule\n\\end{tabular}','tabular',{standard:true,colors});
  if(!table||table.unsupported.length)return null;
  for(const [i,row] of table.rows.entries())for(const cell of row){
    const range=ranges.find(range=>cell.from>=range.start&&cell.to<=range.end);
    if(!range&&!(i%2===1&&cell.column===0&&cell.text===''))return null;
    if(range&&!range.protected){
      cell.from+=range.from-range.start;cell.to+=range.from-range.start;
    }else{
      cell.from=cell.to=range?.from??0;
      cell.protected=true;
    }
  }
  const indent=definitions.tableRegisters?.descdefaultindent??'2em';
  const dim=xeLengthSp(indent);
  if(dim===null&&!/^(?:\d+(?:\.\d+)?|\.\d+)em$/.test(indent))return null;
  if(definitions.tabcolsep!==undefined){
    const separation=typeof definitions.tabcolsep==='string'?xeLengthSp(definitions.tabcolsep):null;
    if(separation===null||separation<0)return null;
    table.metadata.tabcolsep=separation*96/(65536*72.27);
  }
  // XeLaTeX 2025's array inserts the optional row strut after the p box.
  // The scrguide description rows use that p box's depth for their spacing.
  table.metadata.description={indent:dim===null?indent:dim*96/(65536*72.27)+'px'};
  table.metadata.noindent=Boolean(open[1]);
  return table;
}

export function importDesctabular(source,inline,definitions,colors,floatTypes){
  if(!verifiedDefinition(definitions))return null;
  return importSourceTable(source,inline,raw=>parseDescription(raw,definitions,colors),
    'tabularx','desctabular',null,floatTypes);
}
