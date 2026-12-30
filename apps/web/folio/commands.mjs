import {nativeTitleSource,writeNativeTitleField} from '../latex/document-metadata.mjs';
import {groupEnd} from '../latex/source-structure.mjs';
import {bounds,caret,escapeText,inside} from './model.mjs';
import {encodeSpaces} from './spaces.mjs';
import {format,insertObject,patch,split} from './operations.mjs';
import {markOpen,withPackages} from './prose.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';
import {textCommands} from '../latex/inline.mjs';
import {referenceAt} from './parse.mjs';

const shortcuts={
  emph:'italic',textsl:'italic',textsuperscript:'superscript',textsubscript:'subscript',fbox:'box',
  textrm:'roman',textsf:'sans',table:'table',find:'find',chapter:'chapter',paragraph:'heading4',
  center:'center',flushleft:'flushleft',flushright:'flushright',indentitem:'indent',outdentitem:'outdent',
  figure:'image',textnormal:'clear',
};
const plain=[...Object.keys(textCommands),'newline'];
const directives={toc:'tableofcontents',tableofcontents:'tableofcontents',appendix:'appendix',
  listoffigures:'listoffigures',listoftables:'listoftables',maketitle:'maketitle'};
const skips=['smallskip','medskip','bigskip'];
const refs=['ref','eqref','label','cite','pageref'];
const wrapper=['raisebox','makebox','resizebox'];
const metadata=['title','author','date'];
const parameters={
  title:[['text','Title (LaTeX)','标题（LaTeX）','']],
  author:[['text','Author (LaTeX)','作者（LaTeX）','']],
  date:[['text','Date (LaTeX)','日期（LaTeX）','']],
  hspace:[['length','Width','宽度','1em']],
  vspace:[['length','Vertical space','垂直间距','6pt']],
  rule:[['width','Width','宽度','2em'],['height','Thickness','粗细','0.4pt']],
  raisebox:[['shift','Raise by','抬高','2pt']],
  makebox:[['width','Width','宽度','3em']],
  resizebox:[['width','Width','宽度','3em'],['height','Height','高度','!']],
  footnote:[['text','Footnote','脚注','']],
  ...Object.fromEntries(refs.map(name=>[name,[['key',name==='cite'?'Citation key':'Label key',name==='cite'?'文献键':'标签键','']]])),
};
export const proseCommands=[...Object.keys(shortcuts),...Object.keys(parameters),...Object.keys(directives),...plain,...skips,
  'indent','noindent','newpage','clearpage','par','hline'];

function dimension(value,positive=false){
  if(typeof value!=='string'||/[\r\n]/.test(value))return false;
  const px=texDimension(value);
  return px!=null&&Math.abs(px)<16384*96/72.27&&(!positive||px>0);
}

// Paragraph commands own their prefix, never a selected word. Keep the
// original order and trivia when changing a previous indentation decision.
function paragraph(m,name,amount){
  const [a,b]=bounds(m.selection);
  const blocks=m.doc.blocks.filter(p=>p.to>=a&&p.from<=b);
  if(!blocks.length||blocks.some(p=>p.type!=='paragraph'||p.wrapper))return;
  const edits=[];
  for(const p of blocks){
    const old=p.indentation;
    const indentation=name==='indent'||name==='noindent';
    if(indentation&&old?.name===name)continue;
    const from=old?.from??p.from,to=indentation&&old?from+old.name.length+1:from;
    const insert='\\'+name+(name==='vspace'?'{'+amount+'}':indentation&&old?'':' ');
    edits.push({from,to,insert});
  }
  const map=at=>at+edits.reduce((d,e)=>d+(e.to<=at?e.insert.length+e.from-e.to:0),0);
  return {edits,next:{anchor:map(m.selection.anchor),head:map(m.selection.head)}};
}

