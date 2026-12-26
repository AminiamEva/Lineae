// Compare verified text runs only. ProseMirror positions and TeX caret stops
// refer to the same immutable source snapshot supplied by the caller.
export function compareProseBreaks(frame,view){
  let paragraphs=0,lines=0;
  for(const paragraph of frame.byElement.values()){
    const {entry,stops}=paragraph;
    if(!stops || !entry.text || !view.dom.contains(entry.element))continue;
    paragraphs++;
    const positionAt=offset=>entry.position+1+offset;
    // An upstream caret at a zero-height break widget can land in the
    // leading, outside either ink rectangle. Compare actual text positions.
    const before=offset=>{
      do {offset--;} while(offset>0 && /\s/u.test(entry.text[offset]));
      return view.coordsAtPos(positionAt(offset),1);
    };
    let previousRow=null,first=null;
    for(const [offset,stop] of stops){
      if(stop.row===previousRow)continue;
      const start=view.coordsAtPos(positionAt(offset),1);
      if(first && offset>0){
        const end=before(offset);
        if(!overlaps(first,end) || overlaps(end,start)){
          return {paragraphs,lines,difference:{position:entry.position,texLineStart:offset,text:entry.text}};
        }
      }
      first=start;
      previousRow=stop.row;
      lines++;
    }
    if(first && !overlaps(first,before(entry.text.length))){
      return {paragraphs,lines,difference:{position:entry.position,extraDomBreak:true,text:entry.text}};
    }
  }
  return {paragraphs,lines,difference:null};
}

function overlaps(a,b){
  // Chromium's caret boxes include font extents beyond the baseline skip.
  // Adjacent lines may intersect even though their centres are on different rows.
  const distance=Math.abs((a.top+a.bottom)-(b.top+b.bottom))/2;
  return distance<Math.max(a.bottom-a.top,b.bottom-b.top)/2;
}
