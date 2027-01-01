import {caret,bounds,fitSize} from './model.mjs';
import {around} from './ribbon-edits.mjs';
import {columnPrefix} from './object-tools.mjs';
import {tableSettingEdit} from './table-settings.mjs';
import {minGridTextWidth} from '../latex/table-styles.mjs';

const sum=values=>values.reduce((total,w)=>total+w,0);
const clamp=(value,low,high)=>Math.max(low,Math.min(value,high));
const close=(a,b)=>Math.abs(a-b)<.04; // PDF positions are rounded to 0.001bp.

// Only use a complete native grid from one page. The leading and trailing
// observation points bracket ink, not padding. TeX centers or right-aligns
// short cells inside the measured maximum advance of a natural column.
function measure(table,lines,source){
  if(!table.tableRange||table.fixedGrid||table.hasCline||table.stretch||!table.rows.length)return;
  const {align,columnRanges,rows}=table;
  const n=align.length;
  const spec=columnRanges.map(({from,to})=>source.slice(from,to));
  const bars=columnRanges.map(({from},j)=>source.slice(columnRanges[j-1]?.to??table.columnFrom,from).trim());
  bars.push(source.slice(columnRanges.at(-1).to,table.columnTo).trim());
  if(bars.some(b=>b!==''&&b!=='|'))return;
  const fit=fitSize(n,bars.filter(Boolean).length);
  const fixed=[];
  for(const [j,col] of spec.entries()){
    const body=col.startsWith(columnPrefix(align[j]))?col.slice(columnPrefix(align[j]).length):col;
    if(body===fit||/^p\{\d+(?:\.\d+)?pt\}$/.test(body))fixed.push(true);
    else if(/^[lcr]$/.test(col))fixed.push(false);
    else return;
  }
  if(rows.some(row=>row.length!==n||row.some(part=>!lines.get(part)?.[0].grid)))return;
  const first=lines.get(rows[0][0])[0],{page}=first;
  const {padding,rule,column,factor}=first.grid;
  if(!(factor>0&&padding>=0&&rule>=0&&column>0))return;
  const widths=Array(n).fill(0),minimum=Array(n).fill(0),lefts=[],bands=[];
  let em=0;
  for(const row of rows){
    let top=Infinity,bottom=-Infinity;
    for(const [j,part] of row.entries()){
      const cell=lines.get(part),line=cell[0],g=line.grid;
      if(part.stacked||cell.some(l=>l.page!==page)||cell.length>1&&(!fixed[j]||align[j]!=='l')||
          !close(padding,g.padding)||!close(rule,g.rule)||!close(column,g.column))return;
      const w=fixed[j]?g.measure:g.to-g.from;
      if(!Number.isFinite(w)||w<0)return;
      widths[j]=Math.max(widths[j],w);
      // TeX cannot break a formula or a Latin word across a narrow grid.
      // Use observed glyph advances, never the browser's fallback font.
      for(const l of cell){
        let word=0;
        for(const c of l.cells){
          const single=c.atom||/[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]/u.test(c.text);
          word=single?c.width:/\s/.test(c.text)?0:word+c.width;
          minimum[j]=Math.max(minimum[j],word);
          if(single)word=0;
        }
      }
      em=Math.max(em,g.em);
      // The ordinary text strut can be taller than a deliberately
      // condensed row. Use the array strut from this actual shipout.
      top=Math.min(top,line.base-g.up);
      bottom=Math.max(bottom,cell.at(-1).base+g.down);
    }
    if(!(bottom>top)||bands.length&&top<bands.at(-1).bottom-.04)return;
    bands.push({top,bottom});
  }
  for(const row of rows)for(const [j,part] of row.entries()){
    const g=lines.get(part)[0].grid;
    const slack=widths[j]-(g.to-g.from);
    const left=g.from-(align[j]==='c'?slack/2:align[j]==='r'?slack:0);
    if(!Number.isFinite(left)||lefts[j]!=null&&!close(left,lefts[j]))return;
    lefts[j]=left;
  }
  // Core tabular centers each vertical rule on the boundary. The array
  // package reserves its advance instead. Verify one convention throughout
  // and budget for array when converting natural columns to aligned p cells.
  const overlay=bars.slice(1,n).some((bar,i)=>bar&&close(lefts[i+1]-lefts[i]-widths[i],2*padding));
  const advance=overlay?0:rule;
  for(let i=1;i<n;i++){
    const between=lefts[i]-lefts[i-1]-widths[i-1];
    if(!close(between,2*padding+(bars[i]?advance:0)))return;
  }
  const edges=lefts.map((x,i)=>x-padding-(bars[i]?advance/(i?2:1):0));
  edges.push(lefts.at(-1)+widths.at(-1)+padding+(bars.at(-1)?advance:0));
  const left=edges[0],right=edges.at(-1);
  if(edges.some((e,i)=>i&&e<=edges[i-1]))return;
  const areas=rows.flatMap((row,i)=>row.map((part,j)=>({part,block:table,x:edges[j],width:edges[j+1]-edges[j],
    y:bands[i].top,height:bands[i].bottom-bands[i].top})));
  const room=Math.max(0,column-(right-left)-(rule-advance)*bars.filter(Boolean).length);
  const desired=Math.max(minGridTextWidth*factor,em);
  const budget=sum(widths)+room;
  for(let i=0;i<n;i++)minimum[i]=Math.min(widths[i],minimum[i]);
  const reserve=minimum.map(w=>Math.max(0,desired-w));
  const fraction=Math.min(1,(budget-sum(minimum))/(sum(reserve)||1));
  for(let i=0;i<n;i++)minimum[i]+=fraction*reserve[i];
  return {table,page,areas,left,right,top:bands[0].top,bottom:bands.at(-1).bottom,edges,widths,factor,minimum,room,
    stretch:table.tableAttrs?.arrayStretch??1};
}

