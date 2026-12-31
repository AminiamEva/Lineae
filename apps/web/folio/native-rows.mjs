import {parse,referenceAt} from './parse.mjs';
import {paragraphFrame,texQuote} from '../src/typesetting/rtex/paragraph-geometry.mjs';
import {placedRow,placedRowIndex} from '../src/typesetting/rtex/placed-rows.mjs';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {registeredRasterHits,stagedRasterPath} from '../src/typesetting/rtex/raster-assets.mjs';
import {completePageDeltas} from '../src/typesetting/rtex/page-deltas.mjs';
import {warmRows} from '../src/typesetting/rtex/warm-rows.mjs';

const encoder=new TextEncoder(),object='\ufffc';
const px=sp=>sp*CSS_PER_SP;

// The host's source spans count UTF-8 bytes. Folio uses original UTF-16
// offsets. Convert at block boundaries once, never by looking for a word.
export function owners(source,blocks,spans){
  const ranges=spans.filter(s=>s.kind!=='Preamble'&&s.kind!=='Trailer'&&s.range)
    .sort((a,b)=>a.range.start-b.range.start);
  const groups=new Map();
  let last=0,bytes=0,i=0;
  function advance(at){
    bytes+=encoder.encode(source.slice(last,at)).length;
    last=at;return bytes;
  }
  for(const block of blocks){
    const start=advance(block.from),end=advance(block.to);
    while(i<ranges.length&&ranges[i].range.end<=start)i++;
    const span=ranges[i];
    if(!span||span.range.start>start||span.range.end<end||start===end)continue;
    if(!groups.has(span.id))groups.set(span.id,[]);
    groups.get(span.id).push(block);
  }
  return groups;
}

function projection(source,block,part=block,opaque){
  const entry={element:part,block,part,text:'',runs:[],hasLabel:!!block.generatedLabel||block.type==='list'||block.type==='heading'&&!block.starred,
    customLabel:part.custom||block.generatedLabel,inlineMath:false};
  if(!part.runs){entry.text=null;return entry;}
  for(const run of part.runs){
    if(run.type==='raw'&&/^\\(?:newpage|clearpage|pagebreak|noindent)$/.test(source.slice(run.from,run.to)))continue;
    let printed=opaque instanceof Map?opaque.get(run):run===opaque?.run?opaque.text:undefined;
    // A verbatim token prints its literal payload. It stays a single
    // protected cell even when several such commands share the paragraph.
    if(run.type==='raw'&&printed===undefined)
      printed=/^\\verb([^a-zA-Z*\s])(\S+)\1$/u.exec(source.slice(run.from,run.to))?.[2];
    if(run.type!=='text'&&run.type!=='math'&&printed===undefined){
      entry.text=null;entry.unsupported=run;return entry;
    }
    // The built-in logos use raised/lowered capital glyphs. Their source
    // command remains a single unit with no editable interior.
    let text=printed??(run.type==='math'?object:run.atomic?run.text.toUpperCase():run.text);
    if(run.type==='text'&&!run.offsets&&text.includes('--')&&text.length===run.to-run.from){
      const offsets=[run.from];
      text=text.replace(/---?|[\s\S]/g,(unit,i)=>{
        offsets.push(run.from+i+unit.length);
        return unit==='---'?'—':unit==='--'?'–':unit;
      });
      entry.runs.push({run:{...run,offsets},start:entry.text.length,end:entry.text.length+text.length});
      entry.text+=text;
      continue;
    }
    if(run.type==='math')entry.inlineMath=true;
    entry.runs.push({run,start:entry.text.length,end:entry.text.length+text.length});
    entry.text+=text;
  }
  if(!entry.text&&part.emptyTo)entry.node={type:{name:'paragraph'},attrs:{blankLine:true}};
  return entry;
}

// A unique, placed paragraph may contain a command whose printed text is
// unknown. Consume both literal flanks from the *ends* of that placement,
// never by searching for a substring. Only complete glyphs on a single
// baseline may remain. Their spelling is used to check the whole paragraph
// with the normal caret algorithm, never copied into the manuscript.
function inlineBox(entry,rows){
  if(!rows?.length||rows.some(row=>row.opaqueOperations||row.rules.length))return;
  const opaque=entry.runs.find(item=>item.run.type==='raw');
  const left=entry.text.slice(0,opaque.start).replace(/\s/gu,'');
  const right=entry.text.slice(opaque.end).replace(/\s/gu,'');
  if(!left&&!right)return;
  const printed=rows.map(row=>row.glyphs.map(g=>g.char).join('')).join('');
  if(!printed.startsWith(left)||!printed.endsWith(right)||printed.length<=left.length+right.length)return;
  const end=printed.length-right.length;
  let offset=0,first,last;
  for(const row of rows){
    for(const [i,glyph] of row.glyphs.entries()){
      if(!glyph.char)return;
      if(offset>=left.length&&offset<end){
        if(glyph.y!==row.baseline||glyph.right<=glyph.left||last&&glyph.left<=last.left)return;
        if(!first){
          if(offset!==left.length||i&&row.glyphs[i-1].right>glyph.left)return;
          first=row;
        }else if(first!==row)return;
        last=glyph;
      }
      offset+=glyph.char.length;
      if(offset>end)return;
      if(offset===end&&last){
        if(row.glyphs[i+1]?.left<last.right)return;
        return {run:opaque.run,text:printed.slice(left.length,end)};
      }
    }
  }
}

// Match from the beginning through the end of the verified paragraph.
// Inline math must already have collapsed to a single marked atom. Keep
// every computed number on one row and expose no internal caret stops.
function referenceBoxes(source,block,rows){
  if(!rows?.length)return;
  let printed='';
  const edges=[];
  for(const row of rows){
    if(row.opaqueOperations||row.rules.length||
       row.glyphs.some(g=>!g.char||g.y!==row.baseline))return;
    printed+=row.glyphs.map(g=>g.char).join('');
    edges.push(printed.length);
  }
  let at=0;
  const boxes=new Map();
  for(const r of block.runs){
    if(r.type==='text'||r.type==='math'){
      const text=r.type==='math'?object:r.text.replace(/\s/gu,'');
      for(let j=0;j<text.length;j++){
        // TeX can add a discretionary hyphen at the physical line end.
        if(printed[at]==='-'&&text[j]!=='-'&&edges.includes(at+1))at++;
        if(printed[at]!==text[j]&&!texQuote(text[j],printed[at]))return;
        at++;
      }
      continue;
    }
    const ref=referenceAt(source,r);
    if(!ref||!['ref','eqref','pageref'].includes(ref.name))return;
    const pattern=ref.name==='eqref'?/^\(\d+(?:\.\d+)*\)/:/^\d+(?:\.\d+)*/;
    const text=pattern.exec(printed.slice(at))?.[0];
    if(!text||ref.name!=='eqref'&&/\d/.test(printed[at-1]??''))return;
    if(edges.some(edge=>at<edge&&edge<at+text.length))return;
    boxes.set(r,text);
    at+=text.length;
  }
  if(at===printed.length&&boxes.size>1)return boxes;
}

function lineBox(block,part,page,x,y,width,height,base){
  return {block,part,page,x,y,width,height,base,ascent:base-y,stops:[],cells:[]};
}

function append(line,from,to,x,end,text,atom){
  const {stops,cells,y,height,ascent}=line;
  if(!stops.length)line.from=from;
  if(stops.at(-1)?.pos!==from)stops.push({pos:from,x});
  else stops.at(-1).x=x;
  stops.push({pos:to,x:end});
  line.to=to;
  cells.push({from,to,text,x,y,width:end-x,height,ascent,hard:text==='\n',...(atom?{kind:atom.type,atom}:{})});
}

