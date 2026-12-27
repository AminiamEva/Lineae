import {retainFields} from './rebase.mjs';
import {createPalette} from './math-palette.mjs';
import {mathKey,runMath,arrayAt,markMath,finishScript} from './math-commands.mjs';
import {group,trivia} from '../latex/tblr.mjs';
import {createFormulaField,installMathFieldStyle,setFormulaProfile} from '../src/editor/math-field-style.js';
import {containedMathEdit,mathSourceComments} from '../src/editor/math-align.mjs';
import {withoutPlaceholders} from '../latex/math-delimiters.mjs';

// The displayed MathLive model is a draft. Only the body of its own delimited
// source range can be changed. Never serialize the surrounding paragraph.
function makeField(latex,display,macros){
  const field=createFormulaField();
  field.className='folio-formula';
  field.toggleAttribute('data-display',display);
  field.setAttribute('aria-label',display?'Display equation':'Inline equation');
  field._setOptions({
    defaultMode:display?'math':'inline-math',mathVirtualKeyboardPolicy:'manual',
    smartFence:false,smartMode:false,smartSuperscript:false,popoverPolicy:'off',
    environmentPopoverPolicy:'off',inlineShortcuts:{},mathModeSpace:'\\space',
  });
  if(macros&&Object.keys(macros).length){
    const normal=field.onInsertStyle;
    field._setOptions({
      macros:{...field._getOption('macros'),...macros},
      onInsertStyle(math,index,neighbors){
        const style=normal(math,index,neighbors);
        const owner=math.model.at(index)?.parent;
        if(owner?.type!=='macro')return style;
        const command=macros[owner.command.slice(1)];
        const font=command?.args===1&&fonts[command.def.slice(1,-4)];
        if(!font)return style;
        const [variant,variantStyle]=font;
        return {...style,variant:variant||'normal',variantStyle};
      },
    });
    declared.set(field,macros);
  }
  if(!macros?.bm&&/\\mathbf\b/.test(latex)&&!/\\bm\b/.test(latex))useMathbf.add(field);
  field.value=latex;
  return field;
}

// MathLive 0.108 stores the invocation's original macroArgs separately from
// its editable expansion. Read each live argument by ownership, never by
// matching the rendered text. Only declarations.mjs' reversible shapes enter.
const declared=new WeakMap();
const useMathbf=new WeakSet();
const fonts={
  boldsymbol:[null,'bold'],mathbb:['double-struck'],mathcal:['calligraphic'],
  mathfrak:['fraktur'],mathscr:['script'],mathsf:['sans-serif','up'],
  mathtt:['monospace','up'],mathrm:['normal','up'],mathit:['main','italic'],
  mathbf:['normal','bold'],
};

function argumentOwner(atom,def){
  const wrapper=atom.body?.[1];
  if(def.startsWith('\\left')){
    if(atom.body.length!==2||wrapper.type!=='leftright')return null;
    const syntax='\\left'+wrapper.leftDelim+'#1\\right'+wrapper.rightDelim;
    return syntax===def.replace(/\s/g,'')?wrapper:null;
  }
  if(def==='\\cancel{#1}'){
    return atom.body.length===2&&wrapper.command==='\\cancel'?wrapper:null;
  }
  return fonts[def.slice(1,-4)]?atom:null;
}

// Synchronous serialization only. Restore the model before any event,
// rendering, selection update or history snapshot can observe the projection.
function authored(field,read){
  const macros=declared.get(field);
  if(!macros)return read();
  const restore=[];
  try{
    for(const atom of field._mathfield.model.root.children){
      if(atom.type!=='macro')continue;
      const macro=macros[atom.command.slice(1)];
      if(macro?.args!==1)continue;
      const branch=argumentOwner(atom,macro.def);
      if(!branch)return null;
      if(branch===atom){
        // Font macros distribute their variant to the argument's atoms.
        // Remove only that inherited style while spelling the argument.
        const [variant,weight]=fonts[macro.def.slice(1,-4)];
        for(const child of atom.children){
          const style=child.style;
          if(!(variant&&style.variant===variant||weight&&style.variantStyle===weight))continue;
          restore.push(()=>child.style=style);
          child.style={...style};
          if(variant&&style.variant===variant)delete child.style.variant;
          if(weight&&style.variantStyle===weight)delete child.style.variantStyle;
        }
      }
      const original=atom.macroArgs;
      restore.push(()=>atom.macroArgs=original);
      atom.macroArgs='{'+branch.bodyToLatex({})+'}';
    }
    return read();
  }finally{
    for(let i=restore.length-1;i>=0;i--)restore[i]();
  }
}

