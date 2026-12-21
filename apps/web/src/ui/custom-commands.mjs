import {parseDocument} from '../../latex/document.mjs';
import {parseEnvironmentDefinitions} from '../../latex/environment-definitions.mjs';
import {updateCustomCommand} from '../../latex/custom-commands.mjs';
import {t} from './i18n.mjs';

export function customCommandsModule({read,commit}) {
  return {
    id:'custom-commands', label:()=>t('自定义命令','Custom Commands'), icon:'code',
    render(host) {
      host.innerHTML='<h2></h2><div class="command-manager-tools"><input type="search"><button type="button"></button></div>'+
        '<div class="command-manager-body"><div class="command-manager-list"></div>'+
        '<form class="command-manager-form" hidden>'+
        '<label><span></span><input data-ui-control="field" name="command" pattern="[A-Za-z]+" required></label>'+
        '<label><span></span><select name="kind"><option value="command"></option><option value="operator"></option></select></label>'+
        '<label><span></span><input data-ui-control="field" name="arity" type="number" min="0" max="9" required></label>'+
        '<label><span></span><textarea data-ui-control="field" name="body" spellcheck="false"></textarea></label>'+
        '<div class="command-manager-actions"><button type="submit"></button><button type="button" data-remove></button></div>'+
        '<p class="command-manager-status" role="status" hidden></p></form></div>';
      const find=selector=>host.querySelector(selector);
      const heading=find('h2'),search=find('[type=search]'),add=find('.command-manager-tools button'),list=find('.command-manager-list');
      const form=find('form'),name=form.elements.command,kind=form.elements.kind,arity=form.elements.arity,body=form.elements.body;
      const apply=find('[type=submit]'),remove=find('[data-remove]'),status=find('[role=status]');
      heading.textContent=t('自定义命令','Custom Commands');
      search.placeholder=t('搜索命令','Search commands');
      search.setAttribute('aria-label',search.placeholder);
      add.textContent=t('新增命令','New command');
      name.previousElementSibling.textContent=t('命令名','Command name');
      kind.previousElementSibling.textContent=t('类型','Type');
      kind.options[0].textContent=t('命令','Command');
      kind.options[1].textContent=t('数学运算符','Math operator');
      arity.previousElementSibling.textContent=t('参数个数','Arguments');
      body.previousElementSibling.textContent=t('替换内容','Replacement');
      apply.textContent=t('应用','Apply');
      remove.textContent=t('删除命令','Remove command');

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
        const q=search.value.toLowerCase().trim().replace(/^\\/,'');
        list.replaceChildren();
        const matches=records.filter(record=>record.name.toLowerCase().includes(q)||record.body.toLowerCase().includes(q));
        if(!matches.length){
          const empty=document.createElement('p');
          empty.className='command-manager-empty';
          empty.textContent=add.disabled?t('请先打开完整的 TeX 文档','Open a TeX document to manage its commands')
            :q?t('没有匹配的命令','No matching commands'):t('此文档尚无自定义命令','No custom commands in this document');
          list.append(empty);
        }
        for(const record of matches){
          const button=document.createElement('button');
          button.type='button';
          button.setAttribute('aria-pressed',String(record===selected));
          const command=document.createElement('code'),description=document.createElement('small');
          command.textContent='\\'+record.name;
          description.textContent=record.operator?t('运算符','Operator'):
            record.arity[0]?record.arity[0]+' '+t('参数','args'):'';
          button.append(command,description);
          button.onclick=()=>edit(record,true);
          list.append(button);
        }
      }
      function toggleArity(){arity.closest('label').hidden=kind.value==='operator';arity.disabled=kind.value==='operator';}
      function edit(record,focus=false){
        selected=record;
        form.hidden=false;
        name.value=record?.name??'';
        name.readOnly=Boolean(record);
        kind.disabled=Boolean(record);
        kind.value=record?.operator?'operator':'command';
        arity.value=record?.arity[0]??'0';
        body.value=record?.body??'';
        remove.hidden=!record;
        toggleArity();
        report();
        renderList();
        if(focus)(record?body:name).focus();
      }
      function write(deleting=false){
        try {
          const change=updateCustomCommand(context.text,{record:selected,name:name.value,args:arity.value,
            body:body.value,operator:kind.value==='operator',remove:deleting});
          const draft=context.text.slice(0,change.from)+change.insert+context.text.slice(change.to);
          const nextName=selected?.name??name.value;
          if(draft!==context.text && !commit(context,{draft,change,preamble:parseDocument(draft).start}))
            throw new Error('stale');
          scan();
          const next=deleting?null:records.find(record=>record.name===nextName&&record.from===selected?.from)
            ??records.find(record=>record.name===nextName);
          if(next)edit(next);
          else{selected=null;form.hidden=true;renderList();add.focus();}
        } catch(error){
          const message={
            document:t('需要完整的 TeX 文档','A complete TeX document is required'),
            stale:t('文档已更改，请重新进入此页','The document changed. Reopen this page to continue.'),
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
      form.onsubmit=event=>{event.preventDefault();write();};
      remove.onclick=()=>write(true);
      scan();
      renderList();
    },
  };
}
