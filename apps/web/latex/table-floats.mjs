import {sourceStructure,literalEnvironmentClose} from './source-structure.mjs';
import {tableStyleParts,serializeTableStyle} from './table-styles.mjs';
import {captionCommandAt, labelCommandAt, captionSource, labelSource} from './caption-model.mjs';
import {algorithm2eOptionProfile} from './algorithm2e-profile.mjs';

function skipTrivia(source,index) {
  const trivia=/(?:\s+|%[^\r\n]*(?:\r\n|\r|\n|$))*/y;
  trivia.lastIndex=index;trivia.exec(source);return trivia.lastIndex;
}

// Optional arguments allow brackets protected by braces; escapes and comments
// cannot close either kind of argument. Values are slices of the original text.
function argument(source,start,open='{',close='}') {
  if(source[start]!==open)return null;
  let depth=1,braces=0;
  for(let index=start+1;index<source.length;index++) {
    const char=source[index];
    if(char==='\\'){index++;continue;}
    if(char==='%') {
      while(index<source.length && source[index]!=='\r' && source[index]!=='\n')index++;
      continue;
    }
    if(open==='[') {
      if(char==='{'){braces++;continue;}
      if(char==='}'){if(!braces)return null;braces--;continue;}
      if(braces)continue;
    }
    if(char===open)depth++;
    else if(char===close && --depth===0)return {value:source.slice(start+1,index),end:index+1};
  }
  return null;
}

const FLOAT_NAME=/^[A-Za-z@][A-Za-z0-9@*._-]*$/;
const BUILTIN_FLOAT_EXTENSIONS={figure:'lof',table:'lot'};
// rotating.sty declares these as ordinary figure/table floats whose shipped
// box is turned 90 degrees. Counters and LOF/LOT stay the built-in ones.
const SIDEWAYS_FLOAT_TYPES=new Map([['sidewaysfigure','figure'],['sidewaystable','table']]);
// sidecap's SCtable/SCtable* keep the table counter and LOT entry even though
// the caption is a minipage beside the object rather than above/below it.
const SIDECAP_FLOAT_TYPES=new Map([['SCtable','table'],['SCtable*','table']]);
const FLOAT_STYLES=new Set(['plain','plaintop','ruled','boxed']);

