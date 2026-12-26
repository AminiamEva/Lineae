import {placedRowIndex,placedRow} from './placed-rows.mjs';
import {glyphText} from './paragraph-geometry.mjs';
import {CSS_PER_SP} from './page-pixels.mjs';
import {pdfjs} from './pdf.mjs';

// rtex places the paragraph, not its inline children. Match all editable
// glyph runs in order, from both ends. Only a unique gap on a single
// physical row may replace an atom. Never substitute the paragraph itself.
function adjacentBoxText(node){
  const match=/^\\(?:raisebox|makebox|framebox)(?:\{[^{}]*\})?(?:\[[^\]]*\]){0,2}\{([^{}\\%$]+)\}$/.exec(node.attrs.source);
  return match?.[1].replace(/\s/g,'');
}

function inlineRegions(owner,boxes,regions,pdf){
  const targets=[...owner.element.querySelectorAll('[data-raw-inline]')];
  if(!targets.length)return;
  const runs=[''],atoms=[],rows=[];
  let row=null;
  let unsupported=false,math=false;
  owner.node.descendants(child=>{
    if(child.isText)runs[runs.length-1]+=child.text.replace(/\s/g,'');
    else if(child.type.name==='math'){
      math=true;
      runs[runs.length-1]+='\ufffc';
      return false;
    }
    else if(child.type.name==='tableRow')row=child;
    else if(child.type.name==='rawInline'){
      atoms.push(child);
      rows.push(row);
      runs.push('');
    }
    else if(child.isLeaf && child.type.name!=='hardBreak')unsupported=true;
  });
  if(unsupported || runs.length!==targets.length+1)return;
  const glyphs=[];
  let text='';
  for(const box of boxes)for(const line of box.lines){
    if(!Array.isArray(line.items))return;
    let start=-1;
    for(const [index,item] of line.items.entries()){
      // MathLive owns the formula. Treat its entire native run as a
      // single boundary, never as part of an adjacent read-only atom.
      if(math && item[0]==='m'){
        if(item[1]==='on' && start<0)start=index;
        else if(item[1]==='off' && start>=0){
          text+='\ufffc';
          glyphs.push({box,line,index:start,end:index+1});
          start=-1;
        }else return;
        continue;
      }
      if(start>=0)continue;
      if(item[0]!=='g')continue;
      if(owner.listParagraphs && item[4]<line.x)continue; // list marker
      const cp=item[2];
      if(!Number.isInteger(cp)||cp<0||cp>0x10ffff)return;
      const char=glyphText(String.fromCodePoint(cp));
      if(/\s/.test(char))continue;
      const record={box,line,index,end:index+1};
      for(let n=0;n<char.length;n++)glyphs.push(record);
      text+=char;
    }
    if(start>=0)return;
  }
  if(owner.heading)runs[0]=(owner.element.getAttribute('data-section-number')??'')+runs[0];
  if(!text.startsWith(runs[0])||!text.endsWith(runs.at(-1)))return;
  const ends=[runs[0].length],gaps=[];
  for(let i=1;i<targets.length;i++){
    if(!runs[i]){
      // A run of adjacent boxes can be divided only if all their literal
      // contents match in full, without crossing a glyph or guessing widths.
      const label=adjacentBoxText(atoms[i-1]);
      if(!label)return;
      ends.push(ends.at(-1)+label.length);
      continue;
    }
    const at=text.indexOf(runs[i],ends.at(-1));
    if(at<0)return;
    ends.push(at+runs[i].length);
  }
  let right=text.length-runs.at(-1).length;
  for(let i=targets.length-1;i>=0;i--){
    if(ends[i]>right || i && runs[i] && text.lastIndexOf(runs[i],right-runs[i].length)!==ends[i]-runs[i].length)return;
    if((i>0&&!runs[i] || i+1<targets.length&&!runs[i+1]) &&
        text.slice(ends[i],right)!==adjacentBoxText(atoms[i]))return;
    gaps[i]={from:ends[i],to:right};
    right=ends[i]-runs[i].length;
  }
  for(const [i,{from,to}] of gaps.entries()){
    const element=targets[i],previous=glyphs[from-1],next=glyphs[to];
    if(!element.querySelector(':scope > .lua-atom-proof'))continue;
    if(previous && previous===glyphs[from] || next && next===glyphs[to-1])continue;
    const first=from===to?previous??next:glyphs[from];
    if(!first || first.line!==(from===to?next??previous:glyphs[to-1])?.line)continue;
    const {box,line}=first,{dl}=box;
    let start=previous?.line===line?previous.end:0;
    let end=next?.line===line?next.index:line.items.length;
    if(owner.listParagraphs)while(start<end && line.items[start][0]==='g' && line.items[start][4]<line.x)start++;
    let items=line.items.slice(start,end);
    if(i>0&&!runs[i] || i+1<targets.length&&!runs[i+1]){
      const last=glyphs[to-1];
      // Some drivers emit all four rules after the text. Use the bounding
      // horizontal rules, not display-list order, to identify the frame.
      if(atoms[i].attrs.source.startsWith('\\framebox')){
        const a=line.items[first.index],b=line.items[last.index];
        const rules=items.filter(it=>it[0]==='r');
        const borders=rules.filter(r=>r[1]<=a[4] && r[1]+r[3]>=b[4]+b[6]);
        if(borders.length!==2 || borders[0][1]!==borders[1][1] || borders[0][3]!==borders[1][3])continue;
        const x=borders[0][1],endX=x+borders[0][3];
        items=items.filter((it,j)=>it[0]==='r' ? it[1]>=x && it[1]+it[3]<=endX :
          start+j>=first.index && start+j<last.end);
        if(items.filter(it=>it[0]==='r').length!==4)continue;
      }else items=line.items.slice(first.index,last.end);
    }
    let left=Infinity,right=-Infinity;
    const transformed=items.some(it=>it[0]==='M');
    for(const item of items){
      if(['c','m','M'].includes(item[0]))continue;
      if(item[0]!=='g'&&item[0]!=='r'){left=Infinity;break;}
      const x=item[0]==='g'?item[4]:item[1],width=item[0]==='g'?item[6]:item[3];
      left=Math.min(left,x);
      right=Math.max(right,x+width);
    }
    if(!(right>left))continue;
    if(transformed){
      if(pdf)continue;
      left=line.x;right=left+line.w;
    }
    // PDF cropping includes all ink within the rectangle, unlike drawing
    // a subset of the list. Refuse overlapping neighbouring cells or runs.
    if(pdf && line.items.some((item,j)=>(j<start||j>=end)&&item[0]==='g'&&item[4]<right&&item[4]+item[6]>left))continue;
    let baseline=line.y;
    if(owner.table){
      // A table can be a single outer line. The text before or after
      // this cell on its row supplies the local baseline.
      const row=rows[i];
      if(!row)continue;
      let seen=false,before=false,after=false;
      row.descendants(n=>{
        if(n===atoms[i])seen=true;
        else if(n.isText&&n.text.trim()){if(seen)after=true;else before=true;}
      });
      const ref=before?previous:after?next:null;
      if(ref?.line!==line)continue;
      baseline=line.items[ref.index][5];
    }
    regions.set(element,[{...box,x:left/dl.page_width,right:right/dl.page_width,
      y:(line.y-line.h)/dl.page_height,bottom:(line.y+line.d)/dl.page_height,
      lines:[{...line,items}],crop:transformed||owner.table,baseline:(baseline-line.y-line.d)*CSS_PER_SP}]);
  }
}

