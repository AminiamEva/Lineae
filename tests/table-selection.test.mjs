import test from 'node:test';
import assert from 'node:assert/strict';
import {Schema} from '@tiptap/pm/model';
import {EditorState,TextSelection} from '@tiptap/pm/state';
import {CellSelection,tableNodes} from '@tiptap/pm/tables';
import {preserveReleasedCellSelection} from '../apps/web/src/editor/table-selection.mjs';

const schema=new Schema({nodes:{doc:{content:'block+'},paragraph:{content:'text*',group:'block'},text:{},...tableNodes({tableGroup:'block',cellContent:'paragraph+'})}});
const paragraph=text=>schema.nodes.paragraph.create(null,schema.text(text));
const cell=text=>schema.nodes.table_cell.create(null,paragraph(text));
const row=(a,b)=>schema.nodes.table_row.create(null,[cell(a),cell(b)]);
const doc=schema.nodes.doc.create(null,schema.nodes.table.create(null,[row('alpha','beta'),row('gamma','delta')]));
const cells=[];doc.descendants((node,pos)=>{if(node.type.name==='table_cell')cells.push(pos);});
function target(){
  const listeners=new Map();
  return {addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type){listeners.delete(type);},emit(type,event={}){listeners.get(type)?.(event);},listeners};
}
function setup(){
  const root=target(),dom=target();dom.contains=node=>node===dom;
  const view={root,dom,state:EditorState.create({doc,selection:TextSelection.create(doc,cells[0]+2)})};
  const plugin=preserveReleasedCellSelection(),mounted=plugin.spec.view(view);
  const dispatch=tr=>{const before=view.state;view.state=view.state.apply(tr);mounted.update(view,before);};
  const drag=()=>{root.emit('mousedown',{button:0,target:dom});dispatch(view.state.tr.setSelection(CellSelection.create(doc,cells[0],cells[2])));root.emit('mouseup');};
  return {root,dom,view,plugin,mounted,dispatch,drag};
}
test('late native text selection cannot erase a completed table drag',()=>{
  const s=setup();s.drag();
  assert.equal(s.plugin.props.createSelectionBetween(s.view),s.view.state.selection);
  s.mounted.destroy();assert.equal(s.root.listeners.size,0);assert.equal(s.dom.listeners.size,0);
});
for(const event of ['mousedown','keydown','blur'])test(`a new ${event} releases table selection protection`,()=>{
  const s=setup();s.drag();
  (event==='blur'?s.dom:s.root).emit(event,{button:0,target:s.dom});
  assert.equal(s.plugin.props.createSelectionBetween(s.view),null);s.mounted.destroy();
});
test('document edits invalidate a released selection instead of retaining stale positions',()=>{
  const s=setup();s.drag();s.dispatch(s.view.state.tr.insertText('Z',cells[1]+2));
  assert.equal(s.plugin.props.createSelectionBetween(s.view),null);s.mounted.destroy();
});
test('clicking an already selected cell must still allow a text caret',()=>{
  const s=setup();s.drag();s.root.emit('mousedown',{button:0,target:s.dom});s.root.emit('mouseup');
  assert.equal(s.plugin.props.createSelectionBetween(s.view),null);s.mounted.destroy();
});
