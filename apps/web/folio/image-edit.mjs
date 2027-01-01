import {parseImageBlock,readImageSpacing,serializeImage,serializeSourceFigure,writeImageSpacing} from '../latex/images.mjs';
import {minimalChange} from '../src/editor/source-eol.mjs';
import {bounds,escapeText,inside} from './model.mjs';
import {packageDeclarations} from '../latex/packages.mjs';
import {labelTaken,withPackages} from './prose.mjs';
import {captionCommandAt,labelCommandAt} from '../latex/caption-model.mjs';
import {skipTrivia,sourceStructure} from '../latex/source-structure.mjs';
import {encodeSpaces} from './spaces.mjs';
import {around} from './ribbon-edits.mjs';
import {insertObject} from './operations.mjs';
import {parse} from './parse.mjs';

// An image editor receives only the verified paper occurrence, never a
// path to look up in the document (the same picture may be used twice).
const alignments={center:'center',left:'flushleft',right:'flushright'};
const declarations={center:'\\centering',left:'\\raggedright',right:'\\raggedleft'};
function contiguous(m,selection){
  const [a,b]=bounds(selection);
  if(a===b)return;
  const blocks=m.doc.blocks;
  const first=inside(m.doc,a).block;
  if(first?.type!=='image'||first.from!==a)return;
  const start=blocks.findIndex(block=>block.from===a);
  if(start<0)return;
  const pictures=[];
  for(let i=start;i<blocks.length;i++){
    const node=blocks[i];
    if(node.type!=='image'||node.container||node.to>b)return;
    if(i>start&&m.source.slice(blocks[i-1].to,node.from).trim())return;
    pictures.push(node);
    if(node.to===b)return pictures;
  }
}
export function extendImageSelection(m,node){
  const [a,b]=bounds(m.selection);
  if(!contiguous(m,m.selection))return;
  const range=node.from<a?{anchor:b,head:node.from}:{anchor:a,head:node.to};
  if(contiguous(m,range))return range;
}
export function selectedImageGroup(m,node){
  if(m.xe)return;
  const pictures=contiguous(m,m.selection);
  if(pictures?.length>1&&(!node||pictures.includes(node)))
    return {count:pictures.length,canCombine:!!groupSource(m,pictures)};
}
function selected(m,node,selection=m.selection){
  if(node?.type!=='image')return;
  const [a,b]=bounds(selection);
  if(a!==node.from||b!==node.to)return;
  const source=m.source.slice(a,b);
  const aligned=/^\\begin\{(center|flushleft|flushright)\}([\s\S]*)\\end\{\1\}$/.exec(source);
  const attrs=parseImageBlock(aligned?aligned[2].trim():source)?.attrs;
  if(attrs?.path!==node.path||!attrs.imageSource)return;
  if(aligned)attrs.align=Object.keys(alignments).find(k=>alignments[k]===aligned[1]);
  const start=source.lastIndexOf(attrs.imageSource,node.commandFrom-a);
  if(start<0||start+attrs.imageSource.length<node.commandTo-a)return;
  return {source,attrs,start,aligned,commandFrom:node.commandFrom-a-start,commandTo:node.commandTo-a-start};
}

// A paste with the original image still selected inserts after it. Never
// treat a range of prose, a subfigure or a partial selection as a target.
export function pictureTarget(m){
  if(m.selection.grid)return;
  const [a,b]=bounds(m.selection);
  if(a===b)return m;
  const {block,part}=inside(m.doc,a);
  const match=n=>n.type==='image'&&n.from===a&&n.to===b&&n.groupFrom==null;
  if(!block||(!match(block)&&!part?.runs?.some(match)))return;
  return {...m,selection:{anchor:b,head:b}};
}

