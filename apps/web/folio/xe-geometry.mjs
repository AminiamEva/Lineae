import {SP_PER_BP} from '../src/typesetting/rtex/page-pixels.mjs';

// Read the shipout in its native PDF coordinate system. Advances come from
// embedded font widths, TJ adjustments and text matrices, never browser
// font measurement. Unknown text positioning disables mapping, not paint.
export async function xePage(api,page){
  const {OPS:op,Util}=api,viewport=page.getViewport({scale:1});
  const {fnArray, argsArray}=await page.getOperatorList({intent:'print',annotationMode:0});
  const ink=[],marks=[],stack=[],limits=[],rules=[];
  const identity=[1,0,0,1,0,0];
  let s={ctm:viewport.transform,line:identity,x:0,space:0,word:0,rise:0,leading:0,h:1,pen:1};
  let path;
  const matrix=Util.transform;
  const move=(x,y)=>{
    s.line=matrix(s.line,[1,0,0,1,x,y]);s.x=0;
  };
  for(let i=0;i<fnArray.length;i++){
    const k=fnArray[i],a=argsArray[i];
    if(k===op.save||k===op.paintFormXObjectBegin){
      stack.push(s);s={...s};
      if(k===op.paintFormXObjectBegin&&a[0])s.ctm=matrix(s.ctm,a[0]);
    }else if(k===op.restore||k===op.paintFormXObjectEnd){
      if(!stack.length)return;
      s=stack.pop();
    }else if(k===op.transform)s.ctm=matrix(s.ctm,a);
    else if(k===op.beginMarkedContent){
      const name=a[0]?.name;
      if(name==='LnxStart'||name==='LnxStop'){
        limits.push({name,at:ink.length,mark:marks.length});
        continue;
      }
      const token=/^Lnx(\d+)([AB])H(\d+)D(\d+)F(\d+)W(\d+)$/.exec(name);
      if(!token)continue;
      const [sx,b,c,sy,x,y]=s.ctm;
      if(b||c||sx<=0||sy>=0)continue;
      marks.push({key:token[1]+token[2],at:ink.length,rule:rules.length,x,y,
        up:-sy*token[3]/SP_PER_BP,down:-sy*token[4]/SP_PER_BP,
        em:-sy*token[5]/SP_PER_BP,width:sx*token[6]/SP_PER_BP});
    }else if(k===op.setLineWidth)s.pen=a[0];
    else if(k===op.constructPath){
      const [ops,,bounds]=a;
      path=bounds&&(ops.length===1&&ops[0]===op.rectangle||
        ops.length===2&&ops[0]===op.moveTo&&ops[1]===op.lineTo)?bounds:null;
    }else if(k===op.stroke||k===op.fill||k===op.eoFill){
      // Horizontal and vertical rules can extend past the font box,
      // particularly in fractions, radicals and matrices.
      if(path&&!s.ctm[1]&&!s.ctm[2]){
        const [x,y,w,h]=Util.getAxialAlignedBoundingBox(path,s.ctm);
        const pen=k===op.stroke?s.pen/2:0;
        const dx=x===w?pen*Math.abs(s.ctm[0]):0,dy=y===h?pen*Math.abs(s.ctm[3]):0;
        rules.push({x:x-dx,y:h+dy,up:h-y+2*dy,down:0,width:w-x+2*dx});
      }
      path=null;
    }else if(k===op.endPath)path=null;
    else if(k===op.beginText){s.line=identity;s.x=0;}
    else if(k===op.setFont){
      s.face=page.commonObjs.get(a[0]);s.size=a[1];
    }else if(k===op.setTextMatrix){s.line=a;s.x=0;}
    else if(k===op.setCharSpacing)s.space=a[0];
    else if(k===op.setWordSpacing)s.word=a[0];
    else if(k===op.setHScale)s.h=a[0]/100;
    else if(k===op.setTextRise)s.rise=a[0];
    else if(k===op.setLeading)s.leading=a[0];
    else if(k===op.moveText||k===op.setLeadingMoveText){
      if(k===op.setLeadingMoveText)s.leading=-a[1];
      move(a[0],a[1]);
    }else if(k===op.nextLine)move(0,-s.leading);
    else if(k===op.showText){
      const {face,size,h}=s;
      if(!face||face.vertical||!(size>0)||!(h>0))return;
      const tf=matrix(s.ctm,s.line);
      const [sx,b,c,sy]=tf;
      let first=true,adjusted=false;
      for(const g of a[0]){
        if(typeof g==='number'){s.x-=g*size*h/1000;adjusted=true;continue;}
        const [x,y]=Util.applyTransform([s.x,s.rise],tf);
        const width=g.width*size*h*(face.fontMatrix?.[0]??.001);
        const em=-sy*size;
        ink.push({x,y,width:sx*width,text:g.unicode,first,adjusted:!first&&adjusted,font:face.name?.replace(/^[A-Z]{6}\+/,''),em,
          up:em*face.ascent,down:-em*face.descent,invalid:!!(b||c||sx<=0||sy>=0||g.accent||!g.unicode)});
        first=false;adjusted=false;
        s.x+=width+(s.space+(g.isSpace?s.word:0))*h;
      }
    }else if(k===op.paintImageXObject||k===op.paintInlineImageXObject||k===op.paintJpegXObject){
      const [width,b,c,d,x,y]=s.ctm;
      ink.push({image:true,x,y,width,up:-d,down:0,invalid:!!(b||c||width<=0||d>=0)});
    }else if(k===op.paintImageXObjectRepeat||k===op.showSpacedText||k===op.nextLineShowText||
        k===op.nextLineSetSpacingShowText)return;
  }
  if(limits.length&&(limits.length!==2||limits[0].name!=='LnxStart'||limits[1].name!=='LnxStop'))return;
  return {width:viewport.width,height:viewport.height,ink,marks,rules,limits};
}

// Instrumentation splits some TJ arrays. xdvipdfmx stores TJ displacements
// in thousandths of an em and coordinates in thousandths of a bp. Only bind
// fully corresponding pages; always take actual glyphs from the clean pass.
export function bindXePage(clean,probe){
  if(!clean||!probe||clean.width!==probe.width||clean.height!==probe.height||clean.ink.length!==probe.ink.length)return false;
  if(clean.rules?.length!==probe.rules?.length||clean.rules?.some((rule,i)=>
    ['x','y','up','width'].some(key=>!(Math.abs(rule[key]-probe.rules[i][key])<=.002))))return false;
  return clean.ink.every((g,i)=>{
    const p=probe.ink[i];
    const tolerance=.002+(g.em??0)/1000;
    return !!g.invalid===!!p.invalid&&g.text===p.text&&g.font===p.font&&g.image===p.image&&g.em===p.em&&
      g.width===p.width&&(!g.image||g.up===p.up)&&
      Math.abs(p.y-g.y)<=tolerance&&(
        Math.abs(p.x-g.x)<=tolerance||
        // A marker splitting [ ... (glyph) -kern (next) ] TJ starts a new
        // PDF text run. Both the glyph advance and the numeric adjustment
        // in the original are quantized to thousandths of an em. Only at
        // that exact split can the clean origin differ by two such units.
        g.adjusted&&p.first&&Math.abs(p.x-g.x)<=tolerance+g.em/1000&&
          probe.marks?.some(m=>m.at===i));
  });
}
