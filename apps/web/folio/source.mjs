import {EditorState,EditorSelection,Transaction} from '@codemirror/state';
import {EditorView,keymap,lineNumbers,highlightActiveLine} from '@codemirror/view';
import {StreamLanguage,syntaxHighlighting,defaultHighlightStyle} from '@codemirror/language';
import {stex} from '@codemirror/legacy-modes/mode/stex';
import {defaultKeymap} from '@codemirror/commands';
import {searchKeymap} from '@codemirror/search';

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
export function sourceView(parent,read,update){
  let writing=false,current=read().source,starts=index(current),measure;
  const view=new EditorView({parent,state:EditorState.create({
    doc:read().source,extensions:[lineNumbers(),highlightActiveLine(),EditorView.lineWrapping,
      StreamLanguage.define(stex),syntaxHighlighting(defaultHighlightStyle),
      EditorView.contentAttributes.of({'aria-label':'LaTeX source',spellcheck:'false'}),
      keymap.of([...defaultKeymap,...searchKeymap]),
      EditorView.updateListener.of(event=>{
        if(event.docChanged||event.geometryChanged||event.viewportChanged)measure?.();
        if(writing||!event.docChanged&&!event.selectionSet)return;
        const edits=[],old=read();
        event.changes.iterChanges((a,b,c,d,text)=>edits.push({
          from:offset(event.startState.doc,starts,a),to:offset(event.startState.doc,starts,b),
          insert:text.sliceString(0,text.length,old.eol),
        }));
        if(edits.length){
          let result=old.source;
          for(const {from,to,insert} of edits.slice().reverse())result=result.slice(0,from)+insert+result.slice(to);
          current=result;starts=index(current);
        }
        const {anchor,head}=event.state.selection.main;
        update(edits,{anchor:offset(event.state.doc,starts,anchor),head:offset(event.state.doc,starts,head)});
      })]
  })});
  function sync(source,selection,reveal=true){
    let changes;
    if(source!==current){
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
      current=source;starts=index(current);
    }
    const next=changes?view.state.changes(changes).apply(view.state.doc):view.state.doc;
    const anchor=visual(next,starts,selection.anchor),head=visual(next,starts,selection.head);
    writing=true;
    try{
      view.dispatch({changes,selection:EditorSelection.single(anchor,head),scrollIntoView:reveal,
        annotations:Transaction.addToHistory.of(false)});
    }finally{writing=false;}
  }
  return {view,sync,
    onMeasure(listener){measure=listener;},
    toSource:pos=>offset(view.state.doc,starts,pos),
    toView:pos=>visual(view.state.doc,starts,pos)
  };
}
