import {icon} from '../editor/icons.js';
import {getLanguage,localize,t} from './i18n.mjs';
import {editRecentFile,listRecentFiles} from './recent-files.mjs';
import {listProjectTemplates,loadProjectTemplate} from '../project/project-templates.mjs';
import {listTexTemplates,texTemplateCard} from './tex-templates.mjs';

function element(tag,className) {
  const node=document.createElement(tag);
  node.className=className;
  return node;
}

function label(node,zh,en) {
  node.dataset.zh=zh;
  node.dataset.en=en;
  node.append(t(zh,en));
  return node;
}

function button(key,glyph,zh,en,action) {
  const node=document.createElement('button');
  node.type='button';
  node.dataset.startAction=key;
  if(glyph)node.append(icon(glyph));
  node.onclick=action;
  return label(node,zh,en);
}

function displayPath(entry) {
  return entry.id.startsWith('browser:')?'':entry.id.replace(/^\\\\\?\\UNC\\/i,'\\\\').replace(/^\\\\\?\\/,'');
}

export function installStartPage({tools,createDocument,createProject,openFile,openProject,save,closeDocument,openRecent,isProject,onClose,onShow}) {
  const dialog=element('dialog','start-page');
  dialog.id='start-page';
  dialog.setAttribute('aria-labelledby','start-page-title');
  const nav=element('nav','start-navigation');
  const back=button('back','chevronLeft','返回编辑器','Back to editor',()=>{if(!busy)finish();});
  const brand=element('div','start-brand');
  const logo=document.createElement('img');
  logo.src='./assets/brand/lineae-logo.png';
  logo.alt='';
  brand.append(logo,'Lineae');
  nav.append(brand,back);
  const pages={
    home:['layout','主页','Home'],
    new:['sourceFile','新建','New'],
    open:['folderOpen','打开','Open'],
  };
  const pageButtons=Object.fromEntries(Object.entries(pages).map(([key,[glyph,zh,en]])=>[
    key,nav.appendChild(button(key,glyph,zh,en,()=>{if(!busy)select(key);})),
  ]));
  const saveButton=button('save','save','保存','Save',()=>run(()=>saveAndReturn(false)));
  const saveAs=button('save-as','save','另存为','Save as',()=>run(()=>saveAndReturn(true)));
  saveAs.dataset.tool='saveAs';
  nav.append(document.createElement('hr'),saveButton,saveAs,
    button('close','close','关闭','Close',()=>run(closeDocument)));

  const main=element('div','start-content');
  const title=element('h1','start-heading');
  title.id='start-page-title';
  title.tabIndex=-1;
  const status=element('p','start-status');
  status.setAttribute('role','status');
  status.hidden=true;
  const library=element('section','start-library');
  const libraryTitle=label(document.createElement('h2'),'新建','New');
  const templates=element('div','start-templates');
  const blank=button('blank','sourceFile','空白文档','Blank document',()=>run(()=>createDocument()));
  blank.className='tex-template start-blank';
  const newProject=tools.querySelector('#project-new');
  newProject.dataset.startAction='new-project';
  newProject.onclick=()=>run(()=>createProject());
  library.append(libraryTitle,templates,newProject);
  const projectLibrary=element('section','start-library');
  projectLibrary.id='start-project-templates';
  const projectTemplates=element('div','start-templates');
  projectLibrary.hidden=true;
  projectLibrary.append(label(document.createElement('h2'),'工程模板','Project templates'),projectTemplates);

  const opening=element('section','start-open');
  const openingTitle=label(document.createElement('h2'),'打开','Open');
  const browse=element('div','start-browse');
  const browseFile=tools.querySelector('[data-tool=open]');
  browseFile.dataset.startAction='file';
  browseFile.onclick=()=>run(openFile);
  const browseProject=tools.querySelector('#project-open');
  browseProject.dataset.startAction='project';
  browseProject.onclick=()=>run(()=>openProject());
  browse.append(browseFile,browseProject);
  const filters=element('div','start-filters');
  const recent=button('recent',null,'最近','Recent',()=>chooseList(false));
  const favorites=button('favorites',null,'收藏','Favorites',()=>chooseList(true));
  const search=element('input','start-search');
  search.type='search';
  search.addEventListener('input',renderRecents);
  filters.append(recent,favorites,search);
  const fileList=element('ul','start-recents');
  const empty=element('p','start-empty');
  opening.append(openingTitle,browse,filters,fileList,empty);
  tools.className='start-extras';
  main.append(title,status,library,projectLibrary,opening,tools);
  dialog.append(nav,main);
  document.body.append(dialog);

  let page='home',pinnedOnly=false,busy=false,entries=[],request=0;
  async function saveAndReturn(asCopy) {
    if(await save(asCopy))finish();
  }
  function renderTemplates() {
    templates.replaceChildren(blank,...listTexTemplates().map(template=>
      texTemplateCard(template,()=>run(async()=>createDocument(await template.loadSource())))));
  }
  async function renderProjectTemplates() {
    const catalog=await listProjectTemplates();
    if(page!=='new'||!dialog.open)return;
    projectTemplates.replaceChildren(...catalog.map(template=>texTemplateCard({...template,cover:template.preview},
      ()=>run(()=>createProject(()=>loadProjectTemplate(template.id))))));
    projectLibrary.hidden=!catalog.length;
  }
  function chooseList(favoritesOnly) {
    if(busy)return;
    pinnedOnly=favoritesOnly;
    renderRecents();
  }
  function renderRecents() {
    recent.setAttribute('aria-pressed',String(!pinnedOnly));
    favorites.setAttribute('aria-pressed',String(pinnedOnly));
    const query=search.value.trim().toLocaleLowerCase();
    const items=entries.filter(entry=>(pinnedOnly?entry.pinned:true)&&
      `${entry.name} ${displayPath(entry)}`.toLocaleLowerCase().includes(query));
    const date=new Intl.DateTimeFormat(getLanguage(),{dateStyle:'medium'});
    fileList.replaceChildren(...items.map(entry=>{
      const row=element('li','start-recent');
      row.dataset.recentKind=entry.kind;
      const open=element('button','start-recent-open');
      open.type='button';
      open.onclick=()=>run(()=>openRecent(entry));
      const details=element('span','start-recent-details');
      const name=element('strong','start-recent-name');
      name.textContent=entry.name;
      const path=element('span','start-recent-path');
      path.textContent=displayPath(entry);
      path.title=path.textContent;
      path.hidden=!path.textContent;
      details.append(name,path);
      open.append(icon(entry.kind==='project'?'folder':'sourceFile'),details);
      const accessed=element('time','start-recent-date');
      accessed.textContent=date.format(entry.accessedAt);
      const pin=recentAction('favorite','star',entry.pinned?t('取消收藏','Remove favorite'):t('收藏','Add to favorites'),entry,entry.pinned?'unpin':'pin');
      pin.setAttribute('aria-pressed',String(entry.pinned));
      const remove=recentAction('remove','close',t('从列表移除','Remove from list'),entry,'remove');
      row.append(open,accessed,pin,remove);
      return row;
    }));
    empty.hidden=items.length>0;
    empty.textContent=query?t('没有匹配项','No matching files'):pinnedOnly?t('暂无收藏','No favorites yet'):t('暂无最近打开的文件','No recent files yet');
  }
  function recentAction(key,glyph,caption,entry,action) {
    const control=element('button','start-recent-action');
    control.type='button';
    control.dataset.recentAction=key;
    control.setAttribute('aria-label',`${caption} · ${entry.name}`);
    control.title=caption;
    control.append(icon(glyph));
    control.onclick=()=>run(async()=>{
      const index=[...fileList.children].indexOf(control.parentElement);
      await editRecentFile(entry.kind,entry.id,action);
      await refreshRecents();
      const row=fileList.children[Math.min(index,fileList.children.length-1)];
      (row?.querySelector(`[data-recent-action=${key}]`)??(pinnedOnly?favorites:recent)).focus();
    });
    return control;
  }
  async function refreshRecents() {
    if(!dialog.open)return;
    const current=++request;
    try {
      const next=await listRecentFiles();
      if(request===current){entries=next;renderRecents();}
    }catch(error){if(request===current)report(error);}
  }
  function select(next,focus=true) {
    page=next;
    title.textContent=t(...pages[page].slice(1));
    for(const [key,node] of Object.entries(pageButtons))node.setAttribute('aria-current',String(key===page));
    library.hidden=page==='open';
    libraryTitle.hidden=page==='new';
    opening.hidden=page==='new';
    openingTitle.hidden=page==='open';
    tools.hidden=page==='new';
    projectLibrary.hidden=page!=='new'||!projectTemplates.childElementCount;
    if(dialog.open&&page==='new')void renderProjectTemplates().catch(error=>{if(page==='new')report(error);});
    if(focus)title.focus();
  }
  function relocalize() {
    dialog.lang=getLanguage();
    localize(dialog);
    nav.setAttribute('aria-label',t('文件','File'));
    search.placeholder=t('搜索最近文件','Search recent files');
    search.setAttribute('aria-label',search.placeholder);
    renderTemplates();
    renderRecents();
    select(page,false);
  }
  function report(message) {
    status.textContent=String(message?.message??message??'');
    status.hidden=!status.textContent;
  }
  async function run(action) {
    if(busy)return;
    busy=true;
    dialog.setAttribute('aria-busy','true');
    const focused=document.activeElement;
    report('');
    try {return await action();}
    catch(error){if(error?.name!=='AbortError')report(error);}
    finally {
      busy=false;
      dialog.setAttribute('aria-busy','false');
      if(dialog.open&&focused instanceof HTMLElement&&focused.isConnected&&document.activeElement===document.body)focused.focus();
    }
  }
  function show({initial=false,page:section='home'}={}) {
    if(!dialog.open){
      dialog.toggleAttribute('data-cold-start',initial);
      search.value='';
      pinnedOnly=false;
      report('');
      dialog.showModal();
      onShow?.();
    }
    saveAs.textContent='';
    saveAs.append(icon('save'));
    if(isProject())label(saveAs,'另存当前文件','Save current file as');
    else label(saveAs,'另存为','Save as');
    select(section);
    renderRecents();
    void refreshRecents();
  }
  function finish() {
    if(!dialog.open)return;
    request++;
    dialog.close();
    onClose?.();
  }
  dialog.setAttribute('aria-busy','false');
  dialog.addEventListener('click',event=>{
    if(busy&&event.target.closest?.('button')){event.preventDefault();event.stopImmediatePropagation();}
  },true);
  dialog.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.isComposing)return;
    event.preventDefault();
    event.stopPropagation();
    if(!busy)finish();
  });
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)finish();});
  relocalize();
  return {get open(){return dialog.open;},get busy(){return busy;},get coldStart(){return dialog.open&&dialog.hasAttribute('data-cold-start');},
    show,finish,report,relocalize,refreshRecents,
    clearReport(message){if(status.textContent===message)report('');}};
}
