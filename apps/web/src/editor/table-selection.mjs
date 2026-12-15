import {columnSpecs} from '../../latex/table-spans.mjs';
import {Fragment} from '@tiptap/pm/model';
import {Plugin} from '@tiptap/pm/state';
import {CellSelection,selectedRect} from '@tiptap/pm/tables';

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

// A tabular horizontal merge is one inline run, not two TeX paragraphs.
// PM's generic merge appends whole blocks. Join only single-paragraph cells,
// in the same transaction, so history and the source patch see the same edit.
export function prepareTabularSpan(state,command) {
  const {table,top,bottom,left,right,map,tableStart}=selectedRect(state);
  if(bottom!==top+1||right<=left+1||!(table.attrs.atomicTabular||table.attrs.floatSource?.tabularLength))return null;
  if(command==='splitCell'){
    // PM clones the spanning cell's alignment. Newly uncovered slots use
    // their own column specs, not the first cell's multicolumn override.
    const columns=columnSpecs(table.attrs.columns??'');
    if(!columns||columns.length!==map.width)return null;
    return tr=>{
      let pos=tableStart+map.map[top*map.width+left];
      for(let col=left;col<right;col++){
        const cell=tr.doc.nodeAt(pos);
        if(!cell||cell.attrs.colspan!==1)return;
        if(col>left&&cell.attrs.align!==columns[col].align)tr.setNodeAttribute(pos,'align',columns[col].align);
        pos+=cell.nodeSize;
      }
    };
  }
  const selection=state.selection;
  if(!(selection instanceof CellSelection))return null;
  let paragraph=null,valid=true;
  selection.forEachCell(cell=>{
    const part=cell.firstChild;
    if(cell.childCount!==1||part.type.name!=='paragraph'||(paragraph&&!paragraph.sameMarkup(part)))valid=false;
    paragraph=part;
  });
  if(!valid)return null;
  return tr=>{
    const at=tr.selection.$anchorCell;
    const cell=at?.nodeAfter;
    if(!cell||cell.childCount<2)return;
    let content=cell.firstChild.content;
    for(let i=1;i<cell.childCount;i++)
      content=content.append(Fragment.from(state.schema.text(' '))).append(cell.child(i).content);
    tr.replaceWith(at.pos+1,at.pos+cell.nodeSize-1,cell.firstChild.copy(content));
    tr.setSelection(CellSelection.create(tr.doc,at.pos));
  };
}
