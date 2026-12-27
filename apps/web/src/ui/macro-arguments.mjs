import {fieldText} from '../../latex/module-document.mjs';
import {editCommandArguments} from '../../latex/command-signature.mjs';
import {getLanguage,localize,t} from './i18n.mjs';
import {createModuleWindow} from './module-window.mjs';

export function showMacroArguments({source,command,call,block,commit,revise}){
  const dialog=createModuleWindow('macro-arguments',['编辑命令参数','Edit Command Arguments'],'code');
  dialog.classList.add('macro-call-window');
  dialog.lang=getLanguage();
  const form=document.createElement('form');
  form.className='module-form';
  const spelling=document.createElement('code');
  spelling.textContent=command.kind==='environment'?'\\begin{'+command.name+'}':'\\'+command.name;
  const status=document.createElement('p');
  status.className='module-status';
  status.hidden=true;
  status.setAttribute('role','status');
  form.append(spelling);
  const fields=call.slots.map((slot,index)=>{
    const row=document.createElement('div');
    row.className='macro-argument';
    const label=document.createElement('label'),caption=document.createElement('span');
    caption.textContent=slot.label?t(...slot.label):t('参数 ','Argument ')+(index+1);
    const value=document.createElement('textarea');
    value.dataset.uiControl='field';
    value.rows=2;
    value.value=slot.value;
    value.spellcheck=false;
    value.placeholder=slot.defaultValue??'';
    label.append(caption,value);
    const present=document.createElement('input');
    present.type='checkbox';
    present.checked=slot.present;
    present.disabled=Boolean(slot.required);
    value.disabled=!slot.present;
    if(slot.kind!=='m'){
      const option=document.createElement('label');
      option.className='macro-presence';
      option.append(present,slot.kind==='s'&&slot.label?caption.textContent:t(slot.kind==='s'?'包含星号':'提供可选参数',slot.kind==='s'?'Include star':'Supply optional argument'));
      option.setAttribute('aria-label',caption.textContent+' · '+option.textContent);
      present.onchange=()=>{value.disabled=!present.checked;};
      row.append(option);
    }
    if(slot.kind!=='s')row.append(label);
    if(!slot.required)form.append(row);
    return {value,present};
  });
  const actions=document.createElement('div');
  actions.className='module-actions';
  const apply=document.createElement('button');
  apply.type='submit';
  apply.dataset.uiControl='button';
  apply.dataset.uiPrimary='';
  apply.textContent=t('应用','Apply');
  actions.append(apply);
  form.append(status,actions);
  dialog.append(form);
  document.body.append(dialog);
  localize(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.onsubmit=event=>{
    event.preventDefault();
    const values=fields.map(({value,present},index)=>{
      const slot=call.slots[index];
      return {value:fieldText(source,slot.value,value.value,slot.from),present:present.checked};
    });
    const next=revise?revise(values):editCommandArguments(source,command,call,values);
    if(next!==null&&(next===source||commit(next)))dialog.close();
    else{
      status.hidden=false;
      status.textContent=next===null&&revise?t('请核对字段内容和分隔符','Check field values and delimiters'):
        next===null?t('请核对可选参数的顺序和括号','Check optional argument order and delimiters'):
        t('文档已更改，请重新打开此命令','The document changed. Reopen this command to continue.');
    }
  };
  dialog.showModal();
  form.querySelector('textarea:not(:disabled),input')?.focus();
}