// One printed boundary may have a different source address on either
// side of a formatting command or comment. Preserve both. TeX removes
// interword glue at a break; keep that source cell on the preceding line.
function prose(paragraph,pages){
  const {entry,rows,stops}=paragraph;
  if(!stops)return [];
  const {block,part,text,runs}=entry;
  const lines=new Map();
  for(const row of rows){
    const dl=pages.get(row.page).dl,w=px(dl.page_width),h=px(dl.page_height);
    lines.set(row,lineBox(block,part,row.page,row.left*w,row.top*h,(row.right-row.left)*w,
      (row.bottom-row.top)*h,row.baseline*h));
  }
  if(!text){
    const line=lines.get(rows[0]);
    line.from=line.to=part.bodyFrom;
    line.stops.push({pos:line.from,x:line.x});
    return [line];
  }
  let previous,index=0,shape;
  for(const [at,stop] of stops){
    if(previous){
      const {offset,row,x}=previous,line=lines.get(row);
      const end=stop.upstream??stop,w=px(pages.get(row.page).dl.page_width);
      let left=x*w;
      const right=end.row===row?end.x*w:left;
      // CJK punctuation compression may consume the entire following
      // space. Preserve that source stop at the next glyph, not a negative
      // hit box. A reversed printed glyph still invalidates the paragraph.
      if(right<left&&/^\s+$/u.test(text.slice(offset,at))&&line.cells.length&&
         right>=line.cells.at(-1).x&&!line.cells.at(-1).atom){
        const last=line.cells.at(-1);
        last.width=right-last.x;
        line.stops.at(-1).x=left=right;
      }
      if(right<left||!Number.isFinite(right))return [];
      while(runs[index]?.end<=offset)index++;
      const unit=runs[index]?.run;
      const atomic=unit?.type==='raw'||unit?.atomic&&/\S/.test(unit.text);
      if(atomic&&at<runs[index].end)continue;
      const segment=text.slice(offset,at);
      if(end.row!==row&&!/^\s+$/.test(segment))return [];
      // Keep adjacent TeX glue outside the exact math box. Ligatures
      // have a single native advance but must still delete one letter at a
      // time. Mark only the interior divisions as estimated hit positions.
      if(segment===object||/^(?:ff[il]?|f[il]|st)$/.test(segment))
        shape=row.glyphs.find(g=>g.left===x&&g.char===segment);
      else shape=null;
      const count=!atomic&&(/^\s+$/.test(segment)||shape&&segment!==object)?segment.length:1;
      const edge=shape&&segment===object?shape.right*w:right;
      for(let n=0;n<count;n++){
        const a=offset+n,b=count===1?at:a+1;
        while(runs[index]?.end<=a)index++;
        const item=runs[index];
        if(!item||b>item.end)return [];
        const {run,start}=item;
        const atom=run.type==='math'||run.type==='raw';
        const absolute=i=>atom?(i===start?run.from:run.to):run.offsets?.[i-start]??run.from+i-start;
        append(line,absolute(a),absolute(b),left+(edge-left)*n/count,left+(edge-left)*(n+1)/count,
          atom?'':atomic?run.text:text.slice(a,b),atom?run:null);
        if(n+1<count)line.stops.at(-1).estimated=true;
      }
    }
    previous={offset:at,row:stop.row,x:stop.x};
  }
  return [...lines.values()].filter(line=>line.cells.length);
}

function objectLine(block,page,x,y,width,height,base){
  if(!(width>0&&height>0))return [];
  const line=lineBox(block,block,page,x,y,width,height,base);
  append(line,block.from,block.to,x,x+width,'',block);
  return [line];
}

function singleRecord(place,pages,warm){
  const fragments=warm?.update.fragments??place.fragments;
  if(fragments?.length!==1)return;
  const [frag]=fragments,dl=pages.get(frag.page)?.dl;
  if(!dl||frag.approximate||frag.first_line!==frag.last_line||frag.xs?.length!==1||frag.baselines?.length!==1)return;
  const record=placedRow(placedRowIndex(dl,warm?.pages.get(frag.page)),frag.xs[0],frag.baselines[0]);
  if(record)return {page:frag.page,...record};
}

const vectorRow=line=>line.h+line.d>0&&line.items.some(i=>i[0]==='l'||i[0]==='u'&&i[1]==='cached_picture');
function picture(block,record){
  if(!record)return [];
  const {page,dl,line}=record;
  if(block.tikzSource){
    if(!vectorRow(line))return [];
    // TeX ships a full-width hbox around the vector literals. Resolve
    // the horizontal ink bounds once its native page has been painted.
    return objectLine(block,page,px(line.x),px(line.y-line.h),px(line.w),px(line.h+line.d),px(line.y));
  }
  const images=line.items.filter(item=>item[0]==='i');
  // LuaTeX's clipped graphic can ship as a form XObject represented by
  // one rule. Only convert an isolated, owned rectangle when a single
  // staged bitmap matches the exact authored path.
  let clipped;
  if(!images.length&&block.clip&&line.items.every(i=>['M','r','c'].includes(i[0]))){
    const rules=line.items.filter(i=>i[0]==='r');
    const assets=Object.entries(dl.images_info??{}).filter(([,info])=>
      !info.cached_picture&&stagedRasterPath(info.file)===stagedRasterPath(block.path)&&stagedRasterPath(block.path));
    if(rules.length!==1||assets.length!==1)return [];
    clipped=rules[0];
    images.push(['i',assets[0][0],...clipped.slice(1)]);
  }
  if(images.length!==1)return [];
  const id=images[0][1],info=dl.images_info?.[id];
  if(info?.cached_picture)return [];
  // The source placement owns exactly one graphic. Reuse the painter's
  // transform stack, including graphicx's translate/scale around its origin.
  const draw=clipped?{...line,items:line.items.map(i=>i===clipped?images[0]:i)}:line;
  const hits=registeredRasterHits({lines:[draw],images_info:{[id]:{file:block.path}}},()=>true);
  if(hits.length!==1)return [];
  const {transform:[a,b,c,d,e,f],box:[x,y,w,h]}=hits[0];
  // The display list already accounts for graphicx origin and nesting.
  // Project all corners, including negative scales and quarter turns.
  if(Math.abs(a*d-b*c)<1e-10)return [];
  const left=a*x+c*y+e+Math.min(0,a*w)+Math.min(0,c*h);
  const top=b*x+d*y+f+Math.min(0,b*w)+Math.min(0,d*h);
  const result=objectLine(block,page,px(left),px(top),px(Math.abs(a*w)+Math.abs(c*h)),
    px(Math.abs(b*w)+Math.abs(d*h)),px(line.y));
  if(clipped&&result.length)result[0].clipRaster={index:record.index,file:info.file,
    transform:[a,b,c,d,e,f],box:[x,y,w,h],trim:block.clip};
  return result;
}

