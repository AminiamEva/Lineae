import {leaveEnvironment,clearEmptyScripts,splitRows,eraseArrayBoundary} from '../src/editor/math-navigation.mjs';
import {readDelimiterPair} from '../src/editor/delimiter-input.js';
import {wrapMathWithDelimiters} from '../latex/delimiters.mjs';
import {mathFontStyles} from '../src/editor/math-formatting.js';
import {mathSymbols} from '../latex/math-symbols.mjs';
import {matrixNames} from './math-tools.mjs';
import {mathCommandCatalog} from '../latex/command-catalog.mjs';

const operators='sum int prod iint iiint oint oiint'.split(' ');
export const templates={
  frac:'\\frac{#?}{#?}',sqrt:'\\sqrt{#?}',sum:'\\sum',int:'\\int',
  pmatrix:'',cases:'',matrix:'',prod:'\\prod',
  indexedRoot:'\\sqrt[#?]{#?}',dfrac:'\\dfrac{#?}{#?}',tfrac:'\\tfrac{#?}{#?}',binom:'\\binom{#?}{#?}',
  leftparen:'\\left(#?\\right)',leftbracket:'\\left[#?\\right]',leftbrace:'\\left\\{#?\\right\\}',
  leftdot:'\\left.#?\\right|',rightdot:'\\left|#?\\right.',abs:'\\left|#?\\right|',
  operatorname:'\\operatorname{#?}',text:'\\text{#?}',displaystyle:'{\\displaystyle #?}',textstyle:'{\\textstyle #?}',
  left:'',right:'',superscript:'^{#?}',subscript:'_{#?}',backslash:'\\backslash',space:'\\space',
};
for(const name of 'matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix smallmatrix cases aligned gathered'.split(' ')){
  const row=name==='gathered'?'#?':'#? & #?';
  templates[name]='\\begin{'+name+'}'+row+'\\\\ '+row+'\\end{'+name+'}';
}
for(const name of [...Object.keys(mathFontStyles),'boldsymbol','overline','underline','bar','hat','widehat','tilde','widetilde','acute','breve','check','grave','vec','dot','ddot','boxed','overbrace','underbrace']){
  templates[name]='\\'+name+'{#?}';
}
for(const name of operators)templates[name]='\\'+name+' #?';
const symbols=new Set([...mathSymbols,...mathCommandCatalog.map(m=>m.name)]);
const aliases={bold:'mathbf',italic:'mathit',op:'operatorname',rightparen:'leftparen',fraction:'frac',root:'sqrt'};
const matrixCommands={addRow:'addRowAfter',addColumn:'addColumnAfter',removeRow:'removeRow',removeColumn:'removeColumn'};
const slots='\\placeholder{}';
export const matrixTypes=['matrix','pmatrix','bmatrix','Bmatrix','vmatrix','Vmatrix','smallmatrix'];

function select(field,range){
  field.selection={ranges:[range],direction:'forward'};
}

export function arrayAt(field){
  for(let a=field._mathfield.model.at(field.position);a;a=a.parent)if(a.type==='array')return a;
  return null;
}

export function arrayPosition(field,array){
  let at=field._mathfield.model.at(field.position);
  if(at===array)at=array.rows.at(-1)?.findLast(Boolean)?.[0];
  while(at&&at.parent!==array)at=at.parent;
  if(Array.isArray(at?.parentBranch))return at.parentBranch;
}

export function canEditArray(array,name){
  if(!array)return false;
  if(name==='removeRow')return array.rowCount>1;
  if(name==='removeColumn')return array.colCount>array.minColumns;
  // MathLive gives cases the ten-column default for matrices. amsmath
  // implements it with a fixed pair of expression and condition columns.
  if(name==='addColumn')return array.colCount<(array.environmentName==='cases'?2:array.maxColumns);
  return name==='addRow';
}

