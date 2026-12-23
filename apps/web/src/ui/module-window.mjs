import {icon} from '../editor/icons.js';
import {placeWindowClose} from './window-controls.mjs';

export function createModuleWindow(id,labels,glyph) {
  const dialog=document.createElement('dialog');
  dialog.id=id;
  dialog.className='module-window';
  dialog.dataset.uiControl='dialog';
  dialog.setAttribute('aria-labelledby',id+'-heading');

  const caption=document.createElement('div');
  caption.className='module-caption';
  const heading=document.createElement('h2');
  heading.id=id+'-heading';
  [heading.dataset.zh,heading.dataset.en]=labels;
  heading.append(icon(glyph));

  const close=document.createElement('button');
  close.type='button';
  close.dataset.uiControl='icon-button';
  close.dataset.uiIconButton='toolbar';
  close.dataset.zhTitle='关闭';
  close.dataset.enTitle='Close';
  close.append(icon('close'));
  close.onclick=()=>dialog.close();
  caption.append(heading,close);
  placeWindowClose(close);
  dialog.append(caption);
  return dialog;
}