// Before the first edit, MathLive retains the literal input in its root.
// Compare canonical values on both sides of an edit, as in the main editor.
function normalized(field){
  field._mathfield.model.root.verbatimLatex=undefined;
  return authored(field,()=>{
    // MathLive spells a bold run containing a symbol as \bm even when the
    // user chose \mathbf. Keep that command independent of the bm package.
    const text=withoutPlaceholders(field.value);
    return useMathbf.has(field)?text.replace(/\\bm(?=\{)/g,'\\mathbf'):text;
  });
}

function editedBody(host,entry,current=normalized(entry.field)){
  const {node,initial,latex}=entry;
  if(initial===null)return entry.typed?null:latex;
  if(current===initial)return latex;
  if(current===null)return null;
  const edit=containedMathEdit(latex,initial,current,{inline:!node.display});
  if(edit&&mathSourceComments(edit.latex)===mathSourceComments(latex)){
    if(edit.latex===current)return current;
    const probe=makeField(edit.latex,node.display,node.macros);
    probe.hidden=true;
    host.append(probe);
    try{
      if(normalized(probe)===current)return edit.latex;
    }finally{probe.remove();}
  }
  // A command/annotation omitted by the visual model must not be lost.
  if(entry.hasMacro||mathSourceComments(latex)||/\\(?:tag|label|notag|nonumber)\b/.test(latex))return null;
  const body=latex.trim();
  if(!body)return current;
  const start=latex.indexOf(body);
  return latex.slice(0,start)+current+latex.slice(start+body.length);
}

// A caret belongs to a particular branch, even when the same text occurs
// in several places. Prove both sides of each boundary as we walk from
// the formula root into the authored arguments. Never search by value.
function sourcePoint(field,latex,offset){
  const model=field._mathfield.model;
  const path=[];
  for(let atom=model.at(offset);atom?.parent?.type!=='root';atom=atom.parent){
    if(!atom?.parent?.leftSibling||path.length>=16)return null;
    path.push({owner:atom.parent,branch:atom.parentBranch});
  }
  let start=0,end=field.lastOffset,from=0,to=latex.length;
  function point(index){
    if(start<0||index<start||index>end)return null;
    const left=index===start?'':field.getValue(start,index);
    const right=index===end?'':field.getValue(index,end);
    return left+right===latex.slice(from,to)?from+left.length:null;
  }
  while(path.length){
    let {owner,branch}=path.pop();
    const a=point(model.offsetOf(owner.leftSibling)),b=point(model.offsetOf(owner));
    if(a===null||b===null)return null;
    const text=latex.slice(a,b);
    if(owner.type==='macro'){
      const macro=declared.get(field)?.[owner.command.slice(1)];
      if(macro?.args!==1||branch!=='body'||!text.startsWith(owner.command))return null;
      const open=trivia(text,owner.command.length);
      if(group(text,open)?.end!==text.length)return null;
      const wrapper=argumentOwner(owner,macro.def);
      if(!wrapper)return null;
      if(wrapper!==owner){
        const inside=path.pop();
        if(inside?.owner!==wrapper||inside.branch!=='body')return null;
        owner=wrapper;
      }
      from=a+open+1;to=b-1;
    }else if(owner.type==='subsup'&&text[0]===({superscript:'^',subscript:'_'})[branch]){
      if(text.length===2){from=a+1;to=b;}
      else if(group(text,1)?.end===text.length){from=a+2;to=b-1;}
      else return null;
    }else{
      const fraction=owner.type==='genfrac'&&['above','below'].includes(branch);
      if(!fraction&&!(owner.type==='surd'&&branch==='body'))return null;
      const token=(fraction?/^\\[dt]?frac\s*/:/^\\sqrt\s*/).exec(text);
      if(!token)return null;
      const first=token[0].length;
      const upper=group(text,first);
      if(!upper)return null;
      const second=trivia(text,upper.end);
      const last=fraction?group(text,second):upper;
      if(last?.end!==text.length)return null;
      from=a+(branch==='below'?second:first)+1;
      to=a+(branch==='below'?last:upper).end-1;
    }
    const siblings=owner.branch(branch);
    start=model.offsetOf(siblings[0]);
    end=model.offsetOf(siblings.at(-1));
  }
  return point(offset);
}

// Reverse only source boundaries we can prove in this spelling. A range
// spanning two different branches (e.g. numerator to denominator) is not a
// single editable MathLive selection. Bound the cost of serializing prefixes.
function formulaRange(field,latex,a,b){
  const last=field.lastOffset;
  if(a<0||b>latex.length||last>128||latex.length>2048)return null;
  if(a===0&&b===latex.length)return [0,last];
  const model=field._mathfield.model;
  const starts=[],ends=[];
  for(let i=0;i<=last;i++){
    const pos=sourcePoint(field,latex,i);
    if(pos===a)starts.push(i);
    if(pos===b)ends.push(i);
  }
  if(a===b)return starts.length===1?[starts[0],starts[0]]:null;
  let range=null;
  for(const start of starts)for(const end of ends){
    if(start>=end)continue;
    const before=model.at(start),after=model.at(end);
    if(before.parent!==after.parent||before.parentBranch!==after.parentBranch)continue;
    if(field.getValue(start,end)!==latex.slice(a,b))continue;
    if(range)return null;
    range=[start,end];
  }
  return range;
}

function focusInput(field){
  field.shadowRoot.querySelector('[part~="keyboard-sink"]')?.focus({preventScroll:true});
}

// MathLive 0.108 defers its keyboard focus. Exiting in that interval
// must not steal focus back from the canvas, source pane or another field.
function releaseInput(field){
  const math=field._mathfield;
  const keyboard=math?.keyboardDelegate;
  if(keyboard&&math.focusBlurInProgress){
    const focus=keyboard.focus;
    keyboard.focus=(...args)=>{
      keyboard.focus=focus;
      if(field.matches(':focus-within'))return focus.apply(keyboard,args);
      queueMicrotask(()=>{
        if(field._mathfield===math&&!field.matches(':focus-within'))math.onBlur({dispatchEvents:false});
      });
    };
  }
  field.blur();
}

function metrics(field){
  const box=field.getBoundingClientRect();
  const width=parseFloat(getComputedStyle(field).width)||box.width;
  const scale=box.width/width||1;
  const strut=field.shadowRoot.querySelector('.ML__strut');
  const height=box.height/scale;
  const ascent=strut?(strut.getBoundingClientRect().bottom-box.top)/scale:height*.75;
  return {width,height,ascent};
}

export function createFormulas(host,{commit,resize,focus,leave,invalid,selection,preview,promote}){
  MathfieldElement.fontsDirectory=location.protocol==='file:'?null:new URL('../vendor/mathlive/fonts/',document.baseURI).href;
  MathfieldElement.soundsDirectory=null;
  const entries=new Map();
  const palette=createPalette();
  let active=null;
  const markers=new MutationObserver(()=>{if(active)markMath(active.field);});
  function run(name){
    if(!active)return false;
    const entry=active,{field,node}=entry;
    if((name==='bold'||name==='mathbf')&&!node.macros?.bm&&!/\\bm\b/.test(field.value))useMathbf.add(field);
    const read=(a,b)=>authored(field,()=>a===b?'':field.getValue(a,b));
    const done=runMath(entry,name,node.macros,read);
    notify(entry);
    return done;
  }
  function openPalette(options){
    if(options)return palette.open(options);
    if(!active)return false;
    const entry=active,{field,node}=entry;
    return palette.open({
      rect:()=>active===entry&&(field.shadowRoot.querySelector('.ML__caret,.ML__text-caret,.ML__selection')??field).getBoundingClientRect(),
      macros:node.macros,
      choose:name=>{if(active===entry)run(name);},
    });
  }
  const observer=new ResizeObserver(changes=>{
    let changed=false;
    for(const {target} of changes){
      const entry=entries.get(Number(target.dataset.from));
      if(entry?.field!==target)continue;
      const next=metrics(target);
      if(!entry.size||Object.keys(next).some(key=>Math.abs(next[key]-entry.size[key])>.01)){
        entry.size=next;
        changed=true;
      }
    }
    if(changed)resize();
  });

  function notify(entry){
    if(entry!==active||entry.pending||(!selection&&!preview))return;
    entry.pending=true;
    queueMicrotask(()=>{
      entry.pending=false;
      if(active!==entry)return;
      const {node,field,latex}=entry;
      const value=normalized(field);
      if(value!==entry.initial){
        if(preview&&entry.shown!==value){
          entry.shown=value;
          const next=editedBody(host,entry,value);
          const draft=next===''&&!node.display&&node.bodyFrom===node.from+1?' ':next;
          if(entry.draft!==draft){
            entry.draft=draft;
            preview(node,draft);
          }
        }
        return;
      }
      entry.shown=null;
      if(entry.draft!=null)preview(node,null);
      entry.draft=null;
      if(!selection)return;
      const ranges=field.selection.ranges;
      if(ranges.length===1){
        const [a,b]=ranges[0];
        const [from,to]=authored(field,()=>{
          const start=sourcePoint(field,latex,a);
          return [start,a===b?start:sourcePoint(field,latex,b)];
        })??[null,null];
        if(from!==null&&to!==null&&from<=to){
          selection(node,node.bodyFrom+from,node.bodyFrom+to);
          return;
        }
      }
      selection(node,node.bodyFrom,node.bodyTo);
    });
  }

  function finish(cancel=false){
    if(!active)return;
    const entry=active;
    palette.close();
    markers.disconnect();
    active=null;
    const {node,field,latex}=entry;
    const next=cancel?latex:editedBody(host,entry);
    field.removeAttribute('data-lineae-editing');
    field.removeAttribute('data-empty-matrix-cell');
    releaseInput(field);
    if(next===null||cancel){
      preview?.(node,null);
      if(declared.has(field))field.value='';
      field.value=latex;
      field.toggleAttribute('data-empty',!latex.trim());
      if(next===null)invalid?.(node);
    }else if(next!==latex){
      // Two adjacent dollars would open display math instead of an empty
      // inline object. Use TeX's invisible space between those delimiters.
      const empty=!node.display&&node.bodyFrom===node.from+1?' ':'';
      const value=next||empty;
      commit(node,value);
    }else if(entry.draft!=null)preview?.(node,null);
  }

  function remove(entry){
    if(entry===active){palette.close();markers.disconnect();active=null;}
    observer.unobserve(entry.field);
    entry.field.remove();
    entries.delete(Number(entry.field.dataset.from));
  }

  function ensure(node,latex){
    let entry=entries.get(node.from);
    if(entry&&(entry.latex!==latex||entry.node.display!==node.display||entry.node.macros!==node.macros)){
      remove(entry);
      entry=null;
    }
    if(entry){
      entry.node=node;
      return entry;
    }
    const field=makeField(latex,node.display,node.macros);
    field.dataset.from=node.from;
    field.toggleAttribute('data-empty',!latex.trim());
    entry={node,latex,field,placed:false};
    entries.set(node.from,entry);
    field.addEventListener('mount',()=>installMathFieldStyle(field,{matchLineHeight:true,profileOwner:host}));
    // MathLive schedules keyboard focus later than its pointer selection.
    // Attach the sink in this event turn so a fast first keystroke is not lost.
    field.addEventListener('pointerdown',event=>{
      if(event.button===0)queueMicrotask(()=>{if(field.isConnected)focusInput(field);});
    },true);
    field.addEventListener('focus',()=>{
      if(active===entry)return;
      if(active)finish();
      active=entry;
      entry.initial=normalized(field);
      entry.typed=false;
      entry.arrow=entry.script=null;entry.prefix=entry.literalFence=false;
      field.setAttribute('data-lineae-editing','');
      markers.observe(field.shadowRoot,{subtree:true,childList:true});
      markMath(field);
      entry.hasMacro=declared.has(field)&&field._mathfield.model.root.children.some(
        atom=>atom.type==='macro'&&entry.node.macros[atom.command.slice(1)]);
      entry.shown=null;
      entry.draft=null;
      focus(entry.node);
      notify(entry);
    });
    field.addEventListener('blur',()=>{if(active===entry)finish();});
    field.addEventListener('selection-change',()=>{
      // Input notifications can lag several keys. A single-key script is
      // complete as soon as its first atom exists, before the next keydown.
      if(entry.script)queueMicrotask(()=>{if(active===entry)finishScript(entry);});
      notify(entry);
    });
    field.addEventListener('input',()=>{
      entry.typed=true;
      field.toggleAttribute('data-empty',!field.value.trim());
      notify(entry);
    });
    function exit(direction,cancel=false){
      if(active!==entry)return;
      const original=entry.node;
      finish(cancel);
      leave(original,direction);
    }
    function upgrade(key){
      const node=entry.node;
      finish(true);
      if(promote(node)===false&&field.isConnected){
        field.focus();focusInput(field);
        field.insert('\\'+key,{format:'latex',selectionMode:'after'});
      }
    }
    function fresh(){return promote&&active===entry&&!entry.node.display&&!entry.typed&&!entry.latex.trim();}
    field.addEventListener('beforeinput',event=>{
      if(event.isComposing||event.inputType!=='insertText'||palette.visible)return;
      if(event.data==='\\'||(event.data==='#'||event.data==='$')&&fresh()){
        event.preventDefault();event.stopImmediatePropagation();
        if(event.data!=='\\')upgrade(event.data);
        else openPalette();
      }
    },true);
    field.addEventListener('compositionstart',()=>{entry.fresh=fresh();},true);
    field.addEventListener('compositionend',event=>{
      if(entry.fresh&&(event.data==='#'||event.data==='$'))queueMicrotask(()=>{if(active===entry)upgrade(event.data);});
      entry.fresh=false;
    },true);
    field.addEventListener('keydown',event=>{
      if(event.isComposing||event.keyCode===229||field.mode==='latex'||event.getModifierState?.('AltGraph'))return;
      if(mathKey(entry,event,{run,open:openPalette,exit,promote:fresh()&&upgrade})){
        event.preventDefault();
        event.stopImmediatePropagation();
        notify(entry);
        return;
      }
      if(event.key!=='Enter'&&event.key!=='Escape')return;
      event.preventDefault();
      event.stopPropagation();
      exit('after',event.key==='Escape');
    },true);
    field.addEventListener('move-out',event=>{
      const {direction}=event.detail;
      if(direction!=='forward'&&direction!=='backward')return;
      event.preventDefault();
      exit(direction==='backward'?'before':'after');
    });
    host.append(field);
    observer.observe(field);
    return entry;
  }

  return {
    begin:retainFields(entries,remove),
    measure(node,latex,px,pt){
      // Share the application's Computer Modern rules and script registers.
      // Display style changes operators and limits, not the surrounding em.
      if(pt&&Number(host.dataset.mathSize)!==pt)setFormulaProfile(host,'xelatex',pt);
      const entry=ensure(node,latex);
      if(px&&(entry.px!==px||entry.pt!==pt)){
        entry.field.style.fontSize=px+'px';
        entry.px=px;entry.pt=pt;entry.size=null;
      }
      return entry.size??=metrics(entry.field);
    },
    place(node,latex,x,y,selected){
      const entry=ensure(node,latex);
      entry.placed=true;
      const {field}=entry;
      field.style.left=x+'px';
      field.style.top=y+'px';
      field.toggleAttribute('data-selected',Boolean(selected));
    },
    end(){for(const entry of entries.values())if(!entry.placed)remove(entry);},
    edit(node,atEnd=true){
      const field=entries.get(node.from)?.field;
      if(!field)return false;
      field.focus();
      focusInput(field);
      field.position=atEnd?field.lastOffset:0;
      return true;
    },
    editSource(node,from,to=from){
      const entry=entries.get(node.from);
      if(!entry)return false;
      const {field,latex}=entry;
      field.focus();
      focusInput(field);
      const a=Math.min(from,to)-node.bodyFrom,b=Math.max(from,to)-node.bodyFrom;
      const range=normalized(field)===entry.initial&&authored(field,()=>formulaRange(field,latex,a,b));
      field.selection={ranges:[range||[0,field.lastOffset]],direction:from>to?'backward':'forward'};
      return true;
    },
    openPalette,run,
    get inArray(){return Boolean(active&&arrayAt(active.field));},
    get paletteOpen(){return palette.visible;},
    closePalette:palette.close,
    command(name){
      if(!active)return false;
      const entry=active;
      const applied=entry.field.executeCommand(name);
      notify(entry);
      return applied;
    },
    insert(latex){
      if(!active)return false;
      active.field.insert(latex,{format:'latex',selectionMode:'placeholder'});
      return true;
    },
    finish(){finish();},
    destroy(){
      palette.destroy();
      observer.disconnect();
      for(const entry of entries.values())remove(entry);
    },
  };
}
