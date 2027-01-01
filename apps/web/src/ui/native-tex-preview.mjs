import {compiledPages} from '../typesetting/rtex/compiled-pages.mjs';
import {sourceOnlyRegions,paintSourceOnly} from '../typesetting/rtex/source-only.mjs';
import {compareProseBreaks} from '../typesetting/rtex/compare-prose-breaks.mjs';
import {paragraphFrame} from '../typesetting/rtex/paragraph-geometry.mjs';
import {warmRows} from '../typesetting/rtex/warm-rows.mjs';
import {luaCtexCompiler} from '../typesetting/rtex/lua-ctex-compiler.mjs';
import {suppliedBibliography} from '../typesetting/rtex/supplied-bibliography.mjs';
import {nativeEventOrder,nativeLayoutDelivery} from '../typesetting/rtex/frame-stream.mjs';
import {CSS_PER_SP} from '../typesetting/rtex/page-pixels.mjs';
import {bindRichSpans} from '../typesetting/rtex/rich-source-map.mjs';
import {installNativeTitleBlock} from './native-title-block.mjs';
import {nativeParagraphOverlay} from './native-paragraph-overlay.mjs';
import {ctexEditStyle} from '../typesetting/rtex/ctex-edit-style.mjs';
import {stagedRaster} from '../typesetting/rtex/raster-assets.mjs';
import {desktopEngineToggle,nativeWorkspaceRequested,selectDesktopEngine} from '../editor/native-surface/acceptance-mode.mjs';
import {cropsOutputPage,withEmptyWritingPaper} from '../typesetting/rtex/project-snapshot.mjs';
import {getLanguage,t} from './i18n.mjs';
import {installNativePages} from '../typesetting/rtex/pages.mjs';
import {appendPageRegionGuides} from './page-region-guides.mjs';
import {installNativePdf} from '../typesetting/rtex/pdf.mjs';
import {matchesRichFormula,nativeCaretTargets} from '../editor/native-math/rich-slot.mjs';
import {sameFormula,surfaceCaretRect} from '../editor/native-surface/math-surface.mjs';
import {createNativeDocumentSession,sameTable} from '../editor/native-surface/document-session.mjs';
import {canBeginProseFormula,textTarget} from '../editor/native-text/projection.mjs';
import {createObservationClient} from '../editor/native-text/observation-client.mjs';
import {nativeTarget} from '../editor/native-math/resolve.mjs';
import {parseDocument} from '../../latex/document.mjs';
import {resolvePackages} from '../../latex/packages.mjs';
import {readDelimiterPair} from '../editor/delimiter-input.js';
import {separateRepeatedOwners} from '../editor/native-surface/repeated-owners.mjs';