function editArray(field,name){
  const array=arrayAt(field);
  if(!canEditArray(array,name))return false;
  const math=field._mathfield,{model,undoManager:history}=math;
  const {rowCount,colCount}=array;
  const before=history.stack[history.index],selection=before?.selection;
  // A caret on the closing delimiter belongs to the parent list in
  // MathLive. Run the command from the last cell to avoid wrapping the
  // entire formula in an unrelated split/displaylines environment.
  if(model.at(field.position)===array){
    const last=array.rows.at(-1)?.findLast(Boolean)?.at(-1);
    if(!last||last.parent!==array)return false;
    field.position=model.offsetOf(last);
  }
  const row=arrayPosition(field,array)?.[0];
  field.executeCommand(matrixCommands[name]);
  if(rowCount===array.rowCount&&colCount===array.colCount)return false;
  // MathLive moves the cells but leaves explicit \\[length] gaps at
  // their old indices. Each gap follows its row. Copy the array so that
  // the pre-edit snapshot retains the original gap positions.
  if(row!=null&&rowCount!==array.rowCount&&array.rowGaps?.some(g=>g?.dimension)){
    const gaps=array.rowGaps.slice();
    if(name==='addRow')gaps.splice(row+1,0,{dimension:0});
    else gaps.splice(Math.min(row,rowCount-2),1);
    array.rowGaps=gaps;
    array.isDirty=true;
  }
  // MathLive 0.108 snapshots additions before the operation. Removals
  // only overwrite the current undo step's caret. Complete the native
  // step with the changed grid and keep the previous selection intact.
  const after=history.stack[history.index];
  if(before)before.selection=selection;
  if(after===before)math.snapshot();
  else Object.assign(after,model.getState());
  return true;
}

// MathLive's setEnvironment snapshots before changing the delimiters. Use
// its range insertion instead so redo owns the new array, including its
// original cells and the smaller style of smallmatrix.
export function changeMatrix(field,owner,name,read){
  if(!matrixTypes.includes(name)||!matrixTypes.includes(owner?.environmentName)||name===owner.environmentName)return false;
  const model=field._mathfield.model;
  const a=model.offsetOf(owner.leftSibling),b=model.offsetOf(owner);
  if(a<0||b<=a||model.at(b)!==owner)return false;
  const before=read(a,b),open='\\begin{'+owner.environmentName+'}',close='\\end{'+owner.environmentName+'}';
  if(!before?.startsWith(open)||!before.endsWith(close))return false;
  const selected=structuredClone(field.selection);
  field._mathfield.stopCoalescingUndo();
  select(field,[a,b]);
  insert(field,'\\begin{'+name+'}'+before.slice(open.length,-close.length)+'\\end{'+name+'}',{selectionMode:'after'});
  if(field.position===b)field.selection=selected;
  field._mathfield.stopCoalescingUndo();
  return true;
}

// Same slot order as the main editor, including empty cells after reopening
// a saved formula, where the editing-only placeholders have been stripped.
function navigateSlot(field,backward){
  const [from,to]=field.selection.ranges[0],model=field._mathfield.model;
  const ranges=[];
  for(let i=1;i<=field.lastOffset;i++){
    const atom=model.at(i);
    if(atom.type==='placeholder')ranges.push([i-1,i]);
    else if(atom.type==='first'&&atom.parent?.type!=='root'&&atom.parent.branch(atom.parentBranch)?.length===1)
      ranges.push([i,i]);
  }
  const next=backward?ranges.findLast(([a,b])=>a<from&&b<=from)??ranges.at(-1)
    :ranges.find(([a,b])=>a>=to&&b>to)??ranges[0];
  if(next)select(field,next);
}

function insert(field,source,options={}){
  if(field.mode==='text')field.executeCommand(['switchMode','math']);
  field.insert(source,{format:'latex',selectionMode:'placeholder',...options});
  return true;
}

