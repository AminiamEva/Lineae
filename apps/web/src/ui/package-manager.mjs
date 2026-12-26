import {packageLibraries,packageSettings,packageSwitches,projectPackageOptions,setupTargets} from '../../latex/package-settings.mjs';
import {packageCatalog,packageDefinitions} from '../../latex/document-modules.mjs';
import {staticMacroCommands} from '../../latex/environment-definitions.mjs';
import {extensionPresets,extensionSettings} from '../../latex/package-extension.mjs';
import {documentModule} from '../../latex/module-document.mjs';
import {packageDeclarations} from '../../latex/packages.mjs';
import {canDisableLoad,disabledPackageLoads,removePackageFromList,splitOptionList,togglePackageLoad} from '../../latex/module-options.mjs';
import {optionEditor} from './module-option-editor.mjs';
import {actions,bar,button,choiceRow,columns,disclosure,element,empty,group,input,local,search,split,status,submit,workspace} from './module-controls.mjs';
import {t} from './i18n.mjs';

const id='package-manager';
const information=new Map(packageCatalog.map(item=>[item.name,item.label]));
function loadControls(session,name){
  const source=session.projectStyle(name);
  if(typeof source==='string')return projectPackageOptions(name,source);
  return {
    choices:Object.hasOwn(presets,name)?presets[name]:[],
    switches:Object.hasOwn(packageSwitches,name)?packageSwitches[name]:[],
  };
}
const presets={
  ...extensionPresets,
  accents:[['nonscript',['统一重音字号','Fixed accent size']],['single',['单层重音','Single accent']]],
  nth:[['super',['上标后缀','Superscript suffix']],['negative',['按绝对值选择负数后缀','Use absolute value for negative suffixes']]],
  hyphenat:[['none',['禁用自动断字','Disable automatic hyphenation']],['htt',['等宽字体断字','Hyphenate typewriter text']]],
  amsrefs:[['nobysame',['重复作者姓名','Repeat author names']],['abbrev',['缩写','Abbreviations']],['lite',['精简加载','Lightweight mode']]],
  amsmath:[['fleqn',['公式左对齐','Left-aligned equations']],['cmex10',['固定大型符号字号','Fixed-size large symbols']]],
  graphics:[['demo',['占位图片','Demo graphics']],['hiresbb',['高精度边界框','High-resolution bounding box']]],
  graphicx:[['demo',['占位图片','Demo graphics']],['hiresbb',['高精度边界框','High-resolution bounding box']]],
  placeins:[['section',['按节限制浮动体','Keep floats in their section']],['above',['允许上移','Allow above']],
    ['below',['允许下移','Allow below']],['verbose',['详细日志','Verbose log']]],
  dsfont:[['sans',['无衬线','Sans serif']]],
  upgreek:[['Euler',['欧拉字体','Euler']],['Symbol',['符号字体','Symbol']],['Symbolsmallscale',['较小符号字体','Smaller Symbol']]],
  tensor:[['align',['对齐指标','Align indices']],['text',['正文样式','Text mode']],
    ['nosmash',['保留高度','Keep height']],['nostrut',['省略支撑','Omit strut']]],
  cancel:[['samesize',['目标值同字号','Same-size target']],['smaller',['小号目标值','Smaller target']],
    ['Smaller',['最小目标值','Smallest target']],['makeroom',['预留间距','Reserve space']],
    ['overlap',['允许重叠','Allow overlap']],['thicklines',['粗线','Thick strokes']]],
  enumitem:[['inline',['行内列表','Inline lists']],['shortlabels',['简写标签','Short labels']],['series',['系列编号','Series names'],'override']],
  natbib:[['numbers',['数字编号','Numbers']],['sort&compress',['排序并压缩','Sort and compress']],['super',['上标','Superscript']]],
  cleveref:[['nameinlink',['名称包含在链接内','Link reference names']],['noabbrev',['完整名称','Full names']],['capitalise',['首字母大写','Capitalize']]],
  babel:[['english',['英语','English']],['french',['法语','French']],['ngerman',['德语','German']],['spanish',['西班牙语','Spanish']]],
  ctex:[['heading',['标题格式','Heading styles']],['fontset',['字体集','Font set'],'fandol'],['scheme',['格式方案','Scheme'],'plain']],
  ifsym:[['misc',['常用符号','Miscellaneous']],['electronic',['电子','Electronics']],['alpine',['高山','Alpine']],
    ['geometry',['几何','Geometry']],['clock',['时钟','Clocks']],['weather',['天气','Weather']]],
  hpstatement:[['date',['版本日期','Edition date'],'2021-01-01']],
  mathtext:[['warn',['标记数学中的文本符号','Warn on text symbols in math']]],
  mhchem:[['version',['语法版本','Syntax version'],'4']],
  tcolorbox:[['most',['常用库','Common libraries']],['theorems',['定理','Theorems']],['breakable',['允许分页','Page breaks']]],
  algorithm2e:[['ruled',['上下边线','Ruled']],['vlined',['竖线','Vertical lines']],['linesnumbered',['行号','Line numbers']]],
  geometry:[
    ['a4paper',['A4 纸张','A4 paper']],
    ['landscape',['横向','Landscape']],
    ['margin',['统一页边距','Uniform margins'],'2cm'],
    ['includeheadfoot',['页边距含页眉页脚','Include header and footer']],
  ],
  biblatex:[['backend',['文献后端','Backend'],'biber'],['style',['文献样式','Bibliography style'],'numeric'],['sorting',['排序','Sorting'],'none']],
  xcolor:[['table',['表格颜色','Table colors']],['dvipsnames',['扩展色名','Extended color names']]],
  hyperref:[['hidelinks',['隐藏链接边框','Hide link borders']],['colorlinks',['着色链接','Color links'],'true']],
};