// Keep TeX private to the originating manuscript. The external clipboard
// carries a random object token and plain text, never executable markup.
const owner=Symbol('picture manuscript');
export function copyPicture(m,layout){
  if(m.xe||m.selection.grid)return;
  const [from,to]=bounds(m.selection);
  const node=layout.objects.find(c=>c.from===from&&c.to===to&&c.atom?.type==='image')?.atom;
  if(!node||node.groupFrom!=null)return;
  const image=selected(m,node);
  if(!image)return;
  const {source,attrs}=image;
  const inline=!m.doc.blocks.includes(node);
  if(inline&&!inside(m.doc,from).part?.runs?.includes(node))return;
  let label;
  for(const t of sourceStructure(source)){
    if(t.value!=='\\label')continue;
    if(label)return;
    label=labelCommandAt(source,t.index);
    if(!label||label.value!==attrs.label||!limits.label.test(label.value))return;
  }
  if(attrs.label&&!label)return;
  return {[owner]:m,source,inline,label};
}

export function pastePicture(m,item){
  if(item?.[owner]!==m)return;
  const target=pictureTarget(m);
  if(!target)return;
  const {label,inline}=item;
  let body=item.source;
  // A cut moves its label. A duplicate has no claim to the original key.
  if(label&&labelTaken(m,label.value)){
    if(label.source.includes('%'))return;
    body=body.slice(0,label.from)+body.slice(label.to);
  }
  const op=insertObject(target,body,inline);
  if(!op)return;
  op.next.head+=body.length;
  return withPackages(m,op,['graphicx']);
}

function captionValue(node,text){
  if(!node.caption?.runs?.every(r=>r.type==='text'&&!r.marks?.length))return null;
  const plain=node.caption.runs.map(r=>r.text).join('');
  return [encodeSpaces(escapeText(plain)),escapeText(plain)].includes(text)?plain:null;
}

// Only offer group actions for a known sequence of child boxes followed by
// at most one main caption and label. Never take a label from a child.
function groupTail(m,group){
  const {source:s}=m,{pictures}=group;
  const head=/^\\begin\{(figure\*?)\}\s*(?:\[[!htbpH]+\]\s*)?(?:\\centering\s*)?$/.exec(
    s.slice(group.from,pictures[0].from));
  if(!head)return;
  for(let i=1;i<pictures.length;i++){
    if(!/^\s*(?:\\(?:hfill|quad|qquad)\s*)?$/.test(s.slice(pictures[i-1].to,pictures[i].from)))return;
  }
  const start=pictures.at(-1).to;
  const cap=captionCommandAt(s,skipTrivia(s,start));
  const label=cap&&labelCommandAt(s,skipTrivia(s,cap.to));
  const end=skipTrivia(s,label?.to??cap?.to??start);
  if(s.slice(end,group.to)!=='\\end{'+head[1]+'}'||cap?.topcaption||cap?.body.includes('\\label'))return;
  return {start,cap,label,end};
}

function groupFields(m,{cap,label}){
  const plain=cap?.body?captionValue({caption:parse(cap.body,m).blocks[0]},cap.body):'';
  return {captionEnabled:!!cap,caption:plain,label:label?.value,
    canRemove:!label&&cap?.source==='\\caption{'+cap?.body+'}'&&plain!=null,
    canLabel:!!cap?.numbered&&(!label||limits.label.test(label.value))};
}

function childState(m,node){
  const {subPosition,subLabel,caption}=node;
  const content=t=>m.source.slice(t.bodyFrom,t.bodyTo);
  const label=subLabel?content(subLabel):null;
  const simple=!caption||m.source.slice(caption.from,caption.bodyFrom)==='\\caption{';
  const group=inside(m.doc,node.from).block;
  const tail=group?.pictures?.includes(node)&&groupTail(m,group);
  return {width:node.width,pos:subPosition?m.source[subPosition.from]:'c',group:tail?groupFields(m,tail):null,
    captionEnabled:!!caption,caption:caption?captionValue(node,content(caption)):'',
    label,canLabel:!subLabel||limits.label.test(label),canSplit:canUngroupImage(m,node),canRemove:!subLabel&&simple};
}

export function canUngroupImage(m,node){
  const group=inside(m.doc,node.from).block;
  return !!group?.pictures?.includes(node)&&!!ungroupSource(m,group);
}

