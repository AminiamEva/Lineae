import {colorContext,colorHex,texColor} from '../../latex/colors.mjs';
import {documentModule,moduleDescriptor} from '../../latex/module-document.mjs';
import {parseEnvironmentDefinitions} from '../../latex/environment-definitions.mjs';
import {packageDeclarations} from '../../latex/packages.mjs';
import {optionParts,writeOptionList} from '../../latex/module-options.mjs';
import {groupEnd} from '../../latex/source-structure.mjs';
import {optionEditor} from './module-option-editor.mjs';
import {renderCommands} from './custom-commands.mjs';
import {actions,bar,button,choiceRow,columns,disclosure,element,empty,group,input,search,split,status,submit,tabs,workspace} from './module-controls.mjs';
import {t} from './i18n.mjs';

const environment='environment-manager',theorem='theorem-manager',color='color-manager';
const noDocument=['打开主 TeX 文档以编辑定义。','Open the main TeX file to edit its definitions.'];

function entityPane(view,session,id,records,labels,render){
  const side=element('aside'),detail=element('section'),list=element('div','module-choice-list');
  let selected,query='';
  const find=search(labels.search,value=>{query=value;draw();});
  side.append(find,list);
  view.append(split(side,detail));
  function draw(){
    const matches=records().filter(record=>record.label.toLowerCase().includes(query));
    list.replaceChildren(...matches.map(record=>choiceRow(labels.spelling?.(record)??record.label,
      labels.summary?.(record),()=>select(record),{active:selected===record})));
    if(!list.childElementCount)list.append(empty(query?['没有匹配的定义。','No matching definitions.']:labels.empty));
  }
  function select(record){
    selected=record;
    draw();
    detail.replaceChildren(bar(element('h3','module-record-name',record?.label??labels.add),
      button(labels.add,()=>select(null),{glyph:'add',primary:true})));
    if(record===undefined)return;
    render(detail,record,(change,label)=>{
      session.apply(change);
      select(records().find(item=>item.label===label&&item.from===record?.from)??records().find(item=>item.label===label)??records()[0]);
    });
  }
  select(records()[0]);
}
function sourceButton(session,record){
  return button(['定位定义','Go to definition'],()=>session.jump(record.from,record.to),{glyph:'code',quiet:true});
}

function environments(view,session){
  const options=[
    ['newenvironment',['LaTeX 环境','LaTeX environment']],
    ['NewDocumentEnvironment',['文档环境（xparse）','Document environment (xparse)']],
    ['newtcolorbox',['彩色文本框','Color box']],
  ];
  entityPane(view,session,environment,()=>session.records(environment),{
    search:['查找环境','Find an environment'],add:['定义环境','Define environment'],empty:['本文件暂无环境定义。','No environment definitions in this file.'],
    summary:record=>record.command==='newtcolorbox'?t('彩色文本框','Color box'):
      /DocumentEnvironment$/.test(record.command)?'xparse':t('起始与结束代码','Opening and closing code'),
  },(detail,record,save)=>{
    const form=element('form','module-form'),
      type=input(['形式','Form'],record?.command??options[0][0],{options:record&&!options.some(([key])=>key===record.command)
        ?[[record.command,'\\'+record.command]]:options});
    type.control.disabled=Boolean(record);
    const editor=element('div','module-form'),feedback=status();
    form.append(type.root,editor,feedback.node,actions(
      ...(record?[sourceButton(session,record),button(['删除定义','Remove definition'],()=>{
        try{save(session.change(environment,record,null));}catch(error){feedback.show(error);}
      },{quiet:true,glyph:'delete'})]:[]),button(['应用','Apply'],null,{type:'submit',primary:true})));
    detail.append(form);
    let controls,specs;
    function fields(){
      specs=record?.fields??moduleDescriptor(environment).commands[type.control.value];
      controls=specs.map(spec=>input(spec.label,spec.value??'',{code:true,lines:spec.long?4:0,
        required:spec.label[1]==='Name'}));
      const metadata=controls.filter((_,index)=>!specs[index].long);
      const source=controls.filter((_,index)=>specs[index].long);
      editor.replaceChildren(group(['名称和参数','Name and parameters'],columns(...metadata.map(item=>item.root))),
        group(type.control.value==='newtcolorbox'?['框样式','Box style']:['环境边界','Environment boundaries'],
          columns(...source.map(item=>item.root))));
    }
    type.control.onchange=fields;
    fields();
    submit(form,feedback,()=>{
      const values=controls.map(item=>item.control.value);
      const name=values[specs.findIndex(spec=>spec.label[1]==='Name')].trim();
      if(!/^[A-Za-z][\w@*-]*$/.test(name)||!record&&session.records(environment).some(item=>item.label===name))throw new Error('name');
      save(session.change(environment,record,values,type.control.value),name);
    });
  });
}

