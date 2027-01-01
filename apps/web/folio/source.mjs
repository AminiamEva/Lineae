import {Compartment,EditorState,EditorSelection,Transaction} from '@codemirror/state';
import {EditorView,keymap,lineNumbers,highlightActiveLine,highlightActiveLineGutter,drawSelection} from '@codemirror/view';
import {syntaxHighlighting,defaultHighlightStyle,bracketMatching} from '@codemirror/language';
import {latex,highlight} from '../src/editor/source-language.mjs';
import {latexFolding} from '../src/editor/latex-assist.js';
import {defaultKeymap} from '@codemirror/commands';
import {searchKeymap} from '@codemirror/search';
import {clampFont,FONT_DEFAULT,installFontWheel} from '../src/editor/editor-font.mjs';
import {applySourceRanges} from '../src/editor/source-eol.mjs';

// CodeMirror represents all line endings by one document position. Keep the
// imported bytes separate and use the OLD map for changes, the NEW one for
// selections. This also covers mixed CRLF/LF documents.
function index(text){
  const starts=[0];
  for(const m of text.matchAll(/\r\n?|\n/g))starts.push(m.index+m[0].length);
  return starts;
}
function offset(doc,starts,pos){
  const line=doc.lineAt(pos);
  return starts[line.number-1]+pos-line.from;
}
function visual(doc,starts,pos){
  let a=0,b=starts.length;
  while(a+1<b){const m=(a+b)>>1;if(starts[m]<=pos)a=m;else b=m;}
  const line=doc.line(a+1);
  return Math.min(line.to,line.from+pos-starts[a]);
}
export function sourceView(parent,read,update,onComposition,preferences){
  let fontSize=clampFont(preferences?.sourceFontSize);
  function zoom(size){
    const next=clampFont(size);
    if(next!==fontSize){
      fontSize=next;
      parent.style.setProperty('--tex-font-size',fontSize+'px');
      view.requestMeasure();
      preferences?.onSourceFontChange?.(fontSize);
    }
    return true;
  }
  parent.style.setProperty('--tex-font-size',fontSize+'px');
  installFontWheel(parent,step=>zoom(fontSize+step));
  let writing=false,current=read().source,starts=index(current),measure,ime;
  function publish({startState,state,changes},group='source'){
    const edits=[],old=read();
    changes.iterChanges((a,b,c,d,text)=>edits.push({
      from:offset(startState.doc,starts,a),to:offset(startState.doc,starts,b),
      insert:text.sliceString(0,text.length,old.eol),
    }));
    if(edits.length){
      current=applySourceRanges(old.source,edits);
      starts=index(current);
    }
    const {anchor,head}=state.selection.main;
    update(edits,{anchor:offset(state.doc,starts,anchor),head:offset(state.doc,starts,head)},group);
  }
  // Do not run the source structure scanner while editing on paper alone.
  const folding=new Compartment();
  let visible=document.body.dataset.view!=='paper';
  const view=new EditorView({parent,state:EditorState.create({
    doc:read().source,extensions:[lineNumbers(),highlightActiveLine(),highlightActiveLineGutter(),drawSelection(),EditorView.lineWrapping,
      folding.of(visible?latexFolding():[]),latex,bracketMatching(),
      syntaxHighlighting(document.body.matches('.desktop.embedded')?highlight:defaultHighlightStyle),
      EditorView.contentAttributes.of({'aria-label':'LaTeX source',spellcheck:'false'}),
      keymap.of([
        {key:'Mod-=',run:()=>zoom(fontSize+1)},{key:'Mod-+',run:()=>zoom(fontSize+1)},
        {key:'Mod--',run:()=>zoom(fontSize-1)},{key:'Mod-0',run:()=>zoom(FONT_DEFAULT)},
        ...defaultKeymap,...searchKeymap
      ]),
      EditorView.updateListener.of(event=>{
        if(event.docChanged||event.geometryChanged||event.viewportChanged)measure?.();
        if(writing||!event.docChanged&&!event.selectionSet)return;
        if(ime)ime.changes=ime.changes.compose(event.changes);
        else publish(event);
      })]
  })});
  // Keep transient spellings in CodeMirror. Native composition can replace a
  // selection repeatedly, including deleting it when the user cancels.
  const sink=view.contentDOM.editContext??view.contentDOM;
  sink.addEventListener('compositionstart',()=>{
    ime={startState:view.state,changes:view.state.changes([])};
    onComposition?.();
  },true);
  sink.addEventListener('compositionend',event=>{
    const pending=ime;
    // CodeMirror flushes outstanding DOM mutations at compositionend.
    queueMicrotask(()=>{
      if(!pending||ime!==pending)return;
      ime=null;
      const {startState,changes}=pending;
      if(event.data===''){
        writing=true;
        try{
          view.dispatch({changes:changes.invert(startState.doc),selection:startState.selection,
            annotations:Transaction.addToHistory.of(false)});
        }finally{writing=false;}
      }else publish({startState,state:view.state,changes},'');
      onComposition?.();
    });
  });
  function sync(source,selection,reveal=true){
    let changes;
    if(ime){
      ime=null;
      changes={from:0,to:view.state.doc.length,insert:source.replace(/\r\n?/g,'\n')};
      current=source;starts=index(current);
    }else if(source!==current){
      const model=read(),edit=model.change;
      // Paper operations already know the exact changed occurrence. Reuse
      // those splices even when a paragraph repeats later in the document.
      if(source===model.source&&edit?.before===current&&edit.edits.every(e=>
        !/[\r\n]/.test(current[e.from-1]??'')&&!/[\r\n]/.test(current[e.to??e.from]??''))){
        changes=edit.edits.map(({from,to=from,insert=''})=>({
          from:visual(view.state.doc,starts,from),to:visual(view.state.doc,starts,to),
          insert:insert.replace(/\r\n?/g,'\n')
        }));
      }else{
        const text=source.replace(/\r\n?/g,'\n'),previous=view.state.doc.toString();
        if(text!==previous){
          let from=0,k=0;
          while(from<text.length&&text[from]===previous[from])from++;
          const limit=Math.min(text.length,previous.length)-from;
          while(k<limit&&text[text.length-k-1]===previous[previous.length-k-1])k++;
          changes={from,to:previous.length-k,insert:text.slice(from,text.length-k)};
        }
      }
      // A local edit cannot move a line break before the changed line.
      // Avoid regex-scanning the whole document for every ordinary key.
      if(Array.isArray(changes)&&edit.edits.length===1&&
        !/[\r\n]/.test(edit.edits[0].insert)&&changes[0].to-changes[0].from===edit.edits[0].to-edit.edits[0].from&&
        !/[\r\n]/.test(current.slice(edit.edits[0].from,edit.edits[0].to))){
        const delta=source.length-current.length;
        if(delta)for(let i=starts.length-1;starts[i]>edit.edits[0].from;i--)starts[i]+=delta;
      }else starts=index(source);
      current=source;
    }
    const next=changes?view.state.changes(changes).apply(view.state.doc):view.state.doc;
    const anchor=visual(next,starts,selection.anchor),head=visual(next,starts,selection.head);
    writing=true;
    try{
      view.dispatch({changes,selection:EditorSelection.single(anchor,head),scrollIntoView:reveal,
        annotations:Transaction.addToHistory.of(false)});
    }finally{writing=false;}
  }
  return {view,sync,get composing(){return !!ime||view.compositionStarted;},
    setVisible(next){
      if(visible===next)return;
      visible=next;
      view.dispatch({effects:folding.reconfigure(visible?latexFolding():[])});
    },
    onMeasure(listener){measure=listener;},
    toSource:pos=>offset(view.state.doc,starts,pos),
    toView:pos=>visual(view.state.doc,starts,pos)
  };
}
