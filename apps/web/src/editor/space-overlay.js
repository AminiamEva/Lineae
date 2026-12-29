import { createCaretMotion } from './caret-motion.js';
import {layoutScale} from '../typesetting/layout-geometry.js';
import {emptyParagraphMarkX,markCenter,paragraphMarkAlignment} from './paragraph-marks.mjs';
import {nativeEditMetrics,textBoundary} from '../ui/native-edit-metrics.mjs';

const SVG = 'http://www.w3.org/2000/svg';
const TEXT_EDIT = new Set([
  'insertText', 'insertReplacementText', 'insertLineBreak', 'insertParagraph',
  'deleteContentBackward', 'deleteContentForward', 'deleteWordBackward', 'deleteWordForward',
  'deleteSoftLineBackward', 'deleteSoftLineForward', 'deleteHardLineBackward', 'deleteHardLineForward', 'deleteByCut',
]);

function shape(name, attributes = {}) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}

function publishMarks(group, next) {
  if(!group.firstChild){group.append(next);return;}
  let current=group.firstChild;
  for(const mark of [...next.childNodes]){
    const following=current?.nextSibling;
    if(!current)group.append(mark);
    else if(mark.localName!==current.localName||mark.textContent!==current.textContent)current.replaceWith(mark);
    else if(!mark.isEqualNode(current)){
      // Repagination typically changes just y/cy. Keep the SVG nodes mounted.
      for(const name of current.getAttributeNames())if(!mark.hasAttribute(name))current.removeAttribute(name);
      for(const name of mark.getAttributeNames()){
        const value=mark.getAttribute(name);
        if(current.getAttribute(name)!==value)current.setAttribute(name,value);
      }
    }
    current=following;
  }
  while(current){
    const following=current.nextSibling;
    current.remove();
    current=following;
  }
}

function paragraphTail(container, range) {
  // Follow the last rendered content in DOM order. A layout widget after
  // punctuation can sit below its glyph and look like a later line.
  for (let node=container.lastChild; node; node=node.previousSibling) {
    if (node.nodeType===Node.TEXT_NODE) {
      range.selectNodeContents(node);
      const rect=[...range.getClientRects()].findLast(rect=>rect.width>0 && rect.height>0);
      if (rect) return {rect,punctuation:node.parentElement.closest('.tex-cjk-punctuation')};
      continue;
    }
    if (node.nodeType!==Node.ELEMENT_NODE ||
        node.matches('.label-node,.ProseMirror-widget,.ProseMirror-trailingBreak,.ProseMirror-separator')) continue;
    const atom=node.matches('.math-inline') ? node.querySelector('math-field') ?? node : node;
    if (atom.matches('math-field,img,[contenteditable="false"],[data-boxed],[data-circled]')) {
      const rect=[...atom.getClientRects()].findLast(rect=>rect.width>0 && rect.height>0);
      if (rect) return {rect,punctuation:atom.closest('.tex-cjk-punctuation')};
      continue;
    }
    const tail=paragraphTail(node,range);
    if (tail) return tail;
  }
  return null;
}

