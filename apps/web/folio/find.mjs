import {bounds,caret,fields,inside,guardInitial} from './model.mjs';
import {skipTrivia} from '../latex/source-structure.mjs';
import {textChange,keepJoins} from './operations.mjs';

// Search the same graphemes used for hit testing. Soft wraps join. A field
// boundary, a hard break or any object interrupts a searchable sequence.
const fold=text=>text.normalize('NFC').replace(/\u00a0/g,' ');
function* paragraphs(layout){
  let part,cells=[];
  for(const line of layout.lines){
    if(line.part!==part){
      if(cells.length)yield {part,cells};
      part=line.part;cells=[];
    }
    for(const cell of line.cells){
      if(cell.atom||cell.text==='\n'){
        if(cells.length)yield {part,cells};
        cells=[];
      }else cells.push(cell);
    }
  }
  if(cells.length)yield {part,cells};
}

export function findMatches(layout,query){
  if(!query||layout.inputOnly)return [];
  const literal=fold(query).replace(/[.*+?^${}|[\]\\]/g,'\\$&');
  const pattern=new RegExp(literal,'giu'),matches=[];
  for(const {part,cells} of paragraphs(layout)){
    let text='';
    const offset=[];
    for(const [i,c] of cells.entries()){
      offset[text.length]=i;
      text+=fold(c.text);
    }
    offset[text.length]=cells.length;
    pattern.lastIndex=0;
    for(let hit;(hit=pattern.exec(text));){
      const start=offset[hit.index],end=offset[hit.index+hit[0].length];
      if(start==null||end==null){
        // A match inside a logo, ligature or emoji may overlap a valid
        // occurrence. Restart at the next complete cell.
        let at=hit.index+1;
        while(offset[at]==null)at++;
        pattern.lastIndex=at;
        continue;
      }
      const spans=[];
      for(let i=start;i<end;i++){
        const {from,to}=cells[i];
        if(spans.at(-1)?.to===from)spans.at(-1).to=to;
        else spans.push({from,to});
      }
      matches.push({from:cells[start].from,to:cells[end-1].to,text:hit[0],part,spans});
    }
  }
  return matches.sort((a,b)=>a.from-b.from);
}

export function replaceMatches(m,layout,matches,value){
  if(layout.inputOnly||!matches.length||/[\r\n]/.test(value))return;
  // Search replacements are literal text even inside a table. Only
  // the clipboard command may distribute tab-separated cells.
  value=value.replace(/\t/g,' ');
  const ranges=[],current=new Set(fields(m.doc)),replacement=fold(value);
  for(const hit of matches){
    if(!current.has(hit.part))return;
    if(hit.text===replacement)continue;
    const prior=ranges.at(-1);
    if(!value&&prior?.part===hit.part&&prior.to===hit.from){
      prior.to=hit.to;
      prior.spans.at(-1).to=hit.spans[0].to;
      prior.spans.push(...hit.spans.slice(1));
    }else ranges.push({...hit,spans:hit.spans.map(s=>({...s}))});
  }
  if(!ranges.length)return {next:caret(matches.at(-1).to)};
  const edits=[];
  let next;
  for(const {part,from,to,spans} of ranges){
    // Ask the ordinary text operation for escaping, spaces and scope checks.
    // A replacement across style groups inherits the first glyph's style
    // while all intervening commands, link targets and comments stay intact.
    const view=Object.create(m);
    view.selection={anchor:from,head:to};
    const op=textChange(view,layout,value);
    if(!op||!op.edits.length)return;
    const first=op.edits[0];
    if(spans.length>1||first.from<from||first.to>to){
      if(!part.runs)return;
      const insert=value?first.insert:'';
      const visible=spans.map((s,i)=>({...s,insert:i?'':insert,paperSpaces:first.paperSpaces}));
      const local=keepJoins(m.source,part,{edits:visible,next:caret(from+insert.length)});
      edits.push(...local.edits);
      next??=local.next;
    }else{
      edits.push(...op.edits);
      next??=op.next;
    }
  }
  // Two nearby matches may share one whitespace adjustment. Apply identical
  // splices once and reject any disagreeing overlap before touching source.
  edits.sort((a,b)=>a.from-b.from||a.to-b.to);
  const unique=[];
  for(const e of edits){
    const last=unique.at(-1);
    if(last&&e.from===last.from&&e.to===last.to&&e.insert===last.insert)continue;
    if(last&&e.from<last.to)return;
    unique.push(e);
  }
  // Separate matches can collectively remove a whole paragraph or
  // uncover a bracket at the beginning of an item. Check the combined
  // deletion before publishing, preserving the untouched whitespace.
  if(!value)for(let i=0;i<unique.length;i++){
    const first=unique[i];
    if(first.insert)continue;
    const {part,block}=inside(m.doc,first.from);
    if(part?.bodyFrom!==first.from)continue;
    let j=i,at=skipTrivia(m.source,first.to);
    while(unique[j+1]?.from===at&&!unique[j+1].insert&&at<part.bodyTo)
      at=skipTrivia(m.source,unique[++j].to);
    if(j===i)continue;
    if(at>=part.bodyTo&&part.type==='paragraph'&&!part.argument){
      first.insert='\\strut{}';
      if(!i)next=caret(first.from);
    }else if(at<part.bodyTo&&(block.type==='list'||block.type==='table')){
      const insert=guardInitial(m.source[at],block.type==='table');
      if(insert!==m.source[at])unique.splice(j+1,0,{from:at,to:at+1,insert});
    }
  }
  return {edits:unique,next};
}

