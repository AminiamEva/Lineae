import {groupEnd,staticCommands} from './source-structure.mjs';
import {commandArguments,documentCommandSignature} from './command-signature.mjs';

// Only the declared provider owns the boundary. Project packages, aliases and
// user definitions go through the ordinary preamble command resolver.
const options=['选项','Options'],index=['索引名','Index name'],list=['列表名','List name'];
const bibliography={
  printbibliography:['o',options],
  printbiblist:['o m',options,list],
};
const glossary={printnoidxglossaries:[''],printnoidxglossary:['o',options]};
export const printSignatures={
  makeidx:{printindex:['']},
  imakeidx:{printindex:['o',index]},
  index:{printindex:['o o',index,['前言','Prologue']]},
  biblatex:bibliography,'biblatex-chicago':bibliography,
  nomencl:{printnomenclature:['o',['标签宽度','Label width']]},
  glossaries:glossary,'glossaries-extra':glossary,
};

export function registerPrintCommands(commands,loaded){
  const conflictingIndexes=['makeidx','imakeidx','index'].filter(p=>loaded.has(p)).length>1;
  for(const pkg of loaded){
    if(!Object.hasOwn(printSignatures,pkg))continue;
    for(const [name,[signature,...labels]] of Object.entries(printSignatures[pkg])){
      if(name==='printindex'&&conflictingIndexes)continue;
      const slots=documentCommandSignature(signature).map((slot,i)=>({...slot,label:labels[i]}));
      commands.set(name,{name,package:pkg,slots,print:true});
    }
  }
}

export function printEnd(block,token,options,from){
  if(token.kind!=='command'||!token.value.startsWith('\\print'))return;
  const command=options.macroCommands?.get(token.value.slice(1));
  if(!command?.print)return;
  // Top-level tokens can still be inside an optional argument or serve as
  // the next token of a macro. Never promote those into a separate block.
  const prefix=block.slice(from,token.index);
  if(/\\(?:if[A-Za-z@]*|else|let|def|renewcommand)\b|\\[a-zA-Z@]+\*?\s*$/.test(prefix))return;
  for(let i=prefix.indexOf('[');i>=0;){
    const end=groupEnd(prefix,i);
    if(end<0)return;
    i=prefix.indexOf('[',end);
  }
  const call=commandArguments(block.slice(token.index),command,{requireEnd:false});
  if(!call)return;
  return token.index+call.end;
}

// These are previews of literal writes, not a replacement for MakeIndex.
// Do not guess how a custom sort key, page encapsulator or TeX macro expands.
const literal=/^[\p{L}\p{N}][\p{L}\p{N} ',.-]{0,159}$/u;
export function indexTerm(key){
  if(typeof key!=='string')return;
  const parts=key.split('@');
  if(parts.length<=2&&parts.every(s=>literal.test(s)))return parts.at(-1);
}

export function nomenclatureEntry(source){
  const m=/^\\nomenclature(?:\[([a-zA-Z0-9]+)\])?\{(\$[A-Za-z]\$|[A-Za-z0-9]+)\}\{([^{}]+)\}$/.exec(source);
  if(m&&literal.test(m[3]))return {key:(m[1]??'')+m[2]+':'+m[3],term:m[2].replaceAll('$','')+'\u2002'+m[3]};
}

export function printedList(source,command,env){
  if(!command?.print)return;
  const call=commandArguments(source,command);
  if(!call)return;
  if(command.name==='printindex'){
    if(call.slots[1]?.present)return;
    const name=call.slots[0]?.present?call.slots[0].value:'default';
    if(/^[A-Za-z0-9_-]+$/.test(name))return {kind:'index',name,provider:command.package};
  }
  if(command.name==='printnomenclature'&&env.packages.some(p=>p.name==='nomencl'&&!p.options.length)&&
     !env.commands.has('nomenclature')&&!env.aliases?.has('nomenclature')&&
     [...staticCommands(env.preamble)].some(t=>t.value==='\\makenomenclature'))
    return {kind:'nomenclature',name:'Nomenclature'};
}

// Collect in the editor's existing immutable-document numbering pass. A
// nonliteral write invalidates just the corresponding list.
export function collectPrintEntry(lists,node){
  let name,entry;
  if(node.type.name==='index'){
    name='index:'+(node.attrs.options?.[0]??'default');
    const key=node.attrs.key;
    entry={key,term:indexTerm(key)};
  }else if(node.type.name==='rawInline'&&node.attrs.source?.startsWith('\\nomenclature')){
    name='nomenclature';
    entry=nomenclatureEntry(node.attrs.source);
  }else return;
  if(!entry?.term){lists.set(name,null);return;}
  if(!lists.has(name))lists.set(name,new Map());
  lists.get(name)?.set(entry.key,entry.term);
}
