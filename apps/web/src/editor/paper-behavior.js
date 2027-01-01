import {hangingIndent} from '../../latex/package-literals.mjs';
import {horizontalRule} from '../../latex/tables.mjs';
import {proseInput} from './prose-input.js';
import {mathSpan} from '../../latex/math-delimiters.mjs';
import {clipboardText, copyProtected, localSlice} from './clipboard.js';
import {documentNumbers} from '../../latex/document-numbering.mjs';
import {headingOutline} from '../../latex/heading-numbering.mjs';
import {textEnvironmentNames} from '../../latex/text-environments.mjs';
import {framedBoxAttributes} from '../../latex/framed-boxes.mjs';
import {resolveChineseProfile} from '../../latex/chinese-profile.mjs';
import {counterProfile} from '../../latex/counter-profile.mjs';
import {appendixConfiguration,isAppendixEnvironmentNode} from '../../latex/appendix-package.mjs';
import { Extension } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { NodeSelection, Plugin, TextSelection } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { closeHistory } from '@tiptap/pm/history';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { ancestorListOrdinals,listMarkerCSS,listPresentation,parseEnumitemDeclarations } from '../../latex/list-numbering.mjs';
import {clean} from '../../latex/tblr.mjs';
import { t } from '../ui/i18n.mjs';
import { generalTikzPreviewWidget, openTikzStudio, tikzStagingFromPreamble, setTikzPreamble } from '../ui/tikz-studio.js';
import { TikzEditor } from '../tikz/controllers/tikzEditor.js';
import { applyCaptionConfiguration, applySideCaptionLayout, captionMetrics, currentCaptionConfiguration, renderCaptionPreview } from './caption-preview.js';
import { sidecapConfiguration, sidecapLayout } from '../../latex/sidecap.mjs';
import { floatrowConfiguration, floatrowSidecapLayout } from '../../latex/floatrow.mjs';
import { editingCluster } from '../ui/native-edit-metrics.mjs';

function captionNameForPage(){
  const page=document.querySelector('.document-page');
  return page?.dataset.tableName||(page?.dataset.captionLanguage==='zh'?t('表','Table'):'Table');
}

function bordersSpace(from,to) {
  return from.nodeBefore?.text?.endsWith(' ') || to.nodeAfter?.text?.startsWith(' ');
}

function deleteBesideSpace(view,event,selection) {
  const backward=event.inputType==='deleteContentBackward';
  const {$from,$to,empty}=selection;
  if(!$from.sameParent($to))return false;
  let {from,to}=selection;
  const {doc}=view.state;
  if(empty){
    const text=(backward?$from.nodeBefore:$to.nodeAfter)?.text;
    if(!text)return false;
    const cluster=editingCluster(text,backward?text.length-1:0).segment;
    if(backward)from-=cluster.length;
    else to+=cluster.length;
    if(!cluster.includes(' ') && !bordersSpace(doc.resolve(from),doc.resolve(to)))return false;
  } else if(!bordersSpace($from,$to))return false;
  event.preventDefault();
  const tr=view.state.tr.delete(from,to).scrollIntoView();
  const marks=doc.resolve(from).marksAcross(doc.resolve(to));
  if(marks)tr.ensureMarks(marks);
  view.dispatch(tr);
  return true;
}

// One caption widget instance per semantic key. The DOM is created once and
// only its text/number/data attributes are updated; async measurement is
// epoch-guarded so stale frames cannot touch a replaced widget.
function createCaptionWidget(caption,number,placement,preamble='') {
  const element=document.createElement('div');
  element.className='table-caption-widget';
  element.dataset.captionNumbered='true';
  const label=document.createElement('span');
  label.className='table-caption-label';
  const text=document.createElement('span');
  text.className='table-caption-text';
  element.append(label,text);
  let frame=0,epoch=0,currentCaption='',sidecapAttrs=null,naturalWidth=0,renderedSidecap=false,sidecapWrapper=null,relayout=null;
  const layoutScale=element=>{
    const editor=element?.closest?.('.ProseMirror');
    if(!editor)return 1;
    const rect=editor.getBoundingClientRect().width;
    return rect>0&&editor.clientWidth>0?rect/editor.clientWidth:1;
  };
  const clearTableSidecap=()=>{
    applySideCaptionLayout(element,element,null,{mode:'table',reset:true});
    const wrapper=sidecapWrapper;
    if(wrapper){
      for(const name of ['width','max-width','display','vertical-align','margin-inline','margin-inline-start','margin-inline-end'])
        wrapper.style.removeProperty(name);
      const table=wrapper.querySelector?.(':scope > table');
      if(table)table.style.removeProperty('margin-inline');
    }
    sidecapWrapper=null;
    renderedSidecap=false;
  };
  const applyTableSidecap=()=>{
    const wrapper=element.nextElementSibling?.matches?.('.tableWrapper')?element.nextElementSibling:
      element.nextElementSibling?.querySelector?.('.tableWrapper');
    if(!sidecapAttrs||!wrapper){
      if(renderedSidecap||sidecapWrapper)clearTableSidecap();
      return;
    }
    sidecapWrapper=wrapper;
    const page=element.closest?.('.document-page');
    const pageStyle=page?getComputedStyle(page):getComputedStyle(document.documentElement);
    const readPx=name=>{
      const value=pageStyle.getPropertyValue(name).trim();
      const number=Number.parseFloat(value);
      return Number.isFinite(number)?number:null;
    };
    const scale=layoutScale(wrapper)||1;
    const editor=element.closest('.ProseMirror');
    const editorWidth=editor?editor.clientWidth/scale:0;
    const textWidth=readPx('--tex-text-width')??editorWidth;
    const columnWidth=readPx('--tex-column-width')??editorWidth;
    const marginparWidth=readPx('--tex-marginpar-width')??0;
    const marginparSep=readPx('--tex-marginpar-sep')??0;
    if(!naturalWidth){
      wrapper.style.removeProperty('width');
      wrapper.style.removeProperty('max-width');
      naturalWidth=wrapper.getBoundingClientRect().width/scale;
    }
    const parity=(getComputedStyle(element).getPropertyValue('--sidecap-page-parity')||'').trim();
    const oddPage=parity?parity==='odd':true;
    const floatrow=sidecapAttrs.sidecapProvider==='floatrow'?floatrowConfiguration(preamble):null;
    const layout=floatrow
      ?floatrowSidecapLayout(floatrow,{
        twoside:page?.dataset.twoside==='true',oddPage,
        textWidth,columnWidth,marginparWidth,marginparSep,
        objectWidth:naturalWidth,relWidth:sidecapAttrs.sidecapRelWidth,
        em:(Number.parseFloat(pageStyle.fontSize)||16)/scale,
        columnsep:readPx('--tex-columnsep')??(Number.parseFloat(pageStyle.fontSize)||16)/scale,
      })
      :sidecapLayout(sidecapConfiguration(preamble),{
        twoside:page?.dataset.twoside==='true',oddPage,
        starred:String(sidecapAttrs.sidecapEnvironment??'').endsWith('*'),
        twocolumn:editor?getComputedStyle(editor).columnGap!==''&&getComputedStyle(editor).columnGap!=='normal':false,
        textWidth,columnWidth,marginparWidth,marginparSep,
        objectWidth:naturalWidth,relWidth:sidecapAttrs.sidecapRelWidth,
      });
    applySideCaptionLayout(element,element,layout,{mode:'table'});
    element.dataset.sidecapVpos=floatrow?layout.vertical:sidecapAttrs.sidecapVpos??'t';
    element.dataset.sidecapProvider=sidecapAttrs.sidecapProvider??'sidecap';
    wrapper.style.width=layout.bodyWidth+'px';
    wrapper.style.maxWidth='none';
    wrapper.style.display='inline-block';
    wrapper.style.verticalAlign='top';
    const table=wrapper.querySelector(':scope > table');
    if(table)table.style.marginInline=layout.bodyJustification==='centering'?'auto':'';
    renderedSidecap=true;
  };
  // Measurements coalesce into one frame instead of cancelling each other:
  // the pagination pipeline can call update() on consecutive frames, and a
  // pending frame already reads the latest rendered caption.
  const measure=()=>{
    if(frame)return;
    const token=epoch;
    frame=requestAnimationFrame(()=>{
      frame=0;
      if(!element.isConnected||token!==epoch)return;
      const config=currentCaptionConfiguration();
      const labelWidth=label.getBoundingClientRect().width;
      const gap=(Number.parseFloat(getComputedStyle(label).marginRight)||0)+
        (Number.parseFloat(getComputedStyle(element).columnGap)||0);
      const {lines,width}=captionMetrics(text);
      const single=config?.singlelinecheck!==false &&
        (!currentCaption||(lines<=1&&labelWidth+gap+width<=element.clientWidth+0.5));
      const next=single?'single':'multi';
      if(element.dataset.captionStyle!==next)element.dataset.captionStyle=next;
      if(config?.format==='hang'&&!single&&element.dataset.captionLabelsep!=='newline'){
        const hang=labelWidth+gap;
        element.style.paddingLeft=hang+'px';
        element.style.textIndent=(-hang)+'px';
      }else{
        element.style.removeProperty('padding-left');
        element.style.removeProperty('text-indent');
      }
      applyTableSidecap();
      if(document.fonts?.status==='loading')document.fonts.ready.then(()=>{if(token===epoch&&element.isConnected)measure();});
    });
  };
  const update=(nextCaption,nextNumber,nextPlacement,nextPosition,nextAttrs)=>{
    const numberText=nextNumber==null?'':String(nextNumber);
    element.dataset.placement=nextPlacement??'';
    element.dataset.captionPosition=nextPosition??'below';
    if(numberText)label.dataset.captionValue=numberText;else delete label.dataset.captionValue;
    label.dataset.captionName=captionNameForPage();
    const nextSidecap=nextAttrs?.sidecap?nextAttrs:null;
    if(nextSidecap!==sidecapAttrs){
      sidecapAttrs=nextSidecap;
      naturalWidth=0;
    }
    if(currentCaption!==nextCaption)renderCaptionPreview(text,nextCaption,{kind:'table'});
    currentCaption=nextCaption;
    applyCaptionConfiguration(element,currentCaptionConfiguration(),{kind:'table'});
    measure();
  };
  update(caption,number,placement);
  const observer=new ResizeObserver(()=>measure());
  observer.observe(element);
  return {
    dom:element,
    update,
    destroy(){
      observer.disconnect();
      window.removeEventListener('lineae-layout',relayout);
      if(sidecapWrapper)clearTableSidecap();
      if(frame)cancelAnimationFrame(frame);
      frame=0;epoch++;
      // A destroyed widget can still be rendered by a ProseMirror state that
      // reused it; finish the measurement so the displayed caption is styled.
      if(element.isConnected)measure();
    },
  };
}

function createAlgorithmCaptionWidget(name='Algorithm'){
  const element=document.createElement('span');
  element.className='document-caption-label algorithm-caption-label';
  element.dataset.captionName=name;
  element.style.marginRight='.5em';
  let currentName=name,currentNumber='';
  const update=(number,nextName=name)=>{
    currentNumber=number==null?'':String(number);
    currentName=nextName||'Algorithm';
    element.dataset.captionName=currentName;
    element.dataset.captionValue=currentNumber;
    element.textContent=currentNumber?`${currentName} ${currentNumber}:`:`${currentName}:`;
  };
  update('');
  return {dom:element,update,destroy(){}};
}

function algorithmLineWidget(className,text){
  const element=document.createElement('span');
  element.className=className;
  element.contentEditable='false';
  element.textContent=text;
  return element;
}

