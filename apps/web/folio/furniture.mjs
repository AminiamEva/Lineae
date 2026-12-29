import {
  readPageFurniture,writePageFurniture,PAGE_FIELD,LEFTMARK_FIELD,RIGHTMARK_FIELD,
  FURNITURE_START,FURNITURE_END
} from '../latex/page-furniture.mjs';
import {escapeText} from './model.mjs';
import {staticCommands} from '../latex/source-structure.mjs';
import {minimalChange} from '../src/editor/source-eol.mjs';

const regions=['header','footer'],slots=['left','center','right'];
const names={header:'headWidth',footer:'footWidth'};
const tokens={thepage:PAGE_FIELD,leftmark:LEFTMARK_FIELD,rightmark:RIGHTMARK_FIELD};
const markBoundary=new RegExp('(?:'+Object.values(tokens).join('|')+')(?=[\\p{L}\\p{M}\\s@])','gu');

function display(value){
  for(const [name,token] of Object.entries(tokens))value=value.replaceAll(token,'\\'+name);
  return value;
}
function field(text,enabled){
  if(/@@lineae-|[{}^~\r\n]/.test(text))return;
  const value=text.replace(/\\(thepage|leftmark|rightmark)\b/g,(_,name)=>tokens[name]);
  if(value.includes('\\'))return;
  return enabled?escapeText(value):value;
}

function encode(state,values,terminate){
  const next={...state,rules:{...state.rules}};
  for(const region of regions){
    const enabled=next[region+'Enabled']=values[region+'Enabled'];
    next[region]={};
    for(const slot of slots){
      const raw=field(values[region+'-'+slot],enabled);
      if(raw==null)return;
      // TeX joins adjacent letters to the control word and eats a space after it.
      const value=enabled&&terminate?raw.replace(markBoundary,'$&{}'):raw;
      next[region][slot]={odd:value,even:value};
    }
    const name=names[region],width=state.rules[name];
    next.rules[name]=values[region+'Rule']?(parseFloat(width)>0?width:'0.4pt'):'0pt';
  }
  return next;
}

