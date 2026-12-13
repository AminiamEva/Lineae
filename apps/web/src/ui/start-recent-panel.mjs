import {icon} from '../editor/icons.js';
import {applyControlVariants} from './components.mjs';
import {t} from './i18n.mjs';
import {recentDocuments,recentDate} from './recent-documents.mjs';

export function renderRecentPanel(section,{run,openRecent,openFile}){
  const search=document.createElement('label');
  search.className='start-search-box';
  search.dataset.uiControl='search';
  const input=document.createElement('input');
  input.type='search';
  input.placeholder=t('搜索文档','Search documents');
  input.setAttribute('aria-label',input.placeholder);
  search.append(icon('sourceFind'),input);
  const tools=section.querySelector('.start-recent-tools');
  applyControlVariants(tools,{search:'compact'});
  tools.append(search);

  const list=document.createElement('div');
  section.append(list);
  const history=recentDocuments();
  function refresh(){
    const query=input.value.trim().toLocaleLowerCase();
    const rows=history.filter(row=>[row.name,row.path].some(value=>value?.toLocaleLowerCase().includes(query)));
    list.replaceChildren();
    if(!rows.length){
      list.className='start-empty';
      list.textContent=query?t('没有匹配的文档','No matching documents'):t('尚无文档记录','No document history');
      if(!query){
        const open=document.createElement('button');
        open.type='button';
        open.dataset.startAction='recent-open';
        open.textContent=t('打开文件','Open file');
        open.onclick=()=>run(openFile);
        list.append(open);
      }
      return;
    }
    list.className='start-recent-list';
    const header=document.createElement('div');
    header.className='start-recent-header';
    const nameHeading=document.createElement('span'),dateHeading=document.createElement('span');
    nameHeading.textContent=t('名称','Name');
    dateHeading.textContent=t('最近打开时间','Last opened');
    header.append(nameHeading,dateHeading);
    list.append(header);
    rows.forEach((row,index)=>{
      const button=recentButton(row,index);
      button.onclick=()=>run(()=>openRecent(row));
      list.append(button);
    });
  }
  input.oninput=refresh;
  refresh();
}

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
    const directory=row.path.slice(0,-row.name.length);
    const path=document.createElement('span');
    path.className='start-recent-path';
    path.textContent=directory.length===1||/^[A-Za-z]:[/\\]$/.test(directory)?directory:directory.slice(0,-1);
    detail.append(path);
    button.title=row.path;
  }
  const date=document.createElement('time');
  date.className='start-recent-date';
  date.dateTime=new Date(row.date).toISOString();
  date.textContent=recentDate(row.date);
  button.append(icon('sourceFile'),detail,date);
  return button;
}
