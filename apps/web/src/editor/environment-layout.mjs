import {fullwidthOptions} from '../../latex/fullwidth.mjs';
import {xeLengthSp} from '../../latex/geometry.mjs';
import {listGeometryFor,setspaceBaseline} from '../../latex/typeset-layout.mjs';
import {loadEnvironmentDefinitions} from '../../latex/environment-definitions.mjs';
import {texDimension,xeDisplayParameters} from '../typesetting/paragraph-parameters.mjs';
import {lineBoxAscent} from '../typesetting/layout-geometry.js';
import {inkMetrics} from '../typesetting/paragraph-layout.js';
import {articleSideOptions,savedBoxCommand,savedBoxRegisters} from '../../latex/text-environments.mjs';
import {mathEditorSource} from '../../latex/math-environments.mjs';
import {readOverlayProfile,textblockMetrics} from '../../latex/page-overlays.mjs';
import {installMathFieldStyle} from './math-field-style.js';

const TEXPX=96/72.27;
function overlayPaperPoints(profile){
  const geometry=profile?.geometry;
  if(geometry&&!geometry.diagnostics?.length)
    return {width:geometry.paperWidth/65536,height:geometry.paperHeight/65536};
  const layout=profile?.pageLayout;
  return {width:layout?.paperWidth??0,height:layout?.paperHeight??0};
}

const savedBoxPreview=new WeakMap();
export function updateSavedBoxes(editable,preamble){
  const elements=editable.querySelectorAll(':scope > [data-kernel-savebox]');
  if(!elements.length)return;
  const registers=preamble===null?new Set():savedBoxRegisters(preamble),boxes=new Map();
  for(const element of elements){
    const {name,parts,unsupported,register}=savedBoxCommand(JSON.parse(element.dataset.rawSource));
    if(register&&preamble!==null)registers.add(name);
    const registered=registers.has(name);
    const declaration=registered&&(Boolean(parts)||unsupported||register);
    if(declaration&&!register)boxes.set(name,parts);
    const visible=registered&&!declaration?boxes.get(name):undefined;
    element.toggleAttribute('data-savebox-declaration',Boolean(declaration));
    element.toggleAttribute('data-savebox-visible',Boolean(visible));
    const key=JSON.stringify(visible??null);
    if(savedBoxPreview.get(element)===key)continue;
    savedBoxPreview.set(element,key);
    const preview=element.querySelector('[data-savebox-preview]');
    preview.replaceChildren();
    for(const part of visible??[]){
      if(part.math===undefined){preview.append(part.text);continue;}
      const field=document.createElement('math-field'),inline=document.createElement('span');
      inline.className='math-inline';
      field.setAttribute('read-only','');
      field.setAttribute('default-mode','inline-math');
      field.textContent=mathEditorSource(part.math,{inline:true});
      field.addEventListener('mount',()=>installMathFieldStyle(field),{once:true});
      inline.append(field);preview.append(inline);
    }
  }
}

// A box may only receive layout rules from complete, verified geometry. Until
// the owning step provides it, the last valid presentation is kept and no
// approximate width, border or padding is emitted.
export function verifiedBoxGeometry(element){
  if(element.dataset.boxContainer!=='true')return null;
  try{
    const value=JSON.parse(element.dataset.boxGeometry??'null');
    return value&&typeof value==='object'&&value.verified===true?value:null;
  }catch{return null;}
}

