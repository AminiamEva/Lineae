// Identical source placements and incrementally replaced rows must resolve to
// one display-list line. Independent host measurements can round within 64 SP.
const tolerance=64;
const rowIndices=new WeakMap();
export function placedRowIndex(dl, replacements) {
  const cacheKey=replacements??dl;
  const cached=rowIndices.get(cacheKey);
  if(cached?.dl===dl)return cached.rows;
  const rows=dl.lines.map((original,index) => {
    const replacement=replacements?.get(index);
    const line=replacement?.line ?? original;
    const dx=replacement?.dx ?? 0, dy=replacement?.dy ?? 0;
    return {index,x:line.x+dx,y:line.y+dy,line,dx,dy,dl};
  }).filter(row=>Number.isFinite(row.x)&&Number.isFinite(row.y));
  rows.sort((a,b)=>a.y-b.y);
  rowIndices.set(cacheKey,{dl,rows});
  return rows;
}

export function placedRow(rows,x,y) {
  if(!Number.isFinite(x)||!Number.isFinite(y))return null;
  let a=0,b=rows.length;
  while (a<b) {
    const middle=(a+b)>>>1;
    if (rows[middle].y<y-tolerance) a=middle+1; else b=middle;
  }
  let found=null;
  for (; a<rows.length && rows[a].y<=y+tolerance; a++) {
    if (Math.abs(rows[a].x-x)>tolerance) continue;
    if (found) return null;
    found=rows[a];
  }
  return found;
}
