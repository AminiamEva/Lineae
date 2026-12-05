import {textBoundary} from './native-edit-metrics.mjs';

// ProseMirror's table NodeView owns the wrapper. The cell paragraph is the
// editing target, but the table, including its rules, owns the painted ink.
export function tableFor(element) {
  return element?.matches('table')?element:element?.querySelector(':scope > table');
}

export function editingBlock(element) {
  const table=element?.closest('table');
  return table?.closest('.tableWrapper')??table??element;
}

const ruledAxes=new WeakMap();
function axes(row) {
  if(ruledAxes.has(row))return ruledAxes.get(row);
  const x=[],y=[];
  for(const rule of row.rules){
    if(rule.right-rule.left>rule.bottom-rule.top)y.push(rule.top);
    else x.push(rule.left);
  }
  const grid={x:[...new Set(x)].sort((a,b)=>a-b),y:[...new Set(y)].sort((a,b)=>a-b)};
  ruledAxes.set(row,grid);
  return grid;
}

function gridCells(table,grid) {
  const cells=Array.from(table.rows);
  const address=[];
  for(const [r,row] of cells.entries()){
    address[r]??=[];
    let column=0;
    for(const cell of row.cells){
      while(address[r][column])column++;
      const last=cell.rowSpan===0?cells.length:Math.min(cells.length,r+cell.rowSpan);
      for(let i=r;i<last;i++){
        address[i]??=[];
        for(let j=column;j<column+cell.colSpan;j++)address[i][j]=cell;
      }
      column+=cell.colSpan;
    }
  }
  return grid.y.length===cells.length+1 && address.every(row=>row.length===grid.x.length-1)?address:null;
}
export function tableAnchor(table,row,metrics,scale,focused) {
  if(!row)return null;
  const grid=axes(row),box=table.getBoundingClientRect();
  const address=focused && gridCells(table,grid);
  let horizontal,vertical;
  if(address){
    const r=address.findIndex(line=>line.includes(focused)),c=address[r]?.indexOf(focused);
    // Anchor each axis to typeset text from the same column or row. CSS
    // rounds sewn borders differently to TeX; even in a small 2x2 this can
    // move the caret by several device pixels. Empty cells have no glyph.
    const probe=(cell,ri,ci)=>{
      if(!cell || cell.colSpan!==1 || cell.rowSpan!==1)return null;
      const glyph=row.glyphs.find(g=>g.left>=grid.x[ci]&&g.left<grid.x[ci+1]&&g.y>grid.y[ri]&&g.y<grid.y[ri+1]);
      const point=glyph && textBoundary(cell,0);
      if(!point?.char || !glyph.char.startsWith(point.char))return null;
      return {glyph,point};
    };
    if(r>=0){
      horizontal=vertical=probe(focused,r,c);
      for(let i=0;!horizontal && i<address.length;i++)horizontal=probe(address[i][c],i,c);
      for(let j=0;!vertical && j<address[r].length;j++)vertical=probe(address[r][j],r,j);
    }
  }
  const first=textBoundary(table,0),glyph=row.glyphs[0];
  const useLeft=grid.x.length>=2&&grid.x[0]<=row.left;
  const useTop=grid.y.length>=2&&grid.y[0]<=row.top;
  const base=(point)=>point.top+metrics(point.element,point.char).aboveRange*scale;
  return {row,x:horizontal?.glyph.left??(useLeft?grid.x[0]:glyph?.left??row.left),
    y:vertical?.glyph.y??(useTop?grid.y[0]:glyph?.y??row.top),
    point:{x:horizontal?.point.x??((!useLeft&&first)?first.x:box.left),
      y:vertical?base(vertical.point):(!useTop&&first)?base(first):box.top}};
}

// A cell can be empty and its DOM box can be much wider than its TeX box.
// Transfer a hit by grid address, then use the browser's shaped text for the
// offset. Only use captured borders for complete grids with matching counts.
export function cellPoint(table,hit,canvas) {
  const grid=axes(hit.row),address=gridCells(table,grid);
  function interval(values,p){
    return values.findIndex((value,i)=>i<values.length-1&&p>=value&&p<=values[i+1]);
  }
  if(address){
    const r=interval(grid.y,hit.y),c=interval(grid.x,hit.x);
    const cell=address[r]?.[c];
    if(cell){
      const box=cell.getBoundingClientRect(),sameRow=address[r];
      const col=sameRow.indexOf(cell),lastCol=sameRow.lastIndexOf(cell)+1;
      const firstRow=address.findIndex(row=>row[col]===cell);
      const lastRow=address.findLastIndex(row=>row[col]===cell)+1;
      return {cell,left:box.left+box.width*(hit.x-grid.x[col])/(grid.x[lastCol]-grid.x[col]),
        top:box.top+box.height*(hit.y-grid.y[firstRow])/(grid.y[lastRow]-grid.y[firstRow])};
    }
  }
  const left=canvas.left+hit.x*canvas.width,top=canvas.top+hit.y*canvas.height;
  const cell=Array.from(table.querySelectorAll('td,th')).find(item=>{
    const box=item.getBoundingClientRect();
    return left>=box.left&&left<=box.right&&top>=box.top&&top<=box.bottom;
  });
  return cell?{cell,left,top}:null;
}
