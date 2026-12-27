import {staticCommands} from './source-structure.mjs';
import {group,trivia} from './tblr.mjs';
import names from './color-names.json' with {type:'json'};

const defaults={
  red:['rgb',1,0,0],green:['rgb',0,1,0],blue:['rgb',0,0,1],
  cyan:['cmyk',1,0,0,0],magenta:['cmyk',0,1,0,0],yellow:['cmyk',0,0,1,0],
  black:['gray',0],white:['gray',1],
};
const extended={
  brown:['rgb',.75,.5,.25],lime:['rgb',.75,1,0],orange:['rgb',1,.5,0],
  pink:['rgb',1,.75,.75],purple:['rgb',.75,0,.25],teal:['rgb',0,.5,.5],violet:['rgb',.5,0,.5],
  olive:['cmyk',0,0,1,.5],darkgray:['gray',.25],gray:['gray',.5],lightgray:['gray',.75],
};

// The xcolor base names exposed by the editor palette. Keep the source
// spelling when a run uses one of these keys instead of a raw #RRGGBB.
export const xcolorBaseColors = Object.freeze({
  red:'#FF0000', orange:'#FF8000', brown:'#BF8040', yellow:'#FFFF00',
  olive:'#808000', lime:'#BFFF00', green:'#00FF00', teal:'#008080',
  cyan:'#00FFFF', blue:'#0000FF', violet:'#800080', purple:'#BF0040',
  magenta:'#FF00FF', pink:'#FFBFBF', black:'#000000', darkgray:'#404040',
  gray:'#808080', lightgray:'#BFBFBF', white:'#FFFFFF',
});

export function xcolorBaseName(hex) {
  const value = String(hex ?? '').toLowerCase();
  return Object.keys(xcolorBaseColors).find(name => xcolorBaseColors[name].toLowerCase() === value) ?? null;
}

function colorValue(spec){
  return spec.replace(/\\[\s\S]|%[^\r\n]*(?:(?:\r\n?|\n)[ \t]*)?/g,s=>s.startsWith('%')?'':s).trim();
}

export function numericColor(model,spec){
  const value=colorValue(spec);
  if(model==='HTML')return /^[\da-f]{6}$/i.test(value)
    ?['rgb',...value.match(/../g).map(part=>parseInt(part,16)/255)]:null;
  const size={rgb:3,RGB:3,gray:1,Gray:1,cmy:3,cmyk:4}[model];
  if(!size)return null;
  const parts=value.split(',').map(part=>part.trim());
  if(parts.length!==size||parts.some(part=>!/^\+?(?:\d+\.?\d*|\.\d+)$/.test(part)))return null;
  const scale=model==='RGB'?255:model==='Gray'?15:1;
  const channels=parts.map(part=>Number(part)/scale);
  return channels.every(channel=>channel<=1)?[model.toLowerCase(),...channels]:null;
}

function convert(color,model){
  const [from,...channels]=color;
  if(from===model)return channels;
  const [a,b,c,k]=channels;
  const rgb=from==='gray'?[a,a,a]:from==='cmyk'?[a,b,c].map(v=>1-Math.min(v+k,1)):
    from==='cmy'?channels.map(v=>1-v):channels;
  if(model==='rgb')return rgb;
  if(model==='gray')return [.3*rgb[0]+.59*rgb[1]+.11*rgb[2]];
  const cmy=rgb.map(v=>1-v);
  if(model==='cmy')return cmy;
  const black=Math.min(...cmy);
  return [...cmy.map(v=>v-black),black];
}

export function colorHex(color){
  return color?'#'+convert(color,'rgb').map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join(''):null;
}

export function mixedColor(color,context){
  if(!color||!context.xxcolor)return color;
  let result=color;
  for(const name of context.mixins){
    const mix=name==='\\colorcurrentmixin'?context.alternateExtension:context.mixinValues.get(name);
    if(!mix)continue;
    const colors=new Map(context.names).set('lineae-current-color',result);
    result=texColor('lineae-current-color'+mix,{...context,names:colors});
    if(!result)return null;
  }
  return result;
}

