import {delimiters} from './tblr.mjs';
import {groupEnd} from './source-structure.mjs';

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
