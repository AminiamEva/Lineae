import {pdfjs} from './pdf.mjs';
import {editableSubset} from './editable-subset.mjs';

// Use PDF.js for graphics state, including nested forms, TJ positioning,
// page rotation and font matrices. Divert ordinary text *before* the paint
// operation. No page image, glyph mask or hit surface is mounted in the editor.
function readFonts(api,page,ops,fonts){
  let font;
  const stack=[];
  for(let j=0;j<ops.fnArray.length;j++){
    const k=ops.fnArray[j],a=ops.argsArray[j];
    if(k===api.OPS.save||k===api.OPS.paintFormXObjectBegin)stack.push(font);
    if(k===api.OPS.restore||k===api.OPS.paintFormXObjectEnd)font=stack.pop();
    if(k===api.OPS.setFont){
      const face=page.commonObjs.get(a[0]);
      if(!fonts.has(face.loadedName))fonts.set(face.loadedName,{face,chars:new Map(),pairs:new Map(),kern:new Map()});
      font=fonts.get(face.loadedName);
    }
    if(k===api.OPS.showText&&font){
      for(const g of a[0])if(typeof g!=='number')font.chars.set(g.fontChar,g);
    }
  }
}

// Ship only nonempty strips of non-text artwork (rules, diagrams, images).
function artwork(canvas,scale){
  const {width,height}=canvas,context=canvas.getContext('2d');
  const image=context.getImageData(0,0,width,height);
  const {data}=image;
  const parts=[];
  let left=width,right=-1,top=0;
  for(let y=0;y<=height;y++){
    let start=0,end=width-1;
    const at=y*width*4+3;
    while(start<width&&!data[at+4*start])start++;
    if(start<width){
      while(!data[at+4*end])end--;
      if(right===-1)top=y;
      left=Math.min(left,start);right=Math.max(right,end);
    }else if(right>=0){
      const part=document.createElement('canvas');
      part.width=right-left+1;part.height=y-top;
      // A GPU drawImage round trip can change translucent edge colors.
      // Transfer the same decoded samples used to determine the crop.
      part.getContext('2d',{willReadFrequently:true}).putImageData(image,-left,-top,left,top,part.width,part.height);
      Object.assign(part.style,{position:'absolute',left:left/scale+'px',top:top/scale+'px',
        width:part.width/scale+'px',height:part.height/scale+'px'});
      parts.push(part);
      right=-1;left=width;
    }
  }
  return parts;
}

// A plain wrapped bitmap may stay the original editable image only if its
// decoded RGBA bytes agree with the image being painted. A matching size,
// filename or neighbouring paragraph alone never establishes ownership.
function bindPictures(ctx,scale,available){
  const placed=[];
  if(!available.length)return placed;
  const resize=ctx.scale,draw=ctx.drawImage;
  let candidate;
  ctx.scale=function(x,y){
    candidate=null;
    if(x>0&&y<0){
      const w=Math.round(1/x),h=Math.round(-1/y),m=this.getTransform();
      if(!m.b&&!m.c&&m.a>0&&m.d<0&&available.some(v=>v.img.naturalWidth===w&&v.img.naturalHeight===h))
        candidate={w,h,m};
    }
    return resize.call(this,x,y);
  };
  ctx.drawImage=function(bitmap,...args){
    const box=candidate;
    candidate=null;
    if(box&&args.length===8&&args[0]===0&&args[1]===0&&args[2]===box.w&&args[3]===box.h&&
        bitmap.width===box.w&&bitmap.height===box.h&&this.globalAlpha===1&&this.filter==='none'){
      const {w,h,m}=box;
      const pixels=image=>{
        const canvas=document.createElement('canvas');
        canvas.width=w;canvas.height=h;
        const read=canvas.getContext('2d');
        read.drawImage(image,0,0);
        return read.getImageData(0,0,w,h).data;
      };
      const native=pixels(bitmap);
      const match=available.filter(({img})=>{
        if(img.naturalWidth!==w||img.naturalHeight!==h)return false;
        const source=pixels(img);
        return native.every((v,i)=>v===source[i]);
      });
      if(match.length===1){
        placed.push({pos:match[0].pos,x:m.e/scale,y:(m.f+m.d)/scale,width:m.a/scale,height:-m.d/scale});
        available.splice(available.indexOf(match[0]),1);
        return;
      }
    }
    return draw.call(this,bitmap,...args);
  };
  return placed;
}

// PDF transparency groups use private canvases before being translated
// into the page. Carry their text through the same transform as the artwork.
function captureCanvases(){
  const children=new WeakMap();
  let capture;
  function track(ctx,items){
    const draw=ctx.drawImage;
    ctx.drawImage=function(source,...args){
      const nested=children.get(source);
      if(nested?.length){
        const m=this.getTransform();
        if(args.length!==2||m.a!==1||m.d!==1||m.b||m.c)
          throw new Error('Unsupported TeX transparency group transform');
        for(const glyph of nested)items.push({...glyph,x:glyph.x+m.e+args[0],y:glyph.y+m.f+args[1],
          alpha:glyph.alpha*this.globalAlpha});
      }
      return draw.call(this,source,...args);
    };
    ctx.fillText=function(c,x,y){
      capture(this,items,c,x,y);
    };
  }
  class CanvasFactory{
    create(width,height){
      const canvas=document.createElement('canvas');
      const context=canvas.getContext('2d',{willReadFrequently:true}),items=[];
      children.set(canvas,items);
      track(context,items);
      this.reset({canvas},width,height);
      return {canvas,context};
    }
    reset({canvas},width,height){
      if(!(width>0&&height>0)||width*height>16000000)throw new Error('Unsupported group dimensions');
      canvas.width=width;
      canvas.height=height;
      children.get(canvas).length=0;
    }
    destroy({canvas}){
      canvas.width=canvas.height=0;
      children.delete(canvas);
    }
  }
  return {CanvasFactory,begin(ctx,items,record){capture=record;track(ctx,items);}};
}

