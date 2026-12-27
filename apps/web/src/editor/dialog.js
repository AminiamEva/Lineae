import {highlightCodeInput} from './code-highlight.js';
import {installCodeAssist,inputCaretRect} from './code-assist.js';
import {installCodeInput,applyInputEdit} from './code-editing.js';
import { popIn } from '../ui/motion.mjs';
import { t } from '../ui/i18n.mjs';

function dialogKeys(backdrop,form,title,onKey){
  const prior=document.activeElement;
  form.setAttribute('role','dialog');
  form.setAttribute('aria-modal','true');
  form.setAttribute('aria-label',title);
  const ignored=event=>event.defaultPrevented||event.isComposing||event.keyCode===229||
    [...document.querySelectorAll('.editor-dialog-backdrop,dialog[open]')].at(-1)!==backdrop;
  // The code editor handles indentation and snippet navigation first.
  // Wrap focus only when Tab would otherwise leave this dialog.
  const wrapTab=event=>{
    if(event.key!=='Tab'||ignored(event))return;
    const controls=[...form.querySelectorAll('input,textarea,button,select')].filter(el=>!el.disabled&&!el.hidden);
    if(controls.length&&event.target===(event.shiftKey?controls[0]:controls.at(-1))){
      event.preventDefault();
      (event.shiftKey?controls.at(-1):controls[0]).focus();
    }
  };
  const handle=event=>{
    if(event.key==='Tab'||ignored(event))return;
    if(event.repeat&&(event.key==='Enter'||event.key==='Escape')){event.preventDefault();return;}
    onKey(event);
  };
  document.addEventListener('keydown',handle,true);
  document.addEventListener('keydown',wrapTab);
  return ()=>{
    document.removeEventListener('keydown',handle,true);
    document.removeEventListener('keydown',wrapTab);
    if(!backdrop.isConnected)return;
    backdrop.remove();
    if(prior?.isConnected)prior.focus({preventScroll:true});
  };
}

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
    } else input.type = 'text';
    input.setAttribute('aria-label',title);
    let composing=false;
    input.addEventListener('compositionstart',()=>{composing=true;});
    input.addEventListener('compositionend',()=>{composing=false;});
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
      assist?.destroy();
      disposeHighlight();
      dismiss();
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
    form.addEventListener('submit', event => { event.preventDefault(); if(!composing)close(input.value); });
    cancelButton.addEventListener('click', () => close(null));
    backdrop.addEventListener('pointerdown', event => { if (event.target === backdrop && event.button===0) close(null); });
    const dismiss=dialogKeys(backdrop,form,title,onKey);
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
      dismiss();
      resolve();
    };
    const onKey = event => {
      if (event.key !== 'Escape' && event.key !== 'Enter') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    form.addEventListener('submit', event => { event.preventDefault(); close(); });
    backdrop.addEventListener('pointerdown', event => { if (event.target === backdrop && event.button===0) close(); });
    const dismiss=dialogKeys(backdrop,form,title,onKey);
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
      dismiss();
      resolve(result);
    };
    const onKey = event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(false); }
    };
    form.addEventListener('submit', event => { event.preventDefault(); close(true); });
    cancelButton.addEventListener('click', () => close(false));
    backdrop.addEventListener('pointerdown', event => { if (event.target === backdrop && event.button===0) close(false); });
    const dismiss=dialogKeys(backdrop,form,title,onKey);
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
    title.id='save-changes-title-'+crypto.randomUUID();
    title.textContent=t(`要保存对「${name}」的修改吗？`,`Save changes to “${name}”?`);
    dialog.setAttribute('aria-labelledby',title.id);
    const actions=document.createElement('div');
    actions.className='editor-dialog-actions';
    const finish=choice=>{resolve(choice);if(dialog.open)dialog.close();dialog.remove();};
    dialog.addEventListener('close',()=>finish('cancel'),{once:true});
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