function definitionPanel(session,profile,load){
  const id='package-definitions';
  const {fields,command,examples}=profile;
  const root=group(profile.label),readers=[];
  const existing=session.records(id).filter(record=>record.command===command&&!record.starred&&record.from>=load.to);
  const key=fields.findIndex(field=>field.kind!=='optional');
  const add=button(['添加定义','Add definition'],()=>{
    const panel=edit(null);
    add.before(panel);
    if(profile.singleton)add.hidden=true;
    panel.querySelector('input:not([readonly])')?.focus();
  },{glyph:'add',quiet:true});
  function edit(record){
    const panel=element('div','module-form');
    const paired=command.startsWith('DeclarePairedDelimiterX');
    const controls=fields.map((field,index)=>{
      const value=record?.fields[index].value??'';
      if(field.optionList)return optionEditor(value,field.label,{
        choices:command==='lstdefinestyle'?packageSettings.listings.choices:profile.choices??[],
        menu:['添加样式选项','Add style option'],
      });
      const item=input(field.label,value,{code:true,readOnly:Boolean(record)&&(!profile.singleton&&index===key||paired&&index===1),lines:field.long?2:0});
      return {...item,read:()=>item.control.value};
    });
    if(examples){
      const preset=input(['预设','Preset'],'',{options:[['',['自定义','Custom']],
        ...examples.map(([zh,en],i)=>[String(i),[zh,en]])]});
      preset.control.onchange=()=>{
        const pair=examples[preset.control.value];
        if(pair)for(const i of [1,2])controls[i].control.value=pair[i+1];
      };
      panel.append(columns(controls[0].root,preset.root),columns(controls[1].root,controls[2].root));
    }else if(command==='declaretheorem'){
      panel.append(controls[1].root,controls[0].root);
    }else if(command==='externaldocument'){
      panel.append(controls[2].root,columns(controls[0].root,controls[1].root),controls[3].root);
    }else if(command==='newindex'){
      const [counter,id,raw,sorted,title]=controls.map(control=>control.root);
      panel.append(columns(id,title),columns(raw,sorted),counter);
    }else if(command==='ecvbibhighlight'){
      panel.append(columns(controls[0].root,controls[1].root),controls[2].root);
    }else if(command==='DeclareTextMathSymbol'){
      const [name,encoding,kind,font,slot]=controls.map(control=>control.root);
      panel.append(name,columns(encoding,kind),columns(font,slot));
    }else if(paired){
      const [name,count,...parts]=controls.map(control=>control.root);
      const body=parts.pop();
      panel.append(columns(name,count),...parts,body);
    }else panel.append(...controls.map(control=>control.root));
    const read=names=>{
      const values=controls.map((control,i)=>{
        const value=control.read();
        if(fields[i].kind==='optional'&&!value&&record?.fields[i].value!=='')return null;
        return value;
      });
      const name=values[key].trim();
      if(!record&&values.every(value=>!value?.trim()))return null;
      if(record&&values.every((value,i)=>value===(record.fields[i].missing?null:record.fields[i].value.replace(/\r\n|\r/g,'\n'))))return null;
      if(!record&&(!name||names.has(name)))throw new Error('name');
      names.add(name);
      if(command==='externaldocument'&&values[1]!=null&&values[0]==null)values[0]='';
      if(command==='newindex'){
        for(const i of [2,3]){
          if(values[i]!==record?.fields[i].value&&!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(values[i]))throw new Error('name');
        }
        if(values[2]===values[3])throw new Error('name');
      }
      if(command==='newcolumntype'){
        if(!record&&(!/^[a-zA-Z]$/.test(name)||/[lcrpmbXwW]/.test(name)))throw new Error('name');
        if(values[1]&&values[1]!==record?.fields[1].value&&!/^[0-9]$/.test(values[1]))throw new Error('group');
      }
      if(!record&&values.some((value,i)=>fields[i].kind!=='optional'&&!fields[i].allowEmpty&&!value?.trim()))throw new Error('group');
      return session.change(id,record,values,command);
    };
    readers.push(read);
    if(record)panel.append(button(['定位定义','Go to definition'],()=>session.jump(record.from,record.to),{glyph:'code',quiet:true}));
    else panel.append(button(['取消','Cancel'],()=>{
      readers.splice(readers.indexOf(read),1);
      panel.remove();
      add.hidden=false;
      add.focus();
    },{quiet:true}));
    return panel;
  }
  for(const record of existing)root.append(disclosure(record.label,edit(record)));
  if(!profile.singleton||!existing.length)root.append(add);
  return {root,read(commandNames){
    const names=fields[key].kind==='command'?commandNames:new Set(existing.map(record=>record.label));
    return readers.map(read=>read(names));
  }};
}

