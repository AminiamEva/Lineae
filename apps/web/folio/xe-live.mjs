import {displayResources} from '../src/typesetting/rtex/display-resources.mjs';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {Painter} from '../src/typesetting/rtex/upstream/webview/render.ts';
import {assemble} from './native-layout.mjs';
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

function list(ink,box){
  const fonts={},ids=new Map(),other=[];
  for(const g of ink){
    const key=g.font+':'+g.sizeSp;
    if(!ids.has(key)){
      const id=ids.size;
      ids.set(key,id);
      fonts[id]={id,filename:g.filename,subfont:g.subfont,size:g.sizeSp};
    }
    other.push(['g',ids.get(key),g.text?.codePointAt(0)??0,g.gid,g.xSp,g.ySp,0,0]);
  }
  return {fonts,other,lines:[],page_width:box.page_width,page_height:box.page_height};
}

// XDV records the complete text of a shaped run. If it contains a ligature,
// accept the decomposition only when the real font's cmap accounts for the
// whole string. The single glyph then owns the full source range.
function resolveText({clean,probe},dl,fonts){
  let text='';
  for(const [i,g] of clean.ink.entries()){
    if(!g.cluster)continue;
    const font=fonts.get(dl.fonts[dl.other[i][1]]);
    const unicode=font.font.glyphs.get(g.gid)?.unicode;
    check(unicode>0);
    const value=String.fromCodePoint(unicode).normalize('NFKC');
    text+=value;
    g.text=probe.ink[i].text=value;
    if(g.cluster.index+1===g.cluster.count){
      check(text===g.cluster.text.normalize('NFKC'));
      text='';
    }
  }
  check(!text);
}

export function xeLiveLayout(){
  let base,store,closed=false,last;
  function confirm(frame,view,pdf,observed){
    if(!frame.proof||!view||!pdf||!observed)return;
    const key=context(frame);
    const verify=async()=>{
      const page=await frame.proof;
      if(!page||closed||last!==frame)return;
      const native=pair(page,pdf);
      if(!matchesPdf(native,pdf,observed.marks)){
        base=null;
        return;
      }
      base={key,box:{width:pdf.width,height:pdf.height},view};
      // Load the first page's fonts while the user is looking at the
      // verified PDF. Subsequent native pages share the outline cache.
      store??=displayResources({getFont:page.font});
      await store.prepare(list(native.clean.ink,view.dl),()=>!closed);
    };
    last=frame;
    void verify().catch(()=>{if(last===frame)base=null;});
  }
  async function accept(frame,m,fontSize,current){
    const reference=base;
    if(!reference||reference.key!==context(frame)||closed)return;
    const {source,revision}=frame;
    try{
      const native=pair(frame.page,reference.box);
      const {clean,probe}=native;
      const dl=list(clean.ink,reference.view.dl);
      await store.prepare(dl,()=>!closed);
      if(!current()||closed||reference!==base)return;
      const resources=store;
      resolveText(native,dl,resources.fonts);
      const view={...reference.view,dl,draw(ctx,ratio){
        const k=CSS_PER_SP*view.scale*ratio;
        new Painter(ctx,[k,0,0,k,0,0],resources.fonts,resources.images).draw(dl,dl.other);
      }};
      const views=[view];
      const {lines,targets}=xeRows(source,m.doc,views,[clean],[probe]);
      const mapped=new Set(lines.map(l=>l.part));
      if(targets.length||!lines.length||probe.marks.length!==2*m.doc.blocks.length||
        !m.doc.blocks.every(b=>b.type==='paragraph'&&mapped.has(b))||
        !lines.some(l=>l.stops.some(s=>s.pos===m.selection.head)))return;
      return {...assemble(source,m.doc,lines,views,'paragraph',revision,fontSize),xe:true,live:true,targets};
    }catch{
      // A failed observation or missing outline never replaces native ink.
      // Keep typing against the previous sheet while the PDF finishes.
    }
  }
  return {accept,confirm,close(){closed=true;last=null;base=null;store?.close();}};
}
