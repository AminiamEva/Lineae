import {TEMPLATE_CATEGORIES} from '../project/project-templates.mjs';
import {t} from './i18n.mjs';
import {recentDocuments,toggleFavorite} from './recent-documents.mjs';
import {recentButton} from './start-recent-panel.mjs';
import {browseTemplates} from './template-browse.mjs';
import {icon} from '../editor/icons.js';

export function desktopStart({surface,nav,section,action,withIcon,run,templates,openLibrary,report,finish,
  createDocument,createProject,openFile,openProject,openRecent,modules,resume,restore}) {
  const main=surface.querySelector('.start-home');
  main.innerHTML=`<div class="desk-scroll">
    <div class="desk-tools" data-ui-search="compact"><div></div><label class="start-search-box" data-ui-control="search"><input type="search"></label></div>
    <div class="desk-gallery"></div>
    <div class="desk-browser"><div class="desk-locations"></div><aside></aside><section><div class="desk-tabs"></div><div class="desk-files"></div></section></div>
  </div><footer></footer><section class="start-module" hidden></section>`;
  const find=selector=>main.querySelector(selector);
  const scroll=find('.desk-scroll'),gallery=find('.desk-gallery'),tools=find('.desk-tools > div');
  const modulePanel=find('.start-module'),footer=find('footer');
  const tabs=find('.desk-tabs'),files=find('.desk-files'),folders=find('aside'),search=find('input');
  search.parentElement.prepend(icon('sourceFind'));
  const create=t('创建','Create'),open=t('打开','Open');
  const confirm=action('blank',create,null);
  const file=withIcon(action('file',t('打开文件','Open file'),()=>run(openFile)),'folderOpen');
  const project=withIcon(action('project',t('打开工程','Open project'),()=>run(openProject)),'folderOpen');
  const newProject=withIcon(action('new-project',t('新建工程','New project'),()=>run(()=>createProject())),'blank');
  const cancel=action('cancel',t('取消','Cancel'),finish);
  const locations=find('.desk-locations');
  find('footer').append(newProject,cancel,confirm);
  let favorites=false,folder='',selected=null;
  function select(button,label,invoke){
    selected?.setAttribute('aria-pressed','false');
    selected=button;
    button?.setAttribute('aria-pressed','true');
    confirm.textContent=label;
    confirm.disabled=!button;
    confirm.onclick=invoke;
    confirm.dataset.startAction=button===blank?'blank':'confirm';
  }
  function bind(button,label,invoke){
    button.setAttribute('aria-pressed','false');
    button.onclick=()=>select(button,label,invoke);
    button.ondblclick=invoke;
    button.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)invoke();}
    };
  }
  const blank=action('blank-tile','',null);
  blank.className='start-tile';
  blank.innerHTML='<span class="start-cover"></span><span class="start-tile-name"></span>';
  blank.lastChild.textContent=t('空白文档','Blank document');
  bind(blank,create,()=>run(()=>createDocument()));
  const more=action('library',t('更多模板','More templates'),openLibrary);
  const collapse=withIcon(action('templates',t('模板','Templates'),()=>{
    gallery.hidden=!gallery.hidden;
    collapse.setAttribute('aria-expanded',String(!gallery.hidden));
    if(gallery.hidden&&gallery.contains(selected))select(null,create,null);
    if(!gallery.hidden&&!selected)blank.click();
  }),'chevronDown');
  const all=action('all','',()=>{favorites=false;renderFiles();});
  const starred=action('favorites',t('收藏','Favourites'),()=>{favorites=true;renderFiles();});
  tabs.append(all,starred);
  const directory=row=>row.path?.slice(0,-row.name.length)||'';
  function renderFiles(){
    if(files.contains(selected))select(null,open,null);
    all.setAttribute('aria-pressed',String(!favorites));
    starred.setAttribute('aria-pressed',String(favorites));
    const query=search.value.trim().toLowerCase();
    const rows=recentDocuments().filter(row=>(!favorites||row.favorite)&&(!folder||directory(row)===folder)&&
      [row.name,row.path].some(value=>value?.toLowerCase().includes(query)));
    files.replaceChildren();
    if(!rows.length){
      const empty=document.createElement('p');
      empty.textContent=query?t('没有匹配的文档','No matching documents'):favorites?t('暂无收藏','No favourites'):t('暂无最近文档','No recent documents');
      files.append(empty);return;
    }
    const header=document.createElement('div');
    header.className='start-recent-header';
    header.innerHTML='<span></span><span></span>';
    header.firstChild.textContent=t('名称','Name');header.lastChild.textContent=t('最近打开时间','Last opened');
    files.append(header);
    rows.forEach((row,index)=>{
      const line=document.createElement('div');
      line.className='desk-row';
      const button=recentButton(row,index);
      const reopen=()=>run(()=>openRecent(row));
      if(main.dataset.section==='open')bind(button,open,reopen);
      else button.onclick=reopen;
      const star=action('favorite-'+index,'',()=>{
        toggleFavorite(row.id);
        if(favorites){renderFiles();starred.focus();return;}
        star.setAttribute('aria-pressed',String(star.getAttribute('aria-pressed')!=='true'));
      });
      star.setAttribute('aria-label',t('收藏','Favourite')+' '+row.name);
      star.setAttribute('aria-pressed',String(!!row.favorite));
      star.innerHTML='<svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round" aria-hidden="true"><path d="m12 2 3 6.5 7 1-5 5 1.2 7L12 18l-6.2 3.5 1.2-7-5-5 7-1z"/></svg>';
      line.append(button,star);files.append(line);
    });
  }
  function renderFolders(){
    folders.replaceChildren();
    const paths=new Set(recentDocuments().map(directory).filter(Boolean));
    for(const path of ['',...paths]){
      const entry=withIcon(action('folder-'+folders.childElementCount,path||t('最近文件夹','Recent folders'),()=>{
        folder=path;renderFiles();
        for(const other of folders.children)other.setAttribute('aria-pressed',String(other===entry));
      }),'folderOpen');
      entry.title=path;entry.setAttribute('aria-pressed',String(!path));folders.append(entry);
    }
  }
  function show(next){
    templates.invalidate();report();main.dataset.section=next;
    for(const link of nav.querySelectorAll('[data-section]')){
      if(link.dataset.section===next)link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    const module=modules.find(item=>item.id===next);
    modulePanel.hidden=!module;
    scroll.hidden=footer.hidden=Boolean(module);
    modulePanel.replaceChildren();
    if(module){module.render(modulePanel);return;}
    const home=next==='home',isNew=next==='new';
    search.value='';search.oninput=renderFiles;scroll.scrollTop=0;folder='';favorites=false;
    search.placeholder=isNew?t('搜索模板','Search templates'):t('搜索文档','Search documents');
    search.setAttribute('aria-label',search.placeholder);
    tools.replaceChildren();gallery.replaceChildren();gallery.hidden=!home&&!isNew;
    folders.hidden=next!=='open';find('.desk-browser').hidden=isNew;
    locations.hidden=next!=='open';
    if(next==='open')locations.append(file,project);
    else cancel.before(file,project);
    file.hidden=project.hidden=isNew;newProject.hidden=!home&&!isNew;
    select(null,isNew?create:open,null);
    if(home||isNew){
      if(home){tools.append(collapse);collapse.setAttribute('aria-expanded','true');}
      more.dataset.startAction=isNew?'library-new':'library';
      more.onclick=openLibrary;
      more.textContent=isNew?t('模板库','Template library'):t('更多模板','More templates');
      tools.append(more);
      blank.hidden=false;
      gallery.append(blank);blank.click();
      const empty=document.createElement('p');
      empty.textContent=t('没有匹配的模板','No matching templates');
      empty.hidden=true;
      gallery.append(empty);
      const cache=new Map();
      let category=resume?.category||'all';
      const categories=document.createElement('div');
      categories.className='desk-categories';
      if(isNew)tools.prepend(categories);
      templates.gallery(scroll,(items,tile)=>{
        const ordered=home?items.slice(0,7):items;
        const cards=ordered.map(item=>{
          if(cache.has(item.id))return cache.get(item.id);
          const card=tile(item);cache.set(item.id,card);
          bind(card,create,()=>{
            const offset=scroll.scrollTop,left=gallery.scrollLeft,query=search.value;
            templates.choose(item,false,()=>restore(next,{id:item.id,offset,left,query,category}));
          });
          return card;
        });
        for(const card of cards)if(!card.parentNode)gallery.append(card);
        if(isNew){
          const menu=document.createElement('select');
          menu.setAttribute('aria-label',t('模板分类','Template category'));
          const prompt=new Option(t('更多','More'),'');
          prompt.disabled=true;
          menu.add(prompt);
          function syncMenu(){
            const active=categories.querySelector('[aria-pressed=true]');
            menu.value=active?.getClientRects().length?'':category;
          }
          function filter(id){
            category=id;
            for(const tab of categories.querySelectorAll('button')){
              tab.setAttribute('aria-pressed',String(tab.dataset.startAction==='category-'+id));
            }
            syncMenu();
            search.oninput();
          }
          menu.onchange=()=>filter(menu.value);
          categories.replaceChildren();
          for(const [id,names] of Object.entries({all:['全部','All'],...TEMPLATE_CATEGORIES})){
            if(id!=='all'&&!items.some(item=>item.category===id))continue;
            menu.add(new Option(t(...names),id));
            const tab=action('category-'+id,t(...names),()=>filter(id));
            tab.setAttribute('aria-pressed',String(category===id));
            categories.append(tab);
          }
          categories.append(menu);
          const tabs=Array.from(categories.querySelectorAll('button'));
          function fitCategories(){
            for(const tab of tabs)tab.hidden=false;
            menu.hidden=false;
            const gap=parseFloat(getComputedStyle(categories).columnGap);
            const available=categories.getBoundingClientRect().width;
            const widths=tabs.map(tab=>tab.getBoundingClientRect().width+gap);
            menu.hidden=widths.reduce((total,width)=>total+width,-gap)<=available;
            let remaining=available-menu.getBoundingClientRect().width;
            tabs.forEach((tab,index)=>{
              remaining-=widths[index];
              tab.hidden=!menu.hidden && remaining<0;
              menu.options[index+1].hidden=!tab.hidden;
            });
            syncMenu();
          }
          fitCategories();
          new ResizeObserver(fitCategories).observe(categories);
        }
        if(isNew)search.oninput=()=>{
          const matches=new Set(browseTemplates(items,{category,query:search.value}).map(item=>item.id));
          blank.hidden=category!=='all'||!!search.value.trim();
          for(const card of cards)card.hidden=!matches.has(card.dataset.templateId);
          empty.hidden=!blank.hidden||matches.size>0;
          if(selected?.hidden)select(null,create,null);
          if(!selected&&!blank.hidden)blank.click();
        };
        if(isNew)search.oninput();
        const previous=cache.get(resume?.id);
        if(previous){
          search.value=resume.query;
          search.oninput();
          previous.click();previous.focus({preventScroll:true});
          scroll.scrollTop=resume.offset;gallery.scrollLeft=resume.left;resume=null;
        }
      },report);
    }
    if(!isNew){
      all.textContent=home?t('最近使用','Recents'):t('全部','All');
      search.oninput=renderFiles;
      if(next==='open')renderFolders();
      renderFiles();
    }
  }
  for(const [id,key,label,glyph] of [
    ['home','home',t('主页','Home'),'home'],['new','library-nav',t('新建','New'),'blank'],
    ['recent','recent',t('最近','Recents'),'recent'],['open','open-nav',open,'folderOpen'],
  ]){
    const link=withIcon(action(key,label,()=>show(id)),glyph);
    link.dataset.section=id;nav.append(link);
  }
  if(modules.length){
    const group=document.createElement('div');
    group.className='start-module-nav';
    const label=document.createElement('span');
    label.id='start-modules-label';
    label.textContent=t('模块','Modules');
    group.setAttribute('role','group');
    group.setAttribute('aria-labelledby',label.id);
    group.append(label);
    for(const {id,labels,icon:glyph} of modules){
      const button=withIcon(action(id,t(...labels),()=>show(id)),glyph);
      button.dataset.section=id;
      group.append(button);
    }
    nav.append(group);
  }
  show(section);
}
