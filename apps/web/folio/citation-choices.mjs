import {documentBibliographies,editBibitem} from '../latex/inline-bibliography.mjs';
import {getEntryField,getEntryValue,parseBib} from '../bib/index.mjs';
import {readBibliographyMetadata} from '../src/editor/project-assets.js';
import {scanDependencies,literalBinding} from '../src/project/dependencies.mjs';
import {dependencyCommands} from '../src/project/dependency-commands.mjs';
import {referenceFilePath} from '../src/project/reference-paths.mjs';
import {validKeys} from './parse.mjs';
import {escapeText} from './model.mjs';

// Keep project traversal lexical. A chapter need not be typeset or opened
// in the editor to contribute its literal, active bibliography entries.
function* scopes(text,doc){
  if(!text.includes('\\begin{filecontents')&&!text.includes('\\begin{thebibliography}'))return;
  const items=new Set(),files=[];
  let from=doc?.from??0;
  for(const token of dependencyCommands(text)){
    if(token.fromDefinition||token.listing)continue;
    if(!doc&&token.topLevel&&token.value==='\\begin{document}')from=token.end;
    if(token.value==='\\bibitem')items.add(token.index);
    if(token.kind==='opaque'&&token.name.startsWith('filecontents'))files.push(token);
  }
  for(const scope of documentBibliographies(text,{start:{length:from},end:{length:doc?text.length-doc.to:0}})){
    if(scope.entries){
      for(const item of scope.entries)if(items.has(item.start))yield {scope,item};
    }else if(files.some(token=>token.index<scope.from&&scope.to<token.end))yield {scope};
  }
}

