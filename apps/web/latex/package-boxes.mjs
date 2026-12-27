import {commandArguments} from './command-signature.mjs';
import {texLengthToPx} from './images.mjs';

const dimensions=value=>{
  if(!/^(?:\d+(?:\.\d+)?|\.\d+)(?:pt|bp|mm|cm|in|pc)$/.test(value))return;
  const n=texLengthToPx(value);
  return n>0&&n<=4096?n:null;
};
const align=value=>({l:'left',c:'center',r:'right','':'center'})[value];

export function commonCall(command,slots,literal){
  const [a,b,c,d,e]=slots.map(s=>s.value);
  switch(command.package){
    case 'ifthen':{
      const equal=/^\\equal\{([a-zA-Z0-9]*)\}\{([a-zA-Z0-9]*)\}$/.exec(a);
      if(command.name==='ifthenelse'&&equal&&literal(b)&&literal(c))return {kind:'literal',text:equal[1]===equal[2]?b:c};
      break;
    }
    case 'units':
      if(slots[0].present&&!/^\d+(?:\.\d+)?$/.test(a))return;
      if(!/^[a-zA-Z]+$/.test(b))return;
      if(command.name==='unit')return {kind:'literal',text:(a?a+'\u2009':'')+b};
      if(command.name==='unitfrac'&&/^[a-zA-Z]+$/.test(c))return {kind:'fraction',number:a,numerator:b,denominator:c};
      break;
    case 'xfrac':
      if(!slots[0].present&&!slots[2].present&&literal(b)&&literal(d))return {kind:'fraction',numerator:b,denominator:d};
      break;
    case 'relsize':
      if(!literal(b))return;
      if(command.name==='textscale'&&/^(?:\d|\d?\.\d+)$/.test(a)&&+a>=.2&&+a<=4)return {kind:'scaled',scale:+a,text:b};
      if(['textlarger','textsmaller'].includes(command.name)&&/^[1-4]?$/.test(a)){
        const steps=command.name==='textlarger'?[1.2,1.44,1.728,2.074]:[.9,.8,.7,.5];
        return {kind:'scaled',scale:steps[(+a||1)-1],text:b};
      }
      break;
    case 'todonotes':
      if(command.name==='todo'&&a==='inline'&&literal(b))return {kind:'callout',text:b};
      break;
    case 'tcolorbox':
      if(command.name==='tcbox'&&/^(?:colback=white)?$/.test(a)&&literal(b))return {kind:'callout',text:b};
      break;
    case 'dashrule':{
      const pattern=e.trim().split(/\s+/).map(dimensions);
      if(!/^(?:-?(?:\d+(?:\.\d+)?|\.\d+)(?:pt|em|ex))?$/.test(a)||!/^c?$/.test(b)||
        !dimensions(c)||!dimensions(d)||pattern.length!==2||!pattern.every(Boolean))return;
      return {kind:'dash',width:dimensions(c),height:dimensions(d),raise:a,pattern,center:b==='c'};
    }
    case 'makebox':
      if(command.name==='makebox'&&slots[0].present&&literal(b)&&/^[lcr]?$/.test(c)&&literal(d))
        return {kind:'measured',reference:b,text:d,align:align(c)};
      break;
    case 'pbox':{
      if(command.name!=='pbox'||!/^[tbc]?$/.test(a)||b||c||!dimensions(d))return;
      const rows=e.split('\\\\');
      if(rows.length<=30&&rows.every(literal))
        return {kind:'cell',align:'left',width:dimensions(d),vertical:({t:'top',b:'bottom'})[a],rows};
    }
  }
}

const boxNames=/^\\(shadowbox|wshadowbox|doublebox|ovalbox|Ovalbox|eqmakebox|eqframebox|eqparbox)\b/;
function boxes(source,{commands,has,literal}){
  const parts=[],fields=[];
  let i=0;
  while(i<source.length){
    const rest=source.slice(i),name=boxNames.exec(rest)?.[1];
    const def=commands.get(name);
    if(!def?.package||!has(def.package)||parts.length>=32)return;
    const call=commandArguments(rest,def,{requireEnd:false});
    if(!call)return;
    const slot=call.slots.at(-1),params=call.slots.slice(0,-1).map(s=>s.value);
    if(!literal(slot.value))return;
    const part={name,text:slot.value};
    if(name.startsWith('eq')){
      if(name==='eqparbox'){
        if(params.slice(0,3).some(Boolean))return;
        part.tag=params[3];
        part.align='left';
      }else{
        if(!/^[lcr]?$/.test(params[1]))return;
        part.tag=params[0];part.align=align(params[1]);
      }
      if(!/^[a-zA-Z0-9.-]+$/.test(part.tag))return;
    }
    fields.push({from:i+slot.from,to:i+slot.to,label:slot.label});
    i+=call.end;
    const gap=/^\s+/.exec(source.slice(i));
    if(gap){part.space=true;i+=gap[0].length;}
    parts.push(part);
  }
  if(parts.length)return {kind:'boxes',parts,fields};
}

export function commonStructure(source,ctx){
  const {has,owns,literal,field}=ctx;
  if(boxNames.test(source))return boxes(source,ctx);
  let m;
  if(has('framed')&&(m=/^\\begin\{framed\}([^{}]+)\\end\{framed\}$/d.exec(source))&&literal(m[1]))
    return {kind:'frame',text:field(m,1)};
  if(has('graphics')&&!has('graphicx')&&(m=/^\\rotatebox\{(-?\d{1,3})\}\{([^{}]+)\}$/d.exec(source))&&literal(m[2]))
    return {kind:'rotate',angle:+field(m,1,['角度','Angle']),text:field(m,2)};
  if(owns('bookmark','bookmark')&&has('hyperref')&&
     (m=/^\\hypertarget\{([a-zA-Z0-9.-]+)\}\{([^{}]+)\}\\bookmark\[dest=\1(?:,level=\d)?\]\{([^{}]+)\}$/d.exec(source))&&
     literal(m[2])&&literal(m[3])){
    const text=field(m,2);
    field(m,3,['书签标题','Bookmark title']);
    return {kind:'literal',text};
  }
  if((m=/^\\begin\{figure\}(?:\[([htbp!]+)\])?\\(subcaptionbox|captionbox)\{([^{}]+)\}(?:\[([^\]]+)\](?:\[([lcr])\])?)?\{([^{}]+)\}\\end\{figure\}$/d.exec(source))&&
    owns(m[2],m[2]==='subcaptionbox'?'subcaption':'caption')&&literal(m[3])&&literal(m[6])&&(!m[4]||dimensions(m[4])))
    return {kind:'float',name:'figure',placement:m[1]||'tbp',onlySub:m[2]==='subcaptionbox',
      caption:field(m,3,['题注','Caption']),width:dimensions(m[4]),align:align(m[5]||''),text:field(m,6)};
}
