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
  let offsets;
  const join=cells=>cells.map(c=>c.text).join('');
  function hide(){
    field.hidden=true;
    offsets=null;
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
    const before=join(cells.filter(c=>c.to<=a)),after=join(cells.filter(c=>c.from>=b));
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
