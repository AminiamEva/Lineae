import {storedHandles} from '../project/handle-storage.mjs';
import {t} from './i18n.mjs';

const maxUnpinned=24;
const newestFirst=(a,b)=>b.accessedAt-a.accessedAt;

export async function listRecentFiles() {
  if(window.lineaeDesktop?.listRecentFiles)return (await window.lineaeDesktop.listRecentFiles()).sort(newestFirst);
  if(!window.indexedDB)return [];
  return storedHandles('readonly',async(store,read)=>{
    const entries=await read(store.getAll());
    return entries.flatMap(({id,handle,recent})=>recent?[{id,name:handle.name,...recent}]:[]).sort(newestFirst);
  });
}

export async function editRecentFile(kind,id,action) {
  if(!id)return;
  if(window.lineaeDesktop?.editRecentFile)return window.lineaeDesktop.editRecentFile(kind,id,action);
  if(!id.startsWith('browser:'))return;
  return storedHandles('readwrite',async(store,read)=>{
    const entries=await read(store.getAll());
    const entry=entries.find(item=>item.id===id);
    if(!entry)return;
    if(action==='touch')entry.recent={kind,accessedAt:Date.now(),pinned:entry.recent?.pinned??false};
    else if(action==='remove')delete entry.recent;
    else if(entry.recent)entry.recent.pinned=action==='pin';
    store.put(entry);
    const expired=entries.filter(item=>item.recent&&!item.recent.pinned)
      .sort((a,b)=>newestFirst(a.recent,b.recent)).slice(maxUnpinned);
    for(const item of expired){
      delete item.recent;
      store.put(item);
    }
  });
}

export async function recentBrowserHandle(entry, mode) {
  const stored=await storedHandles('readonly',(store,read)=>read(store.get(entry.id)));
  if(!stored?.recent)throw new DOMException(t('此记录已移除','This recent item was removed'),'NotFoundError');
  const {handle}=stored;
  if(handle.requestPermission && await handle.requestPermission({mode})!=='granted'){
    throw new DOMException(t('无法访问文件，请重新浏览并选择','Access denied. Browse and select the item again.'),'NotAllowedError');
  }
  return handle;
}
