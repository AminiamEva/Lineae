import {eolAt} from './eol.mjs';
import {sourceStructure,staticCommands,documentOpening} from './source-structure.mjs';
import {group,trivia,clean,environmentEnd} from './tblr.mjs';
import {captionCommandAt, labelCommandAt, captionSource, labelSource} from './caption-model.mjs';
import {packageConfiguration} from './packages.mjs';
import {floatrowConfiguration, floatrowSeparator} from './floatrow.mjs';

export const imageWidthPattern = /^(?:(?:\d+(?:\.\d+)?|\.\d+)?\\(?:linewidth|textwidth|columnwidth)|(?:\d+(?:\.\d+)?|\.\d+)(?:cm|mm|pt|in))$/;

// graphicx measures the finished picture, including labels. Only shrink it
// when it exceeds the paragraph cell, even if that cell is resized later.
export const cellTikzPrefix='\\resizebox{\\ifdim\\width>\\linewidth\\linewidth\\else\\width\\fi}{!}{';
export function fitCellTikz(source){
  const [drawing]=tikzDrawingRanges(source);
  return drawing&&!drawing.scaled&&drawing.from===0&&drawing.to===source.length
    ?cellTikzPrefix+source+'}':source;
}

function scaledTikzEnd(source,afterCommand){
  const width=group(source,trivia(source,afterCommand));
  const height=width&&group(source,trivia(source,width.end));
  const body=height&&group(source,trivia(source,height.end));
  if(!body)return null;
  const start=trivia(body.value,0);
  const name=/^\\begin\{(tikzpicture|circuitikz)\}/.exec(body.value.slice(start))?.[1];
  const end=name&&environmentEnd(body.value,start,name);
  return end&&trivia(body.value,end.end)===body.value.length?{end:body.end}:null;
}

export function tikzDrawingRanges(source,node){
  if(!/\\begin\{(?:tikzpicture|circuitikz)\}/.test(source))return [];
  const tokens=[...sourceStructure(source)];
  if(tokens.some(token=>token.kind==='invalid'))return [];
  const spans=[];
  for(const token of tokens){
    if(spans.at(-1)?.to>token.index)continue;
    const name=token.kind==='begin'&&/^\\begin\{(tikzpicture|circuitikz)\}$/.exec(token.value)?.[1];
    const scaled=token.value==='\\resizebox';
    const close=name?environmentEnd(source,token.index,name):scaled?scaledTikzEnd(source,token.end):null;
    if(close)spans.push({from:token.index,to:close.end,...(scaled&&{scaled:true})});
  }
  if(!node&&spans.length===1&&source.trim()===source.slice(spans[0].from,spans[0].to))
    return [{...spans[0],child:null}];
  node??=parseImageBlock(source);
  const children=node?.type==='subfigures'?node.content??[]:node?.type==='documentImage'?[node]:[];
  const drawings=children.flatMap((child,index)=>child.attrs?.tikzSource?
    [{child:node.type==='subfigures'?index:null,tikz:child.attrs.tikzSource}]:[]);
  if(spans.length!==drawings.length||spans.some(({from,to},index)=>source.slice(from,to)!==drawings[index].tikz))return [];
  return spans.map((span,index)=>({...span,child:drawings[index].child}));
}

export function rasterDrawingRanges(source,node){
  if(!source.includes('\\includegraphics'))return [];
  node??=parseImageBlock(source);
  const children=node?.type==='subfigures'?node.content??[]:node?.type==='documentImage'?[node]:[];
  const images=children.flatMap((child,index)=>child.attrs?.path?
    [{child:node.type==='subfigures'?index:null,path:child.attrs.path}]:[]);
  if(!images.length)return [];
  const tokens=[...sourceStructure(source)];
  if(tokens.some(token=>token.kind==='invalid'))return [];
  const commands=tokens.filter(token=>token.value==='\\includegraphics');
  if(commands.length!==images.length)return [];
  const ranges=[];
  for(const [index,token] of commands.entries()){
    let cursor=trivia(source,token.end);
    if(source[cursor]==='['){
      const options=group(source,cursor,'[',']');
      if(!options)return [];
      cursor=trivia(source,options.end);
    }
    const arg=group(source,cursor),image=images[index];
    if(arg?.value!==image.path||/[\\%{}]/.test(arg.value))return [];
    if(/\.(?:png|jpe?g)$/i.test(image.path))ranges.push({from:token.index,to:arg.end,...image,
      argument:{from:cursor+1,to:arg.end-1}});
  }
  return ranges;
}

// Balanced scan for the commands a float body owns. Caption/label arguments may
// span lines, nest braces or contain math; the lexical tokenizer handles those
// exactly. Commands inside groups (e.g. a TikZ node label) are not owned by the
// float. Any ambiguity returns null so the caller keeps the source as Raw.
function scanFloatCommands(source) {
  const text=String(source??'');
  const tokens=[...sourceStructure(text)];
  if(tokens.some(token=>token.kind==='invalid'))return null;
  let depth=0,environmentDepth=0,caption=null,label=null,captionRange=null,labelRange=null;
  const alignmentRanges=[],pageStyleRanges=[];
  for(const token of tokens) {
    if(token.kind==='group'){depth+=token.value==='{'?1:-1;continue;}
    if(token.kind==='begin'){environmentDepth++;continue;}
    if(token.kind==='end'){environmentDepth=Math.max(0,environmentDepth-1);continue;}
    if(depth||environmentDepth||token.kind!=='command')continue;
    if(token.value==='\\caption'||token.value==='\\topcaption') {
      if(caption)return null;
      const parsed=captionCommandAt(text,token.index);
      if(!parsed)return null;
      caption={value:parsed.body,numbered:parsed.numbered,short:parsed.short,
        command:parsed.command,topcaption:parsed.topcaption,
        bodyRange:parsed.bodyRange,shortRange:parsed.shortRange,argStart:parsed.argStart};
      captionRange={from:token.index,to:parsed.to};
    } else if(token.value==='\\label') {
      if(label)return null;
      const parsed=labelCommandAt(text,token.index);
      if(!parsed)return null;
      label={value:parsed.value,argRange:parsed.argRange};
      labelRange={from:token.index,to:parsed.to};
    } else if(['\\centering','\\raggedleft','\\raggedright'].includes(token.value)) {
      alignmentRanges.push({from:token.index,to:token.end});
    } else if(token.value==='\\emptyfloatpage') {
      pageStyleRanges.push({from:token.index,to:token.end});
    } else if(token.value==='\\floatpagestyle'||token.value==='\\thisfloatpagestyle') {
      const open=trivia(text,token.end);
      const argument=text[open]==='{'?group(text,open):null;
      pageStyleRanges.push({from:token.index,to:argument?.end??token.end});
    }
  }
  return {caption,label,captionRange,labelRange,alignmentRanges,pageStyleRanges};
}

function removeRanges(source,ranges) {
  return ranges.filter(Boolean).sort((a,b)=>b.from-a.from)
    .reduce((text,range)=>text.slice(0,range.from)+text.slice(range.to),source);
}

function alignmentFrom(scan,text) {
  const first=scan?.alignmentRanges?.[0];
  if(!first)return null;
  return {'\\centering':'center','\\raggedleft':'right','\\raggedright':'left'}[text.slice(first.from,first.to)]??null;
}

// A structured node is only safe when serializing it and reparsing the result
// yields the same owned fields. Anything the editors cannot represent as data
// must stay Raw instead of exporting with a silently dropped caption/label.
const REPRODUCED_KEYS=['caption','captionEnabled','captionNumbered','captionShort','label','path','tikzSource','wrap','wrapKind','wrapFloatType','wrapSide','wrapPosition','wrapLogicalSide','wrapMovable','wrapWidth','wrapOverhang','wrapLines','parpicSource','captionPosition','sideways','sidecap','sidecapEnvironment','sidecapProvider','sidecapRelWidth','sidecapVpos','sidecapPosition','sidecapSep','sidecapFrame','floatEnvironment','floatStarred','floatRowBox','floatRowWidth','floatRowOptions','floatRowCapbeside','floatRowIndependent'];
function reproducible(node,types=null) {
  const text=node.type==='subfigures'
    ? serializeSubfigures(node.attrs,node.content??[])
    : serializeImage(node.attrs);
  const again=parseImageBlock(text,false,{types,floatrow:node.attrs?.floatRow?{loaded:true}:null});
  if(!again||again.type!==node.type)return false;
  if(node.type==='subfigures') {
    const children=node.content??[];
    if(node.attrs?.floatRow) {
      if(again.attrs?.floatRow!==true ||
         Boolean(again.attrs.subfloatRow)!==Boolean(node.attrs.subfloatRow) ||
         (again.attrs.floatRowEnvironment??null)!==(node.attrs.floatRowEnvironment??null) ||
         (again.attrs.floatRowColumns??null)!==(node.attrs.floatRowColumns??null) ||
         (again.attrs.caption??null)!==(node.attrs.caption??null) ||
         (again.attrs.label??null)!==(node.attrs.label??null)) return false;
    }
    const same=(left,right)=>{
      const a=left??null,b=right??null;
      return Array.isArray(a)||Array.isArray(b)
        ?JSON.stringify(a)===JSON.stringify(b):a===b;
    };
    return again.content?.length===children.length && children.every((child,index)=>
      REPRODUCED_KEYS.every(key=>same(again.content[index].attrs[key],child.attrs[key])));
  }
  return REPRODUCED_KEYS.every(key=>(again.attrs[key]??null)===(node.attrs[key]??null));
}

// A subfigure/figure body may contain a TikZ picture instead of \includegraphics.
// Keep the drawing (including any resizebox wrapper) and drop only the exact
// caption/label/alignment command ranges, which the editor stores separately.
function tikzSourceFrom(body,scan) {
  scan??=scanFloatCommands(body);
  if(!scan)return null;
  return removeRanges(String(body),[scan.captionRange,scan.labelRange,...scan.alignmentRanges,...scan.pageStyleRanges]).trim()||null;
}

// Distinguish a circuit drawing (CircuiTikZ editor) from a general TikZ picture.
export function tikzLooksCircuit(source) {
  const text = String(source ?? '');
  if (/\\begin\{circuitikz\}|\\circuitikzset\b|\\ctikzset\b/.test(text)) return true;
  const styles = [...text.matchAll(/\b(?:to|node)\s*\[([^\]]*)\]/g)].map(match => match[1]).join(',');
  return /(?:^|,)\s*(?:npn|pnp|resistor|capacitor|inductor|diode|ground|battery\d*|transformer|vco|lamp|switch|ammeter|voltmeter|op ?amp|voltage source|current source|american|european|cute|R|C|L|V|I|sV|sI|pR|pC|pL|eR|eC|eL|vR|vC|vL)\b/.test(styles);
}

function floatTypesHas(types,name) {
  if(!types)return false;
  if(types instanceof Map)return types.has(name);
  if(types instanceof Set)return types.has(name);
  return typeof types==='object'&&Boolean(types[name]);
}

// rotating.sty installs sidewaysfigures/sidewaystables in the normal figure
// and table queues. They are float wrappers around the same object; only the
// shipped box is rotated, so the base type/counter/list stay figure/table.
const SIDEWAYS_FLOAT_ENVIRONMENTS=new Map([
  ['sidewaysfigure','figure'],['sidewaystable','table'],
]);
// sidecap's SCfigure/SCfigure* keep the figure counter and LOF entry. The
// object and the caption are two minipages in one float box; the environment
// name itself must survive serialization.
const SIDECAP_FIGURE_ENVIRONMENTS=new Map([
  ['SCfigure','figure'],['SCfigure*','figure'],
]);
function floatBase(environment){
  const stripped=environment.endsWith('*')?environment.slice(0,-1):environment;
  return SIDECAP_FIGURE_ENVIRONMENTS.get(environment)??SIDECAP_FIGURE_ENVIRONMENTS.get(stripped)??
    SIDEWAYS_FLOAT_ENVIRONMENTS.get(stripped)??stripped;
}
function floatOpening(source,types,{sideways=false}={}) {
  const opening=/^\s*\\begin\{([A-Za-z@][A-Za-z0-9@*._-]*)\}/.exec(source);
  if(!opening)return null;
  const environment=opening[1];
  const base=floatBase(environment);
  const sidewaysFloat=SIDEWAYS_FLOAT_ENVIRONMENTS.has(environment.replace(/\*$/,''));
  const sidecapFloat=SIDECAP_FIGURE_ENVIRONMENTS.has(environment);
  if(sidewaysFloat&&!sideways)return null;
  return base==='figure'||floatTypesHas(types,base)
    ?{opening,environment,base,sideways:sidewaysFloat,sidecap:sidecapFloat,
      vpos:sidecapFloat?'b':null,starred:environment.endsWith('*')}:null;
}

// sidecap uses two optional arguments: [relwidth][placement]. Kernel floats
// only have [placement]. The relwidth range is kept separate so editing the
// placement never rewrites the caption-width factor.
function parseFloatOptions(source,cursor,sidecap) {
  let relWidth=null,relWidthRange=null,placement=null,placementRange=null;
  let placementEnd=cursor;
  const optional=()=>source[cursor]==='['?group(source,cursor,'[',']'):null;
  if(sidecap) {
    const width=optional();
    if(width) {
      relWidth=width.value;relWidthRange={from:cursor+1,to:width.end-1};
      cursor=trivia(source,width.end);placementEnd=cursor;
    }
  }
  const placed=optional();
  if(placed) {
    placement=placed.value;placementRange={from:cursor+1,to:placed.end-1};
    cursor=trivia(source,placed.end);placementEnd=cursor;
  }
  return {relWidth,relWidthRange,placement,placementRange,cursor,placementEnd};
}

export function isCaptionOnlyFigure(attrs){
  return Boolean(attrs.figure&&attrs.figureSource&&attrs.path===''&&!attrs.tikzSource&&!attrs.rule);
}

// The existing float node owns one image or a caption by itself.
function figureParts(source,types=null,{sideways=false}={}) {
  const float=floatOpening(source,types,{sideways});
  const opening=float?.opening;
  if(!opening || [...sourceStructure(source)].some(t=>t.kind==='invalid'))return null;
  const closing=environmentEnd(source,source.indexOf('\\begin'),float.environment);
  if(!closing || source.slice(closing.end).trim())return null;
  // A common authoring form wraps \includegraphics in a center/flush environment.
  // Keep the original source for patching but hide those wrappers while scanning.
  const scanSource=source.replace(/\\(?:begin|end)\{(?:center|flushleft|flushright)\}/g,match=>' '.repeat(match.length));
  const attrs={figure:true,placement:null,centered:false,align:null,caption:null,label:null,width:null,captionEnabled:false,captionNumbered:true,captionShort:null,captionCommand:null,captionPosition:'below',
    ...(float.sideways&&{sideways:true,floatEnvironment:float.environment,floatStarred:float.starred}),
    ...(float.sidecap&&{sidecap:true,sidecapEnvironment:float.environment,sidecapVpos:float.vpos,
      floatEnvironment:float.environment,floatStarred:float.starred}),
    ...(float.base!=='figure'&&{floatType:float.base,floatEnvironment:float.environment})};
  const spans={},commands={};let cursor=trivia(source,opening[0].length),graphicsEnd;
  const options=parseFloatOptions(source,cursor,float.sidecap);
  if(options.relWidth!==null) {
    attrs.sidecapRelWidth=options.relWidth;
    spans.relwidth=options.relWidthRange;
  }
  if(options.placement!==null) {
    attrs.placement=options.placement;spans.placement=options.placementRange;
    commands.placement={from:options.placementRange.from-1,to:options.placementRange.to+1};
  }
  cursor=options.cursor;
  const placementEnd=options.placementEnd;
  while(cursor<closing.start) {
    while(cursor<closing.start && /\s/.test(scanSource[cursor]))cursor++;
    if(cursor>=closing.start)break;
    const from=cursor,command=/^\\(includegraphics|caption|topcaption|label|centering|raggedleft|raggedright|small|footnotesize|scriptsize)(?![A-Za-z])/.exec(scanSource.slice(cursor));
    if(!command)return null;
    const name=command[1];
    if(name==='includegraphics') {
      if(spans.path)return null;
      const parsed=parseIncludeGraphicsCommand(source,from);
      if(!parsed||parsed.classic)return null;
      cursor=parsed.cursorTo;
      Object.assign(attrs,parsed.attrs,{path:parsed.path,imageSource:parsed.commandSource});
      spans.path={from:parsed.pathFrom,to:parsed.pathTo};
      spans.image={from:parsed.start,to:parsed.end};
      commands.path={from:parsed.start,to:parsed.end};
      graphicsEnd=parsed.end;
      cursor=trivia(source,cursor);
      continue;
    }
    if(name==='caption'||name==='topcaption') {
      if(spans.caption)return null;
      const parsed=captionCommandAt(source,from);
      if(!parsed)return null;
      attrs.captionEnabled=true;
      attrs.captionNumbered=parsed.numbered;
      attrs.caption=parsed.body;
      attrs.captionShort=parsed.short??null;
      attrs.captionCommand=parsed.command;
      spans.caption={...parsed.bodyRange};
      spans.captionShort=parsed.shortRange;
      spans.captionInsert={from:parsed.argStart,to:parsed.argStart};
      commands.caption={from,to:parsed.to};
      cursor=trivia(source,parsed.to);
      continue;
    }
    cursor+=command[0].length;
    // A scoped size declaration is retained verbatim in figureSource.
    if(['small','footnotesize','scriptsize'].includes(name))continue;
    const key=name;
    if(['centering','raggedleft','raggedright'].includes(name)) {
      if(spans.align)return null;
      attrs.align={centering:'center',raggedleft:'right',raggedright:'left'}[name];
      attrs.centered=attrs.align==='center';spans.align=commands.align={from,to:cursor};
    } else {
      if(spans[key])return null;
      cursor=trivia(source,cursor);
      if(name!=='label' && source[cursor]==='[') {
        const option=group(source,cursor,'[',']');if(!option)return null;
        cursor=trivia(source,option.end);
      }
      const arg=group(source,cursor);if(!arg)return null;
      attrs[key]=arg.value;spans[key]={from:cursor+1,to:arg.end-1};cursor=arg.end;
      commands[key]={from,to:cursor};
    }
    cursor=trivia(source,cursor);
  }
  if(cursor!==closing.start)return null;
  if(spans.image&&!spans.align){
    const wrappers=[...sourceStructure(source)].filter(token=>
      /^\\(?:begin|end)\{(?:center|flushleft|flushright)\}$/.test(token.value));
    const [open,close]=wrappers;
    if(wrappers.length===2&&open.kind==='begin'&&close.kind==='end'&&
        open.end<=spans.image.from&&close.index>=spans.image.to){
      const name=open.value.slice(7,-1);
      if(close.value==='\\end{'+name+'}'){
        attrs.align={center:'center',flushleft:'left',flushright:'right'}[name];
        attrs.centered=attrs.align==='center';
        commands.alignmentEnvironment=wrappers;
      }
    }
  }
  if(!spans.path){
    if(!attrs.captionEnabled||float.base!=='figure'||float.sideways||float.sidecap)return null;
    attrs.path='';
  }
  if(commands.caption&&commands.path&&commands.caption.from<commands.path.from)attrs.captionPosition='above';
  if(attrs.captionCommand==='\\topcaption')attrs.captionPosition='above';
  return {attrs,spans,commands,graphicsEnd,close:closing.start,placementEnd};
}

