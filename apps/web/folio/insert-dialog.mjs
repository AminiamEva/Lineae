import {environmentOwner} from '../latex/environment-definitions.mjs';
import {around} from './ribbon-edits.mjs';
import {codeListing,serializeListing} from '../latex/code-listing.mjs';
import {codeContext,codeRange,inlineCode} from './code-body.mjs';
import {optionalBoundary,withPackages,labelTaken} from './prose.mjs';
import {minimalChange} from '../src/editor/source-eol.mjs';
import {bounds,caret,escapeText,inside,guardInitial,slices} from './model.mjs';
import {insertObject,keepJoins,patch,textChange} from './operations.mjs';
import {encodeSpaces} from './spaces.mjs';
import {packageDeclarations} from '../latex/packages.mjs';
import {groupEnd,literalArgumentEnd,literalEnvironmentClose,skipTrivia} from '../latex/source-structure.mjs';

const open='\\begin{verbatim}',close='\\end{verbatim}';
const normalize=text=>text.replace(/\r\n?/g,'\n');

export function linkAt(m){
  const [a,b]=bounds(m.selection),{part,block}=inside(m.doc,a);
  // An optional href is represented by Xe as a protected object whose
  // second argument has its own editable range. Never wrap that range again.
  if(part?.argument&&b<=part.bodyTo){
    for(const field of slices(block))for(const r of field.runs??[]){
      if(!r.arguments?.includes(part)||!m.source.startsWith('\\href',r.from))continue;
      const at=skipTrivia(m.source,r.from+5);
      const end=m.source[at]==='['?groupEnd(m.source,at):-1;
      if(end>0)return {from:r.from,to:r.to,bodyFrom:part.bodyFrom,bodyTo:part.bodyTo,optionEnd:end};
    }
  }
  for(const run of part?.runs??[]){
    const link=run.scopes?.find(s=>s.link&&s.from<=a&&a<s.to&&b<=s.to);
    if(link)return link;
  }
  return null;
}

