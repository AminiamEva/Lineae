import {footnoteAt,footnoteParts} from '../latex/inline.mjs';
import {escapeText} from './model.mjs';
import {encodeSpaces} from './spaces.mjs';
import {patch} from './operations.mjs';
import {locate,PITCH} from './layout.mjs';
import {footnoteMarker} from './footnote-rows.mjs';

export function footnoteBody(value){
  const parts=footnoteParts(value);
  return parts.map((part,i)=>part.source??
    encodeSpaces(escapeText(part.text.replaceAll('\\$','$')),parts[i-1]?.source,parts[i+1]?.source)).join('');
}

// Only reopen a body if the input could reproduce every byte. Unknown
// macros, comments and authored spacing stay available at their source.
export function noteDraft(source,node){
  if(!footnoteMarker(source,node))return;
  const {content}=footnoteAt(source.slice(node.from,node.to));
  if(/[\r\n]/.test(content))return;
  const text=footnoteParts(content).map(part=>part.source??part.text.replace(
    /\\(?:textbackslash\{\}|textasciicircum\{\}|textasciitilde\{\}|space\{\}|[ %#&_{}])/g,
    token=>({'\\textbackslash{}':'\\','\\textasciicircum{}':'^','\\textasciitilde{}':'~',
      '\\space{}':' '})[token]??token[1])).join('');
  if(footnoteBody(text)!==content)return;
  return {text,from:node.to-1-content.length,to:node.to-1};
}

export function editPageNote({m,layout,t,focusPaper,transact,protectedText,proseCommandEdit,editFragment},target){
  const {selection,revision}=m;
  const draft=target&&noteDraft(m.source,target);
  if(target&&!draft){
    const cell=layout.objects.find(c=>c.atom===target);
    return cell&&editFragment?editFragment(cell,cell.y+cell.height+6):protectedText();
  }
  if(target?selection.anchor!==target.from||selection.head!==target.to:!proseCommandEdit(m,'footnote',{text:'x'}))
    return protectedText();
  const at=locate(layout,target?.from??selection.head);
  const sheet=at&&document.querySelector('#sheets').children[Math.floor(at.line.y/PITCH)];
  if(!sheet)return protectedText();
  const dialog=document.createElement('dialog'),form=document.createElement('form');
  const input=document.createElement('input'),button=document.createElement('button');
  dialog.className='insert-dialog';
  dialog.dataset.kind='footnote';
  input.className='page-footnote-input';
  input.name='text';
  input.dir='auto';
  input.autocomplete='off';
  input.placeholder=t('Footnote text','脚注内容');
  input.setAttribute('aria-label',input.placeholder);
  input.value=draft?.text??'';
  button.type='submit';
  button.textContent=draft?t('Apply','应用'):t('Insert','插入');
  dialog.setAttribute('aria-label',input.placeholder);
  form.append(input,button);
  dialog.append(form);
  const width=sheet.offsetWidth;
  Object.assign(dialog.style,{position:'absolute',zIndex:6,margin:0,padding:'6px 8px',
    left:sheet.offsetLeft+width*.1+'px',width:width*.8+'px',
    top:sheet.style.getPropertyValue('--paper-bottom')||sheet.offsetTop+sheet.offsetHeight*.95+'px',transform:'translateY(-100%)'});
  Object.assign(form.style,{display:'flex',gap:'6px'});
  Object.assign(input.style,{minWidth:0,margin:0,userSelect:'text'});
  button.style.flexShrink='0';
  const events=new AbortController();
  const capture={capture:true,signal:events.signal};
  let composing=false;
  function finish(accept,restore){
    if(events.signal.aborted||!dialog.open||composing)return;
    const value=input.value;
    let op;
    if(accept&&value.trim()&&value!==draft?.text){
      if(m.revision===revision&&m.selection===selection){
        if(draft){
          const body=footnoteBody(value);
          op=patch(draft.from,draft.to,body,draft.from+body.length+1);
        }else op=proseCommandEdit(m,'footnote',{text:value});
      }
      if(!op){
        input.setCustomValidity(t('Cannot insert safely. Copy the note before closing.','无法安全插入脚注，请先复制内容。'));
        input.focus({preventScroll:true});input.reportValidity();return;
      }
    }
    events.abort();
    dialog.close();
    dialog.remove();
    if(op)transact(op,'',restore);
    else if(restore)focusPaper();
  }
  form.onsubmit=e=>{e.preventDefault();finish(true,true);};
  input.oninput=()=>input.setCustomValidity('');
  input.oncompositionstart=()=>{composing=true;};
  input.oncompositionend=()=>{composing=false;};
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(composing||e.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'||e.key==='Enter'){
      e.preventDefault();finish(e.key==='Enter',true);
    }
  };
  dialog.addEventListener('focusout',e=>{if(!dialog.contains(e.relatedTarget))finish(true,false);});
  dialog.onpointerdown=dialog.onclick=dialog.oncontextmenu=e=>e.stopPropagation();
  // Commit before the paper derives a new selection or Save reads the file.
  window.addEventListener('pointerdown',e=>{
    if(!dialog.contains(e.target)){
      finish(true,false);
      if(dialog.open){e.preventDefault();e.stopPropagation();}
    }
  },capture);
  window.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){
      finish(true,true);
      if(dialog.open){e.preventDefault();e.stopPropagation();}
    }
  },capture);
  document.querySelector('#stack').append(dialog);
  dialog.show();
  input.focus({preventScroll:true});
  if(draft)input.select();
  dialog.scrollIntoView({block:'nearest',inline:'nearest'});
}
