import {storedHandles} from '../project/handle-storage.mjs';
import {getLanguage,t} from './i18n.mjs';

const storageKey='lineae:recent-documents:v1';
const handlePrefix='lineae:document-engine:handle:';
const sessionHandles=new Map();
let sessionEntries=[];
let sessionOnly=false;

function uniqueRows(rows){
  const seen=new Set();
  return rows.sort((a,b)=>b.date-a.date).filter((row,index)=>{
    if(seen.has(row.id))return false;
    seen.add(row.id);
    return index<12||row.favorite;
  });
}

export function recentDocuments(){
  const rows=sessionOnly?sessionEntries:(()=>{
    try {
      const stored=JSON.parse(localStorage.getItem(storageKey)??'[]');
      if(Array.isArray(stored))return stored;
    } catch {}
    return sessionEntries;
  })();
  const history=uniqueRows(rows.filter(row=>row&&typeof row.id==='string'&&row.id&&typeof row.name==='string'&&row.name.trim()&&
    Number.isFinite(new Date(row.date).getTime())&&typeof row.date==='number'&&(row.path==null||typeof row.path==='string'))
    .map(row=>({...row,favorite:row.favorite===true,kind:row.kind==='project'?'project':'document'})));
  sessionEntries=history;
  return history;
}

export function rememberProject(name,handle,key){
  const path=handle?.name||name;
  const browserId=key??undefined;
  const sessionId=handle&&[...sessionHandles].find(([,value])=>value===handle)?.[0];
  const id=browserId?'project:'+browserId:sessionId??'project:'+crypto.randomUUID();
  const history=recentDocuments();
  const favorite=history.find(entry=>entry.id===id)?.favorite;
  const row={id,name,date:Date.now(),path,browserId,kind:'project',favorite};
  sessionEntries=uniqueRows([row,...history.filter(entry=>entry.id!==id)]);
  if(handle)sessionHandles.set(id,handle);else sessionHandles.delete(id);
  for(const old of sessionHandles.keys())if(!sessionEntries.some(entry=>entry.id===old))sessionHandles.delete(old);
  saveHistory(sessionEntries);
}

export function rememberDocument(name,handle,key,previousId){
  const path=handle?.nativePath;
  const browserId=key?.startsWith(handlePrefix)?key.slice(handlePrefix.length):undefined;
  const id=path?'path:'+path:browserId??key??'name:'+name;
  const history=recentDocuments();
  const favorite=history.some(entry=>(entry.id===id||entry.id===previousId)&&entry.favorite);
  const row={id,name,date:Date.now(),path,browserId,kind:'document',favorite};
  sessionEntries=uniqueRows([row,...history.filter(entry=>entry.id!==id&&entry.id!==previousId)]);
  if(handle)sessionHandles.set(id,handle);else sessionHandles.delete(id);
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
  if (!handle||handle.kind==='directory'||typeof handle.getFile!=='function') {
    throw new Error(t('请通过「打开文件」重新授权','Use Open File to restore access')+' · '+row.name);
  }
  if (handle.requestPermission && await handle.queryPermission?.({mode:'read'})!=='granted' &&
      await handle.requestPermission({mode:'read'})!=='granted') {
    throw new Error(t('需要读取此文件的权限','Permission to read this file is required'));
  }
  return {handle,file:await handle.getFile()};
}

export async function resolveRecentProject(row){
  let handle=sessionHandles.get(row.id);
  if(!handle&&row.browserId){
    try {handle=(await storedHandles('readonly',(store,read)=>read(store.get(row.browserId))))?.handle;} catch {}
  }
  if(!handle||handle.kind==='file'){
    throw new Error(t('请通过「打开工程」重新授权','Use Open Project to restore access')+' · '+row.name);
  }
  if(handle.requestPermission&&await handle.queryPermission?.({mode:'readwrite'})!=='granted'&&
      await handle.requestPermission({mode:'readwrite'})!=='granted'){
    throw new Error(t('需要读写此工程的权限','Permission to read and write this project is required'));
  }
  return handle;
}

export function recentDate(timestamp){
  const now=new Date(),date=new Date(timestamp);
  if(date.toDateString()===now.toDateString())return t('今天','Today');
  now.setDate(now.getDate()-1);
  if(date.toDateString()===now.toDateString())return t('昨天','Yesterday');
  return date.toLocaleDateString(getLanguage());
}
