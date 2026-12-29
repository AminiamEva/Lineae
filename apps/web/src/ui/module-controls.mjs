import {icon} from '../editor/icons.js';
import {getLanguage,localize,t} from './i18n.mjs';
import {createModuleWindow} from './module-window.mjs';

export const local=value=>Array.isArray(value)?t(...value):value;

export function element(tag,className='',content){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(content!==undefined)node.textContent=local(content);
  return node;
}

export function button(label,run,{glyph,quiet=false,primary=false,type='button',iconOnly=false}={}){
  const control=element('button',glyph&&!iconOnly?'icon-button':'');
  control.type=type;
  control.dataset.uiControl=iconOnly?'icon-button':'button';
  if(iconOnly){
    control.dataset.uiIconButton='toolbar';
    control.title=control.ariaLabel=local(label);
  }
  if(quiet)control.dataset.uiButton='text';
  if(primary)control.dataset.uiPrimary='';
  if(glyph)control.append(icon(glyph));
  if(!iconOnly)control.append(document.createTextNode(local(label)));
  if(run)control.onclick=run;
  return control;
}

export function input(label,value='',{lines=0,type='text',options,required=false,placeholder='',readOnly=false,code=false}={}){
  const root=element('label','module-input');
  if(type==='text'&&!options&&/[\r\n]/.test(value))lines=Math.max(lines,2);
  const control=options?document.createElement('select'):document.createElement(lines?'textarea':'input');
  control.dataset.uiControl=options?'select':'field';
  if(options)control.append(...options.map(([key,name])=>new Option(local(name),key)));
  if(control.tagName==='INPUT')control.type=type;
  if(lines)control.rows=lines;
  control.value=value;
  control.placeholder=local(placeholder);
  control.spellcheck=!code;
  control.required=required;
  control.readOnly=readOnly;
  if(code)control.classList.add('module-monospace');
  root.append(element('span','',label),control);
  return {root,control};
}

export function search(label,change){
  const wrapper=element('div','module-search');
  wrapper.dataset.uiSearch='compact';
  const root=element('label');
  root.dataset.uiControl='search';
  const control=element('input');
  control.type='search';
  control.ariaLabel=control.placeholder=local(label);
  control.oninput=()=>change(control.value.toLowerCase().trim());
  root.append(icon('sourceFind'),control);
  wrapper.append(root);
  return wrapper;
}

export function bar(...children){
  const row=element('div','module-bar');
  row.append(...children);
  return row;
}
export function actions(...children){
  const row=element('div','module-actions');
  row.append(...children);
  return row;
}
export function group(title,...children){
  const fieldset=element('fieldset','module-group');
  fieldset.append(element('legend','',title),...children);
  return fieldset;
}
export function columns(...children){
  const row=element('div','module-columns-layout');
  row.append(...children);
  return row;
}

export function disclosure(label,...children){
  const details=element('details','module-disclosure');
  details.append(element('summary','',label),...children);
  return details;
}
export function empty(label){return element('p','module-empty',label);}

const errors={
  composition:['请先完成正在输入的文字。','Finish composing text before applying changes.'],
  stale:['文档已更改。请重新打开窗口后再试。','The document changed. Reopen this window and try again.'],
  group:['请检查括号和参数。','Check delimiters and arguments.'],
  name:['请输入有效的名称。','Enter a valid name.'],
  package:['此宏包已声明。','This package is already declared.'],
  label:['标签键须唯一且未被使用。','Choose an unused key for a unique label.'],
  document:['此设置需要完整的 TeX 文档。','This setting requires a complete TeX document.'],
  replacement:['请检查定义中的括号和参数引用。','Check delimiters and parameter references in the definition.'],
  arguments:['请检查参数个数和默认值。','Check the argument count and defaults.'],
  command:['此命令需要在源码中修改。','Edit this command in Source.'],
  path:['请输入有效的文档相对路径。','Enter a valid document-relative path.'],
};

export function status(){
  const node=element('p','module-status');
  node.setAttribute('role','status');
  node.hidden=true;
  return {node,show(error){
    const message=error?.message??error;
    node.textContent=local(errors[message]??message??'');
    node.hidden=!message;
  }};
}

export function submit(form,feedback,apply){
  form.onsubmit=async event=>{
    event.preventDefault();
    try{await apply();}catch(error){feedback.show(error);}
  };
}

export async function confirmModuleChange(form,feedback,question){
  try{
    return await window.confirm(question) && form.isConnected && form.closest('dialog')?.open;
  }catch(error){
    feedback.show(error);
    return false;
  }
}

export function markButton(control,label){
  control.title=control.ariaLabel=local(label);
  return control;
}

export function choiceRow(title,summary,run,{active=false,glyph}={}){
  const row=element('button','module-choice');
  row.type='button';
  row.dataset.uiControl='button';
  row.dataset.uiButton='text';
  row.dataset.uiPart='item';
  row.setAttribute('aria-pressed',String(active));
  if(glyph)row.append(icon(glyph));
  const block=element('span','module-choice-text');
  block.append(element('span','module-choice-title',title));
  if(summary)block.append(element('span','module-choice-summary',summary));
  row.append(block);
  row.onclick=run;
  return row;
}

export function tabs(label,choices,initial,render){
  const nav=element('nav','module-tabs');
  nav.ariaLabel=local(label);
  nav.dataset.uiControl='tabs';
  const panel=element('div','module-tab-panel');
  const buttons=choices.map(([id,name])=>button(name,()=>select(id),{quiet:true}));
  let active;
  function select(next){
    if(next===active)return;
    active=next;
    choices.forEach(([id],index)=>buttons[index].setAttribute('aria-pressed',String(id===next)));
    panel.replaceChildren();
    panel.scrollTop=0;
    render(next,panel);
  }
  nav.append(...buttons);
  select(initial);
  return {nav,panel,select};
}

export function workspace(id,labels,glyph,render){
  const dialog=createModuleWindow(id,labels,glyph);
  dialog.classList.add('module-workspace');
  const view=element('div','module-stage');
  dialog.append(view);
  document.body.append(dialog);
  dialog.addEventListener('close',()=>{if(!dialog.open)view.replaceChildren();});
  return {id,labels,icon:glyph,show(){
    if(dialog.open)return;
    view.replaceChildren();
    dialog.lang=getLanguage();
    localize(dialog);
    dialog.showModal();
    render(view,dialog);
    view.querySelector('[data-module-autofocus]')?.focus({preventScroll:true});
  }};
}

export function split(side,detail){
  const layout=element('div','module-split');
  side.classList.add('module-side');
  side.dataset.uiControl='sidebar';
  detail.classList.add('module-detail-pane');
  layout.append(side,detail);
  return layout;
}
