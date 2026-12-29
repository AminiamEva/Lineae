import {footnoteDisplaySource,footnoteDisplayText,footnoteParts} from '../../latex/inline.mjs';

const mathNamespace='http://www.w3.org/1998/Math/MathML';

export function footnoteFormula(part) {
  try {
    const markup=globalThis.MathLive?.convertLatexToMathMl?.(part.latex);
    if(!markup)return null;
    // Parse off-document. Never attach HTML, external resources or event handlers.
    const parsed=new DOMParser().parseFromString('<math xmlns="'+mathNamespace+'">'+markup+'</math>','application/xml');
    const math=parsed.documentElement;
    if(math.namespaceURI!==mathNamespace || math.localName!=='math')return null;
    for(const child of math.querySelectorAll('*')){
      if(child.namespaceURI!==mathNamespace || !/^m[a-z]+$/.test(child.localName))return null;
      for(const attr of [...child.attributes]){
        if(!/^(?:stretchy|fence|separator|mathvariant|displaystyle|scriptlevel|linethickness|columnalign|rowspacing|columnspacing|accent|accentunder|width|height|depth|lspace|rspace)$/.test(attr.name))
          child.removeAttribute(attr.name);
      }
    }
    if(!math.firstElementChild)return null;
    if(part.delimiter==='$$'||part.delimiter==='\\[')math.setAttribute('displaystyle','true');
    math.setAttribute('aria-label',part.latex);
    return document.importNode(math,true);
  } catch {
    return null;
  }
}

// The footnote line breaker accepts strings, including joined footmisc notes.
// Give each formula a nonbreaking token only for this layout pass.
export function layoutFootnoteMath(entries,page,fontSize,baseline,zoom) {
  const formulas=[];
  let prefix='\ufffc';
  while(entries.some(entry=>entry.text.includes(prefix)))prefix+='\ufffc';
  for(const entry of entries){
    entry.text=footnoteParts(footnoteDisplaySource(entry.text)).map(part=>{
      if(part.text!=null)return footnoteDisplayText(part.text);
      const math=footnoteFormula(part);
      if(!math)return part.source;
      const index=formulas.push({math})-1;
      return prefix+index+prefix;
    }).join('');
  }
  if(!formulas.length)return null;
  const probe=document.createElement('div');
  probe.style.cssText='position:absolute;visibility:hidden;white-space:nowrap;font-size:'+fontSize+'px';
  probe.style.lineHeight=baseline+'px';
  const mark=document.createElement('sup');
  mark.textContent='1';
  probe.append(mark,'Ag');
  for(const {math} of formulas)probe.append(math);
  page.append(probe);
  const height=probe.getBoundingClientRect().height/zoom;
  for(const formula of formulas){
    const rect=formula.math.getBoundingClientRect();
    formula.width=rect.width/zoom;
  }
  probe.remove();
  const token=new RegExp(prefix+'([0-9]+)'+prefix,'g');
  return {
    height,
    measure(text,measureText){
      return text.split(token).reduce((width,value,index)=>
        width+(index%2?formulas[value].width:measureText(value)),0);
    },
    append(row,text){
      text.split(token).forEach((value,index)=>row.append(index%2?formulas[value].math.cloneNode(true):value));
    },
  };
}
