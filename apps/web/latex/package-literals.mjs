import {commonCall,commonStructure} from './package-boxes.mjs';
import {staticCommands} from './source-structure.mjs';
import {commandArguments} from './command-signature.mjs';
import {texLengthToPx} from './images.mjs';
import {colorHex,texColor} from './colors.mjs';
import {extensionDisplay,extensionFloats,extensionGrid,extensionTree} from './package-structures.mjs';

const content=['内容','Contents'],title=['标题','Title'],note=['注释','Note'];
const literal=value=>value?.trim()&&value.length<=1024&&!/[\\{}%&#$\^_~\r\n]/.test(value);
const size=value=>/^(?:\d+(?:\.\d+)?|\.\d+)(?:em|ex|pt|bp|mm|cm|in|pc)$/.test(value)&&parseFloat(value)<=200
  ?value.replace(/bp$/,'pt'):null;
// A CSS hanging indent exactly describes one unindented first line.
// Computed dimensions and other hangafter values need TeX line breaking.
export function hangingIndent(source){
  const match=/^\\hangpara\{([^{}]+)\}\{1\}$/.exec(source);
  return match&&size(match[1]);
}
const safePath=value=>value?.length<=1024&&/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[\p{L}\p{N} ._/-]+$/u.test(value);

// Literal project inputs only. No filesystem lookup, expression evaluator or
// implicit recursive TeX expansion. A missing resource stays editable as source.
function resource(name,values){
  const [a,b,c]=values;
  if(name==='import'&&!a&&b.endsWith('/')&&safePath(b+c)&&safePath(c))
    return {kind:'import',path:/\.tex$/i.test(c)?b+c:b+c+'.tex'};
  if(name==='verbatimtabinput'&&/^(?:[1-9]|1[0-6])?$/.test(a)&&safePath(b))
    return {kind:'listing',path:b,tabs:+a||8};
  if(name==='listinginput'&&/^(?:[1-9]\d{0,3})?$/.test(a)&&/^\d{1,6}$/.test(b)&&safePath(c))
    return {kind:'listing',path:c,start:+b,interval:+a||1};
  if(name==='pgfplotstabletypeset'&&safePath(b)){
    let comma=false,columns;
    if(a){
      const options=/^col sep\s*=\s*comma(?:\s*,\s*columns\s*=\s*\{([A-Za-z0-9, ]+)\})?$/.exec(a);
      if(!options)return;
      comma=true;
      columns=options[1]?.split(',').map(s=>s.trim());
    }
    return {kind:'data',path:b,comma,columns};
  }
}

export function projectTextPreview(view,text){
  if(text.includes('\uFFFD')||text.includes('\0'))return;
  if(view.kind==='import')return literal(text.trim())?{kind:'literal',text:text.trim()}:null;
  const lines=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  if(lines.length>500||lines.some(line=>line.length>2048))return;
  if(view.kind==='listing')return {...view,lines};
  const rows=lines.map(line=>line.trim().split(view.comma?/\s*,\s*/:/\s+/));
  const header=rows.shift();
  if(!rows.length||header.length>24||new Set(header).size!==header.length||
      !header.every(key=>/^[a-zA-Z][a-zA-Z0-9]*$/.test(key))||
      !rows.every(row=>row.length===header.length&&row.every(cell=>/^-?\d{1,7}(?:\.\d{1,2})?$/.test(cell))))return;
  if(view.kind==='rowcount')return {kind:'literal',text:String(rows.length)};
  const columns=view.columns??header;
  const order=columns.map(name=>header.indexOf(name));
  if(order.length>24||order.includes(-1))return;
  return {kind:'grid',rows:[columns,...rows.map(row=>order.map(i=>row[i]))]};
}

function simpleCall(command,slots,options){
  const values=slots.map(slot=>slot.value),[a,b,c,d]=values;
  switch(command.name){
    case 'ifbool':case 'iftoggle':{
      const selected=command.flags?.get(command.name+':'+a);
      if(selected===undefined||![b,c].every(s=>literal(s)&&/^[a-zA-Z0-9]+(?: [a-zA-Z0-9]+)*[.!?]?$/.test(s)))return;
      const {from,to,value}=slots[selected?1:2];
      return {kind:'conditional',text:value,fields:[{from,to,label:content}]};
    }
    case 'ruby':if(literal(a)&&literal(b))return {kind:'ruby',text:a,reading:b};break;
    case 'keys':case 'menu':case 'directory':{
      const sep=a||({keys:'+',menu:'>',directory:'/'}[command.name]);
      if(!/^[+>/|,;:]$/.test(sep)||!literal(b))return;
      const parts=b.split(sep).map(v=>v.trim());
      if(parts.length<=32&&parts.every(literal))return {kind:command.name,parts};
      break;
    }
    case 'textls':
      if(/^-?\d{1,3}$/.test(a)&&+a>=-200&&literal(b))return {kind:'tracking',text:b,space:+a/1000};
      break;
    case 'contour':{
      if(!/^(?:[1-9]\d?|auto)?$/.test(a)||!literal(c)||!literal(b))return;
      const color=texColor(b,options.colors);
      const hex=color?colorHex(color):({red:'#ff0000',blue:'#0000ff',black:'#000000',white:'#ffffff',green:'#00ff00'})[b];
      if(typeof hex==='string')return {kind:'contour',text:c,color:hex};
      break;
    }
    case 'trimbox':case 'clipbox':{
      if(slots[0].present||!literal(c))return;
      const trim=b.trim().split(/\s+/).map(size);
      if(trim.length===4&&trim.every(Boolean))return {kind:'trim',clip:command.name==='clipbox',trim,text:c};
      break;
    }
    case 'collectbox':
      if(!slots[0].present&&!slots[2].present&&literal(d)){
        if(b==='\\BOXCONTENT')return {kind:'literal',text:d};
        if(b==='\\fbox{\\BOXCONTENT}')return {kind:'node',text:d};
      }
      break;
    case 'tabto':{
      const stop=size(b)&&texLengthToPx(b);
      if(!slots[0].present&&stop>0&&stop<=4096)return {kind:'tab',stop};
      break;
    }
    case 'pgftext':if(!a&&literal(b))return {kind:'literal',text:b};break;
    case 'AddToShipoutPictureFG':{
      const raised=/^\\AtPageLowerLeft\{\\raisebox\{([^{}]+)\}\{([^{}]+)\}\}$/.exec(b);
      if(slots[0].present&&raised&&size(raised[1])&&literal(raised[2]))return {kind:'deferred',text:raised[2]};
      break;
    }
    case 'afterpage':case 'AddThispageHook':case 'AddEverypageHook':
      if(literal(a))return {kind:'deferred',text:a};
      break;
    default:return resource(command.name,values)??commonCall(command,slots,literal);
  }
}

function dateText(match,env){
  if(env.packages.some(p=>['babel','polyglossia','datetime2'].includes(p.name)||p.name==='datetime'&&p.options.length)||
    /\\(?:shortdate|longdate|setdefaultdate|newdateformat|showdowfalse)\b/.test(env.preamble))return;
  const [,short,day,month,year]=match;
  const date=new Date(Date.UTC(+year,+month-1,+day));
  if(date.getUTCDate()!==+day||date.getUTCMonth()!==+month-1||+year<1583)return;
  const format=short?'short':'long';
  const part=key=>date.toLocaleDateString('en-GB',{timeZone:'UTC',[key]:format});
  const suffix=+day>=11&&+day<=13?'th':(['th','st','nd','rd'][+day%10]??'th');
  return {kind:'date',weekday:part('weekday'),day:String(+day),suffix,month:part('month'),year};
}

function notes(source,has,field){
  const match=has('endnotes')&&/^([^\\{}]*)\\endnote(?:\[(\d+)\])?\{([^{}]+)\}\\theendnotes$/d.exec(source)||
    has('tablefootnote')&&/^\\begin\{table\}(?:\[[htbp!]+\])?([^\\{}]*)\\tablefootnote(?:\[(\d+)\])?\{([^{}]+)\}\\end\{table\}$/d.exec(source);
  if(match&&literal(match[1])&&literal(match[3]))
    return {kind:'notes',end:source.endsWith('\\theendnotes'),text:field(match,1),notes:[{mark:match[2],text:field(match,3,note)}]};
  if(has('footnote')===has('footnotehyper'))return;
  const saved=/^\\begin\{savenotes\}([^\\{}]*)(.+)\\end\{savenotes\}$/d.exec(source);
  if(!saved||!literal(saved[1]))return;
  const text=field(saved,1),notes=[];
  const re=/\\footnote(?:\[(\d+)\])?\{([^{}]+)\}/dy;
  let offset=saved.indices[2][0];
  while(offset<saved.indices[2][1]){
    re.lastIndex=offset;
    const item=re.exec(source);
    if(!item||!literal(item[2])||notes.length>=32)return;
    notes.push({mark:item[1],text:field(item,2,note)});
    offset=re.lastIndex;
  }
  return {kind:'notes',text,notes};
}

function compound(source,ctx){
  const {has,field,env,owns}=ctx;
  let m;
  if(owns('foreignlanguage','babel')&&env.packages.some(p=>p.name==='babel'&&p.options.join(',')==='english')&&
    (m=/^\\selectlanguage\{english\}\\foreignlanguage\{english\}\{([^{}]+)\}$/d.exec(source))&&literal(m[1]))
    return {kind:'literal',text:field(m,1)};
  if(owns('AddToShipoutPictureFG','eso-pic')&&(m=/^\\AddToShipoutPictureFG\*\{\\AtPageCenter\{([^{}]+)\}\}$/d.exec(source))&&literal(m[1]))
    return {kind:'deferred',text:field(m,1)};
  if(owns('zsavepos','zref-savepos')&&owns('zposx','zref-savepos')&&
      (m=/^\\zsavepos\{([a-zA-Z0-9.-]+)\}([^\\]+)\\ifnum\\zposx\{\1\}>0\s+([^\\]+)\\fi$/d.exec(source))&&literal(m[2])&&literal(m[3]))
    return {kind:'position',text:field(m,2),positive:field(m,3,['条件内容','Conditional text'])};
  if(has('refcount')&&(m=/^\\setrefcountdefault\{([^{}]+)\}\\get(page)?refnumber\{([A-Za-z0-9:.-]+)\}$/d.exec(source))&&literal(m[1]))
    return {kind:'reference',fallback:field(m,1,['默认值','Default value']),page:Boolean(m[2]),key:field(m,3,['标签','Label'])};
  if(has('totcount')){
    if((m=/^\\newtotcounter\{([a-zA-Z]+)\}$/d.exec(source)))return {kind:'register',name:field(m,1,['计数器','Counter'])};
    if((m=/^\\total\{([a-zA-Z]+)\}$/.exec(source)))return {kind:'total',name:m[1]};
  }
  if(has('aliascnt')&&(m=/^\\arabic\{([a-zA-Z]+)\}$/d.exec(source)))
    return {kind:'counter',name:field(m,1,['计数器','Counter']),arabic:true};
  if(has('chngcntr')&&(m=/^\\the(figure|table|section|equation)$/.exec(source)))return {kind:'counter',name:m[1]};
  if(has('xsim')&&source==='\\printsolutions'&&ctx.printed)return {kind:'solutions'};
  if(has('ocgx2')){
    if((m=/^\\begin\{ocg\}\{([^{}]+)\}\{([a-zA-Z0-9.-]+)\}\{([01])\}([^{}]+)\\end\{ocg\}$/d.exec(source))&&literal(m[1])&&literal(m[4]))
      return {kind:'layer',name:m[1],key:m[2],visible:m[3]==='1',text:field(m,4)};
    if((m=/^\\switchocg\{([a-zA-Z0-9.-]+)\}\{([^{}]+)\}$/d.exec(source))&&literal(m[2]))
      return {kind:'switch',key:m[1],text:field(m,2)};
  }
  if(owns('formatdate','datetime')&&(m=/^(\\shortdate)?\\formatdate\{(\d\d?)\}\{(\d\d?)\}\{(\d{4})\}$/d.exec(source))){
    field(m,2,['日','Day']);field(m,3,['月','Month']);field(m,4,['年','Year']);
    return dateText(m,env);
  }
  if(owns('scalefont','scalefnt')&&(m=/^\{\\scalefont\{(\d?(?:\.\d+)?)\}([^{}]+)\}([^{}]*)$/d.exec(source))&&
    +m[1]>=.1&&+m[1]<=8&&literal(m[2])&&(!m[3]||literal(m[3])))
    return {kind:'scaled',scale:+field(m,1,['缩放比例','Scale']),text:field(m,2),tail:field(m,3)};
  if(owns('TabPositions','tabto')&&(m=/^\\TabPositions\{([^{}]+)\}([^\\]+)\\tab\s+([^\\]+)$/d.exec(source))){
    const stops=m[1].split(',').map(s=>texLengthToPx(s.trim()));
    if(stops.every((n,i)=>n>(stops[i-1]??0)&&n<4096)&&literal(m[2])&&literal(m[3]))
      return {kind:'tabstop',stops,left:field(m,2),right:field(m,3)};
  }
  if(has('hanging')&&(m=/^\\begin\{hangparas\}\{([^{}]+)\}\{(1)\}(.+)\\end\{hangparas\}$/d.exec(source))&&size(m[1])&&literal(m[3]))
    return {kind:'margin',left:size(m[1]),hanging:true,text:field(m,3)};
  if(has('scrextend')&&(m=/^\\begin\{addmargin\}(?:\[([^\]]+)\])?\{([^{}]+)\}(.+)\\end\{addmargin\}$/d.exec(source))&&
     size(m[1]??m[2])&&size(m[2])&&literal(m[3]))
    return {kind:'margin',left:size(m[1]??m[2]),right:size(m[2]),text:field(m,3)};
  if(has('thmbox')&&(m=/^\\begin\{thmbox\}(?:\[([SML])\])?\{([^{}]+)\}(.+)\\end\{thmbox\}$/d.exec(source))&&literal(m[2])&&literal(m[3]))
    return {kind:'theorem',style:m[1]||'L',title:field(m,2,title),text:field(m,3)};
  if(has('preview')&&(m=/^\\begin\{preview\}(.+)\\end\{preview\}$/d.exec(source))&&literal(m[1]))
    return {kind:'literal',text:field(m,1)};
  if(has('textpos')&&(m=/^\\begin\{textblock(\*?)\}\{([^{}]+)\}\(([^,]+),([^)]+)\)(.+)\\end\{textblock\1\}$/d.exec(source))&&literal(m[5])){
    const lengths=m.slice(2,5).map(v=>m[1]?size(v):/^\d{1,2}$/.test(v)?+v*100/16+'%':null);
    if(lengths.every(Boolean))return {kind:'textblock',width:lengths[0],left:lengths[1],text:field(m,5),
      border:env.packages.some(p=>p.name==='textpos'&&p.options.includes('showboxes'))};
  }
  if(has('typearea')&&(m=/^\\recalctypearea\s+(.+)$/d.exec(source))&&literal(m[1]))return {kind:'literal',text:field(m,1)};
  if(owns('newpagecolor','pagecolor')&&(m=/^\\newpagecolor\{[A-Za-z]+\}\\restorepagecolor\s+(.+)$/d.exec(source))&&literal(m[1]))
    return {kind:'literal',text:field(m,1)};
  if(owns('AddThispageHook','everypage')&&(m=/^\\AddThispageHook\{([^{}]+)\}(.+)$/d.exec(source))&&literal(m[1])&&literal(m[2]))
    return {kind:'deferred',text:field(m,1),tail:field(m,2)};
  if(owns('pgftext','pgf')&&(m=/^\\begin\{pgfpicture\}\\pgftext(?:\[at=\{\\pgfpoint\{([^{}]+)\}\{([^{}]+)\}\}\])?\{([^{}]+)\}\\end\{pgfpicture\}$/d.exec(source))&&
     (!m[1]||size(m[1])&&size(m[2]))&&literal(m[3]))return {kind:'literal',text:field(m,3)};
  if(owns('tdplotsetmaincoords','tikz-3dplot')&&(m=/^\\tdplotsetmaincoords\{(-?\d{1,3})\}\{(-?\d{1,3})\}\\tdplotmain(theta|phi)$/d.exec(source))){
    const theta=field(m,1,['极角','Polar angle']),phi=field(m,2,['方位角','Azimuth']);
    return {kind:'literal',text:m[3]==='phi'?phi:theta};
  }
  if(owns('pgfkeys','pgfkeys')&&owns('pgfkeysvalueof','pgfkeys')&&
     (m=/^\\pgfkeys\{(\/[\w/-]+)\/\.initial=([^,{}]+)(?:,\s*\1=([^,{}]+))?\}\\pgfkeysvalueof\{\1\}$/d.exec(source))&&
     literal(m[2])&&(!m[3]||literal(m[3]))){
    const first=field(m,2,['初始值','Initial value']);
    return {kind:'literal',text:field(m,3,['值','Value'])||first};
  }
  if(owns('setkeys','keyval')&&(m=/^\\setkeys\{([a-zA-Z]+)\}\{([a-zA-Z]+)=(?:\{([^{}]+)\}|([^,{}]+))\}\\([a-zA-Z]+)$/d.exec(source))&&literal(m[3]??m[4])){
    const key='\\define@key{'+m[1]+'}{'+m[2]+'}';
    const declaration='\\makeatletter'+key+'{\\def\\'+m[5]+'{#1}}\\makeatother';
    const at=env.preamble.indexOf(declaration);
    if(at>=0&&env.preamble.split(key).length===2&&[...staticCommands(env.preamble)].some(t=>t.index===at))
      return {kind:'literal',text:field(m,m[3]?3:4,['值','Value'])};
  }
  if(owns('DTLloaddb','datatool')&&(m=/^\\DTLloaddb\{([A-Za-z]+)\}\{([^{}]+)\}\\DTLrowcount\{\1\}$/d.exec(source))&&safePath(m[2]))
    return {kind:'rowcount',path:field(m,2,['文件','File']),comma:true};
  return extensionDisplay(source,ctx)??notes(source,has,field)??commonStructure(source,ctx)??extensionFloats(source,ctx)??extensionTree(source,ctx)??extensionGrid(source,ctx);
}