// MathLive treats a caret on the array atom itself as being outside
// the environment. Target the last cell before adding or removing an axis.
function arrayCommand(field,command){
  const array=arrayAt(field);
  if(!array)return false;
  const {model}=field._mathfield;
  if(model.at(field.position)===array){
    const last=array.getCell(array.rowCount-1,array.colCount-1)?.at(-1);
    if(!last)return false;
    field.position=model.offsetOf(last);
  }
  return field.executeCommand(command);
}

function splitRow(entry,read){
  const {field}=entry;
  const model=field._mathfield.model;
  if(entry.rows&&entry.rows===splitRows(model)){
    const at=model.at(field.position);
    if(at===entry.rows)field.position=model.offsetOf(entry.rows.getCell(entry.rows.rowCount-1,0).at(-1));
    else if(at===entry.rows.leftSibling)field.position=model.offsetOf(entry.rows.getCell(0,0)[0]);
  }
  if(arrayAt(field))return entry.xe?arrayCommand(field,'addRowAfter'):editArray(field,'addRow');
  if(model.at(field.position).parent!==model.root||field.selection.ranges.some(([a,b])=>a!==b))return false;
  const at=field.position;
  const before=read(0,at),after=read(at,field.lastOffset);
  if(before==null||after==null)return false;
  insert(field,'\\begin{gathered}'+before+'\\\\ '+after+'\\end{gathered}',{insertionMode:'replaceAll'});
  const rows=entry.rows=splitRows(model);
  if(rows?.rowCount>1)field.position=model.offsetOf(rows.getCell(1,0)[0]);
  return true;
}


// Reuse the shipping two-key picker. Its field is in the canvas overlay,
// so scope the picker to this field, not the first equation on the page.
export async function pickDelimiters(field,rightFirst=false){
  const selection=structuredClone(field.selection);
  const [from,to]=selection.ranges[0];
  if(from!==to)field.position=to;
  const value=field.value,at=field.position;
  const pair=await readDelimiterPair(null,rightFirst,{querySelector:()=>field});
  if(!field.isConnected||!field.hasFocus())return;
  // The picker lets navigation and other editing shortcuts through.
  if(field.value!==value||field.position!==at||!field.selectionIsCollapsed)return;
  field.selection=selection;
  return pair;
}

async function delimiters(field,rightFirst,read){
  const [from,to]=field.selection.ranges[0];
  const source=read(from,to);
  if(source===null)return;
  const pair=await pickDelimiters(field,rightFirst);
  if(pair)insert(field,wrapMathWithDelimiters(pair,source===slots?'':source));
}

function displayStyle(field,read){
  const model=field._mathfield.model;
  const root=model.root.body,sole=root.length===2?root[1]:null;
  const scoped=sole?.type==='group'&&!sole.command&&sole.body?.length===2&&sole.body[1].command==='\\displaystyle';
  const wrapper=scoped?sole.body[1]:sole?.command==='\\displaystyle'?sole:null;
  const body=wrapper?read(model.offsetOf(wrapper.body[0]),model.offsetOf(wrapper.body.at(-1))):read(0,field.lastOffset);
  if(body==null)return false;
  insert(field,scoped?'{'+body+'}':wrapper?body:'\\displaystyle '+(body||slots),{insertionMode:'replaceAll'});
  const group=model.root.body[1];
  if(!wrapper&&body&&group?.command==='\\displaystyle')field.position=model.offsetOf(group.body.at(-1));
  return true;
}

