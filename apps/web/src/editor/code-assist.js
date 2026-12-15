import {codeSuggestions,completionEdit,callHint} from './code-completions.js';
import {codeBracketMatch} from './code-highlight.js';
import {t} from '../ui/i18n.mjs';

const kinds={
  header:['<>','头文件','Header'],function:['ƒ','函数','Function'],keyword:['K','关键字','Keyword'],variable:['𝑥','变量','Variable'],
  snippet:['{}','代码片段','Snippet'],property:['P','属性','Property'],
};
let sequence=0;

// Both editors retain focus, their own history and their own selection.
// The popup keeps only a snapshot, validated again before every acceptance.
export function installCodeAssist(dom,{read,write,anchor,enabled,codeNode}) {
  const controller=new AbortController(),{signal}=controller;
  const panel=document.createElement('div'),list=document.createElement('div'),hint=document.createElement('div');
  panel.className='code-assist';
  list.className='code-options';
  list.id='code-options-'+(++sequence);
  list.setAttribute('role','listbox');
  hint.className='code-signature';
  hint.setAttribute('role','status');
  panel.append(hint,list);
  let source=null,menu=null,selected=0,snippet=null,composing=false,writing=false;
  function hide(){
    if(!source)return;
    source=null;menu=null;
    panel.remove();
    for(const name of ['aria-controls','aria-autocomplete','aria-activedescendant'])dom.removeAttribute(name);
  }
  function reset(){hide();snippet=null;}
  let frame=0,highlight;
  function clearMatch(){
    cancelAnimationFrame(frame);
    if(highlight&&CSS.highlights.get('lineae-code-pair')===highlight)CSS.highlights.delete('lineae-code-pair');
    highlight=null;
  }
  function markPair(){
    if(!CSS.highlights||!globalThis.Highlight)return;
    clearMatch();
    if(composing||document.activeElement!==dom)return;
    frame=requestAnimationFrame(()=>{
      const state=read();
      if(!state||state.from!==state.to)return;
      const pair=codeBracketMatch(state.text,state.from,state.language);
      if(!pair)return;
      const root=codeNode(state);
      if(!root||!root.textContent.startsWith(state.text))return;
      const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      const ranges=[];
      let offset=0;
      for(let node=walker.nextNode();node&&ranges.length<2;node=walker.nextNode()){
        while(pair[ranges.length]<offset+node.length){
          const range=document.createRange(),at=pair[ranges.length]-offset;
          range.setStart(node,at);range.setEnd(node,at+1);
          ranges.push(range);
        }
        offset+=node.length;
      }
      if(ranges.length===2){
        highlight=new Highlight(...ranges);
        CSS.highlights.set('lineae-code-pair',highlight);
      }
    });
  }
  function same(a,b){
    return a&&b&&a.id===b.id&&a.language===b.language&&a.text===b.text&&a.from===b.from&&a.to===b.to;
  }
  function select(index){
    const rows=list.children;
    rows[selected]?.setAttribute('aria-selected','false');
    selected=(index+rows.length)%rows.length;
    const option=rows[selected];
    option.setAttribute('aria-selected','true');
    dom.setAttribute('aria-activedescendant',option.id);
    if(option.offsetTop<list.scrollTop)list.scrollTop=option.offsetTop;
    else if(option.offsetTop+option.offsetHeight>list.scrollTop+list.clientHeight)
      list.scrollTop=option.offsetTop+option.offsetHeight-list.clientHeight;
  }
  function place(){
    if(!source)return;
    if(!same(source,read()))return hide();
    const rect=anchor(source);
    if(!rect||rect.bottom<0||rect.top>innerHeight)return hide();
    const below=innerHeight-rect.bottom-12,above=rect.top-12;
    const down=below>=Math.min(235,panel.offsetHeight)||below>=above;
    list.style.maxHeight=Math.max(28,Math.min(208,(down?below:above)-hint.offsetHeight-12))+'px';
    panel.style.left=Math.max(6,Math.min(rect.left-10,innerWidth-panel.offsetWidth-6))+'px';
    panel.style.top=Math.max(6,down?rect.bottom+4:rect.top-panel.offsetHeight-4)+'px';
  }
  function refresh(manual=false,signatureOnly=false){
    hide();
    if(signal.aborted||composing||document.activeElement!==dom||(!manual&&!enabled()))return;
    const current=read();
    if(!current||current.from!==current.to)return;
    const {text,from,language}=current;
    menu=signatureOnly?null:codeSuggestions(text,from,language,manual);
    const help=callHint(text,from,language);
    if(!menu&&!help)return;
    source=current;
    list.replaceChildren();hint.replaceChildren();
    hint.hidden=!help;list.hidden=!menu;
    if(help){
      hint.append(help.name+'(');
      help.args.forEach((arg,i)=>{
        if(i)hint.append(', ');
        const node=document.createElement(i===help.active?'strong':'span');
        node.textContent=arg;hint.append(node);
      });
      hint.append(')');
    }
    if(menu){
      list.setAttribute('aria-label',t('代码补全','Code completions'));
      dom.setAttribute('aria-controls',list.id);
      dom.setAttribute('aria-autocomplete','list');
      for(const [i,item] of menu.options.entries()){
        const row=document.createElement('div'),icon=document.createElement('span');
        const label=document.createElement('span'),match=document.createElement('b'),detail=document.createElement('small');
        row.id=list.id+'-'+i;
        row.dataset.kind=item.kind;row.dataset.index=i;
        row.setAttribute('role','option');row.setAttribute('aria-selected','false');
        const [symbol,zh,en]=kinds[item.kind];
        icon.textContent=symbol;icon.setAttribute('aria-hidden','true');
        const count=from-menu.from;
        match.textContent=item.label.slice(0,count);
        label.append(match,item.label.slice(count));
        detail.textContent=item.args??(item.template?.split('\n')[0].replace(/[«»]/g,'')||t(zh,en));
        row.append(icon,label,detail);list.append(row);
      }
    }
    document.body.append(panel);
    list.scrollTop=0;
    place();
    if(menu)select(0);
  }
  function dispatch(edit){
    writing=true;
    try{write(edit);}finally{writing=false;}
  }
  function accept(index){
    if(!same(source,read()))return reset();
    const {text,language}=source;
    const edit=completionEdit(text,language,menu,menu.options[index]);
    reset();
    dispatch(edit);
    if(edit.fields.length>1)snippet={...read(),fields:edit.fields,index:0};
    refresh(false,true);
  }
  function moveField(step){
    const now=read();
    if(!now||now.id!==snippet.id||now.language!==snippet.language)return false;
    const {fields,index,text}=snippet,current=fields[index];
    const delta=now.text.length-text.length;
    if(now.from<current.anchor||now.to>current.head+delta||
       !now.text.startsWith(text.slice(0,current.anchor))||!now.text.endsWith(text.slice(current.head)))return false;
    current.head+=delta;
    for(const field of fields.slice(index+1)){field.anchor+=delta;field.head+=delta;}
    const next=fields[index+step];
    if(!next){
      if(step<0)return false;
      const end=fields.at(-1).head;
      reset();dispatch({anchor:end,head:end});
      return true;
    }
    snippet.text=now.text;snippet.index+=step;
    hide();dispatch(next);
    return true;
  }
  function keydown(event){
    if(event.defaultPrevented||event.isComposing||composing||event.keyCode===229)return;
    const {key,shiftKey,metaKey,ctrlKey,altKey}=event;
    if(!shiftKey&&!metaKey&&((ctrlKey&&!altKey&&key===' ')||(altKey&&!ctrlKey&&event.code==='Slash'))){
      if(!read())return;
      refresh(true);
    }else if(altKey||metaKey||ctrlKey){
      if(!['Meta','Control','Shift','Alt'].includes(key))reset();
      return;
    }else if(key==='Escape'&&(source||snippet))reset();
    else if(key==='Tab'&&snippet&&moveField(shiftKey?-1:1))return consume(event);
    else if(menu&&!shiftKey&&same(source,read())&&['ArrowUp','ArrowDown','Tab','Enter','PageUp','PageDown'].includes(key)){
      if(key==='Tab'||key==='Enter')accept(selected);
      else select(selected+({ArrowUp:-1,ArrowDown:1,PageUp:-7,PageDown:7})[key]);
    }else{
      if(['Tab','Home','End','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Enter'].includes(key))reset();
      else if(key.length===1||key==='Backspace'||key==='Delete')hide();
      return;
    }
    consume(event);
  }
  function consume(event){event.preventDefault();event.stopImmediatePropagation();}
  dom.addEventListener('keydown',keydown,{capture:true,signal});
  dom.addEventListener('input',event=>{
    if(writing||composing||event.isComposing)return;
    if(!['insertText','deleteContentBackward','deleteContentForward'].includes(event.inputType))return reset();
    queueMicrotask(()=>refresh());
  },{signal});
  dom.addEventListener('compositionstart',()=>{composing=true;reset();},{signal});
  dom.addEventListener('compositionend',()=>{composing=false;},{signal});
  dom.addEventListener('blur',()=>{clearMatch();reset();},{signal});
  dom.addEventListener('focus',markPair,{signal});
  dom.addEventListener('input',markPair,{signal});
  dom.addEventListener('pointerdown',reset,{signal});
  list.addEventListener('pointerdown',event=>{
    const option=event.target.closest('[role=option]');
    if(option&&event.button===0){event.preventDefault();accept(Number(option.dataset.index));}
  });
  document.addEventListener('selectionchange',()=>{if(source&&!same(source,read()))hide();markPair();},{signal});
  document.addEventListener('scroll',event=>{if(source&&!panel.contains(event.target))place();},{capture:true,signal});
  window.addEventListener('resize',place,{signal});
  return {
    escape(){if(!source&&!snippet)return false;reset();return true;},
    destroy(){clearMatch();reset();controller.abort();},
  };
}

// The highlight layer uses the textarea's exact font, tab width and scroll
// offsets. A collapsed DOM range gives the caret rectangle without moving focus.
export function inputCaretRect(input,position){
  const paint=input.closest('.code-input')?.querySelector('pre');
  if(!paint||paint.textContent!==input.value+'\n')return null;
  const walker=document.createTreeWalker(paint,NodeFilter.SHOW_TEXT);
  for(let node=walker.nextNode();node;node=walker.nextNode()){
    if(position<=node.length&&node.length){
      const range=document.createRange();
      range.setStart(node,position);range.collapse(true);
      let rect=range.getBoundingClientRect();
      if(!rect.height&&position<node.length){
        range.setEnd(node,position+1);
        rect=range.getBoundingClientRect();
      }
      if(!rect.height&&position===node.length){position=0;continue;}
      const bounds=input.getBoundingClientRect();
      return rect.top<bounds.top||rect.bottom>bounds.bottom||rect.left<bounds.left||rect.left>bounds.right?null:rect;
    }
    position-=node.length;
  }
  return null;
}
