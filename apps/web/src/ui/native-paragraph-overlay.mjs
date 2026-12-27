import {visualLineEnd} from '../editor/visual-line-end.mjs';
import {blinkCaret} from '../editor/caret-motion.js';
import {paragraphHit,paragraphLineEdge,paragraphSelectionRows,printedGlyphOffset,literalEdges} from '../typesetting/rtex/paragraph-geometry.mjs';
import {nativeEditMetrics,textBoundary} from './native-edit-metrics.mjs';
import {snapshotDraft} from './native-draft-ink.mjs';
import {cellPoint,editingBlock,tableAnchor,tableFor} from './native-table-edit.mjs';
import {changedTextblocks} from '../editor/changed-textblocks.mjs';
import {emptyParagraphMarkX,markCenter,paragraphEndMarker,paragraphMarkAlignment} from '../editor/paragraph-marks.mjs';

// The document model and the IME always own the same mounted editable node.
// The paper owns confirmed pixels. A dirty paragraph temporarily owns its ink
// and masks only its old native rows until both representations match again.
export function nativeParagraphOverlay(editor, panel, pages, framePending, selectOffset,positions) {
  const page=editor.closest('.document-page'),main=page.closest('main');
  const metrics=nativeEditMetrics(editor.ownerDocument);
  let number=1, anchor=null, block=null, frame=0, layout=null, revision=-1, composing=false;
  let pin=null, paintedDocument=null, clickedBoundary=null;
  let maskOwner=null, maskPage=0, marker=null, finishMark=null, masks=[];
  const paragraphMarks=new Map();
  let hiddenMarks=null,markedParagraphs=[];
  function hideLiveMarks(owner){
    const next=owner && paragraphMarks.get(mountedElement(owner.entry));
    if(hiddenMarks===next)return;
    if(hiddenMarks)hiddenMarks.hidden=false;
    if(next)next.hidden=true;
    hiddenMarks=next;
  }
  function paintParagraphMarks(){
    const scale=page.currentCSSZoom||1;
    const kept=new Set();
    for(const owner of markedParagraphs){
      const blank=owner.entry.text==='';
      const row=owner.rows.at(-1),sheet=sheetFor(row.page);
      const element=mountedElement(owner.entry);
      if(!sheet || sheet.dataset.paintRevision!==String(revision) || !matches(owner,element) || element.closest('td,th'))continue;
      kept.add(element);
      const style=getComputedStyle(element),size=parseFloat(style.fontSize)*scale;
      const align=paragraphMarkAlignment(element,style);
      const aligned=align==='center'||align==='right';
      const indent=aligned?0:(parseFloat(style.textIndent)||0)*scale;
      let group=paragraphMarks.get(element);
      if(!group){
        group=document.createElement('div');
        group.setAttribute('aria-hidden','true');
        const stroke=document.createElement('span');stroke.className='native-pending-indent';
        group.append(stroke,paragraphEndMarker(page.ownerDocument));
        paragraphMarks.set(element,group);
      }
      if(group.parentElement!==sheet)sheet.append(group);
      group.className=blank?'native-blank-marks':'native-paragraph-marks';
      if(blank&&aligned){
        const bounds=element.getBoundingClientRect(),canvas=sheet.getBoundingClientRect();
        group.style.left=(emptyParagraphMarkX(bounds.left,bounds.right,align,bounds.left)-canvas.left)+'px';
      }else group.style.left=(blank?row.origin:row.right)*100+'%';
      group.style.top='calc('+row.baseline*100+'% + '+markCenter(0,size)+'px)';
      const stroke=group.firstChild,end=group.lastChild;
      stroke.hidden=!blank || indent<=6*scale;
      Object.assign(stroke.style,{left:2*scale+'px',width:Math.max(0,indent-6*scale)+'px',height:6*scale+'px'});
      Object.assign(end.style,{left:(blank?indent:0)+3*scale+'px',top:'0px',fontSize:parseFloat(style.lineHeight)*scale*.55+'px'});
    }
    for(const [element,group] of paragraphMarks)if(!kept.has(element)){
      // Keep decorations with the canvas they describe until its replacement
      // is painted. A warm paragraph update can omit unrelated empty rows.
      if(element.isConnected && group.parentElement?.isConnected && revision>=0 &&
         (!paintedDocument || group.parentElement.dataset.paintRevision!==String(revision)))continue;
      group.remove();paragraphMarks.delete(element);
      if(hiddenMarks===group)hiddenMarks=null;
    }
  }
  const removedInk=new Map();
  const rangeBoxes=[];
  let rangeState=null;
  const sheetFor=n=>pages.querySelector('[data-native-page="'+n+'"],[data-pdf-page="'+n+'"]');
  const canvas=(n=number)=>sheetFor(n)?.querySelector('canvas');
  // A view redraw can replace every paragraph element without a document
  // transaction or a new TeX frame. Positions belong to that exact document.
  function mountedElement(entry) {
    const view=editor.editor?.view;
    if(positions?.owns(layout)){
      if(entry.element?.isConnected && paragraphFor(entry.element)?.entry===entry)return entry.element;
      const owner=layout.byPosition.get(entry.position);
      if(owner?.entry!==entry)return null;
      const pos=positions.position(owner);
      return Number.isInteger(pos)?view.nodeDOM(pos):null;
    }
    return paintedDocument && view?.state.doc===paintedDocument && Number.isInteger(entry.position)
      ? view.nodeDOM(entry.position) : entry.element;
  }
  function paragraphFor(element) {
    const captured=layout?.byElement.get(element);
    const view=editor.editor?.view;
    if(positions?.owns(layout) && element && editor.contains(element)){
      const cell=tableFor(element)?.querySelector('td p,th p');
      const pos=view.posAtDOM(cell??element,0);
      if(pos<0)return null;
      if(view.nodeDOM(pos)===element)return positions.at(pos);
      const inside=view.state.doc.resolve(pos);
      for(let depth=inside.depth;depth>0;depth--){
        const before=inside.before(depth);
        if(view.nodeDOM(before)===element)return positions.at(before);
      }
      return null;
    }
    if(captured || !element || !layout || !paintedDocument || paintedDocument!==view?.state.doc ||
       !editor.contains(element))return captured;
    const insidePos=view.posAtDOM(element,0);
    if(insidePos<0)return null;
    const inside=paintedDocument.resolve(insidePos);
    const pos=inside.depth && inside.parent.isTextblock ? inside.before() : inside.pos;
    const paragraph=layout.byPosition.get(pos);
    return paragraph && mountedElement(paragraph.entry)===element ? paragraph : null;
  }
  function selectedBlock(){
    const view=editor.editor?.view;
    if(block?.isConnected && document.activeElement?.closest('.command-menu,.delimiter-input'))return block;
    if(document.activeElement===editor && view && !view.composing && !composing){
      const selection=view.state.selection;
      const active=selection.node?view.nodeDOM(selection.from):
        selection.$head.depth?view.nodeDOM(selection.$head.before()):null;
      if(active?.matches?.('p,h1,h2,h3,h4,h5,h6,.math-display,pre,figcaption,.tableWrapper,table'))return editingBlock(active);
    }
    const selection=document.getSelection();
    const target=page.contains(document.activeElement)&&document.activeElement!==editor
      ? document.activeElement : selection?.focusNode;
    const element=target?.nodeType===1?target:target?.parentElement;
    const candidate=element?.closest('p,h1,h2,h3,h4,h5,h6,.math-display,pre,figcaption,[contenteditable=true]');
    return candidate && candidate!==editor && page.contains(candidate)?editingBlock(candidate):
      editor.querySelector('.math-display.ProseMirror-selectednode');
  }
  function editingText(element) {
    const view=editor.editor?.view, selection=view?.state.selection;
    if(selection?.$head.depth && view.nodeDOM(selection.$head.before())===element){
      const node=selection.$head.parent;
      if(node.isTextblock)return node.textBetween(0,node.content.size,'','\n');
    }
    return element.textContent;
  }
  function selectionOffset(element) {
    const selection=document.getSelection();
    if(!selection?.isCollapsed||!element.contains(selection.focusNode))return null;
    const view=editor.editor?.view, head=view?.state.selection.$head;
    if(head?.depth && view.nodeDOM(head.before())===element)return head.parentOffset;
    const r=document.createRange();r.selectNodeContents(element);
    r.setEnd(selection.focusNode,selection.focusOffset);
    return r.toString().length;
  }
  function boundary(block,offset,scale,caret=false) {
    if(block.matches('.math-display')){
      const shadow=block.querySelector('math-field')?.shadowRoot;
      const ink=shadow?.querySelector('.ML__latex')?.getBoundingClientRect();
      const strut=shadow?.querySelector('.ML__latex > .ML__strut')?.getBoundingClientRect();
      if(ink?.width && strut?.height)return {x:ink.left,y:strut.bottom,rise:strut.bottom-ink.top};
    }
    let point=textBoundary(block,offset);
    const s=document.getSelection();
    if(caret && !composing && s?.rangeCount && s.isCollapsed && selectionOffset(block)===offset){
      const rect=s.getRangeAt(0).getBoundingClientRect();
      if(rect.height)point={...point,x:rect.left,top:rect.top,
        element:s.focusNode.nodeType===1?s.focusNode:s.focusNode.parentElement??block};
    }
    if(point){
      const rise=Number.isFinite(point.baseline)?point.baseline-point.top:metrics(point.element,point.char).aboveRange*scale;
      return {x:point.x,y:point.top+rise,rise};
    }
    const box=block.getBoundingClientRect(),style=getComputedStyle(block);
    const rise=metrics(block).aboveLine*scale;
    // An empty heading still has a generated section number; the trailing
    // break is at the real insertion point beyond that number and its gap.
    const br=block.lastElementChild;
    if(br?.matches('br.ProseMirror-trailingBreak')){
      const range=block.ownerDocument.createRange();
      range.selectNode(br);
      const rect=range.getBoundingClientRect();
      if(rect.height)return {x:rect.left,y:rect.top+metrics(block).aboveRange*scale,rise:metrics(block).aboveRange*scale};
    }
    return {x:box.left+((parseFloat(style.paddingLeft)||0)+(parseFloat(style.textIndent)||0))*scale,
      y:box.top+(parseFloat(style.paddingTop)||0)*scale+rise,rise};
  }
  function clearExact() {
    main.classList.remove('native-ink-confirmed');
    marker?.remove(); marker=null;
    finishMark?.remove(); finishMark=null;
  }
  function coverRows(paragraph,onlyPage,includeMarker=false){
    const covered=[];
    for(const row of paragraph?.rows??[]){
      if(onlyPage && row.page!==onlyPage)continue;
      const sheet=sheetFor(row.page);
      if(!sheet || sheet.dataset.paintRevision!==String(revision))continue;
      const m=document.createElement('span');m.className='native-draft-mask';m.setAttribute('aria-hidden','true');
      const left=Math.min(row.left,row.origin,includeMarker?(row.markerLeft??row.left):row.left);
      Object.assign(m.style,{left:'calc('+left*100+'% - 1px)',width:'calc('+(row.right-left)*100+'% + 2px)',
        top:'calc('+row.top*100+'% - 1px)',height:'calc('+(row.bottom-row.top)*100+'% + 2px)'});
      sheet.append(m);covered.push(m);
    }
    return covered;
  }
  function mask(paragraph) {
    const count=paragraph?.rows.reduce((n,row)=>n+Number(sheetFor(row.page)?.dataset.paintRevision===String(revision)),0)??0;
    if(maskOwner===paragraph && maskPage===number && masks.length===count && masks.every(m=>m.isConnected))return;
    for(const m of masks)m.remove();
    maskOwner=paragraph;maskPage=number;masks=coverRows(paragraph,undefined,Boolean(block?.matches(':is(li,dd) > p:first-child')));
  }
  function clearRemovedInk(){
    for(const items of removedInk.values())for(const mask of items)mask.remove();
    removedInk.clear();
  }
  function hideRemovedInk(){
    const previous=layout?.byElement.get(block);
    if(previous && !editor.contains(block) && !mountedElement(previous.entry)?.isConnected && !removedInk.has(previous))
      removedInk.set(previous,coverRows(previous));
  }
  // Undo, cut and replacement may remove several paragraphs in one
  // transaction. Their old pixels still belong to the painted revision.
  // A view-only remount at an unchanged document position retains its ink.
  const removedNodes=new MutationObserver(records=>{
    if(!layout || !document.body.classList.contains('native-tex-rich-edit'))return;
    function removed(element){
      const owner=layout.byElement.get(element);
      if(owner && !mountedElement(owner.entry)?.isConnected && !removedInk.has(owner)){
        removedInk.set(owner,coverRows(owner));
      }
    }
    for(const record of records)for(const node of record.removedNodes){
      if(node.nodeType!==1 || node.isConnected)continue;
      removed(node);
      for(const element of node.querySelectorAll('p,h1,h2,h3,h4,h5,h6,.math-display,.tableWrapper,table'))removed(element);
    }
  });
  removedNodes.observe(editor,{childList:true,subtree:true});
  function clearRange(){
    for(const box of rangeBoxes)box.remove();
    rangeBoxes.length=0;rangeState=null;
  }
  function paintRange(){
    const view=editor.editor?.view,selection=view?.state.selection;
    if(!selection || selection.empty || selection.node || !layout){if(rangeState)clearRange();return;}
    if(rangeState?.selection===selection && rangeState.doc===view.state.doc && rangeState.layout===layout &&
       rangeState.block===block && rangeBoxes.every(box=>box.isConnected) &&
       ![...rangeState.unpainted].some(n=>sheetFor(n)?.dataset.paintRevision===String(revision)))return;
    clearRange();
    rangeState={selection,doc:view.state.doc,layout,block,unpainted:new Set()};
    view.state.doc.nodesBetween(selection.from,selection.to,(node,pos)=>{
      if(!node.isTextblock && node.type.name!=='mathBlock')return;
      const element=view.nodeDOM(pos);
      if(!element || element===block)return false; // The live DOM selection paints the active block.
      const owner=paragraphFor(element);
      if(!owner || !matches(owner,element))return false;
      const from=Math.max(0,selection.from-pos-1),to=Math.min(node.content.size,selection.to-pos-1);
      for(const row of paragraphSelectionRows(owner,from,to,from===0&&to===node.content.size)){
        const sheet=sheetFor(row.page);
        if(!sheet || sheet.dataset.paintRevision!==String(revision)){rangeState.unpainted.add(row.page);continue;}
        const box=document.createElement('span');
        box.className='native-rich-range';box.setAttribute('aria-hidden','true');
        Object.assign(box.style,{left:row.left*100+'%',top:row.top*100+'%',
          width:(row.right-row.left)*100+'%',height:(row.bottom-row.top)*100+'%'});
        sheet.append(box);rangeBoxes.push(box);
      }
      return false;
    });
  }
  const literalRuns=new WeakMap();
  function edges(paragraph){
    const node=paragraph.entry.node;
    if(panel.dataset.luaSurface!=='render-first' || node?.type.name!=='paragraph' ||
       paragraph.entry.text!==null)return null;
    if(!literalRuns.has(paragraph))literalRuns.set(paragraph,literalEdges(paragraph.rows,node));
    return literalRuns.get(paragraph);
  }
  function confirmedCaret(stop,paragraph,height,rise) {
    const sheet=sheetFor(stop.row.page);
    if(!marker){
      marker=document.createElement('span');marker.className='native-rich-caret';marker.setAttribute('aria-hidden','true');
      if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches)blinkCaret(marker);
    }
    if(marker.parentElement!==sheet)sheet.append(marker);
    marker.style.left=stop.x*100+'%';marker.style.top=stop.y*100+'%';
    marker.style.height=height+'px';marker.style.transform='translateY(-'+rise+'px)';
    const end=paragraph.stops?.get(paragraph.entry.text.length)??edges(paragraph)?.stops.get(paragraph.entry.node.content.size);
    if(end && !paragraphMarks.has(block) && block.matches('p') && !block.closest('td,th') && page.dataset.formattingMarks==='true'){
      if(!finishMark)finishMark=paragraphEndMarker(page.ownerDocument);
      const last=sheetFor(end.row.page);
      if(last && last.dataset.paintRevision===String(revision)){
        if(finishMark.parentElement!==last)last.append(finishMark);
        const scale=page.currentCSSZoom||1,size=parseFloat(getComputedStyle(block).fontSize)*scale;
        finishMark.style.left='calc('+end.x*100+'% + '+3*scale+'px)';
        finishMark.style.top='calc('+end.y*100+'% + '+markCenter(0,size)+'px)';
        finishMark.style.fontSize=height*.55+'px';
      }else finishMark.remove();
    }else {finishMark?.remove();finishMark=null;}
    main.classList.add('native-ink-confirmed');
  }
  function afterHeading(prev,next){
    if(!editor.hasAttribute('data-native-article-sections') || !next.matches('p'))return null;
    const units={H1:2.3,H2:1.5,H3:1.5}[prev.tagName];
    // article evaluates the section's afterskip in the surrounding body
    // font. The browser's heading margin is measured in the larger title font.
    return units ? units*metrics(next).ex : null;
  }
  function firstHeadingReference(scale,element=block,targetPage=number){
    const previous=element?.previousElementSibling;
    if(previous?.matches('p') && element.matches('h1,h2,h3') && editor.hasAttribute('data-native-article-sections')){
      const box=canvas(targetPage)?.getBoundingClientRect();
      if(!box?.height)return null;
      const owner=paragraphFor(element),first=owner?.stops?.get(0);
      if(first && owner.entry.heading && currentNode(element)?.sameMarkup(owner.entry.node) && first.row.page===targetPage)
        return {offset:0,stop:first};
      const base=lastBaseline(previous,targetPage,box,scale);
      if(Number.isFinite(base)){
        // article measures the space before a section in the surrounding
        // body's ex. The title baseline uses the heading's own font size.
        const skip=element.matches('h1')?3.5:3.25;
        const stretch=editor.hasAttribute('data-native-ctex')?1.3:1;
        const advance=skip*metrics(previous).ex+parseFloat(getComputedStyle(element).lineHeight)*stretch;
        return paragraphReference(element,targetPage,box,scale,base+advance*scale);
      }
    }
    if(targetPage!==1 || element!==editor.firstElementChild || !element?.matches('h1') ||
      !editor.hasAttribute('data-native-ctex') || !editor.hasAttribute('data-native-article-sections') ||
      !/\p{Script=Han}/u.test(element.textContent) || element.querySelector('math-field,img') ||
      page.querySelector('#document-meta')?.textContent.trim())return null;
    const sheet=page.querySelector('.document-sheet')??page,box=canvas(targetPage)?.getBoundingClientRect();
    if(!box?.height || !box.width)return null;
    // At the top of a page the first tall box sits flush with the typeset
    // area. The horizontal Chinese JFM gives a Han glyph a height of .88em.
    const height=parseFloat(getComputedStyle(page).paddingTop)+.88*parseFloat(getComputedStyle(element).fontSize);
    const x=(boundary(element,0,scale).x-sheet.getBoundingClientRect().left)/box.width;
    return {offset:0,stop:{row:{page:1},x,y:height*scale/box.height},pinned:true};
  }
  // The rich sheet is translated to align whichever block owns the caret.
  // Native rows and retained draft baselines are relative to the paper and
  // remain valid as the user moves into another paragraph or the formula menu.
  function lastBaseline(element,targetPage,box,scale){
    const owner=paragraphFor(element),row=owner?.rows.at(-1);
    if(row?.page===targetPage && matches(owner,element))return row.baseline*box.height;
    const first=firstHeadingReference(scale,element,targetPage) ??
      (element.matches('p') ? afterHeadingReference(element,targetPage,box,scale) : null);
    if(first){
      const extent=currentNode(element)?.content.size??0;
      return first.stop.y*box.height+boundary(element,extent,scale).y-boundary(element,0,scale).y;
    }
    const end=pendingRows.get(element)?.end;
    return end?.page===targetPage ? end.y*box.height : null;
  }
  function paragraphReference(element,targetPage,box,scale,baseline){
    const sheet=page.querySelector('.document-sheets')?.children[targetPage-1]??page;
    const x=(boundary(element,0,scale).x-sheet.getBoundingClientRect().left)/box.width;
    return {offset:0,pinned:true,stop:{row:{page:targetPage},x,y:baseline/box.height}};
  }
  function afterHeadingReference(element,targetPage,box,scale){
    const prev=element.previousElementSibling;
    if(!prev || !box?.height)return null;
    const skip=afterHeading(prev,element);
    if(skip===null)return null;
    const base=lastBaseline(prev,targetPage,box,scale);
    const line=parseFloat(getComputedStyle(element).lineHeight);
    return Number.isFinite(base) && Number.isFinite(line)
      ? paragraphReference(element,targetPage,box,scale,base+(line+skip)*scale) : null;
  }
  function displayReference(paragraph,scale,element=block){
    const row=paragraph?.rows[0],targetPage=row?.page??number;
    const box=canvas(targetPage)?.getBoundingClientRect();
    if(!box?.height || !box.width)return null;
    element.querySelector('math-field')?.flushPendingLayout?.();
    const richSheet=page.querySelector('.document-sheets')?.children[targetPage-1]??page;
    const paper=richSheet.getBoundingClientRect(),start=boundary(element,0,scale);
    // MathLive centers the expression again as it grows. Pinning the left
    // edge of its initially empty field instead can move it half a page.
    const x=(start.x-paper.left)/box.width;
    let y=matches(paragraph,element)?row?.baseline:undefined;
    if(y===undefined && element.parentElement===editor && editor.hasAttribute('data-native-top-skip')){
      const line=parseFloat(getComputedStyle(editor).lineHeight)*scale;
      let prev=element.previousElementSibling;
      while(prev?.matches('p:empty,p:has(> br:only-child)') && !currentNode(prev)?.attrs.blankLine)
        prev=prev.previousElementSibling;
      let preceding;
      if(!prev && targetPage===1 && !page.querySelector('#document-meta')?.textContent.trim()){
        preceding=(parseFloat(getComputedStyle(page).paddingTop)+Number(editor.dataset.nativeTopSkip))*scale;
      }else if(prev?.matches('p')){
        const end=lastBaseline(prev,targetPage,box,scale);
        preceding=(end??(boundary(prev,currentNode(prev)?.content.size??0,scale).y-paper.top))+line;
      }else if(prev?.matches('.math-display')){
        const end=lastBaseline(prev,targetPage,box,scale);
        // TeX starts the next display after an empty text line below the first.
        if(Number.isFinite(end))preceding=belowDisplayBaseline(prev,end,line,0,scale);
      }
      if(Number.isFinite(preceding) && Number.isFinite(line)){
        const strut=element.querySelector('math-field')?.shadowRoot?.querySelector('.ML__latex > .ML__strut');
        const height=strut?.getBoundingClientRect().height??0;
        y=(preceding+(height>line ? height+96/72.27*scale : line))/box.height;
      }
    }
    return {offset:0,pinned:true,stop:{row:{page:targetPage},x,y:y??row?.baseline??(pin?.element===element?pin.y:null)??(start.y-paper.top)/box.height}};
  }
  function belowDisplayBaseline(display,baseline,line,rise,scale){
    const field=display.querySelector('math-field')?.shadowRoot?.querySelector('.ML__latex');
    const depth=field?.querySelector(':scope > .ML__strut--bottom')?.getBoundingClientRect();
    const axis=field?.querySelector(':scope > .ML__strut')?.getBoundingClientRect().bottom;
    const minimum=depth && Number.isFinite(axis)?depth.bottom-axis+rise:0;
    const advance=minimum>line?minimum+96/72.27*scale:line;
    return baseline+advance+Number(editor.dataset.nativeBelowShortDisplay)*scale;
  }
  function bodyReference(element,scale){
    if(element?.matches(':is(li,dd) > p:first-child')){
      const sibling=element.parentElement.previousElementSibling;
      const prev=sibling?.firstElementChild,owner=prev && paragraphFor(prev);
      const start=owner?.stops?.get(0);
      if(start && prev.matches('p') && owner.entry.hasLabel && start.row.page===number){
        const box=canvas()?.getBoundingClientRect();
        if(box?.height){
          // Both DOM boxes move together. Use only their relative spacing,
          // preserving wrapping and nested items between their first lines.
          const advance=boundary(element,0,scale).y-boundary(prev,0,scale).y;
          return {offset:0,pinned:true,stop:{row:start.row,x:start.x,y:start.y+advance/box.height}};
        }
      }
    }
    if(!element?.matches('p') || element.parentElement!==editor)return null;
    const box=canvas()?.getBoundingClientRect();
    if(!box?.height || !box.width)return null;
    // A tabular's TeX baseline can run through the middle of the grid.
    // Transfer the distance from a measured cell to the following paragraph,
    // including the full height of the edited table and any new blank rows.
    let preceding=element.previousElementSibling;
    while(preceding?.matches('p[data-blank-line="true"]') && !preceding.textContent)preceding=preceding.previousElementSibling;
    const table=tableFor(preceding),row=table && paragraphFor(preceding)?.rows.at(-1);
    if(row?.page===number){
      const anchor=tableAnchor(table,row,metrics,scale,null);
      const advance=boundary(element,0,scale).y-anchor.point.y;
      return paragraphReference(element,number,box,scale,anchor.y*box.height+advance);
    }
    if(number===1 && element===editor.firstElementChild && editor.hasAttribute('data-native-top-skip') &&
       !element.querySelector(':not(br.ProseMirror-trailingBreak)') && !currentNode(element)?.attrs.spaceBefore &&
       !page.querySelector('#document-meta')?.textContent.trim()){
      const glyph=textBoundary(element,0),rise=metrics(element,glyph?.char).inkAscent;
      const top=parseFloat(getComputedStyle(page).paddingTop);
      // Before TeX returns its first row, anchor plain text to the page's top skip.
      return paragraphReference(element,number,box,scale,(top+Math.max(Number(editor.dataset.nativeTopSkip),rise))*scale);
    }
    const heading=afterHeadingReference(element,number,box,scale);
    if(heading)return heading;
    // A burst of Enter events can precede both the next paint and the next
    // rtex frame. The previous DOM caret may still be on the first empty
    // row. Count the authored rows from a baseline that belongs to the page.
    let previous=element.previousElementSibling,steps=1;
    const lineHeight=parseFloat(getComputedStyle(element).lineHeight)*scale;
    while(previous?.matches('p[data-blank-line="true"]') && !previous.textContent){
      const owner=paragraphFor(previous),row=owner?.rows.at(-1);
      let baseline=null;
      if(row?.page===number && matches(owner,previous))baseline=row.baseline*box.height;
      else if(previous===editor.firstElementChild || afterHeading(previous.previousElementSibling??previous,previous)!==null)
        baseline=bodyReference(previous,scale)?.stop.y*box.height;
      if(Number.isFinite(baseline))return paragraphReference(element,number,box,scale,baseline+steps*lineHeight);
      steps++;
      previous=previous.previousElementSibling;
    }
    if(steps>1 && previous){
      const baseline=lastBaseline(previous,number,box,scale);
      if(Number.isFinite(baseline))return paragraphReference(element,number,box,scale,baseline+steps*lineHeight);
    }
    const prev=element.previousElementSibling,skip=editor.dataset.nativeBelowShortDisplay;
    if(skip===undefined || !prev?.matches('.math-display'))return null;
    const end=displayReference(paragraphFor(prev),scale,prev)?.stop;
    if(!end || end.row.page!==number)return null;
    const line=parseFloat(getComputedStyle(element).lineHeight)*scale;
    const glyph=textBoundary(element,0);
    const rise=metrics(glyph?.element??element,glyph?.char).inkAscent*scale;
    return paragraphReference(element,number,box,scale,belowDisplayBaseline(prev,end.y*box.height,line,rise,scale));
  }
  function referenceFor(paragraph,scale) {
    const table=tableFor(block);
    if(table && paragraph?.entry.table){
      const focus=document.getSelection()?.focusNode;
      const cell=(focus?.nodeType===1?focus:focus?.parentElement)?.closest('td,th');
      const stop=tableAnchor(table,paragraph.rows[0],metrics,scale,table.contains(cell)?cell:null);
      if(stop)return {stop,offset:0,point:stop.point};
    }
    if(block.matches('.math-display'))return displayReference(paragraph,scale);
    if(paragraph){
      const offset=selectionOffset(block),old=paragraph.entry.text, live=editingText(block);
      // A focused list paragraph stays on the DOM plane throughout typing,
      // composition and complete TeX updates. Align the text origin instead
      // of shifting the whole overlay with every new caret advance.
      if(paragraph.entry.hasLabel!==undefined && block.matches(':is(li,dd) > p')){
        if(paragraph.rows[0].page!==paragraph.rows.at(-1).page && paragraph.stops?.has(offset))
          return {offset,stop:physicalStop(paragraph,offset,scale)};
        const origin=paragraph.stops?.get(0);
        if(origin && old!=='')return {offset:0,stop:origin};
        const prior=bodyReference(block,scale);
        if(prior)return prior;
        if(pin?.element===block)return pinnedReference();
        if(origin)return {offset:0,stop:origin};
      }
      const view=editor.editor?.view,head=view?.state.selection.$head;
      const sameNode=!paragraph.entry.node || head?.parent===paragraph.entry.node || head?.parent.eq(paragraph.entry.node);
      if(!composing && sameNode && offset!==null && old===null && painted(paragraph)){
        const stop=edges(paragraph)?.stops.get(offset);
        if(stop)return {stop,offset,exact:true};
      }
      // A strut has a measured line origin but no first glyph. Apply the
      // live paragraph indent when using that origin to anchor newly typed ink.
      if(old==='' && paragraph.entry.node?.attrs.blankLine && offset!==null &&
         head?.parent.sameMarkup(paragraph.entry.node)){
        const stop=paragraph.stops?.get(0);
        const box=stop && canvas(stop.row.page)?.getBoundingClientRect();
        const x=paragraphStartX(block,stop?.row.origin,box,scale);
        if(x!==null)return {offset:0,stop:{...stop,x},exact:sameNode && live===''};
      }
      if(!composing && sameNode && offset!==null && old===live && paragraph.stops?.has(offset) &&
          (!pin || !framePending() || paintedDocument===view?.state.doc && paintedDocument))
        return {stop:physicalStop(paragraph,offset,scale),offset,exact:true};
      // Adding the first Han glyph can make the first section taller than
      // TeX's top skip. Its old Latin/empty baseline cannot anchor that row,
      // even when it was confirmed before the IME committed the glyph.
      if(block.matches('h1,h2,h3') && (block.previousElementSibling || !/\p{Script=Han}/u.test(old??''))){
        const first=firstHeadingReference(scale);
        if(first)return first;
      }
      // A section can suppress first-line indentation without changing the
      // paragraph's markup. Preserve its measured starting column while the
      // word is extended, including when the caret is on a wrapped line.
      if(pin?.element===block && paragraph.entry.node && currentNode(block)?.sameMarkup(paragraph.entry.node))return pinnedReference();
      if(block.matches('p') && !composing && old && paragraph.entry.node && paragraph.stops?.has(0) &&
         currentNode(block)?.sameMarkup(paragraph.entry.node) && ['start','left','justify'].includes(getComputedStyle(block).textAlign))
        return {offset:0,stop:paragraph.stops.get(0)};
      if(matches(paragraph,block) && !paragraph.stops?.size && paragraph.rows[0]){
        const row=paragraph.rows[0],box=canvas(row.page)?.getBoundingClientRect();
        if(block.matches('p') && box?.height)return paragraphReference(block,row.page,box,scale,row.baseline*box.height);
      }
      const body=bodyReference(block,scale);if(body)return body;
      if(pin)return pinnedReference();
      // Anchor the common prefix nearest the edit, including wrapped lines.
      let i=0,limit=Math.min(offset??0,live.length,old?.length??0);
      while(i<limit&&old[i]===live[i])i++;
      while(i>0&&!paragraph.stops?.has(i))i--;
      const first=paragraph.rows[0];
      return {offset:i,stop:paragraph.stops?.get(i)??{row:first,x:first.left,y:first.baseline}};
    }
    const first=firstHeadingReference(scale)??bodyReference(block,scale);
    if(first)return first;
    if(pin)return pinnedReference();
    // A new paragraph may be several authored lines below the last row the
    // host has confirmed. Unmarked typing placeholders add no line.
    let distance=1;
    for(let prev=block?.previousElementSibling;prev;prev=prev.previousElementSibling){
      const prior=paragraphFor(prev);
      if(prior){
        const last=prior.rows.at(-1),sheet=canvas(last.page)?.getBoundingClientRect();
        if(!sheet?.height)break;
        const lineHeight=parseFloat(getComputedStyle(block).lineHeight)*scale/sheet.height;
        if(!Number.isFinite(lineHeight))break;
        const first=prior.rows[0],x=paragraphStartX(block,prev.matches('p')?first.origin:null,sheet,scale);
        const skip=(afterHeading(prev,block)??0)*scale/sheet.height;
        return {offset:0,stop:{row:last,x,y:last.baseline+lineHeight*distance+skip}};
      }
      if(prev.textContent.trim() || currentNode(prev)?.attrs.blankLine || prev.matches('.math-display,figure,table'))distance++;
    }
    return null;
  }
  function physicalStop(paragraph,offset,scale){
    const forward=paragraph.stops.get(offset);
    if(!forward.upstream)return forward;
    if(clickedBoundary?.element===block && clickedBoundary.offset===offset)
      return clickedBoundary.upstream?forward.upstream:forward;
    const point=boundary(block,offset,scale,true);
    function distance(stop){
      const sheet=canvas(stop.row.page)?.getBoundingClientRect();
      if(!sheet)return Infinity;
      return Math.hypot(sheet.left+stop.x*sheet.width-point.x,sheet.top+stop.y*sheet.height-point.y);
    }
    return distance(forward.upstream)<distance(forward)?forward.upstream:forward;
  }
  function pinnedReference(){
    // A new paragraph can be laid out before the first Han commit turns on
    // ctex. Keep its column and apply the live first-line indent, even if the
    // source snapshot that changed the font arrived between two keystrokes.
    const box=canvas(pin.page)?.getBoundingClientRect();
    const x=pin.offset===0?paragraphStartX(block,pin.column,box,page.currentCSSZoom||1):null;
    return {offset:pin.offset,stop:{row:{page:pin.page},x:x??pin.x,y:pin.y},pinned:true};
  }
  function storePin(element,offset,point,canvasRect){
    if(!canvasRect?.height||!canvasRect.width)return;
    pin={element,offset,page:number,x:(point.x-canvasRect.left)/canvasRect.width,y:(point.y-canvasRect.top)/canvasRect.height};
    if(offset===0){
      const indent=paragraphStartX(element,0,canvasRect,page.currentCSSZoom||1);
      if(indent!==null)pin.column=pin.x-indent;
    }
  }
  function paragraphStartX(element,column,box,scale){
    if(!Number.isFinite(column) || !box?.width || !element?.matches('p'))return null;
    const style=getComputedStyle(element);
    if(!['left','start','justify'].includes(style.textAlign) || style.direction==='rtl')return null;
    return column+(parseFloat(style.textIndent)||0)*scale/box.width;
  }
  function pinCurrent(){
    if(!block || pin?.element===block)return;
    const scale=page.currentCSSZoom||1,offset=selectionOffset(block)??0;
    const paragraph=paragraphFor(block);
    let start=0;
    const row=paragraph?.stops?.has(offset)?physicalStop(paragraph,offset,scale).row:null;
    if(row){
      for(const [at,stop] of paragraph.stops)if(stop.row===row){start=at;break;}
    }
    const box=canvas()?.getBoundingClientRect();
    const point=boundary(block,start,scale);
    if(row && box && matches(paragraph,block)){
      const stop=paragraph.stops.get(start);
      const at=stop.row===row?stop:stop.upstream;
      if(at){point.x=box.left+at.x*box.width;point.y=box.top+at.y*box.height;}
    }
    storePin(block,start,point,box);
  }
  function measureTypographyChange(){
    // The first Chinese commit can change baselines throughout a formerly
    // Latin article. Measure the preceding lines once on either side of
    // that font change. Keep the edited line at its new paper coordinate
    // and preserve its viewport position during that document-wide reflow.
    if(!document.body.classList.contains('native-tex-rich-edit') || !block?.matches('p') || !block.isConnected)return;
    const first=block.parentElement.firstElementChild;
    if(first===block || !first?.matches('p') || !first.textContent)return;
    const scale=page.currentCSSZoom||1;
    const separation=()=>boundary(block,0,scale).y-boundary(first,0,scale).y;
    pinCurrent();
    const saved=pin,box=canvas()?.getBoundingClientRect(),before=separation();
    if(!saved || !box?.height)return;
    return ()=>{
      if(pin!==saved || !block.isConnected)return;
      const delta=separation()-before;
      if(Math.abs(delta)<.01)return;
      saved.y+=delta/box.height;
      panel.scrollTop+=delta;
    };
  }
  let liveMathBlocks=[];
  function formulaBlocks(active){
    if(!active || active.parentElement!==editor)return [];
    const displays=active.matches('.math-display')?[active]:
      [active.previousElementSibling,active.nextElementSibling].filter(el=>el?.matches('.math-display'));
    if(!displays.length)return active.matches('p') && active.querySelector('math-field')?[active]:[];
    const group=new Set([active,...displays]);
    for(const display of displays)
      for(const neighbour of [display.previousElementSibling,display.nextElementSibling])
        if(neighbour?.matches('p'))group.add(neighbour);
    return [...group];
  }
  function position(){
    if(block&&!editor.contains(block)){hideRemovedInk();block=selectedBlock();anchor=null;pin=null;}
    const scale=page.currentCSSZoom||page.getBoundingClientRect().width/page.offsetWidth;
    if(!Number.isFinite(scale)||scale<=0)return;
    const paragraph=paragraphFor(block);
    let reference=block&&referenceFor(paragraph,scale);
    if(reference && !reference.pinned && sheetFor(reference.stop.row.page)?.dataset.paintRevision!==String(revision))
      reference=pin?pinnedReference():null;
    if(reference)number=reference.stop.row.page;
    const current=canvas(),sheet=page.querySelector('.document-sheets')?.children[number-1]??page;
    if(!current)return;
    const box=current.getBoundingClientRect();
    const paper=sheet.getBoundingClientRect();
    let shiftX=box.left-paper.left,shiftY=box.top-paper.top;
    const group=formulaBlocks(block);
    const sameGroup=group.length>0 && group.length===liveMathBlocks.length && group.every(el=>liveMathBlocks.includes(el));
    liveMathBlocks=group;
    main.classList.toggle('native-formula-edit',group.length>0);
    const bounds=block?.getBoundingClientRect();
    const shown=group.length?group.map(el=>el.getBoundingClientRect()):[bounds];
    let target=reference?.stop,point;
    if(target && bounds){
      point=reference.point??boundary(block,reference.offset,scale,reference.exact);
      if(reference.exact)pin=null;
      if(Number.isFinite(target.x))shiftX=box.left+target.x*box.width-point.x;
      shiftY=box.top+target.y*box.height-point.y;
    }else if(bounds && anchor?.block?.isConnected){
      const point=textBoundary(anchor.block,0);
      if(point && Number.isFinite(anchor.x))shiftX=box.left+anchor.x*box.width-point.x;
      shiftY=box.top+anchor.y*box.height-(point?.top??anchor.block.getBoundingClientRect().top);
    }
    // Invert the *applied* CSS translation, not successive measurement
    // deltas. Scrolling, zoom changes and re-entering a page are idempotent.
    // Hold the group's horizontal origin while its live formula changes height.
    if(sameGroup){
      shiftX=0;
      if(!target)shiftY=0;
    }
    const applied=getComputedStyle(page).translate.split(' ').map(parseFloat);
    const x=(Number.isFinite(applied[0])?applied[0]:0)+shiftX/scale;
    const y=(Number.isFinite(applied[1])?applied[1]:0)+shiftY/scale;
    const shift=x.toFixed(4)+'px '+y.toFixed(4)+'px';
    if(page.style.getPropertyValue('--native-edit-shift')!==shift)page.style.setProperty('--native-edit-shift',shift);
    if(!bounds)return;
    const viewport=panel.getBoundingClientRect(),host=main.getBoundingClientRect();
    // A paragraph may span two native sheets. A one-sheet clip used to cut
    // off the parts of that live paragraph above or below the caret's page.
    // A display and the prose it split share one mounted editing surface.
    // Keep their ink and click targets together until the user leaves it.

    const top=Math.max(Math.min(...shown.map(r=>r.top))+shiftY-1,viewport.top);
    const bottom=Math.min(Math.max(...shown.map(r=>r.bottom))+shiftY+1,viewport.bottom);
    const gutter=block.matches('h1,h2,h3')?32*scale:
      block.matches(':is(li,dd) > p:first-child') && (!paragraph || paragraph.rows[0].markerLeft!==undefined)?
        parseFloat(getComputedStyle(block.closest('ul,ol,dl')).paddingLeft)*scale:2;
    const left=Math.max(bounds.left+shiftX-gutter,box.left,viewport.left),right=Math.min(bounds.right+shiftX+2,box.right,viewport.left+panel.clientWidth);
    main.style.setProperty('--native-edit-clip','inset('+(top-host.top)+'px '+(host.right-right)+'px '+(host.bottom-bottom)+'px '+(left-host.left)+'px)');
    if(reference?.exact && !group.length){
      hideLiveMarks(null);
      mask(null);confirmedCaret(target,paragraph,parseFloat(getComputedStyle(block).lineHeight)*scale||16,point.rise);
    }else{hideLiveMarks(paragraph);clearExact();mask(paragraph??null);}
  }
  // A paragraph leaving the editing plane remains visible until the page
  // that contains its replacement has actually been painted.
  const pendingRows=new Map(),draftTargets=new WeakMap();
  const draftClusters=new Intl.Segmenter(undefined,{granularity:'grapheme'});
  function discard(element){
    const pending=pendingRows.get(element);
    if(!pending)return;
    for(const item of [...pending.ink,...pending.masks])item.remove();
    pendingRows.delete(element);
  }
  function painted(paragraph){
    return paragraph?.rows.every(row=>sheetFor(row.page)?.dataset.paintRevision===String(revision));
  }
  function currentNode(element){
    const view=editor.editor?.view;
    if(!view || !editor.contains(element))return null;
    const table=tableFor(element),cell=table?.querySelector('td p,th p');
    if(cell){
      const inside=view.state.doc.resolve(view.posAtDOM(cell,0));
      for(let d=inside.depth;d>0;d--)if(inside.node(d).type.name==='table')return inside.node(d);
    }
    const pos=view.posAtDOM(element,0);
    if(pos<0)return null;
    // An atom has no editable interior. posAtDOM(atom,0) can resolve to
    // its parent's content rather than to the displayed equation itself.
    if(view.nodeDOM(pos)===element)return view.state.doc.nodeAt(pos);
    return view.state.doc.resolve(pos).parent;
  }
  function matches(paragraph,element){
    if(!paragraph || !editor.contains(element))return false;
    if(!paragraph.entry.node)return paragraph.entry.text===editingText(element);
    const node=currentNode(element);
    return Boolean(node && paragraph.entry.node.eq(node));
  }
  function formulaNeighbour(element){
    return element.matches('.math-display') || element.matches('p') &&
      (element.querySelector('math-field') || element.previousElementSibling?.matches('.math-display') ||
       element.nextElementSibling?.matches('.math-display'));
  }
  function hasReplacementInk(owner,element){
    if(!painted(owner) || !matches(owner,element))return false;
    // A source span can already describe the left half while its TeX row
    // still paints the whole pre-split paragraph.
    return owner.entry.text===null || Boolean(owner.stops) ||
      (paintedDocument===editor.editor?.state.doc && owner.entry.hasLabel===undefined && !formulaNeighbour(element));
  }
  function settlePending(){
    if(paintedDocument && paintedDocument===editor.editor?.state.doc){
      for(const [old,covers] of removedInk){
        if(old.rows.every(row=>!sheetFor(row.page) || sheetFor(row.page).dataset.paintRevision===String(revision))){
          for(const cover of covers)cover.remove();
          removedInk.delete(old);
        }
      }
    }
    for(const [element,pending] of pendingRows){
      const paragraph=paragraphFor(element);
      const fullyPainted=paintedDocument && paintedDocument===editor.editor?.state.doc &&
        [...pending.pages].every(n=>{
          const sheet=sheetFor(n);
          return !sheet || sheet.dataset.paintRevision===String(revision);
        });
      if(!element.isConnected && pending.owner && !mountedElement(pending.owner.entry)?.isConnected && !removedInk.has(pending.owner))
        removedInk.set(pending.owner,pending.masks.splice(0));
      // A full page can confirm ordinary prose grouped into a single TeX
      // span even when that span has no one-to-one editor caret map.
      const fullReplacement=fullyPainted && paragraph?.entry.hasLabel===undefined && !formulaNeighbour(element);
      if(!element.isConnected || hasReplacementInk(paragraph,element) || fullReplacement){
        discard(element);
      }else if(pending.owner!==paragraph || pending.stamp!==revision){
        for(const mask of pending.masks)mask.remove();
        pending.masks=coverRows(paragraph,undefined,element.matches(':is(li,dd) > p:first-child'));
        for(const row of paragraph?.rows??[])pending.pages.add(row.page);
        pending.owner=paragraph;pending.stamp=revision;
      }
    }
  }
  function retainText(previous){
    if(!previous?.isConnected || !previous.matches('p,h1,h2,h3,h4,h5,h6,pre,figcaption,.math-display,.tableWrapper,table'))return;
    const owner=paragraphFor(previous);
    if(hasReplacementInk(owner,previous)){discard(previous);return;}
    for(const field of previous.querySelectorAll('math-field'))field.flushPendingLayout?.();
    const bounds=previous.getBoundingClientRect();
    const sheets=pages.querySelectorAll('[data-native-page],[data-pdf-page]');
    let lo=0,hi=sheets.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(sheets[mid].getBoundingClientRect().bottom<bounds.top)lo=mid+1;else hi=mid;
    }
    const visible=[];
    for(let i=lo;i<sheets.length;i++){
      const element=sheets[i];
      const box=element.querySelector('canvas')?.getBoundingClientRect();
      if(!box?.width)continue;
      if(box.top>bounds.bottom)break;
      if(box.bottom>=bounds.top)visible.push({element,box});
    }
    if(!visible.length && canvas())visible.push({element:sheetFor(number),box:canvas().getBoundingClientRect()});
    const node=currentNode(previous),scale=page.currentCSSZoom||1;
    const reference=tableFor(previous)?null:previous.matches('.math-display')?displayReference(owner,scale,previous):
      firstHeadingReference(scale,previous)??bodyReference(previous,scale);
    const target=reference?.stop,surface=target && canvas(target.row.page)?.getBoundingClientRect();
    let delta=0;
    if(surface?.height)delta=surface.top+target.y*surface.height-boundary(previous,0,scale).y;
    const y=boundary(previous,node?.content.size??0,scale).y+delta;
    const last=visible.find(({box})=>y>=box.top && y<=box.bottom)??visible.at(-1);
    const end=last?.box.height?{page:Number(last.element.dataset.nativePage??last.element.dataset.pdfPage),y:(y-last.box.top)/last.box.height}:null;
    const listStart=previous.matches(':is(li,dd) > p:first-child');
    const ink=snapshotDraft(previous,visible,metrics,delta,draftTargets,listStart);
    discard(previous);
    if(ink.length || owner){
      const sheetNumbers=new Set(owner?.rows.map(r=>r.page));
      for(const item of ink)sheetNumbers.add(Number(item.parentElement.dataset.nativePage??item.parentElement.dataset.pdfPage));
      pendingRows.set(previous,{ink,masks:coverRows(owner,undefined,listStart),pages:sheetNumbers,owner,stamp:revision,end});
    }
  }
  function update(){
    if(!document.body.classList.contains('native-tex-rich-edit'))return;
    const next=selectedBlock();
    if(next && block!==next){
      const previous=block,adjacent=previous?.nextElementSibling===next;
      const previousParagraph=paragraphFor(previous);
      hideRemovedInk();
      if(previous?.isConnected)retainText(previous);
      discard(next);
      if(!adjacent)anchor=null;
      block=next;pin=null;
      if(adjacent && !paragraphFor(next)){
        const scale=page.currentCSSZoom||1;
        const point=boundary(next,0,scale);
        const last=previousParagraph?.rows.at(-1);
        if(last)number=last.page;
        const box=canvas()?.getBoundingClientRect();
        if(!box?.height){position();return;}
        const headingSkip=afterHeading(previous,next);
        if(next.matches('p') && (previous.matches('p') || headingSkip!==null)){
          // An explicit empty paragraph still occupies a line while its native
          // position is pending. Imported whitespace alone remains a separator.
          const offset=previous.textContent.length;
          const end=boundary(previous,offset,scale);
          const baseline=last && matches(previousParagraph,previous) ? box.top+last.baseline*box.height : end.y;
          const style=getComputedStyle(next),line=parseFloat(style.lineHeight);
          if(!previous.querySelector('math-field,img') && Number.isFinite(line)){
            const occupiesLine=offset || currentNode(previous)?.attrs.blankLine || headingSkip!==null;
            const advance=occupiesLine ? line+(headingSkip??0)+(parseFloat(style.marginTop)||0) : 0;
            point.y=baseline+advance*scale;
          }
        }
        storePin(next,0,point,box);
        if(pin && next.matches('p')){
          // The page was translated to edit the previous block. The new
          // paragraph's column is relative to its sheet, not that translation.
          const richSheet=page.querySelector('.document-sheets')?.children[number-1]??page;
          const paper=richSheet.getBoundingClientRect(),style=getComputedStyle(next);
          const column=last && previous.matches('p') ? previousParagraph.rows[0].origin :
            (next.getBoundingClientRect().left-paper.left+(parseFloat(style.paddingLeft)||0)*scale)/box.width;
          if(paragraphStartX(next,column,box,scale)!==null)pin.column=column;
        }
      }
    }
    position();
    paintRange();
  }
  function followCaret(){
    if(!document.body.classList.contains('native-tex-rich-edit')||!editor.contains(document.activeElement))return;
    const selection=document.getSelection();
    if(!selection?.rangeCount||!editor.contains(selection.focusNode))return;
    const range=selection.getRangeAt(0).cloneRange();
    range.collapse(selection.focusNode===range.startContainer&&selection.focusOffset===range.startOffset);
    const caret=range.getBoundingClientRect();
    if(!caret.height)return;
    const sheets=page.querySelector('.document-sheets')?.children;
    const y=(caret.top+caret.bottom)/2;
    let low=0,high=(sheets?.length??0)-1,index=-1;
    while(low<=high){
      const middle=(low+high)>>>1,rect=sheets[middle].getBoundingClientRect();
      if(y<rect.top)high=middle-1;
      else if(y>rect.bottom)low=middle+1;
      else {index=middle;break;}
    }
    if(!pin && !paragraphFor(block) && index>=0 && index+1!==number && sheetFor(index+1)){
      number=index+1;anchor=null;position();
    }
    const rect=range.getBoundingClientRect(),view=panel.getBoundingClientRect();
    const top=view.top+(parseFloat(getComputedStyle(panel).scrollPaddingTop)||0)+8;
    if(rect.bottom>view.bottom-8)panel.scrollTop+=rect.bottom-view.bottom+8;
    else if(rect.top<top)panel.scrollTop+=rect.top-top;
  }
  function schedule(){
    if(frame||!document.body.classList.contains('native-tex-rich-edit'))return;
    frame=requestAnimationFrame(()=>{frame=0;update();});
  }
  // The editor lives outside the scrolling canvas. Scroll events already
  // run before paint; deferring its translation leaves the live line and
  // its paragraph mark at the old viewport coordinate for a frame.
  panel.addEventListener('scroll',()=>{
    if(document.body.classList.contains('native-tex-rich-edit'))position();
  },{passive:true});
  window.addEventListener('resize',schedule);
  window.addEventListener('lineae-layout',update);
  document.fonts?.addEventListener('loadingdone',update);
  document.addEventListener('selectionchange',schedule);
  page.addEventListener('focusin',schedule);
  // MathLive replaces the shaped boxes in its shadow tree after the input
  // transaction. Align that ink before it is presented, including for a
  // fraction that just grew taller or the very first display on a blank page.
  page.addEventListener('lineae-math-position',event=>{
    if(block?.contains(event.target) || event.target.contains(document.activeElement))update();
  });
  function beginDraft(){
    if(!document.body.classList.contains('native-tex-rich-edit'))return;
    // Consecutive inputs may arrive before selectionchange's animation
    // frame. Capture the block being left before the next edit mutates it.
    if(selectedBlock()!==block)update();
    pinCurrent();
    clickedBoundary=null;
    clearExact();mask(paragraphFor(block)??null);
  }
  let browserMovedCaret=false;
  function readBrowserCaret(){
    if(!browserMovedCaret)return;
    browserMovedCaret=false;
    const view=editor.editor?.view,dom=editor.ownerDocument.getSelection();
    if(!selectOffset||!dom?.rangeCount||!view||composing||view.composing||document.activeElement!==editor||
       !editor.contains(dom.anchorNode)||!editor.contains(dom.focusNode))return;
    const anchor=view.posAtDOM(dom.anchorNode,dom.anchorOffset),head=view.posAtDOM(dom.focusNode,dom.focusOffset);
    const previous=view.state.selection;
    if(head<0||anchor<0||(previous.head===head&&previous.anchor===anchor)||(!dom.isCollapsed&&previous.anchor!==anchor))return;
    const at=view.state.doc.resolve(head);
    if(at.depth&&at.parent.isTextblock)selectOffset(view.nodeDOM(at.before()),at.parentOffset,!dom.isCollapsed);
  }
  page.addEventListener('beforeinput',()=>{readBrowserCaret();beginDraft();},true);
  page.addEventListener('keydown',event=>{
    if(event.isComposing || composing || event.keyCode===229)return;
    readBrowserCaret();
    if(['Enter','Backspace','Delete'].includes(event.key))beginDraft();
    if(event.target===editor && (event.ctrlKey||event.metaKey) && !event.altKey &&
        (event.key==='Home'||event.key==='End') && selectOffset && document.body.classList.contains('native-tex-rich-edit')){
      // Only the active paragraph paints on the DOM plane. The browser's
      // document edge can therefore be the start/end of that one paragraph.
      const view=editor.editor.view,{doc,selection}=view.state;
      const edge=event.key==='Home'?selection.constructor.atStart(doc):selection.constructor.atEnd(doc);
      const head=edge.$head;
      if(head.depth&&head.parent.isTextblock && selectOffset(view.nodeDOM(head.before()),head.parentOffset,event.shiftKey)){
        event.preventDefault();event.stopPropagation();update();return;
      }
    }
    // Empty TeX paragraphs have no native line. Moving across their model
    // boundary must work even when Chromium sees both as one painted line.
    if((event.key==='ArrowLeft'||event.key==='ArrowRight')&&!event.defaultPrevented&&!event.ctrlKey&&
        !event.altKey&&!event.metaKey&&event.target===editor&&selectOffset&&document.body.classList.contains('native-tex-rich-edit')){
      const view=editor.editor.view,{selection,doc}=view.state,head=selection.$head;
      if(!view.composing&&head.depth===1&&head.parent.isTextblock&&(selection.empty||event.shiftKey)){
        const element=view.nodeDOM(head.before());
        const forward=(event.key==='ArrowRight')!==(element?.nodeType===1&&getComputedStyle(element).direction==='rtl');
        if(head.parentOffset===(forward?head.parent.content.size:0)){
          const i=head.index(0)+(forward?1:-1);
          const node=doc.maybeChild(i);
          if(node&&['paragraph','heading'].includes(node.type.name)){
            const target=forward?head.after():head.before()-node.nodeSize;
            if(selectOffset(view.nodeDOM(target),forward?0:node.content.size,event.shiftKey)){
              event.preventDefault();event.stopPropagation();update();return;
            }
          }
        }
      }
      // The browser handles visual movement inside shaped/bidi text. Its
      // DOM selection is updated before keyup, but selectionchange can land
      // after the next native frame or key. Publish the actual DOM endpoint.
      browserMovedCaret=true;
    }
    if((event.key!=='Home' && event.key!=='End') || event.defaultPrevented || event.ctrlKey || event.altKey ||
        event.metaKey || event.target!==editor || !selectOffset || !document.body.classList.contains('native-tex-rich-edit'))return;
    browserMovedCaret=true;
    const view=editor.editor.view, head=view.state.selection.$head;
    const element=selectedBlock(), paragraph=paragraphFor(element);
    if(view.composing || !paragraph?.stops?.has(head.parentOffset) || !matches(paragraph,element))return;
    if(element!==block)update();
    const scale=page.currentCSSZoom||1;
    const {row}=physicalStop(paragraph,head.parentOffset,scale);
    if(sheetFor(row.page)?.dataset.paintRevision!==String(revision))return;
    const edge=paragraphLineEdge(paragraph.stops,row,event.key==='End');
    if(edge && selectOffset(element,edge.offset,event.shiftKey)){
      clickedBoundary={element,...edge};
      event.preventDefault();
      event.stopPropagation();
      schedule();
    }
  },true);
  page.addEventListener('compositionstart',()=>{composing=true;beginDraft();},true);
  page.addEventListener('compositionend',()=>{composing=false;schedule();},true);
  page.addEventListener('focusout',event=>{
    if(composing&&event.relatedTarget&&!page.contains(event.relatedTarget)){composing=false;schedule();}
  });
  page.addEventListener('input',schedule);
  editor.editor?.on('transaction',({transaction})=>{
    if(!transaction.docChanged || !document.body.classList.contains('native-tex-rich-edit'))return;
    // A paste, undo or paragraph split can change more than the selection's
    // destination. Process all affected blocks before the next key or paint.
    const view=editor.editor.view,next=selectedBlock();
    for(const pos of changedTextblocks(transaction).keys()){
      const element=editingBlock(view.nodeDOM(pos));
      if(element && element!==next && element!==block)retainText(element);
    }
    if(next && (next!==block || main.classList.contains('native-ink-confirmed')))update();else schedule();
  });
  let followFrame=0;
  page.addEventListener('keyup',()=>{
    readBrowserCaret();
    if(!followFrame)followFrame=requestAnimationFrame(()=>{followFrame=0;followCaret();});
  });
  function draftHit(sheet,x,y){
    const inside=r=>r.width>0 && r.height>0 && x>=r.left && x<=r.right && y>=r.top && y<=r.bottom;
    const range=document.createRange(),view=editor.editor.view;
    let trailing=null;
    // Pending ink is intentionally inert. Route a click through its recorded
    // source only while the same field or text slice is still mounted.
    for(const [element,pending] of pendingRows){
      if(!element.matches('p,h1,h2,h3,h4,h5,h6,pre,.math-display'))continue;
      for(const group of pending.ink){
        if(group.parentElement!==sheet || !editor.contains(element))continue;
        for(const ink of group.children){
          const target=draftTargets.get(ink),box=ink.getBoundingClientRect();
          if(!target)continue;
          if(target.field){
            if(inside(box) && element.contains(target.field) && target.field.value===target.latex)
              return {element,field:target.field,x:(x-box.left)/box.width,y:(y-box.top)/box.height};
            continue;
          }
          const {source,start}=target,copy=ink.firstChild;
          if(!source || !element.contains(source) || copy?.nodeType!==Node.TEXT_NODE ||
             source.data.slice(start,start+copy.length)!==copy.data)continue;
          // CJK layout decorations can have zero line-height while their
          // shaped glyphs remain visible outside the containing span.
          range.selectNodeContents(copy);
          const line=range.getBoundingClientRect();
          const at=view.posAtDOM(element,0);
          if(line.height && y>=line.top && y<=line.bottom && x>line.right &&
             (!trailing || line.right>trailing.right)){
            const pos=view.posAtDOM(source,start+copy.length);
            trailing={element,offset:pos-at,right:line.right,upstream:true};
          }
          if(!inside(line))continue;
          for(const {index,segment} of draftClusters.segment(copy.data)){
            range.setStart(copy,index);range.setEnd(copy,index+segment.length);
            const rect=range.getBoundingClientRect();
            if(!inside(rect))continue;
            const right=x>=rect.left+rect.width/2;
            const end=getComputedStyle(ink).direction==='rtl'?!right:right;
            const pos=view.posAtDOM(source,start+index+(end?segment.length:0));
            if(view.state.doc.resolve(pos).parent.isTextblock)return {element,offset:pos-at};
          }
        }
      }
    }
    return trailing;
  }
  function liveLineEnd(x,y){
    if(!block?.matches('p,h1,h2,h3,h4,h5,h6,pre') || !editor.contains(block) ||
       main.classList.contains('native-ink-confirmed') || tableFor(block))return null;
    return visualLineEnd(editor.editor.view,block,x,y);
  }
  function verifiedHit(pageNumber,x,y){
    if(sheetFor(pageNumber)?.dataset.paintRevision!==String(revision))return null;
    const hit=paragraphHit(layout,pageNumber,x,y);
    if(!hit)return null;
    const owner=layout.byElement.get(hit.element),element=mountedElement(owner.entry);
    if(!element?.isConnected)return null;
    if(hit.table || hit.wholeBlockEnd)return matches(owner,element)?{...hit,element}:null;
    if(editingText(element)===hit.text)return {...hit,element};
    // The still-painted paragraph can have become two live halves around
    // an inserted display. Prove the surviving inline contents and their
    // mapped owner before using an offset from that older frame.
    const view=editor.editor?.view, old=owner.entry.node;
    const pos=positions?.owns(layout)?positions.position(owner):null;
    if(!Number.isInteger(pos)||old?.type.name!=='paragraph'||old.textContent!==hit.text)return null;
    const left=view.state.doc.nodeAt(pos);
    if(!left?.sameMarkup(old))return null;
    const mathAt=pos+left.nodeSize,math=view.state.doc.nodeAt(mathAt);
    if(math?.type.name!=='mathBlock')return null;
    const rightAt=mathAt+math.nodeSize,right=view.state.doc.nodeAt(rightAt);
    if(!right?.sameMarkup(old)||!old.content.cut(0,left.content.size).eq(left.content))return null;
    const onLeft=hit.offset<=left.content.size;
    if(!onLeft && !old.content.cut(left.content.size).eq(right.content))return null;
    const live=onLeft?left:right,offset=onLeft?hit.offset:hit.offset-left.content.size;
    if(offset<0||offset>live.content.size)return null;
    return {...hit,element:view.nodeDOM(onLeft?pos:rightAt),text:live.textContent,offset};
  }
  // A mixed line has no prose-only caret stops. Match the actual printed
  // glyphs to the mounted field and text runs before addressing either one.
  function mixedGlyphHit(pageNumber,x,y){
    if(sheetFor(pageNumber)?.dataset.paintRevision!==String(revision))return null;
    const hits=(layout?.byPage.get(pageNumber)??[]).filter(({paragraph,row})=>
      (paragraph.entry.text===null || !paragraph.stops) && y>=row.top && y<=row.bottom && x>=row.left && x<=row.right);
    if(hits.length!==1)return null;
    const {paragraph,row}=hits[0],element=mountedElement(paragraph.entry);
    if(!element || !matches(paragraph,element))return null;
    const glyph=row.glyphs.find(g=>x>=g.left && x<=g.right);
    if(!glyph)return null;
    const normalize=s=>s.normalize('NFKC').replace(/[\s\u200b\u2060\ufeff]/gu,'');
    const records=[];
    const add=(text,target)=>{
      for(const char of normalize(text))records.push({char,...target});
    };
    const fields=[...element.querySelectorAll('math-field')];
    function addField(field){
      const base=field?.shadowRoot?.querySelector('.ML__base');
      if(!base)return;
      const walker=document.createTreeWalker(base,NodeFilter.SHOW_TEXT);
      for(let text; (text=walker.nextNode());){
        let offset=0;
        for(const char of text.data){
          add(char,{field,text,offset,end:offset+char.length});
          offset+=char.length;
        }
      }
    }
    const node=paragraph.entry.node;
    const literal=edges(paragraph);
    if(literal){
      const edge=literal.hits.get(glyph);
      const fraction=(x-glyph.left)/(glyph.right-glyph.left);
      return edge && Number.isFinite(fraction)?{...edge,element,fraction}:null;
    }
    if(node.type.name==='mathBlock')addField(fields.shift());
    else if(node.isTextblock && node.content.content.every(n=>n.isText||n.type.name==='math')){
      node.forEach((child,start)=>{
        if(!child.isText){addField(fields.shift());return;}
        for(const char of child.text){
          add(char,{offset:start,end:start+char.length});
          start+=char.length;
        }
      });
    }else return null;
    // A display split may leave the old suffix on the page. Limit this
    // exception to glyphs inside the proved, still-mounted left paragraph.
    const allowSuffix=node.isTextblock && paragraph.entry.text!==null &&
      element.nextElementSibling?.matches('.math-display');
    const offset=printedGlyphOffset(paragraph.rows,glyph,records.map(r=>r.char),normalize,allowSuffix);
    const fraction=(x-glyph.left)/(glyph.right-glyph.left);
    if(offset===null || !Number.isFinite(fraction))return null;
    const record=records[offset];
    return {...record,element,fraction};
  }
  main.addEventListener('pointerdown',event=>{
    if(!block || event.button!==0 || !document.body.classList.contains('native-tex-rich-edit'))return;
    if(tableFor(block)?.contains(event.target))return;
    if(block.contains(event.target)&&!block.textContent.trim())return;
    // The transparent editing host can still receive pointer events.
    // Do not let an invisible Raw label steal a click on a confirmed glyph.
    if(main.classList.contains('native-ink-confirmed') && panel.dataset.luaSurface==='render-first'){
      const rect=canvas()?.getBoundingClientRect();
      if(rect?.width && rect.height){
        const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
        const hit=mixedGlyphHit(number,x,y);
        if(hit && !hit.field && selectOffset?.(hit.element,hit.fraction<.5?hit.offset:hit.end,event.shiftKey)){
          update();event.preventDefault();event.stopPropagation();return;
        }
        const owner=paragraphFor(block);
        if(owner && edges(owner) && owner.rows.some(row=>row.page===number && y>=row.top && y<=row.bottom && x>=row.left && x<=row.right)){
          event.preventDefault();event.stopPropagation();return;
        }
      }
    }
    if(event.target.closest('math-field,button,input,img,[contenteditable=false]'))return;
    const end=liveLineEnd(event.clientX,event.clientY);
    if(end && selectOffset?.(end.element,end.offset,event.shiftKey)){
      clickedBoundary=end;update();event.preventDefault();event.stopPropagation();return;
    }
    const range=document.createRange();
    const clickedBlock=event.target.closest('p,.math-display');
    range.selectNodeContents(liveMathBlocks.includes(clickedBlock)?clickedBlock:block);
    if([...range.getClientRects()].some(r=>event.clientX>=r.left-2 && event.clientX<=r.right+2 &&
      event.clientY>=r.top-2 && event.clientY<=r.bottom+2))return;
    // Restoring Document from Split may focus the editor before the click.
    // Its paragraph box can cover confirmed paper beyond its DOM text range.
    // Route that down event to the paper glyph now: removing the target first
    // makes the browser send the eventual click to a common ancestor.
    const sheet=canvas(),box=sheet?.getBoundingClientRect();
    if(box?.width&&box.height){
      const hit=verifiedHit(number,(event.clientX-box.left)/box.width,(event.clientY-box.top)/box.height);
      if(hit&&!hit.table&&selectOffset?.(hit.element,hit.offset,event.shiftKey)){
        clickedBoundary=hit;update();event.preventDefault();event.stopPropagation();return;
      }
    }
    event.preventDefault();event.stopPropagation();
    panel.dispatchEvent(new Event('lineae-native-paper-blank'));
  },true);
  main.addEventListener('wheel',event=>{
    if(!document.body.classList.contains('native-tex-rich-edit')||event.ctrlKey||event.metaKey)return;
    event.preventDefault();
    const unit=event.deltaMode===1?16:event.deltaMode===2?panel.clientHeight:1;
    panel.scrollBy(event.deltaX*unit,event.deltaY*unit);
  },{passive:false});
  return {
    begin(pageNumber){
      number=pageNumber||1;block=null;anchor=null;pin=null;
      document.body.classList.add('native-tex-rich-edit');
      position();
    },
    reveal(target,y,x,hit=null){
      block=editingBlock(target??selectedBlock()??editor.firstElementChild);
      discard(block);pin=null;clickedBoundary=hit;
      anchor=Number.isFinite(y)?{block,y,x}:null;
      position();schedule();
    },
    present(next,stamp,doc=null,complete=true){
      layout=next;revision=stamp;paintedDocument=complete?doc:null;
      positions?.bind(layout,doc);
      markedParagraphs=Array.from(layout?.byPosition.values()??[]).filter(({entry})=>
        entry.node?.type.name==='paragraph' && (entry.text || entry.node.attrs.blankLine || entry.hasLabel));
      paintParagraphMarks();
      settlePending();
      if(document.body.classList.contains('native-tex-rich-edit'))update();
    },
    painted(){paintParagraphMarks();settlePending();update();},
    hit:verifiedHit,draftHit,liveLineEnd,
    retainActive(){if(block)retainText(block);},
    mixedGlyphHit,
    focusCell(hit){
      const table=tableFor(hit.element),box=canvas(hit.row.page)?.getBoundingClientRect();
      if(!table||!box)return false;
      const point=cellPoint(table,hit,box);
      if(!point)return false;
      const view=editor.editor.view,found=view.posAtCoords({left:point.left,top:point.top});
      if(found){
        const head=view.state.doc.resolve(found.pos),element=head.depth&&view.nodeDOM(head.before());
        if(head.parent.isTextblock && element && point.cell.contains(element))return selectOffset(element,head.parentOffset);
      }
      const first=point.cell.querySelector('p');
      return first && selectOffset(first,0);
    },
    update:schedule,measureTypographyChange,
    clear(retain=false){
      hideLiveMarks(null);
      browserMovedCaret=false;
      liveMathBlocks=[];main.classList.remove('native-formula-edit');
      if(retain)retainText(block);
      else for(const element of pendingRows.keys())discard(element);
      cancelAnimationFrame(followFrame);followFrame=0;
      cancelAnimationFrame(frame);frame=0;anchor=null;pin=null;block=null;composing=false;clearExact();mask(null);
      clearRange();
      if(!retain)clearRemovedInk();
      main.style.removeProperty('--native-edit-clip');page.style.removeProperty('--native-edit-shift');
      document.body.classList.remove('native-tex-rich-edit');
    }
  };
}
