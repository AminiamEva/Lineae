import { Node } from '@tiptap/core';
import {TextSelection} from '@tiptap/pm/state';
import {closeHistory} from '@tiptap/pm/history';
import {isColumnBreakSource,readMulticolumnConfiguration} from '../../latex/multicols.mjs';

// Floating figures and tables are discarded by TeX inside multicols.
// End the section before them and start another after the full-width block.
function spansColumns(node,view,pos,width) {
  const a=node.attrs;
  switch(node.type.name){
    case 'table':
      return !!(a.floatSource||a.caption||a.label||a.centered||a.placement||a.longtable) ||
        view.nodeDOM(pos)?.querySelector('table')?.scrollWidth>width;
    case 'mathBlock':
      return view.nodeDOM(pos)?.querySelector('math-field')?.scrollWidth>width;
    case 'documentImage': {
      if(a.figure||a.wrap||a.figureSource)return true;
      if(/\\(?:linewidth|columnwidth)$/.test(a.width))return false;
      const graphic=view.nodeDOM(pos)?.querySelector('img,svg');
      return graphic?.clientWidth>width;
    }
    case 'raw':case 'pageBreak':case 'subfigures':case 'projectRegion':return true;
    default:return false;
  }
}

export function setColumnSelection(editor,count,starred) {
  if(!Number.isInteger(count)||count<1||count>20)return false;
  const {state,view}=editor;
  const {doc,selection,schema}=state;
  const {$from,$to}=selection;
  const first=$from.index(0);
  let end=$to.indexAfter(0);
  if(!selection.empty && $to.depth===1 && !$to.parentOffset && end>first+1)end--;
  const tr=closeHistory(state.tr).setMeta('lineae-columns',true);
  const type=schema.nodes.multiColumn;
  const sep=readMulticolumnConfiguration(doc.attrs.layoutPreamble).px.columnsep;
  const width=(view.dom.clientWidth-(count-1)*sep)/count;
  if(count>1 && width<1)return false;
  const positions=[];
  const fullWidth=new Set();
  doc.forEach((node,pos,index)=>{
    if(index<first||index>=end)return;
    positions[index]=pos;
    if(count>1&&spansColumns(node,view,pos,width))fullWidth.add(index);
  });
  // Work backwards so every range is expressed in the original document.
  // ProseMirror maps both ends of the selection through wraps and lifts.
  for(let i=end-1;i>=first;){
    const node=doc.child(i);
    const at=positions[i];
    if(node.type===type){
      if(count===1){
        if(node.firstChild.attrs.latexEnvironment==='multicol-preface')return false;
        const range=tr.doc.resolve(at+1).blockRange(tr.doc.resolve(at+node.nodeSize-1));
        if(!range)return false;
        tr.lift(range,0);
        node.descendants((child,offset)=>{
          if((child.type.name==='raw'||child.type.name==='rawInline') && isColumnBreakSource(child.attrs.source)){
            const pos=tr.mapping.map(at+1+offset);
            tr.delete(pos,pos+child.nodeSize);
          }
        });
      }else{
        if(count!==node.attrs.count)tr.setNodeAttribute(at,'count',count);
        if(starred!==node.attrs.starred)tr.setNodeAttribute(at,'starred',starred);
      }
      i--;continue;
    }
    if(count===1||fullWidth.has(i)){i--;continue;}
    const until=at+node.nodeSize;
    while(i>first && doc.child(i-1).type!==type && !fullWidth.has(i-1))i--;
    const range=tr.doc.resolve(positions[i]).blockRange(tr.doc.resolve(until));
    if(!range)return false;
    tr.wrap(range,[{type,attrs:{count,starred}}]);
    i--;
  }
  if(!tr.docChanged)return false;
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return view.state.doc===tr.doc;
}

export function splitColumnParagraph(editor,forced=false) {
  const {state,view}=editor;
  const {$from,empty}=state.selection;
  if(!empty||$from.depth!==2||$from.node(1).type.name!=='multiColumn'||$from.parent.type.name!=='paragraph')return false;
  if(view.composing||(!forced&&$from.parentOffset&&$from.parentOffset<$from.parent.content.size))return false;
  const tr=closeHistory(state.tr).split($from.pos);
  const pos=$from.pos+1;
  if(!$from.parentOffset)tr.setNodeAttribute($from.before(),'blankLine',true);
  if($from.parentOffset===$from.parent.content.size)tr.setNodeAttribute(pos,'blankLine',true);
  if(forced)tr.insert(pos,state.schema.nodes.raw.create({source:'\\columnbreak'}));
  tr.setSelection(TextSelection.create(tr.doc,pos+(forced?2:1)));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return view.state.doc===tr.doc;
}