export function imageSelectionState(m,node,layout,metrics){
  if(!node){
    const group=selectedImageGroup(m);
    if(group?.canCombine)return {imageAttrs:{},imageCount:group.count};
    return {};
  }
  // A native layout may arrive while an inspector field has uncommitted
  // input. The asset path cannot distinguish occurrences of the same file.
  const imageKey=m.revision+':'+node.from;
  if(node.groupFrom!=null)return {imageKey,imageSubfigure:childState(m,node)};
  const image=selected(m,node);
  if(!image)return {};
  const {attrs}=image;
  // A graphic filling its wrap box has no relative factor of its own.
  // Show the editable outer width instead of an empty numeric field.
  if(attrs.wrap&&attrs.width==='\\linewidth')attrs.width=attrs.wrapWidth;
  const bitmap=metrics.loaded(node.path);
  const cell=layout.objects.find(c=>c.atom===node);
  const textWidth=cell?.measure||layout.width;
  const caption=captionValue(node,attrs.caption);
  return {imageKey,imageAttrs:attrs,imageCaption:caption,imageSpacing:m.doc.from?readImageSpacing(m.source.slice(0,m.doc.from)):null,
    imageMetrics:{textWidth,naturalWidth:bitmap?.naturalWidth??0,naturalHeight:bitmap?.naturalHeight??0},
    imageCanCrop:canCropPicture(cell),
    imageInline:!m.doc.blocks.includes(node)||!!node.container};
}

export function canCropPicture(cell){
  return Boolean(cell?.imageTrim&&cell.atom.groupFrom==null&&!cell.atom.wrapSide&&cell.atom.canCrop);
}

function subfigureSource(nl,contents){
  const width=Number((.96/Math.max(2,contents.length)).toFixed(4));
  const children=contents.map(body=>'\\begin{subfigure}{'+width+'\\textwidth}'+body+'\\end{subfigure}');
  return '\\begin{figure}'+nl+'\\centering'+nl+children.join('\\hfill'+nl)+nl+'\\end{figure}';
}

export function insertSubfigureSet(m,paths){
  if(!paths.length||m.xe||paths.some(path=>/[{}\\%\r\n]/.test(path)))return;
  const nl=m.eol;
  const source=subfigureSource(nl,paths.map(path=>nl+'\\centering'+nl+'\\includegraphics[width=\\linewidth]{'+path+'}'+nl));
  const [group]=parse(source,m).blocks;
  if(group?.pictures?.length!==paths.length)return;
  const change=insertObject(m,source,false,group.pictures[0].from);
  if(!change)return;
  const op=around(m,[],'subcaption',change.next);
  if(!op)return;
  op.edits.push(...change.edits);
  return op;
}

