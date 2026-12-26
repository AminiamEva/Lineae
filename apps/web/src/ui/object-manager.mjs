import {EditorView,keymap,lineNumbers,highlightActiveLine} from '@codemirror/view';
import {defaultKeymap,history,historyKeymap} from '@codemirror/commands';
import {sourceEolExtensions,sourceWithEndings} from '../editor/source-eol-state.js';
import {packageSettings} from '../../latex/package-settings.mjs';
import {documentModule} from '../../latex/module-document.mjs';
import {moduleEnvironmentEnd} from '../../latex/document-modules.mjs';
import {eolAt} from '../../latex/eol.mjs';
import {optionParts} from '../../latex/module-options.mjs';
import {packageDeclarations} from '../../latex/packages.mjs';
import {optionEditor} from './module-option-editor.mjs';
import {plotTable} from './module-plot-table.mjs';
import {appendObjectPreview} from './module-object-preview.mjs';
import {actions,bar,button,choiceRow,columns,disclosure,element,empty,group,input,search,split,status,submit,tabs,workspace} from './module-controls.mjs';
import {t} from './i18n.mjs';

const sections=[
  ['diagram-manager',['图表与绘图','Diagrams'],'drawing'],
  ['figure-settings',['图表题注','Captions'],'figure'],
  ['algorithm-manager',['算法','Algorithms'],'code'],
  ['listing-manager',['代码','Code'],'code'],
  ['frame-manager',['文本框','Boxes'],'borders'],
  ['argument-manager',['命令参数','Arguments'],'code'],
  ['scientific-manager',['单位与反应式','Units & reactions'],'subscript'],
];

function ordinary(field,label=field.label,overrides={}){
  const {root,control}=input(label,field.value,{
    code:true,lines:field.long?3:0,required:field.kind!=='optional'&&!field.allowEmpty,...overrides,
  });
  return {root,control,read:()=>control.value};
}
function options(field,choices=[]){
  return optionEditor(field.value,field.label,{choices});
}

function arrow(field){
  const parts=optionParts(field.value);
  const directions=['r','l','u','d','ur','ul','dr','dl','rr','ll','uu','dd'];
  const direction=parts?.find(part=>directions.includes(part.key)&&part.value===null);
  const caption=parts?.find(part=>/^"[^"]*"$/.test(part.key)&&part.value===null);
  if(field.value.trim()&&!direction)return ordinary(field);
  const heading=field.kind==='new-arrow'?['添加箭头','Add an arrow']:['箭头','Arrow'];
  const toward=input(['方向','Direction'],direction?.key??'',{options:[
    ['',field.kind==='new-arrow'?['无','None']:['方向','Direction']],
    ...directions.map(key=>[key,key]),
  ]});
  const value=input(['标注','Arrow label'],caption?.key.slice(1,-1)??'',{code:true});
  value.root.hidden=!toward.control.value;
  toward.control.onchange=()=>{value.root.hidden=!toward.control.value;};
  const root=disclosure(heading,toward.root,value.root);
  root.open=Boolean(direction);
  return {root,read(){
    if(!toward.control.value)return field.value;
    if(value.control.value.includes('"'))throw new Error('group');
    const tail=parts?.filter(part=>part!==direction&&part!==caption&&part.raw.trim()).map(part=>part.raw)??[];
    if(toward.control.value===direction?.key&&value.control.value===(caption?.key.slice(1,-1)??''))return field.value;
    return [toward.control.value,...(value.control.value?['"'+value.control.value+'"']:[]),...tail].join(',');
  }};
}

function tabulateDiagram(fields,controls){
  const grid=element('div','diagram-editor-grid'),cells=new Map();
  for(const [index,field] of fields.entries()){
    if(!field.grid)continue;
    const {row,column}=field.grid,key=row+':'+column;
    if(!cells.has(key)){
      const cell=element('div','diagram-editor-cell');
      cell.style.gridRow=String(row);
      cell.style.gridColumn=String(column);
      cells.set(key,cell);
    }
    cells.get(key).append(controls[index].root);
  }
  grid.append(...cells.values());
  return grid;
}

