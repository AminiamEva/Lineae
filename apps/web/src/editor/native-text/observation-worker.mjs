import {projectMixedDocument,projectMixedSnapshot} from './projection.mjs';
import {packObservation} from './observation-transfer.mjs';

let accepted=null,candidate=null;
self.onmessage=({data})=>{
  const {type,id,key}=data;
  try{
    if(type==='release'||type==='accept'){
      if(candidate?.key===key){
        if(type==='accept')accepted=candidate.value;
        candidate=null;
      }
      return;
    }
    if(type==='prepare'){
      const {source,project,pending,markers}=data;
      const value=project?projectMixedSnapshot({...project,source},accepted,pending,markers):
        projectMixedDocument(source,{previous:accepted??[],keepThrough:pending?.offset,...markers});
      candidate={key,value};
      let drawings=false,terminal=false,editable=false;
      for(const entry of value?.owners.values()??[]){
        drawings ||= Boolean(entry.drawing);
        terminal ||= Boolean(entry.glyph?.terminal);
        editable ||= Boolean(entry.drawing||entry.atom&&['frac','sqrt','token','cell'].includes(entry.atom.kind));
      }
      self.postMessage({id,value:value&&{key,kind:value.kind,projection:value.projection,files:value.files,
        supported:value.owners.size>0&&(value.kind!=='math'||editable),drawings,terminal}});
      return;
    }
    if(type!=='read'||candidate?.key!==key||!candidate.value)throw Error('Expired document observation');
    const {data:result,buffers}=packObservation(candidate.value);
    self.postMessage({id,value:result},buffers);
  }catch(error){
    self.postMessage({id,error:String(error?.message??error)});
  }
};
