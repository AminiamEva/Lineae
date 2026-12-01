import {sourceStructure} from './source-structure.mjs';
import {group,trivia,clean,environmentEnd} from './tblr.mjs';

export const imageWidthPattern = /^(?:(?:\d+(?:\.\d+)?|\.\d+)?\\(?:linewidth|textwidth|columnwidth)|(?:\d+(?:\.\d+)?|\.\d+)(?:cm|mm|pt|in))$/;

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
  const alignmentRanges=[];
  for(const token of tokens) {
    if(token.kind==='group'){depth+=token.value==='{'?1:-1;continue;}
    if(token.kind==='begin'){environmentDepth++;continue;}
    if(token.kind==='end'){environmentDepth=Math.max(0,environmentDepth-1);continue;}
    if(depth||environmentDepth||token.kind!=='command')continue;
    if(token.value==='\\caption') {
      if(caption)return null;
      let cursor=token.end,numbered=true;
      if(text[cursor]==='*'){numbered=false;cursor++;}
      cursor=trivia(text,cursor);
      let short=null;
      if(text[cursor]==='[') {
        const option=group(text,cursor,'[',']');if(!option)return null;
        short=option.value;cursor=trivia(text,option.end);
      }
      const arg=group(text,cursor);if(!arg)return null;
      caption={value:arg.value,numbered,short};
      captionRange={from:token.index,to:arg.end};
    } else if(token.value==='\\label') {
      if(label)return null;
      const arg=group(text,trivia(text,token.end));if(!arg)return null;
      label={value:arg.value};
      labelRange={from:token.index,to:arg.end};
    } else if(['\\centering','\\raggedleft','\\raggedright'].includes(token.value)) {
      alignmentRanges.push({from:token.index,to:token.end});
    }
  }
  return {caption,label,captionRange,labelRange,alignmentRanges};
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
const REPRODUCED_KEYS=['caption','captionEnabled','captionNumbered','captionShort','label','path','tikzSource','wrap','wrapSide','wrapWidth','wrapOverhang','wrapLines','captionPosition'];
function reproducible(node) {
  // The editor schema has no captionShort attribute, so a regenerated float
  // would silently drop an optional short title. Keep such source Raw.
  if(node.attrs?.captionShort)return false;
  if((node.content??[]).some(child=>child.attrs?.captionShort))return false;
  const text=node.type==='subfigures'
    ? serializeSubfigures(node.attrs,node.content??[])
    : serializeImage(node.attrs);
  const again=parseImageBlock(text,false);
  if(!again||again.type!==node.type)return false;
  if(node.type==='subfigures') {
    const children=node.content??[];
    return again.content?.length===children.length && children.every((child,index)=>
      REPRODUCED_KEYS.every(key=>(again.content[index].attrs[key]??null)===(child.attrs[key]??null)));
  }
  return REPRODUCED_KEYS.every(key=>(again.attrs[key]??null)===(node.attrs[key]??null));
}

// A subfigure/figure body may contain a TikZ picture instead of \includegraphics.
// Keep the drawing (including any resizebox wrapper) and drop only the exact
// caption/label/alignment command ranges, which the editor stores separately.
function tikzSourceFrom(body,scan) {
  scan??=scanFloatCommands(body);
  if(!scan)return null;
  return removeRanges(String(body),[scan.captionRange,scan.labelRange,...scan.alignmentRanges]).trim()||null;
}

// Distinguish a circuit drawing (CircuiTikZ editor) from a general TikZ picture.
export function tikzLooksCircuit(source) {
  const text = String(source ?? '');
  if (/\\begin\{circuitikz\}|\\circuitikzset\b|\\ctikzset\b/.test(text)) return true;
  const styles = [...text.matchAll(/\b(?:to|node)\s*\[([^\]]*)\]/g)].map(match => match[1]).join(',');
  return /(?:^|,)\s*(?:npn|pnp|resistor|capacitor|inductor|diode|ground|battery\d*|transformer|vco|lamp|switch|ammeter|voltmeter|op ?amp|voltage source|current source|american|european|cute|R|C|L|V|I|sV|sI|pR|pC|pL|eR|eC|eL|vR|vC|vL)\b/.test(styles);
}