// Reuse the editor's shadow CSS. The current cell and the operand are
// properties of the live model, never extra placeholder text in the source.
export function markMath(field){
  const model=field._mathfield?.model;
  if(!model)return;
  const at=model.at(field.position),root=field.shadowRoot;
  field.toggleAttribute('data-empty-matrix-cell',Boolean(at?.type==='first'&&Array.isArray(at.parentBranch)&&
    at.parent.branch(at.parentBranch)?.length===1&&root.querySelector('.ML__mtable .ML__caret')));
  const operands=new Set(),letters=new Set();
  for(const atom of model.root.children){
    if(atom.type==='placeholder'&&operators.includes(atom.leftSibling?.command?.slice(1))){
      if(atom.id)operands.add(String(atom.id));
    }else if(/^\\operatorname\*?$/.test(atom.command)){
      for(const child of atom.body??[]){
        if(child.id&&!child.style?.variantStyle&&/^[A-Za-z]$/.test(child.value))letters.add(String(child.id));
      }
    }
  }
  if(!operands.size&&!letters.size)return;
  for(const el of root.querySelectorAll('[data-atom-id]')){
    if(letters.has(el.dataset.atomId))el.classList.replace('ML__mathit','ML__cmr');
    el.toggleAttribute('data-lineae-integrand',operands.has(el.dataset.atomId));
  }
}

export function finishScript(entry){
  const last=entry.script;
  if(!last||!entry.field._mathfield)return;
  const {field}=entry;
  const atom=field._mathfield.model.at(field.position);
  if(atom?.type==='first'||atom?.type==='placeholder'||atom?.command==='-'&&last.parentBranch==='subscript')return;
  entry.script=null;
  if(atom?.parent===last.parent&&atom.parentBranch===last.parentBranch)field.executeCommand('moveAfterParent');
}

export function runMath(entry,name,macros,read){
  const {field}=entry;
  entry.arrow=null;
  const [a,b]=field.selection.ranges[0];
  const custom=macros?.[name];
  if(!custom){
    name=Object.hasOwn(aliases,name)?aliases[name]:name;
    if(name==='left'||name==='right'){void delimiters(field,name==='right',read);return true;}
    if(name==='toggleDisplayStyle'||name==='displaystyle'&&a===b)return displayStyle(field,read);
    if(name==='nextSlot'||name==='previousSlot'){navigateSlot(field,name==='previousSlot');return true;}
    if(name==='undo'||name==='redo')return field.executeCommand(name);
    if(name==='newline')return splitRow(entry,read);
    if(Object.hasOwn(matrixCommands,name))return entry.xe?arrayCommand(field,matrixCommands[name]):editArray(field,name);
    if(name==='subscript'||name==='superscript')
      return field.executeCommand(name==='subscript'?'moveToSubscript':'moveToSuperscript');
    if(a===b&&Object.hasOwn(mathFontStyles,name)){
      field.applyStyle(name==='mathit'?{variant:'main',variantStyle:'italic'}:mathFontStyles[name]);
      return true;
    }
  }
  let text=custom?'\\'+name+(custom.args===1?'{#?}':''):Object.hasOwn(templates,name)?templates[name]:
    symbols.has(name)?'\\'+name:null;
  if(text==null)return false;
  // The Xe ribbon and JS keyboard both start with the selected content
  // or a single slot. Cases and multi-line templates retain their grid.
  if(entry.xe&&!custom&&matrixNames.includes(name))text='\\begin{'+name+'}#?\\end{'+name+'}';
  let selected=a===b?'':read(a,b);
  if(selected==null)return false;
  if(selected===slots)selected='';
  if(!custom&&operators.includes(name)&&selected){
    // Prefix the existing atoms in place. Re-parsing their serialization
    // would replace the author's groups, macro calls and source spacing.
    field.position=a;
    return insert(field,'\\'+name,{selectionMode:'after'});
  }
  if(!custom&&name==='operatorname'&&!selected)text='\\operatorname{}';
  if(!custom&&name==='text'&&!selected){field.executeCommand(['switchMode','text']);return true;}
  if(!custom&&name==='indexedRoot')text=text.replace('#?',slots);
  const source=text.replaceAll('#?',()=>{
    const body=selected||slots;
    selected='';
    return body;
  });
  const end=field.lastOffset;
  insert(field,source);
  if(!custom&&Object.hasOwn(turns,name))entry.arrow={name,atom:field._mathfield.model.at(field.position)};
  if(!custom&&operators.includes(name)){
    const model=field._mathfield.model;
    for(let i=a+1;i<=field.lastOffset-end+b;i++){
      if(model.at(i)?.command==='\\'+name){field.position=i;break;}
    }
  }
  return true;
}

