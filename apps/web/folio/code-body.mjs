import {packageCommands} from '../latex/package-commands.mjs';
import {codeListing} from '../latex/code-listing.mjs';
import {parseEnvironmentDefinitions,literalEnvironmentRecord,fancyvrbEnvironmentDescriptor} from '../latex/environment-definitions.mjs';
import {packageDeclarations} from '../latex/packages.mjs';
import {inlineListingAt,literalCaptureEnvironments,literalEnvironmentClose} from '../latex/source-structure.mjs';

// Draft display and the editor must agree on the provider and the exact
// physical lines owned by the environment. Never interpret code as prose.
let context;
export function codeContext(doc){
  const preamble=doc.declarationPreamble??doc.inherited?.declarationPreamble??'';
  if(context?.preamble===preamble)return context;
  try{
    const environmentDefinitions=parseEnvironmentDefinitions(preamble);
    environmentDefinitions.literalEnvironments=literalCaptureEnvironments(environmentDefinitions);
    const loaded=new Set(packageDeclarations(preamble).filter(p=>p.scope==='document').map(p=>p.name));
    context={preamble,environmentDefinitions,loaded};
    return context;
  }catch{return;} // incomplete definitions during Source editing
}

export function codeRange(s,doc,block,xe=false){
  if(block?.type!=='raw'||!s.startsWith('\\begin{',block.from))return;
  const source=s.slice(block.from,block.to);
  const name=/^\\begin\{([^{}\r\n]+)\}/.exec(source)?.[1];
  if(!name||xe&&name!=='verbatim')return;
  const context=codeContext(doc);
  if(!context)return;
  const definitions=context.environmentDefinitions;
  if(name==='minted'){
    const record=literalEnvironmentRecord(source,context);
    if(record?.provider?.kind!=='package'||record.provider.conflict||!record.closed||record.minted?.missingLanguage)return;
  }else if(!['verbatim','verbatim*','lstlisting'].includes(name)){
    if(xe||fancyvrbEnvironmentDescriptor(name,definitions)?.kind!=='fancyvrb')return;
  }else if(definitions.definitions.has(name)||name==='lstlisting'&&!context.loaded.has('listings'))return;
  if(name==='verbatim'){
    const start=block.from+'\\begin{verbatim}'.length;
    const end=literalEnvironmentClose(s,'verbatim',start);
    if(!end||end.unbounded||end.end!==block.to)return;
    const from=start+(/^[ \t]*(?:\r\n?|\n)/.exec(s.slice(start,end.index))?.[0].length??0);
    const tail=/(?:\r\n?|\n)$/.exec(s.slice(from,end.index))?.[0]??'';
    return {from,to:end.index-tail.length,tail};
  }
  const listing=codeListing(source,context);
  if(!listing?.structured)return;
  return {from:block.from+listing.from,to:block.from+listing.to,tail:!listing.compact,listing,source};
}

// A printed listing can have several glyphs per source character. Its
// editable unit is the delimited literal, never the printed glyph count.
export function literalSpan(source,run){
  if(run?.type!=='raw'||run.shadowed)return;
  const call=inlineListingAt(source,run.from);
  if(call?.end===run.to)return call;
  const text=source.slice(run.from,run.to);
  const verb=/^\\verb\*?([^a-zA-Z\s])/.exec(text);
  if(verb&&text.indexOf(verb[1],verb[0].length)===text.length-1)
    return {name:'verb',from:run.from+verb[0].length,to:run.to-1,end:run.to};
}

export function inlineCode(m,run){
  if(m.xe)return;
  const call=literalSpan(m.source,run);
  if(!call)return;
  const ctx=codeContext(m.doc);
  if(!ctx||ctx.environmentDefinitions.commands.has(call.name))return;
  if(call.name!=='verb'){
    ctx.commands??=packageCommands(ctx.environmentDefinitions.packages,ctx.preamble);
    if(!ctx.commands.get(call.name)?.literalCode)return;
  }
  const {from,to,lexer}=call;
  const language=lexer?m.source.slice(lexer.from,lexer.to):'';
  const code=m.source.slice(from,to);
  return {editing:true,code,language,apply({code:insert}){
    if(/[\r\n\0]/.test(insert))return;
    const trial=m.source.slice(run.from,from)+insert+m.source.slice(to,run.to);
    const span=literalSpan(trial,{type:'raw',from:0,to:trial.length});
    if(!span||span.from!==from-run.from||span.to!==span.from+insert.length)return;
    const changes=insert===code?[]:[{from,to,insert}];
    const a=run.from,b=run.to+insert.length-code.length;
    const next=m.selection.anchor>m.selection.head?{anchor:b,head:a}:{anchor:a,head:b};
    return {edits:changes,next};
  }};
}
