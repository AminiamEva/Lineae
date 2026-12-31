import {ruleState,changeRule} from './table-rules.mjs';
import {firstRender} from './first-render.mjs';
import {veilCorrection} from './veil-correction.mjs';
import {prepareViewport} from './native-pdf.mjs';
import {graphicSpacing,changeGraphicSpacing,graphicEdit,graphicReplace,selectedGraphic,graphicValues} from './graphic-edit.mjs';
import {pendingInk,withPrefix,withPreview,renderingDeadline} from './pending-ink.mjs';
import {dragPreview} from './image-drag.mjs';
import {createNativeSession} from './native-session.mjs';
import {composeVeil,structuralVeil} from './veil-layout.mjs';
import {measureAt} from './native-geometry.mjs';
import {createNativeLayout,isolatedText,echo,reserveField} from './native-layout.mjs';
import {Manuscript,bounds,caret,inside,moveBlock,fields} from './model.mjs';
import {Compositor,PITCH,nativeHit,locate} from './layout.mjs';
import {textChange,split,remove,format,blockStyle,cellMove,tableAction,tableFirstRow,tableFit,tableOptions,tableCaption,insertObject,resizeImage,navigate,patch} from './operations.mjs';
import {surface} from './surface.mjs';
import {typography} from './type.mjs';
import {createFormulas} from './formula.mjs';
import {sourceView} from './source.mjs';
import {installKeybindings} from '../src/editor/keybindings.mjs';
import {openSearchPanel} from '@codemirror/search';
import {sample,empty} from './sample.mjs';
import {chineseSupport,offerChineseSupport} from './chinese.mjs';
import {addImage,openFiles,saveFiles} from './files.mjs';
import {pageSettings} from './settings.mjs';
import {controls,selectionStyle} from './controls.mjs';
import {createFocus,wordRangesAt} from './focus.mjs';
import {declarations} from './declarations.mjs';

import {autoList,changeLevel} from './lists.mjs';
import {referenceAt} from './parse.mjs';
import {markOpen,clearStyle,withPackages,paragraphStyle,horizontalRule,theoremWrap} from './prose.mjs';
import {createFind} from './find.mjs';
import {insertDialog,isVerbatim} from './insert-dialog.mjs';
import {proseCommands,runProseCommand} from './commands.mjs';
import {editFurniture} from './furniture.mjs';
import {installContext} from './context.mjs';
import {leaveEnvironment} from './operations.mjs';

