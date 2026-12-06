// Range rectangles describe a font box, not an alphabetic baseline. Measure
// the browser's actual font fallback and half-leading outside the editable DOM.
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const fontProperties=['fontStretch','fontVariant','fontVariationSettings','fontFeatureSettings','fontOpticalSizing','fontKerning','textRendering'];
export function editingCluster(text,index){
  if(index<0||index>=text.length)return null;
  const unit=text.charCodeAt(index);
  if(unit>=32&&unit<127&&(index===0||text.charCodeAt(index-1)<128)&&
    (index===text.length-1||text.charCodeAt(index+1)<128))return {segment:text[index],index};
  return graphemes.segment(text).containing(index);
}

export function nativeEditMetrics(doc) {
  const cache=new Map();
  const line=doc.createElement('span'),baseline=doc.createElement('i');
  const sample=doc.createTextNode('');
  line.setAttribute('aria-hidden','true');
  line.style.cssText='position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;white-space:pre;padding:0;border:0;';
  baseline.style.cssText='display:inline-block;width:1ex;height:0;vertical-align:baseline;';
  line.append(sample,baseline);
  const range=doc.createRange();
  const context=doc.createElement('canvas').getContext('2d');
  doc.fonts?.addEventListener('loading',()=>cache.clear());
  doc.fonts?.addEventListener('loadingdone',()=>cache.clear());
  return (element,character='M')=>{
    const style=getComputedStyle(element);
    const font=[style.fontStyle,style.fontWeight,style.fontSize+'/'+style.lineHeight,style.fontFamily].join(' ');
    const lang=element.closest('[lang]')?.lang??doc.documentElement.lang;
    const scale=element.currentCSSZoom||1;
    const bodyScale=doc.body.currentCSSZoom||1;
    const key=[font,scale,...fontProperties.map(p=>style[p]),lang,character].join('|');
    if(doc.fonts?.status!=='loading' && cache.has(key)){
      const result=cache.get(key);cache.delete(key);cache.set(key,result);
      return result;
    }
    line.style.font=font;
    // Font box hinting at the editor's actual zoom can differ from measuring
    // at 100% and scaling the result, particularly for the first CJK row.
    line.style.zoom=String(scale/bodyScale);
    for(const property of fontProperties)line.style[property]=style[property];
    line.lang=lang;
    sample.data=character||'M';
    doc.body.append(line);
    range.selectNodeContents(sample);
    const {top:y,width:ex}=baseline.getBoundingClientRect();
    context.font=[style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily].join(' ');
    context.fontStretch=style.fontStretch;
    context.fontKerning=style.fontKerning;
    context.textRendering=style.textRendering;
    const result={aboveRange:(y-range.getBoundingClientRect().top)/scale,aboveLine:(y-line.getBoundingClientRect().top)/scale,ex:ex/scale,
      inkAscent:context.measureText(character||'M').actualBoundingBoxAscent};
    line.remove();
    if(cache.size>=256)cache.delete(cache.keys().next().value);
    if(doc.fonts?.status!=='loading')cache.set(key,result);
    return result;
  };
}

// Find real ink at a model offset. Soft line breaks and justification widgets
// are view decorations and must never consume a character.
export function textBoundary(element,offset) {
  const doc=element.ownerDocument;
  const walker=doc.createTreeWalker(element,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{
    acceptNode(node){
      // The formula is one ProseMirror atom. Its handle and source text
      // inside the field must not advance offsets in the surrounding prose.
      if(node.parentElement?.closest('.math-inline,math-field'))return NodeFilter.FILTER_REJECT;
      if(node.nodeType===Node.TEXT_NODE)return NodeFilter.FILTER_ACCEPT;
      if(node.matches('.ProseMirror-widget,.ProseMirror-trailingBreak,.ProseMirror-separator'))return NodeFilter.FILTER_REJECT;
      if(node.matches('.math-inline,math-field,img'))return NodeFilter.FILTER_ACCEPT;
      if(node.matches('[contenteditable=false]'))return NodeFilter.FILTER_REJECT;
      return node.nodeName==='BR'?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP;
    },
  });
  const range=doc.createRange();
  let left=offset,last=null,node;
  while((node=walker.nextNode())){
    if(node.nodeType===Node.ELEMENT_NODE && node.nodeName!=='BR'){
      const field=node.matches('math-field')?node:node.querySelector('math-field');
      const ink=field?.shadowRoot?.querySelector('.ML__latex');
      const rect=(ink??node).getBoundingClientRect();
      const baseline=ink?.querySelector(':scope > .ML__strut')?.getBoundingClientRect().bottom;
      const point={x:left===0?rect.left:rect.right,top:rect.top,element:node,baseline};
      if(left===0)return point;
      left--;last=point;continue;
    }
    if(node.nodeName==='BR'){if(left===0)return last;left--;last=null;continue;}
    if(!node.length)continue;
    if(left>node.length){left-=node.length;continue;}
    const end=left===node.length,cluster=editingCluster(node.data,end?left-1:left);
    range.setStart(node,cluster.index);
    range.setEnd(node,cluster.index+cluster.segment.length);
    const rect=range.getBoundingClientRect();
    range.collapse(!end);
    const caret=range.getBoundingClientRect();
    // Chromium can give a collapsed caret the upstream side of a soft
    // wrap. Do not combine the previous line's x with the next glyph's y.
    const sameLine=caret.height && Math.min(caret.bottom,rect.bottom)-Math.max(caret.top,rect.top)>Math.min(caret.height,rect.height)/2;
    const trailing=!sameLine && end !== (getComputedStyle(node.parentElement).direction==='rtl');
    const point=rect.height?{x:sameLine?caret.left:trailing?rect.right:rect.left,top:rect.top,
      element:node.parentElement,char:cluster.segment}:null;
    if(!end)return point??last;
    last=point;left=0;
  }
  return last;
}