// Entries from other files are usable as keys, never as patches on this manuscript.
// Only open an editor for a single literal title with reversible text escaping.
export async function citationChoices(m,{assets,entry,path}={}){
  const {source,revision,selection,doc}=m;
  const choices=new Map();
  function add(record,target){
    const {key}=record;
    if(!validKeys(key,false)||key!==key.trim())return;
    if(choices.has(key)){choices.set(key,null);return;}
    choices.set(key,record);
    if(!target)return;
    const {from,to,quoted,valid}=target;
    const raw=source.slice(from,to),text=raw.replace(/\\([%#_&$])/g,'$1');
    if(escapeText(text)!==raw||/[\r\n]/.test(raw))return;
    record.title=text;
    record.edit=value=>{
      if(m.revision!==revision||m.selection!==selection||!value.trim()||/[\r\n\\{}~^]/.test(value)||
        quoted&&value.includes('"')||Math.max(selection.anchor,selection.head)>from&&Math.min(selection.anchor,selection.head)<to)return;
      const insert=escapeText(value.trim());
      if(insert===raw||valid&&!valid(insert))return;
      const shift=pos=>pos<to?pos:pos+insert.length-raw.length;
      return {edits:[{from,to,insert}],next:{anchor:shift(selection.anchor),head:shift(selection.head)},preserveSourcePosition:true};
    };
  }
  function bibliography(text,offset){
    if(typeof text!=='string')return;
    const bib=parseBib(text);
    for(const item of bib.entries){
      const field=getEntryField(item,'title'),value=field?.value;
      const record={key:item.key,title:getEntryValue(item,'title',bib),author:getEntryValue(item,'author',bib),
        year:getEntryValue(item,'year',bib)||getEntryValue(item,'date',bib)};
      const literal=offset!==undefined&&['quoted','braced'].includes(value?.kind)&&
        !bib.diagnostics.length&&!field.duplicate&&item.fields.filter(f=>f.name==='title').length===1;
      const start=(offset??0)+bib.source.bom.length;
      add(record,literal&&{from:start+value.start+1,to:start+value.end-1,quoted:value.kind==='quoted'});
    }
  }
  const active=path??entry?.path??(entry?'':'main.tex');
  const main=entry?.mainFile??(entry?'main.tex':active);
  const root=main===active?source:entry.source;
  const external=new Map(),files=new Map();
  if(root.includes('% lineae-bib-state:')){
    for(const file of readBibliographyMetadata(root)?.sources??[]){
      if(typeof file?.path==='string'&&typeof file.sourceText==='string')
        external.set(referenceFilePath(null,file.path)??file.path,file.sourceText);
    }
  }
  for(const [name,file] of assets??[]){
    if(!file?.text)continue;
    const path=referenceFilePath(null,name)??name;
    if(/\.bib$/i.test(path))external.set(path,file);
    else files.set(path,{path,file});
  }
  files.set(main,{path:main,text:root});
  files.set(active,{path:active,text:source});
  const pending=new Set([active,main]);
  for(const owner of pending){
    const {file,text:snapshot}=files.get(owner);
    let text=snapshot;
    if(text==null)try{text=await file.text();}catch{continue;}
    const local=owner===active;
    for(const {scope,item} of scopes(text,local?doc:null)){
      if(!item){
        // Match the document editor and LaTeX filecontents. The file on
        // disk wins unless the source explicitly replaces that entire file.
        const relative=referenceFilePath(owner,scope.path);
        const key=external.has(relative)?relative:referenceFilePath(null,scope.path);
        if(external.has(key)&&!scope.overwrite)continue;
        external.delete(key);
        bibliography(scope.sourceText,local?scope.from:undefined);
        continue;
      }
      const valid=title=>editBibitem(source,scope,item.sourceIndex,{key:item.key,label:item.label??'',title})!==null;
      add({key:item.key,title:item.title},local&&{from:item.from,to:item.to,valid});
    }
    if(!assets?.size)continue;
    for(const dep of scanDependencies(text,{bareInputs:true,subfiles:true}).dependencies){
      if(dep.status!=='literal'||!['input','include','subfile'].includes(dep.command))continue;
      const target=literalBinding(files,owner,dep).target;
      if(target)pending.add(target.path);
    }
  }
  for(const value of external.values()){
    let text=value;
    if(typeof text!=='string')try{text=await value.text();}catch{continue;}
    bibliography(text);
  }
  return [...choices.values()].filter(Boolean);
}

export async function attachCitationChoices({m,project,t,transact,dialog,form,first,error}){
  const {revision,selection}=m;
  const current=()=>dialog.open&&m.revision===revision&&m.selection===selection;
  const records=await citationChoices(m,project);
  if(!records.length||!current())return;
  const make=tag=>document.createElement(tag);
  const label=make('label'),select=make('select'),search=make('input'),actions=make('div');
  const edit=make('button'),add=make('button');
  label.textContent=t('Bibliography','文献');
  search.type='search';search.placeholder=t('Title, author, key or year','标题、作者、键或年份');
  search.setAttribute('aria-label',search.placeholder);
  select.style.width='100%';select.dataset.citations='';
  edit.type=add.type='button';
  edit.textContent=t('Edit entry','编辑条目');add.textContent=t('Add key','添加键');
  const options=records.map(item=>[item.key,item.title,item.author,item.year].filter(Boolean).join(' · '));
  function refresh(){
    const query=search.value.trim().toLocaleLowerCase();
    const found=[];
    for(const [i,text] of options.entries()){
      if(text.toLocaleLowerCase().includes(query))found.push(new Option(text,i));
      if(found.length===80)break;
    }
    select.replaceChildren(...found);
    select.onchange();
  }
  select.onchange=()=>{
    add.disabled=!select.value;
    edit.disabled=!records[select.value]?.edit;
  };
  add.onclick=()=>{
    const item=records[select.value];
    if(!item||!current())return;
    const keys=first.value.split(',').map(k=>k.trim()).filter(Boolean);
    if(!keys.includes(item.key))keys.push(item.key);
    first.value=keys.join(', ');first.focus();error.hidden=true;
  };
  edit.onclick=()=>{
    const item=records[select.value];
    if(!item?.edit||!current())return;
    const editor=make('dialog'),fields=make('form'),field=make('label'),input=make('input');
    const buttons=make('div'),cancel=make('button'),apply=make('button');
    editor.className='insert-dialog';editor.dataset.kind='citation-entry';
    field.textContent=item.key;editor.setAttribute('aria-label',item.key);
    input.name='title';input.value=item.title;input.required=true;
    cancel.type='button';cancel.textContent=t('Cancel','取消');cancel.onclick=()=>editor.close();
    apply.type='submit';apply.textContent=t('Apply','应用');
    field.append(input);buttons.append(cancel,apply);fields.append(field,buttons);editor.append(fields);
    fields.onsubmit=e=>{
      e.preventDefault();
      if(!current()||input.value.trim()===item.title){editor.close();return;}
      const change=item.edit(input.value);
      if(!change){
        input.setCustomValidity(t('Enter a plain text title.','请输入纯文本标题。'));input.reportValidity();return;
      }
      editor.close();dialog.close();transact(change);
    };
    input.oninput=()=>input.setCustomValidity('');
    editor.onclose=()=>editor.remove();
    document.body.append(editor);editor.showModal();input.select();
  };
  search.oninput=refresh;
  search.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add.click();}};
  refresh();
  if(records.length>8)form.insertBefore(search,error);
  label.append(select);actions.append(edit,add);
  form.insertBefore(label,error);form.insertBefore(actions,error);
}
