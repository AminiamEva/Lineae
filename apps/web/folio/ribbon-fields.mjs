import {literalTitleValue,nativeTitleSource,writeNativeTitleField} from '../latex/document-metadata.mjs';
import {headingAt,shortTitleInput} from '../latex/headings.mjs';
import {caret,escapeText,inside} from './model.mjs';
import {sourceStructure,skipTrivia} from '../latex/source-structure.mjs';
import {labelCommandAt} from '../latex/caption-model.mjs';
import {labelTaken} from './prose.mjs';
import {listFormatEdit} from './lists.mjs';

const titles={
  title:['Title','标题'],author:['Author','作者'],date:['Date','日期'],short:['Short title','短标题'],
  outline:['Outline','大纲'],desc:['Term','术语'],'•':['Bullet marker','项目符号'],
  equationLabel:['Equation label','公式标签'],headingLabel:['Heading label','标题标签'],
};

function changed(m,edit){
  const {from,to,insert}=edit;
  const map=pos=>pos<from?pos:pos>=to?pos+insert.length-(to-from):from+insert.length;
  return {edits:[edit],next:{anchor:map(m.selection.anchor),head:map(m.selection.head)},preserveSourcePosition:true};
}

export function fieldDraft(m,key,at=m.selection.head){
  const s=m.source,{block,part}=inside(m.doc,at);
  if(key==='outline'){
    const items=m.doc.blocks.filter(p=>p.type==='heading');
    if(!items.length)return;
    return {options:items.map(p=>s.slice(p.bodyFrom,p.bodyTo)),apply:i=>({next:caret(items[i].bodyFrom)})};
  }
  if(key==='desc'||key==='•'){
    const initial=part?.label??(key==='•'?'•':'');
    return {initial,apply:text=>listFormatEdit(m,key,text.trim())};
  }
  if(key==='short'){
    if(block?.type!=='heading'||block.starred)return;
    const heading=headingAt(s,block.from,block.level===5?'subparagraph':'paragraph');
    if(!heading||heading.titleFrom!==block.bodyFrom)return;
    const to=heading.titleFrom-1-(heading.trivia?.beforeTitle.length??0);
    const from=to-(heading.short==null?0:heading.short.length+2);
    const short=heading.short??'';
    // shortTitleInput adds a protective group around literal brackets.
    // Decode its contents normally, including escaped braces and text commands.
    const initial=literalTitleValue(short.startsWith('{')&&short.endsWith('}')&&/[[\]]/.test(short)?short.slice(1,-1):short);
    if(initial==null)return;
    return {initial,apply:text=>changed(m,{from,to,insert:text?'['+shortTitleInput(escapeText(text))+']':''})};
  }
  if(key==='headingLabel'){
    if(block?.type!=='heading'||block.starred)return;
    const h=headingAt(s,block.from,block.level===5?'subparagraph':'paragraph');
    if(!h||h.star||block.to!==h.titleFrom+h.title.length+1)return;
    const tokens=[...sourceStructure(h.title)].filter(t=>t.value==='\\label');
    // An embedded label inside a macro may name a different object.
    if(tokens.length>1||tokens.length&&(!tokens[0].topLevel||h.label!=null))return;
    const at=tokens.length?h.titleFrom+tokens[0].index:skipTrivia(s,block.to);
    const old=labelCommandAt(s,at);
    if(tokens.length&&(!old||old.to>=block.to))return;
    if(!tokens.length&&(old?old.to!==h.end:h.label!=null))return;
    if(!tokens.length&&old&&labelCommandAt(s,skipTrivia(s,old.to)))return;
    if(old&&!/^[\p{L}\p{N}._:+/,-]+$/u.test(old.value))return;
    return {initial:old?.value??'',apply:text=>{
      if(!text){
        if(!old||old.source.includes('%'))return;
        if(/\\[a-zA-Z@]+$/.test(s.slice(0,old.from))&&/^[\p{L}@ ]/u.test(s.slice(old.to)))return;
        return changed(m,{from:old.from,to:old.to,insert:''});
      }
      if(!/^[\p{L}\p{N}._:+/,-]+$/u.test(text)||labelTaken(m,text,old?.from))return;
      const range=old?.argRange??{from:block.to,to:block.to};
      return changed(m,{...range,insert:old?text:'\\label{'+text+'}'});
    }};
  }
  if(key==='equationLabel'){
    if(block?.type!=='math'||!s.startsWith('\\begin{equation}',block.from))return;
    // Xe removes numbering commands from the editable math range. Inspect
    // the whole environment except the exact label the parser can update.
    const existing=block.equationLabel;
    const body=s.slice(block.from,block.to);
    for(const t of sourceStructure(body,{groupMath:false})){
      if(t.index+block.from===existing?.from)continue;
      if(/^\\(?:label|tag|nonumber|notag)$/.test(t.value))return;
    }
    const old=existing&&labelCommandAt(s,existing.from);
    if(existing&&(!old||old.to!==existing.to||old.value!==existing.key))return;
    const from=old?.argRange.from??block.bodyFrom,to=old?.argRange.to??from;
    return {initial:existing?.key??'',apply:text=>{
      if(!/^[\p{L}\p{N}._:+/-]+$/u.test(text)||labelTaken(m,text,existing?.from))return;
      return changed(m,{from,to,insert:old?text:'\\label{'+text+'}'});
    }};
  }
  if(!['title','author','date'].includes(key)||!m.doc.from)return;
  const model=nativeTitleSource(s,{allowBody:true})??nativeTitleSource(s);
  if(!model)return;
  const raw=model.fields[key]?.value??'';
  const initial=literalTitleValue(raw);
  if(initial==null)return;
  return {initial,apply:text=>{
    const change=writeNativeTitleField(model,key,escapeText(text))?.change;
    if(change)return changed(m,change);
  }};
}

export function editRibbonField(key,at,{m,t,transact,focusPaper,protectedText}){
  const draft=fieldDraft(m,key,at);
  if(!draft)return protectedText();
  const {revision,selection}=m,make=tag=>document.createElement(tag);
  const dialog=make('dialog'),form=make('form'),heading=make('h2'),buttons=make('div');
  dialog.className='insert-dialog';dialog.dataset.kind=key;
  heading.textContent=t(...titles[key]);
  dialog.setAttribute('aria-label',heading.textContent);
  const input=make(draft.options?'select':'input');
  input.setAttribute('aria-label',heading.textContent);
  if(draft.options)draft.options.forEach((text,i)=>input.add(new Option(text,String(i))));
  else input.value=draft.initial;
  const cancel=make('button'),apply=make('button'),error=make('p');
  cancel.type='button';cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.type='submit';apply.textContent=draft.options?t('Go to','转到'):t('Apply','应用');
  error.hidden=true;error.setAttribute('role','alert');
  buttons.append(cancel,apply);form.append(heading,input,error,buttons);dialog.append(form);
  form.onsubmit=e=>{
    e.preventDefault();
    if(m.revision!==revision||m.selection!==selection||!draft.options&&input.value===draft.initial&&key!=='•')return dialog.close();
    const op=draft.apply(input.value);
    if(!op){
      const label=key==='equationLabel'||key==='headingLabel';
      error.textContent=label&&labelTaken(m,input.value)?t('This label is already in use.','此标签已被使用。'):
        label?t('Enter one key without spaces.','请输入一个不含空格的键。'):
        t('Use plain text or edit in Source.','请使用纯文本，或在源码中编辑。');
      error.hidden=false;return;
    }
    dialog.close();transact(op);
  };
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  document.body.append(dialog);dialog.showModal();input.focus();input.select?.();
}
