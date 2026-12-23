import {t} from './i18n.mjs';
import {confirmDialog} from '../editor/dialog.js';
import {buildProjectZip} from '../editor/project-zip.mjs';
import {projectAssets,rememberAsset,onAssetsChanged} from '../editor/project-assets.js';
import {hostDirectory,hostWriter} from '../editor/host-directory.mjs';

async function call(token,op,options={}){
  const response=await fetch('/projects',{method:'POST',redirect:'error',credentials:'omit',
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({op,...options}),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error(({
    403:t('无权限或工程已过期。','Access denied or project expired.'),
    404:t('请检查用户名。','Check the username.'),
    409:op==='end'?t('工程有新改动，请重新保存并结束协作。','The project changed. Save and end sharing again.')
      :t('附件重名，请更名。','Attachment name conflict. Rename the file.'),
    413:t('工程或附件过大。','Project or attachment too large.'),
    429:t('请先结束一个临时工程。','End a temporary project first.'),
  })[response.status]??t('协作请求失败，请检查文件和连接。','Check the files and connection.'));
  return response.json();
}
async function encode(file){
  const bytes=new Uint8Array(await file.arrayBuffer());
  let value='';
  for(let i=0;i<bytes.length;i+=32768)value+=String.fromCharCode(...bytes.subarray(i,i+32768));
  return btoa(value);
}
function asset(path,base64){
  const extension=path.split('.').pop().toLowerCase();
  const type=({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',
    gif:'image/gif',avif:'image/avif',pdf:'application/pdf'})[extension]||'application/octet-stream';
  return new File([Uint8Array.from(atob(base64),c=>c.charCodeAt(0))],path.split('/').pop(),{type});
}
export function localFiles(project,filename,text,bom,originalHandle,saved){
  const files=[];
  if(project){
    for(const f of project.files.values()){
      if(f.missing)throw Error(t('请先补齐工程文件。','Resolve missing project files first.'));
      files.push(typeof f.draft==='string'?{path:f.path,source:f.id===project.activeFileId?text:f.draft,bom:f.hadBom}
        :{path:f.path,blob:new Blob([f.bytes])});
    }
  }else{
    files.push({path:filename,source:text,bom});
    for(const [path,blob] of projectAssets())files.push({path,blob});
  }
  return {main:project?project.file(project.mainFileId).path:filename,files,
    adapter:project?.adapter,original:project&&new Map([...project.files.values()].map(f=>[f.path,f.bytes])),
    originalHandle,originalBytes:new TextEncoder().encode((bom?'\uFEFF':'')+saved)};
}

// Bind to a single authenticated project and file. A late response from a
// previous document must never register a blob in the next document.
export function sharedFiles(token,project,file,report){
  const known=new Map(),pending=new Set();
  let closed=false,failed=false;
  const request=(op,data)=>call(token,op,{project:project.id,...data});
  const writer=directory=>hostWriter(directory,project.id,data=>request('snapshot',data),error=>
    report(Error(t('自动保存已暂停。请检查本地文件后重试或下载副本。','Local save paused. Check files and retry or download a copy.')+' '+error.message)));
  let disk=project.role==='owner' && project.directory
    ? writer(project.directory)
    : null;
  function track(work){
    pending.add(work);
    work.catch(error=>{
      if(!closed){failed=true;report(error);}
    }).finally(()=>pending.delete(work));
  }
  const stop=onAssetsChanged(()=>{
    if(resources.role==='viewer'||closed)return;
    for(const [path,blob] of projectAssets()){
      if(known.get(path)===blob)continue;
      known.set(path,blob);
      track(encode(blob).then(base64=>!closed&&request('upload',{path,base64})));
    }
  });
  const resources={
    ...project,file,
    get disk(){return disk;},
    async relocate(){
      const directory=await hostDirectory();
      if(closed||!disk.paused)return;
      disk.close();
      resources.directory=directory;
      disk=writer(directory);
      await disk.flush(true);
    },
    get unsaved(){return pending.size>0||failed||!!disk?.dirty;},
    close(){closed=true;stop();disk?.close();},
    receive(paths){
      for(const path of paths){
        if(known.has(path))continue;
        known.set(path,null);
        track(request('asset',{path}).then(({base64})=>{
          if(closed||known.get(path)!==null)return;
          const blob=asset(path,base64);
          known.set(path,blob);
          rememberAsset(path,blob);
        }));
      }
    },
    async save(session,verify=false){
      await Promise.all(pending);
      if(!disk||failed||closed||!session.synced)throw Error(t('请先确认同步完成。','Check sync before saving.'));
      const tick=await disk.flush(verify);
      if(closed||!session.synced||resources.unsaved)throw Error(t('文稿已更新，请重新保存。','Document changed. Save again.'));
      return tick;
    },
    async download(session){
      await Promise.all(pending);
      if(closed||failed||!session.synced)throw Error(t('请先确认同步完成。','Check sync before saving.'));
      const {files,assets}=await request('snapshot');
      if(closed||!session.synced||files.find(f=>f.id===file)?.version!==session.version)
        throw Error(t('文稿已更新，请重新保存。','Document changed. Save again.'));
      const entries=files.map(f=>[f.path,(f.bom?'\uFEFF':'')+f.source]);
      for(const item of assets)entries.push([item.path,asset(item.path,item.base64)]);
      const single=entries.length===1;
      const blob=single?new Blob([entries[0][1]],{type:'text/plain;charset=utf-8'}):await buildProjectZip(entries);
      if(closed)return false;
      const link=document.createElement('a');
      link.download=project.main.split('/').pop().replace(/\.tex$/i,'')+(single?'.tex':'.zip');
      link.href=URL.createObjectURL(blob);
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      return true;
    },
  };
  return resources;
}

export function showProjects(token,{active,local,open,leave,history,report}){
  const dialog=document.createElement('dialog');
  dialog.id='project-sharing';
  dialog.className='editor-dialog';
  dialog.dataset.uiControl='dialog';
  dialog.innerHTML='<form><h2></h2><section></section><section></section><p role="alert"></p><footer data-ui-part="actions"></footer></form>';
  const form=dialog.firstElementChild;
  const [title,current,list,error,footer]=form.children;
  title.textContent=t('邀请协作','Invite collaborators');
  dialog.setAttribute('aria-label',title.textContent);
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  let busy=false;
  async function run(fn){
    if(busy)return;
    busy=true;
    error.textContent='';
    form.inert=true;
    try{await fn();}
    catch(e){if(e.name!=='AbortError'){if(dialog.open)error.textContent=e.message;else report(e);}}
    finally{busy=false;form.inert=false;}
  }
  function add(parent,tag,text){
    const el=document.createElement(tag);
    if(text)el.textContent=text;
    parent.append(el);
    return el;
  }
  function button(parent,label,click){
    const el=add(parent,'button',label);
    el.type='button';el.dataset.uiControl='button';
    el.onclick=()=>run(click);
    return el;
  }
  button(footer,t('关闭','Close'),()=>dialog.close());
  dialog.showModal();
  async function select(p,id,uploaded){
    if(!dialog.open)return;
    if(p.role==='owner'){
      p.directory=uploaded?.directory??(p.id===active?.id?active.directory:null)??await hostDirectory();
    }
    if(active?.disk)await active.saveLocal();
    if(!dialog.open)return;
    // The ordinary unsaved-document prompt must not sit behind a modal.
    dialog.close();
    await open(token,p,id??p.files.find(f=>f.path===p.main).id,uploaded);
  }
  const roleName=role=>role==='viewer'?t('只读','Viewer'):role==='editor'?t('编辑','Editor'):t('发起人','Owner');
  async function refresh(){
    const {projects}=await call(token,'list');
    if(!dialog.open)return;
    const p=projects.find(x=>x.id===active?.id);
    current.replaceChildren();list.replaceChildren();
    if(p){
      add(current,'strong',p.main+' · '+roleName(p.role));
      if(p.expires)add(current,'p',t('托管到 ','Hosted until ')+new Date(p.expires).toLocaleString());
      const files=add(current,'div');
      for(const f of p.files){
        const b=button(files,f.path,()=>select(p,f.id));
        if(f.id===active.file)b.setAttribute('aria-current','true');
      }
      const actions=add(current,'div');
      if(p.role!=='viewer')button(actions,t('版本历史','Version history'),()=>{dialog.close();history();});
      button(actions,t('离开','Leave'),async()=>{if(active?.disk)await active.saveLocal();leave();dialog.close();});
      if(p.role==='owner'){
        add(current,'p',(active.disk.paused?t('自动保存已暂停 · ','Local save paused · '):t('自动保存至 ','Autosaving to '))+active.directory.adapter.handle.name);
        button(actions,t('立即保存','Save now'),async()=>{await active.saveLocal(true);await refresh();});
        if(active.disk.paused)button(actions,t('更换保存目录','Change folder'),async()=>{await active.relocate();await refresh();});
        button(actions,t('下载副本','Download copy'),()=>active.downloadCopy());
        button(actions,t('结束协作','End sharing'),async()=>{
          dialog.close();
          if(!await confirmDialog({title:t('同步到本地后删除服务器临时工程和历史？','Sync locally and delete the temporary project and history?'),
            confirm:t('结束协作','End sharing'),cancel:t('取消','Cancel')}))return;
          const saved=await active.saveLocal(true);
          if(!active.ready())throw Error(t('协作状态已改变。','Sharing changed.'));
          await call(token,'end',{project:p.id,saved});
          active.disk.forget();
          leave();
        });
        for(const member of p.members){
          const row=add(current,'div');
          add(row,'span',member.name+' · '+roleName(member.role));
          button(row,t('移除','Remove'),async()=>{
            await call(token,'revoke',{project:p.id,username:member.name});
            await refresh();
          });
        }
      }
    }
    if(!active || p?.role==='owner'){
      const localProject=!active&&local();
      if(localProject){
        add(current,'strong',localProject.main);
        const details=add(current,'details');
        add(details,'summary',t('将上传的文件','Files to upload')+' ('+localProject.files.length+')');
        for(const f of localProject.files)add(details,'p',f.path);
        add(current,'p',localProject.adapter
          ? t('协作修改将自动写回原工程目录。','Changes save automatically to the original project folder.')
          : t('邀请时选择本地保存目录，协作修改将自动写入。','Choose a local folder when inviting. Changes save there automatically.'));
      }
      const row=add(current,'div');
      const name=add(row,'input');
      name.placeholder=name.ariaLabel=t('用户名','Username');
      name.maxLength=150;name.required=true;name.autocomplete='off';name.dataset.uiControl='field';
      const role=add(row,'select');
      role.ariaLabel=t('权限','Permission');role.dataset.uiControl='field';
      for(const value of ['viewer','editor'])role.add(new Option(roleName(value),value));
      const send=add(row,'button',p?t('邀请或更新','Invite or update'):t('上传并邀请','Upload and invite'));
      send.type='submit';send.dataset.uiControl='button';send.dataset.uiPrimary='';
      form.onsubmit=event=>{
        event.preventDefault();
        run(async()=>{
          const options={username:name.value.trim(),role:role.value};
          if(p){
            await call(token,'invite',{project:p.id,...options});
            return refresh();
          }
          const {main,files}=localProject;
          if(!localProject.adapter && !window.showDirectoryPicker)throw Error(t('请使用支持目录写入的浏览器发起协作。','Hosting requires a browser with folder write access.'));
          localProject.directory=await hostDirectory(localProject);
          const upload=[];
          for(const f of files)upload.push(f.blob?{path:f.path,base64:await encode(f.blob)}:f);
          if(!dialog.open)return;
          const created=await call(token,'create',{...options,main,files:upload});
          await select(created,undefined,localProject);
        });
      };
    }
    add(list,'strong',t('协作工程','Shared projects'));
    for(const other of projects){
      if(other.id===p?.id)continue;
      button(list,other.id==='demo'?t('公共测试稿','Shared test draft'):other.main+' · '+roleName(other.role),()=>select(other));
    }
  }
  run(refresh);
}
