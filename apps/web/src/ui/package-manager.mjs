import {staticMacroCommands} from '../../latex/environment-definitions.mjs';
import {extensionPresets,extensionSettings} from '../../latex/package-extension.mjs';
import {packageCatalog} from '../../latex/document-modules.mjs';
import {documentModule} from '../../latex/module-document.mjs';
import {packageDeclarations} from '../../latex/packages.mjs';
import {removePackageFromList} from '../../latex/module-options.mjs';
import {optionEditor} from './module-option-editor.mjs';
import {actions,bar,button,choiceRow,columns,element,empty,group,input,local,search,split,status,submit,workspace} from './module-controls.mjs';
import {t} from './i18n.mjs';

const id='package-manager';
const information=new Map(packageCatalog.map(item=>[item.name,item.label]));
const presets={
  ...extensionPresets,
  geometry:[
    ['a4paper',['A4 纸张','A4 paper']],
    ['landscape',['横向','Landscape']],
    ['margin',['统一页边距','Uniform margins'],'2cm'],
    ['includeheadfoot',['页边距含页眉页脚','Include header and footer']],
  ],
  biblatex:[['backend',['文献后端','Backend'],'biber'],['style',['文献样式','Bibliography style'],'numeric'],['sorting',['排序','Sorting'],'none']],
  xcolor:[['table',['表格颜色','Table colors']],['dvipsnames',['扩展色名','Extended color names']]],
  hyperref:[['hidelinks',['隐藏链接边框','Hide link borders']],['colorlinks',['着色链接','Color links'],'true']],
  amsmath:[['fleqn',['公式左对齐','Left-aligned equations']],['leqno',['左侧编号','Equation numbers on the left']]],
};

function uses(session){
  const loads=new Map();
  for(const item of packageDeclarations(session.preamble)){
    if(!loads.has(item.from))loads.set(item.from,[]);
    loads.get(item.from).push(item);
  }
  return session.records(id).flatMap(record=>{
    const found=loads.get(record.from)??record.label.split(',').map(item=>({name:item.trim()}));
    return found.map(item=>({name:item.name,record,reason:item.reason,shared:found.filter(other=>other!==item).map(other=>other.name)}));
  });
}

function setupFields(session,name,load){
  if(load.command==='PassOptionsToPackage'||!Object.hasOwn(extensionSettings,name))return [];
  const owners=staticMacroCommands(session.preamble);
  const rows=session.records('package-setup').filter(row=>row.from>=load.to&&
    extensionSettings[name].includes(row.command)&&owners.get(row.command)?.package===name);
  return rows.map(row=>{
    // Absent optional fields stay absent, including before a later group.
    const fields=row.fields.map(field=>field.missing?null:input(field.label,field.value,{code:true,lines:2}));
    const jump=button(['查看声明','Go to declaration'],()=>session.jump(row.from,row.to),{glyph:'code',quiet:true});
    const root=group('\\'+row.command,...fields.filter(Boolean).map(field=>field.root),jump);
    return {root,change:()=>session.change('package-setup',row,fields.map(field=>field?.control.value??''))};
  });
}