export function insertColumnBreak(editor) {
  return splitColumnParagraph(editor,true);
}

export function deleteColumnBreak(editor,direction) {
  const {state,view}=editor;
  const {$from,empty}=state.selection;
  if(!empty||view.composing||$from.depth!==2||$from.node(1).type.name!=='multiColumn'||
      $from.parent.type.name!=='paragraph')return false;
  const adjacent=direction<0?$from.nodeBefore:$from.nodeAfter;
  if(adjacent){
    if(adjacent.type.name!=='rawInline'||!isColumnBreakSource(adjacent.attrs.source))return false;
    const at=direction<0?$from.pos-adjacent.nodeSize:$from.pos;
    const tr=closeHistory(state.tr).setMeta('lineae-columns',{
      section:$from.index(0),paragraph:$from.index(1),inline:$from.index()-(direction<0?1:0),
    });
    view.dispatch(tr.delete(at,at+adjacent.nodeSize).scrollIntoView());
    return true;
  }
  const section=$from.node(1);
  const i=$from.index(1)+direction;
  const marker=section.maybeChild(i);
  if(marker?.type.name!=='raw'||!isColumnBreakSource(marker.attrs.source)||
     section.maybeChild(i-1)?.type.name!=='paragraph'||section.maybeChild(i+1)?.type.name!=='paragraph')return false;
  const at=direction<0?$from.before()-marker.nodeSize:$from.after();
  const tr=closeHistory(state.tr).setMeta('lineae-columns',true);
  tr.delete(at,at+marker.nodeSize).join(at);
  tr.setSelection(TextSelection.create(tr.doc,at-1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

const parseSource = element => {
  try {
    const saved = JSON.parse(element.dataset.multicolumnSource ?? 'null');
    return saved && typeof saved.source === 'string' && Array.isArray(saved.parts)
      ? saved : null;
  } catch { return null; }
};

const parseInteger = element => {
  const value = Number(element.dataset.multicolCount ?? element.dataset.multicol);
  return Number.isSafeInteger(value) && value > 0 ? value : 2;
};

export const MultiColumn = Node.create({
  name: 'multiColumn',
  addKeyboardShortcuts() {
    return {'Mod-Shift-Enter':()=>insertColumnBreak(this.editor)};
  },
  group: 'block',
  content: 'block+',
  defining: true,
  isolating: true,
  addAttributes: () => ({
    count: {
      default: 2,
      parseHTML: parseInteger,
      renderHTML: attributes => ({
        'data-multicol': String(attributes.count ?? 2),
        'data-multicol-count': String(attributes.count ?? 2),
      }),
    },
    starred: {
      default: false,
      parseHTML: element => element.hasAttribute('data-multicol-starred'),
      renderHTML: attributes => attributes.starred ? {'data-multicol-starred': ''} : {},
    },
    premulticolsOverride: {
      default: null,
      parseHTML: element => element.dataset.multicolumnPremulticols ?? null,
      renderHTML: attributes => attributes.premulticolsOverride != null
        ? {'data-multicolumn-premulticols': attributes.premulticolsOverride} : {},
    },
    multicolumnSource: {
      default: null,
      parseHTML: parseSource,
      renderHTML: attributes => attributes.multicolumnSource
        ? {'data-multicolumn-source': JSON.stringify(attributes.multicolumnSource)} : {},
    },
  }),
  parseHTML: () => [{tag:'div[data-multicol]'}],
  renderHTML: ({node}) => ['div', {
    'data-multicol': String(node.attrs.count ?? 2),
    'data-multicol-count': String(node.attrs.count ?? 2),
    ...(node.attrs.starred && {'data-multicol-starred': ''}),
    ...(node.attrs.premulticolsOverride != null &&
      {'data-multicolumn-premulticols': node.attrs.premulticolsOverride}),
    ...(node.attrs.multicolumnSource &&
      {'data-multicolumn-source': JSON.stringify(node.attrs.multicolumnSource)}),
  }, 0],
});
