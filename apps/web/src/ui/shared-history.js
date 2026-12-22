import {t} from './i18n.mjs';
import {confirmDialog} from '../editor/dialog.js';

export async function showSharedHistory(session,name,report) {
  const dialog=document.createElement('dialog');
  dialog.className='editor-dialog save-changes-dialog citation-panel';
  const title=document.createElement('label');
  title.textContent=t('版本历史','Version history');
  title.htmlFor='shared-revision';
  dialog.setAttribute('aria-label',title.textContent);
  const list=document.createElement('select');
  list.id=title.htmlFor;
  const source=document.createElement('textarea');
  source.setAttribute('aria-label',t('历史源码','Historical source'));
  source.readOnly=true;
  source.rows=12;
  const actions=document.createElement('div');
  actions.className='editor-dialog-actions';
  function button(zh,en,click) {
    const control=document.createElement('button');
    control.textContent=t(zh,en);
    control.onclick=click;
    actions.append(control);
    return control;
  }
  let snapshot,base;
  const download=button('下载 .tex','Download .tex',()=>{
    const link=document.createElement('a');
    link.download=name.replace(/\.tex$/i,'')+'-v'+list.value+'.tex';
    link.href=URL.createObjectURL(new Blob([snapshot.source],{type:'text/plain;charset=utf-8'}));
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  });
  button('关闭','Close',()=>dialog.close());
  const restore=button('恢复','Restore',async()=>{
    const revision=Number(list.value);
    dialog.close();
    // The native close event is queued. Detach the old action before
    // mounting the confirmation, including for assistive technology.
    dialog.remove();
    if(!await confirmDialog({title:t('将此版本恢复为新的共享版本？','Restore this version for everyone?'),
      confirm:t('恢复','Restore'),cancel:t('取消','Cancel')}))return;
    try {await session.restore(revision,base);}
    catch {report(t('请检查连接和最新版本后再恢复。','Check the connection and latest revision before restoring.'));}
  });
  dialog.onclose=()=>dialog.remove();
  dialog.append(title,list,source,actions);
  document.body.append(dialog);
  dialog.showModal();
  let request=0;
  async function preview(){
    const current=++request;
    download.disabled=restore.disabled=true;
    const revision=Number(list.value);
    try {
      const result=await session.revision(revision);
      if(current!==request || !dialog.open)return;
      snapshot=result;
      source.value=result.source;
      download.disabled=false;
      const stale=base!==snapshot.version;
      restore.disabled=stale || revision===base || !session.synced;
      if(stale)title.textContent=t('文稿已更新，请重新打开版本历史。','Document changed. Reopen version history.');
    }catch{
      if(current===request)source.value=t('未能读取此版本。','Could not load this revision.');
    }
  }
  download.disabled=restore.disabled=true;
  try{
    const {entries,version:head}=await session.history();
    if(!dialog.open)return;
    base=head;
    for(const {version,time} of entries)
      list.add(new Option('v'+version+' · '+new Date(time).toLocaleString(),String(version)));
    list.onchange=preview;
    await preview();
  }catch{
    if(dialog.open)source.value=t('无法读取版本历史。','Version history is unavailable.');
  }
}
