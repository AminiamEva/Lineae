import {printedList} from './package-print.mjs';
import {extensionPreview} from './package-literals.mjs';
import {literalGeometryScope} from './geometry.mjs';
import {commandArguments} from './command-signature.mjs';
import {staticArgumentEnvironment} from './environment-definitions.mjs';
import {texLengthToPx} from './images.mjs';
import {environmentEnd} from './tblr.mjs';

// These descriptions never replace the raw node's source or authorize a TeX
// execution. Accept an entire, literal form or let the source editor own it.
const text=value=>Boolean(value)&&value.length<=1024&&!/[\\{}%&#$^_~\r\n]/.test(value);
const simpleMath=value=>value.length<=180&&Boolean(value.trim())&&
  /^(?:[A-Za-z0-9+\- =(),.](?:[_^](?:[a-zA-Z0-9]|\{[a-zA-Z0-9]+\}))?)+$/.test(value);
const dimension=value=>{
  const px=texLengthToPx(value);
  return px>0&&px<=4096?px:null;
};
const paths=/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[\p{L}\p{N} ._/-]+$/u;
function graphic(command,slots){
  const [options,path]=slots;
  if(!path||path.length>1024||!paths.test(path))return;
  if(command==='includepdf'){
    const page=/^\s*pages\s*=\s*(?:\{(\d+)\}|(\d+))\s*$/.exec(options);
    const number=options?Number(page?.[1]??page?.[2]):1;
    if(Number.isSafeInteger(number)&&number>0)
      return {kind:'pdfpages',path:/\.pdf$/i.test(path)?path:path+'.pdf',page:number};
  }
  if(command==='includesvg'&&/^(?:inkscape\s*=\s*false)?$/.test(options))
    return {kind:'svg',path:/\.svg$/i.test(path)?path:path+'.svg'};
}
function literalCommand(source,definition){
  const call=commandArguments(source,definition);
  if(!call)return;
  const slots=call.slots.map(slot=>slot.value);
  const [first,second,third]=slots;
  switch(definition.name){
    case 'includepdf': case 'includesvg':return graphic(definition.name,slots);
    case 'rotatebox': {
      if(!/^(?:origin\s*=\s*c)?$/.test(first)||!/^[-+]?\d{1,4}(?:\.\d+)?$/.test(second)||!text(third))return;
      return {kind:'rotate',angle:+second,center:Boolean(first),text:third};
    }
    case 'adjustbox':{
      const option=/^(max width|width)\s*=\s*([^,]+?)(?:\s*,\s*(frame))?$/.exec(first);
      const width=option&&dimension(option[2]);
      if(width&&text(second))return {kind:'scale',width,limit:option[1]==='max width',framed:Boolean(option[3]),text:second};
      return;
    }
    case 'makecell':{
      const rows=third.split('\\\\').map(cell=>cell.trim());
      if(!call.slots[0].present&&/^[tbc]?[lcr]?$/.test(second)&&rows.length<=40&&rows.every(text))
        return {kind:'cell',align:second.endsWith('l')?'left':second.endsWith('r')?'right':'center',rows};
      return;
    }
    case 'chemfig':{
      if(first||second.length>240||!/^[A-Z][a-z]?\d*(?:[-=~][A-Z][a-z]?\d*)+$/.test(second))return;
      return {kind:'molecule',parts:second.split(/([-=~])/u)};
    }
  }
}

function table(width,position,columns,body){
  const size=dimension(width);
  if(!size||position||!/^X{1,12}$/.test(columns))return;
  const rows=body.split('\\\\');
  if(!rows.at(-1).trim())rows.pop();
  const cells=rows.map(row=>row.split('&').map(cell=>cell.trim()));
  if(cells.length&&cells.length<=50&&cells.every(row=>row.length===columns.length&&row.every(text)))
    return {kind:'table',width:size,rows:cells};
}

function diagram(body){
  const row=body.split(/\s*&\s*/);
  if(row.length<2||row.length>12)return;
  const nodes=[];
  for(const [i,cell] of row.entries()){
    if(i===row.length-1){
      if(!simpleMath(cell))return;
      nodes.push({value:cell});
    }else{
      const arrow=/^([^\\]+?)\s*\\(?:arrow|ar)\[\s*(r)(?:\s*,\s*"([^"]+)")?\s*\]$/.exec(cell);
      if(!arrow||!simpleMath(arrow[1])||arrow[3]&&!simpleMath(arrow[3]))return;
      nodes.push({value:arrow[1],direction:arrow[2],label:arrow[3]??''});
    }
  }
  return {kind:'diagram',nodes};
}

function float(body,wrap,commands){
  const parts=/^(.+?)\s*\\caption\{([^{}]+)\}$/.exec(body);
  if(!parts||!text(parts[2]))return;
  const content=parts[1];
  if(text(content))return {kind:wrap?'wrap':'figure',caption:parts[2],text:content};
  const sub=commands?.get('subcaptionbox');
  const call=sub?.package==='subcaption'&&!wrap&&commandArguments(content,sub);
  if(!call||call.slots.some((slot,i)=>i!==2&&i!==5&&slot.present))return;
  const title=call.slots[2].value,object=call.slots[5].value;
  if(text(title)&&text(object))return {kind:'figure',caption:parts[2],subcaption:title,text:object};
}

function box(source,name,options){
  const {environmentDefinitions:env,macroCommands}=options;
  if(env.definitions.has(name)||env.aliases?.has(name))return;
  const close=environmentEnd(source,0,name);
  if(!close)return;
  const tail=source.slice(close.end).trim();
  if(tail)return;
  if(name==='figure'){
    const match=/^\\begin\{figure\}\s*(?:\[([htbpH!]+)\])?\s*/.exec(source);
    if(!match||!match[1]&&!macroCommands?.has('subcaptionbox')||
       match[1]&&!has(env,'float')||env.commands.has('caption'))return;
    const item=float(source.slice(match[0].length,close.start).trim(),false,macroCommands);
    if(item)return {...item,placement:match[1]??'tbp'};
    return;
  }
  const definition=staticArgumentEnvironment(env.preamble,name,env);
  if(!definition?.package)return;
  const call=commandArguments(source.slice(0,close.end),definition);
  if(!call)return;
  const slots=call.slots.map(slot=>slot.value.trim());
  const body=source.slice(call.end,close.start).trim();
  switch(name){
    case 'xltabular':return table(...slots,body);
    case 'tikzcd':if(!slots[0])return diagram(body);break;
    case 'empheq':
      if(/^equation\*?$/.test(slots[1])&&/^(?:box\s*=\s*\\fbox)?$/.test(slots[0])&&simpleMath(body))
        return {kind:'equation',latex:body,numbered:slots[1]==='equation',framed:Boolean(slots[0])};
      break;
    case 'mdframed':{
      const title=/^frametitle\s*=\s*(?:\{([^{}]+)\}|([^{}]+))$/.exec(slots[0]);
      if(title&&text(title[1]??title[2])&&text(body)&&env.packages.some(p=>p.name==='mdframed'&&!p.options.length))
        return {kind:'frame',text:body,title:title[1]??title[2]};
      break;
    }
    case 'wraptable':{
      const [lines,side,overhang,width]=slots;
      if(!/^(?:[1-9]\d?)?$/.test(lines)||!/[lr]/i.test(side)||side.length!==1||overhang||env.commands.has('caption'))return;
      const item=float(body,true,macroCommands);
      if(item&&dimension(width))return {...item,width:dimension(width),side:side.toLowerCase()};
    }
  }
}
const loadedPackages=new WeakMap();
function has(env,name){
  let names=loadedPackages.get(env);
  if(!names){
    names=new Set();
    for(const pkg of env.packageConfiguration?.packages??[])
      if(!pkg.opaque&&!env.files?.includes(pkg.name+'.sty'))names.add(pkg.name);
    loadedPackages.set(env,names);
  }
  return names.has(name);
}

export function packagePreview(raw,options){
  const env=options.environmentDefinitions;
  if(!env?.preamble||!['xelatex','lualatex'].includes(options.engine)||raw.length>12000)return;
  const source=raw.trim();
  const extension=extensionPreview(source,options,name=>has(env,name));
  if(extension)return extension;
  const token=/^\\([a-zA-Z]+)(?![a-zA-Z@])/.exec(source)?.[1];
  if(!token||env.commands.has(token)||env.aliases?.has(token))return;
  if(token==='begin'){
    const name=/^\\begin\{(figure|wraptable|xltabular|empheq|mdframed|tikzcd)\}/.exec(source)?.[1];
    if(name)return box(source,name,options);
    return;
  }
  if(token==='tikz'&&has(env,'tikz')){
    const node=/^\\tikz\s*(?:\\node|\\path\s+node)\s*\[(draw|circle,\s*draw|draw,\s*circle)\]\s*\{([^{}]+)\}\s*;$/.exec(source);
    if(node&&text(node[2]))return {kind:'node',circle:node[1].includes('circle'),text:node[2]};
  }
  if(token==='DeclarePairedDelimiter'&&has(env,'mathtools')){
    const pair=/^\\DeclarePairedDelimiter\s*\{\\([a-zA-Z]+)\}\s*\{(\\[a-zA-Z]+|[|(])\}\s*\{(\\[a-zA-Z]+|[|)])\}\s*\$\\\1(\*?)\{([^$]+)\}\$$/.exec(source);
    if(!pair||options.macroCommands?.has(pair[1])||!simpleMath(pair[5]))return;
    const [,,left,right,star,arg]=pair;
    if(![['\\lvert','\\rvert'],['\\lVert','\\rVert'],['\\langle','\\rangle'],['(',')'],['|','|']].some(([a,b])=>left===a&&right===b))return;
    return {kind:'pair',latex:(star?'\\left':'')+left+' '+arg+' '+(star?'\\right':'')+right};
  }
  if(token==='newgeometry'){
    const scope=literalGeometryScope(source,env);
    if(scope&&!scope.following)return {kind:'geometry',left:scope.left,text:scope.text};
  }
  if(token==='newfontfamily'&&has(env,'fontspec')){
    const font=/^\\newfontfamily\s*\\([a-zA-Z]+)\s*\{(Latin Modern (?:Sans|Roman|Mono))\}\s*\{\\\1\s+([^{}]+)\}$/.exec(source);
    if(font&&!options.macroCommands?.has(font[1])&&text(font[3]))return {kind:'font',font:font[2],text:font[3]};
  }
  const command=options.macroCommands?.get(token);
  if(command?.print&&has(env,command.package))return printedList(source,command,env);
  if(command?.package&&['adjustbox','rotatebox','makecell','chemfig','includepdf','includesvg'].includes(token))
    return literalCommand(source,command);
}

// A derived label is never serialized. Reparse edited literal fields and
// require the exact same structure and boundaries around every replacement.
export function packageContent(source,preview,options){
  if(!preview?.fields?.length)return;
  const taskBody=preview.kind==='tasks';
  const parse=text=>packagePreview(text,taskBody?{...options,taskBody}:options);
  const current=parse(source);
  if(current?.kind!==preview.kind||!current.fields)return;
  const slots=current.fields.map(field=>({...field,kind:'m',present:true,value:source.slice(field.from,field.to)}));
  const environment=taskBody?'tasks':/^\\begin\{([^{}]+)\}/.exec(source)?.[1];
  const name=environment??/\\([a-zA-Z]+)/.exec(source)?.[1];
  if(!name)return;
  return {source,command:{name,kind:environment?'environment':'command'},call:{slots},
    revise(values){
      if(values.length!==slots.length)return null;
      let next='',cursor=0;
      const positions=[];
      for(const [i,{from,to}] of slots.entries()){
        if(from<cursor||to>source.length||!values[i].present)return null;
        next+=source.slice(cursor,from);
        const start=next.length;
        next+=values[i].value;
        positions.push([start,next.length]);
        cursor=to;
      }
      next+=source.slice(cursor);
      const updated=parse(next);
      if(updated?.kind!==current.kind||updated.fields?.length!==slots.length)return null;
      return updated.fields.every(({from,to},i)=>from===positions[i][0]&&to===positions[i][1])?next:null;
    }};
}
