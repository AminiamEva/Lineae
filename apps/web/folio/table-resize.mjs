import {fittedWidths,paragraphPrefix} from './table-columns.mjs';
import {around,tableStyle} from './ribbon-edits.mjs';

const pxPerPt=96/72.27;
const clamp=(value,min,max)=>Math.max(min,Math.min(value,max));
export function columnFrame(area,layout){
  const box=area.columnBox;
  if(box?.offset==null||!layout.views?.[area.page-1])return area;
  const scale=layout.views[area.page-1].scale;
  return {x:area.stops[0].x+box.offset*scale,width:box.width*scale};
}

// Draft supplies its composed boxes. Native rows publish boxes only after
// verifying every edge against TeX; the width of a glyph run is not a cell.
export function resizeGrid(m,layout,t){
  if(!t||!layout?.areas||!m.doc.blocks.includes(t)||t.fixedGrid||t.hasCline||t.stretch||
    !m.source.startsWith('\\begin{tabular}',t.gridFrom)||!t.rows.length)return;
  const fixed=fittedWidths(t);
  if(!fixed&&(!/^[|lcr\s]+$/.test(t.columns)||t.columnRanges.some(c=>c.to-c.from!==1)))return;
  if(!fixed&&t.align.some(a=>a!=='l')&&!m.doc.from&&!m.doc.inherited?.loaded?.has('array'))return;
  const cells=new Map(layout.areas.filter(a=>a.block===t).map(a=>[a.part,a]));
  if(t.rows.some(row=>row.length!==t.align.length||row.some(p=>p.stacked||!cells.get(p)?.columnBox)))return;
  const lines=new Map();
  for(const line of layout.lines)if(line.block===t&&line.part!==t.caption){
    if(lines.has(line.part))return;
    lines.set(line.part,line);
  }
  const first=t.rows[0].map(p=>cells.get(p)),head=first[0];
  const scale=head.columnBox.scale??layout.views?.[head.page-1]?.scale;
  const factor=scale*pxPerPt*(head.columnBox.scale==null?t.tableStyle?.tableScale??1:1);
  const widths=fixed??first.map(c=>Math.max(1,Math.ceil(100*c.columnBox.content*scale/factor)/100));
  const frames=first.map(a=>columnFrame(a,layout));
  const left=frames[0].x,right=frames.at(-1).x+frames.at(-1).width;
  const top=head.y,edges=frames.slice(1).map(f=>f.x);
  const minimum=widths.map(()=>1);
  let bottom=top;
  for(const row of t.rows){
    for(const [i,part] of row.entries()){
      const a=cells.get(part),box=columnFrame(a,layout);
      const stops=lines.get(part)?.stops;
      if(!stops?.length)return;
      // A single-line editable cell must remain a single native baseline.
      const ink=Math.ceil(100*(stops.at(-1).x-stops[0].x)/factor)/100;
      minimum[i]=Math.max(minimum[i],Math.min(widths[i],ink));
      if(Math.abs(a.y-bottom)>1||a.page!==head.page||Math.abs(box.x-frames[i].x)>.1||
        Math.abs(box.width-frames[i].width)>.1)return;
    }
    const a=cells.get(row[0]);
    bottom=a.y+a.height;
  }
  const available=head.columnBox.available??head.tableWidthPt*scale*pxPerPt;
  if(!(bottom>top&&factor>0&&available>0&&widths.every(w=>w>=1&&w<=16000)))return;
  const room=Math.max(0,(available-(right-left))/factor);
  return {t,widths,fixed:!!fixed,minimum,left,right,edges,top,bottom,factor,room,stretch:Number(t.tableStyle?.arrayStretch??1)};
}

export function resizeTarget(grid,column,dx,dy){
  const {widths,minimum,factor,room,stretch,top,bottom}=grid;
  const result=widths.slice();
  let delta=dx/factor,next=stretch;
  if(column==null){
    const spare=widths.reduce((s,w,i)=>s+w-minimum[i],0);
    delta=clamp(delta,-spare,room);
    for(const [j,width] of widths.entries())
      result[j]+=delta*(spare>0?(width-minimum[j])/spare:1/widths.length);
    next=Number(clamp(stretch*(bottom-top+dy)/(bottom-top),.5,3).toFixed(2));
  }else{
    const right=widths[column+1];
    delta=clamp(delta,minimum[column]-widths[column],right-minimum[column+1]+room);
    result[column]+=delta;
    result[column+1]=Math.max(minimum[column+1],right-delta);
  }
  return {widths:result,stretch:next,dx:delta*factor,dy:(next/stretch-1)*(bottom-top)};
}

export function resizeEdit(m,layout,{table,column,dx,dy}={}){
  const grid=resizeGrid(m,layout,table);
  if(!grid||!Number.isFinite(dx)||!Number.isFinite(dy)||
    column!=null&&(!Number.isInteger(column)||column<0||column>=grid.edges.length))return;
  const target=resizeTarget(grid,column,dx,dy);
  const edits=[];
  if(Math.abs(target.dx)>=1){
    if(target.widths.some(w=>w<.9999||w>16000))return;
    for(const [j,{from,to}] of table.columnRanges.entries()){
      if(grid.fixed&&target.widths[j]===grid.widths[j])continue;
      const insert=paragraphPrefix[table.align[j]]+'p{'+target.widths[j].toFixed(2)+'pt}';
      if(m.source.slice(from,to)!==insert)edits.push({from,to,insert});
    }
  }
  const pkg=edits.length&&table.align.some(a=>a!=='l')?'array':null;
  if(Math.abs(target.dy)>=1){
    const style=tableStyle(m,table,'arrayStretch',target.stretch);
    if(!style)return;
    edits.push(...style.edits);
  }
  if(edits.length)return around(m,edits.sort((a,b)=>a.from-b.from),pkg);
}