function theoremForm(session,record,save,cancel){
  const form=element('form','module-form module-theorem-editor'),feedback=status();
  const name=input(['环境名','Environment name'],record?.fields[0].value??'',{code:true,required:true});
  const printed=input(['显示名称','Printed name'],record?.fields[2].value??'',{required:true});
  const rule=input(['编号方式','Numbering'],record?.starred?'none':record?.fields[1].value?'shared':record?.fields[3].value?'within':'own',{
    options:[['own',['独立编号','Independent']],['within',['随上级编号','Reset within']],['shared',['共用计数器','Share a counter']],['none',['无编号','Unnumbered']]],
  });
  const counter=input(['计数器','Counter'],record?.fields[1].value||record?.fields[3].value||'',{code:true,placeholder:'section'});
  const preview=element('output','module-note');
  preview.ariaLabel=t('编号预览','Numbering preview');
  function sync(){
    counter.root.hidden=!['shared','within'].includes(rule.control.value);
    counter.control.required=!counter.root.hidden;
    preview.textContent=(printed.control.value||t('定理','Theorem'))+(rule.control.value==='none'?'':rule.control.value==='within'?' 1.1':' 1');
  }
  form.append(columns(name.root,printed.root,rule.root,counter.root),feedback.node,
    bar(actions(button(record?['应用','Apply']:['定义定理','Define theorem'],null,{type:'submit',primary:true}),
      button(['取消','Cancel'],cancel,{quiet:true}),...(record?[sourceButton(session,record)]:[])),preview));
  form.oninput=sync;
  rule.control.onchange=sync;
  form.onkeydown=event=>{
    if(event.key!=='Escape'||event.isComposing||event.defaultPrevented)return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };
  sync();
  submit(form,feedback,()=>{
    const id=name.control.value.trim(),value=counter.control.value.trim(),mode=rule.control.value;
    if(!/^[A-Za-z][\w@*-]*$/.test(id)||id!==record?.label&&session.records(theorem)
      .some(item=>item.command==='newtheorem'&&item.label===id))throw new Error('name');
    save(session.change(theorem,record,[id,mode==='shared'?value:null,printed.control.value,mode==='within'?value:null],
      'newtheorem',{starred:mode==='none'}),id);
  });
  return form;
}

const termsId='term-manager';
const providers={
  newglossaryentry:['glossaries',['术语','Glossary entry']],
  newacronym:['glossaries',['缩写','Acronym']],
  newabbreviation:['glossaries-extra',['缩略语','Abbreviation']],
  DeclareAcronym:['acro',['缩写','Acronym']],
  acrodef:['acronym',['缩写','Acronym']],
};

