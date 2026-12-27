import {documentModule} from '../../latex/module-document.mjs';
import {readPageSetup} from '../../latex/geometry.mjs';
import {packageDeclarations} from '../../latex/packages.mjs';
import {optionEditor} from './module-option-editor.mjs';
import {actions,bar,button,columns,disclosure,element,empty,group,input,status,submit,tabs,workspace} from './module-controls.mjs';
import {t} from './i18n.mjs';

const properties='document-properties',fonts='font-manager',languages='language-manager';
const pages='page-layout-manager',furniture='page-furniture-manager',headings='heading-styles';
const loaded=(session,name)=>packageDeclarations(session.preamble).some(item=>item.name===name&&!item.opaque);
const last=(session,id,command)=>session.records(id).findLast(record=>record.command===command);
const value=(record,index=0)=>record?.fields[index]?.value??'';

function setting(session,id,command,values,record=last(session,id,command)){
  return record||values.some(value=>value?.trim())?session.change(id,record,values,command):null;
}
function loadPackage(session,name){
  return loaded(session,name)?null:session.change('package-manager',null,['',name],'usepackage');
}
function applyForm(panel,session,redraw,content,changes,label=['应用','Apply']){
  const form=element('form','module-form'),feedback=status();
  form.append(...content,feedback.node,actions(button(label,null,{type:'submit',primary:true})));
  submit(form,feedback,()=>{session.apply(...changes());redraw();});
  panel.append(form);
  return form;
}

function authorRows(session){
  const id='author-blocks',root=group(['作者与单位','Authors and affiliations']);
  const list=element('div','module-form'),edits=[];
  function append(command,record){
    const author=command==='author';
    const name=input(author?['作者','Author']:['单位','Affiliation'],value(record,1),{code:true});
    const mark=input(['标记','Mark'],value(record),{code:true,placeholder:['自动','Auto']});
    const row=element('div','module-custom-field');
    const remove=button(author?['移除作者','Remove author']:['移除单位','Remove affiliation'],()=>{
      const focus=row.nextElementSibling?.querySelector('input,textarea')??addAuthor;
      row.remove();
      focus.focus();
    },{glyph:'delete',quiet:true,iconOnly:true});
    row.append(columns(name.root,mark.root),remove);
    list.append(row);
    edits.push(()=>{
      if(!row.parentNode)return record?session.change(id,record,null):null;
      if(!record&&!mark.control.value&&!name.control.value)return null;
      if(!name.control.value.trim()&&(!record||value(record,1).trim()))throw new Error('group');
      const key=mark.control.value||(!record?.fields[0].missing&&record?.fields[0].value===''?'':null);
      return session.change(id,record,[key,name.control.value],command);
    });
    if(!record)name.control.focus();
  }
  const addAuthor=button(['添加作者','Add author'],()=>append('author'),{glyph:'add',quiet:true});
  root.append(list,bar(addAuthor,button(['添加单位','Add affiliation'],()=>append('affil'),{glyph:'add',quiet:true})));
  for(const record of session.records(id))append(record.command,record);
  return {root,changes:()=>edits.map(read=>read())};
}