// A single-image float is editable using the existing image node. Every other
// construct stays Raw: never flatten subfigures or silently drop unknown code.
function figureParts(source) {
  const opening=/^\s*\\begin\{(figure\*?)\}/.exec(source);
  if(!opening || [...sourceStructure(source)].some(t=>t.kind==='invalid'))return null;
  const closing=environmentEnd(source,source.indexOf('\\begin'),opening[1]);
  if(!closing || source.slice(closing.end).trim())return null;
  // A common authoring form wraps \includegraphics in a center/flush environment.
  // Keep the original source for patching but hide those wrappers while scanning.
  const scanSource=source.replace(/\\(?:begin|end)\{(?:center|flushleft|flushright)\}/g,match=>' '.repeat(match.length));
  const attrs={figure:true,placement:null,centered:false,align:null,caption:null,label:null,width:null,captionEnabled:false,captionNumbered:true,captionPosition:'below'};
  const spans={},commands={};let cursor=trivia(source,opening[0].length),graphicsEnd;
  if(source[cursor]==='[') {
    const option=group(source,cursor,'[',']');if(!option)return null;
    attrs.placement=option.value;spans.placement={from:cursor+1,to:option.end-1};
    commands.placement={from:cursor,to:option.end};cursor=trivia(source,option.end);
  }
  while(cursor<closing.start) {
    while(cursor<closing.start && /\s/.test(scanSource[cursor]))cursor++;
    if(cursor>=closing.start)break;
    const from=cursor,command=/^\\(includegraphics|caption|label|centering|raggedleft|raggedright)(?![A-Za-z])/.exec(scanSource.slice(cursor));
    if(!command)return null;
    cursor+=command[0].length;
    const name=command[1];
    if(['centering','raggedleft','raggedright'].includes(name)) {
      if(spans.align)return null;
      attrs.align={centering:'center',raggedleft:'right',raggedright:'left'}[name];
      attrs.centered=attrs.align==='center';spans.align=commands.align={from,to:cursor};
    } else {
      const key=name==='includegraphics'?'path':name;
      if(spans[key])return null;
      if(name==='includegraphics')graphicsEnd=cursor;
      if(name==='caption') {
        attrs.captionEnabled=true;
        attrs.captionNumbered=source[cursor]!=='*';
        if(!attrs.captionNumbered)cursor++;
      }
      cursor=trivia(source,cursor);
      if(name!=='label' && source[cursor]==='[') {
        const option=group(source,cursor,'[',']');if(!option)return null;
        if(name==='includegraphics') {
          const start=trivia(source,cursor+1),keyMatch=/^width\s*=/.exec(source.slice(start,option.end-1));
          if(!keyMatch)return null;
          let valueStart=trivia(source,start+keyMatch[0].length),valueEnd=option.end-1;
          const wrapped=group(source,valueStart);
          if(wrapped && trivia(source,wrapped.end)===valueEnd){valueStart++;valueEnd=wrapped.end-1;}
          const width=clean(source.slice(valueStart,valueEnd));
          if(!imageWidthPattern.test(width))return null;
          valueStart=trivia(source,valueStart);
          if(source.slice(valueStart,valueStart+width.length)!==width)return null;
          attrs.width=width;spans.width={from:valueStart,to:valueStart+width.length};commands.width={from:cursor,to:option.end};
        }
        cursor=trivia(source,option.end);
      }
      const arg=group(source,cursor);if(!arg)return null;
      if(key==='path' && !/^[^{}\\\r\n%]+$/.test(arg.value))return null;
      attrs[key]=arg.value;spans[key]={from:cursor+1,to:arg.end-1};cursor=arg.end;
      commands[key]={from,to:cursor};
    }
    cursor=trivia(source,cursor);
  }
  if(cursor!==closing.start || !spans.path)return null;
  if(commands.caption&&commands.caption.from<commands.path.from)attrs.captionPosition='above';
  return {attrs,spans,commands,graphicsEnd,close:closing.start,placementEnd:opening[0].length};
}

