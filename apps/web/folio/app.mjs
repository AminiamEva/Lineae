import {installTextHover} from './text-hover.mjs';
import {copyTextRuns,pasteTextRuns,externalTextRuns} from './rich-clipboard.mjs';
import {captureFormat,paintFormat} from './format-painter.mjs';
import {cellSelection,copyCells,pasteCells,pasteExternalTable} from './table-paste.mjs';
import {characterEdit,characterState} from './character-tools.mjs';
import {alignParagraph,paragraphEdit as xeParagraphEdit} from './paragraph-tools.mjs';
import {tableContinuation,tableContinuationEdit} from './table-continuation.mjs';
import {tableSettings,tableSettingEdit} from './table-settings.mjs';
import {cropInsets,installPictureTools} from './xe-picture.mjs';
import {objectEdit,objectState,imageSettings} from './object-tools.mjs';
import {capturePaint,applyPaint,copyTypography,pasteTypography} from './format-transfer.mjs';
import {pickGrid,selectGrid,moveGrid,extendGrid} from './xe-table-selection.mjs';
import {createXeSession} from './xe-session.mjs';
import {createXeLayout} from './xe-layout.mjs';
import {xeProbe,xeBlank} from './xe-source.mjs';
import {xeInput} from './xe-rows.mjs';
import {createNativeSession} from './native-session.mjs';
import {namedFontSizes} from '../latex/typeset-layout.mjs';
import {documentOpening} from '../latex/source-structure.mjs';
import {packageDeclarations} from '../latex/packages.mjs';
import {createNativeLayout,measureAt,trailingLines,echo,blockDraft,bodyDraft,reserveField} from './native-layout.mjs';
import {Manuscript,bounds,caret,hasLabel,inside,moveBlock,blockStart,fields,slices} from './model.mjs';
import {addRange,replaceRanges} from './prose-ranges.mjs';
import {Compositor,PITCH,W,hit,nativeHit,locate} from './layout.mjs';
import {textChange,wholeParagraphs,split,blankAfter,remove,format,blockStyle,headingInput,cellMove,tableAction,insertObject,navigate,replaceWithBlank,patch} from './operations.mjs';
import {surface} from './surface.mjs';
import {typography} from './type.mjs';
import {createFormulas} from './formula.mjs';
import {editSourceFragment,closeSourceFragment} from './source-fragment.mjs';
import {sourceView} from './source.mjs';
import {installSourceSplitter} from '../src/editor/source-splitter.mjs';
import {wheelFontStep} from '../src/editor/editor-font.mjs';
import {installKeybindings} from '../src/editor/keybindings.mjs';
import {paperCommands,toggleIndent,toggleMarker} from './shortcuts.mjs';
import {ChangeSet,Text} from '@codemirror/state';
import {openSearchPanel} from '@codemirror/search';
import {sample,empty} from './sample.mjs';
import {chineseSupport,offerChineseSupport,plainSupportChange} from './chinese.mjs';
import {addImage,openFiles,saveFiles} from './files.mjs';
import {clipboardPictures,imageAccept,imageFile,stagePictures} from './image-input.mjs';
import {pageSettings} from './settings.mjs';
import {pageControls,pageEdit} from './ribbon-page.mjs';
import {tableAppearance,columnsEdit,columnBreak,theoremEdit,theoremKinds,canWrapTheorem,columnsAt} from './ribbon-edits.mjs';
import {applySourceRanges} from '../src/editor/source-eol.mjs';
import {paragraphEdit,toggleFirstIndent,toggleHeadingNumber} from './paragraph-edit.mjs';
import {gridControl} from './grid-controls.mjs';
import {formatCells,tableTools,tableCommand} from './table-tools.mjs';
import {cropPicture} from './image-crop.mjs';
import {dragPicture} from './image-resize.mjs';
import {imageSelectionState,editPicture,extendImageSelection,insertSubfigureSet,appendSubfigure,copyPicture,pastePicture,pictureTarget} from './image-edit.mjs';
import {textStyleState,textStyleEdit,styledTextChange} from './text-style-edit.mjs';
import {controls,selectionStyle} from './controls.mjs';
import {createFocus,wordRangesAt} from './focus.mjs';
import {declarations} from './declarations.mjs';

import {autoList,changeLevel,listFormatEdit,homeListEdit} from './lists.mjs';
import {fontSizeEdit,fontSizeState} from './font-size-edit.mjs';
import {editRibbonField} from './ribbon-fields.mjs';
import {projectProfile,referenceAt} from './parse.mjs';
import {selectedBlocks,markOpen,scopesAt,clearStyle,withPackages,missingProjectPackage,paragraphStyle,horizontalRule} from './prose.mjs';
import {createFind} from './find.mjs';
import {footnoteMarker} from './footnote-rows.mjs';
import {inlineCode} from './code-body.mjs';
import {insertDialog,insertDraft,isVerbatim} from './insert-dialog.mjs';
import {drawingTarget as luaDrawingTarget,drawingEditTarget} from './drawing.mjs';
import {availableProseCommands,runProseCommand} from './commands.mjs';
import {editFurniture} from './furniture.mjs';
import {installContext} from './context.mjs';
import {leaveEnvironment} from './operations.mjs';

