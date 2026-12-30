import {codeListing,serializeListing} from '../latex/code-listing.mjs';
import {parseEnvironmentDefinitions} from '../latex/environment-definitions.mjs';
import {bounds,caret,escapeText,inside} from './model.mjs';
import {insertObject,keepJoins,patch,textChange} from './operations.mjs';
import {encodeSpaces} from './spaces.mjs';
import {packageDeclarations} from '../latex/packages.mjs';
import {groupEnd,literalArgumentEnd,literalCaptureEnvironments,literalEnvironmentOpening,literalEnvironmentClose,skipTrivia} from '../latex/source-structure.mjs';

const open='\\begin{verbatim}',close='\\end{verbatim}';
const normalize=text=>text.replace(/\r\n?/g,'\n');

export function linkAt(m){
  const [a,b]=bounds(m.selection),{part}=inside(m.doc,a);
  for(const run of part?.runs??[]){
    const link=run.scopes?.find(s=>s.link&&s.from<=a&&a<s.to&&b<=s.to);
    if(link)return link;
  }
  return null;
}

function withHyperref(m,op){
  const preamble=m.source.slice(0,m.doc.from);
  const begin=preamble.lastIndexOf('\\begin{document}');
  if(begin<0)return op; // A fragment has no place to insert a package.
  const packages=packageDeclarations(preamble).filter(p=>p.scope==='document');
  if(!packages.some(p=>p.name==='hyperref')){
    const at=packages.find(p=>p.name==='cleveref')?.from??begin;
    const insert='\\usepackage{hyperref}'+m.eol;
    op.edits.unshift({from:at,to:at,insert});
    op.next.anchor+=insert.length;
    op.next.head+=insert.length;
  }
  return op;
}

