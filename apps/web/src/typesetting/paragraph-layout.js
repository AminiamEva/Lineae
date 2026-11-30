import {createFontMeasurement,fontMeasurementStyle,xeMathLayout12,xeMathWidth12} from './font-measurement.mjs';
import {layoutScale,lineBoxAscent} from './layout-geometry.js';
import {fandolPairs} from './fandol-pairs.mjs';
import {fandolPunctuation} from './fandol-punctuation.mjs';
import {interwordGlue,paragraphParameters,resolveCjkOptions,texDimension} from './paragraph-parameters.mjs';
import {resolveChineseProfile} from '../../latex/chinese-profile.mjs';
import {columnSpecs} from '../../latex/table-spans.mjs';
import {englishHyphenation} from './english-hyphenation.mjs';
import {TextSelection,Plugin,PluginKey} from '@tiptap/pm/state';
import {StepMap} from '@tiptap/pm/transform';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {optimumParagraph} from './optimum-paragraph.mjs';
import {containsCjk,isCjk,isCjkPunctuation,isMiddlePunct,isOpening,isClosing,parseCjkClassDeclarations} from './cjk-characters.mjs';
import {ctexCjkGlue,evaluateCjkGlue,zijuFraction} from './cjk-glue.mjs';
import {resolvePunctuationStyle,punctuationMetrics,pairKerning,punctuationBreakRules} from './cjk-punctuation.mjs';
import {changedTextblocks} from '../editor/changed-textblocks.mjs';
import {setFormulaProfile} from '../editor/math-field-style.js';
import {verticalCaretTarget} from './vertical-caret.mjs';

