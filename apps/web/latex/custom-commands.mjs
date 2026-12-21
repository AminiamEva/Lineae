import {parseEnvironmentDefinitions} from './environment-definitions.mjs';
import {eolOf} from './eol.mjs';
import {groupEnd} from './source-structure.mjs';
import {trivia} from './tblr.mjs';

export function updateCustomCommand(source,{record=null,name,args=0,body='',operator=false,remove=false}) {
  const preamble=parseEnvironmentDefinitions(source);
  if (!source.startsWith('\\begin{document}',preamble.preambleEnd)) throw new Error('document');
  if (record && !preamble.commandDeclarations.some(item=>item.from===record.from && item.source===record.source))
    throw new Error('stale');
  if (remove && record) return {from:record.from,to:record.to,insert:''};
  if (!record && (!/^[A-Za-z]+$/.test(name) || preamble.commands.has(name))) throw new Error('name');

  const arity=record?.operator || operator ? 0 : Number(args);
  if (!Number.isInteger(arity) || arity<0 || arity>9 || record?.arity.length>1 && !arity) throw new Error('arguments');
  if (groupEnd('{'+body+'}',0)!==body.length+2 ||
      [...body.matchAll(/\\[\s\S]|%[^\r\n]*|##|#([1-9])?/g)]
        .some(match=>match[0][0]==='#' && match[0]!=='##' && (match[1]===undefined || Number(match[1])>arity)))
    throw new Error('replacement');

  if (record) {
    const sameArity=arity===Number(record.arity[0]??0);
    if(sameArity)return {from:record.bodyFrom,to:record.bodyTo,insert:body};
    const prefix=source.slice(record.nameEnd,record.bodyFrom);
    if(record.arity.length){
      const start=trivia(source,record.nameEnd), end=groupEnd(source,start);
      if(end<0 || source.slice(start+1,end-1)!==record.arity[0])throw new Error('arguments');
      return {from:start+1,to:record.bodyTo,insert:String(arity)+source.slice(end-1,record.bodyFrom)+body};
    }
    return {from:record.nameEnd,to:record.bodyTo,insert:'['+arity+']'+prefix+body};
  }

  const eol=eolOf(source);
  const line=source.lastIndexOf('\n',preamble.preambleEnd-1)+1;
  const from=source.slice(line,preamble.preambleEnd).trim()===''?line:preamble.preambleEnd;
  const separator=from && !/[\r\n]/.test(source[from-1])?eol:'';
  const ams=operator && !preamble.packages.some(item=>['amsmath','amsopn'].includes(item.name))
    ? '\\usepackage{amsmath}'+eol : '';
  const signature=operator?'\\DeclareMathOperator':'\\newcommand';
  return {from,to:from,insert:separator+ams+signature+'{\\'+name+'}'+(arity?'['+arity+']':'')+'{'+body+'}'+eol};
}
