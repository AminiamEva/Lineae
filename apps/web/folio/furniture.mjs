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

const widths=['0pt','0.2pt','0.4pt','0.8pt','1pt','1.5pt'];
const validColor=value=>/^#[a-f0-9]{6}$/i.test(value);
function settings(state,xe){
  const values={};
  if(xe)values.oddEven=state.oddEven;
  for(const region of regions){
    values[region+'Enabled']=state[region+'Enabled'];
    const width=state.rules[names[region]];
    if(xe){
      const color=state.rules[region==='header'?'headColor':'footColor'];
      if(!/^(?:\d+\.?\d*|\.\d+)(?:pt|mm|cm|in|bp|em|ex)$/.test(width)||!validColor(color))return;
      values[region+'Width']=width;
      values[region+'Color']=color.toLowerCase();
    }else values[region+'Rule']=parseFloat(width)>0;
    for(const slot of slots){
      const {odd,even}=state[region][slot],key=region+'-'+slot;
      values[key]=display(odd);
      if(xe){
        values[key+'-even']=display(even);
        // A disabled header's distinct slots can exist only in the
        // reversible draft comment, with no active E/O selectors.
        if(odd!==even)values.oddEven=true;
      }else if(odd!==even)return;
    }
  }
  return values;
}

function encode(state,values,terminate,xe){
  const next={...state,rules:{...state.rules},oddEven:xe&&values.oddEven};
  for(const region of regions){
    const enabled=next[region+'Enabled']=values[region+'Enabled'];
    const read=key=>{
      const raw=field(values[key],enabled);
      // TeX joins adjacent letters to the control word and eats a space after it.
      return enabled&&terminate?raw?.replace(markBoundary,'$&{}'):raw;
    };
    next[region]={};
    for(const slot of slots){
      const key=region+'-'+slot,odd=read(key),even=next.oddEven?read(key+'-even'):odd;
      if(odd==null||even==null)return;
      next[region][slot]={odd,even};
    }
    const name=names[region],width=state.rules[name];
    if(xe){
      const size=values[region+'Width'],color=values[region+'Color'];
      if((size!==width&&!widths.includes(size))||!validColor(color))return;
      next.rules[name]=size;
      next.rules[region==='header'?'headColor':'footColor']=color.toLowerCase();
    }else next.rules[name]=values[region+'Rule']?(parseFloat(width)>0?width:'0.4pt'):'0pt';
  }
  return next;
}

