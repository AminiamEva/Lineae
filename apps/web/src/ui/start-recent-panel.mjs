import {icon} from '../editor/icons.js';
import {t} from './i18n.mjs';
import {recentDate} from './recent-documents.mjs';

export function recentButton(row,index){
  const button=document.createElement('button');
  button.type='button';
  button.className='start-recent-row';
  button.dataset.startAction='recent-'+index;
  const detail=document.createElement('span'),name=document.createElement('span');
  name.className='start-recent-name';
  name.textContent=row.name;
  detail.append(name);
  if(row.path){
    const directory=row.kind==='project'?t('工程','Project'):row.path.slice(0,-row.name.length);
    const path=document.createElement('span');
    path.className='start-recent-path';
    path.textContent=row.kind==='project'?directory:(directory.length===1||/^[A-Za-z]:[/\\]$/.test(directory)?directory:directory.slice(0,-1));
    detail.append(path);
    button.title=row.path;
  }
  const date=document.createElement('time');
  date.className='start-recent-date';
  date.dateTime=new Date(row.date).toISOString();
  date.textContent=recentDate(row.date);
  button.dataset.recentKind=row.kind??'document';
  button.append(icon(row.kind==='project'?'folderOpen':'sourceFile'),detail,date);
  return button;
}