function selectionText(m,layout){
  const [a,b]=bounds(m.selection);
  if(a===b||b-a>512)return '';
  for(const {cells} of paragraphs(layout)){
    const start=cells.findIndex(c=>c.from===a);
    if(start<0)continue;
    const end=cells.findIndex(c=>c.to===b);
    if(end>=start)return cells.slice(start,end+1).map(c=>c.text).join('');
  }
  return '';
}

export function createFind({read,select,transact,t,focusPaper}){
  const bar=document.createElement('div');
  bar.id='searchbar';
  bar.hidden=true;
  bar.setAttribute('role','search');
  bar.innerHTML='<div><input data-find="query" spellcheck="false" autocomplete="off">'+
    '<output aria-live="polite"></output><button data-find="previous"></button>'+
    '<button data-find="next"></button><button data-find="close"></button></div>'+
    '<div><input data-find="replacement" autocomplete="off" spellcheck="false">'+
    '<button data-find="replace"></button><button data-find="all"></button></div>';
  const host=document.querySelector('main');
  host.append(bar);
  const field=name=>bar.querySelector('[data-find="'+name+'"]');
  const query=field('query'),replacement=field('replacement'),count=bar.querySelector('output');
  const paths={previous:'M5 15L12 8L19 15',next:'M5 9L12 16L19 9',close:'M6 6L18 18M18 6L6 18'};
  for(const [name,path] of Object.entries(paths)){
    field(name).innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>';
  }
  let model,frame,revision,term,hits=[],index=-1;
  let origin,preview,selection;
  function sync(){
    if(bar.hidden)return;
    const {m,layout}=read();
    const changed=model!==m||frame!==layout||revision!==m.revision||term!==query.value;
    if(!changed&&selection===m.selection)return;
    // External paper edits and manual navigation own their new selection.
    // Only the temporary range selected by this search may be rolled back.
    if(model!==m||revision!==m.revision||preview!==m.selection){
      origin=m.selection;preview=null;
    }
    if(changed){
      model=m;frame=layout;revision=m.revision;term=query.value;
      hits=findMatches(layout,term);
    }
    selection=m.selection;
    const [a,b]=bounds(selection);
    index=hits.findIndex(h=>h.from===a&&h.to===b);
    for(const name of ['previous','next','replace','all'])field(name).disabled=!hits.length;
    count.value=query.value?(index+1)+' / '+hits.length:'';
  }
  function show(i){
    if(!hits.length)return;
    index=(i+hits.length)%hits.length;
    const {from,to}=hits[index];
    count.value=(index+1)+' / '+hits.length;
    const [a,b]=bounds(read().m.selection);
    if(a===from&&b===to)return;
    preview={anchor:from,head:to};
    select(preview,false,true);
  }
  function seek(dir=0){
    sync();
    const {m}=read();
    if(!hits.length){
      if(preview===m.selection)select(origin,false,true);
      return;
    }
    const [a,b]=bounds(m.selection);
    if(dir&&hits[index]?.from===a&&hits[index].to===b)return show(index+dir);
    if(dir<0)return show(hits.findLastIndex(h=>h.to<=a));
    const i=hits.findIndex(h=>h.from>=a);
    show(i<0?0:i);
  }
  function replace(all){
    const {m,layout}=read();
    sync();
    if(!hits.length)return;
    const [a,b]=bounds(m.selection);
    if(!all&&(hits[index]?.from!==a||hits[index].to!==b))return seek();
    const op=replaceMatches(m,layout,all?hits:[hits[index]],replacement.value);
    if(!op){count.value=t('Protected','受保护');return;}
    if(!op.edits)return seek(1);
    transact(op,'',false);
    seek();
  }
  function close(){
    if(bar.hidden)return;
    bar.hidden=true;
    hits=[];frame=model=origin=preview=selection=null;
    focusPaper();
  }
  function open(){
    const {m,layout}=read();
    const labels={
      query:t('Find in document','查找正文'),replacement:t('Replace with','替换为'),
      previous:t('Previous match','上一处'),next:t('Next match','下一处'),close:t('Close','关闭'),
      replace:t('Replace','替换'),all:t('Replace all','全部替换'),
    };
    bar.setAttribute('aria-label',t('Find and replace','查找与替换'));
    for(const [name,label] of Object.entries(labels)){
      const el=field(name);
      if(el.tagName==='INPUT')el.placeholder=label;
      else if(paths[name])el.title=label;
      else el.textContent=label;
      el.setAttribute('aria-label',label);
    }
    query.value=selectionText(m,layout)||query.value;
    bar.style.top=host.getBoundingClientRect().top+8+'px';
    bar.hidden=false;
    query.focus();query.select();
    seek();
  }
  bar.onfocusin=sync;
  query.oninput=e=>{if(!e.isComposing)seek();};
  query.oncompositionend=()=>seek();
  field('next').onclick=()=>seek(1);
  field('previous').onclick=()=>seek(-1);
  field('close').onclick=close;
  for(const name of ['replace','all'])field(name).onclick=()=>{
    replace(name==='all');
    // Disabling the last enabled action can drop keyboard focus to body.
    if(!hits.length)query.focus();
  };
  bar.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();close();}
    if(e.key==='Enter'&&e.target.tagName==='INPUT'){
      e.preventDefault();
      if(e.target===query)seek(e.shiftKey?-1:1);
      else replace(e.ctrlKey||e.metaKey);
    }
  };
  return {open,close,sync};
}