export function proseCommandEdit(m,name,values={}){
  const [a,b]=bounds(m.selection);
  if(metadata.includes(name)){
    const model=nativeTitleSource(m.source,{allowBody:true})??nativeTitleSource(m.source);
    if(!model||typeof values.text!=='string')return;
    const field=model.fields[name],raw=field?.value??'';
    const text=values.text.replace(/\r\n?|\n/g,m.eol);
    if(raw.replace(/\r\n?|\n/g,m.eol)===text&&field)return {edits:[],next:m.selection};
    if(/\\(?:begin|end|maketitle)\b/.test(text)||groupEnd('{'+text+'}',0)!==text.length+2)return;
    const result=writeNativeTitleField(model,name,text);
    if(!result)return;
    const {change}=result;
    const shift=pos=>pos<change.from?pos:pos<change.to?change.from+change.insert.length:
      pos+change.insert.length-(change.to-change.from);
    return {edits:[change],next:{anchor:shift(m.selection.anchor),head:shift(m.selection.head)}};
  }
  if(name==='indent'||name==='noindent'||skips.includes(name))return paragraph(m,name);
  if(name==='vspace')return dimension(values.length)?paragraph(m,name,values.length):undefined;
  if(name==='par')return split(m);
  if(Object.hasOwn(directives,name)){
    if(a!==b)return;
    const body='\\'+directives[name]+m.eol.repeat(2);
    return insertObject(m,body+'\\strut{}',false,body.length);
  }
  if(name==='newpage'||name==='clearpage'){
    if(a!==b)return;
    const prefix='\\'+name+m.eol;
    // A break requires a writable paragraph on its far side, even at EOF.
    const {part,block}=inside(m.doc,a);
    if(block?.type!=='paragraph'||block.wrapper||!part?.runs)return;
    if(a===part.bodyFrom)return patch(a,a,prefix);
    if(a===part.bodyTo)return patch(a,a,m.eol.repeat(2)+prefix+'\\strut{}',a+2*m.eol.length+prefix.length);
    const op=split(m);
    if(!op?.edits||op.edits.length!==1||op.edits[0].insert!==m.eol.repeat(2))return;
    op.edits[0].insert+=prefix;op.next=caret(op.next.head+prefix.length);
    return op;
  }
  if(wrapper.includes(name)){
    const {width,height,shift,text}=values;
    if(name==='raisebox'?!dimension(shift):!dimension(width,true))return;
    if(name==='resizebox'&&height!=='!'&&!dimension(height,true))return;
    const mark=name==='raisebox'?'raise:'+shift:name==='makebox'?'width:'+width:'resize:'+width+':'+height;
    let op;
    if(a!==b)op=format(m,mark);
    else{
      if(!text?.trim())return;
      const body=markOpen(mark)+encodeSpaces(escapeText(text))+'}';
      op=insertObject(m,body,true,body.length);
    }
    return name==='resizebox'?withPackages(m,op,['graphicx']):op;
  }
  if(a!==b)return;
  let source;
  if(plain.includes(name))source='\\'+name+'{}';
  else if(name==='hspace'&&dimension(values.length))source='\\hspace{'+values.length+'}';
  else if(name==='rule'&&dimension(values.width,true)&&dimension(values.height,true))
    source='\\rule{'+values.width+'}{'+values.height+'}';
  else if(name==='footnote'&&values.text?.trim())source='\\footnote{'+encodeSpaces(escapeText(values.text))+'}';
  else if(refs.includes(name)&&/^[\p{L}\p{N}._:+/-]+$/u.test(values.key??''))source='\\'+name+'{'+values.key+'}';
  if(!source)return;
  const op=insertObject(m,source,true,source.length);
  return name==='eqref'?withPackages(m,op,['amsmath']):op;
}

export function runProseCommand(name,{m,t,focusPaper,transact,action,protectedText},target){
  if(Object.hasOwn(shortcuts,name))return action(shortcuts[name]);
  if(name==='hline')return inside(m.doc,m.selection.head).block?.type==='table'?action('hline'):action('rule');
  if(!Object.hasOwn(parameters,name)){
    const op=proseCommandEdit(m,name);
    return op?.edits?.length===0?focusPaper():transact(op);
  }
  const selected=m.selection.head!==m.selection.anchor;
  const ref=target&&referenceAt(m.source,target);
  if(target&&(!ref||ref.name!==name||m.selection.anchor!==target.from||m.selection.head!==target.to))return protectedText();
  if(selected&&!ref&&!wrapper.includes(name)&&name!=='vspace')return protectedText();
  const controls=parameters[name].slice();
  const meta=metadata.includes(name);
  if(meta){
    const model=nativeTitleSource(m.source,{allowBody:true})??nativeTitleSource(m.source);
    if(!model)return protectedText();
    controls[0]=[...controls[0].slice(0,3),model.fields[name]?.value??''];
  }
  if(wrapper.includes(name)&&!selected)controls.push(['text','Text','文字','']);
  const make=tag=>document.createElement(tag);
  const dialog=make('dialog'),form=make('form'),heading=make('h2'),error=make('p');
  dialog.className='insert-dialog';dialog.dataset.kind=name;
  heading.textContent='\\'+name;dialog.setAttribute('aria-label',heading.textContent);
  dialog.append(form);form.append(heading);
  for(const [key,en,zh,initial] of controls){
    const label=make('label'),input=make(meta?'textarea':'input');label.textContent=t(en,zh);
    input.name=key;input.value=initial;input.required=!meta;input.autocomplete='off';input.spellcheck=false;
    if(ref)input.value=ref.key;
    label.append(input);form.append(label);
  }
  const buttons=make('div'),cancel=make('button'),apply=make('button');
  cancel.type='button';cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.type='submit';apply.textContent=ref||meta?t('Apply','应用'):t('Insert','插入');
  error.hidden=true;error.setAttribute('role','alert');
  buttons.append(cancel,apply);form.append(error,buttons);
  const revision=m.revision;
  form.onsubmit=e=>{
    e.preventDefault();
    if(revision!==m.revision){dialog.close();return;}
    const values=Object.fromEntries(new FormData(form));
    const op=ref?(/^[\p{L}\p{N}._:+/-]+$/u.test(values.key)?
      patch(ref.from,ref.to,values.key,target.to+values.key.length-ref.key.length):null):
      proseCommandEdit(m,name,values);
    if(!op){
      error.textContent=meta?t('Check the LaTeX argument.','请检查 LaTeX 参数。'):refs.includes(name)?t('Enter one key without spaces.','请输入一个不含空格的键。'):
        t('Check the text and lengths (e.g. 2pt or 1em).','请检查文字和长度，例如 2pt 或 1em。');
      error.hidden=false;return;
    }
    dialog.close();if(!meta||op.edits.length)transact(op);
  };
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  document.body.append(dialog);dialog.showModal();
  const first=form.querySelector('input,textarea');first.focus();first.select();
}