// Patch only known arguments; comments, indentation, optional captions and EOLs
// outside those arguments remain exact. null means the rich edit is unsafe.
export function serializeSourceFigure(attrs) {
  const source=attrs.figureSource,parsed=typeof source==='string'?figureParts(source):null;
  if(!parsed || !attrs.figure)return null;
  if(attrs.wrap || attrs.height || attrs.scale || attrs.angle || attrs.origin ||
      attrs.flipH || attrs.flipV || attrs.border || attrs.background ||
      attrs.cropLeft || attrs.cropRight || attrs.cropTop || attrs.cropBottom ||
      (attrs.captionPosition && attrs.captionPosition!==parsed.attrs.captionPosition) ||
      (attrs.captionNumbered!==undefined && attrs.captionNumbered!==parsed.attrs.captionNumbered) ||
      (attrs.caption===parsed.attrs.caption && attrs.captionEnabled!==undefined &&
        attrs.captionEnabled!==parsed.attrs.captionEnabled))return null;
  const target={...attrs,placement:attrs.fixed && !attrs.placement ? 'H' : attrs.placement,align:attrs.align??(attrs.centered?'center':null)};
  const edits=[],eol=source.includes('\r\n')?'\r\n':'\n';
  const alignment={center:'\\centering',right:'\\raggedleft',left:'\\raggedright'};
  for(const key of ['placement','path','width','caption','label','align']) {
    const value=target[key]??null;if(value===parsed.attrs[key])continue;
    if(value!==null && typeof value!=='string')return null;
    if(key==='width' && value!==null && !imageWidthPattern.test(value))return null;
    if(key==='path' && (value===null || !/^[^{}\\\r\n%]+$/.test(value)))return null;
    if(key==='align' && value!==null && !alignment[value])return null;
    if(parsed.spans[key]) {
      edits.push({...((value===null)?parsed.commands[key]:parsed.spans[key]),value:value===null?'':key==='align'?alignment[value]:value});
    } else if(value!==null) {
      const at=key==='width'?parsed.graphicsEnd:key==='placement'?parsed.placementEnd:parsed.close;
      const insert=key==='width'?'[width='+value+']':key==='placement'?'['+value+']':
        eol+(key==='align'?alignment[value]:'\\'+key+'{'+value+'}')+eol;
      edits.push({from:at,to:at,value:insert});
    }
  }
  const result=edits.sort((a,b)=>b.from-a.from).reduce((s,e)=>s.slice(0,e.from)+e.value+s.slice(e.to),source);
  const check=figureParts(result);
  if(!check || ['placement','path','width','caption','label','align'].some(key=>check.attrs[key] !== (target[key]??null)))return null;
  return result;
}

function dimension(value) {
  return imageWidthPattern.test(String(value ?? '').trim()) ? String(value).trim() : null;
}

function parseGraphicsOptions(raw = '') {
  const attrs = {};
  for (const part of raw.split(',')) {
    const [key, ...rest] = part.split('=');
    const name = key.trim();
    const value = rest.join('=').trim();
    if (!name) continue;
    if (name === 'keepaspectratio') attrs.keepAspect = true;
    else if (name === 'width' || name === 'height') attrs[name] = dimension(value);
    else if (name === 'scale') attrs.scale = value;
    else if (name === 'angle') attrs.angle = value;
    else if (name === 'origin') attrs.origin = value;
  }
  return attrs;
}

