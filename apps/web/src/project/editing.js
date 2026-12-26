import {proseInput} from '../editor/prose-input.js';
import {TextSelection} from '@tiptap/pm/state';
import {indentationAttributes} from '../editor/paragraph-format.js';

export function exitProjectHeading(editor) {
  const selection = editor.state.selection;
  const {$from} = selection;
  if ($from.parent.type.name !== 'heading') return false;
  const boundary = $from.after();
  const paragraph = editor.schema.nodes.paragraph.create(indentationAttributes({},true));
  const transaction = editor.state.tr.insert(boundary,paragraph);
  transaction.setSelection(TextSelection.create(transaction.doc,boundary + 1));
  editor.view.dispatch(transaction.scrollIntoView());
  editor.view.focus();
  return true;
}

// ProseMirror's default cross-block replacement joins the endpoints and
// removes the intervening wrappers. An include is not a paragraph break:
// keep each region and delete only the selected text in its own document.
export function replaceProjectSelection(view,text) {
  const {state}=view,{$from,$to,from,to}=state.selection;
  if(view.composing||!(state.selection instanceof TextSelection)||$from.depth!==2||$to.depth!==2||
     $from.index(0)===$to.index(0)||/[\r\n]/.test(text))return false;
  const edits=[];
  state.doc.forEach((region,position,index)=>{
    if(index<$from.index(0)||index>$to.index(0))return;
    if(region.type.name!=='projectRegion'||!region.childCount)return;
    const start=Math.max(from,position+2),end=Math.min(to,position+region.nodeSize-2);
    if(start>end)return;
    let prose=true;
    region.nodesBetween(start-position-1,end-position-1,node=>{
      if(!node.isText&&node.type.name!=='paragraph')prose=false;
    });
    if(prose)edits.push({start,end});
  });
  if(edits.length!==$to.index(0)-$from.index(0)+1)return false;
  const tr=state.tr;
  for(const {start,end} of edits.reverse())if(start!==end)tr.delete(start,end);
  if(text)tr.insert(from,proseInput(state.schema,text,tr.doc.resolve(from).marks()));
  tr.setSelection(TextSelection.create(tr.doc,from+text.length));
  view.dispatch(tr.scrollIntoView());
  return true;
}