// Ordinary tabular rows share a strut. Recover its advance from the box
// minus the actual horizontal rules. Require a second measurement (an
// interior rule or another printed row) before filling any missing baseline.
function blankRowBases(source,block,rows,line,dy){
  if(block.rowRanges.some(r=>r.to>r.bodyTo&&source[r.to-1]===']'))return false;
  const rules=[];
  const left=line.items[0][2],right=line.items.at(-1)[2];
  for(let i=1;i<line.items.length-1;i++){
    const item=line.items[i];
    if(item[0]==='g')continue;
    if(item[0]!=='r'||item[1]!==left||item[3]!==right-left||!(item[4]>0))return false;
    rules.push(item);
  }
  // In a plain booktabs grid, the first and remaining bands contain
  // the same total rule spacing. Subtracting their measured heights
  // isolates the ordinary row advance without assuming a font or DPI.
  if(rules.length===3&&rows.length>=2&&block.rules[0]==='toprule'&&
      block.rules[1]==='midrule'&&block.rules[rows.length]==='bottomrule'&&
      block.dividers.flat().length===3){
    const [top,mid,bottom]=rules;
    const first=mid[2]-top[2]-top[4],rest=bottom[2]-mid[2]-mid[4];
    const step=rows.length===2?0:(rest-first)/(rows.length-2);
    if(first<=0||rows.length===2&&Math.abs(first-rest)>2||
       rows.length>2&&(!Number.isInteger(step)||step<=0||step>first))return false;
    const offset=i=>px(i?first+mid[4]+(i-1)*step:0);
    const known=rows.findIndex(row=>row.base!=null);
    if(known<0)return false;
    const base=rows[known].base-offset(known);
    if(base<=px(top[2]+top[4]+dy)||base>=px(mid[2]+dy))return false;
    for(const [i,row] of rows.entries())
      if(row.base!=null&&Math.abs(row.base-base-offset(i))>px(2))return false;
    for(const [i,row] of rows.entries())
      if(row.base==null)row.base=row.firstBase=base+offset(i);
    return true;
  }
  const step=(line.h+line.d-rules.reduce((sum,r)=>sum+r[4],0))/rows.length;
  if(!Number.isInteger(step)||step<=0)return false;
  const tops=[];
  let y=line.y-line.h,ascent,k=0,verified=false;
  for(let i=0;i<=rows.length;i++){
    if(block.rules[i]){
      const rule=rules[k++];
      if(block.rules[i]!=='hline'||block.dividers[i].length!==1||rule?.[2]!==y)return false;
      if(i>0&&i<rows.length)verified=true;
      y+=rule[4];
    }
    if(i===rows.length)break;
    tops.push(px(y+dy));
    if(rows[i].base!=null){
      const offset=rows[i].base-tops[i];
      if(!(offset>0&&offset<px(step)))return false;
      if(ascent!=null){
        if(Math.abs(offset-ascent)>px(2))return false;
        verified=true;
      }
      ascent=offset;
    }
    y+=step;
  }
  if(!verified||ascent==null||k!==rules.length)return false;
  for(const [i,row] of rows.entries()){
    if(row.base==null)row.base=row.firstBase=tops[i]+ascent;
  }
  return true;
}

// Simple tabular columns have two equal tabcolsep margins around their
// widest entry. Recover them from the measured outer math box, then check
// every printed entry against its column before exposing blank hit targets.
function fillBlankCells(source,block,rows,page,line,dx,dy){
  const n=block.align.length;
  if(rows.every(r=>r.cells.length===n)||block.stretch)return;
  if(/[^lcr\s]/.test(block.columns)){
    // In a ruled grid, a blank row heading can inherit the verified
    // left edge of the other headings, even below spanning headers.
    if(block.align[0]!=='l'||rows.some(r=>!r.cells.length))return;
    const anchors=[];
    for(const [i,r] of rows.entries()){
      const part=block.rows[i][0];
      if(part.colspan||part.firstRowFormat)return;
      if(r.cells[0].part===part)anchors.push(r.cells[0].x);
      else if(part.bodyFrom!==part.bodyTo)return;
    }
    if(anchors.length<2||Math.max(...anchors)-Math.min(...anchors)>px(2))return;
    for(const [i,r] of rows.entries()){
      const part=block.rows[i][0],x=anchors[0];
      if(r.cells[0].part===part||r.cells[0].x<=x)continue;
      const blank=lineBox(block,part,page,x,0,Math.min(12,r.cells[0].x-x),0,r.base);
      blank.from=blank.to=part.bodyFrom;
      blank.stops.push({pos:part.bodyFrom,x,estimated:true});
      r.cells.unshift(blank);
    }
    return;
  }
  const start=line.items[0],end=line.items.at(-1);
  if(start?.[0]!=='m'||start[1]!=='on'||end?.[0]!=='m'||end[1]!=='off')return;
  if(rows.some(row=>!row.cells.length)&&!blankRowBases(source,block,rows,line,dy))return;
  const widths=Array(n).fill(0);
  const matrix=rows.map(({cells},i)=>{
    const mapped=new Map(cells.map(c=>[c.part,c]));
    return block.rows[i].map((part,j)=>{
      const cell=mapped.get(part);
      if(cell)widths[j]=Math.max(widths[j],cell.width);
      return cell;
    });
  });
  const pad=(px(end[2]-start[2])-widths.reduce((a,b)=>a+b,0))/(2*n);
  if(!(pad>0))return;
  for(const [i,cells] of matrix.entries()){
    let x=px(start[2]+dx);
    for(const [j,cell] of cells.entries()){
      const width=widths[j]+2*pad;
      const edge=x+pad+(widths[j]-(cell?.width??0))*({l:0,c:.5,r:1})[block.align[j]];
      if(cell){
        if(Math.abs(cell.x-edge)>px(2))return;
      }else{
        const part=block.rows[i][j];
        if(part.bodyFrom!==part.bodyTo)return;
        const blank=lineBox(block,part,page,x,0,width,0,rows[i].base);
        blank.from=blank.to=part.bodyFrom;
        blank.stops.push({pos:part.bodyFrom,x:edge,estimated:true});
        cells[j]=blank;
      }
      x+=width;
    }
  }
  rows.forEach((row,i)=>row.cells=matrix[i]);
}

// A paragraph column is a vtop in one physical TeX row. Its source
// sequence has already been verified by paragraphFrame. Split only on
// strictly increasing printed baselines inside that cell, never on x alone.
function paragraphColumn(entry,row,stops,baselines,pages,height){
  const rows=[],mapped=new Map();
  let current,previous;
  for(const [index,stop] of stops){
    const y=baselines.get(index);
    let upstream;
    if(y!=null&&current?.y!==y){
      if(current){
        if(y<=current.y||!previous)return [];
        // Adjacent ideographs share a single source address across a wrap.
        // Recover its upstream edge from that exact previous printed glyph.
        if(previous.index===index)return [];
        const text=entry.text.slice(previous.index,index);
        if(!/\s$/u.test(text)){
          const glyph=row.glyphs.find(g=>g.left===previous.stop.x&&g.y===previous.stop.y&&g.char===text);
          if(!glyph)return [];
          upstream={row:current,x:glyph.right};
        }
      }
      current={...row,y,baseline:y/height};
      rows.push(current);
    }
    if(!current)return [];
    mapped.set(index,{...stop,row:current,upstream});
    if(y!=null)previous={index,stop};
  }
  const lines=prose({entry,rows,stops:mapped},pages);
  if(lines.length!==rows.length)return [];
  for(const line of lines){
    line.x=line.stops[0].x;
    line.width=line.stops.at(-1).x-line.x;
    if(!(line.width>0))return [];
    line.wrappedCell=true;
  }
  return lines;
}