// A wrapper (adjustbox/fbox/�? still makes a single-image float editable. The
// image expression is whatever remains after the exact caption/label/alignment
// command ranges are removed; if it is not one supported image, keep Raw.
function figurePartsFlexible(source,types=null,{sideways=false}={}) {
  const float=floatOpening(source,types,{sideways});
  const opening=float?.opening;
  if(!opening || [...sourceStructure(source)].some(t=>t.kind==='invalid'))return null;
  const begin=opening[0].indexOf('\\begin');
  const closing=environmentEnd(source,begin,float.environment);
  if(!closing || source.slice(closing.end).trim())return null;
  let cursor=trivia(source,opening[0].length);
  const attrs={figure:true,placement:null,centered:false,align:null,caption:null,label:null,captionEnabled:false,captionNumbered:true,captionShort:null,captionCommand:null,captionPosition:'below',
    ...(float.sideways&&{sideways:true,floatEnvironment:float.environment,floatStarred:float.starred}),
    ...(float.sidecap&&{sidecap:true,sidecapEnvironment:float.environment,sidecapVpos:float.vpos,
      floatEnvironment:float.environment,floatStarred:float.starred}),
    ...(float.base!=='figure'&&{floatType:float.base,floatEnvironment:float.environment})};
  const spans={},commands={};
  const options=parseFloatOptions(source,cursor,float.sidecap);
  if(options.relWidth!==null) {
    attrs.sidecapRelWidth=options.relWidth;
    spans.relwidth=options.relWidthRange;
  }
  if(options.placement!==null) {
    attrs.placement=options.placement;spans.placement=options.placementRange;
    commands.placement={from:options.placementRange.from-1,to:options.placementRange.to+1};
  }
  cursor=options.cursor;
  const placementEnd=options.placementEnd;
  const innerFrom=cursor,innerTo=closing.start;
  const inner=source.slice(innerFrom,innerTo);
  const scan=scanFloatCommands(inner);
  if(!scan)return null;
  const removed=[scan.captionRange,scan.labelRange,...scan.alignmentRanges,...scan.pageStyleRanges].filter(Boolean);
  const mask=inner.split('');
  for(const range of removed)for(let index=range.from;index<range.to;index++)mask[index]=' ';
  const expression=mask.join('').trim();
  if(!expression)return null;
  const expressionAt=mask.join('').indexOf(expression);
  const imageFrom=innerFrom+expressionAt,imageTo=imageFrom+expression.length;
  const imageText=source.slice(imageFrom,imageTo);
  const image=parseImageMarkup(imageText);
  if(!image)return null;
  Object.assign(attrs,image.attrs,{
    figure:true,placement:attrs.placement,centered:false,align:alignmentFrom(scan,inner),
    caption:scan.caption?.value??null,captionEnabled:Boolean(scan.caption),
    captionNumbered:scan.caption?scan.caption.numbered:true,
    captionShort:scan.caption?.short??null,captionCommand:scan.caption?.command??null,
    label:scan.label?.value??null,
    captionPosition:scan.caption?.topcaption||(scan.captionRange&&scan.captionRange.from<expressionAt)?'above':'below',
  });
  attrs.centered=attrs.align==='center';
  spans.image={from:imageFrom,to:imageTo};
  commands.image={from:imageFrom,to:imageTo};
  spans.path=spans.image;commands.path=commands.image;
  if(scan.captionRange)spans.caption={from:innerFrom+scan.caption.bodyRange.from,to:innerFrom+scan.caption.bodyRange.to};
  if(scan.captionRange)commands.caption={from:innerFrom+scan.captionRange.from,to:innerFrom+scan.captionRange.to};
  if(scan.caption?.shortRange)spans.captionShort={from:innerFrom+scan.caption.shortRange.from,to:innerFrom+scan.caption.shortRange.to};
  if(scan.captionRange)spans.captionInsert={from:innerFrom+scan.caption.argStart,to:innerFrom+scan.caption.argStart};
  if(scan.label)spans.label={from:innerFrom+scan.label.argRange.from,to:innerFrom+scan.label.argRange.to};
  if(scan.labelRange)commands.label={from:innerFrom+scan.labelRange.from,to:innerFrom+scan.labelRange.to};
  const alignRange=scan.alignmentRanges[0];
  if(alignRange){spans.align={from:innerFrom+alignRange.from,to:innerFrom+alignRange.to};
    commands.align=spans.align;}
  return {attrs,spans,commands,close:closing.start,placementEnd};
}

function wrapSourceParts(source,types=null) {
  const wrap=wrapEnvironmentParts(source);
  if(!wrap)return null;
  const floatType=wrap.kind==='wrapfloat'?wrap.floatType:
    wrap.kind==='wraptable'||wrap.kind==='floatingtable'?'table':'figure';
  if(wrap.kind==='wrapfloat'&&!['figure','table'].includes(floatType)&&!floatTypesHas(types,floatType))return null;
  const placement=wrapPlacement(wrap.position);
  const baseAttrs=()=>({wrap:true,wrapKind:wrap.kind,wrapSide:wrap.position,wrapPosition:wrap.position,
    wrapLogicalSide:placement.logical,
    wrapMovable:wrap.kind==='floatingfigure'||wrap.kind==='floatingtable'?true:placement.movable,
    wrapWidth:wrap.width,wrapOverhang:wrap.overhang,wrapLines:wrap.lines,
    ...(wrap.kind==='wrapfloat'&&{wrapFloatType:floatType,floatType,floatEnvironment:'wrapfloat'}),
    ...(wrap.kind!=='wrapfloat'&&floatType!=='figure'&&{floatType,floatEnvironment:wrap.kind})});
  const inner=wrap.body,innerFrom=wrap.bodyFrom;
  const imageMatch=/\\includegraphics(?:\[[^\]]*\])?\{[^{}\\\r\n%]+\}/.exec(inner);
  if(!imageMatch)return null;
  const scan=scanFloatCommands(inner);
  if(!scan)return null;
  const imageExpression=removeRanges(inner,[scan.captionRange,scan.labelRange,...scan.alignmentRanges]).trim();
  const image=parseImageMarkup(imageExpression)??parseImageMarkup(imageMatch[0]);
  if(!image)return null;
  const imageSource=image.attrs.imageSource??imageExpression;
  const imageAt=inner.indexOf(imageSource);
  if(imageAt<0||inner.indexOf(imageSource,imageAt+1)>=0)return null;
  const caption=scan.caption,alignment=alignmentFrom(scan,inner);
  const attrs={border:false,borderWidth:'0.4pt',borderColor:'#000000',background:null,flipH:false,flipV:false,
    cropLeft:null,cropBottom:null,cropRight:null,cropTop:null,
    ...image.attrs,...baseAttrs(),figure:false,centered:alignment==='center',align:alignment,
    caption:caption?.value??null,captionEnabled:Boolean(caption),
    captionNumbered:caption?caption.numbered:true,captionShort:caption?.short??null,
    captionCommand:caption?.command??null,
    captionPosition:caption?.topcaption||(scan.captionRange&&scan.captionRange.from<imageAt)?'above':'below',
    label:scan.label?.value??null};
  const spans={},commands={};
  spans.wrapWidth=wrap.ranges.width;
  spans.position=wrap.ranges.position;
  spans.positionInsert=wrap.ranges.positionInsert;
  if(wrap.ranges.lines)spans.lines=wrap.ranges.lines;
  if(wrap.ranges.overhang)spans.overhang=wrap.ranges.overhang;
  spans.linesFull=wrap.ranges.linesFull;
  spans.overhangFull=wrap.ranges.overhangFull;
  spans.image={from:innerFrom+imageAt,to:innerFrom+imageAt+imageSource.length};
  commands.image=spans.image;
  spans.path=spans.image;commands.path=commands.image;
  if(scan.captionRange){
    spans.caption={from:innerFrom+scan.caption.bodyRange.from,to:innerFrom+scan.caption.bodyRange.to};
    commands.caption={from:innerFrom+scan.captionRange.from,to:innerFrom+scan.captionRange.to};
    spans.captionInsert={from:innerFrom+scan.caption.argStart,to:innerFrom+scan.caption.argStart};
  }
  if(scan.caption?.shortRange)
    spans.captionShort={from:innerFrom+scan.caption.shortRange.from,to:innerFrom+scan.caption.shortRange.to};
  if(scan.label){
    spans.label={from:innerFrom+scan.label.argRange.from,to:innerFrom+scan.label.argRange.to};
    commands.label={from:innerFrom+scan.labelRange.from,to:innerFrom+scan.labelRange.to};
  }
  const alignRange=scan.alignmentRanges[0];
  if(alignRange){
    spans.align={from:innerFrom+alignRange.from,to:innerFrom+alignRange.to};
    commands.align=spans.align;
  }
  return {attrs,spans,commands,wrap,close:wrap.close,placementEnd:innerFrom};
}

// The caption and its short title form one command. Insert the label
// after the counter step, even when both are added in one transaction.
function patchFigureCaption(source,parsed,target,edits,eol){
  const before=parsed.attrs,{caption,label}=parsed.commands;
  const toggled=target.captionEnabled!==undefined&&target.captionEnabled!==before.captionEnabled;
  if(toggled)target.caption=target.captionEnabled?target.caption??'':null;
  target.captionEnabled=target.caption!=null;
  if(!target.captionEnabled){
    target.captionShort=null;
    target.captionNumbered=true;
  }
  const raw=range=>range?source.slice(range.from,range.to):'';
  const moving=target.captionEnabled&&caption&&target.captionPosition!==before.captionPosition;
  const above=target.captionPosition==='above';
  const at=above?parsed.spans.image?.from:parsed.close;
  if(moving&&(!parsed.spans.image||before.captionCommand==='\\topcaption'))return false;
  const next=target.captionEnabled?captionSource(raw(caption),{
    command:before.captionCommand??'\\caption',star:target.captionNumbered===false,
    short:target.captionShort,body:target.caption}):'';
  const nextLabel=target.label!=null?labelSource(raw(label),target.label):'';
  const moveLabel=label&&moving&&!above&&label.from<at;
  const insert=(position,text)=>{
    const pad=/(?:^|\r?\n)([ \t]*)$/.exec(source.slice(0,position))?.[1];
    edits.push({from:position,to:position,value:pad==null?eol+text+eol:text+eol+pad});
  };
  if(caption&&next!==raw(caption)||moving)edits.push({...caption,value:moving?'':next});
  if(label&&(moveLabel||nextLabel!==raw(label)))edits.push({...label,value:moveLabel?'':nextLabel});
  const addLabel=nextLabel&&(!label||moveLabel);
  if(next&&(!caption||moving)){
    if(at==null)return false;
    const position=!caption&&label&&label.from<at?label.from:at;
    insert(position,next+(addLabel?eol+nextLabel:''));
  }else if(addLabel)insert(parsed.close,nextLabel);
  return true;
}

function serializeSourceWrapFigure(attrs) {
  const source=attrs.figureSource;
  const parsed=wrapSourceParts(source,attrs.floatType?new Set([attrs.floatType]):null);
  if(!parsed||!attrs.wrap)return null;
  if((attrs.wrapKind??'wrapfigure')!==parsed.attrs.wrapKind)return null;
  if((attrs.wrapFloatType??attrs.floatType??null)!==(parsed.attrs.wrapFloatType??parsed.attrs.floatType??null))return null;
  const target={...attrs,align:attrs.align??(attrs.centered?'center':null)};
  const edits=[],eol=source.includes('\r\n')?'\r\n':'\n';
  const alignment={center:'\\centering',right:'\\raggedleft',left:'\\raggedright'};
  const floating=parsed.wrap.kind==='floatingfigure'||parsed.wrap.kind==='floatingtable';
  const lines=target.wrapLines===null||target.wrapLines===undefined||target.wrapLines===''
    ?null:String(target.wrapLines).trim();
  if(lines!==null&&!/^\d+$/.test(lines))return null;
  if(floating&&lines!==null)return null;
  if(lines!==(parsed.attrs.wrapLines??null)){
    if(lines===null){
      if(!parsed.spans.linesFull)return null;
      edits.push({...parsed.spans.linesFull,value:''});
    }else if(parsed.spans.lines){
      edits.push({...parsed.spans.lines,value:lines});
    }else if(parsed.spans.position){
      const at=parsed.spans.position.from-1;
      edits.push({from:at,to:at,value:'['+lines+']'});
    }else return null;
  }
  const side=String(target.wrapSide??target.wrapPosition??'r').trim();
  if(side!==parsed.attrs.wrapSide){
    const pattern=floating?FLOATFLT_POSITION_CODES:WRAP_POSITION_CODES;
    if(!pattern.test(side))return null;
    if(parsed.spans.position)edits.push({...parsed.spans.position,value:side});
    else if(parsed.spans.positionInsert)
      edits.push({from:parsed.spans.positionInsert.from,to:parsed.spans.positionInsert.to,
        value:'['+side+']'});
    else return null;
  }else if(floating&&!parsed.spans.position&&parsed.spans.positionInsert){
    edits.push({from:parsed.spans.positionInsert.from,to:parsed.spans.positionInsert.to,
      value:'['+side+']'});
  }
  const overhang=target.wrapOverhang?.trim()||null;
  if(floating&&overhang!==null)return null;
  if(overhang!==(parsed.attrs.wrapOverhang??null)){
    if(overhang===null){
      if(!parsed.spans.overhangFull)return null;
      edits.push({...parsed.spans.overhangFull,value:''});
    }else if(!wrapLength(overhang))return null;
    else if(parsed.spans.overhang)edits.push({...parsed.spans.overhang,value:overhang});
    else if(parsed.spans.wrapWidth){
      const at=parsed.spans.wrapWidth.from-1;
      edits.push({from:at,to:at,value:'['+overhang+']'});
    }else return null;
  }
  if((target.wrapWidth??null)!==(parsed.attrs.wrapWidth??null)){
    const value=String(target.wrapWidth??'').trim();
    if(!wrapLength(value)||!parsed.spans.wrapWidth)return null;
    edits.push({...parsed.spans.wrapWidth,value});
  }
  if(parsed.spans.image&&parsed.attrs.imageSource!==undefined){
    const image=serializeImageExpression(parsed.attrs.imageSource,{...attrs,path:attrs.path});
    if(image===null)return null;
    if(image!==parsed.attrs.imageSource)edits.push({...parsed.spans.image,value:image});
  }else if(attrs.path!==parsed.attrs.path)return null;
  const commandAt=(at,text)=>{
    const line=/(?:^|\r?\n)([ \t]*)$/.exec(source.slice(0,at)),pad=line?.[1]??'';
    return line
      ?{from:at,to:at,value:text+eol+pad}
      :{from:at,to:at,value:eol+pad+text+eol+pad};
  };
  if(!patchFigureCaption(source,parsed,target,edits,eol))return null;
  if(target.align!==parsed.attrs.align){
    const value=alignment[target.align]??'';
    if(parsed.spans.align)edits.push({...parsed.spans.align,value});
    else if(value)edits.push(commandAt(parsed.spans.image?.from??parsed.close,value));
  }
  const result=edits.sort((a,b)=>b.from-a.from).reduce((text,edit)=>
    text.slice(0,edit.from)+edit.value+text.slice(edit.to),source);
  const check=wrapSourceParts(result,attrs.floatType?new Set([attrs.floatType]):null);
  if(!check)return null;
  const keys=['wrap','wrapKind','wrapFloatType','wrapSide','wrapWidth','wrapOverhang','wrapLines',
    'caption','captionEnabled','captionNumbered','captionShort',
    'label','path','width','height','totalheight','scale','angle','origin','keepAspect',
    'flipH','flipV','border','borderWidth','borderColor','background',
    'cropLeft','cropBottom','cropRight','cropTop','align','centered'];
  if(keys.some(key=>Object.hasOwn(target,key)&&(check.attrs[key]??null)!==(target[key]??null)))return null;
  return result;
}

// Patch only known arguments; comments, indentation, optional captions and EOLs
// outside those arguments remain exact. null means the rich edit is unsafe.
export function serializeSourceFigure(attrs) {
  const source=attrs.figureSource;
  if(attrs.wrap)return serializeSourceWrapFigure(attrs);
  const types=attrs.floatType?new Set([attrs.floatType]):null;
  const sideways=Boolean(attrs.sideways)||/\\begin\{sideways(?:figure|table)\*?\}/.test(String(source??''));
  const parsed=typeof source==='string'
    ?(figureParts(source,types,{sideways})??figurePartsFlexible(source,types,{sideways})):null;
  if(!parsed || !attrs.figure)return null;
  if(attrs.wrap)return null;
  const target={...attrs,placement:attrs.fixed && !attrs.placement ? 'H' : attrs.placement,align:attrs.align??(attrs.centered?'center':null)};
  const edits=[],eol=source.includes('\r\n')?'\r\n':'\n';
  const alignment={center:'\\centering',right:'\\raggedleft',left:'\\raggedright'};
  if(parsed.spans.image&&parsed.attrs.imageSource!==undefined){
    const image=serializeImageExpression(parsed.attrs.imageSource,{...attrs,path:attrs.path});
    if(image===null)return null;
    if(image!==parsed.attrs.imageSource)edits.push({...parsed.spans.image,value:image});
  }else if(attrs.path!==parsed.attrs.path)return null;
  if(!patchFigureCaption(source,parsed,target,edits,eol))return null;
  for(const key of ['align','placement']) {
    const value=target[key]??null;if(value===parsed.attrs[key])continue;
    if(value!==null && typeof value!=='string')return null;
    if(key==='align' && value!==null && !alignment[value])return null;
    if(key==='align'&&parsed.commands.alignmentEnvironment){
      const name={center:'center',right:'flushright',left:'flushleft'}[value];
      for(const token of parsed.commands.alignmentEnvironment)
        edits.push({from:token.index,to:token.end,value:name?'\\'+token.kind+'{'+name+'}':''});
    }else if(parsed.spans[key]) {
      edits.push({...((value===null)?parsed.commands[key]:parsed.spans[key]),value:value===null?'':key==='align'?alignment[value]:value});
    } else if(value!==null) {
      const at=key==='placement'?parsed.placementEnd:(parsed.spans.image?.from??parsed.close);
      const insert=key==='placement'?'['+value+']':eol+alignment[value]+eol;
      edits.push({from:at,to:at,value:insert});
    }
  }
  const result=edits.sort((a,b)=>b.from-a.from).reduce((s,e)=>s.slice(0,e.from)+e.value+s.slice(e.to),source);
  const check=figureParts(result,types,{sideways})??figurePartsFlexible(result,types,{sideways});
  if(!check)return null;
  const keys=['placement','path','caption','label','align','captionShort','captionNumbered'];
  if(keys.some(key=>check.attrs[key] !== (target[key]??null)))return null;
  for(const key of ['width','height','totalheight','scale','angle','origin','graphboxAlign'])
    if(Object.hasOwn(attrs,key)&&(check.attrs[key]??null)!==(attrs[key]??null))return null;
  return result;
}