export function extensionPreview(source,options,has){
  const env=options.environmentDefinitions,commands=options.macroCommands;
  if(!commands||source.includes('%'))return;
  for(const [,name] of source.matchAll(/\\([a-zA-Z@]+)/g))
    if(env.aliases?.has(name)||env.commands.has(name)&&
       !(source.startsWith('\\setkeys{')&&source.endsWith('\\'+name)&&name!=='setkeys'&&env.preamble.split('\\'+name).length===2))return;
  const name=/^\\([a-zA-Z]+)(?![a-zA-Z@])/.exec(source)?.[1];
  const command=commands.get(name);
  const owns=(name,pkg)=>commands.get(name)?.package===pkg&&has(pkg);
  if(command?.package&&has(command.package)&&name!=='begin'){
    const call=commandArguments(source,command);
    const simple=call&&simpleCall(command,call.slots,options);
    if(simple&&(simple.kind!=='tab'||options.inline))return simple;
  }
  const environment=/^\\begin\{([^{}]+)\}/.exec(source)?.[1];
  if(environment&&(env.definitions.has(environment)&&!env.floats?.has(environment)||env.aliases?.has(environment)))return;
  const fields=[];
  function field(match,i,label=content){
    if(match[i]){
      const [from,to]=match.indices[i];
      fields.push({from,to,label});
    }
    return match[i];
  }
  const view=compound(source,{env,has,owns,field,literal,commands,taskBody:options.taskBody,printed:options.printed});
  if(view&&fields.length)view.fields=fields;
  return view;
}

