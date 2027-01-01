// rtex placement IDs refer to source spans. Display-list line.par and line.unit
// belong to the output routine and are deliberately never treated as source IDs.
const ligatures = new Map([...'\uFB00\uFB01\uFB02\uFB03\uFB04\uFB05\uFB06'].map((c,i) => [c,['ff','fi','fl','ffi','ffl','st','st'][i]]));
export const glyphText=char=>ligatures.get(char)??char;
// LuaTeX can turn two typed quote marks into one glyph. Only consume
// the TeX spelling at this exact offset, never normalize source offsets
// or replace a matching literal Unicode character.
const texPunctuation=new Map([['‘','`'],['’',"'"],['“','``'],['”',"''"],['–','--'],['—','---']]);
export function authoredGlyph(entry,char,text,offset){
  if(!entry.texPunctuation||text.startsWith(char,offset))return char;
  const spelling=texPunctuation.get(char);
  return spelling&&text.startsWith(spelling,offset)?spelling:char;
}
const space = c => Boolean(c && /\s/u.test(c));
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});


function rowGeometry(record, page, blankLine) {
  if(record.geometry?.page===page)return record.geometry;
  const {line,dx,dy,dl}=record,w=dl.page_width,h=dl.page_height;
  if (!(w>0 && h>0)) return null;
  const glyphs=[];
  let left=Infinity,right=-Infinity;
  const rules=[];
  let opaqueOperations=false;
  for (const item of line.items) {
    if (item[0]==='g') {
      const [, ,code, ,x,y,advance]=item;
      if (![x,y,advance].every(Number.isFinite)) return null;
      const start=(x+dx)/w,end=(x+dx+advance)/w;
      left=Math.min(left,start,end);right=Math.max(right,start,end);
      const char=Number.isInteger(code)&&code>=0&&code<=0x10ffff ? String.fromCodePoint(code) : '';
      glyphs.push({char:glyphText(char),left:start,right:end,y:(y+dy)/h});
    } else if (item[0]==='r') {
      left=Math.min(left,(item[1]+dx)/w);right=Math.max(right,(item[1]+dx+item[3])/w);
      rules.push({left:(item[1]+dx)/w,top:(item[2]+dy)/h,right:(item[1]+dx+item[3])/w,bottom:(item[2]+dy+item[4])/h});
    } else if(item[0]!=='c' && item[0]!=='m') opaqueOperations=true;
  }
  if (!Number.isFinite(left)) {
    if(!blankLine || line.items.length || !(line.h+line.d>0))return null;
    left=right=record.x/w;
  }
  record.geometry={page,origin:record.x/w,left,right,baseline:record.y/h,top:(record.y-line.h)/h,bottom:(record.y+line.d)/h,glyphs,rules,opaqueOperations};
  if(line.w>0)record.geometry.boxRight=(record.x+line.w)/w;
  return record.geometry;
}

// MathLive owns the inside of each formula. For paragraph breaking only,
// collapse a balanced, same-row math list to the two edges of one atom.
// Never store this view in the shared display-list geometry cache.
function mathAtomRow(row){
  if(!row.line.items.some(item=>item[0]==='m'))return row;
  const items=[];
  let depth=0,start;
  for(const item of row.line.items){
    if(item[0]==='m'){
      const [,boundary,x]=item;
      if(!Number.isFinite(x))return null;
      if(boundary==='on'){
        if(depth===0)start=x;
        depth++;
      }else if(boundary==='off' && depth>0){
        depth--;
        if(depth)continue;
        if(x<=start)return null;
        items.push(['g',0,0xfffc,0,start,row.line.y,x-start]);
      }else return null;
    }else if(depth){
      if(!['g','r','c'].includes(item[0]))return null;
    }else items.push(item);
  }
  return depth?null:{...row,geometry:null,line:{...row.line,items}};
}

// wrapfig can attach an image and its caption to the first narrow line.
// Exclude only ink outside both the line's vertical box and its column on
// the image side. The remaining glyphs must still match the entire paragraph.
function wrapAnchorRow(record,geometry){
  const {line,dx,dl}=record;
  if(!geometry?.opaqueOperations || !(line.w>0))return geometry;
  const left=(line.x+dx)/dl.page_width,right=left+line.w/dl.page_width;
  const image=line.items.find(item=>item[0]==='i' && item[4]>0 &&
    (item[2]>=line.x+line.w || item[2]+item[4]<=line.x));
  if(!image)return geometry;
  const onRight=image[2]>=line.x+line.w;
  const glyphs=geometry.glyphs.filter(g=>
    (g.y>=geometry.top && g.y<=geometry.bottom) || (onRight?g.left<right:g.right>left));
  if(!glyphs.length || glyphs.length===geometry.glyphs.length)return geometry;
  return {...geometry,glyphs,left:Math.min(...glyphs.map(g=>g.left)),right:Math.max(...glyphs.map(g=>g.right))};
}