function termForm(session,record,save,cancel){
  const form=element('form','module-form module-theorem-editor'),feedback=status();
  const loaded=new Set(packageDeclarations(session.preamble)
    .filter(row=>!row.opaque&&row.scope==='document').map(row=>row.name));
  if(loaded.has('glossaries-extra'))loaded.add('glossaries');
  const available=Object.keys(providers).filter(key=>loaded.has(providers[key][0]));
  const choices=record?[record.command]:available.length?available:['newglossaryentry','newacronym'];
  const type=input(['类型','Entry type'],choices[0],{options:choices.map(key=>{
    const [pkg,label]=providers[key];
    return [key,t(...label)+' · '+pkg];
  })});
  type.control.disabled=Boolean(record);
  const id=input(['标识符','Entry key'],record?.label??'',{code:true,required:true,readOnly:Boolean(record)});
  const fields=element('div','module-form');
  const apply=button(record?['应用','Apply']:available.length?['添加词条','Add entry']:
    ['加载 glossaries 并添加','Load glossaries and add'],null,{type:'submit',primary:true});
  form.append(columns(id.root,type.root),fields,feedback.node,actions(...(record?[sourceButton(session,record)]:[]),
    button(['取消','Cancel'],cancel,{quiet:true}),apply));
  let read;
  function show(){
    const key=type.control.value;
    const specs=moduleDescriptor(termsId).commands[key];
    fields.replaceChildren();
    const entries=specs.map((spec,index)=>{
      const original=record?.fields[index];
      if(index===specs.findIndex(item=>item.kind!=='optional'))
        return ()=>original?.value??id.control.value.trim();
      if(spec.properties){
        const acronym=key==='DeclareAcronym';
        const labels=acronym?{short:['缩写','Short form'],long:['全称','Long form']}:
          {name:['名称','Term'],description:['释义','Description']};
        const source=original?.value??Object.keys(labels).map(key=>key+'={}').join(',');
        const parts=optionParts(source);
        if(!parts||Object.keys(labels).some(key=>parts.filter(p=>p.key===key).length!==1||!parts.find(p=>p.key===key)?.value)){
          const raw=optionEditor(source,spec.label);
          fields.append(raw.root);
          return raw.read;
        }
        const edits=new Map();
        for(const [key,label] of Object.entries(labels)){
          const part=parts.find(p=>p.key===key&&p.value);
          const braced=part.value.startsWith('{')&&groupEnd(part.value,0)===part.value.length;
          const initial=braced?part.value.slice(1,-1):part.value;
          const field=input(label,initial,{required:true,lines:key==='description'?2:0});
          fields.append(field.root);
          edits.set(part,()=>{
            const next=field.control.value;
            return next===initial.replace(/\r\n?/g,'\n')?part.value:'{'+next+'}';
          });
        }
        return ()=>writeOptionList(parts.map(part=>({original:part,key:part.key,
          flag:part.value===null,value:edits.has(part)?edits.get(part)():part.value})));
      }
      const field=input(spec.label,original?.value??'',{required:spec.kind!=='optional'});
      fields.append(field.root);
      return ()=>field.control.value||(!original?.missing&&original?.value===''?'':null);
    });
    read=()=>entries.map(get=>get());
  }
  form.onkeydown=event=>{
    if(event.key!=='Escape'||event.isComposing||event.defaultPrevented)return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };
  type.control.onchange=show;
  show();
  submit(form,feedback,()=>{
    const label=id.control.value.trim(),command=type.control.value;
    if(!record&&(!/^[\w.:/-]+$/.test(label)||session.records(termsId).some(item=>item.label===label)))throw new Error('name');
    const load=!record&&!available.length?session.change('package-manager',null,['','glossaries'],'usepackage'):null;
    save(session.change(termsId,record,read(),command),label,load);
  });
  return form;
}

function terms(view,session){
  definitionRows(view,session,{
    search:['查找术语或缩写','Find a term or acronym'],empty:['没有匹配的词条。','No matching entries.'],
    add:['添加词条','Add entry'],form:termForm,records:()=>session.records(termsId).filter(row=>!row.starred),
    summary:row=>row.fields.at(-1).value,
  });
}

function definitionRows(view,session,config){
  const section=element('div','module-theorems');
  const list=element('ul','module-theorem-list');
  const rules=element('div','module-theorem-rules');
  const noMatches=element('li','module-empty',config.empty);
  const add=button(config.add,()=>open(draft,true),{glyph:'add',quiet:true});
  const draft={node:element('li','module-theorem-add'),control:add,record:null};
  draft.node.append(add);
  let query='',rows=[],editor;
  const find=search(config.search,value=>{query=value;filter();});
  section.append(find,list,rules);
  view.append(section);

  const matches=record=>[record.label,config.summary(record)].some(value=>value.toLowerCase().includes(query));
  function filter(){
    for(const row of rows)row.node.hidden=editor?.row!==row&&!matches(row.record);
    noMatches.hidden=!query||rows.some(row=>!row.node.hidden);
  }
  function close(focus=false){
    if(!editor)return;
    const {row,form}=editor;
    editor=null;
    form.remove();
    row.control.hidden=false;
    row.control.setAttribute('aria-expanded','false');
    if(focus){
      if(row.record&&!matches(row.record)){
        query='';
        find.querySelector('input').value='';
      }
      filter();
      row.control.focus();
    }
  }
  function open(row,focus){
    close();
    const form=config.form(session,row.record,(change,id,load)=>{
      session.apply(load,change);
      refresh(id);
    },()=>close(true));
    editor={row,form};
    row.control.hidden=!row.record;
    row.control.setAttribute('aria-expanded','true');
    row.node.append(form);
    filter();
    if(focus)form.querySelector('input:not([readonly]),textarea')?.focus();
  }
  function refresh(focusName){
    close();
    rows=config.records().map(record=>{
      const node=element('li');
      const control=choiceRow(record.label,config.summary(record),
        ()=>editor?.row===row?close(true):open(row,true),{glyph:'chevronRight'});
      control.classList.add('module-theorem-choice');
      control.removeAttribute('aria-pressed');
      control.setAttribute('aria-expanded','false');
      const row={node,control,record};
      node.append(control);
      return row;
    });
    list.replaceChildren(draft.node,...rows.map(row=>row.node),noMatches);
    find.hidden=!rows.length;
    const selected=rows.find(row=>row.record.label===focusName);
    if(selected&&!matches(selected.record)){
      query='';
      find.querySelector('input').value='';
    }
    if(!rows.length)open(draft,false);
    else filter();
    selected?.control.focus();
    rules.hidden=!config.drawRules;
    config.drawRules?.(rules,refresh);
  }
  refresh();
}