function dimension(value) {
  return imageWidthPattern.test(String(value ?? '').trim()) ? String(value).trim() : null;
}

// Balanced comma scan for keyval arguments: braces protect both commas and
// equals signs, so {small,color=red} stays one value. Comments and escaped
// characters are source trivia and must not split a value either.
function keyvalEntries(source,from,to) {
  const entries=[];
  let start=from,depth=0;
  const push=end=>{
    const offset=trivia(source,start);
    const trimmed=source.slice(offset,end).trimEnd();
    if(!trimmed)return;
    const equal=trimmed.indexOf('=');
    const key=(equal<0?trimmed:trimmed.slice(0,equal)).trim();
    const keyFrom=offset;
    const keyTo=keyFrom+key.length;
    let value=null,valueFrom=null,valueTo=null;
    if(equal>=0){
      let valueStart=offset+equal+1;
      while(valueStart<offset+trimmed.length&&/\s/.test(source[valueStart]))valueStart++;
      let valueEnd=offset+trimmed.length;
      while(valueEnd>valueStart&&/\s/.test(source[valueEnd-1]))valueEnd--;
      if(source[valueStart]==='{') {
        const inner=group(source,valueStart);
        if(inner&&inner.end<=valueEnd&&trivia(source,inner.end)>=valueEnd){
          valueStart++;valueEnd=inner.end-1;
        }
      }
      value=source.slice(valueStart,valueEnd);
      valueFrom=valueStart;valueTo=valueEnd;
    }
    entries.push({key:key.toLowerCase(),raw:trimmed,from:offset,to:offset+trimmed.length,
      keyFrom,keyTo,value,valueFrom,valueTo});
    start=end;
  };
  for(let index=from;index<to;index++){
    if(source[index]==='%'){while(index<to&&!/[\r\n]/.test(source[index]))index++;continue;}
    if(source[index]==='\\'){index++;continue;}
    if(source[index]==='{')depth++;
    else if(source[index]==='}')depth--;
    else if(source[index]===','&&!depth){push(index);start=index+1;}
  }
  push(to);
  return entries;
}

// Canonical TeX lengths -> CSS pixels. Raster natural sizes already use CSS
// pixels (XeTeX reads PNG/JPEG at 96 dpi), so keeping the box layer in px lets
// the NodeView consume the same numbers the PDF probe reports.
const TEX_UNIT_PX = Object.freeze({
  px:1, bp:96/72, pt:96/72.27, pc:12*96/72.27, 'in':96, cm:96/2.54, mm:96/25.4,
});
const SPACE_LENGTHS = Object.freeze({
  textwidth:'textwidth', linewidth:'linewidth', columnwidth:'columnwidth',
  hsize:'textwidth', paperwidth:'paperwidth',
  baselineskip:'baselineskip', ex:'ex', em:'em',
  gwidth:'gwidth', gheight:'gheight', gdepth:'gdepth',
});

function splitLengthList(value) {
  const text=String(value??'').trim();
  if(!text)return [];
  const parts=[];let start=0,depth=0;
  for(let index=0;index<=text.length;index++){
    const char=text[index];
    if(char==='\\'){index++;continue;}
    if(char==='{')depth++;
    else if(char==='}')depth--;
    else if((index===text.length||/\s/.test(char))&&!depth){
      if(index>start)parts.push(text.slice(start,index));
      start=index+1;
    }
  }
  return parts;
}

function stripOuterGroup(value) {
  const text=String(value??'').trim();
  if(text.startsWith('{')) {
    const inner=group(text,0);
    if(inner&&trivia(text,inner.end)===text.length)return inner.value.trim();
  }
  return text;
}

// Evaluate a literal length or a simple <factor>\length expression. Unknown TeX
// remains null; callers mark the geometry approximate instead of inventing a
// value.
export function texLengthToPx(value, context = {}) {
  if(value===null||value===undefined)return null;
  if(typeof value==='number')return Number.isFinite(value)?value:null;
  let text=stripOuterGroup(value).replace(/\s+/g,' ').trim();
  if(!text)return null;
  const macro=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))?\s*\\([A-Za-z]+)$/.exec(text);
  if(macro){
    const name=SPACE_LENGTHS[macro[2].toLowerCase()];
    if(!name)return null;
    const amount=macro[1]===undefined?1:Number(macro[1]);
    const base=Number(context[name]);
    return Number.isFinite(base)?amount*base:null;
  }
  const simple=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*([A-Za-z]+)$/.exec(text);
  if(simple){
    const unit=simple[2].toLowerCase();
    if(!(unit in TEX_UNIT_PX))return null;
    return Number(simple[1])*TEX_UNIT_PX[unit];
  }
  // Fast, common calc form: two literal terms joined by + or -.
  const calc=/^(.+?)\s*([+-])\s*(.+)$/.exec(text);
  if(calc){
    const left=texLengthToPx(calc[1],context),right=texLengthToPx(calc[3],context);
    if(left===null||right===null)return null;
    return calc[2]==='+'?left+right:left-right;
  }
  return null;
}

function parseBool(value, fallback=true) {
  if(value===null||value===undefined||value==='')return fallback;
  return !/^(?:false|no|0|off)$/i.test(stripOuterGroup(clean(String(value))));
}

function parseAngle(value) {
  const text=stripOuterGroup(value);
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text))return null;
  return Number(text);
}

function parseScaleFactors(value) {
  const text=String(value??'').trim();
  if(!text)return null;
  if(!text.includes('{')){
    const bare=Number(text);
    return Number.isFinite(bare)?{x:bare,y:bare}:null;
  }
  const groups=[];
  for(let cursor=0;cursor<text.length;){
    cursor=trivia(text,cursor);
    if(cursor>=text.length)break;
    if(text[cursor]!=='{')return null;
    const inner=group(text,cursor);
    if(!inner)return null;
    groups.push(Number(inner.value.trim()));
    cursor=trivia(text,inner.end);
  }
  if(groups.length===1&&Number.isFinite(groups[0]))return {x:groups[0],y:groups[0]};
  if(groups.length===2&&groups.every(Number.isFinite))return {x:groups[0],y:groups[1]};
  return null;
}

const GRAPHICS_STRING_KEYS=new Set(['width','height','totalheight','scale','angle','origin']);
const GRAPHICS_LIST_KEYS=new Set(['trim','viewport','bb']);
const GRAPHICS_FLAG_KEYS=new Set(['keepaspectratio','clip']);
const GRAPHICS_GRAPHBOX_KEYS=new Set(['align','vsmash','hsmash','smash','vshift','hshift',
  'tmargin','bmargin','vmargin','lmargin','rmargin','hmargin','margin','hide']);
const GRAPHICS_KNOWN_KEYS=new Set([...GRAPHICS_STRING_KEYS,...GRAPHICS_LIST_KEYS,
  ...GRAPHICS_FLAG_KEYS,...GRAPHICS_GRAPHBOX_KEYS]);

function graphicsOptionEntries(source,from,to) {
  return keyvalEntries(source,from,to).map(entry=>({
    key:entry.key,value:entry.value,raw:entry.raw,
    from:entry.from,to:entry.to,keyFrom:entry.keyFrom,keyTo:entry.keyTo,
    valueFrom:entry.valueFrom,valueTo:entry.valueTo,
  }));
}

// Shared graphics keyval AST. Known keys also receive typed fields; every key,
// including graphbox/adjustbox extensions and unknown ones, remains in order.
export function parseGraphicsOptions(raw = '', source = String(raw ?? '')) {
  const attrs = {graphicsOptions: []};
  const entries = graphicsOptionEntries(source, 0, source.length);
  for (const entry of entries) {
    const name = entry.key;
    attrs.graphicsOptions.push({key:name,value:entry.value,raw:entry.raw});
    if (name === 'keepaspectratio') { attrs.keepAspect = parseBool(entry.value); attrs.keepaspectratio = attrs.keepAspect; }
    else if (name === 'clip') attrs.clip = parseBool(entry.value);
    else if (GRAPHICS_LIST_KEYS.has(name)) attrs[name] = splitLengthList(clean(entry.value ?? ''));
    else if (GRAPHICS_STRING_KEYS.has(name)) attrs[name] = clean(entry.value ?? '').trim();
  }
  // A graphbox align key is vertical alignment and must not be confused with
  // the figure's horizontal `align` attribute.
  const align = [...entries].reverse().find(entry => entry.key === 'align');
  if (align) attrs.graphboxAlign = clean(align.value ?? '').trim() || 'c';
  if (entries.some(entry => !GRAPHICS_KNOWN_KEYS.has(entry.key))) attrs.graphicsOpaqueKeys =
    [...new Set(entries.filter(entry => !GRAPHICS_KNOWN_KEYS.has(entry.key)).map(entry => entry.key))];
  return attrs;
}

const EPSFIG_IGNORED_KEYS=new Set(['clip','prolog','silent']);
function parseEpsfigMarkup(source) {
  const text=String(source??'');
  if(!text.startsWith('\\epsfig'))return null;
  const open=trivia(text,'\\epsfig'.length);
  if(text[open]!=='{')return null;
  const argument=group(text,open);
  if(!argument||trivia(text,argument.end)!==text.length)return null;
  const entries=keyvalEntries(text,open+1,argument.end-1);
  const attrs={};
  let path=null;
  for(const entry of entries){
    if(entry.key==='file'||entry.key==='figure'){
      const value=entry.value?.trim()??'';
      if(!value||/[\\{}\r\n%]/.test(value))return null;
      path=value;
    }else if(entry.key==='width'||entry.key==='height'){
      const value=dimension(entry.value);
      if(value===null)return null;
      attrs[entry.key]=value;
    }else if(entry.key==='scale'||entry.key==='angle'||entry.key==='origin'){
      const value=entry.value?.trim()??'';
      if(!value||/[\\{}]/.test(value))return null;
      attrs[entry.key]=value;
    }else if(entry.key==='keepaspectratio'){
      attrs.keepAspect=true;
    }else if(EPSFIG_IGNORED_KEYS.has(entry.key)){
      continue;
    }else{
      // Keys the shared box geometry does not model yet stay Raw rather than
      // being dropped from the exported \epsfig call.
      return null;
    }
  }
  if(!path)return null;
  return {type:'documentImage',attrs:{path,...attrs,epsfig:true,graphicsSource:text}};
}

const ADJUSTBOX_SIZE_KEYS=Object.freeze({
  'min width':'adjustboxMinWidth','max width':'adjustboxMaxWidth',
  'min height':'adjustboxMinHeight','max height':'adjustboxMaxHeight',
  'min totalheight':'adjustboxMinTotalHeight','max totalheight':'adjustboxMaxTotalHeight',
  'min totalsize':'adjustboxMinTotalSize','max totalsize':'adjustboxMaxTotalSize',
});
const ADJUSTBOX_MARGIN_KEYS=new Set(['margin','margin*','padding','padding*','lmargin','rmargin',
  'tmargin','bmargin','hmargin','vmargin']);
const ADJUSTBOX_DECORATION_KEYS=new Set(['fbox','frame','cfbox','cframe','rndframe','rndfbox',
  'rndcorners','rndcornersbox','bgcolor','color','color*','width','sep','warn width']);
const ADJUSTBOX_KNOWN_KEYS=new Set(['trim','Trim','viewport','Viewport','Clip','Clip*','clip',
  'scale','reflect','valign','raise','set height','set depth','set vsize',...Object.keys(ADJUSTBOX_SIZE_KEYS),
  ...ADJUSTBOX_MARGIN_KEYS,...ADJUSTBOX_DECORATION_KEYS]);

function parseAdjustboxOptions(raw = '') {
  const attrs={adjustboxOptions:[]};
  for(const entry of keyvalEntries(raw,0,raw.length)){
    attrs.adjustboxOptions.push({key:entry.key,value:entry.value,raw:entry.raw});
    const key=entry.key;
    if(key==='clip')attrs.adjustboxClip=parseBool(entry.value);
    else if(key==='trim')attrs.adjustboxTrim=splitLengthList(entry.value);
    else if(key==='viewport')attrs.adjustboxViewport=splitLengthList(entry.value);
    else if(key==='scale'){
      const factors=parseScaleFactors(entry.value);
      if(factors)attrs.adjustboxScale=factors;
    } else if(key==='valign')attrs.adjustboxValign=String(entry.value??'').trim();
    else if(key==='raise')attrs.adjustboxRaise=parseRaiseValue(entry.value);
    else if(Object.hasOwn(ADJUSTBOX_SIZE_KEYS,key))attrs[ADJUSTBOX_SIZE_KEYS[key]]=entry.value?.trim()??'';
    else if(key==='set height')attrs.adjustboxSetHeight=entry.value?.trim()??'';
    else if(key==='set depth')attrs.adjustboxSetDepth=entry.value?.trim()??'';
    else if(key==='set vsize')attrs.adjustboxSetVSize=entry.value?.trim()??'';
  }
  const opaque=[...new Set(attrs.adjustboxOptions.filter(entry=>!ADJUSTBOX_KNOWN_KEYS.has(entry.key)).map(entry=>entry.key))];
  if(opaque.length)attrs.adjustboxOpaqueKeys=opaque;
  return attrs;
}

function parseRaiseValue(value) {
  const groups=[];
  const text=String(value??'').trim();
  for(let cursor=0;cursor<text.length;){
    cursor=trivia(text,cursor);
    if(cursor>=text.length)break;
    if(text[cursor]!=='{')return {amount:text};
    const inner=group(text,cursor);if(!inner)return {amount:text};
    groups.push(inner.value.trim());cursor=trivia(text,inner.end);
  }
  return groups.length?{amount:groups[0],height:groups[1]??null,depth:groups[2]??null}:{amount:text};
}

// \includegraphics with optional star and one balanced keyval group. The classic
// graphics interface with two optional coordinate groups is intentionally not
// coerced into the keyval model.
function parseIncludeGraphicsCommand(source, from = 0) {
  const text=String(source??'');
  const start=trivia(text,from);
  const command=/^\\includegraphics(\*)?/.exec(text.slice(start));
  if(!command)return null;
  let cursor=trivia(text,start+command[0].length);
  let optionsRaw='',optionsFrom=null,optionsTo=null,classic=false;
  if(text[cursor]==='['){
    const options=group(text,cursor,'[',']');
    if(!options)return null;
    optionsFrom=cursor+1;optionsTo=options.end-1;optionsRaw=text.slice(optionsFrom,optionsTo);
    cursor=trivia(text,options.end);
    if(text[cursor]==='[')classic=true;
  }
  if(classic)return {classic:true};
  const argument=group(text,cursor);
  if(!argument)return null;
  if(/[\\{}\r\n%]/.test(argument.value))return null;
  const end=argument.end;
  const commandSource=text.slice(start,end);
  return {
    start,end,cursorFrom:start,cursorTo:end,commandSource,
    optionsFrom,optionsTo,optionsRaw,classic:false,
    path:argument.value,pathFrom:cursor+1,pathTo:end-1,
    attrs:{...(command[1]&&{clip:true}),...parseGraphicsOptions(optionsRaw,optionsRaw)},
  };
}

const EMPTY_IMAGE_ATTRS=Object.freeze({});

function unwrapImage(source) {
  let text = String(source??'').trim();
  const attrs = {};
  const wrappers=[];
  let changed = true;
  while (changed) {
    changed = false;
    let match = /^\{\\setlength\{\\fboxrule\}\{([^{}]*)\}([\s\S]*)\}$/.exec(text);
    if (match) { attrs.borderWidth = match[1].trim(); text = match[2].trim(); wrappers.push('fboxrule'); changed = true; continue; }
    match = /^\\fbox\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.border = true; text = match[1].trim(); wrappers.push('fbox'); changed = true; continue; }
    match = /^\\fcolorbox(?:\[HTML\])?\{([^{}]*)\}\{[^{}]*\}\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.border = true; if (/^[\da-f]{6}$/i.test(match[1].trim())) attrs.borderColor = '#'+match[1].trim(); text = match[2].trim(); wrappers.push('fcolorbox'); changed = true; continue; }
    match = /^\\colorbox(?:\[HTML\])?\{([^{}]*)\}\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.background = /^[\da-f]{6}$/i.test(match[1].trim()) ? '#'+match[1].trim() : match[1].trim(); text = match[2].trim(); wrappers.push('colorbox'); changed = true; continue; }
    match = /^\\reflectbox\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.flipH = true; text = match[1].trim(); wrappers.push('reflectbox'); changed = true; continue; }
    match = /^\\scalebox\{1\}\[-1\]\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.flipV = true; text = match[1].trim(); wrappers.push('scalebox'); changed = true; continue; }
    if (/^\\adjustbox(?![A-Za-z])/.test(text)) {
      const cursor=trivia(text,'\\adjustbox'.length);
      const options=text[cursor]==='{'?group(text,cursor):null;
      const content=options?group(text,trivia(text,options.end)):null;
      if(!options||!content||trivia(text,content.end)!==text.length)break;
      const parsed=parseAdjustboxOptions(options.value);
      Object.assign(attrs,parsed);
      if(attrs.adjustboxTrim?.length===4){
        const [left,bottom,right,top]=attrs.adjustboxTrim;
        Object.assign(attrs,{cropLeft:left,cropBottom:bottom,cropRight:right,cropTop:top});
      }
      text=content.value.trim();wrappers.push('adjustbox');changed=true;continue;
    }
  }
  if(wrappers.length)attrs.imageWrappers=wrappers;
  return {text,attrs};
}

const RULE_DIMENSION=/^\d+(?:\.\d+)?(?:mm|cm|in|pt|bp)$/;
function parseImageMarkup(source) {
  const original=String(source??'').trim();
  const rule=/^\\rule\s*\{([^{}]+)\}\{([^{}]+)\}$/.exec(original);
  if(rule){
    const width=rule[1].trim(),height=rule[2].trim();
    if(RULE_DIMENSION.test(width)&&RULE_DIMENSION.test(height))
      return {type:'documentImage',attrs:{path:'',rule:{width,height},ruleSource:original}};
  }
  const {text:wrapped,attrs:outer} = unwrapImage(original);
  const epsfig=parseEpsfigMarkup(wrapped);
  if(epsfig)return Object.keys(outer).length?null:{...epsfig,attrs:{...epsfig.attrs,...outer}};
  const parsed=parseIncludeGraphicsCommand(wrapped,0);
  if(!parsed||parsed.classic||parsed.cursorTo!==wrapped.length)return null;
  return {
    type:'documentImage',
    attrs:{
      path:parsed.path,
      ...parsed.attrs,
      ...outer,
      imageSource:original,
    },
  };
}

