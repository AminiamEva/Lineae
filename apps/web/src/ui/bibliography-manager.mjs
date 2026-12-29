import {editBibitem} from '../../latex/inline-bibliography.mjs';
import {createCitationLibrary} from '../editor/citation-library.js';
import {actions,bar,button,confirmModuleChange,choiceRow,columns,disclosure,element,empty,group,input,local,search,split,status,submit,workspace} from './module-controls.mjs';
import {t} from './i18n.mjs';

const id='bibliography-manager';
const entryTypes=[
  ['article',['期刊文章','Journal article']],['book',['图书','Book']],['incollection',['书中章节','Book chapter']],
  ['inproceedings',['会议论文','Conference paper']],['thesis',['学位论文','Thesis']],['online',['网页','Online source']],
  ['misc',['其他','Other']],
];
const otherTypes=[
  ['inbook',['书中部分','Part of a book']],['phdthesis',['博士论文','Doctoral thesis']],['mastersthesis',['硕士论文','Master’s thesis']],
  ['report',['报告','Report']],['techreport',['技术报告','Technical report']],['manual',['手册','Manual']],
  ['proceedings',['会议论文集','Proceedings']],['unpublished',['未发表','Unpublished']],
];
const publication={
  article:['journaltitle','volume','number','pages'],
  book:['publisher','location','edition','isbn'],
  inbook:['booktitle','editor','publisher','pages'],
  incollection:['booktitle','editor','publisher','pages'],
  inproceedings:['booktitle','eventtitle','publisher','pages'],
  thesis:['institution','type'],
  phdthesis:['school','type'],mastersthesis:['school','type'],
  techreport:['institution','number'],
  manual:['organization','edition'],proceedings:['editor','eventtitle','publisher'],
  report:['institution','number'],
  online:['organization','urldate'],
};
const fieldNames={
  title:['标题','Title'],author:['作者','Authors'],year:['年份','Year'],date:['出版日期','Date'],
  journaltitle:['期刊','Journal'],journal:['期刊','Journal'],volume:['卷','Volume'],number:['期或编号','Issue or number'],
  pages:['页码','Pages'],publisher:['出版社','Publisher'],location:['出版地','Place'],address:['出版地','Place'],
  edition:['版次','Edition'],isbn:['ISBN','ISBN'],issn:['ISSN','ISSN'],booktitle:['书名或论文集','Book or proceedings'],
  editor:['编者','Editors'],eventtitle:['会议','Conference'],institution:['机构','Institution'],school:['学校','School'],
  howpublished:['发布方式','How published'],type:['文献种类','Publication type'],organization:['机构','Organization'],urldate:['访问日期','Access date'],
  doi:['DOI','DOI'],url:['网址','URL'],keywords:['关键词','Keywords'],abstract:['摘要','Abstract'],note:['备注','Note'],
};
const readField=field=>field?.value?.parts?.map(part=>part.value).join(' # ')??'';