// A tabular ships as one outer math box. Remove its envelope only, verify
// *every* cell in source order and use native body baselines for each row.
// Never infer a column by searching the page for a cell's text.
function table(source,block,place,record){
  if(!record)return [];
  const {page,dl,line,dx,dy,index}=record;
  let items=line.items;
  if(items[0]?.[0]==='m'&&items[0][1]==='on'&&items.at(-1)?.[0]==='m'&&items.at(-1)[1]==='off')
    items=items.slice(1,-1);
  const parts=block.rows.map(row=>row.map(part=>projection(source,block,part)));
  const combined={element:block,text:'',inlineMath:true};
  for(const entry of parts.flat()){
    if(entry.text==null)return [];
    entry.offset=combined.text.length;
    combined.text+=entry.text+' ';
  }
  const pages=new Map([[page,{dl:{...dl,lines:[dl.lines[index]]}}]]);
  const replacements=new Map([[0,{line:{...line,items},dx,dy}]]);
  const overlay={update:place,pages:new Map([[page,replacements]])};
  const frame=paragraphFrame({placements:[place]},pages,new Map([[place.par_id,combined]]),overlay);
  const paragraph=frame.byElement.get(block);
  if(!paragraph?.stops)return [];
  const [row]=paragraph.rows;
  // A row made entirely of formulas can still be located if one of
  // them is a single native baseline. Do not guess from a fraction.
  const mathLevels=[],scriptBases=[];
  let ys;
  for(const item of items){
    if(item[0]==='m'&&item[1]==='on')ys=new Set();
    else if(item[0]==='g'&&ys)ys.add(px(item[5]+dy));
    else if(item[0]==='m'&&item[1]==='off'){
      mathLevels.push(ys?.size===1?[...ys][0]:null);
      scriptBases.push(ys?.size===2?[...ys][0]:null);
      ys=null;
    }
  }
  const rows=[];
  let formula=0;
  for(const group of parts){
    const cells=[],levels=new Set(),fallback=new Set();
    let right=-Infinity,firstBase=Infinity;
    for(const [j,entry] of group.entries()){
      if(!entry.text)continue;
      const {part}=entry;
      const breaks=part.stacked?entry.runs.filter(item=>item.run.text==='\n'):[];
      const column=[];
      let start=0;
      for(const separator of [...breaks,null]){
        const end=separator?.start??entry.text.length;
        const stops=new Map(),textY=new Set(),mathY=new Set(),baselines=new Map();
        for(let i=start;i<=end;i++){
          const stop=paragraph.stops.get(entry.offset+i);
          if(!stop)continue;
          stops.set(i,stop);
          if(entry.text[i]===object){
            // A single scripted letter prints its base first. Do not
            // infer baselines from arbitrary multi-level math (fractions).
            const atom=entry.runs.find(r=>r.start===i)?.run;
            const scripted=atom?.type==='math'&&/^[a-zA-Z][_^](?:\d|\{\d+\})$/.test(source.slice(atom.bodyFrom,atom.bodyTo));
            const y=mathLevels[formula]??(scripted?scriptBases[formula]:null);
            formula++;
            if(y!=null){mathY.add(y);baselines.set(i,y);}
          }else if(i<end&&!/\s/.test(entry.text[i])){
            const y=stop.y*px(dl.page_height);
            textY.add(y);baselines.set(i,y);
          }
        }
        if(textY.size>1&&!part.stacked&&!block.spanned){
          const spec=block.columnRanges[j];
          if(!spec||!['p','X'].includes(source[spec.from]))return [];
          const lines=paragraphColumn(entry,row,stops,baselines,pages,px(dl.page_height));
          if(!lines.length||lines.some(l=>l.x<right))return [];
          levels.add(lines[0].base);
          column.push(...lines);
          continue;
        }
        const [cell]=prose({entry,rows:[row],stops},pages);
        if(!cell||cell.from==null)return [];
        cell.x=cell.stops[0].x;
        cell.width=cell.stops.at(-1).x-cell.x;
        if(right>cell.x)return [];
        if(part.stacked){
          // A stack sits on its last baseline. A strut with no printed
          // glyph cannot establish that baseline: keep the local draft.
          const ys=textY.size?textY:mathY;
          if(ys.size!==1)return [];
          const [baseline]=ys;
          if(column.length&&baseline<=column.at(-1).base)return [];
          cell.base=baseline;
          firstBase=Math.min(firstBase,baseline);
          if(separator){
            const edge=cell.stops.at(-1).x;
            append(cell,separator.run.from,separator.run.to,edge,edge,'\n');
            start=separator.end;
          }
        }
        column.push(cell);
        if(!separator){
          for(const y of textY)levels.add(y);
          for(const y of mathY)fallback.add(y);
        }
      }
      right=Math.max(...column.map(c=>c.x+c.width));
      cells.push(...column);
    }
    const measured=levels.size?levels:fallback;
    if(!cells.length&&group.every(entry=>entry.text==='')){
      rows.push({cells});
      continue;
    }
    if(measured.size!==1)return [];
    const [base]=measured;
    firstBase=Math.min(firstBase,base);
    if(rows.length&&firstBase<=rows.at(-1).base)return [];
    rows.push({base,firstBase,cells});
  }
  if(!parts.some(row=>row.some(entry=>entry.part.stacked)))fillBlankCells(source,block,rows,page,line,dx,dy);
  if(rows.some(row=>!row.cells.length))return [];
  // The outer box supplies the vertical extent. Interior hit boundaries
  // follow the measured baselines instead of a predicted font size.
  const top=px(line.y+dy-line.h),bottom=px(line.y+dy+line.d);
  const leading=rows.length>1?rows[1].firstBase-rows[0].base:bottom-top;
  const ascent=Math.min(leading,rows[0].firstBase-top);
  for(const [index,{base,cells,firstBase}] of rows.entries()){
    const y=index===0?top:firstBase-ascent;
    const end=index+1===rows.length?bottom:rows[index+1].firstBase-ascent;
    if(!(y<=base&&base<=end))return [];
    for(const [i,cell] of cells.entries()){
      const previous=cells[i-1],next=cells[i+1];
      const baseline=cell.part.stacked||cell.wrappedCell?cell.base:base;
      const boundary=(above,below)=>below-Math.min(ascent,(below-above)*.75);
      const a=previous?.part===cell.part?boundary(previous.base,baseline):y;
      const b=next?.part===cell.part?boundary(baseline,next.base):end;
      if(!(a<=baseline&&baseline<=b))return [];
      const box={base:baseline,y:a,height:b-a,ascent:baseline-a};
      Object.assign(cell,box);
      for(const c of cell.cells)Object.assign(c,box);
    }
  }
  const result=rows.flatMap(row=>row.cells);
  const start=line.items[0],end=line.items.at(-1);
  if(result.length&&start?.[0]==='m'&&end?.[0]==='m'&&end[2]>start[2]){
    result[0].grid={x:px(start[2]+dx),y:top,width:px(end[2]-start[2]),height:bottom-top};
  }
  return result;
}

function display(source,block,row,pages){
  const dl=pages.get(row.page).dl,w=px(dl.page_width),h=px(dl.page_height);
  let right=row.right;
  if(source.startsWith('\\begin{equation}',block.from)){
    const label=row.glyphs.map(g=>g.char).join('').match(/\([\d.]+\)$/)?.[0];
    if(label){
      const ink=row.glyphs.slice(0,-label.length);
      if(ink.length)right=Math.max(...ink.map(g=>g.right),...row.rules.map(r=>r.right));
    }
  }
  return objectLine(block,row.page,row.left*w,row.top*h,(right-row.left)*w,(row.bottom-row.top)*h,row.baseline*h);
}

