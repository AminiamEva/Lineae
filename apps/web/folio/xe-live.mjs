import {parse as parseFont} from 'opentype.js';
import {nativeFontFace} from '../src/typesetting/rtex/font-collection.mjs';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {assemble,dimensions} from './native-layout.mjs';
import {xeXdv} from './xe-xdv.mjs';
import {xeRows} from './xe-rows.mjs';
import {bindXePage} from './xe-geometry.mjs';

function check(valid){
  if(!valid)throw Error('Xe page requires a complete PDF');
}

function pair(page,box){
  const clean=xeXdv(page.clean,box),probe=xeXdv(page.probe,box);
  check(bindXePage(clean,probe)&&clean.ink.every((g,i)=>{
    const p=probe.ink[i];
    return g.gid===p.gid&&g.sizeSp===p.sizeSp&&g.xSp===p.xSp&&g.ySp===p.ySp&&
      g.cluster?.text===p.cluster?.text&&g.cluster?.index===p.cluster?.index;
  }));
  return {clean,probe};
}

// Check against a full, clean PDF from this exact revision before using a
// preamble. PDF advances and TJ offsets are rounded to thousandths of an em.
function matchesPdf(native,pdf,marks){
  const near=(a,b,em)=>Math.abs(a-b)<=.002+em/1000;
  return native.clean.ink.length===pdf.ink.length&&native.probe.marks.length===marks.length&&
    native.clean.ink.every((g,i)=>{
      const p=pdf.ink[i];
      return !p.invalid&&!p.image&&near(g.x,p.x,g.em)&&near(g.y,p.y,g.em)&&near(g.em,p.em,g.em);
    })&&native.probe.marks.every((a,i)=>{
      const b=marks[i];
      return b.key===a.key&&near(a.x,b.x,a.em)&&near(a.y,b.y,a.em)&&near(a.width,b.width,a.em);
    });
}

function context({sessionId,mainFile,source}){
  const begin=source.indexOf('\\begin{document}');
  return begin<0?null:JSON.stringify([sessionId,mainFile,source.slice(0,begin)]);
}

// A font resource is authorized by the native Xe session. Read its
// outlines by glyph index. Never shape the Unicode string a second time.
function face(bytes){
  const sfnt=nativeFontFace(new Uint8Array(bytes));
  const font=parseFont(sfnt.buffer,{lowMemory:true});
  check(font.unitsPerEm>0);
  const paths=new Map();
  return g=>{
    if(paths.has(g.gid))return paths.get(g.gid);
    check(g.gid>0&&g.gid<font.numGlyphs);
    const glyph=font.glyphs.get(g.gid);
    const path=new Path2D();
    for(const c of glyph.path.commands){
      switch(c.type){
        case 'M':path.moveTo(c.x,c.y);break;
        case 'L':path.lineTo(c.x,c.y);break;
        case 'Q':path.quadraticCurveTo(c.x1,c.y1,c.x,c.y);break;
        case 'C':path.bezierCurveTo(c.x1,c.y1,c.x2,c.y2,c.x,c.y);break;
        case 'Z':path.closePath();break;
        default:check(false);
      }
    }
    const {y1,y2}=glyph.getBoundingBox();
    const result={path,unicode:glyph.unicode,units:font.unitsPerEm,y1,y2};
    paths.set(g.gid,result);
    return result;
  };
}

// Compare the two *clean* native glyph streams, before CSS or PDF rounding.
// Several edits can land before the next PDF. Compare ink by native baseline
// so unchanged lines between the edits keep the calibrated PDF raster.
function changedInk(previous,current,fonts){
  const same=(a,b)=>a.ySp===b.ySp&&a.xSp===b.xSp&&a.font===b.font&&
    a.gid===b.gid&&a.sizeSp===b.sizeSp;
  let start=0,oldEnd=previous.length,end=current.length;
  while(start<oldEnd&&start<end&&same(previous[start],current[start]))start++;
  while(start<oldEnd&&start<end&&same(previous[oldEnd-1],current[end-1])){oldEnd--;end--;}
  const rows=new Map(),strips=[];
  for(const [side,glyphs,limit] of [[0,previous,oldEnd],[1,current,end]]){
    for(let i=start;i<limit;i++){
      const g=glyphs[i];
      if(!rows.has(g.ySp))rows.set(g.ySp,[[],[]]);
      rows.get(g.ySp)[side].push(g);
    }
  }
  for(const [before,after] of rows.values()){
    if(before.length===after.length&&before.every((g,i)=>same(g,after[i])))continue;
    let top=Infinity,bottom=-Infinity;
    // Include removed glyphs so deletion also clears ascenders and descenders.
    for(const row of [before,after])for(const g of row){
      const glyph=fonts.get(g.font)?.(g);
      if(!glyph)return;
      const scale=g.sizeSp/glyph.units;
      top=Math.min(top,g.ySp-glyph.y2*scale);
      bottom=Math.max(bottom,g.ySp-glyph.y1*scale);
    }
    strips.push({top,bottom});
  }
  return strips;
}

