import {parseDocument} from '../../latex/document.mjs';
import {parseEnvironmentDefinitions} from '../../latex/environment-definitions.mjs';
import {updateCustomCommand} from '../../latex/custom-commands.mjs';
import {icon} from '../editor/icons.js';
import {getLanguage,localize,t} from './i18n.mjs';
import {createModuleWindow} from './module-window.mjs';

export function installCustomCommands({read,commit}) {
  const labels=['自定义命令','Custom Commands'];
  const dialog=createModuleWindow('custom-commands',labels,'code');
  dialog.insertAdjacentHTML('beforeend',`
    <div class="module-tools" data-ui-search="compact">
      <label data-ui-control="search"><input type="search" autofocus
        data-zh-title="搜索命令" data-en-title="Search commands"
        data-zh-placeholder="搜索命令" data-en-placeholder="Search commands"></label>
      <button type="button" data-new data-ui-control="button" data-zh="新增命令" data-en="New command"></button>
    </div>
    <div class="module-body" data-ui-control="scrollbar">
      <div class="module-list" data-ui-control="scrollbar">
        <div class="module-row module-columns" aria-hidden="true">
          <span data-zh="命令" data-en="Command"></span>
          <span data-zh="参数" data-en="Args"></span>
          <span data-zh="替换内容" data-en="Replacement"></span>
        </div>
        <div class="module-rows"></div>
      </div>
      <div class="module-detail" data-ui-control="scrollbar">
        <p class="module-prompt" data-zh="选择要编辑的命令" data-en="Select a command to edit"></p>
        <form class="module-form" hidden>
          <h3></h3>
          <label><span data-zh="命令名" data-en="Command name"></span>
            <input data-ui-control="field" name="command" pattern="[A-Za-z]+" spellcheck="false" required></label>
          <div class="module-options">
            <label><span data-zh="类型" data-en="Type"></span>
              <select data-ui-control="select" name="kind">
                <option value="command" data-zh="命令" data-en="Command"></option>
                <option value="operator" data-zh="数学运算符" data-en="Math operator"></option>
              </select></label>
            <label><span data-zh="参数个数" data-en="Arguments"></span>
              <input data-ui-control="field" name="arity" type="number" min="0" max="9" required></label>
          </div>
          <label data-signature hidden><span data-zh="参数签名" data-en="Argument signature"></span>
            <input name="signature" data-ui-control="field" spellcheck="false"></label>
          <div class="macro-default" hidden>
            <label><input name="hasDefault" type="checkbox"> <span data-zh="可选的首个参数" data-en="Optional first argument"></span></label>
            <label><span data-zh="默认值" data-en="Default value"></span>
              <input name="defaultArg" data-ui-control="field" spellcheck="false"></label>
          </div>
          <label><span data-zh="替换内容" data-en="Replacement"></span>
            <textarea data-ui-control="field" name="body" spellcheck="false"></textarea></label>
          <p class="module-status" role="status" hidden></p>
          <div class="module-actions">
            <button type="button" data-remove data-ui-control="button" data-zh="删除命令" data-en="Remove command"></button>
            <button type="submit" data-ui-control="button" data-ui-primary data-zh="应用" data-en="Apply"></button>
          </div>
        </form>
      </div>
    </div>`);
  document.body.append(dialog);

  const find=selector=>dialog.querySelector(selector);
  const search=find('[type=search]'),add=find('[data-new]');
  const rows=find('.module-rows'),prompt=find('.module-prompt'),form=find('form'),formHeading=find('h3');
  const {command:name,kind,arity,body,signature,hasDefault,defaultArg}=form.elements;
  const remove=find('[data-remove]'),status=find('[role=status]');
  search.before(icon('sourceFind'));

  let context,records,selected=null;
  function report(message=''){
    status.textContent=message;
    status.hidden=!message;
  }
  function scan(){
    context=read();
    const doc=parseDocument(context.text);
    records=doc?.end?parseEnvironmentDefinitions(doc.start).commandDeclarations:[];
    add.disabled=!doc?.end;
  }
  function renderList(){
    const query=search.value.toLowerCase().trim().replace(/^\\/,'');
    rows.replaceChildren();
    const matches=records.filter(record=>record.name.toLowerCase().includes(query)||record.body.toLowerCase().includes(query));
    if(!matches.length){
      const empty=document.createElement('p');
      empty.textContent=add.disabled?t('请先打开完整的 TeX 文档','Open a TeX document to manage its commands')
        :query?t('没有匹配的命令','No matching commands'):t('此文档尚无自定义命令','No custom commands in this document');
      rows.append(empty);
    }
    for(const record of matches){
      const button=document.createElement('button');
      button.type='button';
      button.className='module-row';
      button.setAttribute('aria-pressed',String(record===selected));
      const command=document.createElement('code'),args=document.createElement('span'),preview=document.createElement('code');
      command.textContent=command.title='\\'+record.name;
      args.textContent=record.operator?'—':record.arity[0]??'0';
      preview.textContent=record.body;
      args.setAttribute('aria-hidden','true');
      preview.setAttribute('aria-hidden','true');
      button.append(command,args,preview);
      button.onclick=()=>edit(record,true);
      rows.append(button);
    }
  }
  function toggleArity(){
    const signed=selected?.signature!==undefined;
    arity.disabled=signed||kind.value==='operator';
    arity.closest('label').hidden=arity.disabled;
    signature.closest('label').hidden=!signed;
    signature.readOnly=selected?.signatureFrom===undefined||selected.slots===null;
    const optional=form.querySelector('.macro-default');
    optional.hidden=arity.disabled||!Number(arity.value);
    defaultArg.closest('label').hidden=!hasDefault.checked;
  }
  function hideEditor(){
    selected=null;
    form.hidden=true;
    prompt.hidden=!records.length;
    renderList();
  }
  function edit(record,focus=false){
    selected=record;
    prompt.hidden=true;
    form.hidden=false;
    formHeading.textContent=record?t('编辑命令','Edit command'):t('新增命令','New command');
    name.value=record?.name??'';
    name.readOnly=Boolean(record);
    kind.disabled=Boolean(record);
    kind.value=record?.operator?'operator':'command';
    arity.value=record?.arity[0]??'0';
    body.value=record?.body??'';
    body.readOnly=record?.slots===null;
    signature.value=record?.signature??'';
    hasDefault.checked=record?.arity.length>1;
    defaultArg.value=record?.arity[1]??'';
    form.querySelector('[type=submit]').disabled=body.readOnly;
    remove.hidden=!record;
    toggleArity();
    report();
    renderList();
    if(focus)(record?body:name).focus();
  }
  function write(deleting=false){
    try {
      const change=updateCustomCommand(context.text,{record:selected,name:name.value,args:arity.value,
        body:body.value,operator:kind.value==='operator',remove:deleting,
        defaultArg:arity.disabled?undefined:hasDefault.checked&&Number(arity.value)?defaultArg.value:null,
        signature:signature.readOnly?undefined:signature.value});
      const draft=context.text.slice(0,change.from)+change.insert+context.text.slice(change.to);
      const nextName=selected?.name??name.value;
      if(draft!==context.text && !commit(context,{draft,change,preamble:parseDocument(draft).start}))
        throw new Error('stale');
      scan();
      const next=deleting?null:records.find(record=>record.name===nextName&&record.from===selected?.from)
        ??records.find(record=>record.name===nextName);
      if(next)edit(next);
      else{hideEditor();add.focus();}
    } catch(error){
      const message={
        document:t('需要完整的 TeX 文档','A complete TeX document is required'),
        stale:t('文档已更改，请重新打开命令管理器','The document changed. Reopen Custom Commands to continue.'),
        name:t('请选择未使用的英文字母命令名','Choose an unused command name made of letters'),
        arguments:t('请核对命令的参数个数','Check the number of arguments'),
        replacement:t('请检查替换内容的花括号和参数','Check braces and argument references in the replacement'),
      }[error.message];
      report(message??error.message);
    }
  }

  search.oninput=renderList;
  add.onclick=()=>edit(null,true);
  kind.onchange=toggleArity;
  arity.oninput=toggleArity;
  hasDefault.onchange=toggleArity;
  form.onsubmit=event=>{event.preventDefault();write();};
  remove.onclick=()=>write(true);

  function show(){
    if(dialog.open)return;
    dialog.lang=getLanguage();
    localize(dialog);
    search.value='';
    scan();
    hideEditor();
    dialog.showModal();
    find('.module-body').scrollTop=0;
    find('.module-list').scrollTop=0;
  }
  return {id:dialog.id,labels,icon:'code',show};
}
