import {highlightCodeInput} from './code-highlight.js';
import {installCodeAssist,inputCaretRect} from './code-assist.js';
import {installCodeInput,applyInputEdit} from './code-editing.js';
import { popIn } from '../ui/motion.mjs';
import { t } from '../ui/i18n.mjs';

export function promptDialog({ title, value = '', confirm, cancel, multiline = false, codeLanguage, codeBlockAssistance = true, suggestions = true }) {
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'editor-dialog-backdrop';
    const form = document.createElement('form');
    form.className = 'editor-dialog';
    const label = document.createElement('label');
    label.textContent = title;
    const input = document.createElement(multiline ? 'textarea' : 'input');
    if (multiline) {
      input.rows = 12;
      input.spellcheck = false;
      input.setAttribute('aria-label', title);
    } else input.type = 'text';
    input.value = value;
    const actions = document.createElement('div');
    actions.className = 'editor-dialog-actions';
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.textContent = cancel ?? t('取消','Cancel');
    const confirmButton = document.createElement('button');
    confirmButton.type = 'submit';
    confirmButton.textContent = confirm ?? t('确定','OK');
    actions.append(cancelButton, confirmButton);
    form.append(label, input, actions);
    const code=multiline&&codeLanguage!==undefined;
    if(code)installCodeInput(input,codeLanguage,cancelButton,codeBlockAssistance);
    const disposeHighlight=multiline?highlightCodeInput(input,codeLanguage):()=>{};
    const assist=code&&codeBlockAssistance&&codeLanguage?installCodeAssist(input,{
      read:()=>({text:input.value,from:input.selectionStart,to:input.selectionEnd,language:codeLanguage}),
      write:edit=>applyInputEdit(input,edit),
      anchor:state=>inputCaretRect(input,state.from),
      codeNode:()=>input.closest('.code-input')?.querySelector('pre'),
      enabled:()=>suggestions,
    }):null;
    backdrop.append(form);

    const close = result => {
      document.removeEventListener('keydown', onKey, true);
      assist?.destroy();
      disposeHighlight();
      backdrop.remove();
      resolve(result);
    };
    const onKey = event => {
      if(code&&event.target===input){
        if(event.isComposing||event.keyCode===229)return;
        if(event.key==='Escape'&&assist?.escape()){
          event.preventDefault();event.stopPropagation();return;
        }
        if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey){
          event.preventDefault();
          event.stopPropagation();
          form.requestSubmit();
          return;
        }
      }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(null); }
    };
    form.addEventListener('submit', event => { event.preventDefault(); close(input.value); });
    cancelButton.addEventListener('click', () => close(null));
    backdrop.addEventListener('pointerdown', event => { if (event.target === backdrop) close(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(backdrop);
    popIn(form, { prefersReducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false });
    input.focus();
    input.select();
  });
}

export async function askText(title, value = '') {
  const result = await promptDialog({ title, value });
  return result === null ? null : result.trim();
}

// A single-button acknowledgement dialog. Enter, Escape and the confirm button
// all mean "acknowledged"; there is no cancel branch.
export function noticeDialog({ title, confirm }) {
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'editor-dialog-backdrop';
    const form = document.createElement('form');
    form.className = 'editor-dialog';
    const label = document.createElement('label');
    label.textContent = title;
    const actions = document.createElement('div');
    actions.className = 'editor-dialog-actions';
    const confirmButton = document.createElement('button');
    confirmButton.type = 'submit';
    confirmButton.textContent = confirm ?? t('确定','OK');
    actions.append(confirmButton);
    form.append(label, actions);
    backdrop.append(form);

    const close = () => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      resolve();
    };
    const onKey = event => {
      if (event.key !== 'Escape' && event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    form.addEventListener('submit', event => { event.preventDefault(); close(); });
    backdrop.addEventListener('pointerdown', event => { if (event.target === backdrop) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(backdrop);
    popIn(form, { prefersReducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false });
    confirmButton.focus();
  });
}

export function confirmDialog({ title, confirm, cancel }) {
  return new Promise(resolve => {
    const backdrop = document.createElement('div');
    backdrop.className = 'editor-dialog-backdrop';
    const form = document.createElement('form');
    form.className = 'editor-dialog';
    const label = document.createElement('label');
    label.textContent = title;
    const actions = document.createElement('div');
    actions.className = 'editor-dialog-actions';
    const cancelButton = document.createElement('button');
    cancelButton.type = 'button';
    cancelButton.textContent = cancel ?? t('取消','Cancel');
    const confirmButton = document.createElement('button');
    confirmButton.type = 'submit';
    confirmButton.textContent = confirm ?? t('确定','OK');
    actions.append(cancelButton, confirmButton);
    form.append(label, actions);
    backdrop.append(form);

    const close = result => {
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      resolve(result);
    };
    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(false); }
    };
    form.addEventListener('submit', event => { event.preventDefault(); close(true); });
    cancelButton.addEventListener('click', () => close(false));
    backdrop.addEventListener('pointerdown', event => { if (event.target === backdrop) close(false); });
    document.addEventListener('keydown', onKey, true);
    document.body.append(backdrop);
    popIn(form, { prefersReducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false });
    cancelButton.focus();
  });
}

export function saveChangesDialog(name) {
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.className='editor-dialog save-changes-dialog';
    const title=document.createElement('label');
    title.id='save-changes-title';
    title.textContent=t(`要保存对「${name}」的修改吗？`,`Save changes to “${name}”?`);
    dialog.setAttribute('aria-labelledby',title.id);
    const actions=document.createElement('div');
    actions.className='editor-dialog-actions';
    const finish=choice=>{dialog.close();dialog.remove();resolve(choice);};
    for(const [choice,zh,en] of [['save','保存','Save'],['discard','不保存','Don’t save'],['cancel','取消','Cancel']]){
      const control=document.createElement('button');
      control.type='button';
      control.dataset.saveChoice=choice;
      control.textContent=t(zh,en);
      control.autofocus=choice==='cancel';
      control.onclick=()=>finish(choice);
      actions.append(control);
    }
    dialog.addEventListener('cancel',event=>{event.preventDefault();finish('cancel');});
    dialog.append(title,actions);
    document.body.append(dialog);
    dialog.showModal();
  });
}
