import opentype from 'opentype.js';
import roman from '../assets/fonts/latin-modern/lmroman10-regular.otf';
import roman12 from '../assets/fonts/latin-modern/lmroman12-regular.otf';
import bold12 from '../assets/fonts/latin-modern/lmroman12-bold.otf';
import italic12 from '../assets/fonts/latin-modern/lmroman12-italic.otf';
import bold from '../assets/fonts/latin-modern/lmroman10-bold.otf';
import italic from '../assets/fonts/latin-modern/lmroman10-italic.otf';
import both from '../assets/fonts/latin-modern/lmroman10-bolditalic.otf';
import sans from '../assets/fonts/latin-modern/lmsans10-regular.otf';
import mono from '../assets/fonts/latin-modern/lmmono10-regular.otf';
import caps from '../assets/fonts/latin-modern/lmromancaps10-regular.otf';
import {isCjk,isFullWidthPunctuation,isOpening,isClosing} from '../src/typesetting/cjk-characters.mjs';
import {punctuationMetrics,resolvePunctuationStyle} from '../src/typesetting/cjk-punctuation.mjs';
import {resolveImage} from './files.mjs';

const faces=[roman,bold,italic,both,sans,mono,caps,roman12,bold12,italic12].map(bytes=>opentype.parse(bytes.slice().buffer));
const canvas=document.createElement('canvas'),pen=canvas.getContext('2d');
export const rawFont='13px Consolas, monospace';
// Optional paper-view faces only. All resources are local and the fallback
// chain is shared by the canvas used for measurement and the page canvas.
const song='"FandolSong","Songti SC","SimSun","Noto Serif CJK SC","Noto Serif SC","Source Han Serif SC",serif';
const kai='"Kaiti SC","KaiTi","STKaiti","FandolKai","AR PL UKai CN",'+song;
const fonts={song,kai,xing:'"STXingkai","Xingkai SC",'+kai,
  hei:'"PingFang SC","Microsoft YaHei","Noto Sans CJK SC","Noto Sans SC","SimHei",sans-serif'};