// Rebuilds the caption decoration set from the current doc while reusing the
// stable-key widget DOM. Only the decoration position is recomputed; the
// cached widget decides internally whether its text/number must be updated.
function captionState(doc,widgets){
  const decorations=[],seen=new Map(),used=new Set();
  const preamble=doc.attrs?.layoutPreamble??'';
  const numbers=documentNumbers(doc).objects;
  doc.descendants((node,position,parent)=>{
    if(node.type.name==='paragraph'&&node.attrs?.algorithmLine){
      const line=node.attrs.algorithmLine;
      const offsets=[0];
      let total=0;
      if(node.content?.forEach)node.content.forEach(child=>{
        total+=child.nodeSize;
        offsets.push(total);
      });
      const offsetAt=index=>offsets[Math.min(Math.max(0,index),offsets.length-1)]??total;
      const marker=document.createElement('span');
      marker.className='algorithm-line-marker';
      marker.contentEditable='false';
      if(line.showNumber&&line.number!=null)
        marker.append(algorithmLineWidget('algorithm-line-number',
          parent?.attrs?.algorithm2eSource?String(line.number):String(line.number)+':'));
      if(line.prefix)
        marker.append(algorithmLineWidget(line.prefixStyle==='comment'?'algorithm-line-comment-prefix':'algorithm-line-keyword',line.prefix));
      if(marker.childNodes.length)
        decorations.push(Decoration.widget(position+1,()=>marker,{side:-1}));
      for(const insert of line.inserts??[]){
        if(!insert?.text)continue;
        const widget=algorithmLineWidget('algorithm-line-keyword',insert.text);
        decorations.push(Decoration.widget(position+1+offsetAt(insert.nodeIndex),
          ()=>widget,{side:-1}));
      }
      for(const index of line.commentIndexes??[]){
        const widget=algorithmLineWidget('algorithm-line-comment-marker','\u25b7 ');
        decorations.push(Decoration.widget(position+1+offsetAt(index),()=>widget,{side:-1}));
      }
      if(line.suffix){
        const widget=algorithmLineWidget('algorithm-line-comment-suffix',line.suffix);
        decorations.push(Decoration.widget(position+1+total,()=>widget,{side:1}));
      }
      return false;
    }
    if(node.type.name==='blockquote'&&String(node.attrs.latexEnvironment??'').startsWith('algorithm')){
      let captionOffset=null;
      node.forEach((child,offset)=>{
        if(captionOffset===null&&child.type.name==='paragraph'&&child.attrs.algorithmCaption)captionOffset=offset;
      });
      if(captionOffset===null)return;
      const number=numbers.get(position)?.number;
      const numberText=number==null?'':String(number);
      const identity=numberText?`numbered:${numberText}`:'unnumbered';
      const base=`algorithm-caption:${identity}`;
      const occurrence=seen.get(base)||0;seen.set(base,occurrence+1);
      const key=`${base}:${occurrence}`;used.add(key);
      let widget=widgets.get(key);
      if(!widget){widget=createAlgorithmCaptionWidget(node.attrs.captionName??'Algorithm');widgets.set(key,widget);}
      widget.update(numberText,node.attrs.captionName??'Algorithm');
      decorations.push(Decoration.widget(position+1+captionOffset+1,widget.dom,{side:-1}));
      return;
    }
    if(node.type.name!=='table'||!(node.attrs.captionEnabled||node.attrs.caption))return;
    const number=numbers.get(position)?.number;
    const numberText=number==null?'':String(number);
    if(node.attrs.longtable){
      const tableName=resolveChineseProfile({preamble}).names.tablename;
      if(numberText)node.forEach((row,offset)=>{
        if(!row.attrs.longtableRow?.caption)return;
        decorations.push(Decoration.widget(position+offset+4,()=>{
          const label=document.createElement('span');
          label.className='table-caption-label';
          label.textContent=tableName+'\u00a0'+numberText+': ';
          return label;
        },{side:-1,key:'longtable-caption-'+numberText}));
      });
      return;
    }
    const captionText=node.attrs.caption??'';
    // The key is semantic and stable across content/language changes: table
    // number, or an occurrence index for repeated unnumbered tables.
    const identity=numberText?`numbered:${numberText}`:'unnumbered';
    const base=`table-caption:${identity}`;
    const occurrence=seen.get(base)||0;seen.set(base,occurrence+1);
    const key=`${base}:${occurrence}`;used.add(key);
    let widget=widgets.get(key);
    if(!widget){widget=createCaptionWidget(captionText,numberText,node.attrs.placement,node.attrs.captionPosition,preamble);widgets.set(key,widget);}
    widget.update(captionText,numberText,node.attrs.placement,node.attrs.captionPosition,node.attrs);
    // A rebuilt widget cache must replace the old DOM even when its table number matches.
    decorations.push(Decoration.widget(position,widget.dom,{side:-1}));
  });
  for(const [key,widget] of widgets)if(!used.has(key)){widget.destroy();widgets.delete(key);}
  return {set:decorations.length?DecorationSet.create(doc,decorations):null};
}

const tableRulePattern=/^\\(?:toprule|midrule|bottomrule|hline|cmidrule)/;
function tableRowEntries(view,position){
  const table=view.state.doc.nodeAt(position),rows=[];
  let offset=1;
  table?.forEach(row=>{rows.push({node:row,pos:position+offset});offset+=row.nodeSize;});
  return rows;
}
function tableCellEntries(row){
  const cells=[];let offset=1;
  row.node.forEach(cell=>{cells.push({node:cell,pos:row.pos+offset});offset+=cell.nodeSize;});
  return cells;
}
function skipColumnGroup(columns,start){
  let depth=0;
  for(let index=start;index<columns.length;index++){
    if(columns[index]==='\\'){index++;continue;}
    if(columns[index]==='{')depth++;
    else if(columns[index]==='}'&&--depth===0)return index+1;
  }
  return columns.length;
}
export function columnBoundaries(columns){
  const boundaries=[];let depth=0,rules=0,pending=null,index=0,i=0;
  while(i<columns.length){
    const char=columns[i];
    if(char==='\\'){i+=2;continue;}
    if(char==='{'){depth++;i++;continue;}
    if(char==='}'){depth--;i++;continue;}
    if(depth>0){i++;continue;}
    if(char==='|'){rules++;i++;continue;}
    if(('@!<>'.includes(char))&&columns[i+1]==='{'){if(pending===null)pending=i;i=skipColumnGroup(columns,i+1);continue;}
    if(char==='*'&&columns[i+1]==='{'){if(pending===null)pending=i;boundaries.push({position:pending,rules,index});rules=0;pending=null;index++;i=skipColumnGroup(columns,i+1);if(columns[i]==='{')i=skipColumnGroup(columns,i);continue;}
    boundaries.push({position:pending??i,rules,index});rules=0;pending=null;index++;
    if('pmb'.includes(char)&&columns[i+1]==='{')i=skipColumnGroup(columns,i+1);
    else i++;
  }
  boundaries.push({position:columns.length,rules,index});
  return boundaries;
}
function hasLineRule(rules){
  return rules.some(rule=>tableRulePattern.test(String(rule)));
}
function ruleForBoundary(boundary,count){
  return boundary===0?'\\toprule':boundary===count?'\\bottomrule':'\\midrule';
}
export function setColumnRule(columns,boundary,on){
  const entry=columnBoundaries(columns)[boundary];
  if(!entry)return columns;
  if(on)return entry.rules>0?columns:columns.slice(0,entry.position)+'|'+columns.slice(entry.position);
  return columns.slice(0,entry.position).replace(/\|+\s*$/,'')+columns.slice(entry.position);
}
function effectiveHorizontalRules(table,rows){
  const result=rows.map(row=>[...(row.node.attrs.rules??[])]);
  result.push([...(table.attrs.trailingRules??[])]);
  const add=(index,rule)=>{if(!hasLineRule(result[index]))result[index].push(rule);};
  const attrs=table.attrs;
  if(attrs.topRule)add(0,'\\toprule');
  if(attrs.bottomRule)add(result.length-1,'\\bottomrule');
  if(attrs.midRuleMode==='all')for(let index=1;index<result.length-1;index++)add(index,'\\midrule');
  if(attrs.midRuleMode==='first'&&result.length>2)add(1,'\\midrule');
  if(attrs.borderMode==='grid'||attrs.borderMode==='horizontal'){
    add(0,'\\toprule');add(result.length-1,'\\bottomrule');
    for(let index=1;index<result.length-1;index++)add(index,'\\midrule');
  }else if(attrs.borderMode==='outer'){
    add(0,'\\toprule');add(result.length-1,'\\bottomrule');
  }
  if(attrs.horizontalRuleMode!=='explicit'&&attrs.booktabs&&!attrs.borderMode&&
      !attrs.topRule&&!attrs.bottomRule&&attrs.midRuleMode==='none'){
    const stored=result.some(hasLineRule);
    if(!stored){
      add(0,'\\toprule');add(result.length-1,'\\bottomrule');
      if(result.length>2)add(1,'\\midrule');
    }
  }
  return result;
}
function effectiveVerticalRules(table,rows){
  const columns=table.attrs.columns||'l'.repeat(rows[0]?.node.childCount??1);
  const boundaries=columnBoundaries(columns);
  const rules=boundaries.map(entry=>entry.rules>0);
  if(table.attrs.leftRule)rules[0]=true;
  if(table.attrs.rightRule)rules[rules.length-1]=true;
  if(table.attrs.middleVerticalRule)for(let index=1;index<rules.length-1;index++)rules[index]=true;
  if(table.attrs.borderMode==='grid'||table.attrs.borderMode==='outer'){
    rules[0]=true;rules[rules.length-1]=true;
    if(table.attrs.borderMode==='grid')for(let index=1;index<rules.length-1;index++)rules[index]=true;
  }
  return {columns,boundaries,rules};
}
function applyVerticalCells(tr,rows,rules){
  const count=rules.length-1;
  for(const row of rows){
    let column=0;
    for(const cell of tableCellEntries(row)){
      const start=column,span=cell.node.attrs.colspan??1,end=start+span;
      column=end;
      const attrs={...cell.node.attrs};
      if(rules[start])attrs.ruleLeft=true;else delete attrs.ruleLeft;
      if(end===count&&rules[count])attrs.ruleRight=true;else delete attrs.ruleRight;
      tr=tr.setNodeMarkup(cell.pos,undefined,attrs);
    }
  }
  return tr;
}
function updateColumnLayout(table,columns,attrs){
  try {
    const layout=JSON.parse(table.attrs.columnLayout||'[]');
    if(!Array.isArray(layout))return;
    const boundaries=columnBoundaries(columns);
    if(layout.length!==boundaries.length)return;
    attrs.columnLayout=JSON.stringify(boundaries.map((entry,index)=>({...layout[index],rules:entry.rules})));
  } catch {}
}
function toggleHorizontalRule(view,position,boundary){
  const table=view.state.doc.nodeAt(position);
  if(table?.type.name!=='table')return;
  const rows=tableRowEntries(view,position),count=rows.length;
  const horizontal=effectiveHorizontalRules(table,rows),current=horizontal[boundary]??[];
  horizontal[boundary]=hasLineRule(current)
    ? current.filter(rule=>!tableRulePattern.test(String(rule)))
    : [...current,ruleForBoundary(boundary,count)];
  const base=rows.map(row=>[...(row.node.attrs.rules??[])]);
  base.push([...(table.attrs.trailingRules??[])]);
  const materialize=horizontal.some((rules,index)=>rules.some(rule=>!base[index].includes(rule)));
  const attrs={...table.attrs,horizontalRuleMode:'explicit',booktabs:true,topRule:false,bottomRule:false,midRuleMode:'none',borderMode:null};
  let tr=view.state.tr;
  if(materialize){
    rows.forEach((row,index)=>tr=tr.setNodeMarkup(row.pos,undefined,{...row.node.attrs,rules:horizontal[index]}));
    attrs.trailingRules=horizontal[count];
  }else if(boundary<count){
    tr=tr.setNodeMarkup(rows[boundary].pos,undefined,{...rows[boundary].node.attrs,rules:horizontal[boundary]});
  }else{
    attrs.trailingRules=horizontal[count];
  }
  if(table.attrs.borderMode==='grid'||table.attrs.borderMode==='outer'){
    const vertical=effectiveVerticalRules(table,rows);
    let columns=vertical.columns;
    vertical.rules.forEach((on,index)=>{columns=setColumnRule(columns,index,on);});
    tr=applyVerticalCells(tr,rows,vertical.rules);
    attrs.columns=columns;attrs.columnRules=vertical.rules.some(Boolean);
    attrs.leftRule=false;attrs.rightRule=false;attrs.middleVerticalRule=false;
    updateColumnLayout(table,columns,attrs);
  }
  tr.setNodeMarkup(position,undefined,attrs);
  view.dispatch(tr);
}
function toggleVerticalRule(view,position,boundary){
  const table=view.state.doc.nodeAt(position);
  if(table?.type.name!=='table')return;
  const rows=tableRowEntries(view,position);
  const vertical=effectiveVerticalRules(table,rows);
  vertical.rules[boundary]=!vertical.rules[boundary];
  let columns=vertical.columns;
  vertical.rules.forEach((on,index)=>{columns=setColumnRule(columns,index,on);});
  const base=columnBoundaries(table.attrs.columns||'l'.repeat(rows[0]?.node.childCount??1)).map(entry=>entry.rules>0);
  const materialize=vertical.rules.some((on,index)=>on&&!base[index]);
  const attrs={...table.attrs,columns,columnRules:vertical.rules.some(Boolean),leftRule:false,rightRule:false,middleVerticalRule:false};
  let tr=view.state.tr;
  if(materialize){
    tr=applyVerticalCells(tr,rows,vertical.rules);
  }else{
    for(const row of rows){
      let column=0;
      for(const cell of tableCellEntries(row)){
        const start=column,span=cell.node.attrs.colspan??1,end=start+span;
        column=end;
        const key=boundary===vertical.rules.length-1&&end===vertical.rules.length-1?'ruleRight':boundary===start?'ruleLeft':null;
        if(!key)continue;
        const cellAttrs={...cell.node.attrs};
        if(vertical.rules[boundary])cellAttrs[key]=true;else delete cellAttrs[key];
        tr=tr.setNodeMarkup(cell.pos,undefined,cellAttrs);
      }
    }
  }
  if(table.attrs.borderMode){
    const horizontal=effectiveHorizontalRules(table,rows);
    rows.forEach((row,index)=>tr=tr.setNodeMarkup(row.pos,undefined,{...row.node.attrs,rules:horizontal[index]}));
    attrs.trailingRules=horizontal[rows.length];
    attrs.horizontalRuleMode='explicit';attrs.booktabs=true;attrs.topRule=false;attrs.bottomRule=false;attrs.midRuleMode='none';
  }
  attrs.borderMode=null;
  updateColumnLayout(table,columns,attrs);
  tr.setNodeMarkup(position,undefined,attrs);
  view.dispatch(tr);
}
function tableLineControlsPlugin() {
  let overlay=null,current=null,position=null,hideTimer=0;
  function hide(){clearTimeout(hideTimer);hideTimer=0;overlay?.remove();overlay=null;current=null;position=null;}
  function scheduleHide(){clearTimeout(hideTimer);hideTimer=setTimeout(hide,260);}
  function keepVisible(){clearTimeout(hideTimer);hideTimer=0;}
  function show(view,table){
    hide();
    let pos=view.posAtDOM(table,0);
    let node=view.state.doc.nodeAt(pos);
    if(node?.type.name!=='table'){pos=Math.max(0,pos-1);node=view.state.doc.nodeAt(pos);}
    if(node?.type.name!=='table')return;
    current=table;position=pos;
    const element=document.createElement('div');
    element.className='table-line-controls';
    const bounds=table.getBoundingClientRect();
    element.style.left=bounds.left+'px';element.style.top=bounds.top+'px';element.style.width=bounds.width+'px';element.style.height=bounds.height+'px';
    const rows=[...table.querySelectorAll('tr')];
    const rowBoundaries=rows.map(row=>row.getBoundingClientRect().top);
    rowBoundaries.push(rows.at(-1)?.getBoundingClientRect().bottom??bounds.bottom);
    const tableNode=view.state.doc.nodeAt(position);
    const rowEntries=tableRowEntries(view,position);
    const horizontal=effectiveHorizontalRules(tableNode,rowEntries);
    const vertical=effectiveVerticalRules(tableNode,rowEntries);
    for(let index=0;index<rowBoundaries.length;index++){
      const active=hasLineRule(horizontal[index]??[]);
      const button=document.createElement('button');
      button.type='button';button.className='table-line-toggle table-line-horizontal';button.textContent=active?'-':'+';
      button.title=t(active?'隐藏该横向分割线':'显示该横向分割线',active?'Hide this horizontal rule':'Show this horizontal rule');
      button.style.left=(bounds.width+5)+'px';
      button.style.top=( rowBoundaries[index]-bounds.top-7.5)+'px';
      button.addEventListener('mousedown',event=>event.preventDefault());
      button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();toggleHorizontalRule(view,position,index);hide();});
      element.append(button);
    }
    const cells=[...rows[0]?.children??[]];
    const columnBoundariesX=[];
    cells.forEach((cell,index)=>{const rect=cell.getBoundingClientRect();if(index===0)columnBoundariesX.push(rect.left);columnBoundariesX.push(rect.right);});
    for(let index=0;index<columnBoundariesX.length;index++){
      const active=Boolean(vertical.rules[index]);
      const button=document.createElement('button');
      button.type='button';button.className='table-line-toggle table-line-vertical';button.textContent=active?'-':'+';
      button.title=t(active?'隐藏该纵向分割线':'显示该纵向分割线',active?'Hide this vertical rule':'Show this vertical rule');
      button.style.left=(columnBoundariesX[index]-bounds.left-7.5)+'px';
      button.style.top=(bounds.height+5)+'px';
      button.addEventListener('mousedown',event=>event.preventDefault());
      button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();toggleVerticalRule(view,position,index);hide();});
      element.append(button);
    }
    document.body.append(element);overlay=element;
    element.addEventListener('mouseenter',keepVisible);
    element.addEventListener('mouseleave',scheduleHide);
  }
  return new Plugin({props:{handleDOMEvents:{
    mouseover(view,event){const table=event.target.closest?.('table');if(!table||table.closest('.ProseMirror')!==view.dom)return false;if(current===table){keepVisible();return false;}show(view,table);return false;},
    mouseout(view,event){if(!current)return false;if(current.contains(event.relatedTarget)||overlay?.contains(event.relatedTarget)){keepVisible();return false;}scheduleHide();return false;},
  }}});
}
let paperEditor = null;

