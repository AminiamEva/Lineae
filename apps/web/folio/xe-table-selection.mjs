import {bounds,inside,coversRuns,caret} from './model.mjs';
import {cellMove} from './operations.mjs';
import {hit} from './layout.mjs';
import {publishedGrids} from './xe-table-resize.mjs';
import {selectedCells} from './table-paste.mjs';

function current(m,layout){
  return m.xe&&layout?.xe&&layout.doc===m.doc&&layout.revision===m.revision&&!layout.inputOnly;
}

export function pickGrid(m,layout,x,y){
  if(!current(m,layout))return;
  const grid=publishedGrids(layout).find(g=>x>=g.left&&x<g.right&&y>=g.top&&y<g.bottom);
  if(!grid||layout.targets?.some(r=>x>=r.x&&x<=r.x+r.width&&y>=r.y&&y<=r.y+r.height))return;
  const area=grid.areas.find(a=>x>=a.x&&x<a.x+a.width&&y>=a.y&&y<a.y+a.height);
  if(!area)return;
  const at=hit({areas:[area],lines:layout.lines},x,y);
  if(at?.line.part===area.part&&at.pos!=null&&!at.cell)return at;
}

// Only an explicit paper gesture can promote two partial text endpoints
// to a rectangular cell range. Keep the real drag anchor for Shift-click.
export function selectGrid(m,layout,anchor,head){
  if(anchor===head||!current(m,layout))return;
  const {block,part}=inside(m.doc,anchor);
  if(!block?.tableRange||part?.argument||block.fixedGrid)return;
  const other=inside(m.doc,head).part;
  if(!part||!other||part===other||!publishedGrids(layout).some(g=>g.table===block))return;
  const {rows}=block;
  const i=rows.findIndex(r=>r.includes(part)),j=rows.findIndex(r=>r.includes(other));
  if(i<0||j<0)return;
  const left=rows[i].indexOf(part),right=rows[j].indexOf(other);
  const a=rows[Math.min(i,j)][Math.min(left,right)].bodyFrom;
  const b=rows[Math.max(i,j)][Math.max(left,right)].bodyTo;
  const selection={anchor:anchor<head?a:b,head:anchor<head?b:a,cellRange:{anchor,head}};
  if(selectedCells({...m,selection},layout))return selection;
}

export function selectionBox(layout,selection){
  if(!selection.cellRange)return;
  const [from,to]=bounds(selection);
  for(const grid of publishedGrids(layout)){
    if(from<grid.table.from||to>grid.table.to)continue;
    const start=grid.areas.find(a=>a.part.bodyFrom===from);
    const end=grid.areas.find(a=>a.part.bodyTo===to);
    if(!start||!end)return;
    return {page:grid.page,x:start.x,y:start.y,width:end.x+end.width-start.x,height:end.y+end.height-start.y};
  }
}

// Shift+arrows extend a cell selection only at an actual cell edge. Inside
// a paragraph the editor keeps its character and visual-line navigation.
export function extendGrid(m,layout,key){
  if(!current(m,layout))return;
  const range=m.selection.cellRange;
  const {anchor,head}=range??m.selection;
  const {part,block}=inside(m.doc,head);
  if(!part||!block.tableRange||block.fixedGrid||part.argument)return;
  const {rows}=block;
  const i=rows.findIndex(row=>row.includes(part));
  if(i<0)return;
  const j=rows[i].indexOf(part);
  const horizontal=key==='ArrowLeft'||key==='ArrowRight';
  const dir=key==='ArrowLeft'||key==='ArrowUp'?-1:1;
  if(!range){
    if(anchor!==head&&(anchor!==part.bodyFrom||head!==part.bodyTo))return;
    if(horizontal&&head!==(dir<0?part.bodyFrom:part.bodyTo))return;
    if(!horizontal){
      const edge=layout.lines.filter(l=>l.part===part).at(dir<0?0:-1);
      if(!edge?.stops.some(s=>s.pos===head))return;
    }
  }
  const target=horizontal?rows[i][j+dir]:rows[i+dir]?.[j];
  if(!target)return range?m.selection:undefined;
  if(range&&inside(m.doc,anchor).part===target)return {anchor:target.bodyFrom,head:target.bodyTo};
  return selectGrid(m,layout,anchor,target.bodyFrom)??(range?m.selection:undefined);
}

export function moveGrid(m,layout,dir){
  if(!current(m,layout)||dir!==1&&dir!==-1)return;
  const pos=m.selection.cellRange?.head??m.selection.head;
  const {part,block}=inside(m.doc,pos);
  if(block?.type!=='table'||!part||part.argument||part===block.caption)return;
  const cells=block.rows.flat(),index=cells.indexOf(part);
  if(index<0)return;
  const mapped=part=>{
    const lines=layout.lines.filter(l=>l.block===block&&l.part===part);
    return lines.length&&coversRuns(part,lines.flatMap(l=>l.cells),part.bodyFrom,part.bodyTo);
  };
  const target=cells[index+dir];
  if(!mapped(part)||target&&!mapped(target))return;
  return cellMove(m.selection.cellRange?{...m,selection:caret(pos)}:m,dir);
}