function libraryPanel(session,name,load){
  if(load.command==='PassOptionsToPackage'||!Object.hasOwn(packageLibraries,name))return null;
  const {command,title,names}=packageLibraries[name];
  const id='package-libraries';
  const records=session.records(id).filter(row=>row.command===command&&!row.starred&&row.from>=load.to);
  const root=group(title),readers=[];
  for(const record of records.length?records:[null]){
    if(record)root.append(button('\\'+command+' · '+session.location(record.from).line,
      ()=>session.jump(record.from,record.to),{glyph:'code',quiet:true}));
    const value=record?.fields[0].value??'';
    const list=input(['库名称','Library names'],value,{code:true});
    const menu=input(['添加库','Add library'],'',{options:[['',['选择库','Choose a library']],...names.map(n=>[n,n])]});
    const sync=()=>{
      const parts=splitOptionList(list.control.value);
      menu.control.disabled=!parts;
      const selected=new Set(parts?.map(item=>item.raw.trim()));
      for(const option of menu.control.options)option.disabled=selected.has(option.value);
    };
    menu.control.onchange=()=>{
      const library=menu.control.value;
      if(!library)return;
      const text=list.control.value;
      list.control.value=text+(text.trim()&&!/,\s*$/.test(text)?',':'')+library;
      menu.control.value='';
      sync();
    };
    list.control.oninput=sync;
    sync();
    root.append(list.root,menu.root);
    readers.push(()=>{
      const next=list.control.value;
      if(next===value.replace(/\r\n|\r/g,'\n')||!record&&!next.trim())return null;
      return session.change(id,record,next.trim()?[next]:null,command);
    });
  }
  return {root,read:()=>readers.map(read=>read())};
}

