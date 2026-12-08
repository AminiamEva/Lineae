function result(request) {
  return new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

export async function storedHandles(mode, operation) {
  const opening=indexedDB.open('lineae-project-directories',1);
  opening.onupgradeneeded=()=>opening.result.createObjectStore('roots',{keyPath:'id'});
  const db=await result(opening);
  try {
    const tx=db.transaction('roots',mode);
    const completed=new Promise((resolve,reject)=>{
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
    });
    const [value]=await Promise.all([operation(tx.objectStore('roots'),result),completed]);
    return value;
  } finally {db.close();}
}

export async function handleStorageId(handle) {
  if(!handle?.isSameEntry || !globalThis.indexedDB)return null;
  async function findRoot() {
    const entries=await storedHandles('readonly',(store,read)=>read(store.getAll()));
    for(const entry of entries){
      if(handle.kind!==entry.handle.kind)continue;
      try{if(await handle.isSameEntry(entry.handle))return entry.id;}
      catch(error){if(error.name!=='NotFoundError')throw error;}
    }
    const id='browser:'+crypto.randomUUID();
    await storedHandles('readwrite',store=>store.add({id,handle}));
    return id;
  }
  return navigator.locks?navigator.locks.request('lineae-project-directory-identity',findRoot):findRoot();
}
