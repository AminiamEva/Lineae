import {unpackObservation} from './observation-transfer.mjs';

export function createObservationClient(){
  let worker=null,sequence=0;
  const waiting=new Map();
  function close(error=new Error('Document session closed')){
    worker?.terminate();
    worker=null;
    for(const request of waiting.values())request.reject(error);
    waiting.clear();
  }
  function request(type,key,payload,buffers=[]){
    if(!worker){
      // Desktop and Pages both serve this asset beside the editor's index.
      const url=new URL('./native-tex-projection.mjs',document.baseURI);
      url.search=new URL(import.meta.url).search;
      const active=new Worker(url,{type:'module',name:'Lineae document positions'});
      worker=active;
      active.onmessage=({data})=>{
        const job=waiting.get(data.id);
        if(!job)return;
        waiting.delete(data.id);
        if(data.error)job.reject(new Error(data.error));
        else job.resolve(data.value);
      };
      active.onerror=event=>{if(worker===active)close(new Error(event.message||'Cannot start document position worker'));};
      active.onmessageerror=()=>{if(worker===active)close(new Error('Unreadable document positions'));};
    }
    const id=++sequence;
    return new Promise((resolve,reject)=>{
      waiting.set(id,{resolve,reject});
      try{worker.postMessage({type,id,key,...payload},buffers);}
      catch(error){waiting.delete(id);reject(error);}
    });
  }
  return {
    async prepare(snapshot,pending,markers){
      const key=++sequence,buffers=[];
      let project;
      if(snapshot.files?.length){
        const files=[];
        for(const file of snapshot.files){
          if(file.path===snapshot.mainFile||!/\.tex$/i.test(file.path)||file.bytes.length>2*1024*1024||
              snapshot.editablePaths&&!snapshot.editablePaths.has(file.path))continue;
          const bytes=Uint8Array.from(file.bytes);
          files.push({path:file.path,bytes});buffers.push(bytes.buffer);
        }
        project={files,mainFile:snapshot.mainFile,fragment:snapshot.fragment};
      }
      return request('prepare',key,{source:snapshot.source,project,pending,markers},buffers);
    },
    async read(key,current){
      const packet=await request('read',key,{});
      return current()?unpackObservation(packet,current):null;
    },
    finish(key,accepted=false){worker?.postMessage({type:accepted?'accept':'release',key});},
    close,
  };
}