function theorems(view,session){
  definitionRows(view,session,{
    search:['查找定理','Find a theorem'],empty:['没有匹配的定理。','No matching theorems.'],
    add:['定义定理','Define theorem'],form:theoremForm,drawRules,
    records:()=>session.records(theorem).filter(record=>record.command==='newtheorem'),
    summary:record=>record.fields[2].value,
  });
  function drawRules(rules,refresh){
    const records=session.records(theorem).filter(record=>record.command!=='newtheorem');
    rules.replaceChildren();
    rules.hidden=!records.length;
    if(!records.length)return;
    const entries=records.map(record=>{
      const form=element('form','module-form'),feedback=status();
      const fields=record.fields.map(spec=>input(spec.label,spec.value,{code:true,required:true,
        options:record.command==='theoremstyle'?[...new Set(['plain','definition','remark',spec.value])].map(name=>[name,name]):undefined}));
      form.append(columns(...fields.map(field=>field.root)),feedback.node,actions(sourceButton(session,record),
        button(['应用','Apply'],null,{type:'submit',primary:true})));
      submit(form,feedback,()=>{
        session.apply(session.change(theorem,record,fields.map(field=>field.control.value)));
        refresh();
      });
      return disclosure('\\'+record.command+' · '+record.label,form);
    });
    rules.append(disclosure(['样式和编号规则','Styles and numbering rules'],...entries));
  }
}

function colors(view,session){
  let selected,configuration;
  const palette=element('div','module-palette'),detail=element('section','module-color-detail');
  const blank=button(['定义颜色','Define color'],()=>select(null),{glyph:'add',primary:true});
  function draw(){
    palette.replaceChildren();
    configuration=colorContext(session.preamble,parseEnvironmentDefinitions(session.preamble).packages);
    for(const record of session.records(color)){
      const sample=configuration&&colorHex(texColor(record.label,configuration));
      const item=choiceRow(record.label,record.fields.at(-1)?.value,()=>select(record),{active:record===selected});
      const swatch=element('span','module-color-swatch');
      if(sample)swatch.style.backgroundColor=sample;
      swatch.setAttribute('aria-hidden','true');
      item.prepend(swatch);
      palette.append(item);
    }
    if(!palette.childElementCount)palette.append(empty(['本文件未定义命名颜色。','No named colors defined in this file.']));
  }
  function select(record){
    selected=record;
    draw();
    detail.replaceChildren();
    if(record===undefined)return;
    const form=element('form','module-form'),feedback=status();
    const named=record?.command==='colorlet',from=record?.fields??[];
    const name=input(['颜色名','Color name'],from[0]?.value??'',{code:true,required:true});
    const model=input(['颜色模型','Color model'],named?(from[1]?.value??''):from[1]?.value??'HTML',{code:true,required:!named,
      options:named?undefined:[...new Set(['HTML','RGB','rgb','gray','cmyk',from[1]?.value].filter(Boolean))].map(key=>[key,key])});
    const value=input(named?['颜色表达式','Color expression']:['颜色值','Color value'],from[2]?.value??'',{code:true,required:true});
    const picker=input(['选择 RGB 颜色','Pick an RGB color'],'#000000',{type:'color'});
    const preview=element('output','module-large-swatch');
    preview.ariaLabel=t('颜色预览','Color preview');
    function sync(){
      const context=configuration??{names:new Map(),named:new Map()};
      const hex=colorHex(texColor(value.control.value,{...context,xcolor:true},named?null:model.control.value));
      preview.style.backgroundColor=hex??'';
      if(hex)picker.control.value=hex;
    }
    form.append(columns(name.root,model.root),value.root);
    if(!named){
      picker.control.oninput=()=>{
        model.control.value='HTML';
        value.control.value=picker.control.value.slice(1).toUpperCase();
        sync();
      };
      form.append(bar(picker.root,preview));
    }else form.append(preview);
    form.append(feedback.node,actions(...(record?[sourceButton(session,record)]:[]),
      button(['应用','Apply'],null,{type:'submit',primary:true})));
    form.oninput=sync;
    sync();
    detail.append(form);
    submit(form,feedback,()=>{
      const id=name.control.value.trim();
      if(!/^[\w.@:-]+$/.test(id)||!record&&session.records(color).some(item=>item.label===id))throw new Error('name');
      const modelName=model.control.value;
      const needsPackage=!configuration||!configuration.xcolor&&(named||!['rgb','gray','cmyk'].includes(modelName));
      const load=needsPackage?session.change('package-manager',null,['','xcolor'],'usepackage'):null;
      session.apply(load,session.change(color,record,[id,modelName,value.control.value],record?.command??'definecolor'));
      select(session.records(color).find(item=>item.label===id));
    });
  }
  view.append(bar(element('h3','',['文档色板','Document palette']),blank),palette,detail);
  select(session.records(color)[0]);
}