// A named style or a formatted TeX argument has no lossless representation
// in the text fields. Leave it entirely in Source.
export function furnitureDraft(m){
  const {source,doc,revision,selection,xe}=m;
  const engine=xe?'xelatex':'lualatex';
  const preamble=source.slice(0,doc.from);
  if(!/\\documentclass\b/.test(preamble)||!preamble.endsWith('\\begin{document}'))return;
  const read=text=>readPageFurniture(text,source.slice(doc.from,doc.to),engine);
  const state=read(preamble);
  if(!['plain','empty','fancy'].includes(state.style)||state.scope!=='document'||!xe&&state.oddEven||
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
    const simple=xe?/^\s*(?:\[[LCRHFEO, ]*\])?\s*\{[^\\{}%]*\}/i:/^\s*(?:\[[LCR, ]*\])?\s*\{[^\\{}%]*\}/i;
    if(!simple.test(plain))return;
  }
  const values=settings(state,xe);
  if(!values)return;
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
    const checked=settings(read(after),xe);
    if(!checked)return;
    for(const region of regions){
      if(checked[region+'Enabled']!==input[region+'Enabled'])return;
      if(!input[region+'Enabled'])continue;
      if(xe&&checked[region+'Width']!==input[region+'Width'])return;
      if(xe&&input[region+'Width']!=='0pt'&&checked[region+'Color']!==input[region+'Color'].toLowerCase())return;
      for(const slot of slots){
        const key=region+'-'+slot;
        if(checked[key]!==input[key])return;
        if(xe&&checked[key+'-even']!==input[input.oddEven?key+'-even':key])return;
      }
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
  function check(row,key,text){
    const label=make('label'),control=inputs[key]=make('input');
    control.name=key;control.type='checkbox';control.checked=draft.values[key];
    label.style.cssText='display:flex;gap:6px;align-items:center;margin:4px 0';
    control.style.cssText='width:auto;margin:0;accent-color:var(--focus)';
    label.append(control,text);row.append(label);
    return control;
  }
  const parityRows=[];
  if(m.xe){
    const option=make('div');
    option.style.justifyContent='flex-start';
    const parity=check(option,'oddEven',t('Different odd and even pages','奇偶页不同'));
    parity.onchange=()=>{
      if(current?.name.endsWith('-even'))current=inputs[current.name.slice(0,-5)];
      for(const update of parityRows)update();
    };
    form.append(option);
  }
  for(const region of regions){
    const title=region==='header'?t('Header','页眉'):t('Footer','页脚');
    const row=make('div');
    row.style.cssText='justify-content:space-between;align-items:center';
    const enabled=check(row,region+'Enabled',title);
    if(m.xe){
      const width=inputs[region+'Width']=make('select'),color=inputs[region+'Color']=make('input');
      width.name=region+'Width';color.name=region+'Color';color.type='color';
      width.setAttribute('aria-label',title+t(' rule width','横线粗细'));
      color.setAttribute('aria-label',title+t(' rule color','横线颜色'));
      for(const size of new Set([...widths,draft.values[width.name]])){
        width.add(new Option(size==='0pt'?t('No rule','无横线'):size,size));
      }
      width.value=draft.values[width.name];color.value=draft.values[color.name];
      width.style.marginLeft='auto';
      color.style.cssText='margin:0;width:30px;height:26px;padding:2px;cursor:pointer';
      width.onchange=()=>{if(width.value!=='0pt')enabled.checked=true;};
      color.oninput=()=>{enabled.checked=true;if(width.value==='0pt')width.value='0.4pt';};
      row.append(width,color);
    }else{
      const rule=check(row,region+'Rule',t('Rule','横线'));
      rule.setAttribute('aria-label',title+t(' rule','横线'));
      rule.onchange=()=>{if(rule.checked)enabled.checked=true;};
    }
    form.append(row);
    for(const even of m.xe?[false,true]:[false]){
      const slotsRow=make('div'),label=make('span');
      slotsRow.style.cssText='margin-top:0;align-items:center';
      if(m.xe){
        label.textContent=even?t('Even','偶页'):t('Odd','奇页');
        label.style.cssText='min-width:3em;font-size:12px';
        slotsRow.append(label);
      }
      for(const [i,slot] of slots.entries()){
        const key=region+'-'+slot+(even?'-even':''),input=inputs[key]=make('input');
        input.name=key;input.value=draft.values[key];input.autocomplete='off';
        input.placeholder=[t('Left','左侧'),t('Center','居中'),t('Right','右侧')][i];
        input.style.minWidth='0';input.style.textAlign=slot;
        input.onfocus=()=>current=input;
        input.oninput=()=>{
          enabled.checked=true;
          if(m.xe&&!inputs.oddEven.checked)inputs[key+'-even'].value=input.value;
        };
        const show=()=>{
          const separate=inputs.oddEven?.checked;
          slotsRow.style.display=even&&!separate?'none':'flex';
          label.hidden=!separate;
          input.setAttribute('aria-label',[title,separate&&label.textContent,input.placeholder].filter(Boolean).join(' '));
        };
        show();if(m.xe)parityRows.push(show);
        slotsRow.append(input);
      }
      form.append(slotsRow);
    }
  }
  const actions=make('div'),error=make('p');
  error.hidden=true;error.setAttribute('role','alert');
  actions.style.flexWrap='wrap';
  const cancel=make('button'),apply=make('button');
  cancel.type='button';apply.type='submit';
  for(const name of m.xe?Object.keys(tokens):['thepage']){
    const button=make('button'),command='\\'+name;
    button.type='button';
    button.textContent=name==='thepage'?t('Insert page number','插入页码'):command;
    if(name!=='thepage')button.title=name==='leftmark'?t('Insert left mark (chapter or section)','插入左标记（章或节）'):
      t('Insert right mark (section or subsection)','插入右标记（节或小节）');
    button.onclick=()=>{
      const input=current??inputs[name==='thepage'?'footer-center':'header-center'];
      input.focus();
      if(input.value===command)input.select();
      input.setRangeText(command,input.selectionStart,input.selectionEnd,'end');
      input.oninput();
    };
    actions.append(button);
  }
  cancel.style.marginLeft='auto';
  cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.textContent=t('Apply','应用');
  actions.append(cancel,apply);form.append(error,actions);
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