function propertiesPane(panel,session,redraw){
  const authors=loaded(session,'authblk')?authorRows(session):null;
  const klass=last(session,properties,'documentclass');
  const className=input(['文档类','Document class'],value(klass,1),{code:true,required:!!klass,readOnly:!klass});
  const classOptions=optionEditor(value(klass),['文档类选项','Class options']);
  const fields=[
    ['title',['标题','Title'],1],['author',['作者','Author'],1],['date',['日期','Date'],0],
    ['subtitle',['副标题','Subtitle'],0],['subject',['主题','Subject'],0],['keywords',['关键词','Keywords'],0],
  ].map(([name,label,lines])=>{
    const record=last(session,properties,name);
    return {name,record,...input(label,value(record),{lines,code:true})};
  });
  const hyper=last(session,properties,'hypersetup');
  const pdf=optionEditor(value(hyper),['PDF 元数据','PDF metadata'],{choices:[
    ['pdftitle',['PDF 标题','PDF title'],'{}'],['pdfauthor',['PDF 作者','PDF author'],'{}'],
    ['pdfsubject',['PDF 主题','PDF subject'],'{}'],['pdfkeywords',['PDF 关键词','PDF keywords'],'{}'],
  ]});
  const metadata=group(['标题信息','Title information'],fields[0].root,authors?.root??fields[1].root,fields[2].root,
    disclosure(['更多文档属性','More properties'],...fields.slice(3).map(field=>field.root)));
  applyForm(panel,session,redraw,[metadata,
    group(['文档格式','Document format'],className.root,disclosure(['文档类选项','Class options'],classOptions.root)),
    ...(hyper||loaded(session,'hyperref')?[disclosure(['PDF 元数据与链接','PDF metadata and links'],pdf.root)]:[])],()=>{
    const changes=fields.filter(field=>!authors||field.name!=='author')
      .map(field=>setting(session,properties,field.name,[field.control.value],field.record));
    if(authors)changes.push(...authors.changes());
    if(klass)changes.push(session.change(properties,klass,[classOptions.read(),className.control.value]));
    if(hyper||loaded(session,'hyperref'))changes.push(setting(session,properties,'hypersetup',[pdf.read()],hyper));
    return changes;
  },['保存文档属性','Save document properties']);
}

function fontPane(panel,session,redraw){
  const roles=[
    ['setmainfont',['正文','Body'],'Aa Bb 123'],['setsansfont',['无衬线','Sans serif'],'Aa Bb 123'],
    ['setmonofont',['等宽','Monospace'],'Aa Bb 123'],['setmathfont',['数学','Math'],'∑ ∫ α β'],
    ['setCJKmainfont',['中日韩正文','CJK body'],'中文排版'],
    ['setCJKsansfont',['中日韩无衬线','CJK sans serif'],'中文排版'],
    ['setCJKmonofont',['中日韩等宽','CJK monospace'],'中文排版'],
  ];
  const fields=roles.map(([command,label,sample])=>{
    const record=last(session,fonts,command);
    const family=input(label,value(record,1),{placeholder:['沿用文档默认','Document default']});
    const before=input(['前置选项','Leading options'],value(record),{code:true});
    const after=input(['字体属性','Font features'],value(record,2),{code:true});
    const preview=element('output','module-font-sample',sample);
    const update=()=>{preview.style.fontFamily=family.control.value||'';};
    family.control.oninput=update;
    update();
    const row=element('div','module-font-row');
    const options=element('div','module-form module-font-options');
    options.id='module-font-options-'+command;
    options.hidden=true;
    options.append(before.root,after.root);
    const toggle=button(['字体选项 · '+label[0],'Font options: '+label[1]],()=>{
      options.hidden=!options.hidden;
      toggle.setAttribute('aria-expanded',String(!options.hidden));
    },{glyph:'settings',iconOnly:true});
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-controls',options.id);
    row.append(family.root,preview,toggle,options);
    return {command,record,family,before,after,row};
  });
  const globals=last(session,fonts,'defaultfontfeatures');
  const selector=input(['字体系列','Families'],value(globals),{code:true});
  const features=input(['默认字体属性','Default font features'],value(globals,1),{code:true});
  applyForm(panel,session,redraw,[group(['文档字体','Document fonts'],...fields.slice(0,4).map(field=>field.row)),
    disclosure(['中日韩字体','CJK fonts'],...fields.slice(4).map(field=>field.row)),
    disclosure(['默认字体属性','Default font features'],columns(selector.root,features.root))],()=>{
    const writing=fields.filter(field=>field.family.control.value.trim());
    const reset=fields.filter(field=>field.record&&!field.family.control.value.trim());
    const needsMath=writing.some(field=>!field.record&&field.command==='setmathfont');
    const needsFont=writing.some(field=>!field.record&&!/^set(?:CJK|math)/.test(field.command))||!globals&&features.control.value.trim();
    const needsCJK=writing.some(field=>!field.record&&/^setCJK/.test(field.command));
    if(session.engine==='pdflatex'&&(needsMath||needsFont||needsCJK))
      throw new Error(t('具名字体需要 XeLaTeX 或 LuaLaTeX。','Named fonts require XeLaTeX or LuaLaTeX.'));
    return [
      needsMath?loadPackage(session,'unicode-math'):null,
      needsFont&&!needsMath&&!loaded(session,'unicode-math')&&!loaded(session,'ctex')&&!loaded(session,'polyglossia')
        ?loadPackage(session,'fontspec'):null,
      needsCJK&&!/\\documentclass\s*(?:\[[^\]]*\]\s*)?\{ctex/.test(session.preamble)?loadPackage(session,'ctex'):null,
      ...writing.map(field=>session.change(fonts,field.record,[field.before.control.value,field.family.control.value,field.after.control.value],field.command)),
      ...reset.map(field=>session.change(fonts,field.record,null)),
      setting(session,fonts,'defaultfontfeatures',[selector.control.value,features.control.value],globals),
    ];
  },['保存字体','Save fonts']);
  const aliases=session.records(fonts).filter(record=>/FontFamily/i.test(record.command));
  aliasPane(panel,session,redraw,aliases);
}

