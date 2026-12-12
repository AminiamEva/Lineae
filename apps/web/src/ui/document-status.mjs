import {getTextBetween,getTextSerializersFromSchema} from '@tiptap/core';
import {getLanguage,t} from './i18n.mjs';
import {readingPageNumber} from '../typesetting/rtex/page-window.mjs';
import {sourceDiagnostics} from '../editor/source-diagnostics.mjs';

function statistics(text,words,graphemes) {
  let wordCount=0;
  if(words){
    for(const segment of words.segment(text))if(segment.isWordLike)wordCount++;
  }else wordCount=text.match(/[\p{L}\p{N}]+/gu)?.length??0;
  const characters=text.replace(/[\r\n]/g,'');
  let characterCount=0;
  if(graphemes){
    for(const _ of graphemes.segment(characters))characterCount++;
  }else characterCount=[...characters].length;
  return {wordCount,characterCount};
}

function visiblePage({viewport,sheets,trimBottom=0,hasFolds=false}) {
  const bounds=viewport.getBoundingClientRect();
  if(!bounds.height||!sheets.length)return null;
  const padding=parseFloat(getComputedStyle(viewport).scrollPaddingTop)||0;
  // Follow the visible paper while scrolling, even if an editor still owns
  // a selection elsewhere in the document.
  const top=Math.max(0,bounds.top)+padding;
  const readingLine=Math.min(bounds.bottom-1,top+48);
  const number=readingPageNumber(sheets,readingLine,trimBottom,hasFolds);
  return number===null?null:{number,total:sheets.length};
}

