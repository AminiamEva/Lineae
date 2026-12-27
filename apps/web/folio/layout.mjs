// All positions are UTF-16 offsets in the original file. Only local shape
// data are cached. Ownership and page coordinates are assigned on each pass.
export const W=800, H=1100, GAP=24, PITCH=H+GAP;
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const cjk=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}，。！？：；、（）“”《》]/u;
const opening=/[（【《「『“‘(]$/, closing=/^[，。！？：；、）》】」』”’.,!;:?)]/;
const breakable=(a,b)=>!b||a.hard||(!opening.test(a.text)&&!closing.test(b.text)&&
  (a.atom||b.atom||/[\s\-–—/]/.test(a.text)||cjk.test(a.text)||cjk.test(b.text)));
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// Minimize raggedness across the paragraph. Only feasible preceding lines
// participate. An otherwise unbreakable token may break between clusters.
export function breaks(items,width){
  const n=items.length,cost=new Float64Array(n+1),prev=new Int32Array(n+1);
  for(let end=1;end<=n;end++){
    const penalty=breakable(items[end-1],items[end])?0:12;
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
// Cached rows use paragraph-local coordinates. Materialize absolute positions
// only for visible, hit-tested or edited lines. An object retains its own
// absolute range and is never reused across document revisions.
class Line{
  constructor(part,row){
    this.part=part;
    this.row=row;
    this.width=row.width;
    this.height=row.height;
    this.ascent=row.ascent;
    const first=row.cells[0],last=row.cells.at(-1);
    this.from=first?first.from+(first.atom?0:part.bodyFrom):part.bodyFrom;
    this.to=last?last.to+(last.atom?0:part.bodyFrom):part.bodyFrom;
  }
  get cells(){
    return this.absolute??=this.row.cells.map(c=>{
      const delta=c.atom?0:this.part.bodyFrom;
      return {...c,from:c.from+delta,to:c.to+delta,x:this.x+c.x,y:this.base-c.ascent};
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
  layout(source,doc){
    const metrics=this.metrics,cache=new Map(),lines=[],frames=[],objects=[],rules=[],areas=[];
    let y=0,page=0,shaped=0,reused=0;
    const preamble=source.slice(0,doc.from).replace(/%[^\r\n]*/g,'');
    const setting=/\\(?:usepackage\[|geometry\{)[^\]\}]*?\bmargin\s*=\s*(\d*\.?\d+)\s*(cm|mm|pt|in)/.exec(preamble);
    const left=setting?clamp(imageWidth(setting[1]+setting[2],W),42,200):94;
    const width=W-2*left,top=Math.min(110,left*.84);
    y=top;
    const fit=h=>{
      if(y+h>page*PITCH+H-top&&y>page*PITCH+top+.1)y=++page*PITCH+top;
    };
    const spread=clamp(+(preamble.match(/\\linespread\{(\d*\.?\d+)\}/)?.[1]??1),.8,3);
    const fontSize=+(preamble.match(/\\documentclass\[[^\]]*?\b(10|11|12)pt/)?.[1]||11)*1.64;
    function atom(node,available){
      const body=source.slice(node.bodyFrom,node.bodyTo);
      let dim;
      if(node.type==='math')dim=metrics.math(node,body);
      else if(node.type==='image'){
        const ratio=metrics.image(node.path)||.48;
        const w=Math.min(imageWidth(node.width,available),(H-2*top-12)/ratio);
        dim={width:w,height:w*ratio,ascent:w*ratio};
      }else{
        const label=source.slice(node.from,node.to).replace(/\s+/g,' ');
        const size=Math.min(available,metrics.raw(label)+14);
        dim={width:size,height:24,ascent:18,label};
      }
      return {...dim,text:'',atom:node,from:node.from,to:node.to,kern:0};
    }
    const compose=(part,w,size,bold=false)=>{
      const runs=part.runs||[],hasObject=runs.some(run=>run.type!=='text');
      const key=!hasObject&&JSON.stringify([w,size,spread,bold,source.slice(part.bodyFrom,part.bodyTo),
        runs.filter(r=>r.marks?.length).map(r=>[r.from-part.bodyFrom,r.to-part.bodyFrom,r.marks])]);
      let shapedPart=key&&this.cache.get(key);
      if(shapedPart)reused++;
      else{
        shaped++;
        const items=[];
        for(const run of runs){
          if(run.type!=='text'){items.push(atom(run,w));continue;}
          const marks=run.marks??[];
          const style=marks.includes('mono')?5:marks.includes('sans')?4:marks.includes('smallcaps')?6:(bold||marks.includes('bold')?1:0)+(marks.includes('italic')?2:0);
          const color=marks.findLast(m=>m.startsWith('color:'))?.slice(6);
          const offset=i=>(run.offsets?.[i]??(run.from+i))-part.bodyFrom;
          for(const {segment:text,index} of segmenter.segment(run.text)){
            const glyph=metrics.glyph(text,size,style);
            const last=items.at(-1);
            const kern=last&&!last.atom?metrics.pair(last,glyph):0;
            items.push({...glyph,from:offset(index),to:offset(index+text.length),kern,
              hard:text==='\n',color,strike:marks.includes('strike'),underline:marks.includes('underline')});
          }
        }
        shapedPart=breaks(items,w).map(([a,b])=>{
          let pen=0,asc=size*.96*spread,desc=size*.49*spread;
          const cells=[];
          for(let i=a;i<b;i++){
            const item=items[i];
            if(i>a)pen+=item.kern;
            cells.push({...item,x:pen});
            pen+=item.width;
            asc=Math.max(asc,item.ascent+1);
            desc=Math.max(desc,item.height-item.ascent+2);
          }
          return {cells,width:pen,ascent:asc,height:asc+desc,hasObject};
        });
      }
      if(key)cache.set(key,shapedPart);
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
        const measured=natural?block.rows.map(row=>row.map(c=>compose(c,width-18,fontSize))):null;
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
            return group&&group.every(l=>l.width<=available+.1)?group:compose(c,available,fontSize);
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
        const isList=block.type==='list',inset=isList?36:0;
        const size=block.type==='heading'?([34,30,24,21][block.level]??24)*fontSize/18.04:fontSize;
        for(const [i,part] of (isList?block.items:[block]).entries()){
          const group=compose(part,width-inset,size,block.type==='heading');
          if(block.type==='heading')fit(group[0].height+fontSize*2);
          for(const [j,line] of group.entries()){
            fit(line.height);
            if(!j&&isList)line.marker=block.ordered?(i+1)+'.':'•';
            place(line,block,left+inset,y,width-inset);
            y+=line.height;
          }
          if(isList)y+=3;
        }
      }else{
        const object=atom(block,width),height=object.height+4;
        fit(height);
        const x=left+Math.max(0,(width-object.width)/2);
        place(new Line(block,{cells:[{...object,x:0}],height,ascent:object.ascent+2,width:object.width,hasObject:true}),block,x,y,width);
        y+=height;
      }
      if(block.caption){
        y+=5;
        for(const line of compose(block.caption,width,15)){
          fit(line.height);
          place(line,block,left+(width-line.width)/2,y,width);
          y+=line.height;
        }
      }
      const first=lines[start];
      if(first)frames.push({block,y:first.y,bottom:y,x:left,width,first});
      y+=block.type==='heading'?10:15;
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
