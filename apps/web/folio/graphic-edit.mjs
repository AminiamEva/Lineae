import {documentOpening} from '../latex/source-structure.mjs';
import {readImageSpacing,writeImageSpacing,IMAGE_SPACING_DEFAULTS,imageBoxGeometry,wrapEnvironmentParts,imageWidthPattern,parseGraphicsOptions,serializeGraphicsCommand} from '../latex/images.mjs';

function wrapInfo(source,node){
  if(!source.startsWith('\\begin{wrapfigure}',node.from))return;
  return wrapEnvironmentParts(source.slice(node.from,node.to));
}

// Wrap arguments and graphicx options have distinct source owners. Keep
// the optional argument brackets and trivia intact when changing values.
function wrapEdit(wrap,key,value){
  if(!wrap)return;
  const r=wrap.ranges;
  switch(key){
    case 'wrapSide':
      if(typeof value!=='string'||!/^[rlio]$/.test(value))return;
      return {...r.position,insert:/[A-Z]/.test(wrap.position)?value.toUpperCase():value};
    case 'wrapWidth':
      if(typeof value!=='string'||!imageWidthPattern.test(value)||!(parseFloat(value)>0))return;
      return {...r.width,insert:value};
    case 'wrapLines':case 'wrapOverhang':{
      const lines=key==='wrapLines',name=lines?'lines':'overhang';
      if(value===null)return r[name+'Full']?{...r[name+'Full'],insert:''}:null;
      if(typeof value!=='string'||!(lines?/^[1-9]\d{0,3}$/:/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:pt|cm|mm|in|em|ex)$/).test(value))return;
      if(r[name])return {...r[name],insert:value};
      const at=(lines?r.position:r.width).from-1;
      return {from:at,to:at,insert:'['+value+']'};
    }
  }
}

function floatValues(source,node){
  const {float,labels=[],placement,caption}=node;
  const figure=float==='figure'||float==='figure*';
  const spec=placement?source.slice(placement.from,placement.to):null;
  const token=labels.length===1?labels[0]:null;
  const label=token?source.slice(token.bodyFrom,token.bodyTo):null;
  const canLabel=!!caption&&labels.length<=1&&(!token||token.from>=caption.to&&/^[\p{L}\p{N}._:+/-]*$/u.test(label))&&
    !source.slice(caption.from,caption.to).includes('\\label');
  const wrapped=float==='wrapfigure';
  const simple=!float&&(!node.container||node.container==='center');
  const movable=!!caption&&!labels.length&&!source.slice(caption.from,caption.to).includes('\\label');
  return {figure,centered:!!node.centered,align:node.align??'',
    canFloat:!wrapped&&!caption&&!labels.length&&(simple||float==='figure'),
    canWrap:!caption&&!labels.length&&(simple||wrapped),
    canAlign:figure||wrapped,
    canToggleCaption:!labels.length&&(!caption||movable)&&(figure||wrapped||simple),
    canMoveCaption:movable,captionNumbered:!caption||!source.startsWith('\\caption*',caption.from),
    canPlace:figure&&(!placement||/^[htbp!H]*$/.test(spec)),
    fixed:spec==='H',placement:spec,canLabel,label,captionEnabled:!!caption,
    captionPosition:caption?.from<node.commandFrom?'above':'below'};
}

function floatEdit(m,node,patch){
  const state=floatValues(m.source,node);
  if('label' in patch){
    const label=patch.label;
    if(!state.canLabel||Object.keys(patch).length!==1||
        label!==null&&(typeof label!=='string'||!/^[\p{L}\p{N}._:+/-]+$/u.test(label)))return;
    const current=node.labels[0];
    if(current){
      if(label==null)return {from:current.from,to:current.to,insert:''};
      return {from:current.bodyFrom,to:current.bodyTo,insert:label};
    }
    if(label)return {from:node.caption.to,to:node.caption.to,insert:'\\label{'+label+'}'};
    return;
  }
  if(!state.canPlace||!Object.keys(patch).every(k=>['placement','fixed'].includes(k))||
     typeof patch.fixed!=='boolean'||!Object.hasOwn(patch,'placement')||
     patch.placement!==null&&(!['h','t','b','p'].includes(patch.placement)||patch.fixed))return;
  const next=patch.fixed?'H':patch.placement;
  const from=node.placement?node.placement.from-1:node.from+8+node.float.length;
  return {from,to:node.placement?node.placement.to+1:from,insert:next?'['+next+']':''};
}