export function appendSubfigure(m,node,path){
  const [a,b]=bounds(m.selection),group=inside(m.doc,a).block;
  if(m.xe||!group?.pictures?.includes(node)||node.from!==a||node.to!==b||!path||/[{}\\%#\r\n]/.test(path))return;
  const tail=groupTail(m,group);
  if(!tail)return;
  const nl=m.eol,lead='\\hfill'+nl;
  const child='\\begin{subfigure}{0.48\\textwidth}'+nl+'\\centering'+nl+
    '\\includegraphics[width=\\linewidth]{'+path+'}'+nl+'\\end{subfigure}';
  const anchor=tail.start+lead.length;
  const op=around(m,[],'subcaption',{anchor,head:anchor+child.length});
  if(!op)return;
  op.edits.push({from:tail.start,to:tail.start,insert:lead+child});
  return op;
}

// Keep the source of each child, including any options, labels and comments.
// Change only its enclosing box and the width measured inside that box.
function groupSource(m,pictures){
  if(m.xe||!pictures||pictures.length<2)return;
  const pre=m.source.slice(0,m.doc.from);
  if(packageDeclarations(pre).some(p=>p.scope==='document'&&['subfigure','subfig'].includes(p.name)))return;
  if(!m.doc.from&&!m.doc.inherited?.loaded?.has('subcaption'))return;
  const nl=m.eol,children=[];
  for(const node of pictures){
    const image=selected(m,node,{anchor:node.from,head:node.to});
    if(!image||image.attrs.wrap||image.attrs.fixed||image.attrs.placement||image.attrs.floatStarred)return;
    const cmd=m.source.slice(node.commandFrom,node.commandTo);
    const fit=serializeImage({imageSource:cmd,width:'\\linewidth'});
    if(!fit)return;
    let content=image.source.slice(0,node.commandFrom-node.from)+fit+image.source.slice(node.commandTo-node.from);
    if(image.attrs.figure){
      if(!content.startsWith('\\begin{figure}')||!content.endsWith('\\end{figure}'))return;
      content=content.slice('\\begin{figure}'.length,-'\\end{figure}'.length);
    }else if(image.aligned)return;
    else content=nl+'\\centering'+nl+content+nl;
    children.push(content);
  }
  return subfigureSource(nl,children);
}

function groupEdit(m){
  const pictures=contiguous(m,m.selection);
  const insert=groupSource(m,pictures);
  if(!insert)return;
  const [group]=parse(insert,m).blocks;
  if(group?.pictures?.length!==pictures.length)return;
  const at=pictures[0].from,first=group.pictures[0];
  const op=around(m,[],'subcaption',{anchor:at+first.from,head:at+first.to});
  if(!op)return;
  op.edits.push({from:at,to:pictures.at(-1).to,insert});
  return op;
}

// A group caption can move as a unit only if the last child has no
// caption or label of its own. Keep the exact suffix, including short
// captions. Refuse arbitrary separators, comments or placement directives.
function ungroupSource(m,group){
  const {pictures}=group;
  const last=pictures.at(-1);
  const end='\\end{figure}';
  let tail='';
  if(!group.canSplit){
    const meta=groupTail(m,group);
    if(last.caption||last.subLabel||!meta?.cap||!/^\\begin\{figure\}\s*(?:\\centering\s*)?$/.test(
      m.source.slice(group.from,pictures[0].from)))return;
    if(m.source.slice(last.to,meta.cap.from).includes('%'))return;
    tail=m.source.slice(last.to,meta.end);
  }
  const parts=[];
  for(const child of pictures){
    if(m.source.slice(child.from,child.subWidthTo+1).includes('%'))return;
    const cmd=m.source.slice(child.commandFrom,child.commandTo);
    // Only a full-width inner graphic may inherit the width of the outer
    // subfigure. Absolute sizes already have the correct physical meaning.
    const attrs=parseImageBlock(cmd)?.attrs;
    if(!attrs)return;
    const relative=/\\(?:textwidth|linewidth|columnwidth)\b/;
    const fill=/^(?:1(?:\.0+)?)?\\(?:textwidth|linewidth|columnwidth)$/.test(attrs.width);
    if(relative.test(attrs.height)||relative.test(attrs.totalheight)||!fill&&relative.test(cmd))return;
    const graphic=fill?serializeImage({imageSource:cmd,width:child.width}):cmd;
    if(!graphic)return;
    parts.push('\\begin{figure}'+m.source.slice(child.subWidthTo+1,child.commandFrom)+graphic+
      m.source.slice(child.commandTo,child.subEnd)+(child===last?tail:'')+end);
  }
  return parts.join(m.eol+m.eol);
}

function groupCaptionEdit(m,group,value){
  const tail=groupTail(m,group);
  if(!tail)return;
  const {cap,label,end}=tail,state=groupFields(m,tail);
  let from,to,insert;
  if('label' in value&&state.canLabel){
    if(value.label&&(!limits.label.test(value.label)||value.label!==state.label&&labelTaken(m,value.label)))return;
    if(label&&value.label){
      ({from,to}=label.argRange);insert=value.label;
    }else{
      from=label?.from??cap.to;to=label?.to??from;
      insert=value.label?'\\label{'+value.label+'}':label?m.source.slice(from+'\\label'.length,label.argRange.from-1):'';
    }
  }else if(value.captionEnabled===false){
    if(!state.canRemove)return;
    ({from,to}=cap);insert='';
  }else if(state.caption!=null&&valid(['caption',value.caption])){
    from=cap?.bodyRange.from??end;to=cap?.bodyRange.to??end;
    const text=encodeSpaces(escapeText(value.caption));
    insert=cap?text:'\\caption{'+text+'}'+m.eol;
  }else return;
  return {edits:[{from,to,insert}],next:m.selection};
}

function childEdit(m,node,key,value){
  const [a,b]=bounds(m.selection);
  const group=inside(m.doc,a).block;
  if(!group?.pictures?.includes(node)||node.from!==a||node.to!==b)return;
  if(key==='imageUngroup'){
    const insert=ungroupSource(m,group);
    if(!insert)return;
    const blocks=parse(insert,m).blocks;
    if(blocks.length!==group.pictures.length||!blocks.every(b=>b.type==='image'))return;
    const selected=blocks[group.pictures.indexOf(node)];
    return {edits:[{from:group.from,to:group.to,insert}],
      next:{anchor:group.from+selected.from,head:group.from+selected.to}};
  }
  if(!value)return;
  if(value.group)return groupCaptionEdit(m,group,value.group);
  const state=childState(m,node),nl=m.eol;
  const {subPosition,subLabel,caption}=node;
  let from,to,insert;
  if('width' in value&&measures.test(value.width)&&parseFloat(value.width)>0){
    from=node.subWidthFrom;to=node.subWidthTo;insert=value.width;
  }else if('pos' in value&&/^[ctb]$/.test(value.pos)){
    from=subPosition?.from??node.subWidthFrom-1;
    to=subPosition?.to??from;
    insert=subPosition?value.pos:'['+value.pos+']';
  }else if('label' in value&&caption&&state.canLabel){
    if(value.label!=null&&(!limits.label.test(value.label)||value.label!==state.label&&labelTaken(m,value.label)))return;
    if(subLabel&&value.label){
      from=subLabel.bodyFrom;to=subLabel.bodyTo;insert=value.label;
    }else{
      from=subLabel?.from??caption.to;to=subLabel?.to??from;
      insert=value.label?'\\label{'+value.label+'}':subLabel?m.source.slice(from+'\\label'.length,subLabel.bodyFrom-1):'';
    }
  }else if(caption&&value.captionEnabled===false&&state.canRemove&&state.caption!=null){
    from=caption.from;to=caption.to;insert='';
  }else if(value.captionEnabled&&state.caption!=null&&valid(['caption',value.caption])){
    from=caption?.bodyFrom??node.subEnd;to=caption?.bodyTo??from;
    const text=encodeSpaces(escapeText(value.caption));
    insert=caption?text:'\\caption{'+text+'}'+nl;
  }else return;
  if(m.source.slice(from,to)===insert)return {next:m.selection};
  const next={...m.selection};
  next[next.anchor>next.head?'anchor':'head']+=insert.length-(to-from);
  return {edits:[{from,to,insert}],next};
}

const measures=/^(?:\d+(?:\.\d+)?|\.\d+)(?:\\(?:textwidth|linewidth|columnwidth)|cm|mm|pt|in)$/;
const limits={width:measures,height:measures,wrapWidth:measures,wrapOverhang:/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:cm|mm|pt|in|em|ex)$/,
  origin:/^(?:c|[lr][tb]?|[tb])$/,placement:/^[htbp]$/,align:/^(?:left|center|right)$/,
  wrapLines:/^(?:[1-9]|[1-7]\d|80)$/,wrapSide:/^[rlio]$/,label:/^[\p{L}\p{N}._:+/-]+$/u,
  captionPosition:/^(?:above|below)$/,borderWidth:/^(?:0\.[248]|1)pt$/,borderColor:/^#[\da-f]{6}$/i,background:/^#[\da-f]{6}$/i};
const flags=new Set(['flipH','flipV','border','keepAspect','fixed','figure','wrap','centered','captionEnabled','captionNumbered','clip']);
function valid([key,value]){
  if(flags.has(key))return typeof value==='boolean';
  if(key==='trim')return value===null||Array.isArray(value)&&value.length===4&&value.every(v=>/^\d{1,10}sp$/.test(v));
  if(key==='caption')return typeof value==='string'&&!/[\r\n]/.test(value);
  if(key==='angle'||key==='scale')return value===null||/^-?\d+(?:\.\d+)?$/.test(value)&&
    (key==='angle'?Math.abs(Number(value))<=360:Number(value)>0&&Number(value)<=2);
  return Object.hasOwn(limits,key)&&(value===null||limits[key].test(value));
}

function decorated(command,a){
  let graphic=command;
  if(a.flipH)graphic='\\reflectbox{'+graphic+'}';
  if(a.flipV)graphic='\\scalebox{1}[-1]{'+graphic+'}';
  if(a.border){
    graphic=a.borderColor?'\\fcolorbox[HTML]{'+a.borderColor.slice(1)+'}{FFFFFF}{'+graphic+'}':'\\fbox{'+graphic+'}';
    if(a.borderWidth&&a.borderWidth!=='0.4pt')graphic='{\\setlength{\\fboxrule}{'+a.borderWidth+'}'+graphic+'}';
  }
  return a.background?'\\colorbox[HTML]{'+a.background.slice(1)+'}{'+graphic+'}':graphic;
}

// When converting a float, keep its entire body, including short captions,
// labels and comments. Only known simple wrapper boundaries may change.
function layoutChange(image,next,nl){
  const {attrs,aligned,start}=image;
  let {source}=image,graphic=attrs.imageSource;
  // wrapfig sets the inner linewidth to the wrapper's width. Applying
  // a relative factor to both would shrink the picture a second time.
  const inner=next.wrap&&next.width?.endsWith('\\linewidth')?'\\linewidth':
    attrs.wrap&&attrs.width==='\\linewidth'?attrs.wrapWidth:null;
  if(inner&&inner!==attrs.width){
    const {commandFrom,commandTo}=image;
    const cmd=graphic.slice(commandFrom,commandTo);
    const fit=serializeImage({imageSource:cmd,width:inner});
    if(!fit||fit===cmd)return;
    const framed=graphic.slice(0,commandFrom)+fit+graphic.slice(commandTo);
    source=source.slice(0,start)+framed+source.slice(start+graphic.length);
    graphic=framed;
  }
  let body=graphic;
  if(attrs.figure||attrs.wrap){
    const old=/^\\begin\{(figure|wrapfigure)\}(?:\s*\[[^\]%]*\])?(?:\s*\{[rlioRLIO]\}(?:\[[^\]%]*\])?\{[^{}%]+\})?([\s\S]*)\\end\{\1\}$/.exec(source);
    if(!old||!next.figure&&!next.wrap&&(attrs.captionEnabled||attrs.label))return;
    body=old[2];
    if(!next.figure&&!next.wrap&&body.replace(/\\(?:centering|raggedleft|raggedright)\b/,'').trim()!==graphic)return;
  }else{
    if(aligned&&aligned[2].trim()!==graphic)return;
    const align=declarations[next.align];
    body=nl+(align?align+nl:'')+graphic+nl;
    if(next.captionEnabled)body+='\\caption{}'+nl;
  }
  if(next.wrap)return '\\begin{wrapfigure}{r}{'+(next.width??'0.4\\textwidth')+'}'+body+'\\end{wrapfigure}';
  if(next.figure)return '\\begin{figure}'+(next.placement?'['+next.placement+']':'')+body+'\\end{figure}';
  const env=alignments[next.align];
  return env?'\\begin{'+env+'}'+nl+graphic+nl+'\\end{'+env+'}':graphic;
}

