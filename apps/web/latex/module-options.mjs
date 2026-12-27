import {delimiters} from './tblr.mjs';
import {groupEnd,staticCommands} from './source-structure.mjs';
import {packageDeclarations} from './packages.mjs';

export function splitOptionList(source){
  if(/(^|[^\\])(?:\\\\)*%/.test(source))return null;
  const commas=delimiters(source,[','],true);
  if(!commas)return null;
  let start=0;
  return [...commas,{index:source.length,end:source.length}].map(token=>{
    const from=start,to=token.index,raw=source.slice(from,to);
    start=token.end;
    return {raw,from,to};
  });
}

export function optionParts(source){
  const parts=splitOptionList(source);
  if(!parts)return null;
  return parts.map(part=>{
    const equal=delimiters(part.raw,['='],true)?.[0];
    return {...part,key:part.raw.slice(0,equal?.index??part.raw.length).trim(),
      value:equal?part.raw.slice(equal.end).trim():null};
  });
}

export function writeOptionList(rows){
  const raw=rows.map(({original,key,value,flag})=>{
    key=key.trim();
    const setting=flag?null:value;
    if(original&&key===original.key&&setting===original.value)return original.raw;
    if(!key&&!setting)return '';
    if(!key||/[,={}\[\]\\%]/.test(key))throw new Error('name');
    if(setting!==null&&(groupEnd('['+setting+']',0)!==setting.length+2||
        delimiters(setting,[','],true)?.length!==0))throw new Error('group');
    const before=original?.raw.match(/^\s*/)?.[0]??'';
    const after=original?.raw.trim()?original.raw.match(/\s*$/)[0]:'';
    return before+key+(setting===null?'':'='+setting)+after;
  });
  return raw.join(',');
}

// Only an isolated declaration can be commented without hiding other TeX.
// A grouped load is one statement with one option list and one release date.
export function canDisableLoad(source,record){
  if(record.readOnly||!['usepackage','RequirePackage'].includes(record.command))return false;
  const start=Math.max(source.lastIndexOf('\n',record.from-1),source.lastIndexOf('\r',record.from-1))+1;
  return !source.slice(start,record.from).trim()&&/^[ \t]*(?:%|[\r\n]|$)/.test(source.slice(record.to));
}

export function disabledPackageLoads(source){
  if(!/%\\(?:usepackage|RequirePackage)\b/.test(source))return [];
  const candidates=new Map();
  // Probe the lexical scope without activating any of the commented text.
  // The marker occupies the same number of characters as the replaced prefix.
  const probe=source.replace(/^([ \t]*)%(\\(?:usepackage|RequirePackage)\b)/gm,(_,space,command,index)=>{
    candidates.set(index+space.length,command.slice(1));
    return space+'\\relax%'.padEnd(command.length+1);
  });
  const rows=[];
  for(const token of staticCommands(probe)){
    if(token.value==='\\endinput')break;
    const from=token.index,command=candidates.get(from);
    if(!command)continue;
    const lines=/^%[^\r\n]*(?:(?:\r\n|\r|\n)%(?!\\(?:usepackage|RequirePackage)\b)[^\r\n]*)*/.exec(source.slice(from))[0];
    const enabled=lines.replace(/^%/gm,'');
    const declarations=packageDeclarations(enabled,{includeLoadInputs:true}).filter(item=>item.from===0);
    const first=declarations[0];
    if(!first||declarations.some(item=>item.opaque||!item.name.match(/^[A-Za-z0-9_./-]+$/))||
      /[\\#]/.test(first.releaseRaw??'')||!/^[ \t]*(?:%|[\r\n]|$)/.test(enabled.slice(first.to)))continue;
    const insert=enabled.slice(0,first.to);
    const original=insert.replace(/(^|\r\n|\r|\n)/g,'$1%');
    if(!lines.startsWith(original))continue;
    rows.push({from,to:from+original.length,command,source:original,disabled:true,
      label:declarations.map(item=>item.name).join(', '),fields:[]});
  }
  return rows;
}

export function togglePackageLoad(source,record){
  if(source.slice(record.from,record.to)!==record.source)throw new Error('stale');
  if(record.disabled){
    const disabled=disabledPackageLoads(source).find(item=>item.from===record.from);
    if(disabled?.source!==record.source)throw new Error('stale');
    return {from:record.from,to:record.to,insert:record.source.replace(/^%/gm,'')};
  }
  if(!canDisableLoad(source,record))throw new Error('group');
  const insert=record.source.replace(/(^|\r\n|\r|\n)/g,'$1%');
  const draft=source.slice(0,record.from)+insert+source.slice(record.to);
  if(!disabledPackageLoads(draft).some(item=>item.from===record.from&&item.source===insert))throw new Error('group');
  return {from:record.from,to:record.to,insert};
}

export function removePackageFromList(list,name){
  const parts=splitOptionList(list);
  if(!parts||parts.some(part=>!/^[A-Za-z0-9_./-]+$/.test(part.raw.trim())))throw new Error('group');
  const at=parts.findIndex(part=>part.raw.trim()===name);
  if(at<0)throw new Error('stale');
  if(parts.length===1)return null;
  const from=at===0?parts[at].from:parts[at].from-1;
  const to=at===0?parts[at].to+1:parts[at].to;
  return list.slice(0,from)+list.slice(to);
}