const $=id=>document.getElementById(id);
const input=$('input'),paper=$('paper'),stack=$('stack');
const desktop=window.frameElement?.folioHost;
const xe=desktop?.data?.engine==='xe';
let inputAnchor;
const embedded=desktop?.data?.embedded===true;
let continuedTables=desktop?.data?.continuedTables??true;
const hostBindings=xe&&embedded&&desktop.data.getBindings;
let zh=false,project,m,layout,cm,refresh,active,marks=false,pending=[],math=false,affinity=1,goal=null;
let linked,freshInline,composition,editPrefix=false,wordArmed=false;
let sourceOnly=false,sourceSelection;
let pendingSectionFocus,painter;
function cancelSectionFocus(){pendingSectionFocus=null;}
window.addEventListener('blur',cancelSectionFocus);
document.addEventListener('focusin',cancelSectionFocus);
document.addEventListener('pointerdown',cancelSectionFocus,true);
let dirty=false,scheduled=0,toastTimer,composing=false;
const t=(en,cn)=>zh?cn:en;
function message(text){
  clearTimeout(toastTimer);$('message').textContent=text;$('message').hidden=false;
  toastTimer=setTimeout(()=>$('message').hidden=true,3600);
}
window.addEventListener('folio-download',({detail:{path,error}})=>message(error||t('Saved to ','已保存至 ')+path));
function protectedText(){
  message(t('This edit would change protected content.','此操作会改动受保护的内容。'));
}
function needsPackage(mark){
  const pkg=missingProjectPackage(m,[mark]);
  if(!pkg)return false;
  message(t('Load '+pkg+' in the main file first.','请先在主文件中加载 '+pkg+'。'));
  focusPaper();
  return true;
}
function reflow(){
  if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;render();});
}
function focusPaper(){
  if(sourceOnly||layout?.waiting)return;
  input.focus({preventScroll:true});
  // Closing a modal can leave the DOM selection in the body even though
  // the sink has focus. Restore its caret before the next keystroke.
  if(!composing&&!input.value&&document.getSelection()?.anchorNode===document.body)
    input.setSelectionRange(0,0);
}
const formulas=createFormulas($('math'),{
  matrixChange(inArray){refresh?.matrix(inArray);publishState();},
  clipboardError:()=>message(t('Could not read the clipboard.','无法读取剪贴板。')),
  getBindings:embedded?desktop.data.getBindings:undefined,
  hostShortcut:(command,e)=>Object.hasOwn(paperKeys,command)?(action(paperKeys[command]),true):
    desktop?.data.hostShortcut?.(command,e)??false,
  getSmartFences:()=>!xe&&embedded?desktop.data.getEditing?.()?.smartFences:undefined,
  manuscript:()=>m,parentSource:()=>project?.entry?.source,
  missingPackage:pkg=>message(t('Load '+pkg+' in the main file first.','请先在主文件中加载 '+pkg+'。')),
  engine:xe?'xelatex':'lualatex',
  globalShortcut,getModel:()=>m,t,
  ownsRows:node=>m.splitDisplays?.some(r=>r.from===node.from&&r.to===node.to),
  focus(node){
    sourceOnly=false;freshInline=null;active=node;math=true;pending=[];
    m.selection={anchor:node.bodyFrom,head:node.bodyTo};
    cm.sync(m.source,m.selection);render();
  },
  selection(node,anchor,head){
    if(active!==node||!math)return;
    m.selection={anchor,head};
    cm.sync(m.source,m.selection,false);
    paint();
  },
  preview(node,latex){
    if(active!==node||!math)return;
    refresh?.matrix(formulas.inArray);
    publishState();
    if(latex==null)return cm.sync(m.source,m.selection,false);
    const text=m.source.slice(0,node.bodyFrom)+latex+m.source.slice(node.bodyTo);
    cm.sync(text,{anchor:node.bodyFrom,head:node.bodyFrom+latex.length},false);
  },
  // ResizeObserver runs before paint. Place the active field and adjacent
  // ink in the same frame, including a move to the next sheet.
  resize(){if(math&&active)render();else reflow();},invalid:protectedText,
  promote(node){
    if(node!==freshInline||m.source.slice(node.bodyFrom,node.bodyTo).trim())return false;
    freshInline=null;active=null;math=false;
    // Replace the first insertion as one gesture without painting an empty frame.
    m.history(false);
    insertMath(true);
    return true;
  },
  eraseEmpty(node){
    if(!layout.objects.some(c=>c.atom===node))return;
    const selection={anchor:node.from,head:node.to};
    const op=remove({...m,selection},layout,true);
    if(!op)return select(selection);
    // Undo returns to paper, where a formula's body may have no stops.
    m.selection=selection;
    transact(op,'',true,node.from);
  },
  commit(node,latex,splitDisplay,decorate){
    if(!layout.objects.some(c=>c.atom===node))return;
    math=false;active=null;
    if(!xe)return transact(decorate,'',false,node.to);
    const to=node.to+latex.length-node.bodyTo+node.bodyFrom;
    const change=patch(node.bodyFrom,node.bodyTo,latex,to);
    if(splitDisplay)change.splitDisplay={from:node.from,to};
    transact(decorate?decorate(m,change):change,'',false,node.to);
  },
  leave(node,direction){
    math=false;active=null;
    const current=layout.objects.find(c=>c.from===node.from);
    if(current&&(direction==='up'||direction==='down')){
      const at=locate(layout,current.from,1);
      if(at?.pos===current.from)return moveVertical(at,direction==='up'?'ArrowUp':'ArrowDown',current);
    }
    goal=null;
    select(caret(direction==='after'||direction==='down'?current?.to??node.to:node.from));
  }
});
const metrics=typography(formulas.measure,()=>({project,source:m.source}),reflow);
const engine=xe?null:new Compositor(metrics),editingBlock=xe?null:new Compositor(metrics),pages=surface(formulas,metrics,embedded,xe?null:{
  t,compact:desktop?.data.hidePageMargins,changed:value=>desktop?.data.setPageMarginsHidden?.(value),
});
const runtime=desktop?.runtime??window.folioNative??(window.__TAURI__?.core?.invoke?{}:null);
let mirrored;
let native,requested=!!runtime;
const typesetter=$('typesetter'),pdf=$('pdf');
const ctex=document.createElement('button');
ctex.id='enable-ctex';ctex.style.display='none';typesetter.after(ctex);
ctex.onclick=()=>{
  if(composing||cm.composing||math)return;
  const op=chineseSupport(m);
  if(op)transact(op,'',document.body.dataset.view!=='source');
};
let checkedCtex,themeObserver,mathComposing=false;
const isComposing=()=>!!(composing||cm?.composing||mathComposing);
let readyForHost=false,queued=false,lastState,selectionState;
// A single gesture can update MathLive, CodeMirror and the paper in turn.
// Publish one consistent set of primitive values after those updates, without
// making the host a second owner of the manuscript or the selection.
function publishState(){
  if(!readyForHost||queued)return;
  queued=true;
  queueMicrotask(()=>{
    queued=false;
    if(!readyForHost||!selectionState)return;
    const ime=isComposing();
    const state={...selectionState,view:document.body.dataset.view,zoom:Math.round(pages.scale*100),
      pages:layout.pages,marks,math,continuedTables,inArray:formulas.inArray,composing:ime,
      matrixCanAddColumn:formulas.canAddColumn,matrixCanRemoveRow:formulas.canRemoveRow,
      matrixCanRemoveColumn:formulas.canRemoveColumn,
      canUndo:!ime&&(math?formulas.canUndo:!!m.undo.length),
      canRedo:!ime&&(math?formulas.canRedo:!!m.redo.length),
      linked:linked.enabled,cjk:metrics.cjkStyle,sourceFocused:cm.view.hasFocus,
      paperClipboard:canUsePaperClipboard(),painting:!!painter,
      canExport:canRequestPdf(),native:!!native,
      presented:!!layout.views&&!layout.waiting||!!native?.incomplete,
      phase:native?.error?'error':native?.incomplete?'draft':layout.phase??'draft',
      status:typesetter.textContent,canEnableCtex:!ctex.disabled&&ctex.style.display!=='none'};
    textTools?.validate();
    if(lastState&&Object.keys(state).every(key=>state[key]===lastState[key]))return;
    lastState=state;
    desktop.state(state);
  });
}
typesetter.disabled=!runtime;
pdf.hidden=!runtime;
function canRequestPdf(){
  return !!native&&!native.error&&!native.incomplete&&!math&&!isComposing();
}
function reportLayout(){
  if(checkedCtex!==m.doc){
    checkedCtex=m.doc;
    ctex.style.display=offerChineseSupport(m)?'':'none';
  }
  ctex.textContent=t('Enable CTeX','启用中文排版');
  ctex.disabled=composing||cm?.composing||math;
  const settled=layout?.phase==='converged'&&layout.revision===m.revision&&native?.session.current;
  const unmapped=native?.unmapped===m.revision&&native?.session.current;
  pdf.disabled=!(settled||unmapped)||math||composing||cm?.composing;
  // Export in the desktop ribbon can be requested while TeX is busy.
  // Consume it once, only after the requested revision reached the paper.
  if(native?.exportRevision!=null){
    if(native.exportRevision!==m.revision||!canRequestPdf())delete native.exportRevision;
    else if(settled||unmapped){
      delete native.exportRevision;
      void pdf.onclick();
    }
  }
  typesetter.textContent=xe?(settled?'XeLaTeX':native&&!native.error?
    layout.live?t('Xe · Live','Xe · 实时排版'):t('Xe · pending','Xe · 排版中'):t('Xe · unavailable','Xe · 不可用')):
    settled?'LuaLaTeX':unmapped?t('Local layout','本地版面'):layout?.phase==='paragraph'?t('Lua · pending','Lua · 待分页'):
    native?.error?t('Draft · TeX error','草稿 · TeX 错误'):
    native?.incomplete?t('Draft · empty object','草稿 · 空对象'):
    native?t('Lua · draft','Lua · 草稿'):t('Draft','草稿');
  typesetter.title=native?.error??(xe?'XeLaTeX':native?t('Switch to local draft','切换到本地草稿'):
    runtime?t('Use LuaLaTeX','使用 LuaLaTeX'):t('Approximate layout. No TeX runtime.','近似排版，未连接 TeX 引擎。'));
  publishState();
  if(layout?.waiting){
    const waiting=native&&!native.error;
    paper.setAttribute('aria-busy',String(Boolean(waiting)));
    paper.dataset.notice=waiting?t('Typesetting…','正在排版…'):
      t('TeX layout unavailable.','暂时无法排版。');
  }else if(paper.hasAttribute('data-notice')){
    delete paper.dataset.notice;
    paper.removeAttribute('aria-busy');
  }
}
function disconnect(){
  if(!native)return;
  const old=native;native=null;
  old.ink.close();return old.session.close().catch(()=>{});
}
function connect(retained){
  disconnect();
  if(!runtime||!requested)return;
  const own={ink:xe?createXeLayout():createNativeLayout(project,pages),projected:retained};
  function failed(reason){
    if(native!==own)return;
    own.error=String(reason?.message??reason);
    message(own.error.slice(0,196));reportLayout();
  }
  async function received(frame){
    if(own!==native)return;
    try{
      const next=await own.ink.accept(frame,m,layout.fontSize,pages.density);
      if(!next||native!==own||!frame.isCurrent())return;
      own.error=null;
      // Empty placeholders can emit no native ink. Keep their provisional
      // edit targets until TeX supplies an unambiguous replacement.
      const mapped=new Set(next.lines.map(line=>line.part));
      const activeBlock=inside(m.doc,m.selection.head).block;
      // A clean PDF may have no registration at all. Never project the
      // previous hits onto it or take a live edit away from the keyboard.
      // Export still uses the verified PDF for this revision.
      if(!xe&&next.pdfBacked&&!next.lines.length&&m.change&&sourceSelection!==m.selection&&
          document.body.dataset.view!=='source'&&(!layout.views||layout.source===m.source)&&
          locate(layout,m.selection.head)?.pos===m.selection.head){
        own.unmapped=m.revision;
        own.incomplete=false;
        own.projected=null;
        reportLayout();
        return;
      }
      own.unmapped=null;
      const missing=!next.pdfBacked&&!project.entry&&activeBlock&&fields({blocks:[activeBlock]}).some(part=>!mapped.has(part)&&(
        part.stacked||part.emptyTo!=null||part.runs?.length===0||
        part.runs?.some(r=>r.type==='math'&&!m.source.slice(r.bodyFrom,r.bodyTo).trim())||
        part.type==='math'&&!m.source.slice(part.bodyFrom,part.bodyTo).trim()));
      if(missing){
        own.incomplete=true;reportLayout();return;
      }
      own.incomplete=false;own.projected=next;
      if(!composing&&!math&&!document.querySelector('dialog[open]')){
        const first=xe&&layout.waiting;
        render();
        // The first call to focusPaper happened before Xe had a target.
        // Do not take focus back from Source, search or a parent dialog.
        const owner=window.frameElement?.ownerDocument;
        if(first&&document.body.dataset.view!=='source'&&document.activeElement===document.body&&
          (owner?.activeElement===window.frameElement||owner?.activeElement===owner?.body||
            owner?.activeElement?.matches('#folio-toggle,#folio-typeset')))focusPaper();
      }
    }catch(error){if(frame.isCurrent())failed(error);}
  }
  const createSession=xe?createXeSession:createNativeSession;
  own.session=createSession({...runtime,...xe?{blankSource:xeBlank,projectSource:xeProbe}:{},entry:project.entry,
    attachedSnapshot:project.attachedSnapshot,language:zh?'zh':'en',onFrame:received,onWarm:received,
    onError:failed,onStatus:status=>{
      if(native===own&&status==='declined'){requested=false;disconnect();render();}
    }});
  native=own;
}
typesetter.onclick=()=>{
  if(!runtime||composing||cm?.composing)return;
  formulas.finish();requested=xe||!requested;connect(xe?native?.projected:undefined);render(true);
};
pdf.onclick=async()=>{
  const current=native,revision=m.revision;
  if(pdf.disabled||!current)return;
  try{
    const data=await current.session.exportPdf(revision);
    if(native!==current||revision!==m.revision||!canRequestPdf())return;
      if(desktop)return await desktop.download(new Blob([data],{type:'application/pdf'}),project.name.replace(/\.tex$/i,'')+'.pdf');
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([data],{type:'application/pdf'}));
    link.download=project.name.replace(/\.tex$/i,'')+'.pdf';link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),20000);
  }catch(e){message(e.message);}
};
window.addEventListener('pagehide',disconnect);
// A protected span has no local visual representation. Its source is not
// printable text. Keep the last native sheets until the replacement is ready,
// without exposing old source offsets as edit targets.
function pendingPaper(model,base){
  const fontSize=base?.fontSize??namedFontSizes(model.source.slice(0,model.doc.from)).normalsize*96/72.27;
  return {waiting:true,views:base?.views,pages:base?.pages??1,lines:[],objects:[],frames:[],areas:[],rules:[],
    fontSize,width:W,left:0,top:0,phase:'pending'};
}
function compose(model){
  // A TeX frame can legitimately omit an empty math box. Pin the host
  // layout until MathLive commits so a resize cannot remove the live input.
  const pin=math&&active&&model===m;
  if(pin&&layout?.views&&!layout.parent)return layout.host??layout;
  const base=pin?layout?.parent:native?.projected;
  if(base?.doc===model.doc&&base.revision===model.revision)return base;
  if(xe){
    // A result can arrive underneath a preedit. Its page has never been
    // shown, so the live input still belongs to the displayed sheets.
    const sheet=pendingPaper(model,inputAnchor&&layout?.inputOnly?layout:base);
    if(!base)return {...sheet,xe:true,pdfBacked:true};
    const edit=model===m&&inputAnchor?xeInput(model,inputAnchor):null;
    return {...sheet,...edit,waiting:false,xe:true,pdfBacked:true,inputOnly:true};
  }
  const before=base?.source.slice(0,base.doc.from),after=base&&model.source.slice(0,model.doc.from);
  if(base&&(before===after||plainSupportChange(before,after,model.eol))){
    const anchor=base.anchor??base;
    if(before===after){
      const local=(block,measure)=>editingBlock.layout(model.source,{...model.doc,blocks:[block]},measure);
      // A second paragraph may be edited before the first reaches TeX.
      // Retain the first echo on its native baseline, including its hit map.
      // Never chain whole layouts or reuse ink across native revisions.
      if(!pin&&layout?.views===anchor.views&&layout.phase==='draft'){
        let prior=layout.prefix;
        if(layout.echo&&model.change?.before===layout.source){
          const block=inside(layout.doc,model.change.edits[0].from).block;
          if(block?.type==='paragraph'&&block.from>layout.echo.row.to){
            const {echo,lines,doc,source,views,fontSize,targets}=layout;
            prior={lines,doc,source,views,fontSize,targets,until:block.from,ink:[...prior?.ink??[],echo]};
          }
        }
        if(prior&&model.source.startsWith(prior.source.slice(0,prior.until))){
          const next=echo(prior,model,local)??blockDraft(prior,model,editingBlock);
          if(next&&(next.echo||next.band)&&prior.ink.every(({row})=>next.lines.some(l=>
              l.from===row.from&&l.page===row.page&&!l.local&&l.base===row.base))&&
              !next.objects.some(c=>c.local&&c.atom.type==='raw'&&!c.code)){
            next.prefix=prior;
            next.parent=anchor;
            return next;
          }
        }
      }
      const inline=echo(anchor,model,local);
      if(inline)return inline;
      if(inside(model.doc,model.selection.head).block?.prose){
        const body=bodyDraft(anchor,model,editingBlock,{layout:(source,doc)=>engine.layout(source,doc,undefined,continuedTables)});
        if(body)return body;
      }
    }
    const provisional=blockDraft(anchor,model,editingBlock);
    if(provisional&&!provisional.objects.some(c=>c.local&&c.atom.type==='raw'&&!c.code))return provisional;
  }
  // Opaque objects own just their source ranges. An unavailable TeX session
  // must not remove the input surface or the neighbouring insertion stops.
  return engine.layout(model.source,model.doc,undefined,continuedTables);
}
function render(reveal=false){
  if(!m)return;
  if(desktop&&m.source!==mirrored){
    if(desktop.sync(m.source,m.change))mirrored=m.source;
    else message(t('The file changed externally. Save a project copy first.','文件已在外部更改，请先另存工程副本。'));
  }
  if(composition)return paintComposition();
  if(xe&&composing)return;
  formulas.begin(m.source,m.change);
  if(native&&native.revision!==m.revision){
    native.revision=m.revision;native.error=null;native.incomplete=false;
    void native.session.update({source:m.source,doc:m.doc,revision:m.revision,mainFile:project.path??'main.tex',assets:project.assets});
  }
  layout=compose(m);
  context.refresh(layout);
  if(xe&&(layout.live||layout.phase==='converged'))inputAnchor=null;
  if(!xe&&math&&active&&layout.views&&!layout.band){
    const dim=formulas.measure(active,m.source.slice(active.bodyFrom,active.bodyTo),layout.fontSize);
    layout=reserveField(layout,active,dim);
  }
  paint(reveal);
}
function paint(reveal=false){
  clearProbe();
  if(!layout||!linked||composition||xe&&composing)return;
  const ready=native?.projected;
  if(ready?.doc===m.doc&&ready!==layout&&!math&&!document.querySelector('dialog[open]'))return render(reveal);
  find.sync();
  const {head}=m.selection;
  const {part,block,run}=inside(m.doc,head);
  const pos=locate(layout,head,affinity);
  // A complete PDF can replace editable ink without providing a caret at
  // the old selection. Leave CodeMirror and history intact, and require a
  // new paper hit before the hidden textarea or ribbon can write there.
  const wasDisabled=input.disabled;
  const unmapped=(at,owner,target,stop)=>owner?.prose&&owner!==target&&
    !(at===stop?.pos&&target===stop.line.part);
  const {anchor}=m.selection;
  const start=anchor!==head&&inside(m.doc,anchor);
  const inColumns=!!columnsAt(m,block);
  const section=inColumns||theoremKinds.includes(block?.container?.name)||!!block?.prose&&theoremKinds.some(name=>m.source.startsWith('\\begin{'+name+'}',block.from));
  const onPaper=document.activeElement===input;
  // A source cursor can sit inside a control word or an unprinted argument.
  // Never turn locate()'s nearest stop into a paper edit target there.
  const fromCode=sourceSelection===m.selection;
  const begin=anchor!==head&&(fromCode||start.block?.prose)?locate(layout,anchor):null;
  input.disabled=!math&&((fromCode||layout.pdfBacked||layout.live||project.entry&&layout.views)&&pos?.pos!==head||
    fromCode&&anchor!==head&&begin?.pos!==anchor||unmapped(head,block,part,pos)||
    start&&unmapped(anchor,start.block,start.part,begin));
  if(wasDisabled&&!input.disabled&&(fromCode||xe&&(layout.live||layout.phase==='converged')))sourceOnly=false;
  if(input.disabled){
    sourceOnly=true;active=null;wordArmed=false;pending=[];
    // A newly wrapped section has no draft stops. Only the current TeX
    // result can restore the selection that disabling this input blurred.
    if(section&&!layout.views&&native&&onPaper&&document.hasFocus())
      pendingSectionFocus={doc:m.doc,revision:m.revision,selection:m.selection};
  }
  if(pendingSectionFocus){
    const {doc,revision,selection}=pendingSectionFocus;
    if(m.doc!==doc||m.revision!==revision||m.selection!==selection||!native||!section)
      cancelSectionFocus();
    else if(layout.views&&layout.revision===revision){
      cancelSectionFocus();
      if(!input.disabled&&pos?.pos===head&&document.activeElement===document.body&&
        document.hasFocus()&&!isComposing()){
        sourceOnly=false;focusPaper();
      }
    }
  }
  if(!math&&!sourceOnly&&anchor!==head&&!active){
    active=layout.objects.find(c=>c.atom?.type==='image'&&c.from===Math.min(anchor,head)&&c.to===Math.max(anchor,head))?.atom;
  }
  refresh?.({m,block,active,marks,pending,run,math,inArray:formulas.inArray,linked:linked.enabled,cjk:metrics.cjkStyle});
  const page=1+Math.floor((pos?.line.y??0)/PITCH);
  const [a,b]=bounds(m.selection);
  if(xe&&!math)formulas.selectObject(!sourceOnly&&a!==b?a:null,b);
  if(xe&&!active&&!sourceOnly&&a!==b&&layout.revision===m.revision)
    active=layout.objects.find(c=>c.from===a&&c.to===b&&c.atom.type==='image')?.atom;
  const kind=active?.type??(part?.type==='caption'||block?.prose&&part?.runs?part.type:block?.type)??'source';
  if(embedded){
    const table=block?.type==='table'&&part!==block.caption;
    // The head of a forward selection is exclusive. It can already point
    // at a closing brace or the next style, outside the selected text.
    let selected=run,runs;
    if(a!==b){
      runs=part?.runs?.filter(r=>r.to>a&&r.from<b);
      selected=a>=part?.bodyFrom&&b<=part?.bodyTo&&runs?.length?
        {marks:runs[0].marks?.filter(key=>runs.every(r=>r.marks?.includes(key)))}:null;
    }
    const gridReady=xe&&table&&!sourceOnly&&!input.disabled&&!layout.inputOnly&&layout.revision===m.revision;
    selectionState={...selectionStyle(block,selected,pending),page,kind,table,image:kind==='image',
      grid:!!m.selection.grid,canPaint:!math&&!sourceOnly&&!m.selection.grid&&!!part?.runs,painter:!!painter,
      lua:!xe,tableTools:!xe&&table?tableTools(m):null,
      ...!xe&&imageSelectionState(m,active,layout,metrics),
      ...!xe&&textStyleState(m,pending,block,sourceOnly||math?null:part,runs),
      paragraphReady:!sourceOnly&&block?.type==='paragraph'&&!block.wrapper&&!part?.argument,
      border:!!block?.paragraphAttrs?.border,
      pageSetup:pageControls(m),inColumns,columnsReady:!input.disabled&&!!native,
      canWrapTheorem:!!native&&!sourceOnly&&!input.disabled&&canWrapTheorem(m),
      ...fontSizeState(m,pending,block,sourceOnly||math?null:part,runs),
      ...xe&&characterState(m,pending,sourceOnly||math?null:part,runs),
      ...xe&&objectState(m,layout,active),
      canCrop:xe&&active?.type==='image'&&!!cropInsets(m.source,layout.objects.find(c=>c.atom===active)),
      xe,canParagraph:xe&&!sourceOnly&&!input.disabled&&!math&&kind==='paragraph'&&!part?.argument,
      spaceBefore:block?.paragraphAttrs?.spaceBefore??(xe?'0pt':undefined),spaceAfter:block?.paragraphAttrs?.spaceAfter??(xe?'0pt':undefined),
      paragraphBorder:!!block?.paragraphAttrs?.border,
      continuation:gridReady?tableContinuation(m):null,
      tableFamily:table?block.family:null,
      tableSettings:gridReady?tableSettings(m):null,
      tableHasCaption:table&&!!block.caption,
      rows:table?block.rows.length:0,cols:table?block.rows[0].length:0,hasSelection:a!==b};
  }else{
    $('pages').textContent=t('Page ','页 ')+page+' / '+layout.pages;
    const names={paragraph:['Paragraph','段落'],heading:['Heading','标题'],math:['Equation','公式'],image:['Image','图片'],raw:['Source','源码'],source:['Source','源码'],caption:['Caption','题注'],table:['Table','表格'],list:['List','列表']};
    $('range').title=t('Inspect glyphs and source ranges','检查字形和源码区间');
    $('range').textContent=t(...names[kind])+(block?' '+(m.doc.blocks.indexOf(block)+1):'')+'   ·   '+(a===b?a:a+' – '+b);
    const prefix=m.source.slice(0,head).split(/\r\n?|\n/);
    $('location').textContent=t('Ln ','行 ')+prefix.length+t('   Col ','   列 ')+(prefix.at(-1).length+1);
  }
  dirty=m.source!==project.source;
  document.title=(dirty?'• ':'')+project.name+' · Lineae';
  reportLayout();
  pages.paint({layout,source:m.source,selection:m.selection,active,math,affinity,marks},reveal);
  updateTextHover?.();
  formulas.selected(active,math,m.selection);
  pictures?.update(m,layout,active);
  linked.update();
}
function select(selection,focus=true,scroll=true){
  sourceOnly=false;
  const refocus=focus&&input.disabled;
  if(focus&&!refocus)focusPaper();
  wordArmed=selection.anchor===selection.head;
  m.selection=selection;
  active=layout.objects.find(c=>c.from===Math.min(selection.head,selection.anchor)&&c.to===Math.max(selection.head,selection.anchor))?.atom;
  math=false;
  cm.sync(m.source,selection,scroll);
  if(layout.inputOnly&&inputAnchor)render(scroll);
  else paint(scroll);
  if(refocus)focusPaper();
}
function transact(change,group='',focus=true,anchorAt){
  if(!change){protectedText();return;}
  if(!change.edits){select(change.next,focus);return;}
  // An empty document has a synthetic caret just before the terminator.
  // Keep the terminator on its own line for the rich editor's importer.
  const end=m.doc.to,last=change.edits.at(-1);
  if(last?.from===end&&(last.to??end)===end&&last.insert&&!/[\r\n]$/.test(last.insert)&&
    m.source.startsWith('\\end{document}',end)&&m.doc.blocks.at(-1)?.from===end)
    change.edits.push({from:end,insert:m.eol});
  if(xe&&(layout.live||layout.phase==='converged')){
    const start=anchorAt??bounds(m.selection)[0],anchor=locate(layout,start,affinity);
    inputAnchor=anchor?.pos===start?anchor:null;
  }
  wordArmed=false;
  m.apply(change.edits,change.next,group,null,change.splitDisplay);
  active=null;math=false;affinity=1;goal=null;
  if(focus)focusPaper();
  render(true);
  if(!change.preserveSourcePosition&&m.selection.head===m.selection.anchor){
    const snapped=locate(layout,m.selection.head);
    if(snapped&&!layout.views&&snapped.pos!==m.selection.head&&!inside(m.doc,m.selection.head).block?.prose)
      m.selection=caret(snapped.pos);
  }
  cm.sync(m.source,m.selection);
}
function history(forward){
  sourceOnly=false;
  formulas.finish();wordArmed=false;
  const anchor=xe&&document.activeElement===input?locate(layout,m.selection.head,affinity):null;
  if(!m.history(forward))return true;
  inputAnchor=anchor?.line.origin??anchor;
  active=null;math=false;pending=[];goal=null;
  cm.sync(m.source,m.selection);
  render(true);
  return true;
}
function changed(edits,selection,group){
  if(edits.length)inputAnchor=null;
  sourceOnly=false;
  wordArmed=false;
  if(edits.length)m.apply(edits,selection,group);
  sourceSelection=m.selection=selection;
  active=null;pending=[];math=false;
  if(edits.length)render(true);
  else paint(true);
}
const find=createFind({read:()=>({m,layout}),select,transact,t,focusPaper});
function load(data){
  closeSourceFragment();
  painter=null;backticks=null;
  find.close();
  copiedObject=null;
  inputAnchor=null;sourceOnly=false;project=data;freshInline=null;wordArmed=false;
  metrics.clear();math=false;active=null;pending=[];marks=false;goal=null;affinity=1;editPrefix=false;
  $('name').value=project.name;
  m=new Manuscript(project.source,{xe,inherited:project.entry&&projectProfile(project.entry.source,xe)});
  connect();
  const para=m.doc.blocks.find(b=>b.type==='paragraph');
  // A formatting command can precede the first actual insertion stop.
  if(para)m.selection=caret(xe?para.runs[0]?.from??para.bodyFrom:para.bodyFrom);
  if(data.snapshot){
    const {selection,undo,redo,splitDisplays}=structuredClone(data.snapshot);
    Object.assign(m,{selection,undo,redo,splitDisplays});
    documentZoom=data.snapshot.documentZoom;
    splitZoom=data.snapshot.splitZoom;
  }
  if(!cm)cm=sourceView($('source'),()=>m,changed,()=>{reportLayout();linked.update();},desktop?.data);
  linked??=createFocus({enabled:!embedded||!!desktop.data.linkedWordOutlines,cm,paper,stack,pages,read:()=>({m,layout,active,math,affinity,composing:composing||cm.composing||layout?.inputOnly})});
  cm.sync(m.source,m.selection,false);
  cm.view.scrollDOM.scrollTop=0;
  paper.scrollTop=0;
  render();
}
function confirmDiscard(){
  if(!dirty)return Promise.resolve(true);
  const dialog=$('confirm');
  dialog.querySelector('p').textContent=t('Discard unsaved changes to ','放弃未保存的修改？ ')+project.name+(zh?'':'?');
  const [cancel,yes]=dialog.querySelectorAll('button');
  cancel.textContent=t('Cancel','取消');yes.textContent=t('Discard','放弃');
  dialog.returnValue='cancel';
  return new Promise(resolve=>{dialog.onclose=()=>resolve(dialog.returnValue==='continue');dialog.showModal();});
}
if(!desktop)window.addEventListener('beforeunload',e=>{if(dirty||math){e.preventDefault();e.returnValue='';}});
$('name').onchange=()=>{
  const name=$('name').value.trim().replace(/[\\/:*?"<>|]/g,'-').replace(/\.tex$/i,'');
  project.name=(name||'main')+'.tex';$('name').value=project.name;
  if(project.path)project.path=project.path.replace(/[^/]*$/,()=>project.name);
  paint();
};
async function save(zip,as=false){
  formulas.finish();
  const current=m.source;
  try{
    if(desktop&&!zip){
      const result=await desktop.save(as);
      if(result){
        $('name').value=project.name=result.name;
        if(m.source===current)project.source=current;
        paint();
        if(!embedded)message(t('Saved','已保存'));
      }
      return;
    }
    const {name,blob}=await saveFiles(project,current,zip);
    if(desktop)return await desktop.download(blob,name);
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);link.download=name;link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),20000);
    if(zip||!project.assets.size){project.source=current;paint();}
    else message(t('TeX saved separately. Save project to include images.','已单独保存 TeX。保存工程可包含图片。'));
  }catch(err){message(err.message);}
}
async function open(files){
  formulas.finish();
  try{
    const data=await openFiles(files);
    if(await confirmDiscard())load(data);
  }catch(err){message(err.message);}
}
$('open').onchange=e=>{const files=[...e.target.files];e.target.value='';if(files.length)open(files);};
function editTarget(){
  const model=m,{revision,selection}=m;
  return {current:()=>(!embedded||readyForHost&&desktop.data.current?.()!==false)&&m===model&&m.revision===revision&&m.selection===selection&&
    !sourceOnly&&!math&&!isComposing()&&document.body.dataset.view!=='source'};
}
const upload=$('upload'),acceptedImages=upload.accept;
let picker;
function choosePictures(key){
  picker={key,target:active,...editTarget()};
  upload.multiple=key==='subfigures';
  upload.accept=upload.multiple||key==='addSubfigure'?'image/png,image/jpeg':acceptedImages;
  upload.click();
}
async function addXePictures(files,{key,target,current}={key:'image',...editTarget()}){
  if(!files.length||!current()||key==='replace'&&target?.type!=='image')return;
  const group=key==='subfigures'||key==='addSubfigure';
  const insertion=paths=>{
    if(group)return objectEdit(m,layout,target,key,{paths,path:paths[0]});
    if(key==='replace'){
      const op=patch(target.bodyFrom,target.bodyTo,paths[0],target.from);
      if(xe)op.next.head=target.to+paths[0].length-(target.bodyTo-target.bodyFrom);
      return op;
    }
    const cmd='\\includegraphics[width=0.6\\linewidth]{'+paths[0]+'}';
    const op=withPackages(m,insertObject(m,cmd),['graphicx']);
    if(xe&&op)op.next.head=op.next.anchor+cmd.length;
    return op;
  };
  try{
    if(!group&&key!=='replace'&&project.entry&&!packageDeclarations(project.entry.source).some(p=>p.name==='graphicx'))
      return message(t('Load graphicx in the main file to insert pictures.','请在主文件中加载 graphicx 后再插入图片。'));
    // Check the insertion site before copying anything into a project.
    if(group&&files.some(file=>!/\.(png|jpe?g)$/i.test(file.name)))
      return message(t('Choose PNG or JPEG pictures.','请选择 PNG 或 JPEG 图片。'));
    if(!insertion(['check.png']))return protectedText();
    const staged={...project,assets:new Map(project.assets),added:new Set(project.added)},paths=[];
    for(const file of files){
      const path=desktop&&project.project?await desktop.asset(file):addImage(staged,file,m.source);
      if(!path||!current())return;
      if(desktop&&project.project)staged.assets.set(path,file);
      paths.push(path);
    }
    const op=insertion(paths);
    if(!op)return protectedText();
    project.assets=staged.assets;
    project.added=staged.added;
    const model=m;
    transact(op);
    const after=editTarget();
    if(desktop&&!project.project){
      for(const [i,file] of files.entries()){
        if(m!==model||embedded&&(!readyForHost||desktop.data.current?.()===false))return;
        await desktop.asset(file,paths[i]);
      }
    }
    if(!after.current())return;
    const image=layout.objects.find(c=>c.atom.path===paths[0]);
    if(image)select({anchor:image.from,head:image.to});
  }catch(err){message(err.message);}
}
let imagePicker;
if(!xe)$('upload').accept=imageAccept;
async function addPictures(files,subfigures=false,replace=false,append=false){
  if(xe)return addXePictures(files.slice(0,1));
  if(sourceOnly||math||isComposing()||document.body.dataset.view==='source'||replace&&active?.type!=='image')return;
  if((append||replace)&&files.length!==1||append&&active?.groupFrom==null)return;
  const written=[];
  const report=reason=>message(written.length?reason+' '+t('Files already saved in the project','以下文件已写入工程')+' '+written.join(', '):reason);
  try{
    const packages=packageDeclarations(project.entry?.source??m.doc.declarationPreamble??'').filter(p=>p.scope==='document');
    const graphicx=packages.some(p=>p.name==='graphicx');
    if(project.entry&&!graphicx&&!replace)
      return message(t('Load graphicx in the main file to insert pictures.','请在主文件中加载 graphicx 后再插入图片。'));
    if((subfigures||append)&&project.entry&&!packages.some(p=>p.name==='subcaption'))
      return message(t('Load subcaption in the main file to insert subfigures.','请在主文件中加载 subcaption 后再插入子图。'));
    const destination=xe||replace||append?m:pictureTarget(m);
    if(!destination||!replace&&!append&&!insertObject(destination,'\\includegraphics{image.png}'))return protectedText();
    if((subfigures||append)&&(packages.some(p=>['subfigure','subfig'].includes(p.name))||
      !(append?appendSubfigure(m,active,'image.png'):insertSubfigureSet(destination,['image.png']))))
      return protectedText();
    const state=m,{revision,selection}=m,target=active,owner=document.activeElement;
    const current=(version,range)=>m===state&&m.revision===version&&m.selection===range&&
      (!desktop?.data?.current||desktop.data.current())&&!sourceOnly&&!math&&!isComposing()&&
      document.body.dataset.view!=='source'&&(document.activeElement===owner||document.activeElement===input);
    const stagedBatch=await stagePictures(project,m.source,files,{current:()=>current(revision,selection),t,written,
      native:!!native,
      persist:desktop&&project.project?item=>desktop.asset(item):null});
    if(!stagedBatch||!current(revision,selection)){
      if(written.length)report(t('Insertion cancelled.','插入已取消。'));
      return;
    }
    const {paths,staged}=stagedBatch;
    const path=paths[0];
    const body=paths.map(path=>'\\includegraphics[width=0.6\\linewidth]{'+path+'}').join(m.eol.repeat(2));
    const op=replace?patch(target.bodyFrom,target.bodyTo,path,target.from):
      withPackages(m,append?appendSubfigure(m,target,path):subfigures?insertSubfigureSet(destination,paths):insertObject(destination,body),['graphicx']);
    if(!op){
      if(written.length)report(t('Insertion cancelled.','插入已取消。'));
      else protectedText();
      return;
    }
    const prior=project.assets;
    Object.assign(project,staged);
    transact(op);
    if(desktop&&!project.project&&m.revision!==revision){
      const {revision:version,selection:after}=m;
      await Promise.all([...staged.assets].filter(([name])=>!prior.has(name)).map(([name,item])=>desktop.asset(item,name)));
      if(!current(version,after))return;
    }
    const image=layout.objects.find(c=>c.atom.path===path&&c.from===m.selection.head);
    if(image)select({anchor:image.from,head:image.to});
  }catch(err){report(err.message);}
}
if(xe){
  upload.oncancel=()=>{picker=null;};
  upload.onchange=()=>{
    const job=picker??{key:'image',...editTarget()},files=[...upload.files];
    picker=null;upload.value='';
    void addXePictures(files,job);
  };
}else{
  $('upload').oncancel=()=>{imagePicker=null;};
  $('upload').onchange=e=>{
    const files=[...e.target.files];
    const picker=imagePicker;
    imagePicker=null;
    e.target.value='';
    if(picker&&(m!==picker.model||m.revision!==picker.revision||m.selection!==picker.selection))return;
    if(files.length)addPictures(files,picker?.subfigures,picker?.replace,picker?.append);
  };
}
let documentZoom=desktop?.data?.zoom??100,splitZoom=desktop?.data?.splitZoom??100;
function mode(name){
  closeSourceFragment();
  if(name==='source')painter=null;
  find.close();
  const previous=document.body.dataset.view;
  document.body.dataset.view=name;
  cm.setVisible(name!=='paper');
  if(embedded&&previous!==name){
    if(previous==='split')pages.setZoom(documentZoom/100);
    else if(name==='split')pages.setZoom(splitZoom/100);
  }
  if(name==='source')cm.view.focus();
  else if(name==='paper')focusPaper();
  if(name!=='paper'&&previous==='paper'&&!math&&!cm.composing)cm.sync(m.source,m.selection);
  cm.view.requestMeasure();render(true);
}
function insertMath(display,command,latex){
  const [a,b]=bounds(m.selection);
  const selected=m.source.slice(a,b);
  const numbered=display==='numbered';
  if(/[\r\n$%&]/.test(selected))return protectedText();
  const text=display?'\\['+selected+'\\]':'$'+(selected||' ')+'$';
  const body=numbered?'\\begin{equation}'+selected+'\\end{equation}':text;
  const op=insertObject(m,body,!display);
  if(!op)return protectedText();
  transact(op);
  const node=layout.objects.find(c=>c.from===m.selection.head&&c.atom.type==='math')?.atom;
  if(node){
    formulas.edit(node);
    freshInline=!display&&!selected?node:null;
    if(command||latex){
      if(selected)formulas.command('selectAll');
      if(latex)formulas.insert(latex);
      else formulas.run(command);
    }
  }
}
async function editCodeBlock(){
  if(xe||!desktop?.data.editCode)return action('codeBlock');
  const owner=m,{revision,selection}=owner;
  const draft=insertDraft('codeBlock',owner,layout);
  if(!draft?.editing)return protectedText();
  const code=await desktop.data.editCode(draft.code,draft.language);
  if(m!==owner||m.revision!==revision||m.selection!==selection||!desktop.data.current())return;
  if(code!==null&&code!==draft.code)transact(draft.apply({code}));
  else focusPaper();
}
function editRaw(node){
  if(xe&&isVerbatim(m,node))return action('codeBlock');
  if(node.type==='raw'&&m.source.startsWith('\\index{',node.from))
    return runProseCommand('index',{m,project,layout,t,focusPaper,transact,action,protectedText},node);
  if(!xe&&footnoteMarker(m.source,node)&&commandProfile().proseCommands.includes('footnote'))
    return runProseCommand('footnote',{m,layout,t,focusPaper,transact,action,protectedText,editFragment},node);
  if(isVerbatim(m,node)||inlineCode(m,node))return editCodeBlock();
  const ref=referenceAt(m.source,node);
  if(ref)return runProseCommand(ref.command,{m,project,layout,t,focusPaper,transact,action,protectedText},node);
  const cell=layout.objects.find(c=>c.atom===node);
  if(cell)return editFragment(cell,cell.y+cell.height+6);
  protectedText();
}
function editFragment({from,to},top){
  if(isComposing()||math||from<0||from>to||to>m.source.length)return;
  if(document.body.dataset.view!=='paper'){
    m.selection={anchor:from,head:to};
    cm.sync(m.source,m.selection);
    return cm.view.focus();
  }
  return editSourceFragment({m,current:()=>m,from,to,top,transact,history,
    leave:pos=>select(sourceSelection=caret(pos))});
}
function commandProfile(){
  const preamble=m.doc.declarationPreamble??'';
  const {macros,shadowed,loaded}=!m.doc.from&&m.doc.inherited||declarations(preamble);
  const proseCommands=availableProseCommands({m,project,shadowed,preamble:xe?'':m.doc.inherited?.declarationPreamble??preamble,loaded:loaded??
    new Set(packageDeclarations(preamble).filter(p=>p.scope==='document').map(p=>p.name))});
  return {macros,proseCommands};
}
function openCommands(){
  const actions={textsc:'smallcaps',texttt:'mono',sout:'strike',hrule:'rule',quote:'quote',href:'link',verbatim:'codeBlock',textbf:'bold',textit:'italic',underline:'underline',section:'section',
    subsection:'subsection',subsubsection:'subsubsection',itemize:'itemize',enumerate:'enumerate',
    tabular:'table',includegraphics:'image',equation:'numbered',displaymath:'display',math:'inline'};
  const {macros,proseCommands}=commandProfile();
  const revision=m.revision;
  formulas.openPalette({
    rect:()=>input.getBoundingClientRect(),macros,extra:[...Object.keys(actions),...proseCommands],
    literal:()=>type('\\'),
    choose(name){
      if(m.revision!==revision)return;
      if(name==='eqref'&&needsPackage('amsmath')||name==='resizebox'&&needsPackage('graphicx'))return;
      if(Object.hasOwn(actions,name))action(actions[name]);
      else if(proseCommands.includes(name))runProseCommand(name,{m,project,layout,t,focusPaper,transact,action,protectedText});
      else insertMath(false,name);
    },
  });
}
function applyPainter(){
  if(xe)return finishPaint();
  if(!painter||painter.owner!==m||m.selection.grid||math||sourceOnly||m.selection.anchor===m.selection.head)return;
  const op=paintFormat(m,painter.format);
  if(!op)return protectedText();
  if(op.missing)return message(t('Load '+op.missing+' in the main file first.','请先在主文件中加载 '+op.missing+'。'));
  if(!painter.sticky)painter=null;
  pending=[];
  if(op.edits.length)transact(op);
  else paint();
}
function action(key,value){
  if(isComposing())return;
  if(m.selection.grid&&!gridControl(key))return;
  if(m.selection.grid&&['leftCell','centerCell','rightCell'].includes(key))
    key=({leftCell:'flushleft',centerCell:'center',rightCell:'flushright'})[key];
  if(m.selection.grid&&['bold','italic','mono','clear'].includes(key))
    return transact(formatCells(m,layout,key));
  if(key==='formatPainter'&&!xe){
    if(painter){
      if(value>=2)painter.sticky=true;
      else painter=null;
    }else{
      const format=!math&&!sourceOnly&&captureFormat(m);
      if(!format)return protectedText();
      painter={owner:m,format,sticky:value>=2};
    }
    focusPaper();paint();return;
  }
  if(key==='selectAll'){
    const {from,to}=m.doc;
    if(!xe)return select({anchor:from,head:to});
    // Neither document delimiters nor surrounding trivia are paper stops.
    if(layout.inputOnly||layout.revision!==m.revision)return;
    const first=locate(layout,from),last=locate(layout,to);
    if(first&&last)select({anchor:first.pos,head:last.pos});
    return;
  }
  if(key==='formatPainter'&&xe){
    if(!canUsePaperClipboard())return;
    if(painter)painter=value?{...painter,sticky:true}:null;
    else{
      const marks=capturePaint(m,layout);
      if(!marks)return protectedText();
      painter={marks,sticky:!!value};
    }
    publishState();
    return;
  }
  if(key==='paste'||key==='copy'||key==='cut'){
    if(!canUsePaperClipboard())return;
    return key==='paste'?paperClipboard.paste(value):paperClipboard.copy(key==='cut');
  }
  if(key==='mode'){
    if(!['paper','split','source'].includes(value))return;
    key=value;
  }
  if(key==='pdf'){
    if(!canRequestPdf())return;
    if(!pdf.disabled)return pdf.onclick();
    native.exportRevision=m.revision;
    return;
  }
  if(key==='pageSetup'){
    if(math||!value)return;
    const change=pageEdit(m,value);
    if(!change)return false;
    transact(change,'',false);
    return true;
  }
  if(key==='typesetter')return typesetter.onclick();
  if(key==='ctex')return ctex.onclick();
  if(key==='formula'&&(typeof value!=='string'||!value.trim()))return;
  if(key==='style')key=value;
  if(!xe&&!math&&key==='underline'&&selectionState?.canSetUnderlineStyle){
    key='underlineStyle';value=selectionState.underlineStyle?null:'single';
  }
  if(!xe&&['fontFamily','color','background','highlight','underlineStyle'].includes(key)){
    if(math||sourceOnly)return;
    const op=textStyleEdit(m,key,value,pending);
    if(!op)return protectedText();
    if(op.missing)return message(t('Load '+op.missing+' in the main file first.','请先在主文件中加载 '+op.missing+'。'));
    pending=op.pending??[];
    if(!op.pending)return transact(op);
    focusPaper();paint();return;
  }
  if(['size','color','background'].includes(key)&&value!=null)key+=':'+value;
  if(typeof key!=='string')return;
  if(desktop&&['open','new'].includes(key))return desktop.replace(key);
  if(key==='save'||key==='save-as')return save(false,key==='save-as');
  if(key==='linked'){
    if(typeof value!=='boolean'||linked.enabled!==value){linked.toggle(typeof value==='boolean'?value:undefined);wordArmed=false;paint();}
    return;
  }
  if(key==='marks'){marks=typeof value==='boolean'?value:!marks;return paint();}
  if(['zoom','in','out','fit'].includes(key)){
    if(key==='zoom'&&!Number.isFinite(value))return;
    pages.setZoom(key==='fit'?0:key==='zoom'?value/100:pages.scale+(key==='in'?.1:-.1));
    if(document.body.dataset.view==='split')splitZoom=pages.scale*100;
    else documentZoom=pages.scale*100;
    linked.update();
    publishState();
    return;
  }
  if(key==='cjk'){
    if(metrics.setCjkStyle(value))render();
    if(document.body.dataset.view!=='source')focusPaper();
    return;
  }
  const equationAt=key==='ribbonField'&&value==='equationLabel'?active?.from??m.selection.head:undefined;
  if(equationAt!=null&&math){
    if(!m.source.startsWith('\\begin{equation}',equationAt))return protectedText();
    formulas.exit();
  }
  if(key==='fontSize'&&math)return;
  if(key==='mathField'){
    if(!math)return;
    if(value==='exit')return formulas.exit();
    if(value==='literalFence')return formulas.literalFence();
    if(['left','right','newline'].includes(value))return formulas.run(value);
    return;
  }
  if(math){
    if(key==='formula')return formulas.insert(value);
    if(key==='palette')return formulas.openPalette();
    if(['undo','redo'].includes(key))return formulas.command(key);
    if(['bold','italic','underline','fraction','root','matrix','cases','sum','int','prod',
        'superscript','subscript','addRow','addColumn','removeRow','removeColumn'].includes(key))
      return formulas.run(({fraction:'frac',root:'sqrt',matrix:'pmatrix'})[key]??key);
  }
  formulas.finish();math=false;
  if(['undo','redo'].includes(key))return history(key==='redo');
  if(['paper','split','source'].includes(key))return mode(key);
  if(key==='open')return $('open').click();
  if(key==='new')return confirmDiscard().then(ok=>{if(ok){load({name:'Untitled.tex',source:empty,assets:new Map()});focusPaper();paint();}});
  if(key==='tex'||key==='zip')return save(key==='zip');
  if(key==='language'){
    zh=!zh;document.documentElement.lang=zh?'zh-CN':'en';
    if(!embedded)refresh=controls(action,t);
    paint();return;
  }
  if(key==='settings')return settings();
  if(key==='furniture')return editFurniture({m,t,transact,focusPaper,protectedText});
  if(document.body.dataset.view==='source')mode('split');
  if(key==='find')return find.open();
  if((key==='codeBlock'||key==='codeLanguage')&&!xe){
    if(sourceOnly){
      const [a,b]=bounds(m.selection),{block}=inside(m.doc,a);
      if(block?.from!==a||block.to!==b||!isVerbatim(m,block))return protectedText();
    }
    if(!insertDialog('codeBlock',{m,layout,transact,t,focusPaper,languageFirst:key==='codeLanguage',
      installCodeInput:desktop?.data.installCodeInput}))protectedText();
    return;
  }
  if(sourceOnly&&key!=='locate')return protectedText();
  if(xe&&['fontFamily','textColor','highlight','underlineStyle'].includes(key)){
    const op=characterEdit(m,key,value,pending);
    if(op?.missing)return message(t('Load '+op.missing+' in the main file first.','请先在主文件中加载 '+op.missing+'。'));
    if(!op)return protectedText();
    pending=op.pending??[];
    if(!op.pending)return transact(op);
    focusPaper();paint();return;
  }
  if(xe&&['lineSpacing','paragraphSpacing','paragraphBorder','paragraphShading','spaceBefore','spaceAfter','sort'].includes(key))
    return transact(xeParagraphEdit(m,key,value));
  if(key==='continueTable'){
    if(selectionState?.continuation!=null&&layout.revision===m.revision)transact(tableContinuationEdit(m));
    return;
  }
  if(key==='tableSetting'){
    if(!selectionState?.tableSettings||layout.revision!==m.revision)return;
    const op=tableSettingEdit(m,value.field,value.value);
    if(op)transact(op);
    return;
  }
  if(key==='imagePatch'){
    if(!xe||!editTarget().current())return false;
    const change=objectEdit(m,layout,active,key,value);
    if(!change){paint();protectedText();return false;}
    transact(change);
    return true;
  }
  if(key==='cropImage')return pictures?.start();
  if(key==='imageSettings')return imageSettings({m,layout,active,addSubfigure:()=>action('addSubfigure'),t,transact,focusPaper,protectedText});
  if(['mergeCells','splitCell','fitTable','distribute','groupPictures'].includes(key))
    return transact(objectEdit(m,layout,active,key,value));
  if(key==='fontSize'||key.startsWith('size:')){
    const op=fontSizeEdit(m,key==='fontSize'?value:key.slice(5)+'pt',pending);
    if(!op)return protectedText();
    pending=op.pending??[];
    if(!op.pending)return transact(op);
    focusPaper();paint();return;
  }
  if(key==='ribbonField')return editRibbonField(value,equationAt,{m,t,transact,focusPaper,protectedText});
  if(xe&&(key==='bulletStyle'||key==='numberStyle'))return transact(homeListEdit(m,key,value));
  if(key==='listFormat'){
    const {block}=inside(m.doc,bounds(m.selection)[0]);
    if(value==='切换标记'&&block?.type==='heading')return transact(toggleHeadingNumber(m,block));
    return transact(listFormatEdit(m,value));
  }
  if(key==='tableTool')return transact(tableCommand(m,value,layout),'',['merge','split','distribute'].includes(value.field));
  if(key==='imageCrop')return cropPicture({m,node:active,layout,t,transact,focusPaper,protectedText,current:()=>({m,node:active,layout})});
  if(['imageEdit','imageSpacing','imageGroup','imageUngroup','imageSubfigure'].includes(key))return transact(editPicture(m,active,key,value),'',false);
  if(key==='paragraphEdit')return transact(paragraphEdit(m,value.key,value.value));
  if(key==='mathEnvironment'){
    if(!['align','align*','gather','multline'].includes(value)||needsPackage('mathEnvironment'))return;
    const open='\\begin{'+value+'}'+m.eol,end='\\end{'+value+'}';
    const top=input.offsetTop+input.offsetHeight+6;
    const change=withPackages(m,insertObject(m,open+end,false,open.length),['amsmath']);
    if(!change)return protectedText();
    transact({...change,preserveSourcePosition:true},'',false);
    return editFragment({from:m.selection.head,to:m.selection.head},top);
  }
  if(key==='prose'){
    if(value==='eqref'&&needsPackage('amsmath'))return;
    if(value==='refs'||commandProfile().proseCommands.includes(value))
      return runProseCommand(value,{m,project,layout,t,focusPaper,transact,action,protectedText});
    return;
  }
  if(['link','unlink','codeBlock','lstlisting'].includes(key)){
    if(key==='link'&&needsPackage('hyperref'))return;
    if(!insertDialog(key,{m,layout,transact,t,focusPaper}))protectedText();
    return;
  }
  if(theoremKinds.includes(key))return transact(theoremEdit(m,key));
  if(key==='columns')return transact(columnsEdit(m,value));
  if(key==='columnBreak')return transact(columnBreak(m));
  if(key==='newpage'||key==='appendix')
    return runProseCommand(key,{m,project,t,focusPaper,transact,action,protectedText});
  if(key==='rule')return transact(horizontalRule(m));
  if(key==='indent'||key==='outdent')return indent(key==='outdent');
  if(!xe&&['flushleft','center','flushright'].includes(key)&&inside(m.doc,bounds(m.selection)[0]).block?.type==='table')
    return transact(tableCommand(m,{field:'align',value:key},layout));
  if(!xe&&['flushleft','flushright','center','justify'].includes(key)&&selectedBlocks(m).some(b=>b.paragraphAttrs))
    return transact(paragraphEdit(m,key));
  if(['flushleft','flushright','center','justify','quote'].includes(key))
    return transact(xe?alignParagraph(m,key):paragraphStyle(m,key));
  if(key==='locate'){
    const [from,to]=bounds(m.selection);
    const cell=layout.objects.find(c=>c.atom.type==='math'&&c.atom.bodyFrom<=from&&to<=c.atom.bodyTo);
    if(cell){
      if(!formulas.editSource(cell.atom,m.selection.anchor,m.selection.head))protectedText();
      return;
    }
    const at=locate(layout,m.selection.head);
    if(at&&(!layout.views||at.pos===m.selection.head))select(caret(at.pos));
    else protectedText();
    return;
  }
  if(xe&&['image','replace','subfigures','addSubfigure'].includes(key))return choosePictures(key);
  if(key==='image'||key==='replace'||key==='subfigure'||key==='imageAppend'){
    imagePicker={model:m,revision:m.revision,selection:m.selection,replace:key==='replace',subfigures:key==='subfigure',append:key==='imageAppend'};
    $('upload').multiple=key==='subfigure'||!xe&&key==='image';$('upload').click();return;
  }
  if(key==='remove'&&active){
    if(!xe&&active.type==='image')return active.groupFrom!=null?protectedText():erase(false);
    if(active.subfigure)return transact(objectEdit(m,layout,active,'removeSubfigure'));
    const {part}=inside(m.doc,active.from);
    return transact(part?.runs?remove(m,layout,false):patch(active.from,active.to,''));
  }
  if(['borders','booktabs','tableCaption','tableLabel','tableRuleWidth'].includes(key))
    return tableAppearance(key,{m,t,transact,protectedText,focusPaper});
  if(key==='table'){
    const {rows=3,cols=3}=value??{};
    if(!Number.isSafeInteger(rows)||!Number.isSafeInteger(cols)||rows<1||cols<1||rows*cols>10000)
      return message(t('Invalid table size.','表格尺寸无效。'));
    const nl=m.eol,row=' &'.repeat(cols-1)+' \\\\'+nl;
    const prefix='\\begin{tabular}{'+'l'.repeat(cols)+'}'+nl+'\\hline'+nl;
    const rest=rows>1?'\\hline'+nl+row.repeat(rows-1):'';
    const tex=prefix+row+rest+'\\hline'+nl+'\\end{tabular}';
    return transact(insertObject(m,tex,false,prefix.length));
  }
  if(['row','column','rowAbove','columnLeft','removeRow','removeColumn','hline','deleteTable','leftCell','centerCell','rightCell'].includes(key))
    return transact(tableAction(m,key,layout)??objectEdit(m,layout,active,key,value));
  if(key==='numbered')return insertMath('numbered');
  if(key==='formula')return insertMath(false,null,value);
  if(key==='inline'||key==='display')return insertMath(key==='display');
  if(key==='clear'){
    pending=[];
    if(m.selection.anchor!==m.selection.head)return transact(clearStyle(m));
    return focusPaper();
  }
  if(markOpen(key)){
    if(needsPackage(key))return;
    if(m.selection.anchor!==m.selection.head)return transact(withPackages(m,format(m,key),[key]));
    pending=pending.includes(key)?pending.filter(k=>k!==key):pending.concat(key);
    focusPaper();paint();return;
  }
  if(['paragraph','section','subsection','subsubsection','heading4','chapter','itemize','enumerate'].includes(key))
    transact(blockStyle(m,key,value==='toggle'));
}

