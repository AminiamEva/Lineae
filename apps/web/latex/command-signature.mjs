import {algorithmEnd,groupEnd} from './source-structure.mjs';
import {environmentEnd,trivia} from './tblr.mjs';

export function validateReplacement(body,arity){
  if (groupEnd('{'+body+'}',0)!==body.length+2 ||
      [...body.matchAll(/\\[\s\S]|%[^\r\n]*|##|#([1-9])?/g)]
        .some(match=>match[0][0]==='#' && match[0]!=='##' && (match[1]===undefined || Number(match[1])>arity)))
    throw new Error('replacement');
}

export function documentCommandSignature(source){
  const slots=[];
  for(let offset=trivia(source,0);offset<source.length;offset=trivia(source,offset)){
    const long=source[offset]==='+';
    if(long)offset=trivia(source,offset+1);
    const kind=source[offset++];
    let slot;
    if(kind==='m'||kind==='o'||kind==='O'||kind==='s')slot={kind};
    else if(kind==='g'||kind==='G')slot={kind:kind==='g'?'o':'O',pair:'{}'};
    else if(kind==='t'){
      offset=trivia(source,offset);
      const token=/^(?:\\[A-Za-z]+|[*!?+,;:/-])/.exec(source.slice(offset))?.[0];
      if(!token)return null;
      offset+=token.length;
      slot={kind:'s',token,label:['包含 '+token,'Include '+token]};
    }else if(['d','D','r','R'].includes(kind)){
      offset=trivia(source,offset);
      const open=source[offset++];
      offset=trivia(source,offset);
      const pair=open+source[offset++];
      if(!['[]','()','<>','||'].includes(pair))return null;
      slot={kind:kind==='D'?'O':kind==='d'?'o':'m',pair};
    }else return null;
    if(long){
      if(slot.kind==='s')return null;
      slot.long=true;
    }
    if(kind==='O'||kind==='R'||kind==='D'||kind==='G'){
      const from=trivia(source,offset);
      const end=source[from]==='{'?groupEnd(source,from):-1;
      if(end<0)return null;
      slot.defaultValue=source.slice(from+1,end-1);
      offset=end;
    }
    slots.push(slot);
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

// A delimited xparse argument may nest, but braces hide delimiter tokens.
function argumentEnd(source,start,pair){
  if(!pair||pair==='[]'||pair==='{}')return groupEnd(source,start);
  let depth=1;
  const tokens=/%[^\r\n]*|\\[\s\S]|[{}()<>|]/g;
  tokens.lastIndex=start+1;
  for(let token;(token=tokens.exec(source));){
    const value=token[0];
    if(value==='{'){
      const end=groupEnd(source,token.index);
      if(end<0)return -1;
      tokens.lastIndex=end;
    }else if(value==='}')return -1;
    else if(value===pair[0]&&pair[0]!==pair[1])depth++;
    else if(value===pair[1]&&!--depth)return tokens.lastIndex;
  }
  return -1;
}

export function commandArguments(source,command,{requireEnd=true}={}){
  const environment=command.kind==='environment';
  const opening=environment?'\\begin{'+command.name+'}':'\\'+command.name;
  if(!source.startsWith(opening))return null;
  const head=opening.length;
  if(!environment&&/[A-Za-z@]/.test(source[head]??''))return null;
  let close=null;
  if(environment){
    if(command.package&&['algorithm','algorithm*','algorithmic'].includes(command.name)){
      const end=algorithmEnd(source,command.name,head);
      if(end)close={start:end.index,end:end.end};
    }else close=environmentEnd(source,0,command.name);
  }
  if(environment&&(!close||requireEnd&&source.slice(close.end).trim()))return null;
  const slots=commandParameterSlots(command);
  if(!slots)return null;
  const result=[];
  let offset=head;
  for(const slot of slots){
    const start=trivia(source,offset);
    if(slot.kind==='s'){
      const token=slot.token??'*',end=start+token.length;
      const present=source.startsWith(token,start)&&!(token[0]==='\\'&&/[A-Za-z@]/.test(source[end]??''));
      result.push({...slot,from:present?start:offset,to:present?end:offset,present,value:''});
      if(slot.required&&!present)return null;
      if(present)offset=end;
      continue;
    }
    const mandatory=slot.kind==='m',opening=slot.pair?.[0]??(mandatory?'{':'[');
    if(source[start]!==opening){
      // TeX takes one token for an undelimited parameter. Limit this to
      // checked declarations and explicitly registered single-token fields.
      if(mandatory && !environment && (slot.singleToken||/^(?:g?def|(?:new|renew|provide)command|DeclareRobustCommand)$/.test(command.declaration))){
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
    const end=argumentEnd(source,start,slot.pair);
    if(end<0)return null;
    result.push({...slot,from:start+1,to:end-1,present:true,value:source.slice(start+1,end-1)});
    offset=end;
  }
  if(close?offset>close.start:requireEnd&&source.slice(offset).trim())return null;
  return {end:offset,slots:result};
}

export function editCommandArguments(source,command,call,values,suffix=null){
  let next='',offset=0;
  for(const [index,slot] of call.slots.entries()){
    const {value,present}=values[index];
    if(slot.kind==='m'&&!present)return null;
    if(present===slot.present&&(!present||value===slot.value))continue;
    next+=source.slice(offset,slot.from);
    offset=slot.to;
    if(slot.kind==='s'){
      if(present)next+=slot.token??'*';
    }else if(present){
      const [open,close]=slot.pair??(slot.kind==='m'?'{}':'[]');
      const group=open+value+close;
      if(slot.kind!=='m'&&groupEnd('{'+value+'}',0)!==value.length+2)return null;
      if(slot.pair&&command.package==='tasks'&&!/^[1-9]\d*$/.test(value))return null;
      if(argumentEnd(group,0,slot.pair)!==group.length)return null;
      next+=slot.present&&!slot.unbraced?value:group;
    }else{
      // A removed option owns its two delimiters only. Keep trivia between arguments.
      next=next.slice(0,-1);
      offset++;
    }
  }
  next+=source.slice(offset);
  // Removing a final argument may fuse a control word with following text
  // or make the next cell's opening bracket part of the call.
  if(suffix!==null&&/\\[A-Za-z@]+$/.test(next)&&/^[A-Za-z@]/.test(suffix))next+=' ';
  const rebuilt=suffix===null?commandArguments(next,command):
    commandArguments(next+suffix,command,{requireEnd:false});
  if(suffix!==null&&(!rebuilt||rebuilt.end>next.length||trivia(next,rebuilt.end)!==next.length))return null;
  return rebuilt?.slots.every((slot,index)=>slot.present===values[index].present&&
    (!slot.present||slot.kind==='s'||slot.value===values[index].value))?next:null;
}