export function installPackageManager(bridge){
  return workspace(id,['宏包','Packages'],'template',(view,dialog)=>{
    const session=documentModule(bridge,dialog);
    if(!session.full){
      view.append(empty(['打开主 TeX 文档以管理宏包。','Open the main TeX file to manage packages.']));
      return;
    }
    const side=element('aside','package-loads'),detail=element('section','package-detail');
    const list=element('div','module-choice-list');
    let rows=uses(session),selected=null,query='',adding=false;
    const filter=search(['搜索已声明的宏包','Find loaded packages'],value=>{query=value;renderLoads();});
    const add=button(['加载宏包','Load package'],()=>openCatalog(),{glyph:'add',primary:true});
    view.append(bar(filter,add),split(side,detail));
    side.append(element('h3','module-side-title',['导言区加载顺序','Preamble load order']),list);
    function renderLoads(){
      list.replaceChildren();
      const filtered=rows.filter(item=>item.name.toLowerCase().includes(query));
      for(const item of filtered){
        const {record}=item;
        const note=record.readOnly?t('由源码控制','Source controlled'):
          record.command==='PassOptionsToPackage'?t('预传递选项','Forwarded options'):
            information.has(item.name)?local(information.get(item.name)):'';
        list.append(choiceRow(item.name,note,()=>showLoad(item),{active:item===selected}));
      }
      if(!filtered.length)list.append(empty(query?['没有匹配的宏包。','No matching packages.']:['本文件未声明宏包。','No packages declared in this file.']));
    }
    function showLoad(item){
      adding=false;
      selected=item;
      renderLoads();
      detail.replaceChildren();
      if(!item){
        detail.append(empty(['选择宏包以查看加载选项。','Select a package to view its options.']));
        return;
      }
      const {record,name,shared}=item;
      const heading=element('h3','module-record-name',name);
      const jump=button(['查看加载位置','Go to declaration'],()=>session.jump(record.from,record.to),{glyph:'code',quiet:true});
      detail.append(bar(heading,jump));
      if(record.readOnly){
        detail.append(element('pre','module-source-preview',record.source));
        return;
      }
      if(shared.length)detail.append(element('p','module-note',t('共用选项：','Options also apply to ')+shared.join(', ')));
      const form=element('form','module-form'),feedback=status();
      const editor=optionEditor(record.fields[0].value,['加载选项','Load options'],{choices:presets[name]??[]});
      const settings=setupFields(session,name,record);
      const drop=button(['移除此宏包','Remove package'],()=>{
        try{
          const rest=removePackageFromList(record.fields[1].value,name);
          session.apply(session.change(id,record,rest===null?null:[record.fields[0].value,rest]));
          rows=uses(session);
          showLoad(rows.find(candidate=>candidate.record.from===record.from)??rows[0]);
        }catch(error){feedback.show(error);}
      },{glyph:'delete',quiet:true});
      form.append(group(record.command==='PassOptionsToPackage'?['预传递给宏包的选项','Options passed before load']:['宏包选项','Load options'],editor.root),...settings.map(item=>item.root),feedback.node,
        actions(drop,button(['应用选项','Apply options'],null,{type:'submit',primary:true})));
      detail.append(form);
      submit(form,feedback,()=>{
        session.apply(session.change(id,record,[editor.read(),record.fields[1].value]),...settings.map(item=>item.change()));
        rows=uses(session);
        showLoad(rows.find(candidate=>candidate.record.from===record.from&&candidate.name===name)??rows[0]);
      });
    }
    function openCatalog(){
      adding=true;
      selected=null;
      renderLoads();
      const form=element('form','module-form package-catalog');
      const catalog=element('div','module-catalog-options');
      const name=input(['宏包名','Package name'],'',{code:true,required:true,placeholder:'geometry'});
      const enabled=new Set(rows.filter(item=>item.record.command!=='PassOptionsToPackage').map(item=>item.name));
      const categories=[...new Map(packageCatalog.map(item=>[item.label[1],item.label])).entries()];
      const category=input(['分类','Category'],'',{options:[['',['所有分类','All categories']],...categories]});
      const feedback=status(),slot=element('div');
      let options=optionEditor('', ['加载选项','Load options']);
      function choose(item){
        name.control.value=item.name;
        setOptions();
        draw();
        slot.querySelector('input,button')?.focus();
      }
      function setOptions(){
        const old=options.read();
        options=optionEditor(old,['加载选项','Load options'],{choices:presets[name.control.value.trim()]??[]});
        slot.replaceChildren(group(['加载选项','Load options'],options.root));
      }
      function draw(){
        const query=name.control.value.trim().toLowerCase();
        catalog.replaceChildren(...packageCatalog.filter(item=>!enabled.has(item.name)&&
          (!category.control.value||item.label[1]===category.control.value)&&item.name.toLowerCase().includes(query))
          .slice(0,query?16:12).map(item=>button(item.name,()=>choose(item),{quiet:true})));
      }
      name.control.oninput=draw;
      name.control.onchange=()=>{
        try{setOptions();}catch(error){feedback.show(error);}
      };
      category.control.onchange=draw;
      form.append(element('h3','module-record-name',['加载到导言区','Load into the preamble']),
        columns(name.root,category.root),catalog,slot,feedback.node,
        actions(button(['取消','Cancel'],()=>showLoad(rows[0]),{quiet:true}),
          button(['加载所选宏包','Load selected package'],null,{type:'submit',primary:true})));
      submit(form,feedback,()=>{
        if(!adding)return;
        const packageName=name.control.value.trim();
        if(!/^[A-Za-z0-9_.-]+$/.test(packageName))throw new Error('name');
        if(enabled.has(packageName))throw new Error('package');
        session.apply(session.change(id,null,[options.read(),packageName],'usepackage'));
        rows=uses(session);
        showLoad(rows.find(candidate=>candidate.name===packageName&&candidate.record.command==='usepackage'));
      });
      setOptions();
      draw();
      detail.replaceChildren(form);
      name.control.focus();
    }
    showLoad(rows[0]);
  });
}
