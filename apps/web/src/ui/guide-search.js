import guide from '../../../../app/docs/index.html';
import locales from '../../../../app/docs/locales.js';
import {icon} from '../editor/icons.js';
import {getLanguage,t} from './i18n.mjs';

// Index only on first use. An inert template keeps guide images and scripts
// out of the editor, including when a desktop user searches offline.
function guideSections(){
  const template=document.createElement('template');
  template.innerHTML=guide;
  const sections=[...template.content.querySelectorAll('main section[id]')];
  const text=node=>node.textContent.replace(/\s+/g,' ').trim();
  return sections.map(section=>{
    const heading=section.querySelector('h2,h3');
    const title=text(heading),body=text(section);
    for(const item of section.querySelectorAll('[data-i18n],[data-i18n-html]')){
      const value=locales.en[item.dataset.i18n??item.dataset.i18nHtml];
      if(value)item.innerHTML=value;
    }
    return {id:section.id,title,english:text(heading),body,translation:text(section),keywords:section.dataset.keywords??''};
  });
}

export function createGuideSearch(signal){
  const root=document.createElement('div');
  root.className='guide-search';
  root.innerHTML='<div class="guide-field"><span class="guide-book" aria-hidden="true"></span>'+
    '<input hidden id="guide-query" type="search" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="guide-results" autocomplete="off"></div>'+
    '<button type="button" aria-expanded="false" aria-controls="guide-query"></button>'+
    '<div hidden id="guide-results" role="listbox"></div>';
  const [field,button,list]=root.children;
  const [book,input]=field.children;
  book.append(icon('bookTemplate'));
  button.append(icon('sourceFind'));
  let index,active;
  function buttonLabel(){
    button.title=input.hidden?t('搜索使用文档','Search documentation'):t('搜索','Search');
    button.setAttribute('aria-label',button.title);
  }
  function close(){
    input.hidden=list.hidden=true;
    root.removeAttribute('data-open');
    buttonLabel();
    input.value='';
    input.removeAttribute('aria-activedescendant');
    button.setAttribute('aria-expanded','false');
  }
  function select(i){
    active=i;
    for(const row of list.children)row.setAttribute('aria-selected',String(row===list.children[i]));
    const option=list.children[i];
    if(option)input.setAttribute('aria-activedescendant',option.id);
    else input.removeAttribute('aria-activedescendant');
  }
  function render(){
    index??=guideSections();
    const query=input.value.trim().toLowerCase();
    const terms=query.split(/\s+/);
    const matches=[];
    for(const item of index){
      const title=t(item.title,item.english);
      const names=[title,item.title,item.english,item.id,item.keywords].join(' ').toLowerCase();
      const body=t(item.body,item.translation);
      const full=[names,body,item.body,item.translation].join(' ').toLowerCase();
      if(!terms.every(term=>full.includes(term)))continue;
      const hit=query && !names.includes(query) ? body.toLowerCase().indexOf(terms[0]) : -1;
      const excerpt=hit<0?'':(hit>12?'…':'')+body.slice(Math.max(0,hit-12),hit+65);
      matches.push({title,id:item.id,excerpt,score:query && names.includes(query)?1:0});
    }
    list.replaceChildren();
    for(const match of matches.sort((a,b)=>b.score-a.score)){
      const row=document.createElement('div');
      row.id='guide-'+match.id;
      row.dataset.section=match.id;
      row.setAttribute('role','option');
      row.textContent=match.title;
      if(match.excerpt){
        const snippet=document.createElement('small');
        snippet.textContent=match.excerpt;
        row.append(snippet);
      }
      list.append(row);
    }
    if(!matches.length)list.textContent=t('未找到相关文档','No matching documentation');
    list.scrollTop=0;
    select(0);
  }
  function open(row){
    if(!row)return;
    const section=row.dataset.section,english=getLanguage()==='en';
    const url='https://lineae.aminiam.com/'+(english?'en/':'')+'docs/#'+section;
    if(window.lineaeDesktop?.openGuide){
      window.lineaeDesktop.openGuide(english,section).catch(()=>window.prompt(t('复制文档链接','Copy documentation link'),url));
    }else window.open(url,'_blank','noopener,noreferrer');
    close();
    button.focus({preventScroll:true});
  }
  function relocalize(){
    buttonLabel();
    input.placeholder=t('搜索使用文档','Search documentation');
    input.setAttribute('aria-label',input.placeholder);
    if(!input.hidden)render();
  }
  relocalize();
  button.addEventListener('click',()=>{
    if(!input.hidden){
      if(list.children[active])open(list.children[active]);
      else input.focus({preventScroll:true});
      return;
    }
    input.hidden=list.hidden=false;
    root.setAttribute('data-open','');
    button.setAttribute('aria-expanded','true');
    buttonLabel();
    render();
    input.focus({preventScroll:true});
  });
  input.addEventListener('input',render);
  input.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229)return;
    if(!['Escape','Enter','ArrowDown','ArrowUp'].includes(event.key))return;
    event.preventDefault();
    event.stopPropagation();
    if(event.key==='Escape'){close();button.focus({preventScroll:true});}
    else if(event.key==='Enter')open(list.children[active]);
    else if(list.childElementCount){
      const n=list.childElementCount;
      select((active+(event.key==='ArrowDown'?1:-1)+n)%n);
      list.children[active].scrollIntoView({block:'nearest'});
    }
  });
  list.addEventListener('mousedown',event=>event.preventDefault());
  list.addEventListener('click',event=>open(event.target.closest('[role=option]')));
  function outside(event){if(!input.hidden&&!root.contains(event.target))close();}
  document.addEventListener('pointerdown',outside,{capture:true,signal});
  document.addEventListener('focusin',outside,{signal});
  return {root,close,relocalize};
}
