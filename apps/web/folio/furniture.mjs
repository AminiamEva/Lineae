import {
  readPageFurniture,writePageFurniture,PAGE_FIELD,LEFTMARK_FIELD,RIGHTMARK_FIELD,
  FURNITURE_START,FURNITURE_END
} from '../latex/page-furniture.mjs';
import {escapeText} from './model.mjs';
import {staticCommands} from '../latex/source-structure.mjs';
import {minimalChange} from '../src/editor/source-eol.mjs';

const regions=['header','footer'],slots=['left','center','right'];
const names={header:'head',footer:'foot'};
const widths=['0.2pt','0.4pt','0.8pt','1pt','1.5pt'];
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

function encode(state,values,terminate,xe){
  const {oddEven,scope}=values;
  if(!['document','section'].includes(scope))return;
  const next={...state,oddEven,scope,rules:{...state.rules}};
  for(const region of regions){
    const enabled=next[region+'Enabled']=values[region+'Enabled'];
    next[region]={};
    for(const slot of slots){
      const pair=next[region][slot]={};
      for(const side of ['odd','even']){
        const key=region+'-'+slot+(oddEven&&side==='even'?'-even':'');
        const raw=field(values[key]??values[region+'-'+slot],enabled);
        if(raw==null)return;
        // TeX joins adjacent letters to the control word and eats a space after it.
        pair[side]=enabled&&terminate?raw.replace(markBoundary,'$&{}'):raw;
      }
    }
    const name=names[region],width=values[region+'Width'],color=values[region+'Color'];
    if(!(xe&&width==='0pt')&&!widths.includes(width)&&(width!==state.rules[name+'Width']||
      !/^(?:\d+\.?\d*|\.\d+)(?:pt|mm|cm|in|bp|em|ex)$/.test(width)))return;
    if(!/^#[\da-f]{6}$/i.test(color))return;
    next.rules[name+'Width']=xe||values[region+'Rule']?width:'0pt';
    next.rules[name+'Color']=xe||values[region+'Rule']?color.toLowerCase():'#000000';
  }
  return next;
}

// A named style or a formatted TeX argument has no lossless representation
// in these six text fields. Leave it entirely in Source.
export function furnitureDraft(m){
  const {source,doc,revision,selection,xe}=m;
  const preamble=source.slice(0,doc.from);
  if(!/\\documentclass\b/.test(preamble)||!preamble.endsWith('\\begin{document}'))return;
  const engine=m.xe?'xelatex':'lualatex';
  const read=text=>readPageFurniture(text,source.slice(doc.from,doc.to),engine);
  const state=read(preamble);
  if(!['plain','empty','fancy'].includes(state.style)||xe&&state.scope!=='document'||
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
    if(!/^\s*(?:\[[LCRHFEO, ]*\])?\s*\{[^\\{}%]*\}/i.test(plain))return;
  }
  // The shared writer stores disabled slots in a comment. There may be no
  // remaining active parity selector from which to infer the saved split.
  const separate=state.oddEven||start>=0&&regions.some(region=>!state[region+'Enabled']&&
    slots.some(slot=>state[region][slot].odd!==state[region][slot].even));
  const values={scope:state.scope,oddEven:separate};
  for(const region of regions){
    values[region+'Enabled']=state[region+'Enabled'];
    const name=names[region],width=state.rules[name+'Width'];
    values[region+'Rule']=parseFloat(width)>0;
    values[region+'Width']=xe||values[region+'Rule']?width:'0.4pt';
    values[region+'Color']=state.rules[name+'Color'];
    for(const slot of slots){
      const {odd,even}=state[region][slot];
      if(!separate&&odd!==even)return;
      values[region+'-'+slot]=display(odd);
      if(separate||xe)values[region+'-'+slot+'-even']=display(even);
    }
  }
  const write=(input,terminate=true)=>{
    const next=encode(state,input,terminate,xe);
    return next&&writePageFurniture(preamble,next,engine);
  };
  // A hand-edited managed section may have additional commands or comments.
  // Do not let the shared writer replace them.
  const unchanged=()=>write(values)===preamble||write(values,false)===preamble;
  if(start>=0&&!unchanged()){
    // A disabled default head rule is emitted as 0pt and omitted from
    // drafts. Restore its 0.4pt default only on a byte-exact regeneration.
    if(!xe||values.headerEnabled||values.headerWidth!=='0pt')return;
    values.headerWidth='0.4pt';
    if(!unchanged())return;
  }
  function apply(input){
    if(revision!==m.revision)return;
    if(Object.keys(values).every(key=>values[key]===input[key]))return {edits:[],next:selection};
    const after=write(input);
    if(!after)return;
    const checked=read(after);
    for(const region of regions){
      if(checked[region+'Enabled']!==input[region+'Enabled'])return;
      if(xe&&input[region+'Enabled']){
        const name=names[region];
        if(checked.rules[name+'Width']!==input[region+'Width'])return;
        if(input[region+'Width']!=='0pt'&&checked.rules[name+'Color']!==input[region+'Color'].toLowerCase())return;
      }
      if(input[region+'Enabled']&&slots.some(slot=>display(checked[region][slot].odd)!==input[region+'-'+slot]))return;
      if(input.oddEven&&input[region+'Enabled']&&slots.some(slot=>
        display(checked[region][slot].even)!==(input[region+'-'+slot+'-even']??input[region+'-'+slot])))return;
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
  const inputs={},evenRows=[];
  let current,copied=draft.values.oddEven;
  function check(row,key,text){
    const label=make('label'),control=inputs[key]=make('input');
    control.name=key;control.type='checkbox';control.checked=draft.values[key];
    label.style.cssText='display:flex;gap:6px;align-items:center;margin:4px 0';
    control.style.cssText='width:auto;margin:0;accent-color:var(--focus)';
    label.append(control,text);row.append(label);
    return control;
  }
  function choice(row,key,text,options){
    const control=inputs[key]=make('select');
    control.name=key;control.setAttribute('aria-label',text);
    for(const [value,title] of options)control.add(new Option(title,value));
    control.value=draft.values[key];row.append(control);
    return control;
  }
  const options=make('div');
  options.style.justifyContent='space-between';
  const oddEven=check(options,'oddEven',t('Different odd/even','奇偶页不同'));
  if(!m.xe)choice(options,'scope',t('Scope','范围'),[['document',t('Document','全文')],['section',t('Named style','命名样式')]]);
  form.append(options);
  for(const region of regions){
    const title=region==='header'?t('Header','页眉'):t('Footer','页脚');
    const row=make('div');
    row.style.cssText='align-items:center;flex-wrap:wrap';
    const enabled=check(row,region+'Enabled',title);
    enabled.parentElement.style.marginRight='auto';
    const rule=!m.xe&&check(row,region+'Rule',t('Rule','横线'));
    if(rule)rule.setAttribute('aria-label',title+t(' rule','横线'));
    const available=new Set([...(m.xe?['0pt']:[]),...widths,draft.values[region+'Width']]);
    const width=choice(row,region+'Width',title+t(' rule width','线宽'),[...available].map(w=>[w,w]));
    const color=inputs[region+'Color']=make('input');
    color.type='color';color.name=region+'Color';color.value=draft.values[color.name];
    color.style.cssText='margin:0;width:32px;height:24px;padding:1px';
    color.setAttribute('aria-label',title+t(' rule color','线色'));
    row.append(color);form.append(row);
    if(rule){
      rule.onchange=()=>{if(rule.checked)enabled.checked=true;};
      width.onchange=color.onchange=()=>enabled.checked=rule.checked=true;
    }else{
      width.onchange=()=>{if(width.value!=='0pt')enabled.checked=true;};
      color.oninput=()=>{enabled.checked=true;if(width.value==='0pt')width.value='0.4pt';};
    }
    for(const even of [false,true]){
      const slotsRow=make('div'),side=make('span');
      slotsRow.style.cssText='margin-top:0;align-items:center';
      side.style.flex='0 0 3em';
      side.textContent=even?t('Even','偶页'):t('Odd','奇页');
      slotsRow.append(side);
      for(const [i,slot] of slots.entries()){
        const key=region+'-'+slot+(even?'-even':''),input=inputs[key]=make('input');
        input.name=key;input.value=draft.values[key]??'';input.autocomplete='off';
        input.placeholder=[t('Left','左侧'),t('Center','居中'),t('Right','右侧')][i];
        input.setAttribute('aria-label',title+' '+(even?side.textContent+' ':'')+input.placeholder);
        input.style.minWidth='0';input.style.textAlign=slot;
        input.onfocus=()=>current=input;
        input.oninput=()=>enabled.checked=true;
        slotsRow.append(input);
      }
      form.append(slotsRow);
      evenRows.push({slotsRow,side,even});
    }
  }
  oddEven.onchange=()=>{
    if(oddEven.checked&&!copied){
      for(const region of regions)for(const slot of slots){
        const key=region+'-'+slot;
        inputs[key+'-even'].value=inputs[key].value;
      }
      copied=true;
    }
    if(!oddEven.checked&&current?.name.endsWith('-even'))current=inputs[current.name.slice(0,-5)];
    for(const {slotsRow,side,even} of evenRows){
      side.hidden=!oddEven.checked;
      slotsRow.style.display=even&&!oddEven.checked?'none':'flex';
    }
  };
  oddEven.onchange();
  const actions=make('div'),error=make('p');
  error.hidden=true;error.setAttribute('role','alert');
  actions.style.flexWrap='wrap';
  for(const [macro,title] of [['\\thepage',t('Insert page number','插入页码')],
    ['\\leftmark',t('Insert left mark','插入左标记')],['\\rightmark',t('Insert right mark','插入右标记')]]){
    const button=make('button');
    button.type='button';button.textContent=macro;button.title=title;button.setAttribute('aria-label',title);
    button.onclick=()=>{
      const input=current??inputs['footer-center'];
      input.focus();
      if(input.value==='\\thepage')input.select();
      input.setRangeText(macro,input.selectionStart,input.selectionEnd,'end');
      inputs[input.name.split('-')[0]+'Enabled'].checked=true;
    };
    actions.append(button);
  }
  const cancel=make('button'),apply=make('button');
  cancel.type='button';apply.type='submit';cancel.style.marginLeft='auto';
  cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.textContent=t('Apply','应用');
  actions.append(cancel,apply);form.append(error,actions);
  form.onsubmit=e=>{
    e.preventDefault();
    const values=Object.fromEntries(Object.entries(inputs).map(([key,input])=>
      [key,input.type==='checkbox'?input.checked:input.value.trim()]));
    const op=draft.apply({...draft.values,...values});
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
