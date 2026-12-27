import {handleStorageId} from '../project/handle-storage.mjs';

export function fileConflictKind(error) {
  const message=String(error?.message??error);
  if(/(?:file|directory) changed on disk|file changed before save|file changed during atomic save|save committed but requires review|displaced file changed/i.test(message))return 'changed';
  if(error?.name==='NotFoundError'||error?.code==='ENOENT'||/file missing on disk|file is no longer present|no such file or directory|os error [23]\b/i.test(message))return 'missing';
  if(['NoModificationAllowedError','NotReadableError','NotAllowedError'].includes(error?.name)||
    ['EBUSY','ETXTBSY','EROFS','EACCES','EPERM'].includes(error?.code)||
    /file is in use|file is read-only|project is busy|save lock unavailable|read-only file system|access is denied|permission denied|os error (32|33)\b/i.test(message))return 'busy';
  return null;
}

// Permissions and locks may suspend a save while the editor reloads buffers.
function snapshotBytes(value) {
  if(ArrayBuffer.isView(value))return new Uint8Array(value.buffer,value.byteOffset,value.byteLength).slice();
  if(value instanceof ArrayBuffer)return new Uint8Array(value.slice(0));
  return value;
}

export async function writeBrowserFile(handle,contents,{expected,requestPermission=false}={}) {
  contents=snapshotBytes(contents);
  expected=Array.isArray(expected)?expected.slice():snapshotBytes(expected);
  const read=handle.getFile?async()=>new Uint8Array(await (await handle.getFile()).arrayBuffer()):null;
  async function write() {
    const options={mode:'exclusive'};
    let writer;
    try {writer=await handle.createWritable(options);}
    catch(error){
      if(error?.name!=='NotAllowedError'||!requestPermission||!handle.requestPermission)throw error;
      if(await handle.requestPermission({mode:'readwrite'})!=='granted')throw error;
      writer=await handle.createWritable(options);
    }
    try {
      const baseline=expected??await read?.();
      const verify=async()=>{
        if(baseline===undefined||!read)return;
        const current=await read();
        if(current.length!==baseline.length||current.some((byte,index)=>byte!==baseline[index])){
          throw new Error('File changed on disk');
        }
      };
      if(expected!==undefined)await verify();
      await writer.write(contents);
      await verify();
      await writer.close();
    }catch(error){
      try{await writer.abort?.();}catch{}
      throw error;
    }
  }
  const locks=globalThis.navigator?.locks;
  if(!locks)return write();
  const id=await handleStorageId(handle).catch(()=>null);
  return locks.request('lineae:write:'+(id??'unidentified'),{ifAvailable:true},lock=>{
    if(!lock)throw new DOMException('File is in use by another Lineae editor','NoModificationAllowedError');
    return write();
  });
}