function packageDefaults(session,name,load){
  if(load.command==='PassOptionsToPackage'||!Object.hasOwn(packageSettings,name))return null;
  const {command,title,choices}=packageSettings[name];
  const records=session.records('package-settings').filter(row=>
    row.command===command&&!row.starred&&row.from>=load.to);
  const targets=setupTargets[command];
  const root=group(title),changes=[];
  function panel(record){
    const target=targets?record?.fields[0]?.value??'':'';
    const scope=targets?input(['作用对象','Applies to'],target,{options:[
      ['', ['全部','All']],...[...new Set([...targets,...(target?[target]:[])])].map(key=>[key,key]),
    ]}):null;
    const value=record?.fields.at(-1).value??'';
    const editor=optionEditor(value,title,{choices,menu:['添加设置','Add setting']});
    if(scope)root.append(scope.root);
    if(record){
      const jump=button('\\'+command+' · '+session.location(record.from).line,
        ()=>session.jump(record.from,record.to),{glyph:'code',quiet:true});
      root.append(jump);
    }
    root.append(editor.root);
    changes.push(()=>{
      const next=editor.read();
      if(!next.trim()&&!record)return null;
      if(!next.trim()&&value.trim())return session.change('package-settings',record,null);
      if(record&&next===value&&(!scope||scope.control.value===target))return null;
      const values=[next];
      if(scope)values.unshift(scope.control.value||(!target&&record&&!record.fields[0].missing?'':null));
      return session.change('package-settings',record,values,command);
    });
    return scope;
  }
  if(records.length)records.forEach(panel);
  else panel();
  if(targets){
    const add=button(['添加作用对象','Add scope'],()=>{
      add.remove();
      panel().control.focus();
      root.append(add);
    },{glyph:'add',quiet:true});
    root.append(add);
  }
  return {root,read:()=>changes.map(change=>change())};
}