function aliasPane(panel,session,redraw,aliases){
  const view=element('div','module-stack');
  for(const record of aliases){
    const name=input(['别名命令','Alias command'],value(record),{code:true,required:true});
    const leading=input(['前置选项','Leading options'],value(record,1),{code:true});
    const family=input(['字体','Font family'],value(record,2),{required:true});
    const features=input(['字体属性','Font features'],value(record,3),{code:true});
    const content=element('div');
    applyForm(content,session,redraw,[columns(name.root,family.root),columns(leading.root,features.root)],
      ()=>[session.change(fonts,record,[name.control.value,leading.control.value,family.control.value,features.control.value])],
      ['保存别名','Save alias']);
    view.append(disclosure(value(record),content));
  }
  if(view.childElementCount)panel.append(disclosure(['字体别名','Font aliases'],view));
}

function languagePane(panel,session,redraw){
  const phonetics=last(session,languages,'setmainlanguage')??last(session,languages,'setdefaultlanguage');
  const usingPolyglossia=Boolean(phonetics||loaded(session,'polyglossia'));
  const babel=loaded(session,'babel');
  const micro=last(session,languages,'microtypesetup');
  const primary=input(['主语言','Main language'],value(phonetics,1),{placeholder:'english',code:true});
  const flags=input(['语言选项','Language options'],value(phonetics),{code:true});
  const other=last(session,languages,'setotherlanguages');
  const secondary=input(['其他语言','Other languages'],value(other),{placeholder:'french, german',code:true});
  if(usingPolyglossia){
    applyForm(panel,session,redraw,[group('Polyglossia',columns(primary.root,flags.root),secondary.root)],
      ()=>[primary.control.value.trim()?setting(session,languages,phonetics?.command??'setdefaultlanguage',[flags.control.value,primary.control.value],phonetics):null,
        setting(session,languages,'setotherlanguages',[secondary.control.value],other)],
      ['保存语言设置','Save languages']);
  }else{
    const name=input(['语言','Language'],'',{code:true,required:true,placeholder:'english'});
    const main=input(['作用','Use as'],'main',{options:[['main',['主语言','Main language']],['extra',['附加语言','Additional language']]]});
    const prefs=element('p','module-note',babel?['导言区使用 Babel。','The preamble uses Babel.']:['文档仍使用文档类的默认语言。','The document uses its class language defaults.']);
    applyForm(panel,session,redraw,[prefs,group(['声明语言','Declare a language'],columns(name.root,main.root))],()=>{
      const language=name.control.value.trim();
      if(!/^[A-Za-z][A-Za-z0-9-]*$/.test(language))throw new Error('name');
      if(!babel)return [session.change('package-manager',null,[language,'babel'],'usepackage')];
      return [session.change(languages,null,[main.control.value==='main'?'main,import':'import',language],'babelprovide')];
    },['添加语言','Add language']);
  }
  for(const record of session.records(languages).filter(item=>['babelprovide','setotherlanguage','babelfont','selectlanguage','foreignlanguage'].includes(item.command))){
    const controls=record.fields.map(field=>input(field.label,field.value,{code:true,lines:field.long?2:0}));
    const edit=element('div');
    applyForm(edit,session,redraw,[columns(...controls.map(item=>item.root))],
      ()=>[session.change(languages,record,controls.map(item=>item.control.value))],['保存设置','Save setting']);
    panel.append(disclosure('\\'+record.command+' · '+record.label,edit));
  }
  const microOptions=optionEditor(value(micro),['微排版选项','Microtypography options'],{choices:[
    ['protrusion',['标点悬挂','Protrusion'],'true'],['expansion',['字形伸缩','Expansion'],'true'],['tracking',['字距调整','Tracking'],'true'],
  ]});
  const microPanel=element('div');
  applyForm(microPanel,session,redraw,[microOptions.root],()=>{
    const options=microOptions.read();
    return [options.trim()?loadPackage(session,'microtype'):null,setting(session,languages,'microtypesetup',[options],micro)];
  },['保存微排版设置','Save microtypography']);
  panel.append(disclosure(['微排版','Microtypography'],microPanel));
  const fontSets=session.records(languages).filter(item=>['SetProtrusion','SetExpansion','DeclareMicrotypeSet','UseMicrotypeSet'].includes(item.command));
  if(fontSets.length){
    const settings=fontSets.map(record=>{
      const edit=element('div'),controls=record.fields.map(field=>input(field.label,field.value,{code:true,lines:field.long?2:0}));
      applyForm(edit,session,redraw,[columns(...controls.map(item=>item.root))],
        ()=>[session.change(languages,record,controls.map(item=>item.control.value))]);
      return disclosure('\\'+record.command+' · '+record.label,edit);
    });
    panel.append(disclosure(['微排版字体集','Microtypography font sets'],...settings));
  }
}