async function capture(api,page,fonts,scale,current,available,canvases){
  const viewport=page.getViewport({scale:scale*96/72}),ops=await page.getOperatorList({annotationMode:0});
  if(!current())return;
  if(!(viewport.width>0&&viewport.height>0)||Math.max(viewport.width,viewport.height)>16384||
      viewport.width*viewport.height>16000000)throw new Error('Unsupported page dimensions');
  readFonts(api,page,ops,fonts);
  const canvas=document.createElement('canvas'),glyphs=[];
  canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const pictures=bindPictures(ctx,scale,available);
  const metrics=document.createElement('canvas').getContext('2d');
  canvases.begin(ctx,glyphs,(ctx,items,c,x,y)=>{
    const match=/([\d.]+)px ["']?(g_[a-zA-Z0-9_]+)\b/.exec(ctx.font);
    const font=fonts.get(match?.[2]),glyph=font?.chars.get(c);
    if(!glyph||!font.face.data||typeof ctx.fillStyle!=='string')throw new Error('Unresolved native text run');
    const m=ctx.getTransform(),p=m.transformPoint({x,y}),size=Number(match[1]);
    const unit=size/(scale*100);
    if(!font.advances)font.advances=new Map();
    if(!font.advances.has(c)){
      metrics.font='100px '+font.face.loadedName;
      font.advances.set(c,metrics.measureText(c).width);
    }
    items.push({page:page.pageNumber,x:p.x,y:p.y,
      a:m.a*unit,b:m.b*unit,c:m.c*unit,d:m.d*unit,
      color:ctx.fillStyle,alpha:ctx.globalAlpha,font,code:c,unicode:glyph.unicode??c,
      advance:font.advances.get(c)});
  });
  await page.render({canvasContext:ctx,viewport,background:'rgba(0,0,0,0)',annotationMode:0}).promise;
  if(!current())return;
  for(const glyph of glyphs){glyph.x/=scale;glyph.y/=scale;}
  const parts=artwork(canvas,scale);
  canvas.width=canvas.height=0;
  return {width:viewport.width/scale,height:viewport.height/scale,parts,pictures,glyphs};
}

export async function compiledPages(bytes,current,zoom,view){
  const available=[];
  view.state.doc.descendants((node,pos)=>{
    if(node.type.name!=='documentImage'||!node.attrs.wrap)return;
    const img=view.nodeDOM(pos)?.querySelector('.document-image-frame > img');
    if(img?.complete&&img.naturalWidth&&img.naturalWidth*img.naturalHeight<=4000000)available.push({pos,img});
  });
  const {api,base}=await pdfjs();
  if(!current())return;
  const canvases=captureCanvases();
  const task=api.getDocument({CanvasFactory:canvases.CanvasFactory,data:new Uint8Array(bytes),cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',base).href,isEvalSupported:false,enableXfa:false,
    useSystemFonts:false,fontExtraProperties:true});
  const fonts=new Map(),pages=[],faces=[];
  try{
    const doc=await task.promise;
    const scale=Math.max(1,Math.min(3,zoom*(window.devicePixelRatio||1)));
    let pixels=0,glyphCount=0;
    for(let i=1;i<=doc.numPages;i++){
      if(!current())return;
      const page=await doc.getPage(i),sheet=await capture(api,page,fonts,scale,current,available,canvases);
      if(!sheet)return;
      page.cleanup();
      pixels+=sheet.parts.reduce((sum,p)=>sum+p.width*p.height,0);
      glyphCount+=sheet.glyphs.length;
      if(pixels>64000000||glyphCount>300000||fonts.size>512)throw new Error('Compiled layout exceeds the editor budget');
      pages.push(sheet);
    }
    for(const {glyphs} of pages){
      for(let i=1;i<glyphs.length;i++){
        const left=glyphs[i-1],right=glyphs[i];
        if(left.font!==right.font||left.a<=0||left.b||left.a!==right.a||left.y!==right.y||
           !/^[A-Za-z\ufb00-\ufb04]+$/.test(left.unicode+right.unicode))continue;
        const pair=left.code+right.code,delta=(right.x-left.x)/left.a-left.advance;
        if(Math.abs(delta)>12)continue;
        const pairs=left.font.pairs;
        if(!pairs.has(pair))pairs.set(pair,[]);
        pairs.get(pair).push(delta);
      }
    }
    for(const [id,font] of fonts){
      if(!font.chars.size||!font.face.data)continue;
      const subset=editableSubset(font.face.data,font);
      if(!subset)throw new Error('Unsupported native font encoding');
      font.family='Lineae_'+id;
      faces.push(new FontFace(font.family,subset,{ascentOverride:'80%',descentOverride:'20%',lineGapOverride:'0%'}));
    }
    await Promise.all(faces.map(face=>face.load()));
    if(current())return {pages,faces};
  }finally{await task.destroy();}
}