function unwrapImage(source) {
  let text = source.trim();
  const attrs = {};
  let changed = true;
  while (changed) {
    changed = false;
    let match = /^\{\\setlength\{\\fboxrule\}\{([^{}]*)\}([\s\S]*)\}$/.exec(text);
    if (match) { attrs.borderWidth = match[1].trim(); text = match[2].trim(); changed = true; continue; }
    match = /^\\fbox\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.border = true; text = match[1].trim(); changed = true; continue; }
    match = /^\\fcolorbox(?:\[HTML\])?\{([^{}]*)\}\{[^{}]*\}\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.border = true; if (/^[\da-f]{6}$/i.test(match[1].trim())) attrs.borderColor = '#'+match[1].trim(); text = match[2].trim(); changed = true; continue; }
    match = /^\\colorbox(?:\[HTML\])?\{([^{}]*)\}\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.background = /^[\da-f]{6}$/i.test(match[1].trim()) ? '#'+match[1].trim() : match[1].trim(); text = match[2].trim(); changed = true; continue; }
    match = /^\\reflectbox\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.flipH = true; text = match[1].trim(); changed = true; continue; }
    match = /^\\scalebox\{1\}\[-1\]\{([\s\S]*)\}$/.exec(text);
    if (match) { attrs.flipV = true; text = match[1].trim(); changed = true; continue; }
    match = /^\\adjustbox\{([^{}]*)\}\{([\s\S]*)\}$/.exec(text);
    if (match) {
      const trim = /(?:^|,)\s*trim=([^,]+)/.exec(match[1]);
      if (trim) {
        const [left,bottom,right,top] = trim[1].trim().split(/\s+/);
        Object.assign(attrs,{cropLeft:left,cropBottom:bottom,cropRight:right,cropTop:top});
      }
      text = match[2].trim();
      changed = true;
    }
  }
  return {text,attrs};
}

function parseImageMarkup(source) {
  const {text:wrapped,attrs:outer} = unwrapImage(source);
  const match = /^\\includegraphics(?:\[([^\]]*)\])?\{([^{}\\\r\n%]+)\}$/.exec(wrapped);
  if (!match) return null;
  return {
    type:'documentImage',
    attrs:{
      path:match[2],
      ...parseGraphicsOptions(match[1] ?? ''),
      ...outer,
    },
  };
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