function optionValue(attrs, key, list = 'graphicsOptions') {
  return [...(attrs?.[list] ?? [])].reverse().find(entry => entry.key === key)?.value ?? null;
}

function geometryLength(value, context, defaultUnit) {
  if(value===null||value===undefined||value==='')return null;
  const text=String(value).trim();
  if(defaultUnit && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text))
    return texLengthToPx(text+defaultUnit,context);
  return texLengthToPx(text,context);
}

function geometryLengths(value, context, defaultUnit = 'bp') {
  const list=Array.isArray(value)?value:splitLengthList(value);
  return list.map(entry => geometryLength(entry, context, defaultUnit));
}

function normalizeTrim(value) {
  const list=Array.isArray(value)?value.map(String):splitLengthList(value);
  if(list.length===1)return [list[0],list[0],list[0],list[0]];
  if(list.length===2)return [list[0],list[1],list[0],list[1]];
  return list.length===4?list:null;
}

function normalizeOrigin(origin) {
  if(origin===null||origin===undefined)return null;
  const text=String(origin).trim();
  return text||'c';
}

// Exact dimensions of the graphics rotation box, following graphics.sty's
// \Grot@box. The returned height/depth mirror TeX's non-negative box metrics;
// rotatedBounds is the visible rectangle for the NodeView only.
export function rotateGeometry(width, height, depth, angle, origin) {
  if(!Number.isFinite(angle)||!angle||!Number.isFinite(width)||!Number.isFinite(height))
    return {width,height,depth,rotatedBounds:{left:0,top:0,width,height}};
  const radians=angle*Math.PI/180,sin=Math.sin(radians),cos=Math.cos(radians);
  let x,y;
  if(origin===null){
    x=0;y=0;
  }else{
    x=width/2;y=(height-depth)/2;
    for(const token of String(origin)){
      if(token==='l')x=0;
      else if(token==='r')x=width;
      else if(token==='t')y=height;
      else if(token==='b')y=-depth;
      else if(token==='B')y=0;
    }
  }
  const r=width-x,l=-x,h=height-y,d=-depth-y;
  const px=(a,b)=>a*cos-b*sin, py=(a,b)=>a*sin+b*cos;
  let gHeight,gDepth,gLeft,gRight;
  if(sin>0){
    if(cos>0){
      gHeight=py(r,h);gRight=px(r,d);gLeft=px(l,h);gDepth=py(l,d);
    }else{
      gHeight=py(r,d);gRight=px(l,d);gLeft=px(r,h);gDepth=py(l,h);
    }
  }else if(cos<0){
    gHeight=py(l,d);gRight=px(l,h);gLeft=px(r,d);gDepth=py(r,h);
  }else{
    gHeight=py(l,h);gRight=px(r,h);gLeft=px(l,d);gDepth=py(r,d);
  }
  gHeight+=y;gDepth+=y;
  const outWidth=Math.max(0,gRight-gLeft);
  const outHeight=Math.max(0,gHeight);
  const outDepth=Math.max(0,-gDepth);
  // Visible rectangle in CSS coordinates (y down), normalised to the rotated
  // extent. It is presentation metadata, not the TeX box width/height/depth.
  const corners=[];
  const pivotX=x,pivotY=y;
  const rotateCss=(cx,cy)=>{
    const dx=cx-pivotX,dy=-(cy-pivotY);
    return {x:dx*cos+dy*sin,y:-dx*sin+dy*cos};
  };
  for(const [cx,cy] of [[0,0],[width,0],[0,height],[width,height]])
    corners.push(rotateCss(cx,cy));
  const minX=Math.min(...corners.map(point=>point.x)),maxX=Math.max(...corners.map(point=>point.x));
  const minY=Math.min(...corners.map(point=>point.y)),maxY=Math.max(...corners.map(point=>point.y));
  return {width:outWidth,height:outHeight,depth:outDepth,
    rotatedBounds:{left:minX,top:-maxY,width:maxX-minX,height:maxY-minY}};
}

function applyGraphbox(attrs, box, context) {
  const options=attrs.graphicsOptions??[];
  const option=key=>[...options].reverse().find(entry=>entry.key===key)?.value??null;
  const align=(attrs.graphboxAlign??option('align')??'').trim().toLowerCase();
  const vsmash=option('vsmash');
  const hsmash=option('hsmash');
  const smash=option('smash');
  let {width,height,depth}=box;
  const total=height+depth;
  if(align){
    const ex=Number(context.ex)||4.305;
    const lineTop=36/31*ex,lineCenter=18/31*ex;
    if(align==='b'||align==='l'){height=total;depth=0;}
    else if(align==='m'){height=total/2;depth=total/2;}
    else if(align==='u'){height=0;depth=total;}
    else if(align==='c'){height=total/2+lineCenter;depth=total/2-lineCenter;}
    else if(align==='t'){height=lineTop;depth=total-lineTop;}
  }
  if(vsmash!==null||smash!==null){height=0;depth=0;}
  if(hsmash!==null){width=0;}
  if(vsmash===null&&smash===null){
    const local={...context,gwidth:width,gheight:height,gdepth:depth};
    const add=key=>geometryLength(option(key),local,'bp');
    const t=add('tmargin'),b=add('bmargin'),l=add('lmargin'),r=add('rmargin');
    const v=add('vmargin'),h=add('hmargin'),all=add('margin');
    height+=Math.max(0,t??0)+Math.max(0,v??0)+Math.max(0,all??0);
    depth+=Math.max(0,b??0)+Math.max(0,v??0)+Math.max(0,all??0);
    width+=Math.max(0,l??0)+Math.max(0,h??0)+Math.max(0,all??0)
      +Math.max(0,r??0)+Math.max(0,h??0)+Math.max(0,all??0);
  }
  return {width,height,depth};
}

function applyAdjustbox(attrs, box, context) {
  const options=attrs.adjustboxOptions??[];
  // Keep ink separate from the occupied box. Only explicit scaling
  // changes the pixel size; trim and padding translate its origin.
  let scaleX=1,scaleY=1,offsetLeft=0,offsetTop=0;
  const scale=(x,y)=>{
    width*=x;height*=y;depth*=y;
    scaleX*=x;scaleY*=y;offsetLeft*=x;offsetTop*=y;
  };
  let {width,height,depth}=box;
  const unsupported=[];
  const lengths=(value,defaultUnit='bp')=>geometryLengths(value,context,defaultUnit);
  // trim/viewport act on the original content first; later keys see the result.
  for(const entry of options){
    if(entry.key==='trim'||entry.key==='viewport'){
      const crop=trimValue(attrs);
      const value=entry.key==='trim'&&crop!==null?crop:entry.value;
      const list=normalizeTrim(value);
      if(!list||list.length!==4){unsupported.push(entry.key);continue;}
      const [left,bottom,right,top]=lengths(list);
      if([left,bottom,right,top].some(value=>value===null)){unsupported.push(entry.key);continue;}
      offsetLeft+=left;offsetTop+=entry.key==='viewport'?height-top:top;
      if(entry.key==='viewport'){
        width=Math.max(0,right-left);height=Math.max(0,top-bottom);
        depth=Math.max(0,-bottom);
      }else{
        width=Math.max(0,width-left-right);
        height=Math.max(0,height-top-bottom);
      }
    }
  }
  for(const entry of options){
    const key=entry.key;
    if(key==='trim'||key==='viewport'||key==='clip')continue;
    if(key==='scale'){
      const factors=parseScaleFactors(entry.value);
      if(!factors){unsupported.push(key);continue;}
      scale(factors.x,factors.y);
    } else if(key==='valign'){
      const position=String(entry.value??'').trim();
      const total=height+depth;
      const ex=Number(context.ex)||4.305;
      const baselineSkip=Number(context.baselineskip)||12*96/72.27;
      if(position==='T'){height=0;depth=total;}
      else if(position==='M'){height=total/2;depth=total/2;}
      else if(position==='B'){height=total;depth=0;}
      else if(position==='t'){height=0.7*baselineSkip;depth=Math.max(0,total-height);}
      else if(position==='b'){depth=0.3*baselineSkip;height=Math.max(0,total-depth);}
      else if(position==='m'){height=total/2+ex;depth=Math.max(0,total-height);}
      else unsupported.push('valign');
    } else if(key==='raise'){
      const raise=parseRaiseValue(entry.value);
      const amount=geometryLength(raise.amount,context,'pt');
      const explicitHeight=raise.height?geometryLength(raise.height,context):null;
      const explicitDepth=raise.depth?geometryLength(raise.depth,context):null;
      if(amount===null){unsupported.push(key);continue;}
      height=Math.max(0,height+amount);depth=Math.max(0,depth-amount);
      if(explicitHeight!==null)height=Math.max(0,explicitHeight);
      if(explicitDepth!==null)depth=Math.max(0,explicitDepth);
    } else if(key==='set height'){
      const value=geometryLength(entry.value,context);if(value===null)unsupported.push(key);else height=value;
    } else if(key==='set depth'){
      const value=geometryLength(entry.value,context);if(value===null)unsupported.push(key);else depth=value;
    } else if(key==='max width'||key==='min width'||key==='max height'||key==='min height'||
      key==='max totalheight'||key==='min totalheight'){
      const target=geometryLength(entry.value,context);if(target===null){unsupported.push(key);continue;}
      let current;
      if(key.endsWith('width'))current=width;
      else if(key.endsWith('totalheight'))current=height+depth;
      else current=height;
      if(current<=0){unsupported.push(key);continue;}
      const grows=key.startsWith('min');
      if((grows&&current<target)||(!grows&&current>target)){
        const factor=target/current;
        scale(factor,factor);
      }
    } else if(key==='lmargin'||key==='rmargin'||key==='tmargin'||key==='bmargin'){
      const value=geometryLength(entry.value,context,key==='tmargin'||key==='bmargin'?'pt':'bp');
      if(value===null){unsupported.push(key);continue;}
      if(key==='lmargin')offsetLeft-=value;
      if(key==='tmargin')offsetTop-=value;
      if(key==='lmargin'||key==='rmargin')width+=value;
      else if(key==='tmargin')height+=value;
      else depth+=value;
    } else if(key==='margin'||key==='margin*'||key==='padding'||key==='padding*'||
      key==='hmargin'||key==='vmargin'){
      const list=normalizeTrim(entry.value);
      if(!list){unsupported.push(key);continue;}
      const [left,bottom,right,top]=lengths(list);
      if([left,bottom,right,top].some(value=>value===null)){unsupported.push(key);continue;}
      if(key!=='vmargin'){width+=left+right;offsetLeft-=left;}
      if(key!=='hmargin')offsetTop-=top;
      if(['vmargin','margin','margin*','padding','padding*'].includes(key))height+=top;
      if(['vmargin','margin','margin*','padding','padding*'].includes(key))depth+=bottom;
    } else if(ADJUSTBOX_DECORATION_KEYS.has(key)){
      unsupported.push(key);
    }
  }
  return {width,height,depth,unsupported,scaleX,scaleY,offsetLeft,offsetTop};
}

// The shared graphics box geometry. `intrinsic` is the natural image size in
// CSS pixels; `context` supplies resolved page lengths such as textwidth,
// baselineskip and ex. Nothing here reads a DOM display rectangle.
export function imageBoxGeometry(attrs = {}, intrinsic = {}, context = {}) {
  const naturalWidth=Number(utilLength(intrinsic.width ?? attrs.naturalWidth));
  const naturalHeight=Number(utilLength(intrinsic.height ?? attrs.naturalHeight));
  const naturalDepth=Number(utilLength(intrinsic.depth ?? attrs.naturalDepth ?? 0));
  if(!(naturalWidth>0)||!(naturalHeight>0))
    return {complete:false,width:0,height:0,depth:0,totalHeight:0,reason:'natural-size-unknown'};
  let baseWidth=naturalWidth,baseHeight=naturalHeight,baseDepth=naturalDepth;
  const graphics=attrs.graphicsOptions??[];
  const option=key=>[...graphics].reverse().find(entry=>entry.key===key)?.value??null;
  // graphicx assigns both keys to the same viewport operation.
  const cropKey=graphics.findLast(entry=>entry.key==='trim'||entry.key==='viewport')?.key;
  const trimRaw=attrs.trim??option('trim');
  const viewportRaw=cropKey==='trim'?null:attrs.viewport??option('viewport');
  const bbRaw=attrs.bb??option('bb');
  let cropBox=null;
  if(bbRaw){
    const values=geometryLengths(bbRaw,context);
    if(values.length===4&&values.every(Number.isFinite)){
      const [llx,lly,urx,ury]=values;
      baseWidth=Math.max(0,urx-llx);baseHeight=Math.max(0,ury-lly);baseDepth=0;
      cropBox={llx,lly,urx,ury};
    }
  }else if(viewportRaw){
    const values=geometryLengths(viewportRaw,context);
    if(values.length===4&&values.every(Number.isFinite)){
      const [llx,lly,urx,ury]=values;
      baseWidth=Math.max(0,urx-llx);baseHeight=Math.max(0,ury-lly);baseDepth=0;
      cropBox={llx,lly,urx,ury};
    }
  }else if(trimRaw){
    const list=normalizeTrim(trimRaw);
    const values=list?geometryLengths(list,context):[];
    if(values.length===4&&values.every(Number.isFinite)){
      const [left,bottom,right,top]=values;
      baseWidth=Math.max(0,baseWidth-left-right);
      baseHeight=Math.max(0,baseHeight-top-bottom);
    }
  }
  const keepAspect=attrs.keepAspect??attrs.keepaspectratio??parseBool(option('keepaspectratio'),false);
  // The keyval list is evaluated left-to-right like \setkeys{Gin}. In
  // particular [angle=90,width=3cm] resizes the rotated box, while
  // [width=3cm,angle=90] rotates the already resized box.
  const entries=(attrs.graphicsOptions??[]).map(entry=>({...entry}));
  const overlay=(key,value)=>{
    if(value===undefined)return;
    const indexes=entries.map((entry,index)=>entry.key===key?index:-1).filter(index=>index>=0);
    if(value===null){
      for(const index of indexes.reverse())entries.splice(index,1);
      return;
    }
    if(indexes.length)entries[indexes.at(-1)].value=String(value);
    else entries.push({key,value:String(value)});
  };
  overlay('width',attrs.width);
  overlay('height',attrs.height);
  overlay('totalheight',attrs.totalheight);
  overlay('scale',Object.hasOwn(attrs,'scale')?attrs.scale:undefined);
  overlay('angle',Object.hasOwn(attrs,'angle')?attrs.angle:undefined);
  overlay('origin',Object.hasOwn(attrs,'origin')?attrs.origin:undefined);
  let box={width:baseWidth,height:baseHeight,depth:baseDepth};
  let pendingWidth=null,pendingHeight=null,pendingTotal=false,tempswa=false;
  let rotationAngle=0,rotationOrigin=null,rotationBounds=null;
  // Before the first rotation, size the bitmap directly. Later operations
  // act on the rotated box, so compose them in CSS (top-left) coordinates.
  let scaleX=1,scaleY=1,matrix=null;
  const scaleBox=(current,sx,sy)=>{
    if(matrix)matrix=matrix.map((v,i)=>v*(i%2?sy:sx));
    else {scaleX*=sx;scaleY*=sy;}
    return {width:current.width*sx,height:current.height*sy,depth:current.depth*sy};
  };
  const applyPending=(current,allowKeep)=>{
    if(pendingWidth===null&&pendingHeight===null)return current;
    let sx=1,sy=1;
    const targetHeight=pendingTotal?pendingHeight:pendingHeight;
    const currentHeight=pendingTotal?current.height+current.depth:current.height;
    if(pendingWidth!==null&&pendingHeight!==null){
      sx=pendingWidth/current.width;sy=targetHeight/currentHeight;
      if(allowKeep&&keepAspect){const factor=Math.min(Math.abs(sx),Math.abs(sy));sx=factor;sy=factor;}
    }else if(pendingWidth!==null){sx=pendingWidth/current.width;sy=sx;}
    else if(pendingHeight!==null){sy=targetHeight/currentHeight;sx=sy;}
    pendingWidth=null;pendingHeight=null;pendingTotal=false;
    return scaleBox(current,sx,sy);
  };
  for(const entry of entries){
    const key=entry.key;
    if(key==='width'){pendingWidth=geometryLength(entry.value,context);}
    else if(key==='height'){pendingHeight=geometryLength(entry.value,context);pendingTotal=false;}
    else if(key==='totalheight'){pendingHeight=geometryLength(entry.value,context);pendingTotal=true;}
    else if(key==='scale'){
      const factors=parseScaleFactors(entry.value);
      if(factors){box=scaleBox(box,factors.x,factors.y);tempswa=true;}
    }else if(key==='angle'){
      box=applyPending(box,!tempswa);
      tempswa=true;
      const angle=parseAngle(entry.value)??0;
      const origin=normalizeOrigin(attrs.origin??option('origin'));
      const rotated=rotateGeometry(box.width,box.height,box.depth,angle,origin);
      if(angle){
        const rad=angle*Math.PI/180,cos=Math.cos(rad),sin=Math.sin(rad);
        const [a,b,c,d,x,y]=matrix??[1,0,0,1,0,0];
        const tx=-Math.min(0,box.width*cos)-Math.min(0,(box.height+box.depth)*sin);
        const ty=Math.max(0,box.width*sin)-Math.min(0,(box.height+box.depth)*cos);
        matrix=[a*cos+b*sin,b*cos-a*sin,c*cos+d*sin,d*cos-c*sin,x*cos+y*sin+tx,y*cos-x*sin+ty];
      }
      box={width:rotated.width,height:rotated.height,depth:rotated.depth};
      rotationAngle=angle;rotationOrigin=origin;rotationBounds=rotated.rotatedBounds;
    }
  }
  box=applyPending(box,!tempswa);
  const graphbox=applyGraphbox(attrs,box,context);
  box={width:graphbox.width,height:graphbox.height,depth:graphbox.depth};
  const hasCrop=['cropLeft','cropBottom','cropRight','cropTop']
    .some(key=>attrs[key]!==null&&attrs[key]!==undefined);
  const adjustboxOptions=attrs.adjustboxOptions?.length?[...attrs.adjustboxOptions]:[];
  if(hasCrop&&!adjustboxOptions.some(entry=>entry.key==='trim'))
    adjustboxOptions.push({key:'trim',value:trimValue(attrs)});
  const adjusted=applyAdjustbox({...attrs,adjustboxOptions},box,context);
  box={width:Math.max(0,adjusted.width),height:Math.max(0,adjusted.height),
    depth:Math.max(0,adjusted.depth)};
  let renderWidth=naturalWidth*scaleX,renderHeight=naturalHeight*scaleY;
  let offsetLeft=0,offsetTop=0;
  if(bbRaw){
    renderWidth=baseWidth*scaleX;renderHeight=baseHeight*scaleY;
  }else if(viewportRaw){
    const values=geometryLengths(viewportRaw,context);
    if(values.length===4&&values.every(Number.isFinite)){
      offsetLeft=values[0]*scaleX;
      offsetTop=(naturalHeight-values[3])*scaleY;
    }
  }else if(trimRaw){
    const list=normalizeTrim(trimRaw);
    const values=list?geometryLengths(list,context):[];
    if(values.length===4&&values.every(Number.isFinite))
      offsetLeft=values[0]*scaleX,offsetTop=values[3]*scaleY;
  }
  const {scaleX:factorX,scaleY:factorY}=adjusted;
  if(matrix){
    matrix=matrix.map((value,i)=>value*(i%2?factorY:factorX));
    const [a,b,c,d]=matrix;
    matrix[4]-=a*offsetLeft+c*offsetTop;
    matrix[5]-=b*offsetLeft+d*offsetTop;
    offsetLeft=offsetTop=0;
    rotationBounds={left:0,top:0,width:Math.abs(a)*baseWidth*scaleX+Math.abs(c)*baseHeight*scaleY,
      height:Math.abs(b)*baseWidth*scaleX+Math.abs(d)*baseHeight*scaleY};
  }else{
    renderWidth*=factorX;renderHeight*=factorY;
    offsetLeft*=factorX;offsetTop*=factorY;
  }
  offsetLeft+=adjusted.offsetLeft;offsetTop+=adjusted.offsetTop;
  const angle=rotationAngle||parseAngle(attrs.angle??option('angle'))||0;
  const origin=rotationOrigin??normalizeOrigin(attrs.origin??option('origin'));
  rotationBounds??={left:0,top:0,width:box.width,height:box.height};
  const unsupported=[...(adjusted.unsupported??[])];
  if(attrs.graphicsOpaqueKeys?.length)unsupported.push(...attrs.graphicsOpaqueKeys);
  if(attrs.adjustboxOpaqueKeys?.length)unsupported.push(...attrs.adjustboxOpaqueKeys);
  const totalHeight=box.height+box.depth;
  return {
    complete:unsupported.length===0&&[box.width,box.height,box.depth].every(Number.isFinite),
    natural:{width:naturalWidth,height:naturalHeight,depth:naturalDepth},
    box:{...box},
    render:{width:renderWidth,height:renderHeight,offsetLeft,offsetTop,matrix},
    width:box.width,height:box.height,depth:box.depth,totalHeight,
    baseline:box.depth,lineHeight:totalHeight,
    rotated:{angle,origin,bounds:rotationBounds},
    visibleBBox:{left:rotationBounds.left,top:rotationBounds.top,
      width:rotationBounds.width,height:rotationBounds.height},
    cropBox,unsupported:[...new Set(unsupported)],
  };
}

