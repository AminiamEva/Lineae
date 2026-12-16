import {icon} from '../editor/icons.js';
import {t} from './i18n.mjs';

export function mountDesktopTitlebar(header,tabRow,desktop,signal,guide) {
  header.dataset.desktopChrome=desktop.isMac?'mac':'custom';
  const caption=document.createElement('div');
  caption.className='desktop-caption desktop-titlebar';
  const file=document.createElement('div');
  file.className='desktop-file-title';
  file.setAttribute('data-tauri-drag-region','');
  const title=document.createElement('span');
  title.className='desktop-document-title';
  const dirtyMark=document.createElement('span');
  dirtyMark.className='desktop-title-dirty';
  dirtyMark.textContent='*';
  file.append(title,dirtyMark);
  const end=document.createElement('div');
  end.className='desktop-titlebar-end';
  const drag=document.createElement('span');
  drag.className='desktop-titlebar-drag';
  drag.setAttribute('data-tauri-drag-region','');
  drag.setAttribute('aria-hidden','true');
  end.append(drag,guide.root);
  tabRow.before(caption);
  caption.append(file,tabRow,end);

  function setTitle(name,dirty) {
    title.textContent=title.title=name||'Lineae';
    dirtyMark.hidden=!dirty;
  }
  setTitle('',false);

  const nativeWindow=desktop.isMac?null:desktop.windowControls;
  let controls;
  let relocalize;
  let autosave;
  if(desktop.isMac){
    const label=document.createElement('label');
    label.className='desktop-autosave';
    autosave=document.createElement('input');
    autosave.type='checkbox';
    autosave.setAttribute('role','switch');
    const text=document.createElement('span');
    relocalize=()=>{text.textContent=label.title=t('自动保存','AutoSave');};
    relocalize();
    label.append(text,autosave);
    file.prepend(label);
  }
  if(nativeWindow) {
    controls=document.createElement('div');
    controls.className='desktop-window-controls';
    controls.dataset.uiIconButton='toolbar';
    end.append(controls);
    const options={signal};
    function control(action,run) {
      const button=document.createElement('button');
      button.type='button';
      button.dataset.uiControl='icon-button';
      button.dataset.windowAction=action;
      button.addEventListener('mousedown',event=>event.preventDefault(),options);
      button.addEventListener('click',()=>run().catch(console.error),options);
      controls.append(button);
      return button;
    }
    let maximized=false;
    const minimize=control('minimize',()=>nativeWindow.minimize());
    const maximize=control('maximize',async()=>{
      await nativeWindow.toggleMaximize();
      await syncMaximized();
    });
    // Use the window's normal close request so the editor can protect unsaved changes.
    const close=control('close',()=>nativeWindow.close());
    minimize.append(icon('windowMinimize'));
    close.append(icon('close'));
    function label(button,zh,en) {
      button.title=t(zh,en);
      button.setAttribute('aria-label',button.title);
    }
    relocalize=()=>{
      label(minimize,'最小化','Minimize');
      label(close,'关闭窗口','Close window');
      if(maximized)label(maximize,'还原窗口','Restore window');
      else label(maximize,'最大化','Maximize');
    };
    function updateMaximize() {
      maximize.replaceChildren(icon(maximized?'windowRestore':'windowMaximize'));
      relocalize();
    }
    async function syncMaximized() {
      const next=await nativeWindow.isMaximized();
      if(maximized===next)return;
      maximized=next;
      updateMaximize();
    }
    updateMaximize();
    syncMaximized().catch(console.error);
    window.addEventListener('resize',()=>syncMaximized().catch(console.error),options);
  }

  function mountInStartPage(identity) {
    // A modal start page makes the editor caption inert.
    if(identity) {
      identity.classList.add('desktop-caption');
      identity.setAttribute('data-tauri-drag-region','');
    }
    guide.close();
    (identity??caption).append(end);
  }
  return {setTitle,relocalize,mountInStartPage,autosave};
}