const pairs={'!=':'ne','>=':'ge','<=':'le','<-':'leftarrow','->':'to','=>':'Rightarrow',
  '\\leftarrow>':'leftrightarrow','\\Leftarrow>':'Leftrightarrow','\\le>':'Leftrightarrow'};
const turns={to:'uparrow',leftarrow:'downarrow',downarrow:'rightarrow',rightarrow:'uparrow',uparrow:'leftarrow',
  leftrightarrow:'updownarrow',updownarrow:'leftrightarrow',Leftrightarrow:'Updownarrow',Updownarrow:'Leftrightarrow',
  Rightarrow:'Uparrow',Uparrow:'Leftarrow',Leftarrow:'Downarrow',Downarrow:'Rightarrow'};

function shortcut(event){
  const key=event.code,mod=event.ctrlKey||event.metaKey,alt=event.altKey,shift=event.shiftKey;
  if(alt&&key==='KeyI')return mod?(shift?'iiint':null):(shift?'oiint':'oint');
  if(!mod)return null;
  if(key==='KeyM')return alt?(shift?'Bmatrix':'bmatrix'):(shift?'matrix':'pmatrix');
  if(key==='KeyS'&&alt)return 'sum';
  if(alt)return null;
  if(shift)return {Digit2:'indexedRoot',KeyS:'sum',KeyP:'prod',KeyI:'iint',KeyZ:'redo'}[key];
  return {KeyF:'frac',Digit2:'sqrt',Digit6:'superscript',Minus:'subscript',KeyI:'int',KeyB:'bold',
    KeyU:'underline',KeyL:'left',KeyR:'right',KeyY:'redo',KeyZ:'undo'}[key];
}

function erase(entry,back){
  const {field}=entry;
  const [from,to]=field.selection.ranges[0];
  if(from!==to)return false;
  const model=field._mathfield.model,caret=model.at(from),target=back?caret:caret?.rightSibling;
  const edge=back?caret.type==='first':!target;
  const owner=caret.parent;
  if(edge&&owner?.type==='array')return eraseArrayBoundary(field,back,entry.rows===owner);
  const structure=target?.hasChildren?target:edge&&owner!==model.root?owner:null;
  if(!structure||!structure.leftSibling)return false;
  select(field,[model.offsetOf(structure.leftSibling),model.offsetOf(structure)]);
  return true;
}

// A double key chooses the literal form of the JS input rule. Roll back
// only the immediately preceding provisional branch, never a typed digit,
// an authored empty script or an earlier MathLive history step.
function literalRepeat(entry,previous,key){
  const {field}=entry,{model,undoManager}=field._mathfield;
  if(previous?.key!==key)return false;
  if(key==='/'){
    // MathLive records smart fractions in its own undo manager.
    if(undoManager.stack[undoManager.index-1]!==previous.step||
       model.at(field.position)?.parent?.type!=='genfrac')return false;
    field.executeCommand('undo');
    entry.syncSlots?.();
  }else{
    if(previous.step!==undoManager.stack[undoManager.index])return false;
    if(field.value!==previous.value){
      const slot=entry.script;
      if(!slot||slot!==model.at(field.position)||slot.type!=='first')return false;
      const owner=slot.parent;
      owner.removeBranch(slot.parentBranch);
      if(owner.type==='subsup'&&!owner.branch('subscript')&&!owner.branch('superscript'))owner.parent.removeChild(owner);
    }
    entry.script=null;
  }
  field.selection=previous.selection;
  // A kernel text box keeps the glyph literal without changing the
  // input mode on redo or requiring amsmath in a child document.
  return insert(field,key==='/'?'/':key==='_'?'\\_':'\\mbox{ˆ}',{selectionMode:'after'});
}

