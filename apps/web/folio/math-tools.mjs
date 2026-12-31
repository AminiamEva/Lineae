import {
  isCompleteMathSelection,wrapMath,toggleWrapMath,clearMathFont,setMathColor,classifyContent,
  MATH_ACCENTS,MATH_FONTS_ALPHA,MATH_FONTS_SYMBOL,MATH_SIZES,switchMatrixEnv
} from '../src/ui/math-float-toolbar.js';
import {LATEX_COLOR_SWATCHES} from '../src/ui/color-palette.js';
import {documentOpening} from '../latex/source-structure.mjs';
import {amsmathProviders,packageDeclarations} from '../latex/packages.mjs';
import {balanced} from './math-source.mjs';
import {parseDelimiterPair,wrapMathWithDelimiters} from '../latex/delimiters.mjs';

export const matrixNames=['matrix','pmatrix','bmatrix','Bmatrix','vmatrix','Vmatrix','smallmatrix'];
export const mathEnvironments=new Set([...matrixNames,'cases','aligned','gathered']);
const matrices=/\\(begin|end)\{([pbBvV]?matrix|smallmatrix)\}/g;
const styles=new Set([...MATH_ACCENTS,...MATH_FONTS_ALPHA,...MATH_FONTS_SYMBOL].map(([k])=>k));
const components=new Map([
  ['mathbb',['amsfonts','amssymb','unicode-math']],['mathfrak',['amsfonts','amssymb','unicode-math']],
  ['mathscr',['mathrsfs','unicode-math']],['textcolor',['xcolor','tikz','pgf','tcolorbox','xxcolor']],
  ...['boldsymbol','pmb','boxed',...mathEnvironments].map(k=>[k,['amsmath',...amsmathProviders]])
]);

// No cross-matrix replacements. For nested/sibling arrays use MathLive's
// active-cell commands only, leaving the enclosing environments intact.
export function matrixName(latex){
  const matches=[...latex.matchAll(matrices)];
  if(matches.length!==2||matches[0][1]!=='begin'||matches[1][1]!=='end'||matches[0][2]!==matches[1][2])return;
  if(/%|\\\\(?:begin|end)/.test(latex)||!balanced(latex))return;
  return matches[0][2];
}

export const liveColors=latex=>latex.replace(/\\textcolor\s*\[HTML\]\s*\{([0-9a-f]{6})\}/gi,
  (_,hex)=>'\\textcolor{#'+hex.toLowerCase()+'}');
