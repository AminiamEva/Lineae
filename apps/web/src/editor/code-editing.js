import {codeLanguage} from './code-highlight.js';
import {codeBraceEdit,isPairKey} from './code-braces.js';

const twoSpaces=new Set('css html javascript json jsonc less ruby sass scss typescript vue xml yaml'.split(' '));
const lineComments=new Map();
for(const [prefix,names] of [
  ['//','c cpp csharp dart go java javascript jsonc kotlin less php rust sass scala scss swift typescript zig'],
  ['#','dockerfile elixir makefile perl python r ruby shellscript toml yaml'],
  ['--','haskell lua sql'],
  ['%','erlang latex'],
  [';','ini'],
])for(const name of names.split(' '))lineComments.set(name,prefix);

function looksLikeYaml(text) {
  const lines=text.split('\n').map(line=>line.trim()).filter(line=>line&&!line.startsWith('#'));
  if(lines.length<2)return false;
  const mappings=lines.filter(line=>/^[\w."'/-]+\s*:(\s|$)/.test(line)||/^-\s+\S/.test(line));
  return mappings.length>=Math.ceil(lines.length*0.6);
}

export function indentUnit(language,label,text) {
  if(language==='makefile'||language==='go')return '\t';
  if(twoSpaces.has(language)||(!label&&looksLikeYaml(text)))return '  ';
  return '    ';
}

// Replace one contiguous span so a textarea can undo the command in one step.
// Map both endpoints through each prefix change, excluding a final column-zero line.
function editLines(text,from,to,key,unit,prefix) {
  const start=from===0?0:text.lastIndexOf('\n',from-1)+1;
  const end=text.indexOf('\n',to>from?to-1:to);
  const stop=end<0?text.length:end;
  const lines=text.slice(start,stop).split('\n');
  const uncomment=prefix&&lines.every(line=>!line.trim()||line.replace(/^[ \t]*/,'').startsWith(prefix));
  let offset=start,anchor=from,head=to;
  const insert=lines.map(line=>{
    let at=0,remove=0,add='';
    if(key==='Shift-Tab'){
      const width=unit==='\t'?4:unit.length;
      remove=line.startsWith('\t')?1:Math.min(/^ */.exec(line)[0].length,width);
    }else if(line.trim()){
      if(key==='Tab')add=unit;
      else{
        at=/^[ \t]*/.exec(line)[0].length;
        if(uncomment)remove=prefix.length+Number(line[at+prefix.length]===' ');
        else add=prefix+' ';
      }
    }
    const pos=offset+at;
    const delta=p=>p<pos?0:add.length-Math.min(p-pos,remove);
    if(from!==start||from===to)anchor+=delta(from);
    head+=delta(to);
    offset+=line.length+1;
    return line.slice(0,at)+add+line.slice(at+remove);
  }).join('\n');
  if(insert===text.slice(start,stop))return null;
  return {from:start,to:stop,insert,anchor,head};
}

export function codeKey(event) {
  if(event.defaultPrevented||event.isComposing||event.keyCode===229||event.altKey)return null;
  if(event.ctrlKey||event.metaKey)
    return event.key==='/'&&!event.shiftKey&&event.ctrlKey!==event.metaKey?'Comment':null;
  if(event.key==='Tab')return event.shiftKey?'Shift-Tab':'Tab';
  return ['Enter','Backspace'].includes(event.key)||isPairKey(event.key)?event.key:null;
}

export function codeEdit(text,from,to,key,label,assistance=true) {
  if(!assistance&&!['Tab','Shift-Tab','Comment'].includes(key))return null;
  const language=codeLanguage(label);
  const unit=indentUnit(language,label,text);
  if(assistance&&key==='Tab'&&from===to&&language&&[')',']','}',"'",'"','`'].includes(text[from])&&
      /\S/.test(text.slice(from===0?0:text.lastIndexOf('\n',from-1)+1,from))){
    const skip=codeBraceEdit(text,from,to,text[from],unit,language);
    if(skip&&skip.insert===undefined)return skip;
  }
  if(key==='Tab'&&from===to)return {from,to,insert:unit,anchor:from+unit.length,head:from+unit.length};
  if(key==='Comment'&&!lineComments.has(language))return null;
  if(['Tab','Shift-Tab','Comment'].includes(key))
    return editLines(text,from,to,key,unit,key==='Comment'?lineComments.get(language):null);
  const edit=codeBraceEdit(text,from,to,key,unit,language);
  if(edit||key!=='Backspace'||from!==to||unit==='\t')return edit;
  const before=text.slice(text.lastIndexOf('\n',from-1)+1,from);
  if(!/^[ \t]* $/.test(before))return null;
  const spaces=before.length-before.lastIndexOf('\t')-1;
  const start=from-(spaces%unit.length||unit.length);
  return {from:start,to,insert:'',anchor:start,head:start};
}

// execCommand records the temporary replacement range, not the author's
// selection. Restore endpoints only when the browser itself replays exactly
// that change. Never take over text history or rewrite a grouped native edit.
const selectionHistory=new WeakMap();
const inputRange=input=>[input.selectionStart,input.selectionEnd,input.selectionDirection];
export function installCodeInput(input,language,cancelButton,assistance) {
  const undo=[],redo=[];
  selectionHistory.set(input,undo);
  let previous=input.value;
  input.addEventListener('input',event=>{
    const before=previous;
    previous=input.value;
    const forward=event.inputType==='historyRedo';
    if(!forward&&event.inputType!=='historyUndo'){redo.length=0;return;}
    const steps=forward?redo:undo;
    const entry=steps.at(-1);
    if(!entry||entry[forward?'before':'after']!==before||entry[forward?'after':'before']!==previous)return;
    steps.pop();
    (forward?undo:redo).push(entry);
    input.setSelectionRange(...entry[forward?'next':'original']);
  });
  input.addEventListener('keydown',event=>{
    const key=codeKey(event);
    if(!key||input.readOnly||input.disabled)return;
    const direction=input.selectionDirection;
    const edit=codeEdit(input.value,input.selectionStart,input.selectionEnd,key,typeof language==='function'?language():language,assistance);
    if(!edit){
      // Keep the dialog actions reachable from a keyboard even when Tab indents.
      if(key==='Shift-Tab'){
        event.preventDefault();
        cancelButton.focus();
      }
      return;
    }
    event.preventDefault();
    applyInputEdit(input,edit,direction);
  });
}

export function applyInputEdit(input,edit,direction='forward') {
  const undo=edit.insert!==undefined&&selectionHistory.get(input);
  const before=undo&&input.value,original=undo&&inputRange(input);
  if(edit.insert!==undefined){
    input.setSelectionRange(edit.from,edit.to);
    // Use the same browser history as ordinary textarea typing.
    input.ownerDocument.execCommand(edit.insert?'insertText':'delete',false,edit.insert);
  }
  input.setSelectionRange(edit.anchor,edit.head,direction);
  if(undo&&input.value!==before){
    undo.push({before,after:input.value,original,next:inputRange(input)});
    // Bound the dialog-local snapshot budget independently of native history.
    while(undo.length>64||undo.length*input.value.length>1000000&&undo.length>1)undo.shift();
  }
}