// A named style or a formatted TeX argument has no lossless representation
// in these six text fields. Leave it entirely in Source.
export function furnitureDraft(m){
  const {source,doc,revision,selection}=m;
  const preamble=source.slice(0,doc.from);
  if(!/\\documentclass\b/.test(preamble)||!preamble.endsWith('\\begin{document}'))return;
  const read=text=>readPageFurniture(text,source.slice(doc.from,doc.to),'lualatex');
  const state=read(preamble);
  if(!['plain','empty','fancy'].includes(state.style)||state.scope!=='document'||state.oddEven||
    Object.keys(state.namedStyles).some(k=>k!=='fancy'))return;
  for(const t of staticCommands(source.slice(doc.from,doc.to))){
    if(/^\\(?:pagestyle|fancy(?:head|foot|hf)|[lcr](?:head|foot))$/.test(t.value))return;
  }
  const start=preamble.indexOf(FURNITURE_START),end=preamble.indexOf(FURNITURE_END);
  if((start<0)!==(end<0)||end<start||start!==preamble.lastIndexOf(FURNITURE_START)||end!==preamble.lastIndexOf(FURNITURE_END))return;
  const authored=start<0?preamble:preamble.slice(0,start)+preamble.slice(end+FURNITURE_END.length);
  // A loaded but idle fancyhdr package creates a synthetic named style.
  // Only the active declarations own printed slots or custom rule shapes.
  for(const t of staticCommands(authored,{definitions:true})){
    if(/^\\(?:newpagestyle|renewpagestyle|fancypagestyle|automark)$/.test(t.value))return;
    if(t.kind==='definition'){
      const def=authored.slice(t.index,t.end);
      if(/^\\\w+\*?\s*\{?\s*\\(?:head|foot)rule(?:width)?\b/.test(def)&&
         !/^\\renewcommand\s*\{\\(?:head|foot)rulewidth\}\s*\{\s*(?:\d+\.?\d*|\.\d+)(?:pt|mm|cm|in|bp|em|ex)\s*\}$/.test(def))return;
    }
    if(!/^\\(?:fancy(?:head|foot|hf)|[lcr](?:head|foot))$/.test(t.value))continue;
    if(state.style!=='fancy')return;
    const plain=authored.slice(t.end).replace(/\\(?:thepage|leftmark|rightmark)\b|\\[%&_#$]/g,'');
    if(!/^\s*(?:\[[LCR, ]*\])?\s*\{[^\\{}%]*\}/i.test(plain))return;
  }
  const values={};
  for(const region of regions){
    values[region+'Enabled']=state[region+'Enabled'];
    values[region+'Rule']=parseFloat(state.rules[names[region]])>0;
    for(const slot of slots){
      const {odd,even}=state[region][slot];
      if(odd!==even)return;
      values[region+'-'+slot]=display(odd);
    }
  }
  const write=(input,terminate=true)=>{
    const next=encode(state,input,terminate);
    return next&&writePageFurniture(preamble,next,'lualatex');
  };
  // A hand-edited managed section may have additional commands or comments.
  // Do not let the shared writer replace them.
  if(start>=0&&write(values)!==preamble&&write(values,false)!==preamble)return;
  function apply(input){
    if(revision!==m.revision)return;
    if(Object.keys(values).every(key=>values[key]===input[key]))return {edits:[],next:selection};
    const after=write(input);
    if(!after)return;
    const checked=read(after);
    for(const region of regions){
      if(checked[region+'Enabled']!==input[region+'Enabled'])return;
      if(input[region+'Enabled']&&slots.some(slot=>display(checked[region][slot].odd)!==input[region+'-'+slot]))return;
    }
    const [edit]=minimalChange(preamble,after);
    const shift=at=>at>=doc.from?at+after.length-preamble.length:at;
    return {edits:[edit],next:{anchor:shift(selection.anchor),head:shift(selection.head)}};
  }
  return {values,apply};
}

export function editFurniture({m,t,transact,focusPaper,protectedText}){
  const draft=furnitureDraft(m);
  if(!draft)return protectedText();
  const make=tag=>document.createElement(tag);
  const dialog=make('dialog'),form=make('form'),heading=make('h2');
  dialog.className='insert-dialog';dialog.dataset.kind='furniture';
  dialog.style.width='min(560px,96vw)';
  heading.textContent=t('Header & Footer','页眉和页脚');
  dialog.setAttribute('aria-label',heading.textContent);
  dialog.append(form);form.append(heading);
  const inputs={};
  let current;
  for(const region of regions){
    const title=region==='header'?t('Header','页眉'):t('Footer','页脚');
    const row=make('div'),slotsRow=make('div');
    row.style.justifyContent='space-between';slotsRow.style.marginTop='0';
    function check(key,text){
      const label=make('label'),control=inputs[key]=make('input');
      control.name=key;control.type='checkbox';control.checked=draft.values[key];
      label.style.cssText='display:flex;gap:6px;align-items:center;margin:4px 0';
      control.style.cssText='width:auto;margin:0;accent-color:var(--focus)';
      label.append(control,text);row.append(label);
      return control;
    }
    const enabled=check(region+'Enabled',title);
    const rule=check(region+'Rule',t('Rule','横线'));
    rule.setAttribute('aria-label',title+t(' rule','横线'));
    for(const [i,slot] of slots.entries()){
      const key=region+'-'+slot,input=inputs[key]=make('input');
      input.name=key;input.value=draft.values[key];input.autocomplete='off';
      input.placeholder=[t('Left','左侧'),t('Center','居中'),t('Right','右侧')][i];
      input.setAttribute('aria-label',title+' '+input.placeholder);
      input.style.minWidth='0';input.style.textAlign=slot;
      input.onfocus=()=>current=input;
      input.oninput=()=>enabled.checked=true;
      slotsRow.append(input);
    }
    rule.onchange=()=>{if(rule.checked)enabled.checked=true;};
    form.append(row,slotsRow);
  }
  const actions=make('div'),error=make('p');
  error.hidden=true;error.setAttribute('role','alert');
  const number=make('button'),cancel=make('button'),apply=make('button');
  number.type=cancel.type='button';apply.type='submit';
  number.textContent=t('Insert page number','插入页码');number.style.marginRight='auto';
  number.onclick=()=>{
    const input=current??inputs['footer-center'];
    input.focus();
    if(input.value==='\\thepage')input.select();
    input.setRangeText('\\thepage',input.selectionStart,input.selectionEnd,'end');
    inputs[input.name.split('-')[0]+'Enabled'].checked=true;
  };
  cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.textContent=t('Apply','应用');
  actions.append(number,cancel,apply);form.append(error,actions);
  form.onsubmit=e=>{
    e.preventDefault();
    const values=Object.fromEntries(Object.entries(inputs).map(([key,input])=>
      [key,input.type==='checkbox'?input.checked:input.value.trim()]));
    const op=draft.apply(values);
    if(!op){
      error.textContent=t('Use plain text or edit the page style in Source.','请使用纯文本，或在源码中编辑页面样式。');
      error.hidden=false;return;
    }
    dialog.close();
    if(op.edits.length)transact(op);
  };
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  document.body.append(dialog);dialog.showModal();
}
