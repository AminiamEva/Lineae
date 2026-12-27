import {containsCjk,isCjk,isOpening,isFullWidthPunctuation} from '../src/typesetting/cjk-characters.mjs';
import {punctuationBreakRules} from '../src/typesetting/cjk-punctuation.mjs';
import {listMarker} from './lists.mjs';
import {namedFontSizes} from '../latex/typeset-layout.mjs';

const pxPerPt=96/72.27;
// All positions are UTF-16 offsets in the original file. Only local shape
// data are cached. Ownership and page coordinates are assigned on each pass.
export const W=800, H=1100, GAP=24, PITCH=H+GAP;
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
// Classify punctuation once at each candidate boundary. Break a long Latin
// word before orphaning a closing mark or splitting an ellipsis / dash pair.
function penaltyAt(a,b){
  if(!b||a.hard)return 0;
  const left=a.text,right=b.text;
  if(a.ideograph&&b.ideograph)return 0;
  if(left.charCodeAt(0)<128&&right.charCodeAt(0)<128){
    if(left==='('||left==='['||/^[,.;!?:)\]\n]/.test(right))return 10000;
    return /[\s\-/]/.test(left)?0:12;
  }
  if(right==='\n'||left==='\u00a0'||right==='\u00a0'||isOpening(left)||
      punctuationBreakRules(right,{previous:left}).noBreakBefore)return 10000;
  return a.kind||b.kind||a.atom||b.atom||/[\s\-–—/]/.test(left)||
    isCjk(left)||isCjk(right)||isFullWidthPunctuation(left)||isFullWidthPunctuation(right)?0:12;
}
const western=c=>c.kind==='math'||/^[\p{Script=Latin}0-9]/u.test(c.text);
function spacing(left,right,size,metrics){
  if(!left)return 0;
  if(left.ideograph||right.ideograph){
    if(left.ideograph&&right.ideograph)return 0;
    if(left.text==='\u3000'||right.text==='\u3000')return 0;
    return western(left.ideograph?right:left)?size/3:0;
  }
  // Compress adjacent punctuation only within its measured side bearings.
  // Keep the selectable boxes disjoint, including in very narrow cells.
  if((left.after||right.before)&&isFullWidthPunctuation(left.text)&&isFullWidthPunctuation(right.text)){
    const tail=left.after||0,head=Math.min(right.before||0,Math.max(0,size*.5-tail));
    left.width-=tail;
    right.width-=head;
    if(head)right.shiftX=-head;
  }
  return left.kind||right.kind?0:metrics.pair(left,right);
}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// Minimize raggedness across the paragraph. Only feasible preceding lines
// participate. An otherwise unbreakable token may break between clusters.
export function breaks(items,width){
  const n=items.length,cost=new Float64Array(n+1),prev=new Int32Array(n+1);
  for(let end=1;end<=n;end++){
    const penalty=penaltyAt(items[end-1],items[end]);
    cost[end]=Infinity;
    let used=0;
    for(let j=end-1;j>=0;j--){
      if(j<end-1&&items[j].hard)break;
      used+=items[j].width+(j+1<end?items[j+1].kern:0);
      if(used>width+.1&&j!==end-1)break;
      const gap=1-used/width;
      const ragged=end===n||items[end-1].hard?0:gap*gap;
      const candidate=cost[j]+ragged+penalty+.006;
      if(candidate<cost[end]){cost[end]=candidate;prev[end]=j;}
    }
  }
  const plan=[];
  for(let i=n;i;i=prev[i])plan.push([prev[i],i]);
  return plan.length?plan.reverse():[[0,0]];
}
export function imageWidth(value,width){
  const match=/^\s*(\d*\.?\d+)?\s*(\\(?:line|text|column)width|cm|mm|pt|in|px)\s*$/.exec(value??'');
  if(!match)return width*.65;
  return clamp(+(match[1]||1)*({cm:96/2.54,mm:96/25.4,pt:96/72.27,in:96,px:1}[match[2]]??width),12,width);
}
// Cached rows never contain a source node. Their offsets are local to the
// paragraph or block. On demand each line binds its atoms to this revision.
class Line{
  constructor(part,row){
    this.part=part;
    this.row=row;
    this.width=row.width;
    this.height=row.height;
    this.ascent=row.ascent;
    this.origin=part.runs?part.bodyFrom:part.from;
    this.from=this.origin+(row.cells[0]?.from??0);
    this.to=this.origin+(row.cells.at(-1)?.to??0);
  }
  get cells(){
    return this.absolute??=this.row.cells.map(c=>{
      const cell={...c,from:c.from+this.origin,to:c.to+this.origin,x:this.x+c.x,y:this.base-c.ascent};
      if(c.kind)cell.atom=this.part.runs?.[c.runIndex]??this.part;
      return cell;
    });
  }
  get stops(){
    if(this.positions)return this.positions;
    const stops=[];
    for(const c of this.cells){
      if(stops.at(-1)?.pos===c.from)stops.at(-1).x=c.x;
      else stops.push({pos:c.from,x:c.x});
      stops.push({pos:c.to,x:c.x+c.width});
    }
    if(!stops.length)stops.push({pos:this.part.bodyFrom,x:this.x});
    return this.positions=stops;
  }
}
export class Compositor{
  constructor(metrics){
    this.metrics=metrics;
    this.cache=new Map();
  }
  layout(source,doc,nativeMeasure){
    const metrics=this.metrics,cache=new Map(),lines=[],frames=[],objects=[],rules=[],areas=[];
    let y=0,page=0,shaped=0,reused=0,equation=0;
    const preamble=source.slice(0,doc.from).replace(/%[^\r\n]*/g,'');
    const setting=/\\(?:usepackage\[|geometry\{)[^\]\}]*?\bmargin\s*=\s*(\d*\.?\d+)\s*(cm|mm|pt|in)/.exec(preamble);
    const left=nativeMeasure?.x??(setting?clamp(imageWidth(setting[1]+setting[2],W),42,200):94);
    const width=nativeMeasure?.width??W-2*left,top=Math.min(110,left*.84);
    y=top;
    const fit=h=>{
      if(y+h>page*PITCH+H-top&&y>page*PITCH+top+.1)y=++page*PITCH+top;
    };
    if(this.preamble!==preamble){
      this.sizes=namedFontSizes(preamble);
      this.preamble=preamble;
    }
    const sizes=this.sizes,fontSize=sizes.normalsize*pxPerPt;
    const mathClass=sizes.normalsize===10.95?11:sizes.normalsize;
    function atom(node,available,origin,runIndex,size=fontSize){
      let dim;
      if(node.type==='math'){
        const {width,height,ascent}=metrics.math(node,source.slice(node.bodyFrom,node.bodyTo),size,mathClass);
        dim={width,height,ascent};
      }else if(node.type==='rule'){
        dim={width:available,height:10,ascent:5};
      }else if(node.type==='image'){
        const loaded=metrics.image(node.path),ratio=loaded||.48;
        const w=Math.min(imageWidth(node.width,available),(H-2*top-12)/ratio);
        dim={width:w,height:w*ratio,ascent:w*ratio,imageVersion:metrics.imageVersion?.(node.path)??(loaded?1:0)};
      }else{
        const literal=source.slice(node.from,node.to);
        const code=/^\\begin\{verbatim\}[ \t]*\r?\n([\s\S]*?)\\end\{verbatim\}$/.exec(literal);
        if(code){
          const rows=code[1].replace(/\r?\n$/,'').split(/\r\n?|\n/);
          const height=Math.min(rows.length*18+16,H-2*top-8);
          return {text:'',kind:'raw',runIndex,from:node.from-origin,to:node.to-origin,kern:0,
            width:available,height,ascent:height,code:rows};
        }
        const label=literal.replace(/\s+/g,' ');
        const size=Math.min(available,metrics.raw(label)+14);
        dim={width:size,height:24,ascent:18,label};
      }
      return {...dim,text:'',kind:node.type,runIndex,from:node.from-origin,to:node.to-origin,kern:0};
    }
    const compose=(part,w,name='normalsize',bold=false)=>{
      const size=sizes[name]*pxPerPt,leading=sizes.baselines[name]*pxPerPt;
      // Measure live fields every pass, including cache hits. Only their
      // dimensions, relative ranges and indices can affect cached geometry.
      const runs=part.runs,objects=[],styles=[];
      const text=source.slice(part.bodyFrom,part.bodyTo);
      const chinese=/[^\x00-\x7F]/.test(text)&&(containsCjk(text)||/[\u3000-\u303f\uff01-\uff60]/.test(text));
      for(const [index,run] of runs.entries()){
        if(run.type!=='text')objects.push(atom(run,w,part.bodyFrom,index,size));
        if(run.marks?.length)styles.push([run.from-part.bodyFrom,run.to-part.bodyFrom,run.marks]);
      }
      const justify=part.type==='paragraph'&&!part.wrapper;
      const key=JSON.stringify([w,size,leading,bold,justify,chinese&&metrics.cjkStyle,text,styles,objects]);
      let shapedPart=cache.get(key)??this.cache.get(key);
      if(shapedPart)reused++;
      else{
        shaped++;
        const items=[];
        let index=0;
        for(const run of runs){
          if(run.type!=='text'){
            const item=objects[index++];
            item.kern=spacing(items.at(-1),item,size,metrics);
            items.push(item);
            continue;
          }
          const marks=run.marks??[];
          const style=marks.includes('mono')?5:marks.includes('sans')?4:marks.includes('smallcaps')?6:(bold||marks.includes('bold')?1:0)+(marks.includes('italic')?2:0);
          const explicit=marks.findLast(m=>m.startsWith('size:'));
          const baseSize=explicit?Number(explicit.slice(5))*pxPerPt:size;
          const script=marks.findLast(m=>m==='superscript'||m==='subscript');
          const textSize=script?baseSize*.7:baseSize;
          const shift=script==='superscript'?-baseSize*.42:script==='subscript'?baseSize*.22:0;
          const background=marks.findLast(m=>m.startsWith('background:'))?.slice(11);
          const color=marks.findLast(m=>m.startsWith('color:'))?.slice(6);
          const offset=i=>(run.offsets?.[i]??(run.from+i))-part.bodyFrom;
          for(const {segment:text,index} of segmenter.segment(run.text)){
            const glyph=metrics.glyph(text,textSize,style,chinese);
            const item={...glyph,shift,background,ascent:glyph.ascent-shift,from:offset(index),to:offset(index+text.length),
              ideograph:text.charCodeAt(0)>127&&isCjk(text),hard:text==='\n',color,strike:marks.includes('strike'),underline:marks.includes('underline')};
            item.kern=spacing(items.at(-1),item,size,metrics);
            items.push(item);
          }
        }
        shapedPart=breaks(items,w).map(([a,b])=>{
          // The declared baseline skip already includes leading. Extra
          // clearance is needed only for protruding objects.
          let pen=0,asc=leading*.73,desc=leading-asc;
          const cells=[];
          for(let i=a;i<b;i++){
            const item=items[i];
            if(i>a)pen+=item.kern;
            cells.push({...item,x:pen});
            pen+=item.width;
            if(item.kind||item.shift||item.size>size){
              asc=Math.max(asc,item.ascent+1);
              desc=Math.max(desc,item.height-item.ascent+1);
            }
          }
          if(justify&&b<items.length&&!items[b-1]?.hard&&w>pen){
            const flexible=cells.filter((c,i)=>i+1<cells.length&&
              (c.text===' '||c.ideograph&&cells[i+1].ideograph));
            const extra=(w-pen)/flexible.length;
            if(extra<size){
              let offset=0,k=0;
              for(const cell of cells){
                cell.x+=offset;
                if(cell===flexible[k]){cell.width+=extra;offset+=extra;k++;}
              }
              pen=w;
            }
          }
          return {cells,width:pen,ascent:asc,height:asc+desc,hasObject:cells.some(c=>c.kind)};
        });
      }
      cache.set(key,shapedPart);
      return shapedPart.map(row=>new Line(part,row));
    };
    function place(line,block,x,rowY,areaWidth){
      Object.assign(line,{block,x,y:rowY,base:rowY+line.ascent,areaWidth});
      if(line.row.hasObject)for(const cell of line.cells)if(cell.atom)objects.push(cell);
      lines.push(line);
    }
    for(const block of doc.blocks){
      const start=lines.length;
      if(block.type==='table'){
        const n=block.rows[0].length;
        // Ordinary l/c/r columns use the widest cell. If they exceed the
        // measure, wrap only the oversize columns within the remaining space.
        const natural=!block.stretch&&/^[lcr|\s]+$/.test(block.columns);
        const measured=natural?block.rows.map(row=>row.map(c=>compose(c,width-18))):null;
        const widths=Array(n).fill(width/n);
        if(measured){
          const requested=Array(n).fill(42);
          for(const row of measured)row.forEach((group,i)=>{
            for(const line of group)requested[i]=Math.max(requested[i],line.width+18);
          });
          let free=width;
          const sorted=requested.map((_,i)=>i).sort((a,b)=>requested[a]-requested[b]);
          sorted.forEach((i,k)=>{widths[i]=Math.min(requested[i],free/(n-k));free-=widths[i];});
        }
        const edges=[left],bars=[];
        widths.forEach((w,i)=>edges.push(edges[i]+w));
        for(let i=0;i<=n;i++){
          const start=i?block.columnRanges[i-1].to:block.columnFrom;
          bars[i]=source.slice(start,block.columnRanges[i]?.from??block.columnTo).includes('|');
        }
        for(const [j,row] of block.rows.entries()){
          const groups=row.map((c,i)=>{
            const group=measured?.[j][i];
            const available=Math.max(1,widths[i]-18);
            return group&&group.every(l=>l.width<=available+.1)?group:compose(c,available);
          });
          const heights=groups.map(group=>group.reduce((h,l)=>h+l.height,0));
          const rowHeight=4+Math.max(...heights);
          fit(rowHeight);
          row.forEach((part,i)=>{
            const cx=edges[i],colWidth=widths[i];
            areas.push({x:cx,y,width:colWidth,height:rowHeight,part});
            const align=block.align?.[i]??'l';
            let cy=y+2;
            for(const line of groups[i]){
              const space=colWidth-line.width;
              place(line,block,cx+(align==='r'?space-9:align==='c'?space/2:9),cy,colWidth);
              cy+=line.height;
            }
          });
          rules.push({edges,bars,y,height:rowHeight,top:block.rules[j],bottom:block.rules[j+1],
            from:block.from,to:block.to});
          y+=rowHeight;
        }
      }else if(['paragraph','heading','list'].includes(block.type)){
        const isList=block.type==='list';
        const size=block.type==='heading'?['huge','Large','large','normalsize','normalsize'][block.level]:'normalsize';
        for(const [i,part] of (isList?block.items:[block]).entries()){
          const inset=isList?36*(part.depth+1):block.wrapper==='quote'?30:0;
          const measure=width-inset-(block.wrapper==='quote'?inset:0);
          const group=compose(part,measure,size,block.type==='heading');
          if(block.type==='heading')fit(group[0].height+fontSize*2);
          for(const [j,line] of group.entries()){
            fit(line.height);
            if(!j&&isList)line.marker=listMarker(part);
            const shift=block.wrapper==='center'?.5:block.wrapper==='flushright'?1:0;
            place(line,block,left+inset+Math.max(0,measure-line.width)*shift,y,measure);
            y+=line.height;
          }
          if(isList)y+=3;
        }
      }else{
        const object=atom(block,width,block.from,0),height=object.height+4;
        const key=JSON.stringify(['block',fontSize,object,source.slice(block.from,block.to)]);
        let row=cache.get(key)??this.cache.get(key);
        if(row)reused++;
        else{
          shaped++;
          row={cells:[{...object,x:0}],height,ascent:object.ascent+2,width:object.width,hasObject:true};
        }
        cache.set(key,row);
        fit(height);
        const x=left+Math.max(0,(width-object.width)/2);
        const line=new Line(block,row);
        if(block.type==='math'&&source.startsWith('\\begin{equation}',block.from))
          line.number=++equation;
        place(line,block,x,y,width);
        y+=height;
      }
      if(block.caption){
        y+=5;
        for(const line of compose(block.caption,width)){
          fit(line.height);
          place(line,block,left+(width-line.width)/2,y,width);
          y+=line.height;
        }
      }
      const first=lines[start];
      if(first)frames.push({block,y:first.y,bottom:y,x:left,width,first});
      y+=block.type==='heading'?10:nativeMeasure&&block.type==='paragraph'?0:15;
    }
    this.cache=cache;
    return {lines,objects,frames,areas,rules,pages:page+1,shaped,reused,left,width,top,fontSize};
  }
}

