function firstIndex(count,isBefore){
  let lo=0,hi=count;
  while(lo<hi){
    const mid=(lo+hi)>>>1;
    if(isBefore(mid))lo=mid+1;else hi=mid;
  }
  return lo;
}

// The page counter follows the first sheet below the reading line, including
// the gap between sheets. Keep physical page numbers across folded regions.
export function readingPageNumber(sheets,readingLine,trimBottom,hasFolds){
  const indices=hasFolds?Array.from(sheets,(_,i)=>i).filter(i=>!sheets[i].hidden&&sheets[i].style.display!=='none'):null;
  const count=indices?indices.length:sheets.length;
  if(!count)return null;
  const physical=i=>indices?indices[i]:i;
  const index=firstIndex(count,i=>sheets[physical(i)].getBoundingClientRect().bottom-trimBottom<=readingLine);
  return physical(Math.min(index,count-1))+1;
}

// Sheets are in document order. Filtering folded sheets at layout/fold time
// keeps their zero rectangles out of the binary search during scrolling.
export function visiblePageWindow() {
  let previous=null,previousFolds=null,visible=[];
  return (ordered,folds,top,bottom)=>{
    if(ordered!==previous||folds!==previousFolds){
      previous=ordered;previousFolds=folds;
      visible=folds?ordered.filter(entry=>!entry.dom.hidden&&entry.dom.style?.display!=='none'):ordered;
    }
    const measured=new Map();
    const bounds=i=>{
      if(!measured.has(i))measured.set(i,visible[i].dom.getBoundingClientRect());
      return measured.get(i);
    };
    const lo=firstIndex(visible.length,i=>bounds(i).bottom<top);
    const window=[];
    for(let i=lo;i<visible.length;i++){
      const box=bounds(i);
      if(box.top>bottom)break;
      window.push({entry:visible[i],box});
    }
    return window;
  };
}
