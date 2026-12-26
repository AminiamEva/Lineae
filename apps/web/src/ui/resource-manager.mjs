import {documentModule} from '../../latex/module-document.mjs';
import {projectPath} from '../project/paths.mjs';
import {graphicsReferenceConfiguration,resolveGraphicsReference} from '../project/reference-paths.mjs';
import {actions,bar,button,choiceRow,disclosure,element,empty,group,input,search,split,status,submit,workspace} from './module-controls.mjs';
import {t} from './i18n.mjs';

const id='resource-manager';
const kinds={
  includegraphics:['image',['图片','Images'],'image'],
  includesvg:['svg',['矢量图','SVG graphics'],'image'],
  includeinkscape:['svg',['矢量图','SVG graphics'],'image'],
  subfile:['tex',['子文档','Subdocuments'],'sourceFile'],
  subfileinclude:['tex',['子文档','Subdocuments'],'sourceFile'],
  loadglsentries:['tex',['子文档','Subdocuments'],'sourceFile'],
  ...Object.fromEntries(['VerbatimInput','BVerbatimInput','LVerbatimInput','verbatiminput']
    .map(command=>[command,['code',['外部代码','External code'],'code']])),
  includepdf:['pdf',['外部 PDF','External PDFs'],'sourceFile'],
  input:['tex',['子文档','Subdocuments'],'sourceFile'],
  include:['tex',['子文档','Subdocuments'],'sourceFile'],
  addbibresource:['bib',['文献文件','Bibliographies'],'citation'],
  inputminted:['code',['外部代码','External code'],'code'],
  lstinputlisting:['code',['外部代码','External code'],'code'],
};
function fileDirectory(path){return path.slice(0,Math.max(0,path.lastIndexOf('/')));}
function relative(path,directory){
  if(!directory)return path;
  const file=path.split('/'),base=directory.split('/');
  while(file[0]&&base[0]===file[0]){file.shift();base.shift();}
  return '../'.repeat(base.length)+file.join('/');
}
function fileUses(session){
  const sources=new Map(),settings=[];
  for(const record of session.records(id)){
    const type=kinds[record.command];
    if(!type){settings.push(record);continue;}
    const field=record.fields.at(-1),path=field.value.trim();
    if(!path||/[\\{}%#]/.test(path))continue;
    const key=type[0]+'\0'+path;
    const item=sources.get(key)??{path,type,key,records:[]};
    item.records.push(record);
    sources.set(key,item);
  }
  return {sources,settings};
}
function resolveFile(item,session,available,configuration){
  if(!available.size)return null;
  if(item.type[0]==='image'){
    const result=resolveGraphicsReference(item.path,{ownerPath:session.filename,config:configuration,assets:available});
    return result.status==='resolved'?result.path:null;
  }
  try{
    const extension={tex:'.tex',pdf:'.pdf',svg:'.svg'}[item.type[0]];
    const target=projectPath(item.path,fileDirectory(session.filename));
    if(available.has(target))return target;
    return extension&&available.has(target+extension)?target+extension:null;
  }catch{return null;}
}

export function installResourceManager(bridge){
  return workspace(id,['资源路径','Resource Links'],'folderOpen',(view,dialog)=>{
    const session=documentModule(bridge,dialog);
    if(!session.editable){
      view.append(empty(['打开 TeX 文档以查看资源路径。','Open a TeX file to inspect its resource links.']));
      return;
    }
    const side=element('aside'),detail=element('section','resource-detail'),list=element('div','module-choice-list');
    const assetMap=new Map(session.assets.map(path=>[path,true]));
    let data=fileUses(session),query='',active,config=graphicsReferenceConfiguration(session.text,{ownerPath:session.filename});
    const find=search(['搜索资源路径','Find a resource path'],value=>{query=value;draw();});
    const kindsFilter=input(['类型','Type'],'',{options:[['',['全部资源','All resources']],
      ...new Map(Object.values(kinds).map(([key,label])=>[key,label]))]});
    kindsFilter.control.onchange=draw;
    const settings=button(['搜索路径','Search paths'],()=>openSettings(),{glyph:'settings',quiet:true});
    settings.hidden=!data.settings.length;
    side.append(list);
    view.append(bar(find,kindsFilter.root,settings),split(side,detail));
    function draw(){
      const entries=[...data.sources.values()].filter(item=>item.path.toLowerCase().includes(query)&&
        (!kindsFilter.control.value||item.type[0]===kindsFilter.control.value));
      list.replaceChildren(...entries.map(item=>choiceRow(item.path,
        t(item.records.length+' 处使用',item.records.length+(item.records.length===1?' use':' uses')),
        ()=>select(item.key),{active:active===item.key,glyph:item.type[2]})));
      if(!entries.length)list.append(empty(['没有符合条件的资源路径。','No resource links match this view.']));
    }
    function select(key){
      active=key;
      draw();
      detail.replaceChildren();
      const item=data.sources.get(key);
      if(!item){
        detail.append(empty(['选择路径以定位引用或替换文件。','Select a path to find its uses or replace the file.']));
        return;
      }
      const known=resolveFile(item,session,assetMap,config);
      detail.append(element('h3','module-record-name',item.path));
      if(known&&known!==item.path)detail.append(element('p','module-note',known));
      if(assetMap.size&&!known)detail.append(element('p','module-note',['已关联的文件中没有此路径。','This path was not found among attached files.']));
      const list=element('div','module-occurrences');
      list.append(element('h4','',['使用位置','Used at']));
      const form=element('form','module-form');
      const current=input(['使用位置','Replace in'],String(item.records[0].from),{options:[
        ...item.records.map(record=>{
          const {line}=session.location(record.from);
          return [String(record.from),t('第 '+line+' 行','Line '+line)+' · \\'+record.command];
        }),
        ...(item.records.length>1?[['all',['此文件的全部使用位置','All uses in this file']]]:[]),
      ]});
      for(const record of item.records){
        const location=session.location(record.from);
        list.append(choiceRow(t('第 '+location.line+' 行','Line '+location.line)+' · \\'+record.command,location.excerpt,
          ()=>session.jump(record.from,record.to),{glyph:'sourceFile'}));
      }
      const path=input(['替换为','Replace with'],item.path,{required:true,code:true});
      if(assetMap.size){
        const names=element('datalist');
        names.id='module-attached-resource-paths';
        names.append(...[...assetMap.keys()].map(name=>new Option(relative(name,fileDirectory(session.filename)))));
        path.control.setAttribute('list',names.id);
        path.root.append(names);
      }
      const feedback=status();
      form.append(group(['替换文件','Replace file'],path.root,current.root),feedback.node,
        actions(button(['替换路径','Replace path'],null,{type:'submit',primary:true})));
      submit(form,feedback,()=>{
        const target=path.control.value.trim();
        if(/[{}%#]/.test(target))throw new Error('path');
        try{projectPath(target,fileDirectory(session.filename));}catch{throw new Error('path');}
        const records=current.control.value==='all'?item.records:item.records.filter(record=>String(record.from)===current.control.value);
        session.apply(...records.map(record=>session.change(id,record,record.fields.map((field,index)=>
          index===record.fields.length-1?field.value.replace(item.path,()=>target):field.value))));
        data=fileUses(session);
        config=graphicsReferenceConfiguration(session.text,{ownerPath:session.filename});
        select(item.type[0]+'\0'+target);
      });
      detail.append(form,list);
    }
    function openSettings(){
      active=null;
      draw();
      detail.replaceChildren(element('h3','',['资源搜索路径','Resource search paths']));
      for(const record of data.settings){
        const form=element('form','module-form'),feedback=status();
        const field=record.fields[0];
        const value=input(field.label,field.value,{lines:2,code:true});
        form.append(value.root,feedback.node,actions(
          button(['在源码中定位','Go to source'],()=>session.jump(record.from,record.to),{glyph:'code',quiet:true}),
          button(['应用路径设置','Apply search settings'],null,{type:'submit',primary:true})));
        submit(form,feedback,()=>{
          session.apply(session.change(id,record,[value.control.value]));
          data=fileUses(session);
          config=graphicsReferenceConfiguration(session.text,{ownerPath:session.filename});
          openSettings();
        });
        detail.append(disclosure('\\'+record.command,form));
      }
    }
    select(data.sources.keys().next().value);
  });
}
