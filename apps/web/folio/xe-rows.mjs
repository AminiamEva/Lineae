import {inside} from './model.mjs';
import {xeRanges} from './xe-source.mjs';
import {bindXePage,xeText} from './xe-geometry.mjs';

const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const punctuation=new Map([['–','--'],['—','---'],['“','``'],['”',"''"],['‘','`'],['’',"'"]]);

// An interval is usable only once. In particular running heads, tables of
// contents, repeated macro arguments and disappearing text cannot steal a hit.
function indexPages(clean,probe,views,old){
  const deferred=[];
  const marks=new Map(),ink=[],rules=[];
  for(let i=0;i<views.length;i++){
    const p=probe[i],original=clean[i],view=views[i];
    if(old?.views[i]!==view&&!bindXePage(original,p)){
      for(const point of p?.marks??[])marks.set(point.key,null);
      ink.push({invalid:true});
      continue;
    }
    const k=view.scale*96/72;
    const project=g=>({...g,page:i+1,x:view.left+g.x*k,y:view.top+g.y*k,
      up:g.up*k,down:g.down*k,width:g.width*k,em:g.em*k});
    const [start,end]=p.limits??[];
    // Match the full page first, then exclude running heads and footers
    // only when the output routine explicitly bracketed the page body.
    const begin=start?.at??0,finish=end?.at??original.ink.length;
    for(const [order,point] of p.marks.slice(start?.mark,end?.mark).entries()){
      const key=point.key;
      if(!Number.isFinite(point.x+point.y+point.up+point.down)||point.at<begin||point.at>finish){
        marks.set(key,null);
        continue;
      }
      marks.set(key,marks.has(key)?null:{...project(point),order,at:ink.length+point.at-begin,
        rule:rules.length+(point.rule??0)});
    }
    const at=ink.length;
    ink.length+=finish-begin;
    deferred[i]=()=>{
      for(let j=begin;j<finish;j++)ink[at+j-begin]=project(original.ink[j]);
    };
    for(const rule of original.rules??[])rules.push(project(rule));
  }
  return {ink,scale:page=>views[page-1].scale*96/72,prepare({a,b}){
    for(let i=a.page-1;i<b.page;i++){
      deferred[i]?.();
      deferred[i]=null;
    }
  },interval({id}){
    const a=marks.get(id+'A'),b=marks.get(id+'B');
    if(a&&b&&a.at<=b.at&&a.rule<=b.rule&&a.up+a.down>0&&
       (a.page<b.page||a.page===b.page&&a.order<b.order))return {a,b,rules};
  }};
}

function box(atom,{a,b,rules},ink){
  if(a.page!==b.page||Math.abs(a.y-b.y)>.01||b.x<a.x)return;
  const items=ink.slice(a.at,b.at);
  if(items.some(g=>g.invalid||g.page!==a.page))return;
  let x=a.x,end=b.x,top=a.y-a.up,bottom=a.y+a.down;
  if(atom.type==='image'){
    if(items.length!==1||!items[0].image)return;
    const image=items[0];
    x=image.x;end=x+image.width;top=image.y-image.up;bottom=image.y;
  }else for(const g of items.concat(rules.slice(a.rule,b.rule))){
    if(g.image)return;
    x=Math.min(x,g.x);end=Math.max(end,g.x+g.width);
    top=Math.min(top,g.y-g.up);bottom=Math.max(bottom,g.y+g.down);
  }
  if(!Number.isFinite(end-x+bottom-top)||bottom<=top)return;
  return {atom,kind:atom.type,
    ...(a.viewport&&atom.type==='image'&&!items[0].orientation?{viewport:a.viewport}:{}),
    ...(items[0]?.axes?{axes:items[0].axes}:{}),from:atom.from,to:atom.to,text:'',page:a.page,
    x,y:top,width:end-x,height:bottom-top,base:a.y,ascent:a.y-top,size:a.em,measure:a.width};
}

function row(block,part,page,x,base,up,down){
  return {block,part,page,x,base,y:base-up,ascent:up,height:up+down,width:0,cells:[],stops:[]};
}

function push(line,c){
  if(!line.cells.length)line.from=c.from;
  const last=line.stops.at(-1);
  if(last?.pos!==c.from)line.stops.push({pos:c.from,x:c.x});
  else last.x=c.x;
  line.cells.push(c);
  // The far side of a hard break belongs to the next row. End and a click
  // in trailing whitespace must stay on this side of the break.
  if(!c.hard)line.stops.push({pos:c.to,x:c.x+c.width});
  line.to=c.to;line.width=Math.max(line.width,c.x+c.width-line.x);
  const bottom=Math.max(line.y+line.height,c.y+c.height);
  line.y=Math.min(line.y,c.y);
  line.ascent=line.base-line.y;
  line.height=bottom-line.y;
}

