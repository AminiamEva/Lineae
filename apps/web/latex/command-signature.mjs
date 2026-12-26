import {groupEnd} from './source-structure.mjs';
import {environmentEnd,trivia,group as readGroup} from './tblr.mjs';

export function documentCommandSignature(source){
  const slots=[];
  for(let offset=trivia(source,0);offset<source.length;offset=trivia(source,offset)){
    const kind=source[offset++];
    if(kind==='m'||kind==='o'||kind==='s')slots.push({kind});
    else if(kind==='d'&&source.startsWith('()',offset)){
      slots.push({kind:'o',pair:'()'});
      offset+=2;
    }else if(kind==='O'){
      const from=trivia(source,offset);
      const end=source[from]==='{'?groupEnd(source,from):-1;
      if(end<0)return null;
      slots.push({kind,defaultValue:source.slice(from+1,end-1)});
      offset=end;
    }else return null;
    if(slots.length>9)return null;
  }
  return slots;
}

export function commandParameterSlots(command){
  if(command.slots!==undefined)return command.slots;
  const count=Number(command.arity[0]??0);
  if(!Number.isInteger(count)||count<0||count>9||command.arity.length>1&&!count)return null;
  return Array.from({length:count},(_,index)=>index===0&&command.arity.length>1
    ?{kind:'O',defaultValue:command.arity[1]}:{kind:'m'});
}

export function commandArguments(source,command,{requireEnd=true}={}){
  const environment=command.kind==='environment';
  const opening=environment?'\\begin{'+command.name+'}':'\\'+command.name;
  if(!source.startsWith(opening))return null;
  const head=opening.length;
  if(!environment&&/[A-Za-z@]/.test(source[head]??''))return null;
  const close=environment?environmentEnd(source,0,command.name):null;
  if(environment&&(!close||source.slice(close.end).trim()))return null;
  const slots=commandParameterSlots(command);
  if(!slots)return null;
  const result=[];
  let offset=head;
  for(const slot of slots){
    const start=trivia(source,offset);
    if(slot.kind==='s'){
      const present=source[start]==='*';
      result.push({...slot,from:present?start:offset,to:present?start+1:offset,present,value:''});
      if(present)offset=start+1;
      continue;
    }
    const mandatory=slot.kind==='m',opening=slot.pair?.[0]??(mandatory?'{':'[');
    if(source[start]!==opening){
      // TeX takes one token for an undelimited parameter. Limit this to
      // declarations whose parameter text was checked by the preamble parser.
      if(mandatory && !environment && /^(?:g?def|(?:new|renew|provide)command|DeclareRobustCommand)$/.test(command.declaration)){
        const token=/^(?:\\(?:[A-Za-z]+|[^\r\n])|[^\s\\{}%#$&_^~])/u.exec(source.slice(start))?.[0];
        if(!token)return null;
        offset=start+token.length;
        result.push({...slot,from:start,to:offset,present:true,value:token,unbraced:true});
        continue;
      }
      if(mandatory)return null;
      result.push({...slot,from:offset,to:offset,present:false,value:''});
      continue;
    }
    const end=slot.pair?readGroup(source,start,...slot.pair)?.end??-1:groupEnd(source,start);
    if(end<0)return null;
    result.push({...slot,from:start+1,to:end-1,present:true,value:source.slice(start+1,end-1)});
    offset=end;
  }
  if(close?offset>close.start:requireEnd&&source.slice(offset).trim())return null;
  return {end:offset,slots:result};
}

export function editCommandArguments(source,command,call,values){
  let next='',offset=0;
  for(const [index,slot] of call.slots.entries()){
    const {value,present}=values[index];
    if(slot.kind==='m'&&!present)return null;
    if(present===slot.present&&(!present||value===slot.value))continue;
    next+=source.slice(offset,slot.from);
    offset=slot.to;
    if(slot.kind==='s'){
      if(present)next+='*';
    }else if(present){
      const mandatory=slot.kind==='m';
      const pair=slot.pair??(mandatory?'{}':'[]');
      const group=pair[0]+value+pair[1];
      if(!mandatory&&groupEnd('{'+value+'}',0)!==value.length+2)return null;
      if(slot.pair){
        if(readGroup(group,0,...pair)?.end!==group.length)return null;
        if(command.package==='tasks'&&!/^[1-9]\d*$/.test(value))return null;
      }else if(groupEnd(group,0)!==group.length)return null;
      next+=slot.present&&!slot.unbraced?value:group;
    }else{
      // A removed option owns its two delimiters only. Keep trivia between arguments.
      next=next.slice(0,-1);
      offset++;
    }
  }
  next+=source.slice(offset);
  const rebuilt=commandArguments(next,command);
  return rebuilt?.slots.every((slot,index)=>slot.present===values[index].present&&
    (!slot.present||slot.kind==='s'||slot.value===values[index].value))?next:null;
}