function linkDraft(m,layout,unlink){
  const link=linkAt(m),s=m.source;
  if(unlink&&!link)return;
  const [a,b]=bounds(m.selection),{part}=inside(m.doc,a);
  if(!part?.runs)return;
  const from=link?.bodyFrom??a,to=link?.bodyTo??b;
  const urlFrom=link&&skipTrivia(s,link.from+5)+1;
  const urlTo=link&&literalArgumentEnd(s,link.from+5)-1;
  const rawURL=link?s.slice(urlFrom,urlTo):'';
  const url=rawURL.replace(/\\([#%&])/g,'$1');
  const original=s.slice(from,to);
  if(unlink){
    // Keep the label's exact source, including its nested formatting.
    const guard=value=>/\\[a-zA-Z@]+$/.test(value);
    const comments=[s.slice(link.from+5,urlFrom-1),s.slice(urlTo+1,from-1)].filter(t=>t.includes('%')).join('');
    const lead=comments+(guard(s.slice(0,link.from))&&/^[a-zA-Z@ ]/.test(original)?'{}':'');
    const tail=guard(original)&&/^[a-zA-Z@ ]/.test(s.slice(link.to))?'{}':'';
    return {apply:()=>patch(link.from,link.to,lead+original+tail,link.from+lead.length+original.length)};
  }
  const cells=layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells).filter(c=>c.from>=from&&c.to<=to);
  if(!link){
    if(from===to){
      if(!insertObject(m,'\\href{}{}',true))return;
    }else{
      // Only wrap complete glyphs in a single field. A partial wrapper could
      // close the newly inserted label early and silently change the suffix.
      if(cells[0]?.from!==from||cells.at(-1)?.to!==to||cells.some(c=>c.atom))return;
      if(groupEnd('{'+original+'}',0)!==original.length+2)return;
      if(part.runs.some(r=>r.from<to&&r.to>from&&r.scopes?.some(s=>s.link)))return;
    }
  }
  const label=cells.map(c=>c.atom?s.slice(c.from,c.to):c.text).join('');
  const readOnly=cells.some(c=>c.atom)||/[\r\n]/.test(original);
  return {editing:!!link,label,url,readOnly,apply(values){
    const address=values.url.trim(),text=values.label||address;
    if(!address||address!==url&&(/[\s\\{}\x00-\x1f]|\^\^/.test(address)||
      /^(?!(?:https?|mailto|ftp|tel):)[a-z][a-z\d+.-]*:/i.test(address)))return;
    if(address!==url&&/^https?:/i.test(address)&&!URL.canParse(address))return;
    // Inside a style or heading argument TeX tokenizes the address before
    // hyperref can neutralize comments and parameter tokens.
    const target=address===url?rawURL:address.replace(/[#%&]/g,'\\$&');
    const body=readOnly||text===label?original:encodeSpaces(escapeText(text));
    if(link){
      const selection={anchor:cells[0].from,head:cells.at(-1).to};
      const op=body===original?{edits:[],next:caret(to)}:textChange({...m,selection},layout,text);
      if(!op)return;
      if(target!==rawURL){
        op.edits.unshift({from:urlFrom,to:urlTo,insert:target});
        op.next=caret(op.next.head+target.length-rawURL.length);
      }
      return withHyperref(m,op);
    }
    const command='\\href{'+target+'}{'+body+'}';
    const op=from===to?insertObject(m,command,true,command.length-1)
      :keepJoins(s,part,patch(from,to,command,from+command.length-1));
    return withHyperref(m,op);
  }};
}

function verbatimRange(m,block){
  const s=m.source;
  if(block?.type!=='raw')return;
  if(!s.startsWith(open,block.from)){
    const raw=s.slice(block.from,block.to);
    const name=/^\\begin\{(verbatim\*|lstlisting|minted|Verbatim\*?|BVerbatim)\}/.exec(raw)?.[1];
    if(!name)return;
    const preamble=s.slice(0,m.doc.from);
    const definitions=parseEnvironmentDefinitions(preamble);
    const info=literalCaptureEnvironments(definitions).get(name);
    if(info?.capture!=='literal'||info.sideEffect||definitions.definitions?.has(name))return;
    const listing=codeListing(raw,{preamble,environmentDefinitions:definitions});
    if(!listing?.structured)return;
    return {listing,raw,from:block.from+listing.from,to:block.from+listing.to,tail:!listing.compact};
  }
  const start=block.from+open.length;
  const end=literalEnvironmentClose(s,'verbatim',start);
  if(!end||end.unbounded||end.end!==block.to)return;
  const from=start+(/^[ \t]*(?:\r\n?|\n)/.exec(s.slice(start,end.index))?.[0].length??0);
  const tail=/(?:\r\n?|\n)$/.exec(s.slice(from,end.index))?.[0]??'';
  return {from,to:end.index-tail.length,tail};
}
export function isVerbatim(m,block){
  return !!verbatimRange(m,block);
}

function codeDraft(m,layout){
  const [a,b]=bounds(m.selection),{part,block}=inside(m.doc,a);
  const range=verbatimRange(m,block);
  if(range&&b>block.to)return;
  if(!range){
    if(a===b){
      if(part?.wrapper||!insertObject(m,open+m.eol+close))return;
    }else{
      if(block?.type!=='paragraph'||part!==block||block.wrapper||a<part.bodyFrom||b>part.bodyTo)return;
      const cells=layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells);
      if(!cells.some(c=>c.from===a)||!cells.some(c=>c.to===b))return;
      if(part.runs.some(r=>r.from<b&&r.to>a&&(r.type!=='text'||r.scopes?.length)))return;
    }
  }
  const raw=m.source.slice(range?.from??a,range?.to??b),code=normalize(raw);
  const listing=range?.listing;
  const language=['minted','lstlisting'].includes(listing?.environment)?listing.language??'':undefined;
  return {editing:!!range,code,language,apply(values){
    const text=normalize(values.code);
    const env=listing?.environment??'verbatim';
    if(text.includes('\x00')||[...text.matchAll(/\\end\s*\{\s*([^{}\s]+)\s*\}/g)].some(match=>match[1]===env))return;
    if(range){
      const edits=[];
      if(language!==undefined&&values.language!=null&&values.language!==language){
        const next=values.language.trim();
        if(!/^[a-zA-Z0-9_+-]+$/.test(next)&&!(next===''&&env==='lstlisting'))return;
        // Reuse Lineae's language writer, but commit only the argument
        // span. Its block separator must not replace the original suffix.
        const serialized=serializeListing(range.raw,listing,next||null,'');
        const openingEnd=literalEnvironmentOpening(serialized,0,env)?.cursor;
        if(!openingEnd||openingEnd<listing.optionsAt)return;
        edits.push({from:block.from+listing.optionsAt,to:block.from+listing.end,
          insert:serialized.slice(listing.optionsAt,openingEnd)});
      }
      if(text===code)return {edits,next:edits.length?caret(block.from):m.selection};
      // A textarea presents LF even when this block has mixed endings.
      // Preserve the original bytes on both sides of the changed interval.
      const rawAt=index=>{
        let at=0;
        for(let i=0;i<index;i++)at+=raw.startsWith('\r\n',at)?2:1;
        return range.from+at;
      };
      let first=0,last=0;
      const n=Math.min(code.length,text.length);
      while(first<n&&text[first]===code[first])first++;
      while(last<n-first&&text.at(-last-1)===code.at(-last-1))last++;
      const insert=text.slice(first,text.length-last).replaceAll('\n',m.eol);
      edits.push({from:rawAt(first),to:rawAt(code.length-last),insert:insert+(range.tail?'':m.eol)});
      return {edits,next:caret(block.from)};
    }
    const body=open+m.eol+text.replaceAll('\n',m.eol)+m.eol+close,gap=m.eol.repeat(2);
    const lead=a===part?.bodyFrom?'':gap,tail=b===part?.bodyTo?'':gap;
    const op=a===b?insertObject(m,body):patch(a,b,lead+body+tail,a+lead.length);
    const edit=op.edits[0];
    // The opaque scanner requires the closing tag on its own physical line.
    if(edit.insert.endsWith(close)&&/^[ \t]*[^\s]/.test(m.source.slice(edit.to)))edit.insert+=m.eol;
    return op;
  }};
}

export function insertDraft(key,m,layout){
  if(key==='codeBlock')return codeDraft(m,layout);
  if(key==='link'||key==='unlink')return linkDraft(m,layout,key==='unlink');
}

export function insertDialog(key,{m,layout,transact,t,focusPaper}){
  const draft=insertDraft(key,m,layout);
  if(!draft)return false;
  if(key==='unlink'){transact(draft.apply());return true;}
  const make=tag=>document.createElement(tag);
  const dialog=make('dialog'),form=make('form'),title=make('h2'),error=make('p'),actions=make('div');
  dialog.className='insert-dialog';
  dialog.dataset.kind=key;
  const code=key==='codeBlock';
  title.textContent=code?t('Code block','代码块'):t('Link','链接');
  dialog.setAttribute('aria-label',title.textContent);
  dialog.append(form);form.append(title);
  function field(name,label){
    const row=make('label'),caption=make('span'),control=make(name==='code'?'textarea':'input');
    caption.textContent=label;
    control.name=name;control.value=draft[name];control.spellcheck=false;
    row.append(caption,control);form.append(row);
    return control;
  }
  let primary;
  if(code){
    if(draft.language!==undefined)field('language',t('Language','语言'));
    primary=field('code',t('Code','代码'));
  }
  else{
    field('label',t('Text','显示文字')).readOnly=draft.readOnly;
    primary=field('url',t('Address','链接地址'));
    primary.inputMode='url';primary.required=true;primary.placeholder='https://';
  }
  error.setAttribute('role','alert');error.hidden=true;
  const cancel=make('button'),apply=make('button');
  cancel.type='button';cancel.textContent=t('Cancel','取消');cancel.onclick=()=>dialog.close();
  apply.type='submit';apply.textContent=draft.editing?t('Apply','应用'):t('Insert','插入');
  actions.append(cancel,apply);form.append(error,actions);
  const revision=m.revision;
  form.onsubmit=event=>{
    event.preventDefault();
    if(m.revision!==revision){dialog.close();return;}
    const op=draft.apply(Object.fromEntries(new FormData(form)));
    if(!op){
      error.textContent=code?t('Check the language and remove the closing environment command.','请检查语言名称，并移除代码中的环境结束命令。'):
        t('Enter a valid link address.','请输入有效的链接地址。');
      error.hidden=false;primary.focus();return;
    }
    dialog.close();
    if(op.edits.length)transact(op);
  };
  if(code)primary.onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing){e.preventDefault();form.requestSubmit();}
  };
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  document.body.append(dialog);dialog.showModal();
  primary.focus();if(!code)primary.select();
  return true;
}