function units(part,start,editing=false){
  const out=[];
  for(const r of part.runs){
    if(r.from<start)continue;
    if(r.type==='math'||r.type==='image'||r.type==='raw'||editing&&r.type!=='text'){out.push({atom:r});continue;}
    if(r.type!=='text')return;
    if(r.atomic){out.push(r);continue;}
    for(const {index,segment} of graphemes.segment(r.text)){
      const end=index+segment.length;
      out.push({text:segment,from:r.offsets?.[index]??r.from+index,to:r.offsets?.[end]??r.from+end,
        smallcaps:r.marks?.includes('smallcaps')});
    }
  }
  return out;
}

// Match strictly in source order, with both endpoints fixed. Ligatures
// occupy a single native cell. A space owns only the gap left by XeTeX.
function prose(range,{a,b},index){
  const {part,block,atoms=[]}=range;
  const chars=units(part,range.start);
  if(!chars)return;
  const rows=[];
  let offset=a.at,n=0,line,blank=0;
  function emptyLine(point,pos){
    if(!point||point.at!==offset||point.page>b.page||point.up+point.down<=0||
      line&&(point.page<line.page||point.page===line.page&&point.y<=line.base+.01))return false;
    line=row(block,part,point.page,point.x,point.y,point.up,point.down);
    line.size=point.em;
    line.from=line.to=pos;
    line.stops.push({pos,x:point.x});
    rows.push(line);
    return true;
  }
  const spaces=[];
  function flush(x){
    if(!spaces.length)return;
    let left=line.stops.at(-1)?.x??line.x;
    for(const [i,r] of spaces.entries()){
      let right=i===spaces.length-1?x:left;
      const boundary=range.gaps?.get(r.to);
      if(boundary){
        const gap=index.interval(boundary);
        if(gap&&gap.a.at===gap.b.at&&gap.a.x===gap.b.x&&gap.a.y===gap.b.y&&
           gap.a.page===line.page&&gap.b.page===line.page&&Math.abs(gap.a.y-line.base)<=.01&&
           gap.a.x>=left&&gap.a.x<=x)right=gap.a.x;
      }
      push(line,{...r,x:left,y:line.y,page:line.page,width:Math.max(0,right-left),
        height:line.height,ascent:line.ascent});
      left=right;
    }
    spaces.length=0;
  }
  for(let j=0;j<chars.length;j++){
    const u=chars[j];
    let c;
    if(u.atom){
      const atom=atoms[n++],span=atom?.atom===u.atom&&index.interval(atom);
      if(!span||span.a.at!==offset||span.b.at>b.at||span.a.page<a.page||span.b.page>b.page)return;
      c=box(u.atom,span,index.ink);
      if(!c)return;
      offset=span.b.at;
    }else if(u.text==='\n'){
      if(!line){
        if(!emptyLine(a,u.from))return;
      }else if(line.cells.at(-1)?.hard){
        const mark=range.blanks?.[blank++];
        const span=mark&&mark.start===u.from&&index.interval(mark);
        if(!span||span.a.at!==span.b.at||span.a.page!==span.b.page||
           span.a.x!==span.b.x||span.a.y!==span.b.y||!emptyLine(span.a,u.from))return;
      }
      const x=line.x+line.width;
      flush(x);
      push(line,{...u,x,y:line.y,width:0,height:line.height,ascent:line.ascent,page:line.page,hard:true});
      continue;
    }else if(/^\s+$/u.test(u.text)&&!(offset<b.at&&index.ink[offset].text===u.text)){
      spaces.push(u);continue;
    }else{
      if(offset>=b.at)return;
      let g=index.ink[offset++];
      // A discretionary hyphen at a native line break has no source
      // character. Fold its advance into the preceding cell only if the
      // very next glyph starts a different line within the same word.
      const next=index.ink[offset],prior=line?.cells.at(-1);
      if((g.text==='-'||g.text==='‐')&&u.text!=='-'&&u.text!=='‐'&&prior?.to===u.from&&prior.text&&
          !spaces.length&&offset<b.at&&(next.page>g.page||next.page===g.page&&next.y>g.y+.01)&&
          !g.invalid&&g.page===line.page&&Math.abs(g.y-line.base)<.01&&g.x>=prior.x){
        prior.width=g.x+g.width-prior.x;
        line.stops.at(-1).x=g.x+g.width;
        line.width=g.x+g.width-line.x;
        g=index.ink[offset++];
      }
      if(g.invalid||g.image||!Number.isFinite(g.x+g.y+g.width)||g.width<0)return;
      let text=u.text,to=u.to,components;
      let printed=xeText(g.text),end=g.x+g.width;
      let up=a.up,down=a.down;
      if(g.em>a.em&&Number.isFinite(g.up+g.down)){
        up=Math.max(up,g.up);down=Math.max(down,g.down);
      }
      // Some fonts emit the accent as a second positioned glyph. Do not
      // split a grapheme or consume a mark from another line or page.
      const expected=xeText(text);
      while(offset<b.at&&printed!==expected&&expected.normalize('NFD').startsWith(printed.normalize('NFD'))){
        const mark=index.ink[offset];
        if(mark.invalid||mark.image||!/^\p{M}+$/u.test(mark.text)||mark.page!==g.page||
          !Number.isFinite(mark.x+mark.y+mark.width+mark.up+mark.down)||mark.x>end+.01||
          mark.x+mark.width<g.x||Math.abs(mark.y-g.y)>up+down)break;
        printed=xeText(printed+mark.text);offset++;
        end=Math.max(end,mark.x+mark.width);
        up=Math.max(up,g.y-mark.y+mark.up);down=Math.max(down,mark.y-g.y+mark.down);
      }
      // The TeX and LaTeX logos use individually displaced capitals.
      // Only their complete spelling owns a source cursor boundary.
      if(u.atomic&&['TeX','LaTeX'].includes(text)){
        while(printed.length<text.length&&offset<b.at){
          const more=index.ink[offset++];
          if(more.invalid||more.image||more.page!==g.page||more.x<g.x||Math.abs(more.y-g.y)>a.up+a.down)return;
          if(Number.isFinite(more.up+more.down)){
            up=Math.max(up,g.y-more.y+more.up);down=Math.max(down,more.y-g.y+more.down);
          }
          printed+=xeText(more.text);
          end=Math.max(end,more.x+more.width);
        }
        if(printed!==text.toUpperCase())return;
        printed=text;
      }
      // TeX punctuation ligatures occupy one native advance. Match the
      // exact contiguous input spelling, even when PDF uses a curly quote.
      const spelling=punctuation.get(printed);
      if(spelling&&spelling[0]===text&&spelling.split('').every((ch,k)=>{
        const unit=chars[j+k];
        return unit?.text===ch&&unit.from===u.from+k&&unit.to===unit.from+1;
      }))printed=spelling;
      while(xeText(text).length<printed.length&&chars[j+1]?.text){
        const more=chars[++j];
        if(more.from!==to||more.atomic||u.atomic)return;
        (components??=[u]).push(more);
        text+=more.text;to=more.to;
      }
      if(printed!==xeText(text)&&!(u.smallcaps&&printed===xeText(text).toUpperCase()))return;
      c={page:g.page,x:g.x,base:g.y,y:g.y-up,ascent:up,height:up+down,width:end-g.x,
        from:u.from,to,text,size:g.em,components};
    }
    if(!line||line.page!==c.page||Math.abs(c.base-line.base)>.01){
      if(line&&!line.cells.at(-1)?.hard)flush(line.x+line.width);
      const leading=!line&&spaces.length&&c.page===a.page&&Math.abs(c.base-a.y)<=.01&&a.x<=c.x;
      line=row(block,part,c.page,leading?a.x:c.x,c.base,a.up,a.down);rows.push(line);
    }
    if(c.x+.01<(line.cells.at(-1)?.x??line.x))return;
    flush(c.x);
    push(line,c);
  }
  if(offset!==b.at)return;
  if(!line){
    if(a.page!==b.page||Math.abs(a.y-b.y)>.01||!emptyLine(a,part.bodyFrom))return;
  }else if(line.cells.at(-1)?.hard&&!emptyLine(b,line.to))return;
  flush(b.x);
  if(a.grid&&block.tableRange&&a.page===b.page){
    const {column,padding,rule,up,down}=a.grid;
    const k=index.scale(a.page);
    const factor=k*72/72.27*(block.tableAttrs?.tableScale??1);
    rows[0].grid={factor,from:a.x,to:b.x,measure:a.width,em:a.em,column:column*k,
      padding:padding*k,rule:rule*k,up:up*k,down:down*k};
  }
  for(let parent=block.container;parent;parent=parent.parent){
    if(!['multicols','multicols*'].includes(parent.name)||!(a.width>0))continue;
    for(const l of rows)l.boxRight=l.x+a.width;
    break;
  }
  return rows;
}

