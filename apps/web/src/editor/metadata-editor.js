import {Editor,Node,Extension} from '@tiptap/core';
import {Plugin,TextSelection} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {history,undo,redo} from '@tiptap/pm/history';
import {minimalChange} from './source-eol.mjs';
import {serialize} from './latex-codec.js';
import {inlineContent} from '../../latex/blocks.mjs';
import {textCommands} from '../../latex/inline.mjs';
import {sourceStructure} from '../../latex/source-structure.mjs';
import {MathNode,insertFormula,focusMathKeyboard} from './math-node.js';

// Preserve the metadata bar's existing quad/qquad text spacing without
// rewriting spacing inside formulas or environments.
function metadataContent(raw){
  const changes=[];let environments=0;
  for(const token of sourceStructure(raw)){
    if(token.kind==='begin')environments++;
    if(token.kind==='end')environments--;
    if(environments||token.kind!=='command'||!['\\quad','\\qquad'].includes(token.value)||raw[token.end]==='@')continue;
    const tail=/^(?:\{\}|[ \t\r\n]*)/.exec(raw.slice(token.end))[0];
    changes.push({...token,end:token.end+tail.length,text:token.value==='\\quad'?'\u2003':'\u2003\u2003'});
  }
  for(const change of changes.reverse())raw=raw.slice(0,change.index)+change.text+raw.slice(change.end);
  return inlineContent(raw,true,{preserveBreakSource:true})?.map(node=>{
    const date=node.marks?.find(mark=>mark.type==='dateCommand');
    if(!date)return node;
    return {type:'metadataDate',attrs:{source:date.attrs.source,sample:node.text},
      marks:node.marks.filter(mark=>mark!==date)};
  });
}

// Both ends of a canonical edit can differ from the original spelling.
// Prefer a local replacement anchored by the unchanged prefix or suffix.
// The caller checks the resulting projection before accepting the candidate.
export function metadataPatch(raw,previous,next,verify,encode=text=>text){
  const [{from,to,insert}]=minimalChange(previous,next);
  if(previous===next)return raw;
  const offsets=new Set();
  if(raw.startsWith(previous.slice(0,to)))offsets.add(from);
  if(raw.endsWith(previous.slice(from)))offsets.add(raw.length-previous.length+from);
  const replacement=encode(insert);
  for(const start of offsets){
    const left=raw.slice(0,start),right=raw.slice(start+to-from);
    const delimiter=/(?:^|[^\\])(?:\\\\)*\\[A-Za-z]+$/.test(left)&&/^[\p{L} ]/u.test(replacement+right)?'{}':'';
    const candidate=left+delimiter+replacement+right;
    if(verify(candidate))return candidate;
  }
  return null;
}