// LuaTeX can discard the opening math surround at a glue break. A line
// edge is usable only if another occurrence of this exact source in the
// same paragraph proves the full glyph run, its origin and its advance.
// Never fill in split formulas, unique unknowns, or first-line omissions.
function leadingMath(source,entry,place,pages){
  const atoms=entry.runs.filter(item=>item.run.type==='math');
  const known=new Set(),missing=[],changes=new Map();
  let n=0,lineNumber=0;
  for(const fragment of place.fragments){
    const dl=pages.get(fragment.page).dl,records=placedRowIndex(dl);
    for(const [i,x] of fragment.xs.entries()){
      const {line,index}=placedRow(records,x,fragment.baselines[i]);
      const {items}=line;
      let start=null;
      for(const [k,item] of items.entries()){
        if(item[0]!=='m')continue;
        if(item[1]==='on'){
          if(start!=null)return;
          start=k;
          continue;
        }
        if(item[1]!=='off'||!atoms[n])return;
        const {run}=atoms[n++];
        const left=start==null?line.x:items[start][2];
        const glyphs=items.slice(start==null?0:start+1,k);
        if(!glyphs.length||glyphs.some(g=>g[0]!=='g'))return;
        const key=JSON.stringify([source.slice(run.from,run.to),item[2]-left,
          glyphs.map(([,font,cp,gid,gx,gy,w])=>[font,cp,gid,gx-left,gy-line.y,w])]);
        if(start!=null)known.add(key);
        else{
          if(!lineNumber||items[0][4]!==left)return;
          missing.push(key);
          if(!changes.has(fragment.page))changes.set(fragment.page,new Map());
          changes.get(fragment.page).set(index,{line:{...line,items:[['m','on',left],...items]},dx:0,dy:0});
        }
        start=null;
      }
      if(start!=null)return;
      lineNumber++;
    }
  }
  if(n===atoms.length&&missing.length&&missing.every(key=>known.has(key)))return {update:place,pages:changes};
}

// A numbered reference in a paragraph preceding a list can share its
// placement with the list. Only consume the complete, verified text prefix.
// Never search for a reference number in an unrelated row.
function referencePrefix(source,entry,place,pages){
  const {block,unsupported:run}=entry;
  if(block.type!=='paragraph'||run?.type!=='raw'||!/^\\ref\{[^{}]+\}$/.test(source.slice(run.from,run.to)))return;
  const probe=projection(source,block,block,{run,text:object});
  if(probe.text==null)return;
  const ref=probe.runs.find(item=>item.run===run);
  const prefix=probe.text.slice(0,ref.start).replace(/\s/gu,'');
  const suffix=probe.text.slice(ref.end).replace(/\s/gu,'');
  if(!prefix||!suffix)return;
  const frame=paragraphFrame({placements:[place]},pages,new Map([[place.par_id,probe]]));
  const rows=frame.byElement.get(block)?.rows;
  if(!rows)return;
  let printed='';
  for(const row of rows){
    printed+=row.glyphs.map(g=>g.char).join('');
    if(printed.length<=prefix.length+suffix.length)continue;
    if(!printed.startsWith(prefix))return;
    if(!printed.endsWith(suffix))continue;
    const number=printed.slice(prefix.length,-suffix.length);
    if(!/^\d+(?:\.\d+)*$/.test(number))return;
    return projection(source,block,block,{run,text:number});
  }
}

// Work on the coordinates of this placement only. Never infer a missing
// row from the previous row's height (especially across columns).
function recordsFor(place,pages){
  const rows=[];
  for(const f of place.fragments??[]){
    const dl=pages.get(f.page)?.dl,count=f.last_line-f.first_line+1;
    if(!dl||f.approximate||!count||f.xs?.length!==count||f.baselines?.length!==count)return;
    const index=placedRowIndex(dl);
    for(const [i,x] of f.xs.entries()){
      const record=placedRow(index,x,f.baselines[i]);
      if(!record)return;
      rows.push({...record,page:f.page});
    }
  }
  return rows;
}

function portion(place,rows){
  return {...place,fragments:rows.map(({x,y,page},i)=>({
    page,first_line:i+1,last_line:i+1,xs:[x],baselines:[y],approximate:false
  }))};
}

// Isolate one incomplete inline formula. Its interior and both uncertain
// edges stay read-only. Verify every glyph of BOTH flanks independently,
// including any other math atoms, before exposing either side.
function separatedProse(entry,place,pages){
  if(!entry.inlineMath||!entry.text||entry.block.type!=='paragraph')return [];
  const rows=recordsFor(place,pages);
  if(!rows)return [];
  let opened,cut,n=0,depth=0;
  for(const [i,{line}] of rows.entries()){
    // When TeX discards an opening surround at the line break, nested
    // math inside that formula must not count as independent source atoms.
    let balance=depth,lowest=depth;
    for(const it of line.items)if(it[0]==='m'){
      balance+=it[1]==='on'?1:-1;
      lowest=Math.min(lowest,balance);
    }
    if(lowest<0){
      if(!i||depth||lowest!==-1)return [];
      depth=1;
    }
    for(const [j,it] of line.items.entries()){
      if(it[0]!=='m')continue;
      if(it[1]==='on'){
        if(depth++)continue;
        opened={i,j};
      }else if(it[1]==='off'){
        if(depth&&--depth)continue;
        if(!opened||opened.i!==i){
          if(cut||!i||opened&&opened.i!==i-1||!j)return [];
          cut={before:opened??{i:i-1,j:rows[i-1].line.items.length},after:{i,j:j+1},n};
        }
        n++;opened=null;
      }else return [];
    }
  }
  const atoms=entry.runs.filter(x=>x.run.type==='math');
  if(!cut||opened||n!==atoms.length)return [];
  const gap=atoms[cut.n];
  const flank=(from,to,start,end)=>{
    const text=entry.text.slice(from,to);
    const length=text.replace(/[\s\ufffc]/gu,'').length;
    if(!length||length<2&&(!from||gap.start<4||gap.run.type!=='math'))return [];
    const runs=entry.runs.filter(r=>r.start>=from&&r.end<=to)
      .map(r=>({...r,start:r.start-from,end:r.end-from}));
    const owner={...entry,runs,text};
    const subset=rows.slice(start.i,end.i+1);
    const update=portion(place,subset),changes=new Map();
    for(const [k,r] of subset.entries()){
      if(k!==0&&k!==subset.length-1)continue;
      const items=r.line.items.slice(k===0?start.j:0,k===subset.length-1?end.j:undefined);
      if(!items.length)return [];
      if(!changes.has(r.page))changes.set(r.page,new Map());
      changes.get(r.page).set(r.index,{line:{...r.line,items},dx:0,dy:0});
    }
    const frame=paragraphFrame({placements:[update]},pages,new Map([[place.par_id,owner]]),{update,pages:changes});
    const paragraph=frame.byElement.get(entry.part);
    return paragraph?prose(paragraph,pages):[];
  };
  const left=flank(0,gap.start,{i:0,j:0},cut.before);
  const right=flank(gap.end,entry.text.length,cut.after,{i:rows.length-1});
  return left.length&&right.length?[...left,...right]:[];
}

