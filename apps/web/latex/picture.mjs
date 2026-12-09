import {groupEnd,sourceStructure} from './source-structure.mjs';
import {supportedMathBody} from './math-environments.mjs';
import atlas from '../assets/fonts/latex-picture/glyphs.json' with {type:'json'};

const point = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)`;
const pair = new RegExp(String.raw`^\(\s*(${point})\s*,\s*(${point})\s*\)`);
const literalLabel = /^[\p{L}\p{M}\p{N} .,:;!?'+=()\-–—]+$/u;
const axisOrSlope = new RegExp('^\\\\(line|vector)\\s*\\(\\s*(-?[0-6])\\s*,\\s*(-?[0-6])\\s*\\)\\s*\\{\\s*('+point+')\\s*\\}$');
const circleCommand = new RegExp('^\\\\circle(\\*)?\\s*\\{\\s*('+point+')\\s*\\}$');
const ovalCommand = new RegExp('^\\\\oval\\s*\\(\\s*('+point+')\\s*,\\s*('+point+')\\s*\\)\\s*(?:\\[([tblr]{1,2})\\])?$');
const boxCommand = new RegExp('^\\\\(?:(makebox|framebox)|dashbox\\s*\\{\\s*('+point+')\\s*\\})\\s*\\(\\s*('+point+')\\s*,\\s*('+point+')\\s*\\)\\s*(?:\\[([tblr]{1,2})\\])?\\s*\\{([\\s\\S]*)\\}$');
const texPoint = 65536;

function pictureLabel(value,positions) {
  const parts=[];
  const span=(from,to)=>positions?positions(from,to):{};
  let cursor=0;
  for(const token of sourceStructure(value)){
    if(token.kind!=='inlineMath'||!token.topLevel||!supportedMathBody(token.latex))return null;
    const text=value.slice(cursor,token.index);
    if(text&&!literalLabel.test(text))return null;
    if(text)parts.push({text,...span(cursor,token.index)});
    parts.push({math:token.latex,...span(token.index+token.value.length,token.end-token.value.length)});
    cursor=token.end;
  }
  const tail=value.slice(cursor);
  if(tail&&!literalLabel.test(tail))return null;
  if(tail)parts.push({text:tail,...span(cursor,value.length)});
  return parts;
}

function gcd(x,y) {
  while(y)[x,y]=[y,x%y];
  return x;
}

function glyphShape(font,slot,x,y) {
  return {x,y,path:font[slot][3]};
}

function strokeShape(axis,x,y,unit,stroke,font) {
  const [,kind,sx,sy,length]=axis;
  const dx=Number(sx), dy=Number(sy), magnitude=Number(length);
  const horizontal=Math.abs(dx), vertical=Math.abs(dy), vector=kind==='vector';
  if(gcd(horizontal,vertical)!==1||magnitude<0||magnitude*unit>16383||
      vector&&(horizontal>4||vertical>4))return null;
  const lineLength=Math.round(magnitude*unit*texPoint);
  const local=sp=>sp/(unit*texPoint);
  if(!horizontal||!vertical){
    const x2=x+dx*magnitude,y2=y-dy*magnitude;
    const shapes=magnitude?[{x,y,x2,y2,stroke}]:[];
    if(vector){
      const slot=dx<0?27:dx>0?45:dy>0?54:63;
      shapes.push(glyphShape(font,slot,x2-(dx>0?local(font[slot][0]):0),y2+(dy>0?local(font[slot][1]):0)));
    }
    return shapes;
  }
  const reflectedY=dx<0?-dy:dy;
  const slot=8*horizontal-9+vertical+(reflectedY<0?64:0);
  if(!font[slot])return null;
  const [w,h]=font[slot];
  if(lineLength/w>1000)return null;
  const right=dx>0,up=dy>0, shapes=[];
  let left=right?0:-w, rise=up?0:h, covered=w;
  const glyph=(id,xOffset,yOffset)=>glyphShape(font,id,x+local(xOffset),y+(up?-1:1)*local(yOffset));
  while(covered<lineLength){
    shapes.push(glyph(slot,left,rise));
    left+=right?w:-w;
    rise+=h;
    covered+=w;
  }
  const tail=lineLength-(covered-w);
  const endRise=rise-h+Math.trunc(h*Math.trunc(tail*1000/w)/1000);
  const endLeft=right?lineLength-w:-lineLength;
  if(lineLength>=w)shapes.push(glyph(slot,endLeft,endRise));
  if(vector){
    const arrow=right ? (
      vertical===1 ? [0,18,42,49,58][horizontal] :
      vertical===2 ? [0,21,45,51,51][horizontal] :
      vertical===3 ? horizontal*16-2 : horizontal*16+7
    ) : horizontal*16-9+2*vertical;
    const arrowSlot=arrow+(reflectedY<0?64:0);
    if(!font[arrowSlot])return null;
    shapes.push(glyph(arrowSlot,endLeft,endRise));
  }
  return shapes;
}

function circleShapes(circle,x,y,unit,font) {
  const dia=Number(circle[2])*unit;
  if(dia<0)return null;
  if(circle[1]||dia<=15.5){
    const slot=(circle[1]?112:96)+Math.max(0,Math.min(15,Math.floor(dia+.5))-1);
    return [glyphShape(font,slot,x,y)];
  }
  const circleIndex=Math.min(10,Math.floor((dia+2)/4));
  const base=4*(circleIndex-1);
  const [width,height]=font[base], scale=unit*texPoint;
  const left=x-height/scale, bottom=y+height/scale;
  return [[2,0,0],[1,width,0],[3,0,-width],[0,width,-width]]
    .map(([slot,dx,dy])=>glyphShape(font,base+slot,left+dx/scale,bottom+dy/scale));
}

function ovalShapes(oval,x,y,unit,stroke,font) {
  const [,w,h,side='']=oval, width=Number(w), height=Number(h);
  const index=Math.min(10,Math.max(1,Math.floor(Math.min(width,height)*unit/4)));
  if(width<=0||height<=0)return null;
  const base=4*(index-1), [diameter,ascent]=font[base];
  const scale=unit*texPoint, gap=(ascent-diameter/2)/scale;
  const dx=(width-diameter/scale)/2,dy=(height-diameter/scale)/2;
  const left=x-width/2, right=x+width/2, top=y-height/2, bottom=y+height/2;
  const l=!side.includes('r'),r=!side.includes('l'),t=!side.includes('b'),b=!side.includes('t');
  const shapes=[];
  for(const [enabled,slot,cx,cy] of [
    [l&&t,3,left,top],[l&&b,2,left,bottom],[r&&t,0,right,top],[r&&b,1,right,bottom],
  ])if(enabled)shapes.push(glyphShape(font,base+slot,cx-gap,cy+gap));
  if(dx>0){
    if(t)shapes.push({x:x-(l?dx:0),y:top,x2:x+(r?dx:0),y2:top,stroke});
    if(b)shapes.push({x:x-(l?dx:0),y:bottom,x2:x+(r?dx:0),y2:bottom,stroke});
  }
  if(dy>0){
    if(l)shapes.push({x:left,y:y-(t?dy:0),x2:left,y2:y+(b?dy:0),stroke});
    if(r)shapes.push({x:right,y:y-(t?dy:0),x2:right,y2:y+(b?dy:0),stroke});
  }
  return shapes;
}

function boxShapes(box,x,y,unit,stroke,positions) {
  const [,kind,dash,w,h,side='',label]=box;
  const width=Number(w),height=Number(h), text=label.trim(), d=stroke/unit;
  const labelStart=box[0].length-label.length-1+label.length-label.trimStart().length;
  const parts=pictureLabel(text,positions&&((from,to)=>positions(labelStart+from,labelStart+to)));
  if(width<0||height<0||width*unit>16383||height*unit>16383||
      /tb|bt|lr|rl|^(.)\1$/.test(side)||!parts)return null;
  const end=x+width,top=y-height,shapes=[];
  if(kind==='framebox')shapes.push(
    {x:x-d,y:top-d/2,x2:end+d,y2:top-d/2,stroke},
    {x:x-d,y:y+d/2,x2:end+d,y2:y+d/2,stroke},
    {x:x-d/2,y:top,x2:x-d/2,y2:y,stroke},
    {x:end+d/2,y:top,x2:end+d/2,y2:y,stroke},
  );
  if(dash!==undefined){
    const step=Number(dash),sp=unit*texPoint;
    if(Math.round(step*sp)<=0||Math.max(width,height)/step>250)return null;
    for(const [length,edge] of [[width,'horizontal'],[height,'vertical']]){
      const count=Math.floor((Math.round(length*sp)+200)/Math.round(step*sp));
      const ranges=[];
      if(count%2===0)ranges.push([0,step/2],[length-step/2,length]);
      const offset=count%2?0:1.5*step;
      for(let n=0;n<(count%2?(count+1)/2:count/2-1);n++)ranges.push([offset+n*2*step,offset+(n*2+1)*step]);
      for(const [a,b] of ranges){
        if(edge==='horizontal')for(const cy of [top,y])shapes.push({x:x+a,y:cy,x2:x+b,y2:cy,stroke});
        else for(const cx of [x,end])shapes.push({x:cx,y:y-a,x2:cx,y2:y-b,stroke});
      }
    }
  }
  if(text)shapes.push({
    x:side.includes('l')?x:side.includes('r')?end:x+width/2,
    y:side.includes('t')?top:side.includes('b')?y:y-height/2,
    ...(parts.some(part=>part.math!==undefined||part.from!==undefined)?{label:parts}:{text:text.replace(/\s+/g,' ')}),
    anchor:side.includes('l')?'start':side.includes('r')?'end':'middle',
    vertical:side.includes('t')?'top':side.includes('b')?'bottom':'middle',
  });
  return shapes;
}

export function kernelPictureUnit(preamble) {
  let unit = 1, stockClass = false;
  // shortcut: certify the kernel provider in literal preambles, expand package and macro provenance before accepting other declarations.
  for (const token of sourceStructure(preamble)) {
    if (token.topLevel && token.kind==='begin' && token.value==='\\begin{document}') break;
    if (token.kind === 'invalid') return null;
    if (!token.topLevel || token.kind === 'blank' || token.kind === 'group') continue;
    const rest = preamble.slice(token.end);
    if (token.value === '\\documentclass') {
      if(stockClass||!/^\s*(?:\[[^\]]*\]\s*)?\{(?:article|book|report|extarticle|extbook|ctexart|ctexbook|ctexrep)\}/.test(rest))return null;
      stockClass=true;
    } else if (/^\\(?:usepackage|RequirePackage)$/.test(token.value)) {
      const names = /^\s*(?:\[[^\]]*\]\s*)?\{([\w,\s-]+)\}/.exec(rest)?.[1];
      if (!names || !names.split(',').every(name=>/^(?:amsmath|amssymb|graphicx|ctex|geometry|fontspec)$/.test(name.trim()))) return null;
    } else if (token.value === '\\setlength') {
      const match = /^\s*\{\s*\\unitlength\s*\}\s*\{\s*(\d+(?:\.\d+)?)\s*(pt|bp|mm|cm|in)\s*\}/.exec(rest);
      if (!match) return null;
      unit = Number(match[1]) * {pt:1,bp:72.27/72,mm:72.27/25.4,cm:72.27/2.54,in:72.27}[match[2]];
    } else return null;
  }
  return stockClass && unit > 0 && unit <= 16383 ? unit : null;
}

export function parsePicture(source,unit=1,editable=false) {
  const match=/^(\s*\\begin\{picture\})([\s\S]*?)\\end\{picture\}\s*$/.exec(source);
  const contents=match?.[2];
  if (contents === undefined) return null;
  const omissions=[];
  let removed=0;
  const input=contents.replace(/\\[\\%]|%[^\r\n]*(?:\r\n|\r|\n|$)/g,(text,start)=>{
    if(!text.startsWith('%'))return text;
    omissions.push({at:start-removed,length:text.length});
    removed+=text.length;
    return '';
  });
  const indexAt=offset=>match[1].length+offset+omissions.reduce((sum,entry)=>sum+(entry.at<=offset?entry.length:0),0);
  let cursor=0, stroke=.4,font=0;
  const take=pattern=>{
    cursor+=input.slice(cursor).match(/^\s*/)[0].length;
    const match=pattern.exec(input.slice(cursor));
    if(match)cursor+=match[0].length;
    return match;
  };
  const coords=()=>{
    const match=take(pair);
    if(!match)return null;
    const values=match.slice(1).map(Number);
    return values.every(value=>Math.abs(value)<=16384)?values:null;
  };
  const size=coords();
  if(!size||size.some(value=>value<=0||value*unit>16383))return null;
  const origin=coords()??[0,0], [width,height]=size;
  const objects=[];
  while(input.slice(cursor).trim()){
    const command=take(/^\\(put|multiput|linethickness|thinlines|thicklines)(?![A-Za-z])/);
    if(!command)return null;
    if(command[1]==='linethickness'){
      const value=take(/^\{\s*(\d+(?:\.\d+)?)\s*pt\s*\}/);
      if(!value||Number(value[1])>12)return null;
      stroke=Number(value[1]);
      continue;
    }
    if(command[1]==='thinlines'||command[1]==='thicklines'){
      font=command[1]==='thicklines'?1:0;
      stroke=font ? .8 : .4;
      continue;
    }
    const initial=coords();
    if(!initial)return null;
    const delta=command[1]==='multiput'?coords():[0,0];
    if(!delta)return null;
    const repeat=command[1]==='multiput'?take(/^\{(\d+)\}/)?.[1]:1;
    if(repeat===undefined||Number(repeat)>1000||objects.length+Number(repeat)>1000)return null;
    const open=take(/^\{/);
    const end=open?groupEnd(input,cursor-1):-1;
    if(end<0)return null;
    const raw=input.slice(cursor,end-1),payload=raw.trim();
    const payloadStart=cursor+raw.length-raw.trimStart().length;
    const positions=editable&&((from,to)=>{
      const first=indexAt(payloadStart+from),last=indexAt(payloadStart+to-1)+1;
      return source.slice(first,last)===payload.slice(from,to)?{from:first,to:last}:{};
    });
    cursor=end;
    const line=axisOrSlope.exec(payload),circle=circleCommand.exec(payload),oval=ovalCommand.exec(payload),box=boxCommand.exec(payload);
    const label=line||circle||oval||box?null:pictureLabel(payload,positions);
    if(!line&&!circle&&!oval&&!box&&!label?.length)return null;
    for(let index=0;index<Number(repeat);index++){
      const x=initial[0]+index*delta[0]-origin[0], y=height-initial[1]-index*delta[1]+origin[1];
      const placed=line?strokeShape(line,x,y,unit,stroke,atlas[font])
        :circle?circleShapes(circle,x,y,unit,atlas[font+2])
        :oval?ovalShapes(oval,x,y,unit,stroke,atlas[font+2])
        :box?boxShapes(box,x,y,unit,stroke,positions):[
          label.some(part=>part.math!==undefined||part.from!==undefined)?{x,y,label}:{x,y,text:payload.replace(/\s+/g,' ')},
        ];
      if(!placed||objects.length+placed.length>1000)return null;
      objects.push(...placed);
    }
  }
  return {width,height,objects};
}

export function pictureLabelChange(before,after,unit=1){
  const preview=parsePicture(before,unit,true),next=parsePicture(after,unit,true);
  if(!preview||!next)return null;
  let first=0,last=before.length,end=after.length;
  if(before===after)return null;
  while(before[first]===after[first])first++;
  while(last>first&&end>first&&before[last-1]===after[end-1]){last--;end--;}
  const matches=(picture,from,to)=>picture.objects.some(item=>item.label?.some(part=>part.from<=from&&part.to>=to));
  return matches(preview,first,last)&&matches(next,first,end)?{from:first,to:last,insert:after.slice(first,end)}:null;
}