// A title is an inline fragment, not a second document body. Reuse the body
// formula node and codec, with a local draft history until the field is left.
export function createMetadataEditor({className,extensions,openCompletion,formulaCommands,insertFormulaCommand,commit,leave}){
  let initial=null,raw=null,generation=null,menuOpen=false;
  const doc=Node.create({name:'doc',topNode:true,content:'paragraph',
    addAttributes:()=>({layoutPreamble:{default:''}})});
  const paragraph=Node.create({name:'paragraph',content:'inline*',group:'block',parseHTML:()=>[{tag:'p'}],renderHTML:()=>['p',0]});
  const text=Node.create({name:'text',group:'inline'});
  const hardBreak=Node.create({name:'hardBreak',inline:true,group:'inline',selectable:false,
    addAttributes:()=>({source:{default:null}}),parseHTML:()=>[{tag:'br'}],
    renderHTML:({node})=>{
      const gap=/^\\\\\[\s*(\d+(?:\.\d*)?|\.\d+)(em|ex|pt|pc|in|mm|cm)\s*\]/.exec(node.attrs.source??'');
      return gap?['span',{class:'metadata-break',style:'--metadata-gap:'+gap[1]+gap[2]},['br']]:['br'];
    }});
  // Keep the sampled date indivisible. Editing adjacent text writes the
  // original control sequence, never characters from the displayed sample.
  const metadataDate=Node.create({name:'metadataDate',inline:true,group:'inline',atom:true,
    addAttributes:()=>({source:{default:''},sample:{default:''}}),
    renderHTML:({node})=>['span',{'data-date-command':node.attrs.source},node.attrs.sample],
  });
  const localHistory=Extension.create({name:'metadataHistory',addProseMirrorPlugins:()=>[history(),new Plugin({props:{
    decorations(state){
      const decorations=[];
      state.doc.descendants((node,pos)=>{
        const name=node.marks.find(mark=>mark.type.name==='textCommand')?.attrs.name;
        if(!node.isText||!['LaTeX','TeX'].includes(name)||node.text!==name.repeat(node.text.length/name.length))return;
        for(let offset=0;offset<node.text.length;offset+=name.length){
          if(name==='LaTeX')decorations.push(Decoration.inline(pos+offset+1,pos+offset+2,{class:'tex-logo-a'}));
          const e=pos+offset+name.indexOf('e');
          decorations.push(Decoration.inline(e,e+1,{class:'tex-logo-e'}));
        }
      });
      return DecorationSet.create(state.doc,decorations);
    },
  }})]});
  const host=document.createElement('div');
  const editor=new Editor({element:host,extensions:[doc,paragraph,text,hardBreak,metadataDate,MathNode,...extensions,localHistory],
    content:{type:'doc',content:[{type:'paragraph'}]},onUpdate:({editor})=>{editor.view.dom.dataset.empty=String(!editor.state.doc.firstChild.content.size);},editorProps:{
      handleTextInput(view,from,to,value,defaultTransaction){
        if(view.composing||defaultTransaction().getMeta('composition'))return false;
        if(value==='\\'||value==='$'){
          // Native cursor movement can arrive before selectionchange. Use
          // the input range, rather than the previous ProseMirror selection.
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc,from,to)));
          if(value==='\\')commands();else insertFormula(editor);
          return true;
        }
        return false;
      },
    },
  });
  const element=editor.view.dom;
  // The app reserves .ProseMirror for the paginated body (layout, source maps
  // and native hit testing). This independent inline view must not join it.
  element.className=className+' metadata-editor';
  editor.options.element=element;
  element.editor=editor;element.spellcheck=false;
  const source=(doc=editor.state.doc)=>serialize({type:'metadata',content:doc.toJSON().content[0].content?.map((node,index,children)=>{
    if(node.type!=='metadataDate')return node;
    let source=node.attrs.source;
    if(/[a-zA-Z]$/.test(source)&&/^[a-zA-Z ]/.test(children[index+1]?.text??''))source+='{}';
    return {type:'text',text:node.attrs.sample,marks:[...(node.marks??[]),{type:'dateCommand',attrs:{source}}]};
  })})
    .replace(/\u2003{1,2}/g,space=>space.length===1?'\\quad ':'\\qquad ');
  function flush(){
    element.querySelectorAll('math-field').forEach(field=>field.dispatchEvent(new Event('lineae-flush-math-input')));
    if(!editor.isEditable||!initial||editor.state.doc.eq(initial))return;
    const canonical=source(),previous=source(initial);
    const value=raw===previous ? canonical : metadataPatch(raw,previous,canonical,candidate=>{
      const content=metadataContent(candidate);
      if(!content)return false;
      try{
        const parsed=editor.schema.nodeFromJSON({type:'paragraph',content});
        return parsed.eq(editor.state.doc.firstChild);
      }catch{return false;}
    })??canonical;
    if(commit(value)!==false){raw=value;initial=editor.state.doc;}
  }
  function blur(){
    queueMicrotask(()=>{if(!menuOpen&&!element.contains(document.activeElement))flush();});
  }
  function commands(field=null){
    field?.dispatchEvent(new Event('lineae-flush-math-input'));
    field?.setAttribute('data-lineae-command-open','');
    const selection=field?structuredClone(field.selection):editor.state.selection;
    const before=editor.state.doc;
    const focus=()=>{
      if(field){focusMathKeyboard(field);field.selection=selection;}
      else{editor.view.dispatch(editor.state.tr.setSelection(selection));editor.view.focus();}
    };
    const actions=field?Object.fromEntries(Object.entries(formulaCommands()).map(([name,latex])=>[name,()=>insertFormulaCommand(latex,field)])):{};
    if(!field){
      for(const [name,value] of Object.entries(textCommands))actions[name]=()=>editor.commands.insertContent({
        type:'text',text:value,marks:[{type:'textCommand',attrs:{name}}],
      });
      for(const [name,mark] of Object.entries({textbf:'bold',textit:'italic',emph:'italic',texttt:'code',underline:'underline',
        textsuperscript:'superscript',textsubscript:'subscript',textsc:'smallcaps'}))
        actions[name]=()=>editor.commands.toggleMark(mark);
    }
    menuOpen=true;
    openCompletion({origin:element,actions,valid:()=>element.isConnected&&editor.state.doc===before,
      anchor:()=>field?.getBoundingClientRect()??editor.view.coordsAtPos(selection.from),focus,
      literal:()=>field?insertFormulaCommand('\\backslash',field):editor.commands.insertContent({type:'text',text:'\\'}),
      dismiss:()=>{menuOpen=false;field?.removeAttribute('data-lineae-command-open');
        field?.dispatchEvent(new Event('lineae-close-math-command'));blur();},
    });
  }
  element.addEventListener('lineae-math-command',event=>{event.stopPropagation();commands(event.detail.field);});
  element.addEventListener('focusout',blur);
  element.addEventListener('keydown',event=>event.stopPropagation());
  element.addEventListener('keydown',event=>{
    // Keep the body shortcut router from applying a title action to its stale
    // body selection. MathLive still receives its own keys inside this view.
    if(event.isComposing||editor.view.composing||event.keyCode===229)return;
    const field=event.composedPath().find(node=>node?.tagName==='MATH-FIELD');
    if((event.metaKey||event.ctrlKey)&&!event.altKey&&event.key.toLowerCase()==='a'){
      event.preventDefault();event.stopImmediatePropagation();
      if(field)field.executeCommand('selectAll');else editor.commands.selectAll();
      return;
    }
    if((event.metaKey||event.ctrlKey)&&!event.altKey&&event.key.toLowerCase()==='z'){
      event.preventDefault();event.stopImmediatePropagation();
      field?.dispatchEvent(new Event('lineae-flush-math-input'));
      (event.shiftKey?redo:undo)(editor.state,editor.view.dispatch);
      return;
    }
    const exit=event.ctrlKey&&event.shiftKey&&!event.altKey&&event.code==='KeyJ';
    if(field&&(exit||event.key==='$')){
      event.preventDefault();event.stopImmediatePropagation();field.dispatchEvent(new Event('lineae-leave-formula'));return;
    }
    if(!field&&(exit||event.key==='Enter')){
      event.preventDefault();event.stopImmediatePropagation();flush();element.blur();if(exit)leave();
    }
  },true);
  return {element,editor,flush,setSource(value,version,preamble=''){
    const sameOwner=version===generation;generation=version;
    const samePreamble=editor.state.doc.attrs.layoutPreamble===preamble;
    if(sameOwner&&samePreamble&&value===raw)return;
    if(sameOwner&&samePreamble&&initial&&source()===value){raw=value;initial=editor.state.doc;return;}
    const content=metadataContent(value);
    const attrs={layoutPreamble:preamble};
    let parsed;
    try{if(content)parsed=editor.schema.nodeFromJSON({type:'doc',attrs,content:[{type:'paragraph',content}]});parsed?.check();}catch{parsed=null;}
    // Unsupported metadata retains its exact source; never turn an unknown
    // command into literal text just because the field lost focus.
    editor.setEditable(Boolean(parsed));
    const target=parsed??editor.schema.node('doc',attrs,[editor.schema.node('paragraph',null,value?[editor.schema.text(value)]:[])]);
    const state=editor.state;
    editor.view.updateState(state.constructor.create({schema:state.schema,plugins:state.plugins,doc:target,
      selection:TextSelection.create(target,Math.max(1,Math.min(state.selection.from,target.content.size-1)))}));
    element.className=className+' metadata-editor';
    element.dataset.empty=String(!target.firstChild.content.size);
    raw=value;initial=editor.state.doc;
  }};
}
