// rtex placement IDs refer to source spans. Display-list line.par and line.unit
// belong to the output routine and are deliberately never treated as source IDs.
const texSpellings=new Map([
  ['ﬀ','ff'],['ﬁ','fi'],['ﬂ','fl'],['ﬃ','ffi'],['ﬄ','ffl'],['ﬅ','st'],['ﬆ','st'],
  ['“','``'],['”',"''"],['‘','`'],['’',"'"],['–','--'],['—','---'],
]);
const space = c => Boolean(c && /\s/u.test(c));
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});


function rowGeometry(record, page, blankLine) {
  if(record.geometry?.page===page)return record.geometry;
  const {line,dx,dy,dl}=record,w=dl.page_width,h=dl.page_height;
  if (!(w>0 && h>0)) return null;
  const glyphs=[];
  let left=Infinity,right=-Infinity;
  for (const item of line.items) {
    if (item[0]==='g') {
      const [, ,code, ,x,y,advance]=item;
      if (![x,y,advance].every(Number.isFinite)) return null;
      const start=(x+dx)/w,end=(x+dx+advance)/w;
      left=Math.min(left,start,end);right=Math.max(right,start,end);
      const char=Number.isInteger(code)&&code>=0&&code<=0x10ffff ? String.fromCodePoint(code) : '';
      glyphs.push({char,left:start,right:end,y:(y+dy)/h});
    } else if (item[0]==='r') {
      left=Math.min(left,(item[1]+dx)/w);right=Math.max(right,(item[1]+dx+item[3])/w);
    }
  }
  if (!Number.isFinite(left)) {
    if(!blankLine || line.items.length || line.h+line.d<=0)return null;
    left=right=record.x/w;
  }
  record.geometry={page,origin:record.x/w,left,right,baseline:record.y/h,top:(record.y-line.h)/h,bottom:(record.y+line.d)/h,glyphs};
  return record.geometry;
}

// Match authored UTF-16 boundaries to the measured glyphs of a proven owner.
function textRun(glyphs,text,segments,from,to,first,last,stops){
  let offset=from,i=first;
  for(;i<last && offset<to;i++){
    const {g,row}=glyphs[i];
    const beforeSpace=offset;
    while(offset<to && space(text[offset]))offset++;
    if(offset===to)break;
    const alias=texSpellings.get(g.char);
    let consumed=g.char && text.startsWith(g.char,offset)?g.char.length:
      alias && text.startsWith(alias,offset)?alias.length:0,end=g;
    if(!consumed){
      if (g.char==='-' && glyphs[i+1]?.row!==row && offset>0) continue;
      const authored=segments?.containing(offset);
      if(!g.char || authored?.index!==offset)return null;
      const normalized=authored.segment.normalize('NFD');
      let drawn=g.char.normalize('NFD');
      while(drawn.length<normalized.length && i+1<last && glyphs[i+1]?.row===row){
        end=glyphs[++i].g;
        drawn=(drawn+end.char).normalize('NFD');
      }
      if(drawn!==normalized)return null;
      consumed=authored.segment.length;
    }
    if(offset+consumed>to)return null;
    // Both ends of a soft wrap have the same UTF-16 offset, especially in
    // Chinese without spaces. Keep both physical insertion positions.
    const at={row,x:g.left,y:g.y};
    for(let j=beforeSpace;j<offset;j++){
      if(!stops.has(j))stops.set(j,stops.get(beforeSpace)??at);
    }
    const previous=stops.get(offset);
    if(previous && previous.row!==row)at.upstream=previous;
    stops.set(offset,at);
    offset+=consumed;
    stops.set(offset,{row,x:end.right,y:end.y});
  }
  const end=stops.get(offset);
  while(offset<to && space(text[offset])){
    offset++;
    if(end)stops.set(offset,end);
  }
  return offset===to?i:null;
}

function suffixStart(glyphs,text,segments,from,first){
  let offset=text.length,i=glyphs.length;
  while(offset>from){
    if(space(text[offset-1])){offset--;continue;}
    if(--i<first)return null;
    const {g,row}=glyphs[i],alias=texSpellings.get(g.char);
    if(g.char && text.endsWith(g.char,offset))offset-=g.char.length;
    else if(alias && text.endsWith(alias,offset))offset-=alias.length;
    else if(g.char!=='-' || glyphs[i+1]?.row===row){
      const cluster=segments?.containing(offset-1);
      if(!cluster || cluster.index+cluster.segment.length!==offset ||
          cluster.segment.normalize('NFC')!==g.char.normalize('NFC'))return null;
      offset=cluster.index;
    }
  }
  return offset===from?i:null;
}