// Patch the enclosing environment independently from the graphicx
// command. Never regenerate a drawing, its options or its asset pathname.
function containerEdit(m,node,changes){
  const s=m.source,nl=m.eol,attrs=floatValues(s,node);
  const from=node.imageFrom??node.from,to=node.imageTo??node.to;
  const edits=[];
  const edit=(from,to,insert)=>edits.push({from,to,insert});
  const cap=node.caption;
  const after=node.float?node.to-('\\end{'+node.float+'}').length:to;
  if('captionPosition' in changes||'captionNumbered' in changes){
    if(!attrs.canMoveCaption)return;
    if('captionNumbered' in changes){
      const on=changes.captionNumbered;
      if(typeof on!=='boolean'||on===attrs.captionNumbered)return;
      const at=cap.from+'\\caption'.length;
      edit(at,at+(on?1:0),on?'':'*');
    }else{
      const side=changes.captionPosition;
      if(!['above','below'].includes(side)||side===attrs.captionPosition)return;
      const text=s.slice(cap.from,cap.to);
      edit(cap.from,cap.to,'');
      if(side==='above')edit(from,from,text+nl);
      else edit(after,after,nl+text+nl);
    }
  }else if('captionEnabled' in changes){
    const on=changes.captionEnabled;
    if(!attrs.canToggleCaption||typeof on!=='boolean'||on===!!cap)return;
    if(!on)edit(cap.from,cap.to,'');
    else if(node.float)edit(after,after,nl+'\\caption{}'+nl);
    else return containerEdit(m,node,{figure:true,addCaption:true});
  }else if('wrap' in changes||'figure' in changes){
    const wrapping='wrap' in changes;
    const on=wrapping?changes.wrap:changes.figure;
    if(typeof on!=='boolean'||(wrapping?!attrs.canWrap:!attrs.canFloat)||
       on===(wrapping?node.float==='wrapfigure':attrs.figure))return;
    const old=node.container;
    let start=node.from,end=node.to;
    if(old){
      const prefix='\\begin{'+old+'}',suffix='\\end{'+old+'}';
      if(!s.startsWith(prefix,start)||!s.startsWith(suffix,end-suffix.length))return;
      start+=prefix.length;
      end-=suffix.length;
      if(old==='wrapfigure'){
        const wrap=wrapInfo(s,node);
        if(!wrap)return;
        start=node.from+wrap.bodyFrom;
      }else if(node.placement)start=node.placement.to+1;
      if(start>from||end<to||s.slice(node.from,start).includes('%'))return;
    }
    const name=on?(wrapping?'wrapfigure':'figure'):'center';
    const width=node.width&&imageWidthPattern.test(node.width)?node.width:'0.48\\textwidth';
    const args=on?(wrapping?'{r}{'+width+'}':'[tbp]'):'';
    const prefix='\\begin{'+name+'}'+args+(on&&!node.alignment?nl+'\\centering':'')+(old?'':nl);
    edit(node.from,start,prefix);
    edit(end,node.to,(changes.addCaption?nl+'\\caption{}':'')+(old?'':nl)+'\\end{'+name+'}');
    if(!on&&node.alignment)edit(node.alignment.from,node.alignment.to,'');
  }else if(attrs.canAlign){
    const align='align' in changes?changes.align:changes.centered?'center':null;
    if(![null,'center','left','right'].includes(align))return;
    const token=node.alignment;
    const cmd=({center:'\\centering',left:'\\raggedright',right:'\\raggedleft'})[align]??'';
    if(!token&&!cmd||token&&cmd==='\\'+token.name)return;
    if(token)edit(token.from,token.to,cmd);
    else edit(from,from,cmd+nl);
  }else return;
  const delta=edits.reduce((n,e)=>n+e.insert.length-e.to+e.from,0);
  return {edits,next:{anchor:node.from,head:node.to+delta}};
}

