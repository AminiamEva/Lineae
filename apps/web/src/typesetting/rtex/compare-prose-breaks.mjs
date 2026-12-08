// Compare verified text runs only. ProseMirror positions and TeX caret stops
// refer to the same immutable source snapshot supplied by the caller.
export function compareProseBreaks(frame,view){
  let paragraphs=0,lines=0;
  for(const paragraph of frame.byElement.values()){
    const {entry,stops}=paragraph;
    if(!stops || !entry.text || !view.dom.contains(entry.element))continue;
    paragraphs++;
    let previousRow=null,first=null,last=null;
    for(const [offset,stop] of stops){
      if(stop.row===previousRow)continue;
      const position=entry.position+1+offset;
      const start=view.coordsAtPos(position,1);
      if(first && offset>0){
        const end=view.coordsAtPos(position,-1);
        if(!overlaps(first,end) || overlaps(end,start)){
          return {paragraphs,lines,difference:{position:entry.position,texLineStart:offset,text:entry.text}};
        }
      }
      first=start;
      previousRow=stop.row;
      last=position;
      lines++;
    }
    if(last!==null && !overlaps(first,view.coordsAtPos(entry.position+1+entry.node.content.size,-1))){
      return {paragraphs,lines,difference:{position:entry.position,extraDomBreak:true,text:entry.text}};
    }
  }
  return {paragraphs,lines,difference:null};
}

function overlaps(a,b){
  return Math.max(a.top,b.top)<Math.min(a.bottom,b.bottom);
}
