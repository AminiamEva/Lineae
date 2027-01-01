import {gridControl} from '../../folio/grid-controls.mjs';
import {tableControl} from './folio-table.mjs';
import {fontSizes} from '../../folio/font-sizes.mjs';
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
const referenceCommands={label:'label',ref:'ref',refs:'refs',eqref:'eqref',fn:'footnote',cite:'cite',toc:'toc'};
const fieldCommands={'\\left':'left','\\right':'right',单括号:'literalFence',公式换行:'newline',退出公式:'exit'};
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

export function installFolioLinks(panel,t){
  const grid=panel.querySelector('[data-ribbon-group="reference-links"] .ribbon-command-grid');
  const controls=[['link','链接','Link'],['unlink','取消链接','Unlink']].map(([sourceAction,zh,en])=>{
    const button=document.createElement('button');
    button.type='button';button.hidden=true;
    Object.assign(button.dataset,{sourceAction,zh,en});
    button.textContent=t(zh,en);
    button.addEventListener('mousedown',event=>event.preventDefault());
    grid.append(button);
    return button;
  });
  return state=>{
    if(controls[0].hidden===!state)return;
    for(const control of controls)control.hidden=!state;
    panel.refreshLayout({remeasure:true});
  };
}

// Only dispatch to the foreground editor. In particular a button supported
// by the parked Source toolbar need not have a safe Folio equivalent.
export function folioControl(group,control,refs,state){
  const command=ribbonCommand(group,control,refs,state);
  if(!state.xe&&state.grid&&command&&!gridControl(command.key))command.disabled=true;
  return command;
}