// Never substitute a nearby row. Source spans, placements, page geometry and
// the captured PDF must all describe the same converged revision.
export function sourceOnlyRegions(event,pages,owners){
  const regions=new Map();
  for(const place of event.placements??[]){
    const owner=owners.get(place.par_id),element=owner?.element;
    if(!element?.querySelector('.lua-atom-proof')||element.querySelector('[data-picture-editable]'))continue;
    const boxes=[];
    for(const fragment of place.fragments??[]){
      const dl=pages.get(fragment.page)?.dl;
      const count=fragment.last_line-fragment.first_line+1;
      if(!dl||fragment.approximate||count<=0||fragment.xs?.length!==count||fragment.baselines?.length!==count){boxes.length=0;break;}
      const rows=placedRowIndex(dl);
      let box;
      const lines=[];
      for(let i=0;i<count;i++){
        const line=placedRow(rows,fragment.xs[i],fragment.baselines[i])?.line;
        if(!line || !(dl.page_width>0 && dl.page_height>0)){box=null;break;}
        lines.push(line);
        const x=line.x/dl.page_width,y=(line.y-line.h)/dl.page_height;
        const right=(line.x+line.w)/dl.page_width,bottom=(line.y+line.d)/dl.page_height;
        box=box?{x:Math.min(box.x,x),y:Math.min(box.y,y),right:Math.max(box.right,right),bottom:Math.max(box.bottom,bottom)}:{x,y,right,bottom};
      }
      if(!box||!(box.right>box.x&&box.bottom>box.y)){boxes.length=0;break;}
      boxes.push({...box,page:fragment.page,lines,dl});
    }
    if(!boxes.length)continue;
    if(!event.pdf_fallback_registered && boxes.some(box=>box.lines.every(line=>
      line.items && !line.items.some(item=>['g','r','i'].includes(item[0])))))continue;
    if(element.querySelector(':scope > .lua-atom-proof'))regions.set(element,boxes);
    else if(owner.node.type.name==='blockquote' && owner.node.childCount===1 && owner.node.firstChild.type.name==='raw'){
      const child=element.querySelector('[data-raw]:has(> .lua-atom-proof)');
      if(child)regions.set(child,boxes);
    }else inlineRegions(owner,boxes,regions,event.pdf_fallback_registered);
  }
  return regions;
}

export async function paintSourceOnly(regions,bytes,current,zoom){
  const {api,base}=await pdfjs();
  if(!current())return;
  const task=api.getDocument({data:new Uint8Array(bytes),cMapUrl:new URL('cmaps/',base).href,cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',base).href,useSystemFonts:false,isEvalSupported:false,enableXfa:false});
  try{
    const pdf=await task.promise;
    const prepared=new Map();
    for(const [element,boxes] of regions){
      const surfaces=[];
      for(const box of boxes){
        if(!current()||!element.isConnected)return;
        const page=await pdf.getPage(box.page);
        const ratio=Math.max(1,zoom*(window.devicePixelRatio||1));
        const size=page.getViewport({scale:96/72});
        const width=(box.right-box.x)*size.width,height=(box.bottom-box.y)*size.height;
        const canvas=document.createElement('canvas');
        if(width*ratio>16384||height*ratio>16384||width*height*ratio*ratio>32000000)break;
        canvas.width=Math.ceil(width*ratio);canvas.height=Math.ceil(height*ratio);
        canvas.style.width=width+'px';
        await page.render({canvasContext:canvas.getContext('2d'),viewport:page.getViewport({scale:96/72*ratio}),
          transform:[1,0,0,1,-ratio*box.x*size.width,-ratio*box.y*size.height],annotationMode:0}).promise;
        surfaces.push(canvas);
      }
      if(surfaces.length===boxes.length)prepared.set(element,surfaces);
    }
    return prepared;
  }finally{await task.destroy();}
}