function replaceTikzCode(editor, position, body) {
  if (!editor) return;
  const node = editor.state.doc.nodeAt(position);
  if (node?.type.name !== 'codeBlock') return;
  const text = body.trim();
  const transaction = editor.state.tr.replaceWith(position + 1, position + node.nodeSize - 1, editor.state.schema.text(text));
  editor.view.dispatch(transaction);
}

function tikzBackspaceSelectionPlugin() {
  const isTikz = node => node?.type.name === 'codeBlock' &&
    ['tikz-general', 'tikz', 'circuitikz'].includes(node.attrs.language);
  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (event.key !== 'Backspace' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
        const selection = view.state.selection;
        if (!selection.empty) return false;
        const {$from} = selection;
        let position = null;
        if (isTikz($from.parent) &&
            ($from.parentOffset === 0 || $from.parentOffset === $from.parent.content.size)) {
          position = $from.before();
        } else if ($from.parentOffset === 0) {
          const blockStart = $from.before();
          const previous = $from.doc.resolve(blockStart).nodeBefore;
          if (isTikz(previous)) position = blockStart - previous.nodeSize;
        }
        if (position === null) return false;
        event.preventDefault();
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)).scrollIntoView());
        return true;
      },
    },
  });
}

function paperFormatting(editor = null) {
  paperEditor = editor;
  let session = null;
  let composing = false;
  let preeditDOM = null;
  let headingInput = null;
  let macBackslash=null;
  function compositionAnchor(view) {
    const { selection } = view.state;
    if (!(selection instanceof TextSelection) || !selection.empty) return null;
    const native = view.dom.ownerDocument.getSelection();
    const position = native?.isCollapsed && view.dom.contains(native.anchorNode)
      ? view.posAtDOM(native.anchorNode, native.anchorOffset)
      : selection.from;
    if (position < 0 || position > view.state.doc.content.size) return null;
    const boundary = view.state.doc.resolve(position);
    return !boundary.textOffset && boundary.nodeBefore?.type.name === 'math' ? position : null;
  }

  function holdPreeditDOM(view) {
    // A browser can create a new text node after the math atom for the first
    // syllable. If ProseMirror reparses the paragraph before the next syllable,
    // the IME can lose that node. Give the native input session exclusive
    // ownership of the DOM until it commits, then replay its mutation records.
    const records = [];
    const observer = new MutationObserver(changes => records.push(...changes));
    view.domObserver.stop();
    observer.observe(view.dom, {subtree:true, childList:true, characterData:true, characterDataOldValue:true});
    preeditDOM = {observer, records};
  }

  function releasePreeditDOM(view) {
    if (!preeditDOM) return;
    const {observer, records} = preeditDOM;
    preeditDOM = null;
    records.push(...observer.takeRecords());
    observer.disconnect();
    if (view.isDestroyed) return;
    view.domObserver.start();
    view.domObserver.queue.push(...records);
    view.domObserver.flush();
  }

  function recoverCommit(view, committed) {
    const pending=session;
    if (!pending?.preedit || typeof committed!=='string' || !/\p{Script=Han}/u.test(committed)) return;
    queueMicrotask(()=>{
      if (composing || preeditDOM || session!==pending || view.isDestroyed || !view.hasFocus()) return;
      view.domObserver.flush();
      const {doc}=view.state, {from,preedit}=pending;
      const end=from+preedit.length+committed.length;
      if(from>doc.content.size || doc.resolve(from).nodeBefore?.type.name!=='math') {
        session=null;
        return;
      }
      if(end>doc.content.size || doc.textBetween(from,end,'\0','\0')!==preedit+committed) {
        if (doc.textBetween(from,Math.min(from+committed.length,doc.content.size),'\0','\0')===committed) session=null;
        return;
      }
      session=null;
      const tr=view.state.tr.delete(from,from+preedit.length);
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc,from+committed.length)));
    });
  }
  function finishComposition(view, committed) {
    const heading=headingInput;
    headingInput=null;
    composing = false;
    queueMicrotask(() => {
      if (composing || view.isDestroyed) return;
      releasePreeditDOM(view);
      const tr=view.state.tr.setMeta(plugin, true);
      // A WebView can collapse the selection to the start when replacing
      // the heading preedit. Only repair a proven insertion in the same title.
      if(heading && committed && view.hasFocus() && tr.selection.empty && tr.selection.head===heading.start){
        const {node,offset,start}=heading,current=tr.selection.$head.parent;
        const end=offset+committed.length;
        if(current.sameMarkup(node) && current.content.size===node.content.size+committed.length &&
           current.content.cut(0,offset).eq(node.content.cut(0,offset)) &&
           current.content.cut(end).eq(node.content.cut(offset)) && current.textBetween(offset,end)===committed){
          tr.setSelection(TextSelection.create(tr.doc,start+end));
        }
      }
      view.dispatch(tr);
    });
  }
  const plugin = new Plugin({
    view: () => ({ destroy() {
      preeditDOM?.observer.disconnect();
      preeditDOM = null;
    } }),
    state: {
      init: (_, state) => formattingMarks(state.doc, state.doc.attrs.layoutPreamble || ''),
      apply(transaction, previous) {
        // Preserve the browser's text node and its neighbors during preedit.
        if (composing) return transaction.docChanged ? previous.map(transaction.mapping, transaction.doc) : previous;
        return transaction.docChanged || transaction.getMeta(plugin) ? formattingMarks(transaction.doc, transaction.doc.attrs.layoutPreamble || '') : previous;
      },
    },
    props:{
      decorations(state) { return plugin.getState(state); },
      handleDOMEvents:{
        compositionstart(view, event) {
          if (event.target !== view.dom) return false;
          composing = true;
          const {empty,$from}=view.state.selection;
          headingInput=empty && $from.parent.type.name==='heading'
            ? {start:$from.start(),offset:$from.parentOffset,node:$from.parent} : null;
          const from = compositionAnchor(view);
          if (from !== null && !preeditDOM) {
            session = {from, preedit:''};
            // Ask ProseMirror for its native cursor wrapper once, before its
            // compositionstart handler runs. No selection transaction during
            // preedit should create another wrapper.
            if (!view.composing && !view.state.storedMarks) {
              view.dispatch(view.state.tr.setStoredMarks(view.state.selection.$from.marks()));
            }
          }
          else if (session && view.state.selection.from !== session.from + session.preedit.length) session=null;
          return false;
        },
        paste(view,event) {
          // A paste can arrive before selectionchange (including via the
          // context menu). Read the live range before PM parses the slice.
          if(event.target===view.dom && view.editable && view.hasFocus() &&
              !composing && !view.composing && view.state.selection instanceof TextSelection){
            view.domObserver.forceFlush();
            view.domObserver.flush();
          }
          return false;
        },
        beforeinput(view,event) {
          if(event.target!==view.dom)return false;
          if (composing && session && !preeditDOM && event.inputType==='insertCompositionText') holdPreeditDOM(view);
          // A single Mac punctuation stroke may deliver both a composition
          // commit and a plain insertion. Never coalesce distinct keystrokes,
          // pasted text, or an IME's live candidate range.
          const comma=macBackslash && event.inputType==='insertText' && !event.isComposing && /^、+$/.test(event.data);
          if(comma && macBackslash.committed && event.cancelable){event.preventDefault();return true;}
          if(!view.editable || composing || view.composing || event.isComposing || !event.cancelable)return false;
          const deleting=event.inputType==='deleteContentBackward' || event.inputType==='deleteContentForward';
          const typing=event.inputType==='insertText' && event.data && !/[\r\n]/.test(event.data);
          if(!deleting && !typing)return false;
          // The browser can move the caret before ProseMirror receives
          // selectionchange, such as pressing End just before insertText.
          view.domObserver.forceFlush();
          view.domObserver.flush();
          const selection=view.state.selection;
          if(!(selection instanceof TextSelection))return false;
          if(deleting)return deleteBesideSpace(view,event,selection);
          const {empty,from,to,$from,$to}=selection;
          // Native editing can rebalance U+0020 to U+00A0 or remove it in a
          // collapsing paragraph. Keep the input and adjacent spaces in the model.
          const touchesSpace=event.data.includes(' ') || bordersSpace($from,$to);
          // Diffing the DOM after native input can assign the first text to
          // the preceding empty paragraph. Use the model's insertion point
          // when this boundary receives plain text.
          const nativeGap=empty && $from.depth && $from.parent.type.name==='paragraph' && !$from.parent.content.size &&
            document.body.classList.contains('native-tex-rich-edit') &&
            ($from.parent.attrs.blankLine || $from.node(-1).maybeChild($from.index(-1)-1)?.attrs.blankLine);
          if(!touchesSpace && !nativeGap && !comma)return false;
          if(comma)macBackslash.committed=true;
          const text=comma?'、':event.data;
          event.preventDefault();
          const insert=()=>view.state.tr.insertText(text,from,to).scrollIntoView();
          if(!view.someProp('handleTextInput',handler=>handler(view,from,to,text,insert))){
            let tr;
            if(text.includes(' ') && $from.sameParent($to) &&
               ['paragraph','heading'].includes($from.parent.type.name) &&
               !(view.state.storedMarks??$from.marks()).some(mark=>mark.type.name==='code')){
              const marks=view.state.storedMarks??$from.marks();
              tr=view.state.tr.replaceWith(from,to,proseInput(view.state.schema,text,marks)).scrollIntoView();
            }else tr=insert();
            view.dispatch(tr);
          }
          return true;
        },
        compositionupdate(_view,event) {
          if(session && event.data && !/\p{Script=Han}/u.test(event.data)) {
            session.preedit=event.data;
          }
          return false;
        },
        input(view,event) {
          recoverCommit(view,event.data);
          return false;
        },
        compositionend(view,event) {
          if (event.target !== view.dom) return false;
          if(macBackslash && event.data==='、')macBackslash.committed=true;
          finishComposition(view,event.data);
          recoverCommit(view,event.data);
          return false;
        },
        pointerdown() {macBackslash=null;headingInput=null;session=null;return false;},
        blur(view) {
          macBackslash=null;
          session=null;
          if (composing) finishComposition(view);
          return false;
        },
        keyup(_view,event) {
          if(event.code!=='Backslash')macBackslash=null;
          return false;
        },
        keydown(_view,event) {
          macBackslash=event.code==='Backslash' && !event.metaKey && !event.ctrlKey && !event.altKey &&
            document.documentElement.hasAttribute('data-mac-controls') ? {committed:false} : null;
          if (!event.isComposing && event.keyCode!==229 &&
              /^(?:Arrow(?:Left|Right|Up|Down)|Home|End|PageUp|PageDown|Tab|Escape)$/.test(event.key)) session=null;
          return false;
        },
      },
    },
  });
  return plugin;
}