// An equation with a unique printed number can delimit neighbouring
// paragraphs even if its internal math markers are not inline atom pairs.
function equationNeighbours(source,blocks,place,pages){
  const at=blocks.findIndex(b=>b.type==='math');
  if(at<0||!source.startsWith('\\begin{equation}',blocks[at].from)||
    blocks.some((b,i)=>i!==at&&b.type!=='paragraph')||at>1||blocks.length-at>2)return [];
  const rows=recordsFor(place,pages);
  if(!rows)return [];
  const numbered=rows.filter(r=>r.line.items.some(it=>it[0]==='m')&&
    /\([\d.]+\)$/.test(r.line.items.filter(it=>it[0]==='g').map(it=>String.fromCodePoint(it[2])).join('')));
  if(numbered.length!==1)return [];
  const index=rows.indexOf(numbered[0]);
  if(Boolean(at)!==Boolean(index)||(at+1<blocks.length)!==(index+1<rows.length))return [];
  const result=[];
  for(const [i,b] of blocks.entries()){
    if(i===at)continue;
    const sub=portion(place,i<at?rows.slice(0,index):rows.slice(index+1));
    result.push(...placed(source,[b],sub,pages));
  }
  return result;
}

// A single body span can contain several prose paragraphs separated by
// displays. rtex assigns positive paragraph IDs to text and zero to the
// display rows. Split only if the two complete sequences agree in order.
function groupedProse(source,blocks,place,pages){
  if(blocks.length<2)return [];
  const units=[];
  for(const block of blocks){
    const display=block.type==='math'||block.type==='raw'&&
      /^\\begin\{(?:align|gather|multline|subequations|equation)\*?\}/.test(source.slice(block.from,block.to));
    if(!display&&block.type!=='paragraph'&&block.type!=='heading')return [];
    if(units.at(-1)?.display!==display)units.push({display,blocks:[]});
    units.at(-1).blocks.push(block);
  }
  if(units.length<2)return [];
  const records=recordsFor(place,pages);
  if(!records?.length)return [];
  // amsthm may put its empty proof square on a line by itself.
  if(blocks.at(-1).proseEnvironment==='proof'&&records.at(-1).line.items.length===4&&
      records.at(-1).line.items.every(it=>it[0]==='r'))records.pop();
  // A terminal footnote can share the unit but ships its own paragraph.
  // Exclude it only when both the superscript and the entire note agree.
  const tail=blocks.at(-1).runs?.at(-1);
  const note=tail?.type==='raw'&&/^\\footnote\{([^{}\\]+)\}$/u.exec(source.slice(tail.from,tail.to));
  if(note&&records.length>1){
    const end=records.at(-1).line.par;
    const start=records.findLastIndex(r=>r.line.par!==end)+1;
    const printed=rs=>rs.flatMap(r=>r.line.items).filter(i=>i[0]==='g')
      .map(i=>String.fromCodePoint(i[2])).join('');
    const number=/\d+$/.exec(printed(records.slice(start-1,start)))?.[0];
    if(start>0&&number&&printed(records.slice(start))===number+note[1].replace(/\s/gu,''))records.length=start;
  }
  const runs=[],seen=new Set();
  for(const [index,record] of records.entries()){
    const {par,unit,row,i}=record.line;
    if(!Number.isSafeInteger(par)||par<0||!Number.isSafeInteger(unit)||
        unit!==records[0].line.unit||row!==index+1)return [];
    if(par!==runs.at(-1)?.par){
      if(seen.has(par))return [];
      if(par)seen.add(par);
      runs.push({par,rows:[]});
    }
    if(par&&i!==runs.at(-1).rows.length+1)return [];
    runs.at(-1).rows.push(record);
  }
  if(runs.length!==units.length||runs.some((r,i)=>(r.par===0)!==units[i].display))return [];
  const result=[];
  for(const [i,{par,rows}] of runs.entries()){
    const unit=units[i].blocks;
    // A contiguous group of display rows has a unique owner only if
    // there is one source display between these verified boundaries.
    if(!par&&(unit.length!==1||unit[0].type!=='math'))continue;
    const mapped=placed(source,unit,portion(place,rows),pages);
    result.push(...mapped);
  }
  return result;
}

// A numeric citation with a literal postnote may be on the far side of
// a broken math boundary. Read only the terminal bracketed box, then let
// the regular verifier check both complete flanks. Never infer a key.
function finalCitation(source,entry,place,pages){
  const run=entry.unsupported;
  const match=/^\\cite\[([^\[\]{}\\]+)\]\{[^,{}\s]+\}$/u.exec(source.slice(run.from,run.to));
  if(!match)return;
  const after=entry.block.runs.slice(entry.block.runs.indexOf(run)+1);
  if(after.some(r=>r.type!=='text'))return;
  const suffix=after.map(r=>r.text).join('').replace(/\s/gu,'');
  const last=recordsFor(place,pages)?.at(-1)?.line;
  if(!last)return;
  const glyphs=last.items.filter(op=>op[0]==='g'&&op[5]===last.y);
  if(!glyphs.every(g=>Number.isSafeInteger(g[2])&&g[2]>=0&&g[2]<=0x10ffff))return;
  const printed=glyphs.map(g=>String.fromCodePoint(g[2])).join('');
  if(!printed.endsWith(suffix))return;
  const label=/\[\d+,([^\[\]]+)\]$/u.exec(printed.slice(0,printed.length-suffix.length));
  if(label?.[1]===match[1].replace(/\s/gu,''))return {run,text:label[0]};
}