export const texColors=latex=>latex.replace(/\\textcolor\s*\{#([0-9a-f]{6})\}/gi,
  (_,hex)=>'\\textcolor[HTML]{'+hex.toUpperCase()+'}');

export function completeSelection(latex,from,to){
  const part=latex.slice(from,to);
  if(!part.trim()||!balanced(part)||/\\(?:label|tag|notag|nonumber|placeholder)\b/.test(part))return false;
  // The shared completeness check, like MathLive, accepts xcolor's
  // projected argument form. Keep all splice offsets in authored TeX.
  // TeX pairs \left and \right independently of their glyphs ([a,b),
  // one-sided cases). Only normalize complete, known pairs for validation.
  let depth=0,invalid=false;
  const display=liveColors(part).replace(/\\(left|right)\s*(\\[A-Za-z]+|\\.|[()[\].|])/g,(token,side,sign)=>{
    if(!parseDelimiterPair(sign+' .'))return token;
    depth+=side==='left'?1:-1;
    if(depth<0)invalid=true;
    return '\\'+side+'.';
  });
  if(invalid||depth)return false;
  const inContext=latex.slice(0,from)+display+latex.slice(to);
  return isCompleteMathSelection(inContext,from+display.length-display.trimStart().length,from+display.trimEnd().length);
}

export function styledMath(latex,key,value){
  if(!completeSelection(latex,0,latex.length))return;
  if(key==='matrix'){
    if(!matrixName(latex))return;
    const pair=Array.isArray(value)&&value.length===2&&parseDelimiterPair(value.join(' '));
    if(!pair&&!matrixNames.includes(value))return;
    const next=switchMatrixEnv(latex,pair?'matrix':value);
    const [open,close]=next.matchAll(matrices);
    let head=next.slice(0,open.index),tail=next.slice(close.index+close[0].length);
    const body=next.slice(head.length,next.length-tail.length);
    // Replacing a pair created by the picker must not stack another pair.
    // Leave enclosing expressions and unknown delimiters untouched.
    const left=/\\left(\\[A-Za-z]+|\\.|.) $/.exec(head),right=/^ \\right(\\[A-Za-z]+|\\.|.)/.exec(tail);
    if(left&&right&&parseDelimiterPair(left[1]+' '+right[1])){
      head=head.slice(0,left.index);
      tail=tail.slice(right[0].length);
    }
    const result=pair?wrapMathWithDelimiters(pair,body):body;
    const space=/\\[a-zA-Z]+$/.test(result)&&/^[a-zA-Z]/.test(tail)?' ':'';
    return head+result+space+tail;
  }
  const piece=latex.trim();
  let replacement;
  if(key==='textcolor'){
    if(!LATEX_COLOR_SWATCHES.some(c=>c.name===value)&&!/^#[a-f0-9]{6}$/i.test(value))return;
    replacement=texColors(setMathColor(piece,value));
  }else if(key==='clear')replacement=texColors(clearMathFont(liveColors(piece)));
  else if(key==='underline')replacement=texColors(toggleWrapMath(liveColors(piece),'underline'));
  else if(key==='size'){
    if(!MATH_SIZES.includes(value))return;
    // A declaration inside a partial selection must stop before its sibling.
    const body=piece.replace(/^\\(?:display|text|script|scriptscript)style\b\s*/,'');
    replacement='\\'+value+' '+body;
  }else if(key==='boxed'||styles.has(key))replacement=wrapMath(piece,key);
  if(!replacement||!balanced(replacement))return;
  return latex.replace(piece,()=>replacement);
}

// Add packages only for gestures still present at commit. In a child file
// reject commands whose provider cannot be loaded from this transaction.
export function packageEdit(m,commands,latex,op){
  const needed=[...commands].filter(k=>mathEnvironments.has(k)?latex.includes('\\begin{'+k+'}'):
    components.has(k)&&new RegExp('\\\\'+k+'\\b').test(latex));
  if(!needed.length)return op;
  const ps=m.source.slice(0,m.doc.from),at=documentOpening(ps);
  const loaded=m.doc.inherited?.loaded??new Set(packageDeclarations(ps).filter(p=>p.scope==='document').map(p=>p.name));
  const missing=new Set();
  for(const key of needed){
    const providers=components.get(key);
    if(!providers.some(p=>loaded.has(p)))missing.add(providers[0]);
  }
  if(!missing.size)return op;
  if(at<0)return;
  const insert=Array.from(missing,p=>'\\usepackage{'+p+'}'+m.eol).join('');
  const shift=n=>n+insert.length;
  const change={...op,edits:[{from:at,to:at,insert},...op.edits],
    next:{anchor:shift(op.next.anchor),head:shift(op.next.head)}};
  if(op.splitDisplay)change.splitDisplay={from:shift(op.splitDisplay.from),to:shift(op.splitDisplay.to)};
  return change;
}

export function mathToolbar(t,apply){
  const bar=document.createElement('div');
  bar.className='folio-math-tools';bar.hidden=true;
  bar.setAttribute('role','toolbar');bar.setAttribute('aria-label',t('Math formatting','公式格式'));
  // Keep the MathLive selection alive when using this palette.
  bar.onmousedown=e=>e.preventDefault();
  let target,choice;
  function button(parent,key,label,title,value){
    const b=document.createElement('button');
    b.type='button';b.dataset.command=key;b.textContent=label;b.title=title;
    b.setAttribute('aria-label',title);
    b.onclick=()=>{if(target)apply(target,key,value);};
    parent.append(b);
    return b;
  }
  function group(){
    const block=document.createElement('div');bar.append(block);return block;
  }
  const colors=group();colors.className='folio-math-colors';
  for(const {name,hex} of LATEX_COLOR_SWATCHES)
    button(colors,'textcolor','',name,name).style.backgroundColor=hex;
  const custom=document.createElement('input');
  custom.type='color';custom.hidden=true;
  const picker=button(colors,'custom','',t('Custom color','自定义颜色'));
  picker.onclick=()=>{choice=target;custom.click();};
  custom.onchange=()=>{if(choice&&target)apply(choice,'textcolor',custom.value);};
  colors.append(custom);
  button(bar,'boxed',t('Box','框'),'\\boxed');
  button(bar,'underline','U','\\underline').style.textDecoration='underline';
  const fonts=group();
  const grids=[];
  function popover(key,title,items){
    const b=button(bar,key,title,title),grid=group();
    grid.hidden=true;grid.className='folio-math-grid';grids.push(grid);
    b.onclick=()=>{
      const open=grid.hidden;
      for(const other of grids){
        other.hidden=other!==grid||!open;
        other.previousElementSibling.setAttribute('aria-expanded',String(!other.hidden));
      }
    };
    for(const [command,glyph] of items){
      const item=button(grid,key==='size'?key:command,glyph,'\\'+command,command);
      item.addEventListener('click',()=>grid.hidden=true);
    }
  }
  popover('size',t('Size','字号'),MATH_SIZES.map(name=>[name,name.slice(0,-5)]));
  popover('accent',t('Accents','重音'),MATH_ACCENTS);
  document.body.append(bar);
  function hide(){
    target=choice=null;bar.hidden=true;
    for(const grid of grids)grid.hidden=true;
  }
  function position(){
    if(!target)return;
    const rect=target.anchor.getBoundingClientRect();
    if(!rect.width||!rect.height||rect.bottom<0||rect.top>innerHeight)return hide();
    bar.hidden=false;
    bar.style.left=Math.max(6,Math.min(innerWidth-bar.offsetWidth-6,rect.left+(rect.width-bar.offsetWidth)/2))+'px';
    bar.style.top=(rect.top>bar.offsetHeight+8?rect.top-bar.offsetHeight-6:rect.bottom+6)+'px';
  }
  const events=new AbortController(),{signal}=events;
  window.addEventListener('scroll',position,{capture:true,passive:true,signal});
  window.addEventListener('resize',position,{signal});
  document.addEventListener('pointerdown',e=>{if(!bar.contains(e.target))hide();},{capture:true,signal});
  return {
    show(next){
      if(!next)return hide();
      const kind=classifyContent(liveColors(next.source));
      if(kind!==fonts.dataset.kind){
        fonts.dataset.kind=kind;fonts.replaceChildren();
        for(const [command,glyph] of kind==='alpha'?MATH_FONTS_ALPHA:MATH_FONTS_SYMBOL)
          button(fonts,command,glyph,'\\'+command);
        button(fonts,'clear','×',t('Clear font style','清除公式字体'));
      }
      target=next;
      position();
    },
    hide,
    destroy(){events.abort();bar.remove();}
  };
}
