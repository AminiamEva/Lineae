import {cellMetrics,markerPattern} from './xe-table-metrics.mjs';
import {SP_PER_BP} from '../src/typesetting/rtex/page-pixels.mjs';

const marker=new RegExp('^'+markerPattern+'$');

// Read the shipout in its native PDF coordinate system. Advances come from
// embedded font widths, TJ adjustments and text matrices, never browser
// font measurement. Unknown text positioning disables mapping, not paint.
export async function xePage(api,page){
  const {OPS:op,Util}=api,viewport=page.getViewport({scale:1});
  const {fnArray, argsArray}=await page.getOperatorList({intent:'print',annotationMode:0});
  const ink=[],marks=[],stack=[],limits=[],rules=[];
  const identity=[1,0,0,1,0,0];
  let s={ctm:viewport.transform,line:identity,x:0,space:0,word:0,rise:0,leading:0,h:1,pen:1,cap:0,mode:0,fill:1,stroke:1};
  let path,clipPending=false,clipText=false,maskDepth=0;
  // An axis-aligned clip can be intersected exactly. A mask, a text
  // outline or a path with holes cannot safely grant a rectangular hit.
  const axial=([a,b,c,d])=>!b&&!c&&a&&d||!a&&!d&&b&&c;
  function clip(bounds,ctm){
    if(!bounds||!axial(ctm)){s.hidden=true;return;}
    const box=Util.getAxialAlignedBoundingBox(bounds,ctm);
    s.clip=s.clip?Util.intersect(s.clip,box):box;
    if(!s.clip)s.hidden=true;
  }
  function endPath(){
    if(clipPending){
      const single=path?.length===1&&path[0].rect&&path[0];
      clip(single?.bounds,s.ctm);
      clipPending=false;
    }
    path=null;
  }
  function obscured(x,y,width,height){
    const r=s.clip;
    return s.hidden||s.mask||r&&(x<r[0]||y<r[1]||x+width>r[2]||y+height>r[3]);
  }
  const matrix=Util.transform;
  function font([id,size]){
    s.face=page.commonObjs.get(id);s.size=size;
  }
  function image(transform){
    const tf=transform?matrix(s.ctm,transform):s.ctm;
    const [a,b,c,d,l,t]=tf;
    const x=l+Math.min(0,a)+Math.min(0,c),y=t+Math.max(0,b)+Math.max(0,d);
    const width=Math.abs(a)+Math.abs(c),up=Math.abs(b)+Math.abs(d);
    // A rotation (including reflection) has perpendicular axes. Skew
    // transforms remain protected, even with the same outer dimensions.
    const skew=Math.abs(a*c+b*d)>Number.EPSILON*8*Math.hypot(a,b)*Math.hypot(c,d);
    const g={image:true,x,y,width,up,down:0,invalid:skew||!Number.isFinite(a*d-b*c)||a*d===b*c||!s.fill||!!s.hidden||!!s.mask};
    // graphicx implements trim + clip as an axis-aligned path in the
    // image's local coordinates. Only the visible intersection is a hit.
    if(s.clip&&!g.invalid){
      const visible=Util.intersect([x,y-up,x+width,y],s.clip);
      if(!visible||visible[2]<=visible[0]||visible[3]<=visible[1])g.invalid=true;
      else{
        g.unclipped=[x,y,width,up];
        g.x=visible[0];g.y=visible[3];
        g.width=visible[2]-g.x;g.up=g.y-visible[1];
      }
    }
    if(b||c||a<0||d>0)g.orientation=[a,b,c,d].join();
    // Express both image axes and their common origin relative to the
    // visible box. Scaling a page then needs no new inverse transform.
    if(!g.invalid&&!axial(tf))g.axes=[a/g.width,b/g.up,c/g.width,d/g.up,
      (l-g.x)/g.width,(t-g.y+g.up)/g.up];
    ink.push(g);
  }
  const move=(x,y)=>{
    s.line=matrix(s.line,[1,0,0,1,x,y]);s.x=0;s.unplaced=false;
  };
  for(let i=0;i<fnArray.length;i++){
    const k=fnArray[i],a=argsArray[i];
    // A soft-mask definition is a separate offscreen drawing. Its
    // glyphs, rules and marked content never enter the page sequence.
    if(maskDepth||k===op.beginGroup&&a[0].smask){
      if(k===op.beginGroup)maskDepth++;
      else if(k===op.endGroup)maskDepth--;
      continue;
    }
    if(k===op.save||k===op.paintFormXObjectBegin||k===op.beginGroup){
      stack.push(s);s={...s};
      if(k===op.paintFormXObjectBegin){
        if(a[0])s.ctm=matrix(s.ctm,a[0]);
        if(a[1])clip(a[1],s.ctm);
      }else if(k===op.beginGroup){
        const {bbox,matrix:tf}=a[0];
        if(bbox)clip(bbox,tf?matrix(s.ctm,tf):s.ctm);
        s.hidden||=!s.fill;
        s.fill=s.stroke=1;
      }
    }else if(k===op.restore||k===op.paintFormXObjectEnd||k===op.endGroup){
      if(!stack.length)return;
      s=stack.pop();
    }else if(k===op.transform)s.ctm=matrix(s.ctm,a);
    else if(k===op.beginMarkedContent){
      const name=a[0]?.name;
      if(name==='LnxStart'||name==='LnxStop'){
        limits.push({name,at:ink.length,mark:marks.length});
        continue;
      }
      const token=marker.exec(name);
      if(!token){
        const image=/^Lnx(\d+)I(\d+)J(\d+)$/.exec(name);
        const open=marks.at(-1);
        if(image&&open?.key===image[1]+'A'&&open.at===ink.length){
          const width=image[2]/65536,height=image[3]/65536;
          open.viewport=!('viewport' in open)&&width>0&&height>0&&Number.isFinite(width+height)?{width,height}:null;
        }
        continue;
      }
      const [sx,b,c,sy,x,y]=s.ctm;
      if(b||c||sx<=0||sy>=0)continue;
      marks.push({key:token[1]+token[2],at:ink.length,rule:rules.length,x,y,
        up:-sy*token[3]/SP_PER_BP,down:-sy*token[4]/SP_PER_BP,
        ...(token[7]?{grid:cellMetrics(token,sx,-sy)}:{}),em:-sy*token[5]/SP_PER_BP,width:sx*token[6]/SP_PER_BP});
    }else if(k===op.setLineWidth)s.pen=a[0];
    else if(k===op.setLineCap)s.cap=a[0];
    else if(k===op.setTextRenderingMode)s.mode=a[0];
    else if(k===op.setGState){
      for(const [key,value] of a[0]){
        if(key==='Font')font(value);
        else if(key==='SMask')s.mask=!!value;
        else if(key==='ca')s.fill=value;
        else if(key==='CA')s.stroke=value;
        else if(key==='LW')s.pen=value;
        else if(key==='LC')s.cap=value;
      }
    }else if(k===op.constructPath){
      const [ops,coords,bounds]=a;
      const rect=ops.length===1&&ops[0]===op.rectangle;
      const bar=ops.length===2&&ops[0]===op.moveTo&&ops[1]===op.lineTo&&
        bounds&&(bounds[0]===bounds[2]||bounds[1]===bounds[3]);
      if(ops.length>1&&ops.every(x=>x===op.rectangle)){
        path=ops.map((_,i)=>{
          const [x,y,w,h]=coords.slice(4*i,4*i+4);
          return {rect:true,bounds:[Math.min(x,x+w),Math.min(y,y+h),Math.max(x,x+w),Math.max(y,y+h)]};
        });
      }else path=bounds&&(rect||bar)?[{bounds,rect}]:null;
    }else if(k===op.clip||k===op.eoClip){
      clipPending=true;
    }else if(k===op.stroke||k===op.closeStroke||k===op.fill||k===op.eoFill||
        k===op.fillStroke||k===op.eoFillStroke||k===op.closeFillStroke||k===op.closeEOFillStroke){
      // Only axis-aligned rules own a rectangular extent. A butt cap
      // stops at the endpoint, a round or projecting cap extends past it.
      const stroke=k!==op.fill&&k!==op.eoFill&&s.stroke>0;
      const fill=k!==op.stroke&&k!==op.closeStroke&&s.fill>0;
      if(path&&axial(s.ctm)&&!s.mask&&!s.hidden)for(const {rect,bounds} of path){
        if(!stroke&&!(rect&&fill))continue;
        const [x,y,w,h]=Util.getAxialAlignedBoundingBox(bounds,s.ctm);
        const pen=stroke?s.pen/2:0,extend=rect||s.cap;
        const dx=extend||x===w?pen*Math.abs(s.ctm[0]||s.ctm[2]):0;
        const dy=extend||y===h?pen*Math.abs(s.ctm[3]||s.ctm[1]):0;
        const r=[x-dx,y-dy,w+dx,h+dy];
        const area=s.clip?Util.intersect(r,s.clip):r;
        if(area)rules.push({x:area[0],y:area[3],up:area[3]-area[1],down:0,width:area[2]-area[0]});
      }
      endPath();
    }else if(k===op.endPath)endPath();
    else if(k===op.beginText){s.line=identity;s.x=0;s.unplaced=false;}
    else if(k===op.endText&&clipText){s.hidden=true;clipText=false;}
    else if(k===op.setFont)font(a);
    else if(k===op.setTextMatrix){s.line=a;s.x=0;s.unplaced=false;}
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
      if(!face)return;
      if(size===0)continue;
      if(face.vertical||size<0||!(h>0))s.unplaced=true;
      if(s.mode&4)clipText=true;
      const tf=matrix(s.ctm,s.line);
      const [sx,b,c,sy]=tf;
      const mode=s.mode&3;
      const visible=(mode===0||mode===2)&&s.fill>0||(mode===1||mode===2)&&s.stroke>0;
      let first=true,adjusted=false;
      for(const g of a[0]){
        if(typeof g==='number'){s.x-=g*size*h/1000;adjusted=true;continue;}
        const [x,y]=Util.applyTransform([s.x,s.rise],tf);
        const width=g.width*size*h*(face.fontMatrix?.[0]??.001);
        const em=-sy*size;
        ink.push({x,y,width:sx*width,text:g.unicode,first,adjusted:!first&&adjusted,font:face.name?.replace(/^[A-Z]{6}\+/,''),em,
          up:em*face.ascent,down:-em*face.descent,invalid:!!(b||c||sx<=0||sy>=0||!visible||s.unplaced||
            obscured(x,y-em*face.ascent,sx*width,em*(face.ascent-face.descent))||
            !Number.isFinite(face.ascent+face.descent)||face.isType3Font||g.accent||!g.unicode)});
        first=false;adjusted=false;
        s.x+=width+(s.space+(g.isSpace?s.word:0))*h;
      }
    }else if(k===op.paintImageXObject||k===op.paintInlineImageXObject||k===op.paintJpegXObject||
        k===op.paintImageMaskXObject||k===op.paintSolidColorImageMask)image();
    else if(k===op.paintImageXObjectRepeat||k===op.paintImageMaskXObjectRepeat){
      const [,sx,sy,positions]=a,mask=k===op.paintImageMaskXObjectRepeat;
      const coords=mask?a[5]:positions;
      for(let j=0;j<coords.length;j+=2)
        image([sx,mask?a[2]:0,mask?a[3]:0,mask?a[4]:sy,coords[j],coords[j+1]]);
    }else if(k===op.paintInlineImageXObjectGroup||k===op.paintImageMaskXObjectGroup){
      for(const it of k===op.paintImageMaskXObjectGroup?a[0]:a[1])image(it.transform);
    }else if(k===op.showSpacedText||k===op.nextLineShowText||
        k===op.nextLineSetSpacingShowText)return;
  }
  if(maskDepth||stack.length)return;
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
    if(!!g.unclipped!==!!p.unclipped||g.unclipped?.some((value,j)=>!(Math.abs(value-p.unclipped[j])<=tolerance)))return false;
    return !!g.invalid===!!p.invalid&&g.text===p.text&&g.font===p.font&&g.image===p.image&&g.orientation===p.orientation&&g.em===p.em&&
      g.width===p.width&&Object.is(g.up,p.up)&&Object.is(g.down,p.down)&&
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