function pagesPane(panel,session,redraw,openSurface){
  const setup=readPageSetup(session.preamble,session.engine);
  const summary=[setup.paper.toUpperCase(),setup.orientation==='landscape'?t('横向','Landscape'):t('纵向','Portrait')].join(' · ');
  panel.append(bar(element('h3','module-record-name',summary),
    button(['在纸面调整布局','Adjust page layout'],()=>openSurface('layout'),{glyph:'layout',quiet:true}),
    button(['编辑页眉与页脚','Edit header and footer'],()=>openSurface('headerFooter'),{glyph:'layout',quiet:true})));
  const geometry=last(session,pages,'geometry');
  const margins=optionEditor(value(geometry),['布局覆盖选项','Layout override options'],{choices:[
    ['margin',['统一边距','Uniform margins'],'2cm'],['includehead',['计入页眉','Include header']],['includefoot',['计入页脚','Include footer']],
    ['columnsep',['分栏间距','Column separation'],'10pt'],
  ]});
  const pageStyle=last(session,furniture,'pagestyle');
  const running=session.records(furniture).filter(record=>record.command==='fancypagestyle');
  const styles=[...new Set(['','plain','empty','headings','myheadings',...(loaded(session,'fancyhdr')?['fancy']:[]),
    ...running.map(record=>value(record)),value(pageStyle)])];
  const style=input(['页面样式','Page style'],value(pageStyle),{options:styles.map(name=>[name,name||['沿用文档类','Class default']])});
  const spacing=last(session,pages,'setstretch')??last(session,pages,'linespread');
  const lineSpacing=input(['行距倍率','Line spacing'],value(spacing),{code:true,placeholder:'1.2'});
  applyForm(panel,session,redraw,[group(['页面样式和行距','Page style and spacing'],columns(style.root,lineSpacing.root)),
    disclosure(['导言区页面覆盖','Preamble layout overrides'],margins.root)],()=>{
    const overrides=margins.read();
    return [overrides.trim()?loadPackage(session,'geometry'):null,setting(session,pages,'geometry',[overrides],geometry),
      style.control.value?setting(session,furniture,'pagestyle',[style.control.value],pageStyle):
        pageStyle?session.change(furniture,pageStyle,null):null,
      lineSpacing.control.value.trim()?setting(session,pages,spacing?.command??'linespread',[lineSpacing.control.value],spacing):
        spacing?session.change(pages,spacing,null):null];
  },['保存页面设置','Save page settings']);
  if(running.length){
    const editors=running.map(record=>{
      const view=element('div'),body=input(['样式定义','Style definition'],value(record,2),{code:true,lines:4});
      applyForm(view,session,redraw,[body.root],()=>[session.change(furniture,record,[value(record),value(record,1),body.control.value])],
        ['保存样式定义','Save style definition']);
      return disclosure(value(record),view);
    });
    panel.append(disclosure(['命名页眉页脚样式','Named running-head styles'],...editors));
  }
}

