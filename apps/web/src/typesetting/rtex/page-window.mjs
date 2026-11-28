// Sheets are in document order. Filtering folded sheets at layout/fold time
// keeps their zero rectangles out of the binary search during scrolling.
export function visiblePageWindow() {
  let previous=null,previousFolds=null,visible=[];
  return (ordered,folds,top,bottom)=>{
    if(ordered!==previous||folds!==previousFolds){
      previous=ordered;previousFolds=folds;
      visible=folds?ordered.filter(entry=>!entry.dom.hidden):ordered;
    }
    let lo=0,hi=visible.length;
    const measured=new Map();
    const bounds=i=>{
      if(!measured.has(i))measured.set(i,visible[i].dom.getBoundingClientRect());
      return measured.get(i);
    };
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(bounds(mid).bottom<top)lo=mid+1;else hi=mid;
    }
    const window=[];
    for(let i=lo;i<visible.length;i++){
      const box=bounds(i);
      if(box.top>bottom)break;
      window.push({entry:visible[i],box});
    }
    return window;
  };
}
