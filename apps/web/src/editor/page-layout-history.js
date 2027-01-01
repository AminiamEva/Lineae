import {Extension} from '@tiptap/core';
import {closeHistory} from '@tiptap/pm/history';
import {parseDocument} from '../../latex/document.mjs';
import {readPageSetup,writePageSetup} from '../../latex/geometry.mjs';
import {textPatch} from './source-boundaries.mjs';
export {textPatch};

export function mergePageLayout(current, patch) {
  const updated = {...current,...patch,margins:{...current.margins,...patch.margins}};
  if (patch.margin && !patch.margins) {
    updated.margins = Object.fromEntries(['top','right','bottom','left'].map(side => [side,patch.margin]));
  }
  const values = Object.values(updated.margins);
  updated.margin = values.every(value => value === values[0]) ? values[0] : 'custom';
  return updated;
}
// Keep the exact edit (and undo bytes) when the transaction still owns
// this preamble. If source changed independently, replay only its layout delta.
export function layoutTransactionPreamble(current,before,after,engine){
  if(typeof after!=='string'||after===before||after===current)return current;
  if(current===before)return after;
  const previous=readPageSetup(before??current,engine);
  const next=readPageSetup(after,engine);
  const patch={margins:{}};
  for(const key of ['paper','orientation'])if(next[key]!==previous[key])patch[key]=next[key];
  for(const [side,value] of Object.entries(next.margins))
    if(value!==previous.margins[side])patch.margins[side]=value;
  return writePageSetup(current,mergePageLayout(readPageSetup(current,engine),patch),engine);
}

export function changePageLayout({editor,sourceView,current,preamble,patch,engine}) {
  const rich=sourceView.hidden;
  if(rich?editor.view.composing:sourceView.composing)return current;
  if(!rich)sourceView.flush();
  const before=rich?preamble:parseDocument(sourceView.value,{fragment:true})?.start;
  if(!before)return current;
  const baseline=rich?current:readPageSetup(before,engine);
  const updated=mergePageLayout(baseline,patch);
  const after=writePageSetup(before,updated,engine);
  if(after===before)return baseline;
  if(rich){
    if(editor.state.doc.attrs.layoutPreamble===null)
      editor.view.dispatch(editor.state.tr.setDocAttribute('layoutPreamble',before).setMeta('addToHistory',false));
    editor.view.dispatch(closeHistory(editor.state.tr).setDocAttribute('layoutPreamble',after));
  }else{
    sourceView.applyChanges(textPatch(before,after));
    sourceView.flush();
  }
  return updated;
}

export const PageLayoutHistory=Extension.create({
  name:'pageLayoutHistory',
  addGlobalAttributes(){
    return [{types:['doc'],attributes:{
      layoutPreamble:{default:null,rendered:false},
      pageFurniture:{default:null,rendered:false},
    }}];
  },
});
