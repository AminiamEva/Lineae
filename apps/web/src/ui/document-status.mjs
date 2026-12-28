import {getTextBetween,getTextSerializersFromSchema} from '@tiptap/core';
import {getLanguage,t} from './i18n.mjs';
import {readingPageNumber} from '../typesetting/rtex/page-window.mjs';

function statistics(text,words,graphemes) {
  let wordCount=0;
  if(words){
    for(const segment of words.segment(text))if(segment.isWordLike)wordCount++;
  }else wordCount=text.match(/[\p{L}\p{N}]+/gu)?.length??0;
  const characters=text.replace(/[\r\n]/g,'');
  let characterCount=0,first='',last='';
  if(graphemes){
    for(const {segment} of graphemes.segment(characters)){
      first||=segment;
      last=segment;
      characterCount++;
    }
  }else for(const point of characters){
    first||=point;
    last=point;
    characterCount++;
  }
  return {wordCount,characterCount,first,last};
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

export function installDocumentStatus({editor,sourceView,paper,main,getNative,getFolio}) {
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
  const compilation=document.createElement('button');
  compilation.type='button';
  compilation.className='document-status-compile';
  compilation.setAttribute('aria-live','polite');
  compilation.setAttribute('aria-controls','source-problems-panel');
  compilation.addEventListener('click',()=>sourceView.showProblems());
  compilation.hidden=true;
  notices.append(compilation);

  const textOptions={blockSeparator:'\n',textSerializers:getTextSerializersFromSchema(editor.schema)};
  let language,numberFormat,wordSegmenter,graphemeSegmenter,frame=0;
  let countedDoc,total,selectionText,selected;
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
  // CodeMirror shares immutable Text subtrees across edits. Children are
  // separated by newlines, so words never straddle two children. Character
  // counts omit newlines first: recompute a whole subtree if joining its
  // edges might form one grapheme (combining marks, emoji sequences, ...).
  function countSource(doc) {
    const cached=blockStatistics.get(doc);
    if(cached)return cached;
    let result;
    if(doc.children){
      result={wordCount:0,characterCount:0,first:'',last:''};
      for(const child of doc.children){
        const part=countSource(child);
        if(!part.first)continue;
        const edge=result.last+part.first;
        if(result.last&&(graphemeSegmenter
          ? graphemeSegmenter.segment(edge).containing(result.last.length).index!==result.last.length
          : [...edge].length!==2)){
          result=null;
          break;
        }
        result.first||=part.first;
        result.last=part.last;
        result.wordCount+=part.wordCount;
        result.characterCount+=part.characterCount;
      }
    }
    result??=statistics(doc.toString(),wordSegmenter,graphemeSegmenter);
    blockStatistics.set(doc,result);
    return result;
  }
  function renderCounts(code,native) {
    const {doc,selection}=editor.state;
    const fullDocument=code?.doc??doc;

    if(countedDoc!==fullDocument){
      countedDoc=fullDocument;
      total=code?countSource(code.doc):countDocument(doc);
    }
    let activeText;
    if(code){
      const ranges=code.selection.ranges.filter(range=>!range.empty);
      if(ranges.length)activeText=ranges.map(range=>code.doc.sliceString(range.from,range.to));
    }else{
      const nativeText=native?.statusSelection?.();
      if(nativeText!==undefined)activeText=nativeText??undefined;
      else if(!selection.empty)activeText=selection.ranges.map(({$from,$to})=>
        richText(doc,{from:$from.pos,to:$to.pos}));
    }
    // Count non-contiguous ranges independently. Within a single
    // range keep the source counter's newline-elision semantics.
    if(Array.isArray(activeText)&&activeText.length===1)activeText=activeText[0];
    if(activeText!==selectionText){
      selectionText=activeText;
      selected={wordCount:0,characterCount:0};
      for(const text of Array.isArray(activeText)?activeText:[activeText]){
        if(!text)continue;
        const part=statistics(text,wordSegmenter,graphemeSegmenter);
        selected.wordCount+=part.wordCount;
        selected.characterCount+=part.characterCount;
      }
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
  }

  let countsDirty=true;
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
      countsDirty=true;
    }
    const code=!sourceView.hidden?sourceView.editorView?.state:null;
    const native=getNative();
    const nativePages=native?.statusPages?.();
    // The stack retains a geometry slot per physical page, including unmounted paper surfaces.
    const sheetSlots=paper.querySelector('.document-sheets')?.children??[];
    const surface=nativePages??(!paper.hidden&&(!code||sourceView.split)&&paper.dataset.pagination==='pages'?
      {viewport:code?sourceView.previewHost:main,sheets:sheetSlots,hasFolds:Boolean(paper.dataset.skippedPages)}:null);
    const folio=getFolio?.();
    const current=folio
      ? (folio.view!=='source'&&folio.page&&folio.pages?{number:folio.page,total:folio.pages}:null)
      : surface&&visiblePage(surface);
    const hidden=!current;
    if(page.hidden!==hidden)page.hidden=hidden;
    if(current){
      const n=numberFormat.format(current.number),total=numberFormat.format(current.total);
      const label=t('第 '+n+' 页，共 '+total+' 页','Page '+n+' of '+total);
      if(page.textContent!==label)page.textContent=label;
      if(page.dataset.short!==n+'/'+total)page.dataset.short=n+'/'+total;
    }
    if(countsDirty){
      countsDirty=false;
      renderCounts(code,native);
    }
  }
  function schedulePage() {
    if(!frame)frame=requestAnimationFrame(render);
  }
  function schedule() {
    countsDirty=true;
    schedulePage();
  }
  const update=({transaction})=>{if(transaction.docChanged||transaction.selectionSet)schedule();};
  editor.on('transaction',update);
  window.addEventListener('lineae-layout',schedule);
  window.addEventListener('resize',schedule);
  document.addEventListener('scroll',schedulePage,{capture:true,passive:true});
  schedule();
  return {metrics,counts,notices,schedule,compileStatus};
}