function utilLength(value) {
  return typeof value==='number'?value:texLengthToPx(value);
}

export const imageGeometry = imageBoxGeometry;

// Patch a keyval argument in place. Unknown entries keep their exact spelling
// and order; only the target keys change. `insertAt` is the index before which
// a newly added entry is placed (usually the closing bracket/brace).
function patchKeyvalEntries(source, from, to, targets) {
  const entries=keyvalEntries(source,from,to);
  const edits=[];
  const lastEntry=key=>[...entries].reverse().find(entry=>entry.key===key)??null;
  const valueCore=entry=>{
    let from=entry.valueFrom,to=entry.valueTo;
    while(from<to&&/\s/.test(source[from]))from++;
    while(to>from&&/\s/.test(source[to-1]))to--;
    const trailing=/\s*%[^\r\n]*\s*$/.exec(source.slice(from,to));
    if(trailing)to-=trailing[0].length;
    return {from,to};
  };
  const replace=(entry,value)=>{
    if(value===''){
      const flag=source.slice(entry.keyFrom,entry.keyTo);
      edits.push({from:entry.from,to:entry.to,value:flag});
    }else if(entry.valueFrom!==null){
      const core=valueCore(entry);
      edits.push({from:core.from,to:core.to,value});
    }else edits.push({from:entry.from,to:entry.to,value:entry.key+'='+value});
  };
  const additions=[];
  for(const [key,target] of targets){
    if(target==null)continue;
    const entry=lastEntry(key);
    if(entry)replace(entry,target);
    else additions.push(key+(target===''?'':'='+target));
  }
  // Drop every occurrence when clearing a key. A shared separator belongs
  // to just one deletion, even if the final two options both disappear.
  const removed=entry=>targets.get(entry.key)===null;
  let kept=false;
  for(const [index,entry] of entries.entries()){
    if(!removed(entry)){kept=true;continue;}
    let start=entry.from,end=entry.to;
    if(kept&&start>from&&source[start-1]===',')start--;
    else if(!kept&&end<to&&source[end]===',')end++;
    edits.push({from:start,to:end,value:''});
  }
  if(additions.length){
    const comma=kept&&source[to-1]!==','?',':'';
    edits.push({from:to,to,value:comma+additions.join(',')});
  }
  return edits.sort((a,b)=>b.from-a.from).reduce((text,edit)=>
    text.slice(0,edit.from)+edit.value+text.slice(edit.to),source);
}

function trimValue(attrs) {
  const left=attrs.cropLeft??null,bottom=attrs.cropBottom??null;
  const right=attrs.cropRight??null,top=attrs.cropTop??null;
  if(left===null&&bottom===null&&right===null&&top===null)return null;
  return [left??'0cm',bottom??'0cm',right??'0cm',top??'0cm'].join(' ');
}

function listValue(value) {
  return Array.isArray(value)?value.join(' '):value;
}

function serializeGraphicsCommand(commandSource, attrs) {
  const parsed=parseIncludeGraphicsCommand(commandSource,0);
  if(!parsed||parsed.classic||parsed.cursorTo!==commandSource.length)return null;
  const optionsFrom=parsed.optionsFrom??(parsed.pathFrom-1);
  const optionsTo=parsed.optionsTo??(parsed.pathFrom-1);
  const hasOptions=parsed.optionsFrom!==null;
  const targets=new Map();
  const target=(key,value)=>{
    if(value!==undefined)targets.set(key,value===null?null:String(value));
  };
  if(Object.hasOwn(attrs,'path')&&attrs.path!==undefined&&attrs.path!==parsed.path){
    if(attrs.path===null||/[\\{}\r\n%]/.test(attrs.path))return null;
  }
  target('width',Object.hasOwn(attrs,'width')?attrs.width:undefined);
  target('height',Object.hasOwn(attrs,'height')?attrs.height:undefined);
  target('totalheight',Object.hasOwn(attrs,'totalheight')?attrs.totalheight:undefined);
  target('scale',Object.hasOwn(attrs,'scale')?attrs.scale:undefined);
  target('angle',Object.hasOwn(attrs,'angle')?attrs.angle:undefined);
  target('origin',Object.hasOwn(attrs,'origin')?attrs.origin:undefined);
  if(Object.hasOwn(attrs,'clip'))target('clip',attrs.clip===true?'':attrs.clip===false?null:undefined);
  if(Object.hasOwn(attrs,'keepAspect')&&attrs.keepAspect!==null&&attrs.keepAspect!==undefined)
    target('keepaspectratio',attrs.keepAspect===false?null:'');
  target('trim',Object.hasOwn(attrs,'trim')?listValue(attrs.trim):undefined);
  target('viewport',Object.hasOwn(attrs,'viewport')?listValue(attrs.viewport):undefined);
  target('bb',Object.hasOwn(attrs,'bb')?listValue(attrs.bb):undefined);
  if(Object.hasOwn(attrs,'graphboxAlign'))target('align',attrs.graphboxAlign);
  // Unedited values retain their source spelling, including explicit
  // false flags, comments, and grouping.
  for(const [key,value] of targets){
    const field=key==='keepaspectratio'?'keepAspect':key==='align'?'graphboxAlign':key;
    const original=parsed.attrs[field];
    if(original===undefined)continue;
    if(GRAPHICS_FLAG_KEYS.has(key)?original===(value===''):listValue(original)===value)
      targets.delete(key);
  }
  let result=patchKeyvalEntries(commandSource,optionsFrom,optionsTo,targets);
  if(!hasOptions&&targets.size&&[...targets.values()].some(value=>value!==null&&value!==undefined)){
    const inserted=[...targets].filter(([,value])=>value!==null&&value!==undefined)
      .map(([key,value])=>key+(value===''?'':'='+value)).join(',');
    const before=commandSource.slice(0,parsed.pathFrom-1);
    const after=commandSource.slice(parsed.pathFrom-1);
    result=before+'['+inserted+']'+after;
  }
  if(Object.hasOwn(attrs,'path')&&attrs.path!==undefined&&attrs.path!==parsed.path){
    const pathStart=result.indexOf('{',result.length-commandSource.length+parsed.pathFrom-1);
    if(pathStart<0)return null;
    const pathGroup=group(result,pathStart);
    if(!pathGroup)return null;
    result=result.slice(0,pathStart+1)+attrs.path+result.slice(pathGroup.end-1);
  }
  const check=parseIncludeGraphicsCommand(result,0);
  if(!check||check.classic||check.cursorTo!==result.length)return null;
  if(Object.hasOwn(attrs,'path')&&attrs.path!==undefined&&check.path!==attrs.path)return null;
  return result;
}

function patchAdjustboxOptions(source, from, to, attrs) {
  const targets=new Map();
  const target=(key,value)=>{if(value!==undefined)targets.set(key,value===null?null:String(value));};
  const crop=trimValue(attrs);
  if(crop!==null)target('trim',crop);
  if(attrs.adjustboxClip!=null)target('clip',attrs.adjustboxClip?'':null);
  if(attrs.adjustboxScale)target('scale','{'+attrs.adjustboxScale.x+'}{'+attrs.adjustboxScale.y+'}');
  for(const [key,field] of [['max width','adjustboxMaxWidth'],['min width','adjustboxMinWidth'],
    ['max height','adjustboxMaxHeight'],['min height','adjustboxMinHeight'],
    ['max totalheight','adjustboxMaxTotalHeight'],['min totalheight','adjustboxMinTotalHeight']])
    target(key,Object.hasOwn(attrs,field)?attrs[field]:undefined);
  if(Object.hasOwn(attrs,'adjustboxValign'))target('valign',attrs.adjustboxValign);
  if(attrs.adjustboxRaise?.amount!==undefined){
    const raise=attrs.adjustboxRaise;
    target('raise',raise.height?('{'+raise.amount+'}{'+raise.height+'}'+(raise.depth?'{'+raise.depth+'}':'')):
      raise.amount);
  }
  return patchKeyvalEntries(source,from,to,targets);
}

function patchWrappedGroup(text, prefixLength, attrs, optionGroups = 0) {
  let cursor=trivia(text,prefixLength);
  for(let index=0;index<optionGroups;index++){
    if(text[cursor]!=='{')return null;
    const skipped=group(text,cursor);
    if(!skipped)return null;
    cursor=trivia(text,skipped.end);
  }
  if(text[cursor]!=='{')return null;
  const content=group(text,cursor);
  if(!content||trivia(text,content.end)!==text.length)return null;
  const inner=serializeImageExpression(content.value,attrs);
  if(inner===null)return null;
  return text.slice(0,cursor+1)+inner+text.slice(content.end-1);
}