function pageView({clean,probe},dl,number,fonts,proof){
  const position=dimensions(dl,number);
  let text='';
  for(const [i,g] of clean.ink.entries()){
    const glyph=fonts.get(g.font)(g);
    g.path=glyph.path;
    g.scale=g.sizeSp/glyph.units;
    if(!g.cluster)continue;
    // For ligatures the whole native run must match its recorded ActualText.
    check(glyph.unicode>0);
    const value=String.fromCodePoint(glyph.unicode).normalize('NFKC');
    text+=value;
    g.text=probe.ink[i].text=value;
    if(g.cluster.index+1===g.cluster.count){
      check(text===g.cluster.text.normalize('NFKC'));
      text='';
    }
  }
  check(!text);
  const strips=proof&&changedInk(proof.ink,clean.ink,fonts);
  return {...position,dl,draw(ctx,sx,sy=sx){
    const k=CSS_PER_SP*position.scale,kx=k*sx,ky=k*sy;
    if(strips){
      proof.view.draw(ctx,sx,sy);
      if(!strips.length)return;
    }
    ctx.save();
    if(strips){
      // Round out to device pixels and include the antialiasing fringe.
      ctx.beginPath();
      for(const {top,bottom} of strips){
        const y=Math.floor(top*ky)-2;
        ctx.rect(0,y,ctx.canvas.width,Math.ceil(bottom*ky)+2-y);
      }
      ctx.clip();
      ctx.fillStyle='white';ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);
    }
    ctx.fillStyle='black';
    for(const g of clean.ink){
      ctx.setTransform(g.scale*kx,0,0,-g.scale*ky,g.xSp*kx,g.ySp*ky);
      ctx.fill(g.path);
    }
    ctx.restore();
  }};
}

function equal(a,b){
  if(a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;
  return true;
}

function remember({source,doc,lines,views}){
  const rows=new Map();
  for(const l of lines){
    if(!rows.has(l.block))rows.set(l.block,[]);
    rows.get(l.block).push(l);
  }
  return {source,doc,views,rows};
}

export function xeLiveLayout(){
  let base,closed=false,last;
  const pending=new Map(),fonts=new Map();
  async function prepare(pages,load){
    const keys=new Set();
    for(const {clean,view} of pages)if(!view)for(const g of clean.ink)keys.add(g.font);
    for(const key of keys){
      if(closed)return;
      if(fonts.has(key))continue;
      if(!pending.has(key))pending.set(key,load('file:'+key).then(bytes=>{
        if(!closed)fonts.set(key,face(bytes));
      }).finally(()=>pending.delete(key)));
      await pending.get(key);
    }
  }
  function build(page,reference){
    return page.pages.map((raw,i)=>{
      const prev=reference.pages?.[i];
      if(prev&&equal(prev.raw.clean,raw.clean)&&equal(prev.raw.probe,raw.probe))return prev;
      const data=pair(raw,reference.box);
      if(page.pages.length>1)check(data.probe.limits.length===2);
      return {...data,raw};
    });
  }
  function confirm(frame,layout,clean,observed){
    const {views}=layout;
    if(!frame.proof||!views.length)return;
    const key=context(frame);
    const verify=async()=>{
      const page=await frame.proof;
      if(!page||closed||last!==frame)return;
      check(page.pages.length===views.length&&clean.length===views.length&&observed.length===views.length);
      const {width,height}=clean[0];
      const dl=views[0].dl;
      const reference={key,box:{width,height},dl};
      const pages=build(page,reference);
      for(const [i,data] of pages.entries()){
        check(clean[i].width===width&&clean[i].height===height&&
          matchesPdf(data,clean[i],observed[i].marks));
      }
      // If both XDV streams are byte-identical on the next turn, keep
      // this exact PDF bitmap and its already verified glyph coordinates.
      reference.pages=pages.map(({raw},i)=>bindXePage(clean[i],observed[i])?
        {raw,clean:clean[i],probe:observed[i],view:views[i]}:undefined);
      // Always compare against the last proven PDF. Never chain live
      // rasters through the edit history or promote their pixels to export.
      reference.proof=pages.map(({clean},i)=>({ink:clean.ink,view:views[i]}));
      reference.previous=remember(layout);
      base=reference;
      await prepare(pages,page.font);
    };
    last=frame;
    void verify().catch(()=>{if(last===frame)base=null;});
  }
  async function accept(frame,m,fontSize,current){
    const reference=base;
    if(!reference||reference.key!==context(frame)||closed)return;
    const {source,revision}=frame;
    try{
      const pages=build(frame.page,reference);
      await prepare(pages,frame.page.font);
      if(!current()||closed||reference!==base)return;
      const views=pages.map((data,i)=>data.view??=pageView(data,reference.dl,i,fonts,reference.proof[i]));
      const clean=pages.map(p=>p.clean),probe=pages.map(p=>p.probe);
      const {lines,targets}=xeRows(source,m.doc,views,clean,probe,reference.previous);
      const mapped=new Set(lines.map(l=>l.part));
      if(targets.length||!lines.length||probe.reduce((n,p)=>n+p.marks.length,0)!==2*m.doc.blocks.length||
        !m.doc.blocks.every(b=>b.type==='paragraph'&&mapped.has(b))||
        !lines.some(l=>l.stops.some(s=>s.pos===m.selection.head)))return;
      const result={...assemble(source,m.doc,lines,views,'paragraph',revision,fontSize),xe:true,live:true,targets};
      reference.pages=pages;
      reference.previous=remember(result);
      return result;
    }catch{
      // A failed observation or missing outline never replaces native ink.
      // Keep typing against the previous sheets while the PDF finishes.
    }
  }
  return {accept,confirm,close(){closed=true;last=null;base=null;fonts.clear();pending.clear();}};
}