const registerId='register-manager',conditionId='tex-conditions';
const descriptions={
  newlength:['长度定义','Length definition'],setlength:['长度赋值','Set length'],addtolength:['长度增量','Add to length'],
  newcounter:['计数器定义','Counter definition'],setcounter:['计数器赋值','Set counter'],addtocounter:['计数器增量','Add to counter'],
  counterwithin:['绑定上级计数器','Reset within counter'],counterwithout:['取消上级绑定','Unlink parent counter'],
  numberwithin:['随上级计数器编号','Number within'],
  newtoggle:['开关定义','Toggle definition'],newbool:['布尔值定义','Boolean definition'],
  toggletrue:['启用开关','Toggle on'],togglefalse:['关闭开关','Toggle off'],booltrue:['设为真','Set true'],boolfalse:['设为假','Set false'],
  iftoggle:['条件分支','Conditional branches'],ifbool:['条件分支','Conditional branches'],
};
function registers(view,session){
  const side=element('aside'),detail=element('section'),list=element('div','module-choice-list');
  let query='',selected,entries;
  const typeFor=record=>/length$/.test(record.command)?'length':/counter|numberwithin/.test(record.command)?'counter':
    /toggle/.test(record.command)?'toggle':'bool';
  const types=[['length',['长度','Length']],['counter',['计数器','Counter']],['toggle',['开关','Toggle']],['bool',['布尔值','Boolean']]];
  const filter=search(['查找名称','Find a register'],value=>{query=value;draw();});
  const add=button(['定义寄存器','Define register'],()=>select(null),{glyph:'add',primary:true});
  side.append(filter,list);
  view.append(split(side,detail));
  function scan(){
    entries=new Map();
    for(const [id,records] of [
      [registerId,session.records(registerId)],[theorem,session.records(theorem).filter(item=>item.command==='numberwithin')],[conditionId,session.records(conditionId)],
    ])for(const record of records){
      const type=typeFor(record),key=type+'\0'+record.label;
      const entry=entries.get(key)??{name:record.label,type,key,uses:[]};
      entry.uses.push({id,record});
      entries.set(key,entry);
    }
  }
  function draw(){
    list.replaceChildren(...[...entries.values()].filter(entry=>entry.name.toLowerCase().includes(query)).map(entry=>
      choiceRow(entry.name,types.find(([type])=>type===entry.type)[1],()=>select(entry),{active:entry===selected})));
    if(!list.childElementCount)list.append(empty(['没有匹配的寄存器或开关。','No registers or toggles match.']));
  }
  function select(entry){
    selected=entry;
    draw();
    detail.replaceChildren(bar(element('h3','module-record-name',entry?.name??['寄存器和开关','Registers and toggles']),add));
    if(entry===undefined)return;
    if(!entry){
      const form=element('form','module-form'),feedback=status(),kind=input(['类别','Kind'],'length',{options:types});
      const name=input(['名称','Name'],'',{code:true,required:true});
      form.append(columns(kind.root,name.root),feedback.node,actions(button(['定义','Define'],null,{type:'submit',primary:true})));
      detail.append(form);
      submit(form,feedback,()=>{
        const type=kind.control.value,entered=name.control.value.trim();
        const key=type==='length'&&/^[A-Za-z@]+$/.test(entered)?'\\'+entered:entered;
        const command={length:'newlength',counter:'newcounter',toggle:'newtoggle',bool:'newbool'}[type];
        if(!key||entries.has(type+'\0'+key))throw new Error('name');
        const id=['toggle','bool'].includes(type)?conditionId:registerId;
        const load=id===conditionId&&!packageDeclarations(session.preamble).some(item=>item.name==='etoolbox'&&!item.opaque)
          ?session.change('package-manager',null,['','etoolbox'],'usepackage'):null;
        session.apply(load,session.change(id,null,type==='counter'?[key,'']:[key],command));
        scan();
        select(entries.get(type+'\0'+key));
      });
      name.control.focus();
      return;
    }
    if(entry.type==='toggle'||entry.type==='bool'){
      const values=entry.uses.filter(({record})=>/^(?:bool|toggle)(?:true|false)$/.test(record.command)&&record.from<session.preamble.length);
      const previous=values.at(-1)?.record;
      const toggle=input(['导言区状态','Preamble value'],previous?.command.endsWith('true')?'true':previous?'false':'',{
        options:[['',['由 TeX 决定','Defined by TeX']],['true',['真','True']],['false',['假','False']]],
      });
      const form=element('form','module-form'),feedback=status();
      form.append(bar(toggle.root,button(['设置状态','Set state'],null,{type:'submit',primary:true})),feedback.node);
      submit(form,feedback,()=>{
        const value=toggle.control.value;
        if(!value)return;
        const command=entry.type+value;
        const change=previous?{from:previous.from+1,to:previous.from+previous.command.length+1,insert:command}:
          session.change(conditionId,null,[entry.name],command);
        session.apply(change);
        scan();
        select(entries.get(entry.key));
      });
      detail.append(form);
    }
    for(const {record,id} of entry.uses){
      const fields=record.fields.slice(1);
      const name=descriptions[record.command]??'\\'+record.command;
      if(!fields.length){
        detail.append(choiceRow(name,'\\'+record.command,()=>session.jump(record.from,record.to),{glyph:'code'}));
        continue;
      }
      const form=element('form','module-form'),feedback=status(),controls=fields.map(spec=>
        input(spec.label,spec.value,{code:true,lines:spec.long?3:0}));
      form.append(columns(...controls.map(item=>item.root)),feedback.node,actions(sourceButton(session,record),
        button(['应用','Apply'],null,{type:'submit',primary:true})));
      submit(form,feedback,()=>{
        session.apply(session.change(id,record,[record.fields[0].value,...controls.map(item=>item.control.value)]));
        scan();
        select(entries.get(entry.key));
      });
      detail.append(disclosure(name,form));
    }
    if(entry.type==='counter'||entry.type==='length'){
      const form=element('form','module-form'),feedback=status();
      const name=input(['赋值方式','Operation'],'set',{options:[['set',['设为','Set to']],['add',['增加','Add']]]});
      const value=input(['值','Value'],'',{code:true,required:true,placeholder:entry.type==='length'?'6pt':'2'});
      form.append(columns(name.root,value.root),feedback.node,actions(button(['添加赋值','Add assignment'],null,{type:'submit',primary:true})));
      submit(form,feedback,()=>{
        const command=name.control.value==='add'?'addto'+entry.type:'set'+entry.type;
        session.apply(session.change(registerId,null,[entry.name,value.control.value],command));
        scan();
        select(entries.get(entry.key));
      });
      detail.append(disclosure(['添加赋值','Add assignment'],form));
    }
  }
  scan();
  select(entries.values().next().value);
}

export function installDefinitionsModule(bridge){
  return workspace('custom-commands',['定义','Definitions'],'code',(view,dialog)=>{
    const session=documentModule(bridge,dialog);
    if(!session.full){view.append(empty(noDocument));return;}
    const choices=[
      ['commands',['命令','Commands'],renderCommands],['environments',['环境','Environments'],environments],
      ['theorems',['定理','Theorems'],theorems],['colors',['颜色','Colors'],colors],
      ['registers',['寄存器与开关','Registers & toggles'],registers],['terms',['术语与缩写','Terms'],terms],
    ];
    const editor=tabs(['定义类型','Definition type'],choices,'commands',(id,panel)=>{
      if(id==='colors'){
        const page=element('div','module-page');
        panel.append(page);
        colors(page,session);
      }else choices.find(([key])=>key===id)[2](panel,session);
    });
    view.append(editor.nav,editor.panel);
  });
}