export function localEnvironmentRules(editable,preamble,profile){
  const containers=editable.querySelectorAll('[data-environment-parameters],[data-latex-environment="tightcenter"]');
  if(!containers.length)return '';
  const loaded=loadEnvironmentDefinitions(preamble);
  const overlayProfile=readOverlayProfile(preamble);
  const paper=overlayPaperPoints(profile);
  const outer=Number.parseFloat(profile.lineHeight)*96/72;
  const packageOptions=loaded.packages.find(pkg=>pkg.name==='fullwidth')?.options.join(',');
  const spaceOptions=loaded.packages.find(pkg=>pkg.name==='setspace')?.options.join(',').split(',').map(option=>option.trim());
  const rules=new Map();
  for(const element of containers){
    const name=element.dataset.latexEnvironment;
    const raw=element.dataset.environmentParameters;
    const params=JSON.parse(raw??'[]');
    const splitRaw=element.dataset.sidebysideSplit;
    const split=splitRaw!==undefined&&/^\d+$/.test(splitRaw)?Number(splitRaw):null;
    const selector='.document-page[data-engine="xelatex"] .ProseMirror [data-environment-source][data-latex-environment="'+CSS.escape(name)+'"]'+
      (raw?'[data-environment-parameters="'+CSS.escape(raw)+'"]':'')+
      (split!==null?'[data-sidebyside-split="'+split+'"]':'');
    if(rules.has(selector))continue;
    if(element.dataset.boxContainer==='true'){
      // Verified box geometry is consumed here. No partial box is styled as if
      // it were complete.
      const geometry=verifiedBoxGeometry(element);
      if(!geometry)continue;
      const sp=value=>Number(value)*96/72.27/65536;
      if(geometry.kind==='framed'){
        const sep=sp(geometry.frameSepSp), rule=sp(geometry.frameRuleSp);
        const outerAbove=sp(geometry.outerAboveSp), outerBelow=sp(geometry.outerBelowSp);
        if(geometry.horizontal==='bleed'){
          rules.set(selector,'box-sizing:content-box;width:auto;margin-inline:-'+sep+'px;'+
            'margin-block:'+outerAbove+'px '+outerBelow+'px;padding:'+sep+'px;'+
            'background-color:'+geometry.background);
        }else if(geometry.horizontal==='inset'){
          rules.set(selector,'box-sizing:border-box;width:100%;'+
            'margin-block:'+outerAbove+'px '+outerBelow+'px;padding:'+sep+'px;'+
            'background-color:'+geometry.background);
        }else if(geometry.horizontal==='leftbar'){
          rules.set(selector,'box-sizing:border-box;width:100%;'+
            'margin-block:'+outerAbove+'px '+outerBelow+'px;'+
            'padding-left:'+sp(geometry.leftGapSp)+'px;'+
            'border-left:'+sp(geometry.leftRuleSp)+'px solid currentColor');
        }
      }else if(geometry.kind==='mdframed'){
        const line=sp(geometry.lineWidthSp);
        const border=side=>geometry.lines?.[side]?line+'px':0;
        rules.set(selector,'box-sizing:border-box;width:100%;'+
          'margin-block:'+sp(geometry.skipAboveSp)+'px '+sp(geometry.skipBelowSp)+'px;'+
          'margin-inline:'+sp(geometry.outerLeftSp)+'px '+sp(geometry.outerRightSp)+'px;'+
          'padding:'+sp(geometry.innerTopSp)+'px '+sp(geometry.innerRightSp)+'px '+
          sp(geometry.innerBottomSp)+'px '+sp(geometry.innerLeftSp)+'px;'+
          'border-top:'+border('top')+' solid '+geometry.lineColor+';'+
          'border-right:'+border('right')+' solid '+geometry.lineColor+';'+
          'border-bottom:'+border('bottom')+' solid '+geometry.lineColor+';'+
          'border-left:'+border('left')+' solid '+geometry.lineColor+';'+
          'border-radius:'+sp(geometry.roundCornerAppliedSp??0)+'px;'+
          'background-color:'+geometry.backgroundColor);
      }else if(geometry.kind==='tcolorbox'){
        const rule=side=>sp(geometry.rules?.[side]??geometry.boxRuleSp);
        const width=geometry.widthMode==='literal'&&geometry.widthSp!=null
          ? sp(geometry.widthSp)+'px':'100%';
        rules.set(selector,'box-sizing:border-box;width:'+width+';'+
          'margin-block:'+sp(geometry.beforeSkipSp)+'px '+sp(geometry.afterSkipSp)+'px;'+
          'padding:'+sp(geometry.topSp+geometry.boxSepSp)+'px '+
          sp(geometry.rightSp+geometry.boxSepSp)+'px '+
          sp(geometry.bottomSp+geometry.boxSepSp)+'px '+
          sp(geometry.leftSp+geometry.boxSepSp)+'px;'+
          'border-style:solid;border-color:'+geometry.colFrame+';'+
          'border-width:'+rule('top')+'px '+rule('right')+'px '+
          rule('bottom')+'px '+rule('left')+'px;'+
          'border-radius:'+sp(geometry.arcSp)+'px;'+
          'background-color:'+geometry.colBack+';color:'+geometry.colUpper);
      }else if(geometry.kind==='raster'){
        rules.set(selector,'display:grid;box-sizing:border-box;'+
          'grid-template-columns:repeat('+geometry.columns+',minmax(0,1fr));'+
          'column-gap:'+sp(geometry.columnSkipSp)+'px;'+
          'row-gap:'+sp(geometry.rowSkipSp)+'px;'+
          'padding-inline:'+sp(geometry.leftSkipSp)+'px '+sp(geometry.rightSkipSp)+'px;'+
          'margin-block:'+sp(geometry.beforeSkipSp)+'px '+sp(geometry.afterSkipSp)+'px;'+
          'align-items:start');
      }
      continue;
    }
    if(name==='spacing'||name==='doublespace'){
      const factor=name==='spacing'?Number(params[0]):({11:1.618,12:1.655}[profile.classSize]??1.667);
      const baseline=setspaceBaseline(preamble,profile,factor);
      if(baseline===null)continue;
      rules.set(selector,'line-height:'+baseline+'pt;margin-block:'+(baseline*96/72-outer)/2+'px');
      const stretch=spaceOptions?.includes('nodisplayskipstretch')?1:factor;
      const display=xeDisplayParameters(profile.classSize,preamble);
      if(display.abovedisplayskip!==null&&display.belowdisplayskip!==null){
        rules.set(selector+' > .math-display','margin-block:'+display.abovedisplayskip*stretch+'px '+display.belowdisplayskip*stretch+'px');
      }
      if(display.abovedisplayshortskip!==null&&display.belowdisplayshortskip!==null){
        rules.set(selector+' > .math-display[data-display-skip="short"]',
          'margin-block:'+display.abovedisplayshortskip*stretch+'px '+display.belowdisplayshortskip*stretch+'px');
      }
      const single=setspaceBaseline(preamble,profile,1);
      if(single!==null)rules.set(selector+' :is(.document-image,.table-caption-widget,.tableWrapper,.footnote-node)','--tex-line-height:'+single+'pt;line-height:'+single+'pt');
    }else if(name==='minipage'||name==='varwidth'){
      const [outer='c',height,inner=outer]=params.slice(0,-1);
      const size=params.at(-1)?.trim()??'';
      const em=parseFloat(getComputedStyle(element).fontSize);
      const fraction=/^(\d*\.?\d+)?\\(?:line|text|column)width$/.exec(size);
      const dim=texDimension(size,em),vertical=texDimension(height,em);
      const width=fraction?Number(fraction[1]||1)*100+'%':dim===null?'100%':dim+'px';
      rules.set(selector,'margin:0;'+(name==='varwidth'?'max-width:'+width:'width:'+width)+
        (vertical===null?'':';min-height:'+vertical+'px;display:inline-flex;flex-direction:column;'+
          'justify-content:'+({t:'start',b:'end',c:'center',s:'space-between'}[inner]??'start')));
    }else if(name==='adjustwidth'||name==='adjustwidth*'){
      const [left,right]=params.map(value=>(xeLengthSp(value)??0)*96/72.27/65536+'px');
      rules.set(selector,'padding:0;border:0;margin:0 var(--adjustwidth-right,'+right+') 0 var(--adjustwidth-left,'+left+');'+
        '--adjustwidth-odd-left:'+left+';--adjustwidth-odd-right:'+right);
      rules.set(selector+' > p:first-child','text-indent:0');
    }else if(name==='fullwidth'){
      const options={...fullwidthOptions(packageOptions),...fullwidthOptions(params[0])};
      const em=parseFloat(getComputedStyle(element).fontSize);
      const length=(value,fallback)=>value==='0'?0:texDimension(value,em)??fallback;
      const defaultSkip=profile.classSize*96/72.27;
      const left=length(profile.twoside?options.innermargin:options.leftmargin,0);
      const right=length(profile.twoside?options.outermargin:options.rightmargin,0);
      const width=options.width&&options.width!=='\\linewidth'?length(options.width,element.parentElement.clientWidth)+'px':'100%';
      rules.set(selector,'width:'+width+';margin-inline-start:var(--fullwidth-shift,'+left+'px);'+
        'margin-block:calc('+length(options.skipabove,defaultSkip)+'px + var(--fullwidth-before,0px)) '+
        'calc('+length(options.skipbelow,defaultSkip)+'px + var(--fullwidth-after,0px));'+
        '--fullwidth-left:'+left+'px;--fullwidth-right:'+right+'px;'+
        '--fullwidth-twoside:'+(profile.twoside&&options.twosidemode!==false&&options.nobreak!==true?1:0)+';'+
        '--fullwidth-inner-top:'+length(options.innertopmargin,outer*.4)+'px;'+
        '--fullwidth-split-top:'+length(options.splittopskip,(parseFloat(listGeometryFor(preamble,'xelatex')?.topsep)||0)*96/72)+'px;'+
        '--fullwidth-split-bottom:'+length(options.splitbottomskip,0)+'px;'+
        '--fullwidth-atomic:'+(options.nobreak===true?1:0));
    }else if(name==='tightcenter'){
      rules.set(selector,'margin-block:'+outer*.25+'px');
    }else if(name==='textblock'||name==='textblock*'){
      // textpos absolute/overlay: the box leaves the page flow. Its paper
      // origin comes from the geometry model and \TPGrid, never from the body
      // margins; pagination writes the per-page translate.
      const metrics=textblockMetrics(params,overlayProfile.textpos,paper.width,paper.height);
      if(!metrics)continue;
      rules.set(selector,'position:relative;z-index:3;display:block;box-sizing:border-box;'+
        'height:0;min-height:0;overflow:visible;margin:0;padding:0;border:0;'+
        'width:'+(metrics.widthPt*TEXPX).toFixed(4)+'px');
    }else if(name==='articleside'){
      const options=articleSideOptions(params[0]??'')??{beforeSkip:null,afterSkip:null};
      const length=value=>value===null?0:(xeLengthSp(value)??0)*96/72.27/65536;
      const right=length('6cm'),gap=length('5mm');
      rules.set(selector,'display:flow-root;margin:0;margin-block:'+length(options.beforeSkip)+'px '+length(options.afterSkip)+'px;'+
        'padding:0;border:0;break-inside:avoid;');
      rules.set(selector+' > *','float:left;clear:left;width:calc(100% - '+(right+gap)+'px);');
      if(Number.isInteger(split))
        rules.set(selector+' > :nth-child(n+'+(split+1)+')','float:right;clear:right;width:'+right+'px;');
    }else if(name==='EnvFullwidth'){
      rules.set(selector,'margin-block:'+(12*TEXPX).toFixed(4)+'px 0;'+
        'margin-inline:calc(-1 * var(--list-leftmargin,0px)) calc(-1 * var(--list-rightmargin,0px));'+
        'padding:0;border:0;break-inside:avoid;');
    }else if(name==='vplace'){
      const value=(params[0]??'1').trim();
      const ratio=/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)?Number(value):1;
      rules.set(selector,'margin:0;padding:0;border:0;display:flex;flex-direction:column;'+
        '--vplace-before:'+ratio+';--vplace-after:1;');
    }
  }
  return [...rules].map(([selector,body])=>selector+'{'+body+'}').join('\n');
}