export function installSpaceOverlay(editor, paper, { selectionFocus = null } = {}) {
  const page = paper.closest('.document-page') ?? paper;
  const fontMetrics=nativeEditMetrics(paper.ownerDocument);
  const overlay = shape('svg', { class:'space-overlay', 'aria-hidden':'true' });
  const activeBoxOverlay = shape('g');
  const marksOverlay = shape('g');
  let blockMarks = new Map();
  let measured = new WeakMap();
  const labels = shape('g');
  const preeditCaret = shape('rect', {class:'preedit-caret', fill:'currentColor', visibility:'hidden'});
  overlay.append(activeBoxOverlay, marksOverlay, preeditCaret);
  page.append(overlay);
  const emptyBox=document.createElement('span');
  emptyBox.className='empty-box-preview';
  emptyBox.hidden=true;
  emptyBox.setAttribute('aria-hidden','true');
  page.append(emptyBox);
  const textCaret=createCaretMotion(editor.view,page);
  const listeners=new AbortController();
  const { signal }=listeners;
  let enabled = true;
  let composing = false;
  let compositionOrigin = null;
  let compositionFormula = null;
  let preeditText = '';
  let caretFrame = 0;
  let marksFrame = 0;
  let caretIntent = null;
  let caretOrigin = null;
  let caretActivity = false;
  let rowDirection;
  let pendingEdit = null;
  let lastEditTransactionAt = 0;
  let editBurst = 0;
  let arrowOrigin = null;

  function boxEdge(preferNext=false) {
    const { selection }=editor.state;
    if (!selection.empty || !selection.$from.parent.isTextblock) return null;
    const { $from }=selection;
    const before=$from.nodeBefore?.marks ?? [];
    const after=$from.nodeAfter?.marks ?? [];
    const boxed=editor.schema.marks.boxed;
    const previous=boxed.isInSet(before);
    const next=boxed.isInSet(after);
    if ((!previous && !next) || (previous && next && previous.eq(next))) return null;
    const active=boxed.isInSet(editor.state.storedMarks ?? []);
    const end=Boolean(previous && (!next || (active ? previous.eq(active) : !preferNext)));
    const {node,offset}=editor.view.domAtPos($from.pos,end?-1:1);
    const adjacent=node.nodeType===Node.ELEMENT_NODE ? node.childNodes[end?offset-1:offset] : node;
    const element=adjacent?.nodeType===Node.ELEMENT_NODE ? adjacent : adjacent?.parentElement;
    const box=element?.closest('[data-boxed]');
    const rect=box && [...box.getClientRects()].at(end?-1:0);
    const outsideMarks=boxed.removeFromSet(end?after:before);
    return rect?.width ? {rect,end,box,mark:end?previous:next,insideMarks:end?before:after,outsideMarks} : null;
  }

  function insideBox(edge) {
    const {storedMarks,selection}=editor.state;
    if (storedMarks) return Boolean(edge.mark.isInSet(storedMarks));
    if (arrowOrigin && selection.from!==arrowOrigin.position)
      return edge.end===arrowOrigin.right;
    return edge.box.contains(window.getSelection()?.anchorNode);
  }

  function pendingBoxMark(selection, marks) {
    const mark=editor.schema.marks.boxed.isInSet(marks ?? []);
    return mark && !mark.isInSet(selection.$from.nodeBefore?.marks ?? []) &&
      !mark.isInSet(selection.$from.nodeAfter?.marks ?? []) ? mark : null;
  }

  function toggleBox() {
    if (composing || editor.view.composing) return false;
    if (!editor.view.hasFocus()) editor.view.focus();
    arrowOrigin=null;
    editor.view.domObserver.flush();
    const {selection,storedMarks}=editor.state;
    const edge=boxEdge();
    const inside=edge ? insideBox(edge) : editor.isActive('boxed');
    if (selection.empty && pendingBoxMark(selection,storedMarks)) {
      editor.commands.unsetMark('boxed');
    } else if (selection.empty && inside) {
      const boxed=editor.schema.marks.boxed;
      editor.chain().extendMarkRange('boxed').unsetMark('boxed').command(({tr})=>{
        tr.setSelection(selection.constructor.create(tr.doc,selection.from));
        tr.removeStoredMark(boxed);
        return true;
      }).run();
    } else if (selection.empty && edge) {
      const boxed=editor.schema.marks.boxed.create({boxId:crypto.randomUUID()});
      editor.view.dispatch(editor.state.tr.setStoredMarks(boxed.addToSet(storedMarks ?? edge.outsideMarks)));
    } else if (editor.isActive('boxed')) {
      editor.commands.unsetMark('boxed');
    } else {
      editor.commands.setMark('boxed',{boxId:crypto.randomUUID()});
    }
    return true;
  }

  paper.addEventListener('pointerdown',()=>{
    arrowOrigin=null;
    rowDirection=0;
    scheduleCaret('navigate',true);
  },{capture:true,signal});
  paper.addEventListener('pointermove',event=>{
    if ((event.buttons & 1) && editor.view.hasFocus()) {
      rowDirection=0;
      scheduleCaret('drag',true);
    }
  },{capture:true,passive:true,signal});
  paper.addEventListener('keydown',event=>{
    if (composing || editor.view.composing || event.isComposing || event.keyCode===229) return;
    // A paint can run after the native move but before selectionchange.
    if (/^(Arrow(?:Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(event.key)) {
      rowDirection=event.altKey || event.ctrlKey || event.metaKey ? 0 :
        event.key==='ArrowUp' ? -1 : event.key==='ArrowDown' ? 1 : 0;
      scheduleCaret('navigate',true);
    }
    if (['Backspace','Delete','Enter'].includes(event.key) && editor.view.hasFocus()) {
      rememberEdit();
    } else {
      pendingEdit=null;
    }
    if ((event.key==='Backspace' || event.key==='Delete') && !event.ctrlKey && !event.shiftKey &&
        !event.metaKey && !event.altKey && editor.view.hasFocus()) {
      editor.view.domObserver.flush();
      const edge=boxEdge();
      const backward=event.key==='Backspace';
      if (edge && !insideBox(edge) && backward!==edge.end) {
        const {doc,selection}=editor.state;
        const { $from }=selection;
        const gap=backward?$from.nodeBefore:$from.nodeAfter;
        if (gap?.isText && /^[ \u00a0]+$/.test(gap.text)) {
          const other=doc.resolve($from.pos+(backward?-gap.nodeSize:gap.nodeSize));
          const neighbor=backward?other.nodeBefore:other.nodeAfter;
          if (editor.schema.marks.boxed.isInSet(neighbor?.marks ?? [])) {
            event.preventDefault();
            event.stopPropagation();
            arrowOrigin=null;
            const from=$from.pos-(backward?1:0);
            editor.view.dispatch(editor.state.tr.delete(from,from+1).setStoredMarks(edge.outsideMarks));
            return;
          }
        }
      }
    }
    const right=event.key==='ArrowRight';
    const horizontal=right || event.key==='ArrowLeft';
    if (!horizontal || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey || !editor.view.hasFocus()) {
      arrowOrigin=null;
      return;
    }
    editor.view.domObserver.flush();
    const edge=boxEdge(right);
    if (edge) {
      const enter=right!==edge.end;
      if (insideBox(edge)!==enter) {
        event.preventDefault();
        event.stopPropagation();
        arrowOrigin=null;
        editor.view.dispatch(editor.state.tr.setStoredMarks(enter?edge.insideMarks:edge.outsideMarks));
        return;
      }
    }
    arrowOrigin={position:editor.state.selection.from,right};
  },{capture:true,signal});

  paper.addEventListener('click',event=>{
    if (event.button || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey ||
        !window.getSelection()?.isCollapsed || composing) return;
    editor.view.domObserver.flush();
    const edge=boxEdge();
    if (!edge) return;
    const {rect,end}=edge;
    const border=end?rect.right:rect.left;
    const tolerance=Math.min(8,rect.height/2);
    if (event.clientY<rect.top || event.clientY>rect.bottom ||
        Math.abs(event.clientX-border)>tolerance) return;
    const inside=end?event.clientX<border:event.clientX>border;
    editor.view.dispatch(editor.state.tr.setStoredMarks(
      inside ? edge.insideMarks : edge.outsideMarks,
    ));
  },{signal});

  function drawCaret() {
    caretFrame=0;
    const intent=caretIntent, activity=caretActivity, origin=caretOrigin, direction=rowDirection;
    caretIntent=null;
    caretOrigin=null;
    caretActivity=false;
    rowDirection=undefined;
    const pageRect=page.getBoundingClientRect(),zoom=layoutScale(page)||1;
    if (composing) {
      // Save the native caret from the last displayed preedit frame. A final
      // compositionupdate and compositionend can arrive before the next paint.
      if (editor.view.hasFocus()) compositionOrigin=textCaret.captureNativeCaret({pageRect,zoom}) ?? compositionOrigin;
      drawFirstPreeditCaret(pageRect, zoom);
      emptyBox.hidden=true;
      activeBoxOverlay.replaceChildren();
      return;
    }
    const edge=editor.view.hasFocus() ? boxEdge() : null;
    const marks=editor.state.storedMarks;
    const {selection}=editor.state;
    const pendingBox=editor.view.hasFocus() && selection.empty &&
      pendingBoxMark(selection,marks);
    emptyBox.hidden=!pendingBox;
    if (pendingBox) {
      const caret=editor.view.coordsAtPos(selection.from);
      const x=edge?.end ? edge.rect.right+2*zoom : caret.left-2*zoom;
      emptyBox.style.left=((x-pageRect.left)/zoom)+'px';
      emptyBox.style.top=((caret.top-pageRect.top)/zoom)+'px';
      emptyBox.style.height=Math.max(1,(caret.bottom-caret.top)/zoom)+'px';
    }
    let boxCursor = null;
    if (!pendingBox && edge && (marks || (arrowOrigin && selection.from!==arrowOrigin.position))) {
      const inside=insideBox(edge);
      const border=edge.end?edge.rect.right:edge.rect.left;
      const left=border+(inside===edge.end?-3:2)*zoom;
      const top=edge.rect.top+2*zoom;
      boxCursor={
        side:inside?'inside':'outside', edge:edge.end?'right':'left',
        rect:{left,top,right:left+zoom,bottom:Math.max(top+zoom,edge.rect.bottom-2*zoom)},
      };
    }
    textCaret.update({pageRect,zoom,intent,activity,origin,rowDirection:direction,boxEdge:boxCursor,
      retainSelection:document.activeElement===selectionFocus});
    activeBoxOverlay.replaceChildren();
    if (!enabled || !pageRect.width || !pageRect.height) return;
    // A boxed mark and the surrounding text can share the same document
    // position at its edge. Indicate the actual DOM caret side without
    // modifying the selection or intercepting editing gestures.
    const domSelection=window.getSelection();
    const anchor=domSelection?.isCollapsed && editor.view.hasFocus() ? domSelection.anchorNode : null;
    const anchorElement=anchor?.nodeType===Node.ELEMENT_NODE ? anchor : anchor?.parentElement;
    const explicitMarks=editor.state.storedMarks;
    const activeBox=(!explicitMarks || explicitMarks.some(mark=>mark.type.name==='boxed'))
      ? anchorElement?.closest?.('[data-boxed]') : null;
    if (activeBox && paper.contains(activeBox)) {
      for (const rect of activeBox.getClientRects()) {
        if (rect.width>0 && rect.height>0) activeBoxOverlay.append(shape('rect',{
          'data-active-box':'',x:(rect.left-pageRect.left)/zoom,y:(rect.top-pageRect.top)/zoom,
          width:rect.width/zoom,height:rect.height/zoom,
          rx:2,fill:'var(--lineae-focus)','fill-opacity':.12,stroke:'var(--lineae-selected-edge)','stroke-width':1,
        }));
      }
    }
  }

  function hidePreeditCaret() {
    if (preeditCaret.getAttribute('visibility')==='hidden') return;
    preeditCaret.setAttribute('visibility','hidden');
    editor.view.dom.classList.remove('has-preedit-caret');
  }

  function drawFirstPreeditCaret(pageRect, zoom) {
    const formula = compositionFormula;
    const selection = paper.ownerDocument.getSelection();
    if (!formula?.isConnected || !/^[a-z]$/i.test(preeditText) ||
        !editor.view.hasFocus() || !selection?.isCollapsed || !selection.focusNode) {
      hidePreeditCaret();
      return;
    }
    // During the first native update the caret can still report the boundary
    // before the newly inserted text. Measure the text without changing the
    // Selection, which would interrupt the IME session.
    let text = formula.nextSibling;
    while (text?.nodeType === Node.ELEMENT_NODE && (text.classList.contains('ProseMirror-widget') || (text.nodeName === 'IMG' && text.classList.contains('ProseMirror-separator')))) {
      text = text.nextSibling;
    }
    while (text?.nodeType === Node.ELEMENT_NODE && text.contentEditable !== 'false') {
      text = text.firstChild;
    }
    if (text?.nodeType !== Node.TEXT_NODE || !text.data.startsWith(preeditText)) {
      hidePreeditCaret();
      return;
    }
    const end = paper.ownerDocument.createRange();
    end.setStart(text, preeditText.length);
    end.collapse(true);
    const target = end.getBoundingClientRect();
    const native = selection.getRangeAt(0).getBoundingClientRect();
    if (!target.height || (Math.abs(target.left-native.left)<1 && Math.abs(target.top-native.top)<1)) {
      hidePreeditCaret();
      return;
    }
    preeditCaret.setAttribute('x',(target.left-pageRect.left)/zoom);
    preeditCaret.setAttribute('y',(target.top-pageRect.top)/zoom);
    preeditCaret.setAttribute('width',1.5/zoom);
    preeditCaret.setAttribute('height',target.height/zoom);
    preeditCaret.setAttribute('visibility','visible');
    editor.view.dom.classList.add('has-preedit-caret');
  }

  // Lists and cells give absolute labels a local containing block. Measure
  // those offsets together so nested and custom indents use the actual gutter.
  function placeMarginLabels(zoom, measuredLeft, contentLeft) {
    const root=editor.view.dom;
    const offsets=[];
    let left;
    for(const label of root.getElementsByClassName('label-node')){
      const parent=label.closest('li,dd,td,th')&&label.offsetParent;
      let offset='';
      if(parent){
        const cached=measuredLeft?.get(parent);
        if(cached===undefined)left??=root.getBoundingClientRect().left;
        const indent=cached===undefined?(parent.getBoundingClientRect().left-left)/zoom:cached-contentLeft;
        offset=(indent+parent.clientLeft)+'px';
      }
      if(label.style.getPropertyValue('--label-indent')!==offset)offsets.push([label,offset]);
    }
    for(const [label,offset] of offsets)label.style.setProperty('--label-indent',offset);
  }

  function drawMarks() {
    marksFrame=0;
    // Source temporarily hides the entire paper. Its last measured marks
    // still belong to this DOM and must be present on the first visible frame.
    if(page.hidden)return;
    const hybrid=document.body.classList.contains('native-tex-hybrid');
    if(hybrid&&!document.body.classList.contains('native-tex-rich-edit')){
      marksOverlay.style.display='none';
      return;
    }
    const pageRect=page.getBoundingClientRect(),zoom=layoutScale(page)||1;
    const visible=enabled && pageRect.width && pageRect.height;
    marksOverlay.style.display=visible?'':'none';
    if (!visible) {
      if(pageRect.width)placeMarginLabels(zoom);
      marksOverlay.replaceChildren();
      blockMarks.clear();
      return;
    }
    const width=page.clientWidth;
    const height=page.clientHeight;
    const viewport=page.closest('.tex-preview,main')?.getBoundingClientRect();
    // Markers use page coordinates but only the visible sheets need ink.
    // Leave one screen of overscan for wheel, touch and caret scrolling.
    const screen=window.innerHeight;
    const visibleTop=Math.max(0,(Math.max(0,viewport?.top??0)-pageRect.top-screen)/zoom);
    const visibleBottom=Math.min(height,(Math.min(screen,viewport?.bottom??screen)-pageRect.top+screen)/zoom);
    // The marks are already in unzoomed CSS pixels. An SVG viewBox would
    // rescale and center them when pagination changes the sheet height.
    const nextBlocks=new Map();
    const updates=new Map();
    const color='var(--lineae-formatting-mark)';
    const range=document.createRange();
    const local=rect=>({
      left:(rect.left-pageRect.left)/zoom,
      right:(rect.right-pageRect.left)/zoom,
      top:(rect.top-pageRect.top)/zoom,
      bottom:(rect.bottom-pageRect.top)/zoom,
      width:rect.width/zoom,
      height:rect.height/zoom,
    });
    const editable=editor.view.dom;
    // Reuse this frame's geometry, including offscreen items. Tables and
    // documents with marks hidden do not run through both loops.
    const measuredLeft=editable.getElementsByClassName('label-node').length?new Map():null;
    const focus=editable.contains(document.activeElement)&&document.activeElement!==editable
      ?document.activeElement:document.getSelection()?.focusNode;
    const head=editor.state.selection.$head;
    const active=hybrid&&document.activeElement===editable&&!composing&&!editor.view.composing&&head.depth
      ? editor.view.nodeDOM(head.before()) : focus?.nodeType===1?focus:focus?.parentElement;
    const markedBlocks=selector=>{
      if(!hybrid)return editable.querySelectorAll(selector);
      const match=active?.closest(selector);
      return match&&editable.contains(match)?[match]:[];
    };
    for (const block of markedBlocks('p,h1,h2,h3,pre')) {
      if(block.closest('td,th'))continue;
      if(block.closest('[data-project-region]')&&(!block.getClientRects().length||getComputedStyle(block).visibility==='hidden'))continue;
      const bounds=local(block.getBoundingClientRect());
      measuredLeft?.set(block,bounds.left);
      if(bounds.bottom<visibleTop || bounds.top>visibleBottom || bounds.right<0 || bounds.left>width)continue;
      const previous=blockMarks.get(block);
      const geometry=[zoom,width,bounds.left,bounds.top,bounds.right,bounds.bottom,
        Math.max(bounds.top,visibleTop),Math.min(bounds.bottom,visibleBottom),block.getAttribute('data-align'),block.getAttribute('data-tex-align')].join('|');
      if(previous && measured.get(block)===geometry){
        nextBlocks.set(block,previous);
        continue;
      }
      const marks=document.createDocumentFragment();
      if (block.tagName==='P') {
        const style=getComputedStyle(block);
        const lineHeight=Number.parseFloat(style.lineHeight)||20;
        const align=paragraphMarkAlignment(block,style);
        const aligned=align==='center'||align==='right';
        const indent=aligned?0:Number.parseFloat(style.textIndent)||0;
        const tail=paragraphTail(block,range);
        const rect=tail && local(tail.rect);
        let y=bounds.top+lineHeight/2, endY=rect?(rect.top+rect.bottom)/2:y;
        // A browser caret can sit at the full glyph edge even when TeX trims its sidebearing.
        const trailingMargin=tail?.punctuation ? Number.parseFloat(getComputedStyle(tail.punctuation).marginRight)||0 : 0;
        let endX=(rect?.right??bounds.left+indent)+Math.max(0,trailingMargin);
        // Leaving a list retains its paragraph indent as a block margin.
        // The list marker itself already identifies the gutter inside an item.
        const marginIndent=block.hasAttribute('data-indent-level') && !block.closest('li')
          ? Number.parseFloat(style.marginLeft)||0 : 0;
        const indentStart=bounds.left-marginIndent;
        let indentEnd=bounds.left+indent;
        if(hybrid || editable.hasAttribute('data-lua-document')){
          const size=parseFloat(style.fontSize);
          const center=point=>markCenter(point ? Number.isFinite(point.baseline)?(point.baseline-pageRect.top)/zoom :
            (point.top-pageRect.top)/zoom+fontMetrics(point.element,point.char).aboveRange :
            bounds.top+(parseFloat(style.paddingTop)||0)+fontMetrics(block).aboveLine,size);
          const first=textBoundary(block,0);
          y=center(first);
          if(first && !hybrid && !aligned)indentEnd=(first.x-pageRect.left)/zoom;
          const length=editor.state.doc.resolve(editor.view.posAtDOM(block,0)).parent.content.size;
          const endPoint=textBoundary(block,length);
          endY=center(endPoint);
          if(endPoint && !trailingMargin)endX=(endPoint.x-pageRect.left)/zoom;
        }
        // A formula can make the first line much taller than line-height.
        // Its indentation mark belongs beside the formula, not the top bar.
        const first=block.firstChild?.classList?.contains('ProseMirror-separator')
          ?block.firstChild.nextSibling:block.firstChild;
        if(first?.classList?.contains('math-inline')){
          const field=local((first.querySelector('math-field')??first).getBoundingClientRect());
          y=(field.top+field.bottom)/2;
        }
        if(!rect)endX=emptyParagraphMarkX(bounds.left,bounds.right,align,endX);
        const mark=shape('text',{
          x:endX+Math.max(3,5/zoom),
          y:endY,
          'font-size':lineHeight*.55,
          'font-family':'sans-serif',
          'text-anchor':'start',
          'dominant-baseline':'middle',
          fill:color,
        });
        mark.textContent='¶';
        marks.append(mark);
        if(!aligned && (indent>0 || marginIndent>0) && indentEnd>indentStart+6) {
          const end=indentEnd-4;
          marks.append(shape('line',{x1:indentStart+2,y1:y,x2:end,y2:y,stroke:color,'stroke-width':1}));
          marks.append(shape('line',{x1:end,y1:y-3,x2:end,y2:y+3,stroke:color,'stroke-width':1}));
        }
      }
      const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT,{
        acceptNode:node=>node.parentElement.closest('[contenteditable="false"]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
      });
      for(let node=walker.nextNode();node;node=walker.nextNode()) {
        for(const match of node.data.matchAll(/[ \u00a0\t]/g)) {
          range.setStart(node,match.index);
          range.setEnd(node,match.index+1);
          const rect=local(range.getBoundingClientRect());
          if(rect.width<1 || rect.bottom<visibleTop || rect.top>visibleBottom || rect.right<0 || rect.left>width)continue;
          const x=(rect.left+rect.right)/2;
          const y=(rect.top+rect.bottom)/2;
          if(match[0]==='\t') {
            const end=rect.right-2;
            marks.append(shape('path',{
              d:`M ${rect.left+2} ${y} L ${end} ${y} L ${end-3} ${y-3} M ${end} ${y} L ${end-3} ${y+3}`,
              fill:'none',stroke:color,'stroke-width':1,
            }));
          } else {
            marks.append(shape('circle',{
              cx:x,cy:y,r:Math.max(.8,Math.min(2,rect.height*.057)),
              fill:match[0]==='\u00a0'?'none':color,
              stroke:match[0]==='\u00a0'?color:'none','stroke-width':1,
            }));
          }
        }
      }
      measured.set(block,geometry);
      const group=previous??shape('g');
      updates.set(group,marks);
      nextBlocks.set(block,group);
    }
    const marks=document.createDocumentFragment();
    const contentLeft=local(editor.view.dom.getBoundingClientRect()).left;
    const label=(text,element)=>{
      const rect=local(element.getBoundingClientRect());
      measuredLeft?.set(element,rect.left);
      if(rect.bottom<visibleTop || rect.top>visibleBottom)return;
      const style=getComputedStyle(element);
      const lineHeight=Number.parseFloat(style.lineHeight)||16;
      const mark=shape('text',{
        x:contentLeft-7,
        y:rect.top+Math.min(lineHeight,rect.height)/2,
        'font-size':Math.max(6,Math.min(9,lineHeight*.42)),
        'font-family':'sans-serif',
        'data-structure-marker':text,
        'text-anchor':'end',
        'dominant-baseline':'middle',
        fill:color,
      });
      mark.textContent=text;
      marks.append(mark);
    };
    for (const heading of markedBlocks('h1,h2,h3')) {
      if(page.dataset.projectFolding==='true'&&getComputedStyle(heading).visibility==='hidden')continue;
      label('H'+heading.tagName[1],heading);
    }
    for (const item of markedBlocks('li')) {
      if(page.dataset.projectFolding==='true'&&getComputedStyle(item).visibility==='hidden')continue;
      const list=item.closest('ul,ol');
      if(!list)continue;
      let depth=0;
      for(let node=list;node;node=node.parentElement?.closest('ul,ol')??null)depth++;
      label((list.tagName==='OL'?'E':'L')+depth,item);
    }
    if(measuredLeft)placeMarginLabels(zoom,measuredLeft,contentLeft);
    for (const [selector,text] of [['#document-meta .doc-title','T'],['#document-meta .doc-author','A']]) {
      const element=page.querySelector(selector);
      if(element?.textContent.trim())label(text,element);
    }
    // Publish only the paragraphs whose marks actually moved or changed.
    // Reusing their SVG groups also preserves ink across pagination callbacks.
    for(const [block,group] of blockMarks)if(!nextBlocks.has(block))group.remove();
    for(const [group,children] of updates)publishMarks(group,children);
    blockMarks=nextBlocks;
    let cursor=marksOverlay.firstChild;
    const added=document.createDocumentFragment();
    for(const group of blockMarks.values()){
      if(group===cursor){
        if(added.childElementCount)marksOverlay.insertBefore(added,cursor);
        cursor=cursor.nextSibling;
      }else added.append(group);
    }
    if(added.childElementCount)marksOverlay.insertBefore(added,labels.parentNode?labels:null);
    if(!labels.isConnected)marksOverlay.append(labels);
    publishMarks(labels,marks);
    page.dispatchEvent(new Event('lineae-markers-layout'));
  }
  function scheduleCaret(intent=null,activity=false) {
    if (intent==='edit' || intent==='edit-rapid' || intent==='composition' || (intent==='drag' && caretIntent==='navigate') || !caretIntent) caretIntent=intent;
    caretActivity ||= activity;
    if (!caretFrame) caretFrame=requestAnimationFrame(drawCaret);
  }
  function rememberEdit() {
    rowDirection=0;
    const doc=editor.state.doc;
    if (pendingEdit?.doc===doc) return;
    pendingEdit={doc,origin:textCaret.prepareEdit()};
  }
  function scheduleMarks() {
    if (!marksFrame) marksFrame=requestAnimationFrame(drawMarks);
  }
  function scheduleLayout() {
    scheduleCaret();
    scheduleMarks();
  }
  function invalidateLayout() {
    measured=new WeakMap();
    scheduleLayout();
  }
  function yieldCaret() {
    caretIntent=null;
    caretOrigin=null;
    rowDirection=undefined;
    pendingEdit=null;
    lastEditTransactionAt=0;
    editBurst=0;
    textCaret.hide();
    hidePreeditCaret();
  }
  editor.on('transaction',({transaction})=>{
    if (transaction.docChanged) {
      const edit=pendingEdit;
      pendingEdit=null;
      if (!composing && !editor.view.composing && caretIntent!=='composition') {
        if (transaction.getMeta('uiEvent')==='paste') {
          // Paste is handled before beforeinput. Keep the custom caret mounted:
          // toggling inherited caret-color restyles the entire manuscript twice.
          caretIntent=null;
          caretOrigin=null;
          rowDirection=0;
        } else if (edit?.doc===transaction.before) {
          caretOrigin=edit.origin ?? caretOrigin;
          const now=performance.now();
          editBurst=now-lastEditTransactionAt<120?editBurst+1:1;
          lastEditTransactionAt=now;
          scheduleCaret(editBurst>=4?'edit-rapid':'edit',true);
        } else yieldCaret();
      }
      scheduleMarks();
    }
    scheduleCaret(transaction.selectionSet && !transaction.docChanged ? 'navigate' : null,
      transaction.docChanged || transaction.selectionSet);
    if (!transaction.selectionSet || !arrowOrigin || editor.state.storedMarks) return;
    const state=editor.state;
    const origin=arrowOrigin;
    queueMicrotask(()=>{
      if (editor.state!==state || arrowOrigin!==origin || !editor.view.hasFocus()) return;
      const edge=boxEdge();
      if (!edge || state.selection.from===origin.position) return;
      arrowOrigin=null;
      editor.view.dispatch(state.tr.setStoredMarks(edge.end===origin.right?edge.insideMarks:edge.outsideMarks));
    });
  });
  paper.addEventListener('focusin',event=>{
    if(event.target.matches('.math-inline math-field'))observer.observe(event.target);
    scheduleCaret(null,true);
    scheduleMarks();
  },{signal});
  paper.addEventListener('focusout',event=>{
    if(event.target.matches('.math-inline math-field')){
      observer.unobserve(event.target);
      measured.delete(event.target.closest('p'));
      scheduleMarks();
    }
    if (event.target===editor.view.dom) {
      composing=false;
      compositionOrigin=null;
      compositionFormula=null;
      preeditText='';
      hidePreeditCaret();
    }
    if (!selectionFocus || event.relatedTarget!==selectionFocus) yieldCaret();
    scheduleCaret();
  },{signal});
  selectionFocus?.addEventListener('blur',()=>scheduleCaret(),{signal});
  paper.addEventListener('beforeinput',event=>{
    if (event.target!==editor.view.dom || composing || event.isComposing ||
        event.inputType==='insertCompositionText' || event.inputType==='insertFromComposition') return;
    if (TEXT_EDIT.has(event.inputType)) {
      rememberEdit();
    } else {
      yieldCaret();
      scheduleCaret(null,true);
    }
  },{capture:true,signal});
  paper.addEventListener('compositionstart',event=>{
    if (event.target!==editor.view.dom) return;
    compositionOrigin=textCaret.captureNativeCaret();
    const { $from, empty } = editor.state.selection;
    const previous = $from.nodeBefore;
    compositionFormula = empty && previous?.type.name==='math'
      ? editor.view.nodeDOM($from.pos-previous.nodeSize) : null;
    preeditText='';
    composing=true;
    arrowOrigin=null;
    yieldCaret();
    scheduleLayout();
  },{capture:true,signal});
  paper.addEventListener('compositionupdate',event=>{
    if (event.target!==editor.view.dom) return;
    preeditText=event.data;
    scheduleLayout();
  },{signal});
  paper.addEventListener('compositionend',event=>{
    if (event.target!==editor.view.dom || !composing) return;
    composing=false;
    compositionFormula=null;
    preeditText='';
    hidePreeditCaret();
    if (event.data && editor.view.hasFocus()) {
      caretOrigin=compositionOrigin;
      scheduleCaret('composition',true);
    }
    compositionOrigin=null;
    scheduleLayout();
  },{capture:true,signal});
  document.addEventListener('selectionchange',()=>{
    scheduleCaret('navigate',true);
    if(document.body.classList.contains('native-tex-rich-edit'))scheduleMarks();
  },{signal});
  document.addEventListener('lineae-desktop-engine',invalidateLayout,{signal});
  document.addEventListener('pointerdown',()=>{pendingEdit=null;},{capture:true,signal});
  document.addEventListener('visibilitychange',()=>{yieldCaret();scheduleCaret();},{signal});
  window.addEventListener('blur',yieldCaret,{signal});
  window.addEventListener('focus',()=>scheduleCaret(null,true),{signal});
  window.addEventListener('scroll',scheduleLayout,{capture:true,passive:true,signal});
  window.addEventListener('resize',invalidateLayout,{signal});
  // Pagination changes block translations through a stylesheet, which is not
  // observable from the page subtree.
  window.addEventListener('lineae-layout',event=>{
    if(event.detail?.scope!=='paragraph')measured=new WeakMap();
    // A split changes the page stylesheet after the input frame may have
    // measured the old offsets. Publish both overlays with the new geometry.
    cancelAnimationFrame(marksFrame);
    cancelAnimationFrame(caretFrame);
    drawMarks();
    drawCaret();
  },{signal});
  paper.addEventListener('load',invalidateLayout,{capture:true,signal});
  document.fonts?.addEventListener('loadingdone',invalidateLayout,{signal});
  textCaret.watchPreferences(()=>scheduleCaret(),signal);
  // MathLive changes its shadow content without resizing the paragraph box.
  const observer=new ResizeObserver(entries=>{
    for(const {target} of entries){
      if(target.matches('math-field'))measured.delete(target.closest('p'));
    }
    scheduleLayout();
  });
  observer.observe(page);
  observer.observe(editor.view.dom);
  // The browser can change the editable DOM during composition before a
  // ProseMirror transaction is emitted. Refresh the visual layer in either case.
  // Focus and caret ownership change on every mode switch, but neither
  // changes glyph geometry. Only a layout-affecting class invalidates it.
  const layoutClasses=value=>(value??'').split(/\s+/).filter(name=>
    name&&name!=='ProseMirror-focused'&&name!=='has-document-caret'&&name!=='ProseMirror-hideselection').join(' ');
  const contentObserver=new MutationObserver(records=>{
    for(const {target,attributeName,oldValue} of records){
      if(target===editor.view.dom&&attributeName==='class'&&layoutClasses(oldValue)===layoutClasses(target.className))continue;
      if(target===page&&(attributeName==='hidden'||attributeName==='data-caret-motion'))continue;
      const element=target.nodeType===Node.ELEMENT_NODE?target:target.parentElement;
      const block=element?.closest('p,h1,h2,h3,pre');
      if(block)measured.delete(block);
      else if(element===page || element===editor.view.dom || element?.querySelector('p,h1,h2,h3,pre'))measured=new WeakMap();
    }
    scheduleLayout();
  });
  contentObserver.observe(paper,{subtree:true,childList:true,characterData:true,attributes:true,attributeOldValue:true,attributeFilter:['style','class','data-indent-level','data-align','data-tex-align']});
  contentObserver.observe(page,{attributes:true,attributeFilter:['style','hidden','data-caret-motion'],childList:true});
  editor.on('destroy',()=>{
    listeners.abort();
    observer.disconnect();
    contentObserver.disconnect();
    cancelAnimationFrame(caretFrame);
    cancelAnimationFrame(marksFrame);
    textCaret.destroy();
    overlay.remove();
    emptyBox.remove();
  });
  scheduleLayout();
  return { toggleBox, setFormattingMarks(value) { enabled=value;scheduleLayout(); } };
}