function settings(){
  const config=pageSettings(m);
  if(!config)return protectedText();
  const dialog=document.createElement('dialog');
  dialog.id='settings';
  const form=document.createElement('form');
  form.method='dialog';
  dialog.append(form);document.body.append(dialog);
  const draft={};
  const selection=m.selection;
  const projectState={...project,source:m.source};
  const draftEdit=()=>{
    const edits=config.edits(draft);
    // Map both endpoints in raw source units, including both bytes of CRLF.
    const changes=ChangeSet.of(edits.map(e=>({...e,insert:Text.of([e.insert])})),projectState.source.length);
    const next={anchor:changes.mapPos(selection.anchor,1),head:changes.mapPos(selection.head,1)};
    return {edits,next,preserveSourcePosition:true};
  };
  for(const {id,label,unit,automatic,value,...attrs} of config.spec){
    const format=v=>(automatic&&v===attrs.min?automatic:v)+unit;
    const row=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output');
    Object.assign(input,{type:'range',name:id,...attrs,value});
    out.textContent=format(value);
    row.append(t(...label),input,out);
    form.append(row);
    input.oninput=()=>{
      draft[id]=+input.value;
      out.textContent=format(+input.value);
      const alt=new Manuscript(projectState.source,m),op=draftEdit();
      alt.apply(op.edits,op.next);
      formulas.begin(alt.source,alt.change);
      const preview=compose(alt);
      pages.paint({layout:preview,source:alt.source,selection:op.next,active:null,marks});
      cm.sync(alt.source,op.next,false);
    };
  }
  const actions=document.createElement('div');form.append(actions);
  for(const [value,label] of [['cancel',t('Cancel','取消')],['apply',t('Apply','应用')]]){
    const btn=document.createElement('button');btn.value=value;btn.textContent=label;actions.append(btn);
  }
  dialog.onclose=()=>{
    dialog.remove();
    if(dialog.returnValue==='apply')transact(draftEdit());
    else{cm.sync(m.source,selection);render();}
  };
  dialog.showModal();
}
function indent(out,tab=false){
  const [a,b]=bounds(m.selection);
  const {block,part}=inside(m.doc,a);
  if(tab&&!xe&&a!==b){
    if(m.selection.ranges)return transact(replaceRanges(m,layout,out?'':'    '));
    const last=inside(m.doc,b).part;
    // A partial text selection consumes Tab, even inside a list item.
    if(a>part?.bodyFrom||b<last?.bodyTo)return transact(textChange(m,layout,out?'':'    '));
    if((block??selectedBlocks(m)[0])?.type==='paragraph')return transact(toggleFirstIndent(m,!out));
  }
  if(!part?.runs)return;
  if(block.type==='list'){
    const op=changeLevel(m,out);
    if(op)transact(op);
    return;
  }
  if(a!==b&&part!==inside(m.doc,b).part)return;
  const pos=a===b?a:part.bodyFrom;
  if(out){
    const cells=layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells);
    let p=pos,q=pos;
    if(pos===part.bodyFrom){
      for(const c of cells.slice(0,4)){
        if(c.text!==' '||c.from!==q)break;
        q=c.to;
      }
    }else{
      for(const c of cells.filter(c=>c.to<=pos).slice(-4).reverse()){
        if(c.text!==' '||c.to!==p)break;
        p=c.from;
      }
    }
    if(p<q)transact(textChange({...m,selection:{anchor:p,head:q}},layout,''));
  }else transact(textChange({...m,selection:caret(pos)},layout,'    '));
}
function paperChange(text){
  return m.selection.ranges?replaceRanges(m,layout,text):styledTextChange(m,layout,text,pending);
}
function type(text,group='type'){
  if(!text)return;
  let change=withPackages(m,paperChange(text),pending);
  if(change&&project.example&&/\p{Script=Han}/u.test(text))
    change=chineseSupport(m,change)??change;
  pending=[];goal=null;
  if(change)transact(change,group);
  else{render();protectedText();}
}
// Shape preedit text in the same paragraph as committed text. The hidden
// textarea stays at its visual caret for the OS candidate window. The source
// and history are untouched until the composition has actually finished.
function paintComposition(){
  const {draft,from,text}=composition;
  if(xe){
    composition.cursor=input.selectionDirection==='backward'?input.selectionStart:input.selectionEnd;
    pages.paint({layout,source:m.source,selection:m.selection,affinity,marks,ime:composition},true);
    return;
  }
  formulas.begin(draft.source,draft.change);
  const preview=compose(draft);
  // IME selections are UTF-16 offsets in the candidate string. Map them via
  // the temporary cells because one character can occupy a whole TeX escape.
  const to=draft.selection.head;
  let offset=text.length,at=to,start=from;
  const cursor=input.selectionDirection==='backward'?input.selectionStart:input.selectionEnd;
  for(let i=preview.lines.length-1;i>=0&&offset>0;i--){
    const line=preview.lines[i];
    if(line.to<from||line.from>to)continue;
    for(let j=line.cells.length-1;j>=0&&offset>0;j--){
      const cell=line.cells[j];
      if(cell.to>to||cell.from<from||cell.atom)continue;
      offset-=cell.text.length;start=cell.from;
      if(cursor<=offset)at=start;
    }
  }
  composition.cursor=cursor;
  pages.paint({layout:preview,source:draft.source,selection:caret(at),
    preedit:{from:start,to},active:null,marks},true);
}
input.addEventListener('compositionstart',()=>{
  composing={doc:m.doc,selection:m.selection};editPrefix=false;
  reportLayout();
  linked.update();
});
function ownsComposition(){
  return composing&&composing.doc===m.doc&&composing.selection===m.selection;
}
// compositionupdate fires before Chromium updates the textarea and its
// caret. Read both together in input, including edits within a candidate.
function updateComposition(){
  if(!ownsComposition())return;
  const text=input.value;
  if(composition?.text===text){
    const cursor=input.selectionDirection==='backward'?input.selectionStart:input.selectionEnd;
    if(cursor!==composition.cursor)paintComposition();
    return;
  }
  if(xe){
    composition={text};
    return paintComposition();
  }
  const operation=text&&paperChange(text);
  if(!operation?.edits){
    composition=null;render();return;
  }
  const draft=new Manuscript(m.source,m);
  draft.apply(operation.edits,operation.next,'',true);
  draft.selection=operation.next;
  composition={draft,text,from:operation.preeditFrom??operation.edits[0].from};
  paintComposition();
}
input.addEventListener('selectionchange',updateComposition);
input.addEventListener('compositionend',e=>{
  const valid=ownsComposition();
  composition=null;composing=false;input.value='';
  if(valid&&e.data)type(e.data,'');
  else render();
  linked.update();
});
// Only a typed character participates in the short fence sequence. Pasted
// text, IME commits and the explicit TeX quote shortcut are always literal.
let backticks,hashHeading;
function codeKey(){
  const {anchor,head}=m.selection,now=performance.now(),prior=backticks;
  backticks=null;
  if(anchor===head&&prior?.doc===m.doc&&prior.head===head&&now-prior.time<650){
    if(prior.literal){
      if(!insertDialog('codeBlock',{m,layout,transact,t,focusPaper,fence:true,installCodeInput:desktop?.data.installCodeInput}))type('\x60');
      return;
    }
    pending=prior.marks;
    type('\x60','');
    if(m.source[m.selection.head-1]==='\x60')
      backticks={doc:m.doc,head:m.selection.head,time:now,literal:true};
    return;
  }
  if(anchor!==head)return action('mono');
  const {part}=inside(m.doc,head);
  const mono=scopesAt(part,head)?.findLast(scope=>scope.mark==='mono');
  const marks=pending.filter(k=>k!=='mono');
  if(mono&&mono.bodyTo===head)select(caret(mono.to));
  else if(mono)action('fontFamily','auto');
  else action('mono');
  backticks={doc:m.doc,head:m.selection.head,time:now,marks};
}
function paperInput(value,group){
  if(m.selection.grid||m.selection.ranges)return type(value,group);
  if(!xe&&value==='\x60')return codeKey();
  backticks=null;
  const heading=headingInput(m,value,hashHeading);
  hashHeading=null;
  if(heading){
    if(heading.edits){
      pending=[];
      transact(heading);
      hashHeading={doc:m.doc,head:m.selection.head};
    }
    return;
  }
  if(value===' '||value==='　'||value==='\u00a0'){
    const change=autoList(m);
    if(change){pending=[];return transact(change);}
  }
  if(value==='$')return insertMath(false);
  if(value==='$$')return insertMath(true);
  if(value==='\\')return openCommands();
  if(!xe&&/^[\s.,;:!?)]$/u.test(value)&&!pending.length&&m.selection.anchor===m.selection.head&&
    desktop?.data.getEditing?.()?.autoReplaceLigatures){
    const head=m.selection.head,{part}=inside(m.doc,head);
    const run=part?.runs?.find(r=>r.from<head&&head<=r.to);
    if(run?.type==='text'&&!run.marks?.includes('mono')&&!part.argument){
      const change=desktop.data.typedLigature(m.source.slice(run.from,head));
      if(change){
        const selection={anchor:head-change.word.length,head};
        const op=textChange({...m,selection},layout,change.replacement+value);
        if(op)return transact(op);
      }
    }
  }
  type(value,group);
}
input.oninput=e=>{
  if(composing)return updateComposition();
  if(e.inputType==='insertFromComposition'){input.value='';return;}
  if(e.isComposing)return;
  const value=input.value;input.value='';
  if(e.inputType==='insertText')return paperInput(value);
  if(value)type(value);
};
// Consult the actual insertion point, never the pointer hover. A recent
// insertion keeps character correction until the user places the caret.
function erase(back,byWord=false){
  if(m.selection.ranges)return transact(paperChange(''));
  const [a,b]=bounds(m.selection);
  const selectedTable=m.doc.blocks.find(block=>block.type==='table'&&block.from===a&&block.to===b);
  if(selectedTable)return transact(replaceWithBlank(m,selectedTable));
  if(a===b){
    const {block,part}=inside(m.doc,a);
    const edge=a===(back?part?.bodyFrom:part?.bodyTo)&&
      (block.type==='heading'||block.type==='list'||block.type==='paragraph'&&
        ['paragraph','heading','list'].includes(m.doc.blocks[m.doc.blocks.indexOf(block)+(back?-1:1)]?.type));
    const ranges=wordArmed&&!byWord&&!edge&&linked.wordRanges();
    if(ranges?.length){
      const selection={anchor:ranges[0].from,head:ranges.at(-1).to};
      return transact(textChange({...m,selection},layout,''));
    }
    if(byWord){
      const end=wordStep(a,back);
      if(end!==a)return transact(textChange({...m,selection:{anchor:a,head:end}},layout,''));
    }
    const adjacent=layout.objects.find(c=>(back?c.to:c.from)===a);
    if(adjacent&&['image','math'].includes(adjacent.atom.type))
      return select({anchor:adjacent.from,head:adjacent.to});
  }
  const op=remove(m,layout,back);
  if(op)transact(op,a===b?'delete':'');
}
function wordStep(pos,back){
  const part=locate(layout,pos,affinity)?.line.part;
  const cells=layout.lines.filter(l=>l.part===part).flatMap(l=>l.cells);
  if(back)cells.reverse();
  const ahead=cells.filter(c=>back?c.to<=pos:c.from>=pos);
  const cell=ahead.find(c=>!/^\s+$/.test(c.text))??ahead.at(-1);
  if(!cell)return pos;
  const spans=wordRangesAt(layout,cell.from,0);
  return back?spans?.[0]?.from??cell.from:spans?.at(-1)?.to??cell.to;
}
input.onbeforeinput=e=>{
  if(composing||e.isComposing)return;
  const kind=e.inputType;
  if(kind==='deleteContentBackward'||kind==='deleteContentForward'){
    e.preventDefault();erase(kind==='deleteContentBackward');
  }
  if(kind==='deleteWordBackward'||kind==='deleteWordForward'){e.preventDefault();erase(kind==='deleteWordBackward',true);}
  if(['insertParagraph','insertLineBreak'].includes(kind)){e.preventDefault();transact(split(m,kind==='insertLineBreak',layout));}
};
input.addEventListener('blur',()=>{editPrefix=false;backticks=null;});
// The embedded editor has a separate event target. Reuse the host's
// configured physical keys, chord timeouts and scope precedence, dispatching
// document operations only against the foreground manuscript.
const paperKeys={
  insertDisplayMath:'display',insertInlineMath:'inline',insertEquation:'numbered',toggleBox:'box',
  alignLeft:'flushleft',alignRight:'flushright',alignCenter:'center',alignJustify:'justify',find:'find',
  undo:'undo',redo:'redo',toggleBold:'bold',toggleItalic:'italic',toggleUnderline:'underline',
  toggleStrike:'strike',toggleCode:'mono',toggleSmallCaps:'smallcaps',clearFormatting:'clear',
  toggleCodeBlock:'codeBlock',codeLanguage:'codeLanguage',toggleBlockquote:'quote',toggleBulletList:'itemize',toggleOrderedList:'enumerate',
  paragraph:'paragraph',section:'section',subsection:'subsection',subsubsection:'subsubsection',
  toggleSuperscript:'superscript',toggleSubscript:'subscript',insertTable:'table',
  addRow:'row',addColumn:'column',deleteRow:'removeRow',deleteColumn:'removeColumn',
  documentMode:'paper',sourceMode:'source',splitMode:'split',formattingMarks:'marks',
  save:'save',saveAs:'save-as',open:'open',newDocument:'new',
};
function editAdjacentMath(){
  const [a,b]=bounds(m.selection);
  const match=layout.objects.find(c=>c.atom.type==='math'&&
    (a===b?(c.to===a||c.from===a):c.from===a&&c.to===b));
  if(match)formulas.edit(match.atom,match.to===b);
}
// MathLive asks to leave vertically only after its own fractions, scripts
// and matrix rows are exhausted. Use the same nearest line as the paper.
function moveVertical(at,key,current){
  const up=key==='ArrowUp';
  goal??=current?current.x+current.width/2:at.x;
  const pos=navigate(m,layout,at,key,goal);
  affinity=up?-1:1;
  if(pos===at.pos&&current)return select(caret(up?current.from:current.to));
  const adjacent=pos!==at.pos&&layout.objects.find(c=>c!==current&&c.atom.type==='math'&&
    (c.from===pos||c.to===pos)&&(c.atom.display||goal>=c.x&&goal<=c.x+c.width));
  if(adjacent&&formulas.edit(adjacent.atom,up))return;
  select(caret(pos));
}
function exitText(all){
  if(pending.length&&!all){pending.pop();paint();return;}
  pending=[];
  const exit=leaveEnvironment(m,all);
  if(exit)transact(exit);
}
function globalShortcut(command){
  if(command==='leaveFile'&&desktop?.data.entry){
    desktop.data.exitFile?.();
    return;
  }
  if(command==='codeLanguage')return action('codeBlock');
  if(command==='zoomReset'||command==='ignoreBrowserZoomReset')return action('zoom',100);
  if(!Object.hasOwn(paperCommands,command))
    return desktop?.data.globalShortcut?.(command)??false;
  paperShortcut(paperCommands[command]);
}
function paperShortcut(key){
  return action(key,xe&&['section','subsection','subsubsection'].includes(key)?'toggle':undefined);
}
const boundPaper=embedded&&!!desktop.data.getBindings&&!xe;
if(embedded&&desktop.data.getBindings)installKeybindings(input,{
  getBindings:desktop.data.getBindings,
  getContext:()=>{
    if(isComposing()||formulas.paletteOpen)return {element:input,scopes:[]};
    const kind=inside(m.doc,bounds(m.selection)[0]).block?.type;
    return {element:input,kind,scopes:[kind==='table'?'table':kind==='paragraph'?'paragraph':null,'editor','global']};
  },
  run:({command},context,e)=>{
    if(isComposing()||formulas.paletteOpen)return false;
    if(command==='literalBacktick'){type('\x60');return;}
    if(xe){
      if(command==='openTikz')return desktop.data.openTikz?.();
      if(command==='toggleIndent')return transact(toggleIndent(m));
      if(command==='toggleContextMarker')return transact(toggleMarker(m));
      if(!['insertCases','editMath','leaveEnvironment','leaveAllEnvironments','hardBreak'].includes(command))return globalShortcut(command);
    }
    if(Object.hasOwn(paperKeys,command)){action(paperKeys[command]);return;}
    switch(command){
      case 'editMath':editAdjacentMath();break;
      case 'insertCases':insertMath(false,'cases');break;
      case 'dollar':insertMath(false);break;
      case 'hardBreak':transact(split(m,true));break;
      case 'leaveEnvironment':case 'leaveAllEnvironments':exitText(command==='leaveAllEnvironments');break;
      case 'toggleIndent':transact(toggleFirstIndent(m));break;
      case 'toggleContextMarker':
        if(['heading','list'].includes(context.kind))action('listFormat','切换标记');
        break;
      default:return desktop.data.hostShortcut?.(command,e)??false;
    }
  }
});
input.onkeyup=e=>{
  if(!xe&&e.key==='Shift'&&!isComposing())applyPainter();
};
input.onkeydown=e=>{
  if(composing||e.isComposing||e.keyCode===229||e.defaultPrevented||formulas.paletteOpen)return;
  const mod=e.ctrlKey||e.metaKey,key=e.key;
  const [a,b]=bounds(m.selection);
  if(key==='Escape'&&m.selection.ranges){
    e.preventDefault();
    return select({anchor:m.selection.anchor,head:m.selection.head});
  }
  if(key==='Escape'&&painter){
    e.preventDefault();painter=null;paint();return;
  }
  if(editPrefix&&!['Control','Meta','Alt','Shift'].includes(key)){
    editPrefix=false;
    const table=inside(m.doc,a).block?.type==='table';
    const name=e.shiftKey&&table?({KeyR:'row',KeyC:'column'})[e.code]:
      !e.shiftKey?({KeyF:'find',KeyL:'flushleft',KeyI:'center',KeyR:'flushright',KeyB:'box',
        ...(table?{KeyX:'removeRow',KeyY:'removeColumn'}:{})})[e.code]:null;
    if(name){e.preventDefault();return action(name);}
    if(e.code==='KeyE'){
      e.preventDefault();
      return editAdjacentMath();
    }
    if(e.code==='KeyC'&&e.shiftKey&&!mod){
      e.preventDefault();
      return insertMath(false,'cases');
    }
  }
  if(!boundPaper&&!hostBindings&&mod&&!e.altKey&&e.code==='KeyE'){
    e.preventDefault();editPrefix=true;return;
  }
  if(!hostBindings&&mod&&!e.altKey&&e.code==='KeyJ'){
    e.preventDefault();
    return exitText(e.shiftKey);
  }
  if(!hostBindings&&mod&&!e.altKey&&e.code==='Digit6'){
    e.preventDefault();return action(e.shiftKey?'table':'superscript');
  }
  if(!hostBindings&&mod&&e.shiftKey&&e.code==='Minus'){e.preventDefault();return action('subscript');}
  if(!mod&&!e.altKey&&(!hostBindings&&key==='$'||key==='\\')){
    e.preventDefault();
    if(key==='\\')return openCommands();
    return insertMath(false);
  }
  if(mod){
    const command=e.altKey?({Digit1:'section',Digit2:'subsection',Digit3:'subsubsection',Digit4:'heading4',Digit0:'paragraph'})[e.code]:
      e.shiftKey?({Digit7:'enumerate',Digit8:'itemize',KeyX:'strike',KeyK:'unlink',KeyC:'mono'})[e.code]:
      ({KeyK:'link',KeyH:'find',Backslash:'clear',BracketRight:'indent',BracketLeft:'outdent'})[e.code];
    if(command&&(!hostBindings||!['section','subsection','subsubsection','paragraph','enumerate','itemize'].includes(command))){e.preventDefault();return paperShortcut(command);}
  }
  if(!hostBindings&&mod&&key.toLowerCase()==='f'){
    e.preventDefault();
    return insertMath(e.altKey?'numbered':!e.shiftKey);
  }
  if(mod&&key.toLowerCase()==='a'){
    if(painter)painter.extending=true;
    e.preventDefault();return action('selectAll');
  }
  if(!hostBindings&&mod&&['b','i','u','8'].includes(key.toLowerCase())){
    e.preventDefault();action(({b:'bold',i:'italic',u:'underline',8:'marks'})[key.toLowerCase()]);return;
  }
  if(mod&&key.toLowerCase()==='m'){e.preventDefault();insertMath(e.shiftKey);return;}
  if(key==='Enter'){
    e.preventDefault();
    if(active?.type==='math')return formulas.edit(active);
    if(active?.type==='raw')return editRaw(active);
    transact(split(m,mod&&!hostBindings||e.shiftKey,layout));
    return;
  }
  if(key==='Tab'){
    const dir=e.shiftKey?-1:1;
    const change=xe?moveGrid(m,layout,dir):cellMove(m,dir,layout);
    e.preventDefault();
    if(change)transact(change);
    else if(inside(m.doc,a).block?.type!=='table')indent(e.shiftKey,true);
    return;
  }
  if(key==='Backspace'||key==='Delete'){
    e.preventDefault();erase(key==='Backspace',mod||e.altKey);return;
  }
  if(!xe&&!mod&&!e.altKey&&(key==='PageUp'||key==='PageDown')){
    e.preventDefault();
    const at=locate(layout,m.selection.head,affinity);
    if(!at)return;
    pending=[];goal??=at.x;
    affinity=key==='PageDown'?1:-1;
    const y=pages.pageStep(at.line.y+at.line.height/2,affinity);
    const first=layout.lines[0],last=layout.lines.at(-1);
    const target=hit(layout,goal,y);
    // A forced page break can leave more than a viewport of white space.
    // Always advance to the next mapped row when the hit stays behind.
    const head=y<=first.y?first.stops[0].pos:y>=last.y+last.height?last.stops.at(-1).pos:
      target&&affinity*(target.line.y-at.line.y)>0?target.pos:
      navigate(m,layout,at,affinity>0?'ArrowDown':'ArrowUp',goal);
    if(head!=null)select({anchor:e.shiftKey?m.selection.anchor:head,head});
    return;
  }
  if(key.startsWith('Arrow')||key==='Home'||key==='End'){
    if(painter)painter.extending=e.shiftKey;
    e.preventDefault();pending=[];
    const extended=xe&&e.shiftKey&&!mod&&!e.altKey&&key.startsWith('Arrow')&&extendGrid(m,layout,key);
    if(extended)return select(extended);
    const left=key==='ArrowLeft',right=key==='ArrowRight';
    const at=locate(layout,m.selection.head,affinity);
    if(!at)return;
    if(!xe&&!mod&&!e.shiftKey&&a===b&&(key==='ArrowUp'||key==='ArrowDown'))return moveVertical(at,key);
    if(key==='ArrowUp'||key==='ArrowDown')goal??=at.x;
    else goal=null;
    let pos=navigate(m,layout,at,key,goal);
    if(!e.shiftKey&&a!==b&&(key==='ArrowDown'||key==='ArrowUp')){
      const {block}=inside(m.doc,a);
      if(block?.runs&&a===block.bodyFrom&&b===block.bodyTo){
        const up=key==='ArrowUp';
        const next=m.doc.blocks[m.doc.blocks.indexOf(block)+(up?-1:1)];
        const target=next&&slices(next).at(up?-1:0);
        return select(caret(up?target?.bodyTo??a:target?.bodyFrom??b));
      }
    }
    if(!mod&&!e.shiftKey&&a===b&&key.startsWith('Arrow')){
      const adjacent=layout.objects.find(c=>c.atom.type==='math'&&
        (left?c.to===a:right?c.from===a:c.atom!==active&&c.atom.display&&pos!==a&&(c.from===pos||c.to===pos)));
      if(adjacent)return formulas.edit(adjacent.atom,left||key==='ArrowUp');
    }
    if(!e.shiftKey&&a!==b&&(left||right))pos=left?a:b;
    else if(mod&&(key==='Home'||key==='End'))pos=key==='Home'?layout.lines[0].stops[0].pos:layout.lines.at(-1).stops.at(-1).pos;
    else if((mod||e.altKey)&&(left||right)){
      const word=wordStep(at.pos,left);
      if(word!==at.pos)pos=word;
    }
    affinity=key==='End'||left?-1:1;
    if(key==='ArrowDown'||key==='ArrowUp')affinity=key==='ArrowDown'?1:-1;
    select({anchor:e.shiftKey?m.selection.anchor:pos,head:pos});
  }
};
function finishPaint(){
  if(!xe||!painter||!canUsePaperClipboard()||m.selection.anchor===m.selection.head)return;
  const op=applyPaint(m,layout,painter.marks);
  if(!op)return;
  if(!painter.sticky)painter=null;
  pending=[];
  transact(op);
}
document.addEventListener('keydown',event=>{
  if(!xe||event.key!=='Escape'||!painter||isComposing())return;
  event.preventDefault();
  painter=null;
  publishState();
},true);
input.addEventListener('keyup',event=>{
  if(!xe||!painter?.extending||event.key!=='Shift'&&event.key.toLowerCase()!=='a')return;
  painter.extending=false;
  finishPaint();
});
function copiedText([a,b]=bounds(m.selection)){
  if(a===b)return '';
  const chunks=[];
  let last;
  for(const line of layout.lines){
    // A paragraph boundary can be selected even without either adjacent
    // glyph (e.g. Shift+Right at End, or an entirely empty paragraph).
    const part=line.part;
    if(part&&part!==last&&part.bodyFrom<=b&&part.bodyTo>=a){
      if(last)chunks.push('\n');
      last=part;
    }
    for(const c of line.cells){
      if(c.from<a||c.to>b)continue;
      if(last&&last!==line.part)chunks.push('\n');
      last=line.part;chunks.push(c.atom?m.source.slice(c.from,c.to):c.text);
    }
  }
  return chunks.join('');
}
// Restore authored structure only for the exact copy from this open
// manuscript. External text and clipboard HTML never supply TeX.
let copiedObject;
function copyContent(){
  const [from,to]=bounds(m.selection);
  copiedObject=null;
  if(m.selection.ranges){
    const chunks=m.selection.ranges.map(({from,to})=>copiedText([from,to]));
    if(chunks.some(chunk=>!chunk))return {text:''};
    const text=chunks.join('\n'),span=document.createElement('span');
    span.textContent=text;
    return {text,html:span.innerHTML.replaceAll('\n','<br>')};
  }
  const table=m.doc.blocks.find(b=>b.type==='table'&&b.from===from&&b.to===to);
  const atom=layout.objects.find(o=>o.from===from&&o.to===to)?.atom;
  const picture=xe?atom?.type==='image'&&!atom.subfigure:!table&&atom?.type!=='math'&&copyPicture(m,layout);
  const object=table||picture||atom?.type==='math';
  const grid=!object&&copyCells(m,layout);
  if((m.selection.cellRange||m.selection.grid)&&!grid)return {text:''};
  const text=grid?grid.text:object?m.source.slice(from,to):copiedText();
  if(!crypto.randomUUID||xe&&!table&&object&&hasLabel(text))return {text};
  const chunks=xe&&!table&&!picture&&!grid&&copyTypography(m,layout,text);
  const runs=!xe&&!object&&!grid&&copyTextRuns(m,layout,text);
  const paragraphs=xe&&!object&&!grid&&!chunks&&wholeParagraphs(m,layout);
  if(!object&&!grid&&!chunks&&!paragraphs&&!runs)return {text};
  const span=document.createElement('span');
  span.dataset.folioObject=crypto.randomUUID();
  span.textContent=text;
  copiedObject={text,runs,picture:!xe&&picture,chunks,paragraphs,id:span.dataset.folioObject,cells:grid?.cells,
    inline:xe&&picture?!m.doc.blocks.includes(atom):atom?.type==='math'&&!atom.display,
    offset:table?table.rows[0][0].bodyFrom-from:text.length};
  return {text,html:span.outerHTML};
}
function pasteContent(text,html,mode='keep'){
  if(m.selection.ranges)return type(text,'');
  const copy=copiedObject;
  if(mode!=='text'&&copy&&html?.includes('data-folio-object="'+copy.id+'"')&&text.replace(/\r\n?/g,'\n')===copy.text.replace(/\r\n?/g,'\n')){
    if(copy.picture){
      pending=[];goal=null;
      return transact(pastePicture(m,copy.picture));
    }
    if(copy.runs){
      const op=pasteTextRuns(m,layout,copy.runs,mode);
      if(!op)return type(text,'');
      if(op.missing)return message(t('Load '+op.missing+' in the main file first.','请先在主文件中加载 '+op.missing+'。'));
      pending=[];goal=null;
      return transact(op);
    }
    if(copy.paragraphs){
      const {body,offset}=copy.paragraphs;
      const {block}=inside(m.doc,m.selection.head);
      if(mode!=='keep'||m.selection.anchor!==m.selection.head||block?.type!=='paragraph'||block.container||
         block.wrapper||block.argument)return type(text,'');
      pending=[];goal=null;
      return transact(insertObject(m,body,false,offset));
    }
    if(copy.chunks){
      const op=pasteTypography(m,layout,copy.chunks,mode);
      if(!op)return type(text,'');
      pending=[];goal=null;
      return transact(op);
    }
    if(copy.cells&&inside(m.doc,bounds(m.selection)[0]).block?.type==='table'){
      pending=[];goal=null;
      return transact(pasteCells(m,layout,text,copy.cells));
    }
    if(!copy.cells&&m.selection.anchor===m.selection.head){
      pending=[];goal=null;
      return transact(insertObject(m,copy.text,copy.inline,copy.offset));
    }
  }
  const table=!xe&&mode!=='text'&&pasteExternalTable(m,layout,html);
  if(table){
    pending=[];goal=null;
    return transact(table.op);
  }
  const external=!xe&&!m.selection.grid&&externalTextRuns(text,html,mode);
  if(external){
    const op=pasteTextRuns(m,layout,external,mode);
    if(op?.edits){
      pending=[];goal=null;
      return transact(op);
    }
  }
  if(text)type(text,'');
}
function copy(e){
  const {text,html}=copyContent();
  if(!text)return;
  e.preventDefault();
  e.clipboardData.setData('text/plain',text);
  if(html)e.clipboardData.setData('text/html',html);
  if(e.type==='cut')erase(false);
}
input.oncut=input.oncopy=copy;
input.onpaste=e=>{
  e.preventDefault();
  if(xe&&e.clipboardData.files.length)return addPictures([e.clipboardData.files[0]]);
  const images=clipboardPictures(e.clipboardData);
  if(images.length){addPictures(images);return;}
  pasteContent(e.clipboardData.getData('text/plain'),e.clipboardData.getData('text/html'));
};
document.addEventListener('keydown',e=>{
  if(!(e.metaKey||e.ctrlKey)||isComposing()||e.isComposing||e.keyCode===229||formulas.paletteOpen||e.defaultPrevented)return;
  const key=e.key.toLowerCase();
  // Let the paper's configured bindings distinguish document and project commands.
  if(boundPaper&&(e.target===input||math&&$('math').contains(e.target)))return;
  if(hostBindings&&(e.target===input||math))return;
  if(math&&e.shiftKey&&key==='s')return;
  if(key==='s'){e.preventDefault();save(!desktop&&(e.shiftKey||project.assets.size>0),e.shiftKey);}
  if(key==='n'&&desktop){e.preventDefault();action('new');}
  if(key==='o'){e.preventDefault();action('open');}
  if((key==='z'||key==='y')&&(e.target===input||sourceOnly&&e.target===document.body||cm.view.contentDOM.contains(e.target))){
    e.preventDefault();e.stopPropagation();history(e.shiftKey||key==='y');
    if(e.target===document.body)focusPaper();
  }
},true);
function tracking(el,e,move,finish){
  el.setPointerCapture(e.pointerId);
  el.onpointermove=move;
  el.onpointercancel=el.onlostpointercapture=event=>{
    if(event.pointerId!==e.pointerId)return;
    el.onpointermove=el.onpointercancel=el.onlostpointercapture=null;
    finish?.(event.type==='pointercancel');
  };
}
// Opt-in inspection uses the same hit result as editing. It never changes
// selection or focus when the pointer moves.
const highlight=$('highlight'),details=$('details'),probe=$('range');
function clearProbe(){highlight.hidden=details.hidden=true;}
probe.onclick=()=>{
  clearProbe();
  probe.setAttribute('aria-pressed',String(probe.getAttribute('aria-pressed')!=='true'));
};
paper.addEventListener('scroll',clearProbe);
stack.addEventListener('pointerleave',clearProbe);
stack.addEventListener('pointermove',e=>{
  if(probe.getAttribute('aria-pressed')!=='true'||e.buttons||math)return clearProbe();
  const found=pick(e),c=found?.cell;
  if(!c)return clearProbe();
  const {x,y}=pages.point(e),r=pages.scale;
  if(y<found.line.y||y>=found.line.y+found.line.height)return clearProbe();
  Object.assign(highlight.style,{left:(e.clientX+(c.x-x)*r)+'px',top:(e.clientY+(c.y-y)*r)+'px',
    width:c.width*r+'px',height:c.height*r+'px'});
  const glyph=c.atom?.type??(xe?'XeTeX':layout.views?'LuaTeX':c.gid?'GID '+c.gid:t('Font fallback','字体绘制'));
  const value=m.source.slice(c.from,Math.min(c.to,c.from+36)).replace(/[\r\n]+/g,' ');
  details.textContent='['+c.from+', '+c.to+')  '+JSON.stringify(value)+(c.to-c.from>36?'…':'')+
    '\n'+glyph+'   x '+c.x.toFixed(1)+'   '+t('baseline ','基线 ')+found.line.base.toFixed(1)+'   w '+c.width.toFixed(1);
  highlight.hidden=details.hidden=false;
  details.style.left=Math.max(8,Math.min(e.clientX+12,innerWidth-details.offsetWidth-8))+'px';
  details.style.top=(e.clientY+details.offsetHeight+26<innerHeight?e.clientY+20:e.clientY-details.offsetHeight-12)+'px';
});
const updateTextHover=embedded&&!xe?installTextHover({stack,pages,input,
  read:()=>!math&&!sourceOnly&&!active&&!painter&&!isComposing()&&!input.disabled&&{layout,selection:m.selection},
}):null;
const gridSelection=xe?selectGrid:cellSelection;
function pick(e){
  if(layout.inputOnly)return null;
  const p=pages.point(e);
  const at=nativeHit(layout,p.x,p.y);
  if(!xe||at?.cell)return at;
  return pickGrid(m,layout,p.x,p.y)??at;
}
// Source, MathLive and protected ink must never reuse the last paper range.
function canUsePaperClipboard(){
  return document.activeElement===input&&!input.disabled&&!sourceOnly&&!math&&!isComposing()&&
    document.body.dataset.view!=='source';
}
const paperClipboard={
  async copy(cut){
    if(m.selection.anchor===m.selection.head)return;
    const model=m,revision=m.revision,selection=m.selection,{text,html}=copyContent();
    if(!text)return;
    if(html&&navigator.clipboard.write&&window.ClipboardItem)
      await navigator.clipboard.write([new ClipboardItem({'text/plain':text,'text/html':html})]);
    else await navigator.clipboard.writeText(text);
    if(cut&&canUsePaperClipboard()&&m===model&&revision===m.revision&&selection===m.selection)erase(false);
  },
  async paste(mode){
    const model=m,revision=m.revision,selection=m.selection;
    let text,html;
    if((mode!=='text'||!xe&&copiedObject)&&navigator.clipboard.read){
      const items=await navigator.clipboard.read();
      const images=mode!=='text'&&(!xe||!items.some(i=>i.types.includes('text/plain')))&&items.filter(i=>i.types.includes('image/png'));
      if(images?.length){
        const files=await Promise.all(images.map(async i=>new File([await i.getType('image/png')],'image.png',{type:'image/png'})));
        if(canUsePaperClipboard()&&m===model&&revision===m.revision&&selection===m.selection)
          return addPictures(files);
        return;
      }
      const item=items.find(i=>i.types.includes('text/plain'))||
        (!xe&&mode!=='text'&&items.find(i=>i.types.includes('text/html')));
      if(!item)return;
      text=item.types.includes('text/plain')?await (await item.getType('text/plain')).text():'';
      if(item.types.includes('text/html'))html=await (await item.getType('text/html')).text();
    }else text=await navigator.clipboard.readText();
    if(canUsePaperClipboard()&&m===model&&revision===m.revision&&selection===m.selection)pasteContent(text,html,mode);
  }
};
let textTools;
if(xe&&embedded&&desktop.data.xeTextToolbar){
  const dismiss=()=>textTools?.dismiss();
  const hover=e=>{
    if(e.buttons||!canUsePaperClipboard()||!selectionState?.hasSelection||
        !selectionState.canSetCharacter||layout.inputOnly||active)return textTools?.leave();
    const {x,y}=pages.point(e),hit=pick(e);
    const [a,b]=bounds(m.selection),cell=hit?.cell;
    if(!cell||cell.atom||cell.from>=b||cell.to<=a||x<cell.x||x>cell.x+cell.width||
        y<hit.line.y||y>hit.line.y+hit.line.height)return textTools?.leave();
    const root=window.frameElement.getBoundingClientRect(),scale=pages.scale;
    const first=hit.line.cells.find(c=>c.to>a&&c.from<b);
    const left=root.left+e.clientX+((first?.x??cell.x)-x)*scale;
    const top=root.top+e.clientY+(hit.line.y-y)*scale;
    textTools??=desktop.data.xeTextToolbar();
    textTools.show({...editTarget(),state:selectionState,command:hostCommand},
      {left,top,bottom:top+hit.line.height*scale,min:root.top+4});
  };
  stack.addEventListener('pointermove',hover);
  stack.addEventListener('pointerup',hover);
  stack.addEventListener('click',hover);
  stack.addEventListener('pointerleave',()=>textTools?.leave());
  document.addEventListener('pointerdown',dismiss,true);
  document.addEventListener('keydown',dismiss,true);
  document.addEventListener('compositionstart',dismiss,true);
  document.addEventListener('scroll',dismiss,true);
  window.addEventListener('resize',dismiss);
}
const context=installContext({stack,paper,pages,pick,select,action,t,erase,editRaw,formulas,focusPaper,message,transact,
  read:()=>({m,layout,math,active,composing}),...paperClipboard,
});
stack.addEventListener('pointerdown',e=>{
  const field=e.target.closest('math-field');
  if(!field||!e.altKey||e.button!==0||composing)return;
  e.preventDefault();e.stopPropagation();
  const from=Number(field.dataset.from);
  formulas.finish();
  const c=layout.objects.find(c=>c.from===from&&c.atom.type==='math');
  if(c)select({anchor:c.from,head:c.to});
},true);
// Use physical line boxes, not guessed source columns. A list marker
// selects its visual row; ordinary prose follows the paragraph boundaries.
function marginRange({x,y},line,drag=false){
  if(!line||y<line.y||y>=line.y+line.height)return;
  const {block,part}=line,list=block.type==='list';
  if(!part?.runs||!list&&block.type!=='paragraph'&&block.type!=='heading')return;
  const view=layout.views?.[line.page-1];
  if(!drag){
    const left=view?.left??0;
    if(x<left||x>=line.x)return;
    const under=t=>x>=t.x&&x<t.x+t.width&&y>=t.y&&y<t.y+t.height;
    if(layout.targets?.some(under)||layout.objects.some(under))return;
    const edge=list?line.x:view?measureAt(view,line)?.x:layout.left;
    if(edge==null||x>=edge||layout.lines.some(l=>l!==line&&l.x<line.x&&y>=l.y&&y<l.y+l.height))return;
  }
  if(list)return {anchor:line.from,head:line.to};
  return {anchor:part.bodyFrom,head:part.bodyTo};
}
stack.onpointerdown=e=>{
  if(e.button!==0||e.target.closest('button,math-field,textarea'))return;
  if(xe&&composing){e.preventDefault();return;}
  if(layout.inputOnly){
    e.preventDefault();
    const head=pages.entryHit(e);
    if(head!=null){
      const anchor=e.shiftKey?m.selection.anchor:head;
      select({anchor,head},true,false);
      tracking(stack,e,event=>{
        const pos=pages.entryHit(event);
        if(pos!=null)select({anchor,head:pos},false,false);
      });
    }else formulas.finish();
    return;
  }
  // Committing the previous formula can reflow the row under the pointer.
  const target=math&&!e.altKey&&!e.shiftKey&&pick(e)?.cell?.atom;
  if(target?.type==='math'){
    e.preventDefault();pending=[];goal=null;return formulas.editAt(target,e);
  }
  e.preventDefault();formulas.finish();
  pending=[];goal=null;math=false;editPrefix=false;
  const point=pages.point(e),nearest=!xe&&hit(layout,point.x,point.y);
  const margin=!xe&&!e.shiftKey&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&marginRange(point,nearest?.line);
  const at=margin?null:xe?pick(e):nativeHit(layout,point.x,point.y,nearest);
  if(!margin&&!at){
    if(layout.views){
      // A click on immutable ink must never type at the previous caret.
      document.activeElement?.blur();active=null;sourceOnly=true;wordArmed=false;
      const p=pages.point(e);
      const targets=layout.targets?.filter(b=>p.x>=b.x&&p.x<=b.x+b.width&&p.y>=b.y-1&&p.y<=b.y+b.height+1);
      if(targets?.length===1){
        const {from,to}=targets[0];
        m.selection={anchor:from,head:to};
        cm.sync(m.source,m.selection);
        const {block}=inside(m.doc,from);
        const code=!xe&&block?.from===from&&block.to===to&&isVerbatim(m,block);
        message(code?t('Double-click to edit code.','双击编辑代码。'):targets[0].drawing&&desktop?.editDrawing?t('Double-click to edit the drawing.','双击编辑图形。'):
          t('Double-click to edit here.','双击原位编辑。'));
      }
      paint();
    }
    return;
  }
  sourceOnly=false;
  const atom=at?.cell?.atom;
  if(!xe&&atom?.type==='image'&&(e.ctrlKey||e.metaKey||e.shiftKey)){
    const range=extendImageSelection(m,atom);
    if(range)return select(range);
  }
  if(atom&&!e.shiftKey){
    if(atom.type==='math'&&!e.altKey)return formulas.editAt(atom,e);
    select({anchor:atom.from,head:atom.to});

    return;
  }
  const anchor=e.shiftKey?(m.selection.grid?.anchor??m.selection.cellRange?.anchor??m.selection.anchor):at?.pos;
  const original=m.selection;
  const extendText=!xe&&!e.shiftKey&&!painter&&!original.grid&&original.anchor!==original.head&&
    (/Mac/.test(navigator.platform)?e.metaKey:e.ctrlKey)&&at?.line.part?.runs&&at.line.block.type!=='table';
  affinity=margin?-1:at.cell?at.cell.to===at.pos?-1:1:at.line.stops.at(-1).pos===at.pos?-1:1;
  if(!extendText)select(margin||gridSelection(m,layout,anchor,at.pos)||{anchor,head:at.pos},true,false);
  // Pointer capture keeps the last drag position outside the paper, but
  // a stationary pointer sends no more moves while the viewport scrolls.
  const owner=m,revision=m.revision;
  let frame=0;
  const extend=event=>{
    cancelAnimationFrame(frame);
    if(owner!==m||revision!==m.revision||!stack.hasPointerCapture(e.pointerId))return;
    const r=paper.getBoundingClientRect();
    const dy=event.clientY<r.top?-16:event.clientY>r.bottom?16:0;
    if(dy){
      const before=paper.scrollTop;
      paper.scrollTop+=dy;
      if(paper.scrollTop!==before)frame=requestAnimationFrame(()=>extend(event));
    }
    if(margin){
      const p=pages.point(event),end=marginRange(p,hit(layout,p.x,p.y)?.line,true);
      if(end)select(end.anchor<margin.anchor?{anchor:margin.head,head:end.anchor}:
        {anchor:margin.anchor,head:end.head},false,false);
      return;
    }
    const p=pick(event);if(!p)return;
    affinity=p.line.stops.at(-1).pos===p.pos?-1:1;
    select(extendText?addRange(original,anchor,p.pos):gridSelection(m,layout,anchor,p.pos)??{anchor,head:p.pos},false,false);
  };
  tracking(stack,e,extend,cancelled=>{
    cancelAnimationFrame(frame);
    if(owner===m&&revision===m.revision){
      cm.sync(m.source,m.selection);
      if(!cancelled)applyPainter();
    }
  });
};
// PointerEvent.detail is zero on pointerdown. Click carries the native
// platform click count and respects the user's double-click interval.
stack.addEventListener('click',e=>{
  if(e.detail<2||e.shiftKey||e.target.closest('button,math-field,textarea'))return;
  if(!xe&&e.detail===2&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!project.entry&&!math&&!isComposing()){
    const count=trailingLines(m,layout,pages.point(e));
    if(count){
      const block=m.doc.blocks.at(-1);
      select(caret(block.bodyTo),true,false);
      return transact(blankAfter(m,block,count));
    }
  }
  const at=pick(e);
  if(!at&&sourceOnly){
    const p=pages.point(e);
    const targets=layout.targets?.filter(b=>p.x>=b.x&&p.x<=b.x+b.width&&p.y>=b.y-1&&p.y<=b.y+b.height+1);
    if(targets?.length!==1)return;
    const [target]=targets;
    if(target.from!==m.selection.anchor||target.to!==m.selection.head)return;
    if(target&&!xe){
      const {block}=inside(m.doc,target.from);
      if(block?.from===target.from&&block.to===target.to&&isVerbatim(m,block))return editCodeBlock();
    }
    if(target?.drawing&&desktop?.editDrawing&&!xe){
      const edit=drawingEditTarget(m,project.entry?.source,target,
        owner=>readyForHost&&owner===m&&!math&&sourceOnly&&!isComposing()&&document.body.dataset.view!=='source',
        change=>transact(change));
      if(edit&&desktop.editDrawing(edit))return;
    }
    return editFragment(target,target.y+target.height+6);
  }
  if(at?.cell?.atom?.type==='raw')return editRaw(at.cell.atom);
  if(!at||!at.line.part.runs)return;
  if(e.detail>=3){
    select({anchor:at.line.part.bodyFrom,head:at.line.part.bodyTo});
    return applyPainter();
  }
  const cell=at.cell;
  if(!cell||cell.atom)return;
  const spans=wordRangesAt(layout,cell.from,0);
  select({anchor:spans?.[0]?.from??cell.from,head:spans?.at(-1)?.to??cell.to});
  applyPainter();
});
$('grip').onpointerdown=e=>{
  e.preventDefault();e.stopPropagation();
  const block=locate(layout,m.selection.head,affinity)?.line.block;
  const index=m.doc.blocks.indexOf(block);
  let dest=index;
  const drop=$('drop');
  tracking(e.currentTarget,e,event=>{
    const {y}=pages.point(event);
    dest=layout.frames.findIndex(f=>y<(f.y+f.bottom)/2);
    if(dest<0)dest=layout.frames.length;
    if(dest>index)dest--;
    const frame=layout.frames[dest];
    drop.style.cssText='display:block;left:'+frame.x+'px;width:'+frame.width+'px;top:'+pages.displayY(dest<=index?frame.y-6:frame.bottom)+'px';
  },cancelled=>{
    drop.style.display='none';
    if(cancelled)return;
    const edits=moveBlock(m.source,m.doc.blocks,index,dest,m);
    if(edits){
      const start=blockStart(m.doc.blocks[dest]);
      const change=edits.reduce((d,e)=>e.from<start?d+e.insert.length-e.to+e.from:d,0);
      const prefix=edits.find(e=>e.from===start).insert.match(/^\s*/)[0].length;
      const pos=start+change+prefix+(block.bodyFrom??block.from)-blockStart(block);
      transact({edits,next:caret(pos)});
    }else if(index!==dest)protectedText();
  });
};
const pictures=xe?installPictureTools({stack,pages,t,transact,editTarget,focusPaper,protectedText}):null;
if(!xe)$('handle').onpointerdown=e=>{
  e.preventDefault();e.stopPropagation();
  const obj=layout.objects.find(c=>c.atom===active);
  if(obj)dragPicture(e,obj,layout,m,pages,selectionState?.imageAttrs,()=>active===obj.atom,transact);
};
const panes=paper.parentElement;
installSourceSplitter(panes,panes,$('divider'),t('LaTeX / Preview','LaTeX / 预览'));
// Use the source workspace's gesture threshold in Split. In Document,
// match Lineae's continuous ctrl-wheel zoom, including small trackpad deltas.
let previewWheel=wheelFontStep();
paper.addEventListener('pointerleave',()=>{previewWheel=wheelFontStep();});
paper.addEventListener('wheel',event=>{
  if(event.defaultPrevented||!(event.ctrlKey||event.metaKey)||event.altKey){
    previewWheel=wheelFontStep();return;
  }
  if(document.body.dataset.view==='split'){
    event.preventDefault();
    const step=previewWheel(event);
    if(step)action('zoom',Math.round(pages.scale*100)+step*5);
  }else if(desktop?.data?.zoomOnCtrlWheel!==false){
    event.preventDefault();
    const unit=event.deltaMode===1?16:event.deltaMode===2?innerHeight:1;
    const rate=event.deltaMode===0&&Math.abs(event.deltaY)<50 ? .24 : .12;
    action('zoom',pages.scale*100-event.deltaY*unit*rate);
  }
},{passive:false});
document.ondragover=e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();};
document.ondrop=e=>{
  const files=[...e.dataTransfer.files];
  if(!files.length)return;
  e.preventDefault();
  if(files.every(imageFile)){
    if(isComposing())return;
    if(math)formulas.finish();
    const at=stack.contains(e.target)&&pick(e);
    if(!at)return protectedText();
    select(caret(at.pos));
    addPictures(files);
  }else if(desktop)message(t('Use Open to change documents.','请通过“打开”切换文档。'));
  else open(files);
};
input.onfocus=()=>requestAnimationFrame(()=>paint());
input.onblur=()=>requestAnimationFrame(()=>paint());
// Keep the sink focused by pointerdown. A subsequent native mousedown
// would focus the canvas stack and swallow the first formula keystroke.
$('math').addEventListener('mousedown',event=>event.preventDefault());
$('math').addEventListener('focusout',()=>queueMicrotask(()=>{
  if(math&&!formulas.paletteOpen&&!$('math').contains(document.activeElement)){math=false;active=null;render();}
}));
// Managers run in the parent window. Their edits must pass through the
// foreground manuscript, never through the parked Source editor.
function moduleCommand(key,value){
  if(math||value?.before!==m.source||!desktop.sync(m.source))return false;
  const {from,to,insert}=value;
  if(!Number.isSafeInteger(from)||!Number.isSafeInteger(to)||from<0||from>to||to>m.source.length)return false;
  if(key==='moduleRange'){
    mode('source');
    cm.sync(m.source,m.selection={anchor:from,head:to},true);
    cm.view.focus();
    return true;
  }
  if(typeof insert!=='string'||!insert.isWellFormed())return false;
  const map=pos=>pos<from?pos:pos>=to?pos+insert.length-(to-from):from+Math.min(pos-from,insert.length);
  const next={anchor:map(m.selection.anchor),head:map(m.selection.head)};
  changed([{from,to,insert}],next,'');
  cm.sync(m.source,next,false);
  return mirrored===m.source;
}
function drawingTarget(){
  if(!xe||!selectionState?.canParagraph||input.disabled||layout.inputOnly||
      m.selection.anchor!==m.selection.head||layout.revision!==m.revision)return;
  const target=editTarget();
  if(!target.current())return;
  const header=project.entry?.source??m.source.slice(0,m.doc.from);
  const opening=documentOpening(header);
  if(opening>=0)return {...target,preamble:header.slice(0,opening),opening};
}
function insertDrawing({target,body,addition='',pkg}){
  if(!target?.current()||!drawingTarget()||!body.trim())return false;
  const op=insertObject(m,body.trim().replace(/\r\n?|\n/g,m.eol));
  if(!op)return false;
  // Drawing output has no editable text stop. Preserve the surrounding
  // paragraph so the next key (including Undo) still belongs to the paper.
  const {part}=inside(m.doc,m.selection.head);
  const [edit]=op.edits;
  if(part?.runs?.length)op.next=caret(edit.from+(edit.from===part.bodyTo?0:edit.insert.length));
  const loaded=packageDeclarations(target.preamble+m.eol+addition)
    .some(p=>p.scope==='document'&&(p.name===pkg||pkg==='tikz'&&p.name==='circuitikz'));
  if(!loaded)addition='\\usepackage{'+pkg+'}'+m.eol+addition;
  if(addition.trim()){
    // A child file cannot change the master preamble in its transaction.
    if(project.entry)return false;
    const insert=addition.trimEnd().replace(/\r\n?|\n/g,m.eol)+m.eol;
    op.edits.unshift({from:target.opening,insert});
    op.next=caret(op.next.head+insert.length);
  }
  transact(op);
  return true;
}
function hostCommand(key,value){
  if(key==='hidePageMargins')return pages.setCompact(value);
  if(key==='continuedTables'){
    if(continuedTables!==value){
      continuedTables=value;
      if(!native&&!xe&&!isComposing())render();
    }
    return;
  }
  if(key==='locale'){
    document.documentElement.lang=value;
    zh=value.startsWith('zh');
    return;
  }
  if(isComposing()||document.querySelector('dialog[open]'))return false;
  if(key==='drawingTarget')return drawingTarget();
  if(xe&&key==='drawing')return insertDrawing(value);
  if(key==='editTarget')return editTarget();
  if(key==='moduleRange'||xe&&key==='moduleEdit')return moduleCommand(key,value);
  if(key==='bibliographyFiles'){
    if(!project.project||value.before!==m.source||!desktop.sync(m.source))return false;
    for(const [path,text] of value.files)project.assets.set(path,new Blob([text]));
    m.revision++;render();return true;
  }
  if(key==='drawing'){
    const current=owner=>readyForHost&&owner===m&&!xe&&!math&&!sourceOnly&&!isComposing()&&
      !input.disabled&&document.body.dataset.view!=='source';
    return current(m)&&luaDrawingTarget(m,project.entry?.source,current,op=>{pending=[];transact(op);});
  }
  if(key==='moduleEdit'||key==='moduleSource'){
    if(!value||value.before!==m.source||math)return false;
    if(key==='moduleSource'){
      const {from,to}=value;
      if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<from||to>m.source.length)return false;
      mode('source');
      select({anchor:from,head:to},false);
      cm.view.focus();
      return true;
    }
    const {draft,change}=value;
    if(!change||applySourceRanges(m.source,[change])!==draft)return false;
    const {from,to,insert}=change;
    const move=p=>p<from?p:p>=to?p+insert.length-(to-from):from+Math.min(p-from,insert.length);
    pending=[];sourceOnly=false;
    transact({edits:[change],next:{anchor:move(m.selection.anchor),head:move(m.selection.head)},
      preserveSourcePosition:true},'',false);
    return m.source===draft;
  }
  if(key==='focus'){
    if(document.body.dataset.view==='source')cm.view.focus();
    else if(!math)focusPaper();
    return;
  }
  if(embedded&&key==='find'&&(cm.view.hasFocus||document.body.dataset.view==='source'))
    return openSearchPanel(cm.view);
  if(embedded&&(key==='undo'||key==='redo')&&
      (formulas.paletteOpen||document.activeElement.matches('input,textarea:not(#input)')))return false;
  return action(key,value);
}
function closeDesktop(){
  closeSourceFragment();
  textTools?.destroy();
  readyForHost=false;
  themeObserver?.disconnect();
  return disconnect();
}
if(desktop){
  window.folioLoaded=true;
  document.documentElement.lang=desktop.data.language||'en';
  zh=document.documentElement.lang.startsWith('zh');
  document.body.classList.add('desktop');
  $('name').readOnly=true;
}
if(embedded){
  document.body.classList.add('embedded');
  // Publish the requested panes before measuring the paper or mounting
  // CodeMirror. Paper-only sessions need no initial fold scan.
  document.body.dataset.view=['source','split'].includes(desktop.data.view)?desktop.data.view:'paper';
  const parentRoot=window.frameElement.ownerDocument.documentElement;
  function syncTheme(){
    const root=document.documentElement;
    const theme=parentRoot.dataset.theme==='dark'?'dark':'light';
    root.dataset.theme=theme;
    root.setAttribute('theme',theme);
    root.style.colorScheme=theme;
  }
  syncTheme();
  themeObserver=new MutationObserver(syncTheme);
  themeObserver.observe(parentRoot,{attributes:true,attributeFilter:['data-theme']});
  window.addEventListener('pagehide',closeDesktop,{once:true});
  $('math').addEventListener('undo-state-change',publishState);
  $('math').addEventListener('compositionstart',()=>{mathComposing=true;publishState();},true);
  $('math').addEventListener('compositionend',()=>{mathComposing=false;publishState();},true);
  $('source').addEventListener('focusin',publishState);
  $('source').addEventListener('focusout',publishState);
}else if(desktop){
  const engines=document.createElement('select');
  engines.id='folio-engine';
  engines.setAttribute('aria-label',t('Editing engine','编辑引擎'));
  for(const [key,label] of [['xe','XeLaTeX'],['lua','LuaLaTeX'],['folio','Beta']])
    engines.add(new Option(label,key));
  engines.value='folio';
  engines.onchange=()=>{const key=engines.value;engines.value='folio';if(key!=='folio')void desktop.leave(key);};
  document.querySelector('.brand').replaceChildren(engines);
}
if(!embedded)refresh=controls(action,t);
new ResizeObserver(()=>{if(m)paint();}).observe(paper);
// Canvas measurements persist across edits. Resolve bundled faces before
// measuring so the first keystroke cannot swap the font under a caret.
const ready=Promise.all([...document.fonts].filter(face=>
  /^(FandolSong|Lineae |Latin Modern Roman |KaTeX_)/.test(face.family.replaceAll('"',''))
).map(face=>face.load())).catch(()=>{
  message(t('A preview font could not be loaded.','预览字体加载失败。'));
});
Promise.all([desktop?desktop.data:sample(),ready]).then(([data])=>{
  if(desktop){
    // File and Blob objects from the parent realm fail instanceof checks in
    // this document. Keep the bytes and MIME type in this realm.
    data={...data,assets:new Map([...data.assets].map(([path,file])=>[path,new Blob([file],{type:file.type})]))};
    mirrored=data.source;
  }
  load(data);
  if(desktop){
    if(embedded){
      const {view,marks:showMarks}=data;
      if(typeof showMarks==='boolean')marks=showMarks;
      pages.setZoom((view==='split'?splitZoom:documentZoom)/100);
      mode(document.body.dataset.view);
      if(view==='split')focusPaper();
      readyForHost=typeof desktop.state==='function';
    }
    desktop.ready({
      snapshot(){
        const {selection,undo,redo,splitDisplays,revision}=m;
        const at=locate(layout,selection.head,affinity);
        const top=at&&pages.displayY(at.line.base)*pages.scale;
        const offset=top-paper.scrollTop;
        return {selection,undo,redo,splitDisplays,revision,documentZoom,splitZoom,
          offset:at?.pos===selection.head&&offset>=0&&offset<paper.clientHeight?offset:null,
          scroll:paper.scrollTop,left:paper.scrollLeft,sourceTop:cm.view.scrollDOM.scrollTop,
          view:document.body.dataset.view,code:cm.view.hasFocus};
      },
      unchanged(saved){
        return saved.revision===m.revision&&saved.selection===m.selection&&!math&&!isComposing()&&
          saved.view===document.body.dataset.view&&saved.scroll===paper.scrollTop;
      },
      restore(saved){
        const at=locate(layout,m.selection.head,affinity);
        paper.scrollTop=saved.offset!=null&&at?.pos===m.selection.head?
          pages.displayY(at.line.base)*pages.scale-saved.offset:saved.scroll;
        paper.scrollLeft=saved.left;
        if(saved.code||saved.view==='source')cm.view.focus();
        else focusPaper();
        cm.view.scrollDOM.scrollTop=saved.sourceTop;
        paint(false);
        delete project.snapshot;
        delete desktop.data.snapshot;
      },
      finish(){
        if(isComposing()||document.querySelector('dialog[open]'))return false;
        formulas.finish();
        return desktop.sync(m.source);
      },
      close:closeDesktop,command:hostCommand,
      saved(source){
        if(source!==m.source){
          const at=Math.min(m.selection.head,source.length);
          transact(patch(0,m.source.length,source,at));
        }
        project.source=source;
      }
    });
    publishState();
  }
  if(!embedded&&(desktop||innerWidth<720))mode('paper');
  if(new URLSearchParams(location.search).has('inspect')){
    window.folio={get layout(){return layout;},get model(){return m;},get scale(){return pages.scale;},
      open:load,select,action,cm:cm.view};
  }
});
