import {Plugin} from '@tiptap/pm/state';
import {CellSelection} from '@tiptap/pm/tables';

// Chromium can deliver the text selection from a drag after tableEditing has
// finished it. Keep the completed cell selection until the next user gesture;
// a new click, key, focus change or document edit must still select normally.
export function preserveReleasedCellSelection() {
  let pressed=false,dragged=false,released=null;
  const clear=()=>{pressed=false;dragged=false;released=null;};
  return new Plugin({
    props:{
      createSelectionBetween(view) {
        return released && view.state.selection.eq(released) ? released : null;
      },
    },
    view(view) {
      const root=view.root;
      const down=event=>{
        clear();
        pressed=event.button===0 && view.dom.contains(event.target);
      };
      const up=()=>{
        if(pressed && dragged && view.state.selection instanceof CellSelection)
          released=view.state.selection;
        pressed=false;
      };
      root.addEventListener('mousedown',down,true);
      root.addEventListener('mouseup',up,true);
      root.addEventListener('keydown',clear,true);
      view.dom.addEventListener('blur',clear,true);
      return {
        update(view,previous) {
          if(previous.doc!==view.state.doc){clear();return;}
          if(pressed && view.state.selection instanceof CellSelection &&
              !view.state.selection.eq(previous.selection))dragged=true;
          if(released && !view.state.selection.eq(released))released=null;
        },
        destroy() {
          root.removeEventListener('mousedown',down,true);
          root.removeEventListener('mouseup',up,true);
          root.removeEventListener('keydown',clear,true);
          view.dom.removeEventListener('blur',clear,true);
          clear();
        },
      };
    },
  });
}