export function texColor(spec,context,model=null){
  if(!context)return null;
  if(model==='named')return context.named?.get(spec.trim())??context.names.get(spec.trim())??null;
  if(model)return context.xcolor||['rgb','gray','cmyk'].includes(model)?numericColor(model,spec):null;
  const expression=colorValue(spec);
  const minus=context.xcolor?/^-*/.exec(expression)[0].length:0;
  const [base,...mix]=expression.slice(minus).split('!').map(part=>part.trim());
  const lookup=name=>name==='.'?context.current:context.names.get(name);
  let color=lookup(base);
  if(!color||mix.length&&!context.xcolor)return null;
  for(let index=0;index<mix.length;index+=2){
    const weight=mix[index]===''?100:Number(mix[index]);
    const other=lookup(mix[index+1]||'white');
    if(!other||!/^\d*\.?\d+$|^$/.test(mix[index])||weight<0||weight>100)return null;
    if(weight===100)continue;
    if(weight===0){color=other;continue;}
    const model=color[0]==='gray'?other[0]:color[0],fraction=weight/100;
    const second=convert(other,model);
    color=[model,...convert(color,model).map((value,i)=>Math.round((value*fraction+second[i]*(1-fraction))*65536)/65536)];
  }
  if(minus%2){
    const model=color[0]==='cmyk'?'rgb':color[0];
    return [model,...convert(color,model).map(v=>1-v)];
  }
  return color;
}

function packageOptionList(pkg){
  return (pkg?.options??[]).flatMap(option=>String(option).split(','))
    .map(option=>option.trim()).filter(Boolean);
}

// Color name definitions from the TeX Live 2025 dvipsnam.def, svgnam.def and x11nam.def files.
export function colorContext(preamble,packages=[]){
  // mdframed always loads the legacy color package and loads xcolor only when
  // its xcolor key is present (mdframed.sty: \RequirePackage{color} at load
  // time, \RequirePackage{xcolor} inside the xcolor key). tcolorbox loads TikZ,
  // which itself loads xcolor. These are actual load relations, not names.
  const mdframed=packages.find(pkg=>pkg.name==='mdframed');
  const mdframedXcolor=Boolean(mdframed&&packageOptionList(mdframed)
    .some(option=>option==='xcolor'||option.startsWith('xcolor=')));
  const xcolor=mdframedXcolor||packages.some(pkg=>['xcolor','xxcolor','tikz','pgf','tcolorbox','nicematrix'].includes(pkg.name));
  const legacy=packages.find(pkg=>pkg.name==='color'||pkg.name==='mdframed');
  const colortbl=packages.some(pkg=>pkg.name==='colortbl');
  const pdfrender=packages.some(pkg=>pkg.name==='pdfrender');
  const frameColors=packages.some(pkg=>pkg.name==='mdframed');
  if(!xcolor&&!legacy&&!pdfrender&&!colortbl&&!frameColors)return null;
  const options=new Set();
  for(const token of staticCommands(preamble)){
    if(token.value==='\\endinput')break;
    if(token.value!=='\\PassOptionsToPackage')continue;
    const list=group(preamble,trivia(preamble,token.index+token.value.length));
    const target=list&&group(preamble,trivia(preamble,list.end));
    if(target?.value.trim()==='xcolor')for(const option of list.value.split(','))options.add(option.trim());
  }
  for(const pkg of packages.filter(pkg=>pkg.name==='xcolor')){
    for(const option of pkg.options.join(',').split(','))options.add(option.trim());
  }
  const legacyOptions=legacy?.options.join(',').split(',').map(value=>value.trim())??[];
  const context={xcolor,names:new Map(Object.entries({...defaults,...xcolor&&extended})),named:new Map(),current:defaults.black,
    table:options.has('table')||colortbl,pdfrender,
    xxcolor:packages.some(pkg=>pkg.name==='xxcolor')&&packages.some(pkg=>['pgf','tikz','pgfcore'].includes(pkg.name)),
    mixins:['\\colorcurrentmixin'],
    mixinValues:new Map(),alternateExtension:''};
  const oldNames=legacyOptions.includes('dvipsnames')&&!legacyOptions.includes('nodvipsnames')&&legacyOptions.includes('usenames');
  if(legacyOptions.includes('dvipsnames')&&!legacyOptions.includes('nodvipsnames')){
    for(const [name,values] of Object.entries(names.dvipsnames))context.named.set(name,['cmyk',...values]);
  }
  const activeNames=[...(oldNames?['dvipsnames']:[]),...options].filter(option=>Object.hasOwn(names,option));
  for(const option of activeNames){
    for(const [name,values] of Object.entries(names[option])){
      context.names.set(name,[option==='dvipsnames'?'cmyk':'rgb',...values]);
    }
  }
  for(const token of staticCommands(preamble,{definitions:context.xxcolor})){
    if(token.value==='\\endinput')break;
    if(token.value==='\\color'){
      const command=inlineColorCommand(preamble.slice(token.index));
      const current=command&&texColor(command.spec,context,command.model);
      if(current){context.current=current;context.explicit=true;}
    }
    if(context.xxcolor&&token.value==='\\newcolormixin'){
      const at=trivia(preamble,token.index+token.value.length);
      const name=group(preamble,at)?.value??/^\\[A-Za-z]+/.exec(preamble.slice(at))?.[0];
      if(name&&/^\\[A-Za-z]+$/.test(name))context.mixins.push(name);
    }
    if(context.xxcolor&&token.value==='\\def'){
      const at=trivia(preamble,token.index+token.value.length);
      const name=/^\\[A-Za-z]+/.exec(preamble.slice(at))?.[0];
      const value=name&&group(preamble,trivia(preamble,at+name.length));
      if(value&&/^![!.\w-]+$/.test(value.value))context.mixinValues.set(name,value.value);
    }
    const definition=colorDefinitionAt(preamble.slice(token.index),context);
    if(definition)context.names.set(definition.name,definition.color);
    if(token.value==='\\dashgapcolor'||token.value==='\\nodashgapcolor'){
      const paint=tableColorAt(preamble,token.index,'dashgapcolor',context);
      if(paint||token.value==='\\nodashgapcolor')context.dashGapColor=paint?.color;
    }
    if(token.value==='\\arrayrulecolor'||token.value==='\\doublerulesepcolor'){
      const paint=tableColorAt(preamble,token.index,token.value.slice(1),context);
      if(paint)context[token.value==='\\arrayrulecolor'?'arrayRuleColor':'doubleRuleGapColor']=paint.color;
    }
    if(token.value==='\\rowcolors'){
      const stripes=rowColorsAt(preamble.slice(token.index),context);
      if(stripes)context.rowColors=stripes;
    }
  }
  return context;
}

