import {loadXeAlphabetFonts} from '../../latex/xe-alphabet-fonts.mjs';
import {DEFAULT_DOCUMENT_SOURCE} from '../editor/default-document.mjs';
import {updateMovedReferences,removeDirectoryWithNotice} from './mutation-presentation.js';
import {newProjectIntent,seedNewProject} from './opening.js';
import {createProjectSidebar} from './sidebar.js';
import {projectContextActions} from './context-actions.js';
import {installProjectContextMenu} from './context-menu.js';
import {promptTreeEntry} from './tree-entry.js';
import {installProjectTree} from './tree-view.js';
import {Project, DirectoryHandleAdapter} from './project.mjs';
import {localize, t} from '../ui/i18n.mjs';
import {projectPath} from './paths.mjs';
import {projectFilePresentation} from './file-presentation.mjs';
import {recoveryOffers} from './recovery.mjs';
import {icon} from '../editor/icons.js';
import {installGlobalSearch} from './global-search.js';
import {openAddFilesDialog} from './add-files.js';
import {fileConflictKind} from '../editor/file-write.mjs';

export function installProjectExplorer({footer, problemsDock, filePanel, sessions, fileView}) {
  let project = null, busy = false, switching = false;
  const expanded = new Set();

  const panel = document.createElement('aside');
  panel.id = 'project-explorer'; panel.hidden = true;
  panel.setAttribute('aria-label', t('项目文件','Project files'));
  const title = document.createElement('strong');
  const tree = document.createElement('div'); tree.className = 'project-tree';
  const treeView=installProjectTree({tree,panel,expanded,activate,run});
  const diagnostics = document.createElement('p');diagnostics.className='project-diagnostics';
  const message = document.createElement('p'); message.setAttribute('role','status');
  const contextMenu = document.createElement('div');
  contextMenu.id = 'project-context-menu'; contextMenu.className = 'project-context-menu';
  contextMenu.setAttribute('role','menu');contextMenu.setAttribute('aria-label',t('文件操作','File actions'));contextMenu.hidden = true;
  const menu=installProjectContextMenu({contextMenu,panel,run});
  const closeContextMenu=menu.close,contextAction=menu.action,contextSeparator=menu.separator;
  const sidebar=createProjectSidebar({panel,title,message,tree,diagnostics,sessions,
    getProject:()=>project,openFile:id=>run(()=>activate(id)),show:visible});
  const {sections,includes}=sidebar;
  document.body.append(panel,contextMenu);
  const toggle = document.createElement('button'); toggle.id = 'project-toggle';
  toggle.append(icon('fileTree')); toggle.title = t('显示/隐藏项目文件','Toggle project files');
  toggle.setAttribute('aria-label', toggle.title); toggle.setAttribute('aria-controls', panel.id);
  let search, searchWasProjectVisible = false;
  function visible(value) {
    if (value) {
      if (search?.isOpen()) search.hide(false);
      sessions.hideFind?.();
    }
    panel.hidden = !value; toggle.setAttribute('aria-expanded', String(value));
    document.body.classList.toggle('project-visible', value);
    if (project) project.treeVisible = value;
    window.dispatchEvent(new Event('resize'));
  }
  const searchToggle = document.createElement('button');
  searchToggle.id = 'project-search-toggle'; searchToggle.type = 'button';
  searchToggle.append(icon('find'));
  searchToggle.dataset.tooltipZh = '搜索项目'; searchToggle.dataset.tooltipEn = 'Search project';
  searchToggle.setAttribute('aria-controls', 'project-search');
  search = installGlobalSearch({
    toggle: searchToggle, sessions, getProject: () => project, openFile: id => run(() => activate(id)),
    onShow() {
      sessions.hideFind?.();
      searchWasProjectVisible = !panel.hidden;
      if (!panel.hidden) visible(false);
    },
    onHide(restore) {
      if (restore && searchWasProjectVisible) visible(true);
      searchWasProjectVisible = false;
    },
  });
  footer.prepend(toggle,problemsDock,searchToggle);
  toggle.onclick = () => { if (search?.isOpen()) search.hide(false); visible(panel.hidden); };
  visible(false);
  function button(parent, label, action, id) {
    const [zh,en] = Array.isArray(label) ? label : [label,label];
    const node = document.createElement('button'); node.type = 'button';
    if (zh) { node.dataset.zh = zh; node.dataset.en = en; }
    node.textContent = t(zh,en);
    if (id) node.id = id;
    node.onclick = () => run(action); parent.append(node); return node;
  }
  async function run(action,onFailure) {
    if (busy) return;
    busy = true; panel.setAttribute('aria-busy','true');
    try { message.textContent = ''; return await action(); }
    catch (error) { if (error.name !== 'AbortError') { message.textContent = error.message; sessions.error(error.message); return onFailure?.(); } }
    finally { busy = false; panel.setAttribute('aria-busy','false'); render(); sessions.changed?.(); }
  }
  function show(file) {
    fileView.close();
    switching = true;
    try { sessions.open(file); } finally { switching = false; }
  }
  function capture() {
    if (!project?.activeFileId) return;
    const file = project.file(project.activeFileId);
    project.edit(file.id, sessions.text());
    file.session = sessions.capture(file.draft);
  }
  function dirty() { capture(); return project && [...project.files.values()].some(file => file.dirty); }
  async function approveClose(beforeCommit) {
    const current=project;
    const changed=dirty();
    const drafts=current&&new Map([...current.files.values()].map(file=>[file.id,file.draft]));
    const unchanged=()=>current===project&&(!project||(drafts.size===project.files.size&&
      [...project.files.values()].every(file=>drafts.has(file.id)&&drafts.get(file.id)===file.draft)));
    const choice=changed?await sessions.saveChanges(title.textContent):'discard';
    if(choice==='cancel'||(beforeCommit&&!await beforeCommit()))return false;
    sessions.ensureIdle();
    capture();
    if(!unchanged())return false;
    return choice==='discard'||Boolean(await save({all:true}));
  }
  function showResource(file,presentation) {
    const {adapter} = project, path = file.path;
    const read = () => adapter.read(path);
    const openNative = presentation.kind!=='source' && adapter.openExternal ? () => adapter.openExternal(path) : null;
    if (presentation.kind!=='external') return fileView.show(file,presentation,{read,openNative});
    if (openNative) return openNative();
    return read().then(bytes => {
      const url = URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
      const download = document.createElement('a');
      download.href = url;
      download.download = path.split('/').at(-1);
      download.click();
      setTimeout(()=>URL.revokeObjectURL(url),0);
    });
  }
  function dismissPreview(focus = false) {
    if (!fileView.close()) return;
    render();
    if (focus) {
      const active = !panel.hidden && tree.querySelector('.project-file[aria-current=true]');
      if (active) active.focus(); else sessions.focusDocument();
    }
  }
  async function activate(id) {
    sessions.ensureIdle();
    capture();
    const file = project.file(id);
    if (file.draft === null) {
      if (file.missing) throw new Error(t('文件在磁盘上已缺失','File is missing on disk'));
      return showResource(file,projectFilePresentation(file.path));
    }
    if (id === project.activeFileId) { dismissPreview(); return; }
    project.activate(id);
    show(file);
    render();
  }
  async function open(newOrOpen = false, template = null, providedHandle = null) {
    sessions.ensureIdle();
    if (!sessions.canOpen()) return;
    if (!providedHandle && !window.lineaeProject && !window.showDirectoryPicker) throw new Error(t('当前环境不支持目录读写，请使用桌面应用或支持 File System Access 的浏览器。','This browser cannot write to a directory. Use the desktop app or a browser with File System Access.'));
    const adapter = window.lineaeProject && !providedHandle ? await window.lineaeProject.open()
      : await DirectoryHandleAdapter.open(providedHandle ?? await window.showDirectoryPicker({mode:'readwrite'}));
    if(!newOrOpen&&adapter.root&&adapter.root===project?.adapter.root){sessions.opened(adapter);return;}
    if (!await approveClose()) return;
    const previous = project;
    const before = previous && new Map([...previous.files.values()].map(file=>[file.id,file.draft]));
    const standaloneBefore = !previous && sessions.text();
    if (!project && !await sessions.approveOpen(newOrOpen)) return;
    const createNew=await newProjectIntent(adapter,newOrOpen);
    const next = await new Project(adapter).open();
    const initialFileCount=next.files.size;
    await seedNewProject(next,createNew,createNew&&typeof template==='function'?await template():template);
    // Recovery can open a project without seeding the requested template.
    const seeded=createNew && next.files.size>initialFileCount;
    let recoveryNotice='';
    try {
      const recovery=await recoveryOffers(next.recoveryVersions,adapter.skipRecovery ? null : next.storage,adapter.root);
      for(const group of recovery.versions){
        const [version]=group.versions;
        const detail=version.drafts.map(draft=>`${draft.path}: ${draft.draft.length} ${t('字符','characters')} · ${next.files.get(draft.path)?.saved===draft.saved?t('磁盘未变','unchanged on disk'):t('磁盘已变或缺失','changed or missing')}\n${draft.draft.slice(0,160)}`).join('\n\n');
        if(!await confirm(t('恢复版本','Restore version')+' '+version.id+t('？同名草稿会替换当前编辑器草稿。取消会跳过此版本，草稿仍保留。','? Drafts with the same name replace the editor draft. Cancel skips this version and keeps its draft.')+'\n'+detail)){
          if (adapter.skipRecovery) {
            for (const duplicate of group.versions) await adapter.skipRecovery(duplicate);
          } else recovery.skip(group.digest);
          continue;
        }
        next.restoreDrafts(version.drafts);next.diskRecovery=[];next.checkpoint();await next.pendingCheckpoint;
        if(next.persistenceError)throw new Error(next.persistenceError);
        for(const duplicate of group.versions) await adapter.acknowledge(duplicate);
        recoveryNotice=t('已恢复所选草稿','Selected draft restored');
      }
      const drafts=next.diskRecovery.length?next.diskRecovery:adapter.loadState?[]:next.recovery?.read() ?? [];
      const summary=drafts.map(draft=>`${draft.path}: ${draft.draft.length} ${t('字符','characters')} · ${next.files.get(draft.path)?.saved===draft.saved?t('磁盘未变','unchanged'):t('磁盘已变或缺失','changed or missing')}`).join('\n');
      if(drafts.length && await confirm(t('恢复以下未保存草稿？磁盘文件不会被改写。','Restore these unsaved drafts? Files on disk are not modified.')+'\n'+summary)) {
        const restored=next.restoreDrafts(drafts);recoveryNotice=t('已恢复','Recovered')+' '+restored+'/'+drafts.length+t(' 个草稿；请核对磁盘冲突',' drafts; review disk conflicts');
      }
      next.diskRecovery=[];next.checkpoint();
    } catch(error) { recoveryNotice=t('草稿恢复失败','Recovery unavailable')+': '+error.message; }
    if (!next.mainFileId) throw new Error(t('目录中没有 .tex 文件或已确认恢复的 TeX 草稿','No TeX file or restored TeX draft in this directory'));
    // An included chapter may be the first file that uses the root's fonts.
    // Resolve them before swapping projects, while the old editor is live.
    const main=next.file(next.mainFileId).draft;
    if(/mathrsfs|calrsfs|dutchcal|dsfont|mathalpha|mathalfa|bbold|mathbbol|\bbm\b/.test(main))
      await loadXeAlphabetFonts(main);
    // The picker and directory scan may take time while the old editor remains
    // usable. Confirm edits made since the first discard prompt before swapping.
    if (previous) {
      capture();
      if ([...previous.files.values()].some(file=>before.get(file.id)!==file.draft) && !await approveClose()) return;
    } else if (sessions.text()!==standaloneBefore && !await sessions.approveOpen(newOrOpen)) return;
    sessions.ensureIdle();
    if (!sessions.canOpen()) return;
    await adapter.claimOwner?.();
    let started=false;
    try {
      sessions.ensureIdle();
      if (!sessions.canOpen()) return;
      sessions.begin();
      started=true;
    } finally {
      if (!started) await adapter.releaseOwner?.();
    }
    if(previous)clearDraftCheckpoint(previous);
    project = next; expanded.clear(); title.textContent = adapter.name ?? adapter.handle?.name ?? t('工程','Project');
    treeView.invalidate();
    show(project.file(project.mainFileId));
    sessions.sidebarChanged('files',true); sections.files.section.open=true; visible(true); render();
    if(recoveryNotice){message.textContent=recoveryNotice;sessions.error(recoveryNotice);}
    if(next.persistenceError){message.textContent=next.persistenceError;sessions.error(next.persistenceError);}
    sessions.opened?.(adapter);
    if(previous)await releaseOwner(previous);
    return seeded;
  }
  async function save({automatic=false,all=false}={}) {
    sessions.ensureIdle();
    const snapshot=await sessions.prepareSave({automatic});
    if(!snapshot)return;
    sessions.clearFileConflict();
    const file = project.file(project.activeFileId);
    project.edit(file.id,snapshot.original);
    const saveIds=new Set([file.id,...(sessions.saveFileIds?.()??[])]);
    for(const target of project.files.values()){
      if(target.dirty&&target.saveWith===file.id)saveIds.add(target.id);
    }
    // Include both sides of a cross-file transaction, even after switching views.
    const groups=new Set([...saveIds].map(id=>project.file(id).writeGroup).filter(Boolean));
    for(const target of project.files.values()){
      if(target.dirty&&(all||groups.has(target.writeGroup)))saveIds.add(target.id);
    }
    const snapshots=new Map();
    if(file.dirty||file.missing||file.externalChanged||snapshot.text!==file.saved)snapshots.set(file.id,snapshot.text);
    for(const id of saveIds){
      const target=project.file(id);
      if(id!==file.id&&target.dirty)snapshots.set(id,target.draft);
    }
    for(const extra of snapshot.extraFiles??[]){
      const target=project.file(extra.id);
      if(!snapshots.has(extra.id)&&(target.dirty||target.saved!==extra.text))snapshots.set(extra.id,extra.text);
    }
    const {saved,failures}=await project.saveDrafts(snapshots);
    if(!snapshots.has(file.id)||saved.has(file.id)){
      sessions.saved(file.saved);
      snapshot.commit();
    }
    capture();
    const pending=[...project.files.values()].some(target=>target.dirty&&(all||saveIds.has(target.id)||snapshots.has(target.id)));
    message.textContent=failures.length
      ? (saved.size?t('已保存；部分草稿仍未写入','Saved; some drafts were retained'):t('有草稿仍未写入','Some drafts were retained'))+
        ' · '+failures.map(({file,error})=>`${file.path} · ${error.message}`).join(' · ')
      : pending?t('已保存快照；仍有新修改未写入','Saved snapshot; newer edits remain unsaved'):t('已保存','Saved');
    const conflict=failures.find(item=>fileConflictKind(item.error));
    if(conflict){
      const current=project;
      const {file,error}=conflict;
      const forFile=action=>()=>run(()=>{if(current===project)return action();});
      sessions.reportSaveConflict(error,file.path,{
        copy:forFile(()=>{capture();return sessions.saveProjectCopy(current,file);}),
        reload:forFile(()=>reloadFile(file.id)),
        retry:forFile(()=>save({all})),
      });
    }else if(failures.length)sessions.error(message.textContent);
    render();
    return !failures.length&&!pending;
  }
  async function close(beforeCommit) {
    sessions.ensureIdle();
    if (!await approveClose(beforeCommit)) return false;
    const closing=project;
    clearDraftCheckpoint(closing);
    project = null; switching = true;
    fileView.close();
    try { sessions.end(); } finally { switching = false; }
    search?.hide(false);
    visible(false); render();
    await releaseOwner(closing);
    return true;
  }
  async function releaseOwner(closing){
    if(!closing.adapter.releaseOwner)return;
    await closing.pendingCheckpoint;
    await closing.adapter.releaseOwner();
  }
  function clearDraftCheckpoint(closing){
    closing.recovery?.storage.removeItem(closing.recovery.key);
    closing.diskRecovery=[];
    for(const file of closing.files.values())file.dirty=false;
    closing.checkpoint();
  }
  const parentPath = path => path.includes('/') ? path.slice(0,path.lastIndexOf('/')) : '';
  function createEntry(base,folder){
    sessions.ensureIdle();capture();sections.files.section.open=true;visible(true);
    const parent=base?[...tree.querySelectorAll('summary[data-path]')].find(n=>n.dataset.path===base)?.parentElement:tree;
    if(parent?.tagName==='DETAILS')parent.open=true;
    return promptTreeEntry({parent:parent??tree,folder,submit:async value=>{
      const target=projectPath(value,base);
      if(!folder&&!target.endsWith('.tex'))throw new Error(t('文件名需要 .tex 扩展名','Use a .tex filename'));
      if(folder){await project.mkdir(target);expanded.add(target);}
      else{const file=await project.create(target,DEFAULT_DOCUMENT_SOURCE);capture();project.activate(file.id);expanded.add(parentPath(file.path));show(file);sessions.focusNewFile?.(file);}
    }});
  }
  async function createTextFile(base,name,source=null){
    sessions.ensureIdle();capture();sections.files.section.open=true;visible(true);
    const target=projectPath(name,base);
    const text=source ?? (/\.tex$/i.test(target)?DEFAULT_DOCUMENT_SOURCE:'');
    const file=await project.create(target,text);
    capture();project.activate(file.id);expanded.add(parentPath(file.path));show(file);sessions.focusNewFile?.(file);
    return file;
  }
  async function importBytes(base,name,bytes){
    sessions.ensureIdle();capture();sections.files.section.open=true;visible(true);
    const target=projectPath(name,base);
    const file=await project.operation(()=>project.createFile(target,new Uint8Array(bytes)));
    capture();expanded.add(parentPath(file.path));render();
    if(typeof file.draft==='string'){
      project.activate(file.id);show(file);sessions.focusNewFile?.(file);
    }else message.textContent=t('资源文件','Resource')+': '+file.path;
    return file;
  }
  async function uploadProjectFile(base,file){
    const bytes=await file.arrayBuffer();
    const name=String(file.name||'').split(/[\\/]/).pop()||'upload.bin';
    return importBytes(base,name,bytes);
  }
  async function importProjectUrl(base,value,name){
    let url;
    try{url=new URL(value);}catch{throw new Error(t('无效链接','Invalid URL'));}
    if(!/^https?:$/.test(url.protocol))throw new Error(t('仅支持 http 或 https 链接','Only http and https URLs are supported'));
    const response=await fetch(url,{credentials:'omit'});
    if(!response.ok)throw new Error(`${response.status} ${response.statusText}`.trim());
    const bytes=await response.arrayBuffer();
    let fallback='';
    try{fallback=decodeURIComponent(url.pathname.split('/').pop()||'');}catch{}
    const targetName=String(name||fallback||'download.tex').split(/[\\/]/).pop();
    return importBytes(base,targetName,bytes);
  }
  const createFile=(base='')=>openAddFilesDialog({
    base,createTextFile,uploadFile:uploadProjectFile,importUrl:importProjectUrl,
  });
  const createDirectory=(base='')=>createEntry(base,true);
  async function relocate(path, move) {
    sessions.ensureIdle();capture();
    const target=prompt(move?t('移动到项目内路径','Move to path'):t('新路径','Rename path'),path);
    if(!target || target===path)return;
    await project.move(path,target);
    // Keep input accepted while the native operation was pending, including
    // CodeMirror history/selection. The model retained the same file identity.
    capture();
    const change = project.pathChanges.at(-1);
    const notice=updateMovedReferences(project,sessions);
    if (change) for (const entry of [...expanded]) {
      if (entry===change.source || entry.startsWith(change.source+'/')) {
        expanded.delete(entry); expanded.add(change.target+entry.slice(change.source.length));
      }
    }
    show(project.file(project.activeFileId));
    message.textContent=notice;
    if(change?.warning)message.textContent+=' · '+change.warning;
    if(project.persistenceError)message.textContent+=' · '+project.persistenceError;
  }
  async function confirmFileChange(file,question) {
    const {path,revision}=file;
    if(!await confirm(question))return false;
    sessions.ensureIdle();
    capture();
    if(project?.files.get(path)!==file||file.revision!==revision)
      throw new Error(t('草稿已更改，请重新确认。','The draft changed. Confirm the operation again.'));
    return true;
  }
  async function reloadFile(id) {
    sessions.ensureIdle(); capture();
    const file = project.file(id), active=id===project.activeFileId;
    if (file.dirty && !await confirmFileChange(file,t('放弃当前文件草稿并重新读取磁盘？','Discard this draft and reload from disk?'))) return;
    await project.reload(file.id); if(active)show(file);else sessions.refreshComposition?.();
    sessions.clearFileConflict();
  }
  async function refreshTree() {
    sessions.ensureIdle(); capture();
    const active = project.file(project.activeFileId);
    const result = await project.refresh();
    const preview = fileView.selection;
    if (result.changed.includes(active.id)) show(active);else sessions.refreshComposition?.();
    if (preview && result.changed.includes(preview.id)) showResource(preview,projectFilePresentation(preview.path));
    message.textContent = result.errors.length ? result.errors.map(item=>`${item.path}: ${item.message}`).join('\n')
      : (result.missing.length || [...project.files.values()].some(file=>file.missing)) ? t('磁盘中有文件缺失；已保留编辑内容','Missing files; editor content retained')
      : (result.conflicts.length || [...project.files.values()].some(file=>file.externalChanged)) ? t('磁盘文件已改变；已保留草稿，请核对后重新加载','Files changed on disk; drafts retained, review before reloading')
      : t('文件树已刷新','File tree refreshed');
  }
  async function deleteFile(id) {
    sessions.ensureIdle();
    capture();
    const file = project.file(id), active=id===project.activeFileId;
    if (file.id === project.mainFileId) throw new Error(t('不能删除当前主文档','Cannot delete the main document'));
    if (!await confirmFileChange(file,t('从磁盘删除','Delete from disk')+' '+file.path+t('？此操作不可撤销。','? This cannot be undone.'))) return;
    const result=await project.remove(file.id);
    if (result?.retained) {
      message.textContent=t('文件已删除；删除期间的新输入已保留为缺失文件草稿','File deleted; new edits retained as a missing-file draft');
      return;
    }
    if(active)show(project.file(project.activeFileId));else sessions.refreshComposition?.();
  }
  async function deleteDirectory(path) {
    sessions.ensureIdle();capture();
    message.textContent=await removeDirectoryWithNotice({project,path,sessions,expanded,show,confirm});
    sessions.refreshComposition?.();
  }
  function setMainFile(id) {
    project.setMain(id);message.textContent=t('已设置主文档','Main document updated');render();
  }
  button(filePanel ?? footer,['打开工程','Open project'],()=>open(false),'project-open');
  button(filePanel ?? footer,['新建工程','New project'],()=>open('create'),'project-new');
  const emptyState=document.createElement('div');emptyState.className='project-empty';
  button(emptyState,['新建/打开工程','New/Open project'],()=>open(true),'project-new-empty');
  function showContextMenu(event) {
    event.preventDefault();
    if(!project)return;
    const referenceRow=event.target.closest?.('[data-include-index]');
    if(referenceRow){
      closeContextMenu();
      const addItem=(labels,selector)=>{const button=referenceRow.querySelector(selector);if(button&&!button.disabled)contextAction(labels,()=>button.click());};
      addItem(['打开引用文件','Open included file'],'.include-file');
      addItem(['折叠/展开引用内容','Collapse/expand included content'],'[data-include-fold]');
      contextSeparator();
      addItem(['前移引用','Move reference earlier'],'[data-include-action=up]');
      addItem(['后移引用','Move reference later'],'[data-include-action=down]');
      addItem(['移除引用（保留文件）','Remove reference (keep file)'],'[data-include-action=remove]');
      menu.position(event);return;
    }
    const sidebar=event.target.closest?.('.sidebar-section');
    if(sidebar&&sidebar.id!=='sidebar-files'){
      closeContextMenu();
      const heading=event.target.closest?.('[data-heading-position],.outline-file');
      if(heading)contextAction(['跳转到此处','Go to this location'],()=>heading.click());
      if(sidebar.id==='sidebar-includes'){
        contextAction(['添加文件引用','Add file reference'],()=>includes.show());
        contextAction(['展开全部引用内容','Expand all included content'],()=>document.dispatchEvent(new Event('lineae-expand-project-files')));
      }
      if(sidebar.id==='sidebar-citations')contextAction(['管理参考文献','Manage references'],sessions.citations);
      contextAction(['折叠面板','Collapse panel'],()=>{sidebar.open=false;});
      menu.position(event);return;
    }
    const fileNode=event.target.closest?.('.project-file');
    const directoryNode=fileNode?null:event.target.closest?.('summary[data-path]');
    const file=fileNode?project.file(fileNode.dataset.fileId):null;
    const directory=directoryNode?.dataset.path ?? '';
    const base=file?parentPath(file.path):directory;
    event.preventDefault();closeContextMenu();contextMenu.dataset.path=file?.path ?? directory;
    const commands={createFile,createDirectory,includeFile:sessions.includeFile,setMainFile,reloadFile,relocate,deleteFile,deleteDirectory,refreshTree};
    for(const item of projectContextActions(project,file,directory,commands)){
      if(item.separator)contextSeparator();else contextAction(item.label,item.run);
    }
    menu.position(event);
  }
  panel.addEventListener('contextmenu',showContextMenu);
  panel.addEventListener('keydown',event=>{if(event.key==='ContextMenu' || (event.shiftKey && event.key==='F10'))showContextMenu(event);});
  function render() {
    sessions.engineChanged?.();
    sidebar.render();
    panel.dataset.state=project?'open':'empty';
    if (!project) {
      closeContextMenu();treeView.clear(emptyState);localize(emptyState);
      treeView.invalidate();title.textContent=t('项目','Project');diagnostics.textContent='';return;
    }
    const missing=project.dependencies.filter(item=>item.status==='missing');
    const pending=project.dependencies.filter(item=>item.status==='pending');
    diagnostics.textContent=t('依赖','Deps')+' '+project.dependencies.length+' · '+t('缺失','Missing')+' '+missing.length+' · '+t('待定','Pending')+' '+pending.length;
    diagnostics.title=missing.map(item=>item.path).join('\n');
    const selected = fileView.selection;
    if (selected && (selected.missing || project.files.get(selected.path)!==selected)) fileView.close();
    treeView.render(project,fileView.selection?.id);
  }
  window.addEventListener('beforeunload', event => {
    if (dirty()) { event.preventDefault(); event.returnValue = ''; }
  });
  render();
  return {get model(){return project;},get busy(){return busy;},get active() { return !!project; },
    get previewKind(){return fileView.kind;},dismissPreview,focusPreview:()=>fileView.focus(),
    save:options => run(()=>save(options)),openFile:id=>run(()=>activate(id)),
    createDocument:(base,name,source)=>run(()=>createTextFile(base,name,source),
      ()=>{throw new Error(message.textContent||t('无法创建文件','Unable to create the file'));}),
    openProject:(intent=false,template=null,handle=null)=>run(()=>open(intent,template,handle),()=>false),
    close(beforeCommit) {
      if (busy) { sessions.error(t('请等待当前文件操作完成','Wait for the current file operation'));return false; }
      return run(()=>close(beforeCommit));
    },
    changed() { if (project && !switching) { try { capture(); render(); } catch(error) {message.textContent=t('草稿检查点失败','Draft checkpoint failed')+': '+error.message;sessions.error(message.textContent);} } },
    hidePanels(){
      if (search.isOpen()) search.hide(false);
      if (!panel.hidden) visible(false);
    },
    refresh:()=>run(refreshTree),
    showSearch:()=>search.show(),
    showIncludes(){visible(true);sections.includes.section.open=true;includes.show();},
    showOutline(){visible(true);sections.outline.section.open=true;sessions.outline.show();},
    relocalize() {
      closeContextMenu();
      panel.setAttribute('aria-label', t('项目文件','Project files'));
      contextMenu.setAttribute('aria-label',t('文件操作','File actions'));
      toggle.title = t('显示/隐藏项目文件','Toggle project files');
      toggle.setAttribute('aria-label', toggle.title);
      search.relocalize();
      fileView.relocalize();
      localize(panel);
      treeView.invalidate();
      render();
    }};
}
