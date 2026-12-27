import {maskOpaqueSource,sourceStructure} from './source-structure.mjs';
import {referenceAt} from './reference-commands.mjs';

export function referenceIndex(source){
  const view=maskOpaqueSource(source);
  const records=new Map();
  const add=(key,item)=>{
    const record=records.get(key)??{key,labels:[],references:[]};
    record[item.kind==='label'?'labels':'references'].push(item);
    records.set(key,record);
  };
  for(const token of sourceStructure(view,{groupMath:false})){
    if(token.kind!=='command')continue;
    const ranges={args:[],options:[]};
    const reference=referenceAt(source,token.index,ranges);
    if(!reference)continue;
    const {kind,command,end}=reference;
    const item={kind,command,from:token.index,to:end};
    if(command==='hyperref'&&ranges.options[0]){
      const key=reference.options[0].trim();
      if(/^[^\s\\{}%,=#\]]+$/.test(key))add(key,{...item,range:ranges.options[0]});
    }else if(kind==='label'||kind==='ref'){
      for(const [index,argument] of reference.args.entries()){
        for(const key of (reference.keys&&index===0?argument.split(',').map(key=>key.trim()):[argument])){
          if(key)add(key,{...item,range:ranges.args[index]});
        }
      }
    }
  }
  return records;
}

export function renameReference(source,index,key,next){
  next=next.trim();
  if(next===key)return [];
  if(!/^[^\s\\{}%,=#\]]+$/.test(next))throw new Error('name');
  const entry=index.get(key);
  if(!entry||entry.labels.length!==1||index.has(next))throw new Error('label');
  const ranges=new Map([...entry.labels,...entry.references].map(item=>[item.range.from,item.range]));
  return Array.from(ranges.values(),({from,to})=>{
    const value=source.slice(from,to);
    if(!value.split(',').some(part=>part.trim()===key)&&value.trim()!==key)throw new Error('stale');
    if(value.trim()===key)return {from,to,insert:value.replace(key,()=>next)};
    if(/(^|[^\\])(?:\\\\)*%/.test(value))throw new Error('group');
    return {from,to,insert:value.split(',').map(part=>part.trim()===key?
      part.slice(0,part.indexOf(key))+next+part.slice(part.indexOf(key)+key.length):part).join(',')};
  });
}
