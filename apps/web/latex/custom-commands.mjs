import {parseEnvironmentDefinitions} from './environment-definitions.mjs';
import {eolAt} from './eol.mjs';
import {groupEnd} from './source-structure.mjs';
import {trivia} from './tblr.mjs';
import {commandParameterSlots,documentCommandSignature,validateReplacement} from './command-signature.mjs';

export function updateCustomCommand(source,{record=null,name,args=0,body='',operator=false,starred=record?.starred,remove=false,defaultArg,signature,documentCommand=false}) {
  const preamble=parseEnvironmentDefinitions(source);
  if (!source.startsWith('\\begin{document}',preamble.preambleEnd)) throw new Error('document');
  if (record && !preamble.commandDeclarations.some(item=>item.from===record.from && item.source===record.source))
    throw new Error('stale');
  if (remove && record) return {from:record.from,to:record.to,insert:''};
  if (!record && (!/^[A-Za-z]+$/.test(name) || preamble.commands.has(name))) throw new Error('name');

  const signed=record?.signature!==undefined||!record&&documentCommand;
  if(!record&&documentCommand)signature??='';
  const changingSignature=signature!==undefined&&signature!==record?.signature;
  const slots=changingSignature?documentCommandSignature(signature):signed?commandParameterSlots(record):null;
  const arity=record?.operator||operator?0:signed?slots?.length:Number(args);
  const optional=defaultArg===undefined?record?.arity[1]:defaultArg;
  if(!Number.isInteger(arity)||arity<0||arity>9||optional!=null&&!arity||
     changingSignature&&record&&record.signatureFrom===undefined)throw new Error('arguments');
  if(optional!=null&&(groupEnd('['+optional+']',0)!==optional.length+2||
     groupEnd('{'+optional+'}',0)!==optional.length+2))throw new Error('arguments');
  validateReplacement(body,arity);

  if (record) {
    if(record.operator&&starred!==record.starred){
      const from=record.from+'\\DeclareMathOperator'.length;
      const after=from+Number(record.starred);
      return {from,to:record.bodyTo,insert:(starred?'*':'')+source.slice(after,record.bodyFrom)+body};
    }
    if(signed){
      if(!changingSignature)return {from:record.bodyFrom,to:record.bodyTo,insert:body};
      const from=record.signatureFrom,end=from+record.signature.length;
      if(groupEnd('{'+signature+'}',0)!==signature.length+2)throw new Error('arguments');
      return {from,to:record.bodyTo,insert:signature+source.slice(end,record.bodyFrom)+body};
    }
    const sameArity=arity===Number(record.arity[0]??0);
    const oldDefault=record.arity[1];
    if(sameArity&&(optional??undefined)===oldDefault)return {from:record.bodyFrom,to:record.bodyTo,insert:body};
    if(record.arity.length){
      const start=trivia(source,record.nameEnd),end=groupEnd(source,start);
      if(end<0||source.slice(start+1,end-1)!==record.arity[0])throw new Error('arguments');
      const defaultStart=trivia(source,end),defaultEnd=oldDefault===undefined?end:groupEnd(source,defaultStart);
      if(defaultEnd<0)throw new Error('arguments');
      const spacing=oldDefault===undefined?'':source.slice(end,defaultStart);
      return {from:start+1,to:record.bodyTo,insert:String(arity)+']'+spacing+
        (optional==null?'':'['+optional+']')+source.slice(defaultEnd,record.bodyFrom)+body};
    }
    const options='['+arity+']'+(optional==null?'':'['+optional+']');
    return {from:record.nameEnd,to:record.bodyTo,insert:options+source.slice(record.nameEnd,record.bodyFrom)+body};
  }

  const eol=eolAt(source,preamble.preambleEnd);
  const line=Math.max(source.lastIndexOf('\n',preamble.preambleEnd-1),source.lastIndexOf('\r',preamble.preambleEnd-1))+1;
  const from=source.slice(line,preamble.preambleEnd).trim()===''?line:preamble.preambleEnd;
  const separator=from && !/[\r\n]/.test(source[from-1])?eol:'';
  const ams=operator && !preamble.packages.some(item=>['amsmath','amsopn','mathtools'].includes(item.name))
    ? '\\usepackage{amsmath}'+eol : '';
  const declaration=operator?'\\DeclareMathOperator'+(starred?'*':''):documentCommand?'\\NewDocumentCommand':'\\newcommand';
  const parameters=documentCommand?'{'+signature+'}':(arity?'['+arity+']':'')+(optional==null?'':'['+optional+']');
  if(documentCommand&&groupEnd(parameters,0)!==parameters.length)throw new Error('arguments');
  return {from,to:from,insert:separator+ams+declaration+'{\\'+name+'}'+parameters+'{'+body+'}'+eol};
}