// Match a database read with its immediate count in one paragraph. Refuse
// other intervening commands, even if the database names happen to agree.
export function rowCountFile(parts,index,commands){
  const here=parts[index];
  if(!here?.source)return;
  const count=/^\\DTLrowcount\{([A-Za-z]+)\}$/.exec(here.source);
  const direction=count?-1:1;
  let other=index+direction;
  while(parts[other]?.text!==undefined&&literal(parts[other].text))other+=direction;
  const declaration=count?parts[other]?.source:here.source;
  const name=count?.[1]??/^\\DTLrowcount\{([A-Za-z]+)\}$/.exec(parts[other]?.source)?.[1];
  if(!declaration||!name||commands.get('DTLrowcount')?.package!=='datatool')return;
  const token=/^\\(DTLread|DTLloadrawdb|DTLloaddb)\b/.exec(declaration)?.[1];
  const definition=commands.get(token);
  if(definition?.package!=='datatool')return;
  const call=commandArguments(declaration,definition);
  if(!call)return;
  const values=call.slots.map(slot=>slot.value),path=values.at(-1);
  if(!safePath(path))return;
  if(token==='DTLread'){
    const options=values[0].split(',').map(s=>s.trim());
    if(options.length!==2||!options.includes('name='+name)||!options.includes('format=csv'))return;
  }else if(call.slots[0].present||values[1]!==name)return;
  return {kind:'rowcount',path,comma:true,print:Boolean(count)};
}
