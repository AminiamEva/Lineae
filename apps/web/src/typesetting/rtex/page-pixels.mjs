// Keep a backing pixel on one physical screen pixel at fractional page zoom.
// The page box retains TeX's dimensions for layout and pointer coordinates.
export function sizePageCanvas(canvas, width, height, dpr) {
  const w=Math.max(1,Math.round(width*dpr)),h=Math.max(1,Math.round(height*dpr));
  if(canvas.width!==w)canvas.width=w;
  if(canvas.height!==h)canvas.height=h;
  canvas.style.width=w/dpr+'px';
  canvas.style.height=h/dpr+'px';
}

// Centered sheets and fractional scrolling can place the entire raster
// between device pixels. Align its origin without moving the sheet in flow.
export function alignPageCanvas(canvas, box, dpr) {
  const left=(Math.round(box.left*dpr)/dpr-box.left)+'px';
  const top=(Math.round(box.top*dpr)/dpr-box.top)+'px';
  canvas.style.left=left;
  canvas.style.top=top;
  // Native marks use the same physical origin as the glyphs. The sheet
  // itself retains its fractional coordinates for continuous page layout.
  const sheet=canvas.parentElement?.style;
  if(sheet && sheet.getPropertyValue('--native-raster-x')!==left)sheet.setProperty('--native-raster-x',left);
  if(sheet && sheet.getPropertyValue('--native-raster-y')!==top)sheet.setProperty('--native-raster-y',top);
}
// Source geometry is TeX scaled points. A PDF point is a big point (bp).
export const SP_PER_BP=65536*72.27/72;
export const CSS_PER_SP=96/72.27/65536;

// TeX omits the zero-width rule of an empty radical. Only in the split
// proof, complete its bar and those of its enclosing roots. Leave the
// source display list (used for geometry and export) untouched.
export function previewEmptyRadical({items,par,x,w},fonts) {
  let preview;
  for(let i=0;i<items.length;i++){
    const tip=items[i];
    if(tip[0]!=='g' || tip[2]!==112)continue;
    const font=fonts[tip[1]];
    if(font?.name!=='cmsy10' || !font.size)continue;
    const end=tip[4]+tip[6],boundary=items[i+1];
    const display=par===0 && !boundary && end===x+w;
    // Inline runs terminate with an explicit math-off marker. The line
    // width includes right-hand glue, so it cannot identify the glyph.
    if(!display && !(boundary?.[0]==='m' && boundary[1]==='off' && boundary[2]===end))continue;
    let start=i;
    while(start>=2){
      const root=items[start-2],bar=items[start-1];
      if(bar[0]!=='r'||bar[1]+bar[3]!==end || root[0]!=='g' ||
          fonts[root[1]]?.name!=='cmex10'||root[2]<112||root[2]>118)break;
      start-=2;
    }
    if(display && start!==0)continue;
    const next=items[i+2];
    const limit=!next?x+w:next[0]==='g'?next[4]:next[0]==='r'?next[1]:end;
    // Match the editable slot where there is room. Never shift adjacent ink.
    const width=Math.min(Math.round(font.size*.8),display?Infinity:Math.floor((limit-end)*.8));
    if(width<=0)continue;
    const shift=display?Math.floor(width/2):0;
    preview??=items.slice();
    for(let j=start;j<=i;j++){
      const copy=preview[j]=items[j].slice();
      if(copy[0]==='r'){copy[1]-=shift;copy[3]+=width;}
      else copy[4]-=shift;
    }
    const height=Math.round(font.size*.04);
    preview.push(['r',end-shift,tip[5]-height,width,height]);
  }
  return preview??items;
}