// Only expand typographic ligatures. NFKC would also treat full-width
// digits, circled numbers and unit symbols as the same input.
export const xeText=text=>text.replace(/[ﬀ-ﬆ]/gu,c=>c.normalize('NFKC')).normalize('NFC');

// Check against a full, clean PDF from this exact revision before using a
// preamble. PDF advances and TJ offsets are rounded to thousandths of an em.
export function matchesPdf(native,pdf,marks){
  const near=(a,b,em)=>Math.abs(a-b)<=.002+em/1000;
  let cluster='';
  return native.clean.ink.length===pdf.ink.length&&native.probe.marks.length===marks.length&&
    native.clean.ink.every((g,i)=>{
      const p=pdf.ink[i];
      if(p.invalid||p.image||!p.text)return false;
      if(g.cluster){
        cluster+=p.text;
        if(g.cluster.index+1===g.cluster.count){
          if(xeText(cluster)!==xeText(g.cluster.text))return false;
          cluster='';
        }
      }else if(xeText(g.text)!==xeText(p.text))return false;
      return near(g.x,p.x,g.em)&&near(g.y,p.y,g.em)&&near(g.em,p.em,g.em);
    })&&native.probe.marks.every((a,i)=>{
      const b=marks[i];
      return b.key===a.key&&a.at===b.at&&['x','y','width','em','up','down'].every(k=>near(a[k],b[k],a.em));
    });
}