export function parseImageBlock(source,verify=true) {
  const precise=figureParts(source);
  if(precise)return {type:'documentImage',attrs:{...precise.attrs,figureSource:source}};
  const text = String(source ?? '').trim();
  const wrap = /^\\begin\{wrapfigure\}(?:\[([^\]]*)\])?\{([rRlLiIoO])\}(?:\[([^\]]*)\])?\{([^{}]*)\}([\s\S]*?)\s*\\end\{wrapfigure\}$/.exec(text);
  if (wrap) {
    const inner = wrap[5];
    const imageMatch = /\\includegraphics(?:\[[^\]]*\])?\{[^{}\\\r\n%]+\}/.exec(inner);
    if (!imageMatch) {
      const fixed=/^\s*\\rule\{(\d+(?:\.\d+)?(?:mm|cm|in|pt|bp))\}\{(\d+(?:\.\d+)?(?:mm|cm|in|pt|bp))\}\s*$/.exec(inner);
      if (!fixed) return null;
      return {type:'documentImage',attrs:{rule:{width:fixed[1],height:fixed[2]},ruleSource:source,
        wrap:true,wrapSide:wrap[2],wrapWidth:wrap[4],wrapOverhang:wrap[3]||null,wrapLines:wrap[1]||null}};
    }
    const scan = scanFloatCommands(inner);
    if (!scan) return null;
    const imageExpression = removeRanges(inner,[scan.captionRange,scan.labelRange,...scan.alignmentRanges]).trim();
    const image = parseImageMarkup(imageExpression) ?? parseImageMarkup(imageMatch[0]);
    if (!image) return null;
    const caption = scan.caption;
    const alignment = alignmentFrom(scan,inner);
    const node = {...image,attrs:{...image.attrs,wrap:true,wrapSide:wrap[2],wrapWidth:wrap[4]||'0.4\\textwidth',
      wrapOverhang:wrap[3]||null,wrapLines:wrap[1]||null,figure:false,centered:alignment==='center',align:alignment,caption:caption?.value??null,
      captionEnabled:Boolean(caption),captionNumbered:caption? caption.numbered:true,captionShort:caption?.short??null,
      captionPosition:scan.captionRange&&scan.captionRange.from<inner.indexOf(imageMatch[0])?'above':'below',
      label:scan.label?.value??null}};
    return verify&&!reproducible(node)?null:node;
  }
  const centerMatch = /^\\begin\{center\}\s*([\s\S]*?)\s*\\end\{center\}$/.exec(text);
  if (centerMatch) {
    const centeredImage = parseImageMarkup(centerMatch[1].trim());
    if (centeredImage) return {...centeredImage,attrs:{...centeredImage.attrs,centered:true,align:'center'}};
  }
  const subfigureMatch = /^\\begin\{figure\}(?:\[([^\]]*)\])?\s*([\s\S]*?)\\end\{figure\}$/.exec(text);
  if (subfigureMatch && /\\begin\{subfigure\}/.test(subfigureMatch[2])) {
    const inner = subfigureMatch[2];
    const subs = [];
    const matches = [];
    const subRe = /\\begin\{subfigure\}(?:\[([^\]]*)\])?\{([^{}]*)\}([\s\S]*?)\\end\{subfigure\}/g;
    let sub;
    while ((sub = subRe.exec(inner)) !== null) {
      matches.push(sub);
      const body = sub[3];
      const graphic = parseImageMarkup(/\\includegraphics(?:\[[^\]]*\])?\{[^{}\\\r\n%]+\}/.exec(body)?.[0] ?? '');
      const scan = scanFloatCommands(body);
      if (!scan) return null;
      const tikz = !graphic && /\\begin\{(?:tikzpicture|circuitikz)\}/.test(body) ? tikzSourceFrom(body,scan) : null;
      if (!graphic && !tikz) continue;
      const cap = scan.caption;
      subs.push({ type:'documentImage', attrs:{ ...(graphic?.attrs ?? {tikzSource:tikz}),
        ...(tikz ? {tikzEditor:tikzLooksCircuit(tikz)?'circuit':'general'} : {}),
        width:imageWidthPattern.test((sub[2] ?? '').trim()) ? sub[2].trim() : '0.48\\textwidth',
        pos:/^[tcb]$/.test((sub[1] ?? '').trim()) ? sub[1].trim() : 'c',
        caption:cap?.value ?? null, captionEnabled:Boolean(cap), captionNumbered:cap ? cap.numbered : true,
        captionShort:cap?.short ?? null,
        label:scan.label?.value ?? null,
        figure:false, centered:true, align:'center', wrap:false } });
    }
    if (!subs.length) return null;
    let spacing = null;
    if (matches.length > 1) {
      const between = inner.slice(matches[0].index + matches[0][0].length, matches[1].index);
      spacing = /\\(?:hfill|quad|qquad|hspace\*?\{[^{}]*\})/.exec(between)?.[0] ?? null;
    }
    const close='\\end{subfigure}';
    const tailStart=inner.lastIndexOf(close)+close.length;
    const tailScan = scanFloatCommands(inner.slice(tailStart));
    if (!tailScan) return null;
    const mainCap = tailScan.caption;
    const node = { type:'subfigures', attrs:{
      placement:subfigureMatch[1] || null, fixed:subfigureMatch[1]?.includes('H') || false,
      caption:mainCap?.value ?? null, captionEnabled:Boolean(mainCap), captionNumbered:mainCap ? mainCap.numbered : true,
      captionShort:mainCap?.short ?? null,
      spacing:spacing ?? '\\quad',
      label:tailScan.label?.value ?? null }, content:subs };
    return verify&&!reproducible(node)?null:node;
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
        captionShort:caption?.short ?? null,
        captionPosition:scan.captionRange && scan.captionRange.from < tikzIndex ? 'above' : 'below',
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
        captionPosition:scan.captionRange && scan.captionRange.from < imageIndex ? 'above' : 'below',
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
  if (attrs.scale && !attrs.width && !attrs.height) options.push('scale=' + attrs.scale);
  if (attrs.angle) options.push('angle=' + attrs.angle);
  if (attrs.origin) options.push('origin=' + attrs.origin);
  if (attrs.keepAspect && attrs.width && attrs.height) options.push('keepaspectratio');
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
      ? '\\fcolorbox[HTML]{' + attrs.borderColor.slice(1).toUpperCase() + '}{white}{' + graphic + '}'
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