const punct=resolvePunctuationStyle('quanjiao');
const capHeight=faces[0].charToGlyph('H').getBoundingBox().y2/faces[0].unitsPerEm;
function cjkBaseline(font,size){
  // Align one stable sample per face and size to the Latin cap centre.
  // Calibrating individual characters would move punctuation and radicals.
  pen.font=font;
  const m=pen.measureText('国永中文田');
  const shift=(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent-size*capHeight)/2;
  return Math.max(-size*.12,Math.min(size*.12,shift||0));
}
export function typography(math,read,redraw){
  const cache=new Map(),images=new Map(),baselines=new Map();
  let cjkStyle='song',version=0;
  const metrics={
    math,
    get cjkStyle(){return cjkStyle;},
    setCjkStyle(style){
      if(!Object.hasOwn(fonts,style)||style===cjkStyle)return false;
      cjkStyle=style;return true;
    },
    raw(text){pen.font=rawFont;return pen.measureText(text).width;},
    glyph(text,size,style,chinese=false){
      const cjk=text.charCodeAt(0)>127&&(isCjk(text)||chinese&&isFullWidthPunctuation(text));
      const key=(cjk?cjkStyle:'')+'|'+style+'|'+size+'|'+text;
      if(cache.has(key))return cache.get(key);
      const faceIndex=size>=11.5*96/72.27&&style<3?7+style:style;
      const face=faces[faceIndex];
      const scalar=text.length>1&&!cjk?text.normalize('NFC'):text;
      const glyph=!cjk&&scalar.length===1&&scalar!=='\n'?face.charToGlyph(scalar):null;
      const item={text,size,style,gid:null,width:0,height:size*1.22,ascent:size*.92};
      if(glyph?.index>0){
        item.gid=glyph.index;item.faceIndex=faceIndex;
        item.width=glyph.advanceWidth*size/face.unitsPerEm;
        const bounds=glyph.getBoundingBox();
        item.inkAscent=bounds.y2*size/face.unitsPerEm;
        item.inkDepth=Math.max(0,-bounds.y1*size/face.unitsPerEm);
        item.outline=new Path2D(glyph.getPath(0,0,size).toPathData(4));
      }else if(text!=='\n'){
        const family=cjk?(style===4?fonts.hei:fonts[cjkStyle]):'"Times New Roman",serif';
        const font=(style===2||style===3?'italic ':'')+(style===1||style===3?'bold ':'')+size+'px '+family;
        if(cjk&&!baselines.has(font))baselines.set(font,cjkBaseline(font,size));
        item.font=pen.font=font;
        item.shiftY=cjk?baselines.get(font):0;
        const m=pen.measureText(text);
        item.width=m.width;
        item.inkAscent=m.actualBoundingBoxAscent-item.shiftY;
        item.inkDepth=Math.max(0,m.actualBoundingBoxDescent+item.shiftY);
        item.ascent=Math.max(item.ascent,m.actualBoundingBoxAscent-item.shiftY);
        item.height=item.ascent+Math.max(size*.3,m.actualBoundingBoxDescent+item.shiftY);
        if(cjk&&isFullWidthPunctuation(text)){
          const {before,after}=punctuationMetrics({character:text,style:punct,metrics:m,em:size,
            opening:isOpening(text),closing:isClosing(text)});
          const trim=v=>Math.max(0,Math.min(v-size*.05,item.width*.5));
          item.before=trim(before);
          item.after=trim(after);
        }
      }
      if(cache.size>=6000)cache.clear();
      cache.set(key,item);return item;
    },
    pair(a,b){
      if(a.faceIndex!==b.faceIndex||!a.gid||!b.gid)return 0;
      return faces[a.faceIndex].getKerningValue(a.gid,b.gid)*b.size/faces[a.faceIndex].unitsPerEm;
    },
    image(path){
      const {project,source}=read();
      const file=resolveImage(project,path,source);
      if(!file){images.delete(path);return null;}
      const prior=images.get(path);
      if(prior?.file===file)return prior.ratio;
      const image=new Image(),url=URL.createObjectURL(file);
      const entry={file,image};
      images.set(path,entry);
      image.onload=()=>{
        URL.revokeObjectURL(url);
        if(images.get(path)!==entry)return;
        entry.ratio=image.naturalHeight/image.naturalWidth;
        entry.version=++version;
        redraw();
      };
      image.onerror=()=>URL.revokeObjectURL(url);
      image.src=url;
      return null;
    },
    clear(){images.clear();},
    imageVersion(path){return images.get(path)?.version??0;},
    loaded(path){return images.get(path)?.ratio?images.get(path).image:null;},
  };
  return metrics;
}
// Apply the same text decorations to a draft row and to the small span
// drawn over a native page while TeX is catching up.
export function textInk(ctx,c,line,preedit,chosen=false){
  if(!chosen&&c.background){
    ctx.fillStyle=c.background;
    ctx.fillRect(c.x,c.local&&!line.local?line.y:c.y,c.width+.3,c.local&&!line.local?line.height:c.height);
  }
  ctx.fillStyle=c.color??'#202222';
  const baseline=line.base+(c.shift||0);
  ink(ctx,c,c.x,baseline);
  if(c.strike)ctx.fillRect(c.x,baseline-c.size*.3,c.width,1);
  if(preedit&&c.to>preedit.from&&c.from<preedit.to){
    ctx.fillStyle='#51634a';
    ctx.fillRect(c.x,line.base+c.size*.19,c.width,1.4);
  }
}

function ink(ctx,g,x,baseline){
  if(g.text==='\n')return;
  if(g.sx){
    ctx.save();ctx.translate(x,baseline);ctx.scale(g.sx,g.sy);
    x=baseline=0;
  }
  if(g.outline){
    ctx.translate(x,baseline);
    ctx.fill(g.outline);
    ctx.translate(-x,-baseline);
  }else{
    ctx.font=g.font;ctx.fillText(g.text,x+(g.shiftX||0),baseline+(g.shiftY||0));
  }
  if(g.underline)ctx.fillRect(x,baseline+2,g.width/(g.sx??1),1);
  if(g.sx)ctx.restore();
}