// Only map caret boundaries if the glyph sequence of this *already owned*
// paragraph accounts for the text. A non-bijective shaping cluster has no
// inferred interior caret; the mounted editor handles that case.
function caretStops(rows,entry) {
  if (!entry || entry.text===null) return null;
  const text=entry.text;
  if(text==='' && (entry.node?.attrs?.blankLine || entry.hasLabel) && rows.length===1 && !rows[0].glyphs.length){
    const [row]=rows;
    return new Map([[0,{row,x:row.origin,y:row.baseline}]]);
  }
  const glyphs=rows.flatMap(row=>row.glyphs.map(g=>({g,row})));
  let skip=0;
  if (entry.heading) {
    const label=entry.element.getAttribute?.('data-section-number')??'';
    if (label && glyphs.slice(0,[...label].length).map(({g})=>g.char).join('')===label) skip=[...label].length;
  }
  const stops=new Map();
  // Keep selection addresses in the original UTF-16 spelling. LuaTeX can
  // compose an accented cluster into one glyph, or output several glyphs for
  // one editing unit. Neither result introduces an interior caret stop.
  const segments=/[^\x00-\x7f]/.test(text)?segmenter.segment(text):null;
  let offset=0;
  for(let i=skip;i<glyphs.length;i++) {
    const {g,row}=glyphs[i];
    while(space(text[offset])) offset++;
    const spelling=authoredGlyph(entry,g.char,text,offset);
    let consumed=spelling.length,end=g;
    if (!spelling || !text.startsWith(spelling,offset)) {
      if (g.char==='-' && glyphs[i+1]?.row!==row && offset>0) continue;
      const authored=segments?.containing(offset);
      if(!g.char || authored?.index!==offset)return null;
      const normalized=authored.segment.normalize('NFD');
      let drawn=g.char.normalize('NFD');
      while(drawn.length<normalized.length && glyphs[i+1]?.row===row){
        end=glyphs[++i].g;
        drawn=(drawn+end.char).normalize('NFD');
      }
      if(drawn!==normalized)return null;
      consumed=authored.segment.length;
    }
    // Both ends of a soft wrap have the same UTF-16 offset, especially in
    // Chinese without spaces. Keep both physical insertion positions.
    const at={row,x:g.left,y:g.y};
    const previous=stops.get(offset);
    if(previous && previous.row!==row)at.upstream=previous;
    stops.set(offset,at);
    offset+=consumed;
    stops.set(offset,{row,x:end.right,y:end.y});
  }
  while(space(text[offset])) offset++;
  if(segments)for(const pos of stops.keys()){
    if(pos<text.length && segments.containing(pos)?.index!==pos)stops.delete(pos);
  }
  return stops.size && offset===text.length ? stops : null;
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

// rtex reports one source placement for an entire list, including nested
// lists. Give each editor paragraph only the rows whose glyphs match it.
function matchListParagraph(entry,rows,next,limit){
  const first=rows[next];
  if(!first)return null;
  const body=entry.text.replace(/\s/gu,'').normalize('NFD');
  if(!first.glyphs.length&&body)return null;
  let group=null,prefix='';
  // A label belongs only to the first row. Match complete shaped glyphs,
  // then verify the authored paragraph with the normal text caret mapper.
  for(let skip=0;skip<=first.glyphs.length;skip++){
    if(skip)prefix+=first.glyphs[skip-1].char;
    if(skip && !entry.hasLabel)break;
    // An environment that repeats its body has no unique editable copy.
    if(skip && entry.generatedPrefix && prefix.normalize('NFD').includes(body))return null;
    if(!skip && entry.hasLabel && !body)continue;
    const numbered=entry.block?.type==='heading' && /^\d+(?:\.\d+)+\.?$/.test(prefix);
    if(skip && !entry.customLabel && !numbered && !/^(?:[•◦▪–—·∗*①-⑳]|[(（]?[\p{L}\p{N}]+[.)、）]?)$/u.test(prefix))continue;
    const glyphs=first.glyphs.slice(skip);
    if(!glyphs.length && body && !entry.customLabel)continue;
    const origin=glyphs[0]?.left??first.right;
    const start={...first,origin,left:origin,glyphs,markerLeft:skip?first.left:undefined};
    const owned=[start];
    let offset=0;
    for(let index=next;index<limit;index++){
      const row=index===next?start:rows[index];
      if(index!==next&&!row.glyphs.length)break;
      if(index!==next)owned.push(row);
      let ink='';
      for(const g of row.glyphs)
        ink+=authoredGlyph(entry,g.char,body,offset+ink.length).replace(/\s/gu,'').normalize('NFD');
      if(!body.startsWith(ink,offset) && ink.endsWith('-'))ink=ink.slice(0,-1);
      if(!body.startsWith(ink,offset))break;
      offset+=ink.length;
      if(offset!==body.length)continue;
      if(caretStops(owned,entry))group={entry,rows:owned};
      break;
    }
    if(group)break;
  }
  return group;
}

function paragraphRowGroups(entries,rows,displayAt){
  const groups=[];
  let first=0,last=rows.length;
  const opaque=entries.findIndex(entry=>entry.text===null);
  const prefix=opaque<0?entries.length:opaque;
  for(let i=0;i<prefix;i++){
    const group=matchListParagraph(entries[i],rows,first,last);
    if(!group)return [];
    groups.push(group);first+=group.rows.length;
  }
  if(opaque<0)return first===last?groups:[];

  // TeX gives one placement to the whole list. For a formula, table or
  // unknown macro, keep verified neighbours working from the two known
  // ends; never assign interior rows by counting editor blocks.
  const suffix=[];
  for(let i=entries.length-1;i>opaque && entries[i].text!==null;i--){
    const entry=entries[i],size=entry.text.normalize('NFD').length;
    let trailing=0,matched=false;
    for(let start=last-1;start>=first && trailing<=size;start--){
      const group=matchListParagraph(entry,rows,start,last);
      if(group && start+group.rows.length===last){
        suffix.push(group);last=start;matched=true;break;
      }
      const ink=rows[start].glyphs.map(g=>g.char).join('').replace(/\s/gu,'').replace(/-$/,'');
      trailing+=ink.normalize('NFD').length;
    }
    if(!matched)break;
  }
  // A pre-display blank or a row of nested math surrounds is valid only
  // at the single gap left by two fully accounted-for source flanks.
  if(displayAt!=null&&(first!==displayAt||last!==first+1||prefix+suffix.length+1!==entries.length))return [];
  return groups.concat(suffix.reverse());
}

// TeX can ship a different physical sheet from the class paper registers.
// Only a complete, uniform shipout defines a single editor page frame.
function shipoutPaper(layout,pages){
  if(layout?.compile?.state!=='Ok' || layout.convergence?.state!=='Converged' ||
      !pages.size || pages.size!==layout.pages_total)return null;
  const {page_width:w,page_height:h}=pages.get(1)?.dl??{};
  if(!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w<=0 || h<=0)return null;
  for(let page=1;page<=pages.size;page++){
    const dl=pages.get(page)?.dl;
    if(dl?.page_width!==w || dl.page_height!==h)return null;
  }
  return {width:w/65536,height:h/65536};
}

export function paragraphFrame(layout, pages, owners, warm) {
  const byElement=new Map(),byPage=new Map(),byPosition=new Map(),indices=new Map();
  if (!layout || !owners?.size) return {byElement,byPage,byPosition};
  for(const place of layout.placements??[]) {
    const entry=owners.get(place.par_id);
    if (!entry) continue;
    // A wrapper has one TeX placement for multiple source paragraphs.
    // Keep the empty rows for matching only when a member expects one.
    const blankLine=entry.node?.attrs?.blankLine||entry.proseParagraphs?.some(p=>p.node?.attrs?.blankLine);
    const fragments=warm?.update.par_id===place.par_id ? warm.update.fragments : place.fragments;
    const rows=[];
    let valid=true,mathValid=true,anchors,displayAt;
    for(const frag of fragments??[]) {
      const page=pages.get(frag.page);
      const count=frag.last_line-frag.first_line+1;
      if (!page || frag.approximate || !(count>0) || frag.xs?.length!==count || frag.baselines?.length!==count) {valid=false;break;}
      if (!indices.has(frag.page)) indices.set(frag.page,placedRowIndex(page.dl,warm?.pages.get(frag.page)));
      for(let i=0;i<count;i++) {
        const row=placedRow(indices.get(frag.page),frag.xs[i],frag.baselines[i]);
        // A display entered in vertical mode is preceded by TeX's empty
        // paragraph line. Its placement is real, but it owns no painted ink.
        if((entry.node?.type.name==='mathBlock'||entry.displayRow) && row?.line.items.length===0){
          if(entry.displayRow){
            if(displayAt!=null){valid=false;break;}
            displayAt=rows.length;
          }
          continue;
        }
        const record=row && entry.inlineMath ? mathAtomRow(row) : row;
        // Matrix cells can contain zero-width surrounds. They cannot be
        // collapsed to inline atoms, but belong to a single display box.
        if(entry.displayRow&&(!record||displayAt===rows.length)){
          displayAt??=rows.length;
          if(displayAt!==rows.length||!row||!entry.displayRow(row.line.items)){valid=false;break;}
        }else if(!record)mathValid=false;
        const geometry=row && rowGeometry(record??row,frag.page,blankLine);
        if (!geometry) {valid=false;break;}
        const body=entry.node?.type.name==='paragraph' && entry.text ? wrapAnchorRow(row,geometry) : geometry;
        if(body!==geometry)(anchors??=new Map()).set(rows.length,geometry);
        rows.push(body);
      }
      if (!valid) break;
    }
    if (!rows.length||!valid) continue;
    // Preserve the original selection envelope when a side caption cannot
    // be separated from all of the source text.
    let aligned;
    if(anchors){
      aligned=mathValid?caretStops(rows,entry):null;
      if(!aligned)for(const [index,original] of anchors)rows[index]=original;
    }
    // Most paragraphs never receive a caret in this frame. Shape-to-text
    // alignment is only needed for a hit or the active selection.
    const members=entry.listParagraphs??entry.proseParagraphs;
    for(const group of members?paragraphRowGroups(members,rows,displayAt):[{entry,rows}]){
      let stops=mathValid?aligned:null;
      const paragraph={...group,get stops(){
        if(stops===undefined)stops=caretStops(group.rows,group.entry);
        return stops;
      }};
      byElement.set(group.entry.element,paragraph);
      if(Number.isInteger(group.entry.position))byPosition.set(group.entry.position,paragraph);
      for(const row of group.rows) {
        if (!byPage.has(row.page)) byPage.set(row.page,[]);
        byPage.get(row.page).push({paragraph,row});
      }
    }
  }
  return {byElement,byPage,byPosition,paper:warm?null:shipoutPaper(layout,pages)};
}

export function paragraphHit(frame,page,x,y) {
  const near=(frame?.byPage.get(page)??[]).filter(({row})=>
    x>=(row.markerLeft??row.left)-.003 && x<=row.right+.003 && y>=row.top-.002 && y<=row.bottom+.002);
  const inside=near.filter(({row})=>x>=(row.markerLeft??row.left)&&x<=row.right&&y>=row.top&&y<=row.bottom);
  const hits=inside.length?inside:near;
  if(!hits.length && x>=0 && x<=1){
    // Prefer ink under the pointer. In the trailing whitespace pick the
    // rightmost occupied row on this baseline, including in multi-column text.
    // TeX's ink box can end at the baseline of a line with no descenders.
    // Include nearby leading, preferring the nearest ink band before using
    // horizontal distance to choose among columns on that same band.
    const gap=row=>Math.max(0,row.top-y,y-row.bottom);
    const candidates=(frame?.byPage.get(page)??[]).filter(({row})=>
      x>row.right && gap(row)<=Math.max(.002,(row.bottom-row.top)*.6))
      .sort((a,b)=>gap(a.row)-gap(b.row)||b.row.right-a.row.right);
    const found=candidates[0];
    if(!found || found.paragraph.entry.table)return null;
    if(!found.paragraph.stops){
      const {entry,rows}=found.paragraph;
      if(entry.node?.isTextblock && found.row===rows.at(-1))
        return {element:entry.element,offset:entry.node.content.size,wholeBlockEnd:true};
      return null;
    }
    const edge=paragraphLineEdge(found.paragraph.stops,found.row,true);
    return edge?{element:found.paragraph.entry.element,text:found.paragraph.entry.text,...edge}:null;
  }
  if(hits.length!==1) return null;
  const {paragraph,row}=hits[0];
  if(paragraph.entry.table)return {element:paragraph.entry.element,table:true,row,x,y};
  if(!paragraph.stops) return null;
  let offset=null, distance=Infinity;
  for(const [pos,stop] of paragraph.stops) {
    const candidate=stop.row===row?stop:stop.upstream?.row===row?stop.upstream:null;
    if(candidate && Math.abs(candidate.x-x)<distance){offset=pos;distance=Math.abs(candidate.x-x);}
  }
  return offset===null?null:{element:paragraph.entry.element,text:paragraph.entry.text,offset,
    upstream:paragraph.stops.get(offset).upstream?.row===row};
}

// Resolve one printed glyph against model characters. A TeX soft hyphen
// ends a physical row without consuming an authored character.
export function printedGlyphOffset(rows,target,characters,normalize,allowSuffix=false){
  let offset=0,hit=null;
  for(const row of rows){
    for(const glyph of row.glyphs){
      if(allowSuffix && offset===characters.length)continue;
      const chars=[...normalize(glyph.char)];
      if(chars.length===1 && chars[0]==='-' && characters[offset]!=='-' &&
         glyph===row.glyphs.at(-1) && row!==rows.at(-1))continue;
      if(glyph===target && chars.length===1){
        hit=offset;
        if(allowSuffix && characters[offset]===chars[0])return hit;
      }
      for(const char of chars){
        if(char!==characters[offset++])return null;
      }
    }
  }
  return offset===characters.length?hit:null;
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