function ribbonCommand(group,control,refs,state){
  const {sourceAction:action,style,documentAction,tool,symbolGroup,shortcut,zhTitle}=control.dataset;
  if(group==='image'&&state.xe)return {key:'host',disabled:!state.picture||state.view==='source'||state.sourceFocused||!refs.imagePanel?.enabledForPicture(control,state)};
  if(group==='modules'&&control.hasAttribute('aria-controls'))return {key:'module'};
  if(!state.xe&&control===refs.continueTablesButton)
    return {key:'menu',disabled:!state.lua||state.native,pressed:state.continuedTables};
  if(group==='files'){
    if(tool==='language'||action==='导入 YAML'||action==='导出 YAML')return {key:'host'};
    const key=fileCommands[documentAction||tool||control.id];
    return key?{key,disabled:key==='pdf'&&!state.canExport}:null;
  }
  if(group==='home'&&state.xe){
    const paragraph=!state.canParagraph;
    if(control.dataset.formatAttribute==='fontFamily')return {key:'fontFamily',disabled:!state.canSetCharacter,
      displayValue:state.fontFamily??'',value:control.value};
    if(control===refs.colorControl)return {key:'textColor',disabled:!state.canSetCharacter};
    if(control===refs.highlight)return {key:'highlight',disabled:!state.canHighlight};
    if(control===refs.formatPainter)return {key:'formatPainter',disabled:!state.canSetCharacter&&!state.painting,pressed:!!state.painting};
    if(control===refs.border)return {key:'paragraphBorder',disabled:paragraph,pressed:state.paragraphBorder};
    const split=control.closest?.('.rb-split,.rb-large-wrap');
    const main=split?.firstElementChild;
    if(main&&main!==control){
      if(control.dataset.folioOff)return null;
      const disabled=main===refs.paste?!state.paperClipboard:
        main===refs.underline||main===refs.strike?!state.canSetCharacter:
        main===refs.bullets||main===refs.numbering?paragraph&&state.kind!=='list':paragraph;
      return {key:'host',disabled};
    }
    if(control===refs.spacing||control===refs.paragraphSpacing||control===refs.sort||control===refs.shading)
      return {key:'host',disabled:paragraph};
  }else if(group==='home'){
    if(control.homeOwner){
      const main=folioControl(group,control.homeOwner,refs,state);
      return main&&{key:'menu',disabled:main.disabled};
    }
    const paragraph=state.math||!state.paragraphReady;
    if(control===refs.formatPainter)return {key:'formatPainter',pressed:!!state.painter,
      disabled:!state.lua||!state.painter&&!state.canPaint};
    if(control===refs.border)return {key:'paragraphEdit',value:{key:'border'},pressed:!!state.border,disabled:paragraph};
    if(control===refs.highlight)return {key:'highlight',disabled:state.math||!state.canHighlight};
    if(control.classList?.contains('color-control'))return {key:'color',disabled:state.math||!state.canSetColor};
    if(control.dataset.formatAttribute==='fontFamily')return {key:'fontFamily',value:control.value,
      displayValue:state.fontFamily??'',disabled:state.math||!state.canSetFontFamily};
    if(control.homeCommand){
      const {name,args}=control.homeCommand,first=args[0];
      if(name==='paste')return {key:'paste',value:first,disabled:!state.paperClipboard};
      if(name==='strike')return {key:'strike',disabled:state.math};
      if(name==='underlineStyle')return {key:name,value:first,disabled:state.math||!state.lua};
      if(name==='numberStyle'||name==='bulletStyle'){
        const value=name==='bulletStyle'?first:({decimal:'1.','lower-alpha':'a.','upper-alpha':'A.',
          'lower-roman':'i.','upper-roman':'I.','cjk-heavenly-stem-bare':'天干',
          'cjk-ideographic-comma':'中文','circled-decimal-bare':'圈'})[first];
        return {key:'listFormat',value,disabled:state.math||!value||!['paragraph','list'].includes(state.kind)};
      }
      if(['lineSpacing','paragraphSpacing','paragraphShading','sort'].includes(name))
        return {key:'paragraphEdit',disabled:paragraph||name==='sort'&&!state.hasSelection,
          value:{key:name==='paragraphShading'?'shading':name,value:name==='paragraphSpacing'?args:first}};
    }
  }
  if(group==='home'&&(control.dataset.formatAttribute==='fontSize'||control===refs.fontGrow||control===refs.fontShrink)){
    const displayValue=state.fontSize??'';
    const disabled=state.math||!state.canSetFontSize;
    if(control.dataset.formatAttribute==='fontSize')return {key:'fontSize',value:control.value,displayValue,disabled};
    const current=parseFloat(displayValue);
    const size=control===refs.fontGrow?fontSizes.find(n=>n>current+.01):fontSizes.findLast(n=>n<current-.01);
    return {key:'fontSize',value:size&&size+'pt',disabled:disabled||!size};
  }
  if(group==='home'&&style){
    const value=style==='normal'?'paragraph':style;
    if(!['paragraph','chapter','section','subsection','subsubsection'].includes(value))return null;
    return {key:'style',value,disabled:state.math||state.table,pressed:state.style===value};
  }
  if(group==='layout'){
    if(control===refs.layoutBefore||control===refs.layoutAfter){
      const key=control===refs.layoutBefore?'spaceBefore':'spaceAfter';
      if(state.xe)return {key,disabled:!state.canParagraph,displayValue:state[key],value:control.value};
      return {key:'paragraphEdit',value:{key,value:control.value},displayValue:state[key]??'0pt',disabled:state.math||!state.paragraphReady};
    }
    const field=control===refs.pagePaper?'paper':control===refs.pageOrientation?'orientation':
      control===refs.pageMarginPreset?'preset':control===refs.pageMarginTop?'top':
      control===refs.pageMarginRight?'right':control===refs.pageMarginBottom?'bottom':
      control===refs.pageMarginLeft?'left':control===refs.layoutColumns?'columns':
      control===refs.columnLengths?.get('columnsep')?'columnsep':
      control===refs.columnLengths?.get('columnseprule')?'columnseprule':null;
    if(field)return {key:'pageSetup',disabled:state.math||!state.pageSetup,
      displayValue:state.pageSetup?.[field]??'',value:{field,value:control.value}};
    const disabled=state.math||state.kind!=='paragraph'||!state.columnsReady;
    if(control===refs.layoutLocalColumns||control===refs.balanceColumns)return {key:'localOption',disabled};
    if(control===refs.insertColumnsButton)return {key:'columns',disabled,
      value:{count:Number(refs.layoutLocalColumns.value),starred:!refs.balanceColumns.checked}};
    if(control===refs.breakColumn)return {key:'columnBreak',disabled:disabled||state.hasSelection||!state.inColumns};
  }
  if(group==='insert'&&state.xe&&['TikZ','CircuiTikZ'].includes(action))
    return {key:'host',disabled:!state.canParagraph||state.hasSelection};
  if(group==='insert'&&state.xe&&action==='子图')return {key:'subfigures',disabled:!state.canParagraph||state.hasSelection};
  if(group==='insert'&&action==='子图')
    return {key:'subfigure',disabled:!state.lua||state.math||state.hasSelection||state.view==='source'};
  if(group==='insert'&&(action==='TikZ'||action==='CircuiTikZ'))
    return {key:'menu',disabled:!state.lua||state.math||state.hasSelection||!state.paragraphReady||state.view==='source'};
  if(group==='insert'&&['theorem','proof','definition','lemma'].includes(action))
    return {key:action,disabled:state.math||!state.canWrapTheorem};
  if(group==='insert'&&(action==='newpage'||action==='appendix')){
    return {key:action,disabled:state.math||state.kind!=='paragraph'||state.hasSelection};
  }
  if(group==='reference'){
    if(['title','author','date','short','大纲'].includes(action))
      return {key:'ribbonField',value:action==='大纲'?'outline':action,disabled:state.math||action==='short'&&state.kind!=='heading'};
    if(action==='link'||action==='unlink')return {key:action,disabled:state.math};
    if(Object.hasOwn(referenceCommands,action))
      return {key:'prose',value:referenceCommands[action],disabled:state.math||state.hasSelection||action==='toc'&&state.table};
  }
  if(group==='format'&&(action==='\\LaTeX'||action==='\\TeX'))
    return {key:'prose',value:action.slice(1),disabled:state.math||state.hasSelection};
  if(group==='format'&&['1.','a.','A.','I.','甲','切换标记','desc','•'].includes(action))
    return {key:action==='desc'||action==='•'?'ribbonField':'listFormat',value:action,
      disabled:state.math||state.table||!['paragraph','list'].includes(state.kind)&&!(action==='切换标记'&&state.kind==='heading')};
  if(group==='math'){
    if(action==='equation label')return {key:'ribbonField',value:'equationLabel',disabled:!state.math&&state.kind!=='math'};
    if(Object.hasOwn(fieldCommands,action))return {key:'mathField',value:fieldCommands[action],disabled:!state.math};
    if(['align','align*','gather','multline'].includes(action))
      return {key:'mathEnvironment',value:action,disabled:state.math||state.table||state.hasSelection};
    if(symbolGroup)return {key:'formula',value:'\\'+action};
    const name=shortcut?.startsWith('math.')?shortcut.slice(5):action;
    if(templates[name])return {key:'formula',value:templates[name]};
  }
  if(action==='▦')return {key:'table',value:{rows:2,cols:2},disabled:state.math||state.table||state.hasSelection};
  if(group==='table'){
    if(state.xe){
      if(action==='续表')return {key:'continueTable',disabled:state.continuation==null,pressed:state.continuation===true};
      if(control===refs.tableFitPage)return {key:'fitTable',checked:!!state.fitted,disabled:!state.canFitTable};
      const field=refs.tableFields?.get(control);
      if(field){
        const setting=state.tableSettings?.[field],toggle=control.type==='checkbox';
        const checked=field==='captionEnabled'?setting??state.tableSettings?.caption!=null:!!setting;
        return {key:'tableSetting',value:{field,value:toggle?control.checked:control.value},
          ...(toggle?{checked}:{displayValue:setting??''}),disabled:setting==null};
      }
      if(action==='线宽')return {key:'ruleWidth',disabled:!state.tableSettings};
      if(action==='merge')return {key:'mergeCells',disabled:!state.canMergeCells};
      if(action==='split')return {key:'splitCell',disabled:!state.canSplitCell};
    }else{
      const tool=tableControl(control,refs,state);
      if(tool)return tool;
    }
    const key=({边框:'borders',booktabs:'booktabs',题注:'tableCaption',label:'tableLabel'})[action];
    if(key)return {key,disabled:state.math||!state.table||!!state.tableFamily||key==='tableLabel'&&state.tableHasCaption===false};
  }
  if(tableCommands[action]){
    if(state.math&&matrixCommands[action]){
      const key=matrixCommands[action];
      const allowed={addColumn:state.matrixCanAddColumn,removeRow:state.matrixCanRemoveRow,removeColumn:state.matrixCanRemoveColumn};
      return {key,disabled:!state.inArray||allowed[key]===false};
    }
    const key=tableCommands[action];
    if(state.tableFamily&&key!=='deleteTable'&&(state.tableFamily!=='tblr'||key.endsWith('Cell')))return null;
    return {key,disabled:state.math||!state.table||key==='removeRow'&&state.rows<=1||key==='removeColumn'&&state.cols<=1};
  }
  let key=commands[action];
  if(group==='home'&&!key){
    if(control===refs.paste)return {key:'paste',disabled:!state.paperClipboard};
    if(control===refs.cut||control===refs.copy)
      return {key:control===refs.cut?'cut':'copy',disabled:!state.paperClipboard||!state.hasSelection};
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