function namedEnvironments(doc) {
  const chinese = resolveChineseProfile({ preamble: doc.attrs?.layoutPreamble ?? '' });
  const numbers = documentNumbers(doc).objects;
  const decorations = [];
  doc.descendants((node, position) => {
    if(node.type.name==='paragraph'&&node.firstChild?.type.name==='rawInline'){
      const indent=hangingIndent(node.firstChild.attrs.source);
      if(indent){
        // The inline view verifies package ownership. Keep paragraph geometry
        // and its leading marker together when typing moves the declaration.
        decorations.push(Decoration.node(position,position+node.nodeSize,{style:'--hang-indent:'+indent}));
        decorations.push(Decoration.node(position+1,position+1+node.firstChild.nodeSize,
          {'data-leading-hang':''}));
      }
    }
    // Head text, fonts and QED follow the declaration and the current number,
    // so they ride on decorations: an imperative DOM write is wiped whenever
    // pagination redraws a block to apply its line breaks.
    if (node.type.name === 'theoremBlock' || node.type.name === 'theoremReplay') {
      const item = numbers.get(position);
      if (item?.kind === 'theorem') {
        // An unnamed theorem can print a counter without a heading.
        const label=item.numberOnly?'data-theorem-number':'data-theorem-heading';
        const attrs = { [label]: item.heading, 'data-theorem-head': item.head ?? '',
          'data-theorem-body': item.body ?? '', 'data-theorem-qed': item.qed ?? '' };
        const style = [['--theorem-space-above', item.above], ['--theorem-space-below', item.below]]
          .filter(([, value]) => value).map(([property, value]) => property + ':' + value).join(';');
        if (style) attrs.style = style;
        decorations.push(Decoration.node(position, position + node.nodeSize, attrs));
      }
      return;
    }
    if(node.type.name==='blockquote'&&node.attrs.latexEnvironment==='tcolorbox'){
      const index=node.attrs.boxLowerIndex;
      if(Number.isInteger(index)&&index>0&&index<node.childCount){
        const start=position+1+node.content.cutByIndex(0,index).size;
        decorations.push(Decoration.node(start,start+node.child(index).nodeSize,{'data-box-lower':''}));
      }
    }
    if (node.type.name === 'blockquote' && node.attrs.latexEnvironment === 'abstract') {
      decorations.push(Decoration.node(position, position + node.nodeSize, { 'data-abstract-name': chinese.names.abstractname || 'Abstract' }));
    }
  });
  return decorations;
}

function appendixEnvironmentDecorations(doc){
 const preamble=doc.attrs?.layoutPreamble??'';
 const chinese=resolveChineseProfile({preamble});
 const ctex=/^ctex(?:art|rep|book|beamer)$/i.test(String(chinese.rawClassName||''));
 const config=appendixConfiguration(preamble,{ctexAppendixName:ctex?chinese.names.appendixname:null});
 if(!config.present)return [];
 const chapters=counterProfile(preamble).chapters;
 const decorations=[];
 doc.descendants((node,position)=>{
  if(!isAppendixEnvironmentNode(node))return;
  const attrs={'data-appendix-environment':node.attrs.latexEnvironment};
   if(config.supported&&config.options.page){
     attrs['data-appendix-page-title']=config.appendixpagename;
     if(chapters){
       // \appendixpage is its own part-like page. A widget keeps the title in
       // flow so the first appendix chapter's forced break starts a new sheet.
       attrs['data-appendix-page-mode']='chapter';
       decorations.push(Decoration.widget(position,()=>{
         const title=document.createElement('div');
         title.className='appendix-start-page';
         title.dataset.appendixPageTitle=config.appendixpagename;
         title.dataset.appendixPageMode='chapter';
         title.setAttribute('contenteditable','false');
         title.setAttribute('aria-hidden','true');
         title.textContent=config.appendixpagename;
         return title;
       },{side:-1,key:'appendix-page-'+position}));
     }else{
       attrs['data-appendix-page-title']=config.appendixpagename;
       attrs['data-appendix-page-mode']='inline';
     }
   }
   if(config.supported&&config.options.toc)attrs['data-appendix-toc']=config.appendixtocname;
  decorations.push(Decoration.node(position,position+node.nodeSize,attrs));
 });
 return decorations;
}

function headingStyle(style,chinese,baseline='line-height'){
  // ctexart resolves the skips before selecting the larger title font.
  // Match the normal-size Latin Modern ex used by the class layout profile.
  const skip=value=>{
    const match=chinese.rawClassName==='ctexart'&&/^([+-]?[\d.]+)(ex|em)$/.exec(value);
    return match?'calc(var(--tex-font-size) * '+Number(match[1])*(match[2]==='ex'?.431:1)+')':value;
  };
  return [
      '--tex-heading-align:'+style.align,
      '--tex-heading-size:'+style.size,
      ...(style.baseline?[baseline+':'+style.baseline]:[]),
      '--tex-heading-weight:'+style.weight,
      '--tex-heading-font-style:'+style.style,
      '--tex-heading-before:'+skip(style.before),
      '--tex-heading-after:'+skip(style.after),
      '--tex-heading-indent:'+style.indent,
      '--tex-heading-aftername:'+style.afterName,
    ].join(';');
}

function numberedHeadings(doc){
 const preamble=doc.attrs?.layoutPreamble??'';
 const chinese=resolveChineseProfile({preamble});
 const styles=chinese.headingStyles;
 const headingDecorations=headingOutline(doc).flatMap(item=>{
  // The endnotes section and raw appendices fallback are source atoms; a
  // heading decoration would attach to the raw block instead of a heading.
  if(item.synthetic)return [];
  const node=doc.nodeAt(item.position);
  if(!node)return [];
  const style=styles?.[item.command]??null;
  const attrs={
    'data-heading-position':String(item.position),
    'data-heading-numbered':String(item.numbered),
  };
  if(item.number||item.displayLabel)attrs['data-section-number']=item.command==='part'?item.displayLabel:(item.displayNumber??item.number);
  if(item.chapterLabel)attrs['data-chapter-label']=item.chapterLabel;
  if(item.command==='chapter'&&item.number&&!item.chapterLabel)attrs['data-chapter-inline']='true';
  if(item.markText!=null&&item.markText!==item.text)attrs['data-mark-text']=item.markText;
  if(item.appendix)attrs['data-appendix-heading']='true';
  if(item.bodyPrefix)attrs['data-appendix-section-prefix']=item.bodyPrefix;
  if(item.matter)attrs['data-matter']=item.matter;
  if(item.afterIndent!=null)attrs['data-after-indent']=String(item.afterIndent);
  const headingFace=style?.cjkFace??(chinese.enabled?chinese.headingFace:null);
  if(headingFace)attrs['data-heading-cjk-face']=headingFace;
  if(style){
    attrs['data-heading-style']='true';
    if(item.afterIndent==null)attrs['data-after-indent']=String(style.afterIndent);
    attrs.style=headingStyle(style,chinese);
    if(style.runin)attrs['data-heading-runin']='true';
  }
  return [Decoration.node(item.position,item.position+node.nodeSize,attrs)];
 });
 // ctexart opens thebibliography with an unnumbered section. It has
 // no corresponding heading in the source or in the editable list.
 if(chinese.rawClassName==='ctexart')doc.forEach((node,position)=>{
  if(node.attrs.latexEnvironment!=='thebibliography')return;
  const style=styles?.section;
  headingDecorations.push(Decoration.node(position,position+node.nodeSize,{
    'data-bibliography-title':chinese.names.refname,
    'data-heading-cjk-face':style?.cjkFace??chinese.headingFace,
    style:style?headingStyle(style,chinese,'--bib-baseline'):'',
  }));
 });
 return DecorationSet.create(doc,[...headingDecorations,...appendixEnvironmentDecorations(doc),...namedEnvironments(doc)]);
}

