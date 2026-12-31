import {containsCjk,isCjk,isOpening,isFullWidthPunctuation} from '../src/typesetting/cjk-characters.mjs';
import {punctuationBreakRules} from '../src/typesetting/cjk-punctuation.mjs';
import {columnModel} from '../latex/table-spans.mjs';
import {listMarker} from './lists.mjs';
import {paragraphPlan} from './paragraph-plan.mjs';
import {luaCjk} from '../src/typesetting/lua-jfm.mjs';
import {texDimension,paragraphParameters} from '../src/typesetting/paragraph-parameters.mjs';
import {namedFontSizes,typesetProfile} from '../latex/typeset-layout.mjs';

const pxPerPt=96/72.27;

// Only a provisional or genuinely empty line needs a predicted indent.
// Measured glyph origins always win. Reuse Lineae's class and CTeX policy.
let lastPreamble,lastProfile;
export function paragraphMetrics(source,doc){
  const preamble=source.slice(0,doc.from);
  if(preamble!==lastPreamble){
    const p=typesetProfile(preamble,undefined,'lualatex');
    const px=value=>parseFloat(value)*96/72||0;
    lastProfile={indent:px(p.paragraphIndent),first:p.indentFirst,leading:px(p.lineHeight)};
    lastPreamble=preamble;
  }
  return lastProfile;
}
export function paragraphInset(source,doc,index,metrics){
  const block=doc.blocks[index],previous=doc.blocks[index-1];
  if(block?.type!=='paragraph'||block.wrapper)return 0;
  const prefix=source.slice(previous?.to??doc.from,block.from).replace(/%[^\r\n]*/g,'');
  if(/\\noindent\b/.test(prefix))return 0;
  if(previous?.type==='heading'&&!metrics.first&&!/\\indent\b/.test(prefix))return 0;
  return metrics.indent;
}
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
export function breaks(items,width,firstIndent=0,measures){
  const n=items.length,cost=new Float64Array(n+1),prev=new Int32Array(n+1);
  const count=measures&&new Int32Array(n+1);
  const widest=measures?.reduce((w,r)=>Math.max(w,r?.width??0),width);
  for(let end=1;end<=n;end++){
    const penalty=penaltyAt(items[end-1],items[end]);
    cost[end]=Infinity;
    let used=0;
    for(let j=end-1;j>=0;j--){
      if(j<end-1&&items[j].hard)break;
      used+=items[j].width+(items[j].pad??0)+(j+1<end?items[j+1].kern:0);
      const measure=(measures?.[count[j]]?.width??width)-(j===0?firstIndent:0);
      if(used>measure+.1&&j!==end-1){
        if(measures&&used<=widest+.1)continue;
        break;
      }
      const gap=1-used/measure;
      const ragged=end===n||items[end-1].hard?0:gap*gap;
      const candidate=cost[j]+ragged+penalty+.006;
      if(candidate<cost[end]){cost[end]=candidate;prev[end]=j;if(count)count[end]=count[j]+1;}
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
// Simple text boxes can preview their declared dimensions while the
// authoritative scaled glyphs are still being prepared by LuaLaTeX.
function fitText(items,mark,size,scale){
  if(!items.length||items.some(c=>c.kind||c.hard))return;
  const [name,width,height]=mark.split(':');
  const target=texDimension(width,size/scale)*scale;
  const natural=items.reduce((w,c,i)=>w+c.width+(i?c.kern:0),0);
  if(!(target>0&&natural>0))return;
  if(name==='width'){
    const pad=Math.max(0,target-natural)/2;
    items[0].pad=pad;
    items.at(-1).width+=pad;
    return;
  }
  const x=target/natural;
  const ascent=Math.max(...items.map(c=>c.inkAscent??c.ascent));
  const y=height==='!'?x:texDimension(height,size/scale)*scale/ascent;
  if(!(y>0&&Number.isFinite(y)))return;
  for(const [i,c] of items.entries()){
    if(i)c.kern*=x;
    c.sx=x;c.sy=y;c.width*=x;c.height*=y;c.ascent*=y;
    if(c.size!=null)c.size*=y;
    if(c.inkDepth!=null)c.inkDepth*=y;
  }
}

function dimension(value,width,scale,em){
  const match=/^\s*(\d*\.?\d+)?\s*(\\(?:line|text|column)width|px)\s*$/.exec(value??'');
  const px=match?+(match[1]||1)*(match[2]==='px'?scale:width):texDimension(value,em)*scale;
  return px>0?px:0;
}
function tableGrid(source,block,compose,left,width,scale,fontSize){
  const n=block.align.length,pads=[],bars=[];
  // Share the editor's column model, including @{} and repeated rules.
  // X columns are specific to tabularx and still use Folio's flexible grid.
  const model=columnModel(block.columns);
  const tabcolsep=(texDimension(block.tabcolsep??'6pt',fontSize)??6*pxPerPt)*scale;
  for(let i=0;i<=n;i++){
    const boundary=model?.boundaries[i];
    if(boundary){
      bars.push(boundary.rules>0);
      pads.push(boundary.tabcolsep?tabcolsep:0);
    }else{
      const sep=source.slice(i?block.columnRanges[i-1].to:block.columnFrom,
        block.columnRanges[i]?.from??block.columnTo);
      bars.push(sep.includes('|'));
      pads.push(sep.includes('@{}')?0:tabcolsep);
    }
  }
  const prefix=source.slice(block.from,block.columnFrom-1);
  const centered=block.centered;
  const target=block.stretch&&/\\begin\s*\{tabularx\}\s*\{([^{}]*)\}\s*$/.exec(prefix);
  const limit=target?Math.min(width,dimension(target[1],width,scale,fontSize)||width):width;
  const specs=model?.specs??block.columnRanges.map(({from,to})=>{
    const raw=source.slice(from,to);
    return {width:raw==='X'?'':/^[pmb]\{([^{}]+)\}$/.exec(raw)?.[1]??null};
  });
  const columns=specs.map((spec,i)=>{
    const fixed=spec.width&&dimension(spec.width,width,scale,fontSize);
    return {natural:spec.width===null,requested:fixed>0?fixed+pads[i]+pads[i+1]:0};
  });
  const rows=block.rows.map(row=>{
    let index=0;
    return row.map(part=>{
      const start=index;
      index+=part.colspan??1;
      const end=index;
      const col=columns[start],padding=pads[start]+pads[end];
      let group;
      if(col.natural&&end===start+1){
        group=compose(part,Math.max(1,limit-padding));
        for(const line of group)col.requested=Math.max(col.requested,line.width+padding,1);
      }
      return {part,start,end,group};
    });
  });
  // Keep short intrinsic columns and literal widths. Divide the remaining
  // measure between X columns, wrapping overlong cells when necessary.
  let free=limit;
  const order=columns.filter(c=>c.requested).sort((a,b)=>a.requested-b.requested);
  const fits=columns.reduce((sum,c,i)=>sum+(c.requested||pads[i]+pads[i+1]+1),0)<=limit;
  order.forEach((col,i)=>{col.width=fits?col.requested:Math.min(col.requested,free/(n-i));free-=col.width;});
  const used=order.length===n?limit-free:limit;
  const edges=[left+(centered?(width-used)/2:0)];
  for(const col of columns)edges.push(edges.at(-1)+(col.width??free/(n-order.length)));
  return {rows,edges,bars,pads};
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
    this.from=this.origin+(row.cells[0]?.from??row.emptyAt??0);
    this.to=this.origin+(row.cells.at(-1)?.to??row.emptyAt??0);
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
    if(!stops.length)stops.push({pos:this.from,x:this.x});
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
      this.parameters=paragraphParameters(preamble);
      this.jfm=luaCjk.assess(preamble,luaCjk.family).metric;
      this.preamble=preamble;
    }
    const sizes=this.sizes,fontSize=sizes.normalsize*pxPerPt;
    const scale=nativeMeasure?.scale??1;
    const profile=paragraphMetrics(source,doc);
    const mathClass=sizes.normalsize===10.95?11:sizes.normalsize;
    function atom(node,available,origin,runIndex,size=fontSize){
      let dim;
      if(nativeMeasure?.boxes?.has(node)){
        const {width,height,ascent}=nativeMeasure.boxes.get(node);
        dim={width,height,ascent,nativeBox:true};
      }else if(node.type==='math'){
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
        dim={width:Math.min(available,size*2),height:size*1.3,ascent:size};
      }
      return {...dim,text:'',kind:node.type,runIndex,from:node.from-origin,to:node.to-origin,kern:0};
    }
    const compose=(part,w,name='normalsize',bold=false,indent=0)=>{
      const size=sizes[name]*pxPerPt*scale,leading=sizes.baselines[name]*pxPerPt*scale;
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
      const optimize=!!nativeMeasure&&justify;
      const jfm=optimize&&chinese&&metrics.cjkStyle==='song'&&this.jfm;
      const measures=optimize?nativeMeasure.measures?.get(part):undefined;
      const widthAt=i=>(measures?.[i]?.width??w)-(i?0:indent);
      const key=JSON.stringify([w,indent,size,leading,bold,justify,optimize&&this.parameters,jfm,measures,chinese&&metrics.cjkStyle,text,styles,objects]);
      let shapedPart=cache.get(key)??this.cache.get(key);
      if(shapedPart)reused++;
      else{
        shaped++;
        const items=[],boxes=new Map();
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
          const baseSize=explicit?Number(explicit.slice(5))*pxPerPt*scale:size;
          const script=marks.findLast(m=>m==='superscript'||m==='subscript');
          const textSize=script?baseSize*.7:baseSize;
          const length=value=>(texDimension(value,baseSize/scale)??0)*scale;
          const raise=marks.findLast(m=>m.startsWith('raise:'));
          const shift=(script==='superscript'?-baseSize*.42:script==='subscript'?baseSize*.22:0)-
            (raise?length(raise.slice(6)):0);
          const highlight=marks.findLast(m=>m.startsWith('highlight:'))?.slice(10);
          const background=highlight??marks.findLast(m=>m.startsWith('background:'))?.slice(11);
          const color=marks.findLast(m=>m.startsWith('color:'))?.slice(6);
          const offset=i=>(run.offsets?.[i]??(run.from+i))-part.bodyFrom;
          const scope=run.scopes?.findLast(s=>s.mark.startsWith('width:')||s.mark.startsWith('resize:'));
          const start=items.length;
          const segments=run.atomic?[{segment:run.text,index:0}]:segmenter.segment(run.text);
          for(const {segment:text,index} of segments){
            const tie=text==='\u00a0'&&source[offset(index)+part.bodyFrom]==='~';
            const glyph=metrics.glyph(tie?' ':text,textSize,style,chinese);
            const item={...glyph,shift,background,ascent:glyph.ascent-shift,from:offset(index),to:offset(index+text.length),
              ideograph:text.charCodeAt(0)>127&&isCjk(text),hard:text==='\n',color,strike:marks.includes('strike'),underline:marks.includes('underline')};
            if(run.glue){item.width=Math.max(0,length(run.glue));item.glue=true;}
            else if(tie){item.text=text;item.tie=true;}
            else if(text===' '&&/\s/.test(source[offset(index)+part.bodyFrom]))item.breakSpace=true;
            if(scope)item.fixed=true;
            if(marks.includes('box'))item.box=true;
            item.kern=spacing(items.at(-1),item,size,metrics);
            items.push(item);
          }
          if(scope)boxes.set(scope,{from:boxes.get(scope)?.from??start,to:items.length});
        }
        for(const [scope,{from,to}] of boxes)fitText(items.slice(from,to),scope.mark,size,scale);
        for(const [i,item] of items.entries()){
          if(!item.box)continue;
          if(!items[i-1]?.box){item.boxStart=true;item.pad=(item.pad??0)+3;}
          if(!items[i+1]?.box){item.boxEnd=true;item.width+=3;}
        }
        const plan=optimize&&paragraphPlan(items,widthAt,this.parameters,jfm);
        shapedPart=(plan||breaks(items,w,indent,measures)).map(([a,b,adjust],number)=>{
          const width=widthAt(number);
          // The declared baseline skip already includes leading. Extra
          // clearance is needed only for protruding objects.
          let pen=0,asc=leading*.73,desc=leading-asc;
          const cells=[];
          for(let i=a;i<b;i++){
            const item=items[i];
            if(i>a)pen+=adjust?adjust.kern(i):item.kern;
            if(item.pad)pen+=item.pad;
            const advance=adjust?adjust.advance(i):item.width;
            cells.push({...item,x:pen,width:advance,shiftX:adjust?adjust.shift(i):item.shiftX});
            pen+=advance;
            if(item.kind&&!item.nativeBox||item.shift||item.size>size){
              asc=Math.max(asc,item.ascent+1);
              desc=Math.max(desc,item.height-item.ascent+1);
            }
          }
          if(!adjust&&justify&&b<items.length&&!items[b-1]?.hard&&width>pen){
            const flexible=cells.filter((c,i)=>i+1<cells.length&&!c.glue&&
              (c.text===' '||c.ideograph&&cells[i+1].ideograph));
            const extra=(width-pen)/flexible.length;
            if(extra<size){
              let offset=0,k=0;
              for(const cell of cells){
                cell.x+=offset;
                if(cell===flexible[k]){cell.width+=extra;offset+=extra;k++;}
              }
              pen=width;
            }
          }
          return {cells,width:pen,ascent:asc,height:asc+desc,hasObject:cells.some(c=>c.kind)};
        });
        // A trailing hard break owns the next empty row as well. Without
        // that second stop, Enter in the last position moves the caret back.
        if(items.at(-1)?.hard)shapedPart.push({cells:[],width:0,ascent:leading*.73,
          height:leading,emptyAt:items.at(-1).to});
      }
      cache.set(key,shapedPart);
      return shapedPart.map(row=>new Line(part,row));
    };
    function place(line,block,x,rowY,areaWidth){
      Object.assign(line,{block,x,y:rowY,base:rowY+line.ascent,areaWidth});
      if(line.row.hasObject)for(const cell of line.cells)if(cell.atom)objects.push(cell);
      lines.push(line);
    }
    for(const [index,block] of doc.blocks.entries()){
      const start=lines.length;
      if(nativeMeasure?.field){
        // A caption, list item or heading keeps its native generated label.
        const part=nativeMeasure.field,heading=block.type==='heading';
        const size=heading?['huge','Large','large','normalsize','normalsize'][block.level]:'normalsize';
        for(const line of compose(part,width,size,heading)){
          fit(line.height);
          place(line,block,left,y,width);
          y+=line.height;
        }
      }else if(block.type==='table'){
        const {rows,edges,bars,pads}=tableGrid(source,block,compose,left,width,scale,fontSize);
        for(const [j,row] of rows.entries()){
          const groups=row.map(({part,group,start,end})=>{
            const available=Math.max(1,edges[end]-edges[start]-pads[start]-pads[end]);
            return group&&group.every(l=>l.width<=available+.1)?group:compose(part,available);
          });
          const gap=3*pxPerPt*scale;
          const heights=groups.map((group,i)=>group.reduce((h,l)=>h+l.height,0)+
            (row[i].part.stacked?(group.length-1)*gap:0));
          const anchors=groups.map((group,i)=>row[i].part.stacked?
            heights[i]-group.at(-1).height+group.at(-1).ascent:group[0].ascent);
          const baseline=Math.max(...anchors);
          const band=nativeMeasure?.bands?.[j];
          const advance=sizes.baselines.normalsize*pxPerPt*scale*(block.arraystretch??1);
          const offsetY=band?.ascent??Math.max(2+baseline,advance*.7);
          const rowHeight=band?band.height+Math.max(0,...groups.map((group,i)=>heights[i]-group[0].height)):
            offsetY+Math.max(advance*.3,2+Math.max(...heights.map((h,i)=>h-anchors[i])));
          fit(rowHeight);
          row.forEach(({part,start,end},i)=>{
            const cx=edges[start],colWidth=edges[end]-cx;
            areas.push({x:cx,y,width:colWidth,height:rowHeight,part});
            const align=part.cellAlign??block.align?.[start]??'l';
            const stackWidth=part.stacked?Math.max(...groups[i].map(l=>l.width)):0;
            let cy=y+offsetY-anchors[i];
            for(const line of groups[i]){
              const space=Math.max(0,colWidth-pads[start]-pads[end]-(stackWidth||line.width));
              const offset=stackWidth?(stackWidth-line.width)/2:0;
              place(line,block,cx+pads[start]+(align==='r'?space:align==='c'?space/2:0)+offset,cy,colWidth);
              cy+=line.height+(part.stacked?gap:0);
            }
          });
          const visible=row.length+1===edges.length?null:[0,...row.map(c=>c.end)];
          rules.push({edges:visible?visible.map(i=>edges[i]):edges,bars:visible?visible.map(i=>bars[i]):bars,
            y,height:rowHeight,top:block.rules[j],bottom:block.rules[j+1],
            from:block.from,to:block.to});
          y+=rowHeight;
        }
      }else if(['paragraph','heading','list'].includes(block.type)){
        const isList=block.type==='list';
        const size=block.type==='heading'?['huge','Large','large','normalsize','normalsize'][block.level]:'normalsize';
        for(const [i,part] of (isList?block.items:[block]).entries()){
          const inset=isList?36*(part.depth+1):block.wrapper==='quote'?30:0;
          const measure=width-inset-(block.wrapper==='quote'?inset:0);
          const firstIndent=nativeMeasure?.indents?.get(block)??paragraphInset(source,doc,index,profile)*scale;
          const indent=firstIndent<measure?firstIndent:0;
          const group=compose(part,measure,size,block.type==='heading',indent);
          if(block.type==='heading')fit(group[0].height+fontSize*2);
          for(const [j,line] of group.entries()){
            fit(line.height);
            if(!j&&isList)line.marker=listMarker(part);
            const shift=block.wrapper==='center'?.5:block.wrapper==='flushright'?1:0;
            const shape=nativeMeasure?.measures?.get(part)?.[j];
            place(line,block,(shape?.x??left)+inset+(j?0:indent)+Math.max(0,measure-line.width)*shift,y,shape?.width??measure);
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
      if(block.caption&&!nativeMeasure?.gridOnly&&!nativeMeasure?.field){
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
// A native page can contain unowned ink. Extend only the trailing side of
// a mapped prose line, never blank space alongside a table or a picture.
export function nativeHit(layout,x,y){
  const found=hit(layout,x,y);
  if(!layout.views||!found)return found;
  const {line}=found,view=layout.views[line.page-1];
  if(!view||x<view.left||x>view.left+view.width||
    y<line.y-3||y>line.y+line.height+3||x<line.x-12)return null;
  if(x<=line.x+line.width+12)return found;
  if(!line.part.runs||!['paragraph','list','heading'].includes(line.block.type)||
    layout.targets?.some(t=>y>=t.y-1&&y<=t.y+t.height+1&&x>=t.x&&x<=t.x+t.width))return null;
  return found;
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
