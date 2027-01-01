import {codeRange} from './code-body.mjs';
import {containsCjk,isCjk,isOpening,isFullWidthPunctuation} from '../src/typesetting/cjk-characters.mjs';
import {punctuationBreakRules} from '../src/typesetting/cjk-punctuation.mjs';
import {luaCjk} from '../src/typesetting/lua-jfm.mjs';
import {draftPageSettings} from './settings.mjs';
import {listMarker} from './lists.mjs';
import {texDimension} from '../src/typesetting/paragraph-parameters.mjs';
import {blockSizeName} from './font-sizes.mjs';
import {namedFontSizes,typesetProfile} from '../latex/typeset-layout.mjs';
import {staticCommands} from '../latex/source-structure.mjs';

const pxPerPt=96/72.27;

// Only a provisional or genuinely empty line needs a predicted indent.
// Measured glyph origins always win. Reuse Lineae's class and CTeX policy.
let lastPreamble,lastProfile;
export function paragraphMetrics(source,doc){
  const preamble=source.slice(0,doc.from);
  if(preamble!==lastPreamble){
    const p=typesetProfile(preamble,undefined,'lualatex');
    const px=value=>parseFloat(value)*96/72||0;
    lastProfile={indent:px(p.paragraphIndent),first:p.indentFirst,leading:px(p.lineHeight),
      parskipPx:p.parskipPx,page:p.pageLayout};
    lastPreamble=preamble;
  }
  return lastProfile;
}
export function paragraphInset(source,doc,index,metrics){
  const block=doc.blocks[index],previous=doc.blocks[index-1];
  if(block?.type!=='paragraph'||block.wrapper||block.paragraphAttrs?.align||block.paragraphAttrs?.border||block.paragraphAttrs?.shading)return 0;
  // A local draft can start midway through the document. Scanning back to
  // doc.from would borrow the indent command of an unrelated paragraph.
  if(block.indentation?.name==='noindent')return 0;
  if(previous?.type==='heading'&&!metrics.first&&block.indentation?.name!=='indent')return 0;
  return metrics.indent;
}
// All positions are UTF-16 offsets in the original file. A placed line can
// be shared only with the same immutable source owner and page geometry.
export const W=800, H=1100, GAP=24, PITCH=H+GAP;
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
// Classify punctuation once at each candidate boundary. Break a long Latin
// word before orphaning a closing mark or splitting an ellipsis / dash pair.
function penaltyAt(a,b){
  if(!b||a.hard)return 0;
  if(b.writeMark)return 10000;
  if(a.insideBox)return 10000;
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
function spacing(left,right,size,metrics,jfm){
  if(!left)return 0;
  // Only the measured bearing after punctuation can contract. Do not
  // change the glyph, the formula box or the source range.
  if(jfm&&(left.after||left.kind==='math'||right.kind==='math')){
    const key=c=>c.kind==='math'?'$x$':c.text;
    const glue=luaCjk.boundary(jfm,key(left),key(right),size);
    if(glue&&left.after&&!isFullWidthPunctuation(right.text))
      left.shrink=Math.min(left.after,glue.shrink);
    if(glue&&(left.ideograph||right.ideograph)&&(left.kind==='math'||right.kind==='math'))
      return glue.width;
  }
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
  return left.kind||right.kind||left.size!==right.size||left.shift!==right.shift?0:metrics.pair(left,right);
}
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// Minimize raggedness across the paragraph. Only feasible preceding lines
// participate. An otherwise unbreakable token may break between clusters.
export function breaks(items,width,firstIndent=0){
  const n=items.length,cost=new Float64Array(n+1),prev=new Int32Array(n+1);
  for(let end=1;end<=n;end++){
    const penalty=penaltyAt(items[end-1],items[end]);
    cost[end]=Infinity;
    // A soft wrap consumes ordinary interword glue. Keep its source stops
    // on the row, but never charge its advance when choosing a break.
    let used=end<n&&items[end-1].breakSpace?-items[end-1].width:0,shrink=0;
    for(let j=end-1;j>=0;j--){
      if(j<end-1&&items[j].hard)break;
      used+=items[j].width+(items[j].pad??0)+(j+1<end?items[j+1].kern:0);
      if(j+1<end)shrink+=items[j].shrink??0;
      const measure=j===0?width-firstIndent:width;
      if(used-shrink>measure+.1&&j!==end-1)break;
      const gap=1-used/measure;
      const ragged=end===n||items[end-1].hard?0:gap*gap;
      const candidate=cost[j]+ragged+penalty+.006;
      if(candidate<cost[end]){cost[end]=candidate;prev[end]=j;}
    }
  }
  const plan=[];
  for(let i=n;i;i=prev[i])plan.push([prev[i],i]);
  return plan.length?plan.reverse():[[0,0]];
}
function dimension(value,width,scale,em){
  const match=/^\s*(\d*\.?\d+)?\s*(\\(?:line|text|column)width|px)\s*$/.exec(value??'');
  const px=match?+(match[1]||1)*(match[2]==='px'?scale:width):texDimension(value,em)*scale;
  return px>0?px:0;
}
export function imageWidth(value,width,scale=1,em=16){
  return Math.min(dimension(value,width,scale,em)||width*.65,width);
}
// Simple text boxes can preview their declared dimensions while the
// authoritative scaled glyphs are still being prepared by LuaLaTeX.
function fitText(items,scope,size,scale){
  const [name,width,height]=scope.mark.split(':');
  if(!items.length||items.some(c=>c.hard||c.kind&&name!=='raise'))return;
  for(const [i,item] of items.entries()){
    if(i+1<items.length)item.insideBox=true;
    item.breakSpace=false;
    if(item.shrink)item.shrink=0;
  }
  if(name==='box'||scope.styles?.includes('box')){
    const border=3.4*pxPerPt*scale; // default fboxsep + fboxrule
    for(const item of items)item.box=true;
    items[0].boxStart=true;items[0].pad=(items[0].pad??0)+border;
    items.at(-1).boxEnd=true;items.at(-1).width+=border;
    if(name==='box')return;
  }
  const px=value=>texDimension(value,size/scale)*scale;
  const target=px(width);
  if(name==='raise'){
    for(const c of items){
      c.shift=(c.shift??0)-target;c.ascent+=target;
      if(scope.height)c.boxAscent=px(scope.height);
      else if(c.boxAscent!=null)c.boxAscent+=target;
      if(scope.depth)c.boxDepth=px(scope.depth);
      else if(c.boxDepth!=null)c.boxDepth-=target;
    }
    return;
  }
  const natural=items.reduce((w,c,i)=>w+c.width+(c.pad??0)+(i?c.kern:0),0);
  if(!(natural>0))return;
  if(name==='width'){
    const extra=Math.max(0,target-natural);
    if(scope.align==='s'){
      const spaces=items.filter(c=>c.text===' '&&!c.glue);
      if(spaces.length){
        for(const c of spaces)c.width+=extra/spaces.length;
        return;
      }
    }
    const pad=scope.align==='r'?extra:scope.align==='c'?extra/2:0;
    items[0].pad=(items[0].pad??0)+pad;
    items.at(-1).width+=extra-pad;
    return;
  }
  const ascent=items.reduce((h,c)=>Math.max(h,c.boxAscent??(c.inkAscent!=null?c.inkAscent-c.shift:c.ascent)),0);
  const depth=scope.starred?items.reduce((d,c)=>Math.max(d,c.boxDepth??(c.inkDepth!=null?c.inkDepth+c.shift:c.height-c.ascent)),0):0;
  const y=height==='!'?target/natural:px(height)/(ascent+depth);
  const x=width==='!'?y:target/natural;
  if(!(x>0&&y>0&&Number.isFinite(x+y)))return;
  for(const [i,c] of items.entries()){
    if(i)c.kern*=x;
    c.sx=(c.sx??1)*x;c.sy=(c.sy??1)*y;
    c.width*=x;c.height*=y;c.ascent*=y;c.shift*=y;
    if(c.pad)c.pad*=x;
    if(c.boxAscent!=null)c.boxAscent*=y;
    if(c.boxDepth!=null)c.boxDepth*=y;
    if(c.size!=null)c.size*=y;
    if(c.inkAscent!=null)c.inkAscent*=y;
    if(c.inkDepth!=null)c.inkDepth*=y;
  }
}

// Work in logical columns. A spanning title is one editable cell, but it
// uses the same outer edges as the separate cells in the following row.
function tableGrid(source,block,compose,left,width,scale,fontSize){
  const n=block.columnRanges.length,pads=[],bars=[];
  for(let i=0;i<=n;i++){
    const start=i?block.columnRanges[i-1].to:block.columnFrom;
    const sep=source.slice(start,block.columnRanges[i]?.from??block.columnTo);
    bars.push(sep.includes('|'));
    pads.push(sep.includes('@{}')?0:6*pxPerPt*scale);
  }
  const prefix=source.slice(block.from,block.columnFrom-1);
  const centered=/^\\begin\{center\}/.test(prefix)||
    [...staticCommands(prefix.replace(/^\\begin\{table\*?\}/,''))].some(t=>t.value==='\\centering');
  const target=block.stretch&&/\\begin\s*\{tabularx\}\s*\{([^{}]*)\}\s*$/.exec(prefix);
  const limit=target?Math.min(width,dimension(target[1],width,scale,fontSize)||width):width;
  const columns=block.columnRanges.map(({from,to},i)=>{
    const col=source.slice(from,to).replace(/^>\{[^{}]*\}\s*/,'');
    const dim=/^[pmb]\{([^{}]+)\}$/.exec(col);
    const fixed=dim&&dimension(dim[1],width,scale,fontSize);
    return {natural:/^[lcr]$/.test(col),requested:fixed>0?fixed+pads[i]+pads[i+1]:0};
  });
  const rows=block.rows.map(row=>{
    let index=0;
    return row.map(part=>{
      const start=index;
      index+=part.columns??1;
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
  bind(c){
    const cell={...c,from:c.from+this.origin,to:c.to+this.origin,x:this.x+c.x,y:this.base-c.ascent};
    if(c.kind)cell.atom=this.part.runs?.[c.runIndex]??this.part;
    return cell;
  }
  get cells(){
    let i=0;
    return this.absolute??=this.row.cells.map(c=>c.kind?this.atoms[i++]:this.bind(c));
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
  layout(source,doc,nativeMeasure,continuedTables=true){
    const metrics=this.metrics,cache=new Map(),lines=[],frames=[],objects=[],rules=[],areas=[];
    let tableHeads;
    let y=0,page=0,shaped=0,reused=0,equation=0;
    const preamble=source.slice(0,doc.from);
    const profile=paragraphMetrics(source,doc);
    if(this.preamble!==preamble){
      const {text,margin,layout}=draftPageSettings(preamble);
      this.left=margin?clamp(imageWidth(margin[1]+margin[2],W),42,200):94;
      // The temporary sheet has a fixed size. Preserve explicit physical
      // margins on each side only for a verified single-column geometry.
      const p=profile.page;
      this.body=null;
      if(layout.length&&p.authoritative&&!p.twoside&&!p.twocolumn){
        const left=p.leftMargin*pxPerPt,right=p.rightMargin*pxPerPt;
        const top=p.topMargin*pxPerPt,bottom=H-(p.paperHeight-p.topMargin-p.textHeight)*pxPerPt;
        if(left>=0&&right>=0&&left+right<W&&top>=0&&top<bottom&&bottom<=H)
          this.body={x:left,width:W-left-right,bodyTop:top,bodyBottom:bottom};
      }
      this.sizes=namedFontSizes(text);
      this.jfm=luaCjk.assess(text,luaCjk.family).metric;
      this.preamble=preamble;
    }
    const body=nativeMeasure??this.body;
    const left=body?.x??this.left;
    const width=body?.width??W-2*left,top=body?.bodyTop??Math.min(110,left*.84);
    const bottom=body?.bodyBottom??H-top;
    y=top;
    const fit=(h,line)=>{
      const remaining=page*PITCH+bottom-y;
      if(h<=remaining||y<=page*PITCH+top+.1)return;
      // The baseline skip includes leading below the last glyph. It need
      // not fit below a verified TeX baseline at the bottom of the sheet.
      if(line&&nativeMeasure?.bodyBottom!=null&&line.ascent<=remaining&&
        line.row.cells.every(c=>line.ascent+(c.inkDepth!=null?c.inkDepth+(c.shift||0):c.height-c.ascent)<=remaining))return;
      y=++page*PITCH+top;
    };
    const sizes=doc.inherited?.sizes??this.sizes,fontSize=sizes.normalsize*pxPerPt;
    const scale=nativeMeasure?.scale??1;
    // A previous draft is valid for one pass only. Native probes have their
    // own scale, measure and indents and cannot lend placements to a draft.
    const draft=nativeMeasure?null:{profile,sizes,cjk:metrics.cjkStyle,paragraphs:[]};
    const prior=draft&&this.draft?.profile===profile&&this.draft.sizes===sizes&&this.draft.cjk===draft.cjk?
      this.draft.paragraphs:null;
    const mathClass=sizes.normalsize===10.95?11:sizes.normalsize;
    function atom(node,available,origin,runIndex,size=fontSize){
      let dim;
      if(node.writeMark){
        dim={writeMark:true,width:0,height:size*.7,ascent:size*.7};
      }else if(node.type==='math'){
        const {width,height,ascent}=metrics.math(node,source.slice(node.bodyFrom,node.bodyTo),size,mathClass);
        dim={width,height,ascent};
      }else if(node.type==='rule'){
        dim={width:available,height:10,ascent:5};
      }else if(node.type==='image'){
        const loaded=metrics.image(node.path),ratio=loaded||.48;
        const w=Math.min(imageWidth(node.width,available,scale,size/scale),Math.max(1,bottom-top-12)/ratio);
        dim={width:w,height:w*ratio,ascent:w*ratio,imageVersion:metrics.imageVersion?.(node.path)??(loaded?1:0)};
      }else{
        const code=codeRange(source,doc,node);
        if(code){
          const rows=source.slice(code.from,code.to).split(/\r\n?|\n/);
          const height=Math.min(rows.length*18+16,H-2*top-8);
          return {text:'',kind:'raw',runIndex,from:node.from-origin,to:node.to-origin,kern:0,
            width:available,height,ascent:height,code:rows};
        }
        dim={width:Math.min(available,size*2),height:size*1.3,ascent:size};
      }
      return {...dim,text:'',kind:node.type,runIndex,from:node.from-origin,to:node.to-origin,kern:0};
    }
    const compose=(part,w,name='normalsize',bold=false,indent=0,record)=>{
      const size=sizes[name]*pxPerPt*scale;
      const spread=part.paragraphAttrs?.lineSpacing;
      const leading=sizes.baselines[name]*pxPerPt*scale*(spread>0&&spread<=4?spread:1);
      // Measure live fields every pass, including cache hits. Only their
      // dimensions, relative ranges and indices can affect cached geometry.
      const runs=part.runs,objects=[],styles=[];
      const text=source.slice(part.bodyFrom,part.bodyTo);
      const chinese=/[^\x00-\x7F]/.test(text)&&(containsCjk(text)||/[\u3000-\u303f\uff01-\uff60]/.test(text));
      for(const [index,run] of runs.entries()){
        if(run.type!=='text')objects.push(atom(run,w,part.bodyFrom,index,size));
        if(run.marks?.length)styles.push([run.from-part.bodyFrom,run.to-part.bodyFrom,run.marks]);
      }
      const justify=part.type==='paragraph'&&!part.wrapper&&(!part.paragraphAttrs?.align||part.paragraphAttrs.align==='justify');
      const jfm=justify&&chinese&&metrics.cjkStyle==='song'&&this.jfm;
      const key=JSON.stringify([w,indent,size,leading,bold,justify,chinese&&metrics.cjkStyle,jfm,text,styles,objects]);
      let shapedPart=cache.get(key)??this.cache.get(key);
      if(shapedPart)reused++;
      else{
        shaped++;
        const items=[],boxes=new Map();
        function collectBoxes(run,start){
          if(!run.scopes)return;
          for(const scope of run.scopes){
            if(/^(?:box$|(?:width|resize|raise):)/.test(scope.mark))
              boxes.set(scope,{from:boxes.get(scope)?.from??start,to:items.length});
          }
        }
        let index=0;
        for(const run of runs){
          const start=items.length;
          if(run.type!=='text'){
            const item=objects[index++];
            item.kern=spacing(items.at(-1),item,size,metrics,jfm);
            items.push(item);
            collectBoxes(run,start);
            continue;
          }
          const marks=run.marks??[];
          const style=marks.includes('mono')?5:marks.includes('sans')?4:marks.includes('smallcaps')?6:(bold||marks.includes('bold')?1:0)+(marks.includes('italic')?2:0);
          const explicit=marks.findLast(m=>m.startsWith('size:'));
          const baseSize=explicit?Number(explicit.slice(5))*pxPerPt*scale:size;
          const script=marks.findLast(m=>m==='superscript'||m==='subscript');
          const textSize=script?baseSize*.7:baseSize;
          const length=value=>(texDimension(value,baseSize/scale)??0)*scale;
          const shift=script==='superscript'?-baseSize*.42:script==='subscript'?baseSize*.22:0;
          const background=marks.findLast(m=>m.startsWith('background:'))?.slice(11);
          const color=marks.findLast(m=>m.startsWith('color:'))?.slice(6);
          const offset=i=>(run.offsets?.[i]??(run.from+i))-part.bodyFrom;
          const segments=run.atomic?[{segment:run.text,index:0}]:segmenter.segment(run.text);
          for(const {segment:text,index} of segments){
            const glyph=metrics.glyph(text,textSize,style,chinese);
            const item={...glyph,shift,background,ascent:glyph.ascent-shift,from:offset(index),to:offset(index+text.length),
              ideograph:text.charCodeAt(0)>127&&isCjk(text),hard:text==='\n',color,strike:marks.includes('strike'),underline:marks.includes('underline')};
            if(run.glue){item.width=Math.max(0,length(run.glue));item.glue=true;}
            else if(text===' '&&/\s/.test(source[run.from]))item.breakSpace=true;
            item.kern=spacing(items.at(-1),item,size,metrics,jfm);
            items.push(item);
          }
          collectBoxes(run,start);
        }
        // Source scopes are encountered outermost first. Fit inner groups
        // before measuring their parent, including marks across text runs.
        for(const [scope,{from,to}] of [...boxes].reverse()){
          if(items[from]?.kern<0)items[from].kern=0;
          if(items[to]?.kern<0)items[to].kern=0;
          fitText(items.slice(from,to),scope,size,scale);
        }
        shapedPart=breaks(items,w,indent).map(([a,b])=>{
          const width=w-(a===0?indent:0);
          // The declared baseline skip already includes leading. Extra
          // clearance is needed only for protruding objects.
          let pen=0,asc=leading*.73,desc=leading-asc;
          const cells=[];
          for(let i=a;i<b;i++){
            const item=items[i];
            if(i>a)pen+=item.kern;
            if(item.pad)pen+=item.pad;
            const advance=i===b-1&&b<items.length&&item.breakSpace?0:item.width;
            cells.push({...item,x:pen,width:advance});
            pen+=advance;
            if(item.kind||item.shift||item.size>size||item.boxAscent!=null){
              // MathLive already measures the full field, including its
              // struts. Only a protruding box can increase baseline skip.
              const clearance=item.kind==='math'?0:1;
              asc=Math.max(asc,item.boxAscent??item.ascent+clearance);
              desc=Math.max(desc,item.boxDepth??item.height-item.ascent+clearance);
            }
          }
          if(jfm&&pen>width){
            let capacity=0;
            for(let i=a;i<b-1;i++)capacity+=items[i].shrink??0;
            const fraction=capacity?Math.min(1,(pen-width)/capacity):0;
            let offset=0;
            for(const cell of cells){
              cell.x-=offset;
              if(cell.shrink&&cell!==cells.at(-1)){
                cell.width-=cell.shrink*fraction;
                offset+=cell.shrink*fraction;
              }
            }
            pen-=offset;
          }else if(justify&&b<items.length&&!items[b-1]?.hard&&width>pen){
            const flexible=cells.filter((c,i)=>i+1<cells.length&&!c.glue&&!c.insideBox&&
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
      if(record){record.key=key;record.rows=shapedPart;}
      return shapedPart.map(row=>new Line(part,row));
    };
    function place(line,block,x,rowY,areaWidth){
      Object.assign(line,{block,x,y:rowY,base:rowY+line.ascent,areaWidth});
      // Binding live fields must not allocate the surrounding text cells on
      // every off-screen row. Painting and hit-testing share the same atoms.
      if(line.row.hasObject){
        const atoms=line.row.atoms??=line.row.cells.filter(c=>c.kind);
        line.atoms=atoms.map(c=>line.bind(c));
        for(const cell of line.atoms)objects.push(cell);
      }
      lines.push(line);
    }
    for(const [index,block] of doc.blocks.entries()){
      const start=lines.length;
      if(index){
        // Only directives between two known blocks belong to this pass.
        const gap=source.slice(doc.blocks[index-1].to,block.from);
        if(/\\(?:newpage|clearpage|(?:small|med|big)skip)\b/.test(gap)){
          for(const {value} of staticCommands(gap)){
            if(value==='\\newpage'||value==='\\clearpage'){
              if(y>page*PITCH+top)y=++page*PITCH+top;
            }else if(y>page*PITCH+top){
              y+=({'\\smallskip':3,'\\medskip':6,'\\bigskip':12}[value]??0)*pxPerPt*scale;
            }
          }
        }
      }
      const caption=block.caption&&compose(block.caption,width);
      const above=caption&&block.caption.from<block.bodyFrom;
      const captionHeight=caption?caption.reduce((sum,l)=>sum+l.height,5):0;
      function placeCaption(){
        if(!above)y+=5;
        for(const line of caption){
          fit(line.height);
          place(line,block,left+(width-line.width)/2,y,width);
          y+=line.height;
        }
        if(above)y+=5;
      }
      if(block.pictures){
        const part={bodyFrom:block.from,bodyTo:block.to,runs:block.pictures};
        for(const line of compose(part,width)){
          fit(line.height);
          place(line,block,left+Math.max(0,width-line.width)/2,y,width);
          y+=line.height;
        }
      }else if(block.type==='table'){
        const {rows,edges,bars,pads}=tableGrid(source,block,compose,left,width,scale,fontSize);
        let header;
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
          const rowHeight=4+baseline+Math.max(...heights.map((h,i)=>h-anchors[i]));
          const priorPage=page,required=rowHeight+((above?j===0:j===block.rows.length-1)?captionHeight:0);
          fit(required);
          if(header&&page!==priorPage&&header.height+required<=bottom-top){
            // One first row, painted at another origin. No cloned cells,
            // formula fields, selection stops or entries in the hit index.
            (tableHeads??=new Map()).set(page,{...header,top:y});
            rules.push({edges,bars,y,height:header.height,top:block.rules[0],bottom:block.rules[1]});
            y+=header.height;
          }
          if(above&&!j)placeCaption();
          const first=lines.length;
          row.forEach(({part,start,end},i)=>{
            if(part.covered)return;
            const cx=edges[start],colWidth=edges[end]-cx;
            areas.push({x:cx,y,width:colWidth,height:rowHeight,part,block,
              columnBox:{width:colWidth,content:colWidth-pads[start]-pads[end],scale,available:width}});
            const align=block.align?.[start]??'l';
            const stackWidth=part.stacked?Math.max(...groups[i].map(l=>l.width)):0;
            let cy=y+2+baseline-anchors[i];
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
          if(!j&&continuedTables&&!nativeMeasure&&!block.fixedGrid&&!block.hasCline&&!visible&&rows.length>1){
            const ink=lines.slice(first);
            if(ink.some(l=>l.row.cells.length)&&!ink.some(l=>l.row.hasObject))
              header={origin:y,height:rowHeight,lines:ink,left:edges[0],right:edges.at(-1)};
          }
          y+=rowHeight;
        }
      }else if(['paragraph','heading','list'].includes(block.type)){
        const isList=block.type==='list';
        const size=blockSizeName(block);
        for(const [i,part] of (isList?block.items:[block]).entries()){
          const attrs=part.paragraphAttrs;
          if(attrs?.spaceBefore)y+=texDimension(attrs.spaceBefore)*scale;
          const inset=isList?36*(part.depth+1):block.wrapper==='quote'?30:0;
          const measure=width-inset-(block.wrapper==='quote'?inset:0);
          const firstIndent=nativeMeasure?.indents?.get(block)??paragraphInset(source,doc,index,profile)*scale;
          const indent=firstIndent<measure?firstIndent:0;
          // Plain text has no independently changing field or asset. Its
          // exact body and indent suffice while the preamble is unchanged.
          let group,record;
          if(draft&&block.type==='paragraph'&&!block.wrapper&&!block.caption&&!attrs&&
            part.runs.every(r=>r.type==='text'&&!r.marks?.length)){
            const old=prior?.[index],text=source.slice(part.bodyFrom,part.bodyTo);
            if(old?.indent===indent&&old.text===text){
              cache.set(old.key,old.rows);reused++;
              if(old.part===part&&old.startPage===page&&old.y===y){
                draft.paragraphs[index]=old;
                for(const line of old.group)lines.push(line);
                page=old.page;y=old.bottom;
                continue;
              }
              group=old.rows.map(row=>new Line(part,row));
            }
            record=draft.paragraphs[index]={text,indent,part,y,startPage:page,key:old?.key,rows:old?.rows};
          }
          group??=compose(part,measure,size,block.type==='heading',indent,record);
          // Fit the first new row against the actual remaining space on
          // the last TeX page. Subsequent pages start at the body inset.
          if(!lines.length&&nativeMeasure?.firstBaseline!=null)
            y=nativeMeasure.firstBaseline-group[0].ascent;
          if(block.type==='heading')fit(group[0].height+fontSize*2);
          for(const [j,line] of group.entries()){
            fit(line.height,line);
            if(!j&&isList)line.marker=listMarker(part);
            const shift=block.wrapper==='center'||attrs?.align==='center'?.5:block.wrapper==='flushright'||attrs?.align==='right'?1:0;
            place(line,block,left+inset+(j?0:indent)+Math.max(0,measure-line.width)*shift,y,measure);
            if(attrs?.border||attrs?.shading)line.decoration={x:left,width:measure,first:j===0,last:j===group.length-1};
            y+=line.height;
          }
          if(attrs?.spaceAfter)y+=texDimension(attrs.spaceAfter)*scale;
          if(isList)y+=3;
          if(record){record.group=group;record.bottom=y;record.page=page;}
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
        fit(height+captionHeight);
        if(above)placeCaption();
        const x=left+Math.max(0,(width-object.width)/2);
        const line=new Line(block,row);
        if(block.type==='math'&&source.startsWith('\\begin{equation}',block.from))
          line.number=++equation;
        place(line,block,x,y,width);
        y+=height;
      }
      if(caption&&!above)placeCaption();
      const first=lines[start];
      if(first)frames.push({block,y:first.y,bottom:y,x:left,width,first});
      const next=doc.blocks[index+1];
      if(block.type==='paragraph'&&!block.wrapper&&next?.type==='paragraph'&&!next.wrapper)
        y+=profile.parskipPx*scale;
      else y+=block.type==='heading'?10:nativeMeasure&&block.type==='paragraph'?0:15;
    }
    this.cache=cache;
    this.draft=draft;
    return {lines,objects,frames,areas,rules,tableHeads,pages:page+1,shaped,reused,left,width,top,bottom,fontSize};
  }
}

export function hit(layout,x,y){
  const head=layout.tableHeads?.get(Math.floor(y/PITCH));
  if(head&&y>=head.top&&y<head.top+head.height&&x>=head.left&&x<head.right)return null;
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
  const cell=(best.atoms??(best.hasObject?best.cells:null))?.find(c=>{
    if(!c.atom?.writeMark)return false;
    const size=writeMarkSize(c);
    return Math.abs(x-c.x)<=size/2&&y>=c.y&&y<=c.y+size;
  })??best.cells.findLast(c=>c.x<=x&&c.x+c.width>x);
  // Adjacent groups can share a visual edge but not a source offset.
  // Pick the edge owned by the glyph under the pointer.
  const stop=cell?best.stops.find(s=>s.pos===(x<cell.x+cell.width/2?cell.from:cell.to)):
    best.stops.reduce((a,b)=>Math.abs(a.x-x)<=Math.abs(b.x-x)?a:b);
  return {...stop,line:best,cell};
}
// A small annotation, independent of the zero-width TeX write. Use the
// same extent to paint and pick it without intercepting regular text below.
export const writeMarkSize=cell=>Math.max(4,Math.min(10,cell.ascent*.48));
// A native page can contain unowned ink. Extend only the trailing side of
// a mapped prose line, never blank space alongside a table or a picture.
export function nativeHit(layout,x,y,found=hit(layout,x,y)){
  if(!layout.views||!found)return found;
  const image=found.cell;
  if(image?.axes){
    const [a,b,c,d,x0,y0]=image.axes,det=a*d-b*c;
    const dx=(x-image.x)/image.width-x0,dy=(y-image.y)/image.height-y0;
    const u=(d*dx-c*dy)/det,v=(a*dy-b*dx)/det;
    if(!(u>=0&&u<=1&&v>=0&&v<=1))return null;
  }
  const {line}=found,view=layout.views[line.page-1];
  // A vertical gap within a grid can contain a read-only formula row.
  if(line.block.type==='table'&&(y<line.y||y>=line.y+line.height))return null;
  if(!view&&line.local&&line.page>layout.views.length&&Math.floor(y/PITCH)===line.page-1)return found;
  // A neighbouring column can belong to a different project file and
  // therefore have no editable line in this layout.
  if(line.boxRight!=null&&x>Math.max(line.boxRight,line.x+line.width))return null;
  if(line.block.prose&&x<line.x)return null;
  if(!view||x<view.left||x>view.left+view.width||y<view.top||y>view.top+view.height||
    y<line.y-3||y>line.y+line.height+3||x<line.x-12)return null;
  if((x<line.x||x>line.x+line.width)&&
    layout.targets?.some(t=>y>=t.y-1&&y<=t.y+t.height+1&&x>=t.x&&x<=t.x+t.width))return null;
  if(x<=line.x+line.width+12)return found;
  if(!line.part.runs||!['paragraph','list','heading'].includes(line.block.type))return null;
  return found;
}
// A published line array is immutable. Ordinary prose is in source order,
// but placed objects and repeated runs can overlap. Check once per array.
const orderedLines=new WeakMap();
export function locate({lines},pos,affinity=1){
  let ordered=orderedLines.get(lines);
  if(ordered===undefined){
    ordered=lines.every((l,i)=>!i||lines[i-1].to<=l.from);
    orderedLines.set(lines,ordered);
  }
  let start=0,end=lines.length;
  if(ordered){
    // Include both sides of a soft wrap, even when several empty rows
    // share that position. In a source gap either neighbour can win.
    let lo=0,hi=end;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(lines[mid].to<pos)lo=mid+1;
      else hi=mid;
    }
    start=Math.max(0,lo-1);
    // A position in a source gap keeps the first equidistant stop.
    while(start>0&&lines[start-1].to===lines[start].to)start--;
    while(lo<end&&lines[lo].from<=pos)lo++;
    end=Math.min(end,lo+1);
  }
  let nearest=null,d=Infinity,closest=Infinity;
  for(let i=start;i<end;i++){
    const line=lines[i];
    closest=Math.min(closest,Math.abs(line.from-pos),Math.abs(line.to-pos));
  }
  for(let i=start;i<end;i++){
    const line=lines[i];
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