// Document editing belongs to ProseMirror. Split proof and the opt-in comparison
// surface consume native page output from the same project snapshot.
export function installNativeTexPreview({host,before,primary=false,documentZoom=100,richEditor,compiledLayout,reconcileProse,createRichPositionIndex,focusRichPage,focusRichOffset,focusRichMath,titleContext,commitTitle,titleBodyParagraph,isDocumentMode,splitHost,getSource,getSnapshot,isComposing,focusMathSlot,focusImage,listTikzDrawings,editTikzDrawing,openMeasuredDrawing,navigateReference,listSourceBlocks,openSourceBlock,continuationRegion,nativeTextEnvironment,continueNativeTextEnvironment,selectionRegions,foldedFiles,selectText,serializeTextSelection,commitMath,commitText,commitTextLines,commitInlinePaste,commitProjectRange,commitMixedSelection,canStartText,continuePendingProse,initialPageMetrics,onHeaderFooterPaper,commitInitialText,commitInitialMath,commitParagraphBreak,commitParagraphJoin,commitHardBreak,appendTableRow,commitNewMath,commitAfterFormulaText,onEnvironmentChange,onStatusChange,onCompileDiagnostics,onPageFrame,onSourceProof,showTextCommands,history}) {
  const invoke=window.__TAURI__?.core?.invoke;
  if(!invoke) return {refresh(){},documentChanged(){},relocalize(){}};
  const button=document.createElement('button');
  button.id='native-tex-toggle';button.type='button';button.setAttribute('aria-pressed','false');
  const panel=document.createElement('aside');
  panel.id='native-tex-preview';panel.hidden=true;
  panel.setAttribute('aria-label','LuaLaTeX');
  const heading=document.createElement('h2');
  const notice=document.createElement('p');
  const controls=document.createElement('div');controls.className='native-tex-controls';
  const status=document.createElement('p');status.setAttribute('role','status');
  const exportButton=document.createElement('button');exportButton.type='button';exportButton.id='native-tex-export';
  const closeButton=document.createElement('button');closeButton.type='button';closeButton.id='native-tex-close';
  const targetButton=document.createElement('button');targetButton.type='button';targetButton.id='native-tex-target';
  const editButton=document.createElement('button');editButton.type='button';editButton.id='native-tex-edit';
  editButton.setAttribute('aria-pressed','false');
  const tikzSelect=document.createElement('select');tikzSelect.hidden=true;
  const tikzEdit=document.createElement('button');tikzEdit.id='native-tex-edit-tikz';tikzEdit.type='button';tikzEdit.hidden=true;
  let lastDrawings='',controlsSnapshot=null;
  const sourceBlock=document.createElement('select');sourceBlock.hidden=true;
  const sourceBlockEdit=document.createElement('button');
  sourceBlockEdit.id='native-tex-edit-source-block';sourceBlockEdit.type='button';sourceBlockEdit.hidden=true;
  let availableBlocks=[],lastSourceBlocks='';
  const labelSourceBlockEdit=()=>{
    const kind=availableBlocks[sourceBlock.selectedIndex]?.edit?.kind;
    sourceBlockEdit.textContent=kind==='code'?t('编辑代码块','Edit code block'):
      kind==='command'?t('编辑 LaTeX 命令','Edit LaTeX command'):t('编辑源码块','Edit source block');
  };
  sourceBlock.addEventListener('change',labelSourceBlockEdit);
  const targetStatus=document.createElement('p');targetStatus.setAttribute('role','status');
  const startText=document.createElement('button');
  startText.id='native-tex-start-text';startText.type='button';startText.hidden=true;
  const zoom=document.createElement('select');zoom.id='native-tex-zoom';
  for(const value of [50,75,100,125,150,200]) zoom.append(new Option(value+'%',String(value)));
  zoom.value='75';zoom.setAttribute('aria-label',t('原生预览缩放','Native preview zoom'));
  let zoomPercent=primary?documentZoom:75;
  controls.append(zoom,editButton,tikzSelect,tikzEdit,sourceBlock,sourceBlockEdit,exportButton,targetButton,closeButton);
  if(primary){
    panel.dataset.primary='true';
    panel.dataset.pagePresentation='pages';
    targetButton.hidden=true;editButton.hidden=true;zoom.hidden=true;
  }
  const pages=document.createElement('div');pages.className='native-tex-pages';
  let headerFooterMode=false;
  const headerFooterUsesNativePaper=()=>active&&primary&&isDocumentMode?.()&&!panel.hidden;
  const paperMargins = {top:0,bottom:0};
  function syncPaperMargins(){
    const margins=initialPageMetrics?.()?.margins;
    if(!margins)return;
    for(const edge of ['top','bottom']){
      const [,length,unit]=/^([\d.]+)(pt|in|cm|mm)$/.exec(margins[edge])??[];
      paperMargins[edge]=(Number(length)||0)*({pt:96/72,in:96,cm:96/2.54,mm:96/25.4}[unit]??0)*zoomPercent/100;
      panel.style.setProperty('--visible-page-'+edge,paperMargins[edge]+'px');
    }
  }
  function syncPageGuides(){
    if(!headerFooterMode||!headerFooterUsesNativePaper())return;
    for(const sheet of pages.children){
      if(!sheet.querySelector('.page-region-guide'))appendPageRegionGuides(sheet);
    }
  }
  function setCompactPageSpace(value){
    if(value===panel.hasAttribute('data-compact-page-space'))return;
    panel.toggleAttribute('data-compact-page-space',value);
    redrawPresentation();
  }
  function nativePageTrim(edge){
    return panel.hasAttribute('data-compact-page-space')?paperMargins[edge]:0;
  }
  function nativePageGap({clientX,clientY}){
    const trimTop=nativePageTrim('top'),trimBottom=nativePageTrim('bottom');
    const hitSlop=panel.hasAttribute('data-compact-page-space')?4:0;
    let previous, previousRect;
    for(const sheet of pages.children){
      if(sheet.hidden)continue;
      const rect=sheet.getBoundingClientRect();
      if(previousRect && clientY>=previousRect.bottom-trimBottom-hitSlop && clientY<=rect.top+trimTop+hitSlop &&
         clientX>=Math.max(previousRect.left,rect.left) && clientX<=Math.min(previousRect.right,rect.right)){
        return previous;
      }
      previous=sheet;
      previousRect=rect;
    }
    return null;
  }
  pages.addEventListener('dblclick',event=>{
    if(!headerFooterUsesNativePaper())return;
    if(panel.dataset.pagePresentation==='pages'){
      const gap=nativePageGap(event);
      if(gap){
        const top=gap.getBoundingClientRect().bottom-nativePageTrim('bottom');
        const compact=!panel.hasAttribute('data-compact-page-space');
        setCompactPageSpace(compact);
        panel.dispatchEvent(new CustomEvent('lineae-page-space-change',{bubbles:true,detail:compact}));
        panel.scrollTop+=gap.getBoundingClientRect().bottom-nativePageTrim('bottom')-top;
        return;
      }
    }
    if(headerFooterMode&&event.target.closest('.native-tex-page')){
      onHeaderFooterPaper?.(event.target.closest('.page-region-guide')?.dataset.region);
    }
  });
  for(const type of ['pointerdown','pointerup','click']){
    pages.addEventListener(type,event=>{
      if(headerFooterMode&&headerFooterUsesNativePaper())event.stopImmediatePropagation();
    },true);
  }
  const input=document.createElement('textarea');
  input.id='native-tex-input';input.className='native-tex-input';input.rows=1;input.wrap='off';
  input.spellcheck=false;input.autocapitalize='off';input.autocomplete='off';
  input.setAttribute('aria-label',t('原生公式输入','Native formula input'));
  panel.append(heading,notice,controls,status,targetStatus,startText,pages);
  panel.append(input);
  document.body.append(panel);host.insertBefore(button,before);
  let session=null,sourceRevision=0,sentSource='',wantedSource='',generation=0;
  let timer=null,pollTimer=null,updating=null,exporting=null,opening=false;
  let sentSnapshot=null,wantedSnapshot=null,captureAgain=false,capturing=null,pdfRendered=-1;
  let renderedRevision=-1,error='',active=false,terminal=false;
  let mode='canvas',pdfWanted=null,pdfAttempt=null,pdfLayout=null;
  let pendingDiagnostics=[],captureRecovery=null,hasDiagnostics=false;
  function publishDiagnostics(items,build=false) {
    if(!items.length&&!hasDiagnostics)return;
    hasDiagnostics=items.length>0;
    const snapshot=build?wantedSnapshot:sentSnapshot;
    onCompileDiagnostics?.({items,build,mainFile:snapshot?.mainFile,snapshot});
  }
  function reportFailure(failure) {
    publishDiagnostics([{severity:'error',message:String(failure?.message??failure),
      code:failure?.code,diagnosticTail:failure?.diagnosticTail}],true);
  }
  let pdfGeometryAvailable=false,recordedVersions=null;
  let unpaintedLayout=null,warmProse=null,publishedProse=null,proseTask=null;
  const recordedPages=new Map();
  const hasGeometry=()=>mode==='canvas'||pdfGeometryAvailable;
  let pollEpoch=0;
  let targeting=null,observation=null,targetArmed=false,lastTarget=null,targetTimer=null;
  const positions=createObservationClient();
  let foldsDirty=false;
  let mirror=null;
  const engineToggle=desktopEngineToggle();
  const fileTools=engineToggle?document.querySelector('header .tools'):null;
  if(fileTools){
    heading.hidden=true;
    notice.hidden=true;
    closeButton.hidden=true;
    exportButton.dataset.documentAction='exportPdf';
    exportButton.dataset.zh='导出 PDF';
    exportButton.dataset.en='Export PDF';
    exportButton.hidden=true;
    fileTools.append(exportButton);
  }
  const params=new URLSearchParams(location.search);
  const singleDom=engineToggle && params.get('lua-surface')!=='hybrid' && params.get('native-only-acceptance')!=='1';
  const observingDocument=()=>singleDom && isDocumentMode?.();
  let primaryRequested=engineToggle&&nativeWorkspaceRequested(),folioActive=false;
  // Clean layouts are explicit. Opening a document, loading a workspace
  // or switching to Xe must never implicitly trust the project.
  const typeset=document.createElement('button');
  typeset.type='button';
  typeset.id='native-typeset';
  typeset.setAttribute('aria-pressed','false');
  if(singleDom&&compiledLayout){
    host.insertBefore(typeset,button);
    typeset.addEventListener('mousedown',event=>event.preventDefault());
    richEditor.closest('.document-page').addEventListener('lineae-compiled-layout-closed',()=>{
      typeset.setAttribute('aria-pressed','false');
    });
  }
  let captureJob=null,xeSession=null;
  function invalidateTypeset(close=false){
    captureJob=null;
    typeset.disabled=false;
    typeset.removeAttribute('aria-busy');
    typeset.setAttribute('aria-pressed','false');
    compiledLayout?.clear();
    if(close&&xeSession){
      const id=xeSession;
      xeSession=null;
      void invoke('native_tex_close',{sessionId:id}).catch(()=>{});
    }
  }
  async function typesetCurrent(){
    if(compiledLayout.active()){invalidateTypeset();return;}
    const editing=()=>composing()||richComposition?.isConnected||document.activeElement?.closest('math-field');
    if(captureJob||!isDocumentMode?.()||editing())return;
    const doc=richEditor.editor.state.doc,lua=primaryRequested,attempt=generation;
    const sessionId=session,revision=sourceRevision;
    const job=captureJob={};
    const current=()=>job===captureJob&&attempt===generation&&lua===primaryRequested&&
      doc===richEditor.editor.state.doc&&isDocumentMode?.()&&!editing()&&
      (!lua||sessionId===session&&sourceRevision===revision);
    typeset.disabled=true;
    typeset.setAttribute('aria-busy','true');
    try{
      const snapshot=await getSnapshot();
      if(!current()||snapshot.richDocument!==doc)return;
      let target;
      if(lua){
        if(!sessionId||snapshot.signature!==sentSnapshot?.signature||terminal||opening||error)
          throw new Error(t('当前修订尚未送达 LuaLaTeX。','LuaLaTeX has not received this revision yet.'));
        target={sessionId,sourceRevision:revision};
      }else{
        const args={source:snapshot.source,mainFile:snapshot.mainFile,files:snapshot.files??[]};
        if(!xeSession){
          const opened=await invoke('native_tex_open',{...args,language:getLanguage(),
            windowOwner:window.__LINEAE_TEX_WINDOW__,xeLayout:true});
          if(!opened)return;
          if(!current()){
            await invoke('native_tex_close',{sessionId:opened.sessionId});
            return;
          }
          xeSession=opened.sessionId;
          target={sessionId:xeSession,sourceRevision:opened.sourceRevision};
        }else{
          const id=xeSession;
          const updated=await invoke('native_tex_update',{...args,sessionId:id});
          target={sessionId:id,sourceRevision:updated.sourceRevision};
        }
      }
      if(!current())return;
      const bytes=await invoke('native_tex_render_pdf',target);
      if(!current())return;
      const frame=await compiledPages(bytes,current,zoomPercent/100,richEditor.editor.view);
      if(!frame||!current())return;
      const latest=await getSnapshot();
      if(!current()||latest.richDocument!==doc||latest.signature!==snapshot.signature)return;
      if(compiledLayout.publish(doc,lua?'lualatex':'xelatex',frame)){
        typeset.setAttribute('aria-pressed','true');
        publishDiagnostics([]);
      }
    }catch(problem){
      if(current())reportFailure(problem);
    }finally{
      if(captureJob===job){
        captureJob=null;
        typeset.disabled=false;
        typeset.removeAttribute('aria-busy');
      }
    }
  }
  typeset.addEventListener('click',typesetCurrent);
  let mountedSplit=null;
  const richPage=richEditor?.closest('.document-page');
  let editPreamble=null;
  let songRequested=false,richComposition=null;
  function syncEditMetrics(source){
    if(!engineToggle||!richEditor||richComposition?.isConnected)return;
    const end=source.search(/^[ \t]*\\begin\s*\{document\}/m);
    const preamble=end<0?'':source.slice(0,end);
    if(preamble===editPreamble)return;
    editPreamble=preamble;
    const metrics=ctexEditStyle(preamble);
    const reflow=richEditor.hasAttribute('data-native-ctex')!==Boolean(metrics) ? overlay?.measureTypographyChange() : null;
    const article=/\\documentclass\s*(?:\[([^\]]*)\]\s*)?\{article\}/.exec(preamble);
    const standardSections=article &&
      !/\\(?:ctexset|titleformat|titlespacing|@startsection|RedeclareSectionCommand)\b|\\(?:renewcommand|def)\s*\{?\s*\\(?:sub)*section\b|\{[^{}\r\n]*\btitlesec\b[^{}\r\n]*\}/.test(preamble);
    richEditor.toggleAttribute('data-native-article-sections',standardSections);
    // Kernel tabular overlays vertical rules at column boundaries; array.sty
    // includes their widths in the alignment. Keep package layouts distinct.
    richEditor.toggleAttribute('data-native-kernel-tabular',Boolean(article) &&
      !/\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{[^}]*\b(?:array|tabularx|tabularray|longtable)\b/.test(preamble));
    const standardLists=article && !/\\(?:setlist|@listi+|itemsep|parsep|partopsep|topsep|leftmargini+|labelsep)\b/.test(preamble);
    richEditor.toggleAttribute('data-native-article-lists',Boolean(standardLists));
    if(standardLists){
      const large=/(?:^|,)\s*12pt\s*(?:,|$)/.test(article[1]??'');
      richEditor.style.setProperty('--native-nested-item-gap',(large?5:4)*96/72.27+'px');
      richEditor.style.setProperty('--native-deep-item-gap',(large?2.5:2)*96/72.27+'px');
    }else{
      richEditor.style.removeProperty('--native-nested-item-gap');
      richEditor.style.removeProperty('--native-deep-item-gap');
    }
    if(article && !/\\(?:topskip|(?:above|below)display(?:short)?skip|lineskip(?:limit)?)\b/.test(preamble)){
      const size=/(?:^|,)\s*(10|11|12)pt\s*(?:,|$)/.exec(article[1]??'')?.[1]??10;
      richEditor.dataset.nativeTopSkip=String(Number(size)*96/72.27);
      richEditor.dataset.nativeBelowShortDisplay=String(({10:6,11:6.5,12:6.5})[size]*96/72.27);
    }else {
      delete richEditor.dataset.nativeTopSkip;
      delete richEditor.dataset.nativeBelowShortDisplay;
    }
    // Before the first Han character the exporter has not emitted ctex yet.
    // Select the same bundled face for composition as for its committed text.
    const autoSong=Boolean(metrics)||/\\documentclass(?:\[[^\]]*\])?\{article\}/.test(preamble)&&
      !/\\(?:setCJKmainfont|setmainjfont)\b|\bfontset\s*=/.test(preamble)&&
      resolvePackages(preamble,'文',{chineseTypesetting:true}).some(pkg=>pkg.name==='ctex');
    richEditor.toggleAttribute('data-native-song',autoSong);
    if(autoSong&&!songRequested&&document.fonts){
      songRequested=true;
      for(const weight of [400,700])void document.fonts.load(weight+' 14px FandolSong','文')
        .then(()=>overlay?.update()).catch(()=>{});
    }
    richEditor.toggleAttribute('data-native-ctex',Boolean(metrics));
    if(metrics){
      for(const [name,value] of Object.entries(metrics))richEditor.style.setProperty('--native-ctex-'+name,value);
    }
    reflow?.();
    overlay?.painted();
  }
  const overlay=engineToggle&&!singleDom&&richPage?nativeParagraphOverlay(richEditor,panel,pages,()=>!current(),focusRichOffset,
    createRichPositionIndex?.()):null;
  const titleBlock=overlay&&titleContext?installNativeTitleBlock({pages,context:titleContext,commit:commitTitle,
    metrics:initialPageMetrics,fontSize:()=>parseFloat(getComputedStyle(richEditor).fontSize),
    enabled:()=>active&&primary&&isDocumentMode()&&!panel.hidden&&!headerFooterMode,
    leaveBody:()=>{if(richEditing)leaveRichEditor(true);},
    restore:owner=>{
      if(owner.id!==titleContext()?.id||!isDocumentMode())return;
      // The editor maps its selection through the metadata transaction.
      // Resume the native paper at that selection when a text block exists.
      const selection=richEditor.editor.state.selection;
      if(selection.$head.parent.isTextblock)richEditor.editor.view.focus();
    },
  }):null;
  const richSources=new Map();
  const futureFrames=[];
  let geometryStamp=null,geometryOwners=null,lastSpans=null,boundDocument=null,awaitingReplacement=false;
  function spanPaths(snapshot){
    if(!overlay&&!singleDom)return undefined;
    return [...new Set([snapshot.mainFile,...(snapshot.editablePaths??[]),...(snapshot.richBindings?.keys()??[])].filter(Boolean))];
  }
  function bindDocument(revision,snapshot){
    const owners=bindRichSpans(snapshot.richBindings,lastSpans);
    boundDocument=snapshot.richDocument;
    richSources.set(revision,{owners,doc:boundDocument,source:snapshot.authoredSource,
      spans:lastSpans?.[snapshot.mainFile]});
    while(richSources.size>5)richSources.delete(richSources.keys().next().value);
    renderer.resume();
    if(mode==='pdf' && pdfWanted?.revision===revision && canPresent(revision))void fallback(null,revision);
    syncParagraphFrame();
  }
  function canPresent(revision){
    if(!overlay || !isDocumentMode())return true;
    const binding=richSources.get(revision);
    return Boolean(binding && (!binding.doc || binding.doc===richEditor.editor.state.doc));
  }
  function recordSource(reply,snapshot){
    if(singleDom){lastSpans=reply.sourceSpans;return;}
    if(!overlay)return;
    lastSpans=reply.sourceSpans;
    bindDocument(reply.sourceRevision,wantedSnapshot?.signature===snapshot.signature ? wantedSnapshot : snapshot);
  }
  function syncParagraphFrame(){
    if(!overlay)return;
    const frame=renderer.paragraphLayout(), token=frame?.warm??frame?.layout;
    const stamp=frame?.revision??(mode==='pdf'?pdfRendered:-1);
    if(awaitingReplacement && !frame && stamp<0)return;
    awaitingReplacement=false;
    const captured=richSources.get(stamp),owners=captured?.owners;
    titleBlock?.present(frame,captured && canPresent(stamp) && !cropsOutputPage(captured.source)?captured:null);
    // The pixels can outlive their source snapshot in the revision cache.
    // Keep the mapped owners of this exact painted layout until it changes.
    if(geometryStamp===token && (geometryOwners===owners || (token && !captured))){
      overlay.painted();return;
    }
    geometryStamp=token;geometryOwners=owners;
    let paintedOwners=owners;
    if(frame?.warm && owners){
      const base=richSources.get(frame.layout.versions.source_revision)?.owners;
      paintedOwners=new Map([...owners].filter(([id,entry])=>{
        if(id===frame.warm.update.par_id)return true;
        const previous=base?.get(id);
        return previous && entry && previous.element===entry.element && previous.node===entry.node;
      }));
    }
    overlay.present(frame?paragraphFrame(frame.layout,frame.pages,paintedOwners,frame.warm):null,stamp,captured?.doc,!frame?.warm);
  }
  function resetParagraphFrames(retain=false){
    unpaintedLayout=null;warmProse=null;publishedProse=null;
    if(proseTask!==null){
      if(window.requestIdleCallback)window.cancelIdleCallback(proseTask);else cancelAnimationFrame(proseTask);
      proseTask=null;
    }
    if(singleDom)reconcileProse?.(null);
    richSources.clear();futureFrames.length=0;geometryStamp=null;geometryOwners=null;lastSpans=null;boundDocument=null;
    awaitingReplacement=retain;
    if(!retain)overlay?.present(null,-1);
  }
  let richEditing=false,richRefreshFrame=null;
  function showRichEditor(number){
    if(!richEditing || number)overlay?.begin(number);
    richEditing=true;
    clearTimeout(targetTimer);targetTimer=null;
  }
  function leaveRichEditor(bridge=false){
    const retain=bridge&&richEditing;
    cancelAnimationFrame(richRefreshFrame);
    richRefreshFrame=null;
    richEditing=false;
    overlay?.clear(retain);
  }
  if(overlay){
    richPage.addEventListener('focusin',()=>{
      if(active && isDocumentMode())showRichEditor();
    });
    // MathLive and the IME can briefly release focus to the document body
    // while installing the next DOM selection. Hide the editor only when
    // focus actually lands outside it, or the user clicks the native paper.
    document.addEventListener('focusin',event=>{
      if(richComposition && event.target!==richComposition && event.target!==document.body)richComposition=null;
      if(compositionField&&event.target!==compositionField&&event.target!==document.body){
        compositionField=null;
        void refresh();
      }
      if(!richEditing || richPage.contains(event.target) || event.target===document.body ||
         event.target.closest('.command-menu,.delimiter-input'))return;
      leaveRichEditor(true);
      void refresh();
    });
  }
  const acceptsInput=()=>!primary||isDocumentMode?.()&&!singleDom;
  let draftInput=null;
  let compositionField=null;
  const composing=()=>isComposing()||Boolean(compositionField?.isConnected);
  const nativeDocument=createNativeDocumentSession(endpoint=>{
    const target=resolveEndpoint(endpoint);
    return target?.kind==='math'?target:null;
  });
  let nativeEditing=false;
  let pendingLatency=null;
  let inputStart=0;
  let pendingEdit=null;
  let outlineTarget=null;
  const queuedInput=[];
  const latency=[];
  const eventApi=window.__TAURI__?.event;
  function resolveEndpoint(endpoint) {
    const owned=observation?.projection?.owners.get(endpoint?.owner);
    if(owned?.paragraph)
      return textTarget(observation.projection, endpoint.owner, Boolean(endpoint.after));
    return nativeTarget(observation?.projection, endpoint);
  }
  function useTextSelection(requireRange=false){
    const {caret,anchor}=nativeDocument.surface;
    return Boolean(!richEditing&&current()&&observation&&!pendingEdit&&caret?.kind==='text'&&
      (!requireRange||anchor!==caret)&&selectText?.(anchor,caret));
  }
  function paintSurfaceSelection(reflect=false) {
    const caret = nativeDocument.surface.caret, anchor = nativeDocument.surface.anchor;
    if (richEditing || !caret) return;
    if (anchor && anchor!==caret) renderer.showSelection(anchor.hit,caret.hit,
      anchor.kind!==caret.kind||anchor.kind==='math'&&!sameFormula(anchor,caret)?
        nativeDocument.proseRanges(anchor,caret):undefined);
    else renderer.showCaret(caret.hit);
    if(reflect)useTextSelection();
    onEnvironmentChange?.();
  }
  function positionInput(reveal=false) {
    if(richEditing||inputComposition&&!inputComposition.ended)return;
    const stop = nativeDocument.surface.caret;
    if (!stop) return;
    const canvas = pages.querySelector(`[data-native-page="${stop.page}"] canvas`);
    if (!canvas) return;
    let box=canvas.getBoundingClientRect();
    const scale = zoomPercent / 100 * CSS_PER_SP;
    let rect=surfaceCaretRect(stop,scale,box.left,box.top);
    if (!rect) return;
    if(reveal){
      const viewport=panel.getBoundingClientRect();
      const top=viewport.top+(parseFloat(getComputedStyle(panel).scrollPaddingTop)||0);
      const vertical=rect.y<top?rect.y-top-12:
        rect.y+rect.height>viewport.bottom?rect.y+rect.height-viewport.bottom+12:0;
      if(vertical){
        panel.scrollTop+=vertical;
        box=canvas.getBoundingClientRect();
        rect=surfaceCaretRect(stop,scale,box.left,box.top);
      }
    }
    input.style.left = rect.x + 'px';
    input.style.top = rect.y + 'px';
    input.style.height = Math.max(14, rect.height) + 'px';
  }
  function selectNavigationTarget(address){
    if(richEditing||!nativeEditing||!acceptsInput()||!current()||!observation||pendingEdit)return false;
    const containing=new Set([...(address.trail??[]),address.path]);
    for(const path of foldedFiles?.()??[]){
      if(containing.has(path))document.dispatchEvent(new CustomEvent('lineae-toggle-project-file',{detail:{path}}));
    }
    if(!(address.range?nativeDocument.selectTextRange(address):nativeDocument.selectRegion(address)))return false;
    cancelDraftInput();
    paintSurfaceSelection(true);
    positionInput(true);
    if(!address.range)input.focus({preventScroll:true});
    return true;
  }
  function commitSurface(edit) {
    if (!edit) return;
    const started=inputStart || performance.now();
    inputStart=0;
    const needsAmsmath=edit.requiresAmsmath&&resolvePackages(parseDocument(sentSource)?.start??'',edit.text)
      .some(({name})=>name==='amsmath');
    const applied=edit.kind==='project-range'?commitProjectRange?.(edit.edits):edit.kind==='text'
      ? commitText?.({ paragraph: edit.paragraph, patch: edit.patch, text: edit.text })
      : commitMath?.({ formula: edit.formula, patch: edit.patch, text: edit.text, structure:edit.structure,
        needsAmsmath,cursor:nativeDocument.surface.pendingOffset });
    input.value = '';
    if(applied&&typeof applied==='object')return awaitSourcePosition(applied,started,edit.kind!=='text');
    if (!applied) {
      nativeDocument.surface.clearPending();
      queuedInput.length=0;
      targetStatus.textContent=needsAmsmath
        ?t('公式换行需要在主文档导言区加载 amsmath。','Load amsmath in the main document preamble to insert a display line.')
        :t('原生编辑未能写入文档。','The native edit could not be written to the document.');
      return;
    }
    pendingEdit=edit;
    pendingLatency={started,committed:performance.now()};
    return true;
  }
  function editSelection(action){
    const {surface}=nativeDocument;
    const [first,last]=surface.range;
    if(first?.kind!==last?.kind)return null;
    if(first?.kind==='text'&&last?.kind==='text'&&first.paragraph!==last.paragraph){
      const crossed=nativeDocument.editAcrossFiles(action.insert??'');
      if(crossed)return crossed;
    }
    return action.insert?surface.insert(action.insert,{paste:action.paste}):surface.erase(action.backward);
  }
  function replaceParagraphSelection(action){
    const [first,last]=nativeDocument.surface.range;
    if(first?.kind!=='text'||last?.kind!=='text'||first.paragraph===last.paragraph||
      first.paragraph.filePath!==last.paragraph.filePath||
      first.paragraph.occurrence!==last.paragraph.occurrence)return false;
    const applied=commitParagraphJoin?.(first,last,action.insert??'');
    return applied?awaitSourcePosition(applied,action.started):false;
  }
  function replaceMixedSelection(action){
    const [first,last]=nativeDocument.surface.range;
    if(!first||!last||first===last)return false;
    const spans=nativeDocument.structuralRanges(first,last);
    if(first.kind===last.kind&&!spans.some(span=>span.table||first.kind==='math'&&span.formula))return false;
    const applied=commitMixedSelection?.(spans,action.insert??'');
    if(!applied)return false;
    if(applied.offset!==null)return awaitSourcePosition(applied,action.started);
    renderer.clearCaret();
    return true;
  }
  function awaitSourcePosition(edit,started,math=false){
    pendingEdit={source:edit.source,[math?'formula':'paragraph']:{filePath:edit.path}};
    if(math)nativeDocument.expectInitialMath(pendingEdit,edit.offset,edit.path);
    else nativeDocument.expectInitialText(pendingEdit,edit.offset,edit.path);
    pendingLatency={started,committed:performance.now()};
    return true;
  }
  function cancelDraftInput(){
    delete input.dataset.initial;
    draftInput=null;
    paintSurfaceSelection(true);
    positionInput();
  }
  function finishFormula(){
    if(nativeDocument.leaveFormula()){
      cancelDraftInput();
      targetStatus.textContent='';
      return true;
    }
    const caret=nativeDocument.surface.caret;
    if(caret?.kind!=='math'||!commitAfterFormulaText)return false;
    draftInput={kind:'after-formula',formula:caret.formula};
    renderer.clearCaret();
    targetStatus.textContent=t('继续输入正文','Type text after the formula');
    return true;
  }
  const startingText=()=>draftInput?.kind==='initial'&&!draftInput.region;
  function hasNativeTextFocus(){
    return document.activeElement===input&&nativeEditing&&acceptsInput()&&
      (startingText()||nativeDocument.surface.caret?.kind==='text');
  }
  function startFormula(display,delimiter,template=''){
    if(!current()||pendingEdit)return false;
    if(startingText())draftInput={kind:'formula',initial:true,display,delimiter};
    else {
      if(!observation||draftInput)return false;
      const [first,last]=nativeDocument.surface.range;
      if(!canBeginProseFormula(first,last,display))return false;
      draftInput={kind:'formula',first,last,display,delimiter};
    }
    targetStatus.textContent=display?t('输入行间公式','Type a display formula'):t('输入行内公式','Type an inline formula');
    if(template){
      const committed=commitDraftInput({insert:template,started:performance.now()},nativeDocument.surface);
      if(!committed)cancelDraftInput();
      return committed;
    }
    return true;
  }
  function commitDraftInput(action,surface){
    if(!current())return false;
    if(!action.insert){cancelDraftInput();return true;}
    const draft=draftInput;
    let edit;
    switch(draft.kind){
      case 'paragraph':
        edit=commitParagraphBreak?.(draft.paragraph,draft.from,draft.to,action.insert);
        break;
      case 'hard-break':
        edit=commitHardBreak?.(draft.first,draft.last,action.insert);
        break;
      case 'script':
        edit=surface.singleCharacterScript?.(draft.marker,action.insert);
        if(!edit)return false;
        draftInput=null;
        inputStart=action.started;
        return commitSurface(edit);
      case 'formula':
        if(action.insert==='$'&&!draft.display){
          if(!draft.initial&&!canBeginProseFormula(draft.first,draft.last,true))return false;
          draft.display=true;
          targetStatus.textContent=t('输入行间公式','Type a display formula');
          return true;
        }
        edit=draft.initial?commitInitialMath?.(action.insert,draft.display,draft.delimiter):
          commitNewMath?.(draft.first,draft.last,action.insert,draft.display,draft.delimiter);
        break;
      case 'close-display':
        cancelDraftInput();
        targetStatus.textContent='';
        return action.insert==='$'&&!action.paste?finishFormula():submitInput(action);
      case 'after-formula':
        edit=commitAfterFormulaText?.(draft.formula,action.insert);
        break;
      case 'after-container':
        edit=continueNativeTextEnvironment?.(draft.caret,draft.outermost,action.insert);
        break;
      default:
        if(['$','$$'].includes(action.insert)&&!action.paste&&startFormula(action.insert==='$$'))return true;
        if(!action.insert)return false;
        edit=commitInitialText?.(action.insert,draft.region,draft.kind==='bootstrap');
    }
    if(!edit)return false;
    delete input.dataset.initial;
    draftInput=null;
    const applied=awaitSourcePosition(edit,action.started,draft.kind==='formula');
    pendingEdit.bootstrap=engineToggle&&!draft.region&&edit.path===undefined&&
      ['initial','bootstrap'].includes(draft.kind);
    return applied;
  }
  function submitLineBreak(action){
    if(!current()||!observation||draftInput)return false;
    const {surface}=nativeDocument;
    const [first,last]=surface.range;
    if(action.lineBreak==='formula'){
      if(first?.kind!=='math')return false;
      inputStart=action.started;
      return commitSurface(surface.command('enterLine'));
    }
    if(first?.kind!=='text'||first.paragraph!==last?.paragraph)return false;
    const hard=action.lineBreak==='hard';
    const edit=hard?commitHardBreak?.(first,last,''):
      commitParagraphBreak?.(first.paragraph,first.local,last.local,'');
    if(edit?.awaitingText){
      if(hard){
        draftInput={kind:'hard-break',first,last};
        targetStatus.textContent=t('在换行后继续输入','Type after the line break');
      }else draftInput={kind:'paragraph',paragraph:first.paragraph,from:first.local,to:last.local};
      return true;
    }
    return edit?awaitSourcePosition(edit,action.started):false;
  }
  function submitInput(action) {
    const {surface}=nativeDocument;
    if(richEditing||!nativeEditing||!acceptsInput())return false;
    if(engineToggle&&pendingEdit?.paragraph&&!queuedInput.length&&!action.html&&
        (action.insert&&!/[$\\\r\n]/.test(action.insert)||typeof action.backward==='boolean')){
      const previous=pendingEdit.paragraph;
      const expected=pendingEdit.source??(previous.source.slice(0,previous.from16)+
        pendingEdit.text+previous.source.slice(previous.to16));
      const next=continuePendingProse?.(expected,nativeDocument.surface.pendingOffset,action);
      if(next){
        awaitSourcePosition(next,action.started);
        pendingEdit.bootstrap=true;
        return true;
      }
    }
    if(pendingEdit){
      const last=queuedInput.at(-1);
      // Formula delimiters and script keys are interpreted individually. Even
      // plain text after a queued delimiter can arrive at a math caret.
      const changesMode=entry=>entry.paste||/[$\\^_]/.test(entry.insert??'');
      if(surface.caret?.kind==='text'&&action.insert&&last?.insert&&!changesMode(action)&&
        !queuedInput.some(changesMode))last.insert+=action.insert;
      else queuedInput.push(action);
      return true;
    }
    // Replay Tab in order with text still awaiting native measurement.
    if(action.tableTab){
      if(!current()||!observation||!surface.caret?.paragraph?.tableCell)return false;
      const backward=action.tableTab==='previous';
      if(!nativeDocument.moveTableCell(backward))
        return !backward&&surface.anchor===surface.caret&&appendTableRow?.();
      paintSurfaceSelection(true);
      positionInput(true);
      return true;
    }
    if(action.lineBreak)return submitLineBreak(action);
    if(startingText()&&action.insert==='\\'&&!action.paste){
      showTextCommands?.(input);
      return true;
    }
    if(draftInput?.kind==='formula'&&action.insert==='\\'&&!action.paste){
      const draft=draftInput;
      showTextCommands?.(input,{insertTemplate:insert=>draftInput===draft&&
        commitDraftInput({insert,started:performance.now()},nativeDocument.surface)});
      return true;
    }
    if(draftInput)return commitDraftInput(action,surface);
    if(!surface.caret)return false;
    if(!current()||!observation)return false;
    if(replaceMixedSelection(action))return true;
    if(action.insert==='\\'&&!action.paste&&surface.caret.kind==='text'){
      showTextCommands?.(input);
      return true;
    }
    if(action.paste&&action.html&&surface.caret.kind==='text'){
      const edit=commitInlinePaste?.(...surface.range,action.html,action.mode);
      if(edit)return awaitSourcePosition(edit,action.started);
    }
    if(action.paste&&!action.insert)return false;
    if(action.paste&&/[\r\n]/.test(action.insert)&&surface.caret.kind==='text'){
      const edit=commitTextLines?.(...surface.range,action.insert);
      return edit?awaitSourcePosition(edit,action.started):false;
    }
    if(['$','$$'].includes(action.insert)&&!action.paste){
      if(surface.caret.kind==='math'){
        if(surface.caret.formula.kind==='displayMath'&&action.insert==='$'){
          draftInput={kind:'close-display'};
          targetStatus.textContent=t('再输入一个 $ 退出行间公式','Type another $ to close the display formula');
          return true;
        }
        return finishFormula();
      }
      if(startFormula(action.insert==='$$'))return true;
    }
    if(!action.paste&&surface.caret.kind==='math'&&surface.caret===surface.anchor&&['^','_'].includes(action.insert)){
      draftInput={kind:'script',marker:action.insert};
      targetStatus.textContent=action.insert==='^'?t('输入一个上标字符','Type one superscript character'):
        t('输入一个下标字符','Type one subscript character');
      return true;
    }
    const edit=editSelection(action);
    if(!edit&&replaceParagraphSelection(action))return true;
    if(!edit&&!action.insert&&surface.caret===surface.anchor&&surface.caret.kind==='text'){
      const {stops,index,caret}=surface;
      const pair=action.backward?[stops[index-1],caret]:[caret,stops[index+1]];
      const joined=commitParagraphJoin?.(...pair);
      if(joined)return awaitSourcePosition(joined,action.started);
    }
    inputStart=action.started;
    return commitSurface(edit);
  }
  function clearQueuedInput() {
    pendingEdit=null;
    pendingLatency=null;
    queuedInput.length=0;
  }
  function selectedSource() {
    const [from,to]=nativeDocument.surface.range;
    if(!from||from===to)return null;
    if(from.kind==='text'||to.kind==='text'||!sameFormula(from,to)){
      const ranges=nativeDocument.structuralRanges(from,to);
      return ranges.length?ranges.map(({paragraph,formula,table,from,to})=>table?
        table.owner.source.slice(table.from16,table.to16):formula?
        formula.source.slice(formula.outerFrom16,formula.outerTo16):paragraph.parts.map(part=>{
        const start=Math.max(part.from16,from),end=Math.min(part.to16,to);
        if(end<=start)return '';
        if(part.kind==='break')return '\n';
        if(part.offsets)return part.text.slice(part.offsets.indexOf(start-part.from16),part.offsets.indexOf(end-part.from16));
        return paragraph.text.slice(start,end);
      }).join('')).join('\n\n'):null;
    }
    if(from.kind==='math'&&from.formula===to.formula&&from.slot.id===to.slot.id)
      return from.slot.raw.slice(from.local,to.local);
    return null;
  }
  function cutSelection(){
    const action={backward:true,started:performance.now()};
    if(replaceMixedSelection(action))return true;
    const edit=editSelection(action);
    return edit?commitSurface(edit):replaceParagraphSelection(action);
  }
  function clipboardSelection(){
    if(richEditing||!active||!nativeEditing||!isDocumentMode?.()||!primary&&document.activeElement!==input)return null;
    const {caret,anchor}=nativeDocument.surface,frame=observation;
    const valid=()=>!richEditing&&current()&&frame&&observation===frame&&!pendingEdit&&
      nativeDocument.surface.caret===caret&&nativeDocument.surface.anchor===anchor;
    const text=valid()?selectedSource():null;
    return {
      text,
      html:text!==null&&useTextSelection(true)?serializeTextSelection?.():null,
      cut:()=>valid()&&cutSelection(),
      paste:({text,html,mode})=>{
        if(!valid()||!text&&!html)return false;
        input.focus({preventScroll:true});
        return submitInput({insert:text,html,mode,paste:true,started:performance.now()});
      },
    };
  }
  function leaveFile(){
    if(!current()||!observation||pendingEdit)return false;
    const target=continuationRegion?.(nativeDocument.surface.caret);
    if(!target)return false;
    if(!nativeDocument.selectRegion(target)){
      if(!target.empty)return false;
      draftInput={kind:'initial',region:target};
      renderer.clearCaret();
      targetStatus.textContent=t('继续编辑 ','Continue editing ')+target.path;
      return true;
    }
    draftInput=null;
    paintSurfaceSelection(true);
    positionInput();
    return true;
  }
  function chooseNativeDelimiters(rightFirst){
    const {surface}=nativeDocument;
    const caret=surface.caret,anchor=surface.anchor,snapshot=observation;
    input.focus({preventScroll:true});
    void readDelimiterPair(input.getBoundingClientRect(),rightFirst,null,input).then(pair=>{
      if(!pair||!current()||observation!==snapshot||surface.caret!==caret||surface.anchor!==anchor)return;
      inputStart=performance.now();
      commitSurface(surface.wrapFence?.(pair));
    });
    return true;
  }
  for(const type of ['copy','cut']){
    input.addEventListener(type,event=>{
      const selection=clipboardSelection(),text=selection?.text??null;
      if(text===null||!event.clipboardData)return;
      if(type==='cut'){
        if(!selection.cut())return;
      }
      event.clipboardData.setData('text/plain',text);
      if(selection.html)event.clipboardData.setData('text/html',selection.html);
      event.preventDefault();
    });
  }
  input.addEventListener('paste',event=>{
    if(!nativeEditing||!event.clipboardData)return;
    if(inputComposition?.ended)finishComposition();
    event.preventDefault();
    const text=event.clipboardData.getData('text/plain'),html=event.clipboardData.getData('text/html');
    if(text||html)submitInput({insert:text,html,paste:true,started:performance.now()});
  });
  let inputComposition=null;
  function commitComposition(composition){
    if(composition.committed||!composition.text)return;
    composition.committed=Boolean(submitInput({insert:composition.text,started:performance.now()}));
  }
  function finishComposition(){
    if(inputComposition?.ended)commitComposition(inputComposition);
    inputComposition=null;
  }
  input.addEventListener('compositionstart', () => {
    finishComposition();
    inputStart=0;
    input.scrollLeft=0;
    inputComposition={text:'',ended:false,committed:false};
    compositionField=input;
    input.dataset.composing='true';
    renderer.clearCaret();
  });
  input.addEventListener('compositionend', event => {
    compositionField=null;
    const composition=inputComposition??{committed:false};
    composition.text=event.data||'';
    composition.ended=true;
    inputComposition=composition;
    delete input.dataset.composing;
    input.value='';
    if(!composition.text)paintSurfaceSelection();
    queueMicrotask(()=>{
      if(inputComposition!==composition)return;
      commitComposition(composition);
      void refresh();
    });
  });
  input.addEventListener('input', event => {
    const composition=inputComposition;
    if(event.isComposing||event.inputType==='insertCompositionText'||(composition&&!composition.ended))return;
    const insert=event.data??input.value;
    input.value='';
    if(composition){
      const replay=event.inputType==='insertFromComposition'||insert===composition.text;
      if(replay){
        composition.text||=insert;
        commitComposition(composition);
        // Some text services emit both a labelled completion and one plain
        // echo. A fresh key, paste or composition is a new editing intention.
        // Chromium exposes some IME completion types as the empty string.
        // Only a plain insertion consumes the optional plain-text echo.
        if(event.inputType==='insertText')inputComposition=null;
        return;
      }
      commitComposition(composition);
      inputComposition=null;
    }
    if(insert&&!composing())submitInput({insert,started:inputStart||performance.now()});
  });
  input.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || (inputComposition&&!inputComposition.ended))return;
    if (!nativeEditing || !acceptsInput()) return;
    const {surface}=nativeDocument;
    if(inputComposition?.ended&&!['Shift','Control','Meta','Alt','AltGraph'].includes(event.key))finishComposition();
    if (!event.metaKey && !event.ctrlKey && !event.altKey && [...event.key].length===1){
      inputStart=performance.now();
    }
    const mod = event.metaKey || event.ctrlKey;
    if(draftInput&&(['Escape','Backspace','Delete','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key)||
      (mod&&['z','y'].includes(event.key.toLowerCase())))){
      if(!startingText()||event.key==='Escape')cancelDraftInput();
      event.preventDefault();
      return;
    }
    if (mod && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      clearQueuedInput();
      surface.clearPending();
      history?.(event.shiftKey ? 'redo' : 'undo');
      return;
    }
    if (mod && event.key.toLowerCase() === 'y') {
      event.preventDefault();
      clearQueuedInput();
      surface.clearPending();
      history?.('redo');
      return;
    }
    if(event.key==='Tab'&&!mod&&!event.altKey&&surface.caret?.kind==='text'){
      event.preventDefault();
      if(surface.caret.paragraph.tableCell){
        submitInput({tableTab:event.shiftKey?'previous':'next'});
      }else if(event.shiftKey){
        if(current()&&observation&&!pendingEdit){
          const edit=surface.erase(true,{indent:true});
          if(edit){inputStart=performance.now();commitSurface(edit);}
        }
      }else {
        submitInput({insert:'    ',started:performance.now()});
      }
      return;
    }
    if(!event.shiftKey&&!pendingEdit&&current()&&observation&&
        ['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(event.key)){
      const script=surface.clearEmptyScript?.();
      if(script){event.preventDefault();commitSurface(script);return;}
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      if (!pendingEdit&&nativeDocument.move(event.key==='ArrowLeft'?-1:1,event.shiftKey)) {
        paintSurfaceSelection(true);
        positionInput();
      }
      return;
    }
    if(['ArrowUp','ArrowDown','PageUp','PageDown'].includes(event.key)){
      event.preventDefault();
      const jumpPage=event.key.startsWith('Page'),pageTops=new Map();
      const scale=zoomPercent/100*CSS_PER_SP;
      const positions=jumpPage?{height:Math.max(1,panel.clientHeight-24),position:stop=>{
        if(!pageTops.has(stop.page))pageTops.set(stop.page,
          pages.querySelector(`[data-native-page="${stop.page}"] canvas`)?.getBoundingClientRect().top);
        return pageTops.get(stop.page)+(stop.top+stop.bottom)/2*scale;
      }}:undefined;
      if(!pendingEdit&&nativeDocument.moveVertical(
        event.key.endsWith('Up')?-1:1,event.shiftKey,jumpPage,positions)){
        paintSurfaceSelection(true);
        positionInput(true);
      }
      return;
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      if(!pendingEdit&&nativeDocument.move(event.key==='Home'?-1e6:1e6,event.shiftKey)){
        paintSurfaceSelection(true);
        positionInput();
      }
      return;
    }
    if (event.key === 'Backspace' || event.key === 'Delete') {
      event.preventDefault();
      submitInput({backward:event.key==='Backspace',started:performance.now()});
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      clearQueuedInput();
      draftInput=null;
      input.blur();
      return;
    }
    if(event.key==='Enter'&&!mod&&!event.altKey){
      event.preventDefault();
      const kind=pendingEdit?(pendingEdit.formula?'math':'text'):surface.caret?.kind;
      if(kind)submitInput({lineBreak:kind==='math'?'formula':'paragraph',started:performance.now()});
    }
  });
  let unlisten=null;
  let eventsLive=false;
  let initialEvents=null,liveSession=null;
  const layoutDelivery=nativeLayoutDelivery({session:()=>session,invoke,deliver(event){receiveEvent(event);renderStatus();},fail});
  const eventOrder=nativeEventOrder(layoutDelivery.accept,()=>fail({code:'event_overflow',message:'Missing native layout events'}));
  if(eventApi?.listen){
    eventApi.listen('lineae-native-tex',({payload})=>{
      if(!active||!payload||payload.sessionId!==session)return;
      if(initialEvents){initialEvents.push(payload.event);return;}
      // Before the handoff, the host retains the complete ordered queue.
      if(liveSession!==session)return;
      eventOrder.accept(payload.event);
    }).then(fn=>{unlisten=fn;eventsLive=true;}).catch(()=>{});
  }
  const pdf=installNativePdf({host:pages,onPaint:revision=>{
    if(!active||mode!=='pdf')return;
    renderedRevision=revision;pdfRendered=revision;if(!terminal&&revision>=sourceRevision)error='';
    renderStatus();syncParagraphFrame();syncPageGuides();onPageFrame?.();
  },onError:failure=>{if(active&&mode==='pdf')fail(failure);}});
  const renderer=installNativePages({host:pages,canPresent,
    previewEmptyRoots:()=>Boolean(mountedSplit && sentSnapshot?.emptyRoots),
    canWarmParagraph(message){
      if(!overlay || !isDocumentMode())return true;
      const owner=richSources.get(message.versions.source_revision)?.owners?.get(message.par_id);
      // Both environments need a complete layout: sibling labels in a list
      // and column widths and rules in a table can change together.
      return Boolean(owner && !owner.listParagraphs && !owner.table);
    },
    paragraphIndent:()=>{
      if(!engineToggle||!richEditor)return 0;
      const style=getComputedStyle(richEditor),value=style.getPropertyValue('--tex-paragraph-indent').trim();
      const [,amount,unit]=/^([\d.]+)(pt|px|em)$/.exec(value)??[];
      return Number(amount)*(unit==='pt'?96/72:unit==='em'?parseFloat(style.fontSize):1);
    },
    foldLabel:(path,skipped)=>path+' · '+t('已折叠，点击展开','Folded; click to expand')+
      (skipped.length?' · '+t('隐藏页 ','Hidden pages ')+skipped.join(', '):''),
    onExpandFile:path=>document.dispatchEvent(new CustomEvent('lineae-toggle-project-file',{detail:{path}})),
    getFont:key=>invoke('native_tex_font',{sessionId:session,key}),
    getTypeOneFont:key=>invoke('native_tex_type_one_font',{sessionId:session,key}),
    getRaster:file=>sentSnapshot?.dependencySignature===wantedSnapshot?.dependencySignature
      ? stagedRaster(sentSnapshot,file) : null,
    onFrame:()=>{syncParagraphFrame();syncPageGuides();onPageFrame?.();},
    onPaint:revision=>{
      if(!active||mode!=='canvas')return;
      renderedRevision=revision;if(!terminal&&revision>=sourceRevision)error='';renderStatus();
      syncCaret();
    },
    onError:(failure,revision)=>{if(active&&mode==='canvas')void fallback(failure,revision);},
    onImageHit:(path,revision)=>{
      if(acceptsInput()&&current()&&hasGeometry()&&revision===sourceRevision)focusImage?.(path);
    },
    onDrawingHit:(drawing,stamp)=>{
      if(acceptsInput()&&current()&&hasGeometry()&&observation?.stamp.sessionId===stamp.sessionId&&
         observation.stamp.sourceRevision===stamp.sourceRevision)openMeasuredDrawing?.(drawing);
    },
    onReferenceHit:(reference,stamp,event)=>{
      if(nativeEditing&&acceptsInput()&&current()&&hasGeometry()&&!pendingEdit&&observation?.stamp.sessionId===stamp.sessionId&&
        observation.stamp.sourceRevision===stamp.sourceRevision&&navigateReference?.(reference))event.preventDefault();
    },
    proseRanges:(from,to)=>nativeDocument.proseRanges(resolveEndpoint(from),resolveEndpoint(to)),
    onMathHit:async(hit,stamp,origin,sameGesture)=>{
      if(!acceptsInput()||!current()||!hasGeometry()||!observation||
          stamp.sessionId!==observation.stamp.sessionId||
          stamp.sourceRevision!==observation.stamp.sourceRevision)return;
      const head=resolveEndpoint(hit),anchor=origin?resolveEndpoint(origin):head;
      if(!head||!anchor||head.kind!==anchor.kind)return false;
      if((anchor.kind==='text'||head.kind==='text')&&!nativeEditing)return false;
      if(engineToggle && richEditor && isDocumentMode()){
        const bounds=renderer.blockAnchor(hit);
        const valid=()=>sameGesture()&&active&&session===stamp.sessionId&&
          sourceRevision===stamp.sourceRevision&&current()&&isDocumentMode();
        if(!valid())return false;
        if(head.kind==='text' && selectText?.(anchor,head)){
          showRichEditor(bounds.page);
          richEditor.focus();
          overlay.reveal(null,bounds.y,bounds.x);
          return 'rich';
        }
        if(head.kind==='math'){
          const focused=await focusMathSlot?.(anchor,head,valid,()=>showRichEditor(bounds.page));
          if(focused?.field&&valid()){
            overlay.reveal(focused.field.closest('.math-display,p,h1,h2,h3,h4,h5,h6'),bounds.y,bounds.x);
            return 'rich';
          }
        }
        return false;
      }
      if(nativeEditing){
        if(pendingEdit)return false;
        if(!nativeDocument.select(anchor,head))return false;
        draftInput=null;
        inputStart=performance.now();
        positionInput();
        input.focus({preventScroll:true});
        paintSurfaceSelection(true);
        return true;
      }
      const focused=await focusMathSlot?.(anchor,head,()=>
        sameGesture()&&active&&session===stamp.sessionId&&sourceRevision===stamp.sourceRevision&&
        wantedSnapshot?.signature===sentSnapshot?.signature);
      if(focused?.field&&sameGesture())bindCaret(focused.field,head.formula);
      return Boolean(focused);
    },
  });
  function syncCaret() {
    if(!observation||observation.kind==='text'||!mirror||!current()||document.activeElement!==mirror.field)return;
    const formula=[...observation.projection.owners.values()].find(({formula})=>
      formula&&formula.kind===mirror.kind&&formula.ordinal===mirror.ordinal&&
      formula.filePath===mirror.filePath)?.formula;
    if(!formula||formula.math.atoms.length>200||!matchesRichFormula(mirror.field,formula))return;
    const range=mirror.field.selection.ranges[0];
    if(!range)return;
    const model=mirror.field._mathfield?.model;
    if(!model)return;
    if(mirror.formula!==formula||mirror.model!==model){
      mirror.formula=formula;mirror.model=model;mirror.targets=nativeCaretTargets(model,formula);
    }
    if(range[0]!==range[1]){
      renderer.showSelection(mirror.targets.get(range[0]),mirror.targets.get(range[1]));
      return;
    }
    const target=mirror.targets.get(mirror.field.position);
    if(target)renderer.showCaret(target);
  }
  function bindCaret(field,formula){
    mirror?.lifetime.abort();
    const lifetime=new AbortController();
    mirror={field,lifetime,kind:formula.kind,ordinal:formula.ordinal,filePath:formula.filePath};
    field.addEventListener('selection-change',()=>requestAnimationFrame(syncCaret),{signal:lifetime.signal});
  }
  function current() {
    return richRefreshFrame===null && active && session!==null && !opening && !composing() && updating!==generation && exporting!==generation &&
      capturing!==generation && !terminal && !error && wantedSnapshot?.signature===sentSnapshot?.signature &&
      wantedSource===sentSource && renderedRevision===sourceRevision;
  }
  function updateDocumentControls(snapshot){
    const drawings=snapshot?listTikzDrawings?.()??[]:[];
    const drawingKey=JSON.stringify(drawings);
    if(drawingKey!==lastDrawings){
      const selected=tikzSelect.value;
      tikzSelect.replaceChildren(...drawings.map(({position,label},index)=>
        new Option(drawings.length>1?`${index+1}. ${label}`:label,String(position))));
      if(drawings.some(drawing=>String(drawing.position)===selected))tikzSelect.value=selected;
      lastDrawings=drawingKey;
    }
    tikzSelect.hidden=drawings.length<2;
    tikzEdit.hidden=drawings.length===0;
    availableBlocks=snapshot?listSourceBlocks?.()??[]:[];
    const sourceBlocksKey=JSON.stringify(availableBlocks.map(({path,from,to,label})=>[path,from,to,label]));
    if(sourceBlocksKey!==lastSourceBlocks){
      const selected=sourceBlock.value;
      sourceBlock.replaceChildren(...availableBlocks.map(({path,from,label})=>new Option(`${path} · ${label}`,`${path}:${from}`)));
      if([...sourceBlock.options].some(option=>option.value===selected))sourceBlock.value=selected;
      lastSourceBlocks=sourceBlocksKey;
    }
    labelSourceBlockEdit();
    sourceBlock.hidden=availableBlocks.length<2;
    sourceBlockEdit.hidden=availableBlocks.length===0;
  }
  function renderStatus() {
    // Changing the preview controls can move the page and its IME anchor.
    if(inputComposition&&!inputComposition.ended)return;
    if(foldsDirty&&nativeEditing&&acceptsInput()&&current()&&observation)refreshFoldView();
    exportButton.disabled=!current();
    targetButton.disabled=!acceptsInput()||!current()||!hasGeometry()||targeting===generation;
    editButton.disabled=!current()||!hasGeometry()||!observation;
    const ready=current();
    // Keep the paper origin stationary while TeX is catching up. Disabling
    // these actions preserves their space through ordinary typing and IME.
    for(const control of [tikzEdit,tikzSelect,sourceBlockEdit,sourceBlock])control.disabled=!ready;
    const snapshot=active && isDocumentMode?.() ? (ready ? sentSnapshot : controlsSnapshot) : null;
    if(snapshot!==controlsSnapshot){
      controlsSnapshot=snapshot;
      updateDocumentControls(snapshot);
    }
    startText.hidden=engineToggle||!primary||!acceptsInput()||!current()||Boolean(observation)||!canStartText?.();
    if(engineToggle){
      const exportHidden=!active;
      if(exportButton.hidden!==exportHidden){
        exportButton.hidden=exportHidden;
        fileTools?.refreshLayout?.({remeasure:true});
      }
      controls.hidden=[...controls.children].every(control=>control.hidden);
      status.hidden=true; // Engine-toggle workspaces already expose failures in document status.
      targetStatus.hidden=true;
    }
    editButton.setAttribute('aria-pressed',String(nativeEditing));
    const canRefreshTargets=nativeEditing||(!sentSnapshot?.files?.length&&sentSource.length<=32*1024);
    if(!richEditing&&targetArmed&&!targetButton.disabled&&canRefreshTargets&&targetTimer===null&&
        (lastTarget?.sessionId!==session||lastTarget?.sourceRevision!==sourceRevision||
         lastTarget?.signature!==sentSnapshot?.signature)){
      targetTimer=setTimeout(()=>{
        targetTimer=null;
        if(!richEditing&&targetArmed&&!targetButton.disabled)void observe();
      },nativeEditing?0:350);
    }
    button.setAttribute('aria-pressed',String(active));
    if(engineToggle){
      button.disabled=Boolean(inputComposition&&!inputComposition.ended||pendingEdit||queuedInput.length);
      button.dataset.engine=primaryRequested?'lua':'xe';
      button.textContent=primaryRequested?'LuaLaTeX':'XeLaTeX';
      button.setAttribute('aria-label',t('排版引擎','Typesetting engine')+' '+button.textContent);
    }else if(primary)button.textContent=active?t('退出原生文档','Leave native document'):t('原生文档','Native document');
    else button.textContent=active?t('关闭 LuaLaTeX 预览','Close LuaLaTeX preview'):t('LuaLaTeX 预览（实验）','LuaLaTeX preview (experimental)');
    panel.dataset.state=error?'error':ready?'current':active?'stale':'off';
    onStatusChange?.(active?error:'',active&&!error&&!ready&&exporting!==generation);
    panel.dataset.renderer=mode;
    panel.dataset.editing=String(nativeEditing&&acceptsInput());
    status.textContent=error?t('原生预览不可用：','Native preview unavailable: ')+error:
      opening?t('正在启动 LuaLaTeX…','Starting LuaLaTeX…'):
      exporting===generation?t('正在导出已确认版本的 PDF…','Exporting the confirmed PDF revision…'):
      current()?t('已显示源码修订 ','Showing source revision ')+sourceRevision+(mode==='pdf'?' · PDF':''):
      t('排版中；现有画面可能过期。编辑可以继续。','Typesetting; the last frame may be stale. Editing can continue.');
  }
  function relocalize() {
    typeset.textContent=t('编译排版','Typeset');
    typeset.title=t('按当前编译结果排版。按 Esc 返回常规编辑。','Use compiled positions. Press Esc to return to normal editing.');
    titleBlock?.localize();
    if(active)syncParagraphFrame();
    heading.textContent=t('LuaLaTeX 原生排版预览','Native LuaLaTeX preview');
    notice.textContent=t('此处显示 LuaLaTeX 输出。已核对位置的文字和公式可直接编辑。',
      'This view shows LuaLaTeX output. Text and formulas with verified positions can be edited here.');
    if(!fileTools)exportButton.textContent=t('导出干净 PDF','Export clean PDF');
    tikzSelect.setAttribute('aria-label',t('TikZ 图形','TikZ drawing'));
    tikzEdit.textContent=t('编辑 TikZ','Edit TikZ');
    sourceBlock.setAttribute('aria-label',t('LaTeX 源码块','LaTeX source block'));
    labelSourceBlockEdit();
    closeButton.textContent=t('关闭','Close');
    targetButton.textContent=t('定位公式光标（实验）','Target formula caret (experimental)');
    editButton.textContent=nativeEditing?t('退出原生输入','Leave native input'):t('原生输入（实验）','Native input (experimental)');
    startText.textContent=t('开始输入','Start typing');
    editButton.title=t('在原生排版页面上直接输入；ProseMirror 继续保存历史。','Type directly on native pages; ProseMirror keeps the history.');
    renderStatus();
  }
  async function stop() {
    invalidateTypeset(true);
    titleBlock?.reset();
    leaveRichEditor();
    generation++;captureAgain=false;pollEpoch++;eventOrder.reset();layoutDelivery.reset();liveSession=null;active=false;opening=false;error='';capturing=null;terminal=false;
    clearTimeout(timer);clearTimeout(pollTimer);
    syncPresentation();
    publishDiagnostics([]);
    const previous=session;session=null;
    resetParagraphFrames();
    wantedSnapshot=null;sentSnapshot=null;wantedSource='';sentSource='';
    observation=null;targetStatus.textContent='';
    outlineTarget=null;
    positions.close();foldsDirty=false;
    nativeEditing=false;draftInput=null;nativeDocument.reset();
    input.blur();input.value='';
    delete input.dataset.composing;
    clearQueuedInput();
    pendingLatency=null;inputStart=0;latency.length=0;delete panel.dataset.latencySamples;
    delete panel.dataset.latencyP50;delete panel.dataset.latencyP95;delete panel.dataset.latencyP99;
    delete panel.dataset.latencyLastTransaction;
    delete panel.dataset.latencyLastGeometry;
    delete panel.dataset.latencyLastRepaint;
    delete panel.dataset.latencySegments;
    delete panel.dataset.latencyRoutes;
    compositionField=null;
    inputComposition=null;
    richComposition=null;
    mirror?.lifetime.abort();mirror=null;
    targetArmed=false;lastTarget=null;clearTimeout(targetTimer);targetTimer=null;
    pendingDiagnostics=[];captureRecovery=null;
    renderer.reset();pdf.reset();mode='canvas';pdfWanted=null;pdfLayout=null;pdfRendered=-1;renderedRevision=-1;renderStatus();
    pdfGeometryAvailable=false;recordedVersions=null;recordedPages.clear();
    delete panel.dataset.fallbackReason;
    if(previous!==null) {
      try {await invoke('native_tex_close',{sessionId:previous});}
      catch(failure) {console.warn('Native TeX close:',failure);}
    }
  }
  function fail(failure) {
    if(['engine_exit','engine_io','timeout','session_closed','stale_session','event_overflow','protocol'].includes(failure?.code))
      terminal=true;
    error=String(failure?.message??failure);
    reportFailure(failure);
    clearQueuedInput();
    renderStatus();
  }
  // The instrumented pass may exhaust memory on a book or fail in the
  // image backend while ordinary LuaLaTeX compiles the same source bytes.
  // Keep the current paper until PDF.js has prepared the visible replacement.
  async function recoverCapture(revision,detail,diagnostics){
    if(captureRecovery?.revision===revision || !active || revision!==sourceRevision || !canPresent(revision))return;
    const target={revision,presented:false};
    captureRecovery=target;
    const current=()=>captureRecovery===target && active && !terminal && sourceRevision===revision &&
      canPresent(revision) && wantedSnapshot?.signature===sentSnapshot?.signature;
    try{
      const bytes=await invoke('native_tex_render_pdf',{sessionId:session,sourceRevision:revision});
      if(!current())return;
      const views=await pdf.show(bytes,revision,current);
      if(!current())return;
      if(!views){publishDiagnostics(diagnostics);return;}
      target.presented=true;
      mode='pdf';pdfWanted=null;pdfGeometryAvailable=false;observation=null;
      renderer.reset({clear:false});
      renderedRevision=pdfRendered=revision;error='';publishDiagnostics([]);
      panel.dataset.fallbackReason=detail;
      syncParagraphFrame();renderStatus();syncPageGuides();onPageFrame?.();
    }catch(problem){
      if(!current()||problem?.code==='revision_mismatch')return;
      // An unsuccessful clean compile does not grant geometry or replace
      // the original TeX diagnostic with a generic PDF failure.
      if(['timeout','engine_exit','session_closed','engine_io'].includes(problem?.code))fail(problem);
      else publishDiagnostics(diagnostics);
    }
  }
  async function fallback(failure,revision) {
    if(mode==='canvas'){
      panel.dataset.fallbackReason=String(failure?.message??failure).slice(0,300);
      mode='pdf';renderer.suspend();
    }
    if(!Number.isSafeInteger(revision)||revision<0){fail(failure);return;}
    if(pdfWanted&&revision<pdfWanted.revision)return;
    const layout=pdfLayout?.versions.source_revision===revision?pdfLayout:null;
    if(!pdfWanted||revision!==pdfWanted.revision||
      (layout&&layout.versions.layout_version!==pdfWanted.layout?.versions.layout_version)){
      pdf.cancelPending();
      pdfWanted={revision,layout,done:false};
    }
    if(pdfWanted.done)return;
    if(pdfAttempt?.generation===generation&&pdfAttempt?.sessionId===session)return;
    const attempt=generation;
    const flight={generation:attempt,sessionId:session};
    pdfAttempt=flight;renderStatus();
    try {
      const live=()=>active&&attempt===generation&&flight.sessionId===session;
      while(live()&&pdfWanted&&!pdfWanted.done&&canPresent(pdfWanted.revision)) {
        const target=pdfWanted;
        const current=()=>live()&&target===pdfWanted;
        try {
          const args={sessionId:flight.sessionId,sourceRevision:target.revision};
          let bytes,registeredLayout;
          if(target.layout && !cropsOutputPage(sentSource)){
            // The host checks both revisions and retains the only permitted
            // path. Frontend never requests a file by name.
            const layout=target.layout,geometry=new Map(recordedPages);
            try {
              bytes=await invoke('native_tex_pdf',{...args,layoutVersion:layout.versions.layout_version});
              registeredLayout={layout,geometry};
            }
            catch {/* The captured PDF may have expired; compile a clean copy. */}
          }
          if(!current())continue;
          if(!canPresent(target.revision))break;
          bytes??=await invoke('native_tex_render_pdf',args);
          if(!current())continue;
          if(!canPresent(target.revision))break;
          const views=await pdf.show(bytes,target.revision,()=>current()&&canPresent(target.revision));
          if(current()&&!canPresent(target.revision))break;
          if(current()&&views){
            observation=null;
            renderer.reset({clear:false});
            pdfGeometryAvailable=Boolean(registeredLayout&&
              renderer.bindPdfLayout(registeredLayout.layout,registeredLayout.geometry,views));
            syncParagraphFrame();
            renderStatus();
          }
        }catch(problem){
          if(attempt!==generation||flight.sessionId!==session)return;
          if(current()&&!canPresent(target.revision))break;
          if(problem?.code!=='revision_mismatch'&&target===pdfWanted){fail(problem);return;}
        }
        target.done=true;
      }
    }finally{if(pdfAttempt===flight)pdfAttempt=null;}
  }
  async function flush() {
    if(!active || terminal || session===null || !wantedSnapshot || updating===generation || exporting===generation ||
      capturing===generation || composing() || wantedSnapshot.signature===sentSnapshot?.signature)return;
    const attempt=generation;
    updating=attempt;renderStatus();
    try {
      while(active && attempt===generation && !terminal && wantedSnapshot?.signature!==sentSnapshot?.signature) {
        const snapshot=wantedSnapshot;
        const changedEntry=snapshot.mainFile!==sentSnapshot.mainFile;
        const files=!changedEntry&&snapshot.compilerKey===sentSnapshot.compilerKey&&snapshot.dependencySignature===sentSnapshot.dependencySignature?undefined:snapshot.compilerFiles;
        const sample=pendingLatency;
        try {
          const result=await invoke('native_tex_update',{sessionId:session,source:snapshot.compilerSource,files,language:getLanguage(),
            mainFile:changedEntry?snapshot.mainFile:undefined,spanPaths:spanPaths(snapshot)});
          if(attempt!==generation){
            if(result.sessionId)await invoke('native_tex_close',{sessionId:result.sessionId}).catch(()=>{});
            return;
          }
          const restarted=result.sessionId&&result.sessionId!==session;
          if(sample&&sample===pendingLatency){
            sample.signature=snapshot.signature;
            sample.revision=result.sourceRevision;
            sample.route=restarted?'restart':files?'project':result.routed??'unknown';
          }
          if(restarted){
            pendingDiagnostics=[];captureRecovery=null;
            session=result.sessionId;pollEpoch++;eventOrder.reset();layoutDelivery.reset();renderedRevision=-1;pdfRendered=-1;pdfWanted=null;pdfLayout=null;
            mode='canvas';delete panel.dataset.fallbackReason;
            pdfGeometryAvailable=false;recordedVersions=null;recordedPages.clear();
            renderer.reset({clear:false});pdf.reset({clear:false});resetParagraphFrames(true);
            void poll(attempt,pollEpoch);
          }
          if(observation&&snapshot.signature!==sentSnapshot.signature){
            observation=null;targetStatus.textContent='';
          }
          sentSource=snapshot.source;sentSnapshot=snapshot;sourceRevision=result.sourceRevision;recordSource(result,snapshot);error='';
          while(futureFrames.length && futureFrames[0].versions.source_revision<=sourceRevision)applyEvent(futureFrames.shift());
          if(composing())break;
        } catch(failure) {
          if(attempt!==generation)return;
          fail(failure);
          // A held empty display-math snapshot can fail to compile. Keep the
          // later committed equation moving instead of stranding the preview.
          if(terminal || wantedSnapshot?.signature===snapshot.signature)break;
        }
      }
    } finally {if(updating===attempt)updating=null;if(attempt===generation)renderStatus();}
  }
  async function readSnapshot() {
    const input=getSnapshot?await getSnapshot():{source:getSource(),mainFile:'main.tex'};
    const snapshot=getSnapshot&&engineToggle?withEmptyWritingPaper(input):input;
    const lua=luaCtexCompiler(snapshot);
    const compiled=lua?{...snapshot,source:lua.compileText(snapshot.source),files:lua.files}:snapshot;
    const bibliography=suppliedBibliography(compiled);
    const compileText=text=>{
      const adapted=lua?lua.compileText(text):text;
      return bibliography?bibliography.compileText(adapted):adapted;
    };
    return {...snapshot,authoredSource:input.source,signature:snapshot.signature??snapshot.source,compileText,compilerKey:lua?.key,
      emptyRoots:/\\sqrt\s*\{\s*\}/.test(snapshot.source) && !/\\surd\b/.test(snapshot.source),
      compilerSource:compileText(snapshot.source),
      compilerFiles:bibliography?.files??compiled.files};
  }
  function needsHanMetrics(){
    return !singleDom && active && engineToggle && !richComposition?.isConnected && isDocumentMode() &&
      richEditor?.hasAttribute('data-native-song') && !richEditor.hasAttribute('data-native-ctex');
  }
  function syncSnapshotMetrics(snapshot,doc){
    // A slow asset read may still be useful to the compositor, but its
    // preamble must not move a newer paragraph back to the old font/indent.
    if(!singleDom && (!isDocumentMode() || doc===richEditor?.editor?.state.doc))syncEditMetrics(snapshot.source);
  }
  function refresh(transaction) {
    if(transaction?.docChanged||!transaction&&compiledLayout?.active())invalidateTypeset();
    // A toolbar insertion can commit the empty document without typing.
    if(transaction?.docChanged&&startingText()&&!canStartText?.())cancelDraftInput();
    if(transaction?.docChanged)titleBlock?.invalidate();
    if(transaction?.docChanged && getSource && needsHanMetrics() && transaction.steps.some(step=>{
      const fragment=step.slice?.content;
      return fragment && /\p{Script=Han}/u.test(fragment.textBetween(0,fragment.size,' ',node=>node.attrs.latex??''));
    }))syncEditMetrics(getSource());
    if(richEditing||observingDocument()){
      exportButton.disabled=true;
      if(richRefreshFrame===null)
        richRefreshFrame=requestAnimationFrame(()=>{richRefreshFrame=null;void captureRichFrame();});
      return;
    }
    return captureRichFrame();
  }
  // Read the document binding again at publication. An IME commit, another
  // edit or a session restart can all happen after the IPC event arrived.
  function scheduleProse(){
    if(!active || !observingDocument() || proseTask!==null)return;
    const publish=()=>{
      proseTask=null;
      const snapshot=wantedSnapshot,layout=unpaintedLayout,doc=snapshot?.richDocument;
      if(!active || !observingDocument() || !doc || terminal || opening || error ||
          composing() || richComposition?.isConnected || richRefreshFrame!==null || capturing===generation ||
          !layout || layout.versions!==recordedVersions || snapshot.signature!==sentSnapshot?.signature ||
          doc!==richEditor.editor.state.doc)return;
      const warm=warmProse?.versions.source_revision===sourceRevision ? warmProse : null;
      if(!warm && (layout.versions.source_revision!==sourceRevision || layout.convergence?.state!=='Converged'))return;
      if(publishedProse?.doc===doc && publishedProse.layout===layout && publishedProse.warm===warm)return;
      let owners=bindRichSpans(snapshot.richBindings,lastSpans,{groupProse:!warm}),replacement;
      if(warm){
        const owner=owners.get(warm.par_id);
        if(!owner || owner.listParagraphs || owner.proseParagraphs || owner.table)return;
        const pages=warmRows(warm,layout,recordedPages);
        if(!pages)return;
        owners=new Map([[warm.par_id,owner]]);
        replacement={update:warm,pages};
      }
      const frame=paragraphFrame(layout,recordedPages,owners,replacement);
      reconcileProse?.(doc,frame,recordedPages);
      publishedProse={doc,layout,warm};
      if(!warm){
        const comparison=compareProseBreaks(frame,richEditor.editor.view);
        panel.dispatchEvent(new CustomEvent('lineae-layout-comparison',{detail:{revision:sourceRevision,...comparison}}));
      }
    };
    proseTask=window.requestIdleCallback ? window.requestIdleCallback(publish,{timeout:120}) : requestAnimationFrame(publish);
  }
  let sourceProof=null;
  const provenAtoms=new Set();
  function presentSourceOnly(layout,snapshot){
    if(!layout || !observingDocument() || layout.versions!==recordedVersions ||
       layout.convergence?.state!=='Converged' || layout.versions.source_revision!==sourceRevision ||
       !snapshot?.richBindings || snapshot.signature!==sentSnapshot?.signature ||
       snapshot.richDocument!==richEditor.editor.state.doc || composing())return;
    if(sourceProof?.layout===layout && sourceProof.doc===snapshot.richDocument && sourceProof.zoom===zoomPercent)return;
    const job={layout,doc:snapshot.richDocument,zoom:zoomPercent};
    sourceProof=job;
    const owners=bindRichSpans(snapshot.richBindings,lastSpans);
    const regions=sourceOnlyRegions(layout,recordedPages,owners);
    if(!regions.size&&!provenAtoms.size)return;
    const live=()=>sourceProof===job && active && observingDocument() && layout.versions===recordedVersions &&
      snapshot.signature===sentSnapshot?.signature && job.doc===richEditor.editor.state.doc && !composing();
    const paint=!regions.size?Promise.resolve(new Map()):layout.pdf_fallback_registered
      ? invoke('native_tex_pdf',{sessionId:session,sourceRevision,layoutVersion:layout.versions.layout_version})
        .then(bytes=>live()&&paintSourceOnly(regions,bytes,live,job.zoom/100))
      : renderer.paintSourceLines(regions,live,job.zoom/100);
    void paint.then(prepared=>{
      if(!prepared || !live()){
        if(sourceProof===job)sourceProof=null;
        return;
      }
      // Every replacement shares a source revision and one layout refresh.
      // An unchanged atom can lose its placement after an edit elsewhere.
      // Keep the last frame while pending, then restore its own source label.
      let changed=false;
      for(const element of provenAtoms){
        if(prepared.has(element))continue;
        provenAtoms.delete(element);
        if(!element.isConnected)continue;
        delete element.dataset.proofReady;
        element.querySelector(':scope > .lua-atom-proof')?.replaceChildren();
        changed=true;
      }
      for(const [element,canvases] of prepared){
        const proof=element.isConnected&&element.querySelector(':scope > .lua-atom-proof');
        if(!proof)continue;
        const baseline=regions.get(element)[0].baseline;
        if(baseline!=null)proof.style.setProperty('--proof-baseline',baseline+'px');
        proof.replaceChildren(...canvases);
        element.dataset.proofReady='';
        provenAtoms.add(element);
      }
      if(changed||prepared.size)onSourceProof?.();
    }).catch(failure=>console.warn('Source block proof unavailable',failure));
  }
  async function captureRichFrame() {
    if(!active)return;
    if(composing()) {renderStatus();return;}
    const attempt=generation;
    if(capturing===attempt){captureAgain=true;return;}
    capturing=attempt;
    renderStatus();
    try {
      const doc=richEditor?.editor?.state.doc;
      const snapshot=await readSnapshot();
      if(attempt!==generation)return;
      wantedSnapshot=snapshot;wantedSource=snapshot.source;
      if(!terminal&&snapshot.signature!==sentSnapshot?.signature)publishDiagnostics([]);
      // Empty Enters, same-content reloads and switching back to Document can
      // remount editor nodes without changing a single byte of TeX. Reuse the
      // existing frame and its span IDs, binding them to the new document.
      if(overlay && snapshot.signature===sentSnapshot?.signature && boundDocument!==snapshot.richDocument){
        bindDocument(sourceRevision,snapshot);
      }
      if(singleDom){
        if(snapshot.signature!==sentSnapshot?.signature && publishedProse){
          publishedProse=null;
          reconcileProse?.(null);
        }
        presentSourceOnly(unpaintedLayout,snapshot);
        scheduleProse();
      }
      syncSnapshotMetrics(snapshot,doc);
    }catch(failure){
      if(attempt===generation&&!captureAgain)fail(failure);
      return;
    }finally{
      if(attempt===generation){
        capturing=null;
        const again=captureAgain;
        captureAgain=false;
        // Let a coherent intermediate snapshot reach the host even when editing
        // faster than the project assets can be captured.
        void flush();
        if(again)void refresh();
        renderStatus();
      }
    }
  }
  async function poll(attempt,epoch=pollEpoch) {
    if(!active || attempt!==generation || epoch!==pollEpoch || session===null)return;
    pollTimer=null;
    const liveEvents=eventsLive;
    const buffered=liveEvents?[]:null;
    initialEvents=buffered;
    try {
      const events=await invoke('native_tex_poll',{sessionId:session,liveEvents});
      if(attempt!==generation||epoch!==pollEpoch)return;
      for(const event of events)eventOrder.accept(event);
      if(buffered){
        for(const event of buffered)eventOrder.accept(event);
        liveSession=session;
      }
      renderStatus();
    } catch(failure) {
      if(attempt===generation&&epoch===pollEpoch)fail(failure);
    }
    finally {
      if(initialEvents===buffered)initialEvents=null;
      if(!liveEvents&&active && !terminal && attempt===generation&&epoch===pollEpoch)
        pollTimer=setTimeout(()=>poll(attempt,epoch),100);
    }
  }
  // Protocol events are pushed from the Rust reader. Polling is only a
  // compatibility fallback for hosts without a Tauri event bridge.
  function receiveEvent(event) {
    // Background diagnostics have no revision. Attach them to their layout
    // before the update reply can defer it, even for a successful build.
    if(event.event==='Diagnostics'){
      pendingDiagnostics=event.items??[];
      return;
    }
    if(event.event==='LayoutUpdate' && pendingDiagnostics.length){
      const diagnostics=pendingDiagnostics.concat(event.diagnostics??[]);
      pendingDiagnostics=[];
      const captureDiagnostic=event.compile?.state!=='Ok' && diagnostics.find(item=>item.severity==='error' && (
        /background pass: lualatex was killed \(signal: \d+ \(SIGKILL\)\)/i.test(item.message) ||
        /background pass: capture run produced no/i.test(item.message) &&
          /referenced object has wrong type\s+\w+;\s*should be ximage/i.test(item.message)))?.message;
      event={...event,diagnostics,captureDiagnostic};
    }
    if(updating===generation && event.versions?.source_revision>sourceRevision &&
        ['LayoutUpdate','ParagraphUpdate'].includes(event.event)){
      futureFrames.push(event);
      return;
    }
    applyEvent(event);
  }
  function applyEvent(event) {
    // Successful complete deltas can still be the base of a newer page.
    // An obsolete diagnostic has no such role and must not disable input.
    const eventRevision=event.versions?.source_revision;
    if(event.event==='SessionFailure'){terminal=true;fail(event.failure);return;}
    const currentSource=!terminal && eventRevision===sourceRevision && canPresent(eventRevision) &&
      wantedSnapshot?.signature===sentSnapshot?.signature;
    const failed=event.status==='error' || event.event==='LayoutUpdate' && event.compile?.state!=='Ok';
    if(failed&&!currentSource)return;
    const items=event.diagnostics??[];
    const firstError=failed && items.find(item=>item.severity==='error')?.message;
    const reportError=()=>publishDiagnostics(firstError?items:[{severity:'error',message:error},...items]);
    if(event.event==='ParagraphUpdate'&&event.status==='error'){
      error=firstError?.slice(0,2400)||
        t('LuaLaTeX 增量排版失败；修正源码后重试。','LuaLaTeX incremental compilation failed; correct the source and retry.');
      reportError();
    } else if(event.event==='LayoutUpdate' || event.event==='ParagraphUpdate') {
      if(event.event==='LayoutUpdate' && recordedVersions && (event.versions.source_revision<recordedVersions.source_revision ||
          event.versions.source_revision===recordedVersions.source_revision && event.versions.layout_version<recordedVersions.layout_version))return;
      if(currentSource && !failed && (event.event==='LayoutUpdate'||items.length))publishDiagnostics(items);
      if(event.event==='LayoutUpdate'&&event.compile?.state==='Ok'){
        const previous=captureRecovery;
        const resumeCanvas=previous?.presented && eventRevision>=previous.revision;
        if(previous && eventRevision>=previous.revision){
          captureRecovery=null;
          pdf.cancelPending();
          if(previous.presented){
            pdf.reset({clear:false});pdfGeometryAvailable=false;mode='canvas';
            delete panel.dataset.fallbackReason;
          }
        }
        recordedVersions=event.versions;
        if(singleDom)unpaintedLayout={...event,pages_changed:[]};
        for(const page of event.pages_changed??[])recordedPages.set(page.page,page);
        for(const page of recordedPages.keys())if(page>event.pages_total)recordedPages.delete(page);
        pdfLayout=event.pdf_fallback_registered&&event.convergence?.state==='Converged'?{versions:event.versions,placements:event.placements}:null;
        // The renderer released its deltas when the clean PDF took over.
        if(resumeCanvas)event={...event,pages_changed:[...recordedPages.values()]};
      }
      if(event.event==='LayoutUpdate' && event.compile?.state!=='Ok') {
        if(event.captureDiagnostic && captureRecovery?.presented && captureRecovery.revision===eventRevision)return;
        const detail=event.captureDiagnostic?.slice(-2400)??firstError?.slice(0,2400)??event.compile?.message;
        error=detail||t('LuaLaTeX 编译失败。请查看源码或检查 TeX 宏包。','LuaLaTeX compilation failed. Check the source and installed TeX packages.');
        // A successful clean PDF recovery needs no Problems panel.
        if(event.captureDiagnostic&&!observingDocument())void recoverCapture(eventRevision,detail,items);
        else reportError();
      } else {
        if(observingDocument()){
          if(event.event==='LayoutUpdate')presentSourceOnly(unpaintedLayout,wantedSnapshot);
          if(event.event==='ParagraphUpdate' && eventRevision===sourceRevision &&
              unpaintedLayout?.versions.source_revision<eventRevision)warmProse=event;
          if(event.event==='LayoutUpdate' && eventRevision===sourceRevision && event.convergence?.state==='Converged'){
            renderedRevision=eventRevision;
            error='';
            warmProse=null;
          }
          scheduleProse();
        }else if(mode==='canvas')renderer.accept(event);
        else if(event.event==='LayoutUpdate')void fallback(null,event.versions.source_revision);
      }
    }
  }
  async function start() {
    if(active||folioActive)return;
    const attempt=++generation;
    active=true;opening=true;error='';terminal=false;renderedRevision=-1;mode='canvas';pdfWanted=null;pdfRendered=-1;
    if(primary&&!singleDom){nativeEditing=true;targetArmed=true;}
    syncPresentation();renderStatus();
    try {
      const doc=richEditor?.editor?.state.doc;
      if(observingDocument() && doc?.childCount===1 && doc.firstChild.type.name==='paragraph' && !doc.firstChild.content.size && !document.hidden){
        // Give the editable sheet its first paint before projecting an empty source.
        await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
        if(attempt!==generation)return;
      }
      const initial=await readSnapshot();
      if(attempt!==generation)return;
      wantedSource=initial.source;wantedSnapshot=initial;
      syncSnapshotMetrics(initial,doc);
      const opened=await invoke('native_tex_open',{language:getLanguage(),windowOwner:window.__LINEAE_TEX_WINDOW__,source:initial.compilerSource,mainFile:initial.mainFile,files:initial.compilerFiles,spanPaths:spanPaths(initial)});
      if(attempt!==generation) {
        if(opened)await invoke('native_tex_close',{sessionId:opened.sessionId});
        return;
      }
      if(!opened) {
        // A null reply means the trust dialog was dismissed. Keep editing
        // without a native session and allow an explicit retry via the switch.
        primaryRequested=false;
        if(engineToggle){
          selectDesktopEngine(false,{remember:false});
          document.dispatchEvent(new Event('lineae-desktop-engine'));
        }
        await stop();
        return;
      }
      session=opened.sessionId;sourceRevision=opened.sourceRevision;sentSource=initial.source;sentSnapshot=initial;opening=false;
      renderer.reset();pdf.reset();resetParagraphFrames();recordSource(opened,initial);void poll(attempt);
      refresh();renderStatus();
    } catch(failure) {
      if(attempt!==generation)return;
      opening=false;
      if(!engineToggle||singleDom){fail(failure);return;}
      primaryRequested=false;
      selectDesktopEngine(false,{remember:false});
      const closing=stop();
      reportFailure(failure);
      await closing;
      const message=document.querySelector('#status');
      if(message){
        message.hidden=false;
        message.textContent=t('LuaLaTeX 无法启动：','Could not start LuaLaTeX: ')+String(failure?.message??failure);
      }
    }
  }
  async function exportPdf() {
    if(!current())return;
    const attempt=generation,revision=sourceRevision;
    exporting=attempt;renderStatus();
    try {
      const result=await invoke('native_tex_export',{sessionId:session,sourceRevision:revision});
      if(attempt!==generation)return;
      if(result)status.textContent=t('已导出源码修订 ','Exported source revision ')+result.sourceRevision+' — '+result.path;
    } catch(failure) {if(attempt===generation)fail(failure);}
    finally {if(exporting===attempt)exporting=null;if(attempt===generation){void flush();exportButton.disabled=!current();}}
  }
  function resumeBootstrapInput(){
    if(!pendingEdit?.bootstrap)return false;
    pendingEdit=null;pendingLatency=null;
    nativeDocument.surface.clearPending();
    draftInput={kind:'bootstrap'};
    input.toggleAttribute('data-initial',true);
    return true;
  }
  async function observe() {
    if(targetButton.disabled)return;
    const stamp={sessionId:session,sourceRevision};
    const snapshot=sentSnapshot,signature=snapshot.signature;
    lastTarget={...stamp,signature};
    const pending=pendingEdit?.paragraph&&nativeDocument.surface.pendingOffset!==null
      ?{path:pendingEdit.paragraph.filePath,offset:nativeDocument.surface.pendingOffset}:undefined;
    const markers={measureDrawings:Boolean(openMeasuredDrawing),terminalCarets:true};
    const attempt=generation;
    const currentStamp=()=>attempt===generation&&(!richEditing||Boolean(pendingEdit))&&acceptsInput()&&stamp.sessionId===session&&stamp.sourceRevision===sourceRevision&&
      sentSnapshot?.signature===signature&&wantedSnapshot?.signature===signature&&sentSource===snapshot.source&&wantedSource===snapshot.source;
    const regions=selectionRegions?.();
    let prepared,projection;
    targeting=attempt;observation=null;renderStatus();
    targetStatus.textContent=t('正在核对源码标记及实际排版…','Checking projected source against the visible layout…');
    try {
      let output;
      for(;;){
        prepared=await positions.prepare(snapshot,pending,markers);
        if(!currentStamp())return;
        if(!prepared?.supported){
          if(!prepared&&resumeBootstrapInput()){
            renderStatus();
            while(queuedInput.length&&!pendingEdit)submitInput(queuedInput.shift());
          }
          targetStatus.textContent=!prepared&&primary&&canStartText?.()?'':t('当前文档没有可定位的公式或纯文本段落。','No supported formula or plain paragraph in this document snapshot.');
          return;
        }
        try {
          const compileText=snapshot.compileText;
          const frames=await invoke('native_tex_observe_formula',{...stamp,
            projection:compileText(prepared.projection),
            files:prepared.files?.map(file=>({...file,source:compileText(file.source)}))});
          if(!currentStamp())return;
          projection=await positions.read(prepared.key,currentStamp);
          if(!projection||!currentStamp())return;
          output=separateRepeatedOwners(frames,projection,regions);
          if(!renderer.attachOwners(output.pages,stamp,output.projection.owners))throw new Error(t('标记版排版与当前页面不一致，未启用命中。','Projected geometry differs from the displayed page; targeting remains disabled.'));
          break;
        }
        catch(failure){
          if(!currentStamp())throw failure;
          if(markers.measureDrawings&&prepared.drawings)markers.measureDrawings=false;
          else if(markers.terminalCarets&&prepared.terminal)markers.terminalCarets=false;
          else throw failure;
        }
      }
      if(!output||pendingEdit?.source&&pendingEdit.source!==sentSource&&!sentSnapshot?.files?.length)return;
      const {pages:observed,projection:visibleProjection}=output;
      const kind=projection.kind;
      positions.finish(prepared.key,true);
      prepared=null;
      observation={kind,projection:visibleProjection,stamp,observed};
      if(nativeEditing){
        const expectedOffset=nativeDocument.surface.pendingOffset;
        const applied=nativeDocument.setObservation(observed,visibleProjection,pdfGeometryAvailable,regions);
        paintFilePresentation();
        let editRestored=false;
        if(pendingEdit){
          const stop=nativeDocument.surface.caret;
          const previous=pendingEdit.paragraph??pendingEdit.formula;
          const next=stop?.paragraph??stop?.formula;
          const expected=pendingEdit.source??(previous.source.slice(0,previous.from16)+
            pendingEdit.text+previous.source.slice(previous.to16));
          editRestored=expectedOffset===stop?.docOffset&&next?.filePath===previous.filePath&&next?.source===expected;
          if(!editRestored&&!resumeBootstrapInput())queuedInput.length=0;
          pendingEdit=null;
        }
        const sample=pendingLatency;
        pendingLatency=null;
        if(applied&&draftInput?.kind!=='bootstrap'){
          paintSurfaceSelection();
          positionInput();
          if(editRestored&&sample?.signature===signature&&sample.revision===stamp.sourceRevision){
            const geometry=performance.now();
            // The next animation frame after the caret update bounds browser
            // repaint. It does not measure device input or display scan-out.
            requestAnimationFrame(()=>requestAnimationFrame(()=>{
              if(!currentStamp()||observation?.stamp!==stamp)return;
              const repaint=performance.now();
              const last={transaction:sample.committed-sample.started,geometry:geometry-sample.committed,
                repaint:repaint-geometry,total:repaint-sample.started};
              latency.push({...last,route:sample.route});
              if(latency.length>1024)latency.shift();
              const percentiles=Object.fromEntries(Object.keys(last).map(segment=>{
                const ordered=latency.map(entry=>entry[segment]).sort((left,right)=>left-right);
                const at=percent=>Number(ordered[Math.ceil(ordered.length*percent)-1].toFixed(1));
                return [segment,{p50:at(.50),p95:at(.95),p99:at(.99)}];
              }));
              panel.dataset.latencySamples=String(latency.length);
              panel.dataset.latencyP50=String(percentiles.total.p50);
              panel.dataset.latencyP95=String(percentiles.total.p95);
              panel.dataset.latencyP99=String(percentiles.total.p99);
              panel.dataset.latencyLastTransaction=last.transaction.toFixed(1);
              panel.dataset.latencyLastGeometry=last.geometry.toFixed(1);
              panel.dataset.latencyLastRepaint=last.repaint.toFixed(1);
              panel.dataset.latencySegments=JSON.stringify(percentiles);
              const routes={};
              for(const {route} of latency)routes[route]=(routes[route]??0)+1;
              panel.dataset.latencyRoutes=JSON.stringify(routes);
            }));
          }
        }
      }
      if(outlineTarget){
        const address=outlineTarget;
        outlineTarget=null;
        selectNavigationTarget(address);
      }
      requestAnimationFrame(syncCaret);
      targetStatus.textContent=!projection.paragraphs.length&&!projection.formulas.length
        ?t('点击已定位的图形进行编辑。','Click a verified drawing to edit it.')
        :kind==='text'
        ?t('点击原生页面中的文字定位光标，输入会写入原文。','Click text on the native page to place the caret; typing edits the source.')
        :kind==='mixed'
        ?t('点击原生页面中的文字或空槽定位光标，输入会写入原文。','Click prose on the native page, or click the empty numerator or denominator, another supported empty slot, or a glyph edge to continue typing.')
        :t('点击预览中的空槽或字符边缘，继续在编辑器输入。','Click the empty numerator or denominator, another supported empty slot, or a glyph edge to continue typing in the editor.');
    } catch(failure) {
      if(currentStamp()){
        if(!resumeBootstrapInput())clearQueuedInput();
        targetStatus.textContent=String(failure?.message??failure);
      }
    } finally {
      if(prepared)positions.finish(prepared.key);
      if(attempt===generation&&!currentStamp()&&lastTarget?.signature===signature)lastTarget=null;
      if(targeting===attempt)targeting=null;
      if(attempt===generation){
        renderStatus();
        while(queuedInput.length&&!pendingEdit&&current()&&(observation||draftInput?.kind==='bootstrap'))
          submitInput(queuedInput.shift());
      }
    }
  }
  function toggle(){
    if(engineToggle){
      if(inputComposition&&!inputComposition.ended||pendingEdit||queuedInput.length)return;
      invalidateTypeset(true);
      primaryRequested=!primaryRequested;
      selectDesktopEngine(primaryRequested);
      document.dispatchEvent(new Event('lineae-desktop-engine'));
      if(!primaryRequested)void stop();
      else if(isDocumentMode?.()||splitHost?.())void start();
      else renderStatus();
      return;
    }
    if(primary){
      if(!isDocumentMode?.())return;
      primaryRequested=!active;
    }
    void(active?stop():start());
  }
  function redrawPresentation(){
    if(mode==='pdf')pdf.redraw();
    else renderer.redraw();
  }
  function syncPresentation(){
    richEditor?.toggleAttribute('data-lua-document',Boolean(observingDocument()&&primaryRequested));
    const nextSplit=active&&primary?splitHost?.()??null:null;
    if(mountedSplit!==nextSplit){
      if(mountedSplit){
        delete mountedSplit.dataset.native;
        mountedSplit.removeEventListener('scroll',redrawPresentation);
      }
      mountedSplit=nextSplit;
      if(mountedSplit){
        mountedSplit.dataset.native='true';
        mountedSplit.addEventListener('scroll',redrawPresentation,{passive:true});
        mountedSplit.append(panel);
      }else document.body.append(panel);
    }
    panel.toggleAttribute('data-split',Boolean(nextSplit));
    panel.hidden=!active||!acceptsInput()&&!nextSplit;
    document.body.classList.toggle('native-tex-open',active&&!primary);
    document.body.classList.toggle('native-tex-primary-open',active&&primary&&acceptsInput());
    document.body.classList.toggle('native-tex-hybrid',Boolean(active&&primary&&engineToggle&&richPage&&acceptsInput()));
    if(!acceptsInput()&&!singleDom){
      titleBlock?.reset();
      leaveRichEditor();
      input.blur();draftInput=null;queuedInput.length=0;
      if(!observation)lastTarget=null;
      renderer.clearCaret();renderer.showFileBoundaries([]);renderer.showFoldedFiles([]);
    }else if(active&&observation&&current())refreshFoldView();
    if(active&&!panel.hidden)redrawPresentation();
  }
  function documentChanged(){
    const afterStop=stop(),stamp=generation;
    const shouldStart=()=>primaryRequested&&(isDocumentMode?.()||splitHost?.());
    if(shouldStart())void afterStop.then(()=>{
      if(stamp===generation&&shouldStart())void start();
    });
  }
  button.addEventListener('click',toggle);
  function focusInitialText(x,y){
    if(!nativeEditing||!acceptsInput()||!current()||pendingEdit||composing()||!canStartText?.())return;
    nativeDocument.reset();
    renderer.clearCaret();
    draftInput={kind:'initial'};
    input.style.left=x+'px';input.style.top=y+'px';
    input.toggleAttribute('data-initial',engineToggle);
    input.focus({preventScroll:true});
  }
  function dismissRichEdit(){
    if(!richEditing)return;
    if(richPage.contains(document.activeElement))document.activeElement.blur();
    leaveRichEditor(true);void refresh();
  }
  let closingEmpty=false,pressedPaper=null;
  panel.addEventListener('lineae-native-paper-blank',dismissRichEdit);
  panel.addEventListener('pointerdown',event=>{
    pressedPaper=null;
    if(event.target.closest?.('.native-title-hit'))return;
    const surface=event.target.closest?.('canvas'),sheet=surface?.parentElement;
    if(event.button===0 && richEditing && sheet){
      const end=overlay?.liveLineEnd(event.clientX,event.clientY);
      if(end && focusRichOffset?.(end.element,end.offset,event.shiftKey)){
        overlay.reveal(end.element,undefined,undefined,end);
        event.preventDefault();event.stopPropagation();return;
      }
    }
    const draft=event.button===0 && sheet && isDocumentMode?.() && overlay?.draftHit(sheet,event.clientX,event.clientY);
    if(draft){
      const page=Number(sheet.dataset.nativePage??sheet.dataset.pdfPage??1);
      if(richEditing)overlay.retainActive();
      showRichEditor(page);overlay.reveal(draft.element,undefined,undefined,draft);
      if(draft.field){
        const rect=draft.field.shadowRoot?.querySelector('.ML__latex')?.getBoundingClientRect();
        if(rect)focusRichMath(draft.field,{left:rect.left+rect.width*draft.x,top:rect.top+rect.height*draft.y});
      }else focusRichOffset(draft.element,draft.offset,event.shiftKey);
      overlay.update();event.preventDefault();event.stopPropagation();return;
    }
    if(event.button===0 && richEditing && sheet && overlay && isDocumentMode?.()){
      // Blur and refresh can replace the layout between pointerdown and
      // click. Remember the visible hit only for this exact document.
      const rect=surface.getBoundingClientRect(),page=Number(sheet.dataset.nativePage??sheet.dataset.pdfPage??1);
      const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
      const hit=overlay.hit(page,x,y),glyph=hit?null:overlay.mixedGlyphHit(page,x,y);
      if(hit || glyph)pressedPaper={surface,doc:richEditor.editor.state.doc,x:event.clientX,y:event.clientY,hit,glyph};
    }
    closingEmpty=event.button===0 && richEditing && canStartText?.();
    if(event.button===0 && richEditing)dismissRichEdit();
  },true);
  pages.addEventListener('click',event=>{
    const canvas=event.target.closest?.('canvas');
    if(!engineToggle||event.button!==0||!canvas)return;
    if(richEditor && isDocumentMode()){
      if(richEditing||closingEmpty){closingEmpty=false;return;}
      const box=canvas.getBoundingClientRect();
      const sheet=canvas.closest('[data-native-page],[data-pdf-page]');
      const page=Number(sheet?.dataset.nativePage??sheet?.dataset.pdfPage??1);
      const x=(event.clientX-box.left)/box.width,y=(event.clientY-box.top)/box.height;
      const press=pressedPaper;pressedPaper=null;
      const remembered=press?.surface===canvas && press.doc===richEditor.editor.state.doc &&
        Math.hypot(press.x-event.clientX,press.y-event.clientY)<=2;
      const hit=remembered && press.hit?.element?.isConnected?press.hit:overlay.hit(page,x,y);
      if(hit && focusRichOffset){
        showRichEditor(page);overlay.reveal(hit.element,undefined,undefined,hit);
        if(hit.table?overlay.focusCell(hit):focusRichOffset(hit.element,hit.offset)){overlay.update();return;}
      }
      const glyph=remembered && press.glyph?.element?.isConnected && (!press.glyph.field || press.glyph.text?.isConnected)
        ?press.glyph:overlay.mixedGlyphHit(page,x,y);
      if(glyph){
        showRichEditor(page);overlay.reveal(glyph.element);
        if(glyph.field){
          const range=document.createRange();
          range.setStart(glyph.text,glyph.offset);range.setEnd(glyph.text,glyph.end);
          const rect=range.getBoundingClientRect();
          if(rect.width && rect.height && focusRichMath(glyph.field,{
            left:rect.left+rect.width*glyph.fraction,top:rect.top+rect.height/2}))return;
        }else if(focusRichOffset(glyph.element,glyph.fraction<.5?glyph.offset:glyph.end))return;
      }
      if(titleBlock?.bodyAnchor(page,x,y)){
        const tail=titleBodyParagraph?.();
        if(tail){showRichEditor(page);overlay.reveal(tail,y);focusRichOffset(tail,0);overlay.update();return;}
      }
      const block=focusRichPage(page,x,y,event,canStartText?.(),candidate=>{
        showRichEditor(page);overlay.reveal(candidate);
      });
      if(block)overlay.reveal(block);
      return;
    }
    const metrics=initialPageMetrics?.();
    if(!metrics)return;
    const points=length=>parseFloat(length)*({pt:1,in:72,cm:72/2.54,mm:72/25.4}[length.match(/[a-z]+$/)?.[0]]??1);
    const first=pages.querySelector('canvas')??canvas;
    const rect=first.getBoundingClientRect(),scale=rect.width/points(metrics.width);
    const height=12*scale;
    input.style.height=Math.max(14,height)+'px';
    focusInitialText(rect.left+(points(metrics.margins.left)+15)*scale,rect.top+points(metrics.margins.top)*scale);
  });
  startText.addEventListener('click',()=>{
    if(startText.hidden)return;
    const rect=startText.getBoundingClientRect();
    focusInitialText(rect.left,rect.top);
  });
  button.addEventListener('mousedown',event=>event.preventDefault());
  tikzEdit.addEventListener('click',()=>{
    if(current()&&tikzSelect.value!=='')editTikzDrawing?.(Number(tikzSelect.value));
  });
  sourceBlockEdit.addEventListener('click',()=>{
    if(!current()||sourceBlock.selectedIndex<0)return;
    void openSourceBlock?.(availableBlocks[sourceBlock.selectedIndex]);
  });
  closeButton.addEventListener('click',()=>{
    if(engineToggle){toggle();return;}
    primaryRequested=false;
    void stop();
  });
  exportButton.addEventListener('click',()=>{void exportPdf();});
  targetButton.addEventListener('click',()=>{
    targetArmed=true;clearTimeout(targetTimer);targetTimer=null;void observe();
  });
  function paintFilePresentation(){
    foldsDirty=false;
    const folded=nativeDocument.foldFiles(foldedFiles?.()??[]);
    renderer.showFoldedFiles(folded);
    renderer.showFileBoundaries(nativeDocument.fileBoundaries());
  }
  function refreshFoldView(){
    paintFilePresentation();
    renderer.clearCaret();
    paintSurfaceSelection(true);
    positionInput();
  }
  document.addEventListener('lineae-project-fold-state',()=>{
    if(!nativeEditing)return;
    foldsDirty=true;
    if(acceptsInput()&&current()&&observation)refreshFoldView();
  });
  editButton.addEventListener('mousedown',event=>event.preventDefault());
  editButton.addEventListener('click',()=>{
    if(nativeEditing){
      nativeEditing=false;draftInput=null;clearQueuedInput();nativeDocument.surface.clearPending();
      renderer.showFileBoundaries([]);renderer.showFoldedFiles([]);input.blur();renderStatus();return;
    }
    if(!observation)return;
    nativeEditing=true;targetArmed=true;
    const applied=nativeDocument.setObservation(observation.observed,observation.projection,pdfGeometryAvailable,selectionRegions?.());
    if(!applied){
      nativeEditing=false;renderStatus();return;
    }
    if(nativeDocument.surface.caret){
      paintSurfaceSelection();positionInput();input.focus({preventScroll:true});
    }
    paintFilePresentation();
    renderStatus();
  });
  function setNativeZoom(value){
    if(zoomPercent===value)return;
    zoomPercent=value;
    syncPaperMargins();
    renderer.setZoom(value/100);pdf.setZoom(value/100);overlay?.update();
    if(nativeEditing&&acceptsInput()){paintSurfaceSelection();positionInput();}
  }
  zoom.addEventListener('change',()=>setNativeZoom(Number(zoom.value)));
  window.addEventListener('resize',()=>{if(nativeEditing)positionInput();});
  panel.addEventListener('scroll',()=>{if(nativeEditing)positionInput();},{passive:true});
  window.addEventListener('pagehide',()=>{void stop();});
  input.addEventListener('blur',()=>{
    delete input.dataset.initial;
    queueMicrotask(()=>onEnvironmentChange?.());
  });
  document.addEventListener('compositionstart',event=>{
    if(event.target===input)return;
    if(richEditor?.contains(event.target))richComposition=event.target;
    if(event.target?.tagName==='MATH-FIELD')compositionField=event.target;
    if(active){renderer.clearCaret();renderStatus();}
  },true);
  document.addEventListener('compositionend',event=>{
    if(event.target===compositionField)compositionField=null;
    if(event.target===richComposition){
      richComposition=null;
      // Some WebViews update the model during composition, others deliver
      // the final input after compositionend. Read the committed document
      // before the next key. refresh(transaction) handles the latter order.
      if(getSource && needsHanMetrics() && /\p{Script=Han}/u.test(event.data??'')){
        const docView=richEditor.editor?.view,attempt=generation;
        queueMicrotask(()=>{
          if(attempt!==generation || !needsHanMetrics())return;
          docView?.domObserver.flush();
          if(needsHanMetrics())syncEditMetrics(getSource());
        });
      }
    }
    queueMicrotask(()=>void refresh());
  },true);
  relocalize();syncPaperMargins();renderer.setZoom(zoomPercent/100);pdf.setZoom(zoomPercent/100);
  return {
    refresh,documentChanged,relocalize,syncPaperMargins,headerFooterUsesNativePaper,
    async suspendForFolio(){
      if(button.disabled||richEditor?.matches(':focus-within')&&isComposing?.())return false;
      folioActive=true;
      await stop();
      return true;
    },
    setFolioEngine(engine){
      if(folioActive){
        primaryRequested=engine==='lua';
        selectDesktopEngine(primaryRequested);
        document.dispatchEvent(new Event('lineae-desktop-engine'));
        renderStatus();
      }
    },
    resumeFromFolio(engine){
      if(engine)this.setFolioEngine(engine);
      folioActive=false;
      renderStatus();
      if(primaryRequested&&(isDocumentMode?.()||splitHost?.()))void start();
    },
    openMetadata:key=>titleBlock?.open(key),editingMetadata:()=>titleBlock?.active(),
    setHeaderFooterMode(value){
      headerFooterMode=value;
      if(value)titleBlock?.reset();else syncParagraphFrame();
      panel.classList.toggle('header-footer-mode',value);
      if(value&&headerFooterUsesNativePaper()){
        if(document.activeElement===input)input.blur();
        if(richEditing)dismissRichEdit();
        renderer.clearCaret();
        syncPageGuides();
      }
    },
    documentModeChanged(){
      typeset.hidden=!isDocumentMode?.();
      invalidateTypeset();
      if(!primaryRequested)return;
      if(active){
        syncPresentation();
        if(mountedSplit && unpaintedLayout){
          const layout=unpaintedLayout;
          // Retain geometry for rebinding when returning from the proof to Document.
          if(layout.versions===recordedVersions){
            if(mode==='canvas')renderer.accept({...layout,pages_changed:[...recordedPages.values()]});
            else void fallback(null,layout.versions.source_revision);
          }
        }
        refresh();return;
      }
      if(isDocumentMode?.()||splitHost?.())void start();
    },
    setDocumentZoom:value=>{if(primary)setNativeZoom(value);},
    navigate(address){
      if(richEditing||!acceptsInput()||!nativeEditing||pendingEdit)return false;
      if(observation&&current())return selectNavigationTarget(address);
      outlineTarget=address;
      targetArmed=true;
      renderStatus();
      return true;
    },
    statusPages(){
      if(!primary||panel.hidden)return null;
      const paginated=panel.dataset.pagePresentation==='pages';
      return {viewport:mountedSplit??panel,sheets:paginated?pages.children:[],trimBottom:nativePageTrim('bottom'),hasFolds:Boolean(pages.dataset.skippedPages)};
    },
    statusSelection(){
      if(!nativeEditing||richEditing||!active||!isDocumentMode?.())return undefined;
      return current()&&observation&&!pendingEdit?selectedSource():null;
    },
    pagePresentation:()=>singleDom&&!mountedSplit?null:panel.dataset.pagePresentation,
    togglePagePresentation(){
      if(!primary||singleDom&&!mountedSplit)return false;
      panel.dataset.pagePresentation=panel.dataset.pagePresentation==='pages'?'flow':'pages';
      if(active&&!panel.hidden){
        redrawPresentation();
        if(acceptsInput()&&nativeEditing)positionInput();
      }
      return true;
    },
    hasTextInput:event=>event.target===input&&hasNativeTextFocus(),
    hasNativeTextFocus,
    refocusTextInput(){
      if(!richEditing&&nativeEditing&&acceptsInput())input.focus({preventScroll:true});
    },
    focusInput(){
      if(richEditing||!nativeEditing||!acceptsInput())return false;
      input.focus({preventScroll:true});return true;
    },
    nativeParagraphs:()=>current()?observation?.projection.paragraphs:undefined,
    startFormula,
    startHardBreak(){
      return submitInput({lineBreak:'hard',started:performance.now()});
    },
    inTableCell:()=>Boolean(nativeDocument.surface.caret?.paragraph?.tableCell),
    hasMathInput: event => event.target===input && nativeEditing && acceptsInput() && nativeDocument.surface.caret?.kind==='math',
    hasNativeMathFocus:()=>document.activeElement===input&&nativeEditing&&acceptsInput()&&nativeDocument.surface.caret?.kind==='math',
    focusedCaret:()=>document.activeElement===input&&nativeEditing&&acceptsInput()?nativeDocument.surface.caret:null,
    verifiedCaret:(allowUnfocused=false)=>!richEditing&&(allowUnfocused||document.activeElement===input)&&nativeEditing&&acceptsInput()&&current()&&observation&&!pendingEdit
      ?nativeDocument.surface.caret:null,
    preserveSourceCaret(position,started,kind){
      draftInput=null;
      return awaitSourcePosition(position,started,kind==='math');
    },
    verifiedTextRange(){
      if(richEditing||!acceptsInput()||!nativeEditing||!current()||!observation||pendingEdit)return null;
      const [from,to]=nativeDocument.surface.range;
      return from?.kind==='text'&&from.paragraph===to?.paragraph?[from,to]:null;
    },
    verifiedProseSpan(){
      if(richEditing||!acceptsInput()||!nativeEditing||!current()||!observation||pendingEdit)return [];
      const [from,to]=nativeDocument.surface.range;
      return nativeDocument.proseRanges(from,to);
    },
    verifiedTableRange(){
      if(richEditing||!acceptsInput()||!nativeEditing||!current()||!observation||pendingEdit)return null;
      const [from,to]=nativeDocument.surface.range;
      if(from?.kind!=='text'||to?.kind!=='text'||from===to)return null;
      const a=from.paragraph.tableCell,b=to.paragraph.tableCell;
      return sameTable(from,to)&&(a.row!==b.row||a.column!==b.column)?[from,to]:null;
    },
    insertLiteralText:text=>(startingText()||nativeDocument.surface.caret?.kind==='text')&&
      submitInput({insert:text,paste:true,started:performance.now()}),
    setCompactPageSpace,
    clipboardSelection,
    selectAll(){
      if(richEditing)return false;
      if(!current()||!observation||pendingEdit)return true;
      if(nativeDocument.selectAll()){
        paintSurfaceSelection(true);
        positionInput();
      }
      return true;
    },
    useTextSelection,
    leaveFile,
    leaveTextEnvironment(outermost){
      if(!acceptsInput()||!current()||!observation||pendingEdit||draftInput)return false;
      const caret=nativeDocument.surface.caret;
      const target=nativeTextEnvironment?.(caret,outermost);
      if(!target)return false;
      if(nativeDocument.selectRegion(target)){
        paintSurfaceSelection(true);
        positionInput(true);
        return true;
      }
      if(target.source.slice(target.from,target.to).trim())return false;
      draftInput={kind:'after-container',caret,outermost};
      renderer.clearCaret();
      targetStatus.textContent=t('在环境结束后继续输入','Type after the environment');
      return true;
    },
    editAdjacentFormula(){
      if(!acceptsInput()||!current()||!observation||pendingEdit||draftInput||!nativeDocument.editAdjacentFormula())return false;
      paintSurfaceSelection(true);
      positionInput(true);
      return true;
    },
    runMathCommand(command) {
      if(!acceptsInput())return false;
      const {surface}=nativeDocument;
      if(command==='leaveFile')return leaveFile();
      if(command==='enterLine')return submitInput({lineBreak:'formula',started:performance.now()});
      if(command==='undo'||command==='redo'){
        if(draftInput){cancelDraftInput();return true;}
        clearQueuedInput();
        surface.clearPending();
        history?.(command);
        return true;
      }
      if(command==='nextSlot'||command==='previousSlot'){
        if(draftInput)cancelDraftInput();
        if(current()&&observation&&!pendingEdit&&surface.moveEmptySlot?.(command==='previousSlot')){
          paintSurfaceSelection();
          positionInput();
        }
        return true;
      }
      if(!current()||!observation||pendingEdit||surface.caret?.kind!=='math')return false;
      if(command==='left'||command==='right')return chooseNativeDelimiters(command==='right');
      if(command==='leaveEnvironment'){
        const cleanup=surface.clearEmptyScript?.();
        if(cleanup){inputStart=performance.now();return commitSurface(cleanup);}
        if(!surface.leaveStructure())return false;
        paintSurfaceSelection(true);positionInput();
        return true;
      }
      if(command==='leaveFormula'){
        return finishFormula();
      }
      const edit=surface.command(command);
      if(!edit)return false;
      inputStart=performance.now();
      commitSurface(edit);
      return true;
    },
  };
}
