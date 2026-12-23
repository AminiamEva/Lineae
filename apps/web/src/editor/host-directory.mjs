import {DirectoryHandleAdapter} from '../project/project.mjs';
import {projectPath} from '../project/paths.mjs';
import {handleStorageId} from '../project/handle-storage.mjs';

const encode=text=>new TextEncoder().encode(text);
const equal=(a,b)=>a.length===b.length&&a.every((byte,i)=>b[i]===byte);
async function fingerprint(bytes){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    byte=>byte.toString(16).padStart(2,'0')).join('');
}

// Only the host window has this capability. Never put a directory handle,
// local path, or the disk baseline in a collaboration request.
export async function hostDirectory(local){
  if(!local?.adapter && !window.showDirectoryPicker)throw Error('Hosting requires a browser with folder write access.');
  const adapter=local?.adapter??new DirectoryHandleAdapter(
    await window.showDirectoryPicker({mode:'readwrite',id:'lineae-sharing'}));
  const handle=adapter.handle;
  if(handle.requestPermission && await handle.requestPermission({mode:'readwrite'})!=='granted')
    throw new DOMException('Directory is not writable','NotAllowedError');
  const root=adapter.root??await handleStorageId(handle).catch(()=>null);
  const baseline=new Map();
  if(local?.adapter){
    for(const [path,bytes] of local.original)baseline.set(path,bytes);
  }else if(local?.originalHandle){
    try{
      const file=await adapter.resolve(local.main);
      if(await file.isSameEntry(local.originalHandle))baseline.set(local.main,local.originalBytes);
    }catch(e){if(e.name!=='NotFoundError')throw e;}
  }
  return {adapter,baseline,root};
}

// The server's acknowledgement means "available for transfer". Only a closed
// writer advances the local revision. Serialize overlapping notifications and
// coalesce continuous typing without postponing the first write indefinitely.
export function hostWriter(directory,project,request,report){
  const {adapter,baseline,root}=directory;
  const key=root&&'lineae:shared-disk:'+root+':'+project;
  let hashes=new Map();
  try{if(key)hashes=new Map(JSON.parse(localStorage.getItem(key)??'[]'));}catch{}
  const versions=Object.create(null),assets=new Set();
  let saved=-1,wanted=-1,running,timer,closed=false,failed=false,verify=false,disconnected=false;
  async function write(path,bytes,source){
    if(projectPath(path)!==path)throw Error('Invalid project path');
    const expected=baseline.get(path);
    let current;
    try{current=await adapter.read(path);}
    catch(error){if(error.name!=='NotFoundError')throw error;}
    if(closed)return;
    if(current){
      if(!equal(current,bytes)){
        if(!source || !(expected?equal(expected,current):hashes.get(path)===await fingerprint(current)))
          throw Error('File changed on disk: '+path);
        if(closed)return;
        await adapter.write(path,bytes,current);
      }
    }else{
      if(expected||hashes.has(path))throw Error('File missing on disk: '+path);
      // Only the owner can supply source files. Editors can add images, but
      // must never be able to create scripts or hidden configuration files.
      if(path.split('/').some(part=>part.startsWith('.')) ||
        !(source?/\.(tex|bib)$/i:/\.(png|jpe?g|webp|gif|avif|pdf)$/i).test(path))
        throw Error('Cannot create this file automatically: '+path);
      let parent=adapter.handle;
      for(const name of path.split('/').slice(0,-1))
        parent=await parent.getDirectoryHandle(name,{create:true});
      if(closed)return;
      await adapter.create(path,bytes);
    }
    baseline.set(path,bytes);
    if(key && source){
      hashes.set(path,await fingerprint(bytes));
      try{localStorage.setItem(key,JSON.stringify([...hashes]));}catch{}
    }
  }
  async function drain(){
    do{
      const delta=verify?{}:{versions,assets:[...assets]};
      verify=false;
      let snapshot;
      try{snapshot=await request(delta);disconnected=false;}
      catch(error){
        disconnected=error.name==='TypeError'||error.name==='TimeoutError';
        throw error;
      }
      if(closed)return;
      // A new image must reach disk before a source that references it.
      for(const {path,base64} of snapshot.assets){
        await write(path,Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),false);
        if(closed)return;
        assets.add(path);
      }
      for(const file of snapshot.files){
        if(file.source===undefined)continue;
        await write(file.path,encode((file.bom?'\uFEFF':'')+file.source),true);
        if(closed)return;
        versions[file.id]=file.version;
      }
      saved=snapshot.tick;
      failed=false;
    }while(!closed && (saved<wanted||verify));
    return saved;
  }
  function flush(full=false){
    clearTimeout(timer);
    timer=null;
    if(closed)return Promise.reject(Error('Sharing ended'));
    verify||=full;
    if(!running)running=drain().catch(error=>{failed=true;throw error;}).finally(()=>{running=null;});
    return running;
  }
  return {
    directory,
    get paused(){return failed;},
    get dirty(){return failed||!!running||!!timer||wanted>saved;},
    update(tick){
      if(closed || tick==null || tick<=saved)return;
      wanted=Math.max(tick,wanted);
      // Retry only a failed transfer on a fresh server event. Disk errors
      // require an explicit retry, never repeated background overwrites.
      if(!running&&!timer&&(!failed||disconnected))timer=setTimeout(()=>flush().catch(report),saved<0?0:800);
    },
    flush,
    close(){closed=true;clearTimeout(timer);timer=null;},
    forget(){try{if(key)localStorage.removeItem(key);}catch{}},
  };
}
