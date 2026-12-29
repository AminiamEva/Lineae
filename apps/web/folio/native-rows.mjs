import {parse,referenceAt} from './parse.mjs';
import {paragraphFrame} from '../src/typesetting/rtex/paragraph-geometry.mjs';
import {placedRow,placedRowIndex} from '../src/typesetting/rtex/placed-rows.mjs';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {registeredRasterHits} from '../src/typesetting/rtex/raster-assets.mjs';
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
  const entry={element:part,block,part,text:'',runs:[],hasLabel:block.type==='list'||block.type==='heading'&&!block.starred,
    customLabel:part.custom,inlineMath:false,texPunctuation:true};
  if(!part.runs){entry.text=null;return entry;}
  for(const run of part.runs){
    if(run.type==='raw'&&/^\\(?:newpage|clearpage|pagebreak|noindent)$/.test(source.slice(run.from,run.to)))continue;
    const printed=opaque instanceof Map?opaque.get(run):run===opaque?.run?opaque.text:undefined;
    if(run.type!=='text'&&run.type!=='math'&&printed===undefined){
      entry.text=null;entry.unsupported=run;return entry;
    }
    // The built-in logos use raised/lowered capital glyphs. Their source
    // command remains a single unit with no editable interior.
    const text=printed??(run.type==='math'?object:run.atomic?run.text.toUpperCase():run.text);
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

// Only accept multiple computed references when the complete line can be
// consumed deterministically. Never search for a particular printed number.
function referenceBoxes(source,block,rows){
  if(rows?.length!==1||rows[0].opaqueOperations||rows[0].rules.length)return;
  const {glyphs,baseline}=rows[0];
  if(glyphs.some(g=>!g.char||g.y!==baseline))return;
  const printed=glyphs.map(g=>g.char).join('');
  let at=0;
  const boxes=new Map();
  for(const r of block.runs){
    if(r.type==='text'){
      const text=r.text.replace(/\s/gu,'');
      if(!printed.startsWith(text,at))return;
      at+=text.length;
      continue;
    }
    const ref=referenceAt(source,r);
    if(!ref||!['ref','eqref','pageref'].includes(ref.command))return;
    const pattern=ref.command==='eqref'?/^\(\d+(?:\.\d+)*\)/:/^\d+(?:\.\d+)*/;
    const text=pattern.exec(printed.slice(at))?.[0];
    if(!text||ref.command!=='eqref'&&/\d/.test(printed[at-1]??''))return;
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
  // CJK punctuation compression can make the glue after a full stop
  // negative. Keep both source stops at the next glyph's origin instead
  // of dropping the whole paragraph or moving that glyph.
  let prior;
  for(const [at,stop] of stops){
    if(prior&&prior.stop.row===stop.row&&prior.stop.x>stop.x&&/^\s+$/u.test(text.slice(prior.at,at)))
      prior.stop.x=stop.x;
    prior={at,stop};
  }
  const lines=new Map();
  for(const row of rows){
    const dl=pages.get(row.page).dl,w=px(dl.page_width),h=px(dl.page_height);
    const line=lineBox(block,part,row.page,row.left*w,row.top*h,(row.right-row.left)*w,
      (row.bottom-row.top)*h,row.baseline*h);
    if(row.boxRight!=null)line.boxRight=row.boxRight*w;
    if(Number.isFinite(row.markerLeft))line.markerLeft=row.markerLeft*w;
    lines.set(row,line);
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
      const left=x*w,right=end.row===row?end.x*w:left;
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
      const count=!atomic&&(/^(?:\s+|``|''|-{2,3})$/.test(segment)||shape&&segment!==object)?segment.length:1;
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
        if(run.glue)line.cells.at(-1).glue=true;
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

function picture(block,record){
  if(!record)return [];
  const {page,dl,line}=record;
  const images=line.items.filter(item=>item[0]==='i');
  if(images.length!==1)return [];
  const id=images[0][1],info=dl.images_info?.[id];
  if(info?.cached_picture)return [];
  // The source placement owns exactly one graphic. Reuse the painter's
  // transform stack, including graphicx's translate/scale around its origin.
  const hits=registeredRasterHits({lines:[line],images_info:{[id]:{file:block.path}}},()=>true);
  if(hits.length!==1)return [];
  const {transform:[a,b,c,d,e,f],box:[x,y,w,h]}=hits[0];
  if(b||c||a<=0||d<=0)return [];
  return objectLine(block,page,px(a*x+e),px(d*y+f),px(a*w),px(d*h),px(line.y));
}

// Ordinary tabular rows share a strut. Recover its advance from the box
// minus the actual horizontal rules. Require a second measurement (an
// interior rule or another printed row) before filling any missing baseline.
function blankRowBases(source,block,rows,line,dy,vertical){
  if(block.rowRanges.some(r=>r.to>r.bodyTo&&source[r.to-1]===']'))return false;
  const rules=[];
  const left=line.items[0][2],right=line.items.at(-1)[2];
  for(let i=1;i<line.items.length-1;i++){
    const item=line.items[i];
    if(item[0]==='g')continue;
    if(item[0]!=='r'||item[1]!==left||item[3]!==right-left||!(item[4]>0))return false;
    rules.push(item);
  }
  if(block.rules[0]==='toprule'){
    // A single booktabs header measures both gaps around the middle rule.
    // Check the body stride against printed rows and the bottom rule.
    const n=rows.length;
    if(n<4||rows[0].base==null||rules.length!==3||block.rules[1]!=='midrule'||
        block.rules[n]!=='bottomrule'||block.dividers.flat().length!==3)return false;
    const [top,mid,bottom]=rules;
    const header=Math.round(rows[0].base/px(1))-dy;
    const after=header-top[2]-top[4],before=mid[2]-header;
    const first=mid[2]+mid[4]+after,last=bottom[2]-before;
    const step=(last-first)/(n-2);
    if(after<=0||before<=0||step<=0||!Number.isInteger(step))return false;
    let printed=0;
    for(let i=1;i<n;i++){
      const base=px(first+(i-1)*step+dy);
      if(rows[i].base==null)rows[i].base=rows[i].firstBase=base;
      else{
        if(Math.abs(rows[i].base-base)>px(2))return false;
        printed++;
      }
    }
    return printed>=2;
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
    if(vertical){
      if(vertical[i][2]!==y||vertical[i][4]!==step)return false;
      verified=true;
    }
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

// In a fully ruled grid each row ships the same n+1 vertical rectangles.
// Accept only complete, repeated edges, including both outside borders.
// The remaining horizontal rules still verify the blank-row stride.
function gridRules(line,slots,count){
  const left=line.items[0][2],right=line.items.at(-1)[2];
  const vertical=line.items.filter(item=>item[0]==='r'&&item[3]<item[4]);
  const n=slots.filter(s=>s==='|').length;
  if(!n||vertical.length!==n*count)return;
  let next=0;
  const edges=slots.map(s=>s==='|'?vertical[next++]:null);
  if(edges[0]&&edges[0][1]!==left)return;
  const last=edges.at(-1);
  if(last&&last[1]+last[3]!==right)return;
  for(const [i,rule] of vertical.entries()){
    const j=i%n,first=vertical[i-j];
    if(!(rule[3]>0)||rule[1]!==vertical[j][1]||rule[3]!==vertical[j][3]||
        rule[2]!==first[2]||rule[4]!==first[4])return;
    const prev=vertical[i-1];
    if(j&&prev[1]+prev[3]>=rule[1])return;
    if(!j&&i&&prev[2]+prev[4]>rule[2])return;
  }
  return {edges,rows:vertical.filter((_,i)=>i%n===0)};
}

function fillBlankCells(source,block,rows,page,line,dx,dy){
  const n=block.align.length;
  if(block.fixedGrid||rows.every(r=>r.cells.length===n))return;
  const start=line.items[0],end=line.items.at(-1);
  if(start?.[0]!=='m'||start[1]!=='on'||end?.[0]!=='m'||end[1]!=='off')return;
  // The parser has already checked nonprinting modifiers. Keep the actual
  // intercolumn material separate from the alignment of the base column.
  const ranges=block.columnRanges;
  const names=ranges.map(c=>source[c.to-1]).join('');
  if(!/^[lcrX]+$/.test(names))return;
  const flex=names.indexOf('X');
  if(block.stretch!==(flex>=0)||names.lastIndexOf('X')!==flex)return;
  const slots=Array.from({length:n+1},(_,j)=>
    source.slice(ranges[j-1]?.to??block.columnFrom,ranges[j]?.from??block.columnTo).trim());
  if(slots.some(s=>s!==''&&s!=='|'&&s!=='@{}'))return;
  const grid=gridRules(line,slots,rows.length);
  if(!grid&&slots.includes('|'))return;
  const edges=grid?.edges;
  if(rows.some(row=>!row.cells.length)){
    const horizontal=edges?{...line,items:line.items.filter(it=>it[0]!=='r'||it[3]>=it[4])}:line;
    if(!blankRowBases(source,block,rows,horizontal,dy,grid?.rows))return;
  }
  const widths=Array(n).fill(0),anchors=[];
  const fractions=block.align.map(a=>({l:0,c:.5,r:1})[a]);
  const matrix=rows.map(({cells},i)=>{
    const mapped=new Map(cells.map(c=>[c.part,c]));
    return block.rows[i].map((part,j)=>{
      const cell=mapped.get(part);
      if(cell&&cell.width>=widths[j]){
        widths[j]=cell.width;
        // TeX rounds glue in scaled points. Reuse the measured alignment
        // edge instead of distributing a rounding remainder across cells.
        anchors[j]=cell.x+cell.width*fractions[j];
      }
      return cell;
    });
  });
  const rules=edges?.reduce((total,it)=>total+(it?.[3]??0),0)??0;
  const available=px(end[2]-start[2]-rules)-widths.reduce((a,b)=>a+b,0);
  const pads=slots.reduce((sum,s,i)=>sum+(s==='@{}'?0:i===0||i===n?1:2),0);
  if(!pads)return;
  let pad=available/pads;
  if(flex>=0){
    // One flexible column is solvable only with independent padding
    // evidence at an aligned outer edge and printed fixed-width content.
    const first=matrix.find(row=>row[0])?.[0],last=matrix.find(row=>row[n-1])?.[n-1];
    if(!widths.some((w,j)=>j!==flex&&w>0))return;
    if(first&&block.align[0]==='l'&&slots[0]!=='@{}')
      pad=first.x-px(start[2]+dx+(edges?.[0]?.[3]??0));
    else if(last&&block.align[n-1]==='r'&&slots[n]!=='@{}')
      pad=px(end[2]+dx-(edges?.[n]?.[3]??0))-last.x-last.width;
    else return;
    const extra=available-pads*pad;
    if(extra < -px(2))return;
    widths[flex]+=extra;
  }
  if(!(pad>0))return;
  for(const [i,cells] of matrix.entries()){
    if(grid){
      const rule=grid.rows[i],top=px(rule[2]+dy);
      if(!(rows[i].base>top&&rows[i].base<top+px(rule[4])))return;
    }
    let x=px(start[2]+dx);
    for(const [j,cell] of cells.entries()){
      const leftPad=slots[j]==='@{}'?0:pad;
      const width=widths[j]+leftPad+(slots[j+1]==='@{}'?0:pad);
      if(edges?.[j]){
        if(Math.abs(x-px(edges[j][1]+dx))>px(2))return;
        x=px(edges[j][1]+edges[j][3]+dx);
      }
      if(edges?.[j+1]&&Math.abs(x+width-px(edges[j+1][1]+dx))>px(2))return;
      const edge=x+leftPad+(widths[j]-(cell?.width??0))*fractions[j];
      if(cell){
        if(Math.abs(cell.x-edge)>px(2))return;
      }else{
        const part=block.rows[i][j];
        if(part.bodyFrom!==part.bodyTo)return;
        const blank=lineBox(block,part,page,x,0,width,0,rows[i].base);
        blank.from=blank.to=part.bodyFrom;
        blank.stops.push({pos:part.bodyFrom,x:anchors[j]??edge,estimated:true});
        cells[j]=blank;
      }
      x+=width;
    }
  }
  rows.forEach((row,i)=>row.cells=matrix[i]);
}

// A floating table and its caption can share one placement. A caption
// before the tabular leaves the last line to the grid, and vice versa.
// Only narrow a single exact fragment. The grid still has to match the
// complete native box and every cell in source order.
function table(source,block,place,placedPages,warm){
  place=warm?.update??place;
  const frag=place.fragments?.[0];
  if(block.caption&&place.fragments?.length===1&&frag.last_line>frag.first_line){
    const count=frag.last_line-frag.first_line+1;
    if(frag.approximate||frag.xs?.length!==count||frag.baselines?.length!==count)return [];
    const index=block.caption.to<=block.columnFrom?count-1:0;
    const number=frag.first_line+index;
    place={...place,fragments:[{...frag,first_line:number,last_line:number,
      xs:[frag.xs[index]],baselines:[frag.baselines[index]]}]};
  }
  const record=singleRecord(place,placedPages,warm&&{...warm,update:place});
  if(!record)return [];
  const {page,dl,line,dx,dy,index}=record;
  let items=line.items;
  if(items[0]?.[0]==='m'&&items[0][1]==='on'&&items.at(-1)?.[0]==='m'&&items.at(-1)[1]==='off')
    items=items.slice(1,-1);
  else if(block.caption)return [];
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
  const mathLevels=[];
  let ys;
  for(const item of items){
    if(item[0]==='m'&&item[1]==='on')ys=new Set();
    else if(item[0]==='g'&&ys)ys.add(px(item[5]+dy));
    else if(item[0]==='m'&&item[1]==='off'){
      mathLevels.push(ys?.size===1?[...ys][0]:null);
      ys=null;
    }
  }
  const rows=[];
  let formula=0;
  for(const group of parts){
    const cells=[],levels=new Set(),fallback=new Set();
    let right=-Infinity,firstBase=Infinity;
    for(const entry of group){
      if(!entry.text)continue;
      const {part}=entry;
      const breaks=part.stacked?entry.runs.filter(item=>item.run.text==='\n'):[];
      const column=[];
      let start=0;
      for(const separator of [...breaks,null]){
        const end=separator?.start??entry.text.length;
        const stops=new Map(),textY=new Set(),mathY=new Set();
        for(let i=start;i<=end;i++){
          const stop=paragraph.stops.get(entry.offset+i);
          if(!stop)continue;
          stops.set(i,stop);
          if(entry.text[i]===object){
            const y=mathLevels[formula++];
            if(y!=null)mathY.add(y);
          }else if(i<end&&!/\s/.test(entry.text[i]))textY.add(stop.y*px(dl.page_height));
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
  // The gap across a header rule can exceed the entire body stride.
  // Split tighter intervals between their two measured baselines.
  const ascent=Math.min(leading,rows[0].firstBase-top);
  const cuts=rows.slice(1).map(({firstBase},i)=>{
    const gap=firstBase-rows[i].base;
    return firstBase-(ascent<gap?ascent:gap/2);
  });
  for(const [index,{base,cells}] of rows.entries()){
    const y=cuts[index-1]??top;
    const end=cuts[index]??bottom;
    if(!(y<=base&&base<=end))return [];
    for(const [i,cell] of cells.entries()){
      const previous=cells[i-1],next=cells[i+1];
      const baseline=cell.part.stacked?cell.base:base;
      const a=previous?.part===cell.part?baseline-ascent:y;
      const b=next?.part===cell.part?next.base-ascent:end;
      if(!(a<=baseline&&baseline<=b))return [];
      const box={base:baseline,y:a,height:b-a,ascent:baseline-a};
      Object.assign(cell,box);
      for(const c of cell.cells)Object.assign(c,box);
    }
  }
  return rows.flatMap(row=>row.cells);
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

// TeX encloses a minipage in an outer math list. Its placement describes
// one box, but the shipped text still carries its actual baselines. Split
// only monotone runs of body glyphs, leaving nested math lists intact.
function boxedProse(record){
  if(!record)return;
  const {line,dl,page}=record,{items}=line;
  if(items[0]?.[0]!=='m'||items[0][1]!=='on'||items.at(-1)?.[0]!=='m'||items.at(-1)[1]!=='off')return;
  const lines=[];
  let depth=0,pending=[];
  for(const item of items.slice(1,-1)){
    if(item[0]==='m'){
      depth+=item[1]==='on'?1:-1;
      if(depth<0)return;
    }else if(!depth&&item[0]==='g'){
      const y=item[5],last=lines.at(-1);
      if(last&&y<last.y)return;
      if(!last||y!==last.y){
        const top=last?(y+last.y)/2:line.y-line.h;
        if(last)last.d=top-last.y;
        if(!(y>top&&y<line.y+line.d))return;
        lines.push({x:item[4],y,h:y-top,d:line.y+line.d-y,items:pending});
        pending=[];
      }
    }else if(!depth&&item[0]!=='c')return;
    (lines.at(-1)?.items??pending).push(item);
  }
  if(depth||!lines.length)return;
  const fragment={page,first_line:1,last_line:lines.length,xs:lines.map(l=>l.x),baselines:lines.map(l=>l.y)};
  return {fragment,pages:new Map([[page,{dl:{...dl,lines}}]])};
}

function placed(source,blocks,place,pages,warm){
  const [block]=blocks;
  if(blocks.length===1&&block.type==='image')return warm?[]:picture(block,singleRecord(place,pages));
  if(blocks.length===1&&block.type==='table')return table(source,block,place,pages,warm);
  const entries=blocks.flatMap(b=>(b.items??b.prose??[b]).map(part=>projection(source,b,part)));
  // A theorem number, heading or argument can precede the body on the
  // first row. Reuse the label mapper and require complete coverage.
  if(blocks.some(b=>b.prose)){
    for(const entry of entries){
      if(entry.text&&entry.part===entry.block.prose?.[0]&&!entry.block.boxed)
        entry.hasLabel=entry.customLabel=entry.generatedPrefix=true;
    }
  }
  if(blocks.length===1&&block.boxed){
    if(warm)return [];
    const box=boxedProse(singleRecord(place,pages));
    if(!box)return [];
    place={...place,fragments:[box.fragment]};
    pages=box.pages;
  }
  const math=entries.filter(e=>e.part.type==='math');
  const single=entries.length===1&&!entries[0].hasLabel;
  let owner=single?entries[0]:{proseParagraphs:entries,inlineMath:entries.some(e=>e.inlineMath)};
  if(single&&math.length)owner.node={type:{name:'mathBlock'}};
  const layout={placements:[place]};
  const bindings=new Map([[place.par_id,owner]]);
  if(single&&owner.part.type==='paragraph'&&owner.unsupported){
    const {part}=owner;
    const run=owner.unsupported;
    if(block.prose&&part.runs[0]===run)return [];
    if(run.type!=='raw'||!/^\\[a-zA-Z@]/.test(source.slice(run.from,run.to)))return [];
    const probe=projection(source,block,part,{run,text:object});
    bindings.set(place.par_id,probe.text===null?{...probe,node:{type:{name:'mathBlock'}}}:probe);
    const paragraph=paragraphFrame(layout,pages,bindings,warm).byElement.get(part);
    const box=probe.text===null?referenceBoxes(source,part,paragraph?.rows):inlineBox(probe,paragraph?.rows);
    if(!box)return [];
    owner=projection(source,block,part,box);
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
    }else result.push(...prose(paragraph,pages));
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
      // In a wrapper a leading/trailing line could be generated by the
      // environment. Require both literal neighbours for a nested display.
      const {block:owner,part}=math[0];
      if(owner===part||index>0&&index<entries.length-1){
        for(const line of display(source,part,rows[at],pages))result.push({...line,block:owner});
      }
    }
  }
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
    const lines=page.dl.lines.map(line=>scaleText(line)??{...line,items:[]});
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
  if(!layout||layout.compile?.state!=='Ok'||layout.convergence?.state!=='Converged'||
      sourceRevision!=null&&(warm??layout).versions?.source_revision!==sourceRevision)return [];
  pages??=new Map((layout.pages_changed??[]).map(page=>[page.page,page]));
  if(!pages.size||pages.size!==layout.pages_total)return [];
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
  for(const place of layout.placements??[]){
    if(duplicates.has(place.par_id)||warm&&warm.update.par_id!==place.par_id)continue;
    const blocks=groups.get(place.par_id);
    if(!blocks)continue;
    for(const row of placed(source,blocks,place,pages,warm))rows.push(row);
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