function withHyperref(m,op){
  const preamble=m.doc.declarationPreamble??(m.xe&&m.doc.from?m.source.slice(0,m.doc.from).split('\\begin{document}')[0]:undefined);
  if(preamble==null)return op; // A fragment has no place to insert a package.
  const packages=packageDeclarations(preamble).filter(p=>p.scope==='document');
  if(!packages.some(p=>p.name==='hyperref')){
    const at=packages.find(p=>p.name==='cleveref')?.from??preamble.length;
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
  const [a,b]=bounds(m.selection),{part,block}=inside(m.doc,a);
  if(!part?.runs||part.runs.some(r=>r.scopes?.some(scope=>scope.internalLink&&
    scope.from<b&&a<scope.to)))return;
  const from=link?.bodyFrom??a,to=link?.bodyTo??b;
  const targetAt=link?.optionEnd??(link&&link.from+5);
  const urlFrom=link&&skipTrivia(s,targetAt)+1;
  const urlTo=link&&literalArgumentEnd(s,targetAt)-1;
  const rawURL=link?s.slice(urlFrom,urlTo):'';
  const url=rawURL.replace(/\\([#%&])/g,'$1');
  const original=s.slice(from,to);
  if(unlink){
    // Keep the label's exact source, including its nested formatting.
    if(s[link.from-1]==='$'&&original.startsWith('$')||original.endsWith('$')&&s[link.to]==='$')return;
    if(link.optionEnd&&s.slice(link.from,link.optionEnd).includes('%'))return;
    const guard=value=>/\\[a-zA-Z@]+$/.test(value);
    const comments=[s.slice(targetAt,urlFrom-1),s.slice(urlTo+1,from-1)].filter(t=>t.includes('%')).join('');
    const item=part.group&&s.slice(part.from,link.from)==='\\item';
    const lead=comments+(guard(s.slice(0,link.from))&&/^[\p{L}@ ]/u.test(original)?item?' ':'{}':'');
    const tail=guard(original)&&/^[\p{L}@ ]/u.test(s.slice(link.to))?'{}':'';
    const at=skipTrivia(original,0);
    const text=optionalBoundary(s,block,part,link.from)
      ?original.slice(0,at)+guardInitial(original.slice(at),block.type!=='list'||link.from!==part.bodyFrom):original;
    return {apply:()=>patch(link.from,link.to,lead+text+tail,link.from+lead.length+text.length)};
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
  // Replacing the label requires a complete text range. Updating only
  // the address never needs glyphs or a rewrite of the visible body.
  const runs=part.runs.filter(r=>r.from<to&&r.to>from);
  const missing=link&&(!cells.length||runs[0]?.from!==cells[0].from||runs.at(-1)?.to!==cells.at(-1).to||
    cells.some((c,i)=>i>0&&cells[i-1].to<c.from&&runs.some(r=>r.from<c.from&&r.to>cells[i-1].to)));
  const readOnly=!!missing||/\\label\b/.test(original)||cells.some(c=>c.atom)||/[\r\n]/.test(original);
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
      const selection={anchor:cells[0]?.from??from,head:cells.at(-1)?.to??to};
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

function listingRange(m,block){
  if(!m.xe||m.source.startsWith(open,block?.from))return codeRange(m.source,m.doc,block,m.xe);
  if(block?.type!=='raw')return;
  const source=m.source.slice(block.from,block.to);
  if(!/^\\begin\{(?:lstlisting|verbatim\*|[BL]?Verbatim\*?)\}/.test(source))return;
  const environmentDefinitions=m.doc.inherited?.parsed??codeContext(m.doc)?.environmentDefinitions;
  if(!environmentDefinitions)return;
  const listing=codeListing(source,{environmentDefinitions});
  if(!listing?.structured)return;
  const {environment:name,from,to,compact}=listing;
  const owner=environmentOwner(name,environmentDefinitions);
  if(name==='verbatim*'&&owner.owner!=='kernel'&&owner.package!=='verbatim'||
    name==='lstlisting'&&owner.package!=='listings'||
    name!=='lstlisting'&&name!=='verbatim*'&&listing.profile.kind!=='fancyvrb')return;
  return {source,listing,from:block.from+from,to:block.from+to,tail:!compact};
}

export function isVerbatim(m,block){
  return !!listingRange(m,block);
}

function codeDraft(m,layout,fence=false,forceListing=false){
  const [from,b]=bounds(m.selection),a=fence?b-1:from;
  if(fence&&(from!==b||m.source[a]!==String.fromCharCode(96)))return;
  const {part,block}=inside(m.doc,a);
  if(!fence&&a!==b){
    const atom=part?.runs?.find(r=>r.from===a&&r.to===b);
    const inline=inlineCode(m,atom);
    if(inline)return inline;
  }
  const range=listingRange(m,block);
  if(forceListing&&!range){
    const parsed=m.doc.inherited?.parsed??codeContext(m.doc)?.environmentDefinitions;
    if(!parsed||environmentOwner('lstlisting',parsed).package!=='listings')return;
  }
  if(block?.type==='raw'&&!range||range&&b>block.to)return;
  if(!range){
    if(a===b){
      if(part?.wrapper||!insertObject(m,open+m.eol+close))return;
    }else{
      if(block?.type!=='paragraph'||part!==block||block.wrapper||block.argument||a<part.bodyFrom||b>part.bodyTo)return;
      if(/\\label\b/.test(m.source.slice(a,b)))return;
      const cells=layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells);
      if(!cells.some(c=>c.from===a)||!cells.some(c=>c.to===b))return;
      if(part.runs.some(r=>r.from<b&&r.to>a&&(r.type!=='text'||r.scopes?.length)))return;
    }
  }
  const raw=m.source.slice(range?.from??a,range?.to??b),code=fence?'':normalize(raw);
  const listing=range?.listing;
  const minted=listing?.environment==='minted';
  const listings=listing?.environment==='lstlisting';
  const canName=(!range||listings||minted);
  const caption=listing?.caption??'',label=listing?.label??'';
  const plainCaption=value=>!/[\\{}%$&#^_~\r\n]/.test(value);
  const plainLabel=value=>/^[\p{L}\p{N}._:+/-]*$/u.test(value);
  const canCaption=listings&&!listing.shortCaption&&plainCaption(caption);
  const canLabel=listings&&plainLabel(label);
  const language=listing?.language??'';
  return {editing:!!range,code,canName,language,canCaption,caption,canLabel,label,apply(values){
    const text=normalize(values.code);
    const name=canName?(values.language??language).trim():'';
    if(name!==language&&(minted?!/^[A-Za-z0-9+_.#-]+$/.test(name):name&&!/^[A-Za-z0-9+_-]+$/.test(name)))return;
    const nextCaption=canCaption?values.caption??caption:caption;
    const nextLabel=canLabel?values.label??label:label;
    if(nextCaption!==caption&&!plainCaption(nextCaption)||nextLabel!==label&&(!plainLabel(nextLabel)||nextLabel&&labelTaken(m,nextLabel)))return;
    const env=listing?.environment??(!range&&(name||forceListing)?'lstlisting':'verbatim');
    if(text.includes('\x00'))return;
    if(minted){
      if(!literalEnvironmentClose(text,env,0)?.unbounded)return;
    }else if([...text.matchAll(/\\end\s*\{\s*([^{}\r\n]+?)\s*\}/g)].some(t=>t[1]===env))return;
    if(range){
      const header=name!==language||caption!==nextCaption||label!==nextLabel;
      if(text===code&&!header)return {edits:[],next:m.selection};
      // A textarea presents LF even when this block has mixed endings.
      // Preserve the original bytes on both sides of the changed interval.
      const rawAt=index=>{
        let at=0;
        for(let i=0;i<index;i++)at+=raw.startsWith('\r\n',at)?2:1;
        return range.from+at;
      };
      const edits=[];
      if(header){
        // Serialize only the changed option. A separate patch preserves every
        // original body newline, even if the file mixes LF and CRLF.
        const updated=serializeListing(range.source,listing,name||null,raw,{
          caption:nextCaption===caption?undefined:nextCaption||null,
          label:nextLabel===label?undefined:nextLabel||null,
        });
        const head=codeListing(updated,codeContext(m.doc));
        if(!head?.structured||head.language!==(name||null)||(head.caption??'')!==nextCaption||(head.label??'')!==nextLabel)return;
        edits.push({from:block.from,to:range.from,insert:updated.slice(0,head.from)});
      }
      if(text!==code){
        const [{from,to,insert}]=minimalChange(code,text);
        edits.push({from:rawAt(from),to:rawAt(to),insert:insert.replaceAll('\n',m.eol)+(range.tail?'':m.eol)});
      }
      return {edits,next:caret(block.from)};
    }
    if(name){
      const context=codeContext(m.doc);
      if(!context?.preamble||context.environmentDefinitions.definitions.has('lstlisting'))return;
    }
    const begin=name?'\\begin{lstlisting}[language='+name+']':forceListing?'\\begin{lstlisting}':open;
    const end=name||forceListing?'\\end{lstlisting}':close;
    const body=begin+m.eol+text.replaceAll('\n',m.eol)+m.eol+end,gap=m.eol.repeat(2);
    const lead=a===part?.bodyFrom?'':gap,tail=b===part?.bodyTo?'':gap;
    const op=a===b?insertObject(m,body):patch(a,b,lead+body+tail,a+lead.length);
    if(!op)return;
    const edit=op.edits[0];
    // The opaque scanner requires the closing tag on its own physical line.
    if(edit.insert.endsWith(end)&&/^[ \t]*[^\s]/.test(m.source.slice(edit.to)))edit.insert+=m.eol;
    if(name&&m.xe){
      if(!around(m,op.edits,'listings'))return;
      if(op.edits[0]!==edit)op.next=caret(op.next.head+op.edits[0].insert.length);
      return op;
    }
    return name?withPackages(m,op,['listings']):op;
  }};
}

export function insertDraft(key,m,layout){
  if(key==='codeBlock'||key==='lstlisting')return codeDraft(m,layout,false,key==='lstlisting');
  if(key==='link'||key==='unlink')return linkDraft(m,layout,key==='unlink');
}

export function insertDialog(key,{m,layout,transact,t,focusPaper,fence=false,installCodeInput,languageFirst=false}){
  const draft=fence?codeDraft(m,layout,true):insertDraft(key,m,layout);
  if(!draft)return false;
  if(key==='unlink'){transact(draft.apply());return true;}
  const make=tag=>document.createElement(tag);
  const dialog=make('dialog'),form=make('form'),title=make('h2'),error=make('p'),actions=make('div');
  dialog.className='insert-dialog';
  dialog.dataset.kind=key;
  const code=key==='codeBlock'||key==='lstlisting';
  title.textContent=code?t('Code block','代码块'):t('Link','链接');
  dialog.setAttribute('aria-label',title.textContent);
  dialog.append(form);form.append(title);
  function field(name,label){
    const row=make('label'),caption=make('span'),control=make(code&&name==='code'?'textarea':'input');
    caption.textContent=label;
    control.name=name;control.value=draft[name];control.spellcheck=false;
    row.append(caption,control);form.append(row);
    return control;
  }
  let primary,language;
  if(code){
    if(draft.canName){
      language=field('language',t('Language','语言'));
      language.placeholder=t('Plain text','纯文本');
    }
    if(draft.canCaption)field('caption',t('Caption','题注'));
    if(draft.canLabel)field('label',t('Label','标签'));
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
  const {revision,selection}=m;
  form.onsubmit=event=>{
    event.preventDefault();
    if(m.revision!==revision||m.selection!==selection){dialog.close();return;}
    const op=draft.apply(Object.fromEntries(new FormData(form)));
    if(!op){
      const field=form.elements.namedItem('label');
      const duplicate=code&&field?.value&&field.value!==draft.label&&labelTaken(m,field.value);
      error.textContent=duplicate?t('This label is already in use.','此标签已被使用。'):code?t('Check the language, listings package and closing command.','请检查语言名、listings 宏包及结束命令。'):
        t('Enter a valid link address.','请输入有效的链接地址。');
      error.hidden=false;(duplicate?field:primary).focus();return;
    }
    dialog.close();
    if(op.edits.length)transact(op);
  };
  if(code)installCodeInput?.(primary,()=>language?.value??draft.language??null,cancel);
  if(code)primary.onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.isComposing){e.preventDefault();form.requestSubmit();}
  };
  dialog.onclose=()=>{dialog.remove();focusPaper();};
  document.body.append(dialog);dialog.showModal();
  if(languageFirst&&language){language.focus();language.select();}
  else{primary.focus();if(!code)primary.select();}
  return true;
}