function drawingPanel(form,record){
  const {command,fields}=record;
  if(command==='tikzcd'&&fields.some(field=>field.grid)){
    const controls=fields.map(field=>field.diagramArrow?arrow(field):field.diagramNode?ordinary(field):options(field));
    form.append(group(['节点与连接','Nodes and connections'],tabulateDiagram(fields,controls)),
      disclosure(['图的整体选项','Diagram options'],controls[0].root));
    return controls;
  }
  if(/axis$/.test(command)&&fields.some(field=>field.coordinates)){
    const controls=fields.map(field=>field.coordinates?plotTable(field.value):field.kind==='optional'?options(field):ordinary(field));
    appendObjectPreview(form,fields,controls.map(item=>item.control));
    form.append(disclosure(['坐标轴与网格','Axes and grid'],controls[0].root));
    for(let index=1,series=1;index<fields.length;index+=2,series++){
      form.append(group(['曲线 '+series,'Series '+series],controls[index+1].root,
        disclosure(['曲线样式','Series style'],controls[index].root)));
    }
    return controls;
  }
  if(command==='chemfig'&&fields.some(field=>field.molecule)){
    const controls=fields.map(field=>field.bond!==undefined?ordinary(field,field.label,
      {options:[['-',['单键','Single']],['=',['双键','Double']],['~',['三键','Triple']]]}):ordinary(field));
    appendObjectPreview(form,fields,controls.map(item=>item.control));
    form.append(group(['原子与连接键','Atoms and bonds'],columns(...controls.slice(1).map(item=>item.root))),
      disclosure(['分子绘制选项','Molecule options'],controls[0].root));
    return controls;
  }
  const controls=fields.map(field=>field.kind==='optional'?options(field):ordinary(field));
  form.append(...controls.map(item=>item.root));
  return controls;
}

