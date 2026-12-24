import {desktopStart} from './start-desktop.mjs';
import {startBrand} from './start-brand.mjs';
import {icon} from '../editor/icons.js';
import {getLanguage,t} from './i18n.mjs';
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
  if(dialog.dataset.platform==='web')caption.hidden=true;
  else {
    const title=document.createElement('span');
    title.className='start-caption-title';
    title.textContent='Lineæ';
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
  let libraryOrigin=null;
  let projectTemplateMode=false;
  let documentCreate=createDocument;
  let projectCreate=createProject;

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
  function mount(view) {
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
    surface.innerHTML=`<div class="start-rail">${startBrand}<nav class="start-nav"></nav><div class="start-rail-bottom"></div></div><section class="start-home"></section>`;
    const find=selector=>surface.querySelector(selector);
    const nav=find('.start-nav');
    find('.start-rail-bottom').append(withIcon(action('settings',t('设置','Settings'),()=>{
      document.dispatchEvent(new CustomEvent('lineae-open-settings'));
    }),'settings'),withIcon(action('back',t('返回','Back'),finish),'chevronRight'));
    desktopStart({surface,nav,section,resume,restore:home,action,withIcon,run,templates,openLibrary,report,finish,
        createDocument,createProject,openFile,openProject,openRecent});
  }
  function focusAction(key) {
    surface.querySelector('[data-start-action="'+key+'"]')?.focus();
  }
  const templates=installStartTemplateLibrary({
    surface,mount,run,
    createDocument:(...args)=>documentCreate(...args),
    createProject:(...args)=>projectCreate(...args),
    home:leaveLibrary,backToEditor:()=>projectTemplateMode||libraryOrigin===null,
  });
  function openLibrary(event) {
    libraryOrigin=event.currentTarget.dataset.startAction;
    templates.show();
  }
  function leaveLibrary() {
    if(projectTemplateMode){finish();return;}
    if(libraryOrigin===null)return finish();
    home(libraryOrigin==='library-new'?'new':'home');
    focusAction(libraryOrigin);
  }
  function show({initial=false,library=false,templateTarget=null}={}) {
    if(dialog.open)return;
    dialog.lang=getLanguage();
    dialog.toggleAttribute('data-cold-start',initial);
    languagePending=false;
    setBusy(false);
    libraryOrigin=null;
    projectTemplateMode=Boolean(templateTarget);
    documentCreate=templateTarget?.createDocument??createDocument;
    projectCreate=templateTarget?.createProject??createProject;
    templates.configure(templateTarget
      ? {includeProjects:false,defaultFilename:template=>template.filename||'lineae.tex'}
      : {includeProjects:true,defaultFilename:()=>'lineae.tex'});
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
    templates.invalidate();
    dialog.close();
    setBusy(false);
    projectTemplateMode=false;
    documentCreate=createDocument;
    projectCreate=createProject;
    onClose?.();
  }
  function back() {
    if(busy||templates.stepBack())return;
    if(dialog.dataset.view==='home'&&surface.querySelector('[data-section=new].start-home')){
      home();focusAction('library-nav');return;
    }
    if(dialog.dataset.view==='library')leaveLibrary();
    else finish();
  }
  dialog.addEventListener('cancel',e=>{e.preventDefault();back();});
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
