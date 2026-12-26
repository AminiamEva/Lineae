import {optionParts,writeOptionList} from '../../latex/module-options.mjs';
import {bar,button,columns,element,input,status} from './module-controls.mjs';

export function optionEditor(value,label,{choices=[],switches=[],placeholder=[],menu=['常用选项','Common options']}={}){
  const root=element('div','module-option-editor');
  const parse=value=>{
    const parts=optionParts(value);
    return parts?.every(part=>!part.key||!/[,={}\[\]\\%]/.test(part.key))?parts:null;
  };
  const options=parse(value);
  const raw=input(label,value,{lines:3,code:true});
  const rows=[];
  if(!options){
    root.append(raw.root);
    return {root,read:()=>raw.control.value};
  }
  const list=element('div','module-option-list');
  const optionLabel=['选项','Option'],valueLabel=['值','Value'];
  const heading=element('div','module-option-row module-option-head');
  heading.setAttribute('aria-hidden','true');
  heading.append(element('span','',optionLabel),element('span','',valueLabel));
  const tabs=element('div','module-option-actions');
  const add=button(['添加选项','Add option'],()=>append(),{glyph:'add',quiet:true});
  const presets=choices.length?input(menu,'',{options:[
    ['',menu],...choices.map(([key,label])=>[key,label]),
  ]}):null;
  if(presets){
    presets.root.firstElementChild.classList.add('module-visually-hidden');
    presets.control.onchange=()=>{
      const choice=choices.find(([key])=>key===presets.control.value);
      if(choice){
        const current=rows.find(row=>row.name?.control.value.trim()===choice[0]);
        if(current)current.field.control.focus();
        else append(null,choice[0],choice[2]??null);
      }
      presets.control.value='';
    };
    tabs.append(presets.root);
  }
  tabs.append(add);
  const selectors=columns();
  root.append(selectors,list,tabs);
  function append(original,key=original?.key??'',setting=original?.value??null,focus=true){
    const item=element('div','module-option-row');
    const name=input(optionLabel,key,{code:true});
    const field=input(valueLabel,setting??'',{code:true,placeholder});
    for(const slot of [name,field])slot.root.firstElementChild.classList.add('module-visually-hidden');
    const row={original,name,field};
    const remove=button(['移除此选项','Remove option'],()=>{
      rows.splice(rows.indexOf(row),1);
      item.remove();
      add.focus();
    },{glyph:'delete',iconOnly:true});
    item.append(name.root,field.root,remove);
    list.append(item);
    rows.push(row);
    if(focus)(key?field.control:name.control).focus();
  }
  let originalSource=value;
  function populate(parts){
    rows.length=0;
    list.replaceChildren(heading);
    selectors.replaceChildren();
    const picked=new Map(),additions=[];
    for(const [caption,choices] of switches){
      const found=parts.filter(part=>choices.some(([key])=>part.key===key));
      // Preserve conflicting or valued flags as individual rows.
      if(found.length>1||found[0]?.value!=null)continue;
      const original=found[0];
      const select=input(caption,original?.key??'',{options:[['',['默认','Default']],...choices]});
      selectors.append(select.root);
      const row={original,select};
      if(original)picked.set(original,row);
      else additions.push(row);
    }
    selectors.hidden=!selectors.childElementCount;
    if(originalSource.trim())for(const part of parts){
      if(picked.has(part))rows.push(picked.get(part));
      else append(part,part.key,part.value,false);
    }
    rows.push(...additions);
  }
  populate(options);
  const feedback=status();
  const openSource=button(['编辑 TeX 选项','Edit TeX options'],()=>{
    try{raw.control.value=readRows();}catch(error){feedback.show(error);return;}
    toggle(true);
    raw.control.focus();
  },{quiet:true});
  const closeSource=button(['使用表单','Use option rows'],()=>{
    const next=parse(raw.control.value);
    if(!next){
      feedback.show(['这些选项需要保留为 TeX。','These options need the TeX input.']);
      return;
    }
    originalSource=raw.control.value;
    populate(next);
    toggle(false);
    openSource.focus();
  },{quiet:true});
  tabs.append(openSource);
  root.append(raw.root,bar(closeSource),feedback.node);
  function toggle(source){
    selectors.hidden=source||!selectors.childElementCount;
    list.hidden=tabs.hidden=openSource.hidden=source;
    raw.root.hidden=closeSource.parentElement.hidden=!source;
    feedback.show(null);
  }
  toggle(false);
  function readRows(){
    if(!originalSource.trim()&&rows.every(row=>row.select&&!row.select.control.value))return originalSource;
    return writeOptionList(rows.flatMap(({original,name,field,select})=>{
      if(select){
        const key=select.control.value;
        return key?[{original,key,flag:true}]:[];
      }
      const key=name.control.value,entered=field.control.value;
      const value=entered===original?.value?.replace(/\r\n|\r/g,'\n')?original.value:entered;
      return original||key.trim()||value?[{original,key,value,flag:value===''&&original?.value!==''}]:[];
    }));
  }
  return {root,read:()=>list.hidden?raw.control.value:readRows()};
}