// Patch only the authored image expression. Unsupported wrappers are left
// untouched (the caller keeps the original source instead of rewriting).
function serializeImageExpression(source, attrs) {
  const text=String(source??'').trim();
  if(/^\\epsfig(?![A-Za-z])/.test(text))return serializeSourceGraphics(attrs);
  if(/^\\includegraphics(?![A-Za-z])/.test(text)){
    const command=serializeGraphicsCommand(text,attrs);
    if(command===null)return null;
    const trim=trimValue(attrs);
    return trim===null?command:'\\adjustbox{trim='+trim+',clip}{'+command+'}';
  }
  if(/^\\adjustbox(?![A-Za-z])/.test(text)){
    const cursor=trivia(text,'\\adjustbox'.length);
    const options=text[cursor]==='{'?group(text,cursor):null;
    const contentStart=options?trivia(text,options.end):-1;
    const content=options?group(text,contentStart):null;
    if(!options||!content||trivia(text,content.end)!==text.length)return null;
    const inner=serializeImageExpression(content.value,{...attrs,cropLeft:null,cropRight:null,cropBottom:null,cropTop:null});
    if(inner===null)return null;
    const patchedOptions=patchAdjustboxOptions(text,cursor+1,options.end-1,attrs);
    const delta=patchedOptions.length-text.length;
    return patchedOptions.slice(0,contentStart+1+delta)+inner+
      patchedOptions.slice(content.end-1+delta);
  }
  if(/^\\fbox(?![A-Za-z])/.test(text))return patchWrappedGroup(text,'\\fbox'.length,attrs);
  if(/^\\reflectbox(?![A-Za-z])/.test(text))return patchWrappedGroup(text,'\\reflectbox'.length,attrs);
  if(/^\\colorbox(?![A-Za-z])/.test(text))return patchWrappedGroup(text,'\\colorbox'.length,attrs,1);
  if(/^\\fcolorbox(?![A-Za-z])/.test(text)){
    let cursor=trivia(text,'\\fcolorbox'.length);
    if(text[cursor]==='['){const option=group(text,cursor,'[',']');if(!option)return null;cursor=trivia(text,option.end);}
    const first=group(text,cursor);if(!first)return null;
    const second=group(text,trivia(text,first.end));if(!second)return null;
    const content=group(text,trivia(text,second.end));
    if(!content||trivia(text,content.end)!==text.length)return null;
    const inner=serializeImageExpression(content.value,attrs);
    if(inner===null)return null;
    return text.slice(0,content.end-content.value.length-1)+inner+text.slice(content.end-1);
  }
  if(/^\\scalebox\{1\}\[-1\]/.test(text)){
    let cursor=trivia(text,'\\scalebox'.length);
    const first=group(text,cursor);if(!first)return null;
    cursor=trivia(text,first.end);
    const optional=group(text,cursor,'[',']');if(!optional)return null;
    const content=group(text,trivia(text,optional.end));
    if(!content||trivia(text,content.end)!==text.length)return null;
    const inner=serializeImageExpression(content.value,attrs);
    if(inner===null)return null;
    return text.slice(0,content.end-content.value.length-1)+inner+text.slice(content.end-1);
  }
  if(/^\{\\setlength\{\\fboxrule\}/.test(text)){
    let cursor=trivia(text,1);
    const fboxrule=group(text,cursor);if(!fboxrule)return null;
    cursor=trivia(text,fboxrule.end);
    const setlength=group(text,cursor);if(!setlength)return null;
    const value=group(text,trivia(text,setlength.end));if(!value)return null;
    const content=group(text,trivia(text,value.end));
    if(!content||trivia(text,content.end)!==text.length-1)return null;
    const inner=serializeImageExpression(content.value,attrs);
    if(inner===null)return null;
    return text.slice(0,content.end-content.value.length-1)+inner+text.slice(content.end-1);
  }
  return null;
}

function epsfigBounds(source) {
  const open=trivia(source,'\\epsfig'.length);
  if(source[open]!=='{')return null;
  const argument=group(source,open);
  return argument?{open,clientFrom:open+1,clientTo:argument.end-1}:null;
}

// Patch only the keys epsfig shares with graphics. Any unmodelled key keeps the
// original source, and a failed validation restores it rather than exporting a
// silently altered legacy call.
function serializeSourceGraphics(attrs) {
  const source=attrs.graphicsSource,parsed=parseEpsfigMarkup(source),bounds=epsfigBounds(source);
  if(!parsed||!bounds)return null;
  const edits=[];let changed=false;
  const entries=keyvalEntries(source,bounds.clientFrom,bounds.clientTo);
  const lastEntry=key=>entries.filter(entry=>entry.key===key).at(-1)??null;
  const insert=(key,value)=>{
    const text=key+'={'+value+'}';
    if(entries.length)edits.push({from:bounds.clientTo,to:bounds.clientTo,value:(source[bounds.clientTo-1]===','?'':',')+text});
    else edits.push({from:bounds.clientFrom,to:bounds.clientFrom,value:text});
    changed=true;
  };
  const replace=(entry,value)=>{
    if(entry.valueFrom!==null)edits.push({from:entry.valueFrom,to:entry.valueTo,value});
    else edits.push({from:entry.from,to:entry.to,value:entry.key+'={'+value+'}'});
    changed=true;
  };
  const remove=entry=>{
    let from=entry.from,to=entry.to;
    if(source[to]===',')to++;
    else if(from>bounds.clientFrom&&source[from-1]===',')from--;
    edits.push({from,to,value:''});changed=true;
  };
  const pathEntry=[...entries].reverse().find(entry=>entry.key==='file'||entry.key==='figure')??null;
  if((attrs.path??null)!==null&&attrs.path!==parsed.attrs.path){
    if(pathEntry)replace(pathEntry,attrs.path);else insert('file',attrs.path);
  }
  for(const key of ['width','height','scale','angle','origin']){
    const target=attrs[key]??null,current=parsed.attrs[key]??null;
    if(target===current)continue;
    const entry=lastEntry(key);
    if(target===null&&entry)remove(entry);
    else if(target!==null)entry?replace(entry,target):insert(key,target);
  }
  if(!changed)return source;
  const result=edits.sort((a,b)=>b.from-a.from).reduce((text,edit)=>
    text.slice(0,edit.from)+edit.value+text.slice(edit.to),source);
  const check=parseEpsfigMarkup(result);
  if(!check||check.attrs.path!==attrs.path)return null;
  for(const key of ['width','height','scale','angle','origin'])
    if((check.attrs[key]??null)!==(attrs[key]??null))return null;
  return result;
}

export function relativeImageWidth(width, containerWidth) {
  const image = /^(\d*(?:\.\d+)?)(\\textwidth|\\linewidth|\\columnwidth|cm|mm|pt|in)$/.exec(String(width ?? ''));
  if (!image) return '';
  const amount = image[1] ? Number(image[1]) : 1;
  if (!image[2].startsWith('\\')) return width;
  const container = /^(\d+(?:\.\d+)?)(\\textwidth|\\linewidth|\\columnwidth|cm|mm|pt|in)$/.exec(String(containerWidth ?? ''));
  if (image[2] === '\\linewidth' || image[2] === '\\columnwidth') return `${amount * 100}%`;
  if (container && container[2].startsWith('\\') && Number(container[1]) > 0) {
    return `${(amount / Number(container[1])) * 100}%`;
  }
  return `${amount * 100}%`;
}

// Balanced scan for subfigure/subtable environments. A global regular
// expression cannot cross a nested environment or a brace-protected width, so
// every boundary comes from the lexical tokenizer/environmentEnd pair.
function subfigureEnvironments(source) {
  const tokens=[...sourceStructure(source)];
  if(tokens.some(token=>token.kind==='invalid'))return null;
  const environments=[];
  let cursor=0;
  for(const token of tokens){
    if(token.index<cursor)continue;
    const match=token.kind==='begin'&&/^\\begin\{(subfigure|subtable)\}$/.exec(token.value);
    if(!match)continue;
    const end=environmentEnd(source,token.index,match[1]);
    if(!end)return null;
    let at=trivia(source,token.end),pos=null,width=null;
    if(source[at]==='['){
      const option=group(source,at,'[',']');
      if(!option)return null;
      pos=option.value.trim();
      at=trivia(source,option.end);
    }
    if(source[at]!=='{')return null;
    const groupValue=group(source,at);
    if(!groupValue)return null;
    width=groupValue.value;
    environments.push({name:match[1],from:token.index,to:end.end,openEnd:groupValue.end,
      bodyFrom:groupValue.end,bodyTo:end.start,pos,width});
    cursor=end.end;
  }
  return environments;
}

const FLOATROW_ROW_ENVIRONMENTS = new Set(['floatrow', 'subfloatrow']);
const FLOATROW_BOX_COMMANDS = new Set(['ffigbox', 'ttabbox', 'fcapside', 'floatbox', 'subfloat']);
const FLOATROW_SKIP_COMMANDS = new Set(['centering', 'raggedright', 'raggedleft', 'hfill',
  'quad', 'qquad', 'newline', 'linebreak', 'par', 'smallskip', 'medskip', 'bigskip',
  'extrarowheight', 'tabcolsep', 'killfloatstyle', 'RawFloats', 'CenterFloatBoxes',
  'TopFloatBoxes', 'BottomFloatBoxes', 'PlainFloatBoxes']);
const FLOATROW_CHILD_KEYS = ['caption', 'captionEnabled', 'captionNumbered', 'captionShort',
  'captionCommand', 'captionPosition', 'label', 'path', 'width', 'height', 'totalheight',
  'scale', 'angle', 'origin', 'graphicsOptions', 'floatRowBox', 'floatRowWidth', 'floatRowOptions',
  'floatRowCapbeside', 'pos'];

function floatRowTrivia(source, index) {
  let cursor = trivia(source, index);
  while (source[cursor] === '%') {
    while (cursor < source.length && !/[\r\n]/.test(source[cursor])) cursor++;
    cursor = trivia(source, cursor);
  }
  return cursor;
}

function floatRowCommandAt(source, index) {
  const match = /^\\([A-Za-z@]+)/.exec(source.slice(index));
  return match ? {name: match[1], end: index + match[0].length} : null;
}

function floatRowGroup(source, index, open = '{', close = '}') {
  const value = group(source, index, open, close);
  return value ? {value: value.value, from: index, to: value.end} : null;
}

function readFloatRowOptional(source, cursor) {
  if (source[cursor] !== '[') return null;
  return floatRowGroup(source, cursor, '[', ']');
}

function readFloatRowRequired(source, cursor) {
  if (source[cursor] !== '{') return null;
  return floatRowGroup(source, cursor, '{', '}');
}

function rejectFloatRowFootMaterial(text) {
  return /\\(floatfoot|footnote|footnotetext|mpfootnotemark)(?![A-Za-z])/.test(text);
}

// Read the caption/object argument of one floatrow box. Unknown material stays
// Raw: in particular a floatfoot, a nested footnote or a foreign environment
// cannot be dropped from an exported row.
function floatRowCaptionArgument(source) {
  const text = String(source ?? '');
  if (rejectFloatRowFootMaterial(text)) return null;
  const tokens = [...sourceStructure(text)];
  if (tokens.some(token => token.kind === 'invalid')) return null;
  let caption = null, label = null, cursor = 0;
  for (const token of tokens) {
    if (!token.topLevel || token.kind !== 'command') continue;
    if (token.index < cursor) continue;
    if (token.value === '\\caption' || token.value === '\\topcaption') {
      if (caption) return null;
      const parsed = captionCommandAt(text, token.index);
      if (!parsed) return null;
      caption = parsed;
      cursor = parsed.to;
      continue;
    }
    if (token.value === '\\label') {
      if (label) return null;
      const parsed = labelCommandAt(text, token.index);
      if (!parsed) return null;
      label = parsed.value;
      cursor = parsed.to;
      continue;
    }
    if (['\\centering', '\\raggedleft', '\\raggedright'].includes(token.value)) {
      cursor = token.end;
      continue;
    }
    return null;
  }
  if (!caption) return null;
  return {
    caption: caption.body,
    short: caption.short ?? null,
    numbered: caption.numbered,
    command: caption.command,
    topcaption: caption.topcaption,
    label,
  };
}

function floatRowImageArgument(source) {
  const text = String(source ?? '').trim();
  if (!text || rejectFloatRowFootMaterial(text)) return null;
  return parseImageMarkup(text);
}

function parseFloatRowBox(source, cursor, {command}) {
  let at = floatRowTrivia(source, cursor);
  let type = null;
  if (command === 'floatbox') {
    const required = readFloatRowRequired(source, at);
    if (!required) return null;
    type = required.value.trim();
    at = floatRowTrivia(source, required.to);
  }
  const optionals = [];
  while (source[at] === '[') {
    const option = readFloatRowOptional(source, at);
    if (!option) return null;
    optionals.push(option.value);
    at = floatRowTrivia(source, option.to);
  }
  const first = readFloatRowRequired(source, at);
  if (!first) return null;
  at = floatRowTrivia(source, first.to);
  let second = null;
  if (command !== 'subfloat') {
    second = readFloatRowRequired(source, at);
    if (!second) return null;
    at = floatRowTrivia(source, second.to);
  }
  let captionSource, objectSource, listEntry = null, width = optionals[0] ?? null;
  const extraOptions = command === 'subfloat' ? [] : optionals.slice(1);
  let capbeside = false, inlineLabel = null;
  if (command === 'subfloat') {
    if (optionals.length > 2) return null;
    listEntry = optionals[0] ?? null;
    captionSource = optionals[1] ?? optionals[0] ?? '';
    objectSource = first.value;
    capbeside = false;
    for (const [target, setter] of [['caption', value => { captionSource = value; }],
      ['object', value => { objectSource = value; }]]) {
      const token = [...sourceStructure(target === 'caption' ? captionSource : objectSource)]
        .find(entry => entry.topLevel && entry.kind === 'command' && entry.value === '\\label');
      if (!token) continue;
      const parsed = labelCommandAt(target === 'caption' ? captionSource : objectSource, token.index);
      if (!parsed || inlineLabel) return null;
      inlineLabel = parsed.value;
      setter((target === 'caption' ? captionSource : objectSource).slice(0, parsed.from) +
        (target === 'caption' ? captionSource : objectSource).slice(parsed.to));
    }
  } else if (command === 'ttabbox') {
    objectSource = first.value;
    captionSource = second.value;
  } else if (command === 'fcapside') {
    captionSource = first.value;
    objectSource = second.value;
    capbeside = true;
  } else {
    // \ffigbox and \floatbox{figure}.
    captionSource = first.value;
    objectSource = second.value;
  }
  if (command === 'floatbox' && type !== 'figure') return null;
  const caption = command === 'subfloat'
    ? (captionSource.trim() ? (() => {
      // \subfloat has no \caption command; its caption text is the argument.
      if (rejectFloatRowFootMaterial(captionSource)) return null;
      return {caption: captionSource, short: listEntry, numbered: true,
        command: '\\caption', topcaption: false, label: null,
        plain: true};
    })() : {caption: '', short: listEntry, numbered: true, command: '\\caption',
      topcaption: false, label: null, plain: true})
    : floatRowCaptionArgument(captionSource);
  if (!caption) return null;
  const image = floatRowImageArgument(objectSource);
  if (!image) return null;
  if (!caption.label && inlineLabel) caption.label = inlineLabel;
  const anchor = caption.label ? captionSource.indexOf('\\label') : -1;
  const objectAt = objectSource.search(/\\includegraphics/);
  return {
    from: cursor, to: at, command, width, extraOptions,
    captionSource, objectSource, image, caption, type,
    capbeside,
    captionPosition: caption.topcaption || (anchor >= 0 && objectAt >= 0 && anchor < objectAt)
      ? 'above' : 'below',
  };
}

// A floatrow/subfloatrow row inside a figure. Row boxes are parsed only from
// the documented floatbox command family; anything else stays Raw instead of
// normalising a row whose boxes this layer cannot represent.
function parseFloatRowBlock(source, {floatrow = null} = {}) {
  if (!floatrow?.loaded || floatrow.opaque) return null;
  const text = String(source ?? '');
  const outer = /^\s*\\begin\{(figure\*?)\}(?:\[([^\]]*)\])?/.exec(text);
  if (!outer) return null;
  const begin = text.indexOf('\\begin');
  const closing = environmentEnd(text, begin, outer[1]);
  if (!closing || text.slice(closing.end).trim()) return null;
  const innerFrom = outer[0].length;
  const inner = text.slice(innerFrom, closing.start);
  const tokens = [...sourceStructure(inner)];
  if (tokens.some(token => token.kind === 'invalid')) return null;
  const rowToken = tokens.find(token => token.kind === 'begin' &&
    FLOATROW_ROW_ENVIRONMENTS.has(/^\\begin\{([^{}]+)\}$/.exec(token.value)?.[1] ?? ''));
  if (!rowToken) return null;
  const rowName = /^\\begin\{([^{}]+)\}$/.exec(rowToken.value)[1];
  const rowEnd = environmentEnd(inner, rowToken.index, rowName);
  if (!rowEnd) return null;
  let cursor = floatRowTrivia(inner, rowToken.end);
  let columns = null;
  if (inner[cursor] === '[') {
    const option = readFloatRowOptional(inner, cursor);
    if (!option || !/^\s*\d+\s*$/.test(option.value)) return null;
    columns = Number.parseInt(option.value, 10);
    cursor = floatRowTrivia(inner, option.to);
  }
  const rowOpen = inner.slice(rowToken.index, cursor);
  const rowClose = inner.slice(rowEnd.start, rowEnd.end);
  const prefix = inner.slice(0, rowToken.index);
  const suffix = inner.slice(rowEnd.end);
  const prefixScan = onlyFloatPreamble(prefix);
  const suffixScan = onlyFloatPreamble(suffix, {allowCaption: true});
  if (!prefixScan || !suffixScan) return null;
  const boxes = [];
  while (cursor < rowEnd.start) {
    cursor = floatRowTrivia(inner, cursor);
    if (cursor >= rowEnd.start) break;
    if (inner[cursor] === '%') {
      while (cursor < rowEnd.start && !/[\r\n]/.test(inner[cursor])) cursor++;
      continue;
    }
    if (inner[cursor] === '{') {
      const groupValue = floatRowGroup(inner, cursor);
      if (!groupValue) return null;
      cursor = groupValue.to;
      continue;
    }
    const command = floatRowCommandAt(inner, cursor);
    if (!command) return null;
    if (FLOATROW_SKIP_COMMANDS.has(command.name)) {
      cursor = command.end;
      continue;
    }
    if (!FLOATROW_BOX_COMMANDS.has(command.name)) return null;
    const box = parseFloatRowBox(inner, command.end, {command: command.name});
    if (!box) return null;
    boxes.push(box);
    cursor = box.to;
  }
  if (!boxes.length) return null;
  const subfloatRow = rowName === 'subfloatrow';
  if (subfloatRow && boxes.some(box => box.command !== 'subfloat')) return null;
  const parents = boxes.some(box => box.command === 'ttabbox');
  if (parents) return null;
  const children = boxes.map(box => ({
    type: 'documentImage',
    attrs: {
      ...box.image.attrs,
      ...(box.width ? {width: box.width} : {}),
      figure: !subfloatRow,
      centered: true,
      align: 'center',
      wrap: false,
      pos: 'c',
      caption: box.caption.caption,
      captionEnabled: true,
      captionNumbered: box.caption.numbered,
      captionShort: box.caption.short ?? null,
      captionCommand: box.caption.command,
      captionPosition: box.captionPosition,
      label: box.caption.label ?? null,
      floatRowBox: box.command,
      floatRowWidth: box.width ?? null,
      floatRowOptions: box.extraOptions,
      floatRowCapbeside: box.capbeside,
      floatRowIndependent: !subfloatRow,
    },
  }));
  const outerCaption = suffixScan.caption;
  const captionLead = outerCaption
    ? suffix.slice(0, suffixScan.captionRange.from) : suffix;
  const columnsValue = columns ?? (subfloatRow ? children.length : 2);
  const separator = floatrowSeparator(floatrow.floatrowsep, {em: 16});
  const attrs = {
    floatKind: 'figure',
    subKind: 'subfigure',
    floatRow: true,
    subfloatRow,
    floatRowIndependent: !subfloatRow,
    floatRowEnvironment: rowName,
    floatRowColumns: columnsValue,
    placement: outer[2] ?? null,
    fixed: Boolean(outer[2]?.includes('H')),
    floatStarred: outer[1].endsWith('*'),
    floatRowStyle: floatrow.style ?? null,
    floatRowCapposition: floatrow.capposition ?? null,
    floatRowSeparator: separator.raw,
    floatRowPrefix: prefix,
    floatRowSuffix: suffix,
    floatRowOpen: rowOpen,
    floatRowClose: rowClose,
    floatRowCaptionLead: captionLead,
    caption: outerCaption?.value ?? null,
    captionEnabled: Boolean(outerCaption),
    captionNumbered: outerCaption ? outerCaption.numbered : true,
    captionShort: outerCaption?.short ?? null,
    captionCommand: outerCaption?.command ?? null,
    captionPosition: outerCaption?.topcaption ? 'above' : 'below',
    label: suffixScan.label?.value ?? null,
    spacing: '\\quad',
    floatRowSource: text,
  };
  attrs.floatRowOriginal = floatRowSnapshot(attrs, children);
  return {type: 'subfigures', attrs, content: children};
}

function floatRowSnapshot(attrs, children) {
  return JSON.stringify({
    key: ['caption', 'captionShort', 'captionNumbered', 'captionCommand',
      'captionPosition', 'label', 'floatRowEnvironment', 'floatRowColumns',
      'placement', 'fixed', 'floatStarred', 'floatRowStyle', 'floatRowCapposition',
      'floatRowPrefix', 'floatRowSuffix', 'floatRowOpen', 'floatRowClose'].map(name => attrs[name] ?? null),
    children: (children ?? []).map(child => FLOATROW_CHILD_KEYS.map(name => child.attrs?.[name] ?? null)),
  });
}

function floatRowCaptionSource(attrs) {
  if (attrs.captionEnabled === false && !attrs.caption) return '';
  const numbered = attrs.captionNumbered !== false;
  const short = numbered && attrs.captionShort ? '[' + attrs.captionShort + ']' : '';
  return '\\caption' + (numbered ? short : '*' + short) + '{' + (attrs.caption ?? '') + '}';
}

function floatRowChildSource(child) {
  const attrs = child.attrs ?? {};
  const graphic = serializeGraphic({...attrs, height: null, totalheight: null, scale: null});
  const label = attrs.label ? '\\label{' + attrs.label + '}\n' : '';
  const caption = attrs.captionEnabled === false && !attrs.caption
    ? '' : floatRowCaptionSource(attrs) + (label ? '\n' + label : '');
  const width = (attrs.floatRowWidth ? '[' + attrs.floatRowWidth + ']' : '') +
    (Array.isArray(attrs.floatRowOptions) ? attrs.floatRowOptions.map(value => '[' + value + ']').join('') : '');
  const kind = attrs.floatRowBox ?? 'ffigbox';
  if (kind === 'subfloat') {
    const short = attrs.captionShort ? '[' + attrs.captionShort + ']' : '';
    const body = attrs.captionEnabled === false && !attrs.caption ? ''
      : '[' + (attrs.caption ?? '') + (attrs.label ? '\\label{' + attrs.label + '}' : '') + ']';
    return '\\subfloat' + short + body + '{' + graphic + '}';
  }
  if (kind === 'ttabbox') return '\\ttabbox' + width + '{' + graphic + '}{' + caption + '}';
  if (kind === 'fcapside') return '\\fcapside' + width + '{' + caption + '}{' + graphic + '}';
  if (kind === 'floatbox')
    return '\\floatbox{figure}' + width + '{' + caption + '}{' + graphic + '}';
  return '\\ffigbox' + width + '{' + caption + '}{' + graphic + '}';
}

function serializeFloatRow(attrs, children) {
  const source = String(attrs.floatRowSource ?? '');
  const prefix = typeof attrs.floatRowPrefix === 'string' ? attrs.floatRowPrefix : '\n';
  const suffix = typeof attrs.floatRowSuffix === 'string' ? attrs.floatRowSuffix : '\n';
  const lead = typeof attrs.floatRowCaptionLead === 'string' ? attrs.floatRowCaptionLead : '';
  const boxes = children.map(child => floatRowChildSource(child)).join('\n');
  const outerOpen = /^\s*\\begin\{figure\*?\}(?:\[[^\]]*\])?/.exec(source)?.[0] ?? '\\begin{figure}';
  const outerClose = /\\end\{figure\*?\}\s*$/.exec(source)?.[0] ?? '\\end{figure}';
  let tail = suffix;
  if (attrs.captionEnabled !== false && attrs.caption != null) {
    const label = attrs.label ? '\n\\label{' + attrs.label + '}' : '';
    tail = lead + floatRowCaptionSource(attrs) + label + '\n';
  } else if (attrs.label) {
    tail = suffix.includes('\\label{')
      ? suffix.replace(/\\label\{[^{}]*\}/, '\\label{' + attrs.label + '}')
      : suffix + '\\label{' + attrs.label + '}\n';
  }
  return outerOpen + prefix + String(attrs.floatRowOpen ?? '').trimEnd() + '\n' + boxes + '\n' +
    attrs.floatRowClose + tail + outerClose;
}