export function editPicture(m,node,key,value){
  if(key==='imageGroup')return groupEdit(m);
  if(key==='imageUngroup'||key==='imageSubfigure')return childEdit(m,node,key,value);
  const image=selected(m,node);
  if(!image||!value)return;
  if(key==='imageSpacing'){
    if(!m.doc.from)return;
    const pre=m.source.slice(0,m.doc.from),before=readImageSpacing(pre);
    const entries=Object.entries(value).filter(([k,v])=>before[k]!==v);
    if(!entries.every(([k,v])=>['textfloatsep','intextsep','floatsep'].includes(k)&&
      /^\d+(?:\.\d+)?pt(?: plus \d+pt minus \d+pt)?$/.test(v)))return;
    const after=writeImageSpacing(pre,value);
    return around(m,minimalChange(pre,after));
  }
  if(key!=='imageEdit')return;
  const {attrs,source,start}=image;
  const patch=Object.fromEntries(Object.entries(value).filter(([,v])=>v!==undefined));
  if(!Object.entries(patch).every(valid))return;
  if(patch.label&&patch.label!==attrs.label&&labelTaken(m,patch.label))return;
  if('caption' in patch){
    if(!attrs.captionEnabled||captionValue(node,attrs.caption)==null)return;
    patch.caption=encodeSpaces(escapeText(patch.caption));
  }
  if(patch.captionEnabled===false){
    if(attrs.label||attrs.captionShort!=null||captionValue(node,attrs.caption)==null)return;
    patch.caption=null;
  }else if(patch.captionEnabled===true){
    patch.caption??='';
    if(attrs.wrap)patch.figure=false;
  }
  if(patch.captionNumbered===false&&(attrs.label||attrs.captionShort!=null))return;
  if(patch.wrap===true)patch.figure=false;
  if(patch.wrap===false)patch.figure=true;
  if(patch.figure)patch.wrap=false;
  const next={...attrs,...patch};
  const cmd=m.source.slice(node.commandFrom,node.commandTo);
  let insert,pkg;
  if(['flipH','flipV','border','borderWidth','borderColor','background'].some(k=>k in patch)){
    // Only replace a complete known wrapper chain. An authored colour
    // model, unusual nesting, or extra options must not be normalised.
    if(decorated(cmd,attrs)!==attrs.imageSource)return;
    const wrapped=decorated(cmd,next);
    insert=source.slice(0,start)+wrapped+source.slice(start+attrs.imageSource.length);
    if(next.background||next.border&&next.borderColor)pkg='xcolor';
  }else if(['width','height','scale','angle','origin','keepAspect','trim'].some(k=>k in patch)){
    // A full-width inner graphic displays the outer width in the panel.
    // Write that width back to the wrapper even when shrinking it.
    if(node.wrapWidth&&patch.width?.endsWith('\\linewidth')){
      if(attrs.width==='\\linewidth'||attrs.width===attrs.wrapWidth&&!attrs.width?.endsWith('\\linewidth'))
        patch.wrapWidth??=patch.width;
      if(patch.width===patch.wrapWidth)patch.width='\\linewidth';
    }
    const graphic=serializeImage({imageSource:cmd,...patch});
    if(!graphic)return;
    insert=source.slice(0,node.commandFrom-node.from)+graphic+source.slice(node.commandTo-node.from);
    if(node.wrapWidth&&patch.wrapWidth){
      const {from,to}=node.wrapWidth;
      insert=insert.slice(0,from-node.from)+patch.wrapWidth+insert.slice(to-node.from);
    }
  }else{
    if(!m.doc.blocks.includes(node)||node.container)return;
    if(Boolean(next.figure)!==Boolean(attrs.figure)||Boolean(next.wrap)!==Boolean(attrs.wrap)||
        !attrs.figure&&!attrs.wrap&&'align' in patch){
      insert=layoutChange(image,next,m.eol);
      if(next.wrap)pkg='wrapfig';
    }else if(attrs.figure||attrs.wrap){
      if(next.fixed)next.placement='H';
      // The shared metadata patcher can leave a graphic untouched only
      // when it knows how to rewrite every nested graphic wrapper. Limit
      // it to the command, then restore the exact verified expression.
      if(attrs.imageSource!==cmd){
        const bare=source.slice(0,start)+cmd+source.slice(start+attrs.imageSource.length);
        const meta=parseImageBlock(bare)?.attrs;
        if(!meta)return;
        const changed=serializeSourceFigure({...meta,...patch,placement:next.placement});
        const [obj]=changed?parse(changed,m).blocks:[];
        if(obj?.type!=='image'||changed.slice(obj.commandFrom,obj.commandTo)!==cmd)return;
        insert=changed.slice(0,obj.commandFrom)+attrs.imageSource+changed.slice(obj.commandTo);
      }else insert=serializeSourceFigure(next);
      if(patch.fixed)pkg='float';
      else if(patch.captionNumbered===false)pkg='caption';
    }
  }
  if(!insert)return;
  if(source===insert)return {next:m.selection};
  // Reject changes that would lose the paper object on the next parse.
  const blocks=parse(insert,m).blocks;
  if(blocks.length!==1||blocks[0].type!=='image'||blocks[0].path!==node.path)return;
  const op=around(m,[],pkg);
  if(!op)return;
  op.edits.push(...minimalChange(source,insert,node.from));
  op.next[m.selection.anchor>m.selection.head?'anchor':'head']+=insert.length-source.length;
  return op;
}