function colorDefinitionAt(source,context){
  const head=/^\\(definecolor|colorlet)(?![A-Za-z])/.exec(source);
  if(!head||!context||head[1]==='colorlet'&&!context.xcolor)return null;
  const name=group(source,trivia(source,head[0].length));
  if(!name||!/^[\w.-]+$/.test(name.value))return null;
  let start=trivia(source,name.end),target=null;
  if(head[1]==='colorlet'&&source[start]==='['){
    const model=group(source,start,'[',']');
    if(!model)return null;
    target=model.value.trim().toLowerCase();
    if(target&&!['gray','rgb','cmy','cmyk'].includes(target))return null;
    start=trivia(source,model.end);
  }
  const spec=group(source,start);
  if(!spec)return null;
  const body=head[1]==='definecolor'&&group(source,trivia(source,spec.end));
  let color=head[1]==='colorlet'?texColor(spec.value,context):body&&texColor(body.value,context,spec.value);
  if(!color)return null;
  if(target)color=[target,...convert(color,target)];
  return {name:name.value,color,end:body?.end??spec.end};
}

export function inlineColorCommand(source){
  const match=/^\\(textcolor|colorbox|fcolorbox|textpdfrender|color)(?![A-Za-z])/.exec(source);
  if(!match)return null;
  let at=trivia(source,match[0].length),model=null;
  if(source[at]==='['){
    const option=group(source,at,'[',']');if(!option)return null;
    model=option.value.trim();at=trivia(source,option.end);
  }
  const spec=group(source,at);if(!spec)return null;
  at=trivia(source,spec.end);
  const frame=match[1]==='fcolorbox'?spec.value:null;
  // xcolor defaults the fill to the frame model, but a second option
  // immediately before the fill overrides only that colour.
  let fillModel;
  if(frame!==null&&source[at]==='['){
    const option=group(source,at,'[',']');
    if(!option)return null;
    fillModel=option.value.trim();
    at=trivia(source,option.end);
  }
  const fill=frame===null?spec:group(source,at);
  if(!fill)return null;
  const command=match[1],start=trivia(source,fill.end);
  const body=command==='color'?{value:source.slice(start),end:source.length}:group(source,start);
  return body?{command,model,fillModel,spec:fill.value,frame,body:body.value,end:body.end,
    prefix:source.slice(0,start+(command==='color'?0:1)),suffix:command==='color'?'':'}'}:null;
}