const clikeKeywords = 'abstract|as|async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|final|finally|for|from|function|goto|if|implements|import|in|instanceof|interface|let|namespace|new|package|private|protected|public|return|sealed|static|super|switch|this|throw|throws|try|type|typeof|var|void|while|with|yield|true|false|null|None|True|False|undefined|nil';
function codeFamily(language) {
  const name = String(language ?? '').trim().toLowerCase();
  if (!name) return 'clike';
  if (['yaml','yml'].includes(name)) return 'yaml';
  if (['py','python'].includes(name)) return 'python';
  if (['tex','latex'].includes(name)) return 'latex';
  if (['html','xml','svg','markup','vue'].includes(name)) return 'markup';
  if (['css','scss','less','sass'].includes(name)) return 'css';
  if (['sql','mysql','postgresql','postgres','psql','sqlite'].includes(name)) return 'sql';
  if (['json','jsonc'].includes(name)) return 'json';
  if (['sh','bash','shell','zsh','fish','console'].includes(name)) return 'shell';
  return 'clike';
}
function codeTokenRegex(family) {
  switch (family) {
    case 'yaml':
      return /(?<comment>#[^\n]*)|(?<string>"(?:\\.|[^"\\])*"|'(?:''|[^'])*')|(?<property>[\w.$/-]+(?=\s*:))|(?<keyword>\b(?:true|false|null|yes|no|on|off)\b)|(?<number>-?\b\d+(?:\.\d+)?\b)/gim;
    case 'python':
      return /(?<comment>#[^\n]*)|(?<string>"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(?<keyword>\b(?:and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield)\b)|(?<number>\b\d+(?:\.\d+)?\b)|(?<function>\b[A-Za-z_]\w*(?=\s*\())/g;
    case 'latex':
      return /(?<comment>(?<!\\)%[^\n]*)|(?<string>\$[^$]*\$)|(?<keyword>\\[A-Za-z@]+\*?)|(?<number>\b\d+(?:\.\d+)?\b)/g;
    case 'markup':
      return /(?<comment><!--[\s\S]*?-->)|(?<string>"[^"]*"|'[^']*')|(?<tag><\/?[\w:-]+|\/?>)|(?<attr>[\w:-]+(?=\s*=))/g;
    case 'css':
      return /(?<comment>\/\*[\s\S]*?\*\/)|(?<string>"[^"]*"|'[^']*')|(?<property>[-\w]+(?=\s*:))|(?<keyword>@[\w-]+|!important)|(?<number>-?\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?\b|#[\da-f]{3,8}\b)/gi;
    case 'json':
      return /(?<property>"(?:\\.|[^"\\])*"(?=\s*:))|(?<string>"(?:\\.|[^"\\])*")|(?<keyword>\b(?:true|false|null)\b)|(?<number>-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b)/gi;
    case 'sql':
      return /(?<comment>--[^\n]*|\/\*[\s\S]*?\*\/)|(?<string>'(?:''|[^'])*')|(?<keyword>\b(?:select|from|where|insert|into|values|update|set|delete|create|table|alter|drop|join|left|right|inner|outer|group|order|by|having|limit|offset|as|and|or|not|null|is|in|distinct|union|case|when|then|else|end|primary|key|foreign|references|index|view)\b)|(?<number>\b\d+(?:\.\d+)?\b)/gi;
    case 'shell':
      return /(?<comment>#[^\n]*)|(?<string>"(?:\\.|[^"\\])*"|'[^']*')|(?<keyword>\b(?:if|then|else|elif|fi|for|while|do|done|case|esac|in|function|return|exit|export|local|readonly|source|alias|echo|cd)\b)|(?<property>\$\{?[\w@#?*!-]+\}?)|(?<number>\b\d+(?:\.\d+)?\b)/g;
    default:
      return new RegExp(
        '(?<comment>\\/\\*[\\s\\S]*?\\*\\/|\\/\\/[^\\n]*)'
        + '|(?<string>"(?:\\\\.|[^"\\\\])*"|\'(?:\\\\.|[^\'\\\\])*\'|`(?:\\\\.|[^`\\\\])*`)'
        + '|(?<keyword>\\b(?:' + clikeKeywords + ')\\b)'
        + '|(?<type>\\b(?:int|long|short|float|double|char|bool|boolean|string|str|void|byte|number|any|unknown|never|object)\\b)'
        + '|(?<number>\\b\\d+(?:\\.\\d+)?\\b)'
        + '|(?<function>\\b[A-Za-z_$][\\w$]*(?=\\s*\\())', 'g');
  }
}
function formattingMarks(doc, preamble = '') {
  setTikzPreamble(preamble);
  const decorations = [];
  doc.descendants((node, position, parent, index) => {
    if (node.isText) {
      const logo = node.marks.find(mark=>mark.type.name==='textCommand')?.attrs.name;
      if (logo === 'LaTeX' || logo === 'TeX') {
        const count=node.text.length/logo.length;
        if (Number.isInteger(count) && node.text===logo.repeat(count)) {
          for (let index=0;index<count;index++) {
            const start=position+index*logo.length;
            if (logo==='LaTeX') decorations.push(Decoration.inline(start+1,start+2,{class:'tex-logo-a'}));
            const e=start+logo.indexOf('e');
            if(e>=start)decorations.push(Decoration.inline(e,e+1,{class:'tex-logo-e'}));
          }
        }
      }
    }
    if (node.type.name === 'codeBlock') {
      if (/^\\begin\{verbatim\*?\}/.test(String(node.attrs.listingSource ?? '').trimStart())) return false;
      const literalProfile = node.attrs.listingProfile;
      if (literalProfile && ['fancyvrb', 'verbatim', 'lstlisting'].includes(literalProfile.kind)) return false;
      if (node.attrs.language === 'tikz-general') {
        decorations.push(Decoration.widget(position, () => generalTikzPreviewWidget(node.textContent, preamble, () => openTikzStudio({
          initialLibraries: tikzStagingFromPreamble(preamble),
          initialBody: node.textContent,
          onInsert: ({ body }) => replaceTikzCode(paperEditor, position, body),
        })), { side: -1, key:JSON.stringify([position,node.textContent,preamble]) }));
      } else if (node.attrs.language === 'tikz' || node.attrs.language === 'circuitikz') {
        const circuitPreamble = `${tikzStagingFromPreamble(preamble)}\n\\usepackage{circuitikz}`.trim();
        const openCircuitEditor = () => {
          const width = paperEditor?.view?.dom?.clientWidth || 600;
          const tikz = new TikzEditor({ getTextwidthCm: () => width * 2.54 / 96 });
          tikz.open(code => {
            if (code) replaceTikzCode(paperEditor, position, code);
          }, node.textContent);
        };
        decorations.push(Decoration.widget(position, () => generalTikzPreviewWidget(node.textContent, circuitPreamble, openCircuitEditor), { side: -1, key:JSON.stringify([position,node.textContent,circuitPreamble]) }));
      }
      const tokenPattern = codeTokenRegex(codeFamily(node.attrs.language));
      for (const match of node.textContent.matchAll(tokenPattern)) {
        const kind = match.groups && Object.keys(match.groups).find(key => match.groups[key] !== undefined);
        if (!kind || !match[0]) continue;
        const from=position+1+match.index;
        decorations.push(Decoration.inline(from,from+match[0].length,{class:`code-token-${kind}`}));
      }
      return false;
    }
  });
  return DecorationSet.create(doc, decorations);
}

export const PaperBehavior = Extension.create({
  name: 'paperBehavior',
  addGlobalAttributes() {
    return [{
      types:['blockquote','orderedList','bulletList','descriptionList'],
      attributes:{
        latexEnvironment:{
          default:null,
          parseHTML:element=>element.dataset.latexEnvironment==='alltt'?'alltt':
            /^(?:algorithm\*?|algorithmic|algorithm2e)$/.test(element.dataset.latexEnvironment??'')?element.dataset.latexEnvironment:
            element.dataset.latexEnvironment==='sized-paragraphs'?'sized-paragraphs':
            textEnvironmentNames().includes(element.dataset.latexEnvironment)?element.dataset.latexEnvironment:null,
          renderHTML:({latexEnvironment})=>latexEnvironment?{'data-latex-environment':latexEnvironment}:{},
        },
        allttSource:{
          default:null,
          parseHTML:element=>{
            try{
              const saved=JSON.parse(element.dataset.allttSource??'null');
              return saved&&typeof saved.source==='string'&&Array.isArray(saved.parts)&&Number.isInteger(saved.count)?saved:null;
            }catch{return null;}
          },
          renderHTML:({allttSource})=>allttSource?{'data-alltt-source':JSON.stringify(allttSource),'data-alltt':''}:{},
        },
        environmentSource:{
          default:null,
          parseHTML:element=>{
            try{const saved=JSON.parse(element.dataset.environmentSource??'null');return saved&&typeof saved.source==='string'&&Array.isArray(saved.parts)&&Number.isInteger(saved.count)?saved:null;}catch{return null;}
          },
          renderHTML:({environmentSource:saved})=>{
            if(!saved)return {};
            const attrs={'data-environment-source':JSON.stringify(saved)};
            if(saved.name==='sized-paragraphs'&&Number.isFinite(saved.size)&&Number.isFinite(saved.baseline)){
              const before=/^-?\d+(?:\.\d+)?(?:em|ex|pt)$/.test(saved.before)?saved.before:'0';
              attrs.style='margin:'+before+' 0 0;padding:0;border:0;font-size:'+saved.size*96/72.27+
                'px;--tex-line-height:'+saved.baseline*96/72.27+'px;font-weight:'+(saved.bold?700:400);
            }
            return attrs;
          },
        },
        algorithmicSource:{
          default:null,
          parseHTML:element=>{
            try{const saved=JSON.parse(element.dataset.algorithmicSource??'null');return saved&&typeof saved.source==='string'&&Array.isArray(saved.lines)&&Number.isInteger(saved.count)?saved:null;}catch{return null;}
          },
          renderHTML:({algorithmicSource})=>algorithmicSource?{'data-algorithmic-source':JSON.stringify(algorithmicSource),'data-algorithmic':''}:{},
        },
        algorithm2eSource:{
          default:null,
          parseHTML:element=>{
            try{const saved=JSON.parse(element.dataset.algorithm2eSource??'null');return saved&&typeof saved.source==='string'&&Array.isArray(saved.lines)&&Number.isInteger(saved.count)?saved:null;}catch{return null;}
          },
          renderHTML:({algorithm2eSource})=>algorithm2eSource?{'data-algorithm2e-source':JSON.stringify(algorithm2eSource),'data-algorithm2e':''}:{},
        },
        environmentFrame:{
          default:null,
          parseHTML:element=>{
            try{return JSON.parse(element.dataset.environmentFrame??'null');}catch{return null;}
          },
          renderHTML:({environmentFrame})=>framedBoxAttributes(environmentFrame),
        },
        environmentParameters:{
          default:null,
          parseHTML:element=>{
            try{const values=JSON.parse(element.dataset.environmentParameters??'null');return Array.isArray(values)&&values.every(value=>typeof value==='string')?values:null;}
            catch{return null;}
          },
          renderHTML:({environmentParameters})=>environmentParameters?{'data-environment-parameters':JSON.stringify(environmentParameters)}:{},
        },
        sidebysideSplit:{
          default:null,
          parseHTML:element=>{
            const value=element.dataset.sidebysideSplit;
            return value!==undefined&&/^\d+$/.test(value)?Number(value):null;
          },
          renderHTML:({sidebysideSplit})=>Number.isSafeInteger(sidebysideSplit)?{'data-sidebyside-split':String(sidebysideSplit)}:{},
        },
        boxRotation:{
          default:false,
          parseHTML:element=>element.dataset.boxRotation==='true',
          renderHTML:({boxRotation})=>boxRotation?{'data-box-rotation':'true'}:{},
        },
        rotationEnvironment:{
          default:null,
          parseHTML:element=>element.dataset.rotationEnvironment||null,
          renderHTML:({rotationEnvironment})=>rotationEnvironment?{'data-rotation-environment':rotationEnvironment}:{},
        },
        rotationAngle:{
          default:null,
          parseHTML:element=>element.dataset.rotationAngle==null?null:Number(element.dataset.rotationAngle),
          renderHTML:({rotationAngle})=>Number.isFinite(rotationAngle)?{'data-rotation-angle':String(rotationAngle)}:{},
        },
        rotationOrigin:{
          default:null,
          parseHTML:element=>element.dataset.rotationOrigin||null,
          renderHTML:({rotationOrigin})=>rotationOrigin?{'data-rotation-origin':rotationOrigin}:{},
        },
        rotationNoSpace:{
          default:false,
          parseHTML:element=>element.dataset.rotationNoSpace==='true',
          renderHTML:({rotationNoSpace})=>rotationNoSpace?{'data-rotation-no-space':'true'}:{},
        },
        landscape:{
          default:false,
          parseHTML:element=>element.dataset.landscape==='true',
          renderHTML:({landscape})=>landscape?{'data-landscape':'true'}:{},
        },
        landscapeProvider:{
          default:null,
          parseHTML:element=>element.dataset.landscapeProvider||null,
          renderHTML:({landscapeProvider})=>landscapeProvider?{'data-landscape-provider':landscapeProvider}:{},
        },
        landscapeAngle:{
          default:null,
          parseHTML:element=>element.dataset.landscapeAngle==null?null:Number(element.dataset.landscapeAngle),
          renderHTML:({landscapeAngle})=>Number.isFinite(landscapeAngle)?{'data-landscape-angle':String(landscapeAngle)}:{},
        },
        landscapePageRotate:{
          default:null,
          parseHTML:element=>element.dataset.landscapePageRotate==null?null:Number(element.dataset.landscapePageRotate),
          renderHTML:({landscapePageRotate})=>Number.isFinite(landscapePageRotate)?{'data-landscape-page-rotate':String(landscapePageRotate)}:{},
        },
        environmentOutline:{
          default:null,
          parseHTML:element=>{
            try{const value=JSON.parse(element.dataset.environmentOutline??'null');return value&&typeof value==='object'?value:null;}catch{return null;}
          },
          renderHTML:({environmentOutline})=>environmentOutline?{'data-environment-outline':JSON.stringify(environmentOutline)}:{},
        },
        environmentHeading:{
          default:null,
          parseHTML:element=>element.dataset.environmentHeading||null,
          renderHTML:({environmentHeading})=>environmentHeading?{'data-environment-heading':environmentHeading}:{},
        },
        customListSource:{
          default:null,
          parseHTML:element=>{
            try{const value=JSON.parse(element.dataset.customListSource??'null');return value&&typeof value.source==='string'&&Array.isArray(value.items)?value:null;}catch{return null;}
          },
          renderHTML:({customListSource})=>customListSource?{'data-custom-list-source':JSON.stringify(customListSource)}:{},
        },
        listTocSuppressor:{
          default:false,
          parseHTML:element=>element.dataset.listTocSuppressor==='true',
          renderHTML:({listTocSuppressor})=>listTocSuppressor?{'data-list-toc-suppressor':'true'}:{},
        },
        verticalFill:{
          default:false,
          parseHTML:element=>element.dataset.environmentFill==='true',
          renderHTML:({verticalFill})=>verticalFill?{'data-environment-fill':'true'}:{},
        },
          environmentColor:{
            default:null,
            parseHTML:element=>/^#[\da-f]{6}$/i.test(element.dataset.environmentColor??'')?element.dataset.environmentColor:null,
            renderHTML:({environmentColor})=>/^#[\da-f]{6}$/i.test(environmentColor??'')
              ?{'data-environment-color':environmentColor,style:'color:'+environmentColor}:{},
          },
      },
    },{
      types:['blockquote'],
      attributes:{
        boxSeparatorSource: {
          default: null,
          parseHTML: element => element.dataset.boxSeparatorSource ?? null,
          renderHTML: ({ boxSeparatorSource }) => boxSeparatorSource != null
            ? { 'data-box-separator-source': boxSeparatorSource } : {},
        },
        boxLowerIndex: {
          default: null,
          parseHTML: element => element.dataset.boxLowerIndex == null
            ? null : Number(element.dataset.boxLowerIndex),
          renderHTML: ({ boxLowerIndex }) => Number.isInteger(boxLowerIndex)
            ? { 'data-box-lower-index': String(boxLowerIndex) } : {},
        },
        placement:{default:null,parseHTML:element=>element.dataset.placement??null,
          renderHTML:attributes=>attributes.placement!=null?{'data-placement':attributes.placement}:{}},
        caption:{default:null,parseHTML:element=>element.dataset.caption??null,
          renderHTML:attributes=>attributes.caption!=null?{'data-caption':attributes.caption}:{}},
        shortCaption:{default:null,parseHTML:element=>element.dataset.shortCaption??null,
          renderHTML:attributes=>attributes.shortCaption!=null?{'data-short-caption':attributes.shortCaption}:{}},
        captionStarred:{default:false,parseHTML:element=>element.dataset.captionStarred==='true',
          renderHTML:attributes=>attributes.captionStarred?{'data-caption-starred':'true'}:{}},
        captionCommand:{default:null,parseHTML:element=>element.dataset.captionCommand??null,
          renderHTML:attributes=>attributes.captionCommand?{'data-caption-command':attributes.captionCommand}:{}},
        captionPosition:{default:'below',parseHTML:element=>element.dataset.captionPosition??'below',
          renderHTML:attributes=>({'data-caption-position':attributes.captionPosition??'below'})},
        label:{default:null,parseHTML:element=>element.dataset.label??null,
          renderHTML:attributes=>attributes.label?{'data-label':attributes.label}:{}},
        labelBeforeCaption:{default:false,parseHTML:element=>element.dataset.labelBeforeCaption==='true',
          renderHTML:attributes=>attributes.labelBeforeCaption?{'data-label-before-caption':'true'}:{}},
        labels:{default:null,parseHTML:element=>{try{
            const value=JSON.parse(element.dataset.labels??'null');
            return Array.isArray(value)?value:null;
          }catch{return null;}},
          renderHTML:attributes=>attributes.labels?{'data-labels':JSON.stringify(attributes.labels)}:{}},
        continuedFloat:{default:false,parseHTML:element=>element.dataset.continuedFloat==='true',
          renderHTML:attributes=>attributes.continuedFloat?{'data-continued-float':'true'}:{}},
        floatType:{default:null,parseHTML:element=>element.dataset.floatType??null,
          renderHTML:attributes=>attributes.floatType?{'data-float-type':attributes.floatType}:{}},
        floatEnvironment:{default:null,parseHTML:element=>element.dataset.floatEnvironment??null,
          renderHTML:attributes=>attributes.floatEnvironment?{'data-float-environment':attributes.floatEnvironment}:{}},
        floatStarred:{default:false,parseHTML:element=>element.dataset.floatStarred==='true',
          renderHTML:attributes=>attributes.floatStarred?{'data-float-starred':'true'}:{}},
        counter:{default:null,parseHTML:element=>element.dataset.counter??null,
          renderHTML:attributes=>attributes.counter?{'data-counter':attributes.counter}:{}},
        listExtension:{default:null,parseHTML:element=>element.dataset.listExtension??null,
          renderHTML:attributes=>attributes.listExtension?{'data-list-extension':attributes.listExtension}:{}},
        defaultPlacement:{default:null,parseHTML:element=>element.dataset.defaultPlacement??null,
          renderHTML:attributes=>attributes.defaultPlacement!=null?{'data-default-placement':attributes.defaultPlacement}:{}},
        fixed:{default:false,parseHTML:element=>element.dataset.fixed==='true',
          renderHTML:attributes=>attributes.fixed?{'data-fixed':'true'}:{}},
        deferred:{default:false,parseHTML:element=>element.dataset.deferred==='true',
          renderHTML:attributes=>attributes.deferred?{'data-deferred':'true'}:{}},
        floatProvider:{default:null,parseHTML:element=>element.dataset.floatProvider??null,
          renderHTML:attributes=>attributes.floatProvider?{'data-float-provider':attributes.floatProvider}:{}},
        algorithmStyle:{default:null,parseHTML:element=>element.dataset.algorithmStyle??null,
          renderHTML:attributes=>attributes.algorithmStyle?{'data-algorithm-style':attributes.algorithmStyle}:{}},
        algorithmBlockStyle:{default:null,parseHTML:element=>element.dataset.algorithmBlockStyle??null,
          renderHTML:attributes=>attributes.algorithmBlockStyle?{'data-algorithm-block-style':attributes.algorithmBlockStyle}:{}},
        algorithmEndStyle:{default:null,parseHTML:element=>element.dataset.algorithmEndStyle??null,
          renderHTML:attributes=>attributes.algorithmEndStyle?{'data-algorithm-end-style':attributes.algorithmEndStyle}:{}},
        algorithmLinesNumbered:{default:false,parseHTML:element=>element.dataset.algorithmLinesNumbered==='true',
          renderHTML:attributes=>attributes.algorithmLinesNumbered?{'data-algorithm-lines-numbered':'true'}:{}},
        algorithmSemicolon:{default:true,parseHTML:element=>element.dataset.algorithmSemicolon!=='false',
          renderHTML:attributes=>attributes.algorithmSemicolon===false?{'data-algorithm-semicolon':'false'}:{}},
        algorithmCaptionRules:{default:null,parseHTML:element=>{try{return JSON.parse(element.dataset.algorithmCaptionRules??'null');}catch{return null;}},
          renderHTML:attributes=>attributes.algorithmCaptionRules?{'data-algorithm-caption-rules':JSON.stringify(attributes.algorithmCaptionRules)}:{}},
        captionName:{default:null,parseHTML:element=>element.dataset.captionName??null,
          renderHTML:attributes=>attributes.captionName?{'data-caption-name':attributes.captionName}:{}},
        listName:{default:null,parseHTML:element=>element.dataset.listName??null,
          renderHTML:attributes=>attributes.listName?{'data-list-name':attributes.listName}:{}},
      },
    },{
      types: ['paragraph'],
      attributes: {
          algorithmCaption:{default:false,parseHTML:element=>element.dataset.algorithmCaption==='true',
            renderHTML:attributes=>attributes.algorithmCaption?{'data-algorithm-caption':'true'}:{}},
          algorithmLine:{
            default:null,
            parseHTML:element=>{
              try {
                const value=JSON.parse(element.dataset.algorithmLine??'null');
                return value&&typeof value==='object'&&typeof value.kind==='string'?value:null;
              }catch{return null;}
            },
            renderHTML:attributes=>{
              const line=attributes.algorithmLine;
              if(!line)return {};
              const styles=[];
              if(line.depth)styles.push(`margin-left:calc(${line.depth} * 1.5em)`);
              const layers=[],sizes=[],positions=[];
              const xAt=depth=>`calc(${depth} * 1.5em + .5em)`;
              for(const depth of line.vlines??[]){
                layers.push('linear-gradient(currentColor,currentColor)');
                sizes.push('0.5px 100%');
                positions.push(xAt(depth)+' 0');
              }
              for(const depth of line.hooks??[]){
                layers.push('linear-gradient(currentColor,currentColor)');
                sizes.push('.5em 0.5px');
                positions.push(xAt(depth)+' calc(100% - 0.5px)');
              }
              if(layers.length){
                styles.push('background-image:'+layers.join(','));
                styles.push('background-size:'+sizes.join(','));
                styles.push('background-position:'+positions.join(','));
                styles.push('background-repeat:no-repeat');
              }
              return {
                'data-algorithm-line':JSON.stringify(line),
                'data-algorithm-kind':line.kind,
                'data-algorithm-depth':String(line.depth??0),
                ...(line.number!=null&&line.showNumber?{'data-algorithm-number':String(line.number)}:{}),
                ...(line.suppressed?{'data-algorithm-suppressed':'true'}:{}),
                ...(line.block?.role?{'data-algorithm-block-role':line.block.role}:{}),
                ...(line.vlines?.length?{'data-algorithm-vlines':line.vlines.join(',')}:{}),
                ...(line.hooks?.length?{'data-algorithm-hooks':line.hooks.join(',')}:{}),
                ...(styles.length?{style:styles.join(';')}:{}),
              };
            },
          },
          paragraphColor:{
            default:null,
            parseHTML:element=>/^#[\da-f]{6}$/i.test(element.dataset.paragraphColor??'')?element.dataset.paragraphColor:null,
            renderHTML:({paragraphColor})=>/^#[\da-f]{6}$/i.test(paragraphColor??'')
              ?{'data-paragraph-color':paragraphColor,style:'color:'+paragraphColor}:{},
          },
        align: {
          default: null,
          parseHTML: element => ['left','center','right','justify'].includes(element.dataset.align) ? element.dataset.align : null,
          renderHTML: ({align}) => ['left','center','right','justify'].includes(align)
            ? { 'data-align':align, style:'text-align:'+align } : {},
        },
        indent: {
          default: true,
          keepOnSplit: true,
          parseHTML: element => element.dataset.indent !== 'false',
          renderHTML: attributes => ({ 'data-indent': String(attributes.indent) }),
        },
        explicitIndent: {default:false,keepOnSplit:false,parseHTML:element=>element.dataset.explicitIndent==='true',renderHTML:({explicitIndent})=>explicitIndent?{'data-explicit-indent':'true'}:{}},
        afterDisplay: {default:false,keepOnSplit:false,parseHTML:element=>element.dataset.afterDisplay==='true',renderHTML:({afterDisplay})=>afterDisplay?{'data-after-display':'true'}:{}},
        afterTrivlist: {default:false,keepOnSplit:false,parseHTML:element=>element.dataset.afterTrivlist==='true',renderHTML:({afterTrivlist})=>afterTrivlist?{'data-after-trivlist':'true'}:{}},
        blankLine: {
          default:false,
          keepOnSplit:false,
          parseHTML:element=>element.dataset.blankLine==='true' || Number(element.dataset.baselineSpace) || false,
          renderHTML:({blankLine})=>blankLine===true?{'data-blank-line':'true'}:
            blankLine?{'data-baseline-space':String(blankLine),style:'--baseline-space:'+blankLine}:{},
        },
        indentLevel: {
          default: 0,
          parseHTML: element => Number(element.dataset.indentLevel) || 0,
          renderHTML: attributes => attributes.indentLevel
            ? { 'data-indent-level': String(attributes.indentLevel), style: `margin-left:${attributes.indentLevel * 2}em` }
            : {},
        },
        lineSpacing: {
          default: null,
          parseHTML: element => Number(element.dataset.lineSpacing) || null,
          renderHTML: ({lineSpacing}) => lineSpacing && lineSpacing !== 1
            ? { 'data-line-spacing': String(lineSpacing), style: `line-height:${lineSpacing}` } : {},
        },
        // Font state a leading declaration leaves for this paragraph. The
        // importer fills it, the export ignores it (source-backed bytes own
        // the declaration), and CSS/Canvas/line breaking read this one copy.
        texDeclaration: {
          default: null,
          keepOnSplit: false,
          parseHTML: element => {
            try {
              const saved = JSON.parse(element.dataset.texDeclaration ?? 'null');
              if (!saved || typeof saved !== 'object') return null;
              const length = /^\d+(?:\.\d+)?(?:pt|px|em|rem|%)$/;
              const clean = {};
              if (length.test(saved.fontSize ?? '')) clean.fontSize = saved.fontSize;
              if (length.test(saved.lineHeight ?? '')) clean.lineHeight = saved.lineHeight;
              if (saved.fontWeight === 'bold' || saved.fontWeight === 'normal') clean.fontWeight = saved.fontWeight;
              if (saved.fontStyle === 'italic' || saved.fontStyle === 'normal') clean.fontStyle = saved.fontStyle;
              if (saved.fontFamily === 'mono') clean.fontFamily = saved.fontFamily;
              return Object.keys(clean).length ? clean : null;
            } catch { return null; }
          },
          renderHTML: ({texDeclaration}) => {
            if (!texDeclaration) return {};
            const style = [
              texDeclaration.fontSize && `font-size:${texDeclaration.fontSize}`,
              texDeclaration.lineHeight && `line-height:${texDeclaration.lineHeight}`,
              texDeclaration.fontWeight && `font-weight:${texDeclaration.fontWeight}`,
              texDeclaration.fontStyle && `font-style:${texDeclaration.fontStyle}`,
              texDeclaration.fontFamily === 'mono' && 'font-family:var(--tex-mono-font-family,"Latin Modern Mono"),monospace',
            ].filter(Boolean).join(';');
            return { 'data-tex-declaration': JSON.stringify(texDeclaration), ...(style && {style}) };
          },
        },
        spaceBefore: {
          default: null,
          parseHTML: element => element.dataset.spaceBefore ?? null,
          renderHTML: ({spaceBefore}) => spaceBefore
            ? { 'data-space-before': spaceBefore, style: `margin-top:${spaceBefore}` } : {},
        },
        spaceAfter: {
          default: null,
          parseHTML: element => element.dataset.spaceAfter ?? null,
          renderHTML: ({spaceAfter}) => spaceAfter
            ? { 'data-space-after': spaceAfter, style: `margin-bottom:${spaceAfter}` } : {},
        },
        shading: {
          default: null,
          parseHTML: element => element.dataset.shading ?? null,
          renderHTML: ({shading}) => shading
            ? { 'data-shading': shading, style: `background-color:${shading}` } : {},
        },
        border: {
          default: false,
          parseHTML: element => element.dataset.paragraphBorder === 'true',
          renderHTML: ({border}) => border
            ? { 'data-paragraph-border': 'true', style: 'border:1px solid currentColor;padding:.15em .3em' } : {},
        },
      },
    }, {
      types: ['heading'],
      attributes: {
        command:{default:null,parseHTML:element=>element.dataset.headingCommand??null,renderHTML:({command})=>command?{'data-heading-command':command}:{}},
        numbered: {
          default: true,
          parseHTML: element => element.dataset.numbered !== 'false',
          renderHTML: attributes => ({ 'data-numbered': String(attributes.numbered) }),
        },
        headingTrivia: {default:null,rendered:false},
        shortTitle: {
          default: null,
          parseHTML: element => element.dataset.shortTitle ?? null,
          renderHTML: attributes => attributes.shortTitle != null ? { 'data-short-title': attributes.shortTitle } : {},
        },
        labelSource: {
          default:null,
          parseHTML:element=>{try{return JSON.parse(element.dataset.labelSource??'null');}catch{return null;}},
          renderHTML:attributes=>attributes.labelSource?{'data-label-source':JSON.stringify(attributes.labelSource)}:{},
        },
        label: {
          default: null,
          parseHTML: element => element.dataset.label ?? null,
          renderHTML: attributes => attributes.label ? { 'data-label': attributes.label } : {},
        },
      },
    }, {
      types: ['table'],
      attributes: {
        borderMode: { default:null },
        borderWidth: { default:null },
        columns: {
          default: null,
          parseHTML: element => element.dataset.columns ?? null,
          renderHTML: attributes => attributes.columns ? { 'data-columns': attributes.columns } : {},
        },
        columnLayout: {
          default: null,
          parseHTML: element => element.dataset.columnLayout ?? null,
          renderHTML: attributes => attributes.columnLayout ? { 'data-column-layout': attributes.columnLayout } : {},
        },
        columnRules: {
          default: false,
          parseHTML: element => element.dataset.columnRules === 'true',
          renderHTML: attributes => attributes.columnRules ? { 'data-column-rules': 'true' } : {},
        },
        trailingRules: {
          default: null,
          parseHTML: element => {
            try { return element.dataset.trailingRules ? JSON.parse(element.dataset.trailingRules) : null; }
            catch { return null; }
          },
          renderHTML: attributes => {
            if (!attributes.trailingRules?.length) return {};
            const rule=horizontalRule(attributes.trailingRules);
            return {
              'data-trailing-rules': JSON.stringify(attributes.trailingRules),
              ...(rule ? {'data-trailing-rule':rule.name} : {}),
              ...(rule?.width ? {style:'--booktabs-bottom-width:'+rule.width} : {}),
            };
          },
        },
        horizontalRuleMode: {
          default: null,
          parseHTML: element => element.dataset.horizontalRuleMode ?? null,
          renderHTML: attributes => attributes.horizontalRuleMode
            ? { 'data-horizontal-rule-mode': attributes.horizontalRuleMode } : {},
        },
        booktabs: {
          default: false,
          parseHTML: element => element.dataset.booktabs === 'true',
          renderHTML: attributes => attributes.booktabs ? { 'data-booktabs': 'true' } : {},
        },
        caption: {
          default: null,
          parseHTML: element => element.dataset.caption ?? null,
          renderHTML: attributes => attributes.caption ? { 'data-caption': attributes.caption } : {},
        },
        shortCaption: {
          default: null,
          parseHTML: element => element.dataset.shortCaption ?? null,
          renderHTML: attributes => attributes.shortCaption ? { 'data-short-caption': attributes.shortCaption } : {},
        },
        captionStarred: {
          default: false,
          parseHTML: element => element.dataset.captionStarred === 'true',
          renderHTML: attributes => attributes.captionStarred ? { 'data-caption-starred': 'true' } : {},
        },
        captionCommand: {
          default: null,
          parseHTML: element => element.dataset.captionCommand ?? null,
          renderHTML: attributes => attributes.captionCommand ? { 'data-caption-command': attributes.captionCommand } : {},
        },
        captionPosition: {
          default: 'below',
          parseHTML: element => element.dataset.captionPosition ?? 'below',
          renderHTML: attributes => ({ 'data-caption-position': attributes.captionPosition ?? 'below' }),
        },
        label: {
          default: null,
          parseHTML: element => element.dataset.label ?? null,
          renderHTML: attributes => attributes.label ? { 'data-label': attributes.label } : {},
        },
        placement: {
          default: null,
          parseHTML: element => element.dataset.placement ?? null,
          renderHTML: attributes => attributes.placement ? { 'data-placement': attributes.placement } : {},
        },
        floatType: {
          default: null,
          parseHTML: element => element.dataset.floatType ?? null,
          renderHTML: attributes => attributes.floatType ? { 'data-float-type': attributes.floatType } : {},
        },
        floatEnvironment: {
          default: null,
          parseHTML: element => element.dataset.floatEnvironment ?? null,
          renderHTML: attributes => attributes.floatEnvironment ? { 'data-float-environment-name': attributes.floatEnvironment } : {},
        },
        floatStarred: {
          default: false,
          parseHTML: element => element.dataset.floatStarred === 'true',
          renderHTML: attributes => attributes.floatStarred ? { 'data-float-starred': 'true' } : {},
        },
        sideways: {
          default: false,
          parseHTML: element => element.dataset.sideways === 'true',
          renderHTML: attributes => attributes.sideways ? { 'data-sideways': 'true' } : {},
        },
        sidecap: {
          default: false,
          parseHTML: element => element.dataset.sidecap === 'true',
          renderHTML: attributes => attributes.sidecap ? { 'data-sidecap': 'true' } : {},
        },
        sidecapEnvironment: {
          default: null,
          parseHTML: element => element.dataset.sidecapEnvironment ?? null,
          renderHTML: attributes => attributes.sidecapEnvironment
            ? { 'data-sidecap-environment': attributes.sidecapEnvironment } : {},
        },
        sidecapRelWidth: {
          default: null,
          parseHTML: element => element.dataset.sidecapRelWidth ?? null,
          renderHTML: attributes => attributes.sidecapRelWidth
            ? { 'data-sidecap-rel-width': attributes.sidecapRelWidth } : {},
        },
        sidecapVpos: {
          default: null,
          parseHTML: element => element.dataset.sidecapVpos ?? null,
          renderHTML: attributes => attributes.sidecapVpos
            ? { 'data-sidecap-vpos': attributes.sidecapVpos } : {},
        },
        sidecapProvider: {
          default: null,
          parseHTML: element => element.dataset.sidecapProvider ?? null,
          renderHTML: attributes => attributes.sidecapProvider
            ? { 'data-sidecap-provider': attributes.sidecapProvider } : {},
        },
        sidecapSep: {
          default: null,
          parseHTML: element => element.dataset.sidecapSep ?? null,
          renderHTML: attributes => attributes.sidecapSep
            ? { 'data-sidecap-sep': attributes.sidecapSep } : {},
        },
        sidecapFrame: {
          default: false,
          parseHTML: element => element.dataset.sidecapFrame === 'true',
          renderHTML: attributes => attributes.sidecapFrame
            ? { 'data-sidecap-frame': 'true' } : {},
        },
        floatSource: {
          default:null,
          parseHTML:element=>{
            try {
              const value=JSON.parse(element.dataset.tableFloatSource??'null');
              return typeof value?.open==='string'&&typeof value.body==='string'&&typeof value.close==='string'&&
                Array.isArray(value.commands)?value:null;
            } catch { return null; }
          },
          renderHTML:({floatSource})=>floatSource?{'data-table-float-source':JSON.stringify(floatSource)}:{},
        },
        centered: {
          default: false,
          parseHTML: element => element.dataset.centered === 'true',
          renderHTML: attributes => attributes.centered ? { 'data-centered': 'true' } : {},
        },
        leftRule: {
          default: false,
          parseHTML: element => element.dataset.leftRule === 'true',
          renderHTML: attributes => attributes.leftRule ? { 'data-left-rule': 'true' } : {},
        },
        rightRule: {
          default: false,
          parseHTML: element => element.dataset.rightRule === 'true',
          renderHTML: attributes => attributes.rightRule ? { 'data-right-rule': 'true' } : {},
        },
        middleVerticalRule: {
          default: false,
          parseHTML: element => element.dataset.middleVerticalRule === 'true',
          renderHTML: attributes => attributes.middleVerticalRule ? { 'data-middle-vertical-rule': 'true' } : {},
        },
        verticalFirstRow: {
          default: true,
          parseHTML: element => element.dataset.verticalFirstRow !== 'false',
          renderHTML: attributes => attributes.verticalFirstRow === false ? { 'data-vertical-first-row': 'false' } : {},
        },
        topRule: {
          default: false,
          parseHTML: element => element.dataset.topRule === 'true',
          renderHTML: attributes => attributes.topRule ? { 'data-top-rule': 'true' } : {},
        },
        bottomRule: {
          default: false,
          parseHTML: element => element.dataset.bottomRule === 'true',
          renderHTML: attributes => attributes.bottomRule ? { 'data-bottom-rule': 'true' } : {},
        },
        midRuleMode: {
          default: 'none',
          parseHTML: element => element.dataset.midRuleMode ?? 'none',
          renderHTML: attributes => attributes.midRuleMode && attributes.midRuleMode !== 'none' ? { 'data-mid-rule-mode': attributes.midRuleMode } : {},
        },
        ruleStyle: {
          default: 'solid',
          parseHTML: element => element.dataset.ruleStyle ?? 'solid',
          renderHTML: attributes => ({ 'data-rule-style': attributes.ruleStyle ?? 'solid' }),
        },
        ruleWidth: {
          default: null,
          parseHTML: element => element.dataset.ruleWidth ?? null,
          renderHTML: attributes => attributes.ruleWidth ? { 'data-rule-width': attributes.ruleWidth } : {},
        },
        arrayStretch: {
          default: 1,
          parseHTML: element => Number(element.dataset.arrayStretch) || 1,
          renderHTML: attributes => ({ 'data-array-stretch': String(attributes.arrayStretch ?? 1) }),
        },
        fontSize: {
          default: null,
          parseHTML: element => element.dataset.tableFontSize ?? null,
          renderHTML: attributes => attributes.fontSize ? { 'data-table-font-size': attributes.fontSize } : {},
        },
        tableScale: {
          default: 1,
          parseHTML: element => Number(element.dataset.tableScale) || 1,
          renderHTML: attributes => ({ 'data-table-scale': String(attributes.tableScale ?? 1) }),
        },
        tableGap: {
          default: null,
          parseHTML: element => Number(element.dataset.tableGap) || null,
          renderHTML: attrs => attrs.tableGap ? { 'data-table-gap': attrs.tableGap } : {},
        },
        tableOffset: {
          default: null,
          parseHTML: element => element.hasAttribute('data-table-offset') ? Number(element.dataset.tableOffset) : null,
          renderHTML: attrs => attrs.tableOffset == null ? {} : { 'data-table-offset': attrs.tableOffset },
        },
        captionEnabled: {
          default: false,
          parseHTML: element => element.dataset.captionEnabled === 'true',
          renderHTML: attributes => attributes.captionEnabled ? { 'data-caption-enabled': 'true' } : {},
        },
        align: {
          default: null,
          parseHTML: element => element.dataset.tableAlign ?? null,
          renderHTML: attributes => attributes.align ? { 'data-table-align': attributes.align } : {},
        },
      },
    }, {
      types: ['tableRow'],
      attributes: {
        rules: {
          default: null,
          parseHTML: element => {
            try { return element.dataset.rules ? JSON.parse(element.dataset.rules) : null; }
            catch { return null; }
          },
          renderHTML: attributes => {
            const rule=horizontalRule(attributes.rules);
            const data = attributes.rules?.length ? { 'data-rules': JSON.stringify(attributes.rules) } : {};
            if (attributes.rules?.includes('\\hline')) data['data-hline']='';
            if(rule&&rule.name!=='hline')data['data-booktabs-rule']=rule.name;
            if(rule?.width)data.style=(rule.name==='bottomrule'?'--booktabs-bottom-width:':'--booktabs-leading-width:')+rule.width;
            return data;
          },
        },
      },
    }, {
      types: ['tableCell', 'tableHeader'],
      attributes: {
        align: {
          default: null,
          parseHTML: element => element.dataset.align ?? null,
          renderHTML: attributes => attributes.align ? { 'data-align': attributes.align, style: 'text-align:' + attributes.align } : {},
        },
        paddingLeft: {
          default: null,
          parseHTML: element => element.dataset.paddingLeft ?? null,
          renderHTML: attributes => attributes.paddingLeft ? { 'data-padding-left': attributes.paddingLeft, style: 'padding-left:' + attributes.paddingLeft } : {},
        },
        paddingRight: {
          default: null,
          parseHTML: element => element.dataset.paddingRight ?? null,
          renderHTML: attributes => attributes.paddingRight ? { 'data-padding-right': attributes.paddingRight, style: 'padding-right:' + attributes.paddingRight } : {},
        },
        ruleTop: {
          default: false,
          parseHTML: element => element.hasAttribute('data-cline'),
          renderHTML: attributes => attributes.ruleTop ? {'data-cline':''} : {},
        },
        ruleLeft: {
          default: false,
          parseHTML: element => element.dataset.ruleLeft === 'true',
          renderHTML: attributes => attributes.ruleLeft ? { 'data-rule-left': 'true' } : {},
        },
        ruleRight: {
          default: false,
          parseHTML: element => element.dataset.ruleRight === 'true',
          renderHTML: attributes => attributes.ruleRight ? { 'data-rule-right': 'true' } : {},
        },
      },
    }, {
      types: ['orderedList'],
      attributes: {
        enumitemLocal: {default:null,rendered:false},
        listOptionsSource: {default:null,rendered:false},
        labelStyle: {
          default: null,
          parseHTML: element => element.dataset.labelStyle ?? null,
          renderHTML: attributes => attributes.labelStyle ? { 'data-label-style': attributes.labelStyle, style: listMarkerCSS(attributes.labelStyle) } : {},
        },
      },
    }, {
      types: ['bulletList'],
      attributes: {
        marker: {
          default: null,
          parseHTML: element => element.dataset.marker ?? null,
          renderHTML: attributes => attributes.marker
            ? { 'data-marker': attributes.marker, style: "list-style-type: '" + String(attributes.marker).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'" }
            : {},
        },
      },
    }, {
      types: ['listItem'],
      attributes: {
        itemLabel: {
          default: null,
          keepOnSplit: false,
          parseHTML: element => element.dataset.itemLabel ?? null,
          renderHTML: attributes => attributes.itemLabel == null ? {} : {'data-item-label':attributes.itemLabel},
        },
        itemCommand: {
          default: null,
          keepOnSplit: false,
          parseHTML: element => element.dataset.itemCommand ?? null,
          renderHTML: attributes => attributes.itemCommand == null ? {} : {'data-item-command':attributes.itemCommand},
        },
        itemPoints: {
          default: null,
          keepOnSplit: false,
          parseHTML: element => element.dataset.itemPoints ?? null,
          renderHTML: attributes => attributes.itemPoints == null ? {} : {'data-item-points':attributes.itemPoints},
        },
        choiceCorrect: {
          default: false,
          keepOnSplit: false,
          parseHTML: element => element.dataset.choiceCorrect === 'true',
          renderHTML: attributes => attributes.choiceCorrect ? {'data-choice-correct':'true'} : {},
        },
      },
    }, {
      types: ['orderedList', 'bulletList', 'descriptionList'],
      attributes: {
        listVariant: {
          default: null,
          parseHTML: element => {
            try {
              const value = JSON.parse(element.dataset.listVariant ?? 'null');
              return value && typeof value === 'object' ? value : null;
            } catch { return null; }
          },
          renderHTML: ({listVariant}) => listVariant
            ? {'data-list-variant': JSON.stringify(listVariant)} : {},
        },
      },
    }];
  },
  addProseMirrorPlugins() {
    const captionWidgets = new Map();
    let dragOrigin=null;
    // ProseMirror also destroys plugin views when the editor reconfigures its plugins.
    this.editor.on('destroy',()=>{
      for(const widget of captionWidgets.values())widget.destroy();
      captionWidgets.clear();
    });
    const listDecorations=doc=>{
      const decorations=[];
      let declarations;
      doc.descendants((node,position,parent)=>{
        if(node.type.name==='orderedList'||node.type.name==='bulletList'){
          const path=doc.resolve(position);
          let depth=1;
          for(let d=1;d<=path.depth;d++)if(path.node(d).type===node.type)depth++;
          const labels=listPresentation(node,depth,{
            declarations: declarations ??= parseEnumitemDeclarations(doc.attrs.layoutPreamble ?? ''),
            ancestors:ancestorListOrdinals(doc,position,node.type.name),
          });
          node.forEach((item,offset,index)=>{
            const start=position+1+offset;
            if(labels[index])decorations.push(Decoration.node(start,start+item.nodeSize,labels[index]));
          });
        }
        const description=node.type.name==='descriptionItem';
        const term=description?node.attrs.term:node.type.name==='listItem'?node.attrs.itemLabel:null;
        const text=parent?.attrs.latexEnvironment==='thebibliography'&&term!=null?'['+term+']':term;
        if(!text)return;
        decorations.push(Decoration.widget(position+2,()=>{
          const label=document.createElement('span');
          label.className=description?'tex-description-term':'tex-item-label';
          renderCaptionPreview(label,clean(text));
          for(const field of label.querySelectorAll('math-field'))field.tabIndex=-1;
          return label;
        },{side:-1,key:node.type.name+':'+text,ignoreSelection:true,stopEvent:()=>true}));
      });
      return DecorationSet.create(doc,decorations);
    };
    return [
      paperFormatting(this.editor),
      tikzBackspaceSelectionPlugin(),
      new Plugin({
        state: {
          init: (_, state) => captionState(state.doc, captionWidgets),
          apply: (transaction, previous, _oldState, newState) => transaction.docChanged ? captionState(newState.doc, captionWidgets) : previous,
        },
        props: { decorations(state) { return this.getState(state).set; } },
      }),
      new Plugin({
        state: {
          init: (_, state) => numberedHeadings(state.doc),
          apply: (transaction, previous) => transaction.docChanged ? numberedHeadings(transaction.doc) : previous,
        },
        props: { decorations(state) { return this.getState(state); } },
      }),
      new Plugin({
        state: {
          init: (_, state) => listDecorations(state.doc),
          apply(transaction,previous){
            if(!transaction.docChanged)return previous;
            // Typing in a paragraph moves decoration positions but cannot
            // change a list's nesting, counter or authored label.
            const inlineOnly=transaction.steps.every((step,i)=>{
              if(!(step instanceof ReplaceStep) || step.slice.openStart || step.slice.openEnd)return false;
              const before=transaction.docs[i],from=before.resolve(step.from);
              return from.parent.isTextblock && from.sameParent(before.resolve(step.to)) &&
                step.slice.content.content.every(node=>node.isInline);
            });
            return inlineOnly?previous.map(transaction.mapping,transaction.doc):listDecorations(transaction.doc);
          },
        },
        props: { decorations(state) { return this.getState(state); } },
      }),
      new Plugin({
        props: {
          decorations(state) {
            const { from, to } = state.selection;
            if (from === to) return null;
            const decorations = [];
            state.doc.nodesBetween(from, to, (node, position) => {
              if (node.type.name !== 'listItem') return;
              // Only the item's own paragraph participates in the marker
              // highlight, so selecting a nested item does not light up every
              // ancestor list marker.
              const ownEnd = position + 1 + (node.firstChild?.nodeSize ?? 0);
              if (to <= position + 1 || from >= ownEnd) return;
              const attrs = { class: 'list-item-selected' };
              decorations.push(Decoration.node(position, position + node.nodeSize, attrs));
            });
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
      new Plugin({
        appendTransaction(transactions, oldState, state) {
          if (!transactions.some(transaction => transaction.docChanged)) return null;
          if (!['table', 'mathBlock'].includes(state.doc.lastChild?.type.name)) return null;
          return state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create());
        },
        props: {
          handleDOMEvents: {
            dblclick(view, event) {
              if (event.target !== view.dom) return false;
              let previous = null;
              view.state.doc.forEach((node, position) => {
                const element = view.nodeDOM(position);
                if (element?.getBoundingClientRect().bottom <= event.clientY) previous = { node, position };
              });
              if (!previous) return false;
              const end = previous.position + previous.node.nodeSize;
              let transaction = view.state.tr;
              const next = transaction.doc.nodeAt(end);
              if (next?.type.name !== 'paragraph') transaction.insert(end, view.state.schema.nodes.paragraph.create());
              transaction.setSelection(TextSelection.create(transaction.doc, end + 1));
              view.dispatch(transaction);
              view.focus();
              event.preventDefault();
              return true;
            },
          },
        },
      }),
      new Plugin({
        props: {
          handleClick(view, pos, event) {
            // Chromium's native selection can stop after the first collapsed
            // space even when posAtCoords hit the following glyph. Keep that
            // glyph's source offset, without changing drag or shift selection.
            if (event.shiftKey || event.ctrlKey || event.metaKey || event.altKey ||
                !event.target.closest('.document-page[data-engine="xelatex"] p:not([data-tex-paragraph])')) return false;
            const $pos = view.state.doc.resolve(pos);
            if (!$pos.textOffset || !/[ \t]{2}$/.test($pos.nodeBefore.text) ||
                !$pos.nodeAfter?.isText || /^\s/.test($pos.nodeAfter.text)) return false;
            view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc,pos)).setMeta('pointer',true));
            view.focus();
            return true;
          },
          handleKeyDown(view, event) {
            if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
                !['PageUp', 'PageDown'].includes(event.key)) return false;
            const { doc, selection } = view.state;
            const direction = event.key === 'PageUp' ? -1 : 1;
            const caret = view.coordsAtPos(selection.head, direction);
            const bounds = view.dom.getBoundingClientRect();
            const height = view.dom.ownerDocument.defaultView.innerHeight;
            const y = (caret.top + caret.bottom) / 2 + direction * Math.max(1, height - 48);
            const x = Math.max(bounds.left + 1, Math.min(bounds.right - 1, caret.left));
            const hit = view.posAtCoords({ left: x, top: y });
            let head = y <= bounds.top ? 0 : y >= bounds.bottom ? doc.content.size : hit?.pos;
            if (head === undefined) {
              // Offscreen points have no browser hit target. Use document
              // geometry so a page move remains a page move while scrolling.
              doc.forEach((node, position) => {
                if (head !== undefined) return;
                const rect = view.nodeDOM(position)?.getBoundingClientRect();
                if (!rect || rect.bottom < y) return;
                if (!node.isTextblock) {
                  head = position + (direction > 0 ? node.nodeSize : 0);
                  return;
                }
                let low = position + 1, high = low + node.content.size;
                while (low < high) {
                  const middle = Math.floor((low + high) / 2);
                  const line = view.coordsAtPos(middle, direction);
                  if (line.bottom < y || (line.top <= y && line.left < x)) low = middle + 1;
                  else high = middle;
                }
                head = low;
              });
              if (head === undefined) return false;
            }
            if (hit?.inside >= 0 && doc.nodeAt(hit.inside)?.type.name === 'mathBlock') {
              head = hit.inside + (direction > 0 ? doc.nodeAt(hit.inside).nodeSize : 0);
            }
            view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, selection.anchor, head)).scrollIntoView());
            return true;
          },
          decorations(state) {
            const { from, to } = state.selection;
            if (from === to) return null;
            const decorations = [];
            state.doc.nodesBetween(from, to, (node, position) => {
              if (node.type.name === 'math' || node.type.name === 'mathBlock')
                decorations.push(Decoration.node(position, position + node.nodeSize, { class: 'math-selected' }));
            });
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
      new Plugin({
        // A cut and an immediately adjacent paste are separate user actions.
        // Tag their transactions before the history plugin groups steps.
        filterTransaction(transaction) {
          if (['paste','cut'].includes(transaction.getMeta('uiEvent'))) closeHistory(transaction);
          return true;
        },
        appendTransaction(transactions, _oldState, state) {
          return transactions.some(tr => ['paste','cut'].includes(tr.getMeta('uiEvent')))
            ? closeHistory(state.tr) : null;
        },
        props: {
          clipboardTextSerializer:clipboardText,
          handleDOMEvents:{
            copy:copyProtected,cut:copyProtected,
            dragstart(view){
              const {doc,selection}=view.state;
              dragOrigin={doc,selection};
              return false;
            },
            dragend(){dragOrigin=null;return false;},
          },
          handleDrop(view,_event,_slice,move){
            // PM moves delete the current selection, which may have changed
            // while the browser was dragging a previous one.
            const origin=dragOrigin;
            dragOrigin=null;
            return !!(move && origin && (origin.doc!==view.state.doc || !origin.selection.eq(view.state.selection)));
          },
          transformPasted(slice,view,plain){
            const {schema,selection:{$from,$to}}=view.state;
            // Cross-file selections are owned by replaceProjectSelection,
            // which needs the original single text node to keep the includes.
            if(!plain || $from.parent.type.spec.code ||
               ($from.index(0)!==$to.index(0) && $from.node(1)?.type.name==='projectRegion'))return slice;
            const blocks=[];
            slice.content.forEach(block=>{
              if(block.type.name!=='paragraph' || !block.textContent.includes(' ')){
                blocks.push(block);
                return;
              }
              const children=[];
              block.forEach(child=>{
                if(child.isText){
                  for(const part of proseInput(schema,child.text,child.marks))children.push(part);
                }
                else children.push(child);
              });
              blocks.push(block.copy(Fragment.fromArray(children)));
            });
            return new Slice(Fragment.fromArray(blocks),slice.openStart,slice.openEnd);
          },
          // Turn a whole copied formula (MathLive writes "$$ … $$") into a
          // real node. Mixed clipboard text is left untouched so source
          // fidelity does not depend on guessing where math starts.
          handlePaste(view, event, slice) {
            const data = event.clipboardData;
            const plain = data?.getData('text/plain') ?? '';
            const html = data?.getData('text/html');
            const code = view.state.selection.$from.parent.type.spec.code;
            if(html && !code && !view.input.shiftKey){
              const original=localSlice(view,html,plain);
              if(original){
                view.dispatch(view.state.tr.replaceSelection(original).setMeta('uiEvent','paste').scrollIntoView());
                return true;
              }
            }
            // An unrepresentable HTML item must not replace a selection with nothing.
            if(!slice.size && html){
              if(plain)view.pasteText(plain);
              return true;
            }
            if(!plain || code || html)return false;
            const text = plain.trim();
            const opener = /^(?:\$\$?|\\[[(])/.exec(text)?.[0];
            const span=opener && mathSpan(text,0,opener);
            if (!span || span.end!==text.length) return false;
            const latex = span.latex.trim();
            if (!latex || opener==='$' && /[\r\n]/.test(latex)) return false;
            const display = opener==='$$' || opener==='\\[';
            const type = view.state.schema.nodes[display ? 'mathBlock' : 'math'];
            if (!type) return false;
            const nodes = [type.create({ latex, display })];
            if (!display) {
              const leading = plain.slice(0, plain.length - plain.trimStart().length);
              const trailing = plain.slice(plain.trimEnd().length);
              if (/[\r\n]/.test(leading + trailing)) return false;
              // A single clipboard separator next to a word already
              // survives TeX parsing. Preserve its original spelling.
              const {$from,$to}=view.state.selection;
              const padding=(spaces,border)=>spaces===' ' && border && /\S/.test(border)
                ? [view.state.schema.text(' ')] : proseInput(view.state.schema,spaces);
              if (leading) nodes.unshift(...padding(leading,$from.nodeBefore?.text?.at(-1)));
              if (trailing) nodes.push(...padding(trailing,$to.nodeAfter?.text?.[0]));
            }
            view.dispatch(view.state.tr
              .replaceSelection(new Slice(Fragment.fromArray(nodes), 0, 0))
              .setMeta('uiEvent','paste')
              .scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});