export function installBibliographyManager({read,commit,commitInline}){
  return workspace(id,['文献','Bibliography'],'citation',(view,dialog)=>{
    let context=read(),library=createCitationLibrary({registerAssets:false}),selected,query='',usage,loading=false;
    const external=library,inline=new Map();
    function restore(){
      external.restoreState(context.state);
      inline.clear();
      context.inline.forEach((scope,index)=>{
        const id=':tex/'+index;
        if(scope.entries){
          scope.entries.forEach(entry=>entry.file=id);
          inline.set(id,scope);
        }else{
          const bib=createCitationLibrary({registerAssets:false});
          bib.restoreState({sources:[{path:id,name:scope.path,sourceText:scope.sourceText}]});
          inline.set(id,{...scope,bib});
        }
      });
    }
    restore();
    const path=input(['文献文件','Bibliography file'],'',{options:[]}),selection=input(['正文引用','Citations'],'all',{options:[
      ['all',['所有条目','All entries']],['cited',['本文件已引用','Cited in this file']],['unused',['本文件未引用','Uncited in this file']],
    ]});
    const find=search(['搜索标题、作者、键或年份','Find title, author, key, or year'],value=>{query=value;draw();});
    const kind=input(['类型','Type'],'',{options:[['',['所有类型','All types']],...entryTypes]});
    const side=element('aside','bibliography-index'),list=element('div','module-choice-list'),detail=element('section','bibliography-detail');
    const issues=element('div','bibliography-diagnostics'),feedback=status();
    const add=button(['添加文献','Add reference'],()=>chooseType(),{glyph:'add',primary:true});
    const importFiles=button(['打开 .bib','Open .bib'],()=>pick(false),{glyph:'folderOpen',quiet:true});
    const append=button(['合并条目','Import into this file'],()=>pick(true),{glyph:'upload',quiet:true});
    side.append(find,columns(kind.root,selection.root),list,issues);
    view.append(bar(path.root,importFiles,append,add),feedback.node,split(side,detail));
    function refresh(file=path.control.value){
      path.control.replaceChildren(...Array.from(inline,([id,scope])=>new Option(
        scope.path?scope.path+' · filecontents':'thebibliography'+(inline.size>1?' '+(Number(id.split('/')[1])+1):''),id)),
        ...external.sources.map(source=>new Option(source.file,source.file)));
      if(inline.has(file)||external.getSource(file))path.control.value=file;
      const scope=inline.get(path.control.value);
      library=scope?.bib??external;
      kind.root.hidden=append.hidden=Boolean(scope?.entries);
      if(scope?.entries)kind.control.value='';
      const present=Boolean(path.control.value);
      path.control.disabled=!present||loading;
      add.disabled=append.disabled=!present||loading;
      importFiles.hidden=!context.allowImport;
      importFiles.disabled=loading;
      usage=library.diagnostics(context.texSource);
      const known=new Set(external.entries.map(entry=>entry.key));
      for(const source of inline.values())for(const entry of source.entries??source.bib.entries)known.add(entry.key);
      if(usage.citations)usage.citations.missing=usage.citations.missing.filter(item=>!known.has(item.key));
      draw();
    }
    function records(file){
      const entries=inline.get(file)?.entries;
      if(!entries)return library.search(query,{file});
      const needle=query.trim().toLocaleLowerCase();
      return entries.filter(entry=>(entry.key+' '+entry.label+' '+entry.title).toLocaleLowerCase().includes(needle));
    }
    function draw(){
      const cited=new Set(usage?.citations?.cited??[]);
      const entries=records(path.control.value).filter(entry=>
        (!kind.control.value||entry.type.toLowerCase()===kind.control.value)&&
        (selection.control.value==='all'||(selection.control.value==='cited')===cited.has(entry.key)));
      list.replaceChildren(...entries.map(record=>choiceRow(record.title||record.key,
        [record.author,record.year,record.key].filter(Boolean).join(' · '),
        ()=>edit(record),{active:record.sourceIndex===selected?.sourceIndex&&record.file===selected?.file})));
      if(!entries.length)list.append(empty(!path.control.value?['没有打开的 .bib 文件。','No bibliography file is open.']:
        ['没有符合条件的条目。','No references match this view.']));
      const messages=usage?.diagnostics.filter(item=>item.file===path.control.value).map(item=>item.message)??[];
      for(const item of usage?.citations?.missing??[])messages.push(t('找不到引用键 ','Unresolved citation ')+item.key);
      issues.replaceChildren();
      if(messages.length){
        const nodes=messages.map(message=>element('li','',message));
        const ul=element('ul');
        ul.append(...nodes);
        issues.append(disclosure(t('需检查 '+messages.length+' 项',messages.length+' bibliography issues'),ul));
      }
    }
    function chooseType(){
      if(inline.get(path.control.value)?.entries)return edit(null);
      feedback.show();
      detail.replaceChildren(element('h3','',['选择文献类型','Choose a reference type']));
      const chooser=element('div','bibliography-type-chooser');
      for(const [type,label] of entryTypes)chooser.append(button(label,()=>edit(null,type),{quiet:true,glyph:'citation'}));
      detail.append(chooser);
    }
    function edit(record,initial='misc'){
      selected=record;
      draw();
      feedback.show();
      detail.replaceChildren();
      if(record===undefined){
        detail.append(empty(path.control.value?['选择现有文献，或添加条目。','Select a reference or choose Add reference.']:
          ['请先打开文献文件。','Open a bibliography file to edit its references.']));
        return;
      }
      const scope=inline.get(path.control.value);
      if(scope?.entries)return editItem(scope,record);
      const form=element('form','module-form'),existing=new Map((record?.entry.fields??[]).filter(field=>!field.unparsed).map(field=>[field.name,field]));
      const typeOptions=[...entryTypes,...otherTypes];
      const originalType=record?.typeRaw??initial;
      if(!typeOptions.some(([type])=>type===originalType))typeOptions.push([originalType,originalType]);
      typeOptions.push([':custom',['自定义类型','Custom type']]);
      const type=input(['条目类型','Entry type'],originalType,{options:typeOptions});
      const customType=input(['自定义类型','Custom type'],'',{code:true});
      const referenceType=()=>type.control.value===':custom'?customType.control.value.trim():type.control.value;
      const key=input(['引用键','Citation key'],record?.key??'',{code:true,required:true});
      const current=element('div','bibliography-entry-summary');
      current.append(element('h3','module-record-name',record?.title??t('添加文献','Add reference')));
      if(record){
        const linked=usage.citations?.cited?.includes(record.key);
        current.append(element('p','module-note',linked?['本文件已引用此条目','Cited in this file']:record.key));
      }
      detail.append(current,form);
      const panels=element('div','module-stack'),inputs=new Map();
      const customNames=element('div','module-stack');
      const addField=button(['添加其他字段','Add another field'],()=>addCustom(),{glyph:'add',quiet:true});
      form.append(columns(key.root,type.root,customType.root),panels,disclosure(['其他字段','Other fields'],customNames,addField));
      function field(name){
        if(inputs.has(name))return inputs.get(name).root;
        const original=existing.get(name);
        const writable=(record?.entry.fields??[]).filter(item=>item.name===name).length<=1;
        const item=input(fieldNames[name]??(original?.nameRaw??name),readField(original),{lines:['title','abstract','note'].includes(name)?2:0,readOnly:!writable});
        item.original=item.control.value;
        inputs.set(name,item);
        return item.root;
      }
      function arrange(){
        const custom=type.control.value===':custom';
        customType.root.hidden=!(customType.control.required=custom);
        const activeType=referenceType().toLowerCase();
        const main=['title','author',existing.has('date')&&!existing.has('year')?'date':'year'];
        const references=(publication[activeType]??['howpublished']).map(name=>{
          if(name==='journaltitle'&&existing.has('journal')&&!existing.has('journaltitle'))return 'journal';
          if(name==='location'&&existing.has('address')&&!existing.has('location'))return 'address';
          return name;
        });
        const links=['doi','url'];
        panels.replaceChildren(group(['著录信息','Reference'],field(main[0]),columns(...main.slice(1).map(field))),
          group(['出版信息','Publication'],columns(...references.map(field))),
          disclosure(['查找与备注','Links and notes'],columns(...links.map(field)),field('keywords'),field('note')));
        const known=new Set([...main,...references,...links,'keywords','note']);
        for(const [name,item] of inputs){
          if(!known.has(name))customNames.append(item.root);
        }
        for(const [name] of existing)if(!known.has(name))customNames.append(field(name));
        if(existing.has('doi')||existing.has('url'))panels.querySelector('details').open=true;
      }
      const extra=[];
      function addCustom(){
        const name=input(['字段名','Field name'],'',{code:true});
        const value=input(['字段值','Field value'],'',{code:true,lines:2});
        const row=element('div','module-custom-field'),entry={name,value};
        const remove=button(['移除此字段','Remove field'],()=>{
          extra.splice(extra.indexOf(entry),1);
          row.remove();
          addField.focus();
        },{glyph:'delete',iconOnly:true});
        row.append(columns(name.root,value.root),remove);
        customNames.append(row);
        extra.push(entry);
        name.control.focus();
      }
      type.control.onchange=customType.control.onchange=arrange;
      arrange();
      if(record){
        const unsupported=record.entry.fields.filter(field=>field.unparsed);
        if(unsupported.length)form.append(disclosure(['保留的 BibTeX 字段','Preserved BibTeX fields'],
          ...unsupported.map(field=>element('pre','module-source-preview',field.raw))));
      }
      const remove=record?button(['删除条目','Delete entry'],()=>removeEntry(record,form),{glyph:'delete',quiet:true}):null;
      form.append(actions(...(remove?[remove]:[]),button(record?['保存条目','Save reference']:['保存新条目','Add to bibliography'],null,{type:'submit',primary:true})));
      submit(form,feedback,async()=>{
        const newKey=key.control.value.trim(),file=path.control.value,patch=Object.create(null);
        for(const [name,{control,original}] of inputs)if(control.value!==original)patch[name]=control.value;
        const names=new Set(inputs.keys());
        for(const item of extra){
          const name=item.name.control.value.trim().toLowerCase();
          if(!name&&!item.value.control.value)continue;
          if(!/^[a-z][a-z0-9_-]*$/.test(name)||names.has(name))throw new Error('name');
          names.add(name);
          patch[name]=item.value.control.value;
        }
        if(record&&record.key!==newKey&&usage.citations?.cited?.includes(record.key)&&
           !await confirmModuleChange(form,feedback,t('修改后，正文中现有引用仍使用旧键。继续？','Existing in-text citations will still use the old key. Rename the bibliography entry?')))return;
        if(!update(()=>{
          if(!record)return library.addEntry(file,{key:newKey,type:referenceType(),fields:patch});
          const options={occurrence:record.occurrence};
          const result=library.updateEntry(file,record.key,{type:referenceType(),fields:patch},options);
          return !result.ok||newKey===record.key?result:library.renameEntry(file,record.key,newKey,options);
        }))return;
        refresh(file);
        edit(library.search('',{file}).find(item=>item.key===newKey&&(newKey!==record?.key||item.sourceIndex===record.sourceIndex)));
      });
      if(!record)key.control.focus();
    }
    function saveInline(draft){
      if(draft===null)throw new Error(t('请检查文献键和 LaTeX 分组。','Check the citation key and LaTeX groups.'));
      if(!commitInline(context,draft))throw new Error('stale');
      context=read();
      restore();
      refresh();
    }
    function editItem(scope,record){
      const key=input(['引用键','Citation key'],record?.key,{required:true,code:true});
      const label=input(['标签','Label'],record?.label??'',{code:true});
      const title=input(['条目内容','Entry text'],record?.title,{lines:8,code:true,required:true});
      const form=element('form','module-form');
      const save=button(record?['保存条目','Save reference']:['保存新条目','Add to bibliography'],null,{type:'submit',primary:true});
      const apply=fields=>{
        const index=record?.sourceIndex??scope.entries.length;
        saveInline(editBibitem(context.text,scope,index,fields));
        edit(inline.get(path.control.value).entries[index]??records(path.control.value)[0]);
      };
      const remove=button(['删除条目','Delete entry'],async()=>{
        if(!await confirmModuleChange(form,feedback,record.key+'\n'+t('删除文献条目？','Delete this reference?')))return;
        try{apply(null);}catch(error){feedback.show(error);}
      },{glyph:'delete',quiet:true});
      form.append(columns(key.root,label.root),title.root,actions(...(record?[remove]:[]),save));
      detail.append(form);
      submit(form,feedback,async()=>{
        const newKey=key.control.value.trim();
        if(record&&newKey!==record.key&&usage.citations?.cited?.includes(record.key)&&
           !await confirmModuleChange(form,feedback,t('修改后，正文中现有引用仍使用旧键。继续？','Existing in-text citations will still use the old key. Rename the bibliography entry?')))return;
        apply({key:newKey,label:label.control.value,title:title.control.value});
      });
      if(!record)key.control.focus();
    }
    function update(operation,previous=library.exportState()){
      try{
        const result=operation();
        if(!result.ok)throw new Error(result.error.message);
        const scope=inline.get(path.control.value);
        if(scope?.bib===library){
          let text=library.sources[0].sourceText;
          if(text.includes('\\end{filecontents'))throw new Error('invalid');
          if(text&&!/[\n\r]$/.test(text))text+=scope.sourceText.match(/\r\n|\n|\r/)?.[0]??'\n';
          saveInline(context.text.slice(0,scope.from)+text+context.text.slice(scope.to));
          return true;
        }
        if(!commit(context,library.exportState()))throw new Error('stale');
        context=read();
        feedback.show();
        return true;
      }catch(error){
        library.restoreState(previous);
        feedback.show(error);
        return false;
      }
    }
    async function removeEntry(record,form){
      const {file,key,occurrence}=record;
      const intent=library.previewRemove(file,key,{occurrence});
      if(!intent.ok){feedback.show(intent.error.message);return;}
      const impact=(intent.danglingReferences??[]).map(item=>item.entryKey+'.'+item.field);
      if(usage.citations?.cited?.includes(key))impact.push(t('此文件的正文引用','citations in this file'));
      const prompt=impact.length?t('删除后需检查 ', 'Check these uses after deletion: ')+impact.join(', '):
        t('删除文献条目？','Delete this reference?');
      if(!await confirmModuleChange(form,feedback,key+'\n'+prompt))return;
      if(update(()=>library.removeEntry(file,key,{occurrence}))){
        refresh(file);
        edit(library.search('',{file})[0]);
      }
    }
    function pick(entriesOnly){
      const picker=document.createElement('input');
      picker.type='file';
      picker.accept='.bib';
      picker.multiple=!entriesOnly;
      picker.onchange=()=>void importData([...picker.files],entriesOnly);
      picker.click();
    }
    async function importData(files,entriesOnly){
      if(!files.length||loading)return;
      const snapshot=context,target=path.control.value;
      loading=true;
      refresh(target);
      try{
        const incoming=createCitationLibrary({registerAssets:false});
        if(new Set(files.map(file=>file.name)).size!==files.length)throw new Error(t('请选择名称不同的文件。','Choose files with distinct names.'));
        for(const file of files){
          if(!/\.bib$/i.test(file.name))throw new Error(t('请选择 .bib 文件。','Choose a .bib file.'));
          await incoming.addFile(file);
        }
        if(!dialog.open||!path.root.isConnected||snapshot!==context)return;
        if(entriesOnly){
          if(!update(()=>library.importEntries(target,incoming.entriesForImport(files[0].name))))return;
        }else{
          library=external;
          const previous=library.exportState(),sources=incoming.exportState().sources;
          if(sources.some(source=>library.getSource(source.path)))throw new Error(t('已打开同名文件。','A file with that name is already open.'));
          if(!update(()=>{
            library.restoreState({...previous,sources:[...previous.sources,...sources]});
            return {ok:true};
          },previous))return;
          refresh(sources.at(-1).path);
        }
        edit(records(path.control.value)[0]);
      }catch(error){
        if(dialog.open&&path.root.isConnected&&snapshot===context)feedback.show(error);
      }finally{
        loading=false;
        if(dialog.open&&path.root.isConnected)refresh();
      }
    }
    path.control.onchange=()=>{refresh();edit(records(path.control.value)[0]);};
    kind.control.onchange=selection.control.onchange=draw;
    refresh(context.activePath);
    edit(records(path.control.value)[0]);
  });
}