function caretStops(rows,entry,proseGeometry){
  let text=entry.text;
  const gaps=[];
  if(proseGeometry && entry.node?.isTextblock){
    entry.node.forEach((child,offset)=>{
      const logo=child.isText&&child.marks.some(mark=>mark.type.name==='textCommand'&&
        ['LaTeX','TeX'].includes(mark.attrs.name)&&child.text===mark.attrs.name);
      if(logo || !child.isText && child.isLeaf && child.type.name!=='hardBreak')gaps.push([offset,offset+child.nodeSize]);
    });
    if(gaps.length)text=entry.node.textBetween(0,entry.node.content.size,'',leaf=>leaf.type.name==='hardBreak'?'\n':'\ufffc');
  }
  if(text===null || entry.node?.isTextblock && text.length!==entry.node.content.size)return null;
  if(text==='' && (entry.writingLine || entry.node?.attrs?.blankLine) && rows.length===1 && !rows[0].glyphs.length){
    const [row]=rows;
    return new Map([[0,{row,x:row.origin,y:row.baseline}]]);
  }
  const glyphs=rows.flatMap(row=>row.glyphs.map(g=>({g,row})));
  let skip=0;
  if(entry.heading){
    const label=entry.element.getAttribute?.('data-section-number')??'';
    if(label && glyphs.slice(0,[...label].length).map(({g})=>g.char).join('')===label)skip=[...label].length;
  }
  const stops=new Map(),segments=/[^\x00-\x7f]/.test(text)?segmenter.segment(text):null;
  if(!gaps.length){
    if(textRun(glyphs,text,segments,0,text.length,skip,glyphs.length,stops)!==glyphs.length)return null;
  }else{
    // shortcut: Verify text outside the opaque runs, extend when rtex captures inline owners.
    const from=gaps[0][0],to=gaps.at(-1)[1];
    const prefix=textRun(glyphs,text,segments,0,from,skip,glyphs.length,stops);
    if(prefix===null)return null;
    const suffix=suffixStart(glyphs,text,segments,to,prefix);
    if(suffix===null || textRun(glyphs,text,segments,to,text.length,suffix,glyphs.length,stops)!==glyphs.length)return null;
    if(gaps.length===1 && prefix<suffix){
      const first=glyphs[prefix],last=glyphs[suffix-1];
      if(!stops.has(from))stops.set(from,{row:first.row,x:first.g.left,y:first.g.y});
      if(!stops.has(to))stops.set(to,{row:last.row,x:last.g.right,y:last.g.y});
    }
  }
  if(segments)for(const pos of stops.keys()){
    if(pos<text.length && segments.containing(pos)?.index!==pos)stops.delete(pos);
  }
  return stops.size ? (gaps.length?new Map([...stops].sort((a,b)=>a[0]-b[0])):stops) : null;
}

// Range endpoints are ProseMirror content offsets. A wrapped boundary can
// contribute to both rows. Use the glyph envelope for a wholly selected
// mixed paragraph, even when there are no verified interior text stops.
export function paragraphSelectionRows(paragraph,from,to,whole=false){
  if(whole)return paragraph.rows;
  if(!paragraph.stops || from>=to)return [];
  const lines=new Map();
  function include(stop){
    const row=stop.row,box=lines.get(row);
    if(box){box.left=Math.min(box.left,stop.x);box.right=Math.max(box.right,stop.x);}
    else lines.set(row,{page:row.page,top:row.top,bottom:row.bottom,left:stop.x,right:stop.x});
  }
  for(const [pos,stop] of paragraph.stops){
    if(pos<from || pos>to)continue;
    include(stop);
    if(stop.upstream)include(stop.upstream);
  }
  return [...lines.values()].filter(box=>box.right>box.left);
}

