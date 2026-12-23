import {documentModule} from '../../latex/module-document.mjs';
import {referenceIndex,renameReference} from '../../latex/module-reference-model.mjs';
import {actions,bar,button,choiceRow,element,empty,input,markButton,search,split,status,submit,workspace} from './module-controls.mjs';
import {t} from './i18n.mjs';

function occurrence(session,item){
  const {line,excerpt}=session.location(item.from);
  return choiceRow(t('第 '+line+' 行','Line '+line)+' · \\'+item.command,excerpt,
    ()=>session.jump(item.from,item.to),{glyph:item.kind==='label'?'label':'ref'});
}

export function installReferenceManager(bridge){
  return workspace('label-manager',['交叉引用','Cross-references'],'ref',(view,dialog)=>{
    const session=documentModule(bridge,dialog);
    if(!session.editable){
      view.append(empty(['打开 TeX 文档以查看交叉引用。','Open a TeX file to inspect its cross-references.']));
      return;
    }
    const sidebar=element('aside'),detail=element('section','reference-detail');
    const list=element('div','module-choice-list');
    let index=referenceIndex(session.text),active=null,query='';
    const filter=input(['查看','Show'],'all',{options:[
      ['all',['全部引用键','All keys']],['missing',['本文件未定义','Undefined in this file']],
      ['unused',['未在本文件使用','Unused in this file']],['duplicated',['重复定义','Duplicate definitions']],
    ]});
    const find=search(['搜索引用键','Find a reference key'],value=>{query=value;draw();});
    markButton(find.querySelector('input'),['搜索引用键','Find a reference key']);
    find.querySelector('input').dataset.moduleAutofocus='';
    filter.control.onchange=draw;
    sidebar.append(list);
    view.append(bar(find,filter.root),split(sidebar,detail));
    function draw(){
      const entries=[...index.values()].filter(record=>record.key.toLowerCase().includes(query)&&
        (filter.control.value==='all'||filter.control.value==='missing'&&!record.labels.length||
         filter.control.value==='unused'&&record.labels.length&&!record.references.length||
         filter.control.value==='duplicated'&&record.labels.length>1))
        .sort((a,b)=>a.key.localeCompare(b.key));
      list.replaceChildren();
      for(const record of entries){
        const refs=record.references.length;
        const detail=record.labels.length===0?t('本文件未定义','Undefined in this file'):
          record.labels.length>1?t('重复定义','Duplicate definitions'):t('引用 '+refs+' 处',refs+' '+(refs===1?'reference':'references'));
        list.append(choiceRow(record.key,detail,()=>select(record.key),{active:record.key===active}));
      }
      if(!entries.length)list.append(empty(['没有符合条件的引用键。','No keys match this view.']));
    }
    function select(key){
      active=key;
      draw();
      detail.replaceChildren();
      const record=index.get(key);
      if(!record){
        detail.append(empty(['正文中的标签和引用会出现在这里。','Labels and cross-references in this file appear here.']));
        return;
      }
      detail.append(element('h3','module-record-name',key));
      const targets=element('div','module-occurrences');
      targets.append(element('h4','',['定义位置','Definition']));
      if(!record.labels.length)targets.append(empty(['本文件未定义这个标签。','This key has no definition in this file.']));
      else targets.append(...record.labels.map(item=>occurrence(session,item)));
      detail.append(targets);
      if(record.labels.length===1){
        const form=element('form','module-form reference-rename'),feedback=status();
        const name=input(['标签键','Label key'],record.key,{code:true,required:true});
        form.append(bar(name.root,button(['重命名并更新引用','Rename and update references'],null,{type:'submit',primary:true})),feedback.node);
        submit(form,feedback,()=>{
          const next=name.control.value.trim();
          session.apply(...renameReference(session.text,index,record.key,next));
          index=referenceIndex(session.text);
          select(next);
        });
        detail.append(form);
      }
      const callers=element('div','module-occurrences');
      callers.append(element('h4','',['本文件的引用位置','References in this file']));
      if(record.references.length)callers.append(...record.references.map(item=>occurrence(session,item)));
      else callers.append(empty(['本文件未引用这个标签。','This label is unused in this file.']));
      detail.append(callers);
    }
    select(index.keys().next().value);
  });
}