const $=id=>document.getElementById(id);
const input=$('input'),paper=$('paper'),stack=$('stack');
const desktop=window.frameElement?.folioHost;
const embedded=desktop?.data?.embedded===true;
let cancelResize,formulaRevision,insertingFormula=false;
let zh=false,project,m,layout,cm,refresh,active,marks=false,pending=[],math=false,affinity=1,goal=null;
let linked,freshInline,composition,editPrefix=false,wordArmed=false;
let sourceOnly=false;
let dirty=false,scheduled=0,toastTimer,composing=false,tableCreations=0;
const t=(en,cn)=>zh?cn:en;
function message(text){
  clearTimeout(toastTimer);$('message').textContent=text;$('message').hidden=false;
  toastTimer=setTimeout(()=>$('message').hidden=true,3600);
}
window.addEventListener('folio-download',({detail:{path,error}})=>message(error||t('Saved to ','已保存至 ')+path));
function protectedText(){
  message(t('This range includes TeX structure. Edit it in Source.','选区跨越 TeX 结构，请在源码中编辑。'));
}
function reflow(){
  if(!scheduled)scheduled=requestAnimationFrame(()=>{scheduled=0;render();});
}
function focusPaper(){
  if(sourceOnly)return;
  input.focus({preventScroll:true});
}
const formulas=createFormulas($('math'),{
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
  commit(node,latex){
    if(!layout.objects.some(c=>c.atom===node))return;
    math=false;active=null;
    // Clicking a sibling commits the previous field before placing focus.
    // Keep its synchronous host available through that handoff.
    insertingFormula=true;
    try{transact(patch(node.bodyFrom,node.bodyTo,latex,node.to+latex.length-node.bodyTo+node.bodyFrom),'',false);}
    finally{insertingFormula=false;formulaRevision={doc:m.doc};}
  },
  leave(node,direction){
    math=false;active=null;
    const current=layout.objects.find(c=>c.from===node.from);
    select(caret(direction==='after'?current?.to??node.to:node.from));
  }
});
const metrics=typography(formulas.measure,()=>({project,source:m.source}),reflow);
const engine=new Compositor(metrics),editingBlock=new Compositor(metrics),pages=surface(formulas,metrics,embedded,()=>{if(input.readOnly)paint();});
const runtime=desktop?.runtime??window.folioNative??(window.__TAURI__?.core?.invoke?{}:null);
let mirrored;
let native,requested=!!runtime;
const directInk=!new URLSearchParams(location.search).has('legacyDraft');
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
let graphicNode,graphicState;
// Native layout.width includes the sheet margins. Image and table
// controls need the physical typesetting measure in unscaled CSS pixels.
function columnWidth(block){
  if(!layout.views)return layout.width;
  const row=layout.lines.find(line=>line.block===block);
  const view=row&&layout.views[row.page-1];
  if(!view?.dl)return layout.width;
  const measure=measureAt(view,row);
  if(measure?.width>0)return measure.width/view.scale;
  const text=layout.lines.find(line=>line.page===row.page&&line.block.type==='paragraph');
  const fallback=text&&measureAt(view,text);
  return fallback?.width>0?fallback.width/view.scale:layout.width;
}
function selectedImageState(){
  const node=selectedGraphic(m,inside(m.doc,Math.min(m.selection.anchor,m.selection.head)).block);
  if(graphicNode!==node){
    graphicNode=node;
    // Native pages bypass the draft compositor, which normally starts
    // the bitmap decode. The v0.4 panel still needs intrinsic dimensions.
    if(node?.path)metrics.image(node.path);
    graphicState=node?{spacing:graphicSpacing(m),...graphicValues(m.source,node),from:node.from,to:node.to}:null;
  }
  return graphicState;
}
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
      pages:layout.pages,marks,math,inArray:formulas.inArray,composing:ime,
      canUndo:!ime&&(math?formulas.canUndo:!!m.undo.length),
      canRedo:!ime&&(math?formulas.canRedo:!!m.redo.length),
      linked:linked.enabled,cjk:metrics.cjkStyle,sourceFocused:cm.view.hasFocus,
      canExport:!pdf.disabled,native:!!native,tableCreations,
      phase:native?.error?'error':native?.incomplete?'draft':layout.phase??'draft',
      status:typesetter.textContent,canEnableCtex:!ctex.disabled&&ctex.style.display!=='none'};
    if(lastState&&Object.keys(state).every(key=>state[key]===lastState[key]))return;
    lastState=state;
    desktop.state(state);
  });
}
typesetter.disabled=!runtime;
pdf.hidden=!runtime;
function reportLayout(){
  if(checkedCtex!==m.doc){
    checkedCtex=m.doc;
    ctex.style.display=offerChineseSupport(m)?'':'none';
  }
  ctex.textContent=t('Enable CTeX','启用中文排版');
  ctex.disabled=composing||cm?.composing||math;
  const settled=layout?.phase==='converged'&&layout.revision===m.revision&&native?.session.current;
  pdf.disabled=!settled||math||composing||cm?.composing;
  typesetter.textContent=settled?'LuaLaTeX':layout?.phase==='paragraph'||layout?.phase==='intermediate'||layout?.held&&!native?.error?t('Lua · pending','Lua · 待分页'):
    native?.error?t('Draft · TeX error','草稿 · TeX 错误'):
    native?.incomplete?t('Draft · empty object','草稿 · 空对象'):
    native?t('Lua · draft','Lua · 草稿'):t('Draft','草稿');
  typesetter.title=native?.error??(native?t('Switch to local draft','切换到本地草稿'):
    runtime?t('Use LuaLaTeX','使用 LuaLaTeX'):t('Approximate layout. No TeX runtime.','近似排版，未连接 TeX 引擎。'));
  publishState();
}
function locked(){
  if(layout?.pdfBacked&&!layout.held){
    const page=locate(layout,m.selection.head,affinity)?.line.page;
    if(layout.views[page-1]?.ready===false)return true;
  }
  if(!layout?.lockedFrom)return false;
  const [a,b]=bounds(m.selection);
  return !layout.lines.some(l=>l===layout.typing
    ?a===b&&l.stops[0].pos===a
    :l.from<=a&&b<=l.to);
}
function blockPending(snapshot){
  if(layout?.held!==snapshot.held||layout.revision!==snapshot.revision||!native)return;
  // Never interrupt a running IME transaction. Its confirmation creates
  // a new revision, cancellation resumes the pending state.
  if(composing||math)return;
  if(native.error&&layout.prefix){
    layout={...layout,prefix:null,waiting:null,firstPending:1,phase:'pending'};
  }
  layout=withPreview({...layout,typing:native.error?null:layout.typing,lockedFrom:layout.firstPending,
    notice:native.error?t('Layout unavailable · Edit source','排版失败，请编辑源码'):t('Rendering…','正在排版…'),
    objects:[]},native.error?null:layout.preview);
  paint();
}
const deadline=renderingDeadline(blockPending);
let stripTimer;
function scheduleStrip(){
  if(!layout.held||layout.prefix||!m.change?.paperText){
    clearTimeout(stripTimer);stripTimer=null;return;
  }
  if(stripTimer||layout.showContext)return;
  // Continuous typing must not postpone the first visible update forever.
  stripTimer=setTimeout(()=>{
    stripTimer=null;
    if(!native||native.error||composing||math||composition||cancelResize||
       !layout.held||layout.revision!==m.revision)return;
    if(layout.context&&layout.typing&&layout.preview?.revision!==layout.revision){
      layout={...layout,showContext:true};
      paint();
      return;
    }
    const preview=isolatedText(layout,m,editingBlock);
    if(preview){
      layout=withPreview(layout,preview);
      paint();
    }
  },layout.context?48:layout.preview?.keyboardOnly?32:160);
}
document.addEventListener('close',()=>void native?.gate.resume(),true);
function disconnect(){
  clearTimeout(stripTimer);stripTimer=null;
  deadline.clear();
  input.readOnly=false;
  if(!native)return;
  const old=native;native=null;
  old.loading?.close();
  old.gate.reset();
  old.ink.close();return old.session.close().catch(()=>{});
}
function connect(importing=false){
  disconnect();
  if(!runtime||!requested)return;
  const own={ink:createNativeLayout(project,pages.windowRange)};
  if(importing)own.loading=firstRender(project.name,t,m.source);
  function failed(reason){
    if(native!==own)return;
    own.loading?.close();
    own.error=String(reason?.message??reason);
    message(own.error.slice(0,196));reportLayout();
    if(layout?.held)blockPending(layout);
  }
  own.gate=veilCorrection({blocked:()=>!!(composing||composition||math||cancelResize||
    document.querySelector('dialog[open]')),fail:failed});
  async function receivePrefix(frame){
    if(own!==native||!layout?.held||layout.firstPending>frame.pages.size)return;
    try{
      const prefix=await own.ink.prefix(frame,m);
      if(!prefix||native!==own||!frame.isCurrent()||!layout.held||layout.revision!==frame.revision||
          composing||math||composition||cancelResize||own.error)return;
      const next=withPrefix(layout,prefix);
      if(next===layout)return;
      // Never remove a live typing target to show a partly mapped page.
      if(!locked()&&locate(next,m.selection.head,affinity)?.pos!==m.selection.head)return;
      layout={...next,notice:t('Rendering…','正在排版…')};
      paint();
    }catch(error){
      if(frame.isCurrent())console.warn('Could not prepare provisional sheets',error);
    }
  }
  async function received(frame){
    if(own!==native||!frame.isCurrent())return;
    if(layout?.veil&&layout.revision===frame.revision){
      // Keep the same local shaping and caret coordinates even when a warm
      // packet or the first page comes back during continuous input.
      if(frame.intermediate||frame.event.event!=='LayoutUpdate')return;
    }
    try{
      const loading=frame.event.event==='LayoutUpdate'&&own.loading;
      const progress=loading?(done,total,viewport)=>{
        if(native===own&&own.loading===loading&&frame.isCurrent())loading.update(2,done,total,viewport);
      }:undefined;
      progress?.(0,frame.layout.pages_total);
      const next=await own.ink.accept(frame,m,layout.fontSize,progress);
      if(!next||native!==own||!frame.isCurrent())return;
      if(next.preview){
        if(layout.held&&!layout.prefix&&layout.revision===frame.revision&&!composing&&!math){
          layout=withPreview(layout,next.preview);
          paint();
        }
        return;
      }
      own.error=null;
      // Empty placeholders can emit no native ink. Keep their provisional
      // edit targets until TeX supplies an unambiguous replacement.
      const mapped=new Set(next.lines.map(line=>line.part));
      const missing=!next.pdfBacked&&fields(m.doc).some(part=>!mapped.has(part)&&(
        part.stacked||part.emptyTo!=null||part.runs?.length===0||
        part.runs?.some(r=>r.type==='math'&&!m.source.slice(r.bodyFrom,r.bodyTo).trim())||
        part.type==='math'&&!m.source.slice(part.bodyFrom,part.bodyTo).trim()));
      if(missing){
        if(frame.intermediate)return;
        own.loading?.close();own.incomplete=true;reportLayout();return;
      }
      const current=()=>native===own&&frame.isCurrent()&&frame.revision===m.revision&&frame.source===m.source;
      const swap=()=>{
        frame.displayed();own.loading?.close();own.loading=null;
        own.incomplete=false;own.projected=next;
        if(!cancelResize&&!composing&&!composition&&!math&&!document.querySelector('dialog[open]'))render();
      };
      if(!current())return;
      if(!layout?.veil){swap();return;}
      await own.gate.offer({current,swap,
        prepare:next.pdfBacked?valid=>prepareViewport(next.views,pages.windowRange,valid):null,
        canSwap(){
          const veil=layout?.veil;
          // Never trade a verified live caret or range for the nearest
          // unrelated stop of a perfectly valid but unmapped PDF.
          return !veil||document.body.dataset.view==='source'||[m.selection.anchor,m.selection.head].every(pos=>
            pos<veil.from||pos>veil.to||locate(layout,pos)?.pos!==pos||locate(next,pos)?.pos===pos);
        }
      });
    }catch(error){if(!frame.intermediate&&frame.isCurrent())failed(error);}
  }
  own.session=createNativeSession({...runtime,attachedSnapshot:project.attachedSnapshot,language:zh?'zh':'en',onPrefix:receivePrefix,onFrame:received,onIntermediate:received,onWarm:received,onPrepare:own.ink.prime,
    onProgress:(page,line)=>own.loading?.typesetting(page,line),
    onError:failed,onStatus:status=>{
      if(status==='unavailable'||status==='updating'||status==='error')own.loading?.close();
      if(native===own&&status==='declined'){requested=false;disconnect();render();}
    }});
  native=own;
}
typesetter.onclick=()=>{
  if(!runtime||composing||cm?.composing)return;
  formulas.finish();requested=!requested;connect();render(true);
};
pdf.onclick=async()=>{
  const current=native,revision=m.revision;
  if(pdf.disabled||!current)return;
  try{
    const data=await current.session.exportPdf(revision);
    if(native!==current||revision!==m.revision||math||composition)return;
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
function compose(model){
  // A TeX frame can legitimately omit an empty math box. Pin the host
  // layout until MathLive commits so a resize cannot remove the live input.
  const pin=math&&active&&model===m;
  if(pin&&layout?.views&&!layout.parent)return layout.host??layout;
  const base=pin?layout?.parent:native?.projected;
  if(base?.doc===model.doc&&base.revision===model.revision)return base;
  if(directInk&&base&&model===m&&!pin&&!math&&!insertingFormula&&formulaRevision?.doc!==model.doc){
    const draft=composeVeil(base,layout,model,editingBlock);
    if(draft)return draft;
    const {part}=inside(model.doc,model.selection.head);
    // TeX may have no physical caret for a newly inserted placeholder.
    if(!part?.stacked&&!part?.emptyTo&&part?.runs?.length!==0)
      return pendingInk(base,model,layout);
  }
  if(base){
    const anchor=base.anchor??base;
    const inline=echo(anchor,model,(block,measure)=>
      editingBlock.layout(model.source,{...model.doc,blocks:[block]},measure));
    if(inline)return inline;
    const provisional=structuralVeil(anchor,model,editingBlock);
    if(provisional&&!provisional.objects.some(c=>c.local&&c.atom.type==='raw'&&!c.code))return provisional;
  }
  // Opaque objects own just their source ranges. An unavailable TeX session
  // must not remove the input surface or the neighbouring insertion stops.
  return engine.layout(model.source,model.doc);
}
function render(reveal=false){
  if(!m)return;
  if(desktop&&m.source!==mirrored){
    if(desktop.sync(m.source,m.change))mirrored=m.source;
    else message(t('The file changed externally. Save a project copy first.','文件已在外部更改，请先另存工程副本。'));
  }
  if(composing?.nativeInput)return;
  if(composition)return paintComposition();
  formulas.begin(m.source,m.change);
  const prior=layout;
  layout=compose(m);
  if(native&&native.revision!==m.revision){
    native.gate.reset(!!layout.veil);
    native.revision=m.revision;native.error=null;native.incomplete=false;
    const continuation=layout.veil&&prior?.veil&&layout.veil.base===prior.veil.base&&
      layout.veil.from===prior.veil.from&&layout.veil.kind===prior.veil.kind&&m.change?.paperText;
    void native.session.update({source:m.source,revision:m.revision,mainFile:project.path??'main.tex',
      assets:project.assets,continuation});
  }
  if(prior?.lockedFrom&&layout.held&&(prior.held===layout.held||prior.prefix)&&prior.revision===layout.revision)
    layout=prior;
  deadline.watch(layout);
  scheduleStrip();
  context.refresh(layout);
  if(math&&active&&layout.views){
    const dim=formulas.measure(active,m.source.slice(active.bodyFrom,active.bodyTo),layout.fontSize);
    layout=reserveField(layout,active,dim);
  }
  paint(reveal);
}
function paint(reveal=false){
  clearProbe();
  if(!layout||!linked||composition)return;
  const ready=native?.projected;
  if(ready?.doc===m.doc&&ready!==layout&&!math&&!document.querySelector('dialog[open]'))return render(reveal);
  const {head}=m.selection;
  const {part,block,run}=inside(m.doc,head);
  const pos=locate(layout,head,affinity);
  // A complete PDF can replace editable ink without providing a caret at
  // the old selection. Leave CodeMirror and history intact, and require a
  // new paper hit before the hidden textarea or ribbon can write there.
  input.readOnly=locked();
  input.disabled=!!layout.pdfBacked&&!math&&pos?.pos!==head;
  if(input.disabled){
    sourceOnly=true;active=null;wordArmed=false;pending=[];
  }
  refresh?.({m,block,active,marks,pending,run,math,inArray:formulas.inArray,linked:linked.enabled,cjk:metrics.cjkStyle});
  const page=1+Math.floor((pos?.line.y??0)/PITCH);
  const [a,b]=bounds(m.selection);
  const kind=active?.type??(part?.type==='caption'?'caption':block?.type)??'source';
  if(embedded){
    const table=block?.type==='table'&&part!==block.caption;
    // The head of a forward selection is exclusive. It can already point
    // at a closing brace or the next style, outside the selected text.
    let selected=run;
    if(a!==b){
      const runs=part?.runs?.filter(r=>r.to>a&&r.from<b);
      selected=a>=part?.bodyFrom&&b<=part?.bodyTo&&runs?.length?
        {marks:runs[0].marks?.filter(key=>runs.every(r=>r.marks?.includes(key)))}:null;
    }
    const graphic=selectedImageState(),graphicImage=graphic?metrics.loaded(graphic.path):null;
    const tableState=table?tableOptions(m.source,block):tableOptions(m.source,null);
    if(table)tableState.tableRules=ruleState(m.source,block);
    selectionState={...selectionStyle(block,selected,pending),page,kind,table,...tableState,
      canWrapTheorem:block?.type==='paragraph'&&!block.wrapper,
      paperBlocked:!math&&(sourceOnly||input.disabled||input.readOnly||!!(layout.typing&&!layout.liveLines)),
      image:!!graphic,graphic,
      graphicNaturalWidth:graphicImage?.naturalWidth??0,graphicNaturalHeight:graphicImage?.naturalHeight??0,
      graphicTextWidth:graphic?columnWidth(graphicNode):0,
      spanned:table&&!!block.spanned,rows:table?block.rows.length:0,cols:table?block.align.length:0,hasSelection:a!==b};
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
  pages.paint({layout,source:m.source,selection:m.selection,active,math,affinity,marks},reveal&&!input.readOnly);
  linked.update();
}
function select(selection,focus=true,scroll=true){
  sourceOnly=false;
  const refocus=focus&&input.disabled;
  if(focus&&!refocus)focusPaper();
  wordArmed=selection.anchor===selection.head;
  m.selection=selection;
  active=layout.held?null:layout.objects.find(c=>c.from===Math.min(selection.head,selection.anchor)&&c.to===Math.max(selection.head,selection.anchor))?.atom;
  math=false;
  cm.sync(m.source,selection,scroll);
  paint(scroll);
  if(refocus)focusPaper();
  void native?.gate.resume();
}
function editLocal(change){
  if(change?.edits)change.localEdit=true;
  return transact(change);
}
function transact(change,group='',focus=true,plainInput=false){
  if(locked())return;
  if(!change){protectedText();return;}
  if(!change.edits){select(change.next,focus);return;}
  // An empty document has a synthetic caret just before the terminator.
  // Keep the terminator on its own line for the rich editor's importer.
  const end=m.doc.to,last=change.edits.at(-1);
  if(last?.from===end&&(last.to??end)===end&&last.insert&&!/[\r\n]$/.test(last.insert)&&
    m.source.startsWith('\\end{document}',end)&&m.doc.blocks.at(-1)?.from===end)
    change.edits.push({from:end,insert:m.eol});
  // When a new glyph map is late, only native text input may extend
  // the last verified insertion point. Toolbar and Source edits do not.
  if(layout.lockedFrom&&layout.typing&&!layout.liveLines&&
      layout.typing.stops[0].pos===m.selection.head&&!plainInput)return;
  wordArmed=false;
  const prior=m.change;
  m.apply(change.edits,change.next,group);
  if(m.change!==prior&&change.localEdit)m.change.localEdit=true;
  if(change.resize&&m.change!==prior)m.change.resize=change.resize;
  if(plainInput&&m.change!==prior)m.change.paperText=true;
  active=null;math=false;affinity=1;
  if(focus)focusPaper();
  render(true);
  if(m.selection.head===m.selection.anchor){
    const snapped=locate(layout,m.selection.head);
    if(snapped&&!layout.views&&snapped.pos!==m.selection.head)m.selection=caret(snapped.pos);
  }
  cm.sync(m.source,m.selection);
}
function history(forward){
  sourceOnly=false;
  formulas.finish();wordArmed=false;
  const prior=m.change;
  if(!m.history(forward))return true;
  if(m.change!==prior&&(layout?.veil||layout?.restored))m.change.replay=true;
  active=null;math=false;pending=[];
  cm.sync(m.source,m.selection);
  render(true);
  return true;
}
function changed(edits,selection,group){
  sourceOnly=false;
  wordArmed=false;
  if(edits.length)m.apply(edits,selection,group);
  m.selection=selection;
  active=null;pending=[];math=false;
  if(edits.length)render(true);
  else paint(true);
}
const find=createFind({read:()=>({m,layout}),select,transact,t,focusPaper});
function load(data){
  find.close();
  copiedMath=null;
  sourceOnly=false;project=data;freshInline=null;wordArmed=false;
  metrics.clear();math=false;active=null;pending=[];marks=false;
  $('name').value=project.name;
  m=new Manuscript(project.source);
  connect(!project.example&&project.source!==empty);
  const para=m.doc.blocks.find(b=>b.type==='paragraph');
  if(para)m.selection=caret(para.bodyFrom);
  if(!cm)cm=sourceView($('source'),()=>m,changed,()=>{reportLayout();linked.update();});
  linked??=createFocus({cm,paper,stack,read:()=>({m,layout,active,math,affinity,composing:composing||cm.composing})});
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
let pictureTarget;
async function addPicture(file,target={current:captureTarget()}){
  try{
    if(!target.current()||locked())return;
    const state=m,revision=m.revision;
    const path=desktop&&project.project?await desktop.asset(file):addImage(project,file,m.source);
    if(!path||!target.current()||locked())return;
    if(desktop&&project.project)project.assets.set(path,file);
    let from;
    if(target.replace){
      const node=target.replace,change=graphicReplace(m,node,path);
      if(!change)return protectedText();
      from=node.from;
      if(layout.views){
        metrics.image(path);
        change.resize={from,asset:path,available:columnWidth(node)};
      }
      transact(change);
    }
    else{
      const cmd=['\\begin{center}','\\includegraphics[width=0.48\\textwidth]{'+path+'}','\\end{center}'].join(m.eol);
      const change=insertObject(m,cmd);
      if(!change)return protectedText();
      if(!/\\(?:usepackage|RequirePackage)(?:\[[^\]]*\])?\{[^}]*\bgraphicx\b/.test(m.source.slice(0,m.doc.from))){
        const at=m.source.indexOf('\\begin{document}');
        if(at>=0){
          const insert='\\usepackage{graphicx}'+m.eol;
          change.edits.unshift({from:at,insert});change.next=caret(change.next.head+insert.length);
        }
      }
      from=change.next.head;
      transact(change);
    }
    if(m!==state||m.revision!==revision+1)return;
    // Bind to the exact patch before waiting for the host. An asset upload
    // must never steal back a later selection or activate a duplicate path.
    const {block}=inside(m.doc,from);
    if(block?.type==='image'&&block.from===from&&block.path===path)
      select({anchor:from,head:block.to});
    if(desktop&&!project.project)await desktop.asset(file,path);
  }catch(err){message(err.message);}
}
$('upload').oncancel=()=>{pictureTarget=null;};
$('upload').onchange=e=>{
  const file=e.target.files[0],target=pictureTarget;
  e.target.value='';pictureTarget=null;
  if(file&&target)addPicture(file,target);
};
function mode(name){
  find.close();
  document.body.dataset.view=name;
  if(name==='source')cm.view.focus();
  else if(name==='paper')focusPaper();
  cm.view.requestMeasure();render(true);
  if(name==='source')void native?.gate.resume();
}
function insertEnvironment(name){
  if(!['align','align*','gather','multline'].includes(name)||m.selection.anchor!==m.selection.head)return;
  const slot='\\placeholder{}',row=name.startsWith('align')?slot+' & '+slot:slot;
  const template='\\begin{'+name+'}'+row+'\\\\'+row+'\\end{'+name+'}';
  // Placeholders belong only to MathLive. Never send them to LuaLaTeX.
  const body=template.replaceAll(slot,'');
  const op=withPackages(m,insertObject(m,body),['amsmath']);
  if(!op)return protectedText();
  insertingFormula=true;
  try{transact(op);}finally{insertingFormula=false;formulaRevision={doc:m.doc};}
  const node=layout.objects.find(c=>c.from===op.next.head&&c.atom.type==='math')?.atom;
  if(node&&m.source.slice(node.from,node.to)===body)formulas.edit(node,false,template);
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
  // MathLive needs its editable host synchronously, before TeX can
  // emit ink for an empty formula.
  insertingFormula=true;
  try{transact(op);}finally{insertingFormula=false;formulaRevision={doc:m.doc};}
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
function editRaw(node){
  if(isVerbatim(m,node))return action('codeBlock');
  const ref=referenceAt(m.source,node);
  if(ref)return runProseCommand(ref.name,{m,t,focusPaper,transact,action,protectedText},node);
  mode('source');
}
function openCommands(){
  const actions={textsc:'smallcaps',texttt:'mono',sout:'strike',hrule:'rule',quote:'quote',href:'link',verbatim:'codeBlock',textbf:'bold',textit:'italic',underline:'underline',section:'section',
    subsection:'subsection',subsubsection:'subsubsection',itemize:'itemize',enumerate:'enumerate',
    tabular:'table',includegraphics:'image',equation:'numbered',displaymath:'display',math:'inline'};
  const {macros}=declarations(m.source.slice(0,m.doc.from).split('\\begin{document}')[0]);
  const revision=m.revision;
  formulas.openPalette({
    rect:()=>input.getBoundingClientRect(),macros,extra:[...Object.keys(actions),...proseCommands,'theorem','definition','lemma','proof'],
    literal:()=>type('\\'),
    choose(name){
      if(m.revision!==revision)return;
      if(['theorem','definition','lemma','proof'].includes(name))action('theoremWrap',name);
      else if(Object.hasOwn(actions,name))action(actions[name]);
      else if(proseCommands.includes(name))runProseCommand(name,{m,layout,t,focusPaper,transact,action,protectedText});
      else insertMath(false,name);
    },
  });
}
function action(key,value){
  if(isComposing())return;
  if(key==='mode'){
    if(!['paper','split','source'].includes(value))return;
    key=value;
  }
  if(key==='pdf')return pdf.onclick();
  if(key==='typesetter')return typesetter.onclick();
  if(key==='ctex')return ctex.onclick();
  if(key==='formula'&&(typeof value!=='string'||!value.trim()))return;
  if(key==='style')key=value;
  if(['size','color','background','highlight'].includes(key)&&value!=null)key+=':'+value;
  if(typeof key!=='string')return;
  if(desktop&&['open','new'].includes(key))return desktop.replace(key);
  if(key==='save'||key==='save-as')return save(false,key==='save-as');
  if(key==='linked'){linked.toggle();paint();return;}
  if(key==='marks'){marks=typeof value==='boolean'?value:!marks;return paint();}
  if(['zoom','in','out','fit'].includes(key)){
    if(key==='zoom'&&!Number.isFinite(value))return;
    pages.setZoom(key==='fit'?0:key==='zoom'?value/100:pages.scale+(key==='in'?.1:-.1));
    linked.update();
    publishState();
    return;
  }
  if(key==='cjk'){
    if(metrics.setCjkStyle(value))render();
    if(document.body.dataset.view!=='source')focusPaper();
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
  if(locked()&&key!=='find')return;
  if(key==='settings')return settings();
  if(key==='furniture')return editFurniture({m,t,transact,focusPaper,protectedText});
  if(document.body.dataset.view==='source')mode('split');
  if(key==='find')return find.open();
  if(sourceOnly&&key!=='locate')return protectedText();
  if(['link','unlink','codeBlock'].includes(key)){
    if(!insertDialog(key,{m,layout,transact,t,focusPaper}))protectedText();
    return;
  }
  if(key==='theoremWrap')return transact(theoremWrap(m,value));
  if(key==='rule')return transact(horizontalRule(m));
  if(key==='indent'||key==='outdent')return indent(key==='outdent');
  if(['flushleft','flushright','center','justify','quote'].includes(key))
    return transact(paragraphStyle(m,key));
  if(key==='locate'){
    const [from,to]=bounds(m.selection);
    const cell=layout.objects.find(c=>c.atom.type==='math'&&c.atom.bodyFrom<=from&&to<=c.atom.bodyTo);
    if(cell&&formulas.editSource(cell.atom,from,to))return;
    const at=locate(layout,m.selection.head);
    if(at&&(!layout.views||at.pos===m.selection.head))select(caret(at.pos));
    else protectedText();
    return;
  }
  if(key==='image'||key==='replace'){
    if(key==='replace'&&active?.type!=='image')return protectedText();
    pictureTarget={current:captureTarget(),replace:key==='replace'?active:null};
    $('upload').click();return;
  }
  if(key==='remove'&&active)return transact(patch(active.from,active.to,''));
  if(key==='table'){
    const {rows=2,cols=2}=value??{};
    if(!Number.isSafeInteger(rows)||!Number.isSafeInteger(cols)||rows<1||cols<1||rows*cols>10000)
      return message(t('Invalid table size.','表格尺寸无效。'));
    const nl=m.eol,row=' &'.repeat(cols-1)+' \\\\'+nl;
    const prefix='\\begin{tabular}{'+'c'.repeat(cols)+'}'+nl+'\\toprule'+nl;
    const rest=rows>1?'\\midrule'+nl+row.repeat(rows-1):'';
    const tex=prefix+row+rest+'\\bottomrule'+nl+'\\end{tabular}';
    const change=withPackages(m,insertObject(m,tex,false,prefix.length),['booktabs']);
    if(change)tableCreations++;
    return transact(change);
  }
  if(key==='tableRule'){
    const op=changeRule(m,value?.key,value?.value);
    if(!op)return false;
    const booktabs=op.edits.some(e=>/\\(?:mid|top|bottom)rule/.test(e.insert));
    return editLocal(withPackages(m,op,booktabs?['booktabs']:[]));
  }
  if(key==='verticalFirstRow'&&typeof value==='boolean')return editLocal(tableFirstRow(m,value));
  if(key==='tableCaption'||key==='tableCaptionEnabled'){
    const op=tableCaption(m,value);
    if(!op){protectedText();return false;}
    return transact(op);
  }
  if(key==='fitPage'&&typeof value==='boolean')return editLocal(withPackages(m,tableFit(m,value,columnWidth(inside(m.doc,m.selection.head).block)),value?['array']:[]));
  if(['row','column','rowAbove','columnLeft','mergeRight','splitCell','distributeColumns','removeRow','removeColumn','hline','deleteTable','leftCell','centerCell','rightCell'].includes(key))
    return editLocal(tableAction(m,key));
  if(key==='environment')return insertEnvironment(value);
  if(key==='numbered')return insertMath('numbered');
  if(key==='formula')return insertMath(false,null,value);
  if(key==='inline'||key==='display')return insertMath(key==='display');
  if(key==='clear'||key==='clearColor'||key==='clearHighlight'){
    const family=key==='clearColor'?'color':key==='clearHighlight'?'highlight':'all';
    pending=key==='clear'?[]:pending.filter(mark=>!mark.startsWith(family+':'));
    if(m.selection.anchor!==m.selection.head)return editLocal(clearStyle(m,family));
    focusPaper();paint();return;
  }
  if(markOpen(key)){
    if(m.selection.anchor!==m.selection.head)return editLocal(withPackages(m,format(m,key),[key]));
    pending=pending.includes(key)?pending.filter(k=>k!==key):pending.concat(key);
    focusPaper();paint();return;
  }
  if(['paragraph','section','subsection','subsubsection','heading4','chapter','itemize','enumerate'].includes(key))
    transact(blockStyle(m,key));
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
    const delta=edits.reduce((sum,e)=>sum+e.insert.length-e.to+e.from,0);
    return {edits,next:caret(Math.max(0,selection.head+delta))};
  };
  for(const {id,label,unit,automatic,...attrs} of config.spec){
    const format=v=>(automatic&&v===attrs.min?automatic:v)+unit;
    const row=document.createElement('label'),input=document.createElement('input'),out=document.createElement('output');
    Object.assign(input,{type:'range',name:id,...attrs});
    out.textContent=format(attrs.value);
    row.append(t(...label),input,out);
    form.append(row);
    input.oninput=()=>{
      draft[id]=+input.value;
      out.textContent=format(+input.value);
      const alt=new Manuscript(projectState.source),op=draftEdit();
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
function indent(out){
  const [a,b]=bounds(m.selection);
  const {block,part}=inside(m.doc,a);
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
function type(text,group='type'){
  if(!text)return;
  let change=withPackages(m,textChange(m,layout,text,pending),pending);
  if(change&&project.example&&/\p{Script=Han}/u.test(text))
    change=chineseSupport(m,change)??change;
  pending=[];goal=null;
  if(change)transact(change,group,true,true);
  else{render();protectedText();}
}
// Shape preedit text in the same paragraph as committed text. The hidden
// textarea stays at its visual caret for the OS candidate window. The source
// and history are untouched until the composition has actually finished.
function paintComposition(){
  const {draft,from,text}=composition;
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
  composing={doc:m.doc,selection:m.selection,nativeInput:directInk&&!!layout.views};editPrefix=false;
  native?.gate.pause();
  if(composing.nativeInput)input.classList.add('preedit');
  reportLayout();
  linked.update();
});
function ownsComposition(){
  return composing&&composing.doc===m.doc&&composing.selection===m.selection;
}
// compositionupdate fires before Chromium updates the textarea and its
// caret. Read both together in input, including edits within a candidate.
function updateComposition(){
  if(!ownsComposition()||composing.nativeInput)return;
  const text=input.value;
  if(composition?.text===text){
    const cursor=input.selectionDirection==='backward'?input.selectionStart:input.selectionEnd;
    if(cursor!==composition.cursor)paintComposition();
    return;
  }
  const operation=text&&textChange(m,layout,text,pending);
  if(!operation?.edits){
    composition=null;render();return;
  }
  const draft=new Manuscript(m.source,m.doc);
  draft.apply(operation.edits,operation.next,'',true);
  draft.selection=operation.next;
  composition={draft,text,from:operation.preeditFrom??operation.edits[0].from};
  paintComposition();
}
input.addEventListener('selectionchange',updateComposition);
input.addEventListener('compositionend',e=>{
  input.classList.remove('preedit');
  const valid=ownsComposition();
  if(composing?.nativeInput)deadline.clear();
  composition=null;composing=false;input.value='';
  if(layout?.veil)native?.gate.activity();
  if(valid&&e.data)paperInput(e.data,'');
  else render();
  void native?.gate.resume();
  linked.update();
});
function paperInput(value,group){
  if(value===' '||value==='　'||value==='\u00a0'){
    const change=autoList(m);
    if(change){pending=[];return transact(change);}
  }
  if(value==='#'||value==='$')return insertMath(false);
  if(value==='##'||value==='$$')return insertMath(true);
  if(value==='\\')return openCommands();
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
  const [a,b]=bounds(m.selection);
  if(m.doc.blocks.some(block=>block.type==='table'&&block.from===a&&block.to===b))
    return transact(patch(a,b,'\\strut{}',a));
  if(a===b){
    // A provisional row may omit math or another unverified span.
    // Backspace must not skip it and erase text on its far side.
    if(layout.held&&(layout.prefix||layout.liveLines||layout.context)){
      const part=inside(m.doc,a).part;
      if(!layout.lines.some(l=>l.part===part&&l.cells.some(c=>(back?c.to:c.from)===a&&!c.atom)))return;
    }
    const ranges=wordArmed&&!byWord&&linked.wordRanges();
    if(ranges?.length){
      const selection={anchor:ranges[0].from,head:ranges.at(-1).to};
      return transact(textChange({...m,selection},layout,''),'delete',true,true);
    }
    if(byWord){
      const end=wordStep(a,back);
      if(layout.held&&!layout.lines.some(l=>l.from<=Math.min(a,end)&&Math.max(a,end)<=l.to))return;
      if(end!==a)return transact(textChange({...m,selection:{anchor:a,head:end}},layout,''), 'delete',true,true);
    }
    const adjacent=!layout.held&&layout.objects.find(c=>(back?c.to:c.from)===a);
    if(adjacent&&['image','math'].includes(adjacent.atom.type))
      return select({anchor:adjacent.from,head:adjacent.to});
  }
  const op=remove(m,layout,back);
  if(op)transact(op,a===b?'delete':'',true,true);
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
  if(['insertParagraph','insertLineBreak'].includes(kind)){e.preventDefault();transact(split(m),'',true,true);}
};
input.addEventListener('blur',()=>{editPrefix=false;});
// The paper lives in its own frame. Resolve the host's configured TeX
// quote shortcut on its input only, keeping Source and MathLive independent.
if(embedded&&desktop.data.getBindings)installKeybindings(input,{
  getBindings:desktop.data.getBindings,
  getContext:()=>({element:input,scopes:['editor'],only:'literalBacktick'}),
  run:()=>{
    if(isComposing()||formulas.paletteOpen)return false;
    type('`');
  }
});
input.onkeydown=e=>{
  if(locked())return;
  if(composing||e.isComposing||e.keyCode===229||e.defaultPrevented||formulas.paletteOpen)return;
  const mod=e.ctrlKey||e.metaKey,key=e.key;
  const [a,b]=bounds(m.selection);
  if(editPrefix&&performance.now()>=editPrefix)editPrefix=false;
  if(editPrefix&&e.repeat){e.preventDefault();return;}
  if(editPrefix&&!['Control','Meta','Alt','Shift'].includes(key)){
    editPrefix=false;
    const table=inside(m.doc,a).block?.type==='table';
    const name=e.shiftKey&&table?({KeyR:'row',KeyC:'column'})[e.code]:
      !e.shiftKey?({KeyF:'find',KeyL:'flushleft',KeyI:'center',KeyR:'flushright',KeyB:'box',
        ...(table?{KeyX:'removeRow',KeyY:'removeColumn'}:{})})[e.code]:null;
    if(name){e.preventDefault();return action(name);}
    if(e.code==='KeyE'){
      e.preventDefault();
      const match=layout.objects.find(c=>c.atom.type==='math'&&
        (a===b?(c.to===a||c.from===a):c.from===a&&c.to===b));
      if(match)return formulas.edit(match.atom,match.to===b);
      return;
    }
    if(e.code==='KeyC'&&e.shiftKey&&!e.altKey){
      e.preventDefault();
      return insertMath(false,'cases');
    }
  }
  if(mod&&!e.altKey&&e.code==='KeyE'){
    e.preventDefault();
    if(!e.repeat)editPrefix=performance.now()+(desktop?.data?.getBindings?.()?.chordTimeoutMs??1500);
    return;
  }
  if(mod&&!e.altKey&&e.code==='KeyJ'){
    e.preventDefault();
    if(pending.length&&!e.shiftKey){pending.pop();paint();return;}
    pending=[];
    const exit=leaveEnvironment(m,e.shiftKey);
    if(exit)transact(exit);
    return;
  }
  if(mod&&!e.altKey&&e.code==='Digit6'){
    e.preventDefault();return action(e.shiftKey?'table':'superscript');
  }
  if(mod&&e.shiftKey&&e.code==='Minus'){e.preventDefault();return action('subscript');}
  if(!mod&&!e.altKey&&(key==='#'||key==='$'||key==='\\')){
    e.preventDefault();
    if(key==='\\')return openCommands();
    return insertMath(false);
  }
  if(mod){
    const command=e.altKey?({Digit1:'section',Digit2:'subsection',Digit3:'subsubsection',Digit4:'heading4',Digit0:'paragraph'})[e.code]:
      e.shiftKey?({Digit7:'enumerate',Digit8:'itemize',KeyX:'strike',KeyK:'unlink',KeyC:'mono'})[e.code]:
      ({KeyK:'link',KeyH:'find',Backslash:'clear',BracketRight:'indent',BracketLeft:'outdent'})[e.code];
    if(command){e.preventDefault();return action(command);}
  }
  if(mod&&key.toLowerCase()==='f'){
    e.preventDefault();
    return insertMath(e.altKey?'numbered':!e.shiftKey);
  }
  if(mod&&key.toLowerCase()==='a'){
    e.preventDefault();select({anchor:m.doc.from,head:m.doc.to});return;
  }
  if(mod&&['b','i','u','8'].includes(key.toLowerCase())){
    e.preventDefault();action(({b:'bold',i:'italic',u:'underline',8:'marks'})[key.toLowerCase()]);return;
  }
  if(mod&&key.toLowerCase()==='m'){e.preventDefault();insertMath(e.shiftKey);return;}
  if(key==='Enter'){
    e.preventDefault();
    if(active?.type==='math')return formulas.edit(active);
    if(active?.type==='raw')return editRaw(active);
    if((mod||e.shiftKey)&&a===b&&inside(m.doc,a).block?.type==='paragraph')transact(patch(a,inside(m.doc,a).part.emptyTo??b,'\\\\'));
    else transact(split(m),'',true,true);
    return;
  }
  if(key==='Tab'){
    const change=cellMove(m,e.shiftKey?-1:1);
    e.preventDefault();
    if(change)editLocal(change);
    else if(inside(m.doc,a).block?.type!=='table')indent(e.shiftKey);
    return;
  }
  if(key==='Backspace'||key==='Delete'){
    e.preventDefault();erase(key==='Backspace',mod||e.altKey);return;
  }
  if(key.startsWith('Arrow')||key==='Home'||key==='End'){
    e.preventDefault();pending=[];
    const left=key==='ArrowLeft',right=key==='ArrowRight';
    const at=locate(layout,m.selection.head,affinity);
    if(!at)return;
    if(key==='ArrowUp'||key==='ArrowDown')goal??=at.x;
    else goal=null;
    let pos=navigate(m,layout,at,key,goal);
    if(!e.shiftKey&&a!==b&&(key==='ArrowDown'||key==='ArrowUp')){
      const {block}=inside(m.doc,a);
      if(block?.runs&&a===block.bodyFrom&&b===block.bodyTo){
        const up=key==='ArrowUp';
        const next=m.doc.blocks[m.doc.blocks.indexOf(block)+(up?-1:1)];
        return select(caret(up?next?.bodyTo??a:next?.bodyFrom??b));
      }
    }
    if(!mod&&!e.shiftKey&&a===b&&key.startsWith('Arrow')){
      const adjacent=!layout.held&&layout.objects.find(c=>c.atom.type==='math'&&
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
function copiedText(){
  const [a,b]=bounds(m.selection);
  if(a===b)return '';
  if(m.doc.blocks.some(block=>block.type==='table'&&block.from===a&&block.to===b))return m.source.slice(a,b);
  const chunks=[];
  let last;
  for(const line of layout.lines){
    for(const c of line.cells){
      if(c.from<a||c.to>b)continue;
      if(last&&last!==line.part)chunks.push('\n');
      last=line.part;chunks.push(c.atom?m.source.slice(c.from,c.to):c.text);
    }
  }
  return chunks.join('');
}
// Only the formula copied from this open manuscript may be reinserted as
// TeX. Never interpret clipboard HTML or external plain text as source.
let copiedMath;
function copyContent(){
  const [from,to]=bounds(m.selection);
  const node=layout.objects.find(o=>o.from===from&&o.to===to&&o.atom.type==='math')?.atom;
  copiedMath=null;
  if(!node||!crypto.randomUUID)return {text:copiedText()};
  const text=m.source.slice(from,to),span=document.createElement('span');
  span.dataset.folioMath=crypto.randomUUID();
  span.textContent=text;
  copiedMath={text,id:span.dataset.folioMath,inline:!node.display};
  return {text,html:span.outerHTML};
}
function pasteContent(text,html){
  const copy=copiedMath;
  if(copy&&m.selection.anchor===m.selection.head&&html?.includes(copy.id)&&
      text.replace(/\r\n?/g,'\n')===copy.text.replace(/\r\n?/g,'\n')){
    pending=[];goal=null;
    return transact(insertObject(m,copy.text,copy.inline,copy.text.length));
  }
  type(text,'');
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
  if(e.clipboardData.files.length){addPicture(e.clipboardData.files[0]);return;}
  pasteContent(e.clipboardData.getData('text/plain'),e.clipboardData.getData('text/html'));
};
document.addEventListener('keydown',e=>{
  if(!(e.metaKey||e.ctrlKey)||isComposing()||e.isComposing||e.keyCode===229||formulas.paletteOpen||e.defaultPrevented)return;
  const key=e.key.toLowerCase();
  if(math&&e.shiftKey&&key==='s')return;
  if(key==='s'){e.preventDefault();save(!desktop&&(e.shiftKey||project.assets.size>0),e.shiftKey);}
  if(key==='n'&&desktop){e.preventDefault();action('new');}
  if(key==='o'){e.preventDefault();action('open');}
  if((key==='z'||key==='y')&&(e.target===input||cm.view.contentDOM.contains(e.target))){
    e.preventDefault();e.stopPropagation();history(e.shiftKey||key==='y');
  }
},true);
function tracking(el,e,move,finish){
  el.setPointerCapture(e.pointerId);
  el.onpointermove=move;
  el.onlostpointercapture=()=>{
    el.onpointermove=null;el.onlostpointercapture=null;finish?.();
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
  const glyph=c.atom?.type??(layout.views?'LuaTeX':c.gid?'GID '+c.gid:t('Font fallback','字体绘制'));
  const value=m.source.slice(c.from,Math.min(c.to,c.from+36)).replace(/[\r\n]+/g,' ');
  details.textContent='['+c.from+', '+c.to+')  '+JSON.stringify(value)+(c.to-c.from>36?'…':'')+
    '\n'+glyph+'   x '+c.x.toFixed(1)+'   '+t('baseline ','基线 ')+found.line.base.toFixed(1)+'   w '+c.width.toFixed(1);
  highlight.hidden=details.hidden=false;
  details.style.left=Math.max(8,Math.min(e.clientX+12,innerWidth-details.offsetWidth-8))+'px';
  details.style.top=(e.clientY+details.offsetHeight+26<innerHeight?e.clientY+20:e.clientY-details.offsetHeight-12)+'px';
});
function pick(e){
  const p=pages.point(e);
  const sheet=Math.floor(p.y/PITCH);
  if(layout.views?.[sheet]?.ready===false){
    // The old PDF may not be resident yet. Only the live overlay is real.
    if(!layout.veil)return null;
    return nativeHit({...layout,lines:layout.lines.filter(l=>l.local&&l.page===sheet+1)},p.x,p.y);
  }
  if(layout.held&&(!layout.lockedFrom||sheet+1>=layout.lockedFrom||layout.waiting?.has(sheet+1))){
    if(!layout.liveLines||layout.preview.page!==sheet+1)return null;
    const at=nativeHit({views:layout.views,areas:[],lines:layout.liveLines},p.x,p.y);
    if(at?.line.fragment&&(p.x<at.line.x||p.x>at.line.x+at.line.width))return null;
    return at&&p.x<=at.line.x+at.line.width+3?at:null;
  }
  const at=nativeHit(layout,p.x,p.y);
  if(at?.line.fragment&&(p.x<at.line.x||p.x>at.line.x+at.line.width))return null;
  return at;
}
const clipboardActions={
  async copy(cut){
    const current=captureTarget(),{text,html}=copyContent();
    if(!text)return;
    if(html&&navigator.clipboard.write&&window.ClipboardItem)
      await navigator.clipboard.write([new ClipboardItem({'text/plain':text,'text/html':html})]);
    else await navigator.clipboard.writeText(text);
    if(cut&&current()&&!locked())erase(false);
  },
  async paste(){
    const current=captureTarget();
    let text,html;
    if(copiedMath&&navigator.clipboard.read){
      const item=(await navigator.clipboard.read()).find(i=>i.types.includes('text/plain'));
      if(!item)return;
      text=await (await item.getType('text/plain')).text();
      if(item.types.includes('text/html'))html=await (await item.getType('text/html')).text();
    }else text=await navigator.clipboard.readText();
    if(current()&&!locked())pasteContent(text,html);
  }
};
const context=installContext({stack,paper,pages,pick,resizeColumn,select,action,t,erase,formulas,focusPaper,message,
  read:()=>({m,layout,math,active,composing}),...clipboardActions});
stack.addEventListener('pointerdown',e=>{
  const field=e.target.closest('math-field');
  if(!field||!e.altKey||e.button!==0||composing)return;
  e.preventDefault();e.stopPropagation();
  const from=Number(field.dataset.from);
  formulas.finish();
  const c=layout.objects.find(c=>c.from===from&&c.atom.type==='math');
  if(c)select({anchor:c.from,head:c.to});
},true);
stack.onpointerdown=e=>{
  if(layout.held&&!pick(e)){e.preventDefault();return;}
  if(e.button!==0||e.target.closest('button,math-field,textarea'))return;
  // Committing the previous formula can reflow the row under the pointer.
  const target=math&&!e.altKey&&!e.shiftKey&&pick(e)?.cell?.atom;
  if(target?.type==='math'){
    e.preventDefault();pending=[];goal=null;return formulas.editAt(target,e);
  }
  e.preventDefault();formulas.finish();
  pending=[];goal=null;math=false;
  const at=pick(e);
  if(!at){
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
        message(block?.to===to&&isVerbatim(m,block)?t('Double-click to edit code.','双击编辑代码。'):
          t('Double-click to edit in Source.','双击在源码中编辑。'));
      }else if(!layout.lines.length)message(t('No editable positions. Use Source or Draft.','没有可定位的编辑位置，请使用源码或草稿。'));
      paint();
    }
    return;
  }
  sourceOnly=false;
  const atom=at.cell?.atom;
  if(atom&&!e.shiftKey){
    if(atom.type==='math'&&!e.altKey)return formulas.editAt(atom,e);
    select({anchor:atom.from,head:atom.to});

    return;
  }
  const anchor=e.shiftKey?m.selection.anchor:at.pos;
  affinity=at.cell?at.cell.to===at.pos?-1:1:at.line.stops.at(-1).pos===at.pos?-1:1;
  select({anchor,head:at.pos},true,false);
  tracking(stack,e,event=>{
    const r=paper.getBoundingClientRect();
    if(event.clientY<r.top||event.clientY>r.bottom)paper.scrollTop+=event.clientY<r.top?-16:16;
    const p=pick(event);if(!p)return;
    affinity=p.line.stops.at(-1).pos===p.pos?-1:1;
    select({anchor,head:p.pos},false,false);
  },()=>cm.sync(m.source,m.selection));
};
// PointerEvent.detail is zero on pointerdown. Click carries the native
// platform click count and respects the user's double-click interval.
stack.addEventListener('click',e=>{
  if(e.detail<2||e.shiftKey||e.target.closest('button,math-field,textarea'))return;
  const at=pick(e);
  if(!at&&sourceOnly){
    const p=pages.point(e);
    const target=layout.targets?.find(b=>b.from===m.selection.anchor&&b.to===m.selection.head&&
      p.x>=b.x&&p.x<=b.x+b.width&&p.y>=b.y-1&&p.y<=b.y+b.height+1);
    if(target){
      const {block}=inside(m.doc,target.from);
      if(block?.to===target.to&&isVerbatim(m,block)){
        sourceOnly=false;
        return action('codeBlock');
      }
      mode('source');cm.sync(m.source,m.selection);
    }
    return;
  }
  if(at?.cell?.atom?.type==='raw')return editRaw(at.cell.atom);
  if(!at||!at.line.part.runs)return;
  if(e.detail>=3)return select({anchor:at.line.part.bodyFrom,head:at.line.part.bodyTo});
  const cell=at.cell;
  if(!cell||cell.atom)return;
  const spans=wordRangesAt(layout,cell.from,0);
  select({anchor:spans?.[0]?.from??cell.from,head:spans?.at(-1)?.to??cell.to});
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
    drop.style.cssText='display:block;left:'+frame.x+'px;width:'+frame.width+'px;top:'+(dest<=index?frame.y-6:frame.bottom)+'px';
  },()=>{
    drop.style.display='none';
    const edits=moveBlock(m.source,m.doc.blocks,index,dest);
    if(edits){
      const change=edits.reduce((d,e)=>e.from<m.doc.blocks[dest].from?d+e.insert.length-e.to+e.from:d,0);
      const start=m.doc.blocks[dest].from;
      const prefix=edits.find(e=>e.from===start).insert.match(/^\s*/)[0].length;
      const pos=start+change+prefix+(block.bodyFrom??block.from)-block.from;
      transact({edits,next:caret(pos)});
    }else if(index!==dest)protectedText();
  });
};
function resizeColumn(event,spec,top,bottom){
  if(cancelResize||layout.held)return;
  const model=m,revision=m.revision,base=layout,scale=pages.scale;
  const guide=document.createElement('div');
  guide.className='column-guide';
  guide.style.top=top+'px';guide.style.height=(bottom-top)+'px';
  guide.style.left=event.clientX+'px';
  document.body.append(guide);
  cancelResize=dragPreview(event,{
    move(e){
      const delta=(e.clientX-event.clientX)/scale;
      const value=spec.value+delta/spec.factor;
      if(value*spec.factor<12||value*spec.factor>layout.width)return null;
      guide.style.left=e.clientX+'px';
      return Math.abs(delta)>=1?Number(value.toFixed(3)):null;
    },
    close(){guide.remove();}
  },()=>m===model&&m.revision===revision&&layout===base&&pages.scale===scale,
  value=>{
    cancelResize=null;
    const next=spec.at+String(value).length-(spec.to-spec.from);
    transact(patch(spec.from,spec.to,String(value),next));
  },()=>{cancelResize=null;render();void native?.gate.resume();});
}
for(const handle of stack.querySelectorAll('.resize-handle'))handle.onpointerdown=e=>{
  if(e.button!==0)return;
  e.preventDefault();e.stopPropagation();
  if(cancelResize)return;
  const obj=layout.objects.find(c=>c.atom===active);
  if(!obj)return;
  const view=layout.views?.[Math.floor(obj.y/PITCH)];
  const preview=pages.imagePreview(obj,e,graphicValues(m.source,obj.atom),columnWidth(obj.atom)*(view?.scale??1));
  if(!preview)return;
  const model=m,revision=m.revision,base=layout,from=active.from;
  cancelResize=dragPreview(e,preview,
    ()=>m===model&&m.revision===revision&&layout===base&&active===obj.atom,
    ratio=>{
      cancelResize=null;
      const op=resizeImage(m,obj.atom,ratio);
      if(op&&view&&preview.plan)op.resize={from,...preview.plan};
      transact(op);
      const node=!layout.held&&layout.objects.find(c=>c.from===from)?.atom;
      if(node)select({anchor:node.from,head:node.to});
    },
    ()=>{cancelResize=null;render();void native?.gate.resume();});
};
const divide=percent=>document.documentElement.style.setProperty('--side',Math.max(24,Math.min(68,percent))+'%');
$('divider').onpointerdown=e=>{e.preventDefault();tracking(e.currentTarget,e,event=>divide(100*(1-event.clientX/innerWidth)));};
$('divider').onkeydown=e=>{
  if(['ArrowLeft','ArrowRight'].includes(e.key))
    divide(100*document.querySelector('aside').clientWidth/innerWidth+(e.key==='ArrowLeft'?2:-2));
};
document.ondragover=e=>{if(e.dataTransfer.types.includes('Files'))e.preventDefault();};
document.ondrop=e=>{
  const files=[...e.dataTransfer.files];
  if(!files.length)return;
  e.preventDefault();
  if(files.length===1&&files[0].type.startsWith('image/')){
    const at=pick(e);if(at)select(caret(at.pos));
    addPicture(files[0]);
  }else if(desktop)message(t('Use Open to change documents.','请通过“打开”切换文档。'));
  else open(files);
};
input.onfocus=()=>requestAnimationFrame(()=>paint());
input.onblur=()=>requestAnimationFrame(()=>paint());
// Keep the sink focused by pointerdown. A subsequent native mousedown
// would focus the canvas stack and swallow the first formula keystroke.
$('math').addEventListener('mousedown',event=>event.preventDefault());
$('math').addEventListener('focusout',()=>queueMicrotask(()=>{
  if(math&&!formulas.paletteOpen&&!$('math').contains(document.activeElement)){math=false;active=null;render();void native?.gate.resume();}
}));
// A native reply may replace the layout during a popup. Bind deferred
// actions to the authored selection, never to the canvas or its row index.
function captureTarget(){
  const model=m,{revision,selection}=m,view=document.body.dataset.view,field=active;
  const {anchor,head}=selection;
  return ()=>model===m&&m.revision===revision&&m.selection.anchor===anchor&&m.selection.head===head&&
    view===document.body.dataset.view&&field===active&&!isComposing()&&!document.querySelector('dialog[open]')&&
    (!embedded||readyForHost);
}
function hostCommand(key,value){
  if(isComposing()||document.querySelector('dialog[open]'))return false;
  if(key==='focus'){
    if(document.body.dataset.view==='source')cm.view.focus();
    else if(!math)focusPaper();
    return;
  }
  if(key==='graphic'){
    const current=selectedImageState();
    if(!current||current!==value?.target||sourceOnly||locked()||math)return false;
    if(value.readBitmap)return current.canCrop&&metrics.loaded(graphicNode.path);
    if(value.replace){
      if(graphicNode.tikzSource)return false;
      active=graphicNode;
      return action('replace');
    }
    const packages=value.patch?.fixed?['float']:value.patch?.wrap?['wrapfig']:
      value.patch?.captionNumbered===false?['caption']:[];
    const op=value.spacing?changeGraphicSpacing(m,value.spacing):withPackages(m,graphicEdit(m,graphicNode,value.patch),packages);
    if(!op)return false;
    if(!value.spacing&&layout.views&&Object.keys(value.patch).every(k=>['width','height','scale','keepAspect'].includes(k))){
      const image=metrics.loaded(graphicNode.path);
      if(image?.naturalWidth&&image.naturalHeight){
        op.resize={from:graphicNode.from,available:columnWidth(graphicNode),
          natural:{width:image.naturalWidth,height:image.naturalHeight}};
      }
    }
    // Keep focus in the host field for multi-digit input.
    transact(op,value.spacing?'graphic:spacing':'graphic:'+Object.keys(value.patch).join(','),false);
    active=selectedGraphic(m,inside(m.doc,m.selection.anchor).block)??null;
    paint();
    return true;
  }
  if(key==='clipboard'){
    if(math||sourceOnly||input.disabled||locked()||!['copy','cut','paste'].includes(value))return false;
    return value==='paste'?clipboardActions.paste():clipboardActions.copy(value==='cut');
  }
  if(key==='prose'){
    if(math||sourceOnly||input.disabled||locked()||!proseCommands.includes(value))return false;
    if(document.body.dataset.view==='source')mode('split');
    return runProseCommand(value,{m,layout,t,focusPaper,transact,action,protectedText});
  }
  if(embedded&&key==='find'&&(cm.view.hasFocus||document.body.dataset.view==='source'))
    return openSearchPanel(cm.view);
  if(embedded&&(key==='undo'||key==='redo')&&
      (formulas.paletteOpen||document.activeElement.matches('input,textarea:not(#input)')))return false;
  return action(key,value);
}
function closeDesktop(){
  readyForHost=false;
  themeObserver?.disconnect();
  return disconnect();
}
if(desktop){
  window.folioLoaded=true;
  zh=desktop.data.language.startsWith('zh');
  document.documentElement.lang=desktop.data.language;
  document.body.classList.add('desktop');
  $('name').readOnly=true;
}
if(embedded){
  document.body.classList.add('embedded');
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
      const {view,zoom,marks:showMarks}=data;
      if(typeof showMarks==='boolean')marks=showMarks;
      if(Number.isFinite(zoom))pages.setZoom(zoom/100);
      mode(['source','split'].includes(view)?view:'paper');
      if(view==='split')focusPaper();
      readyForHost=typeof desktop.state==='function';
    }
    desktop.ready({
      finish(){
        if(isComposing()||document.querySelector('dialog[open]'))return false;
        formulas.finish();
        return desktop.sync(m.source);
      },
      close:closeDesktop,command:hostCommand,captureTarget,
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