export function fullwidthBoundary(element,previous,next,partopsep){
  const first=element.firstElementChild,last=element.lastElementChild;
  const paragraphMetrics=(node,end=false)=>{
    if(!node?.matches('p')||node.querySelector('math-field,img,sup,sub'))return null;
    const range=document.createRange();
    range.selectNodeContents(node);
    const breaks=node.querySelectorAll('br,.tex-paragraph-break');
    const separator=end?[...breaks].at(-1):breaks[0];
    if(separator){
      if(end)range.setStartAfter(separator);else range.setEndBefore(separator);
    }
    const style=getComputedStyle(node),ink=inkMetrics(range.toString(),style);
    if(!ink)return null;
    const ascent=lineBoxAscent(node);
    return {ascent,descent:parseFloat(style.lineHeight)-ascent,ink};
  };
  const entry=paragraphMetrics(first),exit=paragraphMetrics(last,true);
  const before=paragraphMetrics(previous,true),after=paragraphMetrics(next);
  // fullwidth inserts a vbox inside a single hbox, then a zero-height rule.
  const lead=entry&&before?partopsep+96/72.27+before.ink.d+entry.ink.a-before.descent-entry.ascent:0;
  const trail=exit&&after?exit.ink.d+after.ink.a-exit.descent-after.ascent:0;
  return '--fullwidth-before:'+lead+'px;--fullwidth-after:'+trail+'px';
}