// Hover, drag, cell selection and paper hit testing all use the same
// immutable native publication. A new layout gets its own measurements.
const measured=new WeakMap();
export function publishedGrids(layout){
  if(!layout?.xe||!layout.views||layout.inputOnly)return [];
  const cached=measured.get(layout);
  if(cached)return cached;
  const tables=new Map();
  for(const line of layout.lines){
    const {block,part}=line;
    if(!block.tableRange||part===block.caption||part.argument)continue;
    if(!tables.has(block))tables.set(block,new Map());
    const parts=tables.get(block);
    if(!parts.has(part))parts.set(part,[]);
    parts.get(part).push(line);
  }
  const result=[];
  for(const [table,lines] of tables){
    const grid=measure(table,lines,layout.source);
    if(grid)result.push(grid);
  }
  measured.set(layout,result);
  return result;
}

export function xeGrids(m,layout){
  if(!m.xe||layout?.revision!==m.revision||layout.doc!==m.doc)return [];
  return publishedGrids(layout);
}

export function resizeTarget(grid,index,dx,dy){
  if(!Number.isFinite(dx+dy)||index!=null&&(!Number.isInteger(index)||index<0||index+1>=grid.widths.length))return;
  const {minimum,room,stretch,top,bottom}=grid;
  const widths=grid.widths.slice();
  const total=sum(widths),height=bottom-top;
  let next=stretch;
  if(index==null){
    if(Math.abs(dx)>=1){
      const spare=widths.map((w,i)=>Math.max(0,w-minimum[i])),amount=sum(spare);
      const extra=clamp(total+dx,sum(minimum),total+room)-sum(minimum);
      for(let i=0;i<widths.length;i++)widths[i]=minimum[i]+extra*(amount?spare[i]/amount:1/widths.length);
    }
    if(Math.abs(dy)>=1)next=Number(clamp(stretch*(height+dy)/height,.5,3).toFixed(2));
  }else if(Math.abs(dx)>=1){
    for(let i=0;i<widths.length;i++)widths[i]=Math.max(minimum[i],widths[i]);
    const extra=total+room-sum(widths);
    if(extra<-.01)return;
    const delta=clamp(grid.widths[index]+dx-widths[index],minimum[index]-widths[index],widths[index+1]-minimum[index+1]+extra);
    widths[index]+=delta;
    widths[index+1]=Math.max(minimum[index+1],widths[index+1]-delta);
  }
  const count=index==null?widths.length:index+1;
  return {widths,stretch:next,dx:sum(widths.slice(0,count))-sum(grid.widths.slice(0,count)),dy:height*(next/stretch-1)};
}

