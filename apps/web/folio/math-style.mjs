import {mathStyleControls,isCompleteMathSelection} from '../src/ui/math-float-toolbar.js';
import {localizeText} from '../src/ui/i18n.mjs';
import {group} from '../latex/tblr.mjs';

// Inline TeX defaults to textstyle, so displaystyle needs an explicit
// declaration. Keep an existing group local to the same expression.
function resize(body,size){
  const start=/^\s*/.exec(body)[0].length;
  const prefix=group(body,start)?.end===body.trimEnd().length?start+1:start;
  const rest=body.slice(prefix);
  const style=/^(\s*)\\(?:display|text|script|scriptscript)style\b/;
  if(style.test(rest))return body.slice(0,prefix)+rest.replace(style,'$1\\'+size);
  return '\\'+size+' '+body;
}

// The field owns its live selection. The outside paper selection is valid
// only while its exact source span is still selected in the current layout.
export function mathStyleBar(host,read,apply,finish){
  const bar=document.createElement('div');
  bar.className='math-float-toolbar';
  bar.hidden=true;
  document.body.append(bar);
  const events=new AbortController(),opts={signal:events.signal,capture:true};
  let language,target,drag,reveal,leave,choosing;
  const controls=mathStyleControls(bar,transform=>{
    if(choosing){
      const {field,value,selection}=choosing;
      choosing=null;
      if(!field.isConnected||field.value!==value)return hide();
      field.focus({preventScroll:true});
      field.selection=selection;
    }
    const latest=target&&read(target.entry,target.whole);
    if(!latest||latest.from!==target.from||latest.to!==target.to||latest.body!==target.body)return hide();
    const next=latest.cells?latest.cells(transform):transform(latest.body);
    if(next!=null&&next!==latest.body)apply(latest,next);
  },()=>false,null,(zh,en)=>localizeText(zh,en,document.documentElement.lang),resize);
  function hide(){
    clearTimeout(reveal);clearTimeout(leave);
    bar.hidden=true;target=choosing=null;
  }
  function over({left,right,top,bottom},event){
    return event.clientX>=left&&event.clientX<=right&&event.clientY>=top&&event.clientY<=bottom;
  }
  function show(){
    if(!target||drag!=null||!target.entry.field.isConnected)return;
    const next=read(target.entry,target.whole);
    if(!next||next.from!==target.from||next.to!==target.to||next.body!==target.body)return hide();
    if(language!==document.documentElement.lang){
      language=document.documentElement.lang;
      controls.buildBar();
    }
    const rect=target.entry.field.getBoundingClientRect();
    if(rect.bottom<0||rect.top>innerHeight||rect.right<0||rect.left>innerWidth)return hide();
    controls.fillFonts(target.body);
    const accents=bar.querySelector('.mft-accents');
    accents.hidden=true;
    const size=/^\{?\s*\\((?:display|text|script|scriptscript)style)\b/.exec(target.body);
    bar.querySelector('.mft-size').value=size?.[1]??(target.entry.node.display?'displaystyle':'textstyle');
    bar.hidden=false;
    const left=rect.left+rect.width/2-bar.offsetWidth/2;
    const above=rect.top-bar.offsetHeight-8;
    const top=above>6?above:Math.min(rect.bottom+8,innerHeight-bar.offsetHeight-6);
    bar.style.left=Math.max(6,Math.min(left,innerWidth-bar.offsetWidth-6))+'px';
    bar.style.top=Math.max(6,top)+'px';
    accents.classList.toggle('above',top+bar.offsetHeight+120>innerHeight&&top>120);
  }
  function schedule(){
    clearTimeout(reveal);
    if(drag==null)reveal=setTimeout(show,300);
  }
  function update(entry,whole=false){
    if(choosing&&entry===target?.entry)return;
    if(drag!=null){target=entry&&{entry,whole};return;}
    const next=entry&&read(entry,whole);
    if(!next)return hide();
    if(target?.entry===entry&&target.from===next.from&&target.to===next.to&&target.body===next.body)return;
    // MathLive serializes a single digit over another digit as \frac12.
    const full=next.body.replace(/(\\[dt]?frac)(\d)(\d)/g,'$1{$2}{$3}');
    if(!isCompleteMathSelection(full,0,full.length))return hide();
    target=next;
    if(bar.hidden)schedule();
    else show();
  }
  document.addEventListener('pointerdown',e=>{
    // MathLive collapses a selection when a native select takes focus.
    // Keep only this field's exact range until the matching change event.
    if(target&&!target.whole&&e.target.closest?.('.mft-size,.mft-color-custom')){
      const {field}=target.entry;
      choosing={field,value:field.value,selection:structuredClone(field.selection)};
    }
    if(bar.contains(e.target))return;
    if(e.button===0&&host.parentNode?.contains(e.target))drag=e.pointerId;
    hide();
  },opts);
  document.addEventListener('pointerup',e=>{
    if(drag!==e.pointerId)return;
    drag=null;
    if(target)update(target.entry,target.whole);
  },opts);
  const reset=()=>{drag=null;hide();};
  document.addEventListener('pointercancel',reset,opts);
  document.addEventListener('pointermove',e=>{
    if(!target||drag!=null)return;
    if(bar.contains(e.target)||over(target.entry.field.getBoundingClientRect(),e)){
      clearTimeout(leave);leave=null;
      if(bar.hidden&&!reveal)schedule();
    }else if(!bar.hidden&&!leave&&!bar.contains(document.activeElement)){
      leave=setTimeout(()=>{leave=null;bar.hidden=true;reveal=null;},150);
    }
  },opts);
  window.addEventListener('blur',()=>{if(!choosing)reset();},opts);
  window.addEventListener('resize',hide,opts);
  host.closest('#paper')?.addEventListener('scroll',hide,{signal:events.signal});
  bar.addEventListener('focusout',()=>queueMicrotask(()=>{
    if(!bar.contains(document.activeElement)&&!host.contains(document.activeElement))finish();
    choosing=null;
  }));
  return {update,hide,contains:element=>!!choosing||bar.contains(element),destroy(){
    reset();events.abort();bar.remove();
  }};
}
