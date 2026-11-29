import {Plugin,PluginKey} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';

// Positions belong to the persistent document. A DOM node is only a current
// view of a block and may be replaced even for a one-character edit.
export function nativeParagraphIndex(editor){
  const key=new PluginKey('nativeParagraphPositions');
  // The editable view must own its DOM attributes. Setting an attribute
  // directly on a paragraph causes ProseMirror's observer to reparse it
  // and can detach the focused MathLive field or a composing text node.
  function activeBlock({doc,selection}){
    const head=selection.$head;
    let pos=selection.node?.isBlock?selection.from:null;
    for(let d=head.depth;d>0;d--){
      const node=head.node(d);
      if(node.type.name==='table'){pos=head.before(d);break;}
      if(pos===null && node.isTextblock)pos=head.before(d);
    }
    if(pos===null)return DecorationSet.empty;
    return DecorationSet.create(doc,[Decoration.node(pos,pos+doc.nodeAt(pos).nodeSize,{'data-native-live-block':''})]);
  }
  editor.registerPlugin(new Plugin({key,props:{decorations:activeBlock},state:{
    init:()=>DecorationSet.empty,
    apply(tr,previous){
      const bound=tr.getMeta(key);
      return bound??(tr.docChanged?previous.map(tr.mapping,tr.doc):previous);
    },
  }}));
  let boundLayout=null;
  return {
    bind(layout,doc){
      if(layout===boundLayout || (layout&&doc!==editor.state.doc))return;
      const positions=[];
      for(const [pos,owner] of layout?.byPosition??[]){
        // Never installed as view decorations. Mapping a right-associated
        // point before the node follows insertions and drops deleted owners.
        positions.push(Decoration.widget(pos,()=>null,{side:1,owner}));
      }
      boundLayout=layout;
      const set=DecorationSet.create(editor.state.doc,positions);
      editor.view.dispatch(editor.state.tr.setMeta(key,set).setMeta('addToHistory',false));
    },
    owns(layout){return layout && boundLayout===layout;},
    at(pos){return key.getState(editor.state).find(pos,pos)[0]?.spec.owner;},
    position(owner){return key.getState(editor.state).find(undefined,undefined,s=>s.owner===owner)[0]?.from;},
  };
}