// Only the resident reader supplies a previous layout. A shared view
// there proves byte equality of both XDV pages, including every marker.
function carry(source,range,{a,b},views,old){
  const block=range.block,prior=old.doc.blocks[range.id];
  if(block.type!=='paragraph'||range.part!==block||!prior||
    source.slice(block.from,block.to)!==old.source.slice(prior.from,prior.to))return;
  const rows=old.rows.get(prior);
  if(!rows||rows[0].page!==a.page||rows.at(-1).page!==b.page)return;
  for(let i=a.page-1;i<b.page;i++)if(views[i]!==old.views[i])return;
  const delta=block.from-prior.from;
  const shift=c=>({...c,from:c.from+delta,to:c.to+delta,
    components:c.components?.map(shift)});
  return rows.map(l=>({...l,block,part:block,from:l.from+delta,to:l.to+delta,
    cells:delta?l.cells.map(shift):l.cells,
    stops:delta?l.stops.map(p=>({pos:p.pos+delta,x:p.x})):l.stops}));
}

export function xeRows(source,doc,views,clean,probe,previous){
  const lines=[],targets=[];
  if(views.length!==probe.length||views.length!==clean.length)return {lines,targets};
  const index=indexPages(clean,probe,views,previous);
  const candidates=[],owners=new Map(),ambiguous=new Set();
  const ranges=xeRanges(source,doc);
  if(previous&&probe.reduce((n,p)=>n+p.marks.length,0)!==2*ranges.length)return {lines,targets};
  for(const range of ranges){
    if(range.atom&&range.atom!==range.block)continue;
    const span=index.interval(range);
    if(!span)continue;
    candidates.push({range,span});
    // Two distinct top-level source ranges cannot both own a printed
    // glyph. Nested inline atoms are checked within their paragraph.
    for(let i=span.a.at;i<span.b.at;i++){
      const owner=owners.get(i);
      if(owner&&owner!==range.parent){
        ambiguous.add(owner);
        ambiguous.add(range);
      }else owners.set(i,range);
    }
  }
  for(const {range,span} of candidates){
    if(ambiguous.has(range))continue;
    const {atom,block,part}=range;
    const cached=previous&&carry(source,range,span,views,previous);
    if(cached){lines.push(...cached);continue;}
    index.prepare(span);
    if(atom){
      const c=box(atom,span,index.ink);
      if(!c)continue;
      const l=row(block,part,c.page,c.x,c.base,c.ascent,c.height-c.ascent);
      push(l,c);lines.push(l);
    }else{
      const result=prose(range,span,index);
      if(result)lines.push(...result);
      else{
        const {a,b}=span;
        if(a.page===b.page&&b.x>a.x&&Math.abs(a.y-b.y)<.01)
          targets.push({from:part.from,to:part.to,x:a.x,y:a.y-a.up,width:b.x-a.x,height:a.up+a.down});
      }
    }
  }
  return {lines,targets};
}

// During an edit the only remaining address is the user's last verified
// insertion point. Keep semantic grapheme boundaries for delete / undo and
// a live MathLive field, without assigning any new advances or line breaks.
// These zero-width stops belong to the input, never to paper hit testing.
export function xeInput(model,at){
  const {head}=model.selection;
  const {block,part}=inside(model.doc,head);
  if(!part)return;
  const {x,line:origin}=at;
  const {page,base,y,ascent,height}=origin;
  const line=row(block,part,page,x,base,ascent,height-ascent);
  line.origin=at;
  line.size=origin.cells.find(c=>c.from<=at.pos&&at.pos<=c.to)?.size??origin.size;
  const spans=part.runs?units(part,part.bodyFrom,true):[{atom:part}];
  for(const u of spans){
    const {from,to}=u.atom??u;
    push(line,{...u,from,to,x,y,width:0,height,ascent,page});
  }
  if(!line.cells.length){
    line.from=line.to=part.bodyFrom;
    line.stops.push({pos:part.bodyFrom,x});
  }
  return {lines:[line],objects:line.cells.filter(c=>c.atom?.type==='math'&&(c.from===head||c.to===head))};
}