// KOMA-Script's captionbeside and memoir's sidecaption place the caption in a
// side box inside the enclosing float. floatrow's beside-caption settings own
// the side, separation and frame once the row is stable. Only a caption text
// and one image are structured; other body material stays Raw.
function parseBesideFigure(source, {floatrow = null} = {}) {
  if (!floatrow?.loaded || floatrow.opaque) return null;
  const text = String(source ?? '');
  const outer = /^\s*\\begin\{(figure\*?)\}(?:\[([^\]]*)\])?/.exec(text);
  if (!outer) return null;
  const begin = text.indexOf('\\begin');
  const closing = environmentEnd(text, begin, outer[1]);
  if (!closing || text.slice(closing.end).trim()) return null;
  const innerFrom = outer[0].length;
  const inner = text.slice(innerFrom, closing.start);
  const tokens = [...sourceStructure(inner)];
  if (tokens.some(token => token.kind === 'invalid')) return null;
  const token = tokens.find(entry => entry.kind === 'begin' &&
    /^\\begin\{(captionbeside|sidecaption)\}$/.test(entry.value));
  if (!token) return null;
  const name = /^\\begin\{([^{}]+)\}$/.exec(token.value)[1];
  const end = environmentEnd(inner, token.index, name);
  if (!end) return null;
  const prefix = inner.slice(0, token.index);
  const suffix = inner.slice(end.end);
  if (!onlyFloatPreamble(prefix) || !onlyFloatPreamble(suffix, {allowCaption: true})) return null;
  let cursor = floatRowTrivia(inner, token.end);
  let short = null, label = null, position = null, captionSource = null;
  if (name === 'captionbeside') {
    if (inner[cursor] === '[') {
      const option = readFloatRowOptional(inner, cursor);
      if (!option) return null;
      short = option.value;
      cursor = floatRowTrivia(inner, option.to);
    }
    const caption = readFloatRowRequired(inner, cursor);
    if (!caption) return null;
    captionSource = caption.value;
    cursor = floatRowTrivia(inner, caption.to);
    if (inner[cursor] === '[') {
      const option = readFloatRowOptional(inner, cursor);
      if (!option) return null;
      position = option.value.trim();
      cursor = floatRowTrivia(inner, option.to);
    }
  } else {
    const caption = readFloatRowRequired(inner, cursor);
    if (!caption) return null;
    captionSource = caption.value;
    cursor = floatRowTrivia(inner, caption.to);
    if (inner[cursor] === '[') {
      const option = readFloatRowOptional(inner, cursor);
      if (!option) return null;
      label = option.value.trim();
      cursor = floatRowTrivia(inner, option.to);
    }
  }
  const body = inner.slice(cursor, end.start);
  const bodyTokens = [...sourceStructure(body)];
  if (bodyTokens.some(entry => entry.kind === 'invalid')) return null;
  if (bodyTokens.some(entry => entry.kind === 'begin' &&
    !/^\\begin\{(?:center|flushleft|flushright|adjustbox|figure)\}$/.test(entry.value))) return null;
  const drawing = body.replace(/\\(?:centering|raggedleft|raggedright|hfill|quad|qquad)(?![A-Za-z])/g, ' ').trim();
  const image = parseImageMarkup(drawing);
  if (!image) return null;
  // A label inside the caption text is source trivia for the float; removing
  // just that command keeps the caption text bytes otherwise intact.
  let caption = captionSource;
  for (const entry of [...sourceStructure(captionSource)]) {
    if (!entry.topLevel || entry.kind !== 'command' || entry.value !== '\\label') continue;
    const parsed = labelCommandAt(captionSource, entry.index);
    if (!parsed) return null;
    label = parsed.value;
    caption = captionSource.slice(0, parsed.from) + captionSource.slice(parsed.to);
    break;
  }
  const vpos = /^t/i.test(position ?? '') ? 't' : /^c/i.test(position ?? '') ? 'c' : 'b';
  return {
    type: 'documentImage',
    attrs: {
      ...image.attrs,
      figure: true,
      placement: outer[2] ?? null,
      fixed: Boolean(outer[2]?.includes('H')),
      centered: true,
      align: 'center',
      caption: caption.trim(),
      captionEnabled: true,
      captionNumbered: true,
      captionShort: short,
      captionCommand: '\\caption',
      captionPosition: 'below',
      label,
      sidecap: true,
      sidecapProvider: 'floatrow',
      sidecapEnvironment: name,
      sidecapVpos: vpos,
      sidecapPosition: position,
      sidecapRelWidth: null,
      floatEnvironment: outer[1],
      floatStarred: outer[1].endsWith('*'),
      figureSource: text,
    },
  };
}

function onlyFloatPreamble(text,{allowCaption=false}={}) {
  const scan=scanFloatCommands(text);
  if(!scan)return null;
  if(!allowCaption&&scan.caption)return null;
  let rest=removeRanges(text,[scan.captionRange,scan.labelRange,...scan.alignmentRanges]);
  rest=rest.replace(/\\(?:ContinuedFloat|centering|raggedleft|raggedright|hfill|quad|qquad|newline|linebreak|break|par|smallskip|medskip|bigskip)(?![A-Za-z])/g,' ')
    .replace(/\\(?:emptyfloatpage|thisfloatpagestyle)(?![A-Za-z])/g,' ')
    .replace(/\\floatpagestyle\s*\{[^{}]*\}/g,' ')
    .replace(/\\(?:hspace|vspace)\*?\{[^{}]*\}/g,' ')
    .replace(/\\\\/g,' ')
    .replace(/%[^\r\n]*/g,' ');
  return rest.trim()?null:scan;
}

function separatorIsSafe(text) {
  return !/\\begin\{|\\end\{|\\includegraphics|\\caption|\\label/.test(text);
}

// Package-level wrap configuration. `verbose` only changes wrapfig's log
// messages; it never changes the paragraph geometry. floatflt's option chooses
// the default side used by its `v` (and `p`) placement letters.
export function wrapParameters(preamble = '') {
  const configuration=packageConfiguration(preamble,{engine:'xelatex'});
  const loaded=new Map(configuration.packages.map(entry=>[entry.name,entry]));
  const optionsOf=name=>new Set(loaded.get(name)?.loads[0]?.semanticOptions??[]);
  const floatfltOptions=optionsOf('floatflt');
  return {
    wrapfig:loaded.has('wrapfig'),
    wrapfigVerbose:loaded.has('wrapfig')&&optionsOf('wrapfig').has('verbose'),
    floatflt:loaded.has('floatflt'),
    floatfltDefault:floatfltOptions.has('rflt')?'rflt':floatfltOptions.has('lflt')?'lflt':'vflt',
    picins:loaded.has('picins'),
    cutwin:loaded.has('cutwin'),
  };
}

// Resolve a source placement code to the physical side. Lowercase wrapfig
// codes place the figure here; uppercase ones allow it to float. Inside and
// outside follow the page binding edge only in a twoside document. floatflt
// accepts r/l/p/v letters where `p` uses the page parity and `v` the package
// default selected by `rflt`, `lflt` or `vflt`.
export function wrapPlacement(layout,{twoside=false,oddPage=true,floatfltDefault='vflt'}={}) {
  const raw=String(layout??'r').trim();
  const letters=raw.toLowerCase();
  const code=letters.at(-1)??'r';
  let logical=null,side='right';
  if(code==='l')logical=side='left';
  else if(code==='r')logical=side='right';
  else if(code==='i'){logical='inside';side=twoside&&!oddPage?'right':'left';}
  else if(code==='o'){logical='outside';side=twoside&&!oddPage?'left':'right';}
  else if(code==='p')side=oddPage?'right':'left';
  else if(code==='v')side=floatfltDefault==='lflt'?'left':floatfltDefault==='rflt'?'right':(oddPage?'right':'left');
  return {side,logical:logical??side,movable:/[A-Z]/.test(raw)};
}

const WRAP_ENVIRONMENTS=new Set(['wrapfigure','wraptable','wrapfloat','floatingfigure','floatingtable']);
const WRAP_POSITION_CODES=/^[rRlLiIoO]$/;
const FLOATFLT_POSITION_CODES=/^[rlpvRLPV]+$/;
const WRAP_LENGTH=/^[+-]?(?:(?:\d+(?:\.\d+)?|\.\d+)\s*(?:pt|pc|in|bp|cm|mm|em|ex|sp|px|\\[A-Za-z@]+)|\\[A-Za-z@]+)$/i;
function wrapLength(value) {
  return WRAP_LENGTH.test(String(value??'').trim());
}
function parameterGroup(source,cursor,open,close) {
  const argument=group(source,cursor,open,close);
  return argument?{value:argument.value,end:argument.end}:null;
}
// The wrap environments share the wrapfig line-count/placement/overhang/width
// grammar. wrapfloat inserts the declared float type before it; floatflt uses
// a single optional r/l/p/v letter and a required width.
function wrapEnvironmentParts(text) {
  const opening=/^\s*\\begin\{([A-Za-z@][A-Za-z0-9@*._-]*)\}/.exec(text);
  if(!opening||!WRAP_ENVIRONMENTS.has(opening[1]))return null;
  const name=opening[1];
  const closing=environmentEnd(text,text.indexOf('\\begin'),name);
  if(!closing||text.slice(closing.end).trim())return null;
  let cursor=trivia(text,opening[0].length);
  const optional=()=>{
    if(text[cursor]!=='[')return null;
    const start=cursor;
    const argument=parameterGroup(text,cursor,'[',']');
    if(!argument)return null;
    cursor=trivia(text,argument.end);
    return {value:argument.value,range:{from:start+1,to:argument.end-1},
      full:{from:start,to:argument.end}};
  };
  const required=()=>{
    const start=cursor;
    const argument=parameterGroup(text,cursor,'{','}');
    if(!argument)return null;
    cursor=trivia(text,argument.end);
    return {value:argument.value,range:{from:start+1,to:argument.end-1},
      full:{from:start,to:argument.end}};
  };
  const spec={kind:name,floatType:null,lines:null,position:null,overhang:null,width:null,
    ranges:{}};
  if(name==='wrapfloat'){
    const type=required();
    if(type===null||!/^[A-Za-z@][A-Za-z0-9@*._-]*$/.test(type.value.trim()))return null;
    spec.floatType=type.value.trim();
    spec.ranges.type=type.range;
  }
  if(name==='floatingfigure'||name==='floatingtable'){
    const position=optional();
    spec.position=(position?.value??'v').trim();
    if(!FLOATFLT_POSITION_CODES.test(spec.position))return null;
    if(position)spec.ranges.position=position.range;
    else spec.ranges.positionInsert={from:opening[0].length,to:opening[0].length};
    const width=required();
    if(width===null)return null;
    spec.width=width.value.trim();
    spec.ranges.width=width.range;
  }else{
    const lines=optional();
    if(lines!==null){
      if(!/^\d+$/.test(lines.value.trim()))return null;
      spec.lines=lines.value.trim();
      spec.ranges.lines=lines.range;
      spec.ranges.linesFull=lines.full;
    }
    const position=required();
    if(position===null||!WRAP_POSITION_CODES.test(position.value.trim()))return null;
    spec.position=position.value.trim();
    spec.ranges.position=position.range;
    const overhang=optional();
    if(overhang!==null){
      spec.overhang=overhang.value.trim();
      spec.ranges.overhang=overhang.range;
      spec.ranges.overhangFull=overhang.full;
    }
    const width=required();
    if(width===null)return null;
    spec.width=width.value.trim();
    spec.ranges.width=width.range;
  }
  if(!wrapLength(spec.width))return null;
  spec.body=text.slice(cursor,closing.start);
  spec.bodyFrom=cursor;
  spec.close=closing.start;
  return spec;
}

// picins \parpic is a paragraph shape, not a floating environment. Only the
// standalone block form is structured here; when text follows on the same
// paragraph the source is not a block-owned image and stays Raw. Frame/shadow
// variants and non-zero offsets change the box in ways this layer cannot model.
function parseParpicBlock(text) {
  const start=/^\s*\\parpic(?![A-Za-z])/.exec(text);
  if(!start)return null;
  let cursor=trivia(text,start[0].length);
  const parenthesized=()=>{
    if(text[cursor]!=='(')return null;
    const argument=group(text,cursor,'(',')');
    if(!argument)return null;
    cursor=trivia(text,argument.end);
    return argument.value;
  };
  const size=parenthesized();
  const offset=parenthesized();
  let frame=null,align=null;
  if(text[cursor]==='['){
    const argument=group(text,cursor,'[',']');
    if(!argument)return null;
    frame=argument.value.trim();
    cursor=trivia(text,argument.end);
  }
  if(text[cursor]==='['){
    const argument=group(text,cursor,'[',']');
    if(!argument)return null;
    align=argument.value.trim();
    cursor=trivia(text,argument.end);
  }
  const content=group(text,cursor);
  if(!content||trivia(text,content.end)!==text.length)return null;
  if(frame&&/[fsodx]/i.test(frame))return null;
  if(offset){
    const parts=offset.split(',').map(part=>part.trim());
    if(parts.length!==2||parts.some(part=>!/^0*(?:\.0*)?\s*(?:pt|bp|cm|mm|in|px)$/.test(part)))return null;
  }
  if(align&&!/^[tbc]$/.test(align))return null;
  const image=parseImageMarkup(content.value.trim());
  if(!image)return null;
  const attrs={...image.attrs};
  if(size){
    const [width,height]=size.split(',').map(part=>part.trim());
    if(!width||!height||!wrapLength(width)||!wrapLength(height))return null;
    if(!/^0*(?:\.0*)?\s*(?:pt|bp|cm|mm|in|px)$/.test(width))attrs.width=width;
    if(!/^0*(?:\.0*)?\s*(?:pt|bp|cm|mm|in|px)$/.test(height))attrs.height=height;
  }
  const side=(frame??'').match(/[lr]/)?.[0]==='r'?'r':'l';
  return {type:'documentImage',attrs:{...attrs,wrap:true,wrapKind:'parpic',
    wrapSide:side,wrapPosition:side,wrapLogicalSide:side==='r'?'right':'left',
    wrapMovable:false,wrapWidth:attrs.width??'0pt',wrapOverhang:null,wrapLines:null,
    figure:false,parpicSource:String(text)}};
}

export function parseImageBlock(source,verify=true,options={}) {
  const types=options.types??null;
  const sideways=options.rotating===true;
  const precise=figureParts(source,types,{sideways});
  if(precise)return {type:'documentImage',attrs:{...precise.attrs,figureSource:source}};
  const text = String(source ?? '').trim();
  const flexible=figurePartsFlexible(source,types,{sideways});
  if(flexible){
    const node={type:'documentImage',attrs:{...flexible.attrs,figureSource:source}};
    return !verify||serializeImage(node.attrs).trim()===text?node:null;
  }
  const wrap = wrapEnvironmentParts(text);
  if (wrap) {
    const floatType=wrap.kind==='wrapfloat'?wrap.floatType:
      wrap.kind==='wraptable'||wrap.kind==='floatingtable'?'table':'figure';
    if(wrap.kind==='wrapfloat'&&!['figure','table'].includes(floatType)&&!floatTypesHas(options.types,floatType))return null;
    const placement=wrapPlacement(wrap.position);
    const baseAttrs=()=>({wrap:true,wrapKind:wrap.kind,wrapSide:wrap.position,wrapPosition:wrap.position,
      wrapLogicalSide:placement.logical,
      wrapMovable:wrap.kind==='floatingfigure'||wrap.kind==='floatingtable'?true:placement.movable,
      wrapWidth:wrap.width,wrapOverhang:wrap.overhang,wrapLines:wrap.lines,
      ...(wrap.kind==='wrapfloat'&&{wrapFloatType:floatType,floatType,floatEnvironment:'wrapfloat'}),
      ...(wrap.kind!=='wrapfloat'&&floatType!=='figure'&&{floatType,floatEnvironment:wrap.kind})});
    const inner = wrap.body;
    const imageMatch = /\\includegraphics(?:\[[^\]]*\])?\{[^{}\\\r\n%]+\}/.exec(inner);
    if (!imageMatch) {
      const fixed=/^\s*\\rule\{(\d+(?:\.\d+)?(?:mm|cm|in|pt|bp))\}\{(\d+(?:\.\d+)?(?:mm|cm|in|pt|bp))\}\s*$/.exec(inner);
      if (!fixed) return null;
      return {type:'documentImage',attrs:{...baseAttrs(),rule:{width:fixed[1],height:fixed[2]},ruleSource:source,
        figure:false}};
    }
    const scan = scanFloatCommands(inner);
    if (!scan) return null;
    const imageExpression = removeRanges(inner,[scan.captionRange,scan.labelRange,...scan.alignmentRanges]).trim();
    const image = parseImageMarkup(imageExpression) ?? parseImageMarkup(imageMatch[0]);
    if (!image) return null;
    const caption = scan.caption;
    const alignment = alignmentFrom(scan,inner);
    const node = {...image,attrs:{...image.attrs,...baseAttrs(),figure:false,centered:alignment==='center',align:alignment,
      caption:caption?.value??null,
      captionEnabled:Boolean(caption),captionNumbered:caption? caption.numbered:true,captionShort:caption?.short??null,
      captionCommand:caption?.command??null,
      captionPosition:caption?.topcaption||(scan.captionRange&&scan.captionRange.from<inner.indexOf(imageMatch[0]))?'above':'below',
      label:scan.label?.value??null,figureSource:source}};
    return verify&&!reproducible(node,types)?null:node;
  }
  const parpic=parseParpicBlock(source);
  if(parpic)return parpic;
  const centerMatch = /^\\begin\{center\}\s*([\s\S]*?)\s*\\end\{center\}$/.exec(text);
  if (centerMatch) {
    const centeredImage = parseImageMarkup(centerMatch[1].trim());
    if (centeredImage) return {...centeredImage,attrs:{...centeredImage.attrs,centered:true,align:'center'}};
  }
  const subfigureOuter=/^\s*\\begin\{(figure\*?|table\*?)\}(?:\[([^\]]*)\])?/.exec(text);
  if (subfigureOuter) {
    const outerName=subfigureOuter[1];
    const begin=text.indexOf('\\begin');
    const closing=environmentEnd(text,begin,outerName);
    if(!closing||text.slice(closing.end).trim())return null;
    let innerFrom=subfigureOuter[0].length;
    const environments=subfigureEnvironments(text.slice(innerFrom,closing.start));
    if(environments?.length){
    const inner=text.slice(innerFrom,closing.start);
    const first=environments[0],last=environments.at(-1);
    const prefix=inner.slice(0,first.from),suffix=inner.slice(last.to);
    const prefixScan=onlyFloatPreamble(prefix);
    const suffixScan=onlyFloatPreamble(suffix,{allowCaption:true});
    if(!prefixScan||!suffixScan)return null;
    const separators=[];
    for(let index=1;index<environments.length;index++){
      const separator=inner.slice(environments[index-1].to,environments[index].from);
      if(!separatorIsSafe(separator))return null;
      separators.push(separator);
    }
    const subs=[];
    for(const environment of environments){
      const body=inner.slice(environment.bodyFrom,environment.bodyTo);
      const scan=scanFloatCommands(body);
      if(!scan)return null;
      const expression=removeRanges(body,[scan.captionRange,scan.labelRange,...scan.alignmentRanges]).trim();
      const graphic=parseImageMarkup(expression);
      const tikz=!graphic&&/\\begin\{(?:tikzpicture|circuitikz)\}/.test(body)?tikzSourceFrom(body,scan):null;
      if(!graphic&&!tikz)return null;
      if(!imageWidthPattern.test(String(environment.width??'').trim()))return null;
      if(environment.pos!==null&&!/^[tcb]$/.test(environment.pos))return null;
      const cap=scan.caption,drawingAt=expression?body.indexOf(expression):-1;
      subs.push({ type:'documentImage', attrs:{ ...(graphic?.attrs ?? {tikzSource:tikz}),
        ...(tikz ? {tikzEditor:tikzLooksCircuit(tikz)?'circuit':'general'} : {}),
        width:String(environment.width).trim(),
        pos:environment.pos??'c',
        caption:cap?.value ?? null, captionEnabled:Boolean(cap), captionNumbered:cap ? cap.numbered : true,
        captionShort:cap?.short ?? null, captionCommand:cap?.command ?? null,
        captionPosition:cap?.topcaption||(scan.captionRange&&drawingAt>=0&&scan.captionRange.from<drawingAt)?'above':'below',
        label:scan.label?.value ?? null,
        figure:false, centered:true, align:'center', wrap:false } });
    }
    const spacing=/^\\(?:hfill|quad|qquad|hspace\*?\{[^{}]*\})$/.test(String(separators[0]??'').trim())
      ? String(separators[0]).trim() : '\\quad';
    const mainCap=suffixScan.caption;
    const firstSuffixCommand=suffixScan.captionRange??suffixScan.labelRange;
    const mainPrefix=firstSuffixCommand?suffix.slice(0,firstSuffixCommand.from):suffix;
    const node={ type:'subfigures', attrs:{
      floatKind:outerName.startsWith('table')?'table':'figure',
      floatEnvironment:outerName,
      floatStarred:outerName.endsWith('*'),
      subKind:environments[0].name==='subtable'?'subtable':'subfigure',
      placement:subfigureOuter[2] || null, fixed:subfigureOuter[2]?.includes('H') || false,
      caption:mainCap?.value ?? null, captionEnabled:Boolean(mainCap), captionNumbered:mainCap ? mainCap.numbered : true,
      captionShort:mainCap?.short ?? null, captionCommand:mainCap?.command ?? null,
      captionPosition:mainCap?.topcaption?'above':'below',
      spacing,separators,prefix,captionLead:mainPrefix,
      continuedFloat:/\\(?:ContinuedFloat)(?![A-Za-z])/.test(inner),
      label:suffixScan.label?.value ?? null }, content:subs };
    return verify&&!reproducible(node)?null:node;
    }
  }
  const floatRow = parseFloatRowBlock(text, {floatrow: options.floatrow});
  if (floatRow) return verify && !reproducible(floatRow, types) ? null : floatRow;
  const beside = parseBesideFigure(text, {floatrow: options.floatrow});
  if (beside) {
    beside.attrs.besideOriginal = JSON.stringify(besideSnapshot(beside.attrs));
    return beside;
  }
  const figure = /^\\begin\{figure\}(?:\[([^\]]*)\])?\s*([\s\S]*?)\\end\{figure\}$/.exec(text);
  if (figure) {
    const inner = figure[2];
    const imageMatch = /\\includegraphics(?:\[[^\]]*\])?\{[^{}\\\r\n%]+\}/.exec(inner);
    if (!imageMatch) {
      if (!/\\begin\{(?:tikzpicture|circuitikz)\}/.test(inner)) return null;
      const scan=scanFloatCommands(inner);
      if (!scan) return null;
      const source=tikzSourceFrom(inner,scan);
      if (!source) return null;
      const alignment = alignmentFrom(scan,inner);
      const caption = scan.caption;
      const tikzIndex = inner.search(/\\begin\{(?:tikzpicture|circuitikz)\}/);
      const node = { type:'documentImage', attrs:{
        tikzSource:source, tikzEditor:tikzLooksCircuit(source)?'circuit':'general', figure:true, placement:figure[1] || null, fixed:figure[1]?.includes('H') || false,
        centered:alignment === 'center', align:alignment,
        caption:caption?.value ?? null, captionEnabled:Boolean(caption), captionNumbered:caption ? caption.numbered : true,
        captionShort:caption?.short ?? null, captionCommand:caption?.command ?? null,
        captionPosition:caption?.topcaption||scan.captionRange && scan.captionRange.from < tikzIndex ? 'above' : 'below',
        label:scan.label?.value ?? null } };
      return verify&&!reproducible(node)?null:node;
    }
    const image = parseImageMarkup(imageMatch[0]);
    if (!image) return null;
    const scan=scanFloatCommands(inner);
    if (!scan) return null;
    const alignment = alignmentFrom(scan,inner);
    const caption = scan.caption;
    const label = scan.label?.value ?? null;
    const imageIndex = inner.indexOf(imageMatch[0]);
    const imageExpression = removeRanges(inner,[scan.captionRange,scan.labelRange,...scan.alignmentRanges]).trim();
    const parsedImage = parseImageMarkup(imageExpression) ?? image;
    const node = {
      ...parsedImage,
      attrs:{
        ...parsedImage.attrs,
        figure:true,
        placement:figure[1] || null,
        fixed:figure[1]?.includes('H') || false,
        centered:alignment === 'center',
        align:alignment,
        caption:caption?.value??null,
        captionEnabled:Boolean(caption),
        captionNumbered:caption ? caption.numbered : true,
        captionShort:caption?.short ?? null,
        captionCommand:caption?.command ?? null,
        captionPosition:caption?.topcaption||scan.captionRange && scan.captionRange.from < imageIndex ? 'above' : 'below',
        label,
      },
    };
    // Accept advanced floats only when the complete original is represented.
    return serializeImage(node.attrs).trim()===text ? node : null;
  }
  return parseImageMarkup(text);
}