// A run-in heading and its following prose can share one TeX line.
// Verify the heading as a protected prefix, then expose only the body.
function runIn(source,heading,body,place,pages){
  if(!/^\\(?:sub)?paragraph\*?\{/.test(source.slice(heading.from,heading.to))||
     !heading.runs?.length||heading.runs.some(r=>r.type!=='text'))return [];
  const prefix={type:'raw',from:heading.from,to:heading.to};
  const part={...body,runs:[prefix,...body.runs]};
  const entry=projection(source,body,part,{run:prefix,text:heading.runs.map(r=>r.text).join('')});
  if(!entry.text)return [];
  const paragraph=paragraphFrame({placements:[place]},pages,new Map([[place.par_id,entry]])).byElement.get(part);
  if(!paragraph)return [];
  const lines=prose(paragraph,pages);
  if(lines[0]?.cells[0]?.atom!==prefix)return [];
  const result=[];
  for(const line of lines){
    const cells=line.cells.filter(c=>c.atom!==prefix);
    if(!cells.length)continue;
    const {from,x}=cells[0];
    result.push({...line,part:body,cells,from,x,width:line.x+line.width-x,
      stops:line.stops.filter(s=>s.pos>=from)});
  }
  return result;
}

// wrapfig can ship the raster and caption inside the first prose line.
// Split the hit map only. The native display list remains the paint source.
function wrappedRows(source,blocks,place,pages){
  const records=recordsFor(place,pages);
  if(!records?.length)return [];
  const images=records.filter(r=>r.line.items.some(i=>i[0]==='i'));
  if(images.length!==1||images[0]!==records[0])return [];
  const [first]=records;
  const image=picture(blocks[0],first);
  if(!image.length)return [];
  const {page,dl,index,line}=first;
  // The caption sits on a different baseline. Only use the remaining
  // glyphs if the normal paragraph mapper verifies them against the source.
  const start=line.items.findIndex(i=>i[0]==='g'&&i[5]===line.y);
  if(start<=line.items.findIndex(i=>i[0]==='i'))return image;
  const lines=dl.lines.slice();
  lines[index]={...line,items:line.items.slice(start)};
  const copy=new Map(pages),sheet=pages.get(page);
  copy.set(page,{...sheet,dl:{...dl,lines}});
  return image.concat(placed(source,blocks.slice(1),place,copy));
}

// A separate caption shares the figure/table placement. Require the
// generated number and all authored glyphs, and never expose the number
// as a source range. Captions embedded in a transformed box stay opaque.
function captionRows(source,block,place,pages,records){
  const part=block.caption;
  if(!records.length||!part?.runs.length)return [];
  const entry=projection(source,block,part);
  if(!entry.text)return [];
  const glyphs=records[0].line.items.filter(it=>it[0]==='g'&&it[5]===records[0].line.y);
  const title=glyphs.map(it=>String.fromCodePoint(it[2])).join('');
  const prefix=/^(?:Figure|Fig\.?|Table|图|表)\d+(?:\.\d+)*[:.：]?/u.exec(title)?.[0];
  if(!prefix)return [];
  entry.hasLabel=true;
  entry.customLabel=true;
  const owner={proseParagraphs:[entry],inlineMath:entry.inlineMath};
  const layout={placements:[portion(place,records)]};
  const paragraph=paragraphFrame(layout,pages,new Map([[place.par_id,owner]])).byElement.get(part);
  if(!paragraph)return [];
  const first=paragraph.rows[0].glyphs[0];
  const start=glyphs[prefix.length];
  if(!first||!start||Math.abs(first.left*records[0].dl.page_width-start[4])>1)return [];
  return prose(paragraph,pages);
}

// amsthm places its generated run-in label between two colour
// operations. Exclude only that leading group from the hit map. The
// ordinary verifier must still consume the entire remaining body.
function labelledBody(source,block,place,pages){
  const first=recordsFor(place,pages)?.[0];
  if(!first)return [];
  const {line,dl,page,index}=first;
  const end=line.items.findIndex((it,i)=>i>0&&it[0]==='c');
  if(line.items[0]?.[0]!=='c'||end<2||end===line.items.length-1||
      !line.items.slice(1,end).every(it=>it[0]==='g'))return [];
  const copy=new Map(pages),lines=dl.lines.slice();
  lines[index]={...line,items:line.items.slice(end+1)};
  copy.set(page,{...pages.get(page),dl:{...dl,lines}});
  return placed(source,[block],place,copy,null,true);
}

function placed(source,blocks,place,pages,warm,unlabelled=false){
  const [block]=blocks;
  if(!warm&&blocks.length===2&&block.type==='image'&&blocks[1].type==='paragraph'&&
      source.startsWith('\\begin{wrapfigure}',block.from))return wrappedRows(source,blocks,place,pages);
  if(!warm&&blocks.length===2&&block.type==='heading'&&blocks[1].type==='paragraph'){
    const body=runIn(source,block,blocks[1],place,pages);
    if(body.length)return body;
  }
  if(!warm&&blocks.length===1&&block.caption&&['image','table'].includes(block.type)){
    const records=recordsFor(place,pages);
    if(!records)return [];
    const graphic=block.type==='image';
    const candidates=records.filter(r=>block.tikzSource?vectorRow(r.line):graphic?r.line.items.some(i=>i[0]==='i'||block.clip&&i[0]==='r'):
      r.line.items[0]?.[0]==='m'&&r.line.items.at(-1)?.[0]==='m');
    if(candidates.length===1){
      const [record]=candidates;
      const rows=graphic?picture(block,record):table(source,block,portion(place,candidates),record);
      if(!rows.length)return [];
      const others=records.filter(r=>r!==record);
      const caption=captionRows(source,block,place,pages,block.noteAfter?
        records.slice(0,records.indexOf(record)):others);
      return rows.concat(caption);
    }
    if(records.length>1)return [];
  }
  if(blocks.length===1&&block.type==='image')return warm?[]:picture(block,singleRecord(place,pages));
  if(blocks.length===1&&block.type==='table')return table(source,block,warm?.update??place,singleRecord(place,pages,warm));
  if(!warm&&!unlabelled&&blocks.length===1&&block.generatedLabel){
    const body=labelledBody(source,block,place,pages);
    if(body.length)return body;
  }
  const entries=blocks.flatMap(b=>(b.items??[b]).map(part=>projection(source,b,part)));
  if(!warm&&entries[0]?.unsupported){
    entries[0]=referencePrefix(source,entries[0],place,pages)??entries[0];
  }
  if(unlabelled)entries[0].hasLabel=false;
  const math=entries.filter(e=>e.block.type==='math');
  const single=entries.length===1&&!entries[0].hasLabel;
  let owner=single?entries[0]:{proseParagraphs:entries,inlineMath:entries.some(e=>e.inlineMath)};
  if(single&&math.length)owner.node={type:{name:'mathBlock'}};
  const layout={placements:[place]};
  const bindings=new Map([[place.par_id,owner]]);
  if(single&&block.type==='paragraph'&&owner.unsupported){
    const run=owner.unsupported;
    if(run.type!=='raw'||!/^\\[a-zA-Z@]/.test(source.slice(run.from,run.to)))return [];
    const probe=projection(source,block,block,{run,text:object});
    bindings.set(place.par_id,probe.text===null?
      {...probe,inlineMath:block.runs.some(r=>r.type==='math'),node:{type:{name:'mathBlock'}}}:probe);
    const paragraph=paragraphFrame(layout,pages,bindings,warm).byElement.get(block);
    const footnote=probe.text&&run===block.runs.at(-1)&&/^\\footnote\{[^{}\\]+\}$/.test(source.slice(run.from,run.to))&&
      paragraph?.stops&&paragraph.rows.at(-1)?.glyphs.at(-1)?.char===object;
    const box=footnote?{run,text:object}:probe.text===null?referenceBoxes(source,block,paragraph?.rows):
      inlineBox(probe,paragraph?.rows)??(!warm&&finalCitation(source,owner,place,pages));
    if(!box)return [];
    owner=projection(source,block,block,box);
    bindings.set(place.par_id,owner);
  }
  let frame=paragraphFrame(layout,pages,bindings,warm);
  if(!warm&&single&&owner.inlineMath&&frame.byElement.size&&!frame.byElement.get(owner.part).stops){
    const recovered=leadingMath(source,owner,place,pages);
    if(recovered)frame=paragraphFrame(layout,pages,bindings,recovered);
  }
  const result=[];
  for(const paragraph of frame.byElement.values()){
    const {entry,rows}=paragraph;
    if(entry.block.type==='math'){
      if(rows.length===1)result.push(...display(source,entry.block,rows[0],pages));
      else if(single&&rows.length&&rows.every(r=>r.page===rows[0].page)&&
          /^\\begin\{(?:align|gather|multline)\*?\}/.test(source.slice(entry.block.from,entry.block.to))){
        const box={...rows[0],left:Math.min(...rows.map(r=>r.left)),right:Math.max(...rows.map(r=>r.right)),
          top:Math.min(...rows.map(r=>r.top)),bottom:Math.max(...rows.map(r=>r.bottom))};
        result.push(...display(source,entry.block,box,pages));
      }
    }else result.push(...prose(paragraph,pages));
  }
  if(!warm&&!result.length){
    if(single&&block.type==='paragraph')return separatedProse(owner,place,pages);
  }
  // A display can share a Body span with the prose on both sides. Only a
  // single unclaimed native line between two fully verified sides may own it.
  if(!single&&math.length===1&&frame.byElement.size===entries.length-1){
    const opaque={element:block,text:null,node:{type:{name:'mathBlock'}}};
    const rows=paragraphFrame(layout,pages,new Map([[place.par_id,opaque]]),warm).byElement.get(block)?.rows;
    const index=entries.indexOf(math[0]);
    const counts=entries.map(e=>frame.byElement.get(e.part)?.rows.length??0);
    if(rows?.length===1+counts.reduce((n,v)=>n+v,0)){
      const at=counts.slice(0,index).reduce((n,v)=>n+v,0);
      result.push(...display(source,math[0].block,rows[at],pages));
    }
  }
  if(!warm&&!single&&math.length===1&&!result.some(r=>r.block.type==='paragraph'))
    result.push(...equationNeighbours(source,blocks,place,pages));
  return result;
}

// graphicx emits glyph positions before applying the PDF matrix. Keep the
// display list intact for painting; use its scaled positions for editing.
// Only a closed, axis-aligned run of literal glyphs has monotonic carets.
function scaleText(line){
  if(!line.items.some(it=>it[0]==='M')||line.items.some(it=>it[0]==='i'))return line;
  const items=[];
  let saved=false,scale;
  for(const item of line.items){
    if(item[0]==='M'){
      const [,op,x,y,values]=item;
      if(op==='save'&&!saved)saved=true;
      else if(op==='restore'&&saved&&scale){saved=false;scale=null;}
      else if(op==='set'&&saved&&!scale&&typeof values==='string'){
        const v=values.trim().split(/\s+/).map(Number);
        const [a,b,c,d]=v;
        if(v.length!==4||![...v,x,y].every(Number.isFinite)||b||c||a<=0||d<=0)return;
        scale={a,d,x,y};
      }else return;
    }else if(scale){
      if(item[0]!=='g')return;
      const {a,d,x,y}=scale,g=item.slice();
      g[4]=x+(g[4]-x)*a;g[5]=y+(g[5]-y)*d;g[6]*=a;
      items.push(g);
    }else items.push(item);
  }
  if(!saved)return {...line,items};
}
function scaledPages(pages){
  const result=new Map();
  for(const [number,page] of pages){
    const lines=page.dl.lines.map(line=>vectorRow(line)?line:scaleText(line)??{...line,items:[]});
    result.set(number,{...page,dl:{...page.dl,lines}});
  }
  return result;
}

// Accept either the session's assembled page map, or a complete sequence
// of rtex deltas. Coordinates are page-local CSS px, page numbers 1-based.
export function nativeRows(input){
  const {source,doc=parse(source),path=input.mainFile??'main.tex',spans=input.sourceSpans,
    event,events,sourceRevision=events?input.revision:undefined}=input;
  let {layout=event,warm=event?.event==='ParagraphUpdate'?event:null,pages}=input;
  if(events){
    const deltas=completePageDeltas();
    for(const message of events){
      if(message.event!=='LayoutUpdate')continue;
      let complete;
      try{complete=deltas.apply(message,-1);}catch{return [];}
      if(complete){layout=message;pages=complete;}
    }
  }
  const phase=input.intermediate||input.warmFromIntermediate?'Converging':'Converged';
  if(input.prefix){
    if(warm||!pages?.size||layout?.event!=='PagePreview'||layout.source_revision!==sourceRevision)return [];
  }else{
    if(!layout||layout.compile?.state!=='Ok'||layout.convergence?.state!==phase||
        sourceRevision!=null&&(warm??layout).versions?.source_revision!==sourceRevision)return [];
    pages??=new Map((layout.pages_changed??[]).map(page=>[page.page,page]));
    if(!pages.size||pages.size!==layout.pages_total)return [];
  }
  if(warm){
    const changes=input.replacements??warmRows(warm,layout,pages);
    if(!changes)return [];
    warm={update:warm,pages:changes};
  }
  if(source.includes('\\resizebox'))pages=scaledPages(pages);
  const groups=owners(source,doc.blocks,Array.isArray(spans)?spans:spans?.[path]??[]);
  const rows=[],seen=new Set(),duplicates=new Set();
  for(const {par_id} of layout.placements??[]){
    if(seen.has(par_id))duplicates.add(par_id);
    seen.add(par_id);
  }
  // With a blank line after wrapfigure rtex creates two spans but
  // ships both in the next paragraph. Only join adjacent, unambiguous
  // spans on a full frame. Floating (uppercase) placements can move.
  if(!warm&&!input.prefix&&source.includes('\\begin{wrapfigure}')){
    let previous;
    for(const [id,blocks] of groups){
      const [body]=blocks;
      if(previous&&blocks.length===1&&body.type==='paragraph'&&
          !source.slice(previous.to,body.from).trim()){
        groups.set(id,[previous,body]);
      }
      previous=blocks.length===1&&!seen.has(id)&&body.fixedWrap?body:null;
    }
  }
  for(const place of layout.placements??[]){
    if(duplicates.has(place.par_id)||warm&&warm.update.par_id!==place.par_id)continue;
    const blocks=groups.get(place.par_id);
    if(!blocks)continue;
    // TeX can assign only the caption (and preceding prose) to a float
    // placement. Bind the adjacent drawing only if that exact caption
    // verifies, and never pair by document order or a guessed filename.
    const diagram=blocks.at(-1);
    if(!warm&&!input.prefix&&diagram.tikzSource&&diagram.caption&&diagram.float&&
        blocks.slice(0,-1).every(b=>b.type==='paragraph')){
      const records=recordsFor(place,pages),last=records?.at(-1);
      const offset=diagram.caption.from<diagram.commandFrom?1:-1;
      const line=last?.dl.lines[last.index+offset];
      if(line&&vectorRow(line)&&!records.some(r=>r.line===line)){
        const caption=captionRows(source,diagram,place,pages,[last]);
        if(caption.length){
          const preceding=blocks.slice(0,-1);
          if(preceding.length&&records.length>1)
            rows.push(...placed(source,preceding,portion(place,records.slice(0,-1)),pages));
          rows.push(...picture(diagram,{...last,line}),...caption);
          continue;
        }
      }
    }
    let region=place;
    // article.cls emits a generated heading on its own paragraph. Strip
    // only that native group, then require exact body glyph alignment.
    if(!warm&&blocks.every(b=>b.proseEnvironment==='abstract')){
      const records=recordsFor(place,pages);
      const title=records?.[0]?.line.par;
      if(title>0&&records[1]?.line.par>0&&records[1].line.par!==title)
        region=portion(place,records.slice(1));
    }
    const mapped=placed(source,blocks,region,pages,warm);
    rows.push(...mapped);
    if(!warm&&blocks.length>1){
      const covered=new Set(mapped.map(r=>r.block));
      if(blocks.some(b=>(b.type==='paragraph'||b.type==='math')&&!covered.has(b))){
        for(const row of groupedProse(source,blocks,region,pages)){
          if(!covered.has(row.block))rows.push(row);
        }
      }
    }
  }
  return rows.sort((a,b)=>a.from-b.from);
}

// A warm box can have correct lines before the page builder knows which
// page they belong to. Map the box in its own coordinate system. The caller
// owns its provisional position and must never export it as a page.
export function paragraphBox(frame,doc){
  const {source,sourceSpans,event}=frame;
  const blocks=owners(source,doc.blocks,sourceSpans).get(event.par_id);
  if(blocks?.length!==1||blocks[0].type!=='paragraph')return [];
  const {dl}=event,lines=dl.lines;
  const width=dl.width,height=dl.height+dl.depth;
  if(!(width>0&&height>0&&lines.length))return [];
  const pages=new Map([[1,{dl:{...dl,page_width:width,page_height:height}}]]);
  const fragment={page:1,first_line:1,last_line:lines.length,
    xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y)};
  const rows=placed(source,blocks,{par_id:event.par_id,fragments:[fragment]},pages);
  return rows.length===lines.length?rows:[];
}
