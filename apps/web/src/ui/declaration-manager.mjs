import {parseDocument} from '../../latex/document.mjs';
import {eolAt} from '../../latex/eol.mjs';
import {appendObjectPreview} from './module-object-preview.mjs';
import {declarationEdit,moduleDeclarations,packageCatalog} from '../../latex/document-modules.mjs';
import {packageDeclarations} from '../../latex/packages.mjs';
import {icon} from '../editor/icons.js';
import {getLanguage,localize,t} from './i18n.mjs';
import {createModuleWindow} from './module-window.mjs';

export function installDeclarationManager(descriptor,{read,commit,openSource}){
  const {id,labels,icon:glyph,commands}=descriptor;
  const packages=id==='package-manager';
  const dialog=createModuleWindow(id,labels,glyph);
  dialog.classList.add('declaration-window');
  dialog.insertAdjacentHTML('beforeend',`
    <div class="module-tools" data-ui-search="compact">
      <label data-ui-control="search"><input type="search" autofocus data-zh-title="搜索声明" data-en-title="Search declarations"
        data-zh-placeholder="搜索声明" data-en-placeholder="Search declarations"></label>
      <button type="button" data-new data-ui-control="button" data-zh="新增声明" data-en="New declaration"></button>
    </div>
    <div class="module-body" data-ui-control="scrollbar">
      <div class="module-list" data-ui-control="scrollbar"><div class="module-rows"></div></div>
      <div class="module-detail" data-ui-control="scrollbar">
        <form class="module-form" hidden>
          <label><span data-zh="声明" data-en="Declaration"></span>
            <select data-ui-control="select" name="declaration"></select></label>
          <div class="declaration-fields"></div>
          <p class="module-prompt" data-reference-count hidden></p>
          <label class="declaration-source" hidden><span data-zh="源码" data-en="Source"></span>
            <textarea data-ui-control="field" name="source" readonly spellcheck="false"></textarea></label>
          <p class="module-status" role="status" hidden></p>
          <div class="module-actions">
            <button type="button" data-remove data-ui-control="button" data-zh="删除声明" data-en="Remove declaration"></button>
            <button type="button" data-source data-ui-control="button" data-zh="转到源码" data-en="Go to source"></button>
            <button type="submit" data-ui-control="button" data-ui-primary data-zh="应用" data-en="Apply"></button>
          </div>
        </form>
      </div>
    </div>`);
  document.body.append(dialog);
  const find=selector=>dialog.querySelector(selector);
  const search=find('[type=search]'),add=find('[data-new]'),rows=find('.module-rows'),form=find('form');
  const status=find('[role=status]'),fields=find('.declaration-fields'),picker=form.elements.declaration;
  const remove=find('[data-remove]'),sourceButton=find('[data-source]'),apply=find('[type=submit]');
  const referenceCount=find('[data-reference-count]');
  search.before(icon('sourceFind'));
  const newCommands=Object.keys(commands).filter(command=>!descriptor.bodyCommands?.has(command));
  const setChoices=extra=>picker.replaceChildren(...[...new Set([...newCommands,...(extra?[extra]:[])])]
    .map(name=>new Option(commands[name]?'\\'+name:'\\begin{'+name+'}',name)));

  let context,preamble,records,selected,fieldInputs=[];
  function report(message=''){
    status.textContent=message;
    status.hidden=!message;
  }
  function scan(){
    context=read();
    const parsed=parseDocument(context.text);
    preamble=parsed?.end?(descriptor.documentWide?context.text:parsed.start):'';
    add.hidden=Boolean(descriptor.documentWide&&!descriptor.allowCreate);
    add.disabled=!preamble;
    records=moduleDeclarations(preamble,descriptor);
  }
  function renderList(){
    const query=search.value.trim().toLowerCase();
    const declared=packages?new Set(packageDeclarations(preamble).map(item=>item.name)):null;
    const available=packages&&preamble?packageCatalog.filter(item=>!declared.has(item.name))
      .map(item=>({label:item.name,command:'usepackage',category:t(...item.label)})):[];
    rows.replaceChildren();
    for(const item of [...records,...available]){
      if(![item.label,item.command,item.category,item.source].filter(Boolean).some(text=>text.toLowerCase().includes(query)))continue;
      const row=document.createElement('button');
      row.type='button';
      row.className='module-row';
      row.setAttribute('aria-pressed',String(item.from!==undefined&&selected?.from===item.from));
      const name=document.createElement('code'),type=document.createElement('span');
      name.textContent=item.label;
      type.textContent=item.category??'\\'+item.command;
      row.title=name.textContent;
      row.append(name,type);
      row.onclick=()=>edit(item.from===undefined?null:item,item.command,item.label);
      rows.append(row);
    }
    if(!rows.childElementCount){
      const message=document.createElement('p');
      message.textContent=!preamble?t('请先打开完整的 TeX 文档','Open a complete TeX document'):
        query?t('没有匹配的声明','No matching declarations'):t('此文档中没有此类声明','No declarations of this kind');
      rows.append(message);
    }
  }
  function renderFields(command,initial){
    fields.replaceChildren();
    const specs=selected?.fields??commands[command];
    const cells=new Map();
    const inputs=specs.map((spec,index)=>{
      const label=document.createElement('label'),caption=document.createElement('span');
      caption.textContent=t(...spec.label);
      const input=document.createElement(spec.long?'textarea':'input');
      input.dataset.uiControl='field';
      input.value=spec.value??(index===1&&packages?initial??'':'');
      input.required=spec.kind!=='optional'&&!spec.allowEmpty;
      input.spellcheck=false;
      label.append(caption,input);
      if(spec.grid){
        const {row,column}=spec.grid,key=row+':'+column;
        if(!cells.has(key)){
          const cell=document.createElement('div');
          cell.className='diagram-editor-cell';
          cell.style.gridRow=String(row);
          cell.style.gridColumn=String(column);
          cells.set(key,cell);
        }
        cells.get(key).append(label);
      }else fields.append(label);
      return input;
    });
    if(cells.size){
      const grid=document.createElement('div');
      grid.className='diagram-editor-grid';
      grid.append(...cells.values());
      fields.append(grid);
    }
    appendObjectPreview(fields,specs,inputs);
    fieldInputs=inputs;
  }
  function edit(record=null,command=newCommands[0],initial){
    if(!preamble)return;
    selected=record;
    form.hidden=false;
    setChoices(record?command:null);
    picker.value=command;
    picker.disabled=Boolean(record);
    remove.hidden=!record||record.readOnly||descriptor.id==='label-manager';
    referenceCount.hidden=record?.references===undefined;
    referenceCount.textContent=record?.references===undefined?'':t('本文件中的引用：','References in this file: ')+record.references;
    apply.textContent=!record&&packages?t('启用宏包','Enable package'):t('应用','Apply');
    apply.hidden=Boolean(record?.readOnly);
    sourceButton.hidden=!record;
    const source=form.elements.source;
    source.closest('label').hidden=!record?.readOnly;
    source.value=record?.source??'';
    fields.hidden=Boolean(record?.readOnly);
    renderFields(command,initial);
    report();
    renderList();
    fields.querySelector('input,textarea')?.focus();
  }
  function write(deleting=false){
    try{
      const change=declarationEdit(preamble,descriptor,{record:selected,command:picker.value,
        values:fieldInputs.map((input,index)=>{
          const old=selected?.fields[index],value=input.value;
          if(old&&value===old.value.replace(/\r\n|\r/g,'\n'))return old.value;
          return value.replaceAll('\n',eolAt(preamble,old?.from));
        }),remove:deleting});
      const draft=context.text.slice(0,change.from)+change.insert+context.text.slice(change.to);
      const parsed=parseDocument(draft);
      const editsBody=Boolean(descriptor.documentWide&&change.to>parseDocument(context.text).start.length);
      if(!parsed?.end||draft!==context.text&&!commit(context,{draft,change,preamble:parsed.start},editsBody))throw new Error('stale');
      scan();
      const position=selected?.from??change.from;
      const item=deleting?null:records.find(item=>item.from===position&&item.command===picker.value);
      if(item)edit(item,item.command);
      else{form.hidden=true;selected=null;renderList();add.focus();}
    }catch(error){
      const messages={
        name:t('请输入有效的 TeX 命令名','Enter a valid TeX command name'),
        group:t('请检查花括号、方括号及字段顺序','Check braces, brackets, and field order'),
        stale:t('文档已更改，请重新打开管理器','The document changed. Reopen the manager to continue.'),
        document:t('请先打开完整的 TeX 文档','Open a complete TeX document'),
        label:t('请选择未使用的标签键，且原键须唯一','Choose an unused label key. The original key must be unique.'),
        package:t('该宏包已在文档中声明','This package is already declared in the document'),
      };
      report(messages[error.message]??error.message);
    }
  }
  find('[data-source]').onclick=()=>{
    dialog.close();
    openSource(context,selected.from,selected.to);
  };
  search.oninput=renderList;
  picker.onchange=()=>{renderFields(picker.value);report();};
  add.onclick=()=>edit();
  remove.onclick=()=>write(true);
  form.onsubmit=event=>{event.preventDefault();write();};
  function show(){
    if(dialog.open)return;
    dialog.lang=getLanguage();
    localize(dialog);
    search.value='';
    selected=null;
    form.hidden=true;
    scan();
    renderList();
    dialog.showModal();
    find('.module-body').scrollTop=0;
    find('.module-list').scrollTop=0;
  }
  return {id,labels,icon:glyph,show};
}