// Reuse Lineae's token-aware graphicx writer. A figure may contain a
// caption, a label and comments outside the command; none are regenerated.
export function graphicEdit(m,node,changes){
  if(node?.type!=='image'||!changes||typeof changes!=='object')return;
  const {commandFrom:from,commandTo:to}=node;
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<node.from||to>node.to)return;
  if(node.tikzSource&&'width' in changes){
    const {width}=changes;
    const original=m.source.slice(from,to);
    if(original!==node.tikzSource||!imageWidthPattern.test(width)||!(parseFloat(width)>0)||
      Object.keys(changes).some(k=>k!=='width'&&!(k==='height'&&changes.height===null)))return;
    const insert=node.width?original.replace(/^(\\resizebox\s*\{\s*)[^{}]*?(\s*\})/,
      (_,start,end)=>start+width+end):'\\resizebox{'+width+'}{!}{'+original+'}';
    if(original===insert)return;
    return {edits:[{from,to,insert}],next:{anchor:node.from,head:node.to+insert.length-original.length}};
  }
  const entries=Object.entries(changes);
  if(entries.some(([key])=>['align','centered','captionEnabled','captionNumbered','captionPosition','figure','wrap'].includes(key)))
    return containerEdit(m,node,changes);
  if(!entries.length)return;
  const edits=[],options={};
  if('flipH' in changes||'flipV' in changes){
    const [[key,value]]=entries;
    if(entries.length!==1||node.tikzSource||typeof value!=='boolean')return;
    const flip=node.flips?.find(f=>f.key===key);
    if(!!flip===value)return;
    if(flip){
      edits.push({from:flip.from,to:flip.bodyFrom,insert:''},{from:flip.to-1,to:flip.to,insert:''});
    }else{
      const prefix=key==='flipH'?'\\reflectbox{':'\\scalebox{1}[-1]{';
      edits.push({from,to:from,insert:prefix},{from:to,to,insert:'}'});
    }
    const delta=edits.reduce((sum,e)=>sum+e.insert.length-e.to+e.from,0);
    return {edits,next:{anchor:node.from,head:node.to+delta}};
  }
  if(entries.some(([key])=>['label','placement','fixed'].includes(key))){
    const op=floatEdit(m,node,changes);
    if(!op||m.source.slice(op.from,op.to)===op.insert)return;
    edits.push(op);
  }
  for(const [key,value] of entries){
    if(['label','placement','fixed'].includes(key))continue;
    if(key.startsWith('wrap')){
      const op=wrapEdit(wrapInfo(m.source,node),key,value);
      if(op===undefined)return;
      if(op)edits.push({from:node.from+op.from,to:node.from+op.to,insert:op.insert});
      continue;
    }
    switch(key){
      case 'width':case 'height':
        if(value!==null&&(typeof value!=='string'||!imageWidthPattern.test(value)||
           Number.parseFloat(value)<=0))return;
        break;
      case 'trim':
        if(entries.length!==1||!graphicValues(m.source,node).canCrop||!Array.isArray(value)||value.length!==4||
          !value.every(v=>typeof v==='string'&&/^\d{1,7}\.\d{3}bp$/.test(v)))return;
        options.clip=true;
        break;
      case 'angle':
        if(value!==null&&(typeof value!=='string'||!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||Math.abs(+value)>360))return;
        break;
      case 'origin':
        if(!['c','l','r','t','b','lt','lb','rt','rb'].includes(value))return;
        break;
      case 'scale':
        if(value!==null&&(!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)||!(+value>0&&+value<=2)))return;
        break;
      case 'keepAspect':if(typeof value!=='boolean')return;break;
      default:return;
    }
    options[key]=value;
  }
  if(Object.keys(options).length){
    if(node.tikzSource)return;
    const command=m.source.slice(from,to);
    const insert=serializeGraphicsCommand(command,options);
    if(!insert)return;
    if(insert!==command)edits.push({from,to,insert});
  }
  if(!edits.length)return;
  const end=edits.reduce((n,e)=>n+e.insert.length-(e.to-e.from),node.to);
  return {edits,next:{anchor:node.from,head:end}};
}

export function graphicReplace(m,node,path){
  if(node?.type!=='image'||node.tikzSource||typeof path!=='string'||!path||/[\\{}\r\n%]/.test(path))return;
  const {commandFrom:from,commandTo:to}=node;
  if(!Number.isInteger(from)||!Number.isInteger(to)||from<node.from||to>node.to)return;
  const command=m.source.slice(from,to),insert=serializeGraphicsCommand(command,{path});
  if(!insert)return;
  const end=node.to+insert.length-(to-from);
  return {edits:[{from,to,insert}],next:{anchor:node.from,head:end}};
}

// The selection is in source coordinates. It remains valid while a new
// page is in flight. Never recover an image by filename alone.
export function selectedGraphic(m,block){
  const {anchor,head}=m.selection;
  if(block?.type!=='image'||Math.min(anchor,head)!==block.from||Math.max(anchor,head)!==block.to)return;
  return block;
}