const key=new PluginKey('texParagraphLayout');
const canvas=typeof document==='undefined'?null:document.createElement('canvas');
const context=canvas?.getContext('2d');
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
function textPieces(text,runs,metric){
  const paragraphTokens=metric?/[A-Za-z]+|[^\S\n\u00a0]+|\n|[^]/gu:/---|--|[A-Za-z]+|[^\S\n\u00a0]+|\n|[^]/gu;
  const pieces=[];
  let start=0;
  function ordinary(end){
    for(const match of text.slice(start,end).matchAll(paragraphTokens)){
      match.index+=start;
      pieces.push(match);
    }
  }
  for(const run of runs){
    if(!run.breakable)continue;
    ordinary(run.from);
    for(const {segment,index} of graphemes.segment(text.slice(run.from,run.to))){
      pieces.push({0:segment,index:run.from+index,breakable:true,breakAfter:run.from+index+segment.length<run.to});
    }
    start=run.to;
  }
  ordinary(text.length);
  return pieces;
}
function cssLengthPx(value){
  const match=/^\s*(\d+(?:\.\d+)?)\s*(px|pt|in|cm|mm)\s*$/.exec(String(value??''));
  if(!match)return 0;
  return Number(match[1])*{px:1,pt:4/3,in:96,cm:96/2.54,mm:96/25.4}[match[2]];
}
function wrapWidthPx(value,baseWidth){
  const relative=/^\s*(\d*(?:\.\d+)?)\s*\\(?:textwidth|linewidth|columnwidth)\s*$/.exec(String(value??''));
  if(relative)return (relative[1]?Number(relative[1]):1)*baseWidth;
  return cssLengthPx(value);
}
function elementTranslateY(element){
  const value=getComputedStyle(element).translate;
  if(!value||value==='none')return 0;
  const parts=value.match(/-?(?:\d+\.?\d*|\.\d+)(?:px)?/g)??[];
  return parts.length>1?Number.parseFloat(parts[1])||0:0;
}
function prepareTokens(editor,node,start,element,options,profile,metric,lineWidth,computed=getComputedStyle(element),zoom=layoutScale(element.closest('.document-page'))){
  const runs=[],atoms=new Map();let text='';
  const style=fontMeasurementStyle(computed);
  const styles=new Map([[element,style]]);
  node.forEach((child,offset)=>{
    const from=start+1+offset;
    if(child.isText){
      const breakable=child.marks?.some(mark=>mark.type.name==='breakableWord');
      const point=editor.view.domAtPos(from,breakable?1:0),dom=point.node.nodeType===3?point.node.parentElement:point.node;
      const owner=dom.closest('.tex-word-glue,.tex-cjk-punctuation')?.parentElement??dom;
      if(!styles.has(owner))styles.set(owner,fontMeasurementStyle(getComputedStyle(owner)));
      runs.push({from:text.length,to:text.length+child.text.length,breakable,style:styles.get(owner)});text+=child.text;
    }else if(child.type.name==='hardBreak'){text+='\n';}
    else if(child.isInline){const dom=editor.view.nodeDOM(from),mathLayout=profile.engine==='xelatex'&&child.type.name==='math'?xeMathLayout12(child.attrs.latex,parseFloat(style.fontSize)):null;atoms.set(text.length,{from,kind:child.type.name,simpleMath:child.type.name==='math'&&/^[A-Za-z0-9]$/.test(child.attrs.latex),size:child.nodeSize,width:dom?.getBoundingClientRect().width??0,mathWidth:mathLayout?.width??null,mathStretch:mathLayout?.stretch??0,mathShrink:mathLayout?.shrink??0});text+='\ufffc'.repeat(child.nodeSize);}
  });
  // Runs are sorted and disjoint. A word split by a mark can span several.
  const firstRun=offset=>{
    let low=0,high=runs.length;
    while(low<high){
      const mid=(low+high)>>>1;
      if(runs[mid].to<=offset)low=mid+1;else high=mid;
    }
    return low;
  };
  const styleAt=offset=>{
    const run=runs[firstRun(offset)];
    return run && run.from<=offset ? run.style : style;
  };
  const chinese=containsCjk(text),baseline=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.2;
  const cjkFamily=(node.type.name==='heading'&&computed.getPropertyValue('--tex-heading-cjk-family'))||computed.getPropertyValue('--tex-cjk-font-family')||profile.cjk?.family||'FandolSong';
  const em=parseFloat(style.fontSize)||16;
  const cjkContext={em,ccwd:em,baselineskip:baseline};
  const ziju=zijuFraction(options.ziju,cjkContext);
  const punctStyle=resolvePunctuationStyle(options.punctStyle,options.punctOverrides,options.rubberPunctSkip);
  const calibratedFont=/FandolSong/i.test(cjkFamily);
  const cjkChar=options.cjkClassify?value=>{const type=options.cjkClassify(value);return type==='CJK'||type==='HangulJamo';}:isCjk;
  const pieces=textPieces(text,runs,metric);
  const lastContent=options.checkSingle?pieces.findLastIndex(piece=>/\S/u.test(piece[0])):-1;
  return shapeTokens;

  function shapeTokens(measure){
    const width=(value,offset)=>{
      const end=offset+value.length;
      let result=0;
      for(let i=firstRun(offset);i<runs.length && runs[i].from<end;i++){
        const run=runs[i],from=Math.max(offset,run.from),to=Math.min(end,run.to);
        result+=measure(value.slice(from-offset,to-offset),run.style);
      }
      return result;
    };
    const items=[];const emit=item=>items.push(item);let spaceFactor=1000;
    const updateFactor=character=>{const code=/[A-Z]/.test(character)?999:/[.!?]/.test(character)?3000:character===':'?2000:character===';'?1500:character===','?1250:/[)\]\"']/.test(character)?0:1000;if(code)spaceFactor=code>1000&&spaceFactor<1000?1000:code;};
    const cjkCjkGlue=(localEm,localStyle)=>{
      const context={linewidth:options.linewidthPx??0,ccwd:localEm,linestretch:options.linestretch,ziju,parindent:options.parindentPx??0,baselineskip:baseline,linespread:options.linespread??1,glueTouched:options.cjkGlueTouched};
      const glue=options.ctex?ctexCjkGlue(context):null;
      return glue??evaluateCjkGlue(options.cjkGlue,{space:measure(' ',localStyle),em:localEm,ccwd:localEm,baselineskip:baseline,zijuPx:ziju*localEm});
    };
    for(let n=0;n<pieces.length;n++){
      const match=pieces[n],value=match[0],at=match.index,from=start+1+at,local=styleAt(at);
      const em = parseFloat(local.fontSize);
      const symbol = piece => atoms.get(piece?.index)?.kind === 'math' ? '$x$' : piece?.[0];
      if (metric && n > 0) {
        const boundary = profile.cjk.boundary(metric, symbol(pieces[n-1]), symbol(match), em, lineWidth);
        if (boundary) {
          const {cost, ...glue} = boundary;
          if (cost) emit({type:'penalty', width:0, cost, from, to:from});
          emit({type:'glue', ...glue, from, to:from, cjk:true});
        }
      }
      if(value==='\ufffc'){
        const atom=atoms.get(at);if(atom)emit({type:'box',width:atom.mathWidth??atom.width/zoom,stretch:atom.mathStretch,shrink:atom.mathShrink,from,to:from+atom.size,simpleMath:metric&&atom.simpleMath,mathWidth:atom.mathWidth});
        if(!metric&&atom?.kind==='math'&&cjkChar(pieces[n+1]?.[0]??'')){
          const localEm=parseFloat(local.fontSize)||em;
          const glue=evaluateCjkGlue(options.cjkEcGlue,{space:measure(' ',local),em:localEm,ccwd:localEm,baselineskip:baseline,zijuPx:ziju*localEm});
          if(glue.width||glue.stretch||glue.shrink){if(!options.ctex||options.cjkEcGlueTouched)emit({type:'penalty',width:0,cost:10000,from:from+atom.size,to:from+atom.size});emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from:from+atom.size,to:from+atom.size,cjk:true});}
        }
        continue;
      }
      if(value==='\n'){emit({type:'glue',width:0,stretch:1e10,shrink:0,from,to:from});emit({type:'penalty',width:0,cost:-10000,from:from+1,to:from+1,forced:true});continue;}
      if(!metric&&value==='\u00a0'){
        const space=measure(' ',local),localEm=parseFloat(local.fontSize)||em,skip=options.spaceSkip;
        const factor=options.frenchSpacing?1:spaceFactor/1000;
        const extra=spaceFactor>=2000&&!options.frenchSpacing;
        emit({type:'penalty',width:0,cost:10000,from,to:from});
        emit({type:'glue',...interwordGlue({space,em:localEm,skip,factor,extra,profile}),from,to:from+1,spaceWidth:measure(value,local)});
        continue;
      }
      if(/^\s+$/u.test(value)&&value!=='\u00a0'){
        const previousToken=pieces[n-1]?.[0]??'',nextToken=pieces[n+1]?.[0]??'',localEm=parseFloat(local.fontSize)||em;
        const previousCjk=cjkChar(previousToken),nextCjk=cjkChar(nextToken);
        // CJKspace=false drops CJK–CJK source spaces, leaving only the CJK glue.
        if(previousCjk&&nextCjk&&!options.cjkSpace){
          const glue=cjkCjkGlue(localEm,local);
          emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from,to:from,cjk:true});
          continue;
        }
        // xCJKecglue replaces spaces at CJK boundaries with the non-breaking ecglue.
        if(options.xCJKecGlue&&(previousCjk||nextCjk)){
          const glue=evaluateCjkGlue(options.cjkEcGlue,{space:measure(' ',local),em:localEm,ccwd:localEm,baselineskip:baseline,zijuPx:ziju*localEm});
          if(glue.width||glue.stretch||glue.shrink){emit({type:'penalty',width:0,cost:10000,from,to:from});emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from,to:from,cjk:true});continue;}
        }
        const space=measure(' ',local),em=parseFloat(local.fontSize),skip=options.spaceSkip;
        const factor = options.frenchSpacing ? 1 : spaceFactor / 1000;
        const extra = spaceFactor >= 2000 && !options.frenchSpacing;
        emit({type:'glue', ...interwordGlue({space, em, skip, factor, extra, profile}), from, to:from+value.length,spaceWidth:space});
        continue;
      }
      const jfmBox = metric && profile.cjk.box(metric, value, em);
      if(match.breakable){
        // The source wrapper separates whole graphemes. Its two opposite
        // glues cancel unless TeX takes the break, leaving 1em at line end.
        const to=from+value.length;
        emit({type:'box',width:measure(value,local),from,to});
        if(match.breakAfter)emit({type:'penalty',width:0,breakStretch:em,cost:0,from:to,to});
      } else if (jfmBox) {
        const font = [local.fontStyle,local.fontWeight,local.fontSize,cjkFamily].join(' ');
        const before = -jfmBox.offset;
        const after = measure(value,local,font) - jfmBox.width - before;
        emit({type:'box',width:jfmBox.width,from,to:from+value.length,punctuation:true,before,after,font});
      } else if(!metric&&chinese&&isCjkPunctuation(value)){
        const font=[local.fontStyle,local.fontWeight,local.fontSize,cjkFamily].join(' ');context.font=font;
        const metrics=context.measureText(value),localEm=parseFloat(local.fontSize),weight=Number(local.fontWeight)>=600?'bold':'regular';
        const calibrated=options.punctuationMetrics?.[value]??(calibratedFont?fandolPunctuation[weight][value]:null);
        const {before,after,boxWidth}=punctuationMetrics({character:value,style:punctStyle,calibrated,metrics,em:localEm,opening:isOpening(value),closing:isClosing(value)});
        const punctRatio=isMiddlePunct(value)?punctStyle.mixedPunctRatio:punctStyle.fixedPunctRatio;
        const beforeShrink=calibrated?.leftShrink==null?Math.min(localEm/2,before):calibrated.leftShrink*localEm*punctRatio;
        const afterShrink=calibrated?.rightShrink==null?Math.min(localEm/2,after):calibrated.rightShrink*localEm*punctRatio;
        const previous=pieces[n-1]?.[0];
        const previousPunct=isCjkPunctuation(previous??'');
        const rules=punctuationBreakRules(value,{previous:previous??'',allowBreakBetweenPuncts:options.allowBreakBetweenPuncts});
        const calibratedPair=previousPunct?(options.punctuationPairs?.[previous+value]??(calibratedFont?fandolPairs[weight][previous+value]:null)):null;
        const kern=pairKerning(calibratedPair,punctStyle);
        if(kern){
          let restoredAfter=0;
          while(items.at(-1)?.type==='glue'&&items.at(-1).from===from){
            const removed=items.pop();
            if(options.punctuationPairs?.[previous+value])restoredAfter+=removed.width;
          }
          if(restoredAfter&&items.at(-1)?.punctuation){
            items.at(-1).width+=restoredAfter;
            items.at(-1).after=0;
          }
          emit({type:'penalty',width:0,cost:10000,from,to:from});
          emit({type:'glue',width:kern.width*localEm,stretch:kern.stretch*localEm,shrink:kern.shrink*localEm,from,to:from,cjk:true});
        }else if(n>0&&previous!=='\n'&&rules.noBreakBefore){
          emit({type:'penalty',width:0,cost:10000,from,to:from});
        }
        if(before&&!kern&&n>0&&previous!=='\n')emit({type:'glue',width:before,stretch:0,shrink:beforeShrink,from,to:from,cjk:true});
        emit({type:'box',width:boxWidth,from,to:from+value.length,punctuation:true,before,after,font,checkFullRight:Boolean(options.checkFullRight)});
        if(after)emit({type:'glue',width:after,stretch:0,shrink:afterShrink,from:from+value.length,to:from+value.length,cjk:true});
        // 行尾禁则: an opening punctuation may not end a line.
        if(rules.noBreakAfter&&pieces[n+1]&&!/^\s*$/.test(pieces[n+1][0]))emit({type:'penalty',width:0,cost:10000,from:from+value.length,to:from+value.length});
      }else if(/^[A-Za-z]{5,}$/.test(value)){
        const exception=options.exceptions.get(value.toLowerCase());
        const parts=exception?exception.map((part,i)=>value.slice(exception.slice(0,i).join('').length,exception.slice(0,i+1).join('').length)):profile.englishHyphenation(value,{leftMin:options.leftHyphenMin,rightMin:options.rightHyphenMin});let position=0;
        for(let i=0;i<parts.length;i++){
          const part=parts[i];emit({type:'box',width:width(value.slice(0,position+part.length),at)-width(value.slice(0,position),at),from:from+position,to:from+position+part.length});position+=part.length;
          if(i<parts.length-1&&position>=options.leftHyphenMin&&value.length-position>=options.rightHyphenMin)emit({type:'penalty',width:measure('-',styleAt(at+position)),cost:options.hyphenPenalty,hyphen:true,from:from+position,to:from+position});
        }
      }else if(!metric&&(value==='--'||value==='---')){
        emit({type:'box',width:measure(value==='--'?'–':'—',local),from,to:from+value.length,dashLigature:true});
        emit({type:'penalty',width:0,cost:0,from:from+value.length,to:from+value.length});
      }else {
        const previous = pieces[n-1]?.[0];
        // Keep the kern across the word/punctuation token boundary (e.g. y.).
        // The browser shapes both characters in the same uninterrupted run.
        const advance = profile.engine === 'lualatex' && /^[A-Za-z]+$/.test(previous ?? '') && /^[.,:;!?]$/.test(value)
          ? width(previous + value, at-previous.length) - width(previous, at-previous.length) : width(value,at);
        emit({type:'box',width:advance,from,to:from+value.length});
      }
      updateFactor(value.at(-1));
      const next=pieces[n+1]?.[0];
      if(!metric&&next&&!(isCjkPunctuation(value)&&isCjkPunctuation(next))&&value!=='\u00a0'&&next!=='\u00a0'&&!/\s/.test(next)&&!isClosing(next)&&!isOpening(value)&&(cjkChar(value)||cjkChar(next)||isCjkPunctuation(value)||isCjkPunctuation(next))){
        const localEm=parseFloat(local.fontSize)||em;
        const valueCjk=cjkChar(value),nextCjk=cjkChar(next);
        const nextMath=atoms.get(pieces[n+1]?.index)?.kind==='math';
        const nextRef=atoms.get(pieces[n+1]?.index)?.kind==='ref';
        const refOutgoing=atoms.get(at)?.kind==='ref';
        const mixed=(valueCjk&&(/^[A-Za-z0-9]/.test(next)||nextMath||nextRef))||(/[A-Za-z0-9]$/.test(value)&&nextCjk);
        // A \ref is an hbox: xeCJK adds ecglue before it, but none after it.
        if(!refOutgoing&&valueCjk&&nextCjk){
          const glue=cjkCjkGlue(localEm,local);
          emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from:from+value.length,to:from+value.length,cjk:true});
          // CheckSingle: discourage the break that leaves one Han character alone.
          if(options.checkSingle&&n+2>lastContent)emit({type:'penalty',width:0,cost:10000,from:from+value.length,to:from+value.length});
        }else if(!refOutgoing&&mixed){
          const glue=evaluateCjkGlue(options.cjkEcGlue,{space:measure(' ',local),em:localEm,ccwd:localEm,baselineskip:baseline,zijuPx:ziju*localEm});
          if(glue.width||glue.stretch||glue.shrink){if(!options.ctex||options.cjkEcGlueTouched)emit({type:'penalty',width:0,cost:10000,from:from+value.length,to:from+value.length});emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from:from+value.length,to:from+value.length,cjk:true});}
        }else if(!refOutgoing&&(valueCjk||isCjkPunctuation(value))&&(nextCjk||isCjkPunctuation(next))){
          const glue=cjkCjkGlue(localEm,local);
          emit({type:'glue',width:glue.width,stretch:glue.stretch,shrink:glue.shrink,from:from+value.length,to:from+value.length,cjk:true});
        }
      }
    }
    // TeX discards trailing glue, but the editor still has a caret stop on
    // each side of a literal source space. Preserve those DOM positions.
    const trailingSpaces=[];
    while(items.at(-1)?.type==='glue'){
      const glue=items.pop();
      if(glue.to>glue.from)trailingSpaces.push(glue);
    }
    const end=start+node.nodeSize-1;
    emit({type:'glue',width:0,stretch:1e10,shrink:0,from:end,to:end});emit({type:'penalty',width:0,cost:-10000,from:end,to:end});
    return {items,trailingSpaces,style};
  }
}
function layoutXeCaption(dom,options,profile,metric,fontMetrics){
  const {measure}=fontMetrics;
  const caption=dom.querySelector(':scope > figcaption');
  const captionText=caption?.querySelector(':scope > .document-caption-text');
  if(!captionText||dom.dataset.subfigure==='true')return;
  captionText.style.removeProperty('white-space');
  captionText.querySelectorAll('br[data-tex-caption-break],span[data-tex-caption-glue]').forEach(node=>node.remove());
  captionText.querySelectorAll('span[data-tex-caption-punctuation],span[data-tex-caption-word-glue],span[data-tex-caption-box]').forEach(span=>span.replaceWith(...span.childNodes));
  captionText.normalize();
  if(!containsCjk(captionText.textContent))return;
  const em=parseFloat(getComputedStyle(captionText).fontSize);
  if([...captionText.querySelectorAll('math-field')].some(field=>xeMathWidth12(field.value,em)===null))return;
  const segments=[],textPositions=new Map(),mathPositions=new Map();
  let size=0;
  for(const child of [...captionText.childNodes]){
    if(child.nodeType===Node.TEXT_NODE){
      const offset=size;
      for(let index=0;index<=child.data.length;index++)textPositions.set(1+offset+index,{node:child,offset:index});
      segments.push({offset,size:child.data.length,text:child.data,node:child});
      size+=child.data.length;
    }else if(child.nodeName==='BR'){
      segments.push({offset:size,size:1,break:true,node:child});size++;
    }else if(child.nodeName==='MATH-FIELD'){
      mathPositions.set(1+size,child);
      segments.push({offset:size,size:1,math:true,node:child});size++;
    }
  }
  const virtualNode={
    type:{name:'caption'},nodeSize:size+2,
    forEach(callback){for(const segment of segments){
      if(segment.text!==undefined)callback({isText:true,text:segment.text,nodeSize:segment.size},segment.offset);
      else if(segment.math)callback({isText:false,isInline:true,type:{name:'math'},attrs:{latex:segment.node.value},nodeSize:1},segment.offset);
      else callback({isText:false,isInline:true,type:{name:'hardBreak'},nodeSize:1},segment.offset);
    }}
  };
  const virtualEditor={view:{
    domAtPos:position=>textPositions.get(position),
    nodeDOM:position=>mathPositions.get(position)
  }};
  const label=caption.querySelector(':scope > .document-caption-label');
  const numbered=caption.dataset.captionNumbered==='true';
  let labelCalibration=null,labelItems=[];
  if(numbered&&caption.dataset.captionName==='图'){
    const labelStyle=getComputedStyle(label),space=measure(' ',labelStyle);
    const glue=evaluateCjkGlue(options.cjkEcGlue,{space,em,ccwd:em,baselineskip:parseFloat(getComputedStyle(captionText).lineHeight)||em,zijuPx:0});
    const separator={width:5.216,stretch:3.91199,shrink:.652};
    const content=getComputedStyle(label,'::before').content.replace(/^(['"])(.*)\1$/, '$2');
    const suffix=/^图\s+(.+)$/.exec(content)?.[1]??'';
    labelCalibration={labelStyle,space,glue,separator};
    labelItems=[
      {type:'box',width:measure('图',labelStyle),label:true},
      {type:'penalty',width:0,cost:10000,label:true},
      {type:'glue',...glue,label:true,labelBoundary:true},
      {type:'box',width:measure(suffix,labelStyle),label:true},
      {type:'glue',width:separator.width*96/72.27,stretch:separator.stretch*96/72.27,shrink:separator.shrink*96/72.27,label:true,labelSeparator:true},
      {type:'penalty',width:0,cost:10000,label:true},
    ];
  }
  const baseWidth=caption.clientWidth;
  const indent=numbered&&!labelItems.length?(label.getBoundingClientRect().width/zoom+(parseFloat(getComputedStyle(label).marginRight)||0)):0;
  const captionOptions={...options,linewidthPx:baseWidth,parindentPx:indent};
  const cjkFamily=getComputedStyle(captionText).getPropertyValue('--tex-cjk-font-family')||profile.cjk?.family||'FandolSong';
  if(/SimSun/i.test(cjkFamily)){
    captionOptions.punctuationMetrics={
      '（':{left:6.796875/12,right:0,leftShrink:5.0625/12,rightShrink:0},
      '，':{left:0,right:8.671875/12,leftShrink:0,rightShrink:7.21875/12},
      '）':{left:0,right:6.796875/12,leftShrink:0,rightShrink:5.0625/12},
      '。':{left:0,right:7.734375/12,leftShrink:0,rightShrink:6.09375/12},
    };
    captionOptions.punctuationPairs={'）。':{width:-.5,stretch:.5,shrink:.703125/12}};
  }
  const {items:textItems}=fontMetrics.batch(prepareTokens(virtualEditor,virtualNode,0,captionText,captionOptions,profile,metric,baseWidth));
  const items=[...labelItems,...textItems];
  const optimizerOptions={...options,texFinalPass:profile.texFinalPass,emergencyStretch:options.emergency?texDimension(options.emergency,em):0};
  const plan=optimumParagraph(items,line=>baseWidth-(line===0?indent:0),optimizerOptions);
  if(!plan)return;
  if(labelCalibration){
    const {space,glue,separator}=labelCalibration,ratio=plan.lines[0].ratio,scale=ratio<0?'shrink':'stretch';
    label.style.wordSpacing=glue.width+ratio*glue[scale]-space+'px';
    caption.style.setProperty('--caption-label-sep',(separator.width+ratio*separator[scale])+'pt');
  }
  const pointAt=position=>{
    let offset=position-1;
    const visit=node=>{
      for(const child of node.childNodes){
        if(child.nodeType===Node.TEXT_NODE){
          if(offset<=child.data.length)return {node:child,offset};
          offset-=child.data.length;
        }else if(child.nodeName==='MATH-FIELD'||child.nodeName==='BR'){
          if(offset===0)return {node,offset:[...node.childNodes].indexOf(child)};
          offset--;
        }else{
          const found=visit(child);if(found)return found;
        }
      }
      return null;
    };
    return visit(captionText);
  };
  const operations=[];
  for(const [lineNumber,line] of plan.lines.entries()){
    const last=lineNumber===plan.lines.length-1;
    for(let index=line.start;index<line.end;index++){
      const item=items[index];
      if(item.label)continue;
      if(item.mathWidth!==null&&item.mathWidth!==undefined){
        const field=mathPositions.get(item.from);if(field)field.style.width=item.mathWidth+'px';
      }
      if(item.type==='box'&&!item.punctuation&&(item.mathWidth===null||item.mathWidth===undefined))operations.push({position:item.from,order:0,apply:()=>{
        const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
        const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
        if(!isCjk(range.toString()))return;
        const span=document.createElement('span');span.dataset.texCaptionBox='';
        span.style.cssText='display:inline-block;width:'+item.width+'px;text-indent:0';
        range.surroundContents(span);
      }});
      if(item.punctuation)operations.push({position:item.from,order:0,apply:()=>{
        const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
        const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
        const span=document.createElement('span');span.dataset.texCaptionPunctuation='';span.className='tex-cjk-punctuation';
        span.style.cssText='font:'+item.font+';line-height:inherit;margin-left:'+(-item.before)+'px;margin-right:'+(-item.after)+'px';
        range.surroundContents(span);
      }});
      if(item.type!=='glue'||item.stretch>=1e10)continue;
      const adjusted=item.width+line.ratio*(line.ratio<0?item.shrink:item.stretch);
      const size=item.cjk?adjusted:Math.max(0,adjusted);
      if(item.to>item.from){
        if(!size)continue;
        operations.push({position:item.from,order:1,apply:()=>{
          const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
          const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
          const span=document.createElement('span');span.dataset.texCaptionWordGlue='';span.className='tex-word-glue';
          span.style.cssText='white-space:pre;word-spacing:'+(size/(item.to-item.from)-(item.spaceWidth??measure(' ',getComputedStyle(captionText))))+'px;text-indent:0';
          range.surroundContents(span);
        }});
      }else if(size)operations.push({position:item.from,order:1,apply:()=>{
        const point=pointAt(item.from);if(!point)return;
        const span=document.createElement('span');span.dataset.texCaptionGlue='';span.className='tex-interchar-glue';span.contentEditable='false';span.setAttribute('aria-hidden','true');
        span.style.width=Math.max(0,size)+'px';if(size<0)span.style.marginLeft=size+'px';
        const range=document.createRange();range.setStart(point.node,point.offset);range.collapse(true);range.insertNode(span);
      }});
    }
    if(!last){
      const end=items[line.end];
      if(!end.forced)operations.push({position:end.to,order:1,apply:()=>{
        const point=pointAt(end.to);if(!point)return;
        const br=document.createElement('br');br.dataset.texCaptionBreak='';
        const range=document.createRange();range.setStart(point.node,point.offset);range.collapse(true);range.insertNode(br);
      }});
    }
  }
  operations.sort((a,b)=>b.position-a.position||a.order-b.order);
  for(const operation of operations)operation.apply();
  captionText.style.whiteSpace='nowrap';
}
function layoutXeTableCaption(caption,options,profile,metric,fontMetrics){
  const {measure}=fontMetrics;
  const captionText=caption.querySelector(':scope > .table-caption-text');
  if(!captionText)return;
  captionText.style.removeProperty('white-space');
  captionText.querySelectorAll('br[data-tex-caption-break],span[data-tex-caption-glue]').forEach(node=>node.remove());
  captionText.querySelectorAll('span[data-tex-caption-punctuation],span[data-tex-caption-word-glue],span[data-tex-caption-box]').forEach(span=>span.replaceWith(...span.childNodes));
  captionText.normalize();
  if(!containsCjk(captionText.textContent))return;
  const em=parseFloat(getComputedStyle(captionText).fontSize);
  if([...captionText.querySelectorAll('math-field')].some(field=>xeMathWidth12(field.value,em)===null))return;
  const segments=[],textPositions=new Map(),mathPositions=new Map();
  let size=0;
  for(const child of [...captionText.childNodes]){
    if(child.nodeType===Node.TEXT_NODE){
      const offset=size;
      for(let index=0;index<=child.data.length;index++)textPositions.set(1+offset+index,{node:child,offset:index});
      segments.push({offset,size:child.data.length,text:child.data,node:child});
      size+=child.data.length;
    }else if(child.nodeName==='BR'){
      segments.push({offset:size,size:1,break:true,node:child});size++;
    }else if(child.nodeName==='MATH-FIELD'){
      mathPositions.set(1+size,child);
      segments.push({offset:size,size:1,math:true,node:child});size++;
    }
  }
  const virtualNode={
    type:{name:'caption'},nodeSize:size+2,
    forEach(callback){for(const segment of segments){
      if(segment.text!==undefined)callback({isText:true,text:segment.text,nodeSize:segment.size},segment.offset);
      else if(segment.math)callback({isText:false,isInline:true,type:{name:'math'},attrs:{latex:segment.node.value},nodeSize:1},segment.offset);
      else callback({isText:false,isInline:true,type:{name:'hardBreak'},nodeSize:1},segment.offset);
    }}
  };
  const virtualEditor={view:{domAtPos:position=>textPositions.get(position),nodeDOM:position=>mathPositions.get(position)}};
  const label=caption.querySelector(':scope > .table-caption-label');
  const numbered=caption.dataset.captionNumbered==='true';
  let labelCalibration=null,labelItems=[];
  if(numbered&&label){
    const labelName=label.dataset.captionName||'表';
    const labelStyle=getComputedStyle(label),space=measure(' ',labelStyle);
    const glue=evaluateCjkGlue(options.cjkEcGlue,{space,em,ccwd:em,baselineskip:parseFloat(getComputedStyle(captionText).lineHeight)||em,zijuPx:0});
    const separator={width:5.216,stretch:3.91199,shrink:.652};
    const content=getComputedStyle(label,'::before').content.replace(/^(['"])(.*)\1$/, '$2');
    const suffix=content.startsWith(labelName)?content.slice(labelName.length).trim():content;
    labelCalibration={labelStyle,space,glue,separator};
    labelItems=[
      {type:'box',width:measure(labelName,labelStyle),label:true},
      {type:'penalty',width:0,cost:10000,label:true},
      {type:'glue',...glue,label:true,labelBoundary:true},
      {type:'box',width:measure(suffix,labelStyle),label:true},
      {type:'glue',width:separator.width*96/72.27,stretch:separator.stretch*96/72.27,shrink:separator.shrink*96/72.27,label:true,labelSeparator:true},
      {type:'penalty',width:0,cost:10000,label:true},
    ];
  }
  const baseWidth=caption.clientWidth;
  const captionOptions={...options,linewidthPx:baseWidth,parindentPx:0};
  const cjkFamily=getComputedStyle(captionText).getPropertyValue('--tex-cjk-font-family')||profile.cjk?.family||'FandolSong';
  if(/SimSun/i.test(cjkFamily)){
    captionOptions.punctuationMetrics={
      '（':{left:6.796875/12,right:0,leftShrink:5.0625/12,rightShrink:0},
      '，':{left:0,right:8.671875/12,leftShrink:0,rightShrink:7.21875/12},
      '）':{left:0,right:6.796875/12,leftShrink:0,rightShrink:5.0625/12},
      '。':{left:0,right:7.734375/12,leftShrink:0,rightShrink:6.09375/12},
    };
    captionOptions.punctuationPairs={'）。':{width:-.5,stretch:.5,shrink:.703125/12}};
  }
  const {items:textItems}=fontMetrics.batch(prepareTokens(virtualEditor,virtualNode,0,captionText,captionOptions,profile,metric,baseWidth));
  const items=[...labelItems,...textItems];
  const plan=optimumParagraph(items,()=>baseWidth,{...options,texFinalPass:profile.texFinalPass,emergencyStretch:options.emergency?texDimension(options.emergency,em):0});
  if(!plan)return;
  if(labelCalibration){
    const {space,glue,separator}=labelCalibration,ratio=plan.lines[0].ratio,scale=ratio<0?'shrink':'stretch';
    label.style.wordSpacing=glue.width+ratio*glue[scale]-space+'px';
    caption.style.setProperty('--caption-label-sep',(separator.width+ratio*separator[scale])+'pt');
  }
  const pointAt=position=>{
    let offset=position-1;
    const visit=node=>{
      for(const child of node.childNodes){
        if(child.nodeType===Node.TEXT_NODE){
          if(offset<=child.data.length)return {node:child,offset};
          offset-=child.data.length;
        }else if(child.nodeName==='MATH-FIELD'||child.nodeName==='BR'){
          if(offset===0)return {node,offset:[...node.childNodes].indexOf(child)};
          offset--;
        }else{
          const found=visit(child);if(found)return found;
        }
      }
      return null;
    };
    return visit(captionText);
  };
  const operations=[];
  for(const [lineNumber,line] of plan.lines.entries()){
    const last=lineNumber===plan.lines.length-1;
    for(let index=line.start;index<line.end;index++){
      const item=items[index];
      if(item.label)continue;
      if(item.mathWidth!==null&&item.mathWidth!==undefined){
        const field=mathPositions.get(item.from);if(field)field.style.width=item.mathWidth+'px';
      }
      if(item.type==='box'&&!item.punctuation&&(item.mathWidth===null||item.mathWidth===undefined))operations.push({position:item.from,order:0,apply:()=>{
        const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
        const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
        if(!isCjk(range.toString()))return;
        const span=document.createElement('span');span.dataset.texCaptionBox='';
        span.style.cssText='display:inline-block;width:'+item.width+'px;text-indent:0';
        range.surroundContents(span);
      }});
      if(item.punctuation)operations.push({position:item.from,order:0,apply:()=>{
        const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
        const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
        const span=document.createElement('span');span.dataset.texCaptionPunctuation='';span.className='tex-cjk-punctuation';
        span.style.cssText='font:'+item.font+';line-height:inherit;margin-left:'+(-item.before)+'px;margin-right:'+(-item.after)+'px';
        range.surroundContents(span);
      }});
      if(item.type!=='glue'||item.stretch>=1e10)continue;
      const adjusted=item.width+line.ratio*(line.ratio<0?item.shrink:item.stretch);
      const size=item.cjk?adjusted:Math.max(0,adjusted);
      if(item.to>item.from){
        if(!size)continue;
        operations.push({position:item.from,order:1,apply:()=>{
          const start=pointAt(item.from),end=pointAt(item.to);if(!start||!end)return;
          const range=document.createRange();range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
          const span=document.createElement('span');span.dataset.texCaptionWordGlue='';span.className='tex-word-glue';
          span.style.cssText='white-space:pre;word-spacing:'+(size/(item.to-item.from)-(item.spaceWidth??measure(' ',getComputedStyle(captionText))))+'px;text-indent:0';
          range.surroundContents(span);
        }});
      }else if(size)operations.push({position:item.from,order:1,apply:()=>{
        const point=pointAt(item.from);if(!point)return;
        const span=document.createElement('span');span.dataset.texCaptionGlue='';span.className='tex-interchar-glue';span.contentEditable='false';span.setAttribute('aria-hidden','true');
        span.style.width=Math.max(0,size)+'px';if(size<0)span.style.marginLeft=size+'px';
        const range=document.createRange();range.setStart(point.node,point.offset);range.collapse(true);range.insertNode(span);
      }});
    }
    if(!last){
      const end=items[line.end];
      if(!end.forced)operations.push({position:end.to,order:1,apply:()=>{
        const point=pointAt(end.to);if(!point)return;
        const br=document.createElement('br');br.dataset.texCaptionBreak='';
        const range=document.createRange();range.setStart(point.node,point.offset);range.collapse(true);range.insertNode(br);
      }});
    }
  }
  operations.sort((a,b)=>b.position-a.position||a.order-b.order);
  for(const operation of operations)operation.apply();
  captionText.style.whiteSpace='nowrap';
  caption.dataset.captionStyle=plan.lines.length===1?'single':'multi';
}
function widget(position,classes,width=0){
  return Decoration.widget(position,()=>{const span=document.createElement('span');span.className=classes;span.contentEditable='false';span.setAttribute('aria-hidden','true');if(width){span.style.width=Math.max(0,width)+'px';if(width<0)span.style.marginLeft=width+'px';}return span;},{side:-1,key:classes+position+':'+width,ignoreSelection:true});
}
export function wrapLineWidthAt(line,{elementTop,lineHeight,baseWidth,wraps,zoom=1}){
  const top=elementTop+line*lineHeight,bottom=top+lineHeight;
  let available=baseWidth;
  for(const wrap of wraps){
    if(!(line===0&&wrap.forceLineZero)&&(wrap.rect.bottom<=top+.5||wrap.rect.top>=bottom-.5))continue;
    available-=(wrap.width ?? wrap.rect.width/zoom)+(wrap.columnsep ?? 10)-(wrap.overhang ?? 0);
  }
  return Math.max(24,available);
}
export function installParagraphLayout(editor,profile){
  const fontMetrics=createFontMeasurement(context,globalThis.document?.fonts,globalThis.document);
  const {measure}=fontMetrics;
  globalThis.document?.fonts?.addEventListener('loadingdone',fontMetrics.clear);
  editor.on('destroy',()=>{document.fonts?.removeEventListener('loadingdone',fontMetrics.clear);fontMetrics.dispose();});
  setFormulaProfile(editor.view.dom,profile.engine);
  let current='',lastSignature='',running=false,preferredX=null;
  editor.view.dom.addEventListener('pointerdown',()=>{preferredX=null;});
  editor.on('transaction',({transaction})=>{if(transaction.docChanged)preferredX=null;});
  editor.registerPlugin(new Plugin({key,state:{init:()=>DecorationSet.empty,apply(tr,previous){
    const replacement=tr.getMeta(key);
    if(replacement)return replacement;
    const mapped=previous.map(tr.mapping,tr.doc);
    if(!tr.docChanged || mapped===DecorationSet.empty || editor.view.composing ||
        !document.body.classList.contains('native-tex-rich-edit'))return mapped;
    // Attribute and mark changes are remeasured during layout. Their text
    // ranges still exist. Erasing all glue around a focused formula here
    // makes ProseMirror replace its MathLive NodeView during its own input.
    if(tr.getMeta('lineae-math-field-input') || tr.mapping.maps.every(map=>map===StepMap.empty))return mapped;
    // A computed break belongs to the text that was measured. Mapping it
    // through a split can hide the first character of the new line until idle.
    const expired=[];
    for(const [pos,node] of changedTextblocks(tr)){
      const end=pos+node.nodeSize;
      expired.push(...mapped.find(pos,end).filter(d=>d.from>=pos && d.to<=end));
    }
    if(expired.length)lastSignature='';
    return mapped.remove(expired);
  }},props:{decorations:state=>key.getState(state),handleKeyDown(view,event){
    if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey||!['ArrowUp','ArrowDown'].includes(event.key)||event.target.closest?.('math-field')||!view.dom.querySelector('[data-tex-paragraph]')){if(!['Shift','Control','Alt','Meta'].includes(event.key))preferredX=null;return false;}
    const selection=view.state.selection;if(!selection.$head.parent.isTextblock)return false;
    const direction=event.key==='ArrowUp'?-1:1,origin=view.coordsAtPos(selection.head,1);
    preferredX??=origin.left;
    const blocks=[];
    const singleColumn=(view.dom.closest('.document-page')?.dataset.globalColumns??'1')==='1';
    view.state.doc.descendants((node,start)=>{
      if(!node.isTextblock)return;
      const element=view.nodeDOM(start),bounds=element?.getBoundingClientRect();if(!bounds||!bounds.height||getComputedStyle(element).visibility==='hidden')return false;
      const monotone=singleColumn && !element.closest('[data-columns]') && node.content.content.every(child=>child.isText&&!child.marks.length);
      blocks.push({from:start+1,to:start+1+node.content.size,top:bounds.top,bottom:bounds.bottom,monotone});
      return false;
    });
    const target=verticalCaretTarget(blocks,pos=>view.coordsAtPos(pos,1),origin,direction,preferredX);
    if(target!==undefined)view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc,event.shiftKey?selection.anchor:target,target)).scrollIntoView());
    return true;
  }}}));
  function layout(preamble=current,paragraphPosition=null){
    current=preamble;if(!profile||running||editor.view.composing)return;
    fontMetrics.select(profile,preamble);
    const chineseProfile=resolveChineseProfile({preamble});
    const declarations=parseCjkClassDeclarations(preamble);
    const cjkOptions=resolveCjkOptions(preamble,chineseProfile);
    if(declarations.declarations.length)cjkOptions.cjkClassify=declarations.classify;
    const entries=[],options={...profile.paragraphParameters(preamble),...cjkOptions};let signature=preamble;
    const page=editor.view.dom.closest('.document-page');
    const zoom=page?layoutScale(page):1;
    const intextsepText=page?getComputedStyle(page).getPropertyValue('--image-intextsep').trim():'';
    const intextsep=intextsepText?cssLengthPx(intextsepText):cssLengthPx('12pt');
    const family = getComputedStyle(editor.view.dom).getPropertyValue('--tex-cjk-font-family');
    // SimSun's xeCJK JFM closes ）。 with a -0.5em pair glue; the glyph
    // sidebearings alone would leave a visible gap. Copied from the caption
    // calibration below, which was verified against a real XeLaTeX box dump.
    if(profile.engine==='xelatex'&&/SimSun/i.test(family??''))options.punctuationPairs={'）。':{width:-.5,stretch:.5,shrink:.703125/12}};
    const metric = profile.cjk.assess?.(preamble, family).metric;
    const supportsCjk = metric || profile.cjk.supports?.(options, family);
    const pending=[];
    function anchorWrap(wrap,lineHeight,paragraph){
      // Keep the float's natural box.  Any line it partially overlaps is still
      // a wrapped line in TeX, so round up instead of trimming the float band.
      const topRule=wrap.attrs.rule && wrap.position===0;
      // wrapfig drops the top intextsep at the head of a page. A tall
      // first box is lowered from the first baseline by its -1.4ex vskip.
      let marginTop=intextsep+lineHeight*.5;
      let ruleDepth=0;
      if(wrap.attrs.rule){
        const style=getComputedStyle(wrap.dom);
        context.font=style.fontSize+' '+style.fontFamily;
        const correction=1.4*context.measureText('x').actualBoundingBoxAscent;
        const firstBaseline=parseFloat(style.fontSize);
        ruleDepth=wrap.dom.offsetHeight-correction;
        marginTop=firstBaseline-correction+(topRule?0:intextsep);
      }
      const image=wrap.dom.querySelector('img');
      if(!wrap.attrs.rule && wrap.position>0 && image?.naturalHeight && !wrap.attrs.caption){
        // wrapfig aligns its tall vtop to the text baseline with a -1.4ex skip.
        const style=getComputedStyle(paragraph);
        context.font='1000px '+style.fontFamily;
        const correction=1.4*context.measureText('x').actualBoundingBoxAscent*parseFloat(style.fontSize)/1000;
        if(image.getBoundingClientRect().height>parseFloat(style.fontSize))
          marginTop=lineBoxAscent(paragraph)-correction+intextsep;
      }
      // The bottom margin is spacing only; it must not add another narrowed line.
      const marginBottom=intextsep;
      wrap.dom.style.marginBlockStart=marginTop.toFixed(2)+'px';
      wrap.dom.style.marginBlockEnd=marginBottom.toFixed(2)+'px';
      const raw=(intextsep+lineHeight*.5+wrap.dom.offsetHeight+marginBottom)/lineHeight;
      // wrapfig.sty computes a guess from box depth, intextsep and the
      // baseline grid; its counter includes the line after the wrapped band.
      const guess=wrap.attrs.rule
        ? Math.floor((ruleDepth+(topRule?1:2)*intextsep)/lineHeight+2.6)-1
        : Math.ceil(raw-1e-6);
      const lines=Math.max(1,wrap.attrs.rule && Number(wrap.attrs.wrapLines) || guess);
      wrap.remaining=lines;
      wrap.dom.dataset.wrapLines=String(lines);
      wrap.dom.dataset.wrapStart='0';
      wrap.marginTop=marginTop;wrap.marginBottom=marginBottom;
    }
    // Independent paragraphs can share a browser font measurement. Resolve
    // the pending lines before a wrap float starts consuming line counts.
    const paragraphs=[];
    function flushParagraphs(){
      if(!paragraphs.length)return;
      const shaped=fontMetrics.batch(advance=>paragraphs.map(p=>p.shape(advance)));
      paragraphs.forEach((p,index)=>p.decorate(shaped[index]));
      paragraphs.length=0;
    }
    const visit=(node,start)=>{
      if(node.type.name==='documentImage'){
        const dom=editor.view.nodeDOM(start);
        if(dom&&profile.engine==='xelatex'&&!node.attrs.wrap)
          layoutXeCaption(dom,{...options},profile,metric,fontMetrics);
        if(node.attrs.wrap&&dom){
          flushParagraphs();
          pending.push({dom,attrs:node.attrs,position:start,remaining:null});
        }
        return false;
      }
      if(!['paragraph','heading'].includes(node.type.name)||!node.content.size)return;
      const element=editor.view.nodeDOM(start);if(!element?.offsetWidth||getComputedStyle(element).visibility==='hidden')return false;
      const style=getComputedStyle(element);
      const elementRect=element.getBoundingClientRect();
      const elementTranslationY=elementTranslateY(element)*zoom;
      const elementTop=elementRect.top-elementTranslationY;
      // Theorem and proof labels share a line with the first paragraph.
      // An inline paragraph's own rectangle measures its existing ink, not
      // the line it may occupy. Reusing that width causes successive passes
      // to wrap even a single short word in a wide theorem.
      const inlineTheorem=style.display==='inline'&&element.parentElement?.hasAttribute('data-theorem');
      const container=inlineTheorem?element.parentElement:element;
      const boxStyle=inlineTheorem?getComputedStyle(container):style;
      const boxRect=inlineTheorem?container.getBoundingClientRect():elementRect;
      const leftInset=parseFloat(boxStyle.paddingLeft)+parseFloat(boxStyle.borderLeftWidth);
      const rightInset=parseFloat(boxStyle.paddingRight)+parseFloat(boxStyle.borderRightWidth);
      const baseWidth=boxRect.width/zoom-leftInset-rightInset;
      const displayContinuation=profile.engine==='xelatex'&&node.attrs.afterDisplay&&editor.state.doc.resolve(start).nodeBefore?.type.name==='mathBlock';
      let indent=displayContinuation?0:parseFloat(style.textIndent)||0;
      if(inlineTheorem){
        const first=element.getClientRects()[0];
        if(!first)return false;
        indent=Math.max(0,style.direction==='rtl'?(boxRect.right-first.right)/zoom-rightInset:(first.left-boxRect.left)/zoom-leftInset);
      }
      const lineHeightLayout=parseFloat(style.lineHeight)||parseFloat(style.fontSize)*1.2||16;
      const lineHeight=lineHeightLayout*zoom;
      const active=pending.filter(wrap=>wrap.remaining===null||wrap.remaining>0);
      for(const wrap of active){
        if(wrap.remaining===null)anchorWrap(wrap,lineHeightLayout,element);
      }
      // TeX narrows the first n lines after the figure, even across paragraphs.
      const wraps=active.map(wrap=>{
        const image=wrap.dom,imageStyle=getComputedStyle(image);
        const side=wrap.attrs.wrapSide||image.dataset.wrapSide||'r';
        const columnsep=parseFloat(/^[lL]$/.test(side)?imageStyle.marginInlineEnd:imageStyle.marginInlineStart)||0;
        const overhang=cssLengthPx(wrap.attrs.wrapOverhang);
        const width=wrapWidthPx(wrap.attrs.wrapWidth,baseWidth)||image.getBoundingClientRect().width/zoom;
        return {rect:{top:elementTop,bottom:elementTop+wrap.remaining*lineHeight,width},width,side,columnsep,overhang,remaining:wrap.remaining,marginTop:wrap.marginTop??0,marginBottom:wrap.marginBottom??0};
      });
      const consume=lines=>{
        for(const wrap of active)wrap.remaining=Math.max(0,wrap.remaining-lines);
        for(let index=pending.length-1;index>=0;index--)if(pending[index].remaining!==null&&pending[index].remaining<=0)pending.splice(index,1);
      };
      const estimate=()=>Math.max(1,Math.round(elementRect.height/lineHeight));
      const isHeading=node.type.name==='heading',cell=element.closest('td,th'),inTable=Boolean(cell);
      const table=cell?.closest('table'),specs=table?.dataset.columns?columnSpecs(table.dataset.columns):null;
      const column=cell?[...cell.parentElement.cells].slice(0,cell.cellIndex).reduce((sum,sibling)=>sum+sibling.colSpan,0):-1;
      const naturalTableCell=cell?.colSpan===1&&specs?.[column]?.width===null;
      if((!isHeading&&!inTable&&node.attrs.align&&node.attrs.align!=='justify')||(!isHeading&&!inTable&&!element.hasAttribute('data-tex-paragraph')&&!['justify','start'].includes(style.textAlign))||(!inTable&&element.closest('[data-columns],.image-wrap-left,.image-wrap-right'))){
        if(active.length)consume(estimate());
        return false;
      }
      const shape=prepareTokens(editor,node,start,element,{...options,linewidthPx:baseWidth,parindentPx:indent},profile,metric,baseWidth,style,zoom);
      if(profile.engine==='lualatex' && paragraphPosition===null && !active.length){
        paragraphs.push({shape,decorate});
        if(paragraphs.length===64)flushParagraphs();
      }else{
        decorate(fontMetrics.batch(shape));
      }
      return false;

      function decorate({items,trailingSpaces,style:paragraphFont}){
        const widthAt=line=>wrapLineWidthAt(line,{elementTop,lineHeight,baseWidth,wraps,zoom});
        const wrapOptions=wraps.length?{...options,tolerance:9999}:options;
        const plan=optimumParagraph(items,line=>naturalTableCell?1e6:widthAt(line)-(line===0?indent:0),{...wrapOptions,texFinalPass:profile.texFinalPass,emergencyStretch:options.emergency?texDimension(options.emergency,parseFloat(style.fontSize)):0});
        if(!plan){if(active.length)consume(estimate());return;}
        // The token stream ends with infinite glue and a forced penalty. If the
        // optimizer leaves them on a trailing line with no text, rendering a
        // break widget there makes ProseMirror append a separator/trailing <br>,
        // which appears as an empty line inside the paragraph.
        while(plan.lines.length>1){
          const last=plan.lines.at(-1);
          const content=items.slice(last.start,last.end).some(item=>item.type==='box'||(item.type==='glue'&&item.to>item.from&&item.stretch<1e10));
          if(content)break;
          plan.lines.pop();
        }
        if(plan.lines.length===1&&!containsCjk(node.textContent)){
          if(active.length)consume(1);
          return;
        }
        entries.push(Decoration.node(start,start+node.nodeSize,{'data-tex-paragraph':'true','data-tex-engine':profile.engine,...(displayContinuation?{style:'text-indent:0'}:{})}));
        const spaceWidth=measure(' ',paragraphFont);
        for(const space of trailingSpaces){
          const spacing=-(space.spaceWidth??spaceWidth);
          entries.push(Decoration.inline(space.from,space.to,{class:'tex-word-glue',style:'white-space:pre;word-spacing:'+spacing+'px;text-indent:0'}));
          signature+='|space:'+space.from+','+space.to+','+spacing;
        }
        for(const [lineNumber,line] of plan.lines.entries()){
          const last=lineNumber===plan.lines.length-1;
          for(let index=line.start;index<line.end;index++){
            const item=items[index];
            if(item.simpleMath||item.mathWidth!==null&&item.mathWidth!==undefined)entries.push(Decoration.node(item.from,item.to,{...(item.simpleMath?{class:'tex-simple-math'}:{}),...(item.mathWidth!==null&&item.mathWidth!==undefined?{style:'width:'+item.mathWidth+'px'}:{})}));
            // The CJK punctuation font splits ascent/descent differently from the
            // paragraph strut; inheriting its line-height deepens every such line.
            if(item.punctuation)entries.push(Decoration.inline(item.from,item.to,{class:'tex-cjk-punctuation',style:'font:'+item.font+';line-height:0;margin-left:'+(-item.before)+'px;margin-right:'+(-item.after)+'px'}));
            if(item.dashLigature)entries.push(Decoration.inline(item.from,item.to,{style:'font-feature-settings:"dlig"'}));
            if(item.type!=='glue'||item.stretch>=1e10)continue;
            const adjusted=item.width+(last?0:line.ratio*(line.ratio<0?item.shrink:item.stretch)),size=item.cjk?adjusted:Math.max(0,adjusted);
            if(item.to>item.from)entries.push(Decoration.inline(item.from,item.to,{class:'tex-word-glue',style:'white-space:pre;word-spacing:'+(size/(item.to-item.from)-(item.spaceWidth??spaceWidth))+'px;text-indent:0'}));
            else if(size)entries.push(widget(item.from,'tex-interchar-glue',size));
          }
          const end=items[line.end];
          if(!last){
            if(end.type==='glue'&&end.to>end.from){
              // Collapse the advance of actual spaces, without hiding letters
              // the browser IME may temporarily place in the same inline run.
              const styleValue=document.body.classList.contains('native-tex-hybrid')
                ? 'white-space:pre;word-spacing:'+(-spaceWidth)+'px;text-indent:0'
                : 'font-size:0;line-height:0';
              entries.push(Decoration.inline(end.from,end.to,{class:'tex-word-glue',style:styleValue}));
            }
            if(end.hyphen)entries.push(widget(end.from,'tex-discretionary-hyphen'));
            // A visual break is a view decoration, never a hardBreak/source edit.
            if(!end.forced)entries.push(widget(end.to,'tex-paragraph-break'));
          }
        }
        signature+='|'+start+':'+baseWidth+':'+wraps.map(w=>w.remaining+','+w.width.toFixed(1)+','+w.columnsep.toFixed(1)+','+w.overhang.toFixed(1)+','+w.side+','+w.marginTop.toFixed(2)+','+w.marginBottom.toFixed(2)).join(';')+':'+items.map(item=>item.punctuation && metric ? [item.width,item.before,item.after,item.font].join('/') : item.width.toFixed(3)).join(',')+':'+plan.lines.map(line=>line.end+','+line.ratio.toFixed(5)).join(';');
        if(active.length)consume(plan.lines.length);
      }
    };
    if(paragraphPosition!==null){
      const {doc}=editor.state,node=doc.nodeAt(paragraphPosition);
      visit(node,paragraphPosition);
      const end=paragraphPosition+node.nodeSize,previous=key.getState(editor.state);
      const replaced=previous.find(paragraphPosition,end).filter(d=>d.from>=paragraphPosition&&d.to<=end);
      const next=previous.remove(replaced).add(doc,entries);
      lastSignature='';
      if(!next.eq(previous)){
        running=true;
        try{editor.view.dispatch(editor.state.tr.setMeta(key,next).setMeta('addToHistory',false));}finally{running=false;}
      }
      return;
    }
    editor.state.doc.descendants(visit);
    flushParagraphs();
    if(profile.engine==='xelatex')for(const caption of editor.view.dom.querySelectorAll('.table-caption-widget'))
      layoutXeTableCaption(caption,{...options},profile,metric,fontMetrics);
    if(signature===lastSignature)return;lastSignature=signature;
    running=true;try{editor.view.dispatch(editor.state.tr.setMeta(key,DecorationSet.create(editor.state.doc,entries)).setMeta('addToHistory',false));}finally{running=false;}
  }
  return {layout, invalidate(){lastSignature='';}, setProfile(next) {
    if (profile === next) return;
    if(profile?.engine==='xelatex'&&next?.engine!=='xelatex')for(const caption of editor.view.dom.querySelectorAll('.document-image:not([data-subfigure="true"]) > figcaption,.table-caption-widget')){
      const captionText=caption.querySelector(':scope > .document-caption-text,:scope > .table-caption-text');
      if(!captionText)continue;
      captionText.style.removeProperty('white-space');
      captionText.querySelectorAll('br[data-tex-caption-break],span[data-tex-caption-glue]').forEach(node=>node.remove());
      captionText.querySelectorAll('span[data-tex-caption-punctuation],span[data-tex-caption-word-glue],span[data-tex-caption-box]').forEach(span=>span.replaceWith(...span.childNodes));
      captionText.normalize();
      caption.querySelector(':scope > .document-caption-label,:scope > .table-caption-label')?.style.removeProperty('word-spacing');
      caption.style.removeProperty('--caption-label-sep');
    }
    profile=next; lastSignature=''; fontMetrics.clear();
    setFormulaProfile(editor.view.dom,next?.engine ?? 'unresolved');
    if (!next) editor.view.dispatch(editor.state.tr.setMeta(key,DecorationSet.empty).setMeta('addToHistory',false));
  }};
}