function uses(session){
  const loads=new Map();
  for(const item of packageDeclarations(session.preamble)){
    if(!loads.has(item.from))loads.set(item.from,[]);
    loads.get(item.from).push(item);
  }
  return [...session.records(id),...disabledPackageLoads(session.preamble)].sort((a,b)=>a.from-b.from).flatMap(record=>{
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
    return {root,read:()=>session.change('package-setup',row,fields.map(field=>field?.control.value??''))};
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
        const note=record.disabled?t('已停用','Disabled'):record.readOnly?t('由源码控制','Source controlled'):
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
      const header=bar(heading,jump);
      detail.append(header);
      if(record.disabled||canDisableLoad(session.preamble,record)){
        const feedback=status();
        const label=record.disabled
          ? shared.length?['启用整组','Enable group']:['启用','Enable']
          : shared.length?['停用整组','Disable group']:['停用','Disable'];
        const toggle=button(label,()=>{
          try{
            session.apply(togglePackageLoad(session.preamble,record));
            rows=uses(session);
            showLoad(rows.find(candidate=>candidate.record.from===record.from&&candidate.name===name)??rows[0]);
          }catch(error){feedback.show(error);}
        },{quiet:true});
        header.insertBefore(toggle,jump);
        detail.append(feedback.node);
        if(record.disabled){
          detail.append(element('pre','module-source-preview',record.source));
          return;
        }
      }
      if(record.readOnly){
        detail.append(element('pre','module-source-preview',record.source));
        return;
      }
      if(shared.length)detail.append(element('p','module-note',t('共用选项：','Options also apply to ')+shared.join(', ')));
      const form=element('form','module-form'),feedback=status();
      const editor=optionEditor(record.fields[0].value,['加载选项','Load options'],loadControls(session,name));
      const sections=[libraryPanel(session,name,record),packageDefaults(session,name,record)].filter(Boolean);
      if(record.command!=='PassOptionsToPackage')for(const profile of packageDefinitions){
        if(profile.packages.includes(name))sections.push(definitionPanel(session,profile,record));
      }
      sections.push(...setupFields(session,name,record));
      const drop=button(['移除此宏包','Remove package'],()=>{
        try{
          const rest=removePackageFromList(record.fields[1].value,name);
          session.apply(session.change(id,record,rest===null?null:[record.fields[0].value,rest]));
          rows=uses(session);
          showLoad(rows.find(candidate=>candidate.record.from===record.from)??rows[0]);
        }catch(error){feedback.show(error);}
      },{glyph:'delete',quiet:true});
      form.append(group(record.command==='PassOptionsToPackage'?['预传递给宏包的选项','Options passed before load']:['宏包选项','Load options'],editor.root),...sections.map(section=>section.root),feedback.node,
        actions(drop,button(['应用选项','Apply options'],null,{type:'submit',primary:true})));
      detail.append(form);
      submit(form,feedback,()=>{
        const names=new Set([...staticMacroCommands(session.preamble).keys()].map(key=>'\\'+key));
        for(const definition of session.records('package-definitions'))names.add(definition.label);
        session.apply(session.change(id,record,[editor.read(),record.fields[1].value]),...sections.flatMap(section=>section.read(names)));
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
      const enabled=new Set(rows.filter(item=>!item.record.disabled&&item.record.command!=='PassOptionsToPackage').map(item=>item.name));
      const projectPackages=session.assets.filter(path=>/^[A-Za-z0-9_.-]+\.sty$/.test(path))
        .map(path=>({name:path.slice(0,-4),label:['工程','Project']}));
      const available=[...new Map([...packageCatalog,...projectPackages].map(item=>[item.name,item])).values()];
      const categories=[...new Map(available.map(item=>[item.label[1],item.label])).entries()];
      const category=input(['分类','Category'],'',{options:[['',['所有分类','All categories']],...categories]});
      const feedback=status(),slot=element('div');
      let options=optionEditor('', ['加载选项','Load options']);
      function choose(item){
        name.control.value=item.name;
        setOptions();
        draw();
        slot.querySelector('select,input,button')?.focus();
      }
      function setOptions(){
        const old=options.read();
        options=optionEditor(old,['加载选项','Load options'],loadControls(session,name.control.value.trim()));
        slot.replaceChildren(group(['加载选项','Load options'],options.root));
        if(name.control.value.trim()==='europasscv-bibliography'&&!projectPackages.some(item=>item.name==='europasscv-bibliography')){
          const klass=session.records('document-properties').find(record=>record.command==='documentclass');
          if(klass?.fields[1].value.trim()!=='europasscv'||!enabled.has('biblatex'))
            slot.prepend(element('p','module-note',['适用于 europasscv 文档类，需先加载 biblatex。','Use with the europasscv class and load biblatex first.']));
        }
      }
      function draw(){
        const query=name.control.value.trim().toLowerCase();
        catalog.replaceChildren(...available.filter(item=>!enabled.has(item.name)&&
          (!category.control.value||item.label[1]===category.control.value)&&item.name.toLowerCase().includes(query))
          .map(item=>button(item.name,()=>choose(item),{quiet:true})));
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
        showLoad(rows.find(candidate=>candidate.name===packageName&&!candidate.record.disabled&&candidate.record.command==='usepackage'));
      });
      setOptions();
      draw();
      detail.replaceChildren(form);
      name.control.focus();
    }
    showLoad(rows[0]);
  });
}
