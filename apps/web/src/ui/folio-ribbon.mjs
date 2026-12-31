import {fontSizes} from '../../folio/prose.mjs';
import {templates} from '../../folio/math-commands.mjs';

const commands={
  '↶':'undo','↷':'redo',Find:'find','¶':'marks',
  B:'bold',I:'italic',U:'underline',S:'strike','x₂':'subscript','x²':'superscript',
  清除格式:'clear',code:'mono',sc:'smallcaps',box:'box',quote:'quote',hr:'rule',
  左对齐:'flushleft',居中:'center',右对齐:'flushright',两端对齐:'justify',
  减少缩进:'outdent',增加缩进:'indent',列表降一级:'indent',列表升一级:'outdent',
  itemize:'itemize',enumerate:'enumerate',figure:'image',代码块:'codeBlock',
  '$':'inline','$$':'display',equation:'numbered',
};
const tableCommands={
  '＋ Row':'row','＋ Column':'column','－ Row':'removeRow','－ Column':'removeColumn',
  删除表格:'deleteTable',左:'leftCell',中:'centerCell',右:'rightCell',
};
const matrixCommands={'＋ Row':'addRow','＋ Column':'addColumn','－ Row':'removeRow','－ Column':'removeColumn'};
const fileCommands={
  new:'new',open:'open',save:'save',saveAs:'save-as',download:'zip',exportPdf:'pdf',
  startPage:'leave',templates:'leave',saveAll:'leave',close:'leave',assets:'leave',
  'project-open':'leave','project-new':'leave',
};

// Values here name existing Folio palette operations. Only recognised
// operations can reach the paper. For example a table label is a different
// operation from a cross-reference inserted into prose.
const prose={
  insert:{newpage:'newpage',appendix:'appendix'},
  reference:{title:'title',author:'author',date:'date',label:'label',ref:'ref',eqref:'eqref',cite:'cite',fn:'footnote',toc:'toc'},
  format:{'\\LaTeX':'LaTeX','\\TeX':'TeX'},
};
const passthrough=new Set(['undo','redo','find','marks','leave','new','open','save','save-as','zip','pdf']);
// Keep the original family choices, but route them only to the generic TeX
// families already used by v0.4's serializer and Folio's manuscript.
const fontFamilies={
  'Latin Modern Roman':'roman',Georgia:'roman','Times New Roman':'roman',Cambria:'roman','Palatino Linotype':'roman',SimSun:'roman','Songti SC':'roman',
  Arial:'sans','Segoe UI':'sans','Microsoft YaHei':'sans','Helvetica Neue':'sans',Verdana:'sans',Calibri:'sans',
  'Latin Modern Mono':'mono',Consolas:'mono','Courier New':'mono',monospace:'mono',
};
const familyDisplay={roman:'Latin Modern Roman',sans:'Arial',mono:'Latin Modern Mono'};

// These fields affect chrome outside the command surface. For any new
// editing capability, default to refreshing all groups until classified.
const presentation=new Set(['page','pages','phase','status','zoom','linked','cjk','native','canEnableCtex','sourceFocused','tableCreations']);
const owner=new Map([['canExport','files'],['canUndo','home'],['canRedo','home'],['graphic','image'],
  ['graphicNaturalWidth','image'],['graphicNaturalHeight','image'],['graphicTextWidth','image'],
  ['tableRules','table'],['spanned','table'],['verticalFirstRow','table'],['fitPage','table'],['canFitPage','table']]);
export function changedFolioGroups(next,previous){
  if(!next||!previous)return;
  const groups=new Set();
  for(const key of new Set([...Object.keys(next),...Object.keys(previous)])){
    if(next[key]===previous[key]||presentation.has(key))continue;
    if(!owner.has(key))return;
    groups.add(owner.get(key));
  }
  return groups;
}

// Only dispatch to the foreground editor. In particular a button supported
// by the parked Source toolbar need not have a safe Folio equivalent.
export function folioControl(group,control,refs,state){
  const route=resolve(group,control,refs,state);
  if(!route)return null;
  // The image panel has its own validated patch path. A full graphic
  // selection must not be consumed by a prose or formula insertion.
  const blocked=state.paperBlocked||state.image&&route.key!=='clipboard';
  const unavailable=state.loading||state.composing||blocked&&!passthrough.has(route.key);
  return unavailable?{...route,disabled:true}:route;
}

