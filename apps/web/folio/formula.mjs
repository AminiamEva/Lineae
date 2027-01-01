import {mathToolbar,liveColors,texColors,packageEdit,styledMath,completeSelection,matrixName,matrixNames,mathEnvironments} from './math-tools.mjs';
import {mathFontStyles} from '../src/editor/math-formatting.js';
import {tokenPatch,balanced,mappedRange,pastedBody} from './math-source.mjs';
import {retainFields} from './rebase.mjs';
import {clearEmptyScripts,splitRows} from '../src/editor/math-navigation.mjs';
import {createPalette} from './math-palette.mjs';
import {pickDelimiters,mathKey,runMath,arrayAt,arrayPosition,canEditArray,markMath,finishScript,templates,changeMatrix,matrixTypes} from './math-commands.mjs';
import {mathSymbols} from '../latex/math-symbols.mjs';
import {group,trivia,delimiters} from '../latex/tblr.mjs';
import {createFormulaField,installMathFieldStyle,setFormulaProfile} from '../src/editor/math-field-style.js';
import {containedMathEdit,mathSourceComments} from '../src/editor/math-align.mjs';
import {withoutPlaceholders,mathSpan} from '../latex/math-delimiters.mjs';
import {xcolorMaps} from '../latex/color-map.mjs';
import {formulaEdit,formulaPreamble} from './math-edit.mjs';
import {mathStyleBar} from './math-style.mjs';
import {compileKeybindings,installKeybindings,shortcutContexts} from '../src/editor/keybindings.mjs';

// MathLive expects a CSS color as one argument. The manuscript needs
// xcolor's explicit model, even for drafts mirrored in Source.
const fieldColors=tex=>tex.replace(/\\textcolor\s*\[HTML\]\s*\{([0-9a-f]{6})\}/gi,'\\textcolor{#$1}');

// The live field normally rewrites boldsymbol to bm and has no pmb.
// Give both a reversible, single-argument draft. TeX still draws the
// original command and decides how the glyph should be emboldened.
function symbolMacros(field,macros,latex){
  if(!/\\(?:boldsymbol|pmb)\b/.test(latex))return;
  const font={args:1,def:'\\bm{#1}',captureSelection:false};
  const defs={boldsymbol:font,pmb:font,...macros};
  field._setOptions({macros:{...field._getOption('macros'),...defs}});
  declared.set(field,defs);
}

// The displayed MathLive model is a draft. Only the body of its own delimited
// source range can be changed. Never serialize the surrounding paragraph.
// MathLive captures a complete accent by default. Keep its body and
// nested scripts reachable after focus, input or a history reconstruction.
function allowAccentEditing(field){
  for(const atom of field._mathfield.model.root.children)
    if(atom.type==='accent')atom.captureSelection=false;
}

function makeField(latex,display,macros,colors,xe){
  const field=createFormulaField();
  field.className='folio-formula';
  field.toggleAttribute('data-display',display);
  field.setAttribute('aria-label',display?'Display equation':'Inline equation');
  field._setOptions({
    defaultMode:display?'math':'inline-math',mathVirtualKeyboardPolicy:'manual',
    smartFence:false,smartMode:false,smartSuperscript:false,popoverPolicy:'off',
    environmentPopoverPolicy:'off',inlineShortcuts:{},mathModeSpace:'\\space',
  });
  const normal=field.onInsertStyle;
  field._setOptions({
    onInsertStyle(math,index,neighbors){
      const style=normal(math,index,neighbors);
      const model=math.model,owner=model.at(index)?.parent;
      const command=owner?.type==='macro'&&macros?.[owner.command.slice(1)];
      const font=command?.args===1&&fonts[command.def.slice(1,-4)];
      if(font){
        const [variant,variantStyle]=font;
        return {...style,variant:variant||'normal',variantStyle};
      }
      // MathLive flattens font commands to sibling atoms, but defaults
      // inserted letters to normal. Inherit a uniform selected run, or
      // both neighbours strictly inside a run, never its outside edge.
      const [a,b]=model.selection.ranges[0];
      const first=model.at(a===b?a:a+1);
      const {variant,variantStyle}=first?.style??{};
      if(!variant||variant==='normal'||model.selection.ranges.length!==1)return style;
      for(let i=a+1;i<=(a===b?b+1:b);i++){
        const atom=model.at(i);
        if(atom?.parent!==first.parent||atom?.style?.variant!==variant||atom.style.variantStyle!==variantStyle)
          return style;
      }
      return {...style,variant,variantStyle};
    },
  });
  if(macros&&Object.keys(macros).length){
    field._setOptions({macros:{...field._getOption('macros'),...macros}});
    declared.set(field,macros);
  }
  if(!xe)symbolMacros(field,macros,latex);
  if(!macros?.bm&&/\\mathbf\b/.test(latex)&&!/\\bm\b/.test(latex))useMathbf.add(field);
  if(colors){
    const fg=field._getOption('colorMap'),bg=field._getOption('backgroundColorMap');
    field._setOptions({colorMap:name=>colors.resolve(name)??fg?.(name),
      backgroundColorMap:name=>colors.resolve(name)??bg?.(name)});
  }
  field.value=xe?liveColors(latex):fieldColors(latex);
  return field;
}