export function serializeSubfigures(attrs, children) {
  const spacing = /^\\(?:hfill|quad|qquad|hspace\*?\{[^{}]*\})$/.test(String(attrs.spacing ?? '').trim())
    ? String(attrs.spacing).trim() : '\\quad';
  const subs = children.map((child, index) => {
    const width = imageWidthPattern.test(String(child.attrs.width ?? '').trim()) ? String(child.attrs.width).trim() : '0.48\\textwidth';
    const pos = /^[tcb]$/.test(child.attrs.pos ?? '') ? child.attrs.pos : 'c';
    const posOption = pos === 'c' ? '' : '[' + pos + ']';
    const cap = captionEnabled(child.attrs)
      ? '\\caption' + (child.attrs.captionNumbered === false ? '*' : (child.attrs.captionShort ? '[' + child.attrs.captionShort + ']' : '')) + '{' + (child.attrs.caption ?? '') + '}\n'
      : '';
    const label = child.attrs.label ? '\\label{' + child.attrs.label + '}\n' : '';
    const drawing = child.attrs.tikzSource ?? serializeGraphic({...child.attrs, width:'\\linewidth', height:null, scale:null});
    return '\\begin{subfigure}' + posOption + '{' + width + '}\n\\centering\n' + drawing
      + '\n' + cap + label + '\\end{subfigure}' + (index < children.length - 1 ? spacing + '\n' : '\n');
  }).join('');
  const body = subs + captionLine(attrs);
  const placement = attrs.fixed ? 'H' : attrs.placement;
  return '\\begin{figure}' + (placement ? '[' + placement + ']' : '') + '\n\\centering\n'
    + body + (body.endsWith('\n') ? '' : '\n') + (attrs.label ? '\\label{' + attrs.label + '}\n' : '')
    + '\\end{figure}\n\n';
}

export function serializeImage(attrs) {
  if(attrs.rule && attrs.ruleSource)return attrs.ruleSource;
  if(attrs.figureSource)return serializeSourceFigure(attrs)??attrs.figureSource;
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
    const body = attrs.captionPosition === 'above' ? caption + graphic : graphic + '\n' + caption;
    return '\\begin{wrapfigure}' + lines + '{' + (attrs.wrapSide ?? 'r') + '}' + overhang
      + '{' + (attrs.wrapWidth ?? '0.4\\textwidth') + '}\n'
      + centering + body + (body.endsWith('\n') ? '' : '\n') + label + '\\end{wrapfigure}\n\n';
  }
  if (!attrs.figure) return graphic + '\n\n';
  const body = attrs.captionPosition === 'above' ? caption + graphic : graphic + '\n' + caption;
  const placement = attrs.fixed ? 'H' : attrs.placement;
  return '\\begin{figure}' + (placement ? '[' + placement + ']' : '') + '\n'
    + centering + body + (body.endsWith('\n') ? '' : '\n') + label + '\\end{figure}\n\n';
}


export const IMAGE_SPACING_DEFAULTS = Object.freeze({
  textfloatsep: '20pt plus 2pt minus 4pt',
  intextsep: '12pt plus 2pt minus 2pt',
  floatsep: '12pt plus 2pt minus 2pt',
  columnsep: '10pt',
});

export function readImageSpacing(preamble = '') {
  const value = name => new RegExp('\\\\setlength\\s*\\{\\\\' + name + '\\}\\s*\\{([^}]*)\\}').exec(preamble)?.[1]?.trim()
    ?? IMAGE_SPACING_DEFAULTS[name];
  return {textfloatsep:value('textfloatsep'),intextsep:value('intextsep'),floatsep:value('floatsep'),columnsep:value('columnsep')};
}

export function writeImageSpacing(preamble = '', spacing = {}) {
  const values = {...IMAGE_SPACING_DEFAULTS,...spacing};
  const lines = Object.entries(values).map(([name,value]) => '\\setlength{\\' + name + '}{' + value + '}');
  const start = '% lineae:image-spacing:start';
  const end = '% lineae:image-spacing:end';
  let text = String(preamble ?? '').replace(new RegExp('\\n?' + start.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '[\\s\\S]*?' + end.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '\\n?'),'\n');
  const block = start + '\n' + lines.join('\n') + '\n' + end + '\n';
  const begin = text.search(/\\begin\{document\}/);
  return begin < 0 ? text.trimEnd() + '\n' + block : text.slice(0,begin) + block + text.slice(begin);
}
