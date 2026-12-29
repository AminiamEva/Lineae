// A single editable run, pinned to Xe's last baseline. Browser text metrics
// stay inside this control. Never use them for page hits, wrapping or export.
export function xeEntry(stack){
  const field=document.createElement('span');
  field.className='folio-input-context';
  field.setAttribute('aria-hidden','true');
  field.hidden=true;
  stack.append(field);
  const mark=document.createElement('span');
  mark.className='entry-baseline';
  const middle=document.createElement('span');
  const tail=document.createElement('canvas');
  let offsets,tailCells;
  const join=cells=>cells.map(c=>c.text).join('');
  function hide(){
    field.hidden=true;
    offsets=tailCells=null;
  }
  // A justified line cannot be re-shaped by the browser without changing
  // its word spacing. Carry only the unchanged, one-to-one suffix from the
  // displayed native row. Clicks on that strip use its original advances
  // and the current source offsets. Ligatures and changed runs stay local.
  function suffix(old,prior,cells,text,view){
    tailCells=null;
    if(!cells.length||cells.length>prior.length||!view)return text;
    const start=prior.length-cells.length;
    if(!cells.every((c,i)=>c.text===prior[start+i].text&&!prior[start+i].components))return text;
    const sheet=stack.querySelector('#sheets')?.children[old.page-1]?.native;
    if(!sheet||sheet.view!==view)return text;
    const {bitmap}=sheet,sx=bitmap.width/view.width,sy=bitmap.height/view.height;
    const first=prior[start],last=prior.at(-1);
    const left=Math.floor((first.x-view.left)*sx),top=Math.floor((old.y-view.top)*sy);
    const w=Math.ceil((last.x+last.width-view.left)*sx)-left;
    const h=Math.ceil((old.y+old.height-view.top)*sy)-top;
    if(w<1||h<1||left<0||top<0||left+w>bitmap.width||top+h>bitmap.height)return text;
    tail.width=w;tail.height=h;
    tail.getContext('2d').drawImage(bitmap,left,top,w,h,0,0,w,h);
    tail.style.width=w/sx+'px';tail.style.height=h/sy+'px';
    tail.style.verticalAlign=(old.base-view.top-(top+h)/sy)+'px';
    tail.textContent=text;
    tailCells=cells.map((c,i)=>({from:c.from,to:c.to,
      mid:((prior[start+i].x+prior[start+i].width/2-view.left)*sx-left)/w}));
    return tail;
  }
  function show(at,state,size,right,scale){
    const {line}=at,{selection,ime}=state;
    const anchor=line.origin??at;
    const old=anchor.line;
    const a=Math.min(selection.anchor,selection.head),b=Math.max(selection.anchor,selection.head);
    // Preserve the untouched native prefix. Stop at the next embedded
    // object or the original row boundary, even for a multi-page paragraph.
    // An Enter or a cell change starts another field. Its own first
    // character is at offset zero even when the anchor was on page N.
    const same=line.part.bodyFrom===old.part.bodyFrom;
    const limit=old.to+line.part.bodyTo-old.part.bodyTo;
    const lo=Math.min(a,old.from),hi=Math.max(b,limit);
    let cells=same?line.cells.filter(c=>c.from>=lo&&c.to<=hi):line.cells;
    const left=cells.findLastIndex(c=>c.atom&&c.to<=a);
    const end=cells.findIndex(c=>c.atom&&c.from>=a);
    cells=cells.slice(left+1,end<0?undefined:end);
    const oldLeft=old.cells.findLastIndex(c=>c.atom&&c.to<=anchor.pos);
    const oldEnd=old.cells.findIndex(c=>c.atom&&c.from>=anchor.pos);
    const prior=same?old.cells.slice(oldLeft+1,oldEnd<0?undefined:oldEnd):[];
    let i=0;
    while(i<prior.length&&i<cells.length&&prior[i].to<=anchor.pos&&cells[i].to<=a&&
      prior[i].text===cells[i].text&&prior[i].from===cells[i].from)i++;
    cells=cells.slice(i);
    const x=prior[i]?.x??anchor.x;
    const last=prior.at(-1);
    const before=join(cells.filter(c=>c.to<=a)),rest=cells.filter(c=>c.from>=b);
    const after=suffix(old,prior,rest,join(rest),state.layout.views?.[old.page-1]);
    const value=ime?.text??join(cells.filter(c=>c.from>=a&&c.to<=b));
    const head=ime?.cursor??(selection.head===a?0:value.length);
    middle.className=ime?'entry-preedit':'entry-selected';
    middle.replaceChildren(value.slice(0,head),mark,value.slice(head));
    field.replaceChildren(before,middle,after);
    field.hidden=false;
    const width=Math.max(2,right-x);
    Object.assign(field.style,{left:x+'px',top:old.base+'px',fontSize:size+'px',
      minWidth:Math.min(width,Math.max(2,last?last.x+last.width-x:0))+'px',maxWidth:width+'px'});
    // The zero-height inline box measures the real baseline, including
    // font fallback. Retain the focused textarea and its IME selection.
    const caret=mark.getBoundingClientRect(),r=field.getBoundingClientRect();
    const offset=(caret.left-r.left)/scale+field.scrollLeft;
    field.style.top=(old.base-(caret.top-r.top)/scale)+'px';
    if(offset<field.scrollLeft||offset>field.scrollLeft+width-2)
      field.scrollLeft=Math.max(0,offset-width*.65);
    offsets=cells;
    return x+offset-field.scrollLeft;
  }
  function hit(e){
    if(!offsets||e.type==='pointerdown'&&!field.contains(e.target))return;
    if(tailCells){
      const r=tail.getBoundingClientRect();
      if(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom){
        const at=(e.clientX-r.left)/r.width;
        return tailCells.find(c=>at<c.mid)?.from??tailCells.at(-1).to;
      }
    }
    const p=document.caretPositionFromPoint?.(e.clientX,e.clientY);
    const range=p?document.createRange():document.caretRangeFromPoint?.(e.clientX,e.clientY);
    if(p)range.setEnd(p.offsetNode,p.offset);
    if(!range||!field.contains(range.endContainer))return;
    range.setStart(field,0);
    let index=range.toString().length;
    for(const c of offsets){
      if(index<c.text.length)return index*2<c.text.length?c.from:c.to;
      index-=c.text.length;
    }
    return offsets.at(-1)?.to;
  }
  return {show,hide,hit};
}