// MathLive 0.108 stores the invocation's original macroArgs separately from
// its editable expansion. Read each live argument by ownership, never by
// matching the rendered text. Only declarations.mjs' reversible shapes enter.
const declared=new WeakMap();
const useMathbf=new WeakSet();
const fonts={
  bm:[null,'bold'],boldsymbol:[null,'bold'],mathbb:['double-struck'],mathcal:['calligraphic'],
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
function authored(field,read,skipPlaceholders=false){
  const macros=declared.get(field);
  const atoms=field._mathfield.model.root.children;
  if(!macros&&!atoms.some(atom=>atom.type==='mop'))return read();
  const restore=[];
  try{
    for(const atom of atoms){
      // Parsed operator names acquire an implicit upright style. Newly
      // typed letters do not, so serializing the mixed run would insert
      // several \mathrm commands into the author's plain operator name.
      if(/^\\operatorname\*?$/.test(atom.command)){
        for(const child of atom.body??[]){
          const style=child.style;
          if(style?.variantStyle!=='up'||!['normal','main'].includes(style.variant))continue;
          restore.push(()=>child.style=style);
          child.style={...style};
          delete child.style.variantStyle;
          delete child.style.variant;
        }
      }
      if(!macros||atom.type!=='macro')continue;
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
      atom.macroArgs='{'+branch.bodyToLatex({skipPlaceholders})+'}';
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
    const text=texColors(withoutPlaceholders(field.getValue('latex-without-placeholders')));
    return useMathbf.has(field)?text.replace(/\\bm(?=\{)/g,'\\mathbf'):text;
  },true);
}

function clipboardBody(data){
  const tex=data?.getData('application/x-latex');
  const text=tex||data?.getData('text/plain')?.trim();
  if(!text)return;
  const opener=/^(?:\$\$?|\\[([])/.exec(text)?.[0];
  const span=opener&&mathSpan(text,0,opener);
  const body=span?.end===text.length?span.latex:!opener&&(tex||/\\[A-Za-z]/.test(text)&&text);
  if(body&&withoutPlaceholders(body)===body&&balanced(body)&&
    !/%[^\r\n]*$/.test(mathSourceComments(body)))return body;
}

function sameProjection(host,entry,candidate,value){
  const {node}=entry;
  const probe=makeField(candidate,node.display,node.macros,entry.colors,entry.xe);
  probe.hidden=true;
  host.append(probe);
  try{return normalized(probe)===value;}
  finally{probe.remove();}
}

// Map one edit at a time. A single diff against the focus snapshot would
// replace untouched expressions between two edits, including their comments.
function editedBody(host,entry,current=normalized(entry.field),grid){
  const paste=entry.paste;
  entry.paste=null;
  if(entry.initial===null)return entry.typed?null:entry.latex;
  if(current===entry.initial){entry.projection=null;return entry.latex;}
  if(current===null||!balanced(current))return null;
  // Attach verified source spellings to MathLive's own undo snapshots.
  // A selected placeholder may produce a separate deletion snapshot with
  // the same TeX as its predecessor. Never replay a diff across that step.
  const history=entry.field._mathfield.undoManager;
  const step=history?.stack?.[history.index];
  const {node}=entry;
  const initial=entry.projection?.value??entry.initial;
  const latex=entry.projection?.latex??entry.latex;
  const comments=mathSourceComments(latex);
  function accept(next){
    entry.projection={latex:next,value:current};
    if(step)entry.spelling.set(step,entry.projection);
    return next;
  }
  if(current===entry.projection?.value)return accept(entry.projection.latex);
  if(step){
    for(const slot of [step,history.stack[history.index-1]]){
      const known=entry.spelling.get(slot);
      if(known?.value===current)return accept(known.latex);
    }
  }
  if(grid&&fits(grid))return accept(grid);
  if(paste){
    const patch=pastedBody(latex,initial,current,entry.cut,paste);
    if(patch&&fits(patch.candidate,mathSourceComments(patch.left)+mathSourceComments(paste)+mathSourceComments(patch.right))){
      entry.cut=null;
      return accept(patch.candidate);
    }
  }
  // An empty field has no author spelling until a verified paste. Incremental
  // patches would otherwise move template whitespace into matrix cells.
  if(!entry.latex.trim()&&(!entry.projection||latex===initial))return accept(current);
  function fits(candidate,expected=comments){
    if(candidate==null||!balanced(candidate)||mathSourceComments(candidate)!==expected)return false;
    if(candidate===current)return true;
    return sameProjection(host,entry,candidate,current);
  }
  const patch=tokenPatch(latex,initial,current,entry.cut);
  entry.cut=null;
  if(fits(patch))return accept(patch);
  const edit=containedMathEdit(latex,initial,current,{inline:!node.display});
  if(edit&&patch!==edit.latex&&fits(edit.latex))return accept(edit.latex);
  // MathLive can drop argument braces (\frac{1}{2} → \frac12), so an
  // append maps just inside the last argument. Cross only closing braces
  // and whitespace, never a hidden annotation or another TeX token.
  if(edit&&initial&&current.startsWith(initial)&&edit.from===edit.to){
    const end=latex.trimEnd().length;
    if(/^(?:\}\s*)+$/.test(latex.slice(edit.to,end))){
      const appended=latex.slice(0,end)+edit.insert+latex.slice(end);
      if(fits(appended))return accept(appended);
    }
  }
  // Never replace an unverified source spelling with a normalized rendering.
  if(comments||latex.trim()!==initial||/\\(?:tag|label|notag|nonumber)\b/.test(latex))return null;
  const at=latex.indexOf(initial);
  return accept(latex.slice(0,at)+current+latex.slice(at+initial.length));
}

// Matrix coordinates refer to a branch, not to the first cell whose
// contents match. Respect nested environments, escaped & and grouped rows.
function arrayGrid(owner,text){
  const begin='\\begin{'+owner.environmentName+'}',end='\\end{'+owner.environmentName+'}';
  if(!text.startsWith(begin)||!text.endsWith(end))return;
  const body=text.slice(begin.length,-end.length);
  const cuts=delimiters(body,['&','\\\\']);
  if(!cuts)return;
  const rows=[[]];
  let at=0;
  for(const cut of [...cuts,{index:body.length}]){
    rows.at(-1).push([begin.length+at,begin.length+cut.index]);
    at=cut.end;
    if(cut.value==='\\\\'){
      // A row gap belongs to the separator, never to the first cell.
      at=group(body,trivia(body,at),'[',']')?.end??at;
      rows.push([]);
    }
  }
  if(rows.length===owner.rows.length&&rows.every((row,i)=>row.length===owner.rows[i].length))return rows;
}

function arrayCell(owner,branch,text){
  const cell=arrayGrid(owner,text)?.[branch[0]]?.[branch[1]];
  if(!cell)return;
  const start=trivia(text,cell[0]),last=text.slice(0,cell[1]).trimEnd().length;
  return [start,Math.max(start,last)];
}

// Column operations change disjoint spans. A single replacement would
// re-serialize untouched cells, including their comments and line endings.
function gridEdit(entry,name){
  const {field}=entry,owner=arrayAt(field);
  if(!matrixTypes.includes(owner?.environmentName)||!owner.leftSibling)return;
  const {model}=field._mathfield;
  const position=arrayPosition(field,owner);
  if(!position)return;
  const [row,col]=position;
  const {latex,value}=entry.projection??{latex:entry.latex,value:entry.initial};
  if(!value)return;
  const from=sourcePoint(field,value,model.offsetOf(owner.leftSibling)),to=sourcePoint(field,value,model.offsetOf(owner));
  if(from==null||to==null)return;
  const range=mappedRange(value,latex,from,to);
  if(!range)return;
  const text=latex.slice(...range),rows=arrayGrid(owner,text);
  if(!rows||/\\(?:tag|label|notag|nonumber)\b/.test(text))return;
  let next=text;
  function replace(a,b,s){
    next=next.slice(0,a)+s+mathSourceComments(text.slice(a,b))+next.slice(b);
  }
  if(name==='addRow'||name==='newline'){
    const blank='&'.repeat(owner.colCount-1);
    const nextStart=rows[row+1]?.[0][0];
    const at=nextStart??rows[row].at(-1)[1];
    replace(at,at,nextStart==null?'\\\\'+blank:blank+'\\\\');
  }else if(name==='removeRow'){
    if(rows.length<=1)return;
    if(rows[row+1])replace(rows[row][0][0],rows[row+1][0][0],'');
    else replace(rows[row-1].at(-1)[1],rows[row].at(-1)[1],'');
  }else{
    for(const cells of rows.reverse()){
      if(!cells[col])return;
      const [a,b]=cells[col];
      if(name==='addColumn')replace(b,b,'&');
      else if(cells.length>1)replace(a-(col?1:0),b+(col?0:1),'');
      else return;
    }
  }
  return latex.slice(0,range[0])+next+latex.slice(range[1]);
}

// A selection crossing cells serializes as "bcd", losing every separator.
// Change only the selected portion of each cell, then let MathLive record
// one insertion of the array. Reject a cut through an unresolved group.
function styleCells(field,owner,from,to,transform){
  const model=field._mathfield.model;
  const read=(a,b)=>a===b?'':field.getValue(a,b);
  let result=read(model.offsetOf(owner.leftSibling),model.offsetOf(owner));
  const edits=[];
  for(const row of owner.rows)for(const cell of row){
    const start=model.offsetOf(cell[0]),end=model.offsetOf(cell.at(-1));
    const a=Math.max(start,from),b=Math.min(end,to);
    if(a>=b)continue;
    const range=arrayCell(owner,cell[0].parentBranch,result);
    const left=read(start,a),text=read(a,b),right=read(b,end);
    if(!range||result.slice(...range)!==left+text+right)return;
    edits.push({start:range[0]+left.length,end:range[1]-right.length,text:transform(text)});
  }
  for(const edit of edits.reverse())result=result.slice(0,edit.start)+edit.text+result.slice(edit.end);
  if(edits.length)return result;
}

// A caret belongs to a particular branch, even when the same text occurs
// in several places. Prove both sides of each boundary as we walk from
// the formula root into the authored arguments. Never search by value.
const runCommand=/^\\(?:text|math(?:rm|bf|it|sf|tt|frak|cal|scr|bb))\{/;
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
    const left=index===start?'':field.getValue(start,index,'latex-without-placeholders');
    const right=index===end?'':field.getValue(index,end,'latex-without-placeholders');
    const text=latex.slice(from,to);
    if(left+right===text)return from+left.length;
    // Partial serialization reopens a flat style run on each side.
    const open=runCommand.exec(right)?.[0];
    if(open&&left.endsWith('}')&&left.slice(0,-1)+right.slice(open.length)===text)
      return from+left.length-1;
    if(/\\[A-Za-z]+$/.test(left)&&/^[A-Za-z]/.test(right)&&left+' '+right===text)
      return from+left.length+1;
    return null;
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
    }else if(branch==='superscript'||branch==='subscript'){
      let i=owner.type==='subsup'?0:owner.command?.length;
      if(!Number.isInteger(i)||i&&!text.startsWith(owner.command))return null;
      const limits=/^\\(?:limits|nolimits)\b/.exec(text.slice(i));
      if(limits)i+=limits[0].length;
      const mark=branch==='superscript'?'^':'_';
      for(;;){
        i=trivia(text,i);
        if(text[i]!=='^'&&text[i]!=='_')return null;
        const start=trivia(text,i+1),arg=group(text,start);
        const end=arg?.end??(start+(/^\\[a-zA-Z]+|^\\./.exec(text.slice(start))?.[0].length??1));
        if(end>text.length)return null;
        if(text[i]===mark){
          from=a+start+(arg?1:0);to=a+end-(arg?1:0);
          break;
        }
        i=end;
      }
    }else if(owner.type==='array'&&Array.isArray(branch)){
      const range=arrayCell(owner,branch,text);
      if(!range)return null;
      from=a+range[0];to=a+range[1];
    }else if(owner.type==='leftright'&&branch==='body'){
      const left='\\left'+owner.leftDelim,right='\\right'+owner.rightDelim;
      if(!text.startsWith(left)||!text.endsWith(right))return null;
      from=a+trivia(text,left.length);to=b-right.length;
    }else if(owner.type==='surd'){
      if(!text.startsWith('\\sqrt'))return null;
      const open=trivia(text,5),index=group(text,open,'[',']');
      const start=index?trivia(text,index.end):open;
      if(group(text,start)?.end!==text.length)return null;
      if(branch==='above'&&index){from=a+open+1;to=a+index.end-1;}
      else if(branch==='body'){from=a+start+1;to=b-1;}
      else return null;
    }else if(branch==='body'&&(/^\\(?:mathord|operatorname\*?|overline|underline|overbrace|underbrace|boxed)$/.test(owner.command)||
        owner.type==='accent')){
      const open=trivia(text,owner.command.length);
      if(!text.startsWith(owner.command)||group(text,open)?.end!==text.length)return null;
      from=a+open+1;to=b-1;
    }else{
      const fraction=owner.type==='genfrac'&&['above','below'].includes(branch);
      const stacked=owner.type==='overunder'&&/^\\(?:over|under)set$/.test(owner.command);
      if(!(fraction&&/^\\[dt]?(?:frac|binom)$/.test(owner.command)||stacked)||!text.startsWith(owner.command))return null;
      const first=trivia(text,owner.command.length);
      const lower=fraction?branch==='below':branch==='body';
      const upper=group(text,first);
      if(!upper){
        if(!fraction||!/^\d\d$/.test(text.slice(first)))return null;
        from=a+first+Number(lower);to=from+1;
      }else{
        const second=trivia(text,upper.end),last=group(text,second);
        if(last?.end!==text.length)return null;
        from=a+(lower?second:first)+1;
        to=a+(lower?last:upper).end-1;
      }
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
    if(before.parent!==after.parent||before.parent.branch(before.parentBranch)!==after.parent.branch(after.parentBranch))continue;
    const selected=field.getValue(start,end,'latex-without-placeholders'),text=latex.slice(a,b);
    if(selected!==text){
      const open=runCommand.exec(selected)?.[0];
      if(!open||selected!==open+text+'}')continue;
    }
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

export function createFormulas(host,{engine='lualatex',ownsRows,commit,eraseEmpty,resize,focus,leave,invalid,selection,preview,promote,
    getModel,globalShortcut,t=(en=>en),manuscript,parentSource,missingPackage,getSmartFences,getBindings,hostShortcut,clipboardError,matrixChange}){
  MathfieldElement.fontsDirectory=location.protocol==='file:'?null:new URL('../vendor/mathlive/fonts/',document.baseURI).href;
  MathfieldElement.soundsDirectory=null;
  const entries=new Map();
  const palette=createPalette();
  let active=null;
  let whole=null;
  const xe=engine==='xelatex'&&!!getModel;
  const bound=engine==='lualatex'&&!!getBindings;
  // MathLive's pasteFromClipboard inserts wherever the caret ends up
  // when readText resolves. A remapped paste belongs to the original
  // session and selection, just like an asynchronous paste on paper.
  async function pasteSelection(entry){
    const {field,spelling}=entry,doc=manuscript?.(),revision=doc?.revision;
    const value=field.value,range=JSON.stringify(field.selection);
    const text=await navigator.clipboard.readText();
    if(!text||entry!==active||entry.composing||spelling!==entry.spelling||doc!==manuscript?.()||revision!==doc?.revision||
       !field.isConnected||field.readOnly||!field.matches(':focus-within')||field.value!==value||
       JSON.stringify(field.selection)!==range)return;
    const data=new DataTransfer();
    data.setData('text/plain',text);
    field.shadowRoot.querySelector('[part~="keyboard-sink"]').dispatchEvent(
      new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true,composed:true}));
  }
  let sourceBindings,fieldBindings;
  if(bound)installKeybindings(host,{
    getBindings(){
      const current=getBindings();
      if(current===sourceBindings)return fieldBindings;
      sourceBindings=current;
      // Cases is configured with prose insertion, but also wraps the live
      // field selection. Keep the router's identity stable during a chord.
      const scopes=new Map(current.scopes);
      const cases=scopes.get('editor')?.filter(b=>b.command==='insertCases')??[];
      scopes.set('math',[...(scopes.get('math')??[]),...cases]);
      return fieldBindings={...current,scopes};
    },
    getContext:event=>{
      const field=active?.field;
      if(!field||field!==event.target||active.composing||field.mode==='latex'||palette.visible)return {scopes:[]};
      return {element:field,entry:active,scopes:shortcutContexts.math};
    },
    run({scope,command},{entry},event){
      if(scope==='global'||command==='leaveFile')return hostShortcut?.(command,event)??false;
      if(scope==='system'){
        // Keep the browser's trusted clipboard event for standard strokes.
        if(command==='selectAll')return entry.field.executeCommand(command);
        const key={copy:'c',paste:'v',cut:'x'}[command];
        if(!key)return false;
        if(!event.altKey&&!event.shiftKey&&(event.ctrlKey||event.metaKey)&&event.key.toLowerCase()===key)return 'native';
        if(command==='paste'){pasteSelection(entry).catch(error=>clipboardError?.(error));return;}
        return entry.field.executeCommand(command+'ToClipboard');
      }
      if(event.repeat&&!['undo','redo','eraseObject','leaveEnvironment','superscript','subscript'].includes(command))return;
      entry.key(event,command==='insertCases'?'cases':command);
    },
  });
  function selectedText(entry,all){
    const {field}=entry;
    if(!field.isConnected||!field._mathfield)return;
    if(all)return whole===entry?{entry,whole:true,body:entry.latex}:null;
    if(active!==entry||field.selection.ranges.length!==1||palette.visible)return;
    const [from,to]=field.selection.ranges[0];
    if(from===to)return;
    const model=field._mathfield.model,left=model.at(from),right=model.at(to);
    if(!left||!right||left.parent!==right.parent)return;
    const body=authored(field,()=>field.getValue(from,to));
    if(!body||body.includes('\\placeholder'))return;
    const owner=left.parent;
    if(owner?.branch(left.parentBranch)===owner?.branch(right.parentBranch))return {entry,from,to,body};
    if(owner?.type==='array'&&Array.isArray(left.parentBranch)&&Array.isArray(right.parentBranch))
      return {entry,from,to,body,owner,cells:transform=>authored(field,()=>styleCells(field,owner,from,to,transform))};
  }
  function change(entry,value,rows){
    const m=manuscript?.(),node=entry.node;
    const op=m&&formulaEdit(m,node,value,rows,parentSource?.());
    if(m&&!op){invalid?.(node);return;}
    if(op?.missing){
      missingPackage?.(op.missing);
      return;
    }
    commit(node,value,rows,op);
    if(op?.edits.length>1){
      const delta=op.edits[0].insert.length;
      return {...node,from:node.from+delta,to:op.next.head};
    }
    return node;
  }
  const floating=xe?null:mathStyleBar(host,selectedText,({entry,whole,from,to,owner},next)=>{
    if(whole){
      floating?.hide();
      change(entry,texColors(next),ownsRows?.(entry.node));
      return;
    }
    const {field}=entry;
    field.focus();focusInput(field);
    if(owner){
      const model=field._mathfield.model;
      from=model.offsetOf(owner.leftSibling);
      to=model.offsetOf(owner);
    }
    if(!declared.get(field)?.pmb)symbolMacros(field,entry.node.macros,next);
    field.selection={ranges:[[from,to]]};
    if(!entry.node.macros?.bm&&!/\\bm\b/.test(field.value)&&/\\mathbf\b/.test(next))useMathbf.add(field);
    rememberCut(entry);
    field._mathfield.stopCoalescingUndo();
    literalInput(entry,()=>field.insert(fieldColors(next),{format:'latex',selectionMode:'item'}));
    field._mathfield.stopCoalescingUndo();
    notify(entry);
  },()=>finish());
  const markers=new MutationObserver(()=>{if(active)markMath(active.field);});
  // Resolve chords once on the shared overlay. Let the owning field run
  // the command so its slot navigation and deletion history stay intact.
  const resolved=new WeakMap();
  if(xe&&getBindings)installKeybindings(host,{
    getBindings,
    nativeBindings:xe?compileKeybindings({math:{
      undo:['ctrl+z','meta+z'],redo:['ctrl+y','meta+y','ctrl+shift+z','meta+shift+z'],
      palette:'backslash',nextSlot:'tab',previousSlot:'shift+tab',
    }}):undefined,
    getContext:()=>({element:active?.field,scopes:active&&!palette.visible&&active.field.mode!=='latex'
      ?['math','editor','global']:[]}),
    run({scope,command},context,event){
      if(scope==='global'||command==='leaveFile')return globalShortcut(command);
      if(scope==='editor'&&command!=='insertCases')return false;
      resolved.set(event,scope==='editor'?'cases':command);
      return 'native';
    }
  });
  const retain=retainFields(entries,remove);
  let colorProfile;
  let toolbar,selected;
  const showTools=target=>{
    if(!target)return toolbar?.hide();
    (toolbar??=mathToolbar(t,applyStyle)).show(target);
  };
  function currentTarget(entry,latex,from=0,to=latex?.length){
    if(!latex||!completeSelection(latex,from,to))return;
    const model=getModel();
    return {entry,latex,from,to,anchor:entry.field,source:latex.slice(from,to),model,revision:model.revision};
  }
  function liveTarget(entry){
    const {field}=entry,ranges=field.selection.ranges;
    if(ranges.length!==1||field.selectionIsCollapsed||palette.visible)return;
    const [a,b]=ranges[0],model=field._mathfield.model;
    const start=model.at(a),end=model.at(b);
    if(start.parent!==end.parent||start.parent.branch(start.parentBranch)!==end.parent.branch(end.parentBranch))return;
    const latex=editedBody(host,entry);
    if(!latex)return;
    if(a===0&&b===field.lastOffset)return currentTarget(entry,latex);
    const span=authored(field,()=>{
      const x=sourcePoint(field,latex,a),y=sourcePoint(field,latex,b);
      if(x!==null&&y!==null)return [x,y];
      const canonical=normalized(field);
      if(!canonical||canonical.length>2048)return;
      const i=sourcePoint(field,canonical,a),j=sourcePoint(field,canonical,b);
      if(i!==null&&j!==null)return mappedRange(canonical,latex,i,j);
    });
    if(span?.[0]<span?.[1])return currentTarget(entry,latex,...span);
  }
  function formatted(commands,node,latex,whole){
    return (m,op)=>{
      if(whole)op.next={anchor:node.from,head:node.to+latex.length-(node.bodyTo-node.bodyFrom)};
      return packageEdit(m,commands,latex,op);
    };
  }
  function applyStyle(target,key,value){
    const {entry,latex,from,to,source,model,revision}=target;
    const {field,node}=entry;
    if(entries.get(node.from)!==entry||model!==getModel()||revision!==model.revision)return;
    const editing=entry===active;
    if(editing){
      const now=key==='matrix'?currentTarget(entry,editedBody(host,entry)):liveTarget(entry);
      if(!now||now.latex!==latex||now.from!==from||now.to!==to)return;
    }else if(active||selected!==entry||entry.latex!==latex)return;
    let styled=styledMath(source,key,value);
    if(!styled||styled===source)return;
    if(key==='size'&&(from||to!==latex.length))styled='{'+styled+'}';
    const after=latex.slice(0,from)+styled+latex.slice(to);
    if(!balanced(after)||!packageEdit(model,[key],after,{edits:[],next:model.selection}))return invalid?.(node);
    toolbar?.hide();
    if(!editing)return commit(node,after,!!ownsRows?.(node),formatted([key],node,after,true));
    const previous=normalized(field);
    const options={format:'latex',selectionMode:'item'};
    if(key==='matrix')options.insertionMode='replaceAll';
    const style=key==='textcolor'?{color:value}:mathFontStyles[key];
    field._mathfield.stopCoalescingUndo();
    if(style){
      const before=field.value;
      field.applyStyle(style,{operation:'set'});
      // MathLive 0.108 records insert() but not applyStyle(). Snapshot
      // the selected result in its own history, not in paper history.
      if(field.value!==before)field._mathfield.snapshot();
    }
    else field.insert(liveColors(styled),options);
    field._mathfield.stopCoalescingUndo();
    const result=normalized(field);
    // Keep the actual source, including macros, comments and spacing outside
    // the target. MathLive's canonical string is only the next diff baseline.
    if(result===previous)return;
    if(result==null||!sameProjection(host,entry,after,result)){
      field.executeCommand('undo');
      notify(entry);
      return invalid?.(node);
    }
    if(result!==entry.initial){
      entry.projection={latex:after,value:result};
      const history=field._mathfield.undoManager,step=history.stack[history.index];
      if(step)entry.spelling.set(step,entry.projection);
      (entry.formats??=new Set()).add(key);
    }
    notify(entry);
  }
  function run(name){
    if(!active)return false;
    const entry=active,{field,node}=entry;
    if((name==='bold'||name==='mathbf')&&!node.macros?.bm&&!/\\bm\b/.test(field.value))useMathbf.add(field);
    const read=(a,b)=>authored(field,()=>a===b?'':field.getValue(a,b));
    // A template can replace the whole formula before moving the caret
    // into one of its slots. Retain both positions in MathLive's history.
    const command=name!=='undo'&&name!=='redo';
    if(command)field._mathfield.stopCoalescingUndo();
    const environment=xe&&mathEnvironments.has(name)&&!node.macros?.[name];
    if(environment&&!packageEdit(getModel(),[name],templates[name],{edits:[],next:getModel().selection})){
      invalid?.(node);
      return false;
    }
    const grid=!xe&&['addColumn','removeColumn','addRow','removeRow','newline'].includes(name)&&authored(field,()=>gridEdit(entry,name));
    const done=literalInput(entry,()=>runMath(entry,name,node.macros,read));
    if(done&&environment)(entry.formats??=new Set()).add(name);
    if(command)field._mathfield.stopCoalescingUndo();
    if(done&&grid)editedBody(host,entry,undefined,grid);
    notify(entry);
    return done;
  }
  function openPalette(options){
    if(options)return palette.open(options);
    if(!active)return false;
    const entry=active,{field,node}=entry;
    return palette.open({
      rect:()=>active===entry&&(field.shadowRoot.querySelector('.ML__caret,.ML__text-caret,.ML__selection')??field).getBoundingClientRect(),
      macros:node.macros,field,
      dismiss:()=>queueMicrotask(()=>{
        if(active===entry&&!field.matches(':focus-within')&&!palette.visible)finish();
      }),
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
        entry.alternate=null;
        entry.size=next;
        changed=true;
      }
    }
    if(changed)resize();
  });

  function rememberCut(entry,key){
    const {field}=entry;
    const value=entry.projection?.value??entry.initial;
    entry.cut=null;
    if(!value||value.length>2048||field.selection.ranges.length!==1)return;
    let [a,b]=field.selection.ranges[0];
    if(a===b){
      if(key==='Backspace'&&a>0)a--;
      if(key==='Delete'&&b<field.lastOffset)b++;
    }
    entry.cut=authored(field,()=>[sourcePoint(field,value,a),sourcePoint(field,value,b)]);
  }

  // Undo/redo replaces the atom tree. Rebind the author's empty slots
  // to their verified offsets in that same history step.
  function scriptHistory(field,authored){
    const snapshots=new WeakMap();
    let root;
    return ()=>{
      const {model,undoManager}=field._mathfield;
      const step=undoManager.stack[undoManager.index];
      if(!step)return;
      if(model.root!==root){
        root=model.root;
        for(const pos of snapshots.get(step)??[]){
          const atom=model.at(pos);
          if(atom?.type==='first')authored.add(atom);
        }
      }
      if(!snapshots.has(step))snapshots.set(step,model.root.children.filter(a=>authored.has(a)).map(a=>model.offsetOf(a)));
    };
  }

  function notify(entry){
    if(entry!==active||entry.pending)return;
    entry.pending=true;
    queueMicrotask(()=>{
      entry.pending=false;
      if(active!==entry)return;
      floating?.update(entry);
      const {node,field,latex}=entry;
      // Moving between matrix cells and surrounding atoms can leave the
      // draft string unchanged. Update controls without resyncing Source.
      const array=arrayAt(field);
      if(entry.array!==array){
        entry.array=array;
        matrixChange?.(!!array);
      }
      entry.syncSlots?.();
      // A history replay reconstructs atoms. Only snapshots containing
      // our generated rows own their breaks, never authored arrays.
      if(entry.rows||entry.rowSteps){
        const {model,undoManager:history}=field._mathfield;
        const step=history.stack[history.index],rows=splitRows(model);
        if(rows&&rows===entry.rows&&step)(entry.rowSteps??=new WeakSet()).add(step);
        else entry.rows=entry.rowSteps?.has(step)?rows:null;
      }
      const value=normalized(field);
      if(xe)showTools(liveTarget(entry));
      if(value!==entry.initial){
        if(entry.shown!==value){
          entry.shown=value;
          const next=editedBody(host,entry,value);
          const draft=next===''&&!node.display&&node.bodyFrom===node.from+1?' ':next;
          if(entry.draft!==draft){
            entry.draft=draft;
            preview?.(node,draft);
          }
        }
        return;
      }
      entry.projection=null;
      entry.shown=null;
      if(entry.draft!=null)preview?.(node,null);
      entry.draft=null;
      if(!selection)return;
      const ranges=field.selection.ranges;
      if(ranges.length===1){
        const [a,b]=ranges[0];
        const [from,to]=authored(field,()=>{
          const start=sourcePoint(field,latex,a);
          const end=a===b?start:sourcePoint(field,latex,b);
          if(start!==null&&end!==null)return [start,end];
          if(!value||value===latex||value.length>2048)return null;
          const x=sourcePoint(field,value,a),y=a===b?x:sourcePoint(field,value,b);
          return x===null||y===null?null:mappedRange(value,latex,x,y);
        })??[null,null];
        if(from!==null&&to!==null&&from<=to){
          const backward=field.selection.direction==='backward';
          selection(node,node.bodyFrom+(backward?to:from),node.bodyFrom+(backward?from:to));
          return;
        }
      }
      selection(node,node.bodyFrom,node.bodyTo);
    });
  }

  function finish(cancel=false){
    if(!active)return;
    const entry=active;
    floating?.hide();
    toolbar?.hide();
    palette.close();
    markers.disconnect();
    active=null;
    entry.array=null;
    const {node,field,latex}=entry;
    setFences(entry,false);
    if(!cancel&&entry.paired){
      // MathLive serializes a suggested closer like a typed one. Match
      // commitUnclosedFences even if input arrives after the exit key.
      for(const atom of field._mathfield.model.root.children){
        if(atom.type!=='leftright'||atom.leftDelim!=='?'&&atom.rightDelim!=='?')continue;
        if(atom.leftDelim==='?')atom.leftDelim='.';
        if(atom.rightDelim==='?')atom.rightDelim='.';
        atom.variant='left...right';
        atom.isDirty=true;
      }
    }
    entry.syncSlots?.();
    // Moving into an empty script can create a branch without an input event.
    // The caret may already have left that slot by the time we commit.
    if(!cancel&&(entry.typed||xe&&entry.initial!=null&&normalized(field)!==entry.initial))
      clearEmptyScripts(field,false,entry.authoredSlots);
    const next=cancel?latex:editedBody(host,entry);
    field.removeAttribute('data-lineae-editing');
    field.removeAttribute('data-empty-matrix-cell');
    releaseInput(field);
    field.inert=field.hasAttribute('data-native');
    function restore(){
      if(entry.paired){
        // replaceAll skips empty fences. After clearing the root, use
        // the model setter so empty input also repaints and resets the caret.
        field._mathfield.model.root.setChildren([],'body');
        field._mathfield.setValue(fieldColors(latex),{silenceNotifications:true,mode:'math'});
      }else{
        if(declared.has(field))field.value='';
        field.value=xe?liveColors(latex):fieldColors(latex);
      }
      field.toggleAttribute('data-empty',!latex.trim());
    }
    if(next===null||cancel){
      preview?.(node,null);
      restore();
      if(next===null)invalid?.(node);
    }else if(next!==latex){
      // Two adjacent dollars would open display math instead of an empty
      // inline object. Use TeX's invisible space between those delimiters.
      const empty=!node.display&&node.bodyFrom===node.from+1?' ':'';
      const value=next||empty;
      if(xe){
        const body=entry.colors?texColors(value):value;
        const before=xe&&getModel().doc.from;
        commit(node,body,Boolean(entry.rows&&entry.rows===splitRows(field._mathfield.model)),
          entry.formats?formatted(entry.formats,node,body,false):undefined);
        // A new package shifts every body offset before leave() looks up
        // the formula in the relaid document. Use the applied preamble.
        if(xe&&before){
          const shift=getModel().doc.from-before;
          if(shift)return {...node,from:node.from+shift,to:node.to+shift+body.length-(node.bodyTo-node.bodyFrom)};
        }
      }else{
        const changed=change(entry,value,Boolean(entry.rows&&entry.rows===splitRows(field._mathfield.model)));
        if(changed)return changed;
        preview?.(node,null);
        if(entry.paired)restore();
        else field.value=fieldColors(latex);
      }
    }else if(entry.draft!=null)preview?.(node,null);
    return node;
  }

  function remove(entry){
    if(entry===whole){whole=null;floating?.hide();}
    if(entry===active||entry===selected){selected=null;toolbar?.hide();}
    if(entry===active){palette.close();markers.disconnect();active=null;}
    observer.unobserve(entry.field);
    entry.field.remove();
    entries.delete(Number(entry.field.dataset.from));
  }

  function setFences(entry,enabled){
    if(!!entry.smart===enabled)return;
    entry.field._setOptions({smartFence:enabled});
    entry.smart=enabled;
  }
  // Smart input also controls painting the suggested closing delimiter.
  // Keep it through keyup, but never use MathLive's smart parser for TeX:
  // it consumes inner parentheses in expressions such as \log(p(m)).
  function literalInput(entry,insert){
    if(!entry.smart)return insert();
    setFences(entry,false);
    try{return insert();}
    finally{if(active===entry)setFences(entry,true);}
  }
  function ensure(node,latex){
    let entry=entries.get(node.from);
    if(entry&&(entry.latex!==latex||entry.node.display!==node.display||entry.node.macros!==node.macros||
        xe&&entry.colors!==colorProfile&&entry!==active&&/\\(?:textcolor|color|colorbox)\b/.test(latex))){
      remove(entry);
      entry=null;
    }
    if(entry){
      entry.node=node;
      return entry;
    }
    const colors=xe?colorProfile:xcolorMaps(formulaPreamble(manuscript?.(),parentSource?.()));
    const field=makeField(latex,node.display,node.macros,colors,xe);
    field.dataset.from=node.from;
    field.toggleAttribute('data-empty',!latex.trim());
    entry={node,latex,field,colors,placed:false,bound,xe};
    entries.set(node.from,entry);
    field.addEventListener('mount',()=>{
      installMathFieldStyle(field,{matchLineHeight:true,profileOwner:host});
      // Use the application's rendering registers without reparsing live atoms.
      field.setLineaeTypesettingRegisters?.({lineaeLuaTypesetting:engine==='lualatex'});
    });
    // MathLive schedules keyboard focus later than its pointer selection.
    // Attach the sink in this event turn so a fast first keystroke is not lost.
    field.addEventListener('pointerdown',event=>{
      if(event.button===0){
        entry.exitedStyle=entry.pendingKey=entry.arrow=entry.replacement=null;entry.dollar=false;
        queueMicrotask(()=>{if(field.isConnected)focusInput(field);});
      }
    },true);
    field.addEventListener('focus',()=>{
      if(active===entry)return;
      if(active)finish();
      entry.alternate=null;
      selected=null;toolbar?.hide();entry.formats=null;
      active=entry;
      // An unchanged field can be retained after cancel or after undoing
      // its last edit. An abandoned draft must not reappear on re-entry.
      if(engine==='lualatex'&&(field.canUndo()||field.canRedo())){
        field.resetUndo();
        field._mathfield.snapshot();
      }
      allowAccentEditing(field);
      entry.initial=normalized(field);
      entry.rows=ownsRows?.(entry.node)?splitRows(field._mathfield.model):null;
      entry.rowSteps=null;
      // An authored x^{} may carry meaning. Only erase abandoned empty
      // script slots created during this edit.
      entry.authoredSlots=new WeakSet();
      entry.syncSlots=null;
      for(const atom of field._mathfield.model.root.children){
        if(atom.type==='first'&&['subscript','superscript'].includes(atom.parentBranch)&&
           atom.parent.branch(atom.parentBranch).length===1){
          entry.authoredSlots.add(atom);
          if(xe)entry.syncSlots??=scriptHistory(field,entry.authoredSlots);
        }
      }
      entry.typed=false;entry.cut=entry.paste=null;entry.spelling=new WeakMap();
      entry.paired=entry.composing=false;
      entry.arrow=entry.script=entry.replacement=null;entry.prefix=entry.literalFence=false;
      entry.syncSlots?.();
      entry.exitedStyle=entry.pendingKey=null;entry.dollar=false;
      field.setAttribute('data-lineae-editing','');
      markers.observe(field.shadowRoot,{subtree:true,childList:true});
      markMath(field);
      entry.projection=null;
      entry.shown=null;
      entry.draft=null;
      focus(entry.node);
      notify(entry);
    });
    field.addEventListener('blur',event=>{
      if(active===entry&&!field.hasAttribute('data-lineae-command-open')&&!floating?.contains(event.relatedTarget))finish();
    });
    field.addEventListener('selection-change',()=>{
      // Input notifications can lag several keys. A single-key script is
      // complete as soon as its first atom exists, before the next keydown.
      if(entry.script)queueMicrotask(()=>{if(active===entry)finishScript(entry);});
      notify(entry);
    });
    field.addEventListener('input',()=>{
      allowAccentEditing(field);
      entry.typed=true;
      field.toggleAttribute('data-empty',!field.value.trim());
      notify(entry);
    });
    function exit(direction,cancel=false){
      if(active!==entry)return;
      leave(finish(cancel),direction);
    }
    function upgrade(key){
      const node=entry.node;
      finish(true);
      if(promote(node)===false&&field.isConnected){
        field.inert=false;field.focus();focusInput(field);
        field.insert('\\'+key,{format:'latex',selectionMode:'after'});
      }
    }
    function fresh(){return promote&&active===entry&&!entry.node.display&&!entry.typed&&!entry.latex.trim();}
    field.addEventListener('beforeinput',event=>{
      if(event.inputType?.startsWith('delete')&&!event.isComposing){
        // MathLive 0.108 records deleteBackward/Forward *before* deleting.
        // Complete that same step for redo, preserving its typing group.
        const {model,undoManager:history}=field._mathfield;
        const step=history.stack[history.index];
        if(step&&/^delete(?:Backward|Forward)$/.test(history.lastOp))queueMicrotask(()=>{
          if(active===entry&&history.stack[history.index]===step)Object.assign(step,model.getState());
        });
      }
      if(event.isComposing||event.inputType!=='insertText'||palette.visible)return;
      const history=field._mathfield.undoManager;
      if(engine==='lualatex'&&history.lastOp==='delete'){
        // MathLive 0.108 deletes a selected placeholder before typing its
        // replacement. Discard only that intermediate state once insertion
        // succeeds. A cancelled input or an ordinary Delete stays undoable.
        const empty=history.stack[history.index];
        queueMicrotask(()=>{
          if(active===entry&&history.index>1&&history.stack[history.index-1]===empty&&history.lastOp.startsWith('insert')){
            history.stack.splice(history.index-1,1);
            history.index--;
          }
        });
      }
      rememberCut(entry);
      const paletteKey=event.data==='\\'&&(!bound||getBindings().scopes.get('math')?.some(
        key=>key.command==='palette'&&key.first==='\\'&&!key.second));
      if(paletteKey||(event.data==='#'||event.data==='$')&&fresh()){
        event.preventDefault();event.stopImmediatePropagation();
        if(event.data!=='\\')upgrade(event.data);
        else openPalette();
      }
    },true);
    field.addEventListener('compositionstart',()=>{entry.composing=true;entry.fresh=fresh();},true);
    field.addEventListener('compositionend',event=>{
      if(entry.fresh&&(event.data==='#'||event.data==='$'))queueMicrotask(()=>{if(active===entry)upgrade(event.data);});
      entry.composing=entry.fresh=false;
    },true);
    field.addEventListener('paste',event=>{
      setFences(entry,false);
      if(engine!=='lualatex'||active!==entry||event.defaultPrevented)return;
      entry.paste=clipboardBody(event.clipboardData);
      if(entry.paste)rememberCut(entry);
    },true);
    entry.key=(event,command)=>{
      const erase=command==='eraseObject'||(!bound||xe)&&(event.key==='Backspace'||event.key==='Delete');
      if(erase){
        // A fresh erase at the empty root targets the paper object. Use
        // the model, not the deferred input event (entry.typed can lag).
        if(eraseEmpty&&active===entry&&!entry.composing&&!event.repeat&&
           (command==='eraseObject'||!event.ctrlKey&&!event.metaKey&&!event.altKey)&&
           field.lastOffset===0&&field.selectionIsCollapsed&&!field.value.trim()&&
           !entry.node.aligned&&!entry.node.equationLabel&&(!entry.latex.trim()||entry.initial)){
          // The editable body may omit a label, tag or boundary comment.
          // Deleting those requires selecting the entire object on paper.
          const {from,to}=entry.node;
          const source=manuscript?.()?.source.slice(from,to)??entry.latex;
          if(!mathSourceComments(source)&&!/\\(?:label|tag|notag|nonumber)\b/.test(source)){
            eraseEmpty(finish(true));
            return true;
          }
        }
        const forward=event.key==='Delete';
        rememberCut(entry,forward?'Delete':'Backspace');
        const op=forward?'deleteForward':'deleteBackward';
        if(field._mathfield.undoManager.lastOp!==op)field._mathfield.stopCoalescingUndo();
      }
      const handled=mathKey(entry,event,{run,open:openPalette,exit,promote:fresh()&&upgrade},command);
      if(!handled&&command==='eraseObject'&&(!xe||!['Delete','Backspace'].includes(event.key))){
        field.executeCommand(event.key==='Delete'?'deleteForward':'deleteBackward');
        notify(entry);
        return true;
      }
      if(handled||command)notify(entry);
      return handled;
    };
    field.addEventListener('keydown',event=>{
      if(event.isComposing||event.keyCode===229||field.mode==='latex'||event.getModifierState?.('AltGraph'))return;
      const binding=xe&&getBindings?resolved.get(event)??null:undefined;
      if(entry.key(event,binding)){
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if(engine==='lualatex'&&field.mode==='math'&&getSmartFences){
        const enabled=getSmartFences()===true;
        if(enabled&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&/^[()[\]{}|]$/.test(event.key))entry.paired=true;
        setFences(entry,enabled&&entry.paired);
      }
      if(binding!=='enterLine'&&event.key!=='Enter'&&event.key!=='Escape')return;
      event.preventDefault();
      event.stopPropagation();
      exit('after',event.key==='Escape');
    },true);
    field.addEventListener('move-out',event=>{
      const {direction}=event.detail;
      const vertical=engine==='lualatex'&&(direction==='upward'||direction==='downward');
      if(!vertical&&direction!=='forward'&&direction!=='backward')return;
      event.preventDefault();
      if(entry.leavingStructure)return;
      // MathLive still calls model.announce after dispatching move-out.
      // A commit may unmount that model. Finish its command first, then
      // let exit verify that this field still owns the draft.
      const target=vertical?(direction==='upward'?'up':'down'):(direction==='backward'?'before':'after');
      if(engine!=='lualatex')return exit(target);
      queueMicrotask(()=>exit(target));
    });
    host.append(field);
    observer.observe(field);
    return entry;
  }

  // A provisional TeX band can be rejected after measurement. Probing the
  // band and then the full draft must not resize and synchronously measure
  // every unchanged MathLive element twice per keystroke. Retain exactly
  // one alternative measurement, using it only for the same inactive field.
  function setSize(entry,px,pt,size){
    entry.alternate=entry!==active&&entry.size?{px:entry.px,pt:entry.pt,size:entry.size}:null;
    entry.field.style.fontSize=px+'px';
    entry.px=px;entry.pt=pt;entry.size=size;
  }
  function xeMatrixMenu(node,{item,message}){
    const entry=entries.get(node.from);
    if(!entry)return false;
    const latex=active===entry?editedBody(host,entry):entry.latex;
    if(latex)item('copyMath','Copy LaTeX','复制 LaTeX',async()=>{
      try{await navigator.clipboard.writeText(latex);}
      catch{message(t('Clipboard unavailable.','无法访问剪贴板。'));}
    });
    const name=latex&&matrixName(latex);
    if(!name)return false;
    const target=currentTarget(entry,latex);
    if(!target)return false;
    const api=this;
    function add(command){
      if(active!==entry&&!api.edit(node))return;
      const {field}=entry,model=field._mathfield.model;
      if(!arrayAt(field)){
        const array=model.root.children.find(a=>a.type==='array');
        const last=array?.getCell(array.rowCount-1,array.colCount-1)?.at(-1);
        if(!last)return;
        field.position=model.offsetOf(last);
      }
      run(command);
    }
    item('addRow','Add matrix row','添加矩阵行',()=>add('addRow'));
    item('addColumn','Add matrix column','添加矩阵列',()=>add('addColumn'));
    for(const env of matrixNames)item('matrix-'+env,env,env,()=>applyStyle(target,'matrix',env),name===env);
    item('matrix-custom','Custom delimiters…','自定义左右括号…',async()=>{
      if(active!==entry&&!api.edit(node))return;
      const pair=await pickDelimiters(entry.field);
      if(pair&&active===entry)applyStyle(target,'matrix',pair);
    });
    return true;
  }
  return {
    begin(source,change){
      retain(source,change);
      if(xe&&source){
        const m=getModel();
        colorProfile=xcolorMaps(m.source.slice(0,m.doc.from));
      }
    },
    selected(node,math,selection){
      if(xe)return;
      const entry=!math&&node?.type==='math'&&node.from===Math.min(selection.head,selection.anchor)&&
        node.to===Math.max(selection.head,selection.anchor)?entries.get(node.from):null;
      if(entry===whole)return;
      whole=entry;
      floating?.update(entry,true);
    },
    measure(node,latex,px,pt){
      // Share the application's Computer Modern rules and script registers.
      // Display style changes operators and limits, not the surrounding em.
      if(pt)setFormulaProfile(host,engine,pt);
      const entry=ensure(node,latex);
      entry.requested=null;
      if(px&&(entry.px!==px||entry.pt!==pt)){
        const other=entry.alternate;
        if(entry!==active&&other?.px===px&&other.pt===pt){
          entry.requested=other;
          return other.size;
        }
        setSize(entry,px,pt,null);
      }
      return entry.size??=metrics(entry.field);
    },
    place(node,latex,x,y,native=false,maxWidth){
      const entry=ensure(node,latex);
      if(entry.requested){
        const {px,pt,size}=entry.requested;
        setSize(entry,px,pt,size);
        entry.requested=null;
      }
      entry.placed=true;
      const {field}=entry;
      field.style.left=x+'px';
      field.style.top=y+'px';
      if(node.amsRow!=null||field.style.maxWidth){
        // Only a bounded slot needs MathLive's horizontal caret scrolling.
        // Its shared free-standing style allows content to overflow.
        if((maxWidth!=null)!==!!field.style.maxWidth){
          const content=field.shadowRoot?.querySelector('.ML__content');
          if(maxWidth==null)content?.style.removeProperty('overflow');
          else content?.style.setProperty('overflow','hidden','important');
        }
        // A narrow single-letter column can be smaller than the ordinary
        // empty-field minimum, which would otherwise override max-width.
        field.style.maxWidth=maxWidth==null?'':maxWidth+'px';
        field.style.minWidth=maxWidth==null?'':'min(.65em,'+maxWidth+'px)';
      }
      field.toggleAttribute('data-native',native);
      // MathLive's shadow glyphs override pointer-events on their host.
      // Only the paper may receive gestures on a hidden native field.
      // Reassigning a reflected boolean mutates every inactive math field
      // on every keystroke, even when it stays hidden behind native ink.
      const inert=native&&entry!==active;
      if(field.inert!==inert)field.inert=inert;
    },
    end(keepNative=false){
      // retainFields has already discarded edited ranges. Keep the other
      // inert fields mounted while their native pages await a replacement.
      for(const entry of entries.values())
        if(!entry.placed&&!(keepNative&&entry.field.inert&&entry.field.hasAttribute('data-native')))remove(entry);
    },
    edit(node,atEnd=true){
      const field=entries.get(node.from)?.field;
      if(!field)return false;
      field.inert=false;
      field.focus();
      focusInput(field);
      field.position=atEnd?field.lastOffset:0;
      return true;
    },
    editAt(node,event){
      // The first gesture starts on LuaTeX ink. A plain click keeps the
      // established focus-at-end behavior. A drag must select immediately,
      // even though the live field was not the original pointer target.
      // Commit can move a sibling. Resolve the originally hit entry by
      // its retained identity, never by the coordinates after repagination.
      const hit=entries.get(node.from);
      if(!hit)return false;
      if(active&&active!==hit)finish();
      if(!hit.field.isConnected||!this.edit(hit.node))return false;
      const field=active?.field,owner=event.currentTarget;
      if(!field||!owner?.hasPointerCapture||event.pointerId==null)return true;
      const {pointerId,clientX,clientY}=event;
      if(xe){
        const at=field.getOffsetFromPoint(clientX,clientY);
        const model=field._mathfield.model,atom=at<0?null:model.at(at);
        const slot=atom?.type==='placeholder'?atom:
          atom?.rightSibling?.type==='placeholder'?atom.rightSibling:null;
        if(slot){
          const end=model.offsetOf(slot);
          field.selection={ranges:[[end-1,end]],direction:'forward'};
        }else if(atom?.parent?.type==='array')field.position=at;
      }
      const controller=new AbortController(),{signal}=controller;
      owner.setPointerCapture(pointerId);
      owner.addEventListener('lostpointercapture',e=>{
        if(e.pointerId===pointerId)controller.abort();
      },{signal});
      owner.addEventListener('pointermove',e=>{
        if(e.pointerId!==pointerId||active?.field!==field||Math.hypot(e.clientX-clientX,e.clientY-clientY)<3)return;
        const start=field.getOffsetFromPoint(clientX,clientY);
        const end=field.getOffsetFromPoint(e.clientX,e.clientY,{bias:Math.sign(e.clientX-clientX)});
        if(start<0||end<0)return;
        // Normalize across structured branches just as MathLive's own
        // drag does, then let the element setter paint the new selection.
        const {model}=field._mathfield;
        model.extendSelectionTo(start,end);
        field.selection=model.selection;
        notify(active);
      },{signal});
      return true;
    },
    editSource(node,from,to=from){
      const entry=entries.get(node.from);
      if(!entry)return false;
      const {field,latex}=entry;
      const a=Math.min(from,to)-node.bodyFrom,b=Math.max(from,to)-node.bodyFrom;
      const initial=normalized(field);
      const range=(active!==entry||initial===entry.initial)&&authored(field,()=>{
        const direct=formulaRange(field,latex,a,b);
        if(direct||!initial||latex.length>2048||field.lastOffset>128)return direct;
        const mapped=mappedRange(latex,initial,a,b);
        return mapped&&formulaRange(field,initial,...mapped);
      });
      // Unprovable ranges cannot safely become a whole-formula selection.
      if(!range)return false;
      field.inert=false;
      field.focus();
      focusInput(field);
      field.selection={ranges:[range],direction:from>to?'backward':'forward'};
      // The public mode switch wraps selected text in quotes and adds an
      // undo step. Locating a source range only changes its input mode.
      const {model}=field._mathfield;
      const mode=model.at(range[0]+1)?.mode;
      if((mode==='text'||mode==='math')&&mode===model.at(range[1])?.mode)model.mode=mode;
      field._mathfield.stopCoalescingUndo();
      return true;
    },
    selectObject(from,to){
      if(!xe||active)return;
      const hit=entries.get(from);
      selected=hit?.placed&&hit.node.to===to?hit:null;
      showTools(selected&&currentTarget(selected,selected.latex));
    },
    openPalette,run,
    matrixMenu(item,node){
      if(xe)return xeMatrixMenu.call(this,item,node);
      const target=node?entries.get(node.from):active;
      if(!target)return;
      const {field}=target;
      const owner=!node&&arrayAt(field);
      // An inactive field may remember an old caret. Without an explicit
      // target only a single, unambiguous matrix can be edited.
      const {model}=field._mathfield;
      const matrices=owner?[owner]:model.root.children.filter(a=>a.type==='array');
      if(matrices.length!==1)return;
      const matrix=matrices[0];
      const switchable=matrixTypes.includes(matrix.environmentName);
      if(!owner&&!switchable)return;
      const activate=()=>{
        if(!field.isConnected||entries.get(target.node.from)!==target)return false;
        if(node&&!this.edit(node))return false;
        return active===target&&model.at(model.offsetOf(matrix))===matrix;
      };
      const edit=command=>{
        if(!activate())return;
        if(!owner)field.position=model.offsetOf(matrix);
        if(arrayAt(field)===matrix)run(command);
      };
      const inside=owner&&model.at(field.position)!==matrix;
      const control=(command,en,zh)=>item(command,en,zh,()=>edit(command),!canEditArray(matrix,command));
      control('addRow','Add matrix row','添加矩阵行');
      control('addColumn','Add matrix column','添加矩阵列');
      control('removeRow',inside?'Delete matrix row':'Delete last matrix row',inside?'删除矩阵行':'删除矩阵末行');
      control('removeColumn',inside?'Delete matrix column':'Delete last matrix column',inside?'删除矩阵列':'删除矩阵末列');
      if(!switchable)return;
      for(const name of matrixTypes){
        if(matrix.environmentName===name)continue;
        item('matrix-'+name,'Switch to '+name,'更换为 '+name,()=>{
          if(!activate())return;
          changeMatrix(field,matrix,name,(a,b)=>authored(field,()=>field.getValue(a,b)));
          notify(target);
        });
      }
      item('copyLatex','Copy LaTeX','复制 LaTeX',()=>{
        const source=active===target?editedBody(host,target):target.latex;
        if(source!=null)return navigator.clipboard.writeText(source);
      });
    },
    exit(){
      if(!active)return;
      leave(finish(),'after');
    },
    literalFence(){if(active)active.literalFence=true;},
    get canUndo(){return active?.field.canUndo()??false;},
    get canRedo(){return active?.field.canRedo()??false;},
    get inArray(){return Boolean(active&&arrayAt(active.field));},
    get canAddColumn(){return canEditArray(active&&arrayAt(active.field),'addColumn');},
    get canRemoveColumn(){return canEditArray(active&&arrayAt(active.field),'removeColumn');},
    get canRemoveRow(){return canEditArray(active&&arrayAt(active.field),'removeRow');},
    get paletteOpen(){return palette.visible||floating?.contains(document.activeElement);},
    closePalette:palette.close,
    command(name){
      if(!active)return false;
      const entry=active;
      const applied=entry.field.executeCommand(name);
      notify(entry);
      return applied;
    },
    insert(latex){
      if(!active||typeof latex!=='string'||!latex.trim())return false;
      const entry=active,{field}=entry;
      // End the typing group and retain the current range on MathLive's
      // own undo step before an operator or a template moves the caret.
      field._mathfield.stopCoalescingUndo();
      // Only translate toolbar templates. Authored \mathord groups belong
      // to the document and must never be stripped during serialization.
      const template=latex.replaceAll('\\placeholder{}','#?');
      const symbol=/^\\([A-Za-z]+)$/.exec(template)?.[1];
      const command=symbol&&mathSymbols.includes(symbol)?symbol:Object.keys(templates).find(key=>
        templates[key]===template||templates[key]==='\\'+key+' #?'&&template==='\\'+key+'\\mathord{#?}');
      // The parent also offers templates of other shapes, e.g. a 1x1
      // matrix. Keep the user's selection in their first editable slot.
      if(!command&&template.includes('#?')){
        const selected=authored(field,()=>field.selection.ranges.map(([a,b])=>a===b?'':field.getValue(a,b)).join(''));
        if(selected==null)return false;
        if(selected)latex=template.replace('#?',()=>selected);
      }
      entry.arrow=null;
      const applied=command?run(command):literalInput(entry,()=>field.insert(latex,{mode:'math',format:'latex',selectionMode:'placeholder'}));
      // Operators move the caret after insertion. Retain that position for redo.
      field._mathfield.stopCoalescingUndo();
      if(!command)notify(entry);
      return applied;
    },
    finish(){return finish();},
    destroy(){
      toolbar?.destroy();
      palette.destroy();
      floating?.destroy();
      observer.disconnect();
      for(const entry of entries.values())remove(entry);
    },
  };
}