export function tableColorAt(source,index,name,colors){
  const head=new RegExp('^\\\\'+name+'(?![A-Za-z])').exec(source.slice(index));
  if(!head||!colors?.table)return null;
  let at=trivia(source,index+head[0].length),model=null;
  if(source[at]==='['){
    const option=group(source,at,'[',']');if(!option)return null;
    model=option.value.trim();at=trivia(source,option.end);
  }
  const spec=group(source,at), color=spec&&colorHex(texColor(spec.value,colors,model));
  return color?{color,end:spec.end}:null;
}

export function bodyColorContext(source,colors){
  if(!colors)return colors;
  let context=colors;
  for(const token of staticCommands(source,{definitions:context.xxcolor})){
    if(token.value==='\\endinput')break;
    if(token.value==='\\definecolor'||token.value==='\\colorlet'){
      const definition=colorDefinitionAt(source.slice(token.index),context);
      if(definition)context={...context,names:new Map(context.names).set(definition.name,definition.color)};
    }
    if(token.value==='\\color'){
      const command=inlineColorCommand(source.slice(token.index));
      const color=command&&texColor(command.spec,context,command.model);
      if(color)context={...context,current:color,explicit:true};
    }
    if(token.value==='\\dashgapcolor'||token.value==='\\nodashgapcolor'){
      const paint=tableColorAt(source,token.index,'dashgapcolor',context);
      if(paint||token.value==='\\nodashgapcolor')context={...context,dashGapColor:paint?.color};
    }
    if(token.value==='\\arrayrulecolor'||token.value==='\\doublerulesepcolor'){
      const paint=tableColorAt(source,token.index,token.value.slice(1),context);
      if(paint)context={...context,[token.value==='\\arrayrulecolor'?'arrayRuleColor':'doubleRuleGapColor']:paint.color};
    }
    if(context.xxcolor&&token.value==='\\applycolormixins'){
      const name=group(source,trivia(source,token.index+token.value.length))?.value;
      const color=name&&mixedColor(context.names.get(name),context);
      if(color)context={...context,names:new Map(context.names).set(name,color)};
    }
    if(token.value!=='\\rowcolors')continue;
    const stripe=rowColorsAt(source.slice(token.index),context);
    if(stripe)context={...context,rowColors:stripe};
  }
  return context;
}

export function rowColorsAt(source,context){
  if(!context?.table)return null;
  const command=/^\s*\\rowcolors(?![A-Za-z])/.exec(source);
  if(!command)return null;
  let at=trivia(source,command[0].length);
  if(source[at]==='*')at=trivia(source,at+1);
  if(source[at]==='['){
    const extra=group(source,at,'[',']');
    if(!extra||colorValue(extra.value))return null;
    at=trivia(source,extra.end);
  }
  const first=group(source,at);
  const odd=first&&group(source,trivia(source,first.end));
  const even=odd&&group(source,trivia(source,odd.end));
  if(!even||!/^\s*\d+\s*$/.test(first.value))return null;
  const entries=[even,odd];
  const fills=entries.map(arg=>arg.value.trim()?colorHex(texColor(arg.value,context)):null);
  return fills.some((color,index)=>!color&&entries[index].value.trim())?null:{start:Number(first.value),fills,end:even.end};
}

export function standaloneColorDeclaration(source,context){
  if(!context)return false;
  const declaration=rowColorsAt(source,context)??colorDefinitionAt(source,context)??
    tableColorAt(source,0,'arrayrulecolor',context)??tableColorAt(source,0,'doublerulesepcolor',context)??
    tableColorAt(source,0,'dashgapcolor',context);
  return Boolean(declaration&&trivia(source,declaration.end)===source.length);
}
