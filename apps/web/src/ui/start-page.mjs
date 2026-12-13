import {desktopStart} from './start-desktop.mjs';
import {startBrand} from './start-brand.mjs';
import {icon} from '../editor/icons.js';
import {getLanguage,t} from './i18n.mjs';
import {renderRecentPanel} from './start-recent-panel.mjs';
import {installStartTemplateLibrary} from './start-template-library.mjs';

const glyphPaths = {
  home: 'm3 10 9-7 9 7v11h-6v-7H9v7H3z',
  blank: 'M5 2h9l5 5v15H5z M14 2v6h5 M8.5 14h7m-3.5-3.5v7',
  library: 'M6 3h14a1 1 0 0 1 1 1v14 M3 7h13v14H3z M6 11h7m-7 3h5m-5 3h4',
  recent: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0z',
};

export function installStartPage({createDocument,openFile,openRecent,openProject,createProject,onClose,onShow}) {
  const dialog=document.createElement('dialog');
  dialog.id='start-page';
  dialog.dataset.platform=window.lineaeDesktop?'desktop':'web';
  dialog.setAttribute('aria-label','Lineae');
  const caption=document.createElement('div');
  caption.className='start-identity';
  if(dialog.dataset.platform==='web')caption.innerHTML=startBrand;
  else {
    const title=document.createElement('span');
    title.className='start-caption-title';
    title.textContent='Lineae';
    caption.append(title);
  }
  const surface=document.createElement('div');
  surface.className='start-surface';
  const status=document.createElement('p');
  status.className='start-message';
  status.setAttribute('role','status');
  dialog.append(caption,surface,status);
  document.body.append(dialog);
  let generation=0;
  let busy=false;
  let languagePending=false;
  let disclosure=null;
  let libraryOrigin=null;

  function report(message='') {
    status.textContent=message;
    status.hidden=!message;
  }
  function setBusy(value) {
    busy=value;
    dialog.setAttribute('aria-busy',String(value));
    surface.inert=value;
  }
  async function run(action) {
    if(busy||!dialog.open)return;
    const version=generation,focused=document.activeElement;
    const current=()=>dialog.open&&generation===version;
    closeMenu();
    report();
    setBusy(true);
    try {return await action(current);}
    catch(error){if(current()&&error?.name!=='AbortError')report(String(error?.message??error));}
    finally {
      if(current()){
        setBusy(false);
        if(languagePending){languagePending=false;relocalize();}
        if(focused?.isConnected&&!focused.closest('[hidden]'))focused.focus();
      }
    }
  }
  function closeMenu(restore=false) {
    if(!disclosure)return false;
    const {toggle,panel}=disclosure;
    disclosure=null;
    panel.hidden=true;
    toggle.setAttribute('aria-expanded','false');
    if(restore)toggle.focus();
    return true;
  }
  function mount(view) {
    closeMenu();
    report();
    generation++;
    dialog.dataset.view=view;
    surface.replaceChildren();
    return generation;
  }
  function action(key,label,callback) {
    const button=document.createElement('button');
    button.type='button';
    button.dataset.startAction=key;
    button.textContent=label;
    button.onclick=callback;
    return button;
  }
  function withIcon(button,glyph) {
    const path=glyphPaths[glyph];
    if(path){
      button.insertAdjacentHTML('afterbegin','<svg class="ui-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>');
      if(glyph==='recent'){
        button.firstElementChild.insertAdjacentHTML('beforeend','<path class="start-clock-hands" d="M12 6v6l5 3" fill="none"/>');
      }
    }else button.prepend(icon(glyph));
    return button;
  }
  function home(section='home',resume) {
    templates.invalidate();
    mount('home');
    surface.innerHTML=`<div class="start-rail">${startBrand}<nav class="start-nav"></nav><div class="start-rail-bottom"></div></div><section class="start-home"><h1></h1><div class="start-cards"></div><section class="start-recent" tabindex="-1"><div class="start-recent-tools"><h2></h2></div></section></section>`;
    const find=selector=>surface.querySelector(selector);
    find('.start-home > h1').textContent=t('新建','New');
    find('.start-recent h2').textContent=t('最近文档','Recent documents');
    const nav=find('.start-nav');
    find('.start-rail-bottom').append(withIcon(action('settings',t('设置','Settings'),()=>{
      document.dispatchEvent(new CustomEvent('lineae-open-settings'));
    }),'settings'),withIcon(action('back',t('返回编辑器','Back to editor'),finish),'chevronRight'));
    if(dialog.dataset.platform==='desktop'){
      desktopStart({surface,nav,section,resume,restore:home,action,withIcon,run,templates,openLibrary,report,finish,
        createDocument,createProject,openFile,openProject,openRecent});
      return;
    }
    const homeNav=withIcon(action('home',t('开始','Start'),()=>focusAction('blank')),'home');
    const recentNav=withIcon(action('recent',t('最近','Recent'),()=>{
      find('.start-recent').focus();
      recentNav.setAttribute('aria-current','location');
      homeNav.removeAttribute('aria-current');
    }),'recent');
    homeNav.onclick=()=>{
      recentNav.removeAttribute('aria-current');
      homeNav.setAttribute('aria-current','page');
      focusAction('blank');
    };
    homeNav.setAttribute('aria-current','page');
    nav.append(homeNav,withIcon(action('library-nav',t('新建','New'),openLibrary),'blank'),recentNav,withIcon(action('open-nav',t('打开','Open'),()=>run(openFile)),'folderOpen'));
    function card(key,label,callback,extra) {
      const container=document.createElement('div');
      container.className='start-card';
      const primary=action(key,label,callback);
      primary.className='start-primary';
      withIcon(primary,key==='file'?'folderOpen':key);
      primary.firstElementChild.classList.add('start-art');
      container.append(primary);
      if(extra){
        const [id,name,invoke]=extra;
        const toggle=action(key+'-options','',()=>{
          const opened=disclosure?.toggle===toggle;
          closeMenu();
          if(opened)return;
          disclosure={toggle,panel};
          toggle.setAttribute('aria-expanded','true');
          panel.hidden=false;
          option.focus();
        });
        toggle.className='start-card-toggle';
        const optionsLabel=key==='blank'?t('新建选项','New options'):t('打开选项','Open options');
        toggle.setAttribute('aria-label',optionsLabel);
        toggle.title=optionsLabel;
        toggle.setAttribute('aria-expanded','false');
        toggle.append(icon('chevronDown'));
        const panel=document.createElement('div');
        panel.className='start-options';
        panel.id='start-options-'+key;
        panel.hidden=true;
        toggle.setAttribute('aria-controls',panel.id);
        const option=action(id,name,()=>{closeMenu(true);void run(invoke);});
        panel.append(option);
        container.append(toggle,panel);
      }
      find('.start-cards').append(container);
    }
    card('blank',t('空白文档','Blank document'),()=>run(()=>createDocument()),['new-project',t('新建工程','New project'),()=>createProject()]);
    card('library',t('从模板新建','New from template'),openLibrary);
    card('file',t('打开','Open'),()=>run(openFile),['project',t('打开工程','Open project'),openProject]);
    renderRecentPanel(find('.start-recent'),{run,openRecent,openFile});
  }
  function focusAction(key) {
    surface.querySelector('[data-start-action="'+key+'"]')?.focus();
  }
  const templates=installStartTemplateLibrary({
    surface,mount,run,createDocument,createProject,
    home:leaveLibrary,backToEditor:()=>libraryOrigin===null,
  });
  function openLibrary(event) {
    libraryOrigin=event.currentTarget.dataset.startAction;
    templates.show();
  }
  function leaveLibrary() {
    if(libraryOrigin===null)return finish();
    home(libraryOrigin==='library-new'?'new':'home');
    focusAction(libraryOrigin);
  }
  function show({initial=false,library=false}={}) {
    if(dialog.open)return;
    dialog.lang=getLanguage();
    dialog.toggleAttribute('data-cold-start',initial);
    languagePending=false;
    setBusy(false);
    libraryOrigin=null;
    if(library)surface.replaceChildren();
    else home();
    dialog.showModal();
    if(library)templates.show();
    else focusAction('blank');
    onShow?.(caption);
  }
  function finish() {
    if(!dialog.open)return;
    generation++;
    closeMenu();
    templates.invalidate();
    dialog.close();
    setBusy(false);
    onClose?.();
  }
  function back() {
    if(busy||closeMenu(true)||templates.stepBack())return;
    if(dialog.dataset.view==='library')leaveLibrary();
    else finish();
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();back();});
  dialog.addEventListener('click',e=>{
    if(disclosure&&!disclosure.toggle.contains(e.target)&&!disclosure.panel.contains(e.target))closeMenu();
  });
  dialog.addEventListener('focusin',e=>{
    if(disclosure&&!disclosure.panel.contains(e.target)&&e.target!==disclosure.toggle)closeMenu();
  });
  dialog.addEventListener('keydown',e=>{
    if(e.isComposing||e.defaultPrevented)return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();back();
    }else if(!e.altKey&&!e.shiftKey&&(e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='n'){
      e.preventDefault();e.stopPropagation();void run(()=>createDocument());
    }
  });
  function relocalize() {
    dialog.lang=getLanguage();
    if(!dialog.open)return;
    if(busy){languagePending=true;return;}
    if(dialog.dataset.view==='home'){
      const action=document.activeElement?.dataset.startAction;
      home(surface.querySelector('.start-home')?.dataset.section);if(action)focusAction(action);
    }
    else templates.relocalize();
  }
  return {dialog,get open(){return dialog.open;},get busy(){return busy;},show,finish,report,relocalize};
}