export function paragraphFrame(layout, pages, owners, warm, proseGeometry=false) {
  const byElement=new Map(),byPage=new Map(),byPosition=new Map(),indices=new Map();
  if (!layout || !owners?.size) return {byElement,byPage,byPosition};
  for(const place of layout.placements??[]) {
    const entry=owners.get(place.par_id);
    if (!entry) continue;
    const fragments=warm?.update.par_id===place.par_id ? warm.update.fragments : place.fragments;
    const rows=[];
    let valid=true;
    for(const frag of fragments??[]) {
      const page=pages.get(frag.page);
      const count=frag.last_line-frag.first_line+1;
      if (!page || frag.approximate || !(count>0) || frag.xs?.length!==count || frag.baselines?.length!==count) {valid=false;break;}
      if (!indices.has(frag.page)) indices.set(frag.page,placedRowIndex(page.dl,warm?.pages.get(frag.page)));
      for(let i=0;i<count;i++) {
        const row=placedRow(indices.get(frag.page),frag.xs[i],frag.baselines[i]);
        // A display entered in vertical mode is preceded by TeX's empty
        // paragraph line. Its placement is real, but it owns no painted ink.
        if(entry.node?.type.name==='mathBlock' && row?.line.items.length===0)continue;
        const geometry=row && rowGeometry(row,frag.page,entry.writingLine||entry.node?.attrs?.blankLine);
        if (!geometry) {valid=false;break;}
        rows.push(geometry);
      }
      if (!valid) break;
    }
    if (!rows.length||!valid) continue;
    // Most paragraphs never receive a caret in this frame. Shape-to-text
    // alignment is only needed for a hit or the active selection.
    let stops;
    const paragraph={entry,rows,get stops(){
      if(stops===undefined)stops=caretStops(rows,entry,proseGeometry);
      return stops;
    }};
    byElement.set(entry.element,paragraph);
    if(Number.isInteger(entry.position))byPosition.set(entry.position,paragraph);
    for(const row of rows) {
      if (!byPage.has(row.page)) byPage.set(row.page,[]);
      byPage.get(row.page).push({paragraph,row});
    }
  }
  return {byElement,byPage,byPosition};
}

export function paragraphHit(frame,page,x,y,mode='ink') {
  const rows=frame?.byPage.get(page)??[];
  if(mode!=='ink'){
    let nearest=null,vertical=Infinity,horizontal=Infinity,center=Infinity;
    for(const entry of rows){
      const {row,paragraph}=entry;
      const dy=Math.max(0,row.top-y,y-row.bottom);
      if(dy>vertical || mode==='line' && dy>.003 || !paragraph.stops?.size)continue;
      const dx=Math.max(0,row.left-x,x-row.right),middle=Math.abs(y-(row.top+row.bottom)/2);
      if(dy===vertical && (dx>horizontal || dx===horizontal && middle>=center))continue;
      nearest=entry;vertical=dy;horizontal=dx;center=middle;
    }
    if(!nearest)return null;
    return rowHit(nearest,x);
  }
  const near=rows.filter(({row})=>
    x>=row.left-.003 && x<=row.right+.003 && y>=row.top-.002 && y<=row.bottom+.002);
  const inside=near.filter(({row})=>x>=row.left&&x<=row.right&&y>=row.top&&y<=row.bottom);
  const hits=inside.length?inside:near;
  if(hits.length!==1) return null;
  return rowHit(hits[0],x);
}

function rowHit({paragraph,row},x){
  const hit=paragraphRowHit(paragraph,row,x);
  return hit && {...hit,element:paragraph.entry.element,text:paragraph.entry.text};
}

export function paragraphRowHit(paragraph,row,x){
  if(!paragraph.stops)return null;
  let offset=null, distance=Infinity;
  for(const [pos,stop] of paragraph.stops) {
    const candidate=stop.row===row?stop:stop.upstream?.row===row?stop.upstream:null;
    const gap=candidate?Math.abs(candidate.x-x):Infinity;
    if(gap<distance || candidate && gap===distance && candidate.x<=x){offset=pos;distance=gap;}
  }
  return offset===null?null:{offset,upstream:paragraph.stops.get(offset).upstream?.row===row};
}

// Wrap boundaries belong to the end of one line and the start of the next.
export function paragraphLineEdge(stops,row,end) {
  let edge=null;
  for(const [offset,stop] of stops){
    const upstream=stop.upstream?.row===row;
    if(stop.row!==row && !upstream)continue;
    edge={offset,upstream};
    if(!end)break;
  }
  return edge;
}
import {placedRowIndex,placedRow} from './placed-rows.mjs';
