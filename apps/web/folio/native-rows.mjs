import {literalSpan} from './code-body.mjs';
import {footnoteMarker} from './footnote-rows.mjs';
import {pictureRows} from './image-rows.mjs';
import {parse,referenceAt} from './parse.mjs';
import {fittedWidths} from './table-columns.mjs';
import {xeLengthSp} from '../latex/geometry.mjs';
import {paragraphFrame,authoredGlyph} from '../src/typesetting/rtex/paragraph-geometry.mjs';
import {placedRow,placedRowIndex} from '../src/typesetting/rtex/placed-rows.mjs';
import {CSS_PER_SP} from '../src/typesetting/rtex/page-pixels.mjs';
import {registeredRasterHits,stagedRasterPath} from '../src/typesetting/rtex/raster-assets.mjs';
import {completePageDeltas} from '../src/typesetting/rtex/page-deltas.mjs';
import {underlineRows} from './underline-rows.mjs';
import {editableRow} from './eligible-row.mjs';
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
    if(run.writeMark){
      // Labels and index entries do not own glyphs. Attach it only to an exact
      // stop in the verified string, never to a nearby printed character.
      const writes=entry.writes??=new Map();
      const at=entry.text.length;
      if(!writes.has(at))writes.set(at,[]);
      writes.get(at).push(run);
      continue;
    }
    if(run.type==='raw'&&/^\\(?:newpage|clearpage|pagebreak|noindent)$/.test(source.slice(run.from,run.to)))continue;
    const marker=footnoteMarker(source,run);
    const printed=marker?object:opaque instanceof Map?opaque.get(run):run===opaque?.run?opaque.text:undefined;
    if(run.type!=='text'&&run.type!=='math'&&printed===undefined){
      entry.text=null;entry.unsupported=run;return entry;
    }
    // The built-in logos use raised/lowered capital glyphs. Their source
    // command remains a single unit with no editable interior.
    const text=printed??(run.type==='math'?object:run.atomic?run.text.toUpperCase():run.text);
    if(run.type==='math'||marker)entry.inlineMath=true;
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
  if(!rows?.length)return;
  let printed='';
  const edges=new Set();
  for(const row of rows){
    if(row.opaqueOperations||row.rules.length||
       row.glyphs.some(g=>!g.char||g.y!==row.baseline))return;
    printed+=row.glyphs.map(g=>g.char).join('');
    edges.add(printed.length);
  }
  let at=0;
  const boxes=new Map();
  for(const r of block.runs){
    if(r.writeMark)continue;
    if(r.type==='text'||r.type==='math'){
      const text=r.type==='math'?object:r.text.replace(/\s/gu,'');
      for(let j=0;j<text.length;){
        if(printed[at]==='-'&&text[j]!=='-'&&edges.has(at+1)&&at+1<printed.length)at++;
        if(at>=printed.length)return;
        const token=authoredGlyph({texPunctuation:true},printed[at++],text,j);
        if(!token||!text.startsWith(token,j))return;
        j+=token.length;
      }
      continue;
    }
    const literal=literalSpan(source,r);
    if(literal){
      const text=source.slice(literal.from,literal.to).replace(/\s/gu,'');
      if(!text||!printed.startsWith(text,at))return;
      boxes.set(r,text);
      at+=text.length;
      continue;
    }
    const ref=referenceAt(source,r);
    if(!ref||!['ref','eqref','pageref'].includes(ref.command))return;
    const pattern=ref.command==='eqref'?/^\(\d+(?:\.\d+)*\)/:/^\d+(?:\.\d+)*/;
    const text=pattern.exec(printed.slice(at))?.[0];
    if(!text||ref.command!=='eqref'&&/\d/.test(printed[at-1]??''))return;
    for(let i=1;i<text.length;i++)if(edges.has(at+i))return;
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
        const atom=run.type==='math'||run.type==='raw'||run.type==='image';
        const absolute=i=>atom?(i===start?run.from:run.to):run.offsets?.[i-start]??run.from+i-start;
        append(line,absolute(a),absolute(b),left+(edge-left)*n/count,left+(edge-left)*(n+1)/count,
          atom?'':atomic?run.text:text.slice(a,b),atom?run:null);
        if(run.type==='image'){
          const box=entry.imageBoxes?.get(run);
          if(!box||Math.abs(box.x-left)>CSS_PER_SP||Math.abs(box.width-(edge-left))>CSS_PER_SP)return [];
          const {y,height,ascent,measure}=box;
          Object.assign(line.cells.at(-1),{y,height,ascent,measure});
        }
        if(run.glue)line.cells.at(-1).glue=true;
        if(n+1<count)line.stops.at(-1).estimated=true;
      }
    }
    const markers=entry.writes?.get(at);
    if(markers){
      const line=lines.get(stop.row),x=stop.x*px(pages.get(stop.row.page).dl.page_width);
      for(const run of markers)append(line,run.from,run.to,x,x,'',run);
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

function picture(block,record,path){
  if(!record||!path)return [];
  const {page,dl,line}=record;
  const images=line.items.filter(item=>item[0]==='i');
  if(!images.length&&block.trim)return clippedPicture(block,record,path);
  if(images.length!==1)return [];
  const id=images[0][1],info=dl.images_info?.[id];
  if(dl.images_info&&(!info||info.cached_picture||stagedRasterPath(info.file)!==path))return [];
  // The source placement owns exactly one graphic. Reuse the painter's
  // transform stack, including graphicx's translate/scale around its origin.
  const hits=registeredRasterHits({lines:[line],images_info:{[id]:info??{file:path}}},()=>true);
  if(hits.length!==1)return [];
  return pictureRect(block,page,line,hits[0]);
}

// graphicx clips by shipping a PDF Form. Lua's list then contains the
// exact box of that form as a rule instead of the raster operator. Only
// restore it for an owned single graphic, one raster and a single rule.
function clippedPicture(block,{page,dl,line},path){
  const rules=line.items.filter(item=>item[0]==='r');
  const assets=Object.values(dl.images_info??{}).filter(info=>stagedRasterPath(info.file)===path);
  if(assets.length!==1||rules.length!==1||block.trim.length!==4||
    line.items.some(item=>!['M','r','c'].includes(item[0])))return [];
  const [asset]=assets,[rule]=rules;
  const id=asset.index;
  if(dl.images_info[id]!==asset)return [];
  const margins=block.trim.map(v=>xeLengthSp(v));
  if(!margins.every(n=>n!=null&&n>=0))return [];
  const [,x,y,w,h]=rule;
  const proxy={items:line.items.map(item=>item===rule?['i',id,x,y,w,h]:item)};
  const hits=registeredRasterHits({lines:[proxy],images_info:dl.images_info},()=>true);
  if(hits.length!==1)return [];
  const {transform:[a,b,c,d,e,f]}=hits[0];
  if(b||c||a<=0||d<=0)return [];
  const [row]=pictureRect(block,page,line,hits[0],margins);
  if(!row)return [];
  const [left,bottom,right,top]=margins;
  row.clip={line,rule,rect:[a*x+e,d*y+f,a*w,d*h],image:['i',id,x-left,y-top,w+left+right,h+top+bottom]};
  return [row];
}

function pictureRect(block,page,line,{transform:[a,b,c,d,e,f],box:[x,y,w,h]},margins=[0,0,0,0]){
  if(!Number.isFinite(a*d-b*c)||a*d===b*c)return [];
  // The graphics driver may nest scaling, reflection and rotation. All
  // four corners are needed even if only one matrix entry changes sign.
  const left=a*x+c*y+e+Math.min(0,a*w)+Math.min(0,c*h);
  const top=b*x+d*y+f+Math.min(0,b*w)+Math.min(0,d*h);
  const rows=objectLine(block,page,px(left),px(top),
    px(Math.abs(a*w)+Math.abs(c*h)),px(Math.abs(b*w)+Math.abs(d*h)),px(line.y));
  if(rows.length&&line.w>0)rows[0].cells[0].measure=px(line.w);
  if(rows.length&&!b&&!c&&a>0&&d>0)rows[0].cells[0].imageTrim={w,h,margins};
  return rows;
}

function placedGroup(block,place,pages,rasterPath){
  const rows=[];
  for(const f of place.fragments??[]){
    const dl=pages.get(f.page)?.dl;
    if(!dl||f.approximate||f.xs?.length!==f.last_line-f.first_line+1||f.baselines?.length!==f.xs.length)return [];
    for(const [i,x] of f.xs.entries()){
      const record=placedRow(placedRowIndex(dl),x,f.baselines[i]);
      if(!record)return [];
      const {line}=record,images=line.items.filter(item=>item[0]==='i');
      if(!images.length)continue;
      const hits=registeredRasterHits({lines:[line],images_info:dl.images_info},()=>true);
      if(images.length!==hits.length)return [];
      for(const hit of hits){
        const node=block.pictures[rows.length];
        if(!node||rasterPath(node.path)!==hit.path)return [];
        const [row]=pictureRect(node,f.page,line,hit);
        if(!row||rows.some(r=>r.page===f.page&&r.x<row.x+row.width&&r.x+r.width>row.x&&
          r.y<row.y+row.height&&r.y+r.height>row.y))return [];
        row.block=row.part=block;
        rows.push(row);
      }
    }
  }
  return rows.length===block.pictures.length?rows:[];
}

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

function placedPicture(source,block,place,pages,path){
  const [frag]=place.fragments??[];
  if(!block.caption||place.fragments?.length!==1||frag.first_line===frag.last_line)
    return picture(block,singleRecord(place,pages),path);
  const count=frag.last_line-frag.first_line+1;
  if(frag.approximate||frag.xs?.length!==count||frag.baselines?.length!==count)return [];
  // TeX can move the caption. Trust a unique edge raster, never a
  // second graphic or an inferred position in the middle of caption ink.
  const span=(i,j)=>({...place,fragments:[{...frag,first_line:frag.first_line+i,last_line:frag.first_line+j-1,
    xs:frag.xs.slice(i,j),baselines:frag.baselines.slice(i,j)}]});
  const records=recordsFor(place,pages);
  if(!records)return [];
  const images=records.filter(r=>r.line.items.some(it=>it[0]==='i'));
  if(images.length>1)return [];
  if(images.length&&images[0]!==records[0]&&images[0]!==records.at(-1))return [];
  const above=images.length?images[0]===records.at(-1):block.caption.to<=block.commandFrom;
  const rows=picture(block,singleRecord(above?span(count-1,count):span(0,1),pages),path);
  if(!rows.length)return rows;
  const entry=projection(source,block,block.caption);
  const label=above?span(0,count-1):span(1,count);
  // An empty caption has no authored glyph to match. Its printed label is
  // one hit target for the insertion point inside the braces, never a run
  // of editable characters corresponding to the generated number.
  if(entry.text===''&&block.caption.bodyFrom===block.caption.bodyTo){
    const line=singleRecord(label,pages)?.line;
    if(!line?.items.length||line.items.some(item=>item[0]!=='g'||item[5]!==line.y))return rows;
    const left=px(Math.min(...line.items.map(g=>g[4])));
    const right=px(Math.max(...line.items.map(g=>g[4]+g[6])));
    if(right>left&&line.h+line.d>0){
      const blank=lineBox(block,block.caption,frag.page,left,px(line.y-line.h),right-left,px(line.h+line.d),px(line.y));
      blank.from=blank.to=block.caption.bodyFrom;
      blank.stops.push({pos:blank.from,x:right});
      rows.push(blank);
    }
    return rows;
  }
  if(!entry.text)return rows;
  entry.hasLabel=entry.customLabel=entry.generatedPrefix=true;
  const owner={proseParagraphs:[entry],inlineMath:entry.inlineMath};
  const frame=paragraphFrame({placements:[label]},pages,new Map([[place.par_id,owner]]));
  const caption=frame.byElement.get(block.caption);
  return caption?rows.concat(prose(caption,pages)):rows;
}

// wrapfig places the graphic *inside* the first line of the following
// paragraph, without a placement for the float itself. Use only an adjacent
// owned first line with matching body text and one verified outboard image.
function wrappedPicture(source,block,place,pages,body,path){
  const f=place.fragments?.[0],dl=pages.get(f?.page)?.dl;
  if(!dl||f.approximate||!body.length||body[0].page!==f.page)return [];
  const record=placedRow(placedRowIndex(dl),f.xs?.[0],f.baselines?.[0]);
  if(!record||record.line.w<=0)return [];
  const {line}=record,image=line.items.find(i=>i[0]==='i');
  if(!image||stagedRasterPath(dl.images_info?.[image[1]]?.file)!==path)return [];
  const rows=picture(block,{...record,page:f.page},path);
  const [row]=rows;
  if(!row)return [];
  const left=row.x+row.width<=px(line.x),right=row.x>=px(line.x+line.w);
  if(block.wrapSide==='l'?!left:block.wrapSide==='r'?!right:!left&&!right)return [];
  // The body hbox excludes the wrap band. For a simple relative graphic,
  // recover the full measure from the actual raster. Inside wrapfig,
  // \linewidth refers to the outer wrap width, \textwidth does not.
  const fraction=w=>/^((?:\d*\.)?\d+)?\\(?:line|text)width$/.test(w)?parseFloat(w)||1:0;
  const cell=row.cells[0];
  let factor=fraction(block.width);
  if(factor&&block.width.endsWith('\\linewidth')){
    factor*=fraction(source.slice(block.wrapWidth.from,block.wrapWidth.to));
  }
  if(factor>0&&!/angle|scale|height/.test(source.slice(block.optionsFrom,block.optionsTo)))
    cell.measure=cell.width/factor;
  else delete cell.measure;
  return rows;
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
  // A shortstack or fraction can raise its row's top. Only use a plain
  // row of the same measured height to recover a missing baseline.
  const stacked=row=>row.cells.some(c=>c.part.stacked);
  const mixed=vertical&&vertical.some(rule=>rule[4]!==vertical[0][4]);
  const stride=mixed?vertical[rows.findIndex(row=>row.base==null)]?.[4]:
    (line.h+line.d-rules.reduce((sum,r)=>sum+r[4],0))/rows.length;
  if(!Number.isInteger(stride)||stride<=0)return false;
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
    const step=mixed?vertical[i][4]:stride;
    if(vertical){
      if(vertical[i][2]!==y||vertical[i][4]!==step)return false;
      verified=true;
    }
    tops.push(px(y+dy));
    if(rows[i].base==null){
      if(step!==stride)return false;
    }else if(step===stride&&!stacked(rows[i])){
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
  if(!verified||ascent==null||k!==rules.length||y!==line.y+line.d)return false;
  for(const [i,row] of rows.entries()){
    if(row.base==null)row.base=row.firstBase=tops[i]+ascent;
  }
  return true;
}

// In a fully ruled grid each row ships the same n+1 vertical rectangles.
// Accept only complete, repeated edges, including both outside borders.
// The remaining horizontal rules still verify the blank-row stride.
const overlaidEdges=edges=>edges.map(r=>r&&['r',r[1]+Math.floor(r[3]/2),r[2],0,r[4]]);
function gridRules(line,slots,count){
  const left=line.items[0][2],right=line.items.at(-1)[2];
  const vertical=line.items.filter(item=>item[0]==='r'&&item[3]<item[4]);
  const n=slots.filter(s=>s==='|').length;
  if(!n||vertical.length!==n*count)return;
  let next=0;
  let edges=slots.map(s=>s==='|'?vertical[next++]:null);
  // Standard tabular overlays a rule on the edge. The array package
  // instead allocates the stroke's width. An outside rule distinguishes
  // these models without relying on the package list.
  const outer=edges[0]??edges.at(-1);
  if(outer&&(edges[0]?outer[1]!==left:outer[1]+outer[3]!==right))
    edges=overlaidEdges(edges);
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
  // A shortstack occupies one column, even when several baselines are
  // visible. Its widest printed line witnesses the actual column width.
  const stacks=new Map();
  for(const {cells} of rows)for(const cell of cells)if(cell.part.stacked){
    const group=stacks.get(cell.part);
    if(group){
      if(Math.abs(cell.x+cell.width/2-group[0].x-group[0].width/2)>px(2))return;
      group.push(cell);
    }else stacks.set(cell.part,[cell]);
  }
  const complete=rows.every(r=>stacks.size?new Set(r.cells.map(c=>c.part)).size===n:r.cells.length===n);
  if(complete&&(block.fixedGrid||block.stretch))return;
  // Splitting retains a one-column wrapper to preserve authored formatting.
  // A matching alignment still permits the usual measured-edge proof for
  // the empty neighbour, never for a real span or an overridden column.
  if(block.fixedGrid&&block.rows.some(row=>row.length!==n||row.some((part,j)=>
    part.columns&&(part.columns!==1||part.rowspan||
      source.slice(part.from,part.stackFrom??part.bodyFrom).trimStart().replaceAll('|','')!=='\\multicolumn{1}{'+block.align[j]+'}{'))))return;
  const start=line.items[0],end=line.items.at(-1);
  if(start?.[0]!=='m'||start[1]!=='on'||end?.[0]!=='m'||end[1]!=='off')return;
  // The parser has already checked nonprinting modifiers. Keep the actual
  // intercolumn material separate from the alignment of the base column.
  const ranges=block.columnRanges;
  const names=ranges.map(c=>source[c.to-1]).join('');
  const fitted=fittedWidths(block);
  if(!fitted&&!/^[lcrX]+$/.test(names))return;
  const flex=names.indexOf('X');
  if(block.stretch!==(flex>=0)||names.lastIndexOf('X')!==flex)return;
  const slots=Array.from({length:n+1},(_,j)=>
    source.slice(ranges[j-1]?.to??block.columnFrom,ranges[j]?.from??block.columnTo).trim());
  if(slots.some(s=>s!==''&&s!=='|'&&s!=='@{}'))return;
  const grid=gridRules(line,slots,rows.length);
  if(!grid&&slots.includes('|'))return;
  let edges=grid?.edges;
  if(rows.some(row=>row.base==null)){
    if(grid)for(const [i,row] of rows.entries())if(row.math){
      const rule=grid.rows[i];
      row.top=px(rule[2]+dy);
      row.bottom=px(rule[2]+rule[4]+dy);
    }
    const horizontal=edges?{...line,items:line.items.filter(it=>it[0]!=='r'||it[3]>=it[4])}:line;
    const proof=rows.map(row=>({...row}));
    if(!blankRowBases(source,block,proof,horizontal,dy,grid?.rows))return;
    for(const [i,row] of rows.entries()){
      if(row.base!=null)continue;
      const {base}=proof[i];
      // A fraction has ink above and below the baseline, but none on
      // it. Only accept an observed glyph level in every such formula.
      if(row.math&&(!grid||row.math.some(set=>![...set].some(y=>Math.abs(y-base)<px(1)))))continue;
      row.base=row.firstBase=base;
    }
    if(rows.some(row=>row.base==null))return;
  }
  // A printed p-column may be wider than its longest word. Use its declared
  // measure only if the full outer box and every printed edge corroborate it.
  const widths=fitted?fitted.map(w=>px(xeLengthSp(w+'pt')*(block.tableStyle?.tableScale??1))):Array(n).fill(0);
  const anchors=[];
  const fractions=block.align.map(a=>({l:0,c:.5,r:1})[a]);
  const matrix=rows.map(({cells},i)=>{
    const mapped=new Map();
    for(const c of cells)if(!mapped.has(c.part)||mapped.get(c.part).width<c.width)mapped.set(c.part,c);
    return block.rows[i].map((part,j)=>{
      const cell=mapped.get(part);
      if(cell&&(fitted||cell.width>=widths[j])){
        if(!fitted)widths[j]=cell.width;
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
  if(rules&&flex<0&&!edges[0]&&!edges[n]){
    // An interior rule alone cannot identify the model. Require a
    // printed outside cell to prove the alternative padding exactly.
    const first=matrix.find(row=>row[0])?.[0],last=matrix.find(row=>row[n-1])?.[n-1];
    const witness=first&&slots[0]!=='@{}'?
      first.x-px(start[2]+dx)-(widths[0]-first.width)*fractions[0]:
      last&&slots[n]!=='@{}'?px(end[2]+dx)-last.x-last.width-(widths[n-1]-last.width)*(1-fractions[n-1]):null;
    const overlay=(available+px(rules))/pads;
    if(witness!=null&&Math.abs(witness-overlay)<=px(2)&&Math.abs(witness-pad)>px(2)){
      edges=overlaidEdges(edges);
      pad=overlay;
    }
  }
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
  const boxes=[];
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
        if(Math.abs(cell.x-edge)>px(2)||fitted&&cell.width>widths[j]+px(2))return;
      }else{
        const part=block.rows[i][j];
        if(part.bodyFrom!==part.bodyTo)return;
        const blank=lineBox(block,part,page,x,0,width,0,rows[i].base);
        blank.from=blank.to=part.bodyFrom;
        blank.stops.push({pos:part.bodyFrom,x:anchors[j]??edge,estimated:true});
        cells[j]=blank;
      }
      // Only publish edges after the entire grid agrees with the measured
      // ink. Store offsets relative to the first stop so page projection
      // and zoom can change without a second geometry transform.
      for(const c of stacks.get(cells[j].part)??[cells[j]])
        boxes.push([c,{offset:x-c.stops[0].x,width,content:widths[j]}]);
      x+=width;
    }
  }
  if(!block.fixedGrid&&!block.stretch)for(const [cell,box] of boxes)cell.columnBox=box;
  if(!complete)rows.forEach((row,i)=>row.cells=stacks.size?
    matrix[i].flatMap(cell=>stacks.get(cell.part)??[cell]):matrix[i]);
}

// The graphicx wrapper emits local glyph coordinates under one scale matrix.
// Use the matrix actually emitted by the engine, never infer it from text size.
function tableInk(line,scale){
  const {items}=line;
  if(!items.some(it=>it[0]==='M'))return items;
  const [save,set]=items,restore=items.at(-1);
  if(save[1]!=='save'||set?.[1]!=='set'||restore[1]!=='restore'||!scale||typeof set[4]!=='string')return;
  const matrix=set[4]?.trim().split(/\s+/).map(Number);
  if(matrix?.length!==4||matrix[0]!==scale||matrix[1]!==0||matrix[2]!==0||matrix[3]!==scale||
     ![set[2],set[3]].every(Number.isFinite))return;
  const body=items.slice(2,-1);
  if(body.some(item=>!['g','m','r','c'].includes(item[0])))return;
  const x=n=>set[2]+(n-set[2])*scale,y=n=>set[3]+(n-set[3])*scale;
  return body.map(item=>{
    const it=item.slice();
    if(it[0]==='g'){it[4]=x(it[4]);it[5]=y(it[5]);it[6]*=scale;}
    if(it[0]==='m')it[2]=x(it[2]);
    if(it[0]==='r'){it[1]=x(it[1]);it[2]=y(it[2]);it[3]*=scale;it[4]*=scale;}
    return it;
  });
}

// A floating table and its caption can share one placement. A caption
// before the tabular leaves the last line to the grid, and vice versa.
// Only narrow a single exact fragment. The grid still has to match the
// complete native box and every cell in source order.
function table(source,block,place,placedPages,warm){
  place=warm?.update??place;
  const frag=place.fragments?.[0];
  if(place.fragments?.length===1&&frag.last_line>frag.first_line){
    const count=frag.last_line-frag.first_line+1;
    if(frag.approximate||frag.xs?.length!==count||frag.baselines?.length!==count)return [];
    // A full-width grid followed by group-ending whitespace can ship one
    // trailing zero-height hbox. No other extra line belongs to a bare grid.
    if(!block.caption){
      const dl=placedPages.get(frag.page)?.dl;
      if(!dl||count!==2)return [];
      const tail=placedRow(placedRowIndex(dl,warm?.pages.get(frag.page)),frag.xs[1],frag.baselines[1])?.line;
      if(!tail||tail.h!==0||tail.d!==0||tail.items.length)return [];
    }
    const index=block.caption?.to<=block.columnFrom?count-1:0;
    const number=frag.first_line+index;
    place={...place,fragments:[{...frag,first_line:number,last_line:number,
      xs:[frag.xs[index]],baselines:[frag.baselines[index]]}]};
  }
  const record=singleRecord(place,placedPages,warm&&{...warm,update:place});
  if(!record)return [];
  const {page,dl,line,dx,dy,index}=record;
  const ink=tableInk(line,block.tableStyle?.tableScale);
  let items=ink;
  if(!items)return [];
  if(items[0]?.[0]==='m'&&items[0][1]==='on'&&items.at(-1)?.[0]==='m'&&items.at(-1)[1]==='off')
    items=items.slice(1,-1);
  else if(block.caption)return [];
  const parts=block.rows.map(row=>row.map(part=>projection(source,block,part)));
  // A single spanning title and its caption can have identical text. With
  // no distinct column witness a caption alone must never grant an edit.
  if(block.caption&&parts.length===1&&parts[0].length===1&&parts[0][0].part.columns>1&&
      parts[0][0].text===projection(source,block,block.caption).text)return [];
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
  const mathLevels=[],outside=combined.text.includes(object)?[]:null;
  let depth=0;
  for(const item of items){
    if(item[0]==='m'){
      if(item[1]==='on'){
        if(!depth++)mathLevels.push(new Set());
      }else depth--;
    }else if(!depth)outside?.push(item);
    else if(item[0]==='g')mathLevels.at(-1).add(px(item[5]+dy));
  }
  const rows=[];
  let formula=0;
  for(const group of parts){
    const firstFormula=formula;
    const cells=[],levels=new Set(),fallback=new Set(),onBaseline=[];
    let right=-Infinity,firstBase=Infinity;
    for(const entry of group){
      if(!entry.text)continue;
      const {part}=entry;
      const breaks=part.stacked?entry.runs.filter(item=>item.run.text==='\n'):[];
      const column=[];
      let start=0;
      for(const separator of [...breaks,null]){
        const end=separator?.start??entry.text.length;
        if(part.stacked&&start===end){
          // An empty first or middle line has no baseline witness. Do
          // not synthesize its geometry or hide the printed lines after it.
          if(separator){start=separator.end;continue;}
          if(!column.length||part.rowspan>1)return [];
          // \shortstack centers every line. Its last baseline coincides
          // with that of a printed neighbour in the same physical row.
          const x=column[0].x+column[0].width/2;
          if(column.some(c=>Math.abs(c.x+c.width/2-x)>px(2)))return [];
          const cell=lineBox(block,part,page,x,0,0,0,0);
          cell.from=cell.to=part.bodyTo;
          cell.stops.push({pos:cell.from,x,estimated:true});
          column.push(cell);onBaseline.push(cell);
          continue;
        }
        const stops=new Map(),textY=new Set(),mathY=new Set();
        for(let i=start;i<=end;i++){
          const stop=paragraph.stops.get(entry.offset+i);
          if(!stop)continue;
          stops.set(i,stop);
          if(entry.text[i]===object){
            const levels=mathLevels[formula++];
            if(levels?.size===1)mathY.add(levels.values().next().value);
          }else if(i<end&&!/\s/.test(entry.text[i]))textY.add(stop.y*px(dl.page_height));
        }
        const [cell]=prose({entry,rows:[row],stops},pages);
        if(!cell||cell.from==null)return [];
        cell.x=cell.stops[0].x;
        cell.width=cell.stops.at(-1).x-cell.x;
        if(right>cell.x)return [];
        if(part.rowspan>1||part.stacked){
          // A multirow is vertically centered between the neighbouring
          // cells' baselines. Its own measured position must not be used
          // as evidence for the containing row.
          const ys=textY.size?textY:mathY;
          if(!ys.size&&!separator&&!(part.rowspan>1)&&entry.text.slice(start,end)===object)
            onBaseline.push(cell);
          else{
            if(ys.size!==1)return [];
            [cell.base]=ys;
            if(column.length&&cell.base<=column.at(-1).base)return [];
            if(!(part.rowspan>1))firstBase=Math.min(firstBase,cell.base);
          }
          if(separator){
            const edge=cell.stops.at(-1).x;
            append(cell,separator.run.from,separator.run.to,edge,edge,'\n');
            start=separator.end;
          }
        }
        column.push(cell);
        if(!separator&&!(part.rowspan>1)){
          for(const y of textY)levels.add(y);
          for(const y of mathY)fallback.add(y);
        }
      }
      right=Math.max(...column.map(c=>c.x+c.width));
      cells.push(...column);
    }
    const measured=levels.size?levels:fallback;
    if(group.every(entry=>entry.part.covered))continue;
    if(!measured.size&&cells.every(c=>c.part.rowspan>1))for(const c of cells)measured.add(c.base);
    if(!cells.length&&group.every(entry=>entry.text==='')){
      rows.push({cells});
      continue;
    }
    if(!measured.size&&firstFormula<formula&&cells.every(c=>!c.part.stacked&&!c.part.rowspan)){
      rows.push({cells,math:mathLevels.slice(firstFormula,formula)});
      continue;
    }
    if(measured.size!==1)return [];
    const [base]=measured;
    for(const cell of onBaseline)cell.base=base;
    firstBase=Math.min(firstBase,base);
    if(rows.length&&firstBase<=rows.at(-1).base)return [];
    rows.push({base,firstBase,cells});
  }
  if(formula!==mathLevels.length)return [];
  // A fraction bar or a radical rule is not an edge of the grid.
  const gridInk=items!==ink&&mathLevels.length?[ink[0],...outside,ink.at(-1)]:ink;
  fillBlankCells(source,block,rows,page,{...line,items:gridInk},dx,dy);
  for(const [i,row] of rows.entries()){
    if(!row.cells.length)return [];
    if(row.base==null){
      // The complete table text matched, but this formula row has no
      // proven baseline. Bound the gap by its ink and keep it read-only.
      if(!row.math?.length||row.math.some(set=>!set.size))return [];
      row.firstBase=Infinity;row.base=-Infinity;
      for(const levels of row.math)for(const y of levels){
        row.firstBase=Math.min(y,row.firstBase);
        row.base=Math.max(y,row.base);
      }
      row.cells=[];
    }
    if(i&&row.firstBase<=rows[i-1].base)return [];
  }
  // The outer box supplies the vertical extent. Interior hit boundaries
  // follow the measured baselines instead of a predicted font size.
  const top=px(line.y+dy-line.h),bottom=px(line.y+dy+line.d);
  const leading=rows.length>1?rows[1].firstBase-rows[0].base:bottom-top;
  // The gap across a header rule can exceed the entire body stride.
  // Split tighter intervals between their two measured baselines.
  const ascent=Math.min(leading,rows[0].firstBase-top);
  const indent=ink[0]?.[0]==='m'&&!block.caption&&!block.tableStyle?.align?
    Math.max(0,ink[0][2]-line.x):0;
  const cuts=rows.slice(1).map(({firstBase,cells,top},i)=>{
    const gap=firstBase-rows[i].base;
    if(!cells.length)return top??firstBase-gap/2;
    if(!rows[i].cells.length)return rows[i].bottom??firstBase-gap/2;
    return firstBase-(ascent<gap?ascent:gap/2);
  });
  for(const [index,{base,cells}] of rows.entries()){
    const y=cuts[index-1]??top;
    const end=cuts[index]??bottom;
    if(!(y<=base&&base<=end))return [];
    for(const [i,cell] of cells.entries()){
      const previous=cells[i-1],next=cells[i+1];
      const span=cell.part.rowspan>1;
      const baseline=cell.part.stacked||span?cell.base:base;
      const limit=cuts[index+cell.part.rowspan-1]??bottom;
      const above=previous?.part===cell.part,below=next?.part===cell.part;
      if(above&&previous.base>=baseline)return [];
      const a=span
        ? (above?(previous.base+baseline)/2:Math.max(y,baseline-ascent))
        : (above?baseline-ascent:y);
      const b=span
        ? (below?(baseline+next.base)/2:Math.min(limit,baseline+(end-base)))
        : (below?next.base-ascent:end);
      if(!(a<=baseline&&baseline<=b))return [];
      const box={base:baseline,y:a,height:b-a,ascent:baseline-a};
      cell.tableWidthPt=(line.w-indent)/65536;
      Object.assign(cell,box);
      for(const c of cell.cells)Object.assign(c,box);
    }
  }
  return rows.flatMap(row=>row.cells);
}

// AMS ships one outer math surround per alignment slot, including empty
// slots. Tags sit outside it. Measure the actual ink, not the surrounds:
// multline glue can move the opening marker beyond the last glyph.
function displayCells(block,place,pages){
  const cells=block.prose,result=[],used=new Set();
  let row=0;
  for(const f of place.fragments??[]){
    const dl=pages.get(f.page)?.dl,count=f.last_line-f.first_line+1;
    if(!dl||f.approximate||count!==f.xs?.length||count!==f.baselines?.length)return [];
    const index=placedRowIndex(dl);
    for(let i=0;i<count;i++){
      const record=placedRow(index,f.xs[i],f.baselines[i]);
      if(!record||used.has(record))return [];
      used.add(record);
      const {line}=record;
      if(!row&&!line.items.length&&!line.h&&!line.d)continue;
      let depth=0,column=0,left,right,edge=-Infinity,cellEnd=-Infinity,last;
      for(const item of line.items){
        if(item[0]==='m'){
          if(!Number.isSafeInteger(item[2]))return [];
          if(item[1]==='on'){
            if(!depth){left=Infinity;right=-Infinity;}
            depth++;
            continue;
          }
          if(item[1]!=='off'||!depth)return [];
          if(--depth)continue;
          const cell=cells[result.length];
          if(cell?.amsRow===row&&cell.amsColumn===column){
            if(!(left>=edge&&right>left&&line.h+line.d>0))return [];
            const [target]=objectLine(cell,f.page,px(left),px(line.y-line.h),px(right-left),px(line.h+line.d),px(line.y));
            // Reserve only verified empty space between neighbouring
            // expressions and any printed equation numbers.
            // Two adjacent edits can both be pending. Give each its own
            // half of the inter-cell gap, never a shared expansion area.
            const boundary=last&&edge===cellEnd?(edge+left)/2:edge;
            if(last)last.amsRight=Math.min(last.amsRight,px(boundary));
            last={...target,block,amsLeft:px(boundary),amsRight:Infinity};
            result.push(last);
            edge=cellEnd=right;
          }else if(left!==Infinity)return [];
          column++;
        }else if(item[0]==='g'||item[0]==='r'){
          const x=item[0]==='g'?item[4]:item[1],width=item[0]==='g'?item[6]:item[3];
          if(!Number.isFinite(x)||!Number.isFinite(width))return [];
          if(depth){left=Math.min(left,x);right=Math.max(right,x+width);}
          else{
            // Kerned letters inside a tag can overlap each other.
            if(last){
              if(x<cellEnd)return [];
              last.amsRight=Math.min(last.amsRight,px(x));
            }
            edge=Math.max(edge,x+width);
          }
        }else if(item[0]!=='c')return [];
      }
      if(depth||result.at(-1)?.part.amsRow!==row||cells[result.length]?.amsRow===row)return [];
      row++;
    }
  }
  return result.length===cells.length?result:[];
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

const literalPath=path=>path;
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
  if(entry.writes||!entry.inlineMath||!entry.text||entry.block.type!=='paragraph')return [];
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
          // An adjacent closed formula is not evidence of a missing
          // opening marker. Only leadingMath may recover identical twins.
          if(!opened&&rows[i-1].line.items.at(-1)?.[0]==='m')return [];
          cut={before:opened??{i:i-1,j:rows[i-1].line.items.length},after:{i,j:j+1},n};
        }
        n++;opened=null;
      }else return [];
    }
  }
  const atoms=entry.runs.filter(x=>x.run.type==='math');
  if(depth||!cut||opened||n!==atoms.length)return [];
  const gap=atoms[cut.n];
  const flank=(from,to,start,end)=>{
    const text=entry.text.slice(from,to);
    const length=text.replace(/[\s\ufffc]/gu,'').length;
    if(!length)return [];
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
  if(!entry.text||entry.writes)return [];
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


function placed(source,blocks,place,pages,warm,wrap,rasterPath=literalPath){
  const [block]=blocks;
  if(blocks.some(b=>b.aligned))return blocks.length===1&&!warm&&block.prose?displayCells(block,place,pages):[];
  if(blocks.length===1&&block.pictures)return warm?[]:placedGroup(block,place,pages,rasterPath);
  if(blocks.length===1&&block.type==='image')return warm?[]:placedPicture(source,block,place,pages,rasterPath(block.path));
  if(blocks.length===1&&block.type==='table'){
    const cells=table(source,block,place,pages,warm);
    if(!cells.length||warm||!block.caption)return cells;
    const records=recordsFor(place,pages);
    if(!records||records.length<2)return cells;
    const others=block.caption.to<=block.columnFrom?records.slice(0,-1):records.slice(1);
    return [...cells,...captionRows(source,block,place,pages,others)];
  }
  if(!warm&&blocks.length===2&&block.type==='heading'&&blocks[1].type==='paragraph'){
    const body=runIn(source,block,blocks[1],place,pages);
    if(body.length)return body;
  }
  const entries=blocks.flatMap(b=>(b.items??b.prose??[b]).map(part=>projection(source,b,part)));
  if(!warm&&entries.length>1&&entries[0].unsupported&&entries[0].part===block)
    entries[0]=referencePrefix(source,entries[0],place,pages)??entries[0];
  warm=underlineRows(entries,place,pages,warm);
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
  if(!warm&&single&&owner.part.type==='paragraph'&&(wrap||owner.unsupported?.type==='image')){
    const pictures=wrap?[wrap]:owner.part.runs.filter(r=>r.type==='image');
    const overlay=pictureRows(place,pages,pictures,pictureRect,wrap,rasterPath);
    if(overlay){
      warm=overlay;
      if(!wrap){
        owner=projection(source,block,owner.part,new Map(pictures.map(p=>[p,object])));
        if(owner.text===null)return [];
        owner.imageBoxes=overlay.boxes;
      }
    }
  }
  if(single&&wrap&&owner.text)owner.node={type:{name:'paragraph'}};
  if(single&&math.length)owner.node={type:{name:'mathBlock'}};
  // A Body span can contain literal prose and one standalone display.
  // Never give a generated wrapper or an explicit empty line this rule.
  if(!single&&math.length===1&&entries.every(e=>e.block===e.part&&
      (e===math[0]||e.part.type==='paragraph'&&e.text)))owner.displayRow=editableRow;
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
    const box=probe.text===null?referenceBoxes(source,part,paragraph?.rows):
      inlineBox(probe,paragraph?.rows)??(!warm&&part===block&&finalCitation(source,owner,place,pages));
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
  if(!warm&&!wrap){
    if(!result.length&&single&&block.type==='paragraph')return separatedProse(owner,place,pages);
    if(blocks.length>1&&math.length>1){
      const bound=new Set(result.map(line=>line.block));
      for(const line of groupedProse(source,blocks,place,pages))
        if(!bound.has(line.block))result.push(line);
    }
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
  // A transformed table has its own verified wrapper, rules and math marks.
  if(!line.items.some(it=>it[0]==='M')||line.items.some(it=>it[0]==='i'))return line;
  if(line.items[0][0]==='M'&&line.items[2]?.[0]==='m'&&line.items.at(-2)?.[0]==='m'&&line.items.at(-1)[0]==='M')return line;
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
  const {source,doc=parse(source),path=input.mainFile??'main.tex',spans=input.sourceSpans,rasterPath=literalPath,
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
  const wraps=new Map();
  if(!warm&&source.includes('\\begin{wrapfigure}')){
    // One physical line end after \end{wrapfigure} can place both nodes
    // in one Env span. Only the immediately adjacent paragraph contributes
    // body text. The first native row must verify the attached raster.
    for(const [id,blocks] of groups){
      const [image,body]=blocks;
      if(blocks.length===2&&image.wrapSide&&body.type==='paragraph'&&!source.slice(image.to,body.from).trim()){
        groups.set(id,[body]);
        wraps.set(body,image);
      }
    }
    const ids=new Map([...groups].filter(([,blocks])=>blocks.length===1).map(([id,[b]])=>[b,id]));
    for(const [index,block] of doc.blocks.entries()){
      const next=doc.blocks[index+1];
      if(block.wrapSide&&next?.type==='paragraph'&&ids.has(block)&&!seen.has(ids.get(block))&&
         ids.has(next)&&!source.slice(block.to,next.from).trim())wraps.set(next,block);
    }
  }
  for(const place of layout.placements??[]){
    if(duplicates.has(place.par_id)||warm&&warm.update.par_id!==place.par_id)continue;
    const blocks=groups.get(place.par_id);
    if(!blocks)continue;
    const wrap=wraps.get(blocks[0]);
    const body=placed(source,blocks,place,pages,warm,wrap,rasterPath);
    if(wrap)rows.push(...wrappedPicture(source,wrap,place,pages,body,rasterPath(wrap.path)));
    for(const row of body)rows.push(row);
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
