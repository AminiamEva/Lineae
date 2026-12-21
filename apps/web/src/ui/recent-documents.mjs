import {storedHandles} from '../project/handle-storage.mjs';
import {getLanguage,t} from './i18n.mjs';

const storageKey='lineae:recent-documents:v1';
const handlePrefix='lineae:document-engine:handle:';
const sessionHandles=new Map();
let sessionEntries=[];
let sessionOnly=false;

export function recentDocuments(){
  if(sessionOnly)return sessionEntries;
  try {
    const rows=JSON.parse(localStorage.getItem(storageKey)??'[]');
    if(Array.isArray(rows))return rows.filter(row=>row&&typeof row.id==='string'&&typeof row.name==='string'&&Number.isFinite(new Date(row.date).getTime())&&typeof row.date==='number'&&(!row.path||typeof row.path==='string')).slice(0,12);
  } catch {}
  return sessionEntries;
}

export function rememberDocument(name,handle,key,previousId){
  const path=handle?.nativePath;
  const browserId=key?.startsWith(handlePrefix)?key.slice(handlePrefix.length):undefined;
  const id=path?'path:'+path:browserId??key??'name:'+name;
  const history=recentDocuments();
  const favorite=history.find(entry=>entry.id===id||entry.id===previousId)?.favorite;
  const row={id,name,date:Date.now(),path,browserId,favorite};
  sessionEntries=[row,...history.filter(entry=>entry.id!==id&&entry.id!==previousId)].slice(0,12);
  if(handle)sessionHandles.set(id,handle);
  for(const old of sessionHandles.keys())if(!sessionEntries.some(entry=>entry.id===old))sessionHandles.delete(old);
  saveHistory(sessionEntries);
}

export function toggleFavorite(id){
  saveHistory(recentDocuments().map(row=>row.id===id?{...row,favorite:!row.favorite}:row));
}

function saveHistory(entries){
  sessionEntries=entries;
  try {localStorage.setItem(storageKey,JSON.stringify(sessionEntries));sessionOnly=false;} catch {sessionOnly=true;}
}

export async function resolveRecentDocument(row){
  let handle=sessionHandles.get(row.id);
  if (!handle && row.path && window.lineaeDesktop?.openRecentDocument) {
    return window.lineaeDesktop.openRecentDocument(row.path,getLanguage()==='en');
  }
  if(!handle&&row.browserId){
    try {handle=(await storedHandles('readonly',(store,read)=>read(store.get(row.browserId))))?.handle;} catch {}
  }
  if (!handle) {
    throw new Error(t('请通过「打开文件」重新授权','Use Open File to restore access')+' · '+row.name);
  }
  if (handle.requestPermission && await handle.queryPermission?.({mode:'read'})!=='granted' &&
      await handle.requestPermission({mode:'read'})!=='granted') {
    throw new Error(t('需要读取此文件的权限','Permission to read this file is required'));
  }
  return {handle,file:await handle.getFile()};
}

export function recentDate(timestamp){
  const now=new Date(),date=new Date(timestamp);
  if(date.toDateString()===now.toDateString())return t('今天','Today');
  now.setDate(now.getDate()-1);
  if(date.toDateString()===now.toDateString())return t('昨天','Yesterday');
  return date.toLocaleDateString(getLanguage());
}
