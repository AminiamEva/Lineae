import {sourceStructure} from './source-structure.mjs';
import {captionCommandAt, labelCommandAt} from './caption-model.mjs';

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
        captionIntegration:null,declaration:null,order:types.size,opaque:false};
      types.set(name,entry);
    }
    return entry;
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
          if(pkg)packages.push(pkg);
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
    captionPosition:'below',caption:null,shortCaption:null,captionStarred:false,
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
      result.captionPosition=parsed.topcaption?'above':'below';
      result.captionRange={from:bodyStart+token.index,to:bodyStart+parsed.to};
      result.captionBodyRange={from:bodyStart+parsed.bodyRange.from,to:bodyStart+parsed.bodyRange.to};
      result.captionShortRange=parsed.shortRange
        ?{from:bodyStart+parsed.shortRange.from,to:bodyStart+parsed.shortRange.to}:null;
    }
  }
  return result;
}

// A lossless description of the outer table float, not a conversion of its
// contents. Complex floats remain Raw nodes; this descriptor is also used by
// their view.
export function parseTableFloat(source,{types=null,sideways=false}={}) {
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
  let cursor=0;
  for(const token of sourceStructure(body)) {
    if(!token.topLevel)continue;
    if(/^\\begin\{(?:tabular\*?|tabularx|tblr)\}$/.test(token.value))continue;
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
      if(second && first.value.trim()==='\\arraystretch') {
        const tail=/^(?:\r\n|\r|\n)[ \t]*/.exec(body.slice(second.end))?.[0];
        result.commands.push({command:'arraystretch',from:token.index,to:second.end+(tail?.length??0)});
        cursor=second.end;
        continue;
      }
      result.other++;
      continue;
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
      result.caption=parsed.body;
      result.shortCaption=parsed.short;
      result.captionStarred=!parsed.numbered;
      result.captionCommand=parsed.command;
      result.captionPosition=parsed.topcaption?'above':'below';
    }
  }
  return result;
}

// The named sizes the table view can render, plus the UI's explicit pt forms.
export function sizeCommand(value) {
  if (value == null || value === '') return null;
  if (/^(?:small|footnotesize|scriptsize)$/.test(value)) return '\\' + value;
  if (/^\d+(?:\.\d+)?pt$/.test(value)) return '\\fontsize{' + value + '}{' + (Number.parseFloat(value) * 1.2).toFixed(1) + 'pt}\\selectfont';
  return null;
}

function captionCommand(attrs) {
  const caption = attrs.caption ?? null;
  const short = attrs.shortCaption || null;
  if (caption === null && !short) return null;
  const command = attrs.captionCommand === '\\topcaption' ? '\\topcaption' : '\\caption';
  return command + (command === '\\caption' && attrs.captionStarred ? '*' : '') +
    (short ? '[' + short + ']' : '') + '{' + (caption ?? '') + '}';
}

// Rebuild the float from the wrapper bytes recorded at import, replacing only
// the command spans driven by attrs; the caller supplies the canonical
// tabular serialization. Wrapper bytes never normalize.
export function serializeSourceFloat(attrs, tabular) {
  const saved = attrs.floatSource;
  if (!saved) return null;
  const edits = [];
  const caption = captionCommand(attrs);
  const has = command => saved.commands.some(entry => entry.command === command);
  for (const command of saved.commands) {
    const raw = saved.body.slice(command.from, command.to);
    const tail = /[\r\n][ \t]*$/.exec(raw)?.[0] ?? '';
    let text = null;
    if (command.command === 'caption') text = caption === null ? '' : caption + tail;
    else if (command.command === 'label') text = attrs.label ? '\\label{' + attrs.label + '}' + tail : '';
    else if (command.command === 'centering') text = attrs.centered ? '\\centering' + tail : '';
    else if (command.command === 'arraystretch')
      text = attrs.arrayStretch == null || Number(attrs.arrayStretch) === 1
        ? '' : '\\renewcommand{\\arraystretch}{' + attrs.arrayStretch + '}' + tail;
    else if (command.command === 'size') {
      const size = sizeCommand(attrs.fontSize);
      text = size === null ? null : (attrs.fontSize ? size + tail : '');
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
  if (attrs.label && !has('label')) additions.push('\\label{' + attrs.label + '}\n');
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