export function installDocumentStatus({editor,sourceView,paper,main,getNative,getSource,openProblems,showSuggestions,missingLyryxStyle,getEnvironmentDefinitions}) {
  const metrics=document.createElement('div');
  metrics.className='document-status-metrics';
  const page=document.createElement('span');
  page.className='document-status-page';
  const counts=document.createElement('div');
  counts.className='document-status-counts';
  const words=document.createElement('span');
  words.className='document-status-words';
  const characters=document.createElement('span');
  characters.className='document-status-characters';
  counts.append(words,characters);
  metrics.append(page,counts);

  const notices=document.createElement('div');
  notices.className='document-status-notices';
  const compilation=document.createElement('span');
  compilation.className='document-status-compile';
  compilation.setAttribute('role','status');
  compilation.hidden=true;
  const problems=document.createElement('button');
  problems.type='button';
  problems.className='document-status-problems';
  problems.hidden=true;
  problems.addEventListener('click',openProblems);
  notices.append(compilation,problems);

  const textOptions={blockSeparator:'\n',textSerializers:getTextSerializersFromSchema(editor.schema)};
  let language,numberFormat,wordSegmenter,graphemeSegmenter,frame=0;
  let countedDoc,total,selectionText,selected,richProblems=[];
  let diagnosticsTimer=0,lastScroll=0;
  let diagnosedDoc, diagnosedMissingStyle, missingStyle=missingLyryxStyle();
  let blockStatistics=new WeakMap();
  let compileError='';
  function updateCompilation() {
    compilation.hidden=!compileError;
    compilation.dataset.error=String(Boolean(compileError));
    compilation.textContent=compileError?t('编译失败','Compilation failed'):'';
    compilation.title=compileError;
    if(compileError)compilation.setAttribute('aria-label',compilation.textContent+' · '+compileError);
    else compilation.removeAttribute('aria-label');
  }
  function compileStatus(error) {
    if(compileError!==error){
      compileError=error;
      updateCompilation();
    }
  }

  function richText(doc,range) {
    return getTextBetween(doc,range,textOptions);
  }
  function countDocument(doc) {
    const result={wordCount:0,characterCount:0};
    doc.forEach((node,offset)=>{
      let count=blockStatistics.get(node);
      if(!count){
        count=statistics(richText(doc,{from:offset,to:offset+node.nodeSize}),wordSegmenter,graphemeSegmenter);
        blockStatistics.set(node,count);
      }
      result.wordCount+=count.wordCount;
      result.characterCount+=count.characterCount;
    });
    return result;
  }
  function render() {
    frame=0;
    if(language!==getLanguage()){
      language=getLanguage();
      numberFormat=new Intl.NumberFormat(language);
      wordSegmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(language,{granularity:'word'}):null;
      graphemeSegmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(language,{granularity:'grapheme'}):null;
      countedDoc=undefined;
      selectionText=undefined;
      blockStatistics=new WeakMap();
      updateCompilation();
    }
    const code=!sourceView.hidden?sourceView.editorView?.state:null;
    const native=getNative();
    const {doc,selection}=editor.state;
    const fullDocument=code?.doc??doc;

    if(countedDoc!==fullDocument){
      countedDoc=fullDocument;
      total=code?statistics(code.doc.toString(),wordSegmenter,graphemeSegmenter):countDocument(doc);
    }
    if(diagnosedDoc!==fullDocument||diagnosedMissingStyle!==missingStyle){
      diagnosedDoc=fullDocument;
      diagnosedMissingStyle=missingStyle;
      clearTimeout(diagnosticsTimer);
      if(!code&&paper.dataset.engine==='xelatex'&&doc.content.size>20000){
        const diagnose=()=>{
          if(editor.state.doc!==doc||!sourceView.hidden)return;
          const quiet=performance.now()-lastScroll;
          if(quiet<150){diagnosticsTimer=setTimeout(diagnose,150-quiet);return;}
          richProblems=sourceDiagnostics(getSource(),{missingLyryxStyle:missingStyle,environmentDefinitions:getEnvironmentDefinitions?.()??null});
          schedule();
        };
        diagnosticsTimer=setTimeout(diagnose,250);
      }else if(!code)richProblems=sourceDiagnostics(getSource(),{missingLyryxStyle:missingStyle,environmentDefinitions:getEnvironmentDefinitions?.()??null});
    }
    const diagnostics=code?sourceView.diagnostics:richProblems;
    const errors=diagnostics.filter(entry=>entry.severity==='error').length;
    const warnings=diagnostics.filter(entry=>entry.severity==='warning').length;
    const suggestions=showSuggestions()?diagnostics.filter(entry=>entry.severity==='suggestion').length:0;
    const errorCount=numberFormat.format(errors), warningCount=numberFormat.format(warnings);
    const errorLabel=t(errorCount+' 个错误',errorCount+(errors===1?' error':' errors'));
    const warningLabel=t(warningCount+' 个警告',warningCount+(warnings===1?' warning':' warnings'));
    const suggestionCount=numberFormat.format(suggestions);
    const suggestionLabel=t(suggestionCount+' 个建议',suggestionCount+(suggestions===1?' suggestion':' suggestions'));
    const infos=diagnostics.filter(entry=>entry.severity==='info').length;
    const infoCount=numberFormat.format(infos);
    const notices=[[errors,errorLabel,'error'],[warnings,warningLabel,'warning'],[infos,t(infoCount+' 条信息',infoCount+' info'),'info'],[suggestions,suggestionLabel,'suggestion']]
      .filter(([count])=>count);
    const label=notices.map(([,text])=>text).join(' · ');
    if(problems.textContent!==label){
      const count=(text,severity)=>{
        const node=document.createElement('span');
        node.dataset.severity=severity;
        node.textContent=text;
        return node;
      };
      problems.replaceChildren(...notices.flatMap(([,text,severity],index)=>
        index?[' · ',count(text,severity)]:[count(text,severity)]));
      problems.title=t('查看源码问题','Show source problems');
    }
    problems.hidden=!label;
    let activeText;
    if(code){
      const ranges=code.selection.ranges.filter(range=>!range.empty);
      if(ranges.length)activeText=ranges.map(range=>code.doc.sliceString(range.from,range.to)).join('\n');
    }else if(editor.isEditable){
      const nativeText=native?.statusSelection?.();
      if(nativeText!==undefined)activeText=nativeText??undefined;
      else if(!selection.empty)activeText=selection.ranges.map(({$from,$to})=>
        richText(doc,{from:$from.pos,to:$to.pos})).join('\n');
    }
    if(activeText!==selectionText){
      selectionText=activeText;
      selected=activeText===undefined?null:statistics(activeText,wordSegmenter,graphemeSegmenter);
    }
    const {wordCount,characterCount}=activeText===undefined?total:selected;
    const formattedWords=numberFormat.format(wordCount),formattedCharacters=numberFormat.format(characterCount);
    const wordLabel=t(formattedWords+' 词',formattedWords+(wordCount===1?' word':' words'));
    const charLabel=t(formattedCharacters+' 字符',formattedCharacters+(characterCount===1?' character':' characters'));
    counts.toggleAttribute('data-selection',activeText!==undefined);
    words.textContent=activeText===undefined?wordLabel:t('已选 '+wordLabel,wordLabel+' selected');
    characters.textContent=charLabel;
    words.dataset.short=activeText===undefined?wordLabel:t('已选 '+wordLabel,formattedWords+' selected');
    characters.dataset.short=t(charLabel,formattedCharacters+' chars');
    characters.setAttribute('aria-label',activeText===undefined?charLabel:t('已选 '+charLabel,charLabel+' selected'));
    counts.title=code?t('LaTeX 源码统计','LaTeX source statistics'):t('正文统计','Document text statistics');

    const nativePages=native?.statusPages?.();
    // The stack retains a geometry slot per physical page, including unmounted paper surfaces.
    const sheetSlots=paper.querySelector('.document-sheets')?.children??[];
    const surface=nativePages??(!paper.hidden&&(!code||sourceView.split)&&paper.dataset.pagination==='pages'?
      {viewport:code?sourceView.previewHost:main,sheets:sheetSlots,hasFolds:Boolean(paper.dataset.skippedPages)}:null);
    const current=surface&&visiblePage(surface);
    page.hidden=!current;
    if(current){
      const n=numberFormat.format(current.number),total=numberFormat.format(current.total);
      page.textContent=t('第 '+n+' 页，共 '+total+' 页','Page '+n+' of '+total);
      page.dataset.short=n+'/'+total;
    }
  }
  function schedule() {
    if(!frame)frame=requestAnimationFrame(render);
  }
  const update=({transaction})=>{if(transaction.docChanged||transaction.selectionSet)schedule();};
  editor.on('transaction',update);
  window.addEventListener('lineae-layout',schedule);
  window.addEventListener('resize',schedule);
  document.addEventListener('scroll',()=>{lastScroll=performance.now();schedule();},{capture:true,passive:true});
  schedule();
  return {metrics,notices,schedule,compileStatus,updatePackageProblems(){
    const missing=missingLyryxStyle();
    if(missing===missingStyle)return;
    missingStyle=missing;
    schedule();
  }};
}