function resolve(group,control,refs,state){
  const {sourceAction:action,style,documentAction,tool,symbolGroup,shortcut,zhTitle,formatAttribute,folioAction}=control.dataset;
  if(group==='insert'&&['theorem','definition','lemma','proof'].includes(action))
    return {key:'theoremWrap',value:action,disabled:state.math||!state.canWrapTheorem};
  const name=prose[group]?.[action];
  if(typeof name==='string')return {key:'prose',value:name,
    disabled:state.math||state.hasSelection||state.table&&['toc','newpage','appendix'].includes(name)};
  if(group==='home'){
    for(const value of ['cut','copy','paste']){
      if(control===refs[value])return {key:'clipboard',value,disabled:state.math||value!=='paste'&&!state.hasSelection};
    }
    if(control===refs.highlight)return {key:'highlightPalette',disabled:state.math,pressed:!!state.highlight};
    if(zhTitle==='文字颜色')return {key:'colorPalette',disabled:state.math};
    if(formatAttribute==='fontFamily'){
      const key=Object.hasOwn(fontFamilies,control.value)?fontFamilies[control.value]:null;
      return key?{key,display:familyDisplay[state.fontFamily]??'Latin Modern Roman',disabled:state.math}:null;
    }
    const size=state.size??10;
    if(formatAttribute==='fontSize'){
      const value=Number.parseFloat(control.value);
      return {key:'size',value,display:size+'pt',disabled:state.math};
    }
    if(control===refs.fontGrow||control===refs.fontShrink){
      const value=control===refs.fontGrow?fontSizes.find(n=>n>size):fontSizes.findLast(n=>n<size);
      return {key:'size',value,disabled:state.math||!value};
    }
  }
  if(group==='files'){
    const key=fileCommands[documentAction||tool||control.id];
    return key?{key,disabled:key==='pdf'&&!state.canExport}:null;
  }
  if(group==='home'&&style){
    const value=style==='normal'?'paragraph':style;
    if(!['paragraph','chapter','section','subsection','subsubsection'].includes(value))return null;
    return {key:'style',value,disabled:state.math||state.table,pressed:state.style===value};
  }
  if(group==='math'){
    if(['align','align*','gather','multline'].includes(action))
      return {key:'environment',value:action,disabled:state.math||state.table||state.hasSelection};
    if(symbolGroup)return {key:'formula',value:'\\'+action};
    const name=shortcut?.startsWith('math.')?shortcut.slice(5):action;
    if(templates[name])return {key:'formula',value:templates[name]};
  }
  if(folioAction==='tableRule'){
    const key=control.dataset.tableRule,current=state.tableRules?.[key];
    const checkbox=control.type==='checkbox';
    return {key:folioAction,value:{key,value:checkbox?control.checked:control.value},
      ...(checkbox?{checked:current===true}:{display:current??''}),
      disabled:state.math||!state.table||current==null};
  }
  if(folioAction==='verticalFirstRow')return {key:'verticalFirstRow',checked:state.verticalFirstRow===true,
    disabled:state.math||!state.table||state.verticalFirstRow==null};
  if(folioAction==='tableCaptionEnabled')return {key:folioAction,checked:state.tableCaption!=null,
    disabled:state.math||!state.table||!state.canCaption};
  if(folioAction==='tableCaption')return {key:folioAction,value:control.value,display:state.tableCaption??'',
    disabled:state.math||!state.table||!state.canEditCaption};
  if(folioAction==='fitPage')return {key:'fitPage',checked:!!state.fitPage,
    disabled:state.math||!state.table||!state.canFitPage};
  if(action==='▦')return {key:'table',value:{rows:2,cols:2},disabled:state.math||state.table||state.hasSelection};
  if(tableCommands[action]){
    if(state.math&&matrixCommands[action])return {key:matrixCommands[action],disabled:!state.inArray};
    const key=tableCommands[action];
    return {key,disabled:state.math||!state.table||!!state.spanned&&key!=='deleteTable'||key==='removeRow'&&state.rows<=1||key==='removeColumn'&&state.cols<=1};
  }
  let key=commands[action];
  if(group==='home'&&!key){
    if(control===refs.clearFormatting)key='clear';
    else if(control===refs.align.left)key='flushleft';
    else if(control===refs.align.center)key='center';
    else if(control===refs.align.right)key='flushright';
    else if(control===refs.align.justify)key='justify';
    else if(zhTitle==='减少缩进'||zhTitle==='增加缩进')key=commands[zhTitle];
  }
  if(!key)return null;
  if(key==='undo'||key==='redo')return {key,disabled:key==='undo'?!state.canUndo:!state.canRedo};
  const disabled=state.math&&!['bold','italic','underline','superscript','subscript','marks','find'].includes(key);
  return {key,disabled,pressed:state[key]};
}
