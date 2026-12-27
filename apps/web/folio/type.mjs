import opentype from 'opentype.js';
import roman from '../assets/fonts/latin-modern/lmroman10-regular.otf';
import bold from '../assets/fonts/latin-modern/lmroman10-bold.otf';
import italic from '../assets/fonts/latin-modern/lmroman10-italic.otf';
import both from '../assets/fonts/latin-modern/lmroman10-bolditalic.otf';
import sans from '../assets/fonts/latin-modern/lmsans10-regular.otf';
import mono from '../assets/fonts/latin-modern/lmmono10-regular.otf';
import caps from '../assets/fonts/latin-modern/lmromancaps10-regular.otf';
import {resolveImage} from './files.mjs';

const faces=[roman,bold,italic,both,sans,mono,caps].map(bytes=>opentype.parse(bytes.slice().buffer));
const canvas=document.createElement('canvas'),pen=canvas.getContext('2d');
export const rawFont='13px Consolas, monospace';
export function typography(math,read,redraw){
  const cache=new Map(),images=new Map();
  const metrics={
    math,
    raw(text){pen.font=rawFont;return pen.measureText(text).width;},
    glyph(text,size,style){
      const key=style+'|'+size+'|'+text;
      if(cache.has(key))return cache.get(key);
      const face=faces[style];
      const glyph=text.length===1&&text!=='\n'?face.charToGlyph(text):null;
      const native=glyph?.index>0;
      const font=(style&2?'italic ':'')+(style&1?'bold ':'')+size+'px "Songti SC","SimSun","Noto Serif CJK SC",serif';
      if(!native)pen.font=font;
      const item={text,size,style,font,gid:native?glyph.index:null,
        width:text==='\n'?0:native?glyph.advanceWidth*size/face.unitsPerEm:pen.measureText(text).width,
        height:size*1.22,ascent:size*.92};
      if(native)item.outline=new Path2D(glyph.getPath(0,0,size).toPathData(4));
      if(cache.size>=6000)cache.clear();
      cache.set(key,item);return item;
    },
    pair(a,b){
      if(a.style!==b.style||!a.gid||!b.gid)return 0;
      return faces[a.style].getKerningValue(a.gid,b.gid)*b.size/faces[a.style].unitsPerEm;
    },
    image(path){
      const {project,source}=read();
      const file=resolveImage(project,path,source);
      if(!file)return null;
      const prior=images.get(path);
      if(prior?.file===file)return prior.ratio;
      const image=new Image(),url=URL.createObjectURL(file);
      const entry={file,image};
      images.set(path,entry);
      image.onload=()=>{
        URL.revokeObjectURL(url);
        if(images.get(path)!==entry)return;
        entry.ratio=image.naturalHeight/image.naturalWidth;
        redraw();
      };
      image.onerror=()=>URL.revokeObjectURL(url);
      image.src=url;
      return null;
    },
    clear(){images.clear();},
    loaded(path){return images.get(path)?.ratio?images.get(path).image:null;},
  };
  return metrics;
}
export function ink(ctx,g,x,baseline){
  if(g.text==='\n')return;
  if(g.outline){
    ctx.translate(x,baseline);
    ctx.fill(g.outline);
    ctx.translate(-x,-baseline);
  }else{
    ctx.font=g.font;ctx.fillText(g.text,x,baseline);
  }
  if(g.underline)ctx.fillRect(x,baseline+2,g.width,1);
}
