import {packageObjects,packageObjectChange} from './package-objects.mjs';
import {parseDocument} from './document.mjs';
import {configurationModules,declarationEdit,moduleDeclarations} from './document-modules.mjs';
import {eolAt} from './eol.mjs';
import {maskOpaqueSource} from './source-structure.mjs';

const descriptors=new Map(configurationModules.map(descriptor=>[descriptor.id,descriptor]));
export const moduleDescriptor=id=>descriptors.get(id);

export function mergeModuleChanges(text,changes){
  const edits=changes.filter(change=>change&&text.slice(change.from,change.to)!==change.insert)
    .sort((a,b)=>a.from-b.from||a.to-b.to);
  if(!edits.length)return null;
  const from=edits[0].from,to=edits.at(-1).to;
  let cursor=from,insert='';
  for(const edit of edits){
    if(edit.from<cursor||edit.from<0||edit.to<edit.from||edit.to>text.length)throw new Error('group');
    insert+=text.slice(cursor,edit.from)+edit.insert;
    cursor=edit.to;
  }
  return {from,to,insert};
}

function sourceLines(text){
  const starts=[0];
  for(const match of text.matchAll(/\r\n|\r|\n/g))starts.push(match.index+match[0].length);
  return position=>{
    let lo=0,hi=starts.length;
    while(lo+1<hi){
      const at=(lo+hi)>>1;
      if(starts[at]<=position)lo=at;
      else hi=at;
    }
    return {line:lo+1,excerpt:text.slice(starts[lo],starts[lo+1]??text.length).trim().slice(0,120)};
  };
}

export function fieldText(text,original,value,from){
  return original!==undefined&&value===original.replace(/\r\n|\r/g,'\n')
    ?original:value.replace(/\r\n|\r|\n/g,eolAt(text,from));
}

export function documentModule(bridge,dialog){
  let context,parsed,cache,locate,opaque,objects;
  const session={
    get text(){return context.text;},
    get filename(){return context.path??'';},
    get assets(){return context.assets??[];},
    get engine(){return context.engine??'xelatex';},
    get full(){return Boolean(parsed?.end);},
    get preamble(){return session.full?parsed.start:'';},
    get editable(){return Boolean(parsed&&(parsed.end||context.fragment));},
    location(position){return locate(position);},
    refresh(){
      context=bridge.read();
      parsed=parseDocument(context.text,{fragment:context.fragment});
      cache=new Map();
      opaque=objects=undefined;
      locate=sourceLines(context.text);
    },
    records(id){
      if(cache.has(id))return cache.get(id);
      const descriptor=moduleDescriptor(id);
      const source=descriptor.documentWide?(session.editable?session.text:''):session.preamble;
      if(descriptor.documentWide)opaque??=maskOpaqueSource(source);
      const entries=id==='task-settings'?[]:moduleDeclarations(source,descriptor).filter(record=>
        !descriptor.documentWide||source[record.from]===opaque[record.from]);
      if(session.full&&(id==='task-settings'||id==='figure-settings')){
        objects??=packageObjects(parsed.start,source.slice(parsed.start.length,source.length-parsed.end.length));
        entries.push(...(id==='task-settings'?objects.tasks:objects.figures).filter(record=>source[record.from]===opaque[record.from]));
        entries.sort((a,b)=>a.from-b.from);
      }
      cache.set(id,entries);
      return entries;
    },
    change(id,record,values,command=record?.command,flags={}){
      const descriptor=moduleDescriptor(id);
      const source=descriptor.documentWide?session.text:session.preamble;
      if(!record&&!session.full)throw new Error('document');
      const edits=values?.map((value,index)=>{
        const field=record?.fields[index];
        return value===null?null:fieldText(source,field?.value,value,field?.from);
      });
      if(record?.signature)return packageObjectChange(source,record,edits);
      return declarationEdit(source,descriptor,{...flags,record,command,values:edits,remove:!values});
    },
    apply(...changes){
      const change=mergeModuleChanges(session.text,changes);
      if(!change)return false;
      const draft=session.text.slice(0,change.from)+change.insert+session.text.slice(change.to);
      const next=parseDocument(draft,{fragment:context.fragment});
      if(!next||session.full&&!next.end)throw new Error('document');
      const documentWide=!session.full||change.from>=parsed.start.length||change.to>parsed.start.length;
      if(!bridge.commit(context,{draft,change,preamble:next.start},documentWide))throw new Error('stale');
      session.refresh();
      return true;
    },
    jump(from,to=from){
      dialog.close();
      bridge.openSource(context,from,to);
    },
  };
  session.refresh();
  return session;
}