function graphicsOptions(attrs) {
  const options = [];
  if (attrs.width) options.push('width=' + attrs.width);
  if (attrs.height) options.push('height=' + attrs.height);
  if (attrs.totalheight) options.push('totalheight=' + attrs.totalheight);
  if (attrs.scale && !attrs.width && !attrs.height && !attrs.totalheight) options.push('scale=' + attrs.scale);
  if (attrs.angle) options.push('angle=' + attrs.angle);
  if (attrs.origin) options.push('origin=' + attrs.origin);
  if (attrs.keepAspect && (attrs.width || attrs.totalheight) && attrs.height) options.push('keepaspectratio');
  if (attrs.clip) options.push('clip');
  if (attrs.trim?.length) options.push('trim=' + attrs.trim.join(' '));
  if (attrs.viewport?.length) options.push('viewport=' + attrs.viewport.join(' '));
  if (attrs.bb?.length) options.push('bb=' + attrs.bb.join(' '));
  if (attrs.graphboxAlign) options.push('align=' + attrs.graphboxAlign);
  return options;
}

function cropOptions(attrs) {
  const trim = [attrs.cropLeft,attrs.cropBottom,attrs.cropRight,attrs.cropTop];
  if (!trim.some(Boolean)) return '';
  return 'trim=' + trim.map(value => value || '0cm').join(' ') + ',clip';
}

function serializeGraphic(attrs) {
  const options = graphicsOptions(attrs);
  let graphic = '\\includegraphics' + (options.length ? '[' + options.join(',') + ']' : '') + '{' + attrs.path + '}';
  if (attrs.flipH) graphic = '\\reflectbox{' + graphic + '}';
  if (attrs.flipV) graphic = '\\scalebox{1}[-1]{' + graphic + '}';
  const crop = cropOptions(attrs);
  if (crop) graphic = '\\adjustbox{' + crop + '}{' + graphic + '}';
  if (attrs.border) {
    const framed = /^#[\da-f]{6}$/i.test(attrs.borderColor ?? '') && attrs.borderColor.toLowerCase() !== '#000000'
      ? '\\fcolorbox[HTML]{' + attrs.borderColor.slice(1).toUpperCase() + '}{FFFFFF}{' + graphic + '}'
      : '\\fbox{' + graphic + '}';
    graphic = attrs.borderWidth && attrs.borderWidth !== '0.4pt'
      ? '{\\setlength{\\fboxrule}{' + attrs.borderWidth + '}' + framed + '}'
      : framed;
  }
  if (/^#[\da-f]{6}$/i.test(attrs.background ?? '')) {
    graphic = '\\colorbox[HTML]{' + attrs.background.slice(1).toUpperCase() + '}{' + graphic + '}';
  }
  return graphic;
}

function captionEnabled(attrs) {
  return attrs.captionEnabled ?? (attrs.caption !== null && attrs.caption !== undefined);
}

function captionLine(attrs) {
  if(!captionEnabled(attrs))return '';
  const numbered=attrs.captionNumbered!==false;
  const short=numbered && attrs.captionShort ? '['+attrs.captionShort+']' : '';
  return '\\caption'+short+(numbered?'':'*')+'{'+(attrs.caption ?? '')+'}\n';
}

function besideSnapshot(attrs) {
  return JSON.stringify(['caption', 'captionEnabled', 'captionNumbered', 'captionShort',
    'label', 'path', 'width', 'height', 'totalheight', 'scale', 'angle', 'origin',
    'graphicsOptions', 'sidecapEnvironment', 'sidecapVpos', 'sidecapPosition', 'sidecapRelWidth',
    'placement', 'figureSource'].map(name => attrs[name] ?? null));
}

function serializeBesideFigure(attrs) {
  const source = String(attrs.figureSource ?? '');
  const outer = /^\s*\\begin\{(figure\*?)\}(?:\[([^\]]*)\])?/.exec(source) ?? [null, 'figure', null];
  const name = attrs.sidecapEnvironment === 'sidecaption' ? 'sidecaption' : 'captionbeside';
  const captionBody = attrs.caption ?? '';
  const caption = captionBody + (name === 'captionbeside' && attrs.label
    ? '\\label{' + attrs.label + '}' : '');
  const image = serializeGraphic(attrs);
  const environment = outer[1] ?? 'figure';
  const placement = attrs.placement ? '[' + attrs.placement + ']' : '';
  const lead = '\\begin{' + environment + '}' + placement + '\n';
  if (name === 'captionbeside') {
    const short = attrs.captionShort ? '[' + attrs.captionShort + ']' : '';
    return lead + '\\begin{captionbeside}' + short + '{' + caption + '}[' +
      (attrs.sidecapPosition ?? 'l') + ']\n' +
      '\\centering\n' + image + '\n\\end{captionbeside}\n\\end{' + environment + '}';
  }
  return lead + '\\begin{sidecaption}{' + caption + '}[' +
    (attrs.label ?? '') + ']\n\\centering\n' + image + '\n\\end{sidecaption}\n\\end{' + environment + '}';
}

export function serializeSubfigures(attrs, children) {
  if (attrs.floatRow) {
    if (typeof attrs.floatRowSource === 'string' && attrs.floatRowOriginal === floatRowSnapshot(attrs, children))
      return attrs.floatRowSource;
    return serializeFloatRow(attrs, children);
  }
  const spacing = /^\\(?:hfill|quad|qquad|hspace\*?\{[^{}]*\})$/.test(String(attrs.spacing ?? '').trim())
    ? String(attrs.spacing).trim() : '\\quad';
  const separators = attrs.spacing!==undefined&&Array.isArray(attrs.separators)&&attrs.separators.length===children.length-1
    ? attrs.separators : null;
  const outerName=(attrs.floatKind==='table'?'table':'figure')+(attrs.floatStarred?'*':'');
  const innerName=attrs.subKind==='subtable'?'subtable':'subfigure';
  const lead=typeof attrs.captionLead==='string'?attrs.captionLead:'';
  // A captionLead that already starts on a new line supplies the break after
  // the last subfigure; adding the separator newline as well would grow the
  // gap on every import→export cycle, so leave the break to the lead.
  const lastSeparator=/^[ \t]*\r?\n/.test(lead)?'':'\n';
  const subs = children.map((child, index) => {
    const width = imageWidthPattern.test(String(child.attrs.width ?? '').trim()) ? String(child.attrs.width).trim() : '0.48\\textwidth';
    const pos = /^[tcb]$/.test(child.attrs.pos ?? '') ? child.attrs.pos : 'c';
    const posOption = pos === 'c' ? '' : '[' + pos + ']';
    const cap = captionEnabled(child.attrs)
      ? '\\caption' + (child.attrs.captionNumbered === false ? '*' : (child.attrs.captionShort ? '[' + child.attrs.captionShort + ']' : '')) + '{' + (child.attrs.caption ?? '') + '}\n'
      : '';
    const label = child.attrs.label ? '\\label{' + child.attrs.label + '}\n' : '';
    const drawing = child.attrs.tikzSource ?? serializeGraphic({...child.attrs, width:'\\linewidth', height:null, scale:null});
    const body=child.attrs.captionPosition==='above'
      ? cap+drawing+'\n'+label : drawing+'\n'+cap+label;
    const separator=index<children.length-1?(separators?.[index]??(spacing+'\n')):lastSeparator;
    return '\\begin{'+innerName+'}' + posOption + '{' + width + '}\n\\centering\n' + body
      + '\\end{'+innerName+'}' + separator;
  }).join('');
  const body = subs + lead + captionLine(attrs);
  const placement = attrs.fixed ? 'H' : attrs.placement;
  const prefix=typeof attrs.prefix==='string'?attrs.prefix:'\n\\centering\n';
  const continued=attrs.continuedFloat&&!/\\ContinuedFloat/.test(prefix)?'\\ContinuedFloat\n':'';
  return '\\begin{'+outerName+'}' + (placement ? '[' + placement + ']' : '') + prefix
    + continued + body + (/\n[ \t]*$/.test(body) ? '' : '\n') + (attrs.label ? '\\label{' + attrs.label + '}\n' : '')
    + '\\end{'+outerName+'}\n\n';
}

export function serializeImage(attrs) {
  if(attrs.rule && attrs.ruleSource && !attrs.figureSource)return attrs.ruleSource;
  if(attrs.parpicSource)return attrs.parpicSource;
  if(attrs.sidecapProvider==='floatrow' && typeof attrs.besideOriginal==='string' &&
      attrs.besideOriginal===besideSnapshot(attrs)) return attrs.figureSource;
  if(attrs.sidecapProvider==='floatrow' && typeof attrs.figureSource==='string' &&
      /\\(?:begin\{captionbeside\}|begin\{sidecaption\})/.test(attrs.figureSource))
    return serializeBesideFigure(attrs);
  if(attrs.figureSource)return serializeSourceFigure(attrs)??attrs.figureSource;
  if(attrs.graphicsSource)return serializeSourceGraphics(attrs)??attrs.graphicsSource;
  if(attrs.imageSource&&!attrs.wrap&&!attrs.figure)
    return serializeImageExpression(attrs.imageSource,attrs)??attrs.imageSource;
  if(attrs.tikzSource){
    const caption=captionLine(attrs);
    const label=attrs.label?'\\label{'+attrs.label+'}\n':'';
    if(!attrs.figure)return attrs.tikzSource+'\n\n';
    const body=attrs.captionPosition==='above'?caption+attrs.tikzSource:attrs.tikzSource+'\n'+caption;
    const placement=attrs.fixed?'H':attrs.placement;
    return '\\begin{figure}'+(placement?'['+placement+']':'')+'\n\\centering\n'+body+(body.endsWith('\n')?'':'\n')+label+'\\end{figure}\n\n';
  }
  const graphic = serializeGraphic(attrs);
  const caption = captionLine(attrs);
  const label = attrs.label ? '\\label{' + attrs.label + '}\n' : '';
  const alignment = attrs.align ?? (attrs.centered ? 'center' : null);
  const centering = alignment === 'center' ? '\\centering\n' : alignment === 'right' ? '\\raggedleft\n' :
    alignment === 'left' ? '\\raggedright\n' : '';
  if (attrs.wrap) {
    const lines = attrs.wrapLines ? '[' + attrs.wrapLines + ']' : '';
    const overhang = attrs.wrapOverhang ? '[' + attrs.wrapOverhang + ']' : '';
    const side = attrs.wrapSide ?? 'r';
    const width = attrs.wrapWidth ?? '0.4\\textwidth';
    const kind = attrs.wrapKind ?? 'wrapfigure';
    let open, close;
    if (kind === 'floatingfigure' || kind === 'floatingtable') {
      open = '\\begin{' + kind + '}[' + side + ']{' + width + '}';
      close = '\\end{' + kind + '}';
    } else if (kind === 'wrapfloat') {
      open = '\\begin{wrapfloat}{' + (attrs.wrapFloatType ?? attrs.floatType ?? 'figure') + '}'
        + lines + '{' + side + '}' + overhang + '{' + width + '}';
      close = '\\end{wrapfloat}';
    } else {
      const environment = kind === 'wraptable' ? 'wraptable' : 'wrapfigure';
      open = '\\begin{' + environment + '}' + lines + '{' + side + '}' + overhang + '{' + width + '}';
      close = '\\end{' + environment + '}';
    }
    const body = attrs.captionPosition === 'above' ? caption + graphic : graphic + '\n' + caption;
    return open + '\n' + centering + body + (body.endsWith('\n') ? '' : '\n') + label + close + '\n\n';
  }
  if (!attrs.figure) return graphic + '\n\n';
  const body = attrs.captionPosition === 'above' ? caption + graphic : graphic + '\n' + caption;
  const placement = attrs.fixed ? 'H' : attrs.placement;
  const environment = attrs.sideways ? 'sidewaysfigure' : 'figure';
  return '\\begin{' + environment + '}' + (placement ? '[' + placement + ']' : '') + '\n'
    + centering + body + (body.endsWith('\n') ? '' : '\n') + label + '\\end{' + environment + '}\n\n';
}


export const IMAGE_SPACING_DEFAULTS = Object.freeze({
  textfloatsep: '20pt plus 2pt minus 4pt',
  intextsep: '12pt plus 2pt minus 2pt',
  floatsep: '12pt plus 2pt minus 2pt',
  columnsep: '10pt',
});

export function readImageSpacing(preamble = '') {
  const values={...IMAGE_SPACING_DEFAULTS};
  for(const token of staticCommands(preamble)){
    if(token.value==='\\endinput')break;
    if(token.value!=='\\setlength')continue;
    const register=group(preamble,trivia(preamble,token.end));
    const key=register?.value.trim();
    if(!key?.startsWith('\\')||!Object.hasOwn(values,key.slice(1)))continue;
    const value=group(preamble,trivia(preamble,register.end));
    if(value)values[key.slice(1)]=value.value.trim();
  }
  return values;
}

export function writeImageSpacing(preamble = '', spacing = {}) {
  const values = {...readImageSpacing(preamble),...spacing};
  const lines = Object.keys(IMAGE_SPACING_DEFAULTS).map(name => '\\setlength{\\' + name + '}{' + values[name] + '}');
  const text=preamble.replace(/^% lineae:image-spacing:start(?:\r\n?|\n)[\s\S]*?^% lineae:image-spacing:end(?:\r\n?|\n|$)/m,'');
  const at=documentOpening(text);
  const eol=eolAt(text,at<0?text.length:at);
  const before=at<0?text:text.slice(0,at);
  const block=['% lineae:image-spacing:start',...lines,'% lineae:image-spacing:end',''].join(eol);
  return before+(before&&!/[\r\n]$/.test(before)?eol:'')+block+(at<0?'':text.slice(at));
}
