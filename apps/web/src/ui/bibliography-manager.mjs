import {createCitationLibrary} from '../editor/citation-library.js';
import {icon} from '../editor/icons.js';
import {getLanguage,localize,t} from './i18n.mjs';
import {createModuleWindow} from './module-window.mjs';

const labels=['文献管理器','Bibliography Manager'];
const id='bibliography-manager';

export function installBibliographyManager({read,commit}) {
  const dialog=createModuleWindow(id,labels,'citation');
  dialog.classList.add('bibliography-window');
  dialog.insertAdjacentHTML('beforeend',`
    <div class="module-tools" data-ui-search="compact">
      <label data-ui-control="search"><input type="search" autofocus data-zh-title="搜索文献" data-en-title="Search references"
        data-zh-placeholder="搜索键、标题、作者或年份" data-en-placeholder="Search key, title, author, or year"></label>
      <select data-ui-control="select" data-source data-zh-title="文献文件" data-en-title="Bibliography file"></select>
      <button type="button" data-ui-control="button" data-import data-zh="导入文件" data-en="Import files"></button>
      <button type="button" data-ui-control="button" data-import-entries data-zh="导入条目" data-en="Import entries"></button>
      <button type="button" data-ui-control="button" data-new data-zh="新增条目" data-en="New entry"></button>
    </div>
    <div class="module-body" data-ui-control="scrollbar">
      <div class="module-list" data-ui-control="scrollbar">
        <div class="module-row module-columns" aria-hidden="true">
          <span data-zh="引用键" data-en="Citation key"></span>
          <span data-zh="标题" data-en="Title"></span>
          <span data-zh="年份" data-en="Year"></span>
        </div>
        <div class="module-rows"></div>
        <details class="bibliography-diagnostics" hidden>
          <summary data-zh="文献诊断" data-en="Bibliography diagnostics"></summary><ul></ul>
        </details>
      </div>
      <div class="module-detail" data-ui-control="scrollbar">
        <p class="module-prompt" data-zh="选择要编辑的条目" data-en="Select an entry to edit"></p>
        <p class="module-status" role="status" hidden></p>
        <form class="module-form" hidden>
          <h3></h3>
          <div class="module-options">
            <label><span data-zh="引用键" data-en="Citation key"></span>
              <input name="key" data-ui-control="field" required spellcheck="false"></label>
            <label><span data-zh="条目类型" data-en="Entry type"></span>
              <input name="type" data-ui-control="field" required spellcheck="false"></label>
          </div>
          <div class="bibliography-fields"></div>
          <details><summary data-zh="添加字段" data-en="Add field"></summary>
            <div class="bibliography-fields">
              <label><span data-zh="字段名" data-en="Field name"></span><input name="fieldName" data-ui-control="field"></label>
              <label><span data-zh="字段值" data-en="Field value"></span><textarea name="fieldValue" data-ui-control="field"></textarea></label>
            </div>
          </details>
          <div class="module-actions">
            <button type="button" data-ui-control="button" data-remove data-zh="删除条目" data-en="Delete entry"></button>
            <button type="submit" data-ui-control="button" data-ui-primary data-zh="应用" data-en="Apply"></button>
          </div>
        </form>
      </div>
    </div>`);
  document.body.append(dialog);
  const find=selector=>dialog.querySelector(selector);
  const sources=find('[data-source]'),search=find('[type=search]'),rows=find('.module-rows'),add=find('[data-new]');
  const importFiles=find('[data-import]'),importEntries=find('[data-import-entries]');
  const form=find('form'),fields=form.querySelector('.bibliography-fields'),status=find('[role=status]'),remove=find('[data-remove]');
  const prompt=find('.module-prompt'),diagnostics=find('.bibliography-diagnostics');
  search.before(icon('sourceFind'));

  let context,library,selected,importing=false;
  function report(message=''){
    status.textContent=message;
    status.hidden=!message;
  }
  function renderRows(){
    rows.replaceChildren();
    const matches=library.search(search.value,{file:sources.value});
    if(!matches.length){
      const empty=document.createElement('p');
      empty.textContent=!sources.value?t('没有可用的 .bib 文件','No bibliography files'):
        search.value.trim()?t('没有匹配的条目','No matching entries'):t('此文件没有文献条目','No entries in this file');
      rows.append(empty);
    }
    for(const record of matches){
      const row=document.createElement('button');
      row.type='button';
      row.className='module-row';
      row.setAttribute('aria-pressed',String(record.sourceIndex===selected?.sourceIndex));
      const key=document.createElement('code'),title=document.createElement('span'),year=document.createElement('span');
      key.textContent=record.key;
      title.textContent=record.title||record.type;
      year.textContent=record.year;
      row.title=[record.key,record.title,record.author,record.year].filter(Boolean).join(' · ');
      row.append(key,title,year);
      row.onclick=()=>edit(record,true);
      rows.append(row);
    }
  }
  function refresh(path=sources.value){
    sources.replaceChildren(...library.sources.map(source=>new Option(source.file,source.file)));
    if(library.getSource(path))sources.value=path;
    sources.disabled=!sources.value||importing;
    add.disabled=importEntries.disabled=!sources.value||importing;
    importFiles.disabled=importing;
    importFiles.hidden=!context.allowImport;
    const issues=library.diagnostics(context.texSource);
    const messages=issues.diagnostics.filter(issue=>issue.file===sources.value).map(issue=>issue.message);
    for(const item of issues.citations?.missing??[])
      messages.push(t('正文中缺少文献条目 ','Missing reference ')+item.key);
    diagnostics.hidden=messages.length===0;
    diagnostics.querySelector('ul').replaceChildren(...messages.map(message=>{
      const item=document.createElement('li');
      item.textContent=message;
      return item;
    }));
    renderRows();
  }
  function resetEditor(){
    selected=null;
    form.hidden=true;
    prompt.hidden=!sources.value;
  }
  function edit(record,focus=false){
    selected=record;
    form.hidden=false;
    prompt.hidden=true;
    remove.hidden=!record;
    form.querySelector('h3').textContent=record?t('编辑条目','Edit entry'):t('新增条目','New entry');
    form.elements.key.value=record?.key??'';
    form.elements.type.value=record?.typeRaw??'misc';
    form.elements.fieldName.value=form.elements.fieldValue.value='';
    form.querySelector('details').open=false;
    fields.replaceChildren();
    for(const field of record?.entry.fields??[{name:'title'},{name:'author'},{name:'year'}]){
      if(field.unparsed){
        const raw=document.createElement('pre');
        raw.textContent=field.raw;
        fields.append(raw);
        continue;
      }
      const label=document.createElement('label'),name=document.createElement('span'),input=document.createElement('textarea');
      name.textContent=field.nameRaw??field.name;
      input.dataset.field=field.name;
      input.dataset.uiControl='field';
      input.rows=2;
      input.value=field.value?.parts?.map(part=>part.value).join(' # ')??'';
      input.dataset.original=input.value;
      label.append(name,input);
      fields.append(label);
    }
    report();
    renderRows();
    if(focus)form.elements[record?'type':'key'].focus();
  }
  function update(operation,previous=library.exportState()){
    try{
      const result=operation();
      if(!result.ok)throw new Error(result.error.message);
      if(!commit(context,library.exportState()))throw new Error(t('文件已更改，请重新打开文献管理器','The file changed. Reopen Bibliography Manager to continue.'));
      context=read();
      report();
      return true;
    }catch(error){
      library.restoreState(previous);
      report(error.message);
      return false;
    }
  }
  function write(){
    const {key,type,fieldName,fieldValue}=form.elements;
    const patch=Object.create(null);
    for(const input of fields.querySelectorAll('[data-field]'))
      if(input.value!==input.dataset.original)patch[input.dataset.field]=input.value;
    if(fieldName.value.trim())patch[fieldName.value.trim()]=fieldValue.value;
    const path=sources.value, name=key.value.trim();
    if(!update(()=>{
      if(!selected)return library.addEntry(path,{key:name,type:type.value,fields:patch});
      const options={occurrence:selected.occurrence};
      const result=library.updateEntry(path,selected.key,{type:type.value,fields:patch},options);
      if(!result.ok||name===selected.key)return result;
      return library.renameEntry(path,selected.key,name,options);
    }))return;
    const next=library.search('',{file:path}).find(record=>record.key===name&&
      (name!==selected?.key||record.sourceIndex===selected.sourceIndex));
    refresh();
    if(next)edit(next);
  }
  function deleteEntry(){
    const {file,key,occurrence}=selected;
    const preview=library.previewRemove(file,key,{occurrence});
    if(!preview.ok){report(preview.error.message);return;}
    const cited=library.diagnostics(context.texSource).citations?.cited?.includes(key);
    const impact=(preview.danglingReferences??[]).map(item=>item.entryKey+'.'+item.field);
    if(cited)impact.push(t('正文引用','document citations'));
    const message=impact.length
      ?t('删除后需检查这些引用：','References to check after deletion: ')+impact.join(', ')
      :t('删除此条目？','Delete this entry?');
    if(!window.confirm(key+'\n'+message))return;
    if(!update(()=>library.removeEntry(file,key,{occurrence})))return;
    resetEditor();
    refresh();
    add.focus();
  }
  async function importData(event,entriesOnly){
    const files=Array.from(event.currentTarget.files);
    event.currentTarget.value='';
    if(!files.length||importing)return;
    const request=context,path=sources.value,owner=library;
    importing=true;
    refresh();
    try{
      if(new Set(files.map(file=>file.name)).size!==files.length)
        throw new Error(t('不能导入多个同名文献文件','Choose bibliography files with distinct names'));
      const incoming=createCitationLibrary({registerAssets:false});
      for(const file of files){
        if(!/\.bib$/i.test(file.name))throw new Error(t('请选择 .bib 文件','Choose a .bib file'));
        await incoming.addFile(file);
      }
      if(!dialog.open||request!==context)return;
      if(entriesOnly){
        const inputs=incoming.entriesForImport(files[0].name);
        if(!update(()=>library.importEntries(path,inputs)))return;
      }else{
        const previous=library.exportState(),newSources=incoming.exportState().sources;
        if(newSources.some(source=>library.getSource(source.path)))
          throw new Error(t('已存在同名文献文件','A bibliography file with that name is already open'));
        if(!update(()=>{
          library.restoreState({...previous,sources:[...previous.sources,...newSources]});
          return {ok:true};
        },previous))return;
        refresh(newSources.at(-1).path);
      }
      resetEditor();
    }catch(error){
      if(dialog.open&&request===context)report(error.message);
    }finally{
      if(dialog.open&&library===owner){importing=false;refresh();}
    }
  }

  sources.onchange=()=>{resetEditor();report();refresh();};
  search.oninput=renderRows;
  add.onclick=()=>edit(null,true);
  remove.onclick=deleteEntry;
  form.onsubmit=event=>{event.preventDefault();write();};
  function pickFiles(entriesOnly){
    const picker=document.createElement('input');
    picker.type='file';
    picker.accept='.bib';
    picker.multiple=!entriesOnly;
    picker.onchange=event=>void importData(event,entriesOnly);
    picker.click();
  }
  importFiles.onclick=()=>pickFiles(false);
  importEntries.onclick=()=>pickFiles(true);

  function show(){
    if(dialog.open)return;
    context=read();
    library=createCitationLibrary({registerAssets:false});
    library.restoreState(context.state);
    dialog.lang=getLanguage();
    localize(dialog);
    search.value='';
    importing=false;
    report();
    refresh(context.activePath);
    resetEditor();
    dialog.showModal();
    find('.module-body').scrollTop=0;
    find('.module-list').scrollTop=0;
  }
  return {id,labels,icon:'citation',show};
}