import {staticArgumentEnvironment,staticMacroCommands} from './environment-definitions.mjs';
import {commandArguments,editCommandArguments} from './command-signature.mjs';
import {staticCommands} from './source-structure.mjs';
import {environmentEnd} from './tblr.mjs';

// The float or exercise owns the visible container. Expose literal calls
// inside it through the same argument slots as a standalone command.
const captions=new Set(['subfloat','subfigure','subtable','subcaptionbox','bicaption','topcaption']);
function record(command,call,from,source){
  const fields=call.slots.map(slot=>({...slot,from:from+slot.from,to:from+slot.to,
    kind:slot.kind==='o'?'optional':'required',missing:!slot.present,long:slot.kind==='m'}));
  const label='\\'+command.name;
  return {from,to:from+source.length,source,label,command:command.name,fields,call,signature:command};
}

export function packageObjects(preamble,body,definitions){
  const tasks=[],figures=[];
  const providers=staticMacroCommands(preamble,definitions);
  const task=body.includes('\\begin{tasks}')&&staticArgumentEnvironment(preamble,'tasks',definitions);
  const hasCaptions=[...captions].some(key=>providers.get(key)?.package);
  if(!hasCaptions&&task?.package!=='tasks')return {tasks,figures};
  for(const token of staticCommands(body,{environments:true})){
    if(token.kind!=='begin')continue;
    const name=token.value.slice(7,-1);
    if(name==='tasks'?task?.package!=='tasks':!hasCaptions||!/^(?:figure|table)\*?$/.test(name))continue;
    const close=environmentEnd(body,token.index,name);
    if(!close)continue;
    if(name==='tasks'){
      const source=body.slice(token.index,close.end);
      const call=commandArguments(source,task);
      if(call&&(!call.slots[1].present||/^[1-9]\d*$/.test(call.slots[1].value)))
        tasks.push(record(task,call,preamble.length+token.index,source));
      continue;
    }
    const contents=body.slice(token.end,close.start);
    for(const child of staticCommands(contents)){
      const key=child.value.slice(1);
      if(!captions.has(key))continue;
      const command=providers.get(key);
      if(!command?.package)continue;
      const tail=contents.slice(child.index);
      const call=commandArguments(tail,command,{requireEnd:false});
      if(!call)continue;
      figures.push(record(command,call,preamble.length+token.end+child.index,tail.slice(0,call.end)));
    }
  }
  return {tasks,figures};
}

export function packageObjectChange(text,record,values){
  const {from,to,source,signature,call}=record;
  if(text.slice(from,to)!==source)throw new Error('stale');
  const changes=call.slots.map((slot,i)=>({
    value:values[i],present:values[i]!==''||slot.present,
  }));
  const insert=editCommandArguments(source,signature,call,changes);
  if(insert===null)throw new Error('group');
  return {from,to,insert};
}