export function mathKey(entry,event,{run,open,exit,promote,binding},command=binding){
  const {field}=entry;
  const standalone=entry.xe?command===undefined:!entry.bound;
  const key=command==='eraseObject'&&event.key!=='Delete'?'Backspace':event.key;
  const plain=command==='eraseObject'||!event.ctrlKey&&!event.metaKey&&!event.altKey;
  const [from,to]=field.selection.ranges[0],collapsed=from===to;
  const model=field._mathfield.model;
  const turn=entry.arrow,pending=entry.pendingKey;
  if(!['Shift','Alt','Control','Meta'].includes(key)){
    entry.pendingKey=null;
    if(key!=='$')entry.dollar=false;
  }
  if(key!=='ArrowRight')entry.exitedStyle=null;
  const replacement=entry.replacement;
  if(!['Shift','Alt','Control','Meta'].includes(key))entry.arrow=entry.replacement=null;
  const repeat=collapsed&&replacement&&replacement.atom===model.at(to);
  if((entry.xe||standalone||command==='eraseObject')&&plain&&key==='Backspace'&&repeat){
    select(field,[replacement.from,to]);
    return insert(field,replacement.literal,{selectionMode:'after'});
  }
  if(entry.literalFence&&!['Shift','Alt','Control','Meta'].includes(key)){
    entry.literalFence=false;
    const literal={'(':'(',')':')','[':'[',']':']','{':'\\{','}':'\\}','|':'\\vert'}[key];
    if(plain&&literal)return insert(field,literal);
    if(key==='Escape')return true;
  }
  if(standalone&&entry.prefix&&!['Shift','Alt','Control','Meta'].includes(key)){
    entry.prefix=false;
    if(event.code==='KeyC'&&event.shiftKey){run('cases');return true;}
    if(event.code==='KeyP'&&event.shiftKey){entry.literalFence=true;return true;}
    const action={KeyR:'addRow',KeyC:'addColumn',KeyT:'toggleDisplayStyle'}[event.code];
    if(action){run(action);return true;}
  }
  if(standalone&&(event.ctrlKey||event.metaKey)&&!event.altKey){
    if(event.code==='KeyE'){entry.prefix=true;return true;}
    if(event.code==='KeyJ')command=event.shiftKey?'leaveFormula':'leaveEnvironment';
  }
  if(command==='leaveEnvironment'){
    entry.leavingStructure=true;
    try{if(leaveEnvironment(field))clearEmptyScripts(field,false,entry.authoredSlots);}
    finally{entry.leavingStructure=false;}
    return true;
  }
  if(command==='leaveFormula'){exit('after');return true;}
  if(command==='literalFence'){entry.literalFence=true;return true;}
  if(command==='leaveFile')return false;
  if(command==='palette'||(entry.xe||standalone)&&plain&&key==='\\'){open();return true;}
  if(command==='enterLine'){
    // Ordinary Enter commits a Folio draft. A bound line command in
    // a display or an array uses the same split as Shift+Enter.
    if(arrayAt(field)||entry.node.display&&(!plain||key!=='Enter'||event.shiftKey))run('newline');
    else exit('after');
    return true;
  }
  if(command==='nextSlot'||command==='previousSlot'||(entry.xe||standalone)&&plain&&key==='Tab'){
    const backward=command?command==='previousSlot':event.shiftKey;
    if(!backward&&turn?.atom===model.at(to)&&collapsed&&turns[turn.name]){
      select(field,[to-1,to]);
      const name=turns[turn.name];insert(field,'\\'+name);
      entry.arrow={name,atom:model.at(field.position)};
      if(repeat)entry.replacement={...replacement,atom:entry.arrow.atom};
    }else run(backward?'previousSlot':'nextSlot');
    return true;
  }
  if(command&&command!=='eraseObject'){run(command);return true;}
  const action=standalone||!entry.xe&&(event.code==='KeyB'||event.code==='KeyU')?shortcut(event):null;
  if(action){run(action);return true;}
  if(!plain)return false;
  if((key==='#'||key==='$')&&promote&&!field.value.trim()){
    promote(key);return true;
  }
  if(entry.xe&&key==='$'&&field.mode==='math'){
    if(!event.repeat){
      if(!entry.node.display||entry.dollar)exit('after');
      else entry.dollar=true;
    }
    return true;
  }
  if(key==='Enter'&&(event.shiftKey||(entry.xe||standalone)&&arrayAt(field))){run('newline');return true;}
  // A font run can be flat in MathLive. The first Right leaves its
  // formatting, the next Right advances past the glyph or formula.
  if(entry.xe&&key==='ArrowRight'&&!event.shiftKey&&collapsed&&from>0&&entry.exitedStyle!==from){
    const style=/^\\(?:math(?:bf|rm|it|cal|bb|sf|tt|frak|scr)|boldsymbol|operatorname)\*?\{/.exec(field.getValue(from-1,from))?.[0];
    if(style&&(from===field.lastOffset||!field.getValue(from,from+1).startsWith(style))){
      leaveEnvironment(field);
      entry.exitedStyle=field.position;
      return true;
    }
  }
  if(!event.shiftKey&&collapsed&&(key==='ArrowLeft'&&from===0||key==='ArrowRight'&&to===field.lastOffset)){
    exit(key==='ArrowLeft'?'before':'after');return true;
  }
  if(command==='eraseObject'||(entry.xe||standalone)&&(key==='Backspace'||key==='Delete')){
    // A new operator and its unfilled slot form one editing object.
    const caret=model.at(from);
    const op=key==='Backspace'&&caret.type==='placeholder'?caret.leftSibling:
      key==='Delete'&&caret.rightSibling?.type!=='placeholder'?caret.rightSibling:caret;
    if((collapsed||to===from+1)&&op?.rightSibling?.type==='placeholder'&&operators.includes(op.command?.slice(1))){
      select(field,[model.offsetOf(op.leftSibling),model.offsetOf(op.rightSibling)]);
      return true;
    }
    if(!collapsed){
      const a=model.at(from),b=model.at(to);
      if(a.parent===b.parent&&a.parent!==model.root&&a.parentBranch===b.parentBranch)
        return insert(field,'',{selectionMode:'after'});
    }
    return erase(entry,key==='Backspace');
  }
  if(entry.xe&&field.mode==='math'&&['/','^','_'].includes(key)){
    if(event.repeat||literalRepeat(entry,pending,key))return true;
    const history=field._mathfield.undoManager;
    entry.pendingKey={key,selection:structuredClone(field.selection),value:field.value,step:history.stack[history.index]};
    field._mathfield.stopCoalescingUndo();
  }
  if(field.mode==='math'&&(key==='^'||key==='_')){
    field.executeCommand(key==='^'?'moveToSuperscript':'moveToSubscript');
    entry.script=model.at(field.position);
    return true;
  }
  if(field.mode!=='math'||!collapsed||key.length!==1)return false;
  const atom=model.at(from);
  const dots=key==='.'&&atom.command==='.'&&atom.leftSibling?.command==='.';
  const extended=entry.xe&&key==='>'&&({'\\leftarrow':'leftrightarrow','\\Leftarrow':'Leftrightarrow','\\le':'Leftrightarrow'})[atom.command];
  const name=extended||(dots?'cdots':pairs[atom.command+key]);
  if(name&&from>0){
    const start=from-(dots?2:1);
    const literal=extended?(repeat?replacement.literal:atom.command):(repeat?replacement.literal:field.getValue(start,from))+key;
    select(field,[start,from]);insert(field,'\\'+name);
    entry.replacement={from:start,literal,atom:model.at(field.position)};
    if(Object.hasOwn(turns,name))entry.arrow={name,atom:entry.replacement.atom};
    return true;
  }
  return false;
}