function algorithmPanel(form,session,record){
  const controls=record.fields.map(field=>ordinary(field)),steps=element('ol','module-algorithm-steps');
  for(const [index,item] of controls.slice(1).entries()){
    const field=record.fields[index+1],row=element('li');
    if(field.statement)row.append(element('code','module-step-command','\\'+field.statement));
    row.append(item.root);
    steps.append(row);
  }
  if(steps.childElementCount)form.append(group(['算法语句','Pseudocode'],steps));
  const config=controls[0].root;
  if(record.fields[0].kind==='environment')form.append(config);
  else form.append(disclosure(['算法选项','Algorithm options'],config));
  let append;
  if(record.command==='algorithmic'&&record.fields.some(field=>field.statement==='State')){
    const added=input(['语句内容','Statement text'],'',{code:true});
    form.append(disclosure(['添加语句','Append a statement'],added.root));
    append=change=>{
      const statement=added.control.value.trim();
      if(!statement)return change;
      const env=moduleEnvironmentEnd(change.insert,0,record.command);
      if(!env||/[\r\n]|\\(?:end|begin)\{/.test(statement))throw new Error('group');
      const eol=eolAt(session.text,record.from);
      const before=change.insert.slice(0,env.start);
      return {...change,insert:before+(/[\r\n]$/.test(before)?'':eol)+'\\State '+statement+eol+change.insert.slice(env.start)};
    };
  }
  return {controls,append};
}

function framePanel(form,record){
  const framed=record.command==='mdframed'||record.command==='mdfsetup';
  const keys=framed?[
    ['frametitle',['标题','Title'],'{}'],['linewidth',['线宽','Rule width'],'1pt'],['linecolor',['边线颜色','Border color'],'black'],
    ['backgroundcolor',['背景颜色','Fill color'],'white'],
  ]:[
    ['title',['标题','Title'],'{}'],['boxrule',['线宽','Rule width'],'1pt'],['colframe',['边线颜色','Border color'],'black'],
    ['colback',['背景颜色','Fill color'],'white'],['breakable',['允许跨页','Breakable']],
  ];
  if(record.fields[0].kind==='environment'){
    const source=ordinary(record.fields[0]);
    form.append(source.root);
    return [source];
  }
  const style=options(record.fields[0],keys);
  form.append(group(['边框、颜色和标题','Border, fill, and title'],style.root));
  return [style,...record.fields.slice(1).map(field=>({read:()=>field.value}))];
}

function captionPanel(form,record){
  if(record.command==='caption'||record.command==='subcaption'){
    const [short,caption]=record.fields;
    const full=ordinary(caption,['正文题注','Full caption'],{lines:4,required:false});
    const brief=ordinary(short,['图表目录中的短题注','Short caption for the list'],{lines:0});
    form.append(full.root,brief.root);
    return [brief,full];
  }
  if(record.command==='captionsetup'){
    const choiceValues=[...new Set(['figure','table','subfigure',record.fields[0].value].filter(Boolean))];
    const target=ordinary(record.fields[0],['作用对象','Applies to'],{options:[
      ['', ['所有题注','All captions']],...choiceValues.map(item=>[item,item]),
    ]});
    const style=options(record.fields[1],[
      ['labelfont',['标签字体','Label font'],'bf'],['labelsep',['标签分隔符','Label separator'],'colon'],
      ['font',['题注字号','Caption size'],'small'],['position',['题注位置','Caption position'],'bottom'],
    ]);
    form.append(target.root,style.root);
    return [target,style];
  }
  const controls=record.fields.map(field=>ordinary(field));
  form.append(columns(...controls.map(item=>item.root)));
  return controls;
}

function physicsPanel(form,{name},fields){
  const partial=['pdv','partialderivative','pderivative'].includes(name);
  if(partial||['dv','derivative','fdv','functionalderivative','fderivative'].includes(name)){
    const [slash,order,first,second,third]=fields,operand=fields.at(-1);
    // Unusual combinations keep independent slots in the normal argument editor.
    if(second.present&&operand.present||partial&&third.present&&order.present)return null;
    const kind=partial&&third.present?'mixed':second.present?'function':operand.present?'apply':'operator';
    const mode=input(['微分形式','Derivative form'],kind,{options:[
      ['operator',['算符','Operator']],['function',['函数','Function']],
      ['apply',['作用于表达式','Apply to expression']],
      ...(partial?[['mixed',['混合偏导','Mixed partial']]]:[]),
    ]});
    const style=input(['分式','Fraction'],slash.present?'slash':'stacked',{options:[
      ['stacked',['上下式','Stacked']],['slash',['斜式','Slash']],
    ]});
    const fn=input(['函数','Function'],second.present?first.value:operand.value,{code:true});
    const variable=input(['变量','Variable'],second.present?second.value:first.value,{code:true});
    const other=input(['第二变量','Second variable'],partial?third.value:'',{code:true});
    const degree=input(order.label,order.value,{code:true,placeholder:'1'});
    const hasFunction=()=>['mixed','function'].includes(mode.control.value);
    const mixed=()=>mode.control.value==='mixed';
    function layout(){
      fn.root.hidden=mode.control.value==='operator';
      other.root.hidden=!mixed();
      degree.root.hidden=mixed();
    }
    mode.control.onchange=layout;
    layout();
    form.append(columns(mode.root,style.root),fn.root,columns(variable.root,degree.root,other.root));
    return [
      {read:()=>style.control.value==='slash'?'':null},
      {read:()=>mixed()?null:degree.control.value||(!order.value&&order.present?'':null)},
      {read:()=>hasFunction()?fn.control.value:variable.control.value},
      {read:()=>hasFunction()?variable.control.value:null},
      ...(partial?[{read:()=>mixed()?other.control.value:null}]:[]),
      {read:()=>mode.control.value==='apply'?fn.control.value:null},
    ];
  }
  const sized=fields.some(field=>field.token);
  let size,flags=[];
  if(sized){
    const count=fields.findIndex(field=>field.kind!=='s');
    const tokens=fields.slice(0,count);
    if(tokens.filter(field=>field.present).length>1)return null;
    const key=field=>field.token??'*';
    size=input(['定界符大小','Delimiter size'],tokens.find(field=>field.present)?.token??
      (tokens[0].present?'*':''),{options:[['',['自动','Automatic']],...tokens.map(field=>[key(field),field.label])]});
    flags=tokens.map(field=>({read:()=>size.control.value===key(field)?'':null}));
    fields=fields.slice(count);
    if(fields[0].kind==='m'){
      const values=fields.map(field=>ordinary(field,field.label,{required:false}));
      form.append(size.root,columns(...values.map(field=>field.root)));
      return [...flags,...values];
    }
  }
  if(!['qty','quantity','mqty','matrixquantity','smqty','smallmatrixquantity',
    'grad','gradient','div','divergence','curl','laplacian'].includes(name))return null;
  const matrix=fields[0].kind==='s',delimited=fields.slice(matrix?1:0);
  if(delimited.filter(slot=>slot.present).length!==1)return null;
  const current=delimited.find(field=>field.present);
  const pair=field=>field.pair??'[]';
  const delimiter=input(['定界符','Delimiters'],pair(current),{
    options:delimited.map(field=>[pair(field),pair(field).split('').join(' … ')]),
  });
  const expression=input(matrix?['矩阵内容','Matrix entries']:['表达式','Expression'],current.value,{code:true,lines:matrix?4:2});
  const readers=delimited.map(field=>({read:()=>delimiter.control.value===pair(field)?expression.control.value:null}));
  if(matrix){
    const star=input(fields[0].label,'',{type:'checkbox'});
    star.control.checked=fields[0].present;
    readers.unshift({read:()=>star.control.checked?'':null});
    form.append(columns(delimiter.root,star.root));
  }else form.append(size?columns(delimiter.root,size.root):delimiter.root);
  form.append(expression.root);
  return [...flags,...readers];
}

function booktabsPanel(form,{name},fields){
  const defaults={toprule:'.08em',bottomrule:'.08em',midrule:'.05em',cmidrule:'.03em',addlinespace:'.5em'};
  const controls=fields.map((field,index)=>{
    if(name==='cmidrule'&&index===1){
      const choices=[['',['不裁短','None']],['l',['左端','Left']],['r',['右端','Right']],['lr',['两端','Both ends']]];
      let value=field.value;
      if(field.present&&!['l','r','lr'].includes(value)){
        choices.push(['original','('+value+')']);
        value='original';
      }
      const trim=input(field.label,value,{options:choices});
      return {root:trim.root,read:()=>trim.control.value==='original'?field.value:trim.control.value||null};
    }
    const optional=field.kind!=='m';
    const item=ordinary(field,field.label,{required:!optional,placeholder:optional?defaults[name]:name==='cmidrule'?'1-2':''});
    if(!optional)return item;
    return {root:item.root,read:()=>item.read()||(field.present&&field.value===''?'':null)};
  });
  form.append(...controls.map(control=>control.root));
  return controls;
}

// An absent option has no delimiters. Retain authored [] even when a
// different field is changed. Never manufacture a missing earlier slot.
function optionalValue(field){
  const edit=ordinary(field,field.label,{required:false,placeholder:['默认','Default']});
  return {...edit,read:()=>edit.control.value||(field.present&&!field.value?'':null)};
}

function argumentPanel(form,{definition,fields}){
  if(definition.package==='makebox'){
    const reference=ordinary(fields[1]),align=optionalValue(fields[2]),text=ordinary(fields[3]);
    form.append(columns(reference.root,align.root),text.root);
    return [{read:()=>''},reference,align,text];
  }
  if(definition.package==='dashrule'){
    const [raise,align,width,weight,pattern]=fields.map(field=>field.kind==='m'?ordinary(field):optionalValue(field));
    form.append(columns(width.root,weight.root),pattern.root,columns(raise.root,align.root));
    return [raise,align,width,weight,pattern];
  }
  if(definition.package==='bigdelim'){
    const [delimiter,rows,shift,width,label]=fields.map(field=>field.kind==='m'?ordinary(field):optionalValue(field));
    form.append(columns(delimiter.root,rows.root),columns(width.root,shift.root),label.root);
    return [delimiter,rows,shift,width,label];
  }
  if(definition.package==='wrapfig'){
    const args=fields.map(field=>field.kind==='m'?ordinary(field):optionalValue(field));
    const [lines,side,overhang,width]=args.slice(-4);
    if(args.length===5)form.append(args[0].root);
    form.append(columns(side.root,width.root),columns(lines.root,overhang.root));
    return args;
  }
  if(definition.package==='fancyref'){
    const [format,label]=fields;
    const choices=[['',['默认','Default']],['plain',['简洁','Plain']],['vario',['含相对页码','Relative page']]];
    if(format.value&&!choices.some(([value])=>format.value===value))choices.push([format.value,format.value]);
    const kind=input(format.label,format.value,{options:choices}),target=ordinary(label);
    form.append(columns(target.root,kind.root));
    return [{read:()=>kind.control.value||(format.present&&!format.value?'':null)},target];
  }
  if(definition.package==='booktabs')return booktabsPanel(form,definition,fields);
  if(definition.package==='contract'){
    const [field]=fields;
    const edits=options(field,[
      ['title',['标题','Title'],'{}'],['entry',['目录标题','Contents entry'],'{}'],
      ['head',['页眉','Running head'],'{}'],['number',['条款编号','Clause number'],'1'],
      ['noentry',['不列入目录','Omit from contents']],['nohead',['省略页眉','Omit heading']],
    ]);
    form.append(edits.root);
    return [{read:()=>edits.read()||(field.present&&!field.value?'':null)}];
  }
  if(definition.package==='steinmetz'){
    const [style,angle]=fields;
    const choices=[['',['默认','Default']],['0',['独立公式','Display']],['1',['行内公式','Text']],
      ['2',['上下标','Script']],['3',['二级上下标','Scriptscript']]];
    const custom=style.present&&!/^[0-3]$/.test(style.value);
    if(custom)choices.push(['original','['+style.value+']']);
    const size=input(style.label,custom?'original':style.value,{options:choices});
    const phase=ordinary(angle,angle.label);
    form.append(phase.root,size.root);
    return [{read:()=>size.control.value==='original'?style.value:size.control.value||null},phase];
  }
  if(definition.package==='scalerel'&&fields[0].kind!=='m'){
    const starred=fields[0].kind==='s',limit=fields[Number(starred)];
    const args=fields.slice(starred?2:1).map(field=>ordinary(field,field.label));
    const bound=ordinary(limit,limit.label,{required:false,placeholder:['默认','Default']});
    form.append(...args.map(item=>item.root),bound.root);
    const controls=[{read:()=>bound.read()||(limit.present&&!limit.value?'':null)},...args];
    if(starred){
      const hide=input(fields[0].label,'',{type:'checkbox'});
      hide.control.checked=fields[0].present;
      form.append(hide.root);
      controls.unshift({read:()=>hide.control.checked?'':null});
    }
    return controls;
  }
  if(definition.package==='physics'){
    const controls=physicsPanel(form,definition,fields);
    if(controls)return controls;
  }
  if(definition.paired){
    const [auto,fixed,...expressions]=fields;
    const sizes=[['',['原始大小','Natural']],['*',['自动','Automatic']],
      ...['\\big','\\Big','\\bigg','\\Bigg'].map(value=>[value,value])];
    let value=auto.present?'*':fixed.present?fixed.value:'';
    if(fixed.present&&!sizes.slice(2).some(([size])=>size===value)){
      value='original';
      sizes.push([value,'['+fixed.value+']']);
    }
    const size=input(['定界符大小','Delimiter size'],value,{options:sizes});
    const args=expressions.map(field=>ordinary(field,field.label,{lines:expressions.length===1?2:0,required:false}));
    form.append(group(definition.left+' … '+definition.right,size.root,...args.map(item=>item.root)));
    return [{read:()=>size.control.value==='*'?'':null},
      {read:()=>size.control.value==='original'?fixed.value:['','*'].includes(size.control.value)?null:size.control.value},...args];
  }
  const controls=fields.map((field,index)=>{
    const label=field.label;
    if(field.kind==='m')return ordinary(field,label,{required:false});
    const star=field.kind==='s';
    const toggle=input(star?label:['使用参数 '+(index+1),'Use argument '+(index+1)],'',{type:'checkbox'});
    toggle.control.checked=field.present;
    if(star)return {root:toggle.root,read:()=>toggle.control.checked?'':null};
    const option=ordinary(field,label,{required:false,placeholder:field.defaultValue??''});
    option.control.disabled=!field.present;
    toggle.control.onchange=()=>{
      option.control.disabled=!toggle.control.checked;
      if(toggle.control.checked)option.control.focus();
    };
    return {root:columns(toggle.root,option.root),read:()=>toggle.control.checked?option.read():null};
  });
  form.append(...controls.map(control=>control.root));
  return controls;
}

function listingPanel(form,record){
  const {command,fields}=record;
  const provider=command.startsWith('lst')?'listings':command.startsWith('mint')?'minted':'fancyvrb';
  const body=fields.at(-1);
  const controls=fields.slice(0,-1).map(field=>field.lexer||field.fixed?ordinary(field,field.label,{readOnly:field.fixed}):
    options(field,packageSettings[provider].choices));
  const host=element('div','module-listing');
  if(controls[1])form.append(controls[1].root);
  form.append(host);
  const editor=new EditorView({parent:host,doc:body.value,extensions:[
    lineNumbers(),highlightActiveLine(),history(),...sourceEolExtensions(body.value),
    keymap.of([{key:'Mod-Enter',run:()=>{if(!editor.composing)form.requestSubmit();return true;}},
      ...defaultKeymap,...historyKeymap]),
    EditorView.contentAttributes.of({'aria-label':t('代码','Code'),spellcheck:'false'}),
  ]});
  if(controls.length)form.append(disclosure(['排版选项','Listing options'],controls[0].root));
  controls.push({read(){
    if(editor.composing)throw new Error('composition');
    return sourceWithEndings(editor.state);
  }});
  return {controls,destroy:()=>editor.destroy()};
}

function scientificPanel(form,record){
  if(record.command==='sisetup'){
    const settings=options(record.fields[0],[
      ['per-mode',['组合单位的除法形式','Compound unit format'],'symbol'],
      ['round-mode',['舍入方式','Rounding mode'],'places'],['round-precision',['舍入精度','Rounding precision'],'2'],
      ['output-decimal-marker',['小数分隔符','Decimal marker'],'{.}'],
    ]);
    form.append(settings.root);
    return [settings];
  }
  const fields=record.fields.map(field=>field.optionList?options(field):ordinary(field));
  form.append(group(['数值、单位或反应式','Values, units, or reactions'],columns(...fields.filter((_,index)=>
    record.fields[index].kind!=='optional').map(item=>item.root))));
  for(const [index,field] of record.fields.entries())if(field.kind==='optional')form.append(disclosure(field.label,fields[index].root));
  return fields;
}

const defaults={
  'figure-settings':['caption','captionsetup',['设置题注默认格式','Set caption defaults'],captionPanel],
  'scientific-manager':['siunitx','sisetup',['设置单位默认格式','Set unit defaults'],scientificPanel],
};

const renderers={
  'argument-manager':argumentPanel,'diagram-manager':drawingPanel,'figure-settings':captionPanel,'frame-manager':framePanel,'scientific-manager':scientificPanel,
};
const snippet=value=>value?.trim().replace(/\s+/g,' ').slice(0,56);
function titleOf(record){
  if(record.fields.at(-1)?.listing)return record.command+' · '+(snippet(record.fields.at(-1).value)||'…');
  if(record.command==='chemfig')return snippet(record.label)||'\\chemfig';
  if(record.command==='caption'||record.command==='subcaption')return snippet(record.fields[1].value)||'\\'+record.command;
  if(!record.environment)return snippet(record.source);
  return '\\begin{'+record.command+'}';
}

function objects(view,session,id,glyph,drawingAction){
  const side=element('aside'),detail=element('section','module-object-detail'),list=element('div','module-choice-list');
  let records=session.records(id),current,query='',destroy;
  const filter=search(['搜索对象或内容','Find an object or its text'],value=>{query=value;draw();});
  const setup=defaults[id],define=setup&&session.full?button(setup[2],editDefaults,{quiet:true,glyph:'settings'}):null;
  side.append(filter,...(define?[define]:[]),list);
  view.append(split(side,detail));
  function editDefaults(){
    const [pkg,command,label,renderer]=setup;
    const form=element('form','module-form'),feedback=status();
    const body={value:'',kind:'required',label:['默认选项','Default options']};
    const fields=command==='sisetup'?[body]:[{value:'',kind:'optional',label:['作用对象','Applies to']},body];
    current=null;
    draw();
    const controls=renderer(form,{command,fields});
    form.append(feedback.node,actions(button(label,null,{type:'submit',primary:true})));
    detail.replaceChildren(form);
    submit(form,feedback,()=>{
      const values=controls.map(item=>item.read());
      if(!values.at(-1).trim()){
        feedback.show(['请添加至少一个选项。','Add at least one option.']);
        return;
      }
      const load=packageDeclarations(session.preamble).some(item=>item.name===pkg&&!item.opaque)?null:
        session.change('package-manager',null,['',pkg],'usepackage');
      session.apply(load,session.change(id,null,values,command));
      records=session.records(id);
      select(records.find(record=>record.command===command));
    });
  }
  function draw(){
    if(define)define.hidden=records.some(record=>record.command===setup[1]);
    const items=records.filter(record=>[record.command,record.label,record.source,record.definition?.origin??''].some(value=>value.toLowerCase().includes(query)));
    list.replaceChildren(...items.map(record=>{
      const {line}=session.location(record.from);
      const origin=record.definition?.origin;
      const prefix=origin?.endsWith('.sty')?origin+' · ':'';
      return choiceRow(titleOf(record),prefix+t('第 '+line+' 行','Line '+line),
        ()=>select(record),{active:record===current,glyph});
    }));
    if(!items.length)list.append(empty(['此视图没有对象。','No objects in this view.']));
  }
  function select(record){
    destroy?.();
    destroy=null;
    current=record;
    draw();
    detail.replaceChildren();
    if(!record){
      detail.append(empty(['这个文件中没有可编辑的对象。','There are no editable objects of this type in this file.']));
      return;
    }
    const jump=button(['定位源码','Go to source'],()=>session.jump(record.from,record.to),{glyph:'code',quiet:true});
    const ribbon=bar(element('h3','module-record-name',titleOf(record)),jump);
    const definition=record.definition;
    if(Number.isInteger(definition?.from)&&Number.isInteger(definition.to))
      ribbon.insertBefore(button(['定位定义','Go to definition'],()=>session.jump(definition.from,definition.to),
        {glyph:'code',quiet:true}),jump);
    const openDrawing=['tikzpicture','circuitikz'].includes(record.command)&&drawingAction(record);
    if(openDrawing)
      ribbon.insertBefore(button(['打开绘图画布','Open drawing canvas'],openDrawing,{glyph:'drawing',quiet:true}),jump);
    detail.append(ribbon);
    const form=element('form','module-form'),feedback=status();
    detail.append(form);
    let controls,append;
    if(record.signature){
      controls=record.fields.map((field,i)=>{
        // Do not give a hidden optional caption a new positional meaning.
        if(record.call.slots[i].kind==='s'||field.missing&&id!=='task-settings')return {read:()=>field.value};
        const control=ordinary(field,field.label,{lines:field.pair?0:2,required:false});
        form.append(control.root);
        return control;
      });
    }else if(id==='algorithm-manager')({controls,append}=algorithmPanel(form,session,record));
    else if(id==='listing-manager')({controls,destroy}=listingPanel(form,record));
    else controls=renderers[id](form,record);
    form.append(feedback.node,actions(button(['应用','Apply'],null,{type:'submit',primary:true})));
    submit(form,feedback,()=>{
      const change=session.change(id,record,controls.map(item=>item.read()));
      session.apply(append?append(change):change);
      records=session.records(id);
      select(records.find(item=>item.command===record.command&&item.from===record.from)??records[0]);
    });
  }
  const structured=record=>id==='diagram-manager'?record.fields.some(field=>field.grid||field.coordinates||field.molecule):
    id==='algorithm-manager'&&record.command==='algorithmic';
  select(records.find(structured)??records[0]);
  return ()=>destroy?.();
}

export function installObjectManager(bridge){
  return workspace('document-objects',['对象','Objects'],'drawing',(view,dialog)=>{
    const session=documentModule(bridge,dialog);
    if(!session.editable){
      view.append(empty(['打开 TeX 文档以编辑对象。','Open a TeX file to edit its objects.']));
      return;
    }
    const available=session.text.includes('\\begin{tasks}')&&session.records('task-settings').length?
      [...sections,['task-settings',['任务','Tasks'],'list']]:sections;
    const visible=available.filter(([id])=>id!=='argument-manager'||session.records(id).length);
    const first=visible.find(([id])=>session.records(id).length)?.[0]??sections[0][0];
    let cleanup;
    dialog.addEventListener('close',()=>cleanup?.(),{once:true});
    const editor=tabs(['对象类型','Object type'],visible,first,(id,panel)=>{
      cleanup?.();
      cleanup=objects(panel,session,id,
      visible.find(([key])=>key===id)[2],record=>{
        const request=bridge.read();
        if(request.text!==session.text||!bridge.hasDrawing?.(request,record))return;
        return ()=>{
          dialog.close();
          if(!bridge.openDrawing(request,record))bridge.openSource(request,record.from,record.to);
        };
      });
    });
    view.append(editor.nav,editor.panel);
  });
}
