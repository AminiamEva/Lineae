import {commandArguments,commandParameterSlots,editCommandArguments} from './command-signature.mjs';
import {moduleDeclarations,configurationModules} from './document-modules.mjs';
import {loadEnvironmentDefinitions,parseEnvironmentDefinitions,staticMacroCommands} from './environment-definitions.mjs';
import {packageDeclarations} from './packages.mjs';
import {literalCaptureEnvironments,sourceStructure,staticCommands} from './source-structure.mjs';

const definitions=configurationModules.find(item=>item.id==='package-definitions');
const sizing=[
  {kind:'s',label:['自动大小','Automatic size']},
  {kind:'o',label:['固定大小','Fixed size']},
];

// Resolve at the declaration, never from a plausible-looking sequence of braces.
function callDefinitions(preamble,parsed){
  const commands=new Map(staticMacroCommands(preamble,parsed));
  if(!preamble.includes('\\DeclarePairedDelimiter'))return commands;
  const load=packageDeclarations(preamble).find(pkg=>pkg.name==='mathtools'&&!pkg.opaque);
  if(!load)return commands;
  for(const declaration of moduleDeclarations(preamble,definitions)){
    if(declaration.starred||!/^DeclarePairedDelimiter(?:X(?:PP)?)?$/.test(declaration.command))continue;
    const extended=declaration.command!=='DeclarePairedDelimiter';
    const offset=extended?declaration.command.endsWith('PP')?3:2:1;
    const [target,count]=declaration.fields;
    const [left,right]=declaration.fields.slice(offset);
    if(extended&&!/^[1-9]$/.test(count.value))continue;
    const arity=extended?Number(count.value):1;
    if(!/^\\[a-zA-Z]+$/.test(target.value))continue;
    const name=target.value.slice(1);
    if(commands.has(name)||parsed.commands.has(name)||load.from>declaration.from){
      commands.set(name,null);
      continue;
    }
    const args=Array.from({length:arity},(_,i)=>({kind:'m',label:arity===1?['表达式','Expression']:
      ['参数 '+(i+1),'Argument '+(i+1)]}));
    commands.set(name,{name,paired:true,slots:[...sizing,...args],from:declaration.from,to:declaration.to,
      left:left.value,right:right.value,package:'mathtools'});
  }
  return commands;
}

export function argumentRecords(source,preamble,bodyEnd,opaque,context){
  const parsed=context?.readFile?loadEnvironmentDefinitions(preamble,context):parseEnvironmentDefinitions(preamble);
  const commands=callDefinitions(preamble,parsed);
  const records=[];
  if(!commands.size&&!parsed.definitions.size)return records;
  const environments=new Map();
  if(parsed.definitions.size){
    const offsets=new Set([...staticCommands(preamble)].map(token=>token.index));
    for(const [name,definition] of parsed.definitions){
      if(definition.kind!=='environment'||definition.literal)continue;
      if(definition.origin==='document'&&offsets.has(definition.from))
        environments.set(name,{...definition,to:definition.from+definition.source.length});
      else if(parsed.projectEnvironments?.get(name)===definition)
        environments.set(name,{...definition,from:undefined,to:undefined});
    }
  }
  const literalEnvironments=literalCaptureEnvironments(parsed);
  let contractDepth=0;
  for(const token of sourceStructure(source,{groupMath:false,literalEnvironments})){
    if(token.index<preamble.length||token.index>=bodyEnd||opaque[token.index]!=='\\')continue;
    if(token.value==='\\begin{contract}')contractDepth++;
    if(token.value==='\\end{contract}')contractDepth=Math.max(0,contractDepth-1);
    // A body definition may replace a preamble command or change its signature.
    if(token.kind==='definition'||/^\\(?:[egx]?def|let|futurelet|newcommand|renewcommand|providecommand|DeclareRobustCommand|(?:New|Renew|Provide|Declare)DocumentCommand|DeclarePairedDelimiter(?:X(?:PP)?)?)$/.test(token.value)){
      const target=/^\s*\*?\s*\{?\s*\\([a-zA-Z]+)/.exec(source.slice(token.index+token.value.length))?.[1];
      if(!target||token.kind!=='definition')break;
      commands.delete(target);
      continue;
    }
    if(/^\\(?:newenvironment|renewenvironment|provideenvironment|(?:New|Renew|Provide|Declare)DocumentEnvironment)$/.test(token.value))
      environments.clear();
    const environment=token.kind==='begin';
    if(!environment&&(token.kind!=='command'||token.listing))continue;
    const name=environment?token.value.slice(7,-1):token.value.slice(1);
    const definition=environment?environments.get(name):commands.get(name);
    if(definition?.package==='contract'&&(contractDepth!==1||parsed.definitions.has('contract')))continue;
    if(!definition||['siunitx','mhchem'].includes(definition.package)||!commandParameterSlots(definition)?.length)continue;
    const call=commandArguments(source.slice(token.index,bodyEnd),definition,{requireEnd:false});
    // A delimiter command followed by an unsupported size prefix must not
    // produce an empty editable record detached from its argument.
    if(!call||definition.package==='physics'&&!call.slots.some(slot=>slot.kind!=='s'&&slot.present))continue;
    if(definition.paired&&call.slots[0].present&&call.slots[1].present)continue;
    const to=token.index+call.end;
    const fields=call.slots.map((slot,index)=>({...slot,from:token.index+slot.from,to:token.index+slot.to,
      label:slot.label??(slot.kind==='s'?['包含星号','Include star']:['参数 '+(index+1),'Argument '+(index+1)])}));
    records.push({from:token.index,to,source:source.slice(token.index,to),command:name,
      label:token.value,definition,call,fields});
  }
  return records;
}

export function argumentEdit(source,record,values){
  if(!record||source.slice(record.from,record.to)!==record.source)throw new Error('stale');
  const {definition,call,from,to}=record;
  if(values?.length!==call.slots.length||definition.paired&&values[0]!==null&&values[1]!==null)
    throw new Error('arguments');
  const insert=editCommandArguments(record.source,definition,call,
    values.map(value=>({present:value!==null,value:value??''})),source.slice(to));
  if(insert===null)throw new Error('group');
  return {from,to,insert};
}