export function hit(layout,x,y){
  const area=layout.areas.find(a=>y>=a.y&&y<a.y+a.height&&x>=a.x&&x<a.x+a.width);
  let best=null,distance=Infinity;
  for(const line of layout.lines){
    if(area&&line.part!==area.part)continue;
    const dy=Math.max(line.y-y,y-line.y-line.height,0);
    const dx=Math.max(line.x-x,x-line.x-line.width,0);
    const d=dy*10000+dx;
    if(d<distance){best=line;distance=d;}
    if(area&&d===0)break;
  }
  if(!best)return null;
  const cell=best.cells.findLast(c=>c.x<=x&&c.x+c.width>x);
  // Adjacent groups can share a visual edge but not a source offset.
  // Pick the edge owned by the glyph under the pointer.
  const stop=cell?best.stops.find(s=>s.pos===(x<cell.x+cell.width/2?cell.from:cell.to)):
    best.stops.reduce((a,b)=>Math.abs(a.x-x)<=Math.abs(b.x-x)?a:b);
  return {...stop,line:best,cell};
}
export function locate(layout,pos,affinity=1){
  let nearest=null,d=Infinity,closest=Infinity;
  for(const line of layout.lines)closest=Math.min(closest,Math.abs(line.from-pos),Math.abs(line.to-pos));
  for(const line of layout.lines){
    // A line with a range containing a macro may have no stop inside
    // that macro. Compare the actual distances before skipping neighbours.
    const gap=Math.max(line.from-pos,pos-line.to,0);
    if(gap>Math.min(closest,d))continue;
    for(const stop of line.stops){
      const distance=Math.abs(stop.pos-pos);
      if(distance<d||distance===0&&affinity>0){
        nearest={...stop,line};d=distance;
      }
      if(d===0&&affinity<0)return nearest;
    }
  }
  return nearest;
}