export function resizeEdit(m,layout,grid,index,dx,dy){
  const {table,factor}=grid;
  if(!m.xe||layout.revision!==m.revision||layout.doc!==m.doc||!m.doc.blocks.includes(table))return;
  const target=resizeTarget(grid,index,dx,dy);
  if(!target)return;
  const edits=[];
  if(Math.abs(target.dx)>=1){
    for(const [j,{from,to}] of table.columnRanges.entries()){
      const width=target.widths[j]/factor;
      if(!(width>=.9999&&width<=16000))return;
      const insert=columnPrefix(table.align[j])+'p{'+width.toFixed(3)+'pt}';
      if(m.source.slice(from,to)!==insert)edits.push({from,to,insert});
    }
  }
  const pkg=edits.length?'array':undefined;
  if(Math.abs(target.dy)>=1){
    const local={...m,selection:caret(table.rows[0][0].bodyFrom)};
    const op=tableSettingEdit(local,'arrayStretch',target.stretch);
    if(!op)return;
    edits.push(...op.edits);
  }
  if(!edits.length)return;
  const [a,b]=bounds(m.selection);
  const local=a>=table.from&&b<=table.to?m:{...m,selection:caret(table.rows[0][index??0].bodyFrom)};
  return around(local,edits.sort((a,b)=>a.from-b.from),pkg);
}

// The guide is ephemeral. A completed drag is the only writer and only
// for the model and published native page on which it started.
export function installXeResize({handles,read,pages,t,transact}){
  const layer=document.createElement('div');
  layer.className='xe-table-resize';
  handles.append(layer);
  const px=v=>v+'px';
  let shown,drag;
  function clear(){
    const id=drag?.id;
    drag=shown=null;
    if(id!=null&&layer.hasPointerCapture(id))layer.releasePointerCapture(id);
    layer.replaceChildren();
  }
  function show(grid,rect,scale){
    if(grid&&grid===shown?.grid&&scale===shown.scale)return;
    clear();
    if(!grid)return;
    const {m,layout}=read();
    shown={m,layout,grid,scale};
    const {left,right,top,bottom,edges}=grid;
    Object.assign(layer.style,{left:px(rect.x+scale*left),top:px(rect.y+scale*top),
      width:px((right-left)*scale),height:px((bottom-top)*scale)});
    for(const [j,x] of edges.slice(1,-1).entries()){
      const divider=document.createElement('div');
      divider.className='table-column-resize';
      divider.dataset.index=j;
      divider.title=t('Resize column','调整列宽');
      divider.style.left=px((x-left)*scale);
      layer.append(divider);
    }
    const corner=document.createElement('div');
    corner.className='table-resize-handle';
    corner.title=t('Resize table','调整表格大小');
    layer.append(corner);
  }
  function valid(){
    const {m,layout,composing,math}=read();
    return shown&&shown.m===m&&shown.layout===layout&&layout.revision===m.revision&&
      pages.scale===shown.scale&&!composing&&!math;
  }
  layer.onpointerdown=e=>{
    if(!valid()||e.button!==0||drag)return;
    e.preventDefault();
    layer.setPointerCapture(e.pointerId);
    const guide=document.createElement('div');
    const raw=e.target.dataset.index,index=raw==null?null:Number(raw);
    guide.className='table-resize-guide';
    guide.toggleAttribute('data-corner',index==null);
    layer.append(guide);
    drag={index,guide,id:e.pointerId,x:e.clientX,y:e.clientY};
  };
  function update(e){
    if(!drag||drag.id!==e.pointerId)return;
    if(!valid())return clear();
    const {scale,grid}=shown,{guide,index}=drag;
    const x=(e.clientX-drag.x)/scale,y=(e.clientY-drag.y)/scale;
    if(e.type==='pointerup'){
      const edit=resizeEdit(shown.m,shown.layout,grid,index,x,y);
      clear();handles.hidden=true;
      if(edit)transact(edit);
      return;
    }
    const target=resizeTarget(grid,index,x,y);
    if(!target)return;
    if(index==null){
      guide.style.width=px(scale*(grid.right-grid.left+target.dx));
      guide.style.height=px(scale*(grid.bottom-grid.top+target.dy));
    }else guide.style.left=px(scale*(grid.edges[index+1]-grid.left+target.dx));
  }
  layer.onpointermove=layer.onpointerup=update;
  function cancel(){if(drag){clear();handles.hidden=true;}}
  layer.onlostpointercapture=layer.onpointercancel=cancel;
  window.addEventListener('blur',cancel);
  window.addEventListener('keydown',e=>{
    if(drag&&e.key==='Escape'){e.preventDefault();e.stopPropagation();cancel();}
  },true);
  return {show,clear,get dragging(){return !!drag;}};
}