function headingPane(panel,session,redraw){
  const kinds=[['chapter',['章','Chapter']],['section',['一级标题','Section']],['subsection',['二级标题','Subsection']],
    ['subsubsection',['三级标题','Subsubsection']],['paragraph',['段落标题','Paragraph heading']]];
  const heading=input(['级别','Level'],'section',{options:kinds});
  const editor=element('div','module-stack');
  panel.append(heading.root,editor);
  function draw(){
    editor.replaceChildren();
    const name='\\'+heading.control.value;
    const records=session.records(headings).filter(record=>value(record)===name);
    for(const [command,mapped,defaults] of [
      ['titleformat',['字号、编号与格式','Type, numbers and format'],[name,'hang','\\normalfont\\large\\bfseries','\\the'+heading.control.value,'1em','','']],
      ['titlespacing',['缩进与间距','Indent and spacing'],[name,'0pt','3ex','2ex','']],
    ]){
      const record=records.findLast(item=>item.command===command);
      const labels=command==='titleformat'?
        [['形状','Shape'],['标题格式','Heading format'],['编号文本','Number text'],['编号间距','Number gap'],['标题前','Before title'],['标题后','After title']]:
        [['左边距','Left indent'],['段前','Before'],['段后','After'],['右边距','Right indent']];
      const controls=labels.map((label,index)=>input(label,record?value(record,index+1):defaults[index+1],{code:true}));
      const form=element('form','module-form'),feedback=status();
      form.append(columns(...controls.map(field=>field.root)),feedback.node,actions(
        ...(record?[button(['恢复文档类样式','Restore class style'],()=>{
          try{session.apply(session.change(headings,record,null));draw();}catch(error){feedback.show(error);}
        },{quiet:true})]:[]),button(['应用此覆盖','Apply override'],null,{type:'submit',primary:true})));
      submit(form,feedback,()=>{
        session.apply(loadPackage(session,'titlesec'),session.change(headings,record,[name,...controls.map(item=>item.control.value)],command));
        draw();
      });
      const section=disclosure(mapped,form);
      section.open=Boolean(record);
      editor.append(section);
    }
  }
  heading.control.onchange=draw;
  draw();
}

export function installDocumentSetup(bridge,open){
  return workspace('document-setup',['文档设置','Document Setup'],'settings',(view,dialog)=>{
    const session=documentModule(bridge,dialog);
    if(!session.full){
      view.append(empty(['请在主 TeX 文件中设置文档属性。','Edit document setup in the main TeX file.']));
      return;
    }
    const sections=[
      ['document',['文档','Document'],propertiesPane],['fonts',['字体','Fonts'],fontPane],
      ['language',['语言','Language'],languagePane],['page',['页面','Page'],pagesPane],['headings',['标题样式','Headings'],headingPane],
    ];
    const editor=tabs(['文档设置','Document setup'],sections,'document',(key,panel)=>{
      const content=element('div','module-page');
      panel.append(content);
      const redraw=()=>{
        content.replaceChildren();
        sections.find(([id])=>key===id)[2](content,session,redraw,surface=>{dialog.close();open(surface);});
      };
      redraw();
    });
    view.append(editor.nav,editor.panel);
  });
}
