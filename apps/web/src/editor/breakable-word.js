import {Mark} from '@tiptap/core';
import {isHistoryTransaction} from '@tiptap/pm/history';
import {TextSelection} from '@tiptap/pm/state';
import {TableMap} from '@tiptap/pm/tables';
import {latinWords} from '../../latex/breakable-word.mjs';
import {columnSpecs} from '../../latex/table-spans.mjs';
import {forEachChangedTextblock} from './changed-textblocks.mjs';

export const BreakableWord = Mark.create({
  name:'breakableWord',
  inclusive:false,
  parseHTML:()=>[{tag:'span[data-breakable-word]'}],
  renderHTML:()=>['span',{'data-breakable-word':''},0],
});

function changedParagraphs(tr) {
  const paragraphs = new Map();
  forEachChangedTextblock(tr,(node,pos,from,to)=>{
    if (node.type.name!=='paragraph') return;
    const range=paragraphs.get(pos);
    if (range) {
      range.from=Math.min(range.from,from);
      range.to=Math.max(range.to,to);
    } else paragraphs.set(pos,{node,from,to});
  });
  return paragraphs;
}

function hasLineWidth(doc,pos) {
  const context = doc.resolve(pos+1);
  for (let depth=context.depth-2;depth>0;depth--) {
    const table = context.node(depth);
    if (table.type.name!=='table') continue;
    const cell = context.node(depth+2);
    const col = TableMap.get(table).colCount(context.before(depth+2)-context.start(depth));
    // An l/r/c cell is a horizontal box and grows with its text.
    return cell.attrs.colspan===1 && Boolean(columnSpecs(table.attrs.columns??'')?.[col]?.width);
  }
  return true;
}

const protectedMarks = new Set(['textCommand','dateCommand','code','boxed','circled']);

// Use the root transaction so validation, undo, clipboard and the native
// snapshot all see the same authored text and break opportunities.
export function installWordWrapping(view,enabled,isMac) {
  const dispatch = view.props.dispatchTransaction;
  const context = view.dom.ownerDocument.createElement('canvas').getContext('2d');
  // A soft line break is a view widget. The system's word movement would
  // stop at that widget in the middle of a single authored identifier.
  view.dom.addEventListener('keydown',event=>{
    if(event.target!==view.dom||event.isComposing||view.composing||event.metaKey||
        !(isMac?event.altKey&&!event.ctrlKey:event.ctrlKey&&!event.altKey)||!enabled())return;
    const removing=event.key==='Backspace'||event.key==='Delete';
    if(!removing&&event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    const {state}=view,selection=state.selection,head=selection.$head;
    if(!head.parent.isTextblock||removing&&!selection.empty)return;
    let forward=event.key==='ArrowRight'||event.key==='Delete';
    if(!removing&&getComputedStyle(view.nodeDOM(head.before())).direction==='rtl')forward=!forward;
    let offset=head.parentOffset;
    while(forward?offset<head.parent.content.size:offset>0){
      const child=forward?head.parent.childAfter(offset):head.parent.childBefore(offset);
      if(!child.node?.isText||!state.schema.marks.breakableWord.isInSet(child.node.marks))break;
      offset=child.offset+(forward?child.node.nodeSize:0);
    }
    if(offset===head.parentOffset)return;
    const to=head.start()+offset,tr=state.tr;
    if(removing)tr.delete(Math.min(head.pos,to),Math.max(head.pos,to));
    else tr.setSelection(TextSelection.create(state.doc,event.shiftKey?selection.anchor:to,to));
    event.preventDefault();event.stopPropagation();view.dispatch(tr.scrollIntoView());
  },true);
  function wrap(tr) {
    const doc = tr.doc, mark = doc.type.schema.marks.breakableWord;
    const stored = tr.storedMarks, reverse = tr.mapping.invert();
    for (const [pos,{node,from,to}] of changedParagraphs(tr)) {
      if (!hasLineWidth(doc,pos)) continue;
      let text='', parts=[];
      function adjust() {
        if (!parts.length) return;
        const start=parts[0].from;
        if (start+text.length>=from && start<=to) {
          let partIndex=0;
          for (const token of text.matchAll(latinWords)) {
            const a=start+token.index, b=a+token[0].length;
            if (b<from || a>to) continue;
            let width=0, available=0;
            let hadMark=false,needsMark=false;
            while (partIndex<parts.length && parts[partIndex].to<=a) partIndex++;
            for (let i=partIndex;i<parts.length&&parts[i].from<b;i++) {
              const part=parts[i];
              if (part.marked) hadMark=true; else needsMark=true;
              const left=Math.max(a,part.from),right=Math.min(b,part.to);
              const old=reverse.map(left,1);
              const {node:dom}=view.domAtPos(old,1);
              const element=dom.nodeType===1?dom:dom.parentElement;
              const paragraph=element.closest('p')??view.dom;
              const style=getComputedStyle(element),box=getComputedStyle(paragraph);
              available=paragraph.clientWidth-(parseFloat(box.paddingInlineStart)||0)-(parseFloat(box.paddingInlineEnd)||0);
              context.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
              context.fontKerning=style.fontKerning;
              context.textRendering=style.textRendering;
              width+=context.measureText(text.slice(left-start,right-start)).width;
            }
            if (available<=0) continue;
            if (width>available && needsMark) tr.addMark(a,b,mark.create());
            if (width<=available && hadMark) tr.removeMark(a,b,mark);
          }
        }
        text='';parts=[];
      }
      node.forEach((child,offset)=>{
        if (!child.isText || child.marks.some(m=>protectedMarks.has(m.type.name))) {adjust();return;}
        const start=pos+1+offset;
        const marked=Boolean(mark.isInSet(child.marks));
        parts.push({from:start,to:start+child.nodeSize,marked});
        text+=child.text;
        if (marked) {
          let at=0;
          for(const token of child.text.matchAll(latinWords)) {
            if (at<token.index) tr.removeMark(start+at,start+token.index,mark);
            at=token.index+token[0].length;
          }
          if (at<child.nodeSize) tr.removeMark(start+at,start+child.nodeSize,mark);
        }
      });
      adjust();
    }
    if(stored && tr.doc!==doc)tr.setStoredMarks(stored);
  }
  view.setProps({dispatchTransaction(tr){
    if (tr.docChanged && !view.composing && enabled() && tr.getMeta('addToHistory')!==false &&
        !tr.getMeta('preventUpdate') && !tr.getMeta('standaloneParagraph') &&
        !tr.getMeta('nativeProjectDraft') && !isHistoryTransaction(tr)) wrap(tr);
    dispatch(tr);
  }});
}