export function graphicValues(source,node){
  if(node.tikzSource)return {path:'',tikzSource:node.tikzSource,width:node.width,keepAspect:true,...floatValues(source,node)};
  const {optionsFrom:a,optionsTo:b}=node;
  const {width,height,scale,keepAspect,origin,angle,trim,clip,viewport,bb}=parseGraphicsOptions(a==null?'':source.slice(a,b));
  const wrap=wrapInfo(source,node);
  const canCrop=!viewport&&!bb&&(!trim||clip&&trim.length===4&&trim.every(v=>/^\d*\.?\d+(?:bp|pt|cm|mm|in)$/.test(v)));
  return {path:node.path,width,height,scale,keepAspect,origin,angle,raster:true,canCrop:!!canCrop,trim,
    flipH:!!node.flips?.some(f=>f.key==='flipH'),flipV:!!node.flips?.some(f=>f.key==='flipV'),...floatValues(source,node),...(wrap?{wrap:true,wrapSide:wrap.position.toLowerCase(),
    wrapWidth:wrap.width,wrapOverhang:wrap.overhang,wrapLines:wrap.lines}:{})};
}

// Compare two option sets against one intrinsic size. Anchor the resulting
// ratio to the clean rtex rectangle so repeated ribbon edits cannot drift.
export function graphicPreview(before,oldNode,source,node,raster,{natural,available}){
  if(!(natural?.width>0&&natural.height>0&&available>0))return;
  const context={textwidth:available,linewidth:available,columnwidth:available};
  function measure(text,block){
    const raw=block.optionsFrom==null?'':text.slice(block.optionsFrom,block.optionsTo);
    const attrs=parseGraphicsOptions(raw);
    if(attrs.graphicsOptions.some(o=>!['width','height','scale','keepaspectratio'].includes(o.key)))return;
    const box=imageBoxGeometry(attrs,natural,context);
    if(box.complete&&box.width>0&&box.height>0)return box;
  }
  const old=measure(before,oldNode),next=measure(source,node);
  if(!old||!next)return;
  const width=raster.width*next.width/old.width,height=raster.height*next.height/old.height;
  if(![width,height].every(value=>Number.isFinite(value)&&value>0))return;
  const wrap=wrapInfo(source,node);
  const anchor=wrap?(wrap.position.toLowerCase()==='l'?0:1):node.align==='right'?1:node.centered?.5:0;
  return {x:raster.x+(raster.width-width)*anchor,y:raster.y,width,height};
}

// Scope the existing serializer to the active manuscript's preamble.
// Leave a hand-edited marker block alone if it contains unrelated lines.
export function graphicSpacing(m){
  const pre=m.source.slice(0,m.doc.from);
  if(!pre||documentOpening(pre)<0)return;
  const keys=Object.keys(IMAGE_SPACING_DEFAULTS),values=readImageSpacing(pre);
  if(pre.includes('% lineae:image-spacing:')){
    const lines=pre.split(/\r\n?|\n/);
    const start=lines.indexOf('% lineae:image-spacing:start');
    if(start<0||lines.filter(l=>l.includes('% lineae:image-spacing:')).length!==2||
      lines[start+keys.length+1]!=='% lineae:image-spacing:end'||
      !keys.every((k,i)=>lines[start+i+1]==='\\setlength{\\'+k+'}{'+values[k]+'}'))return;
  }
  return values;
}

export function changeGraphicSpacing(m,spacing){
  const prior=graphicSpacing(m);
  if(!prior||!spacing||typeof spacing!=='object')return;
  const changes={};
  for(const [k,v] of Object.entries(spacing)){
    if(!Object.hasOwn(prior,k))return;
    if(v===prior[k])continue;
    if(k==='columnsep'||typeof v!=='string'||(v!==IMAGE_SPACING_DEFAULTS[k]&&
      (!/^\d*\.?\d+pt$/.test(v)||parseFloat(v)>16383)))return;
    changes[k]=v;
  }
  if(!Object.keys(changes).length)return;
  const before=m.source.slice(0,m.doc.from),insert=writeImageSpacing(before,changes);
  const delta=insert.length-before.length;
  return {edits:[{from:0,to:before.length,insert}],
    next:{anchor:m.selection.anchor+delta,head:m.selection.head+delta}};
}
