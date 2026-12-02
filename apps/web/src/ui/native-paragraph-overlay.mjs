import {blinkCaret} from '../editor/caret-motion.js';
import {paragraphHit,paragraphLineEdge,paragraphRowHit,paragraphSelectionRows} from '../typesetting/rtex/paragraph-geometry.mjs';
import {nativeEditMetrics,textBoundary} from './native-edit-metrics.mjs';
import {snapshotDraft} from './native-draft-ink.mjs';
import {changedTextblocks} from '../editor/changed-textblocks.mjs';
import {markCenter,paragraphEndMarker} from '../editor/paragraph-marks.mjs';

const fontSizeMark=mark=>mark.type.name==='textStyle'&&mark.attrs.fontSize;

// The document model and the IME always own the same mounted editable node.
// The paper owns confirmed pixels. A dirty paragraph temporarily owns its ink
// and masks only its old native rows until both representations match again.
export function nativeParagraphOverlay(editor, panel, pages, framePending, selectOffset, proseGeometry=false) {
  const page=editor.closest('.document-page'),main=page.closest('main');
  const metrics=nativeEditMetrics(editor.ownerDocument);
  let number=1, anchor=null, block=null, frame=0, layout=null, revision=-1, composing=false;
  let pin=null, paintedDocument=null, clickedBoundary=null;
  let proseDocument=null,proseMapping=null,proseInverse=null;
  let waitingForPaper=false,followPastedCaret=false;
  let followProse=false,verticalColumn=null;
  let maskOwner=null, maskPage=0, marker=null, finishMark=null, masks=[];
  const removedInk=new Map();
  const rangeBoxes=[];
  let rangeState=null;
  const sheetFor=n=>pages.querySelector('[data-native-page="'+n+'"],[data-pdf-page="'+n+'"]');
  const canvas=(n=number)=>sheetFor(n)?.querySelector('canvas');
  // A view redraw can replace every paragraph element without a document
  // transaction or a new TeX frame. Positions belong to that exact document.
  function mountedElement(entry) {
    const view=editor.editor?.view;
    return paintedDocument && view?.state.doc===paintedDocument && Number.isInteger(entry.position)
      ? view.nodeDOM(entry.position) : entry.element;
  }
  function paragraphFor(element) {
    const captured=layout?.byElement.get(element);
    const view=editor.editor?.view;
    if(proseMapping && paintedDocument!==view?.state.doc && proseDocument===view?.state.doc &&
       layout && editor.contains(element)){
      const start=view.posAtDOM(element,0);
      const origin=(proseInverse??=proseMapping.invert()).map(start,-1);
      return layout.byPosition.get(origin-1);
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
      if(active?.matches?.('p,h1,h2,h3,h4,h5,h6,.math-display,pre,figcaption'))return active;
    }
    const selection=document.getSelection();
    const target=page.contains(document.activeElement)&&document.activeElement!==editor
      ? document.activeElement : selection?.focusNode;
    const element=target?.nodeType===1?target:target?.parentElement;
    const candidate=element?.closest('p,h1,h2,h3,h4,h5,h6,.math-display,pre,figcaption,[contenteditable=true]');
    return candidate && candidate!==editor && page.contains(candidate)?candidate:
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
  function coverRows(paragraph,onlyPage){
    const covered=[];
    for(const row of paragraph?.rows??[]){
      if(onlyPage && row.page!==onlyPage)continue;
      const sheet=sheetFor(row.page);
      if(!sheet || sheet.dataset.paintRevision!==String(revision))continue;
      const m=document.createElement('span');m.className='native-draft-mask';m.setAttribute('aria-hidden','true');
      const left=Math.min(row.left,row.origin);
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
    maskOwner=paragraph;maskPage=number;masks=coverRows(paragraph);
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
    if(proseGeometry || !layout || !document.body.classList.contains('native-tex-rich-edit'))return;
    function removed(element){
      const owner=layout.byElement.get(element);
      if(owner && !mountedElement(owner.entry)?.isConnected && !removedInk.has(owner)){
        removedInk.set(owner,coverRows(owner));
      }
    }
    for(const record of records)for(const node of record.removedNodes){
      if(node.nodeType!==1 || node.isConnected)continue;
      removed(node);
      for(const element of node.querySelectorAll('p,h1,h2,h3,h4,h5,h6,.math-display'))removed(element);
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
    const nativeActive=proseGeometry || main.classList.contains('native-ink-confirmed');
    if(rangeState?.selection===selection && rangeState.doc===view.state.doc && rangeState.layout===layout &&
       rangeState.block===block && rangeState.nativeActive===nativeActive && rangeBoxes.every(box=>box.isConnected) &&
       ![...rangeState.unpainted].some(n=>sheetFor(n)?.dataset.paintRevision===String(revision)))return;
    clearRange();
    rangeState={selection,doc:view.state.doc,layout,block,nativeActive,unpainted:new Set()};
    view.state.doc.nodesBetween(selection.from,selection.to,(node,pos)=>{
      if(!node.isTextblock && node.type.name!=='mathBlock')return;
      const element=view.nodeDOM(pos);
      if(!element || element===block&&!nativeActive)return false;
      const owner=paragraphFor(element);
      if(proseGeometry ? prosePlacement(owner)?.element!==element : !matches(owner,element))return false;
      const origin=proseGeometry?owner.entry.position:pos;
      const inverse=proseMapping?(proseInverse??=proseMapping.invert()):null;
      const from=Math.max(0,(inverse?.map(selection.from,-1)??selection.from)-origin-1);
      const to=Math.min(owner.entry.node?.content.size??node.content.size,(inverse?.map(selection.to,1)??selection.to)-origin-1);
      const blank=proseGeometry && node.attrs.blankLine && node.content.size===0 &&
        selection.from<=pos && selection.to>=pos+node.nodeSize;
      for(const row of paragraphSelectionRows(owner,from,to,blank||!proseGeometry&&from===0&&to===node.content.size)){
        const sheet=sheetFor(row.page);
        if(!sheet || sheet.dataset.paintRevision!==String(revision)){rangeState.unpainted.add(row.page);continue;}
        const box=document.createElement('span');
        box.className='native-rich-range';box.setAttribute('aria-hidden','true');
        Object.assign(box.style,{left:row.left*100+'%',top:row.top*100+'%',
          width:blank?'2px':(row.right-row.left)*100+'%',height:(row.bottom-row.top)*100+'%'});
        sheet.append(box);rangeBoxes.push(box);
      }
      return false;
    });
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
    const end=paragraph.stops.get(paragraph.entry.node?.content.size??paragraph.entry.text?.length);
    if(end && block.matches('p') && page.dataset.formattingMarks==='true'){
      if(!finishMark)finishMark=paragraphEndMarker(page.ownerDocument);
      const last=sheetFor(end.row.page);
      if(last && last.dataset.paintRevision===String(revision)){
        if(finishMark.parentElement!==last)last.append(finishMark);
        const scale=page.currentCSSZoom||1;
        const size=proseGeometry ? (end.row.bottom-end.row.top)*last.clientHeight :
          parseFloat(getComputedStyle(block).fontSize)*scale;
        finishMark.style.left='calc('+end.x*100+'% + '+3*scale+'px)';
        finishMark.style.top='calc('+end.y*100+'% + '+markCenter(0,size)+'px)';
        finishMark.style.fontSize=(proseGeometry?size:height)*.55+'px';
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
    if(targetPage!==1 || element!==editor.firstElementChild || !element?.matches('h1') ||
      !editor.hasAttribute('data-native-ctex') || !editor.hasAttribute('data-native-article-sections') ||
      !/^\p{Script=Han}+$/u.test(element.textContent) || page.querySelector('#document-meta')?.textContent.trim())return null;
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
      while(prev?.matches('p:empty,p:has(> br:only-child)'))prev=prev.previousElementSibling;
      let preceding;
      if(!prev && targetPage===1 && !page.querySelector('#document-meta')?.textContent.trim()){
        preceding=(parseFloat(getComputedStyle(page).paddingTop)+Number(editor.dataset.nativeTopSkip))*scale;
      }else if(prev?.matches('p')){
        const end=lastBaseline(prev,targetPage,box,scale);
        preceding=(end??(boundary(prev,currentNode(prev)?.content.size??0,scale).y-paper.top))+line;
      }
      if(Number.isFinite(preceding) && Number.isFinite(line)){
        const strut=element.querySelector('math-field')?.shadowRoot?.querySelector('.ML__latex > .ML__strut');
        const height=strut?.getBoundingClientRect().height??0;
        y=(preceding+(height>line ? height+96/72.27*scale : line))/box.height;
      }
    }
    return {offset:0,pinned:true,stop:{row:{page:targetPage},x,y:y??row?.baseline??(pin?.element===element?pin.y:null)??(start.y-paper.top)/box.height}};
  }
  function bodyReference(element,scale){
    if(!element?.matches('p') || element.parentElement!==editor)return null;
    const box=canvas()?.getBoundingClientRect();
    if(!box?.height || !box.width)return null;
    const heading=afterHeadingReference(element,number,box,scale);
    if(heading)return heading;
    const prev=element.previousElementSibling,skip=editor.dataset.nativeBelowShortDisplay;
    if(skip===undefined || !prev?.matches('.math-display'))return null;
    const end=displayReference(paragraphFor(prev),scale,prev)?.stop;
    if(!end || end.row.page!==number)return null;
    const line=parseFloat(getComputedStyle(element).lineHeight)*scale;
    const field=prev.querySelector('math-field')?.shadowRoot?.querySelector('.ML__latex');
    const depth=field?.querySelector(':scope > .ML__strut--bottom')?.getBoundingClientRect();
    const axis=field?.querySelector(':scope > .ML__strut')?.getBoundingClientRect().bottom;
    const glyph=textBoundary(element,0);
    const rise=metrics(glyph?.element??element,glyph?.char).inkAscent*scale;
    const minimum=depth && Number.isFinite(axis)?depth.bottom-axis+rise:0;
    const advance=minimum>line?minimum+96/72.27*scale:line;
    return paragraphReference(element,number,box,scale,end.y*box.height+advance+Number(skip)*scale);
  }
  function referenceFor(paragraph,scale) {
    if(block.matches('.math-display'))return displayReference(paragraph,scale);
    if(paragraph){
      const view=editor.editor?.view,selection=view?.state.selection,head=selection?.$head;
      const sizeRange=selection && !selection.empty && !selection.node && head.depth &&
        view.nodeDOM(head.before())===block && head.parent.content.content.some(child=>child.marks.some(fontSizeMark));
      const offset=selectionOffset(block)??(sizeRange?head.parentOffset:null);
      const old=paragraph.entry.text,live=editingText(block);
      const sameNode=!paragraph.entry.node || head?.parent===paragraph.entry.node || head?.parent.eq(paragraph.entry.node);
      if(!composing && sameNode && offset!==null && old===live && paragraph.stops?.has(offset) &&
          (!pin || !framePending() || paintedDocument===view?.state.doc && paintedDocument))
        return {stop:physicalStop(paragraph,offset,scale),offset,exact:true,range:sizeRange};
      if(!old){const first=firstHeadingReference(scale);if(first)return first;}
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
    // Consecutive empty editor paragraphs have no TeX line boxes. New ink
    // starts below the last authored line, independent of how many Enters
    // were used to reach it. DOM-only paragraphs still being typed count once.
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
      if(prev.textContent.trim() || prev.matches('.math-display,figure,table'))distance++;
    }
    return null;
  }
  function physicalStop(paragraph,offset,scale){
    const forward=paragraph.stops.get(offset);
    if(!forward.upstream)return forward;
    if(clickedBoundary?.element===block && clickedBoundary.offset===offset)
      return clickedBoundary.upstream?forward.upstream:forward;
    if(proseGeometry)return forward;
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
    if(pin && start===0 && row && block.matches('p'))pin.column=row.origin;
  }
  function measureTypographyChange(){
    // The first Chinese commit can change baselines throughout a formerly
    // Latin article. Measure the preceding lines once on either side of
    // that font change. Keep the edited line at its new paper coordinate
    // and preserve its viewport position during that document-wide reflow.
    if(proseGeometry || !document.body.classList.contains('native-tex-rich-edit') || !block?.matches('p') || !block.isConnected)return;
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
  function translateEditor(shiftX,shiftY,scale){
    // Invert the applied translation so scroll, zoom and re-entry are idempotent.
    const applied=getComputedStyle(page).translate.split(' ').map(parseFloat);
    const x=(Number.isFinite(applied[0])?applied[0]:0)+shiftX/scale;
    const y=(Number.isFinite(applied[1])?applied[1]:0)+shiftY/scale;
    const shift=x.toFixed(4)+'px '+y.toFixed(4)+'px';
    if(page.style.getPropertyValue('--native-edit-shift')!==shift)page.style.setProperty('--native-edit-shift',shift);
  }
  function prosePlacement(paragraph){
    const view=editor.editor?.view;
    if(!paintedDocument || proseDocument!==view?.state.doc || !paragraph?.stops?.size)return null;
    const {position,node}=paragraph.entry;
    if(!Number.isInteger(position) || !node?.isTextblock)return null;
    const from=position+1,to=position+node.nodeSize-1;
    const start=proseMapping?.map(from,-1)??from,end=proseMapping?.map(to,1)??to;
    const $start=view.state.doc.resolve(start);
    // A split, join or removed paragraph has no single surviving textblock.
    if(!$start.depth || $start.parent.type!==node.type || $start.parentOffset!==0 || end!==$start.end())return null;
    const element=view.nodeDOM($start.before());
    return editor.contains(element)?{element,start,end}:null;
  }
  function positionProse(){
    const view=editor.editor?.view,selection=view?.state.selection;
    if(!selection || composing || view.composing)return;
    const owner=paragraphFor(block),placement=prosePlacement(owner);
    if(!placement || placement.element!==block){clearExact();return;}
    const origin=proseMapping?(proseInverse??=proseMapping.invert()).mapResult(selection.head,-1):null;
    const offset=(origin?.pos??selection.head)-owner.entry.position-1;
    if(origin?.deletedAcross || !owner.stops.has(offset)){clearExact();return;}
    const stop=physicalStop(owner,offset,1),row=stop.row;
    const sheet=sheetFor(row.page),box=sheet?.getBoundingClientRect();
    if(!box?.height){clearExact();return;}
    const top=box.top+row.top*box.height,bottom=box.top+row.bottom*box.height;
    if(followProse && view.hasFocus()){
      followProse=false;
      keepCaretInView(top,bottom);
    }
    if(sheet.dataset.paintRevision!==String(revision)){clearExact();return;}
    const paper=canvas(row.page)?.getBoundingClientRect();
    if(!paper?.width){clearExact();return;}
    if(view.hasFocus()){
      // Move the hidden browser caret solely to anchor the native IME window.
      const caret=view.coordsAtPos(selection.head);
      translateEditor(paper.left+stop.x*paper.width-caret.left,
        paper.top+row.bottom*paper.height-caret.bottom,page.currentCSSZoom||1);
    }
    if(selection.empty && view.hasFocus()){
      confirmedCaret(stop,owner,(row.bottom-row.top)*paper.height,(stop.y-row.top)*paper.height);
    }else clearExact();
  }
  function position(){
    if(proseGeometry){positionProse();return;}
    if(waitingForPaper)return;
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
    const bounds=block?.getBoundingClientRect();
    let target=reference?.stop,point;
    if(target && bounds){
      point=boundary(block,reference.offset,scale,reference.exact);
      if(reference.exact)pin=null;
      if(Number.isFinite(target.x))shiftX=box.left+target.x*box.width-point.x;
      shiftY=box.top+target.y*box.height-point.y;
    }else if(bounds && anchor?.block?.isConnected){
      const point=textBoundary(anchor.block,0);
      if(point && Number.isFinite(anchor.x))shiftX=box.left+anchor.x*box.width-point.x;
      shiftY=box.top+anchor.y*box.height-(point?.top??anchor.block.getBoundingClientRect().top);
    }
    translateEditor(shiftX,shiftY,scale);
    if(!bounds)return;
    const viewport=panel.getBoundingClientRect(),host=main.getBoundingClientRect();
    // A paragraph may span two native sheets. A one-sheet clip used to cut
    // off the parts of that live paragraph above or below the caret's page.
    const top=Math.max(bounds.top+shiftY-1,viewport.top),bottom=Math.min(bounds.bottom+shiftY+1,viewport.bottom);
    const gutter=block.matches('h1,h2,h3')?32*scale:2;
    const left=Math.max(bounds.left+shiftX-gutter,box.left,viewport.left),right=Math.min(bounds.right+shiftX+2,box.right,viewport.left+panel.clientWidth);
    main.style.setProperty('--native-edit-clip','inset('+(top-host.top)+'px '+(host.right-right)+'px '+(host.bottom-bottom)+'px '+(left-host.left)+'px)');
    if(reference?.exact){
      mask(null);
      if(reference.range){clearExact();main.classList.add('native-ink-confirmed');}
      else confirmedCaret(target,paragraph,parseFloat(getComputedStyle(block).lineHeight)*scale||16,point.rise);
    }else{clearExact();mask(paragraph??null);}
  }
  // A paragraph leaving the editing plane remains visible until the page
  // that contains its replacement has actually been painted.
  const pendingRows=new Map();
  // Keep the last complete page while TeX resolves an edit that can reflow it.
  function waitForPaper(paste){
    followPastedCaret ||= paste;
    if(waitingForPaper)return;
    waitingForPaper=true;
    main.setAttribute('data-native-layout-waiting','');
    clearExact();clearRange();mask(null);clearRemovedInk();
    for(const element of pendingRows.keys())discard(element);
  }
  function resumeDraft(){
    if(!waitingForPaper)return;
    waitingForPaper=false;followPastedCaret=false;
    main.removeAttribute('data-native-layout-waiting');
    block=selectedBlock();anchor=null;pin=null;
    page.dispatchEvent(new Event('lineae-native-layout-ready'));
    schedule();
  }
  function settlePaperWait(){
    const view=editor.editor?.view;
    if(!waitingForPaper || !paintedDocument || paintedDocument!==view?.state.doc)return;
    if(followPastedCaret && editor===document.activeElement){
      const stop=paragraphFor(selectedBlock())?.stops?.get(view.state.selection.$head.parentOffset);
      const sheet=stop&&sheetFor(stop.row.page),box=sheet?.getBoundingClientRect();
      if(box?.height){
        const y=box.top+stop.y*box.height;
        keepCaretInView(y,y);
        if(sheet.dataset.paintRevision!==String(revision))return;
      }
    }
    resumeDraft();
  }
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
      if(!element.isConnected || fullyPainted || (painted(paragraph)&&matches(paragraph,element))){
        discard(element);
      }else if(pending.owner!==paragraph || pending.stamp!==revision){
        for(const mask of pending.masks)mask.remove();
        pending.masks=coverRows(paragraph);
        for(const row of paragraph?.rows??[])pending.pages.add(row.page);
        pending.owner=paragraph;pending.stamp=revision;
      }
    }
  }
  function retainText(previous){
    if(waitingForPaper || !previous?.isConnected || !previous.matches('p,h1,h2,h3,h4,h5,h6,pre,figcaption,.math-display'))return;
    const owner=paragraphFor(previous);
    if(painted(owner)&&matches(owner,previous)){discard(previous);return;}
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
    const reference=previous.matches('.math-display')?displayReference(owner,scale,previous):
      firstHeadingReference(scale,previous)??bodyReference(previous,scale);
    const target=reference?.stop,surface=target && canvas(target.row.page)?.getBoundingClientRect();
    let delta=0;
    if(surface?.height)delta=surface.top+target.y*surface.height-boundary(previous,0,scale).y;
    const y=boundary(previous,node?.content.size??0,scale).y+delta;
    const last=visible.find(({box})=>y>=box.top && y<=box.bottom)??visible.at(-1);
    const end=last?.box.height?{page:Number(last.element.dataset.nativePage??last.element.dataset.pdfPage),y:(y-last.box.top)/last.box.height}:null;
    const ink=snapshotDraft(previous,visible,metrics,delta);
    discard(previous);
    if(ink.length || owner){
      const sheetNumbers=new Set(owner?.rows.map(r=>r.page));
      for(const item of ink)sheetNumbers.add(Number(item.parentElement.dataset.nativePage??item.parentElement.dataset.pdfPage));
      // shortcut: Same-sheet plain text at the captured zoom, extend when retained ink tracks reflow across sheets or zooms.
      const resume=previous===block && pin?.element===previous && !delta && node?.type.name==='paragraph' &&
        node.childCount===1 && node.firstChild.isText && !node.firstChild.marks.length ? {node,pin:{...pin},scale} : null;
      pendingRows.set(previous,{ink,masks:coverRows(owner),pages:sheetNumbers,owner,stamp:revision,end,resume});
    }
  }
  function update(){
    if(waitingForPaper || !document.body.classList.contains('native-tex-rich-edit'))return;
    const next=selectedBlock();
    if(proseGeometry){
      block=next;
      positionProse();paintRange();
      return;
    }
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
          // TeX consumes consecutive empty paragraphs and advances by one
          // baseline from the last line containing ink, including a soft wrap.
          const offset=previous.textContent.length;
          const end=boundary(previous,offset,scale);
          const baseline=last && matches(previousParagraph,previous) ? box.top+last.baseline*box.height : end.y;
          const style=getComputedStyle(next),line=parseFloat(style.lineHeight);
          if(!previous.querySelector('math-field,img') && Number.isFinite(line)){
            const advance=offset || headingSkip!==null ? line+(headingSkip??0)+(parseFloat(style.marginTop)||0) : 0;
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
    if(waitingForPaper || !document.body.classList.contains('native-tex-rich-edit')||!editor.contains(document.activeElement))return;
    if(proseGeometry){followProse=true;schedule();return;}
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
    const rect=range.getBoundingClientRect();
    keepCaretInView(rect.top,rect.bottom);
  }
  function keepCaretInView(caretTop,caretBottom){
    const view=panel.getBoundingClientRect();
    const top=view.top+(parseFloat(getComputedStyle(panel).scrollPaddingTop)||0)+8;
    if(caretBottom>view.bottom-8)panel.scrollTop+=caretBottom-view.bottom+8;
    else if(caretTop<top)panel.scrollTop+=caretTop-top;
  }
  function schedule(){
    if(frame||!document.body.classList.contains('native-tex-rich-edit'))return;
    frame=requestAnimationFrame(()=>{frame=0;update();});
  }
  panel.addEventListener('scroll',schedule,{passive:true});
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
    if(proseGeometry || waitingForPaper || !document.body.classList.contains('native-tex-rich-edit'))return;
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
  function adjacentProseRow(stop,direction){
    let nearest=null,distance=Infinity;
    for(const [page,rows] of layout.byPage)for(const entry of rows){
      const gap=direction*(page-stop.row.page+entry.row.baseline-stop.row.baseline);
      if(gap>0 && gap<distance){nearest=entry;distance=gap;}
    }
    return nearest;
  }
  page.addEventListener('beforeinput',()=>{readBrowserCaret();beginDraft();},true);
  page.addEventListener('keydown',event=>{
    if(event.isComposing || composing || event.keyCode===229)return;
    readBrowserCaret();
    if(['Enter','Backspace','Delete'].includes(event.key))beginDraft();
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
    const vertical=proseGeometry && (event.key==='ArrowUp'||event.key==='ArrowDown');
    if(!vertical)verticalColumn=null;
    if((!vertical && event.key!=='Home' && event.key!=='End') || event.defaultPrevented || event.ctrlKey || event.altKey ||
        event.metaKey || event.target!==editor || !selectOffset || !document.body.classList.contains('native-tex-rich-edit'))return;
    const view=editor.editor.view, head=view.state.selection.$head;
    const element=selectedBlock(), paragraph=paragraphFor(element);
    // Visual motion waits for the current rtex rows rather than navigating hidden DOM wraps.
    if(proseGeometry){
      event.preventDefault();event.stopPropagation();
      if(paintedDocument!==view.state.doc || !prosePlacement(paragraph))return;
    }
    if(view.composing || !paragraph?.stops?.has(head.parentOffset) || !matches(paragraph,element))return;
    if(element!==block)update();
    const scale=page.currentCSSZoom||1;
    const stop=physicalStop(paragraph,head.parentOffset,scale),{row}=stop;
    if(sheetFor(row.page)?.dataset.paintRevision!==String(revision))return;
    let target=element,edge;
    if(vertical){
      verticalColumn??=stop.x;
      const next=adjacentProseRow(stop,event.key==='ArrowDown'?1:-1);
      target=prosePlacement(next?.paragraph)?.element;
      if(target)edge=paragraphRowHit(next.paragraph,next.row,verticalColumn);
    }else edge=paragraphLineEdge(paragraph.stops,row,event.key==='End');
    if(edge && selectOffset(target,edge.offset,event.shiftKey)){
      clickedBoundary={element:target,...edge};
      if(proseGeometry)followProse=true;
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
    if(!transaction.docChanged || !document.body.classList.contains('native-tex-hybrid'))return;
    if(proseGeometry){
      if(proseDocument===transaction.before){
        if(proseMapping)proseMapping.appendMapping(transaction.mapping);
        else proseMapping=transaction.mapping.slice();
        proseDocument=transaction.doc;proseInverse=null;
      }
      clickedBoundary=null;verticalColumn=null;followProse=true;schedule();
      return;
    }
    // shortcut: Limit immediate paste ink by size and block count, tune when retained ink is budgeted by visible rows.
    const paste=transaction.getMeta('uiEvent')==='paste' && (
      transaction.doc.childCount!==transaction.before.childCount || transaction.steps.some(step=>step.slice?.size>=2048));
    if(layout && (paste || transaction.steps.some((step,index)=>{
      if(step.mark && fontSizeMark(step.mark))return true;
      // With a collapsed selection, the toolbar's chosen size first appears on inserted text.
      const inserted=step.slice?.content.firstChild;
      const size=inserted?.isText && inserted.marks.find(fontSizeMark)?.attrs.fontSize;
      return size && Number.isInteger(step.from) &&
        size!==transaction.docs[index].resolve(step.from).marks().find(fontSizeMark)?.attrs.fontSize;
    })))waitForPaper(paste);
    if(waitingForPaper || !document.body.classList.contains('native-tex-rich-edit'))return;
    // A paste, undo or paragraph split can change more than the selection's
    // destination. Process all affected blocks before the next key or paint.
    const view=editor.editor.view,next=selectedBlock();
    for(const pos of changedTextblocks(transaction).keys()){
      const element=view.nodeDOM(pos);
      if(element && element!==next && element!==block)retainText(element);
    }
    if(next && (next!==block || main.classList.contains('native-ink-confirmed')))update();else schedule();
  });
  let followFrame=0;
  page.addEventListener('keyup',()=>{
    readBrowserCaret();
    if(!followFrame)followFrame=requestAnimationFrame(()=>{followFrame=0;followCaret();});
  });
  main.addEventListener('pointerdown',event=>{
    if(!block || event.button!==0 || !document.body.classList.contains('native-tex-rich-edit'))return;
    if(block.contains(event.target)&&!block.textContent.trim())return;
    if(event.target.closest('math-field,button,input,img,[contenteditable=false]'))return;
    const range=document.createRange();
    range.selectNodeContents(block);
    if([...range.getClientRects()].some(r=>event.clientX>=r.left-2 && event.clientX<=r.right+2 &&
      event.clientY>=r.top-2 && event.clientY<=r.bottom+2))return;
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
      if(proseGeometry)main.classList.add('native-rtex-prose');
      document.body.classList.add('native-tex-rich-edit');
      position();
    },
    reveal(target,y,x,hit=null){
      block=target??selectedBlock()??editor.firstElementChild;
      discard(block);pin=null;clickedBoundary=hit;
      verticalColumn=null;
      anchor=Number.isFinite(y)?{block,y,x}:null;
      position();schedule();
    },
    present(next,stamp,doc=null){
      if(proseGeometry && doc!==paintedDocument){
        proseDocument=doc;proseMapping=null;proseInverse=null;
      }
      layout=next;revision=stamp;paintedDocument=doc;
      if(stamp<0)resumeDraft();else settlePaperWait();
      settlePending();
      if(document.body.classList.contains('native-tex-rich-edit'))update();
    },
    painted(){settlePaperWait();settlePending();update();},
    draftHit(sheet,point){
      const pageNumber=Number(sheet?.dataset.nativePage??sheet?.dataset.pdfPage);
      for(const [element,{ink,resume}] of [...pendingRows].reverse()){
        if(resume?.pin.page!==pageNumber || resume.scale!==(page.currentCSSZoom||1))continue;
        const group=ink.find(part=>part.parentElement===sheet);
        if(!group || !currentNode(element)?.eq(resume.node))continue;
        if([...group.children].some(part=>{
          if(part.firstChild?.nodeType!==Node.TEXT_NODE)return false;
          const box=part.getBoundingClientRect();
          return point.left>=box.left && point.left<=box.right && point.top>=box.top && point.top<=box.bottom;
        }))return {element,...resume};
      }
      return null;
    },
    focusDraft({element,node,pin:origin},point){
      block=element;pin=origin;
      position();
      const view=editor.editor.view,start=view.posAtDOM(element,0),pos=view.posAtCoords(point)?.pos;
      if(!Number.isInteger(pos) || pos<start || pos>start+node.content.size || !selectOffset?.(element,pos-start))return false;
      discard(element);
      schedule();
      return true;
    },
    hit(page,x,y,dragging=false){
      if(sheetFor(page)?.dataset.paintRevision!==String(revision))return null;
      if(proseGeometry && (composing || editor.editor?.view.composing || !paintedDocument))return null;
      const hit=paragraphHit(layout,page,x,y,proseGeometry?(dragging?'drag':'line'):'ink');
      if(!hit)return null;
      const owner=layout.byElement.get(hit.element);
      if(proseGeometry){
        const placement=prosePlacement(owner);
        if(!placement)return null;
        const point=owner.entry.position+1+hit.offset;
        const head=proseMapping?.mapResult(point,-1),pos=head?.pos??point;
        if(head?.deletedAcross || pos<placement.start || pos>placement.end)return null;
        return {...hit,element:placement.element,liveOffset:pos-placement.start};
      }
      const element=mountedElement(owner.entry);
      return element?.isConnected && editingText(element)===hit.text ? {...hit,element}:null;
    },
    update:schedule,measureTypographyChange,resumeDraft,
    waitingForLayout:()=>waitingForPaper,
    clear(retain=false){
      browserMovedCaret=false;followProse=false;verticalColumn=null;
      if(retain && !proseGeometry)retainText(block);
      else for(const element of pendingRows.keys())discard(element);
      cancelAnimationFrame(followFrame);followFrame=0;
      cancelAnimationFrame(frame);frame=0;anchor=null;pin=null;block=null;composing=false;clearExact();mask(null);
      clearRange();
      if(!retain)clearRemovedInk();
      main.style.removeProperty('--native-edit-clip');page.style.removeProperty('--native-edit-shift');
      main.classList.remove('native-rtex-prose');
      document.body.classList.remove('native-tex-rich-edit');
    }
  };
}