function literal(value) {
  return value===null || value===undefined || !/[\\#]/.test(String(value));
}

function capitalize(value) {
  return value ? value[0].toUpperCase()+value.slice(1) : value;
}

function optionEntries(raw) {
  const entries=[];
  let depth=0,start=0;
  const push=end=>{
    const text=String(raw).slice(start,end).trim();
    if(!text)return;
    const equal=text.indexOf('=');
    entries.push(equal<0?{key:text,value:null}
      :{key:text.slice(0,equal).trim(),value:text.slice(equal+1).trim()});
  };
  for(let index=0;index<raw.length;index++){
    const char=raw[index];
    if(char==='\\'){index++;continue;}
    if(char==='{')depth++;
    else if(char==='}')depth=Math.max(0,depth-1);
    else if(char===','&&!depth){push(index);start=index+1;}
  }
  push(raw.length);
  return entries;
}

function floatTypeEntry(types,name) {
  if(!types)return null;
  if(types instanceof Map)return types.get(name)??null;
  if(types instanceof Set)return types.has(name)?{name}:null;
  return typeof types==='object'?types[name]??null:null;
}

function knowsFloatType(types,name) {
  return name==='figure'||name==='table'||Boolean(floatTypeEntry(types,name));
}

// Declarations are read literally and in source order. float.sty's
// \newfloat/\restylefloat/\floatplacement apply the style and placement that
// are current at that point; newfloat.sty's \DeclareFloatingEnvironment has
// its own defaults. Declarations using macros stay opaque, so their
// environments remain Raw instead of acquiring a guessed counter or list.
export function floatTypeConfiguration(preamble='',{chapters=false}={}) {
  const source=String(preamble??'');
  const types=new Map(),diagnostics=[],packages=[];
  let currentStyle='plain',skipUntil=0;
  const definedStyles=new Set(FLOAT_STYLES);
  for(const match of source.matchAll(/\\(?:newcommand\*?|providecommand\*?|def)\s*\{?\s*\\fs@([A-Za-z@]+)/g))
    definedStyles.add(match[1]);
  const ensure=name=>{
    let entry=types.get(name);
    if(!entry) {
      entry={name,counter:name,extension:null,placement:null,within:null,style:null,
        captionIntegration:null,declaration:null,provider:null,order:types.size,opaque:false};
      types.set(name,entry);
    }
    return entry;
  };
  const applyAlgorithmPackage=(pkg,optionRaw)=>{
    if(pkg!=='algorithm'&&pkg!=='algorithm2e')return;
    const options=optionEntries(optionRaw??'').map(entry=>
      String(entry.value===null?entry.key:entry.key+'='+entry.value).trim()).filter(Boolean);
    const entry=ensure('algorithm');
    entry.captionIntegration='float';
    entry.provider=pkg;
    entry.placement='htbp';
    entry.counter=pkg==='algorithm2e'?'algocf':'algorithm';
    entry.extension='loa';
    entry.opaque=false;
    if(pkg==='algorithm'){
      let style='ruled',within=null,displayName='Algorithm';
      for(const option of options){
        if(['plain','ruled','boxed'].includes(option))style=option;
        else if(['part','chapter','section','subsection','subsubsection'].includes(option))within=option;
        else if(option==='nothing')within=null;
        else if(option)displayName=option;
      }
      entry.declaration='algorithm';
      entry.style=style;
      entry.within=within;
      entry.displayName=displayName;
      entry.listName='List of '+displayName+'s';
      entry.options=options;
    }else{
      const profile=algorithm2eOptionProfile(options);
      entry.declaration='algorithm2e';
      entry.style=profile.style;
      entry.within=profile.within;
      entry.displayName='Algorithm';
      entry.listName='List of Algorithms';
      entry.options=options;
      entry.algorithm2e=profile;
      entry.opaque=!profile.supported;
    }
  };
  const braced=(at)=>argument(source,skipTrivia(source,at));
  const bracketed=(at)=>argument(source,skipTrivia(source,at),'[',']');
  for(const token of sourceStructure(source)) {
    if(token.index<skipUntil)continue;
    if(token.topLevel&&token.kind==='begin'&&/^\\begin\{document\}/.test(token.value))break;
    if(token.kind!=='command')continue;
    const name=token.value,after=token.index+token.value.length;
    if(name==='\\usepackage'||name==='\\RequirePackage') {
      const options=bracketed(after);
      const list=braced(options?options.end:after);
      if(list) {
        for(const item of list.value.split(',')) {
          const pkg=item.trim();
          if(pkg){
            packages.push(pkg);
            applyAlgorithmPackage(pkg,options?.value??'');
          }
        }
        skipUntil=list.end;
      }
      continue;
    }
    if(name==='\\floatstyle') {
      const style=braced(after);
      if(!style)continue;
      skipUntil=style.end;
      const value=style.value.trim();
      if(definedStyles.has(value))currentStyle=value;
      else diagnostics.push('unknown-float-style:'+value);
      continue;
    }
    if(name==='\\restylefloat') {
      let cursor=skipTrivia(source,after),starred=false;
      if(source[cursor]==='*'){starred=true;cursor++;}
      const type=braced(cursor);
      if(!type)continue;
      skipUntil=type.end;
      const value=type.value.trim();
      if(!FLOAT_NAME.test(value))continue;
      const entry=ensure(value);
      entry.style=currentStyle;
      entry.captionIntegration=starred?'kernel':'float';
      continue;
    }
    if(name==='\\floatplacement') {
      const type=braced(after);
      const placement=type&&braced(type.end);
      if(type&&placement) {
        skipUntil=placement.end;
        const value=type.value.trim();
        if(!FLOAT_NAME.test(value))continue;
        ensure(value).placement=placement.value.trim()||null;
      }
      continue;
    }
    if(name==='\\floatname') {
      const type=braced(after);
      const title=type&&braced(type.end);
      if(type&&title) {
        skipUntil=title.end;
        const value=type.value.trim();
        if(!FLOAT_NAME.test(value))continue;
        ensure(value).displayName=title.value;
      }
      continue;
    }
    if(name==='\\newfloat') {
      const leading=bracketed(after);
      const first=braced(leading?leading.end:after);
      const second=first&&braced(first.end);
      const third=second&&braced(second.end);
      if(!third){skipUntil=Math.max(skipUntil,third?.end??second?.end??first?.end??after);continue;}
      const value=first.value.trim();
      const signature=leading?'memoir':'float';
      let endAt=third.end;
      if(!FLOAT_NAME.test(value)){skipUntil=endAt;continue;}
      const entry=ensure(value);
      entry.declaration='newfloat';
      entry.counter=value;
      entry.provider=signature==='memoir'?'memoir':'float';
      entry.style=currentStyle;
      entry.captionIntegration=signature==='float'?'float':'memoir';
      if(signature==='memoir') {
        entry.within=leading.value.trim()||null;
        entry.extension=second.value.trim()||null;
        entry.placement=entry.placement??null;
        entry.captionTitle=third.value;
        if(!literal(leading.value)||!literal(second.value)||!literal(third.value))entry.opaque=true;
      } else {
        const within=bracketed(third.end);
        if(within){endAt=within.end;entry.within=within.value.trim()||null;}
        entry.placement=second.value.trim()||null;
        entry.extension=third.value.trim()||null;
        if(!literal(second.value)||!literal(third.value)||(within&&!literal(within.value)))entry.opaque=true;
      }
      skipUntil=endAt;
      continue;
    }
    if(name==='\\DeclareFloatingEnvironment') {
      const options=bracketed(after);
      const env=braced(options?options.end:after);
      if(!env)continue;
      let cursor=env.end;
      const displayName=bracketed(cursor);
      if(displayName)cursor=displayName.end;
      const listName=bracketed(cursor);
      if(listName)cursor=listName.end;
      skipUntil=cursor;
      const value=env.value.trim();
      if(!FLOAT_NAME.test(value))continue;
      const entry=ensure(value);
      entry.declaration='DeclareFloatingEnvironment';
      entry.counter=value;
      entry.provider='newfloat';
      entry.captionIntegration='newfloat';
      const values={};
      let opaque=Boolean(options&&!literal(options.value));
      for(const option of optionEntries(options?.value??'')) {
        values[option.key]=option.value;
        if(!literal(option.key)||!literal(option.value))opaque=true;
      }
      if(displayName&&!literal(displayName.value))opaque=true;
      if(listName&&!literal(listName.value))opaque=true;
      if(opaque){entry.opaque=true;continue;}
      entry.placement=values.placement??entry.placement??'tbp';
      entry.extension=values.fileext??entry.extension??('lo'+value);
      const within=Object.hasOwn(values,'without')?null:values.within??entry.within??(chapters?'chapter':null);
      entry.within=within==='none'?null:within;
      entry.displayName=values.name??displayName?.value??entry.displayName??capitalize(value);
      entry.listName=values.listname??listName?.value??entry.listName??null;
      continue;
    }
  }
  return {types,diagnostics,packages};
}

// A shared description of the outer float for figure, table and declared
// custom types. It records placement, counter/list metadata, caption position
// and source spans; parsers add their own object (tabular, image) handling.
export function floatDescriptor(source,{types=null,sideways=false}={}) {
  const opening=/^\s*\\begin\{([A-Za-z@][A-Za-z0-9@*._-]*)\}/.exec(source);
  if(!opening)return null;
  const environment=opening[1];
  const starred=environment.endsWith('*');
  const rawType=starred?environment.slice(0,-1):environment;
  const sidewaysFloat=SIDEWAYS_FLOAT_TYPES.has(rawType);
  if(sidewaysFloat&&!sideways)return null;
  const sidecapFloat=SIDECAP_FLOAT_TYPES.has(environment);
  const type=SIDECAP_FLOAT_TYPES.get(environment)??SIDEWAYS_FLOAT_TYPES.get(rawType)??rawType;
  const entry=floatTypeEntry(types,type);
  if(!knowsFloatType(types,type)||entry?.opaque)return null;
  const tokens=Array.from(sourceStructure(source));
  if(tokens.some(token=>token.kind==='invalid'))return null;
  const begin='\\begin{'+environment+'}';
  const end='\\end{'+environment+'}';
  let depth=0,closing;
  for(const token of tokens) {
    if(token.kind==='begin'&&token.value===begin)depth++;
    if(token.kind==='end'&&token.value===end&&--depth===0){closing=token;break;}
  }
  if(!closing&&(environment==='algorithm'||environment==='algorithm*')){
    const literal=literalEnvironmentClose(source,environment,opening[0].length);
    if(literal&&!literal.unbounded)closing={index:literal.index,end:literal.end};
  }
  if(!closing||source.slice(closing.end).trim())return null;
  let bodyStart=opening[0].length,placement=null,placementFrom=null,placementTo=null;
  let sidecapRelWidth=null,sidecapRelWidthFrom=null,sidecapRelWidthTo=null;
  let optionStart=skipTrivia(source,bodyStart);
  if(sidecapFloat&&source[optionStart]==='[') {
    const option=argument(source,optionStart,'[',']');
    if(!option||option.end>closing.index)return null;
    sidecapRelWidth=option.value;sidecapRelWidthFrom=optionStart;sidecapRelWidthTo=option.end;
    bodyStart=option.end;optionStart=skipTrivia(source,bodyStart);
  }
  if(source[optionStart]==='[') {
    const option=argument(source,optionStart,'[',']');
    if(!option||option.end>closing.index)return null;
    placement=option.value;placementFrom=optionStart;placementTo=option.end;bodyStart=option.end;
  }
  const body=source.slice(bodyStart,closing.index);
  // A declared float's placement is its default when the instance writes no
  // optional argument. Keep the authored argument and the declared default
  // separate so re-export never injects an argument the author omitted.
  const defaultPlacement=entry?.placement??null;
  const effectivePlacement=placement??defaultPlacement;
  const algorithmTop=type==='algorithm'&&['ruled','plaintop','algoruled','tworuled','boxruled'].includes(entry?.style);
  const result={source,environment,type,starred,sideways:sidewaysFloat,floatStarred:starred,placement,placementFrom,placementTo,
    defaultPlacement,
    sidecap:sidecapFloat,sidecapEnvironment:sidecapFloat?environment:null,sidecapRelWidth,sidecapRelWidthFrom,sidecapRelWidthTo,
    sidecapVpos:sidecapFloat?'t':null,
    open:source.slice(0,bodyStart),body,close:source.slice(closing.index),
    openRange:{from:0,to:bodyStart},bodyRange:{from:bodyStart,to:closing.index},
    closeRange:{from:closing.index,to:closing.end},
    counter:entry?.counter??type,
    listExtension:entry?.extension??BUILTIN_FLOAT_EXTENSIONS[type]??null,
    fixed:effectivePlacement!=null&&effectivePlacement.includes('H'),
    deferred:!(effectivePlacement!=null&&effectivePlacement.includes('H')),
    captionPosition:algorithmTop?'above':'below',caption:null,shortCaption:null,captionStarred:false,
    captionCommand:null,captionRange:null,captionBodyRange:null,
    captionShortRange:null,label:null,labelRange:null};
  for(const token of sourceStructure(body)) {
    if(!token.topLevel)continue;
    if(token.value==='\\label') {
      const parsed=labelCommandAt(body,token.index);
      if(!parsed)return null;
      if(result.labelRange===null) {
        result.label=parsed.value;
        result.labelRange={from:bodyStart+parsed.argRange.from,to:bodyStart+parsed.argRange.to};
      }
      continue;
    }
    if(token.value!=='\\caption'&&token.value!=='\\topcaption')continue;
    const parsed=captionCommandAt(body,token.index);
    if(!parsed)return null;
    if(result.captionRange===null) {
      result.caption=parsed.body;
      result.shortCaption=parsed.short??null;
      result.captionStarred=!parsed.numbered;
      result.captionCommand=parsed.command;
      if(type!=='algorithm')result.captionPosition=parsed.topcaption?'above':'below';
      result.captionRange={from:bodyStart+token.index,to:bodyStart+parsed.to};
      result.captionBodyRange={from:bodyStart+parsed.bodyRange.from,to:bodyStart+parsed.bodyRange.to};
      result.captionShortRange=parsed.shortRange
        ?{from:bodyStart+parsed.shortRange.from,to:bodyStart+parsed.shortRange.to}:null;
    }
  }
  return result;
}

function environmentBounds(source,start,name){
  let depth=0;
  for(const token of sourceStructure(source.slice(start))){
    if(token.kind==='begin'&&token.value==='\\begin{'+name+'}')depth++;
    if(token.kind==='end'&&token.value==='\\end{'+name+'}'&&!--depth)
      return {start:start+token.index,end:start+token.end};
  }
  return null;
}

function shiftRange(range,offset){
  return range?{from:range.from+offset,to:range.to+offset}:null;
}

// threeparttable binds the caption, one measured table body and the tablenotes
// list to the body width. This parser records their exact child spans; it does
// not try to convert a body that is not one of the documented environments.
function parseThreeparttableAt(source){
  const opening=/^\s*\\begin\{threeparttable\}/.exec(source);
  if(!opening)return null;
  const beginIndex=opening[0].lastIndexOf('\\begin{threeparttable}');
  if(beginIndex<0)return null;
  const closing=environmentBounds(source,beginIndex,'threeparttable');
  if(!closing||source.slice(closing.end).trim())return null;
  let cursor=skipTrivia(source,beginIndex+'\\begin{threeparttable}'.length);
  let position='t',positionRange=null;
  if(source[cursor]==='['){
    const option=argument(source,cursor,'[',']');
    if(!option)return null;
    const value=option.value.trim();
    if(!/^[tbc]$/.test(value))return null;
    position=value;
    positionRange={from:cursor,to:option.end};
    cursor=option.end;
  }
  const bodyStart=cursor,bodyEnd=closing.start,body=source.slice(bodyStart,bodyEnd);
  let caption=null,label=null,bodyPart=null,notes=null;
  for(const token of sourceStructure(body)){
    if(!token.topLevel)continue;
    if(token.kind==='begin'){
      const name=/^\\begin\{([^{}\r\n]+)\}$/.exec(token.value)?.[1];
      const bounds=name&&environmentBounds(body,token.index,name);
      if(!bounds)return null;
      if(name==='tabular'||name==='tabular*'||name==='tabularx'){
        if(bodyPart)return null;
        bodyPart={environment:name,start:bodyStart+token.index,end:bodyStart+bounds.end,
          source:body.slice(token.index,bounds.end)};
        continue;
      }
      if(name==='tablenotes'){
        if(notes)return null;
        notes=readTableNotes(body,token.index,bounds);
        if(!notes)return null;
        continue;
      }
      return null;
    }
    if(token.kind!=='command')continue;
    if(token.value==='\\caption'){
      const parsed=captionCommandAt(body,token.index);
      if(!parsed||caption)return null;
      caption={title:parsed.body,short:parsed.short??null,starred:!parsed.numbered,command:parsed.command,
        from:bodyStart+token.index,to:bodyStart+parsed.to,
        bodyFrom:bodyStart+parsed.bodyRange.from,bodyTo:bodyStart+parsed.bodyRange.to};
      continue;
    }
    if(token.value==='\\label'){
      const parsed=labelCommandAt(body,token.index);
      if(!parsed||label)return null;
      label={value:parsed.value,from:bodyStart+token.index,to:bodyStart+parsed.argRange.to};
      continue;
    }
    return null;
  }
  if(!bodyPart)return null;
  const consumed=[[bodyPart.start-bodyStart,bodyPart.end-bodyStart]];
  if(notes)consumed.push([notes.start,notes.end]);
  if(caption)consumed.push([caption.from-bodyStart,caption.to-bodyStart]);
  if(label)consumed.push([label.from-bodyStart,label.to-bodyStart]);
  consumed.sort((left,right)=>right[0]-left[0]);
  let leftover=body;
  for(const [from,to] of consumed)leftover=leftover.slice(0,from)+leftover.slice(to);
  if(leftover.replace(/%[^\r\n]*/g,'').replace(/\s+/g,''))return null;
  const markers=readTnoteMarkers(body,bodyPart.start-bodyStart,bodyPart.end-bodyStart);
  if(markers===null)return null;
  const tnotes=markers.map(marker=>({...marker,from:bodyStart+marker.from,to:bodyStart+marker.to}));
  const absoluteNotes=notes&&{...notes,start:bodyStart+notes.start,end:bodyStart+notes.end,
    innerStart:bodyStart+notes.innerStart,innerEnd:bodyStart+notes.innerEnd,
    optionRange:shiftRange(notes.optionRange,bodyStart),
    items:notes.items.map(item=>({...item,from:bodyStart+item.from,to:bodyStart+item.to,
      labelRange:shiftRange(item.labelRange,bodyStart)}))};
  return {source,environment:'threeparttable',position,positionRange,
    open:source.slice(0,bodyStart),close:source.slice(bodyEnd),
    openRange:{from:0,to:bodyStart},bodyRange:{from:bodyStart,to:bodyEnd},
    closeRange:{from:bodyEnd,to:closing.end},
    caption,label,body:bodyPart,notes:absoluteNotes,tnotes};
}

function readTableNotes(body,start,bounds){
  let cursor=skipTrivia(body,start+'\\begin{tablenotes}'.length);
  let options=null,optionRange=null;
  if(body[cursor]==='['){
    const option=argument(body,cursor,'[',']');
    if(!option)return null;
    options=option.value;
    optionRange={from:cursor,to:option.end};
    cursor=option.end;
  }
  const innerStart=cursor,innerEnd=bounds.end-'\\end{tablenotes}'.length;
  if(innerEnd<innerStart)return null;
  const inner=body.slice(innerStart,innerEnd);
  const markers=[];
  for(const token of sourceStructure(inner)){
    if(token.topLevel&&token.kind==='command'&&token.value==='\\item')markers.push(token);
  }
  const items=markers.map((token,index)=>{
    const end=index+1<markers.length?markers[index+1].index:inner.length;
    let at=skipTrivia(inner,token.end);
    let itemLabel=null,labelRange=null;
    if(inner[at]==='['){
      const label=argument(inner,at,'[',']');
      if(!label)return null;
      itemLabel=label.value.trim();
      labelRange={from:innerStart+at+1,to:innerStart+label.end-1};
      at=label.end;
    }
    const from=skipTrivia(inner,at),to=end-(inner.slice(at,end).match(/\s*$/)?.[0].length??0);
    if(to<from)return null;
    return {label:itemLabel,labelRange,from:innerStart+from,to:innerStart+to,
      text:inner.slice(from,to)};
  });
  const layout={para:false,flushleft:false,online:false};
  for(const raw of (options??'').split(',')){
    const option=raw.trim();
    if(!option)continue;
    if(option==='normal'){layout.para=false;layout.flushleft=false;layout.online=false;}
    else if(option==='para')layout.para=true;
    else if(option==='flushleft')layout.flushleft=true;
    else if(option==='online')layout.online=true;
    else return null;
  }
  return {start,end:bounds.end,innerStart,innerEnd,optionRange,
    options:options?options.split(',').map(option=>option.trim()).filter(Boolean):[],
    layout,items};
}

// \tnote tags are author-paired with \item labels; record every marker inside
// the body so cell edits never need to regenerate the pairing.
function readTnoteMarkers(body,from,to){
  const segment=body.slice(from,to),result=[];
  for(const match of segment.matchAll(/\\tnote(?![A-Za-z])/g)){
    const at=skipTrivia(segment,match.index+match[0].length);
    const label=argument(segment,at,'{','}');
    if(!label)return null;
    result.push({label:label.value.trim(),from:from+match.index,to:from+label.end});
  }
  return result;
}

function shiftThreeparttable(descriptor,offset){
  const shift=range=>shiftRange(range,offset);
  return {...descriptor,
    openRange:shift(descriptor.openRange),bodyRange:shift(descriptor.bodyRange),
    closeRange:shift(descriptor.closeRange),positionRange:shift(descriptor.positionRange),
    caption:descriptor.caption&&{...descriptor.caption,from:descriptor.caption.from+offset,
      to:descriptor.caption.to+offset,bodyFrom:descriptor.caption.bodyFrom+offset,
      bodyTo:descriptor.caption.bodyTo+offset},
    label:descriptor.label&&{...descriptor.label,from:descriptor.label.from+offset,
      to:descriptor.label.to+offset},
    body:{...descriptor.body,start:descriptor.body.start+offset,end:descriptor.body.end+offset},
    notes:descriptor.notes&&{...descriptor.notes,start:descriptor.notes.start+offset,
      end:descriptor.notes.end+offset,innerStart:descriptor.notes.innerStart+offset,
      innerEnd:descriptor.notes.innerEnd+offset,optionRange:shift(descriptor.notes.optionRange),
      items:descriptor.notes.items.map(item=>({...item,labelRange:shift(item.labelRange),
        from:item.from+offset,to:item.to+offset}))},
    tnotes:descriptor.tnotes.map(marker=>({...marker,from:marker.from+offset,to:marker.to+offset}))};
}

// The environment is not a float, but it is commonly placed inside a table
// float. Both forms keep one descriptor; the float wrapper is left byte-exact.
export function parseThreeparttable(source,{types=null}={}) {
  const direct=parseThreeparttableAt(source);
  if(direct)return {...direct,float:null};
  const float=floatDescriptor(source,{types});
  if(!float||float.type!=='table'||float.captionRange||float.labelRange)return null;
  const inner=float.body,innerStart=float.bodyRange.from;
  const begins=[...sourceStructure(inner)].filter(token=>token.topLevel&&token.kind==='begin');
  if(begins.length!==1||begins[0].value!=='\\begin{threeparttable}')return null;
  const start=begins[0].index,container=parseThreeparttableAt(inner.slice(start));
  if(!container)return null;
  const leftover=(inner.slice(0,start)+inner.slice(start+container.source.length))
    .replace(/\\centering(?![A-Za-z])/g,'').replace(/%[^\r\n]*/g,'').replace(/\s+/g,'');
  if(leftover)return null;
  return {...shiftThreeparttable(container,innerStart+start),source,float:{
    environment:float.environment,placement:float.placement,
    centered:/\\(?:centering)(?![A-Za-z])/.test(inner.slice(0,start))}};
}

// A lossless description of the outer table float, not a conversion of its
// contents. Complex floats remain Raw nodes; this descriptor is also used by
// their view.
// A post-tabular note is a terminal local size group, optionally following a
// kernel vertical skip. Other wrapper content remains opaque.
function ordinaryTableNote(body,from) {
  const start=skipTrivia(body,from);
  const gap=/^\\(smallskip|medskip|bigskip)(?![A-Za-z@])/.exec(body.slice(start));
  const groupAt=skipTrivia(body,start+(gap?.[0].length??0));
  const note=argument(body,groupAt);
  if(!note||skipTrivia(body,note.end)!==body.length)return null;
  const size=/^\s*\\(small|footnotesize|scriptsize)(?![A-Za-z@])\s*/.exec(note.value);
  const text=size&&note.value.slice(size[0].length).trim();
  return text?{text,size:size[1],gap:gap?.[1]??null}:null;
}

export function parseTableFloat(source,{types=null,sideways=false,withNote=false}={}) {
  const descriptor=floatDescriptor(source,{types,sideways});
  if(!descriptor)return null;
  if(descriptor.type!=='table'&&!floatTypeEntry(types,descriptor.type))return null;
  const body=descriptor.body;
  const result={source,environment:descriptor.environment,open:descriptor.open,body,
    sideways:descriptor.sideways,floatStarred:descriptor.floatStarred,
    close:descriptor.close,placement:descriptor.placement,caption:null,shortCaption:null,
    captionStarred:false,captionCommand:null,captionPosition:'below',
    label:null,centered:false,fontSize:null,floatPageStyle:null,
    placementFrom:descriptor.placementFrom,placementTo:descriptor.placementTo,commands:[],other:0,
    floatType:descriptor.type,counter:descriptor.counter,
    listExtension:descriptor.listExtension,fixed:descriptor.fixed,deferred:descriptor.deferred,
    defaultPlacement:descriptor.defaultPlacement,
    sidecap:descriptor.sidecap,sidecapEnvironment:descriptor.sidecapEnvironment,
    sidecapRelWidth:descriptor.sidecapRelWidth,sidecapVpos:descriptor.sidecapVpos,
    sidecapRelWidthFrom:descriptor.sidecapRelWidthFrom,sidecapRelWidthTo:descriptor.sidecapRelWidthTo};
  let cursor=0, tabularAt=null, captionAt=null;
  for(const token of sourceStructure(body)) {
    if(!token.topLevel)continue;
    if(/^\\begin\{(?:tabular\*?|tabularx|tblr)\}$/.test(token.value)){
      tabularAt??=token.index;
      if(withNote && token.value==='\\begin{tabular}'){
        const tabular=environmentBounds(body,token.index,'tabular');
        const note=tabular&&ordinaryTableNote(body,tabular.end);
        if(note){result.note=note;cursor=body.length;}
      }
      continue;
    }
    if(token.index<cursor)continue;
    // Only the wrapper commands above are understood; any other top-level
    // structure (stray groups, math, definitions, foreign environments)
    // keeps the float opaque so its bytes can never be normalized.
    if(token.value==='\\centering'&&token.kind==='command'){
      result.centered=true;
      const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(body.slice(token.end))?.[0]??'';
      result.commands.push({command:'centering',from:token.index,to:token.end+tail.length});
      continue;
    }
    // A size declaration before the tabular applies to the table only; the
    // caption keeps its own font (the caption package resets it).
    if(/^\\(?:small|footnotesize|scriptsize)$/.test(token.value)&&token.kind==='command'){
      if(result.fontSize)return null;
      result.fontSize=token.value.slice(1);
      const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(body.slice(token.end))?.[0]??'';
      result.commands.push({command:'size',from:token.index,to:token.end+tail.length});
      continue;
    }
    // The pt spelling sizeCommand writes must read back as the same size, or a
    // saved 10pt table would reopen as Raw.
    if(token.value==='\\fontsize'&&token.kind==='command'){
      if(result.fontSize)return null;
      const first=argument(body,skipTrivia(body,token.end));
      const second=first&&argument(body,skipTrivia(body,first.end));
      const selectfont=second?skipTrivia(body,second.end):-1;
      if(second&&/^\d+(?:\.\d+)?pt$/.test(first.value.trim())&&body.startsWith('\\selectfont',selectfont)) {
        result.fontSize=first.value.trim();
        const end=selectfont+'\\selectfont'.length;
        const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(body.slice(end))?.[0]??'';
        result.commands.push({command:'size',from:token.index,to:end+tail.length});
        cursor=end;
        continue;
      }
      result.other++;
      continue;
    }
    if(token.value==='\\renewcommand'||token.value==='\\setlength') {
      // \renewcommand and \setlength tokenize as 'definition' spanning their
      // arguments; plain commands (no braces) still come through as 'command'.
      const nameEnd=token.kind==='definition'?token.index+token.value.length:token.end;
      const first=argument(body,skipTrivia(body,nameEnd));
      const second=first&&argument(body,skipTrivia(body,first.end));
      if(second&&token.value==='\\setlength'&&first.value.trim()==='\\tabcolsep'&&
          /^\d+(?:\.\d+)?pt$/.test(second.value.trim())){
        result.tabcolsep=parseFloat(second.value)*96/72.27;
        cursor=second.end;
        continue;
      }
      if(second && first.value.trim()==='\\arraystretch') {
        const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(body.slice(second.end))?.[0];
        result.commands.push({command:'arraystretch',from:token.index,to:second.end+(tail?.length??0)});
        cursor=second.end;
        continue;
      }
      result.other++;
      continue;
    }
    // Only claim the exact width/scale wrappers emitted by the editor.
    // Keep all surrounding float commands and comments in their original spans.
    if(token.value==='{'||token.value==='\\scalebox'){
      const factor=token.value==='\\scalebox'?argument(body,token.end):null;
      const group=argument(body,factor?.end??token.index);
      if(group){
        const raw=body.slice(token.index,group.end);
        const style=tableStyleParts(raw);
        if(style&&Object.keys(style.attrs).every(key=>key==='borderWidth'||key==='tableScale')&&
          serializeTableStyle(style.body,style.attrs,raw.includes('\r\n')?'\r\n':'\n')===raw){
          if(tabularAt!=null)return null;
          tabularAt=token.index;
          result.tableStyle={from:token.index,to:group.end,attrs:style.attrs};
          cursor=group.end;
          continue;
        }
      }
    }
    if(token.kind!=='command') {
      if(token.kind==='group'&&token.value==='{') {
        // A group wrapping the tabular (the canonical serializeTableStyle
        // form) is transparent when it holds nothing but the tabular and an
        // arraystretch command; anything else keeps the float opaque.
        const group=argument(body,token.index,'{','}');
        if(group) {
          const inner=body.slice(token.index+1,group.end-1);
          const leftover=inner
            .replace(/\\begin\{(?:tabular|tabularx|tblr)\}[\s\S]*\\end\{(?:tabular|tabularx|tblr)\}/,'')
            .replace(/\\renewcommand\s*\{\\arraystretch\}\s*\{[^{}]*\}|\\setlength\s*\{\\arraystretch\}\s*\{[^{}]*\}/g,'')
            .replace(/[{}]/g,'').trim();
          if(!leftover) {
            tabularAt??=token.index;
            // An arraystretch command inside the group is the canonical
            // serializeTableStyle spelling; record it so attr edits patch
            // it in place instead of inserting a duplicate.
            const stretchMatch=/\\(?:renewcommand|setlength)\s*\{\\arraystretch\}\s*\{[^{}]*\}/.exec(inner);
            if(stretchMatch) {
              const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(inner.slice(stretchMatch.index+stretchMatch[0].length))?.[0]??'';
              result.commands.push({command:'arraystretch',
                from:token.index+1+stretchMatch.index,
                to:token.index+1+stretchMatch.index+stretchMatch[0].length+tail.length});
            }
            cursor=group.end;continue;
          }
        }
      }
      if(token.kind!=='blank')result.other++;
      continue;
    }
    if(token.value==='\\emptyfloatpage'||token.value==='\\thisfloatpagestyle'||token.value==='\\floatpagestyle'){
      let end=token.end,style=token.value==='\\emptyfloatpage'?'empty':null;
      if(token.value!=='\\emptyfloatpage'){
        const parsed=argument(body,skipTrivia(body,end));
        if(!parsed)return null;
        style=parsed.value.trim();end=parsed.end;
      }
      const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(body.slice(end))?.[0]??'';
      result.commands.push({command:'floatpagestyle',from:token.index,to:end+tail.length});
      result.floatPageStyle=style||null;
      cursor=end+tail.length;
      continue;
    }
    if(token.value!=='\\caption' && token.value!=='\\topcaption' && token.value!=='\\label'){
      result.other++;continue;
    }
    if(token.value==='\\label') {
      const parsed=labelCommandAt(body,token.index);
      if(!parsed)return null;
      const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(body.slice(parsed.to))?.[0]??'';
      result.commands.push({command:'label',from:token.index,to:parsed.to+tail.length});
      cursor=parsed.to;
      if(result.label===null)result.label=parsed.value;
      continue;
    }
    const parsed=captionCommandAt(body,token.index);
    if(!parsed)return null;
    const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(body.slice(parsed.to))?.[0]??'';
    result.commands.push({command:'caption',from:token.index,to:parsed.to+tail.length});
    cursor=parsed.to;
    if(result.caption===null) {
      captionAt=token.index;
      result.caption=parsed.body;
      result.shortCaption=parsed.short;
      result.captionStarred=!parsed.numbered;
      result.captionCommand=parsed.command;
      result.captionPosition=parsed.topcaption?'above':'below';
    }
  }
  if(captionAt!==null&&tabularAt!==null&&captionAt<tabularAt)result.captionPosition='above';
  return result;
}

// The named sizes the table view can render, plus the UI's explicit pt forms.
export function sizeCommand(value) {
  if (value == null || value === '') return null;
  if (/^(?:small|footnotesize|scriptsize)$/.test(value)) return '\\' + value;
  if (/^\d+(?:\.\d+)?pt$/.test(value)) return '\\fontsize{' + value + '}{' + (Number.parseFloat(value) * 1.2).toFixed(1) + 'pt}\\selectfont';
  return null;
}

export function tableCaptionSource(attrs,raw='') {
  const short=attrs.shortCaption??null;
  if(attrs.caption==null&&(attrs.captionEnabled===false||short===null&&!attrs.captionStarred))return null;
  const command=attrs.captionCommand==='\\topcaption'?'\\topcaption':'\\caption';
  return captionSource(raw,{command,star:command==='\\caption'&&attrs.captionStarred,
    short,body:attrs.caption??''});
}

export {labelSource};

// Rebuild the float from the wrapper bytes recorded at import, replacing only
// the command spans driven by attrs; the caller supplies the canonical
// tabular serialization. Wrapper bytes never normalize.
export function serializeSourceFloat(attrs, tabular) {
  const saved = attrs.floatSource;
  if (!saved) return null;
  const edits = [];
  const caption = tableCaptionSource(attrs);
  const eol=saved.body.includes('\r\n')?'\r\n':'\n';
  const has = command => saved.commands.some(entry => entry.command === command);
  for (const command of saved.commands) {
    const raw = saved.body.slice(command.from, command.to);
    const tail = /(\r\n|\r(?!\n)|\n)[ \t]*$/.exec(raw)?.[0] ?? '';
    let text = null;
    if (command.command === 'caption') {
      text=tableCaptionSource(attrs,raw)??'';
      if(caption!==null&&attrs.label&&!has('label'))
        text+=(tail?'':eol)+labelSource('',attrs.label)+tail;
    } else if(command.command==='label')text=attrs.label?labelSource(raw,attrs.label):'';
    else if (command.command === 'centering') text = attrs.centered ? '\\centering' + tail : '';
    else if (command.command === 'arraystretch')
      text = attrs.arrayStretch == null || Number(attrs.arrayStretch) === 1
        ? '' : '\\renewcommand{\\arraystretch}{' + attrs.arrayStretch + '}' + tail;
    else if (command.command === 'size') {
      const size = sizeCommand(attrs.fontSize);
      text = !attrs.fontSize ? '' : size === null ? null : size + tail;
    }
    if (text !== null && text !== raw) edits.push({from: command.from, to: command.to, text});
  }
  const additions = [];
  const size = sizeCommand(attrs.fontSize);
  if (size !== null && attrs.fontSize && !has('size')) additions.push(size + '\n');
  if (attrs.arrayStretch != null && Number(attrs.arrayStretch) !== 1 && !has('arraystretch'))
    additions.push('\\renewcommand{\\arraystretch}{' + attrs.arrayStretch + '}\n');
  if (attrs.centered && !has('centering')) additions.push('\\centering\n');
  if (caption !== null && !has('caption')) additions.push(caption + '\n');
  if (attrs.label && !has('label') && (!has('caption')||caption===null)) additions.push('\\label{' + attrs.label + '}\n');
  let open = saved.open;
  if (saved.placementFrom != null) {
    open = attrs.placement == null
      ? open.slice(0, saved.placementFrom) + open.slice(saved.placementTo)
      : open.slice(0, saved.placementFrom) + '[' + attrs.placement + ']' + open.slice(saved.placementTo);
  } else if (attrs.placement != null) {
    const environment = /^\s*\\begin\{([^{}]+)\}/.exec(open)?.[1] ?? 'table';
    open = open.replace(new RegExp('^(\\\\begin\\{' + environment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\})'),
      '$1[' + attrs.placement + ']');
  }
  let body = saved.body;
  let prefixEnd = saved.prefix.length;
  for (const edit of edits.reverse()) {
    body = body.slice(0, edit.from) + edit.text + body.slice(edit.to);
    if (edit.to <= prefixEnd) prefixEnd += edit.text.length - (edit.to - edit.from);
  }
  const insertion = additions.join('');
  if (insertion) {
    body = body.slice(0, prefixEnd) + insertion + body.slice(prefixEnd);
    prefixEnd += insertion.length;
  }
  body = body.slice(0, prefixEnd) + tabular + body.slice(prefixEnd + saved.tabularLength);
  return open + body + saved.close;
}
